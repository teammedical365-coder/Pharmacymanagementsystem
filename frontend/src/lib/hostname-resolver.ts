"use client";

export function getBaseHost(): string {
  if (typeof window !== "undefined") {
    const { hostname, port } = window.location;
    const hostWithoutPort = hostname.toLowerCase();
    const parts = hostWithoutPort.split(".");
    const isLocal =
      hostWithoutPort === "localhost" ||
      hostWithoutPort === "127.0.0.1" ||
      hostWithoutPort.endsWith(".localhost");

    if (isLocal) {
      return port ? `localhost:${port}` : "localhost";
    }

    const baseDomain = parts.length >= 2 ? parts.slice(-2).join(".") : hostWithoutPort;
    return port ? `${baseDomain}:${port}` : baseDomain;
  }

  return process.env.NEXT_PUBLIC_ROOT_DOMAIN?.trim() || "localhost:3000";
}

export function getTenantPortalUrl(
  slug: string,
  customDomain?: string | null,
  includeLoginPath = true
): string {
  const cleanSlug = String(slug || "").trim().toLowerCase();
  const suffix = includeLoginPath ? "/login" : "";

  if (customDomain && customDomain.trim()) {
    const cleanCustom = customDomain.trim().replace(/^https?:\/\//i, "");
    const proto =
      typeof window !== "undefined" ? window.location.protocol : "https:";
    return `${proto}//${cleanCustom}${suffix}`;
  }

  const proto =
    typeof window !== "undefined" ? window.location.protocol : "http:";
  const base = getBaseHost();
  return `${proto}//${cleanSlug}.${base}${suffix}`;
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
