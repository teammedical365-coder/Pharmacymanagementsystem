import type { Request } from "express";
import { type ClientSession, Types } from "mongoose";
import { AuditLog } from "../models/AuditLog.js";
import { HttpError } from "../middleware/error.middleware.js";

export function getClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0]?.trim() ?? "";
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0]?.trim() ?? "";
  }
  return req.ip ?? "";
}

export function requireHqTenantIds(req: Request): {
  userId: string;
  tenantId: string;
  impersonatedBy: string | null;
} {
  const session = req.sessionUser ?? req.session;
  if (!session || !Types.ObjectId.isValid(session.userId)) {
    throw new HttpError(401, "Unauthorized: valid session required.");
  }

  const tenantId = session.tenantId;
  if (!tenantId || !Types.ObjectId.isValid(tenantId)) {
    throw new HttpError(
      400,
      "Tenant context is required for HQ operations. Impersonate an active tenant from Super Admin first."
    );
  }

  return {
    userId: session.userId,
    tenantId,
    impersonatedBy:
      session.impersonatedBy && Types.ObjectId.isValid(session.impersonatedBy)
        ? session.impersonatedBy
        : null,
  };
}

export function requireBranchOperationIds(req: Request): {
  userId: string;
  tenantId: string;
  branchId: string;
  impersonatedBy: string | null;
} {
  const access = req.access;
  if (!access || !Types.ObjectId.isValid(access.user.id)) {
    throw new HttpError(401, "Unauthorized: valid session required.");
  }
  if (!access.tenant || !Types.ObjectId.isValid(access.tenant.id)) {
    throw new HttpError(400, "Tenant context is required for branch operations.");
  }
  if (!access.branch || !Types.ObjectId.isValid(access.branch.id)) {
    throw new HttpError(400, "Active branch context is required.");
  }

  const impersonatedBy =
    access.session.impersonatedBy &&
    Types.ObjectId.isValid(access.session.impersonatedBy)
      ? access.session.impersonatedBy
      : null;

  return {
    userId: access.user.id,
    tenantId: access.tenant.id,
    branchId: access.branch.id,
    impersonatedBy,
  };
}

export async function writeHqAuditLog(params: {
  req: Request;
  action: string;
  entityType: string;
  entityId?: string | null;
  branchId?: Types.ObjectId | string | null;
  metadata?: Record<string, unknown>;
  session?: ClientSession;
}): Promise<void> {
  const { userId, tenantId, impersonatedBy } = requireHqTenantIds(params.req);

  const resolvedBranchId =
    params.branchId instanceof Types.ObjectId
      ? params.branchId
      : params.branchId && Types.ObjectId.isValid(params.branchId)
        ? new Types.ObjectId(params.branchId)
        : null;

  const doc = {
    actorUserId: new Types.ObjectId(userId),
    impersonatedBy: impersonatedBy ? new Types.ObjectId(impersonatedBy) : null,
    tenantId: new Types.ObjectId(tenantId),
    branchId: resolvedBranchId,
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId ?? null,
    metadata: params.metadata ?? {},
    ip: getClientIp(params.req),
  };

  if (params.session) {
    await AuditLog.create([doc], { session: params.session });
  } else {
    await AuditLog.create(doc);
  }
}

export async function writeBranchAuditLog(params: {
  req: Request;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  session?: ClientSession;
}): Promise<void> {
  const { userId, tenantId, branchId, impersonatedBy } =
    requireBranchOperationIds(params.req);

  const doc = {
    actorUserId: new Types.ObjectId(userId),
    impersonatedBy: impersonatedBy ? new Types.ObjectId(impersonatedBy) : null,
    tenantId: new Types.ObjectId(tenantId),
    branchId: new Types.ObjectId(branchId),
    action: params.action,
    entityType: params.entityType,
    entityId: params.entityId ?? null,
    metadata: params.metadata ?? {},
    ip: getClientIp(params.req),
  };

  if (params.session) {
    await AuditLog.create([doc], { session: params.session });
  } else {
    await AuditLog.create(doc);
  }
}

export function extractDuplicateField(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const mongoErr = err as {
    code?: number;
    keyPattern?: Record<string, unknown>;
    keyValue?: Record<string, unknown>;
  };
  if (mongoErr.code !== 11000) return null;

  const keySource = mongoErr.keyPattern ?? mongoErr.keyValue;
  if (keySource) {
    const keys = Object.keys(keySource);
    if (keys.includes("code")) return "branch code";
    if (keys.includes("email")) return "email";
    if (keys.length > 0) return keys[0];
  }
  return "unique field";
}
