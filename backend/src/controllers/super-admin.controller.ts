import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import mongoose, { Types } from "mongoose";
import { z } from "zod";
import { connectDB } from "../config/db.js";
import {
  SESSION_COOKIE_NAME,
  buildSessionCookieOptions,
  signSessionToken,
} from "../utils/jwt.js";
import {
  RESERVED_TENANT_SLUGS,
  buildTenantPortalUrl,
  sanitizeExternalCustomDomain,
  serializeTenantBranding,
} from "../utils/tenant-resolver.js";
import { HttpError } from "../middleware/error.middleware.js";
import {
  Tenant,
  type TenantModuleKey,
  type TenantModules,
} from "../models/Tenant.js";
import { Branch } from "../models/Branch.js";
import { User } from "../models/User.js";
import { AuditLog } from "../models/AuditLog.js";
import { PharmacyInventory } from "../models/PharmacyInventory.js";
import { PharmacyBill } from "../models/PharmacyBill.js";
import { getIstStartOfDay } from "./pharmacy.controller.js";

const SALT_ROUNDS = 12;

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SUBDOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const STAFF_ROLES = [
  "HQ_ADMIN",
  "BRANCH_MANAGER",
  "PHARMACIST",
  "CASHIER",
] as const;

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const MODULE_KEYS: TenantModuleKey[] = [
  "white_label",
  "pos_billing",
  "multi_branch",
  "stock_transfer",
  "gst_reports",
  "whatsapp_alerts",
  "schedule_h1_register",
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveRequestHost(req: Request): string | null {
  const forwardedHost = req.headers["x-forwarded-host"];
  if (typeof forwardedHost === "string" && forwardedHost.trim().length > 0) {
    return forwardedHost.split(",")[0]?.trim() || null;
  }
  if (Array.isArray(forwardedHost) && forwardedHost.length > 0) {
    return forwardedHost[0]?.trim() || null;
  }
  const originHeader = req.headers.origin;
  if (typeof originHeader === "string" && originHeader.trim().length > 0) {
    try {
      return new URL(originHeader).host || null;
    } catch {
      // Ignore malformed origin header and fall back to host header
    }
  }
  const hostHeader = req.headers.host;
  return typeof hostHeader === "string" && hostHeader.trim().length > 0
    ? hostHeader.trim()
    : null;
}

function assertValidExternalCustomDomain(
  rawDomain: string | null | undefined,
  slug: string
): string | undefined {
  const trimmed = rawDomain?.trim().toLowerCase() ?? "";
  if (!trimmed) {
    return undefined;
  }
  const cleaned = sanitizeExternalCustomDomain(trimmed, slug);
  if (!cleaned) {
    throw new HttpError(
      400,
      `Custom domain cannot be an internal platform subdomain (such as *.pms.medical365.in, *.vercel.app, or localhost). Leave Custom Domain blank to use path-based /${slug}/login.`
    );
  }
  return cleaned;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0]?.trim() ?? "";
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0]?.trim() ?? "";
  }
  return req.ip ?? "";
}

function isSecureCookie(req: Request): boolean {
  return process.env.NODE_ENV === "production" && req.secure;
}

function requireSuperAdminActor(req: Request, action: string) {
  const actorSession = req.session ?? req.sessionUser;
  if (!actorSession) {
    throw new HttpError(
      401,
      `Unauthorized: authenticated Super Admin session is missing during ${action}.`
    );
  }
  if (actorSession.role !== "SUPER_ADMIN") {
    throw new HttpError(
      403,
      `Forbidden: role '${actorSession.role}' cannot execute ${action}; SUPER_ADMIN required.`
    );
  }
  if (!actorSession.userId || !Types.ObjectId.isValid(actorSession.userId)) {
    throw new HttpError(
      401,
      `Unauthorized: invalid actor user identifier in session during ${action}.`
    );
  }
  return actorSession;
}

function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function extractDuplicateKeyField(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const mongoErr = err as {
    code?: number;
    keyPattern?: Record<string, unknown>;
    keyValue?: Record<string, unknown>;
    message?: string;
  };
  if (mongoErr.code !== 11000) return null;

  const keySource = mongoErr.keyPattern ?? mongoErr.keyValue;
  if (keySource) {
    const keys = Object.keys(keySource);
    if (keys.includes("slug")) return "slug";
    if (keys.includes("subdomain")) return "subdomain";
    if (keys.includes("customDomain")) return "customDomain";
    if (keys.includes("email")) return "email";
    if (keys.includes("code")) return "branchCode";
    if (keys.length > 0) return keys[0];
  }
  return "unique field";
}

export async function getSuperAdminMe(req: Request, res: Response) {
  res.json({
    ok: true,
    access: req.access,
  });
}

export async function getOverview(req: Request, res: Response) {
  await connectDB();

  const [
    totalTenants,
    activeTenants,
    suspendedOrLockedTenants,
    totalBranches,
    activeBranches,
    lockedBranches,
    totalUsers,
    recentTenantsAgg,
  ] = await Promise.all([
    Tenant.countDocuments({}),
    Tenant.countDocuments({ status: "ACTIVE" }),
    Tenant.countDocuments({ status: { $in: ["SUSPENDED", "LOCKED"] } }),
    Branch.countDocuments({}),
    Branch.countDocuments({ status: "ACTIVE" }),
    Branch.countDocuments({ status: { $in: ["SUSPENDED", "LOCKED"] } }),
    User.countDocuments({ role: { $ne: "SUPER_ADMIN" } }),
    Tenant.aggregate<{
      _id: Types.ObjectId;
      name: string;
      slug: string;
      subdomain: string;
      customDomain?: string;
      plan: string;
      status: string;
      maxSubBranches: number;
      modules?: TenantModules;
      branding?: { primaryColor?: string; displayName?: string };
      createdAt: Date;
      branchCount: number;
      subBranchCount: number;
    }>([
      { $sort: { createdAt: -1 } },
      { $limit: 5 },
      {
        $lookup: {
          from: Branch.collection.name,
          localField: "_id",
          foreignField: "tenantId",
          as: "branches",
        },
      },
      {
        $addFields: {
          branchCount: { $size: "$branches" },
          subBranchCount: {
            $size: {
              $filter: {
                input: "$branches",
                as: "b",
                cond: { $eq: ["$$b.isMainBranch", false] },
              },
            },
          },
        },
      },
      { $project: { branches: 0 } },
    ]),
  ]);

  res.json({
    ok: true,
    access: req.access,
    metrics: {
      totalTenants,
      activeTenants,
      suspendedOrLockedTenants,
      totalBranches,
      activeBranches,
      lockedBranches,
      totalUsers,
    },
    recentTenants: recentTenantsAgg.map((t) => {
      const slug = t.slug || t.subdomain;
      return {
        id: t._id.toString(),
        name: t.name,
        slug,
        subdomain: t.subdomain,
        customDomain: t.customDomain ?? null,
        portalUrl: buildTenantPortalUrl({
          slug,
          customDomain: t.customDomain,
          requestHost: resolveRequestHost(req),
        }),
        plan: t.plan,
        status: t.status,
        maxSubBranches: t.maxSubBranches,
        whiteLabelEnabled: Boolean(t.modules?.white_label),
        primaryColor: t.branding?.primaryColor ?? "#0F766E",
        branchCount: t.branchCount,
        subBranchCount: t.subBranchCount,
        createdAt: t.createdAt,
      };
    }),
  });
}

export async function listTenants(req: Request, res: Response) {
  await connectDB();

  const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const status = typeof req.query.status === "string" ? req.query.status.toUpperCase() : "ALL";
  const plan = typeof req.query.plan === "string" ? req.query.plan.toUpperCase() : "ALL";
  const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
  const limit = Math.min(
    50,
    Math.max(1, Number.parseInt(String(req.query.limit ?? "10"), 10) || 10)
  );

  const match: Record<string, unknown> = {};

  if (status === "ACTIVE" || status === "SUSPENDED" || status === "LOCKED") {
    match.status = status;
  }

  if (plan === "STARTER" || plan === "GROWTH" || plan === "ENTERPRISE") {
    match.plan = plan;
  }

  if (search) {
    const regex = new RegExp(escapeRegExp(search), "i");
    match.$or = [
      { name: regex },
      { slug: regex },
      { subdomain: regex },
      { customDomain: regex },
    ];
  }

  const skip = (page - 1) * limit;

  const [aggResult] = await Tenant.aggregate<{
    totalCount: Array<{ count: number }>;
    items: Array<{
      _id: Types.ObjectId;
      name: string;
      slug: string;
      subdomain: string;
      customDomain?: string;
      status: string;
      lockReason?: string | null;
      plan: string;
      maxSubBranches: number;
      modules?: TenantModules;
      branding?: {
        displayName?: string;
        logoUrl?: string;
        primaryColor?: string;
        accentColor?: string;
      };
      createdAt: Date;
      totalBranches: number;
      subBranchCount: number;
      activeUserCount: number;
    }>;
  }>([
    { $match: match },
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        totalCount: [{ $count: "count" }],
        items: [
          { $skip: skip },
          { $limit: limit },
          {
            $lookup: {
              from: Branch.collection.name,
              localField: "_id",
              foreignField: "tenantId",
              as: "branches",
            },
          },
          {
            $lookup: {
              from: User.collection.name,
              let: { tenantId: "$_id" },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ["$tenantId", "$$tenantId"] },
                        { $eq: ["$isActive", true] },
                      ],
                    },
                  },
                },
                { $project: { _id: 1 } },
              ],
              as: "activeUsers",
            },
          },
          {
            $addFields: {
              totalBranches: { $size: "$branches" },
              subBranchCount: {
                $size: {
                  $filter: {
                    input: "$branches",
                    as: "b",
                    cond: { $eq: ["$$b.isMainBranch", false] },
                  },
                },
              },
              activeUserCount: { $size: "$activeUsers" },
            },
          },
          { $project: { branches: 0, activeUsers: 0 } },
        ],
      },
    },
  ]);

  const total = aggResult?.totalCount[0]?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  res.json({
    ok: true,
    tenants: (aggResult?.items ?? []).map((t) => {
      const modulesObj = t.modules ?? {
        white_label: false,
        pos_billing: true,
        multi_branch: false,
        stock_transfer: false,
        gst_reports: false,
        whatsapp_alerts: false,
        schedule_h1_register: false,
      };
      const enabledModulesCount = MODULE_KEYS.filter(
        (key) => Boolean(modulesObj[key])
      ).length;

      return {
        id: t._id.toString(),
        name: t.name,
        slug: t.slug,
        subdomain: t.subdomain,
        customDomain: t.customDomain ?? null,
        portalUrl: buildTenantPortalUrl({
          slug: t.slug || t.subdomain,
          customDomain: t.customDomain,
          requestHost: resolveRequestHost(req),
        }),
        status: t.status,
        lockReason: t.lockReason ?? null,
        plan: t.plan,
        maxSubBranches: t.maxSubBranches,
        totalBranches: t.totalBranches,
        subBranchCount: t.subBranchCount,
        activeUserCount: t.activeUserCount,
        enabledModulesCount,
        totalModulesCount: MODULE_KEYS.length,
        modules: modulesObj,
        branding: serializeTenantBranding(t.branding),
        createdAt: t.createdAt,
      };
    }),
    pagination: {
      total,
      page,
      limit,
      totalPages,
    },
  });
}

const createTenantSchema = z.object({
  name: z.string().trim().min(2, "Organization name is required."),
  slug: z.string().trim().min(2, "Slug is required."),
  subdomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(SUBDOMAIN_RE, "Subdomain must contain only lowercase letters, numbers, and hyphens."),
  customDomain: z.string().trim().toLowerCase().optional().or(z.literal("")),
  plan: z.enum(["STARTER", "GROWTH", "ENTERPRISE"]),
  maxSubBranches: z.coerce
    .number()
    .int("Max sub-branches must be a whole number.")
    .min(0, "Max sub-branches cannot be negative."),
  modules: z.object({
    white_label: z.boolean(),
    pos_billing: z.boolean(),
    multi_branch: z.boolean(),
    stock_transfer: z.boolean(),
    gst_reports: z.boolean(),
    whatsapp_alerts: z.boolean(),
    schedule_h1_register: z.boolean(),
  }),
  branding: z.object({
    displayName: z.string().trim().min(2, "Brand display name is required."),
    primaryColor: z
      .string()
      .trim()
      .regex(HEX_COLOR_RE, "Primary color must be a valid hex color (e.g. #0F766E)."),
    accentColor: z
      .string()
      .trim()
      .regex(HEX_COLOR_RE, "Accent color must be a valid hex color (e.g. #0284C7)."),
    logoUrl: z.string().trim().optional().or(z.literal("")),
    supportPhone: z.string().trim().optional().or(z.literal("")),
    invoiceFooter: z.string().trim().optional().or(z.literal("")),
  }),
  branchName: z.string().trim().min(2, "Main branch name is required."),
  branchCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Main branch code is required (e.g. HQ-01)."),
  pharmacyRegistrationNumber: z.string().trim().max(80).optional().or(z.literal("")),
  gstin: z.string().trim().toUpperCase().optional().or(z.literal("")),
  stateCode: z.string().trim().optional().or(z.literal("")),
  drugLicense20B: z.string().trim().toUpperCase().optional().or(z.literal("")),
  drugLicense21B: z.string().trim().toUpperCase().optional().or(z.literal("")),
  address: z.string().trim().optional().or(z.literal("")),
  phone: z.string().trim().optional().or(z.literal("")),
  adminName: z.string().trim().min(2, "HQ Admin full name is required."),
  adminEmail: z.string().trim().toLowerCase().email("Valid HQ Admin email is required."),
  adminPassword: z
    .string()
    .min(8, "HQ Admin password must be at least 8 characters."),
});

export async function createTenant(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "createTenant");

  const parsed = createTenantSchema.parse(req.body);
  const normalizedSlug = normalizeSlug(parsed.slug);
  if (!SLUG_RE.test(normalizedSlug)) {
    throw new HttpError(
      400,
      "Slug must contain lowercase alphanumeric words separated by hyphens."
    );
  }
  if (
    RESERVED_TENANT_SLUGS.has(normalizedSlug) ||
    RESERVED_TENANT_SLUGS.has(parsed.subdomain)
  ) {
    throw new HttpError(
      400,
      "That slug or subdomain is a reserved system route. Please choose a different pharmacy identifier."
    );
  }

  const validatedCustomDomain = assertValidExternalCustomDomain(
    parsed.customDomain,
    normalizedSlug
  );

  await connectDB();

  // Ensure collections and indexes exist before running multi-document transaction
  await Promise.all([
    Tenant.init(),
    Branch.init(),
    User.init(),
    AuditLog.init(),
  ]);

  const passwordHash = await bcrypt.hash(parsed.adminPassword, SALT_ROUNDS);
  const mongoSession = await mongoose.startSession();

  try {
    let createdPayload: {
      tenant: Record<string, unknown>;
      branch: Record<string, unknown>;
      admin: Record<string, unknown>;
    } | null = null;

    await mongoSession.withTransaction(async () => {
      const [tenant] = await Tenant.create(
        [
          {
            name: parsed.name,
            slug: normalizedSlug,
            subdomain: parsed.subdomain,
            ...(validatedCustomDomain
              ? { customDomain: validatedCustomDomain }
              : {}),
            status: "ACTIVE",
            lockReason: null,
            plan: parsed.plan,
            maxSubBranches: parsed.maxSubBranches,
            modules: parsed.modules,
            branding: {
              displayName: parsed.branding.displayName,
              logoUrl: parsed.branding.logoUrl ?? "",
              primaryColor: parsed.branding.primaryColor,
              accentColor: parsed.branding.accentColor,
              invoiceFooter:
                parsed.branding.invoiceFooter ||
                `${parsed.branding.displayName} — Clinical Pharmacy ERP`,
              supportPhone: parsed.branding.supportPhone ?? "",
            },
          },
        ],
        { session: mongoSession }
      );

      const [mainBranch] = await Branch.create(
        [
          {
            tenantId: tenant._id,
            name: parsed.branchName,
            code: parsed.branchCode,
            isMainBranch: true,
            status: "ACTIVE",
            pharmacyRegistrationNumber: parsed.pharmacyRegistrationNumber ?? "",
            gstin: parsed.gstin ?? "",
            stateCode: parsed.stateCode ?? "",
            drugLicense20B: parsed.drugLicense20B ?? "",
            drugLicense21B: parsed.drugLicense21B ?? "",
            address: parsed.address ?? "",
            phone: parsed.phone ?? "",
          },
        ],
        { session: mongoSession }
      );

      const [hqAdmin] = await User.create(
        [
          {
            name: parsed.adminName,
            email: parsed.adminEmail,
            passwordHash,
            role: "HQ_ADMIN",
            tenantId: tenant._id,
            branchId: mainBranch._id,
            isActive: true,
          },
        ],
        { session: mongoSession }
      );

      await AuditLog.create(
        [
          {
            actorUserId: new Types.ObjectId(actorSession.userId),
            impersonatedBy: null,
            tenantId: tenant._id,
            branchId: mainBranch._id,
            action: "TENANT_CREATED",
            entityType: "Tenant",
            entityId: tenant._id.toString(),
            metadata: {
              name: tenant.name,
              slug: tenant.slug,
              subdomain: tenant.subdomain,
              plan: tenant.plan,
              maxSubBranches: tenant.maxSubBranches,
              mainBranchCode: mainBranch.code,
              adminEmail: hqAdmin.email,
            },
            ip: getClientIp(req),
          },
        ],
        { session: mongoSession }
      );

      createdPayload = {
        tenant: {
          id: tenant._id.toString(),
          name: tenant.name,
          slug: tenant.slug,
          subdomain: tenant.subdomain,
          customDomain: tenant.customDomain ?? null,
          portalUrl: buildTenantPortalUrl({
            slug: tenant.slug || tenant.subdomain,
            customDomain: tenant.customDomain,
            requestHost: resolveRequestHost(req),
          }),
          status: tenant.status,
          plan: tenant.plan,
          maxSubBranches: tenant.maxSubBranches,
        },
        branch: {
          id: mainBranch._id.toString(),
          name: mainBranch.name,
          code: mainBranch.code,
          isMainBranch: mainBranch.isMainBranch,
          status: mainBranch.status,
        },
        admin: {
          id: hqAdmin._id.toString(),
          name: hqAdmin.name,
          email: hqAdmin.email,
          role: hqAdmin.role,
        },
      };
    });

    if (!createdPayload) {
      throw new HttpError(500, "Failed to commit tenant onboarding transaction.");
    }

    const resultPayload: {
      tenant: Record<string, unknown>;
      branch: Record<string, unknown>;
      admin: Record<string, unknown>;
    } = createdPayload;

    res.status(201).json({
      ok: true,
      tenant: resultPayload.tenant,
      branch: resultPayload.branch,
      admin: resultPayload.admin,
    });
  } catch (err) {
    const dupField = extractDuplicateKeyField(err);
    if (dupField) {
      throw new HttpError(
        409,
        `A record with this ${dupField} already exists.`,
        { field: dupField }
      );
    }
    throw err;
  } finally {
    await mongoSession.endSession();
  }
}

export async function getTenantDetail(req: Request, res: Response) {
  const { tenantId } = req.params;
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId parameter.");
  }

  await connectDB();

  const tenant = await Tenant.findById(tenantId).lean();
  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  const istTodayStart = getIstStartOfDay();

  const [branches, users, staffAgg, invAgg, billAgg, todayBillAgg] =
    await Promise.all([
      Branch.find({ tenantId: tenant._id })
        .sort({ isMainBranch: -1, createdAt: 1 })
        .lean(),
      User.find({ tenantId: tenant._id, role: { $ne: "SUPER_ADMIN" } })
        .select("-passwordHash")
        .sort({ createdAt: 1 })
        .lean(),
      User.aggregate<{ _id: Types.ObjectId | null; count: number }>([
        { $match: { tenantId: tenant._id, role: { $ne: "SUPER_ADMIN" } } },
        { $group: { _id: "$branchId", count: { $sum: 1 } } },
      ]),
      PharmacyInventory.aggregate<{
        _id: Types.ObjectId;
        count: number;
        lowStock: number;
      }>([
        { $match: { tenantId: tenant._id } },
        {
          $group: {
            _id: "$branchId",
            count: { $sum: 1 },
            lowStock: {
              $sum: {
                $cond: [
                  { $in: ["$status", ["Low Stock", "Out of Stock"]] },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
      PharmacyBill.aggregate<{
        _id: Types.ObjectId;
        count: number;
        total: number;
      }>([
        { $match: { tenantId: tenant._id } },
        {
          $group: {
            _id: "$branchId",
            count: { $sum: 1 },
            total: { $sum: "$grandTotal" },
          },
        },
      ]),
      PharmacyBill.aggregate<{
        _id: Types.ObjectId;
        count: number;
        total: number;
      }>([
        {
          $match: {
            tenantId: tenant._id,
            createdAt: { $gte: istTodayStart },
          },
        },
        {
          $group: {
            _id: "$branchId",
            count: { $sum: 1 },
            total: { $sum: "$grandTotal" },
          },
        },
      ]),
    ]);

  const branchMap = new Map(
    branches.map((b) => [b._id.toString(), { name: b.name, code: b.code }])
  );
  const staffMap = new Map(
    staffAgg.filter((s) => s._id).map((s) => [String(s._id), s.count])
  );
  const invMap = new Map(invAgg.map((i) => [String(i._id), i]));
  const billMap = new Map(billAgg.map((b) => [String(b._id), b]));
  const todayMap = new Map(todayBillAgg.map((b) => [String(b._id), b]));

  const subBranchCount = branches.filter((b) => !b.isMainBranch).length;

  res.json({
    ok: true,
    tenant: {
      id: tenant._id.toString(),
      name: tenant.name,
      slug: tenant.slug,
      subdomain: tenant.subdomain,
      customDomain: tenant.customDomain ?? null,
      portalUrl: buildTenantPortalUrl({
        slug: tenant.slug || tenant.subdomain,
        customDomain: tenant.customDomain,
        requestHost: resolveRequestHost(req),
      }),
      status: tenant.status,
      lockReason: tenant.lockReason ?? null,
      plan: tenant.plan,
      maxSubBranches: tenant.maxSubBranches,
      modules: tenant.modules,
      branding: serializeTenantBranding(tenant.branding),
      createdAt: tenant.createdAt,
      updatedAt: tenant.updatedAt,
    },
    usage: {
      subBranchCount,
      maxSubBranches: tenant.maxSubBranches,
      totalBranches: branches.length,
    },
    branches: branches.map((b) => {
      const id = b._id.toString();
      const inv = invMap.get(id);
      const bills = billMap.get(id);
      const today = todayMap.get(id);
      return {
        id,
        tenantId: b.tenantId.toString(),
        name: b.name,
        code: b.code,
        isMainBranch: b.isMainBranch,
        status: b.status,
        pharmacyRegistrationNumber: b.pharmacyRegistrationNumber ?? "",
        gstin: b.gstin ?? "",
        stateCode: b.stateCode ?? "",
        drugLicense20B: b.drugLicense20B ?? "",
        drugLicense21B: b.drugLicense21B ?? "",
        address: b.address ?? "",
        phone: b.phone ?? "",
        staffCount: staffMap.get(id) ?? 0,
        inventoryCount: inv?.count ?? 0,
        lowStockCount: inv?.lowStock ?? 0,
        totalBills: bills?.count ?? 0,
        totalSales: round2(bills?.total ?? 0),
        todaySales: round2(today?.total ?? 0),
        createdAt: b.createdAt,
      };
    }),
    users: users.map((u) => {
      const branchInfo = u.branchId
        ? branchMap.get(u.branchId.toString()) ?? null
        : null;
      return {
        id: u._id.toString(),
        name: u.name,
        email: u.email,
        role: u.role,
        branchId: u.branchId?.toString() ?? null,
        branchName: branchInfo?.name ?? null,
        branchCode: branchInfo?.code ?? null,
        isActive: u.isActive,
        lastLoginAt: u.lastLoginAt ?? null,
        createdAt: u.createdAt,
      };
    }),
  });
}

const updateSubscriptionSchema = z.object({
  plan: z.enum(["STARTER", "GROWTH", "ENTERPRISE"]),
  maxSubBranches: z.coerce
    .number()
    .int("Max sub-branches must be a whole number.")
    .min(0, "Max sub-branches cannot be negative."),
  customDomain: z.string().trim().toLowerCase().nullable().optional(),
  branding: z
    .object({
      displayName: z.string().trim().min(2).optional(),
      primaryColor: z.string().trim().regex(HEX_COLOR_RE).optional(),
      accentColor: z.string().trim().regex(HEX_COLOR_RE).optional(),
      logoUrl: z.string().trim().optional(),
      supportPhone: z.string().trim().optional(),
      invoiceFooter: z.string().trim().optional(),
    })
    .optional(),
});

export async function updateTenantSubscription(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "updateTenantSubscription");
  const { tenantId } = req.params;
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId parameter.");
  }

  const parsed = updateSubscriptionSchema.parse(req.body);
  await connectDB();

  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  const currentSubBranchCount = await Branch.countDocuments({
    tenantId: tenant._id,
    isMainBranch: false,
  });

  if (parsed.maxSubBranches < currentSubBranchCount) {
    throw new HttpError(
      400,
      `Cannot reduce maxSubBranches to ${parsed.maxSubBranches}: tenant currently has ${currentSubBranchCount} active/registered sub-branch(es).`
    );
  }

  const before = {
    plan: tenant.plan,
    maxSubBranches: tenant.maxSubBranches,
    customDomain: tenant.customDomain ?? null,
    branding: serializeTenantBranding(tenant.branding),
  };

  tenant.plan = parsed.plan;
  tenant.maxSubBranches = parsed.maxSubBranches;

  if (parsed.customDomain !== undefined) {
    tenant.customDomain = assertValidExternalCustomDomain(
      parsed.customDomain,
      tenant.slug || tenant.subdomain
    );
  }

  if (parsed.branding) {
    if (parsed.branding.displayName !== undefined) {
      tenant.branding.displayName = parsed.branding.displayName;
    }
    if (parsed.branding.primaryColor !== undefined) {
      tenant.branding.primaryColor = parsed.branding.primaryColor;
    }
    if (parsed.branding.accentColor !== undefined) {
      tenant.branding.accentColor = parsed.branding.accentColor;
    }
    if (parsed.branding.logoUrl !== undefined) {
      tenant.branding.logoUrl = parsed.branding.logoUrl;
    }
    if (parsed.branding.supportPhone !== undefined) {
      tenant.branding.supportPhone = parsed.branding.supportPhone;
    }
    if (parsed.branding.invoiceFooter !== undefined) {
      tenant.branding.invoiceFooter = parsed.branding.invoiceFooter;
    }
  }

  try {
    await tenant.save();
  } catch (err) {
    const dupField = extractDuplicateKeyField(err);
    if (dupField) {
      throw new HttpError(
        409,
        `A tenant with this ${dupField} already exists.`,
        { field: dupField }
      );
    }
    throw err;
  }

  const after = {
    plan: tenant.plan,
    maxSubBranches: tenant.maxSubBranches,
    customDomain: tenant.customDomain ?? null,
    branding: serializeTenantBranding(tenant.branding),
  };

  await AuditLog.create({
    actorUserId: new Types.ObjectId(actorSession.userId),
    impersonatedBy: null,
    tenantId: tenant._id,
    branchId: null,
    action: "TENANT_SUBSCRIPTION_UPDATED",
    entityType: "Tenant",
    entityId: tenant._id.toString(),
    metadata: { before, after },
    ip: getClientIp(req),
  });

  res.json({
    ok: true,
    tenant: {
      id: tenant._id.toString(),
      plan: tenant.plan,
      maxSubBranches: tenant.maxSubBranches,
      customDomain: tenant.customDomain ?? null,
      portalUrl: buildTenantPortalUrl({
        slug: tenant.slug || tenant.subdomain,
        customDomain: tenant.customDomain,
        requestHost: resolveRequestHost(req),
      }),
      branding: after.branding,
    },
  });
}

const updateModulesSchema = z
  .object({
    white_label: z.boolean().optional(),
    pos_billing: z.boolean().optional(),
    multi_branch: z.boolean().optional(),
    stock_transfer: z.boolean().optional(),
    gst_reports: z.boolean().optional(),
    whatsapp_alerts: z.boolean().optional(),
    schedule_h1_register: z.boolean().optional(),
  })
  .refine(
    (obj) => Object.keys(obj).length > 0,
    "At least one module toggle must be provided."
  );

export async function updateTenantModules(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "updateTenantModules");
  const { tenantId } = req.params;
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId parameter.");
  }

  const parsed = updateModulesSchema.parse(req.body);
  await connectDB();

  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  const changedKeys: Record<string, { from: boolean; to: boolean }> = {};

  for (const key of MODULE_KEYS) {
    const nextValue = parsed[key];
    if (typeof nextValue === "boolean") {
      const prevValue = Boolean(tenant.modules[key]);
      if (prevValue !== nextValue) {
        changedKeys[key] = { from: prevValue, to: nextValue };
      }
      tenant.modules[key] = nextValue;
    }
  }

  await tenant.save();

  await AuditLog.create({
    actorUserId: new Types.ObjectId(actorSession.userId),
    impersonatedBy: null,
    tenantId: tenant._id,
    branchId: null,
    action: "TENANT_MODULES_UPDATED",
    entityType: "Tenant",
    entityId: tenant._id.toString(),
    metadata: {
      changedKeys,
      modules: tenant.modules,
    },
    ip: getClientIp(req),
  });

  res.json({
    ok: true,
    modules: tenant.modules,
  });
}

const updateTenantStatusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "LOCKED"]),
  lockReason: z.string().trim().nullable().optional(),
});

export async function updateTenantStatus(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "updateTenantStatus");
  const { tenantId } = req.params;
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId parameter.");
  }

  const parsed = updateTenantStatusSchema.parse(req.body);

  if (
    (parsed.status === "SUSPENDED" || parsed.status === "LOCKED") &&
    (!parsed.lockReason || parsed.lockReason.trim().length === 0)
  ) {
    throw new HttpError(
      400,
      "A lockReason is required when suspending or locking a tenant."
    );
  }

  await connectDB();

  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  const previousStatus = tenant.status;
  const nextLockReason =
    parsed.status === "ACTIVE" ? null : (parsed.lockReason ?? "").trim();

  tenant.status = parsed.status;
  tenant.lockReason = nextLockReason;
  await tenant.save();

  await AuditLog.create({
    actorUserId: new Types.ObjectId(actorSession.userId),
    impersonatedBy: null,
    tenantId: tenant._id,
    branchId: null,
    action: "TENANT_STATUS_UPDATED",
    entityType: "Tenant",
    entityId: tenant._id.toString(),
    metadata: {
      previousStatus,
      newStatus: tenant.status,
      lockReason: nextLockReason,
    },
    ip: getClientIp(req),
  });

  res.json({
    ok: true,
    tenant: {
      id: tenant._id.toString(),
      status: tenant.status,
      lockReason: tenant.lockReason,
    },
  });
}

const updateBranchStatusSchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED", "LOCKED"]),
  reason: z.string().trim().optional(),
});

export async function updateBranchStatus(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "updateBranchStatus");
  const { tenantId, branchId } = req.params;
  if (
    !tenantId ||
    !Types.ObjectId.isValid(tenantId) ||
    !branchId ||
    !Types.ObjectId.isValid(branchId)
  ) {
    throw new HttpError(400, "Invalid tenantId or branchId parameter.");
  }

  const parsed = updateBranchStatusSchema.parse(req.body);
  await connectDB();

  const branch = await Branch.findOne({
    _id: new Types.ObjectId(branchId),
    tenantId: new Types.ObjectId(tenantId),
  });

  if (!branch) {
    throw new HttpError(404, "Branch not found for this tenant.");
  }

  const previousStatus = branch.status;
  branch.status = parsed.status;
  await branch.save();

  await AuditLog.create({
    actorUserId: new Types.ObjectId(actorSession.userId),
    impersonatedBy: null,
    tenantId: branch.tenantId,
    branchId: branch._id,
    action: "BRANCH_STATUS_UPDATED",
    entityType: "Branch",
    entityId: branch._id.toString(),
    metadata: {
      branchCode: branch.code,
      branchName: branch.name,
      previousStatus,
      newStatus: branch.status,
      reason: parsed.reason ?? null,
    },
    ip: getClientIp(req),
  });

  res.json({
    ok: true,
    branch: {
      id: branch._id.toString(),
      code: branch.code,
      status: branch.status,
    },
  });
}

const impersonateSchema = z.object({
  tenantId: z.string().trim().min(1, "tenantId is required."),
  branchId: z.string().trim().optional(),
});

export async function startImpersonation(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "startImpersonation");

  if (actorSession.impersonatedBy) {
    throw new HttpError(
      403,
      "Already inside an active impersonation session. Exit support view first."
    );
  }

  const parsed = impersonateSchema.parse(req.body);
  if (!Types.ObjectId.isValid(parsed.tenantId)) {
    throw new HttpError(400, "Invalid tenantId.");
  }
  if (parsed.branchId && !Types.ObjectId.isValid(parsed.branchId)) {
    throw new HttpError(400, "Invalid branchId.");
  }

  await connectDB();

  const tenant = await Tenant.findById(parsed.tenantId).lean();
  if (!tenant) {
    throw new HttpError(404, "Target tenant not found.");
  }
  if (tenant.status !== "ACTIVE") {
    throw new HttpError(
      403,
      `Cannot impersonate tenant ${tenant.name} while status is ${tenant.status}.`
    );
  }

  let targetUser = null;
  let targetRole: "HQ_ADMIN" | "BRANCH_MANAGER" = "HQ_ADMIN";
  let targetBranchId: string | null = null;
  let redirectTo = "/hq";

  if (parsed.branchId) {
    const branch = await Branch.findOne({
      _id: new Types.ObjectId(parsed.branchId),
      tenantId: tenant._id,
    }).lean();

    if (!branch) {
      throw new HttpError(404, "Target branch not found for this tenant.");
    }
    if (branch.status !== "ACTIVE") {
      throw new HttpError(
        403,
        `Cannot impersonate branch ${branch.code} while status is ${branch.status}.`
      );
    }

    targetBranchId = branch._id.toString();
    targetRole = "BRANCH_MANAGER";
    redirectTo = "/branch";

    targetUser = await User.findOne({
      tenantId: tenant._id,
      branchId: branch._id,
      role: { $in: ["BRANCH_MANAGER", "PHARMACIST", "CASHIER"] },
      isActive: true,
    })
      .sort({ createdAt: 1 })
      .lean();

    if (!targetUser) {
      targetUser = await User.findOne({
        tenantId: tenant._id,
        role: "HQ_ADMIN",
        isActive: true,
      })
        .sort({ createdAt: 1 })
        .lean();
    }
  } else {
    targetUser = await User.findOne({
      tenantId: tenant._id,
      role: "HQ_ADMIN",
      isActive: true,
    })
      .sort({ createdAt: 1 })
      .lean();

    const mainBranch =
      (await Branch.findOne({
        tenantId: tenant._id,
        isMainBranch: true,
      }).lean()) ??
      (await Branch.findOne({ tenantId: tenant._id })
        .sort({ createdAt: 1 })
        .lean());

    targetBranchId = mainBranch?._id.toString() ?? null;
    targetRole = "HQ_ADMIN";
    redirectTo = "/hq";
  }

  if (!targetUser || targetUser.role === "SUPER_ADMIN") {
    throw new HttpError(
      404,
      "No active tenant administrator or branch user available for impersonation."
    );
  }

  const token = await signSessionToken({
    userId: targetUser._id.toString(),
    email: targetUser.email,
    name: targetUser.name,
    role: targetRole,
    tenantId: tenant._id.toString(),
    branchId: targetBranchId,
    impersonatedBy: actorSession.userId,
  });

  await AuditLog.create({
    actorUserId: new Types.ObjectId(actorSession.userId),
    impersonatedBy: new Types.ObjectId(actorSession.userId),
    tenantId: tenant._id,
    branchId: targetBranchId ? new Types.ObjectId(targetBranchId) : null,
    action: "IMPERSONATION_STARTED",
    entityType: "User",
    entityId: targetUser._id.toString(),
    metadata: {
      targetUserId: targetUser._id.toString(),
      targetEmail: targetUser.email,
      targetName: targetUser.name,
      targetRole,
      redirectTo,
      branchId: targetBranchId,
    },
    ip: getClientIp(req),
  });

  res.cookie(
    SESSION_COOKIE_NAME,
    token,
    buildSessionCookieOptions(isSecureCookie(req))
  );

  res.json({
    ok: true,
    redirectTo,
  });
}

const createSubOutletSchema = z.object({
  name: z.string().trim().min(2, "Outlet name is required.").max(120),
  code: z
    .string()
    .trim()
    .min(2, "Outlet code is required.")
    .max(20)
    .regex(
      /^[A-Za-z0-9-]+$/,
      "Outlet code may contain only letters, numbers, and hyphens."
    ),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  address: z.string().trim().max(300).optional().or(z.literal("")),
  pharmacyRegistrationNumber: z.string().trim().max(80).optional().or(z.literal("")),
  gstin: z
    .string()
    .trim()
    .optional()
    .or(z.literal(""))
    .refine((v) => !v || GSTIN_RE.test(v.toUpperCase()), {
      message: "Invalid 15-character Indian GSTIN format.",
    }),
  stateCode: z.string().trim().max(4).optional().or(z.literal("")),
  drugLicense20B: z.string().trim().max(60).optional().or(z.literal("")),
  drugLicense21B: z.string().trim().max(60).optional().or(z.literal("")),
  overrideQuota: z.boolean().optional().default(false),
  managerName: z.string().trim().max(100).optional().or(z.literal("")),
  managerEmail: z
    .string()
    .trim()
    .email("Valid initial manager email is required.")
    .optional()
    .or(z.literal("")),
  managerPassword: z
    .string()
    .min(8, "Initial user password must be at least 8 characters.")
    .max(100)
    .optional()
    .or(z.literal("")),
  managerRole: z
    .enum(["BRANCH_MANAGER", "PHARMACIST", "CASHIER"])
    .optional()
    .default("BRANCH_MANAGER"),
});

export async function createSubOutlet(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "createSubOutlet");
  const { tenantId } = req.params;
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId parameter.");
  }

  const parsed = createSubOutletSchema.parse(req.body);
  const wantsUser = Boolean(parsed.managerEmail || parsed.managerPassword);
  if (wantsUser && (!parsed.managerEmail || !parsed.managerPassword)) {
    throw new HttpError(
      400,
      "Provide both email and password when creating an initial outlet user login."
    );
  }

  await connectDB();

  const tenantObjId = new Types.ObjectId(tenantId);
  const tenant = await Tenant.findById(tenantObjId);
  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  const existingSubCount = await Branch.countDocuments({
    tenantId: tenantObjId,
    isMainBranch: false,
  });

  if (existingSubCount >= (tenant.maxSubBranches ?? 0) && !parsed.overrideQuota) {
    throw new HttpError(
      409,
      `Sub-outlet quota reached (${existingSubCount}/${tenant.maxSubBranches}). Enable quota override to expand limit automatically.`,
      { quotaExceeded: true }
    );
  }

  const gstin = (parsed.gstin || "").toUpperCase();
  const stateCode =
    parsed.stateCode?.trim() || (gstin.length >= 2 ? gstin.slice(0, 2) : "");

  const mongoSession = await mongoose.startSession();
  let createdBranch: Record<string, unknown> | null = null;
  let createdUser: Record<string, unknown> | null = null;

  try {
    await Promise.all([Branch.init(), User.init(), AuditLog.init()]);

    await mongoSession.withTransaction(async () => {
      const [branch] = await Branch.create(
        [
          {
            tenantId: tenantObjId,
            name: parsed.name,
            code: parsed.code.toUpperCase(),
            isMainBranch: false,
            status: "ACTIVE",
            pharmacyRegistrationNumber: parsed.pharmacyRegistrationNumber || "",
            gstin,
            stateCode,
            drugLicense20B: (parsed.drugLicense20B || "").toUpperCase(),
            drugLicense21B: (parsed.drugLicense21B || "").toUpperCase(),
            address: parsed.address || "",
            phone: parsed.phone || "",
          },
        ],
        { session: mongoSession }
      );

      if (existingSubCount >= (tenant.maxSubBranches ?? 0) && parsed.overrideQuota) {
        await Tenant.updateOne(
          { _id: tenantObjId },
          {
            $set: {
              maxSubBranches: existingSubCount + 1,
              "modules.multi_branch": true,
            },
          },
          { session: mongoSession }
        );
      }

      if (parsed.managerEmail && parsed.managerPassword) {
        const passwordHash = await bcrypt.hash(
          parsed.managerPassword,
          SALT_ROUNDS
        );
        const [user] = await User.create(
          [
            {
              name: parsed.managerName?.trim() || `${parsed.name} Manager`,
              email: parsed.managerEmail.toLowerCase(),
              passwordHash,
              role: parsed.managerRole,
              tenantId: tenantObjId,
              branchId: branch._id,
              isActive: true,
              lastLoginAt: null,
            },
          ],
          { session: mongoSession }
        );
        createdUser = {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
        };
      }

      await AuditLog.create(
        [
          {
            actorUserId: new Types.ObjectId(actorSession.userId),
            impersonatedBy: null,
            tenantId: tenantObjId,
            branchId: branch._id,
            action: "SUPER_ADMIN_SUB_OUTLET_CREATED",
            entityType: "Branch",
            entityId: branch._id.toString(),
            metadata: {
              name: branch.name,
              code: branch.code,
              overrideQuota: parsed.overrideQuota,
              createdInitialUser: Boolean(createdUser),
            },
            ip: getClientIp(req),
          },
        ],
        { session: mongoSession }
      );

      createdBranch = {
        id: branch._id.toString(),
        name: branch.name,
        code: branch.code,
        isMainBranch: branch.isMainBranch,
        status: branch.status,
        pharmacyRegistrationNumber: branch.pharmacyRegistrationNumber,
        gstin: branch.gstin,
        stateCode: branch.stateCode,
        drugLicense20B: branch.drugLicense20B,
        drugLicense21B: branch.drugLicense21B,
        address: branch.address,
        phone: branch.phone,
        createdAt: branch.createdAt,
      };
    });
  } catch (err) {
    const dupField = extractDuplicateKeyField(err);
    if (dupField) {
      throw new HttpError(
        409,
        `A record with this ${dupField} already exists.`,
        { field: dupField }
      );
    }
    throw err;
  } finally {
    await mongoSession.endSession();
  }

  res.status(201).json({
    ok: true,
    branch: createdBranch,
    user: createdUser,
  });
}

const updateBranchDetailsSchema = z.object({
  name: z.string().trim().min(2, "Outlet name is required.").max(120).optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(
      /^[A-Za-z0-9-]+$/,
      "Outlet code may contain only letters, numbers, and hyphens."
    )
    .optional(),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(300).optional(),
  pharmacyRegistrationNumber: z.string().trim().max(80).optional(),
  gstin: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || GSTIN_RE.test(v.toUpperCase()), {
      message: "Invalid 15-character Indian GSTIN format.",
    }),
  stateCode: z.string().trim().max(4).optional(),
  drugLicense20B: z.string().trim().max(60).optional(),
  drugLicense21B: z.string().trim().max(60).optional(),
});

export async function updateBranchDetails(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "updateBranchDetails");
  const { tenantId, branchId } = req.params;
  if (
    !tenantId ||
    !Types.ObjectId.isValid(tenantId) ||
    !branchId ||
    !Types.ObjectId.isValid(branchId)
  ) {
    throw new HttpError(400, "Invalid tenantId or branchId parameter.");
  }

  const parsed = updateBranchDetailsSchema.parse(req.body);
  await connectDB();

  const branch = await Branch.findOne({
    _id: new Types.ObjectId(branchId),
    tenantId: new Types.ObjectId(tenantId),
  });
  if (!branch) {
    throw new HttpError(404, "Branch not found for this tenant.");
  }

  if (parsed.name !== undefined) branch.name = parsed.name;
  if (parsed.code !== undefined) branch.code = parsed.code.toUpperCase();
  if (parsed.phone !== undefined) branch.phone = parsed.phone;
  if (parsed.address !== undefined) branch.address = parsed.address;
  if (parsed.pharmacyRegistrationNumber !== undefined) {
    branch.pharmacyRegistrationNumber = parsed.pharmacyRegistrationNumber;
  }
  if (parsed.gstin !== undefined) {
    branch.gstin = parsed.gstin.toUpperCase();
    if (parsed.stateCode === undefined) {
      branch.stateCode = branch.gstin.length >= 2 ? branch.gstin.slice(0, 2) : "";
    }
  }
  if (parsed.stateCode !== undefined) branch.stateCode = parsed.stateCode;
  if (parsed.drugLicense20B !== undefined) {
    branch.drugLicense20B = parsed.drugLicense20B.toUpperCase();
  }
  if (parsed.drugLicense21B !== undefined) {
    branch.drugLicense21B = parsed.drugLicense21B.toUpperCase();
  }

  try {
    await branch.save();
  } catch (err) {
    const dupField = extractDuplicateKeyField(err);
    if (dupField) {
      throw new HttpError(409, `Duplicate ${dupField}: already in use for this tenant.`);
    }
    throw err;
  }

  await AuditLog.create({
    actorUserId: new Types.ObjectId(actorSession.userId),
    impersonatedBy: null,
    tenantId: branch.tenantId,
    branchId: branch._id,
    action: "SUPER_ADMIN_BRANCH_UPDATED",
    entityType: "Branch",
    entityId: branch._id.toString(),
    metadata: {
      name: branch.name,
      code: branch.code,
    },
    ip: getClientIp(req),
  });

  res.json({
    ok: true,
    branch: {
      id: branch._id.toString(),
      name: branch.name,
      code: branch.code,
      isMainBranch: branch.isMainBranch,
      status: branch.status,
      pharmacyRegistrationNumber: branch.pharmacyRegistrationNumber,
      gstin: branch.gstin,
      stateCode: branch.stateCode,
      drugLicense20B: branch.drugLicense20B,
      drugLicense21B: branch.drugLicense21B,
      address: branch.address,
      phone: branch.phone,
    },
  });
}

const createTenantUserSchema = z.object({
  name: z.string().trim().min(2, "User name is required.").max(100),
  email: z.string().trim().email("Valid email is required.").max(160),
  password: z.string().min(8, "Password must be at least 8 characters.").max(100),
  role: z.enum(STAFF_ROLES),
  branchId: z.string().trim().optional().nullable(),
});

export async function createTenantUser(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "createTenantUser");
  const { tenantId } = req.params;
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId parameter.");
  }

  const parsed = createTenantUserSchema.parse(req.body);
  await connectDB();

  const tenantObjId = new Types.ObjectId(tenantId);
  const tenant = await Tenant.findById(tenantObjId).lean();
  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  let branchObjId: Types.ObjectId | null = null;
  if (parsed.branchId && Types.ObjectId.isValid(parsed.branchId)) {
    const branch = await Branch.findOne({
      _id: new Types.ObjectId(parsed.branchId),
      tenantId: tenantObjId,
    }).lean();
    if (!branch) {
      throw new HttpError(404, "Target outlet branch not found for this tenant.");
    }
    branchObjId = branch._id as Types.ObjectId;
  } else if (parsed.role !== "HQ_ADMIN") {
    throw new HttpError(400, "Select a branch for this outlet role.");
  } else {
    const mainBranch = await Branch.findOne({
      tenantId: tenantObjId,
      isMainBranch: true,
    }).lean();
    branchObjId = mainBranch ? (mainBranch._id as Types.ObjectId) : null;
  }

  const passwordHash = await bcrypt.hash(parsed.password, SALT_ROUNDS);

  try {
    const user = await User.create({
      name: parsed.name,
      email: parsed.email.toLowerCase(),
      passwordHash,
      role: parsed.role,
      tenantId: tenantObjId,
      branchId: branchObjId,
      isActive: true,
      lastLoginAt: null,
    });

    await AuditLog.create({
      actorUserId: new Types.ObjectId(actorSession.userId),
      impersonatedBy: null,
      tenantId: tenantObjId,
      branchId: branchObjId,
      action: "SUPER_ADMIN_USER_CREATED",
      entityType: "User",
      entityId: user._id.toString(),
      metadata: {
        email: user.email,
        role: user.role,
      },
      ip: getClientIp(req),
    });

    res.status(201).json({
      ok: true,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        branchId: branchObjId?.toString() ?? null,
        isActive: user.isActive,
      },
    });
  } catch (err) {
    const dupField = extractDuplicateKeyField(err);
    if (dupField) {
      throw new HttpError(409, `A user with this ${dupField} already exists.`);
    }
    throw err;
  }
}

const updateTenantUserSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  role: z.enum(STAFF_ROLES).optional(),
  branchId: z.string().trim().optional().nullable(),
  isActive: z.boolean().optional(),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters.")
    .max(100)
    .optional()
    .or(z.literal("")),
});

export async function updateTenantUser(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "updateTenantUser");
  const { tenantId, userId } = req.params;
  if (
    !tenantId ||
    !Types.ObjectId.isValid(tenantId) ||
    !userId ||
    !Types.ObjectId.isValid(userId)
  ) {
    throw new HttpError(400, "Invalid tenantId or userId parameter.");
  }

  const parsed = updateTenantUserSchema.parse(req.body);
  await connectDB();

  const tenantObjId = new Types.ObjectId(tenantId);
  const targetUser = await User.findOne({
    _id: new Types.ObjectId(userId),
    tenantId: tenantObjId,
    role: { $ne: "SUPER_ADMIN" },
  });
  if (!targetUser) {
    throw new HttpError(404, "User account not found for this tenant.");
  }

  if (parsed.name !== undefined) targetUser.name = parsed.name;
  if (parsed.role !== undefined) targetUser.role = parsed.role;
  if (parsed.isActive !== undefined) targetUser.isActive = parsed.isActive;
  if (parsed.branchId !== undefined) {
    if (!parsed.branchId) {
      targetUser.branchId = null;
    } else if (Types.ObjectId.isValid(parsed.branchId)) {
      const branch = await Branch.findOne({
        _id: new Types.ObjectId(parsed.branchId),
        tenantId: tenantObjId,
      }).lean();
      if (!branch) {
        throw new HttpError(404, "Target branch not found for this tenant.");
      }
      targetUser.branchId = branch._id as Types.ObjectId;
    } else {
      throw new HttpError(400, "Invalid branchId.");
    }
  }
  if (parsed.newPassword && parsed.newPassword.length >= 8) {
    targetUser.passwordHash = await bcrypt.hash(parsed.newPassword, SALT_ROUNDS);
  }

  await targetUser.save();

  await AuditLog.create({
    actorUserId: new Types.ObjectId(actorSession.userId),
    impersonatedBy: null,
    tenantId: tenantObjId,
    branchId: targetUser.branchId,
    action: "SUPER_ADMIN_USER_UPDATED",
    entityType: "User",
    entityId: targetUser._id.toString(),
    metadata: {
      email: targetUser.email,
      role: targetUser.role,
      isActive: targetUser.isActive,
      passwordReset: Boolean(parsed.newPassword && parsed.newPassword.length >= 8),
    },
    ip: getClientIp(req),
  });

  res.json({
    ok: true,
    user: {
      id: targetUser._id.toString(),
      name: targetUser.name,
      email: targetUser.email,
      role: targetUser.role,
      branchId: targetUser.branchId?.toString() ?? null,
      isActive: targetUser.isActive,
    },
  });
}

const updateTenantBrandingSchema = z.object({
  displayName: z.string().trim().min(2, "Brand display name is required.").max(80),
  logoUrl: z
    .string()
    .trim()
    .max(400)
    .optional()
    .or(z.literal(""))
    .refine(
      (v) => !v || /^https?:\/\/.+/i.test(v) || v.startsWith("/"),
      "Logo URL must start with http://, https://, or /."
    ),
  primaryColor: z
    .string()
    .trim()
    .regex(HEX_COLOR_RE, "Invalid primary hex color."),
  accentColor: z
    .string()
    .trim()
    .regex(HEX_COLOR_RE, "Invalid accent hex color."),
  invoiceFooter: z.string().trim().max(240).optional().or(z.literal("")),
  supportPhone: z.string().trim().max(30).optional().or(z.literal("")),
  whiteLabelEnabled: z.boolean().optional(),
  customDomain: z.string().trim().toLowerCase().nullable().optional(),
});

export async function updateTenantBranding(req: Request, res: Response) {
  const actorSession = requireSuperAdminActor(req, "updateTenantBranding");
  const { tenantId } = req.params;
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId parameter.");
  }

  const parsed = updateTenantBrandingSchema.parse(req.body);
  await connectDB();

  const tenant = await Tenant.findById(tenantId);
  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  tenant.branding = {
    displayName: parsed.displayName,
    logoUrl: parsed.logoUrl || "",
    primaryColor: parsed.primaryColor,
    accentColor: parsed.accentColor,
    invoiceFooter: parsed.invoiceFooter || "",
    supportPhone: parsed.supportPhone || "",
  };

  if (parsed.whiteLabelEnabled !== undefined) {
    tenant.modules.white_label = parsed.whiteLabelEnabled;
    tenant.markModified("modules");
  }

  if (parsed.customDomain !== undefined) {
    tenant.customDomain = assertValidExternalCustomDomain(
      parsed.customDomain,
      tenant.slug || tenant.subdomain
    );
  }

  try {
    await tenant.save();
  } catch (err) {
    const dupField = extractDuplicateKeyField(err);
    if (dupField) {
      throw new HttpError(
        409,
        `That ${dupField} is already assigned to another tenant.`
      );
    }
    throw err;
  }

  await AuditLog.create({
    actorUserId: new Types.ObjectId(actorSession.userId),
    impersonatedBy: null,
    tenantId: tenant._id,
    branchId: null,
    action: "SUPER_ADMIN_BRANDING_UPDATED",
    entityType: "Tenant",
    entityId: tenant._id.toString(),
    metadata: {
      displayName: tenant.branding.displayName,
      primaryColor: tenant.branding.primaryColor,
      whiteLabelEnabled: tenant.modules.white_label,
      customDomain: tenant.customDomain ?? null,
    },
    ip: getClientIp(req),
  });

  res.json({
    ok: true,
    branding: serializeTenantBranding(tenant.branding),
    whiteLabelEnabled: Boolean(tenant.modules.white_label),
    customDomain: tenant.customDomain ?? null,
    portalUrl: buildTenantPortalUrl({
      slug: tenant.slug || tenant.subdomain,
      customDomain: tenant.customDomain,
      requestHost: resolveRequestHost(req),
    }),
  });
}

const TENANT_SCOPED_COLLECTIONS_ON_DELETE = [
  "pharmacyinventories",
  "vendors",
  "purchaseinvoices",
  "purchaseinvoicemedicines",
  "pharmacybills",
  "vendorreturns",
  "consumptionlogs",
  "stocktransfers",
  "websitesyncconfigs",
  "websitesynclogs",
  "counters",
];

export async function deleteTenant(req: Request, res: Response) {
  const actor = requireSuperAdminActor(req, "deleteTenant");
  const { tenantId } = req.params;
  if (!Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(400, "Invalid tenantId.");
  }

  await connectDB();
  const tenantObjId = new Types.ObjectId(tenantId);
  const tenant = await Tenant.findById(tenantObjId).lean();
  if (!tenant) {
    throw new HttpError(404, "Tenant not found.");
  }

  const scope = { tenantId: tenantObjId };
  await Promise.all([
    Branch.deleteMany(scope),
    User.deleteMany({ ...scope, role: { $ne: "SUPER_ADMIN" } }),
    AuditLog.collection.deleteMany(scope),
    Tenant.deleteOne({ _id: tenantObjId }),
  ]);

  if (mongoose.connection.db) {
    for (const collName of TENANT_SCOPED_COLLECTIONS_ON_DELETE) {
      try {
        await mongoose.connection.db.collection(collName).deleteMany(scope);
      } catch {
        // collection may not exist
      }
    }
  }

  await AuditLog.create({
    actorUserId: new Types.ObjectId(actor.userId),
    impersonatedBy: null,
    tenantId: null,
    branchId: null,
    action: "TENANT_DELETED",
    entityType: "Tenant",
    entityId: tenantId,
    metadata: {
      name: tenant.name,
      slug: tenant.slug,
      subdomain: tenant.subdomain,
    },
    ip: getClientIp(req),
  });

  res.json({
    ok: true,
    message: `Tenant "${tenant.name}" and its scoped data have been removed.`,
  });
}
