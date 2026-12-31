import type { NextFunction, Request, Response } from "express";
import { Types } from "mongoose";
import { connectDB } from "../config/db.js";
import {
  getRoleHomePath,
  isBranchScopedRole,
  type UserRole,
} from "../utils/jwt.js";
import { scopedFilter } from "../utils/db-scope.js";
import { serializeTenantBranding } from "../utils/tenant-resolver.js";
import { User } from "../models/User.js";
import { Tenant, type TenantModuleKey } from "../models/Tenant.js";
import { Branch, type BranchStatus } from "../models/Branch.js";
import {
  resolveRequestSession,
  type AccessBranch,
  type AccessTenant,
  type AccessUser,
} from "./auth.middleware.js";

export interface RequireAccessOptions {
  allowedRoles: UserRole[];
  requiredModule?: TenantModuleKey;
  requireActiveBranch?: boolean;
}

function serializeBranch(doc: {
  _id: Types.ObjectId;
  tenantId: Types.ObjectId;
  name: string;
  code: string;
  isMainBranch: boolean;
  status: BranchStatus;
  pharmacyRegistrationNumber?: string;
  gstin?: string;
  stateCode?: string;
  drugLicense20B?: string;
  drugLicense21B?: string;
  address?: string;
  phone?: string;
}): AccessBranch {
  return {
    id: doc._id.toString(),
    tenantId: doc.tenantId.toString(),
    name: doc.name,
    code: doc.code,
    isMainBranch: doc.isMainBranch,
    status: doc.status,
    pharmacyRegistrationNumber: doc.pharmacyRegistrationNumber ?? "",
    gstin: doc.gstin ?? "",
    stateCode: doc.stateCode ?? "",
    drugLicense20B: doc.drugLicense20B ?? "",
    drugLicense21B: doc.drugLicense21B ?? "",
    address: doc.address ?? "",
    phone: doc.phone ?? "",
  };
}

function serializeTenant(doc: {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  subdomain: string;
  customDomain?: string;
  status: "ACTIVE" | "SUSPENDED" | "LOCKED";
  lockReason?: string | null;
  plan: "STARTER" | "GROWTH" | "ENTERPRISE";
  maxSubBranches: number;
  modules?: Partial<AccessTenant["modules"]>;
  branding?: Partial<AccessTenant["branding"]>;
}): AccessTenant {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    subdomain: doc.subdomain,
    customDomain: doc.customDomain,
    status: doc.status,
    lockReason: doc.lockReason ?? null,
    plan: doc.plan,
    maxSubBranches: doc.maxSubBranches,
    modules: {
      white_label: Boolean(doc.modules?.white_label),
      pos_billing: Boolean(doc.modules?.pos_billing),
      multi_branch: Boolean(doc.modules?.multi_branch),
      stock_transfer: Boolean(doc.modules?.stock_transfer),
      gst_reports: Boolean(doc.modules?.gst_reports),
      whatsapp_alerts: Boolean(doc.modules?.whatsapp_alerts),
      schedule_h1_register: Boolean(doc.modules?.schedule_h1_register),
    },
    branding: serializeTenantBranding(doc.branding),
  };
}

export function requireAccess(options: RequireAccessOptions) {
  const { allowedRoles, requiredModule, requireActiveBranch = false } = options;
  const isSuperAdminOnlyGuard =
    allowedRoles.length === 1 && allowedRoles[0] === "SUPER_ADMIN";
  const unauthLoginPath = isSuperAdminOnlyGuard
    ? "/super-admin/login"
    : "/login";

  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      // 1. Valid authenticated session + Role match
      let session = req.session;
      if (!session) {
        const resolved = await resolveRequestSession(req);
        if (!resolved.session) {
          const error =
            resolved.candidateCount === 0
              ? "Unauthorized: no session cookie received."
              : "Unauthorized: session token invalid or expired. Please log in again.";
          res.status(401).json({
            ok: false,
            error,
            redirectTo: unauthLoginPath,
          });
          return;
        }
        session = resolved.session;
      }

      if (!allowedRoles.includes(session.role)) {
        res.status(403).json({
          ok: false,
          error: "Forbidden for your role.",
          redirectTo: getRoleHomePath(session.role),
        });
        return;
      }

      await connectDB();

      if (!Types.ObjectId.isValid(session.userId)) {
        res.status(401).json({
          ok: false,
          error: "Invalid user identifier in session.",
          redirectTo: unauthLoginPath,
        });
        return;
      }

      const userDoc = await User.findById(session.userId).lean();
      if (!userDoc) {
        res.status(401).json({
          ok: false,
          error: "User account no longer exists.",
          redirectTo: unauthLoginPath,
        });
        return;
      }

      if (!userDoc.isActive) {
        const reason = "This user account has been deactivated by an administrator.";
        res.status(403).json({
          ok: false,
          locked: true,
          scope: "user",
          status: "SUSPENDED",
          error: reason,
          redirectTo: `/locked?scope=user&status=SUSPENDED&reason=${encodeURIComponent(
            reason
          )}`,
        });
        return;
      }

      if (!allowedRoles.includes(userDoc.role)) {
        res.status(403).json({
          ok: false,
          error: "Role mismatch.",
          redirectTo: getRoleHomePath(userDoc.role),
        });
        return;
      }

      const user: AccessUser = {
        id: userDoc._id.toString(),
        name: userDoc.name,
        email: userDoc.email,
        role: userDoc.role,
        tenantId: userDoc.tenantId ? userDoc.tenantId.toString() : null,
        branchId: userDoc.branchId ? userDoc.branchId.toString() : null,
        isActive: userDoc.isActive,
        lastLoginAt: userDoc.lastLoginAt ?? null,
      };

      // 2. Tenant exists and status === "ACTIVE"
      const effectiveTenantId = session.tenantId ?? user.tenantId;
      let tenant: AccessTenant | null = null;

      const mustHaveTenant =
        user.role !== "SUPER_ADMIN" ||
        Boolean(effectiveTenantId) ||
        Boolean(requiredModule);

      if (mustHaveTenant) {
        if (!effectiveTenantId || !Types.ObjectId.isValid(effectiveTenantId)) {
          const reason = "No tenant context is associated with this account.";
          res.status(403).json({
            ok: false,
            locked: true,
            scope: "tenant",
            status: "LOCKED",
            error: reason,
            redirectTo: `/locked?scope=tenant&status=LOCKED&reason=${encodeURIComponent(
              reason
            )}`,
          });
          return;
        }

        const tenantDoc = await Tenant.findById(effectiveTenantId).lean();
        if (!tenantDoc) {
          const reason = "Tenant record could not be found.";
          res.status(403).json({
            ok: false,
            locked: true,
            scope: "tenant",
            status: "LOCKED",
            error: reason,
            redirectTo: `/locked?scope=tenant&status=LOCKED&reason=${encodeURIComponent(
              reason
            )}`,
          });
          return;
        }

        if (tenantDoc.status !== "ACTIVE") {
          const supportPhone = tenantDoc.branding?.supportPhone?.trim() || "";
          const params = new URLSearchParams({
            scope: "tenant",
            status: tenantDoc.status,
          });
          if (tenantDoc.lockReason) {
            params.set("reason", tenantDoc.lockReason);
          }
          if (supportPhone) {
            params.set("supportPhone", supportPhone);
          }
          res.status(403).json({
            ok: false,
            locked: true,
            scope: "tenant",
            status: tenantDoc.status,
            lockReason: tenantDoc.lockReason ?? null,
            supportPhone: supportPhone || null,
            error:
              tenantDoc.lockReason ??
              `Tenant is currently ${tenantDoc.status.toLowerCase()}.`,
            redirectTo: `/locked?${params.toString()}`,
          });
          return;
        }

        tenant = serializeTenant(tenantDoc);
      }

      // 3. If requiredModule is specified, verify tenant.modules[requiredModule] === true
      if (requiredModule) {
        if (!tenant || tenant.modules[requiredModule] !== true) {
          const reason = `The ${requiredModule.replace(
            /_/g,
            " "
          )} module is not enabled on your current subscription plan.`;
          const params = new URLSearchParams({
            scope: "module",
            status: "LOCKED",
            module: requiredModule,
            reason,
          });
          if (tenant?.branding.supportPhone) {
            params.set("supportPhone", tenant.branding.supportPhone);
          }
          res.status(403).json({
            ok: false,
            locked: true,
            scope: "module",
            status: "LOCKED",
            module: requiredModule,
            lockReason: reason,
            supportPhone: tenant?.branding.supportPhone || null,
            error: reason,
            redirectTo: `/locked?${params.toString()}`,
          });
          return;
        }
      }

      // 4. If requireActiveBranch is true, verify Branch belongs to tenantId and status === "ACTIVE"
      let branch: AccessBranch | null = null;
      const effectiveBranchId = session.branchId ?? user.branchId;

      if (requireActiveBranch) {
        if (user.role === "SUPER_ADMIN" && !tenant) {
          const fallbackBranch = await Branch.findOne({ status: "ACTIVE" })
            .sort({ isMainBranch: -1, createdAt: 1 })
            .lean();

          if (fallbackBranch) {
            const ownerTenant = await Tenant.findById(fallbackBranch.tenantId).lean();
            if (ownerTenant && ownerTenant.status === "ACTIVE") {
              tenant = serializeTenant(ownerTenant);
              branch = serializeBranch(fallbackBranch);
            }
          }
        } else if (tenant) {
          let branchDoc = null;

          if (effectiveBranchId && Types.ObjectId.isValid(effectiveBranchId)) {
            branchDoc = await Branch.findOne({
              _id: effectiveBranchId,
              tenantId: new Types.ObjectId(tenant.id),
            }).lean();
          } else if (!isBranchScopedRole(user.role)) {
            branchDoc = await Branch.findOne({
              tenantId: new Types.ObjectId(tenant.id),
              isMainBranch: true,
            }).lean();

            if (!branchDoc) {
              branchDoc = await Branch.findOne({
                tenantId: new Types.ObjectId(tenant.id),
              })
                .sort({ createdAt: 1 })
                .lean();
            }
          }

          if (!branchDoc) {
            const reason = "Assigned pharmacy branch could not be verified.";
            res.status(403).json({
              ok: false,
              locked: true,
              scope: "branch",
              status: "LOCKED",
              error: reason,
              redirectTo: `/locked?scope=branch&status=LOCKED&reason=${encodeURIComponent(
                reason
              )}`,
            });
            return;
          }

          if (branchDoc.status !== "ACTIVE") {
            const reason = `Branch ${branchDoc.code} (${branchDoc.name}) is currently ${branchDoc.status.toLowerCase()}.`;
            const params = new URLSearchParams({
              scope: "branch",
              status: branchDoc.status,
              reason,
            });
            if (tenant.branding.supportPhone) {
              params.set("supportPhone", tenant.branding.supportPhone);
            }
            res.status(403).json({
              ok: false,
              locked: true,
              scope: "branch",
              status: branchDoc.status,
              lockReason: reason,
              supportPhone: tenant.branding.supportPhone || null,
              error: reason,
              redirectTo: `/locked?${params.toString()}`,
            });
            return;
          }

          branch = serializeBranch(branchDoc);
        }
      } else if (
        tenant &&
        effectiveBranchId &&
        Types.ObjectId.isValid(effectiveBranchId)
      ) {
        const branchDoc = await Branch.findOne({
          _id: effectiveBranchId,
          tenantId: new Types.ObjectId(tenant.id),
        }).lean();
        if (branchDoc) {
          branch = serializeBranch(branchDoc);
        }
      }

      let impersonatorName: string | null = null;
      if (
        session.impersonatedBy &&
        Types.ObjectId.isValid(session.impersonatedBy)
      ) {
        const impersonatorDoc = await User.findById(session.impersonatedBy)
          .select("name")
          .lean();
        impersonatorName = impersonatorDoc?.name ?? null;
      }

      req.session = session;
      req.sessionUser = session;
      req.access = {
        session,
        user,
        tenant,
        branch,
        impersonatorName,
      };
      req.scopedFilter = <T extends Record<string, unknown>>(
        extra: T = {} as T,
        requireBranchFlag = false
      ) => scopedFilter(session, extra, requireBranchFlag);
      next();
    } catch (err) {
      next(err);
    }
  };
}
