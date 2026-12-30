"use client";

import { useState } from "react";
import {
  AlertCircle,
  CalendarRange,
  Download,
  FileSpreadsheet,
  Loader2,
} from "lucide-react";

const IST_OFFSET_MS = 330 * 60 * 1000;

function formatUtcDateStr(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getIstWeekWindow(offsetWeeks = 0): {
  weekStart: string;
  weekEnd: string;
} {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  const utcDay = istNow.getUTCDay();
  const daysSinceMonday = (utcDay + 6) % 7;
  const mondayMs =
    Date.UTC(
      istNow.getUTCFullYear(),
      istNow.getUTCMonth(),
      istNow.getUTCDate()
    ) -
    (daysSinceMonday + offsetWeeks * 7) * 86_400_000;
  const sundayMs = mondayMs + 6 * 86_400_000;
  return {
    weekStart: formatUtcDateStr(new Date(mondayMs)),
    weekEnd: formatUtcDateStr(new Date(sundayMs)),
  };
}

function extractFilenameFromHeader(
  contentDisposition: string | null,
  fallback: string
): string {
  if (!contentDisposition) return fallback;
  const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].replace(/["']/g, "").trim());
    } catch {
      // fall through
    }
  }
  const plainMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallback;
}

export interface ExportBranchOption {
  id: string;
  name: string;
  code: string;
  isMainBranch?: boolean;
}

interface WeeklyFsdaExportBarProps {
  scope: "pharmacy" | "master";
  mode: "inventory" | "billing" | "both";
  branches?: ExportBranchOption[];
  selectedBranchId?: string;
  onBranchChange?: (branchId: string) => void;
}

export function WeeklyFsdaExportBar({
  scope,
  mode,
  branches,
  selectedBranchId,
  onBranchChange,
}: WeeklyFsdaExportBarProps) {
  const initialRange = getIstWeekWindow(0);
  const [preset, setPreset] = useState<"this" | "last" | "prev2" | "custom">(
    "this"
  );
  const [weekStart, setWeekStart] = useState(initialRange.weekStart);
  const [weekEnd, setWeekEnd] = useState(initialRange.weekEnd);
  const [internalBranchId, setInternalBranchId] = useState("");
  const [downloadingType, setDownloadingType] = useState<
    "inventory" | "billing" | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hasBranchSelector = branches !== undefined;
  const activeBranchId = hasBranchSelector
    ? selectedBranchId && branches.some((b) => b.id === selectedBranchId)
      ? selectedBranchId
      : internalBranchId && branches.some((b) => b.id === internalBranchId)
        ? internalBranchId
        : branches[0]?.id ?? ""
    : "";

  const selectedBranch = hasBranchSelector
    ? branches.find((b) => b.id === activeBranchId) ?? null
    : null;

  const headingTitle =
    mode === "inventory"
      ? "Weekly Inventory CSV"
      : mode === "billing"
        ? "Weekly Billing CSV"
        : "Weekly Reports CSV";

  function applyPreset(next: "this" | "last" | "prev2") {
    setPreset(next);
    setErrorMsg(null);
    const offset = next === "this" ? 0 : next === "last" ? 1 : 2;
    const range = getIstWeekWindow(offset);
    setWeekStart(range.weekStart);
    setWeekEnd(range.weekEnd);
  }

  function handleBranchSelect(nextBranchId: string) {
    setErrorMsg(null);
    setInternalBranchId(nextBranchId);
    onBranchChange?.(nextBranchId);
  }

  async function handleDownload(kind: "inventory" | "billing") {
    setErrorMsg(null);
    if (hasBranchSelector && (!activeBranchId || branches.length === 0)) {
      setErrorMsg("Select a branch to export its weekly CSV report.");
      return;
    }
    if (!weekStart || !weekEnd) {
      setErrorMsg("Select both Week Start and Week End dates.");
      return;
    }
    if (weekEnd < weekStart) {
      setErrorMsg("Week End date must be on or after Week Start date.");
      return;
    }

    setDownloadingType(kind);
    try {
      const params = new URLSearchParams({ weekStart, weekEnd });
      if (scope === "master") {
        params.set("branchId", activeBranchId);
      }

      const basePath =
        scope === "master"
          ? `/api/v1/master/oversight/exports/weekly-${kind}`
          : `/api/v1/pharmacy/exports/weekly-${kind}`;

      const res = await fetch(`${basePath}?${params.toString()}`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
      });

      if (!res.ok) {
        let errText = `Export failed (${res.status})`;
        try {
          const payload = (await res.json()) as { error?: string };
          if (payload?.error) errText = payload.error;
        } catch {
          // ignore non-JSON error
        }
        setErrorMsg(errText);
        setDownloadingType(null);
        return;
      }

      const blob = await res.blob();
      const codeSuffix = selectedBranch?.code
        ? `-${selectedBranch.code}`
        : "";
      const fallbackName = `weekly-${kind}${codeSuffix}-${weekStart}-to-${weekEnd}.csv`;
      const filename = extractFilenameFromHeader(
        res.headers.get("content-disposition"),
        fallbackName
      );

      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = blobUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      setErrorMsg("Network error while exporting weekly CSV.");
    } finally {
      setDownloadingType(null);
    }
  }

  const exportDisabled =
    downloadingType !== null ||
    (hasBranchSelector && (!activeBranchId || branches.length === 0));

  return (
    <div className="no-print rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs space-y-2.5 text-xs">
      {/* Top Row: Heading + Selected Branch Badge & Branch Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
            <FileSpreadsheet className="h-4 w-4 text-teal-600" />
            <span>{headingTitle}</span>
          </div>
          {selectedBranch ? (
            <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
              {selectedBranch.code} · {selectedBranch.name}
            </span>
          ) : null}
        </div>

        {hasBranchSelector ? (
          <div className="flex items-center gap-2">
            <label
              htmlFor="weekly-export-branch-select"
              className="font-semibold text-slate-600 whitespace-nowrap"
            >
              Branch:
            </label>
            <select
              id="weekly-export-branch-select"
              value={activeBranchId}
              disabled={branches.length === 0}
              onChange={(e) => handleBranchSelect(e.target.value)}
              className="min-w-[210px] rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 disabled:bg-slate-50 disabled:text-slate-400"
            >
              {branches.length === 0 ? (
                <option value="">No branches available</option>
              ) : (
                branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))
              )}
            </select>
          </div>
        ) : null}
      </div>

      {/* Controls Row: Presets + Date Range + Compact Export Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(
              [
                { id: "this", label: "This Week" },
                { id: "last", label: "Last Week" },
                { id: "prev2", label: "Previous Week" },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => applyPreset(item.id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  preset === item.id
                    ? "bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <CalendarRange className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              type="date"
              aria-label="Week Start"
              value={weekStart}
              onChange={(e) => {
                setPreset("custom");
                setWeekStart(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] tabular-nums"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              aria-label="Week End"
              value={weekEnd}
              onChange={(e) => {
                setPreset("custom");
                setWeekEnd(e.target.value);
              }}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11.5px] tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {mode === "inventory" || mode === "both" ? (
            <button
              type="button"
              disabled={exportDisabled}
              onClick={() => void handleDownload("inventory")}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {downloadingType === "inventory" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Export Weekly Inventory CSV</span>
            </button>
          ) : null}

          {mode === "billing" || mode === "both" ? (
            <button
              type="button"
              disabled={exportDisabled}
              onClick={() => void handleDownload("billing")}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {downloadingType === "billing" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Export Weekly Billing CSV</span>
            </button>
          ) : null}
        </div>
      </div>

      {errorMsg ? (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      ) : null}
    </div>
  );
}
