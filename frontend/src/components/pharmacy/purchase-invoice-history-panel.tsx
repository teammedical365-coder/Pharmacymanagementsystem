"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { openSignedPurchaseInvoicePdf } from "@/lib/invoice-pdf";
import { formatInr, formatShortDate } from "@/lib/hostname-resolver";
import type {
  PurchaseInvoiceRecord,
  PurchaseInvoiceReviewRow,
} from "./pharmacy-types";

export function PurchaseInvoiceHistoryPanel() {
  const [invoices, setInvoices] = useState<PurchaseInvoiceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [detailInvoice, setDetailInvoice] =
    useState<PurchaseInvoiceRecord | null>(null);
  const [detailLines, setDetailLines] = useState<PurchaseInvoiceReviewRow[]>(
    []
  );
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [pdfTitle, setPdfTitle] = useState("");
  const [openingPdfId, setOpeningPdfId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    };
  }, [pdfBlobUrl]);

  async function loadInvoices() {
    setLoading(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        invoices?: PurchaseInvoiceRecord[];
      }>("/api/v1/pharmacy/purchase-invoices");
      if (res.ok && res.data?.ok) {
        setInvoices(res.data.invoices ?? []);
      }
    } catch {
      setErrorMsg("Unable to fetch purchase invoices.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{
          ok?: boolean;
          invoices?: PurchaseInvoiceRecord[];
        }>("/api/v1/pharmacy/purchase-invoices");
        if (active && res.ok && res.data?.ok) {
          setInvoices(res.data.invoices ?? []);
        }
      } catch {
        if (active) setErrorMsg("Unable to fetch purchase invoices.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function openInvoiceDetail(inv: PurchaseInvoiceRecord) {
    setDetailInvoice(inv);
    setLoadingDetail(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        medicines?: PurchaseInvoiceReviewRow[];
      }>(`/api/v1/pharmacy/purchase-invoices/${inv.id}`);
      if (res.ok && res.data?.ok) {
        setDetailLines(res.data.medicines ?? []);
      }
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handlePreviewPdf(inv: PurchaseInvoiceRecord) {
    setErrorMsg(null);
    if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    try {
      const res = await fetch(`/api/v1/pharmacy/purchase-invoice/${inv.id}/file`, {
        credentials: "include",
      });
      if (!res.ok) {
        setErrorMsg(
          res.status === 403
            ? "Access denied (403): You do not have permission to preview this invoice PDF."
            : "PDF preview unavailable."
        );
        return;
      }
      const blob = await res.blob();
      setPdfBlobUrl(URL.createObjectURL(blob));
      setPdfTitle(inv.uploadedPDF?.originalName || inv.invoiceNumber || "Invoice.pdf");
    } catch {
      setErrorMsg("Network error loading PDF preview.");
    }
  }

  async function handleViewSignedPdf(inv: PurchaseInvoiceRecord) {
    setErrorMsg(null);
    setOpeningPdfId(inv.id);
    try {
      const result = await openSignedPurchaseInvoicePdf(inv.id);
      if (!result.ok) {
        setErrorMsg(result.error);
      }
    } finally {
      setOpeningPdfId(null);
    }
  }

  async function handleDeletePending(inv: PurchaseInvoiceRecord) {
    setErrorMsg(null);
    const res = await apiFetch<{ ok?: boolean; error?: string }>(
      `/api/v1/pharmacy/purchase-invoices/${inv.id}`,
      { method: "DELETE" }
    );
    if (!res.ok || !res.data?.ok) {
      setErrorMsg(res.data?.error ?? "Unable to delete invoice.");
      return;
    }
    await loadInvoices();
  }

  const filtered = invoices.filter((inv) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (inv.invoiceNumber || "").toLowerCase().includes(q) ||
      (inv.vendorName || "").toLowerCase().includes(q) ||
      (inv.vendorGST || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="pharmacy-management-container space-y-5">
      <div className="pharmacy-header">
        <div>
          <h1>Purchase Invoice History</h1>
          <p className="text-xs text-slate-500 mt-1">
            Review imported wholesaler GST invoices, line breakdowns, and original PDFs.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by invoice no, vendor, or GSTIN..."
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900"
          />
        </div>
        <span className="text-xs font-medium text-slate-500 tabular-nums">
          {filtered.length} invoice(s)
        </span>
      </div>

      <section className="pharma-table-card">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading purchase invoices...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <FileText className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              No purchase invoices uploaded yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Upload vendor invoice PDFs from Inventory &rarr; Smart PDF Import.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Invoice No & Date</th>
                  <th className="px-4 py-3">Vendor & GSTIN</th>
                  <th className="px-4 py-3">Items Imported</th>
                  <th className="px-4 py-3">Taxable / GST</th>
                  <th className="px-4 py-3 text-right">Grand Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-mono font-semibold text-slate-900">
                        {inv.invoiceNumber || "(No Inv No)"}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatShortDate(inv.invoiceDate || inv.uploadDate)}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-100 to-indigo-200 text-xs font-extrabold text-indigo-700">
                          {(inv.vendorName || "V")[0]?.toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 truncate">
                            {inv.vendorName || "Unknown Vendor"}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {inv.vendorGST || "—"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 min-w-[135px] tabular-nums">
                      <div className="flex justify-between text-[11px] font-bold">
                        <span className="text-emerald-700">
                          {inv.importedMedicines} Imported
                        </span>
                        <span className="text-slate-500">
                          {inv.totalMedicines} Total
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{
                            width: `${
                              inv.totalMedicines > 0
                                ? Math.min(
                                    100,
                                    (inv.importedMedicines /
                                      inv.totalMedicines) *
                                      100
                                  )
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-slate-600">
                      <p>Taxable: {formatInr(inv.taxableAmount)}</p>
                      <p className="text-[11px]">
                        GST: {formatInr((inv.cgst || 0) + (inv.sgst || 0) + (inv.igst || 0))}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums">
                      {formatInr(inv.grandTotal)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          inv.status === "Completed"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : inv.status === "Partially Imported"
                              ? "border-sky-200 bg-sky-50 text-sky-700"
                              : "border-amber-200 bg-amber-50 text-amber-800"
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openInvoiceDetail(inv)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          Items
                        </button>
                        {Boolean(inv.pdfFilePath || inv.pdfFileId) ? (
                          <button
                            type="button"
                            disabled={openingPdfId === inv.id}
                            onClick={() => void handleViewSignedPdf(inv)}
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 font-semibold text-teal-700 hover:bg-teal-100 disabled:opacity-60"
                            title="Open signed cloud invoice PDF"
                          >
                            {openingPdfId === inv.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ExternalLink className="h-3.5 w-3.5" />
                            )}
                            View PDF
                          </button>
                        ) : (
                          inv.uploadedPDF?.originalName && (
                            <button
                              type="button"
                              onClick={() => void handlePreviewPdf(inv)}
                              className="rounded-lg border border-sky-200 bg-sky-50 p-1.5 text-sky-700 hover:bg-sky-100"
                              title="Preview local draft PDF"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )
                        )}
                        {inv.status === "Pending" && (
                          <button
                            type="button"
                            onClick={() => void handleDeletePending(inv)}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                            title="Delete draft invoice"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Invoice Itemized Modal */}
      {detailInvoice && (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Invoice {detailInvoice.invoiceNumber || "(No No)"} —{" "}
                  {detailInvoice.vendorName}
                </h3>
                <p className="text-xs text-slate-500">
                  Grand Total: {formatInr(detailInvoice.grandTotal)} · Imported{" "}
                  {detailInvoice.importedMedicines}/{detailInvoice.totalMedicines} items
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailInvoice(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-5 text-xs">
              {loadingDetail ? (
                <div className="py-10 text-center text-slate-500">Loading items...</div>
              ) : (
                <table className="w-full text-left">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2">#</th>
                      <th className="py-2">Medicine</th>
                      <th className="py-2">Batch</th>
                      <th className="py-2">Qty + Free</th>
                      <th className="py-2">PTR / MRP</th>
                      <th className="py-2">GST</th>
                      <th className="py-2 text-right">Amount</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detailLines.map((line, i) => (
                      <tr key={i}>
                        <td className="py-2 tabular-nums">{line.rowNumber}</td>
                        <td className="py-2 font-medium text-slate-900">
                          {line.medicineName}
                        </td>
                        <td className="py-2 font-mono">{line.batch || "—"}</td>
                        <td className="py-2 tabular-nums">
                          {line.purchaseQty ?? 0} + {line.freeQty || 0}
                        </td>
                        <td className="py-2 tabular-nums">
                          {formatInr(line.purchaseRate)} / {formatInr(line.mrp)}
                        </td>
                        <td className="py-2 tabular-nums">{line.gst ?? 0}%</td>
                        <td className="py-2 text-right tabular-nums">
                          {formatInr(line.amount)}
                        </td>
                        <td className="py-2">{line.status || "Pending"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Inline PDF Modal */}
      {pdfBlobUrl && (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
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
