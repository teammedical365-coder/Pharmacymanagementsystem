"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Ban,
  Boxes,
  CheckCircle2,
  Clock,
  IndianRupee,
  Loader2,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { useThemeBranding } from "@/components/providers/theme-provider";
import { ModuleLockedCard } from "@/components/ui/module-locked-card";
import { apiFetch } from "@/lib/api-client";
import { formatInr, formatShortDate } from "@/lib/hostname-resolver";

export type TransferStatus =
  | "IN_TRANSIT"
  | "RECEIVED"
  | "REJECTED"
  | "CANCELLED";

interface BranchSnapshot {
  name: string;
  code: string;
  address: string;
  phone: string;
  gstin: string;
  pharmacyRegistrationNumber: string;
  drugLicense20B: string;
  drugLicense21B: string;
}

interface StockTransferItem {
  sourceInventoryId: string;
  medicineName: string;
  salt: string;
  genericName: string;
  category: string;
  manufacturer: string;
  packSize: string;
  unit: string;
  hsnCode: string;
  scheduleCategory: string;
  batchNo: string;
  expiryDate: string | null;
  unitsPerStrip: number;
  quantityUnits: number;
  ptr: number | null;
  ptc: number | null;
  mrp: number;
  buyingPrice: number;
  sellingPrice: number;
  gstPercent: number;
  lineValuePtr: number;
  lineValueMrp: number;
}

interface TransferActor {
  userId: string | null;
  name: string;
  email: string;
}

export interface StockTransferRecord {
  id: string;
  tenantId: string;
  transferNo: string;
  fromBranchId: string;
  toBranchId: string;
  fromBranchSnapshot: BranchSnapshot;
  toBranchSnapshot: BranchSnapshot;
  items: StockTransferItem[];
  totalUnits: number;
  totalValuePtr: number;
  totalValueMrp: number;
  status: TransferStatus;
  notes: string;
  resolutionNote: string;
  dispatchedBy: TransferActor;
  dispatchedAt: string;
  resolvedBy: TransferActor;
  resolvedAt: string | null;
  createdAt: string;
}

interface TransferSummary {
  inTransitCount: number;
  receivedCount: number;
  rejectedCount: number;
  cancelledCount: number;
  totalUnitsTransferred: number;
  totalValuePtr: number;
}

interface SubBranchOption {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  gstin: string;
}

interface BatchOption {
  id: string;
  name: string;
  salt: string;
  genericName: string;
  manufacturer: string;
  packSize: string;
  hsnCode: string;
  unit: string;
  unitsPerStrip: number;
  stock: number;
  batchNumber: string;
  expiryDate: string | null;
  ptr: number;
  ptc: number;
  mrp: number;
  unitPtr: number;
  unitMrp: number;
  cgstPercent: number;
  sgstPercent: number;
}

interface DraftTransferLine {
  batch: BatchOption;
  quantityUnits: number;
}

interface StockTransfersPanelProps {
  mode: "hq" | "branch";
  moduleEnabled: boolean;
}

function formatIstDateTime(input: string | Date | null | undefined): string {
  if (!input) return "—";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function statusBadgeMeta(status: TransferStatus): {
  label: string;
  cls: string;
} {
  switch (status) {
    case "IN_TRANSIT":
      return {
        label: "In Transit",
        cls: "border-amber-200 bg-amber-50 text-amber-800",
      };
    case "RECEIVED":
      return {
        label: "Received",
        cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
      };
    case "REJECTED":
      return {
        label: "Rejected",
        cls: "border-rose-200 bg-rose-50 text-rose-700",
      };
    case "CANCELLED":
      return {
        label: "Cancelled",
        cls: "border-slate-200 bg-slate-100 text-slate-600",
      };
  }
}

export function StockTransfersPanel({
  mode,
  moduleEnabled,
}: StockTransfersPanelProps) {
  const branding = useThemeBranding();

  const [moduleLocked, setModuleLocked] = useState(!moduleEnabled);
  const [lockedMessage, setLockedMessage] = useState(
    "Inter-Branch Stock Transfers (Main HQ to Sub-Outlets) are disabled for your current subscription plan."
  );

  const [transfers, setTransfers] = useState<StockTransferRecord[]>([]);
  const [summary, setSummary] = useState<TransferSummary>({
    inTransitCount: 0,
    receivedCount: 0,
    rejectedCount: 0,
    cancelledCount: 0,
    totalUnitsTransferred: 0,
    totalValuePtr: 0,
  });
  const [loading, setLoading] = useState(moduleEnabled);
  const [refreshKey, setRefreshKey] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<"ALL" | TransferStatus>(
    "ALL"
  );
  const [destFilter, setDestFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // HQ Dispatch options & modal
  const [optionsLoaded, setOptionsLoaded] = useState(false);
  const [fromBranchInfo, setFromBranchInfo] = useState<{
    id: string;
    name: string;
    code: string;
  } | null>(null);
  const [subBranches, setSubBranches] = useState<SubBranchOption[]>([]);
  const [availableBatches, setAvailableBatches] = useState<BatchOption[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedDestId, setSelectedDestId] = useState("");
  const [batchSearch, setBatchSearch] = useState("");
  const [draftLines, setDraftLines] = useState<DraftTransferLine[]>([]);
  const [dispatchNotes, setDispatchNotes] = useState("");
  const [dispatching, setDispatching] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Resolve action modal (Cancel / Reject / Receive)
  const [actionModal, setActionModal] = useState<{
    kind: "receive" | "reject" | "cancel";
    transfer: StockTransferRecord;
  } | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);

  // Printable Challan modal
  const [challanTransfer, setChallanTransfer] =
    useState<StockTransferRecord | null>(null);

  useEffect(() => {
    if (!moduleEnabled || moduleLocked) {
      return;
    }
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{
          ok?: boolean;
          locked?: boolean;
          scope?: string;
          error?: string;
          transfers?: StockTransferRecord[];
          summary?: TransferSummary;
        }>("/api/v1/stock-transfers");

        if (!active) return;

        if (res.status === 403 && res.data?.scope === "module") {
          setModuleLocked(true);
          setLockedMessage(res.data.error || lockedMessage);
          setLoading(false);
          return;
        }

        if (!res.ok || !res.data?.ok) {
          setErrorMsg(
            res.data?.error ?? "Unable to load stock transfer records."
          );
          setLoading(false);
          return;
        }

        setTransfers(res.data.transfers ?? []);
        if (res.data.summary) setSummary(res.data.summary);
        setErrorMsg(null);
      } catch {
        if (active) {
          setErrorMsg("Network error while loading stock transfers.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [moduleEnabled, moduleLocked, refreshKey, lockedMessage]);

  useEffect(() => {
    if (mode !== "hq" || !moduleEnabled || moduleLocked || optionsLoaded) {
      return;
    }
    let active = true;
    (async () => {
      setLoadingOptions(true);
      try {
        const res = await apiFetch<{
          ok?: boolean;
          fromBranch?: { id: string; name: string; code: string };
          subBranches?: SubBranchOption[];
          batches?: BatchOption[];
        }>("/api/v1/stock-transfers/options");
        if (!active) return;
        if (res.ok && res.data?.ok) {
          setFromBranchInfo(res.data.fromBranch ?? null);
          setSubBranches(res.data.subBranches ?? []);
          setAvailableBatches(res.data.batches ?? []);
          setOptionsLoaded(true);
        }
      } finally {
        if (active) setLoadingOptions(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [mode, moduleEnabled, moduleLocked, optionsLoaded, refreshKey]);

  async function reloadOptions() {
    if (mode !== "hq") return;
    setLoadingOptions(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        fromBranch?: { id: string; name: string; code: string };
        subBranches?: SubBranchOption[];
        batches?: BatchOption[];
        error?: string;
      }>("/api/v1/stock-transfers/options");
      if (res.ok && res.data?.ok) {
        setFromBranchInfo(res.data.fromBranch ?? null);
        setSubBranches(res.data.subBranches ?? []);
        setAvailableBatches(res.data.batches ?? []);
        setOptionsLoaded(true);
      }
    } finally {
      setLoadingOptions(false);
    }
  }

  function triggerReload() {
    setLoading(true);
    setOptionsLoaded(false);
    setRefreshKey((k) => k + 1);
  }

  function openDispatchModal() {
    setCreateError(null);
    setDraftLines([]);
    setDispatchNotes("");
    setBatchSearch("");
    setSelectedDestId(subBranches[0]?.id || "");
    setCreateOpen(true);
    void reloadOptions();
  }

  function addBatchLine(batch: BatchOption) {
    if (draftLines.some((line) => line.batch.id === batch.id)) return;
    setCreateError(null);
    setDraftLines((prev) => [
      ...prev,
      {
        batch,
        quantityUnits: Math.min(batch.stock, Math.max(1, batch.unitsPerStrip)),
      },
    ]);
  }

  function updateLineQty(batchId: string, rawVal: string) {
    const parsed = rawVal === "" ? 0 : Math.floor(Number(rawVal));
    setDraftLines((prev) =>
      prev.map((line) =>
        line.batch.id === batchId
          ? {
              ...line,
              quantityUnits: Number.isFinite(parsed) ? parsed : 0,
            }
          : line
      )
    );
  }

  function removeLine(batchId: string) {
    setDraftLines((prev) => prev.filter((l) => l.batch.id !== batchId));
  }

  const filteredBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    if (!q) return availableBatches.slice(0, 60);
    return availableBatches
      .filter(
        (b) =>
          b.name.toLowerCase().includes(q) ||
          b.salt.toLowerCase().includes(q) ||
          b.genericName.toLowerCase().includes(q) ||
          b.batchNumber.toLowerCase().includes(q) ||
          b.manufacturer.toLowerCase().includes(q) ||
          b.hsnCode.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [availableBatches, batchSearch]);

  const draftTotals = useMemo(() => {
    let totalUnits = 0;
    let totalPtr = 0;
    let totalMrp = 0;
    let hasInvalidQty = false;

    for (const line of draftLines) {
      const q = line.quantityUnits;
      if (!Number.isInteger(q) || q < 1 || q > line.batch.stock) {
        hasInvalidQty = true;
      } else {
        totalUnits += q;
        totalPtr += q * line.batch.unitPtr;
        totalMrp += q * line.batch.unitMrp;
      }
    }
    return {
      totalUnits,
      totalPtr: Math.round(totalPtr * 100) / 100,
      totalMrp: Math.round(totalMrp * 100) / 100,
      hasInvalidQty,
    };
  }, [draftLines]);

  async function handleSubmitTransfer() {
    setCreateError(null);
    if (!selectedDestId) {
      setCreateError("Select a destination sub-outlet first.");
      return;
    }
    if (draftLines.length === 0) {
      setCreateError("Add at least one medicine batch to transfer.");
      return;
    }
    if (draftTotals.hasInvalidQty) {
      setCreateError(
        "Every line quantity must be a whole number between 1 and available Main Branch stock."
      );
      return;
    }

    setDispatching(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        transfer?: StockTransferRecord;
      }>("/api/v1/stock-transfers", {
        method: "POST",
        body: JSON.stringify({
          toBranchId: selectedDestId,
          notes: dispatchNotes.trim(),
          items: draftLines.map((line) => ({
            sourceInventoryId: line.batch.id,
            quantityUnits: line.quantityUnits,
          })),
        }),
      });

      if (!res.ok || !res.data?.ok || !res.data.transfer) {
        setCreateError(
          res.data?.error ?? "Unable to dispatch stock transfer."
        );
        return;
      }

      setCreateOpen(false);
      setSuccessMsg(
        `Dispatched ${res.data.transfer.transferNo} (${res.data.transfer.totalUnits} units) to ${res.data.transfer.toBranchSnapshot.code}.`
      );
      setChallanTransfer(res.data.transfer);
      triggerReload();
    } catch {
      setCreateError("Network error while dispatching transfer.");
    } finally {
      setDispatching(false);
    }
  }

  async function handleConfirmResolution() {
    if (!actionModal) return;
    setSubmittingAction(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const { kind, transfer } = actionModal;
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        transfer?: StockTransferRecord;
      }>(`/api/v1/stock-transfers/${transfer.id}/${kind}`, {
        method: "POST",
        body: JSON.stringify({
          reason: actionReason.trim(),
        }),
      });

      if (!res.ok || !res.data?.ok) {
        setErrorMsg(
          res.data?.error ?? `Failed to ${kind} stock transfer.`
        );
        setActionModal(null);
        return;
      }

      const verb =
        kind === "receive"
          ? "accepted into outlet inventory"
          : kind === "reject"
            ? "rejected and returned to HQ stock"
            : "cancelled and restored to Main Branch stock";
      setSuccessMsg(`Transfer ${transfer.transferNo} ${verb}.`);
      setActionModal(null);
      setActionReason("");
      triggerReload();
    } catch {
      setErrorMsg(`Network error while executing ${kind} action.`);
      setActionModal(null);
    } finally {
      setSubmittingAction(false);
    }
  }

  const filteredTransfers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transfers.filter((trf) => {
      if (statusFilter !== "ALL" && trf.status !== statusFilter) return false;
      if (mode === "hq" && destFilter !== "ALL" && trf.toBranchId !== destFilter) {
        return false;
      }
      if (!q) return true;
      const inItems = trf.items.some(
        (it) =>
          it.medicineName.toLowerCase().includes(q) ||
          it.batchNo.toLowerCase().includes(q)
      );
      return (
        trf.transferNo.toLowerCase().includes(q) ||
        trf.toBranchSnapshot.name.toLowerCase().includes(q) ||
        trf.toBranchSnapshot.code.toLowerCase().includes(q) ||
        trf.fromBranchSnapshot.name.toLowerCase().includes(q) ||
        inItems
      );
    });
  }, [transfers, statusFilter, destFilter, searchQuery, mode]);

  if (moduleLocked) {
    return (
      <div className="pharmacy-management-container py-6">
        <ModuleLockedCard
          title="Inter-Branch Stock Transfers"
          moduleKey="stock_transfer"
          message={lockedMessage}
          backHref={mode === "hq" ? "/hq" : "/branch"}
          backLabel={
            mode === "hq" ? "Back to HQ Console" : "Back to Outlet Console"
          }
        />
      </div>
    );
  }

  return (
    <>
      <div className="no-print pharmacy-management-container space-y-5">
        {/* Header Banner */}
        <div className="pharmacy-header">
          <div>
            <h1>
              {mode === "hq"
                ? "Inter-Branch Stock Transfers"
                : "Incoming Stock Transfers"}
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {mode === "hq"
                ? "Dispatch Main Branch HQ medicine batches to sub-outlets with live atomic stock reservation and printable challans."
                : "Inspect incoming stock transfers from Main Branch HQ, accept batches into outlet inventory, or reject discrepancies."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={triggerReload}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </button>
            {mode === "hq" && (
              <button
                type="button"
                onClick={openDispatchModal}
                className="btn-pharma-primary"
              >
                <Plus className="h-4 w-4" />
                New Stock Transfer
              </button>
            )}
          </div>
        </div>

        {/* Alerts */}
        {errorMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-rose-500 hover:text-rose-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {successMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessMsg(null)}
              className="text-emerald-600 hover:text-emerald-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Branch Pending Incoming Banner */}
        {mode === "branch" && summary.inTransitCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50/60 px-5 py-3.5 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <Truck className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-amber-950">
                  {summary.inTransitCount} Incoming Stock Transfer
                  {summary.inTransitCount === 1 ? "" : "s"} Awaiting Acceptance
                </p>
                <p className="text-xs text-amber-800">
                  Verify physical batch quantities before clicking Accept &amp;
                  Receive Stock.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setStatusFilter("IN_TRANSIT")}
              className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              Show Pending Only
            </button>
          </div>
        )}

        {/* Summary KPI Strip */}
        <section className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="kpi-card-accent rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                In Transit
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
              {summary.inTransitCount}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Pending sub-outlet verification
            </p>
          </div>

          <div className="kpi-card-accent rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Received
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                <PackageCheck className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold text-emerald-700 tabular-nums">
              {summary.receivedCount}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Credited to outlet inventory
            </p>
          </div>

          <div className="kpi-card-accent rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Total Units Transferred
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
                <Boxes className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums">
              {summary.totalUnitsTransferred.toLocaleString("en-IN")}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Active &amp; received stock units
            </p>
          </div>

          <div className="kpi-card-accent rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">
                Value (PTR)
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-600">
                <IndianRupee className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold text-teal-700 tabular-nums">
              {formatInr(summary.totalValuePtr)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Net PTR value transferred
            </p>
          </div>
        </section>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "ALL", label: "All" },
                { id: "IN_TRANSIT", label: "In Transit" },
                { id: "RECEIVED", label: "Received" },
                { id: "REJECTED", label: "Rejected" },
                { id: "CANCELLED", label: "Cancelled" },
              ] as const
            ).map((chip) => {
              const active = statusFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setStatusFilter(chip.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                    active
                      ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {mode === "hq" && (
              <select
                value={destFilter}
                onChange={(e) => setDestFilter(e.target.value)}
                aria-label="Filter by destination outlet"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                <option value="ALL">All Sub-Outlets</option>
                {subBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            )}

            <div className="relative min-w-[230px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search challan no, medicine, batch..."
                className="w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900"
              />
            </div>
          </div>
        </div>

        {/* Transfers Table */}
        <section className="pharma-table-card">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
              <span>Loading inter-branch stock transfers...</span>
            </div>
          ) : filteredTransfers.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <ArrowLeftRight className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-2.5 text-sm font-bold text-slate-800">
                No stock transfers found
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {mode === "hq"
                  ? "Click New Stock Transfer to dispatch batches from Main Branch HQ to an active sub-outlet."
                  : "Incoming stock dispatches from Main Branch HQ will appear here automatically."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Transfer No &amp; Time</th>
                    <th className="px-4 py-3">Route</th>
                    <th className="px-4 py-3">Batches &amp; Medicines</th>
                    <th className="px-4 py-3 text-right">Units</th>
                    <th className="px-4 py-3 text-right">Value (PTR / MRP)</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTransfers.map((trf) => {
                    const meta = statusBadgeMeta(trf.status);
                    const previewItems = trf.items.slice(0, 2);
                    const remainingCount =
                      trf.items.length - previewItems.length;

                    return (
                      <tr key={trf.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 align-top">
                          <p className="font-mono font-bold text-slate-900">
                            {trf.transferNo}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {formatIstDateTime(trf.dispatchedAt)}
                          </p>
                          <p className="text-[10.5px] text-slate-400">
                            By {trf.dispatchedBy?.name || "Admin"}
                          </p>
                        </td>

                        <td className="px-4 py-3 align-top">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-700">
                              {trf.fromBranchSnapshot.code}
                            </span>
                            <ArrowRight className="h-3 w-3 text-teal-600 shrink-0" />
                            <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-[10.5px] text-teal-800">
                              {trf.toBranchSnapshot.code}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 mt-1">
                            To: {trf.toBranchSnapshot.name}
                          </p>
                        </td>

                        <td className="px-4 py-3 align-top max-w-[260px]">
                          <div className="space-y-1">
                            {previewItems.map((it, idx) => (
                              <div
                                key={`${it.sourceInventoryId}-${idx}`}
                                className="truncate text-[11px] text-slate-700"
                              >
                                <span className="font-semibold text-slate-900">
                                  {it.medicineName}
                                </span>{" "}
                                <span className="font-mono text-slate-500">
                                  [{it.batchNo || "NoBatch"}] × {it.quantityUnits}
                                </span>
                              </div>
                            ))}
                            {remainingCount > 0 && (
                              <p className="text-[10.5px] font-semibold text-teal-700">
                                +{remainingCount} more batch line
                                {remainingCount === 1 ? "" : "s"}
                              </p>
                            )}
                          </div>
                          {trf.notes && (
                            <p className="mt-1 truncate text-[10.5px] text-slate-500 italic">
                              Note: {trf.notes}
                            </p>
                          )}
                        </td>

                        <td className="px-4 py-3 align-top text-right font-bold text-slate-900 tabular-nums">
                          {trf.totalUnits.toLocaleString("en-IN")}
                          <p className="text-[10.5px] font-normal text-slate-500">
                            {trf.items.length} batch
                            {trf.items.length === 1 ? "" : "es"}
                          </p>
                        </td>

                        <td className="px-4 py-3 align-top text-right tabular-nums">
                          <p className="font-bold text-teal-800">
                            {formatInr(trf.totalValuePtr)}
                          </p>
                          <p className="text-[10.5px] text-slate-500">
                            MRP: {formatInr(trf.totalValueMrp)}
                          </p>
                        </td>

                        <td className="px-4 py-3 align-top">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.cls}`}
                          >
                            {meta.label}
                          </span>
                          {trf.resolvedAt && (
                            <p className="mt-1 text-[10.5px] text-slate-500">
                              {trf.resolvedBy?.name || "Outlet"} ·{" "}
                              {formatShortDate(trf.resolvedAt)}
                            </p>
                          )}
                          {trf.resolutionNote && (
                            <p className="mt-0.5 max-w-[160px] truncate text-[10.5px] text-slate-500">
                              &ldquo;{trf.resolutionNote}&rdquo;
                            </p>
                          )}
                        </td>

                        <td className="px-4 py-3 align-top text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {mode === "branch" &&
                              trf.status === "IN_TRANSIT" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionReason("");
                                      setActionModal({
                                        kind: "receive",
                                        transfer: trf,
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                                  >
                                    <PackageCheck className="h-3.5 w-3.5" />
                                    Accept &amp; Receive Stock
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActionReason("");
                                      setActionModal({
                                        kind: "reject",
                                        transfer: trf,
                                      });
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                    Reject
                                  </button>
                                </>
                              )}

                            {mode === "hq" && trf.status === "IN_TRANSIT" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActionReason("");
                                  setActionModal({
                                    kind: "cancel",
                                    transfer: trf,
                                  });
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
                              >
                                <Ban className="h-3.5 w-3.5" />
                                Cancel Transfer
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setChallanTransfer(trf)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Printer className="h-3.5 w-3.5 text-teal-600" />
                              Print Challan
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* HQ Modal: + New Stock Transfer */}
      {createOpen && (
        <div className="no-print hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  New Inter-Branch Stock Transfer
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Dispatch from{" "}
                  <strong className="text-slate-700">
                    {fromBranchInfo
                      ? `${fromBranchInfo.code} · ${fromBranchInfo.name}`
                      : "Main Branch HQ"}
                  </strong>{" "}
                  to an active sub-outlet
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-6 space-y-5 text-xs">
              {createError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                  <span>{createError}</span>
                </div>
              )}

              {/* Destination + Dispatch Note */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Destination Sub-Outlet *
                  </label>
                  <select
                    value={selectedDestId}
                    onChange={(e) => setSelectedDestId(e.target.value)}
                    disabled={loadingOptions}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-900"
                  >
                    {subBranches.length === 0 ? (
                      <option value="">
                        No active sub-outlets available for this tenant
                      </option>
                    ) : (
                      subBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.code} — {b.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Dispatch Note (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    value={dispatchNotes}
                    onChange={(e) => setDispatchNotes(e.target.value)}
                    placeholder="e.g. Weekly replenishment indent / Cold chain pack"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                  />
                </div>
              </div>

              {/* Pick Main Branch Batches */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">
                    Available Main Branch Batches (In Stock, Non-Expired)
                  </span>
                  <div className="relative w-full sm:w-72">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={batchSearch}
                      onChange={(e) => setBatchSearch(e.target.value)}
                      placeholder="Search medicine, salt, batch, HSN..."
                      className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {loadingOptions ? (
                  <div className="flex items-center justify-center gap-2 py-6 text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
                    <span>Loading Main HQ batches...</span>
                  </div>
                ) : filteredBatches.length === 0 ? (
                  <p className="py-5 text-center text-slate-500">
                    No matching in-stock, non-expired batches found in Main
                    Branch HQ.
                  </p>
                ) : (
                  <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[10.5px] font-semibold uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Medicine &amp; Salt</th>
                          <th className="px-3 py-2">Batch No.</th>
                          <th className="px-3 py-2">Expiry</th>
                          <th className="px-3 py-2 text-right">Available</th>
                          <th className="px-3 py-2 text-right">
                            PTR / MRP (Pack)
                          </th>
                          <th className="px-3 py-2 text-right">Add</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredBatches.map((b) => {
                          const alreadyAdded = draftLines.some(
                            (l) => l.batch.id === b.id
                          );
                          return (
                            <tr key={b.id} className="hover:bg-slate-50/80">
                              <td className="px-3 py-2">
                                <p className="font-semibold text-slate-900">
                                  {b.name}
                                </p>
                                {(b.genericName || b.salt) && (
                                  <p className="text-[10.5px] text-slate-500 truncate max-w-[230px]">
                                    {b.genericName || b.salt}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-700">
                                {b.batchNumber || "—"}
                              </td>
                              <td className="px-3 py-2 text-slate-600 tabular-nums">
                                {formatShortDate(b.expiryDate)}
                              </td>
                              <td className="px-3 py-2 text-right font-bold text-slate-900 tabular-nums">
                                {b.stock} units
                                <span className="block text-[10px] font-normal text-slate-400">
                                  1 pack = {b.unitsPerStrip} {b.unit}
                                </span>
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-700">
                                {formatInr(b.ptr)} / {formatInr(b.mrp)}
                              </td>
                              <td className="px-3 py-2 text-right">
                                <button
                                  type="button"
                                  disabled={alreadyAdded}
                                  onClick={() => addBatchLine(b)}
                                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                    alreadyAdded
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      : "bg-teal-600 text-white hover:bg-teal-700"
                                  }`}
                                >
                                  {alreadyAdded ? "Added" : "+ Add"}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Selected Draft Lines */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">
                    Selected Transfer Lines ({draftLines.length})
                  </span>
                  {draftLines.length > 0 && (
                    <span className="text-xs font-semibold text-teal-800 tabular-nums">
                      Total Units: {draftTotals.totalUnits} · Value (PTR):{" "}
                      {formatInr(draftTotals.totalPtr)} · MRP:{" "}
                      {formatInr(draftTotals.totalMrp)}
                    </span>
                  )}
                </div>

                {draftLines.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 py-6 text-center text-slate-500">
                    Select one or more Main Branch batches above to build the
                    transfer challan.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[10.5px] font-semibold uppercase text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-3 py-2">Medicine</th>
                          <th className="px-3 py-2">Batch &amp; Expiry</th>
                          <th className="px-3 py-2 text-right">Available</th>
                          <th className="px-3 py-2">Transfer Qty (Units)</th>
                          <th className="px-3 py-2 text-right">
                            Line PTR Value
                          </th>
                          <th className="px-3 py-2 text-right">Remove</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {draftLines.map((line) => {
                          const invalid =
                            !Number.isInteger(line.quantityUnits) ||
                            line.quantityUnits < 1 ||
                            line.quantityUnits > line.batch.stock;
                          const linePtr =
                            Math.round(
                              Math.max(0, line.quantityUnits) *
                                line.batch.unitPtr *
                                100
                            ) / 100;

                          return (
                            <tr key={line.batch.id}>
                              <td className="px-3 py-2 font-semibold text-slate-900">
                                {line.batch.name}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-600">
                                {line.batch.batchNumber || "—"} ·{" "}
                                {formatShortDate(line.batch.expiryDate)}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                                {line.batch.stock}
                              </td>
                              <td className="px-3 py-2">
                                <input
                                  type="number"
                                  min={1}
                                  max={line.batch.stock}
                                  step={1}
                                  value={line.quantityUnits || ""}
                                  onChange={(e) =>
                                    updateLineQty(line.batch.id, e.target.value)
                                  }
                                  className={`w-24 rounded-lg border px-2 py-1 text-xs font-semibold tabular-nums ${
                                    invalid
                                      ? "border-rose-400 bg-rose-50 text-rose-800"
                                      : "border-slate-200 bg-white text-slate-900"
                                  }`}
                                />
                                {invalid && (
                                  <p className="mt-0.5 text-[10px] font-semibold text-rose-600">
                                    1 to {line.batch.stock} units
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-800">
                                {formatInr(linePtr)}
                              </td>
                              <td className="px-3 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => removeLine(line.batch.id)}
                                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
              <div className="text-xs text-slate-600 tabular-nums">
                {draftLines.length > 0 ? (
                  <>
                    Dispatching <strong>{draftTotals.totalUnits}</strong> unit(s)
                    across <strong>{draftLines.length}</strong> batch(es) · PTR{" "}
                    <strong>{formatInr(draftTotals.totalPtr)}</strong>
                  </>
                ) : (
                  "Stock is atomically reserved from Main HQ on dispatch."
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={
                    dispatching ||
                    !selectedDestId ||
                    draftLines.length === 0 ||
                    draftTotals.hasInvalidQty
                  }
                  onClick={() => void handleSubmitTransfer()}
                  className="btn-pharma-primary"
                >
                  {dispatching ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Truck className="h-4 w-4" />
                  )}
                  {dispatching ? "Dispatching..." : "Dispatch Stock"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Receive / Reject / Cancel Modal */}
      {actionModal && (
        <div className="no-print hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                {actionModal.kind === "receive"
                  ? "Accept & Receive Stock Transfer"
                  : actionModal.kind === "reject"
                    ? "Reject Incoming Transfer"
                    : "Cancel Outgoing Transfer"}
              </h3>
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
              <p className="font-mono font-bold text-slate-900">
                {actionModal.transfer.transferNo}
              </p>
              <p className="text-slate-600">
                {actionModal.transfer.fromBranchSnapshot.code} &rarr;{" "}
                {actionModal.transfer.toBranchSnapshot.code} ·{" "}
                <strong>{actionModal.transfer.totalUnits}</strong> units across{" "}
                <strong>{actionModal.transfer.items.length}</strong> batch(es)
              </p>
              <p className="text-slate-500">
                {actionModal.kind === "receive"
                  ? "Accepting adds all transferred batches into this outlet's active inventory."
                  : "All reserved units will be atomically restored back to Main Branch HQ inventory."}
              </p>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                {actionModal.kind === "receive"
                  ? "Receipt Remark (Optional)"
                  : actionModal.kind === "reject"
                    ? "Rejection Reason (Optional)"
                    : "Cancellation Reason (Optional)"}
              </label>
              <textarea
                rows={2}
                maxLength={400}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder={
                  actionModal.kind === "receive"
                    ? "e.g. Received sealed pack in good condition"
                    : actionModal.kind === "reject"
                      ? "e.g. Damaged cartons / wrong batch received"
                      : "e.g. Indent revised by HQ"
                }
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
              >
                Back
              </button>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => void handleConfirmResolution()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 font-bold text-white disabled:opacity-60 ${
                  actionModal.kind === "receive"
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-rose-600 hover:bg-rose-700"
                }`}
              >
                {submittingAction && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                {actionModal.kind === "receive"
                  ? "Confirm Receive Stock"
                  : actionModal.kind === "reject"
                    ? "Confirm Reject"
                    : "Confirm Cancel"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Delivery / Stock Transfer Challan */}
      {challanTransfer && (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 print:static print:bg-white print:p-0 print:backdrop-blur-none">
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl print:max-h-none print:shadow-none print:rounded-none">
            <div className="no-print flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <span className="text-sm font-bold text-slate-900">
                Stock Transfer Challan — {challanTransfer.transferNo}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Challan
                </button>
                <button
                  type="button"
                  onClick={() => setChallanTransfer(null)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-6 space-y-5 text-xs text-slate-900">
              {/* Top Organization Header */}
              <div className="border-b-2 border-teal-600 pb-4 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-extrabold tracking-wide text-blue-950 uppercase">
                    {branding.displayName} — Stock Transfer Challan
                  </h2>
                  <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-teal-700">
                    Internal Stock Transfer Challan — Not a Tax Invoice
                  </p>
                </div>
                <div className="text-right space-y-0.5">
                  <p className="font-mono text-sm font-extrabold text-slate-900">
                    {challanTransfer.transferNo}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Date/Time (IST):{" "}
                    <strong>
                      {formatIstDateTime(challanTransfer.dispatchedAt)}
                    </strong>
                  </p>
                  <p className="text-[11px]">
                    Status:{" "}
                    <strong>
                      {statusBadgeMeta(challanTransfer.status).label}
                    </strong>
                  </p>
                </div>
              </div>

              {/* From Branch & To Branch Snapshot Cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-teal-700">
                    From Branch (Dispatched By HQ)
                  </p>
                  <p className="text-sm font-bold text-slate-900">
                    {challanTransfer.fromBranchSnapshot.name} (
                    {challanTransfer.fromBranchSnapshot.code})
                  </p>
                  {challanTransfer.fromBranchSnapshot.address && (
                    <p className="text-slate-600">
                      {challanTransfer.fromBranchSnapshot.address}
                    </p>
                  )}
                  <p className="font-mono text-[11px] text-slate-600">
                    Ph: {challanTransfer.fromBranchSnapshot.phone || "N/A"} ·
                    GSTIN:{" "}
                    {challanTransfer.fromBranchSnapshot.gstin || "N/A"}
                  </p>
                  <p className="font-mono text-[11px] text-slate-600">
                    Reg No:{" "}
                    {challanTransfer.fromBranchSnapshot
                      .pharmacyRegistrationNumber || "N/A"}{" "}
                    · DL 20 / 20B:{" "}
                    {challanTransfer.fromBranchSnapshot.drugLicense20B || "N/A"}{" "}
                    · DL 21 / 21B:{" "}
                    {challanTransfer.fromBranchSnapshot.drugLicense21B || "N/A"}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-1">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-sky-700">
                    To Branch (Destination Outlet)
                  </p>
                  <p className="text-sm font-bold text-slate-900">
                    {challanTransfer.toBranchSnapshot.name} (
                    {challanTransfer.toBranchSnapshot.code})
                  </p>
                  {challanTransfer.toBranchSnapshot.address && (
                    <p className="text-slate-600">
                      {challanTransfer.toBranchSnapshot.address}
                    </p>
                  )}
                  <p className="font-mono text-[11px] text-slate-600">
                    Ph: {challanTransfer.toBranchSnapshot.phone || "N/A"} ·
                    GSTIN: {challanTransfer.toBranchSnapshot.gstin || "N/A"}
                  </p>
                  <p className="font-mono text-[11px] text-slate-600">
                    Reg No:{" "}
                    {challanTransfer.toBranchSnapshot
                      .pharmacyRegistrationNumber || "N/A"}{" "}
                    · DL 20 / 20B:{" "}
                    {challanTransfer.toBranchSnapshot.drugLicense20B || "N/A"}{" "}
                    · DL 21 / 21B:{" "}
                    {challanTransfer.toBranchSnapshot.drugLicense21B || "N/A"}
                  </p>
                </div>
              </div>

              {challanTransfer.notes && (
                <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-[11px] text-slate-700">
                  <strong>Dispatch Note:</strong> {challanTransfer.notes}
                </div>
              )}

              {/* Challan Item Table */}
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b-2 border-slate-300 text-[10.5px] font-bold uppercase text-slate-600">
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-2">Medicine &amp; Salt</th>
                    <th className="py-2 pr-2">Batch</th>
                    <th className="py-2 pr-2">Expiry</th>
                    <th className="py-2 pr-2">HSN</th>
                    <th className="py-2 pr-2 text-right">Qty Units</th>
                    <th className="py-2 pr-2 text-right">PTR (Pack)</th>
                    <th className="py-2 pr-2 text-right">MRP (Pack)</th>
                    <th className="py-2 text-right">Value (PTR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {challanTransfer.items.map((it, idx) => (
                    <tr key={`${it.sourceInventoryId}-${idx}`}>
                      <td className="py-2 pr-2 tabular-nums">{idx + 1}</td>
                      <td className="py-2 pr-2">
                        <p className="font-semibold text-slate-900">
                          {it.medicineName}
                        </p>
                        {(it.genericName || it.salt) && (
                          <p className="text-[10.5px] text-slate-500">
                            {it.genericName || it.salt}
                          </p>
                        )}
                      </td>
                      <td className="py-2 pr-2 font-mono">
                        {it.batchNo || "—"}
                      </td>
                      <td className="py-2 pr-2 tabular-nums">
                        {formatShortDate(it.expiryDate)}
                      </td>
                      <td className="py-2 pr-2 font-mono">
                        {it.hsnCode || "—"}
                      </td>
                      <td className="py-2 pr-2 text-right font-semibold tabular-nums">
                        {it.quantityUnits}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums">
                        {formatInr(it.ptr ?? it.buyingPrice)}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums">
                        {formatInr(it.mrp)}
                      </td>
                      <td className="py-2 text-right font-semibold tabular-nums">
                        {formatInr(it.lineValuePtr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Totals & Declaration */}
              <div className="flex flex-wrap items-end justify-between gap-4 border-t-2 border-slate-300 pt-3">
                <div className="text-[11px] text-slate-600 space-y-0.5">
                  <p className="font-semibold text-slate-800">
                    Internal Stock Transfer Challan — Not a Tax Invoice
                  </p>
                  {challanTransfer.resolutionNote && (
                    <p>
                      Resolution Note: {challanTransfer.resolutionNote}
                    </p>
                  )}
                </div>

                <div className="text-right space-y-0.5 tabular-nums">
                  <p>
                    Total Units:{" "}
                    <strong>
                      {challanTransfer.totalUnits.toLocaleString("en-IN")}
                    </strong>
                  </p>
                  <p>
                    Total MRP Value:{" "}
                    <strong>{formatInr(challanTransfer.totalValueMrp)}</strong>
                  </p>
                  <p className="text-sm font-extrabold text-teal-800">
                    Total Transfer Value (PTR):{" "}
                    {formatInr(challanTransfer.totalValuePtr)}
                  </p>
                </div>
              </div>

              {/* Signatures */}
              <div className="grid grid-cols-2 gap-8 pt-6 text-[11px] text-slate-600">
                <div className="border-t border-slate-300 pt-2">
                  <p className="font-bold text-slate-800">Dispatched By</p>
                  <p>
                    {challanTransfer.dispatchedBy?.name || "Main HQ Admin"} ·{" "}
                    {formatIstDateTime(challanTransfer.dispatchedAt)}
                  </p>
                </div>
                <div className="border-t border-slate-300 pt-2 text-right">
                  <p className="font-bold text-slate-800">Received By</p>
                  <p>
                    {challanTransfer.resolvedAt
                      ? `${challanTransfer.resolvedBy?.name || "Outlet Staff"} · ${formatIstDateTime(challanTransfer.resolvedAt)}`
                      : "Signature & Outlet Stamp"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
