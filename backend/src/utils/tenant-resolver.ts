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

export function normalizeRootDomainHost(
  raw: string | null | undefined
): string {
  const cleaned = String(raw ?? "localhost:3000")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
  if (!cleaned) return "localhost";
  return cleaned.startsWith("[")
    ? cleaned.replace(/:\d+$/, "")
    : cleaned.split(":")[0] || "localhost";
}

export const RESERVED_TENANT_SLUGS = new Set([
  "www",
  "admin",
  "hms",
  "lms",
  "pms",
  "api",
  "login",
  "logout",
  "super-admin",
  "hq",
  "branch",
  "locked",
  "app",
  "assets",
  "images",
  "public",
  "_next",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
]);

export function sanitizeTenantSlug(
  raw: string | null | undefined
): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
}

const PLATFORM_SHARED_ROOT_HOSTS = new Set([
  "pms.medical365.in",
  "www.pms.medical365.in",
  "pharmacymanagementsystem-murex.vercel.app",
]);

function getConfiguredRootDomains(): string[] {
  const rawList = String(
    process.env.ROOT_DOMAINS ??
      process.env.NEXT_PUBLIC_ROOT_DOMAIN ??
      "localhost:3000"
  )
    .split(",")
    .map((entry) => normalizeRootDomainHost(entry))
    .filter(Boolean);

  if (!rawList.includes("pms.medical365.in")) {
    rawList.push("pms.medical365.in");
  }
  return rawList;
}

export function sanitizeExternalCustomDomain(
  rawDomain: string | null | undefined,
  slug?: string | null
): string | null {
  const cleanedFull = String(rawDomain ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  if (!cleanedFull) return null;

  const hostOnly = cleanedFull.startsWith("[")
    ? cleanedFull.replace(/:\d+$/, "")
    : cleanedFull.split(":")[0] || "";
  if (!hostOnly || !hostOnly.includes(".") || /\s/.test(hostOnly)) {
    return null;
  }

  const cleanSlug = sanitizeTenantSlug(slug);
  const rootDomains = getConfiguredRootDomains();

  if (
    hostOnly === "localhost" ||
    hostOnly.endsWith(".localhost") ||
    hostOnly.endsWith(".vercel.app") ||
    hostOnly.endsWith(".pms.medical365.in") ||
    PLATFORM_SHARED_ROOT_HOSTS.has(hostOnly) ||
    rootDomains.includes(hostOnly) ||
    rootDomains.some((d) => hostOnly === `www.${d}`) ||
    rootDomains.some((d) => hostOnly.endsWith(`.${d}`)) ||
    (cleanSlug &&
      rootDomains.some((d) => hostOnly === `${cleanSlug}.${d}`))
  ) {
    return null;
  }

  return cleanedFull;
}

export function buildTenantPortalUrl(params: {
  slug: string;
  customDomain?: string | null;
  requestHost?: string | null;
  includeLoginPath?: boolean;
}): string {
  const cleanSlug = encodeURIComponent(sanitizeTenantSlug(params.slug));
  const loginSuffix = params.includeLoginPath !== false ? "/login" : "";

  const externalCustom = sanitizeExternalCustomDomain(
    params.customDomain,
    params.slug
  );
  if (externalCustom) {
    return `https://${externalCustom}${loginSuffix}`;
  }

  const rawReqHost = String(params.requestHost ?? "")
    .split(",")[0]
    ?.trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
  const reqHostname = rawReqHost.startsWith("[")
    ? rawReqHost.replace(/:\d+$/, "")
    : rawReqHost.split(":")[0] || "";

  const fallbackRoot = String(
    process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "localhost:3000"
  )
    .split(",")[0]
    ?.trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "") || "localhost:3000";

  const activeHost =
    reqHostname &&
    (reqHostname === "localhost" ||
      reqHostname === "127.0.0.1" ||
      reqHostname.endsWith(".vercel.app") ||
      PLATFORM_SHARED_ROOT_HOSTS.has(reqHostname) ||
      getConfiguredRootDomains().includes(reqHostname))
      ? rawReqHost
      : fallbackRoot;

  const isLocal =
    activeHost === "localhost" ||
    activeHost.startsWith("localhost:") ||
    activeHost.startsWith("127.0.0.1");
  const proto = isLocal ? "http:" : "https:";

  return cleanSlug
    ? `${proto}//${activeHost}/${cleanSlug}${loginSuffix}`
    : `${proto}//${activeHost}${loginSuffix}`;
}

export function parseTenantHost(rawHost: string | null | undefined): HostResolution {
  const firstHost = (rawHost ?? "").split(",")[0]?.trim().toLowerCase() ?? "";
  const hostname = firstHost.startsWith("[")
    ? firstHost.replace(/:\d+$/, "")
    : firstHost.split(":")[0] ?? "";

  const rootDomains = getConfiguredRootDomains();

  if (
    !hostname ||
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname.endsWith(".vercel.app") ||
    PLATFORM_SHARED_ROOT_HOSTS.has(hostname) ||
    rootDomains.includes(hostname) ||
    rootDomains.some((d) => hostname === `www.${d}`)
  ) {
    return { kind: "root", hostname };
  }

  for (const rootDomainEnv of rootDomains) {
    if (rootDomainEnv && hostname.endsWith(`.${rootDomainEnv}`)) {
      const sub = hostname.slice(0, -(rootDomainEnv.length + 1));
      if (sub && sub !== "www" && !sub.includes(".")) {
        return { kind: "subdomain", subdomain: sub, hostname };
      }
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

function buildTenantContextFromDoc(
  doc: {
    _id: { toString(): string };
    name: string;
    slug: string;
    subdomain: string;
    customDomain?: string;
    status: TenantStatus;
    lockReason?: string | null;
    plan: TenantPlan;
    maxSubBranches: number;
    modules?: Partial<TenantModules>;
    branding?: Partial<ResolvedBranding> | null;
  },
  hostname: string
): TenantContextResult {
  const defaults = getDefaultBranding();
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
    host: hostname || "localhost",
  };
}

export async function resolveTenantBySlug(
  rawSlug: string | null | undefined,
  rawHost?: string | null
): Promise<TenantContextResult | null> {
  const slug = sanitizeTenantSlug(rawSlug);
  if (!slug) return null;

  const parsed = parseTenantHost(rawHost);
  const defaults = getDefaultBranding();
  await connectDB();

  const doc = await Tenant.findOne({
    $or: [{ slug }, { subdomain: slug }],
  }).lean();

  if (!doc) {
    return {
      tenant: null,
      branding: defaults,
      isRootDomain: false,
      whiteLabelActive: false,
      tenantNotFound: true,
      host: parsed.hostname || "localhost",
    };
  }

  return buildTenantContextFromDoc(doc, parsed.hostname || "localhost");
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

  return buildTenantContextFromDoc(doc, parsed.hostname);
}

export async function resolveTenantContext(params: {
  rawHost?: string | null;
  rawSlug?: string | null;
}): Promise<TenantContextResult> {
  const hostContext = await resolveTenantFromHost(params.rawHost);
  const slug = sanitizeTenantSlug(params.rawSlug);

  if (hostContext.isRootDomain && slug) {
    const slugContext = await resolveTenantBySlug(slug, params.rawHost);
    if (slugContext) {
      return slugContext;
    }
  }

  return hostContext;
}
