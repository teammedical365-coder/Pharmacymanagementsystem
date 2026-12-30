import type { NextFunction, Request, Response } from "express";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type SessionPayload,
  type UserRole,
} from "../utils/jwt.js";
import type {
  TenantModules,
  TenantPlan,
  TenantStatus,
} from "../models/Tenant.js";
import type { BranchStatus } from "../models/Branch.js";
import type { ResolvedBranding } from "../utils/tenant-resolver.js";

export interface AccessUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  tenantId: string | null;
  branchId: string | null;
  isActive: boolean;
  lastLoginAt: Date | null;
}

export interface AccessTenant {
  id: string;
  name: string;
  slug: string;
  subdomain: string;
  customDomain?: string;
  status: TenantStatus;
  lockReason: string | null;
  plan: TenantPlan;
  maxSubBranches: number;
  modules: TenantModules;
  branding: ResolvedBranding;
}

export interface AccessBranch {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  isMainBranch: boolean;
  status: BranchStatus;
  pharmacyRegistrationNumber: string;
  gstin: string;
  stateCode: string;
  drugLicense20B: string;
  drugLicense21B: string;
  address: string;
  phone: string;
}

export interface AccessContext {
  session: SessionPayload;
  user: AccessUser;
  tenant: AccessTenant | null;
  branch: AccessBranch | null;
  impersonatorName?: string | null;
}

declare global {
  namespace Express {
    interface Request {
      session?: SessionPayload;
      sessionUser?: SessionPayload;
      access?: AccessContext;
      scopedFilter?: <T extends Record<string, unknown>>(
        extra?: T,
        requireBranch?: boolean
      ) => Record<string, unknown>;
    }
  }
}

function parseAllNamedCookies(
  rawCookieHeader: string | string[] | undefined,
  targetName: string
): string[] {
  if (!rawCookieHeader) return [];
  const headerStr = Array.isArray(rawCookieHeader)
    ? rawCookieHeader.join("; ")
    : rawCookieHeader;

  const matches: string[] = [];
  for (const part of headerStr.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;

    const name = trimmed.slice(0, eqIndex).trim();
    if (name !== targetName) continue;

    let rawVal = trimmed.slice(eqIndex + 1).trim();
    if (
      rawVal.length >= 2 &&
      rawVal.startsWith('"') &&
      rawVal.endsWith('"')
    ) {
      rawVal = rawVal.slice(1, -1);
    }

    let decoded = rawVal;
    if (rawVal.includes("%")) {
      try {
        decoded = decodeURIComponent(rawVal);
      } catch {
        decoded = rawVal;
      }
    }

    if (decoded.length > 0) {
      matches.push(decoded);
    }
  }
  return matches;
}

export function extractSessionTokens(req: Request): string[] {
  const seen = new Set<string>();
  const candidates: string[] = [];

  const pushUnique = (val: unknown) => {
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        candidates.push(trimmed);
      }
    }
  };

  for (const rawCookieToken of parseAllNamedCookies(
    req.headers.cookie,
    SESSION_COOKIE_NAME
  )) {
    pushUnique(rawCookieToken);
  }

  pushUnique(req.cookies?.[SESSION_COOKIE_NAME]);

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    pushUnique(authHeader.slice(7));
  }

  return candidates;
}

export function extractSessionToken(req: Request): string | undefined {
  return extractSessionTokens(req)[0];
}

export async function resolveRequestSession(req: Request): Promise<{
  session: SessionPayload | null;
  candidateCount: number;
}> {
  const candidates = extractSessionTokens(req);
  if (candidates.length === 0) {
    return { session: null, candidateCount: 0 };
  }

  const validSessions: SessionPayload[] = [];
  for (const candidate of candidates) {
    const verified = await verifySessionToken(candidate);
    if (verified) {
      validSessions.push(verified);
    }
  }

  if (validSessions.length === 0) {
    return { session: null, candidateCount: candidates.length };
  }

  // When stale and fresh valid cookies coexist (e.g. .localhost + localhost),
  // prefer the most recently issued session while still accepting single tokens cleanly.
  validSessions.sort((a, b) => (b.iat ?? 0) - (a.iat ?? 0));
  return { session: validSessions[0], candidateCount: candidates.length };
}

export async function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const { session, candidateCount } = await resolveRequestSession(req);

  if (!session) {
    const error =
      candidateCount === 0
        ? "Unauthorized: no session cookie received."
        : "Unauthorized: session token invalid or expired. Please log in again.";
    res.status(401).json({
      ok: false,
      error,
    });
    return;
  }

  req.session = session;
  req.sessionUser = session;
  next();
}

export const authenticate = authMiddleware;
