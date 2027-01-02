"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileArchive,
  FileSpreadsheet,
  Globe,
  History,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Wifi,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn, formatDateTime } from "@/lib/utils";
import {
  buildWebsiteSyncSetupKit,
  WEBSITE_SYNC_PLATFORM_OPTIONS,
  type WebsiteSyncPlatformType,
} from "@/lib/website-sync-kits";

interface OutletOption {
  id: string;
  name: string;
  code: string;
  outletCode: string;
  isMainBranch: boolean;
  status: string;
}

interface WeekOption {
  weekKey: string;
  fromDate: string;
  toDate: string;
}

type SyncScope = "all_active" | "selected";
type SyncFrequency = "weekly" | "daily" | "monthly" | "custom_days";
type WeekRangeMode = "previous_completed_week" | "current_week_to_date";

interface WebsiteSyncConfigDto {
  enabled: boolean;
  syncScope: SyncScope;
  selectedBranchIds: string[];
  platformType: WebsiteSyncPlatformType;
  storeDisplayName: string;
  storeCode: string;
  endpointUrl: string;
  publicPageUrl: string;
  hasSecret: boolean;
  secretMasked: string | null;
  billingMode: "anonymized_lines" | "medicine_summary";
  includePtrPtc: boolean;
  autoSyncEnabled: boolean;
  frequency: SyncFrequency;
  daysOfWeek: number[];
  dayOfMonth: number;
  timeOfDay: string;
  timezone: string;
  weekRangeMode: WeekRangeMode;
  nextRunAt: string | null;
  scheduleSummary: string;
  activeRunId: string | null;
  retryCount: number;
  pendingRetryCount: number;
  lastRunId: string | null;
  lastRunAt: string | null;
  lastWeekKey: string | null;
  lastRunStatus: "running" | "success" | "partial" | "failed" | "never";
  lastSyncedCount: number;
  lastTotalCount: number;
}

interface PreviewResponse {
  ok?: boolean;
  error?: string;
  branchId: string;
  branchName: string;
  outletCode: string;
  weekKey: string;
  fromDate: string;
  toDate: string;
  billingMode: string;
  includePtrPtc: boolean;
  inventoryRows: number;
  billingRows: number;
  inventorySha256: string;
  billingSha256: string;
  piiExcluded: boolean;
  inventoryPreview: {
    headers: string[];
    rows: Array<Array<string | number>>;
  };
  billingPreview: {
    headers: string[];
    rows: Array<Array<string | number>>;
  };
}

interface SyncLogDto {
  id: string;
  runId: string;
  branchId: string;
  outletCode: string;
  branchName: string;
  weekKey: string;
  fromDate: string;
  toDate: string;
  triggeredByRole: string;
  triggerSource: "SUPER_ADMIN" | "HQ_ADMIN" | "SCHEDULER";
  attempt: number;
  endpointUrl: string;
  inventoryRows: number;
  billingRows: number;
  inventorySha256: string;
  billingSha256: string;
  httpStatus: number | null;
  status: "success" | "failed";
  errorMessage: string;
  createdAt: string;
}

interface SyncRunGroupDto {
  runId: string;
  weekKey: string;
  fromDate: string;
  toDate: string;
  triggerSource: "SUPER_ADMIN" | "HQ_ADMIN" | "SCHEDULER";
  triggeredByRole: string;
  attempt: number;
  createdAt: string;
  totalOutlets: number;
  syncedCount: number;
  failedCount: number;
  status: "success" | "partial" | "failed";
  items: SyncLogDto[];
}

const WEEKDAYS = [
  { val: 1, short: "Mon" },
  { val: 2, short: "Tue" },
  { val: 3, short: "Wed" },
  { val: 4, short: "Thu" },
  { val: 5, short: "Fri" },
  { val: 6, short: "Sat" },
  { val: 0, short: "Sun" },
];

const TIMEZONE_OPTIONS = [
  "Asia/Kolkata",
  "UTC",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
];

function downloadTextBlob(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function WebsiteSyncAdminTab({
  tenantId,
  tenantName,
}: {
  tenantId: string;
  tenantName: string;
}) {
  const [loading, setLoading] = useState(true);
  const [outlets, setOutlets] = useState<OutletOption[]>([]);
  const [weekOptions, setWeekOptions] = useState<WeekOption[]>([]);
  const [selectedWeekKey, setSelectedWeekKey] = useState("");
  const [previewBranchId, setPreviewBranchId] = useState("");

  // Connection & Scope fields
  const [enabled, setEnabled] = useState(false);
  const [syncScope, setSyncScope] = useState<SyncScope>("all_active");
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [platformType, setPlatformType] =
    useState<WebsiteSyncPlatformType>("html_php");
  const [storeDisplayName, setStoreDisplayName] = useState(tenantName);
  const [storeCode, setStoreCode] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [publicPageUrl, setPublicPageUrl] = useState("");
  const [billingMode, setBillingMode] = useState<
    "anonymized_lines" | "medicine_summary"
  >("anonymized_lines");
  const [includePtrPtc, setIncludePtrPtc] = useState(true);
  const [hasSecret, setHasSecret] = useState(false);
  const [secretMasked, setSecretMasked] = useState<string | null>(null);

  // Auto-Scheduler fields
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(false);
  const [frequency, setFrequency] = useState<SyncFrequency>("weekly");
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1]);
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const [timeOfDay, setTimeOfDay] = useState("06:00");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [weekRangeMode, setWeekRangeMode] = useState<WeekRangeMode>(
    "previous_completed_week"
  );
  const [nextRunAt, setNextRunAt] = useState<string | null>(null);
  const [scheduleSummary, setScheduleSummary] = useState(
    "Manual publish only (auto-sync disabled)"
  );

  // Run telemetry
  const [lastRunStatus, setLastRunStatus] = useState<
    "running" | "success" | "partial" | "failed" | "never"
  >("never");
  const [lastRunAt, setLastRunAt] = useState<string | null>(null);
  const [lastWeekKey, setLastWeekKey] = useState<string | null>(null);
  const [lastSyncedCount, setLastSyncedCount] = useState(0);
  const [lastTotalCount, setLastTotalCount] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  const [pendingRetryCount, setPendingRetryCount] = useState(0);

  // Action states
  const [saving, setSaving] = useState(false);
  const [rotatingSecret, setRotatingSecret] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [retryingRunId, setRetryingRunId] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloadingFormat, setDownloadingFormat] = useState<string | null>(
    null
  );

  // Modals / feedback / accordion
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    httpStatus: number | null;
    latencyMs: number;
    message: string;
  } | null>(null);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [selectedKitFileIdx, setSelectedKitFileIdx] = useState(0);
  const [copiedKitFile, setCopiedKitFile] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [runs, setRuns] = useState<SyncRunGroupDto[]>([]);
  const [expandedRunIds, setExpandedRunIds] = useState<Set<string>>(new Set());

  const applyConfigState = useCallback((cfg: WebsiteSyncConfigDto) => {
    setEnabled(Boolean(cfg.enabled));
    setSyncScope(cfg.syncScope || "all_active");
    setSelectedBranchIds(cfg.selectedBranchIds ?? []);
    setPlatformType(cfg.platformType || "html_php");
    setStoreDisplayName(cfg.storeDisplayName || tenantName);
    setStoreCode(cfg.storeCode || "");
    setEndpointUrl(cfg.endpointUrl || "");
    setPublicPageUrl(cfg.publicPageUrl || "");
    setBillingMode(cfg.billingMode || "anonymized_lines");
    setIncludePtrPtc(Boolean(cfg.includePtrPtc));
    setHasSecret(Boolean(cfg.hasSecret));
    setSecretMasked(cfg.secretMasked);

    setAutoSyncEnabled(Boolean(cfg.autoSyncEnabled));
    setFrequency(cfg.frequency || "weekly");
    setDaysOfWeek(
      cfg.daysOfWeek && cfg.daysOfWeek.length > 0 ? cfg.daysOfWeek : [1]
    );
    setDayOfMonth(Number(cfg.dayOfMonth) || 1);
    setTimeOfDay(cfg.timeOfDay || "06:00");
    setTimezone(cfg.timezone || "Asia/Kolkata");
    setWeekRangeMode(cfg.weekRangeMode || "previous_completed_week");
    setNextRunAt(cfg.nextRunAt);
    setScheduleSummary(
      cfg.scheduleSummary || "Manual publish only (auto-sync disabled)"
    );

    setLastRunStatus(cfg.lastRunStatus || "never");
    setLastRunAt(cfg.lastRunAt);
    setLastWeekKey(cfg.lastWeekKey);
    setLastSyncedCount(Number(cfg.lastSyncedCount) || 0);
    setLastTotalCount(Number(cfg.lastTotalCount) || 0);
    setRetryCount(Number(cfg.retryCount) || 0);
    setPendingRetryCount(Number(cfg.pendingRetryCount) || 0);
  }, [tenantName]);

  const fetchAll = useCallback(async () => {
    const [cfgRes, logsRes] = await Promise.all([
      apiFetch<{
        ok?: boolean;
        error?: string;
        outlets?: OutletOption[];
        config?: WebsiteSyncConfigDto;
        defaultTargetWeekKey?: string;
        currentWeekKey?: string;
        weekOptions?: WeekOption[];
      }>(
        `/api/v1/super-admin/tenants/${encodeURIComponent(tenantId)}/website-sync/config`,
        { method: "GET", credentials: "include" }
      ),
      apiFetch<{
        ok?: boolean;
        runs?: SyncRunGroupDto[];
      }>(
        `/api/v1/super-admin/tenants/${encodeURIComponent(tenantId)}/website-sync/logs`,
        { method: "GET", credentials: "include" }
      ),
    ]);

    return { cfgRes, logsRes };
  }, [tenantId]);

  useEffect(() => {
    let active = true;
    void fetchAll()
      .then(({ cfgRes, logsRes }) => {
        if (!active) return;
        if (!cfgRes.ok || !cfgRes.data?.ok || !cfgRes.data.config) {
          setFeedback({
            type: "error",
            text:
              cfgRes.data?.error ??
              "Unable to load Website Sync configuration.",
          });
          return;
        }

        const outletList = cfgRes.data.outlets ?? [];
        setOutlets(outletList);
        setWeekOptions(cfgRes.data.weekOptions ?? []);
        const defWeek =
          cfgRes.data.defaultTargetWeekKey || cfgRes.data.currentWeekKey || "";
        if (defWeek) {
          setSelectedWeekKey((prev) => prev || defWeek);
        }
        const firstActiveOutlet =
          outletList.find((o) => o.status === "ACTIVE") ?? outletList[0];
        if (firstActiveOutlet) {
          setPreviewBranchId((prev) => prev || firstActiveOutlet.id);
        }
        applyConfigState(cfgRes.data.config);
        if (logsRes.ok && logsRes.data?.ok) {
          setRuns(logsRes.data.runs ?? []);
        }
      })
      .catch(() => {
        if (!active) return;
        setFeedback({
          type: "error",
          text: "Network error while loading Website Sync configuration.",
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchAll, applyConfigState]);

  const refreshState = useCallback(async () => {
    const { cfgRes, logsRes } = await fetchAll();
    if (cfgRes.ok && cfgRes.data?.ok && cfgRes.data.config) {
      setOutlets(cfgRes.data.outlets ?? []);
      setWeekOptions(cfgRes.data.weekOptions ?? []);
      applyConfigState(cfgRes.data.config);
    }
    if (logsRes.ok && logsRes.data?.ok) {
      setRuns(logsRes.data.runs ?? []);
    }
  }, [fetchAll, applyConfigState]);

  // Poll cleanly while a multi-outlet run is executing asynchronously
  useEffect(() => {
    if (lastRunStatus !== "running") return;
    const interval = setInterval(() => {
      void refreshState();
    }, 2500);
    return () => clearInterval(interval);
  }, [lastRunStatus, refreshState]);

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setTestResult(null);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        config?: WebsiteSyncConfigDto;
      }>(
        `/api/v1/super-admin/tenants/${encodeURIComponent(tenantId)}/website-sync/config`,
        {
          method: "PUT",
          credentials: "include",
          body: JSON.stringify({
            enabled,
            syncScope,
            selectedBranchIds,
            platformType,
            storeDisplayName: storeDisplayName.trim(),
            storeCode: storeCode.trim().toLowerCase(),
            endpointUrl: endpointUrl.trim(),
            publicPageUrl: publicPageUrl.trim(),
            billingMode,
            includePtrPtc,
            autoSyncEnabled,
            frequency,
            daysOfWeek: frequency === "weekly" ? [daysOfWeek[0] ?? 1] : daysOfWeek,
            dayOfMonth: Number(dayOfMonth) || 1,
            timeOfDay,
            timezone,
            weekRangeMode,
          }),
        }
      );

      if (!res.ok || !res.data?.ok || !res.data.config) {
        setFeedback({
          type: "error",
          text: res.data?.error ?? "Unable to save Website Sync settings.",
        });
        return;
      }

      applyConfigState(res.data.config);
      setFeedback({
        type: "success",
        text: "Tenant Website Sync settings & schedule saved.",
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while saving Website Sync settings.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleRotateSecret() {
    setRotatingSecret(true);
    setFeedback(null);
    setCopiedSecret(false);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        secret?: string;
        secretMasked?: string;
      }>(
        `/api/v1/super-admin/tenants/${encodeURIComponent(tenantId)}/website-sync/rotate-secret`,
        { method: "POST", credentials: "include", body: JSON.stringify({}) }
      );
      if (!res.ok || !res.data?.ok || !res.data.secret) {
        setFeedback({
          type: "error",
          text: res.data?.error ?? "Unable to rotate signing secret.",
        });
        return;
      }
      setHasSecret(true);
      setSecretMasked(res.data.secretMasked ?? "whsec_************************");
      setOneTimeSecret(res.data.secret);
    } catch {
      setFeedback({
        type: "error",
        text: "Network error rotating signing secret.",
      });
    } finally {
      setRotatingSecret(false);
    }
  }

  async function handleTestConnection() {
    setTestingConn(true);
    setFeedback(null);
    setTestResult(null);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        httpStatus?: number | null;
        latencyMs?: number;
        message?: string;
      }>(
        `/api/v1/super-admin/tenants/${encodeURIComponent(tenantId)}/website-sync/test`,
        { method: "POST", credentials: "include", body: JSON.stringify({}) }
      );

      if (res.data?.error && res.data.httpStatus === undefined) {
        setFeedback({ type: "error", text: res.data.error });
        return;
      }

      setTestResult({
        ok: Boolean(res.ok && res.data?.ok),
        httpStatus: res.data?.httpStatus ?? null,
        latencyMs: res.data?.latencyMs ?? 0,
        message: res.data?.message ?? res.data?.error ?? "Ping test failed.",
      });
    } catch {
      setFeedback({
        type: "error",
        text: "Network error testing receiver endpoint.",
      });
    } finally {
      setTestingConn(false);
    }
  }

  async function handlePublishAllOutlets() {
    setPublishing(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        runId?: string;
        weekKey?: string;
        totalOutlets?: number;
        status?: string;
      }>(
        `/api/v1/super-admin/tenants/${encodeURIComponent(tenantId)}/website-sync/publish`,
        {
          method: "POST",
          credentials: "include",
          body: JSON.stringify({
            weekKey: selectedWeekKey || undefined,
          }),
        }
      );

      if (!res.ok || !res.data?.ok) {
        setFeedback({
          type: "error",
          text: res.data?.error ?? "Unable to start multi-outlet sync run.",
        });
        return;
      }

      setLastRunStatus("running");
      setLastTotalCount(res.data.totalOutlets ?? 0);
      setLastSyncedCount(0);
      setFeedback({
        type: "success",
        text: `Multi-outlet sync queued for ${res.data.totalOutlets} outlet(s) (${res.data.weekKey}). Live progress updates automatically.`,
      });
      await refreshState();
    } catch {
      setFeedback({
        type: "error",
        text: "Network error starting sync run.",
      });
    } finally {
      setPublishing(false);
    }
  }

  async function handleRetryFailedRun(runId: string) {
    setRetryingRunId(runId);
    setFeedback(null);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        totalOutlets?: number;
        weekKey?: string;
      }>(
        `/api/v1/super-admin/tenants/${encodeURIComponent(tenantId)}/website-sync/runs/${encodeURIComponent(runId)}/retry-failed`,
        { method: "POST", credentials: "include", body: JSON.stringify({}) }
      );
      if (!res.ok || !res.data?.ok) {
        setFeedback({
          type: "error",
          text: res.data?.error ?? "Unable to retry failed outlets.",
        });
        return;
      }
      setLastRunStatus("running");
      setFeedback({
        type: "success",
        text: `Retrying ${res.data.totalOutlets ?? 0} failed outlet(s) for ${res.data.weekKey}.`,
      });
      await refreshState();
    } catch {
      setFeedback({
        type: "error",
        text: "Network error starting retry run.",
      });
    } finally {
      setRetryingRunId(null);
    }
  }

  async function handleLoadPreview() {
    if (!previewBranchId) return;
    setLoadingPreview(true);
    setFeedback(null);
    try {
      const res = await apiFetch<PreviewResponse>(
        `/api/v1/super-admin/tenants/${encodeURIComponent(tenantId)}/website-sync/preview?branchId=${encodeURIComponent(previewBranchId)}&weekKey=${encodeURIComponent(selectedWeekKey)}`,
        { method: "GET", credentials: "include" }
      );
      if (!res.ok || !res.data?.ok) {
        setFeedback({
          type: "error",
          text: res.data?.error ?? "Unable to generate outlet preview.",
        });
        return;
      }
      setPreview(res.data);
    } catch {
      setFeedback({
        type: "error",
        text: "Network error loading outlet preview.",
      });
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleDownload(
    format:
      | "zip"
      | "merged_inventory"
      | "merged_billing"
      | "single_inventory"
      | "single_billing"
      | "manifest"
  ) {
    setDownloadingFormat(format);
    setFeedback(null);
    try {
      const qs = new URLSearchParams({ format });
      if (selectedWeekKey) qs.set("weekKey", selectedWeekKey);
      if (
        previewBranchId &&
        (format.startsWith("single") || format === "manifest")
      ) {
        qs.set("branchId", previewBranchId);
      }

      const url = `/api/v1/super-admin/tenants/${encodeURIComponent(tenantId)}/website-sync/download?${qs.toString()}`;
      const response = await fetch(url, {
        method: "GET",
        credentials: "include",
      });
      if (!response.ok) {
        const errJson = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setFeedback({
          type: "error",
          text: errJson?.error ?? "Download failed.",
        });
        return;
      }

      const disp = response.headers.get("content-disposition") || "";
      const match = disp.match(/filename="?([^";]+)"?/i);
      const fallbackExt = format === "zip" ? "zip" : format === "manifest" ? "json" : "csv";
      const filename =
        match?.[1] || `export-${selectedWeekKey || "week"}.${fallbackExt}`;

      const blob = await response.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objUrl);
    } catch {
      setFeedback({
        type: "error",
        text: "Network error downloading export.",
      });
    } finally {
      setDownloadingFormat(null);
    }
  }

  function toggleWeekday(dayVal: number) {
    if (frequency === "weekly") {
      setDaysOfWeek([dayVal]);
      return;
    }
    setDaysOfWeek((prev) => {
      if (prev.includes(dayVal)) {
        return prev.length > 1 ? prev.filter((d) => d !== dayVal) : prev;
      }
      return [...prev, dayVal].sort((a, b) => a - b);
    });
  }

  function toggleSelectedBranch(branchId: string) {
    setSelectedBranchIds((prev) =>
      prev.includes(branchId)
        ? prev.filter((id) => id !== branchId)
        : [...prev, branchId]
    );
  }

  function toggleRunExpanded(runId: string) {
    setExpandedRunIds((prev) => {
      const next = new Set(prev);
      if (next.has(runId)) next.delete(runId);
      else next.add(runId);
      return next;
    });
  }

  const activeKit = buildWebsiteSyncSetupKit({
    platformType,
    storeDisplayName: storeDisplayName || tenantName,
    storeCode,
  });
  const activeKitFile =
    activeKit.files[selectedKitFileIdx] ?? activeKit.files[0];

  const activeOutletsCount = outlets.filter((o) => o.status === "ACTIVE").length;
  const scopedOutletCount =
    syncScope === "all_active"
      ? activeOutletsCount
      : outlets.filter(
          (o) => o.status === "ACTIVE" && selectedBranchIds.includes(o.id)
        ).length;

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-[18px] border border-[#dbeafe] bg-white py-14 text-xs text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>Loading multi-outlet Website Sync settings...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          className={cn(
            "flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium",
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700"
          )}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {/* SECTION 1 & 2 COMBINED SAVE FORM: CONNECTION + MULTI-OUTLET SCOPE + AUTO-SCHEDULER */}
      <form onSubmit={handleSaveConfig} className="space-y-6">
        <div className="space-y-5 rounded-[18px] border border-[#dbeafe] bg-white p-6 text-xs shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                <Globe className="h-4 w-4 text-teal-600" />
                <span>Multi-Outlet Website Connection & Delivery Scope</span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                One organization webhook pushes weekly CSVs sequentially for every scoped active outlet using deterministic outlet slugs.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setEnabled((prev) => !prev)}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                enabled
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-slate-200 bg-slate-50 text-slate-600"
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  enabled ? "bg-emerald-500" : "bg-slate-400"
                )}
              />
              <span>Sync {enabled ? "Enabled" : "Disabled"}</span>
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block font-semibold text-slate-700">
                Website Tech Stack
              </label>
              <select
                value={platformType}
                onChange={(e) => {
                  setPlatformType(e.target.value as WebsiteSyncPlatformType);
                  setSelectedKitFileIdx(0);
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                {WEBSITE_SYNC_PLATFORM_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700">
                Public Store Display Name (manifest.json)
              </label>
              <input
                type="text"
                value={storeDisplayName}
                onChange={(e) => setStoreDisplayName(e.target.value)}
                placeholder="e.g., Apollo Pharmacy Group"
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700">
                Store Code (X-Sync-Store Header)
              </label>
              <input
                type="text"
                value={storeCode}
                onChange={(e) =>
                  setStoreCode(
                    e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "")
                  )
                }
                placeholder="e.g., apollo-group"
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <label className="block font-semibold text-slate-700">
                Receiver Endpoint URL (HTTPS required in production)
              </label>
              <input
                type="url"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder={activeKit.endpointHint}
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700">
                Public Billing Export Mode
              </label>
              <select
                value={billingMode}
                onChange={(e) =>
                  setBillingMode(
                    e.target.value as "anonymized_lines" | "medicine_summary"
                  )
                }
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="anonymized_lines">
                  Anonymized Walk-In Lines (Masked Ref)
                </option>
                <option value="medicine_summary">
                  Medicine Sales Summary (Aggregated)
                </option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-slate-700">
                Public Reports Page URL (Shown as &quot;View Live Page&quot; to HQ)
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="url"
                  value={publicPageUrl}
                  onChange={(e) => setPublicPageUrl(e.target.value)}
                  placeholder="https://your-pharmacy.in/weekly-reports.html"
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                />
                {publicPageUrl ? (
                  <a
                    href={publicPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </div>
            </div>

            <div className="flex items-end pb-0.5">
              <label className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={includePtrPtc}
                  onChange={(e) => setIncludePtrPtc(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-600"
                />
                <span>Include PTR / PTC columns when stored on batch/bill</span>
              </label>
            </div>
          </div>

          {/* Outlet Sync Scope */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-slate-800">
                  Outlet Scope ({scopedOutletCount} active outlet
                  {scopedOutletCount === 1 ? "" : "s"} included)
                </p>
                <p className="text-[11px] text-slate-500">
                  Choose whether all active outlets sync automatically or only selected branches.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSyncScope("all_active")}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                    syncScope === "all_active"
                      ? "border-teal-600 bg-teal-600 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  All Active Outlets
                </button>
                <button
                  type="button"
                  onClick={() => setSyncScope("selected")}
                  className={cn(
                    "rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                    syncScope === "selected"
                      ? "border-teal-600 bg-teal-600 text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  )}
                >
                  Selected Outlets
                </button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {outlets.map((o) => {
                const isSelected =
                  syncScope === "all_active"
                    ? o.status === "ACTIVE"
                    : selectedBranchIds.includes(o.id);
                return (
                  <label
                    key={o.id}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                      syncScope === "selected" ? "cursor-pointer" : "opacity-85",
                      isSelected
                        ? "border-teal-200 bg-white"
                        : "border-slate-200 bg-slate-50"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={syncScope !== "selected"}
                        checked={isSelected}
                        onChange={() => toggleSelectedBranch(o.id)}
                        className="h-3.5 w-3.5 accent-teal-600"
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-800">
                          {o.name}
                        </p>
                        <p className="truncate font-mono text-[10.5px] text-slate-500">
                          folder: {o.outletCode}
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                        o.status === "ACTIVE"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      )}
                    >
                      {o.status}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Secret Rotation */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold text-slate-800">
                <KeyRound className="h-3.5 w-3.5 text-slate-600" />
                <span>Webhook Signing Secret (HMAC-SHA256)</span>
              </div>
              <p className="font-mono text-[11px] text-slate-500">
                {hasSecret
                  ? secretMasked || "whsec_************************"
                  : "No signing secret generated yet"}
              </p>
            </div>

            <button
              type="button"
              disabled={rotatingSecret}
              onClick={handleRotateSecret}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              {rotatingSecret ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-amber-600" />
              )}
              <span>{hasSecret ? "Rotate Secret" : "Generate Secret"}</span>
            </button>
          </div>

          {testResult ? (
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-xs",
                testResult.ok
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              )}
            >
              <div className="flex items-center gap-2 font-medium">
                <Wifi className="h-4 w-4 shrink-0" />
                <span>{testResult.message}</span>
              </div>
              <span className="font-mono text-[11px]">
                HTTP {testResult.httpStatus ?? "ERR"} · {testResult.latencyMs} ms
              </span>
            </div>
          ) : null}
        </div>

        {/* SECTION 2: AUTO-SYNC SCHEDULE CARD */}
        <div className="space-y-5 rounded-[18px] border border-[#dbeafe] bg-white p-6 text-xs shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                <CalendarClock className="h-4 w-4 text-sky-600" />
                <span>DB-Backed Automatic Sync Scheduler</span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Runs in-process every minute on the backend server with atomic locking and 5m / 15m / 30m backoff retry for failed outlets.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setAutoSyncEnabled((prev) => !prev)}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                autoSyncEnabled
                  ? "border-sky-200 bg-sky-50 text-sky-800"
                  : "border-slate-200 bg-slate-50 text-slate-600"
              )}
            >
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  autoSyncEnabled ? "bg-sky-500" : "bg-slate-400"
                )}
              />
              <span>Auto-Sync {autoSyncEnabled ? "Active" : "Paused"}</span>
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block font-semibold text-slate-700">
                Frequency
              </label>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as SyncFrequency)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="weekly">Weekly (Single Day)</option>
                <option value="custom_days">Custom Days (Multi-Day)</option>
                <option value="daily">Daily</option>
                <option value="monthly">Monthly</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700">
                Time of Day (24h)
              </label>
              <input
                type="time"
                value={timeOfDay}
                onChange={(e) => setTimeOfDay(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700">
                Timezone (IANA)
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                {TIMEZONE_OPTIONS.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700">
                Report Week Window
              </label>
              <select
                value={weekRangeMode}
                onChange={(e) =>
                  setWeekRangeMode(e.target.value as WeekRangeMode)
                }
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="previous_completed_week">
                  Previous Completed Week (Mon–Sun)
                </option>
                <option value="current_week_to_date">
                  Current Week to Date (Mon–Sun)
                </option>
              </select>
            </div>
          </div>

          {(frequency === "weekly" || frequency === "custom_days") ? (
            <div>
              <label className="mb-1.5 block font-semibold text-slate-700">
                {frequency === "weekly"
                  ? "Select Day of Week"
                  : "Select Days of Week"}
              </label>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((wd) => {
                  const active =
                    frequency === "weekly"
                      ? (daysOfWeek[0] ?? 1) === wd.val
                      : daysOfWeek.includes(wd.val);
                  return (
                    <button
                      key={wd.val}
                      type="button"
                      onClick={() => toggleWeekday(wd.val)}
                      className={cn(
                        "rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                        active
                          ? "border-teal-600 bg-teal-600 text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      )}
                    >
                      {wd.short}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {frequency === "monthly" ? (
            <div className="max-w-xs">
              <label className="block font-semibold text-slate-700">
                Day of Month (1–31; clamped to month end)
              </label>
              <input
                type="number"
                min={1}
                max={31}
                value={dayOfMonth}
                onChange={(e) =>
                  setDayOfMonth(
                    Math.min(31, Math.max(1, Number(e.target.value) || 1))
                  )
                }
                className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-slate-800">
                Saved Schedule: {scheduleSummary}
              </p>
              <p className="text-[11px] text-slate-500">
                Next Scheduled Run:{" "}
                <span className="font-mono font-semibold text-slate-700">
                  {nextRunAt ? formatDateTime(nextRunAt) : "Not scheduled"}
                </span>
                {pendingRetryCount > 0
                  ? ` · Backoff retry #${retryCount}/3 pending for ${pendingRetryCount} outlet(s)`
                  : ""}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={testingConn || !endpointUrl || !hasSecret}
                onClick={handleTestConnection}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {testingConn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wifi className="h-3.5 w-3.5 text-sky-600" />
                )}
                <span>Test Connection</span>
              </button>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>Save Config & Schedule</span>
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* SECTION 3: MANUAL MULTI-OUTLET RUN, EXPORTS & OUTLET PREVIEW */}
      <section className="space-y-5 rounded-[18px] border border-[#dbeafe] bg-white p-6 text-xs shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-950">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <span>Multi-Outlet Run, Archive Downloads & Sanitized Preview</span>
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Push all {scopedOutletCount} scoped outlets asynchronously, download ZIP/merged reports, or inspect per-outlet sanitized rows.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedWeekKey}
              onChange={(e) => setSelectedWeekKey(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900"
            >
              {weekOptions.map((w) => (
                <option key={w.weekKey} value={w.weekKey}>
                  {w.weekKey} ({w.fromDate} → {w.toDate})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={
                publishing ||
                lastRunStatus === "running" ||
                !endpointUrl ||
                !hasSecret
              }
              onClick={handlePublishAllOutlets}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {publishing || lastRunStatus === "running" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>
                {lastRunStatus === "running"
                  ? `Syncing (${lastSyncedCount}/${lastTotalCount})...`
                  : "Publish All Outlets Now"}
              </span>
            </button>
          </div>
        </div>

        {/* Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-[11.5px]">
          <span className="text-slate-600">
            Last Run:{" "}
            <strong className="text-slate-900">
              {lastRunStatus === "never"
                ? "Never run"
                : lastRunStatus === "running"
                  ? `Running (${lastSyncedCount}/${lastTotalCount} outlets)`
                  : `${lastSyncedCount}/${lastTotalCount} outlets ${lastRunStatus} (${lastWeekKey ?? ""})`}
            </strong>
            {lastRunAt ? ` · ${formatDateTime(lastRunAt)}` : ""}
          </span>
        </div>

        {/* Multi-Outlet & Single-Outlet Downloads */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-4">
          <button
            type="button"
            disabled={downloadingFormat === "zip"}
            onClick={() => void handleDownload("zip")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-50"
          >
            {downloadingFormat === "zip" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileArchive className="h-3.5 w-3.5" />
            )}
            <span>Download All Outlets (ZIP)</span>
          </button>

          <button
            type="button"
            disabled={downloadingFormat === "merged_inventory"}
            onClick={() => void handleDownload("merged_inventory")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {downloadingFormat === "merged_inventory" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            )}
            <span>Merged Inventory CSV</span>
          </button>

          <button
            type="button"
            disabled={downloadingFormat === "merged_billing"}
            onClick={() => void handleDownload("merged_billing")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {downloadingFormat === "merged_billing" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5 text-sky-600" />
            )}
            <span>Merged Billing CSV</span>
          </button>
        </div>

        {/* Single-Outlet Preview + Single-Outlet CSV Fallback */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={previewBranchId}
              onChange={(e) => setPreviewBranchId(e.target.value)}
              aria-label="Preview Outlet"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
            >
              {outlets.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({o.outletCode})
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={loadingPreview || !previewBranchId}
              onClick={handleLoadPreview}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {loadingPreview ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Eye className="h-3.5 w-3.5 text-sky-600" />
              )}
              <span>Preview Outlet CSV</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { format: "single_inventory", label: "Outlet Inventory" },
                { format: "single_billing", label: "Outlet Billing" },
                { format: "manifest", label: "Outlet Manifest" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.format}
                type="button"
                disabled={downloadingFormat === btn.format || !previewBranchId}
                onClick={() => void handleDownload(btn.format)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <Download className="h-3 w-3" />
                <span>{btn.label}</span>
              </button>
            ))}
          </div>
        </div>

        {preview ? (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold text-slate-900">
                  {preview.branchName} ({preview.outletCode}) · {preview.weekKey} (
                  {preview.fromDate} → {preview.toDate})
                </span>
                <span className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px]">
                  Inv: {preview.inventoryRows} · Bill: {preview.billingRows}
                </span>
              </div>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                  preview.piiExcluded
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-rose-100 text-rose-800"
                )}
              >
                <ShieldCheck className="h-3 w-3" />
                <span>
                  {preview.piiExcluded
                    ? "Patient & Doctor PII Excluded"
                    : "PII Check Failed"}
                </span>
              </span>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-1.5 font-semibold text-slate-700">
                  inventory.csv (First 3 Rows · SHA{" "}
                  {preview.inventorySha256.slice(0, 10)}...)
                </p>
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <tr>
                        {preview.inventoryPreview.headers.map((h) => (
                          <th key={h} className="px-2.5 py-1.5 whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.inventoryPreview.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(
                              1,
                              preview.inventoryPreview.headers.length
                            )}
                            className="px-3 py-4 text-center text-slate-400"
                          >
                            No inventory items found.
                          </td>
                        </tr>
                      ) : (
                        preview.inventoryPreview.rows.map((r, i) => (
                          <tr key={i}>
                            {preview.inventoryPreview.headers.map((_, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-2.5 py-1.5 whitespace-nowrap text-slate-700"
                              >
                                {r[cIdx] === "" ||
                                r[cIdx] === null ||
                                r[cIdx] === undefined
                                  ? "—"
                                  : String(r[cIdx])}
                              </td>
                            ))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <p className="mb-1.5 font-semibold text-slate-700">
                  billing.csv (First 3 Rows · SHA{" "}
                  {preview.billingSha256.slice(0, 10)}...)
                </p>
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                      <tr>
                        {preview.billingPreview.headers.map((h) => (
                          <th key={h} className="px-2.5 py-1.5 whitespace-nowrap">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {preview.billingPreview.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(
                              1,
                              preview.billingPreview.headers.length
                            )}
                            className="px-3 py-4 text-center text-slate-400"
                          >
                            No bills recorded in {preview.weekKey}.
                          </td>
                        </tr>
                      ) : (
                        preview.billingPreview.rows.map((r, i) => (
                          <tr key={i}>
                            {preview.billingPreview.headers.map((_, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-2.5 py-1.5 whitespace-nowrap text-slate-700"
                              >
                                {r[cIdx] === "" ||
                                r[cIdx] === null ||
                                r[cIdx] === undefined
                                  ? "—"
                                  : String(r[cIdx])}
                              </td>
                            ))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* SECTION 4: MULTI-STACK RECEIVER SETUP KIT */}
      <section className="space-y-4 rounded-[18px] border border-[#dbeafe] bg-white p-6 text-xs shadow-xs">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-950">
            <Code2 className="h-4 w-4 text-sky-600" />
            <span>Multi-Outlet Receiver Setup Kit: {activeKit.label}</span>
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            {activeKit.summary} Configured with Store Code{" "}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-800">
              {storeCode || "store-main"}
            </code>
            .
          </p>
        </div>

        <ol className="list-decimal space-y-1 pl-5 text-xs text-slate-600">
          {activeKit.steps.map((step, idx) => (
            <li key={idx}>{step}</li>
          ))}
        </ol>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
          {activeKit.files.map((file, idx) => (
            <button
              key={file.filename}
              type="button"
              onClick={() => setSelectedKitFileIdx(idx)}
              className={cn(
                "rounded-lg border px-3 py-1.5 font-mono text-[11px] font-semibold transition",
                idx === selectedKitFileIdx
                  ? "border-sky-300 bg-sky-50 text-sky-800"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              {file.filename}
            </button>
          ))}
        </div>

        {activeKitFile ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-500">
                {activeKitFile.description}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(activeKitFile.content);
                    setCopiedKitFile(activeKitFile.filename);
                    setTimeout(() => setCopiedKitFile(null), 1800);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {copiedKitFile === activeKitFile.filename ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {copiedKitFile === activeKitFile.filename
                      ? "Copied"
                      : "Copy Code"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextBlob(
                      activeKitFile.filename.split("/").pop() ||
                        activeKitFile.filename,
                      activeKitFile.content
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download File</span>
                </button>
              </div>
            </div>

            <pre className="max-h-72 overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-100">
              {activeKitFile.content}
            </pre>
          </div>
        ) : null}
      </section>

      {/* SECTION 5: GROUPED RUN HISTORY & PER-OUTLET RETRY */}
      <section className="h-detail-table-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 px-5 py-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-950">
              Multi-Outlet Sync Run History ({runs.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void refreshState()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Refresh</span>
          </button>
        </div>

        {runs.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500">
            No multi-outlet sync runs recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {runs.map((run) => {
              const isExpanded = expandedRunIds.has(run.runId);
              return (
                <div key={run.runId} className="bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs hover:bg-slate-50/70">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => toggleRunExpanded(run.runId)}
                        className="inline-flex items-center gap-1 font-semibold text-slate-800 hover:text-teal-700"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                        <span className="font-mono">{run.weekKey}</span>
                      </button>

                      <span className="text-slate-500">
                        {formatDateTime(run.createdAt)}
                      </span>

                      <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700">
                        {run.triggerSource} · Attempt #{run.attempt}
                      </span>

                      <span className="font-mono font-semibold text-slate-700">
                        {run.syncedCount}/{run.totalOutlets} outlets
                      </span>

                      <span
                        className={cn(
                          "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
                          run.status === "success"
                            ? "bg-emerald-100 text-emerald-800"
                            : run.status === "partial"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-rose-100 text-rose-700"
                        )}
                      >
                        {run.status === "success"
                          ? "Synced"
                          : run.status === "partial"
                            ? "Partial"
                            : "Failed"}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {run.failedCount > 0 ? (
                        <button
                          type="button"
                          disabled={
                            retryingRunId === run.runId ||
                            lastRunStatus === "running"
                          }
                          onClick={() => void handleRetryFailedRun(run.runId)}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                        >
                          {retryingRunId === run.runId ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          <span>Retry Failed ({run.failedCount})</span>
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => toggleRunExpanded(run.runId)}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                      >
                        {isExpanded ? "Hide Outlets" : "View Outlets"}
                      </button>
                    </div>
                  </div>

                  {isExpanded ? (
                    <div className="overflow-x-auto border-t border-slate-100 bg-slate-50/50 px-5 py-3">
                      <table className="w-full text-left text-[11px]">
                        <thead className="text-[10.5px] font-semibold uppercase text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">Outlet</th>
                            <th className="py-2 pr-3">Rows (Inv / Bill)</th>
                            <th className="py-2 pr-3">HTTP</th>
                            <th className="py-2 pr-3">Status & Error</th>
                            <th className="py-2">Checksums</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/70">
                          {run.items.map((item) => (
                            <tr key={item.id}>
                              <td className="py-2 pr-3 whitespace-nowrap">
                                <span className="font-semibold text-slate-900">
                                  {item.branchName}
                                </span>
                                <span className="block font-mono text-[10px] text-slate-500">
                                  {item.outletCode}
                                </span>
                              </td>
                              <td className="py-2 pr-3 font-mono text-slate-700 whitespace-nowrap">
                                {item.inventoryRows} / {item.billingRows}
                              </td>
                              <td className="py-2 pr-3 font-mono text-slate-700 whitespace-nowrap">
                                {item.httpStatus ?? "ERR"}
                              </td>
                              <td className="py-2 pr-3">
                                <span
                                  className={cn(
                                    "inline-block rounded px-1.5 py-0.5 font-semibold",
                                    item.status === "success"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-rose-100 text-rose-700"
                                  )}
                                >
                                  {item.status}
                                </span>
                                {item.errorMessage ? (
                                  <p
                                    title={item.errorMessage}
                                    className="mt-0.5 max-w-md truncate text-rose-700"
                                  >
                                    {item.errorMessage}
                                  </p>
                                ) : null}
                              </td>
                              <td
                                className="py-2 font-mono text-[10px] text-slate-500 whitespace-nowrap"
                                title={`INV: ${item.inventorySha256}\nBILL: ${item.billingSha256}`}
                              >
                                I:{item.inventorySha256.slice(0, 8)} B:
                                {item.billingSha256.slice(0, 8)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ONE-TIME SIGNING SECRET MODAL */}
      {oneTimeSecret ? (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-950">
                  <KeyRound className="h-4 w-4 text-amber-600" />
                  <span>Copy Webhook Signing Secret (Shown Once Only)</span>
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Paste this secret into your receiver configuration now. For security, it will never be displayed in plaintext again.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOneTimeSecret(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
              <p className="break-all font-mono text-xs font-semibold text-slate-900 select-all">
                {oneTimeSecret}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(oneTimeSecret);
                  setCopiedSecret(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                {copiedSecret ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedSecret ? "Copied!" : "Copy Secret"}</span>
              </button>
              <button
                type="button"
                onClick={() => setOneTimeSecret(null)}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
