export const RESERVED_PATH_SEGMENTS = new Set([
  "www",
  "admin",
  "hms",
  "lms",
  "pms",
  "login",
  "logout",
  "super-admin",
  "hq",
  "branch",
  "locked",
  "app",
  "api",
  "_next",
  "images",
  "assets",
  "public",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
]);

export function normalizeRootDomain(raw: string | null | undefined): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
}

export function getHostnameWithoutPort(hostOrUrl: string): string {
  const clean = normalizeRootDomain(hostOrUrl);
  if (clean.startsWith("[")) {
    return clean.replace(/:\d+$/, "");
  }
  return clean.split(":")[0] || "";
}

export function isLoopbackHost(host: string): boolean {
  const hostname = getHostnameWithoutPort(host);
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname.endsWith(".localhost")
  );
}

export function isVercelRootDomain(host: string): boolean {
  const hostname = getHostnameWithoutPort(host);
  return hostname.endsWith(".vercel.app");
}

export const PLATFORM_SHARED_HOSTS = new Set([
  "pms.medical365.in",
  "www.pms.medical365.in",
  "pharmacymanagementsystem-murex.vercel.app",
]);

export function getBaseHost(hostHint?: string | null): string {
  const envRoot = normalizeRootDomain(process.env.NEXT_PUBLIC_ROOT_DOMAIN);

  if (typeof window !== "undefined") {
    const { hostname, host, port } = window.location;
    const browserHostname = hostname.toLowerCase();
    const browserHost = host.toLowerCase();

    if (isLoopbackHost(browserHostname)) {
      return port ? `localhost:${port}` : "localhost";
    }

    if (
      browserHostname.endsWith(".vercel.app") ||
      PLATFORM_SHARED_HOSTS.has(browserHostname)
    ) {
      return browserHost;
    }

    if (envRoot && !isLoopbackHost(envRoot)) {
      return envRoot;
    }

    return browserHost;
  }

  const normalizedHint = normalizeRootDomain(hostHint);
  if (normalizedHint) {
    const hintHostname = getHostnameWithoutPort(normalizedHint);
    if (
      isLoopbackHost(hintHostname) ||
      hintHostname.endsWith(".vercel.app") ||
      PLATFORM_SHARED_HOSTS.has(hintHostname)
    ) {
      return normalizedHint;
    }
  }

  return envRoot || normalizedHint || "localhost:3000";
}

export function resolveExternalCustomDomain(
  customDomain: string | null | undefined,
  slug?: string,
  activeBaseHost?: string
): string | null {
  const cleanFull = String(customDomain ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  if (!cleanFull) return null;

  const hostOnly = getHostnameWithoutPort(cleanFull);
  if (!hostOnly || !hostOnly.includes(".") || /\s/.test(hostOnly)) {
    return null;
  }

  const cleanSlug = String(slug ?? "").trim().toLowerCase();
  const baseHostname = activeBaseHost
    ? getHostnameWithoutPort(activeBaseHost)
    : "";

  if (
    hostOnly === "localhost" ||
    hostOnly.endsWith(".localhost") ||
    hostOnly.endsWith(".vercel.app") ||
    hostOnly.endsWith(".pms.medical365.in") ||
    PLATFORM_SHARED_HOSTS.has(hostOnly)
  ) {
    return null;
  }

  if (
    baseHostname &&
    (hostOnly === baseHostname ||
      hostOnly === `www.${baseHostname}` ||
      hostOnly.endsWith(`.${baseHostname}`) ||
      (cleanSlug && hostOnly === `${cleanSlug}.${baseHostname}`))
  ) {
    return null;
  }

  return cleanFull;
}

export function isSubdomainOrCustomDomainBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const currentHostname = window.location.hostname.toLowerCase();
  const baseHostname = getHostnameWithoutPort(getBaseHost());
  if (!currentHostname || !baseHostname) return false;
  if (
    currentHostname === baseHostname ||
    currentHostname === `www.${baseHostname}` ||
    currentHostname === "localhost" ||
    currentHostname === "127.0.0.1" ||
    currentHostname.endsWith(".vercel.app") ||
    PLATFORM_SHARED_HOSTS.has(currentHostname)
  ) {
    return false;
  }
  return true;
}

export function getTenantPortalUrl(
  slug: string,
  customDomain?: string | null,
  includeLoginPath = true,
  hostHint?: string | null
): string {
  const cleanSlug = encodeURIComponent(
    String(slug || "").trim().toLowerCase()
  );
  const loginSuffix = includeLoginPath ? "/login" : "";
  const base = getBaseHost(hostHint);

  const externalCustom = resolveExternalCustomDomain(
    customDomain,
    slug,
    base
  );
  if (externalCustom) {
    const proto =
      typeof window !== "undefined" ? window.location.protocol : "https:";
    return `${proto}//${externalCustom}${loginSuffix}`;
  }

  const isLocal = isLoopbackHost(base);
  const proto =
    typeof window !== "undefined"
      ? window.location.protocol
      : isLocal
        ? "http:"
        : "https:";

  return cleanSlug
    ? `${proto}//${base}/${cleanSlug}${loginSuffix}`
    : `${proto}//${base}${loginSuffix}`;
}

export function formatInr(amount: number | string | null | undefined): string {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatShortDate(
  input: string | Date | null | undefined
): string {
  if (!input) return "—";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatInputDate(
  input: string | Date | null | undefined
): string {
  if (!input) return "";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().split("T")[0] || "";
}
