import type { Request, Response } from "express";
import { Types } from "mongoose";
import { connectDB } from "../config/db.js";
import { scopedFilter } from "../utils/db-scope.js";
import { serializeTenantBranding } from "../utils/tenant-resolver.js";
import { Tenant } from "../models/Tenant.js";
import { Branch } from "../models/Branch.js";
import { User } from "../models/User.js";
import { AuditLog } from "../models/AuditLog.js";
import { PharmacyBill } from "../models/PharmacyBill.js";
import { getIstStartOfDay } from "./pharmacy.controller.js";

async function resolveAuditLogs(
  logs: Array<{
    _id: Types.ObjectId;
    actorUserId?: Types.ObjectId;
    impersonatedBy?: Types.ObjectId | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    ip?: string;
    createdAt: Date;
  }>
) {
  const userIds = Array.from(
    new Set(
      logs
        .flatMap((log) => [
          log.actorUserId?.toString(),
          log.impersonatedBy?.toString(),
        ])
        .filter((id): id is string => Boolean(id))
    )
  );

  const users =
    userIds.length > 0
      ? await User.find({ _id: { $in: userIds } })
          .select("name email role")
          .lean()
      : [];

  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  return logs.map((log) => {
    const actor = log.actorUserId
      ? userMap.get(log.actorUserId.toString())
      : null;
    const impersonator = log.impersonatedBy
      ? userMap.get(log.impersonatedBy.toString())
      : null;

    return {
      id: log._id.toString(),
      createdAt: log.createdAt,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId ?? null,
      ip: log.ip || "",
      actor: actor
        ? {
            name: actor.name,
            email: actor.email,
            role: actor.role,
          }
        : null,
      impersonator: impersonator
        ? {
            name: impersonator.name,
            email: impersonator.email,
          }
        : null,
    };
  });
}

export async function getSuperAdminOverview(req: Request, res: Response) {
  const access = req.access;
  if (!access) {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }

  await connectDB();

  const [
    totalTenants,
    activeTenants,
    activeBranches,
    lockedTenants,
    lockedBranches,
    inactiveUsers,
    tenants,
    branchStatsRaw,
    recentLogs,
  ] = await Promise.all([
    Tenant.countDocuments({}),
    Tenant.countDocuments({ status: "ACTIVE" }),
    Branch.countDocuments({ status: "ACTIVE" }),
    Tenant.countDocuments({ status: { $ne: "ACTIVE" } }),
    Branch.countDocuments({ status: { $ne: "ACTIVE" } }),
    User.countDocuments({ isActive: false }),
    Tenant.find({}).sort({ createdAt: -1 }).limit(25).lean(),
    Branch.aggregate<{ _id: Types.ObjectId; total: number; active: number }>([
      {
        $group: {
          _id: "$tenantId",
          total: { $sum: 1 },
          active: {
            $sum: { $cond: [{ $eq: ["$status", "ACTIVE"] }, 1, 0] },
          },
        },
      },
    ]),
    AuditLog.find({}).sort({ createdAt: -1 }).limit(15).lean(),
  ]);

  const branchCountByTenant = new Map(
    branchStatsRaw.map((entry) => [
      entry._id.toString(),
      { total: entry.total, active: entry.active },
    ])
  );

  const resolvedLogs = await resolveAuditLogs(recentLogs);

  res.json({
    ok: true,
    access,
    stats: {
      totalTenants,
      activeTenants,
      activeBranches,
      lockedAccounts: lockedTenants + lockedBranches + inactiveUsers,
      lockedTenants,
      lockedBranches,
      inactiveUsers,
      auditEventCount: recentLogs.length,
    },
    tenants: tenants.map((t) => {
      const counts = branchCountByTenant.get(t._id.toString()) ?? {
        total: 0,
        active: 0,
      };
      return {
        id: t._id.toString(),
        name: t.name,
        slug: t.slug,
        subdomain: t.subdomain,
        customDomain: t.customDomain ?? null,
        plan: t.plan,
        status: t.status,
        maxSubBranches: t.maxSubBranches,
        whiteLabelEnabled: Boolean(t.modules?.white_label),
        primaryColor: t.branding?.primaryColor ?? "#0F766E",
        branchCounts: counts,
      };
    }),
    recentLogs: resolvedLogs,
  });
}

export async function getHqOverview(req: Request, res: Response) {
  const access = req.access;
  if (!access) {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }

  await connectDB();

  let activeTenantId: string | null = access.tenant?.id ?? null;
  let effectiveScope = req.scopedFilter
    ? req.scopedFilter({})
    : scopedFilter(access.session);
  let isSuperAdminPreview = false;

  if (!activeTenantId && access.session.role === "SUPER_ADMIN") {
    const firstTenant = await Tenant.findOne({ status: "ACTIVE" })
      .sort({ createdAt: 1 })
      .lean();
    if (firstTenant) {
      isSuperAdminPreview = true;
      activeTenantId = firstTenant._id.toString();
      effectiveScope = scopedFilter({
        ...access.session,
        tenantId: activeTenantId,
      });
    }
  }

  if (!activeTenantId) {
    res.json({
      ok: true,
      access,
      tenant: null,
      isSuperAdminPreview: false,
      metrics: {
        totalBranches: 0,
        activeBranches: 0,
        lockedBranches: 0,
        subBranchCount: 0,
        maxSubBranches: 0,
        totalStaff: 0,
        activeStaff: 0,
        enabledModulesCount: 0,
        totalModulesCount: 0,
      },
      branches: [],
      recentAuditLogs: [],
    });
    return;
  }

  const tenantDoc = await Tenant.findById(activeTenantId).lean();
  if (!tenantDoc) {
    res.json({
      ok: true,
      access,
      tenant: null,
      isSuperAdminPreview: false,
      metrics: {
        totalBranches: 0,
        activeBranches: 0,
        lockedBranches: 0,
        subBranchCount: 0,
        maxSubBranches: 0,
        totalStaff: 0,
        activeStaff: 0,
        enabledModulesCount: 0,
        totalModulesCount: 0,
      },
      branches: [],
      recentAuditLogs: [],
    });
    return;
  }

  const [branchesWithStaff, totalStaff, activeStaff, rawAuditLogs] =
    await Promise.all([
      Branch.aggregate<{
        _id: Types.ObjectId;
        tenantId: Types.ObjectId;
        name: string;
        code: string;
        isMainBranch: boolean;
        status: "ACTIVE" | "SUSPENDED" | "LOCKED";
        gstin?: string;
        stateCode?: string;
        drugLicense20B?: string;
        drugLicense21B?: string;
        address?: string;
        phone?: string;
        createdAt: Date;
        staffCount: number;
      }>([
        { $match: effectiveScope },
        { $sort: { isMainBranch: -1, createdAt: 1 } },
        {
          $lookup: {
            from: User.collection.name,
            let: { branchId: "$_id", tenantId: "$tenantId" },
            pipeline: [
              {
                $match: {
                  $expr: {
                    $and: [
                      { $eq: ["$tenantId", "$$tenantId"] },
                      { $eq: ["$branchId", "$$branchId"] },
                    ],
                  },
                },
              },
              { $project: { _id: 1 } },
            ],
            as: "branchStaff",
          },
        },
        {
          $addFields: {
            staffCount: { $size: "$branchStaff" },
          },
        },
        { $project: { branchStaff: 0 } },
      ]),
      User.countDocuments({
        ...effectiveScope,
        role: { $ne: "SUPER_ADMIN" },
      }),
      User.countDocuments({
        ...effectiveScope,
        role: { $ne: "SUPER_ADMIN" },
        isActive: true,
      }),
      AuditLog.find(effectiveScope).sort({ createdAt: -1 }).limit(10).lean(),
    ]);

  const moduleEntries = Object.entries(tenantDoc.modules ?? {});
  const totalModulesCount = moduleEntries.length;
  const enabledModulesCount = moduleEntries.filter(([, val]) =>
    Boolean(val)
  ).length;

  const totalBranches = branchesWithStaff.length;
  const activeBranches = branchesWithStaff.filter(
    (b) => b.status === "ACTIVE"
  ).length;
  const lockedBranches = branchesWithStaff.filter(
    (b) => b.status !== "ACTIVE"
  ).length;
  const subBranchCount = branchesWithStaff.filter(
    (b) => !b.isMainBranch
  ).length;

  const recentAuditLogs = await resolveAuditLogs(rawAuditLogs);

  res.json({
    ok: true,
    access,
    tenant: {
      id: tenantDoc._id.toString(),
      name: tenantDoc.name,
      slug: tenantDoc.slug,
      subdomain: tenantDoc.subdomain,
      customDomain: tenantDoc.customDomain ?? null,
      plan: tenantDoc.plan,
      status: tenantDoc.status,
      lockReason: tenantDoc.lockReason ?? null,
      maxSubBranches: tenantDoc.maxSubBranches,
      modules: {
        white_label: Boolean(tenantDoc.modules?.white_label),
        pos_billing: Boolean(tenantDoc.modules?.pos_billing),
        multi_branch: Boolean(tenantDoc.modules?.multi_branch),
        stock_transfer: Boolean(tenantDoc.modules?.stock_transfer),
        gst_reports: Boolean(tenantDoc.modules?.gst_reports),
        whatsapp_alerts: Boolean(tenantDoc.modules?.whatsapp_alerts),
        schedule_h1_register: Boolean(tenantDoc.modules?.schedule_h1_register),
      },
      branding: serializeTenantBranding(tenantDoc.branding),
      createdAt: tenantDoc.createdAt,
    },
    isSuperAdminPreview,
    metrics: {
      totalBranches,
      activeBranches,
      lockedBranches,
      subBranchCount,
      maxSubBranches: tenantDoc.maxSubBranches,
      totalStaff,
      activeStaff,
      enabledModulesCount,
      totalModulesCount,
    },
    branches: branchesWithStaff.map((b) => ({
      id: b._id.toString(),
      tenantId: b.tenantId.toString(),
      name: b.name,
      code: b.code,
      isMainBranch: b.isMainBranch,
      status: b.status,
      gstin: b.gstin ?? "",
      stateCode: b.stateCode ?? "",
      drugLicense20B: b.drugLicense20B ?? "",
      drugLicense21B: b.drugLicense21B ?? "",
      address: b.address ?? "",
      phone: b.phone ?? "",
      staffCount: b.staffCount,
      createdAt: b.createdAt,
    })),
    recentAuditLogs,
  });
}

export async function getBranchOverview(req: Request, res: Response) {
  const access = req.access;
  if (!access) {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }

  if (!access.tenant || !access.branch) {
    res.json({
      ok: true,
      access,
      tenant: access.tenant,
      branch: null,
      metrics: {
        branchStaffCount: 0,
        totalBranchStaff: 0,
        unlockedModulesCount: 0,
        totalModulesCount: 0,
        todayInvoiceCount: 0,
        todaySalesPaise: 0,
      },
      staff: [],
      recentAuditLogs: [],
    });
    return;
  }

  await connectDB();

  const branchObjectId = new Types.ObjectId(access.branch.id);
  const tenantObjectId = new Types.ObjectId(access.tenant.id);

  const strictBranchScope = access.session.branchId
    ? req.scopedFilter
      ? req.scopedFilter({}, true)
      : scopedFilter(access.session, {}, true)
    : {
        tenantId: tenantObjectId,
        branchId: branchObjectId,
      };

  const istTodayStart = getIstStartOfDay();

  const [branchDoc, staffDocs, rawAuditLogs, todaySalesAgg] = await Promise.all([
    Branch.findOne({ _id: branchObjectId, tenantId: tenantObjectId }).lean(),
    User.find({
      ...strictBranchScope,
      role: { $ne: "SUPER_ADMIN" },
    })
      .select("-passwordHash")
      .sort({ createdAt: 1 })
      .lean(),
    AuditLog.find(strictBranchScope)
      .sort({ createdAt: -1 })
      .limit(10)
      .lean(),
    PharmacyBill.aggregate<{
      todayInvoiceCount: number;
      todaySalesTotal: number;
    }>([
      {
        $match: {
          tenantId: tenantObjectId,
          branchId: branchObjectId,
          createdAt: { $gte: istTodayStart },
        },
      },
      {
        $group: {
          _id: null,
          todayInvoiceCount: { $sum: 1 },
          todaySalesTotal: { $sum: "$grandTotal" },
        },
      },
    ]),
  ]);

  const moduleEntries = Object.entries(access.tenant.modules ?? {});
  const totalModulesCount = moduleEntries.length;
  const unlockedModulesCount = moduleEntries.filter(([, val]) =>
    Boolean(val)
  ).length;

  const branchStaffCount = staffDocs.filter((u) => u.isActive).length;
  const recentAuditLogs = await resolveAuditLogs(rawAuditLogs);
  const todayStats = todaySalesAgg[0] ?? {
    todayInvoiceCount: 0,
    todaySalesTotal: 0,
  };

  res.json({
    ok: true,
    access,
    tenant: {
      id: access.tenant.id,
      name: access.tenant.name,
      subdomain: access.tenant.subdomain,
      customDomain: access.tenant.customDomain ?? null,
      plan: access.tenant.plan,
      status: access.tenant.status,
      branding: access.tenant.branding,
      modules: access.tenant.modules,
    },
    branch: branchDoc
      ? {
          id: branchDoc._id.toString(),
          tenantId: branchDoc.tenantId.toString(),
          name: branchDoc.name,
          code: branchDoc.code,
          isMainBranch: branchDoc.isMainBranch,
          status: branchDoc.status,
          gstin: branchDoc.gstin ?? "",
          stateCode: branchDoc.stateCode ?? "",
          drugLicense20B: branchDoc.drugLicense20B ?? "",
          drugLicense21B: branchDoc.drugLicense21B ?? "",
          address: branchDoc.address ?? "",
          phone: branchDoc.phone ?? "",
          createdAt: branchDoc.createdAt,
        }
      : access.branch,
    metrics: {
      branchStaffCount,
      totalBranchStaff: staffDocs.length,
      unlockedModulesCount,
      totalModulesCount,
      todayInvoiceCount: todayStats.todayInvoiceCount,
      todaySalesPaise: Math.round(todayStats.todaySalesTotal * 100),
      todaySalesTotal: todayStats.todaySalesTotal,
    },
    staff: staffDocs.map((u) => ({
      id: u._id.toString(),
      name: u.name,
      email: u.email,
      role: u.role,
      isActive: u.isActive,
      lastLoginAt: u.lastLoginAt ?? null,
    })),
    recentAuditLogs,
  });
}
