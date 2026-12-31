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

export const DEFAULT_LOGO_PATH = "/medical365-logo.png";
export const DEFAULT_ICON_PATH = "/medical365-icon.png";
export const DEFAULT_FAVICON_PATH = "/medical365fav.jpg";

export function getDefaultPlatformName(): string {
  return process.env.NEXT_PUBLIC_PLATFORM_NAME?.trim() || "Medical 365";
}

export function getDefaultBranding(): ResolvedBranding {
  const platformName = getDefaultPlatformName();
  return {
    displayName: platformName,
    logoUrl: DEFAULT_LOGO_PATH,
    primaryColor: "#0d9488",
    accentColor: "#0284c7",
    invoiceFooter: "",
    supportPhone: "",
  };
}

function normalizeDisplayName(rawName: string | undefined, fallback: string): string {
  const trimmed = (rawName ?? "").trim();
  if (!trimmed || trimmed.toLowerCase() === "pharmaos") {
    return fallback;
  }
  return trimmed;
}

function normalizeFooter(rawFooter: string | undefined): string {
  const trimmed = (rawFooter ?? "").trim();
  if (!trimmed) return "";
  if (/^pharmaos\b/i.test(trimmed)) {
    return trimmed.replace(/^pharmaos\b/i, getDefaultPlatformName());
  }
  return trimmed;
}

export const resolveTenantFromHost = cache(async (
  rawHost: string | null | undefined,
  rawTenantSlug?: string | null | undefined
): Promise<TenantContextResult> => {
  const host = (rawHost ?? "").split(",")[0]?.trim().toLowerCase() || "localhost";
  const tenantSlug = (rawTenantSlug ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
  const fallbackBranding = getDefaultBranding();

  try {
    const query = encodeURIComponent(host);
    const tenantQuery = tenantSlug
      ? `&tenant=${encodeURIComponent(tenantSlug)}`
      : "";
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
    >(`/api/v1/public/tenant-context?host=${query}${tenantQuery}`, {
      method: "GET",
      headers: {
        "x-tenant-host": host,
        ...(tenantSlug ? { "x-tenant-slug": tenantSlug } : {}),
      },
    });

    if (result.ok && result.data) {
      const data = result.data;
      const whiteLabelActive = Boolean(
        data.whiteLabelActive ?? data.whiteLabelEnabled
      );
      const isRootDomain = Boolean(data.isRootDomain);
      const rawBranding = data.branding ?? {
        displayName: data.displayName || fallbackBranding.displayName,
        logoUrl: data.logoUrl || "",
        primaryColor: data.primaryColor || fallbackBranding.primaryColor,
        accentColor: data.accentColor || fallbackBranding.accentColor,
        invoiceFooter: "",
        supportPhone: data.supportPhone || "",
      };

      const branding: ResolvedBranding = whiteLabelActive
        ? {
            displayName: normalizeDisplayName(
              rawBranding.displayName,
              data.tenant?.name || fallbackBranding.displayName
            ),
            logoUrl: rawBranding.logoUrl?.trim() || DEFAULT_LOGO_PATH,
            primaryColor:
              rawBranding.primaryColor || fallbackBranding.primaryColor,
            accentColor: rawBranding.accentColor || fallbackBranding.accentColor,
            invoiceFooter: normalizeFooter(rawBranding.invoiceFooter),
            supportPhone: rawBranding.supportPhone || "",
          }
        : {
            displayName:
              !isRootDomain && data.tenant?.name
                ? data.tenant.name
                : fallbackBranding.displayName,
            logoUrl: DEFAULT_LOGO_PATH,
            primaryColor: fallbackBranding.primaryColor,
            accentColor: fallbackBranding.accentColor,
            invoiceFooter: normalizeFooter(rawBranding.invoiceFooter),
            supportPhone: rawBranding.supportPhone || "",
          };

      return {
        tenant: data.tenant ?? null,
        branding,
        isRootDomain,
        whiteLabelActive,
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
    const tenantSlug = headersList.get("x-tenant-slug") ?? "";
    return resolveTenantFromHost(host, tenantSlug);
  }
);
