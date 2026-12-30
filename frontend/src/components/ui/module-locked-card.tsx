import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";

interface ModuleLockedCardProps {
  title: string;
  moduleKey: string;
  message: string;
  backHref: string;
  backLabel: string;
}

export function ModuleLockedCard({
  title,
  moduleKey,
  message,
  backHref,
  backLabel,
}: ModuleLockedCardProps) {
  return (
    <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
      <div className="flex items-start gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700">
          <Lock className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-semibold text-slate-900">{title}</h1>
            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
              Module Locked
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {message}
          </p>
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            Entitlement key:{" "}
            <code className="font-mono font-semibold text-slate-800">
              {moduleKey}
            </code>{" "}
            — Contact Platform Super Admin to enable this module on your
            organization subscription.
          </div>
          <div className="mt-5">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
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
