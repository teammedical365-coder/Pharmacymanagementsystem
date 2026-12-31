import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  type SessionPayload,
  type UserRole,
} from "./auth-token";
import { apiFetch } from "./api-client";

export {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  VALID_ROLES,
  signSessionToken,
  verifySessionToken,
  getRoleHomePath,
  isBranchScopedRole,
  canAccessRouteTier,
  type SessionPayload,
  type UserRole,
} from "./auth-token";

export interface TenantModules {
  white_label: boolean;
  pos_billing: boolean;
  multi_branch: boolean;
  stock_transfer: boolean;
  gst_reports: boolean;
  whatsapp_alerts: boolean;
  schedule_h1_register: boolean;
}

export type TenantModuleKey = keyof TenantModules;

export interface AccessUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  tenantId: string | null;
  branchId: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
}

export interface AccessTenant {
  id: string;
  name: string;
  slug: string;
  subdomain: string;
  customDomain?: string;
  status: "ACTIVE" | "SUSPENDED" | "LOCKED";
  lockReason: string | null;
  plan: "STARTER" | "GROWTH" | "ENTERPRISE";
  maxSubBranches: number;
  modules: TenantModules;
  branding: {
    displayName: string;
    logoUrl: string;
    primaryColor: string;
    accentColor: string;
    invoiceFooter: string;
    supportPhone: string;
  };
}

export interface AccessBranch {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  isMainBranch: boolean;
  status: "ACTIVE" | "SUSPENDED" | "LOCKED";
  pharmacyRegistrationNumber?: string;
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

interface GuardErrorPayload {
  ok?: boolean;
  locked?: boolean;
  scope?: string;
  module?: string;
  lockReason?: string | null;
  error?: string;
  redirectTo?: string;
}

export async function getServerSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(rawToken);
}

const cachedBackendGet = cache(
  async (path: string, cookieHeader: string, tenantHost: string) => {
    return apiFetch<unknown>(path, {
      method: "GET",
      headers: {
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
        ...(tenantHost ? { "x-tenant-host": tenantHost } : {}),
      },
    });
  }
);

export async function fetchProtectedBackend<T>(path: string): Promise<T> {
  const cookieStore = await cookies();
  const headersList = await headers();
  const fallbackLoginPath = path.startsWith("/api/v1/super-admin")
    ? "/super-admin/login"
    : "/login";

  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const rawCookie = headersList.get("cookie");
  if (!token && !rawCookie?.includes(`${SESSION_COOKIE_NAME}=`)) {
    redirect(fallbackLoginPath);
  }

  const cookieHeader = rawCookie || cookieStore.toString();
  const tenantHost =
    headersList.get("x-tenant-host") ?? headersList.get("host") ?? "";

  let result;
  try {
    result = await cachedBackendGet(path, cookieHeader, tenantHost);
  } catch (err) {
    console.error(`[auth] Failed contacting backend for ${path}:`, err);
    throw new Error(
      "Backend API service is unreachable. Ensure the Express backend server is running."
    );
  }

  const payload = result.data as (T & GuardErrorPayload) | null;

  if (result.status === 401) {
    redirect(fallbackLoginPath);
  }

  if (result.status === 403) {
    if (payload?.redirectTo) {
      redirect(payload.redirectTo);
    }
    redirect(fallbackLoginPath);
  }

  if (!result.ok || !payload) {
    throw new Error(
      payload?.error ?? `Backend request failed (${result.status})`
    );
  }

  return payload;
}

export async function fetchHqResource<T>(
  path: string
): Promise<
  | { ok: true; data: T }
  | { ok: false; needsTenantContext: true; error: string }
> {
  const cookieStore = await cookies();
  const headersList = await headers();

  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const rawCookie = headersList.get("cookie");
  if (!token && !rawCookie?.includes(`${SESSION_COOKIE_NAME}=`)) {
    redirect("/login");
  }

  const cookieHeader = rawCookie || cookieStore.toString();
  const tenantHost =
    headersList.get("x-tenant-host") ?? headersList.get("host") ?? "";

  let result;
  try {
    result = await cachedBackendGet(path, cookieHeader, tenantHost);
  } catch (err) {
    console.error(`[auth] Failed contacting backend for ${path}:`, err);
    throw new Error(
      "Backend API timed out or is unreachable. Ensure the Express server is running on port 5000."
    );
  }
  const payload = result.data as (T & GuardErrorPayload) | null;

  if (result.status === 401) {
    redirect("/login");
  }

  if (result.status === 403) {
    if (payload?.redirectTo) {
      redirect(payload.redirectTo);
    }
    redirect("/login");
  }

  if (result.status === 400) {
    return {
      ok: false,
      needsTenantContext: true,
      error:
        payload?.error ??
        "Tenant context is required for HQ operations.",
    };
  }

  if (!result.ok || !payload) {
    throw new Error(
      payload?.error ?? `Backend request failed (${result.status})`
    );
  }

  return { ok: true, data: payload };
}

export async function fetchModuleAwareResource<T>(
  path: string
): Promise<
  | { ok: true; data: T }
  | { ok: false; reason: "TENANT_CONTEXT"; error: string }
  | { ok: false; reason: "MODULE_LOCKED"; module: string; error: string }
> {
  const cookieStore = await cookies();
  const headersList = await headers();

  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const rawCookie = headersList.get("cookie");
  if (!token && !rawCookie?.includes(`${SESSION_COOKIE_NAME}=`)) {
    redirect("/login");
  }

  const cookieHeader = rawCookie || cookieStore.toString();
  const tenantHost =
    headersList.get("x-tenant-host") ?? headersList.get("host") ?? "";

  let result;
  try {
    result = await cachedBackendGet(path, cookieHeader, tenantHost);
  } catch (err) {
    console.error(`[auth] Failed contacting backend for ${path}:`, err);
    throw new Error(
      "Backend API timed out or is unreachable. Ensure the Express server is running on port 5000."
    );
  }
  const payload = result.data as (T & GuardErrorPayload) | null;

  if (result.status === 401) {
    redirect("/login");
  }

  if (result.status === 403) {
    if (payload?.scope === "module") {
      return {
        ok: false,
        reason: "MODULE_LOCKED",
        module: payload.module ?? "stock_transfer",
        error:
          payload.error ??
          payload.lockReason ??
          "This module is not enabled on your current subscription plan.",
      };
    }
    if (payload?.redirectTo) {
      redirect(payload.redirectTo);
    }
    redirect("/login");
  }

  if (result.status === 400) {
    return {
      ok: false,
      reason: "TENANT_CONTEXT",
      error:
        payload?.error ??
        "Context is required to access this workspace view.",
    };
  }

  if (!result.ok || !payload) {
    throw new Error(
      payload?.error ?? `Backend request failed (${result.status})`
    );
  }

  return { ok: true, data: payload };
}
