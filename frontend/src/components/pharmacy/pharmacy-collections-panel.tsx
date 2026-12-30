"use client";

import { useEffect, useState } from "react";
import { Loader2, TrendingUp, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatInr, formatShortDate } from "@/lib/hostname-resolver";
import { WeeklyFsdaExportBar } from "./weekly-fsda-export-bar";
import type { CollectionsSummaryResponse } from "./pharmacy-types";

type Preset = "today" | "week" | "month" | "custom";

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function PharmacyCollectionsPanel() {
  const [preset, setPreset] = useState<Preset>("today");
  const [startDate, setStartDate] = useState(() => toIsoDate(new Date()));
  const [endDate, setEndDate] = useState(() => toIsoDate(new Date()));
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<CollectionsSummaryResponse | null>(null);

  function applyPreset(nextPreset: Preset) {
    setPreset(nextPreset);
    const now = new Date();
    const endStr = toIsoDate(now);
    if (nextPreset === "today") {
      setStartDate(endStr);
      setEndDate(endStr);
    } else if (nextPreset === "week") {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      setStartDate(toIsoDate(start));
      setEndDate(endStr);
    } else if (nextPreset === "month") {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(toIsoDate(start));
      setEndDate(endStr);
    }
  }

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const params = new URLSearchParams({ startDate, endDate });
      const res = await apiFetch<{ ok?: boolean } & CollectionsSummaryResponse>(
        `/api/v1/pharmacy/collections?${params.toString()}`
      );
      if (active && res.ok && res.data?.ok) {
        setData(res.data);
      }
      if (active) setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [startDate, endDate]);

  const summary = data?.summary;

  return (
    <div className="pharmacy-management-container space-y-6">
      {/* Header + Date Filters */}
      <div className="pharmacy-header">
        <div>
          <h1>Pharmacy Collections & Profit</h1>
          <p className="text-xs text-slate-500 mt-1">
            Live revenue breakdown across Cash, UPI, Card, Online, COGS, and Gross Profit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              { id: "today", label: "Today" },
              { id: "week", label: "Last 7 Days" },
              { id: "month", label: "This Month" },
              { id: "custom", label: "Custom" },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`rounded-xl border px-3 py-1.5 font-bold transition ${
                preset === p.id
                  ? "border-emerald-600 bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {p.label}
            </button>
          ))}

          {preset === "custom" && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              />
              <span>to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              />
            </div>
          )}
        </div>
      </div>

      <WeeklyFsdaExportBar scope="pharmacy" mode="billing" />

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Computing live collections...</span>
        </div>
      ) : (
        <>
          {/* KPI Grid */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="kpi-card-accent sales">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Gross Sales
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatInr(summary?.totalGrossSales ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {summary?.billCount ?? 0} bill(s) settled
              </p>
            </div>

            <div className="kpi-card-accent net">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Payment Mode Split
              </p>
              <div className="mt-2 space-y-0.5 text-xs text-slate-700 tabular-nums">
                <p>Cash: <strong>{formatInr(summary?.cashAmount ?? 0)}</strong></p>
                <p>UPI: <strong>{formatInr(summary?.upiAmount ?? 0)}</strong></p>
                <p>
                  Card / Online:{" "}
                  <strong>
                    {formatInr((summary?.cardAmount ?? 0) + (summary?.onlineAmount ?? 0))}
                  </strong>
                </p>
              </div>
            </div>

            <div className="kpi-card-accent refunds">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Cost of Goods Sold (COGS)
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatInr(summary?.cogs ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                RTV Value: {formatInr(summary?.totalVendorReturnsValue ?? 0)}
              </p>
            </div>

            <div className="kpi-card-accent profit">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Gross Profit
              </p>
              <p className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">
                {formatInr(summary?.grossProfit ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                Net Collection: {formatInr(summary?.netCollection ?? 0)}
              </p>
            </div>
          </section>

          {/* Bottom Split: Top Selling & Recent Transactions */}
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="pharma-table-card p-5 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <TrendingUp className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold text-slate-900">
                  Top Selling Medicines
                </h2>
              </div>
              {!data?.topSellingItems?.length ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No sales recorded in selected range.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-500 border-b border-slate-100">
                    <tr>
                      <th className="py-2">Medicine</th>
                      <th className="py-2 text-right">Qty</th>
                      <th className="py-2 text-right">Revenue</th>
                      <th className="py-2 pl-4 w-28">Volume</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(() => {
                      const maxQty =
                        Math.max(
                          ...data.topSellingItems.map((i) => i.quantity || 0)
                        ) || 1;
                      return data.topSellingItems.map((it) => {
                        const pct = Math.min(
                          100,
                          Math.round(((it.quantity || 0) / maxQty) * 100)
                        );
                        return (
                          <tr key={it.medicineName}>
                            <td className="py-2.5 font-semibold text-slate-900">
                              {it.medicineName}
                            </td>
                            <td className="py-2.5 text-right tabular-nums">
                              {it.quantity}
                            </td>
                            <td className="py-2.5 text-right font-semibold tabular-nums">
                              {formatInr(it.totalRevenue)}
                            </td>
                            <td className="py-2.5 pl-4">
                              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-teal-500 to-blue-500"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    })()}
                  </tbody>
                </table>
              )}
            </section>

            <section className="pharma-table-card p-5 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-700 border border-sky-200">
                  <Wallet className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold text-slate-900">
                  Recent Settled Bills
                </h2>
              </div>
              {!data?.recentTransactions?.length ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No bills settled in selected range.
                </p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="text-slate-500 border-b border-slate-100">
                    <tr>
                      <th className="py-2">Bill No</th>
                      <th className="py-2">Patient</th>
                      <th className="py-2">Mode</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.recentTransactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-2.5">
                          <span className="font-mono font-semibold text-slate-900">
                            {tx.billNo}
                          </span>
                          <p className="text-[11px] text-slate-400">
                            {formatShortDate(tx.createdAt)}
                          </p>
                        </td>
                        <td className="py-2.5 text-slate-700">{tx.patientName}</td>
                        <td className="py-2.5">{tx.paymentMode}</td>
                        <td className="py-2.5 text-right font-bold text-slate-900 tabular-nums">
                          {formatInr(tx.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
