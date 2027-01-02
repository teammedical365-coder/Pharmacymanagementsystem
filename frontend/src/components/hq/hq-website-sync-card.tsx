"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarRange,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Loader2,
  UploadCloud,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";

interface WeekChoice {
  weekKey: string;
  fromDate: string;
  toDate: string;
}

interface TenantWebsiteSyncStatusResponse {
  ok?: boolean;
  isConnected?: boolean;
  isRunning?: boolean;
  totalOutlets?: number;
  scheduleEnabled?: boolean;
  scheduleSummary?: string;
  nextRunAt?: string | null;
  defaultWeekKey?: string;
  weekOptions?: WeekChoice[];
  lastWeekKey?: string | null;
  lastRunAt?: string | null;
  lastRunStatus?: "running" | "success" | "partial" | "failed" | "never";
  lastSyncedCount?: number;
  lastTotalCount?: number;
  publicPageUrl?: string;
}

function formatShortDateLabel(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
  });
}

function formatNextRunLabel(isoDate: string | null | undefined): string {
  if (!isoDate) return "";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatLastSyncSummary(data: TenantWebsiteSyncStatusResponse): string {
  const status = data.lastRunStatus ?? "never";
  if (status === "running" || data.isRunning) {
    return `Publishing outlets (${data.lastSyncedCount ?? 0}/${data.lastTotalCount ?? 0})...`;
  }
  if (status === "never" || !data.lastWeekKey) {
    return "Not published yet";
  }
  const wkMatch = data.lastWeekKey.match(/W(\d{2})$/i);
  const wkLabel = wkMatch ? `Week ${Number(wkMatch[1])}` : data.lastWeekKey;
  const datePart = formatShortDateLabel(data.lastRunAt);
  const counts = `${data.lastSyncedCount ?? 0}/${data.lastTotalCount ?? 0} outlets`;

  if (status === "success") {
    return datePart
      ? `${counts} synced • ${wkLabel} • ${datePart}`
      : `${counts} synced • ${wkLabel}`;
  }
  if (status === "partial") {
    return `${counts} synced (partial) • ${wkLabel}`;
  }
  return `Last attempt did not complete • ${wkLabel}`;
}

export function HqWebsiteSyncCard({ isHqOwner }: { isHqOwner: boolean }) {
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [statusData, setStatusData] =
    useState<TenantWebsiteSyncStatusResponse | null>(null);
  const [selectedWeekKey, setSelectedWeekKey] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const applyStatus = useCallback((data: TenantWebsiteSyncStatusResponse) => {
    setStatusData(data);
    if (data.defaultWeekKey) {
      setSelectedWeekKey((prev) => prev || data.defaultWeekKey!);
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    if (!isHqOwner) return;
    try {
      const res = await apiFetch<TenantWebsiteSyncStatusResponse>(
        "/api/v1/website-sync/status",
        {
          method: "GET",
          credentials: "include",
        }
      );
      if (res.status === 401 || res.status === 403 || !res.ok || !res.data?.ok) {
        setForbidden(true);
        return;
      }
      applyStatus(res.data);
    } catch {
      // Quietly ignore transient network issue
    }
  }, [isHqOwner, applyStatus]);

  useEffect(() => {
    if (!isHqOwner) return;
    let active = true;
    void apiFetch<TenantWebsiteSyncStatusResponse>(
      "/api/v1/website-sync/status",
      {
        method: "GET",
        credentials: "include",
      }
    )
      .then((res) => {
        if (!active) return;
        if (
          res.status === 401 ||
          res.status === 403 ||
          !res.ok ||
          !res.data?.ok
        ) {
          setForbidden(true);
          return;
        }
        applyStatus(res.data);
      })
      .catch(() => {
        // Quietly ignore transient network error
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isHqOwner, applyStatus]);

  const isRunning = Boolean(
    statusData?.isRunning || statusData?.lastRunStatus === "running"
  );

  // Poll cleanly while multi-outlet publish is in flight
  useEffect(() => {
    if (!isHqOwner || !isRunning) return;
    const interval = setInterval(() => {
      void refreshStatus();
    }, 2500);
    return () => clearInterval(interval);
  }, [isHqOwner, isRunning, refreshStatus]);

  if (!isHqOwner || forbidden || (isHqOwner && loading)) {
    return null;
  }

  if (!statusData?.isConnected) {
    return (
      <div className="no-print flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white/85 px-5 py-3 text-xs text-slate-500 shadow-2xs">
        <Globe className="h-4 w-4 shrink-0 text-slate-400" />
        <span>Website report sync is not enabled yet. Please contact support.</span>
      </div>
    );
  }

  async function handlePublishAll() {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        weekKey?: string;
        totalOutlets?: number;
      }>("/api/v1/website-sync/publish", {
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          weekKey: selectedWeekKey || undefined,
        }),
      });

      if (!res.ok || !res.data?.ok) {
        setFeedback({
          type: "error",
          text:
            res.data?.error ??
            "Could not publish right now. Please try again or contact support.",
        });
        await refreshStatus();
        return;
      }

      const wkMatch = (res.data.weekKey || selectedWeekKey).match(/W(\d{2})$/i);
      const wkLabel = wkMatch ? `Week ${Number(wkMatch[1])}` : res.data.weekKey;
      setFeedback({
        type: "success",
        text: `Publishing ${res.data.totalOutlets ?? statusData?.totalOutlets ?? 0} outlet(s) for ${wkLabel}...`,
      });
      await refreshStatus();
    } catch {
      setFeedback({
        type: "error",
        text: "Could not publish right now. Please try again or contact support.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const weekOptions = statusData.weekOptions ?? [];
  const nextRunText = formatNextRunLabel(statusData.nextRunAt);

  return (
    <section className="no-print rounded-2xl border border-teal-200/80 bg-white/95 px-5 py-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-teal-200 bg-teal-50 text-teal-700">
              <Globe className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Public Website Weekly Report
              </h2>
              <p className="text-[11.5px] text-slate-500">
                Publishes weekly stock and summary billing across your active outlets. Patient and doctor details are excluded.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex items-center">
            <CalendarRange className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
            <select
              value={selectedWeekKey}
              onChange={(e) => setSelectedWeekKey(e.target.value)}
              aria-label="Reporting Week"
              className="rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
            >
              {weekOptions.map((w) => (
                <option key={w.weekKey} value={w.weekKey}>
                  {w.weekKey} ({w.fromDate} → {w.toDate})
                </option>
              ))}
            </select>
          </div>

          {statusData.publicPageUrl ? (
            <a
              href={statusData.publicPageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-3.5 w-3.5 text-teal-600" />
              <span>View Live Page</span>
            </a>
          ) : null}

          <button
            type="button"
            disabled={submitting || isRunning}
            onClick={handlePublishAll}
            className="btn-pharma-primary"
          >
            {submitting || isRunning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UploadCloud className="h-4 w-4" />
            )}
            <span>
              {submitting || isRunning
                ? "Publishing..."
                : "Publish All Outlets Now"}
            </span>
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={
              statusData.lastRunStatus === "success"
                ? "inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800"
                : statusData.lastRunStatus === "partial"
                  ? "inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800"
                  : "inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600"
            }
          >
            <CheckCircle2 className="h-3 w-3" />
            <span>{formatLastSyncSummary(statusData)}</span>
          </span>

          {statusData.scheduleEnabled ? (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-600">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              <span>
                Auto-sync: {statusData.scheduleSummary}
                {nextRunText ? ` • Next run: ${nextRunText}` : ""}
              </span>
            </span>
          ) : null}
        </div>

        {feedback ? (
          <span
            className={
              feedback.type === "success"
                ? "inline-flex items-center gap-1.5 font-semibold text-emerald-700"
                : "inline-flex items-center gap-1.5 font-semibold text-rose-700"
            }
          >
            {feedback.type === "success" ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5" />
            )}
            <span>{feedback.text}</span>
          </span>
        ) : null}
      </div>
    </section>
  );
}
