"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Phone,
} from "lucide-react";
import { useThemeBranding } from "@/components/providers/theme-provider";
import { BrandMark } from "@/components/ui/brand-mark";
import { apiFetch } from "@/lib/api-client";

interface LoginFormProps {
  nextPath?: string;
  activeSession?: {
    name: string;
    email: string;
    role: string;
    homePath: string;
  } | null;
}

export function LoginForm({ nextPath, activeSession }: LoginFormProps) {
  const branding = useThemeBranding();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
        body: JSON.stringify({ email, password }),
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
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-4">
        {activeSession && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              <span className="truncate">
                Signed in as <strong>{activeSession.name}</strong>
              </span>
            </div>
            <Link
              href={activeSession.homePath}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-800 hover:underline"
            >
              Open Console
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white p-7 sm:p-8 shadow-xs">
          <div
            className="absolute inset-x-0 top-0 h-1 bg-brand-primary"
            aria-hidden="true"
          />

          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-5">
            <div className="flex items-center gap-3 min-w-0">
              <BrandMark
                displayName={branding.displayName}
                logoUrl={branding.logoUrl}
                size="md"
              />
              <div className="min-w-0">
                <h1 className="truncate text-base font-semibold tracking-tight text-slate-900">
                  {branding.displayName}
                </h1>
                <p className="truncate text-xs font-mono text-slate-500">
                  {branding.subdomain || branding.host}
                </p>
              </div>
            </div>

            <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-600">
              <Lock className="h-3 w-3 text-brand-primary" />
              Sign In
            </span>
          </div>

          <div className="mt-5 mb-5">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">
              Sign in to {branding.displayName}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Enter your work email and password to access your authorized console.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-medium text-slate-700"
              >
                Work Email
              </label>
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
                className="mt-1.5 block w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/15 disabled:bg-slate-50 disabled:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  disabled={submitting}
                  className="block w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none focus:ring-2 focus:ring-brand-primary/15 disabled:bg-slate-50 disabled:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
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
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-primary px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-95 focus:outline-none focus:ring-2 focus:ring-brand-primary/30 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Verifying session...</span>
                </>
              ) : (
                <>
                  <span>Sign in</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {(branding.supportPhone || branding.invoiceFooter) && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-[11px] text-slate-500">
              {branding.invoiceFooter ? (
                <span className="truncate">{branding.invoiceFooter}</span>
              ) : (
                <span />
              )}
              {branding.supportPhone && (
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 tabular-nums">
                  <Phone className="h-3 w-3 text-brand-primary" />
                  {branding.supportPhone}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
