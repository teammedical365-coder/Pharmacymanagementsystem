import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Lock, Phone, ShieldAlert } from "lucide-react";
import { getRequestTenantContext } from "@/lib/tenant-context";
import { BrandMark } from "@/components/ui/brand-mark";
import { StatusBadge } from "@/components/ui/status-badge";

export const metadata: Metadata = {
  title: "Access Restricted — Medical 365",
  robots: {
    index: false,
    follow: false,
  },
};

interface LockedPageProps {
  searchParams: Promise<{
    scope?: string | string[];
    status?: string | string[];
    reason?: string | string[];
    module?: string | string[];
    supportPhone?: string | string[];
  }>;
}

function pickParam(value?: string | string[]): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

const SCOPE_TITLES: Record<string, string> = {
  tenant: "Organization Access Restricted",
  branch: "Branch Outlet Restricted",
  module: "Module Entitlement Required",
  user: "User Account Deactivated",
};

export default async function LockedPage({ searchParams }: LockedPageProps) {
  const params = await searchParams;
  const scope = pickParam(params.scope).toLowerCase() || "tenant";
  const rawQueryStatus = pickParam(params.status).toUpperCase();
  const queryReason = pickParam(params.reason).trim();
  const moduleName = pickParam(params.module).trim();
  const querySupportPhone = pickParam(params.supportPhone).trim();

  const headersList = await headers();
  const pathPortalSlug = (headersList.get("x-portal-path-slug") ?? "").trim();
  const tenantContext = await getRequestTenantContext();
  const { branding, tenant, whiteLabelActive } = tenantContext;
  const isCustomOrSubHost =
    Boolean(tenant?.customDomain && tenantContext.host === tenant.customDomain) ||
    Boolean(
      tenant?.subdomain && tenantContext.host.startsWith(`${tenant.subdomain}.`)
    );
  const returnLoginHref =
    tenant?.slug && (pathPortalSlug || !isCustomOrSubHost)
      ? `/${encodeURIComponent(tenant.slug)}/login`
      : "/login";

  const liveTenantStatus =
    scope === "tenant" && tenant && tenant.status !== "ACTIVE"
      ? tenant.status
      : null;

  const status =
    liveTenantStatus ??
    (rawQueryStatus === "SUSPENDED" || rawQueryStatus === "LOCKED"
      ? rawQueryStatus
      : "LOCKED");

  const lockReason =
    queryReason ||
    (scope === "tenant" ? tenant?.lockReason || tenantContext.lockReason : null) ||
    null;

  const supportPhone = querySupportPhone || branding.supportPhone || "";
  const title = SCOPE_TITLES[scope] ?? SCOPE_TITLES.tenant;
  const isSuspended = status === "SUSPENDED";
  const hasCustomLogo =
    whiteLabelActive &&
    Boolean(branding.logoUrl) &&
    branding.logoUrl !== "/medical365-logo.png";

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center px-4 py-12"
      style={{
        background:
          "linear-gradient(135deg, #f0fdf9 0%, #e0f2fe 50%, #fdf2f8 100%)",
      }}
    >
      <div className="w-full max-w-lg rounded-[24px] border border-slate-200/80 bg-white/95 p-7 sm:p-9 shadow-[0_20px_50px_-12px_rgba(15,23,42,0.12)] backdrop-blur-md">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <div className="flex items-center gap-3 min-w-0">
            {hasCustomLogo ? (
              <>
                <BrandMark
                  displayName={branding.displayName}
                  logoUrl={branding.logoUrl}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">
                    {branding.displayName}
                  </p>
                  <p className="truncate text-xs font-mono text-slate-500">
                    {tenant?.subdomain || tenantContext.host}
                  </p>
                </div>
              </>
            ) : (
              <div className="space-y-1 min-w-0">
                <BrandMark
                  displayName={branding.displayName}
                  logoUrl="/medical365-logo.png"
                  variant="full"
                  size="sm"
                />
                <p className="truncate text-xs font-mono text-slate-500">
                  {tenant?.subdomain || tenantContext.host}
                </p>
              </div>
            )}
          </div>
          <StatusBadge value={status} />
        </div>

        <div className="mt-6 flex items-start gap-3.5">
          <div
            className={
              isSuspended
                ? "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700"
                : "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700"
            }
          >
            {isSuspended ? (
              <AlertTriangle className="h-5 w-5" />
            ) : (
              <Lock className="h-5 w-5" />
            )}
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Scope: {scope}
              {moduleName ? ` · ${moduleName}` : ""}
            </p>
            <h1 className="mt-1 text-lg font-extrabold text-slate-900">
              {title}
            </h1>
          </div>
        </div>

        <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50/80 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <ShieldAlert className="h-4 w-4 text-slate-500" />
            <span>Enforcement Reason</span>
          </div>
          <p className="mt-1.5 text-sm text-slate-800">
            {lockReason ?? `Status: ${status} (${scope})`}
          </p>
        </div>

        {supportPhone && (
          <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <span>Support Contact</span>
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-900 tabular-nums">
              <Phone className="h-3.5 w-3.5 text-teal-600" />
              {supportPhone}
            </span>
          </div>
        )}

        <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
          <Link
            href={returnLoginHref}
            className="med-btn-primary !w-auto !py-2.5 !px-4 !text-xs !rounded-xl"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Return to Sign In</span>
          </Link>
          <form action="/api/v1/auth/logout" method="POST">
            <button
              type="submit"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              Clear Active Session
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
