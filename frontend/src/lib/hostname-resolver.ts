"use client";

export function normalizeRootDomain(raw: string | null | undefined): string {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
}

function getHostnameWithoutPort(hostOrUrl: string): string {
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

export function getBaseHost(): string {
  const envRoot = normalizeRootDomain(process.env.NEXT_PUBLIC_ROOT_DOMAIN);

  if (typeof window !== "undefined") {
    const { hostname, host, port } = window.location;
    const browserHostname = hostname.toLowerCase();
    const browserHost = host.toLowerCase();

    if (isLoopbackHost(browserHostname)) {
      return port ? `localhost:${port}` : "localhost";
    }

    if (envRoot && !isLoopbackHost(envRoot)) {
      return envRoot;
    }

    return browserHost;
  }

  return envRoot || "localhost:3000";
}

export function getTenantPortalUrl(
  slug: string,
  customDomain?: string | null,
  includeLoginPath = true
): string {
  const cleanSlug = encodeURIComponent(String(slug || "").trim().toLowerCase());
  const suffix = includeLoginPath ? "/login" : "";

  if (customDomain && customDomain.trim()) {
    const cleanCustom = customDomain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//i, "")
      .replace(/\/+$/, "");
    const proto =
      typeof window !== "undefined" ? window.location.protocol : "https:";
    return `${proto}//${cleanCustom}${suffix}`;
  }

  const base = getBaseHost();
  const isLocal = isLoopbackHost(base);
  const proto =
    typeof window !== "undefined"
      ? window.location.protocol
      : isLocal
        ? "http:"
        : "https:";

  if (isVercelRootDomain(base)) {
    const baseUrl = `${proto}//${base}${suffix}`;
    return cleanSlug ? `${baseUrl}?tenant=${cleanSlug}` : baseUrl;
  }

  return cleanSlug
    ? `${proto}//${cleanSlug}.${base}${suffix}`
    : `${proto}//${base}${suffix}`;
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

export function formatShortDate(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatInputDate(input: string | Date | null | undefined): string {
  if (!input) return "";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().split("T")[0] || "";
}
