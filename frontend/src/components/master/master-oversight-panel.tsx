"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  Boxes,
  Eye,
  FileText,
  Loader2,
  Receipt,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatInr, formatShortDate } from "@/lib/hostname-resolver";
import { WeeklyFsdaExportBar } from "@/components/pharmacy/weekly-fsda-export-bar";
import type {
  CollectionsSummaryResponse,
  InventoryItem,
  PharmacyBillRecord,
  PurchaseInvoiceRecord,
} from "@/components/pharmacy/pharmacy-types";

interface OversightBranch {
  id: string;
  name: string;
  code: string;
  isMainBranch: boolean;
  status: string;
}

interface OversightSummaryResponse {
  ok?: boolean;
  error?: string;
  branches?: OversightBranch[];
  totals?: {
    totalOutlets: number;
    networkTodaySales: number;
    networkTotalSales: number;
    networkGrossProfit: number;
    networkTotalBills: number;
    networkTotalInventory: number;
    networkLowStock: number;
    networkExpiringSoon: number;
    networkExpired: number;
    networkPurchaseTotal: number;
  };
  outlets?: Array<{
    branchId: string;
    name: string;
    code: string;
    isMainBranch: boolean;
    status: string;
    todayBills: number;
    todaySales: number;
    billCount: number;
    totalSales: number;
    grossProfit: number;
    inventoryItems: number;
    totalStockUnits: number;
    lowStockCount: number;
    expiredCount: number;
    expiringSoonCount: number;
    purchaseInvoiceCount: number;
    purchaseTotal: number;
  }>;
}

type OversightTab =
  | "summary"
  | "collections"
  | "inventory"
  | "bills"
  | "purchases";

export function MasterOversightPanel() {
  const [tab, setTab] = useState<OversightTab>("summary");
  const [selectedBranchId, setSelectedBranchId] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [branches, setBranches] = useState<OversightBranch[]>([]);
  const [exportBranchId, setExportBranchId] = useState("");
  const [summaryData, setSummaryData] =
    useState<OversightSummaryResponse | null>(null);
  const [collectionsData, setCollectionsData] =
    useState<CollectionsSummaryResponse | null>(null);
  const [invItems, setInvItems] = useState<InventoryItem[]>([]);
  const [bills, setBills] = useState<PharmacyBillRecord[]>([]);
  const [purchases, setPurchases] = useState<PurchaseInvoiceRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [expiryFilter, setExpiryFilter] = useState("all");
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );

  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfTitle, setPdfTitle] = useState("");

  useEffect(() => {
    return () => {
      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    };
  }, [pdfBlobUrl]);

  useEffect(() => {
    let active = true;

    async function loadTab() {
      setLoading(true);
      setErrorMsg(null);
      try {
        const branchParam =
          selectedBranchId !== "ALL" ? `branchId=${selectedBranchId}` : "";

        if (tab === "summary") {
          const res = await apiFetch<OversightSummaryResponse>(
            `/api/v1/master/oversight/summary${branchParam ? `?${branchParam}` : ""}`
          );
          if (active) {
            if (!res.ok || !res.data?.ok) {
              setErrorMsg(res.data?.error ?? "Unable to load oversight summary.");
            } else {
              setSummaryData(res.data);
              if (res.data.branches) {
                const fetchedBranches = res.data.branches;
                setBranches(fetchedBranches);
                setExportBranchId((prev) => {
                  if (prev && fetchedBranches.some((b) => b.id === prev)) {
                    return prev;
                  }
                  if (
                    selectedBranchId !== "ALL" &&
                    fetchedBranches.some((b) => b.id === selectedBranchId)
                  ) {
                    return selectedBranchId;
                  }
                  return fetchedBranches[0]?.id ?? "";
                });
              }
            }
          }
        } else if (tab === "collections") {
          const qs = new URLSearchParams({ startDate, endDate });
          if (selectedBranchId !== "ALL") qs.set("branchId", selectedBranchId);
          const res = await apiFetch<
            { ok?: boolean; error?: string } & CollectionsSummaryResponse
          >(`/api/v1/master/oversight/collections?${qs.toString()}`);
          if (active) {
            if (!res.ok || !res.data?.ok) {
              setErrorMsg(res.data?.error ?? "Unable to load collections.");
            } else {
              setCollectionsData(res.data);
            }
          }
        } else if (tab === "inventory") {
          const qs = new URLSearchParams({ expiryFilter });
          if (selectedBranchId !== "ALL") qs.set("branchId", selectedBranchId);
          if (searchQuery.trim()) qs.set("search", searchQuery.trim());
          const res = await apiFetch<{
            ok?: boolean;
            error?: string;
            items?: InventoryItem[];
          }>(`/api/v1/master/oversight/inventory?${qs.toString()}`);
          if (active && res.ok && res.data?.ok) {
            setInvItems(res.data.items ?? []);
          }
        } else if (tab === "bills") {
          const qs = new URLSearchParams();
          if (selectedBranchId !== "ALL") qs.set("branchId", selectedBranchId);
          if (searchQuery.trim()) qs.set("search", searchQuery.trim());
          const res = await apiFetch<{
            ok?: boolean;
            error?: string;
            bills?: PharmacyBillRecord[];
          }>(`/api/v1/master/oversight/bills?${qs.toString()}`);
          if (active && res.ok && res.data?.ok) {
            setBills(res.data.bills ?? []);
          }
        } else if (tab === "purchases") {
          const res = await apiFetch<{
            ok?: boolean;
            error?: string;
            invoices?: PurchaseInvoiceRecord[];
          }>(
            `/api/v1/master/oversight/purchase-invoices${branchParam ? `?${branchParam}` : ""}`
          );
          if (active && res.ok && res.data?.ok) {
            setPurchases(res.data.invoices ?? []);
          }
        }
      } catch {
        if (active) setErrorMsg("Network error loading consolidated data.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadTab();
    return () => {
      active = false;
    };
  }, [tab, selectedBranchId, startDate, endDate, expiryFilter, searchQuery]);

  async function handlePreviewPurchasePdf(inv: PurchaseInvoiceRecord) {
    if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    const res = await fetch(`/api/v1/pharmacy/purchase-invoice/${inv.id}/file`, {
      credentials: "include",
    });
    if (!res.ok) {
      setErrorMsg("Unable to preview invoice PDF.");
      return;
    }
    const blob = await res.blob();
    setPdfBlobUrl(URL.createObjectURL(blob));
    setPdfTitle(inv.invoiceNumber || inv.uploadedPDF?.originalName || "Invoice.pdf");
  }

  return (
    <div className="pharmacy-management-container space-y-6">
      {/* Header + Global Sub-Tenant Selector */}
      <div className="pharmacy-header">
        <div>
          <h1>Network Oversight Console</h1>
          <p className="text-xs text-slate-500 mt-1">
            Consolidated real-time visibility into collections, stock levels, sales bills, and purchases across all sub-tenants.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-slate-600">Outlet Filter:</span>
          <select
            value={selectedBranchId}
            onChange={(e) => {
              const nextBranch = e.target.value;
              setSelectedBranchId(nextBranch);
              if (nextBranch !== "ALL") {
                setExportBranchId(nextBranch);
              } else if (!exportBranchId && branches[0]?.id) {
                setExportBranchId(branches[0].id);
              }
            }}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-800"
          >
            <option value="ALL">All Outlets ({branches.length})</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name} {b.isMainBranch ? "(Master)" : ""}
              </option>
            ))}
          </select>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Single-Branch Weekly CSV Export */}
      <WeeklyFsdaExportBar
        scope="master"
        mode="both"
        branches={branches}
        selectedBranchId={exportBranchId}
        onBranchChange={setExportBranchId}
      />

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 text-xs">
        {(
          [
            { id: "summary", label: "Outlet Comparison", icon: BarChart3 },
            { id: "collections", label: "Collections & Profit", icon: Wallet },
            { id: "inventory", label: "Network Stocks", icon: Boxes },
            { id: "bills", label: "All Sales Bills", icon: Receipt },
            { id: "purchases", label: "Purchase Invoices", icon: FileText },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold ${
                tab === item.id
                  ? "bg-sky-100 text-sky-800"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading consolidated network data...</span>
        </div>
      ) : tab === "summary" && summaryData ? (
        <div className="space-y-6">
          {/* Totals Row */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="kpi-card-accent sales">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Network Today Sales
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatInr(summaryData.totals?.networkTodaySales ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Across {summaryData.outlets?.length ?? 0} outlet(s)
              </p>
            </div>

            <div className="kpi-card-accent profit">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Total Revenue & Profit
              </p>
              <p className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
                {formatInr(summaryData.totals?.networkTotalSales ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Gross Profit: {formatInr(summaryData.totals?.networkGrossProfit ?? 0)}
              </p>
            </div>

            <div className="kpi-card-accent net">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Consolidated Stocks
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {summaryData.totals?.networkTotalInventory ?? 0} SKUs
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {summaryData.totals?.networkLowStock ?? 0} low ·{" "}
                {summaryData.totals?.networkExpiringSoon ?? 0} expiring soon
              </p>
            </div>

            <div className="kpi-card-accent refunds">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Total Purchases
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatInr(summaryData.totals?.networkPurchaseTotal ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Expired batches: {summaryData.totals?.networkExpired ?? 0}
              </p>
            </div>
          </section>

          {/* Per-Outlet Breakdown */}
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                Outlet-by-Outlet Performance
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Outlet</th>
                    <th className="px-4 py-3 text-right">Today Sales</th>
                    <th className="px-4 py-3 text-right">Overall Sales</th>
                    <th className="px-4 py-3 text-right">Gross Profit</th>
                    <th className="px-4 py-3 text-right">Inventory SKUs</th>
                    <th className="px-4 py-3 text-right">Alerts (Low / Exp)</th>
                    <th className="px-4 py-3 text-right">Purchases</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(summaryData.outlets ?? []).map((o) => (
                    <tr key={o.branchId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{o.name}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {o.code} {o.isMainBranch ? "· Master" : "· Sub-Tenant"}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatInr(o.todaySales)}{" "}
                        <span className="text-[11px] text-slate-400">
                          ({o.todayBills})
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {formatInr(o.totalSales)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-700 tabular-nums">
                        {formatInr(o.grossProfit)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {o.inventoryItems} ({o.totalStockUnits} u)
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-amber-700">
                        {o.lowStockCount} low / {o.expiredCount + o.expiringSoonCount} exp
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatInr(o.purchaseTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : tab === "collections" && collectionsData ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span>From:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
            />
            <span>To:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
            />
          </div>

          <section className="grid gap-4 sm:grid-cols-4">
            <div className="kpi-card-accent sales">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Gross Sales
              </p>
              <p className="mt-2 text-xl font-bold tabular-nums">
                {formatInr(collectionsData.summary.totalGrossSales)}
              </p>
            </div>
            <div className="kpi-card-accent net">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Cash / UPI
              </p>
              <p className="mt-2 text-sm font-semibold tabular-nums">
                Cash: {formatInr(collectionsData.summary.cashAmount)} · UPI:{" "}
                {formatInr(collectionsData.summary.upiAmount)}
              </p>
            </div>
            <div className="kpi-card-accent refunds">
              <p className="text-xs font-semibold uppercase text-slate-500">
                COGS
              </p>
              <p className="mt-2 text-xl font-bold tabular-nums">
                {formatInr(collectionsData.summary.cogs)}
              </p>
            </div>
            <div className="kpi-card-accent profit">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Gross Profit
              </p>
              <p className="mt-2 text-xl font-bold text-emerald-700 tabular-nums">
                {formatInr(collectionsData.summary.grossProfit)}
              </p>
            </div>
          </section>

          {collectionsData.branchBreakdown && (
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Collections by Outlet
              </h3>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 text-slate-500">
                  <tr>
                    <th className="py-2">Outlet</th>
                    <th className="py-2 text-right">Bills</th>
                    <th className="py-2 text-right">Sales</th>
                    <th className="py-2 text-right">Gross Profit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {collectionsData.branchBreakdown.map((br) => (
                    <tr key={br.branchId}>
                      <td className="py-2.5 font-semibold text-slate-900">
                        {br.branchCode} · {br.branchName}
                      </td>
                      <td className="py-2.5 text-right tabular-nums">{br.bills}</td>
                      <td className="py-2.5 text-right tabular-nums">
                        {formatInr(br.sales)}
                      </td>
                      <td className="py-2.5 text-right font-semibold text-emerald-700 tabular-nums">
                        {formatInr(br.profit)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      ) : tab === "inventory" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search medicine, salt, batch across outlets..."
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2"
              />
            </div>

            <select
              value={expiryFilter}
              onChange={(e) => setExpiryFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold"
            >
              <option value="all">All Batches</option>
              <option value="low">Low / Out of Stock</option>
              <option value="expiring">Expiring Within 90 Days</option>
              <option value="expired">Expired Only</option>
            </select>
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Outlet</th>
                    <th className="px-4 py-3">Medicine & Salt</th>
                    <th className="px-4 py-3">Batch & Expiry</th>
                    <th className="px-4 py-3 text-right">Stock</th>
                    <th className="px-4 py-3 text-right">MRP</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        No matching stocks across outlets.
                      </td>
                    </tr>
                  ) : (
                    invItems.map((it) => (
                      <tr key={it.id}>
                        <td className="px-4 py-3 font-medium text-slate-700">
                          {it.branchCode} · {it.branchName}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">{it.name}</p>
                          <p className="text-[11px] text-slate-500">{it.salt}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-mono">{it.batchNumber || "—"}</p>
                          <p className="text-[11px] text-slate-500">
                            Exp: {formatShortDate(it.expiryDate)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums">
                          {it.stock} units
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatInr(it.sellingPrice)}
                        </td>
                        <td className="px-4 py-3">{it.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : tab === "bills" ? (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bill no, patient, doctor..."
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs"
            />
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Outlet</th>
                    <th className="px-4 py-3">Bill No & Date</th>
                    <th className="px-4 py-3">Patient</th>
                    <th className="px-4 py-3">Doctor</th>
                    <th className="px-4 py-3">Mode</th>
                    <th className="px-4 py-3 text-right">Grand Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bills.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500">
                        No sales bills recorded across outlets.
                      </td>
                    </tr>
                  ) : (
                    bills.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-3 font-medium text-slate-700">
                          {b.branchCode} · {b.branchName}
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-mono font-semibold text-slate-900">
                            {b.billNo}
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {formatShortDate(b.createdAt)}
                          </p>
                        </td>
                        <td className="px-4 py-3">{b.patientName}</td>
                        <td className="px-4 py-3 text-slate-600">
                          {b.doctorName || "Walk-In"}
                        </td>
                        <td className="px-4 py-3">{b.paymentMode}</td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums">
                          {formatInr(b.grandTotal)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        /* Purchase Invoices Across Outlets */
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Outlet</th>
                  <th className="px-4 py-3">Invoice No & Date</th>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">Items</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchases.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No purchase invoices uploaded across outlets.
                    </td>
                  </tr>
                ) : (
                  purchases.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-3 font-medium text-slate-700">
                        {inv.branchCode} · {inv.branchName}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono font-semibold text-slate-900">
                          {inv.invoiceNumber || "(No No)"}
                        </span>
                        <p className="text-[11px] text-slate-500">
                          {formatShortDate(inv.invoiceDate || inv.uploadDate)}
                        </p>
                      </td>
                      <td className="px-4 py-3">{inv.vendorName || "—"}</td>
                      <td className="px-4 py-3 tabular-nums">
                        {inv.importedMedicines}/{inv.totalMedicines}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums">
                        {formatInr(inv.grandTotal)}
                      </td>
                      <td className="px-4 py-3">{inv.status}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handlePreviewPurchasePdf(inv)}
                          className="rounded-lg border border-sky-200 bg-sky-50 p-1.5 text-sky-700 hover:bg-sky-100"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {pdfBlobUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h4 className="text-sm font-bold text-slate-900">{pdfTitle}</h4>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(pdfBlobUrl);
                  setPdfBlobUrl(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <iframe
              src={pdfBlobUrl}
              title={pdfTitle}
              className="h-full w-full flex-1 border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
}
