import { connectDB } from "../config/db.js";
import {
  Tenant,
  type TenantModules,
  type TenantPlan,
  type TenantStatus,
} from "../models/Tenant.js";

export interface ResolvedBranding {
  displayName: string;
  logoUrl: string;
  primaryColor: string;
  accentColor: string;
  invoiceFooter: string;
  supportPhone: string;
}

export interface ResolvedTenant {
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

export interface TenantContextResult {
  tenant: ResolvedTenant | null;
  branding: ResolvedBranding;
  isRootDomain: boolean;
  whiteLabelActive: boolean;
  tenantNotFound: boolean;
  host: string;
}

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function sanitizeHexColor(
  value: string | undefined | null,
  fallback: string
): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

export function getPlatformName(): string {
  return process.env.PLATFORM_NAME?.trim() || "PharmaOS";
}

export function getDefaultBranding(): ResolvedBranding {
  const platformName = getPlatformName();
  return {
    displayName: platformName,
    logoUrl: "",
    primaryColor: "#0F766E",
    accentColor: "#0284C7",
    invoiceFooter: `${platformName} Clinical Pharmacy ERP`,
    supportPhone: "",
  };
}

type HostResolution =
  | { kind: "root"; hostname: string }
  | { kind: "subdomain"; subdomain: string; hostname: string }
  | { kind: "customDomain"; customDomain: string; hostname: string };

export function parseTenantHost(rawHost: string | null | undefined): HostResolution {
  const firstHost = (rawHost ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  const hostname = firstHost.startsWith("[")
    ? firstHost.replace(/:\d+$/, "")
    : firstHost.split(":")[0] ?? "";

  const rootDomainEnv = (process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost:3000")
    .split(":")[0]
    ?.trim()
    .toLowerCase();

  if (
    !hostname ||
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === rootDomainEnv ||
    hostname === `www.${rootDomainEnv}`
  ) {
    return { kind: "root", hostname };
  }

  if (rootDomainEnv && hostname.endsWith(`.${rootDomainEnv}`)) {
    const sub = hostname.slice(0, -(rootDomainEnv.length + 1));
    if (sub && sub !== "www" && !sub.includes(".")) {
      return { kind: "subdomain", subdomain: sub, hostname };
    }
  }

  if (hostname.endsWith(".localhost")) {
    const sub = hostname.slice(0, -".localhost".length);
    if (sub && sub !== "www" && !sub.includes(".")) {
      return { kind: "subdomain", subdomain: sub, hostname };
    }
  }

  return { kind: "customDomain", customDomain: hostname, hostname };
}

export function serializeTenantBranding(
  rawBranding?: Partial<ResolvedBranding> | null
): ResolvedBranding {
  const defaults = getDefaultBranding();
  return {
    displayName: rawBranding?.displayName?.trim() || defaults.displayName,
    logoUrl: rawBranding?.logoUrl?.trim() || "",
    primaryColor: sanitizeHexColor(
      rawBranding?.primaryColor,
      defaults.primaryColor
    ),
    accentColor: sanitizeHexColor(
      rawBranding?.accentColor,
      defaults.accentColor
    ),
    invoiceFooter: rawBranding?.invoiceFooter?.trim() || defaults.invoiceFooter,
    supportPhone: rawBranding?.supportPhone?.trim() || "",
  };
}

export async function resolveTenantFromHost(
  rawHost: string | null | undefined
): Promise<TenantContextResult> {
  const parsed = parseTenantHost(rawHost);
  const defaults = getDefaultBranding();

  if (parsed.kind === "root") {
    return {
      tenant: null,
      branding: defaults,
      isRootDomain: true,
      whiteLabelActive: false,
      tenantNotFound: false,
      host: parsed.hostname || "localhost",
    };
  }

  await connectDB();

  const doc =
    parsed.kind === "subdomain"
      ? await Tenant.findOne({ subdomain: parsed.subdomain }).lean()
      : await Tenant.findOne({ customDomain: parsed.customDomain }).lean();

  if (!doc) {
    return {
      tenant: null,
      branding: defaults,
      isRootDomain: false,
      whiteLabelActive: false,
      tenantNotFound: true,
      host: parsed.hostname,
    };
  }

  const whiteLabelActive = Boolean(doc.modules?.white_label);
  const tenantBranding = serializeTenantBranding(doc.branding);
  const effectiveBranding: ResolvedBranding = whiteLabelActive
    ? tenantBranding
    : {
        ...defaults,
        displayName: doc.name,
        supportPhone: tenantBranding.supportPhone,
      };

  const resolvedTenant: ResolvedTenant = {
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
    branding: tenantBranding,
  };

  return {
    tenant: resolvedTenant,
    branding: effectiveBranding,
    isRootDomain: false,
    whiteLabelActive,
    tenantNotFound: false,
    host: parsed.hostname,
  };
}
