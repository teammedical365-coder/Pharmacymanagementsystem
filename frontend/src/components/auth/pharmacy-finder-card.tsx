"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, ArrowRight, Search, ShieldCheck } from "lucide-react";
import { RESERVED_PATH_SEGMENTS } from "@/lib/hostname-resolver";
import { useThemeBranding } from "@/components/providers/theme-provider";
import { AuthPortalShell } from "./auth-portal-shell";

interface PharmacyFinderCardProps {
  nextPath?: string;
}

const SLUG_FORMAT_RE = /^[a-z0-9][a-z0-9-]*$/;

export function PharmacyFinderCard({ nextPath }: PharmacyFinderCardProps) {
  const branding = useThemeBranding();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [navigating, setNavigating] = useState(false);

  function handleContinue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const normalized = code.trim().toLowerCase();
    if (!normalized) {
      setError("Please enter your pharmacy workspace code.");
      return;
    }
    if (!SLUG_FORMAT_RE.test(normalized)) {
      setError(
        "Pharmacy code must start with a letter or number and contain only lowercase letters, numbers, and hyphens."
      );
      return;
    }
    if (RESERVED_PATH_SEGMENTS.has(normalized)) {
      setError(
        `"${normalized}" is a reserved route. Enter your pharmacy workspace code instead.`
      );
      return;
    }

    setNavigating(true);

    const safeNext =
      nextPath &&
      nextPath.startsWith("/") &&
      !nextPath.startsWith("//") &&
      !nextPath.startsWith("/super-admin")
        ? nextPath
        : null;

    const target = safeNext
      ? `/${encodeURIComponent(normalized)}/login?next=${encodeURIComponent(safeNext)}`
      : `/${encodeURIComponent(normalized)}/login`;

    window.location.assign(target);
  }

  return (
    <AuthPortalShell workspacePillText={branding.host}>
      <div className="text-center mb-6">
        <div className="inline-flex flex-col items-center">
          <h2 className="med-colorful-title">Find Your Pharmacy</h2>
          <div className="mt-2 flex justify-center" aria-hidden="true">
            <span className="med-title-animated-underline" />
          </div>
        </div>
        <p className="mt-2.5 text-xs font-medium text-slate-500">
          Enter your pharmacy code or slug to open your sign-in portal
        </p>
      </div>

      {nextPath && (
        <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-medium text-sky-900">
          Enter your pharmacy code to sign in and continue.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleContinue} className="space-y-4">
        <div>
          <label
            htmlFor="pharmacyCode"
            className="block text-[11.5px] font-bold uppercase tracking-wider text-slate-700 mb-1.5"
          >
            Pharmacy Code / Slug
          </label>
          <div className="med-input-box">
            <Search className="med-input-icon h-4 w-4" />
            <input
              id="pharmacyCode"
              name="pharmacyCode"
              type="text"
              autoComplete="organization"
              autoCapitalize="none"
              autoCorrect="off"
              required
              value={code}
              onChange={(e) =>
                setCode(
                  e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")
                )
              }
              placeholder="e.g. aryan"
              disabled={navigating}
            />
          </div>
          <p className="mt-1.5 text-[11px] font-mono text-slate-500 truncate">
            Portal URL: /{code || "your-code"}/login
          </p>
        </div>

        <button
          type="submit"
          disabled={navigating}
          className="med-btn-primary mt-2"
        >
          <span>{navigating ? "Opening Portal..." : "Continue to Login"}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>

      <div className="med-security-banner">
        <ShieldCheck className="h-4 w-4 shrink-0 text-violet-600" />
        <p className="text-[11px] font-semibold leading-snug text-purple-900">
          Dedicated tenant isolation ensures every pharmacy connects only to its
          authorized outlets and stock.
        </p>
      </div>
    </AuthPortalShell>
  );
}
