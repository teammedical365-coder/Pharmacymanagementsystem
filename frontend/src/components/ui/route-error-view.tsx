"use client";

import Link from "next/link";
import { AlertCircle, ArrowLeft, RefreshCw } from "lucide-react";

export function RouteErrorView({
  error,
  reset,
  backHref,
  backLabel,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  backHref: string;
  backLabel: string;
}) {
  return (
    <div className="mx-auto max-w-xl rounded-xl border border-slate-200/80 bg-white p-8 shadow-sm">
      <div className="flex items-start gap-3.5">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
          <AlertCircle className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-slate-950">
            Unable to load this workspace view
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
            {error.message ||
              "An unexpected error or backend timeout occurred while rendering this page."}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-medium text-white hover:opacity-95"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Try Again
            </button>
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {backLabel}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
