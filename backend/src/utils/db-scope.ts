import { Types } from "mongoose";
import type { SessionPayload } from "./jwt.js";

/**
 * Enforces multi-tenant (and optional branch-level) isolation on all database queries.
 * Client-supplied `tenantId` or `branchId` keys in `extra` are stripped and replaced
 * exclusively with verified server-side session identifiers.
 */
export function scopedFilter<T extends Record<string, unknown>>(
  session: SessionPayload,
  extra: T = {} as T,
  requireBranch = false
): Record<string, unknown> {
  const safeExtra = { ...extra } as Record<string, unknown>;
  delete safeExtra.tenantId;
  delete safeExtra.branchId;

  const filter: Record<string, unknown> = { ...safeExtra };

  if (session.role !== "SUPER_ADMIN") {
    if (!session.tenantId || !Types.ObjectId.isValid(session.tenantId)) {
      throw new Error("Security violation: Missing valid tenantId in session.");
    }
    filter.tenantId = new Types.ObjectId(session.tenantId);
  } else if (session.tenantId) {
    if (!Types.ObjectId.isValid(session.tenantId)) {
      throw new Error("Security violation: Invalid impersonated tenantId.");
    }
    filter.tenantId = new Types.ObjectId(session.tenantId);
  }

  if (requireBranch) {
    if (!session.branchId || !Types.ObjectId.isValid(session.branchId)) {
      throw new Error("Security violation: Missing valid branchId in session.");
    }
    filter.branchId = new Types.ObjectId(session.branchId);
  }

  return filter;
}
