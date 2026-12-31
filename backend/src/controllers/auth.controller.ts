import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { Types } from "mongoose";
import { z } from "zod";
import { connectDB } from "../config/db.js";
import {
  SESSION_COOKIE_NAME,
  buildSessionCookieOptions,
  getRoleHomePath,
  isBranchScopedRole,
  signSessionToken,
} from "../utils/jwt.js";
import {
  getDefaultBranding,
  parseTenantHost,
  resolveTenantContext,
  serializeTenantBranding,
} from "../utils/tenant-resolver.js";
import { resolveRequestSession } from "../middleware/auth.middleware.js";
import { User } from "../models/User.js";
import { Tenant } from "../models/Tenant.js";
import { Branch } from "../models/Branch.js";
import { AuditLog } from "../models/AuditLog.js";

const loginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
  tenantSlug: z.string().trim().max(100).optional(),
  portalMode: z.enum(["super_admin", "tenant"]).optional(),
});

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

function buildLockedRedirectUrl(
  params: URLSearchParams,
  slug?: string | null,
  usedPathPortal?: boolean
): string {
  const basePath =
    usedPathPortal && slug ? `/${encodeURIComponent(slug)}/locked` : "/locked";
  return `${basePath}?${params.toString()}`;
}

async function performPortalLogin(
  req: Request,
  res: Response,
  forcedPortalMode?: "super_admin" | "tenant"
) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Invalid credentials.";
    res.status(400).json({ ok: false, error: firstIssue });
    return;
  }

  const effectivePortalMode =
    forcedPortalMode ?? parsed.data.portalMode ?? "tenant";
  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;

  const tenantHost =
    (typeof req.headers["x-tenant-host"] === "string"
      ? req.headers["x-tenant-host"]
      : undefined) ??
    req.headers.host ??
    "";
  const headerTenantSlug =
    typeof req.headers["x-tenant-slug"] === "string"
      ? req.headers["x-tenant-slug"]
      : undefined;
  const rawTenantSlug = parsed.data.tenantSlug || headerTenantSlug || "";

  await connectDB();

  let hostContext: Awaited<ReturnType<typeof resolveTenantContext>> | null =
    null;

  if (effectivePortalMode === "tenant") {
    hostContext = await resolveTenantContext({
      rawHost: tenantHost,
      rawSlug: rawTenantSlug,
    });

    if (!hostContext.tenant) {
      res.status(403).json({
        ok: false,
        error: hostContext.tenantNotFound
          ? "Pharmacy portal not found. Verify your organization workspace URL."
          : "No pharmacy workspace selected. Use your pharmacy portal URL (/<slug>/login) to sign in.",
      });
      return;
    }
  }

  const usedPathPortal =
    effectivePortalMode === "tenant" &&
    Boolean(rawTenantSlug) &&
    parseTenantHost(tenantHost).kind === "root";

  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user) {
    res.status(401).json({ ok: false, error: "Invalid email or password." });
    return;
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    res.status(401).json({ ok: false, error: "Invalid email or password." });
    return;
  }

  if (effectivePortalMode === "super_admin") {
    if (user.role !== "SUPER_ADMIN") {
      res.status(403).json({
        ok: false,
        error:
          "Access denied. Pharmacy users must sign in via their organization portal URL.",
      });
      return;
    }
  } else {
    if (user.role === "SUPER_ADMIN") {
      res.status(403).json({
        ok: false,
        error:
          "Super Administrators must sign in at the dedicated Super Admin portal.",
      });
      return;
    }
    if (
      !hostContext?.tenant ||
      user.tenantId?.toString() !== hostContext.tenant.id
    ) {
      res.status(403).json({
        ok: false,
        error: "This account is not authorized for this pharmacy portal.",
      });
      return;
    }
  }

  if (!user.isActive) {
    const reason = "This user account has been deactivated by an administrator.";
    const params = new URLSearchParams({
      scope: "user",
      status: "SUSPENDED",
      reason,
    });
    res.status(403).json({
      ok: false,
      locked: true,
      status: "SUSPENDED",
      error: "Your user account has been deactivated.",
      redirectTo: buildLockedRedirectUrl(
        params,
        hostContext?.tenant?.slug,
        usedPathPortal
      ),
    });
    return;
  }

  if (user.role !== "SUPER_ADMIN") {
    if (!user.tenantId) {
      const reason = "No pharmacy tenant is linked to this account.";
      const params = new URLSearchParams({
        scope: "tenant",
        status: "LOCKED",
        reason,
      });
      res.status(403).json({
        ok: false,
        locked: true,
        status: "LOCKED",
        error: reason,
        redirectTo: buildLockedRedirectUrl(
          params,
          hostContext?.tenant?.slug,
          usedPathPortal
        ),
      });
      return;
    }

    const tenant = await Tenant.findById(user.tenantId).lean();
    if (!tenant) {
      const reason = "Pharmacy tenant record could not be located.";
      const params = new URLSearchParams({
        scope: "tenant",
        status: "LOCKED",
        reason,
      });
      res.status(403).json({
        ok: false,
        locked: true,
        status: "LOCKED",
        error: "Pharmacy tenant record not found.",
        redirectTo: buildLockedRedirectUrl(
          params,
          hostContext?.tenant?.slug,
          usedPathPortal
        ),
      });
      return;
    }

    if (tenant.status !== "ACTIVE") {
      const supportPhone = tenant.branding?.supportPhone?.trim() || "";
      const params = new URLSearchParams({
        scope: "tenant",
        status: tenant.status,
      });
      if (tenant.lockReason) {
        params.set("reason", tenant.lockReason);
      }
      if (supportPhone) {
        params.set("supportPhone", supportPhone);
      }
      res.status(403).json({
        ok: false,
        locked: true,
        scope: "tenant",
        status: tenant.status,
        lockReason: tenant.lockReason ?? null,
        supportPhone: supportPhone || null,
        error:
          tenant.lockReason ??
          `Organization account is currently ${tenant.status.toLowerCase()}.`,
        redirectTo: buildLockedRedirectUrl(
          params,
          tenant.slug,
          usedPathPortal
        ),
      });
      return;
    }

    if (isBranchScopedRole(user.role) || user.branchId) {
      if (!user.branchId) {
        const reason = "No pharmacy branch is assigned to this account.";
        const params = new URLSearchParams({
          scope: "branch",
          status: "LOCKED",
          reason,
        });
        if (tenant.branding?.supportPhone) {
          params.set("supportPhone", tenant.branding.supportPhone);
        }
        res.status(403).json({
          ok: false,
          locked: true,
          scope: "branch",
          status: "LOCKED",
          lockReason: reason,
          supportPhone: tenant.branding?.supportPhone || null,
          error: reason,
          redirectTo: buildLockedRedirectUrl(
            params,
            tenant.slug,
            usedPathPortal
          ),
        });
        return;
      }

      const branch = await Branch.findOne({
        _id: user.branchId,
        tenantId: tenant._id,
      }).lean();

      if (!branch || branch.status !== "ACTIVE") {
        const branchStatus = branch?.status ?? "LOCKED";
        const reason = branch
          ? `Branch ${branch.code} (${branch.name}) is currently ${branch.status.toLowerCase()}.`
          : "Assigned branch could not be verified.";
        const params = new URLSearchParams({
          scope: "branch",
          status: branchStatus,
          reason,
        });
        if (tenant.branding?.supportPhone) {
          params.set("supportPhone", tenant.branding.supportPhone);
        }
        res.status(403).json({
          ok: false,
          locked: true,
          scope: "branch",
          status: branchStatus,
          lockReason: reason,
          supportPhone: tenant.branding?.supportPhone || null,
          error: reason,
          redirectTo: buildLockedRedirectUrl(
            params,
            tenant.slug,
            usedPathPortal
          ),
        });
        return;
      }
    }
  }

  user.lastLoginAt = new Date();
  await user.save();

  await AuditLog.create({
    actorUserId: user._id,
    impersonatedBy: null,
    tenantId: user.tenantId ?? null,
    branchId: user.branchId ?? null,
    action: "USER_LOGIN",
    entityType: "User",
    entityId: user._id.toString(),
    metadata: {
      email: user.email,
      role: user.role,
      portalMode: effectivePortalMode,
      host: tenantHost || "direct",
      ...(hostContext?.tenant ? { tenantSlug: hostContext.tenant.slug } : {}),
    },
    ip: getClientIp(req),
  });

  const token = await signSessionToken({
    userId: user._id.toString(),
    email: user.email,
    name: user.name,
    role: user.role,
    tenantId: user.tenantId ? user.tenantId.toString() : null,
    branchId: user.branchId ? user.branchId.toString() : null,
    impersonatedBy: null,
  });

  const redirectTo = getRoleHomePath(user.role);
  res.cookie(
    SESSION_COOKIE_NAME,
    token,
    buildSessionCookieOptions(isSecureCookie(req))
  );

  res.json({
    ok: true,
    redirectTo,
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
    },
  });
}

export async function login(req: Request, res: Response) {
  return performPortalLogin(req, res);
}

export async function loginSuperAdmin(req: Request, res: Response) {
  return performPortalLogin(req, res, "super_admin");
}

export async function logout(req: Request, res: Response) {
  const { session } = await resolveRequestSession(req);

  if (session && Types.ObjectId.isValid(session.userId)) {
    try {
      await connectDB();
      await AuditLog.create({
        actorUserId: new Types.ObjectId(session.userId),
        impersonatedBy:
          session.impersonatedBy && Types.ObjectId.isValid(session.impersonatedBy)
            ? new Types.ObjectId(session.impersonatedBy)
            : null,
        tenantId:
          session.tenantId && Types.ObjectId.isValid(session.tenantId)
            ? new Types.ObjectId(session.tenantId)
            : null,
        branchId:
          session.branchId && Types.ObjectId.isValid(session.branchId)
            ? new Types.ObjectId(session.branchId)
            : null,
        action: "USER_LOGOUT",
        entityType: "User",
        entityId: session.userId,
        metadata: { email: session.email, role: session.role },
        ip: getClientIp(req),
      });
    } catch {
      // Logout must still succeed even if audit write fails
    }
  }

  const clearBaseOptions = {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: isSecureCookie(req),
  };
  res.clearCookie(SESSION_COOKIE_NAME, clearBaseOptions);
  const hostHeader = String(
    req.headers["x-tenant-host"] ?? req.headers.host ?? ""
  )
    .split(":")[0]
    ?.trim()
    .toLowerCase();
  if (
    hostHeader === "localhost" ||
    hostHeader.endsWith(".localhost") ||
    hostHeader === "127.0.0.1"
  ) {
    res.clearCookie(SESSION_COOKIE_NAME, {
      ...clearBaseOptions,
      domain: ".localhost",
    });
    res.clearCookie(SESSION_COOKIE_NAME, {
      ...clearBaseOptions,
      domain: "localhost",
    });
  }

  let logoutRedirect = "/login";
  const rawHostForLogout = String(
    req.headers["x-tenant-host"] ?? req.headers.host ?? ""
  );
  const parsedLogoutHost = parseTenantHost(rawHostForLogout);

  if (session?.role === "SUPER_ADMIN" && !session.impersonatedBy) {
    logoutRedirect = "/super-admin/login";
  } else if (
    parsedLogoutHost.kind === "root" &&
    session?.tenantId &&
    Types.ObjectId.isValid(session.tenantId)
  ) {
    try {
      await connectDB();
      const tDoc = await Tenant.findById(session.tenantId)
        .select("slug")
        .lean();
      if (tDoc?.slug) {
        logoutRedirect = `/${encodeURIComponent(tDoc.slug)}/login`;
      }
    } catch {
      logoutRedirect = "/login";
    }
  }

  const accept = req.headers.accept ?? "";
  const isJsonClient =
    req.headers["x-requested-with"] === "fetch" ||
    (accept.includes("application/json") && !accept.includes("text/html"));

  if (isJsonClient) {
    res.json({ ok: true, redirectTo: logoutRedirect });
    return;
  }

  res.redirect(303, logoutRedirect);
}

export async function me(req: Request, res: Response) {
  const session = req.session ?? req.sessionUser;
  if (!session || !Types.ObjectId.isValid(session.userId)) {
    res.status(401).json({
      ok: false,
      error: "Unauthorized: authenticated session missing on /auth/me.",
    });
    return;
  }

  await connectDB();

  const user = await User.findById(session.userId).lean();
  if (!user || !user.isActive) {
    res.status(401).json({ ok: false, error: "Account inactive" });
    return;
  }

  const effectiveTenantId = session.tenantId ?? user.tenantId?.toString() ?? null;
  const effectiveBranchId = session.branchId ?? user.branchId?.toString() ?? null;

  const tenant =
    effectiveTenantId && Types.ObjectId.isValid(effectiveTenantId)
      ? await Tenant.findById(effectiveTenantId).lean()
      : null;

  const branch =
    tenant && effectiveBranchId && Types.ObjectId.isValid(effectiveBranchId)
      ? await Branch.findOne({
          _id: effectiveBranchId,
          tenantId: tenant._id,
        }).lean()
      : null;

  const whiteLabelEnabled = Boolean(tenant?.modules?.white_label);
  const defaults = getDefaultBranding();
  const branding =
    tenant && whiteLabelEnabled
      ? serializeTenantBranding(tenant.branding)
      : tenant
        ? {
            ...defaults,
            displayName: tenant.name,
            supportPhone: tenant.branding?.supportPhone?.trim() || "",
          }
        : defaults;

  res.json({
    ok: true,
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt ?? null,
    },
    impersonatedBy: session.impersonatedBy ?? null,
    tenant: tenant
      ? {
          id: tenant._id.toString(),
          name: tenant.name,
          slug: tenant.slug,
          subdomain: tenant.subdomain,
          customDomain: tenant.customDomain ?? null,
          status: tenant.status,
          plan: tenant.plan,
          maxSubBranches: tenant.maxSubBranches,
        }
      : null,
    branding,
    modules: tenant?.modules ?? null,
    branch: branch
      ? {
          id: branch._id.toString(),
          name: branch.name,
          code: branch.code,
          isMainBranch: branch.isMainBranch,
          status: branch.status,
          pharmacyRegistrationNumber: branch.pharmacyRegistrationNumber ?? "",
          gstin: branch.gstin,
          stateCode: branch.stateCode,
          drugLicense20B: branch.drugLicense20B,
          drugLicense21B: branch.drugLicense21B,
          address: branch.address,
          phone: branch.phone,
        }
      : null,
  });
}

export async function exitImpersonation(req: Request, res: Response) {
  const session = req.session ?? req.sessionUser;
  if (!session) {
    res.status(401).json({
      ok: false,
      error: "Unauthorized: authenticated session missing on /auth/exit-impersonation.",
    });
    return;
  }

  if (!session.impersonatedBy || !Types.ObjectId.isValid(session.impersonatedBy)) {
    res.status(400).json({
      ok: false,
      error: "Current session is not in impersonation mode.",
    });
    return;
  }

  await connectDB();

  const superAdmin = await User.findById(session.impersonatedBy).lean();
  if (!superAdmin || superAdmin.role !== "SUPER_ADMIN" || !superAdmin.isActive) {
    res.status(403).json({
      ok: false,
      error: "Original Super Admin account is inactive or no longer authorized.",
    });
    return;
  }

  await AuditLog.create({
    actorUserId: Types.ObjectId.isValid(session.userId)
      ? new Types.ObjectId(session.userId)
      : superAdmin._id,
    impersonatedBy: superAdmin._id,
    tenantId:
      session.tenantId && Types.ObjectId.isValid(session.tenantId)
        ? new Types.ObjectId(session.tenantId)
        : null,
    branchId:
      session.branchId && Types.ObjectId.isValid(session.branchId)
        ? new Types.ObjectId(session.branchId)
        : null,
    action: "IMPERSONATION_ENDED",
    entityType: "User",
    entityId: session.userId,
    metadata: {
      exitedFromRole: session.role,
      exitedFromEmail: session.email,
      superAdminEmail: superAdmin.email,
    },
    ip: getClientIp(req),
  });

  const cleanToken = await signSessionToken({
    userId: superAdmin._id.toString(),
    email: superAdmin.email,
    name: superAdmin.name,
    role: "SUPER_ADMIN",
    tenantId: null,
    branchId: null,
    impersonatedBy: null,
  });

  res.cookie(
    SESSION_COOKIE_NAME,
    cleanToken,
    buildSessionCookieOptions(isSecureCookie(req))
  );

  res.json({
    ok: true,
    redirectTo: "/super-admin",
  });
}
