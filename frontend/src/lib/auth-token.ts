import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE_NAME = "pharma_session";
export const SESSION_MAX_AGE_SECONDS = 24 * 60 * 60; // 24 hours (1 day)

export const VALID_ROLES = [
  "SUPER_ADMIN",
  "HQ_ADMIN",
  "BRANCH_MANAGER",
  "PHARMACIST",
  "CASHIER",
] as const;

export type UserRole = (typeof VALID_ROLES)[number];

export interface SessionPayload {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  tenantId: string | null;
  branchId: string | null;
  impersonatedBy?: string | null;
  iat?: number;
  exp?: number;
}

function getJwtSecretBytes(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error(
      "JWT_SECRET environment variable must be set and at least 16 characters long."
    );
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(
  payload: Omit<SessionPayload, "iat" | "exp">
): Promise<string> {
  const secret = getJwtSecretBytes();

  return new SignJWT({
    userId: payload.userId,
    email: payload.email,
    name: payload.name,
    role: payload.role,
    tenantId: payload.tenantId ?? null,
    branchId: payload.branchId ?? null,
    impersonatedBy: payload.impersonatedBy ?? null,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(secret);
}

export async function verifySessionToken(
  token: string | undefined | null
): Promise<SessionPayload | null> {
  if (!token) return null;

  try {
    const secret = getJwtSecretBytes();
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
    });

    if (
      typeof payload.userId !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.name !== "string" ||
      typeof payload.role !== "string" ||
      !VALID_ROLES.includes(payload.role as UserRole)
    ) {
      return null;
    }

    return {
      userId: payload.userId,
      email: payload.email,
      name: payload.name,
      role: payload.role as UserRole,
      tenantId: typeof payload.tenantId === "string" ? payload.tenantId : null,
      branchId: typeof payload.branchId === "string" ? payload.branchId : null,
      impersonatedBy:
        typeof payload.impersonatedBy === "string"
          ? payload.impersonatedBy
          : null,
      iat: typeof payload.iat === "number" ? payload.iat : undefined,
      exp: typeof payload.exp === "number" ? payload.exp : undefined,
    };
  } catch {
    return null;
  }
}

export function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case "SUPER_ADMIN":
      return "/super-admin";
    case "HQ_ADMIN":
      return "/hq";
    case "BRANCH_MANAGER":
    case "PHARMACIST":
    case "CASHIER":
      return "/branch";
  }
}

export function isBranchScopedRole(role: UserRole): boolean {
  return (
    role === "BRANCH_MANAGER" || role === "PHARMACIST" || role === "CASHIER"
  );
}

export function canAccessRouteTier(role: UserRole, pathname: string): boolean {
  if (pathname === "/super-admin" || pathname.startsWith("/super-admin/")) {
    return role === "SUPER_ADMIN";
  }
  if (pathname === "/hq" || pathname.startsWith("/hq/")) {
    return role === "SUPER_ADMIN" || role === "HQ_ADMIN";
  }
  if (pathname === "/branch" || pathname.startsWith("/branch/")) {
    return VALID_ROLES.includes(role);
  }
  return true;
}
