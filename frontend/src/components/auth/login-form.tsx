"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
} from "lucide-react";
import { useThemeBranding } from "@/components/providers/theme-provider";
import { apiFetch } from "@/lib/api-client";
import { AuthPortalShell } from "./auth-portal-shell";

interface LoginFormProps {
  portalMode?: "tenant" | "super_admin";
  tenantNotFound?: boolean;
  nextPath?: string;
  tenantSlug?: string;
  activeSession?: {
    name: string;
    email: string;
    role: string;
    homePath: string;
  } | null;
}

export function LoginForm({
  portalMode = "tenant",
  tenantNotFound = false,
  nextPath,
  tenantSlug,
  activeSession,
}: LoginFormProps) {
  const branding = useThemeBranding();
  const isSuperAdminPortal = portalMode === "super_admin";
  const normalizedTenantSlug = isSuperAdminPortal
    ? ""
    : (tenantSlug ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const hasCustomBrand =
    !isSuperAdminPortal &&
    !tenantNotFound &&
    branding.whiteLabelActive &&
    Boolean(branding.logoUrl) &&
    branding.logoUrl !== "/medical365-logo.png";

  const footerBrandName =
    !isSuperAdminPortal && !tenantNotFound && branding.whiteLabelActive
      ? branding.displayName
      : "Medical 365";

  const workspacePillText = isSuperAdminPortal
    ? `Platform Master Console · ${branding.host}`
    : tenantNotFound
      ? `Portal · ${normalizedTenantSlug || branding.host}`
      : branding.tenantName
        ? `${branding.tenantName} · ${branding.subdomain || branding.host}`
        : normalizedTenantSlug
          ? `Portal · ${normalizedTenantSlug}`
          : branding.subdomain || branding.host;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const loginEndpoint = isSuperAdminPortal
      ? "/api/v1/auth/super-admin/login"
      : "/api/v1/auth/login";

    try {
      const result = await apiFetch<{
        ok?: boolean;
        error?: string;
        locked?: boolean;
        redirectTo?: string;
      }>(loginEndpoint, {
        method: "POST",
        headers: normalizedTenantSlug
          ? { "x-tenant-slug": normalizedTenantSlug }
          : undefined,
        body: JSON.stringify({
          email,
          password,
          portalMode: isSuperAdminPortal ? "super_admin" : "tenant",
          ...(normalizedTenantSlug ? { tenantSlug: normalizedTenantSlug } : {}),
        }),
      });

      const data = result.data;

      if (data?.locked && data.redirectTo) {
        window.location.assign(data.redirectTo);
        return;
      }

      if (!result.ok || !data?.ok) {
        setError(
          data?.error ?? "Unable to sign in. Please verify your credentials."
        );
        setSubmitting(false);
        return;
      }

      const safeNext =
        nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
          ? nextPath
          : null;

      const target =
        safeNext && data.redirectTo && safeNext.startsWith(data.redirectTo)
          ? safeNext
          : data.redirectTo ?? "/";

      window.location.assign(target);
    } catch {
      setError("Network error while contacting authentication service.");
      setSubmitting(false);
    }
  }

  return (
    <AuthPortalShell
      workspacePillText={workspacePillText}
      useCustomBrand={hasCustomBrand}
      footerBrandName={footerBrandName}
      activeSession={activeSession}
    >
      {tenantNotFound ? (
        <div className="space-y-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600">
            <AlertCircle className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
              Pharmacy portal not found
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              No active pharmacy organization matched{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-slate-800">
                {normalizedTenantSlug || branding.host}
              </code>
              . Verify your pharmacy workspace code or contact your
              administrator.
            </p>
          </div>
          <Link href="/login" className="med-btn-primary">
            <span>Back to Pharmacy Finder</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      ) : (
        <>
          <div className="text-center mb-6">
            <div className="inline-flex flex-col items-center">
              <h2 className="med-colorful-title">
                {isSuperAdminPortal ? "Platform Sign In" : "Sign In"}
              </h2>
              <div className="mt-2 flex justify-center" aria-hidden="true">
                <span className="med-title-animated-underline" />
              </div>
            </div>
            <p className="mt-2.5 text-xs font-medium text-slate-500">
              {isSuperAdminPortal ? (
                <>
                  Sign in to{" "}
                  <strong className="text-slate-700">
                    Super Admin Governance Console
                  </strong>
                </>
              ) : (
                <>
                  Sign in to{" "}
                  <strong className="text-slate-700">
                    {branding.displayName}
                  </strong>{" "}
                  workspace
                </>
              )}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {!isSuperAdminPortal && normalizedTenantSlug && (
              <input
                type="hidden"
                name="tenantSlug"
                value={normalizedTenantSlug}
              />
            )}
            <div>
              <label
                htmlFor="email"
                className="block text-[11.5px] font-bold uppercase tracking-wider text-slate-700 mb-1.5"
              >
                Work Email
              </label>
              <div className="med-input-box">
                <Mail className="med-input-icon h-4 w-4" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    isSuperAdminPortal
                      ? "admin@medical365.in"
                      : "name@company.com"
                  }
                  disabled={submitting}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-[11.5px] font-bold uppercase tracking-wider text-slate-700 mb-1.5"
              >
                Password
              </label>
              <div className="med-input-box">
                <Lock className="med-input-icon h-4 w-4" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={submitting}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3.5 text-violet-400 hover:text-violet-700 transition-colors p-1"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={
                !isSuperAdminPortal && branding.whiteLabelActive
                  ? {
                      background:
                        "linear-gradient(135deg, var(--brand-primary) 0%, var(--brand-accent) 100%)",
                    }
                  : undefined
              }
              className="med-btn-primary mt-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Verifying session...</span>
                </>
              ) : (
                <>
                  <span>Sign In</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          <div className="med-security-banner">
            <ShieldCheck className="h-4 w-4 shrink-0 text-violet-600" />
            <p className="text-[11px] font-semibold leading-snug text-purple-900">
              Your security is our priority. All data is encrypted and securely
              protected.
            </p>
          </div>

          {!isSuperAdminPortal && normalizedTenantSlug && (
            <div className="mt-3 text-center">
              <Link
                href="/login"
                className="text-[11px] font-semibold text-teal-700 hover:underline"
              >
                Switch pharmacy workspace
              </Link>
            </div>
          )}

          {!isSuperAdminPortal &&
            (branding.supportPhone || branding.invoiceFooter) && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-purple-100 pt-3 text-[11px] text-slate-500">
                {branding.invoiceFooter ? (
                  <span className="truncate">{branding.invoiceFooter}</span>
                ) : (
                  <span />
                )}
                {branding.supportPhone && (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 tabular-nums">
                    <Phone className="h-3 w-3 text-teal-600" />
                    {branding.supportPhone}
                  </span>
                )}
              </div>
            )}
        </>
      )}
    </AuthPortalShell>
  );
}
