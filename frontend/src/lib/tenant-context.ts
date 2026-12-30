import { cache } from "react";
import { headers } from "next/headers";
import { apiFetch } from "./api-client";

export interface ResolvedBranding {
  displayName: string;
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  invoiceFooter: string;
  supportPhone: string;
}

export interface PublicResolvedTenant {
  id: string;
  name: string;
  slug: string;
  subdomain: string;
  customDomain: string | null;
  status: "ACTIVE" | "SUSPENDED" | "LOCKED";
  lockReason: string | null;
  modules: {
    white_label: boolean;
  };
}

export interface TenantContextResult {
  tenant: PublicResolvedTenant | null;
  branding: ResolvedBranding;
  isRootDomain: boolean;
  whiteLabelActive: boolean;
  tenantNotFound: boolean;
  status: "ACTIVE" | "SUSPENDED" | "LOCKED";
  lockReason: string | null;
  host: string;
}

export function getDefaultPlatformName(): string {
  return process.env.NEXT_PUBLIC_PLATFORM_NAME?.trim() || "PharmaOS";
}

export function getDefaultBranding(): ResolvedBranding {
  const platformName = getDefaultPlatformName();
  return {
    displayName: platformName,
    logoUrl: "",
    primaryColor: "#0F766E",
    accentColor: "#0284C7",
    invoiceFooter: "",
    supportPhone: "",
  };
}

export const resolveTenantFromHost = cache(async (
  rawHost: string | null | undefined
): Promise<TenantContextResult> => {
  const host = (rawHost ?? "").split(",")[0]?.trim().toLowerCase() || "localhost";
  const fallbackBranding = getDefaultBranding();

  try {
    const query = encodeURIComponent(host);
    const result = await apiFetch<
      TenantContextResult & {
        ok?: boolean;
        displayName?: string;
        logoUrl?: string;
        primaryColor?: string;
        accentColor?: string;
        supportPhone?: string;
        whiteLabelEnabled?: boolean;
      }
    >(`/api/v1/public/tenant-context?host=${query}`, {
      method: "GET",
      headers: {
        "x-tenant-host": host,
      },
    });

    if (result.ok && result.data) {
      const data = result.data;
      const branding: ResolvedBranding = data.branding ?? {
        displayName: data.displayName || fallbackBranding.displayName,
        logoUrl: data.logoUrl || "",
        primaryColor: data.primaryColor || fallbackBranding.primaryColor,
        accentColor: data.accentColor || fallbackBranding.accentColor,
        invoiceFooter: "",
        supportPhone: data.supportPhone || "",
      };

      return {
        tenant: data.tenant ?? null,
        branding,
        isRootDomain: Boolean(data.isRootDomain),
        whiteLabelActive: Boolean(data.whiteLabelActive ?? data.whiteLabelEnabled),
        tenantNotFound: Boolean(data.tenantNotFound),
        status: data.status ?? data.tenant?.status ?? "ACTIVE",
        lockReason: data.lockReason ?? data.tenant?.lockReason ?? null,
        host: data.host || host,
      };
    }
  } catch (err) {
    console.warn(
      "[tenant-context] Backend unreachable, using default branding:",
      err instanceof Error ? err.message : err
    );
  }

  return {
    tenant: null,
    branding: fallbackBranding,
    isRootDomain: host === "localhost" || host.startsWith("localhost:"),
    whiteLabelActive: false,
    tenantNotFound: false,
    status: "ACTIVE",
    lockReason: null,
    host,
  };
});

export const getRequestTenantContext = cache(
  async (): Promise<TenantContextResult> => {
    const headersList = await headers();
    const host = headersList.get("x-tenant-host") ?? headersList.get("host") ?? "";
    return resolveTenantFromHost(host);
  }
);
