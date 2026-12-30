"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatInr, formatShortDate } from "@/lib/hostname-resolver";
import type {
  InventoryItem,
  VendorRecord,
  VendorReturnRecord,
} from "./pharmacy-types";

export function VendorReturnsPanel() {
  const [returns, setReturns] = useState<VendorReturnRecord[]>([]);
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [vendorId, setVendorId] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [reason, setReason] = useState("Near Expiry / Damaged Stock");
  const [draftItems, setDraftItems] = useState<
    Array<{ inventoryId: string; qty: number }>
  >([]);
  const [selectedInvId, setSelectedInvId] = useState("");
  const [selectedQty, setSelectedQty] = useState("1");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function loadAll() {
    setLoading(true);
    try {
      const [retRes, venRes, invRes] = await Promise.all([
        apiFetch<{ ok?: boolean; returns?: VendorReturnRecord[] }>(
          "/api/v1/pharmacy/vendor-returns"
        ),
        apiFetch<{ ok?: boolean; vendors?: VendorRecord[] }>(
          "/api/v1/pharmacy/vendors"
        ),
        apiFetch<{ ok?: boolean; items?: InventoryItem[] }>(
          "/api/v1/pharmacy/inventory"
        ),
      ]);
      if (retRes.ok && retRes.data?.ok) setReturns(retRes.data.returns ?? []);
      if (venRes.ok && venRes.data?.ok) setVendors(venRes.data.vendors ?? []);
      if (invRes.ok && invRes.data?.ok) setInventory(invRes.data.items ?? []);
    } catch {
      setErrorMsg("Unable to load vendor return records.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [retRes, venRes, invRes] = await Promise.all([
          apiFetch<{ ok?: boolean; returns?: VendorReturnRecord[] }>(
            "/api/v1/pharmacy/vendor-returns"
          ),
          apiFetch<{ ok?: boolean; vendors?: VendorRecord[] }>(
            "/api/v1/pharmacy/vendors"
          ),
          apiFetch<{ ok?: boolean; items?: InventoryItem[] }>(
            "/api/v1/pharmacy/inventory"
          ),
        ]);
        if (!active) return;
        if (retRes.ok && retRes.data?.ok) setReturns(retRes.data.returns ?? []);
        if (venRes.ok && venRes.data?.ok) setVendors(venRes.data.vendors ?? []);
        if (invRes.ok && invRes.data?.ok) setInventory(invRes.data.items ?? []);
      } catch {
        if (active) setErrorMsg("Unable to load vendor return records.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const inStockItems = inventory.filter((i) => i.stock > 0);

  function handleAddLine() {
    setErrorMsg(null);
    if (!selectedInvId) return;
    const inv = inStockItems.find((i) => i.id === selectedInvId);
    if (!inv) return;
    const qty = Math.max(1, Number(selectedQty) || 1);
    if (qty > inv.stock) {
      setErrorMsg(`Only ${inv.stock} units available in stock for ${inv.name}.`);
      return;
    }

    setDraftItems((prev) => {
      const exists = prev.find((p) => p.inventoryId === selectedInvId);
      if (exists) {
        return prev.map((p) =>
          p.inventoryId === selectedInvId
            ? { ...p, qty: Math.min(inv.stock, p.qty + qty) }
            : p
        );
      }
      return [...prev, { inventoryId: selectedInvId, qty }];
    });
    setSelectedInvId("");
    setSelectedQty("1");
  }

  async function handleSubmitRtv(e: FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!vendorId) {
      setErrorMsg("Select a vendor to record the return.");
      return;
    }
    if (draftItems.length === 0) {
      setErrorMsg("Add at least one medicine batch to return.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        "/api/v1/pharmacy/vendor-returns",
        {
          method: "POST",
          body: JSON.stringify({
            vendorId,
            invoiceNo: invoiceNo.trim(),
            reason: reason.trim(),
            items: draftItems,
          }),
        }
      );

      if (!res.ok || !res.data?.ok) {
        setErrorMsg(res.data?.error ?? "Unable to create vendor return.");
        setSubmitting(false);
        return;
      }

      setDraftItems([]);
      setInvoiceNo("");
      setSuccessMsg("Vendor return (RTV) completed and stock deducted atomically.");
      await loadAll();
    } catch {
      setErrorMsg("Network error creating vendor return.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="pharmacy-management-container space-y-6">
      <div className="pharmacy-header">
        <div>
          <h1>Vendor Returns (RTV)</h1>
          <p className="text-xs text-slate-500 mt-1">
            Return expired, near-expiry, or damaged stock back to wholesalers with atomic inventory deduction.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Create RTV Form */}
      <form
        onSubmit={handleSubmitRtv}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4 text-xs"
      >
        <h2 className="text-sm font-bold text-slate-900">Create Return to Vendor</h2>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Vendor *
            </label>
            <select
              required
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
            >
              <option value="">-- Select Vendor --</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.vendorName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Reference Invoice No
            </label>
            <input
              type="text"
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
              placeholder="Optional wholesaler invoice #"
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Return Reason
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            />
          </div>
        </div>

        {/* Item picker */}
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="flex-1 min-w-[240px]">
            <label className="block font-semibold text-slate-600 mb-1">
              Select Stock Batch to Return
            </label>
            <select
              value={selectedInvId}
              onChange={(e) => setSelectedInvId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
            >
              <option value="">-- Choose Medicine Batch --</option>
              {inStockItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} | Batch: {i.batchNumber || "N/A"} | Avail: {i.stock} units
                </option>
              ))}
            </select>
          </div>
          <div className="w-28">
            <label className="block font-semibold text-slate-600 mb-1">
              Return Units
            </label>
            <input
              type="number"
              min={1}
              value={selectedQty}
              onChange={(e) => setSelectedQty(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 tabular-nums"
            />
          </div>
          <button
            type="button"
            onClick={handleAddLine}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Item
          </button>
        </div>

        {draftItems.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Medicine & Batch</th>
                  <th className="px-3 py-2">Return Units</th>
                  <th className="px-3 py-2">Est. Credit Value</th>
                  <th className="px-3 py-2 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {draftItems.map((d) => {
                  const inv = inStockItems.find((i) => i.id === d.inventoryId);
                  const ups = Math.max(1, Number(inv?.unitsPerStrip) || 1);
                  const unitCost = (Number(inv?.buyingPrice) || 0) / ups;
                  return (
                    <tr key={d.inventoryId}>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {inv?.name} ({inv?.batchNumber || "—"})
                      </td>
                      <td className="px-3 py-2 tabular-nums">{d.qty} units</td>
                      <td className="px-3 py-2 tabular-nums">
                        {formatInr(d.qty * unitCost)}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftItems((prev) =>
                              prev.filter((x) => x.inventoryId !== d.inventoryId)
                            )
                          }
                          className="p-1 text-rose-600 hover:bg-rose-50 rounded"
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

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || draftItems.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RotateCcw className="h-4 w-4" />
            )}
            Post Return to Vendor
          </button>
        </div>
      </form>

      {/* RTV History */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">Return History</h3>
        </div>
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-500">
            Loading return history...
          </div>
        ) : returns.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            No vendor returns recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Return No</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">Items Returned</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3 text-right">Return Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {returns.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                      {r.returnNo}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {formatShortDate(r.returnDate || r.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-800">
                      {r.vendorName}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {r.items
                        .map((it) => `${it.medicineName} (x${it.qty})`)
                        .join(", ")}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{r.reason}</td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums">
                      {formatInr(r.totalReturnAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
