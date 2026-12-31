"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  HeartPulse,
  Loader2,
  Lock,
  Mail,
  PackageCheck,
  Phone,
  ReceiptText,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { useThemeBranding } from "@/components/providers/theme-provider";
import { BrandMark } from "@/components/ui/brand-mark";
import { apiFetch } from "@/lib/api-client";

interface LoginFormProps {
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
  nextPath,
  tenantSlug,
  activeSession,
}: LoginFormProps) {
  const branding = useThemeBranding();
  const normalizedTenantSlug = (tenantSlug ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const hasCustomBrand =
    branding.whiteLabelActive &&
    Boolean(branding.logoUrl) &&
    branding.logoUrl !== "/medical365-logo.png";

  const footerBrandName = branding.whiteLabelActive
    ? branding.displayName
    : "Medical 365";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const result = await apiFetch<{
        ok?: boolean;
        error?: string;
        locked?: boolean;
        redirectTo?: string;
      }>("/api/v1/auth/login", {
        method: "POST",
        headers: normalizedTenantSlug
          ? { "x-tenant-slug": normalizedTenantSlug }
          : undefined,
        body: JSON.stringify({
          email,
          password,
          ...(normalizedTenantSlug ? { tenantSlug: normalizedTenantSlug } : {}),
        }),
      });

      const data = result.data;

      if (data?.locked && data.redirectTo) {
        window.location.assign(data.redirectTo);
        return;
      }

      if (!result.ok || !data?.ok) {
        setError(data?.error ?? "Unable to sign in. Please verify your credentials.");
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
    <div className="med-portal-page">
      {/* Ambient Clinical Frosted Overlay + Dot Grid */}
      <div className="med-bg-overlay" />
      <div className="med-particles-grid" />

      {/* Main 3-Column HMS Login Layout */}
      <div className="med-main-content">
        {/* Left Section: Brand + Headline + 3 Feature Cards + Live ECG */}
        <div className="med-left-section">
          <div className="space-y-2">
            <div className="med-brand-row">
              {hasCustomBrand ? (
                <div className="flex items-center gap-3 min-w-0">
                  <BrandMark
                    displayName={branding.displayName}
                    logoUrl={branding.logoUrl}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-lg font-extrabold tracking-tight text-slate-900">
                      {branding.displayName}
                    </p>
                    <p className="truncate text-xs font-mono text-slate-500">
                      {branding.subdomain || branding.host}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/medical365-logo.png"
                    alt={branding.displayName || "Medical 365"}
                    className="med-brand-logo-img"
                  />
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-200/80 bg-white/85 px-2.5 py-0.5 text-[11px] font-mono font-semibold text-slate-600 shadow-2xs">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    <span>
                      {branding.tenantName
                        ? `${branding.tenantName} · ${branding.subdomain || branding.host}`
                        : normalizedTenantSlug
                          ? `Portal · ${normalizedTenantSlug}`
                          : branding.subdomain || branding.host}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="med-feature-stack">
            <div className="med-hero-text mb-3">
              <h1>
                Smarter Pharmacy
                <br />
                <span className="text-teal">Better Control</span>
              </h1>
            </div>

            <div className="med-feature-card">
              <div className="med-feature-icon feat-teal">
                <PackageCheck className="h-4 w-4" />
              </div>
              <div className="med-feature-info">
                <h4>Batch &amp; Expiry Control</h4>
                <p>Track stock, batches &amp; expiry alerts live</p>
              </div>
              <span className="med-status-pulse pulse-teal" />
            </div>

            <div className="med-feature-card">
              <div className="med-feature-icon feat-purple">
                <ReceiptText className="h-4 w-4" />
              </div>
              <div className="med-feature-info">
                <h4>Smart Invoice &amp; Billing</h4>
                <p>Auto-import PDF bills &amp; print GST receipts</p>
              </div>
              <span className="med-status-pulse pulse-purple" />
            </div>

            <div className="med-feature-card">
              <div className="med-feature-icon feat-blue">
                <TrendingUp className="h-4 w-4" />
              </div>
              <div className="med-feature-info">
                <h4>Multi-Outlet Insights</h4>
                <p>Monitor collections, profit &amp; low stock</p>
              </div>
              <span className="med-status-pulse pulse-blue" />
            </div>
          </div>

          {/* Bottom Live Animated ECG Heartbeat Strip */}
          <div className="med-ecg-bottom-bar">
            <div
              className="med-heart-badge-circle"
              title="Clinical Pharmacy Suite Active"
            >
              <HeartPulse className="h-5 w-5" />
            </div>

            <div className="med-trusted-badge">
              <Building2 className="h-3.5 w-3.5 text-teal-600 shrink-0" />
              <span>Built for Retail &amp; Multi-Outlet Pharmacies</span>
            </div>

            <div className="med-ecg-svg-track" aria-hidden="true">
              <svg
                className="med-ecg-svg"
                viewBox="0 0 800 48"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  d="M0 24 L60 24 L75 24 L85 10 L95 38 L105 4 L115 44 L125 24 L140 24 L200 24 L215 24 L225 10 L235 38 L245 4 L255 44 L265 24 L280 24 L340 24 L355 24 L365 10 L375 38 L385 4 L395 44 L405 24 L420 24 L480 24 L495 24 L505 10 L515 38 L525 4 L535 44 L545 24 L560 24 L620 24 L635 24 L645 10 L655 38 L665 4 L675 44 L685 24 L700 24 L800 24"
                  stroke="#0ea5e9"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M0 24 L60 24 L75 24 L85 10 L95 38 L105 4 L115 44 L125 24 L140 24 L200 24 L215 24 L225 10 L235 38 L245 4 L255 44 L265 24 L280 24 L340 24 L355 24 L365 10 L375 38 L385 4 L395 44 L405 24 L420 24 L480 24 L495 24 L505 10 L515 38 L525 4 L535 44 L545 24 L560 24 L620 24 L635 24 L645 10 L655 38 L665 4 L675 44 L685 24 L700 24 L800 24"
                  stroke="#10b981"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.8"
                />
              </svg>
            </div>
          </div>
        </div>

        {/* Center Section: Pharmacy Counter Hero Visual */}
        <div className="med-center-doctor-stage">
          <div className="med-doctor-container">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/pharmacy-login-hero.png"
              alt="Modern pharmacy counter managed with Medical 365"
              className="med-doctor-img object-cover object-top"
            />
          </div>
        </div>

        {/* Right Section: Floating Glass Sign-In Card */}
        <div className="med-right-card-wrapper space-y-3">
          {activeSession && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/95 px-4 py-3 text-xs text-emerald-950 shadow-sm backdrop-blur-sm">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="truncate">
                  Signed in as <strong>{activeSession.name}</strong>
                </span>
              </div>
              <Link
                href={activeSession.homePath}
                className="inline-flex shrink-0 items-center gap-1 font-bold text-emerald-700 hover:underline"
              >
                Open Console
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}

          <div className="med-auth-card">
            <div className="text-center mb-6">
              <div className="inline-flex flex-col items-center">
                <h2 className="med-colorful-title">Sign In</h2>
                <div className="mt-2 flex justify-center" aria-hidden="true">
                  <span className="med-title-animated-underline" />
                </div>
              </div>
              <p className="mt-2.5 text-xs font-medium text-slate-500">
                Sign in to <strong className="text-slate-700">{branding.displayName}</strong> workspace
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
              {normalizedTenantSlug && (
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
                    placeholder="name@company.com"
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
                  branding.whiteLabelActive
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

            {(branding.supportPhone || branding.invoiceFooter) && (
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
          </div>
        </div>
      </div>

      {/* Bottom Footer */}
      <footer className="med-footer-row">
        <span>© 2026 {footerBrandName}. All rights reserved.</span>
      </footer>
    </div>
  );
}
