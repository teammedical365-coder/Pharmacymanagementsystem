"use client";

import { useEffect, useState, type DragEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { openSignedPurchaseInvoicePdf } from "@/lib/invoice-pdf";
import { formatInr } from "@/lib/hostname-resolver";
import type {
  PurchaseInvoiceRecord,
  PurchaseInvoiceReviewRow,
  VendorRecord,
} from "./pharmacy-types";

interface SmartInvoiceImportPanelProps {
  vendors: VendorRecord[];
  onImportComplete: () => void;
  onClose?: () => void;
}

interface UploadApiResponse {
  ok?: boolean;
  code?: string;
  message?: string;
  error?: string;
  invoice?: PurchaseInvoiceRecord;
  medicines?: PurchaseInvoiceReviewRow[];
  matchedVendor?: {
    _id: string;
    vendorName: string;
    gstin: string;
    dlNumber: string;
    learnedMappingsCount: number;
  } | null;
  extractionMeta?: {
    method?: string;
    pageCount?: number;
    ocrUsed?: boolean;
    overallConfidence?: number;
    mathMismatch?: boolean;
    warnings?: string[];
  };
  existingInvoice?: {
    id: string;
    invoiceNumber: string;
    vendorName: string;
    status: string;
  };
  cloudStorageConfigured?: boolean;
}

interface CloudStorageStatus {
  status: "uploaded" | "already_uploaded" | "skipped_unconfigured" | "failed";
  uploaded: boolean;
  statusCode?: number;
  message?: string;
  fileId?: string;
  filePath?: string;
  fileName?: string;
  sizeBytes?: number;
}

interface BulkImportResponse {
  ok?: boolean;
  message?: string;
  error?: string;
  summary?: {
    importedCount: number;
    skippedCount: number;
    failedCount: number;
    importedItems: Array<{
      rowNumber: number;
      medicineName: string;
      batch: string;
      stockAdded: number;
      unit: string;
      amount: number;
    }>;
    skippedRows: Array<{
      rowNumber: number;
      medicineName: string;
      reason: string;
    }>;
    failedRows: Array<{
      rowNumber: number;
      medicineName: string;
      errors: string[];
    }>;
  };
  invoice?: PurchaseInvoiceRecord;
  cloudStorage?: CloudStorageStatus;
}

type Stage = "upload" | "processing" | "review" | "summary";

export function SmartInvoiceImportPanel({
  vendors,
  onImportComplete,
  onClose,
}: SmartInvoiceImportPanelProps) {
  const [stage, setStage] = useState<Stage>("upload");
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [useOcr, setUseOcr] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicateInfo, setDuplicateInfo] =
    useState<UploadApiResponse["existingInvoice"] | null>(null);

  // Review state
  const [invoiceDoc, setInvoiceDoc] = useState<PurchaseInvoiceRecord | null>(
    null
  );
  const [vendorId, setVendorId] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [vendorGST, setVendorGST] = useState("");
  const [vendorDL, setVendorDL] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("");
  const [remarks, setRemarks] = useState("");
  const [rows, setRows] = useState<PurchaseInvoiceReviewRow[]>([]);
  const [extractionMeta, setExtractionMeta] =
    useState<UploadApiResponse["extractionMeta"] | null>(null);

  // Inline PDF preview
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [showPdfModal, setShowPdfModal] = useState(false);

  // Bulk import submission & result
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] =
    useState<BulkImportResponse["summary"] | null>(null);
  const [cloudStorageInfo, setCloudStorageInfo] =
    useState<CloudStorageStatus | null>(null);
  const [cloudStorageConfigured, setCloudStorageConfigured] = useState<
    boolean | null
  >(null);
  const [openingSignedPdf, setOpeningSignedPdf] = useState(false);
  const [pdfActionError, setPdfActionError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (pdfPreviewUrl) URL.revokeObjectURL(pdfPreviewUrl);
    };
  }, [pdfPreviewUrl]);

  function handleFilePicked(file: File | null) {
    if (!file) return;
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
      setErrorMsg("Only PDF files are accepted.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg("PDF exceeds maximum 10MB file size limit.");
      return;
    }
    setErrorMsg(null);
    setDuplicateInfo(null);
    setPdfActionError(null);
    setCloudStorageInfo(null);
    setSelectedFile(file);
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0] ?? null;
    handleFilePicked(f);
  }

  async function runUpload(allowRevised = false) {
    if (!selectedFile) return;
    setUploading(true);
    setErrorMsg(null);
    setDuplicateInfo(null);
    setStage("processing");

    const formData = new FormData();
    formData.append("invoicePdf", selectedFile);
    formData.append("useOcr", String(useOcr));
    if (allowRevised) formData.append("allowRevised", "true");

    try {
      const res = await apiFetch<UploadApiResponse>(
        "/api/v1/pharmacy/purchase-invoice/upload",
        {
          method: "POST",
          body: formData,
          timeoutMs: 60000,
        }
      );

      if (res.status === 409 && res.data?.code === "DUPLICATE_INVOICE") {
        setDuplicateInfo(res.data.existingInvoice ?? null);
        setErrorMsg(res.data.message ?? "Duplicate invoice detected.");
        setStage("upload");
        setUploading(false);
        return;
      }

      if (!res.ok || !res.data?.ok || !res.data.invoice) {
        const fallback =
          res.status === 403
            ? "Access denied (403): You do not have permission to upload purchase invoices."
            : "Failed to extract PDF invoice.";
        setErrorMsg(res.data?.message || res.data?.error || fallback);
        setStage("upload");
        setUploading(false);
        return;
      }

      setCloudStorageConfigured(
        typeof res.data.cloudStorageConfigured === "boolean"
          ? res.data.cloudStorageConfigured
          : null
      );
      const inv = res.data.invoice;
      setInvoiceDoc(inv);
      setVendorId(inv.vendorId || res.data.matchedVendor?._id || "");
      setVendorName(inv.vendorName || "");
      setVendorGST(inv.vendorGST || "");
      setVendorDL(inv.vendorDL || "");
      setInvoiceNumber(inv.invoiceNumber || "");
      setInvoiceDate(
        inv.invoiceDate ? String(inv.invoiceDate).slice(0, 10) : ""
      );
      setRows(
        (res.data.medicines || []).map((m, idx) => ({
          ...m,
          genericName: m.genericName || m.salt || "",
          scheduleCategory: m.scheduleCategory || "General",
          ptr: m.ptr ?? m.purchaseRate ?? null,
          ptc: m.ptc ?? m.mrp ?? null,
          rowNumber: m.rowNumber || idx + 1,
          included: m.importAction !== "skip",
        }))
      );
      setExtractionMeta(res.data.extractionMeta ?? null);
      setStage("review");
    } catch {
      setErrorMsg("Network error while extracting invoice PDF.");
      setStage("upload");
    } finally {
      setUploading(false);
    }
  }

  async function handleOpenPdfPreview() {
    if (!invoiceDoc) return;
    if (pdfPreviewUrl) {
      setShowPdfModal(true);
      return;
    }
    setLoadingPdf(true);
    try {
      const response = await fetch(
        `/api/v1/pharmacy/purchase-invoice/${invoiceDoc.id}/file`,
        { credentials: "include" }
      );
      if (!response.ok) {
        setErrorMsg(
          response.status === 403
            ? "Access denied (403): You do not have permission to preview this invoice PDF."
            : "Could not load uploaded PDF preview."
        );
        setLoadingPdf(false);
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      setPdfPreviewUrl(url);
      setShowPdfModal(true);
    } catch {
      setErrorMsg("Error loading PDF preview.");
    } finally {
      setLoadingPdf(false);
    }
  }

  function updateRow(
    index: number,
    patch: Partial<PurchaseInvoiceReviewRow>
  ) {
    setRows((prev) =>
      prev.map((r, i) => (i === index ? { ...r, ...patch } : r))
    );
  }

  function addEmptyRow() {
    setRows((prev) => [
      ...prev,
      {
        rowNumber: prev.length + 1,
        medicineName: "",
        rawMedicineName: "",
        salt: "",
        genericName: "",
        category: "General",
        scheduleCategory: "General",
        manufacturer: "",
        packSize: "",
        unit: "Tablets",
        unitsPerStrip: 10,
        hsnCode: "",
        batch: "",
        expiry: "",
        expiryRaw: "",
        mfgDate: "",
        purchaseQty: 1,
        freeQty: 0,
        purchaseRate: 0,
        ptr: 0,
        ptc: 0,
        mrp: 0,
        discount: 0,
        discountType: "Percentage",
        gst: 12,
        cgst: 6,
        sgst: 6,
        amount: 0,
        matchedInventoryId: null,
        importAction: "create_new",
        included: true,
      },
    ]);
  }

  async function handleBulkImport() {
    if (!invoiceDoc) return;
    setImporting(true);
    setErrorMsg(null);

    try {
      const payloadRows = rows.map((r) => ({
        ...r,
        importAction: r.included ? r.importAction : "skip",
      }));

      const res = await apiFetch<BulkImportResponse>(
        `/api/v1/pharmacy/purchase-invoice/${invoiceDoc.id}/bulk-import`,
        {
          method: "POST",
          body: JSON.stringify({
            vendorId: vendorId || undefined,
            vendorName: vendorName.trim(),
            vendorGST: vendorGST.trim(),
            vendorDL: vendorDL.trim(),
            invoiceNumber: invoiceNumber.trim(),
            invoiceDate: invoiceDate || undefined,
            remarks: remarks.trim(),
            rows: payloadRows,
          }),
          timeoutMs: 45000,
        }
      );

      if (!res.ok || !res.data?.ok || !res.data.summary) {
        const fallback =
          res.status === 403
            ? "Access denied (403): You do not have permission to commit this purchase invoice."
            : "Bulk import failed. Verify required fields.";
        setErrorMsg(res.data?.message ?? res.data?.error ?? fallback);
        setImporting(false);
        return;
      }

      setImportSummary(res.data.summary);
      setCloudStorageInfo(res.data.cloudStorage ?? null);
      setPdfActionError(null);
      if (res.data.invoice) setInvoiceDoc(res.data.invoice);
      setStage("summary");
      onImportComplete();
    } catch {
      setErrorMsg("Network error during bulk import.");
    } finally {
      setImporting(false);
    }
  }

  function resetPanel() {
    if (pdfPreviewUrl) {
      URL.revokeObjectURL(pdfPreviewUrl);
      setPdfPreviewUrl(null);
    }
    setStage("upload");
    setSelectedFile(null);
    setInvoiceDoc(null);
    setRows([]);
    setErrorMsg(null);
    setDuplicateInfo(null);
    setImportSummary(null);
    setCloudStorageInfo(null);
    setCloudStorageConfigured(null);
    setPdfActionError(null);
  }

  async function handleViewAttachedPdf() {
    if (!invoiceDoc) return;
    setPdfActionError(null);
    setOpeningSignedPdf(true);
    try {
      const result = await openSignedPurchaseInvoicePdf(invoiceDoc.id);
      if (!result.ok) {
        setPdfActionError(result.error);
      }
    } finally {
      setOpeningSignedPdf(false);
    }
  }

  const includedCount = rows.filter((r) => r.included).length;

  return (
    <div className="sii-container">
      {/* Header + Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-sky-900">
            <FileSpreadsheet className="h-5 w-5 text-sky-600" />
            Smart Vendor Invoice PDF Import
          </h3>
          <p className="text-xs text-sky-700 mt-0.5">
            Upload wholesaler GST invoice PDFs to auto-extract batches, GST slabs, PTR & MRP directly into stock.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex gap-1.5 flex-wrap">
            {(
              [
                { id: "upload", label: "1. Upload PDF" },
                { id: "processing", label: "2. Extract" },
                { id: "review", label: "3. Review & Edit" },
                { id: "summary", label: "4. Imported" },
              ] as const
            ).map((step, idx) => {
              const stageIdx = ["upload", "processing", "review", "summary"].indexOf(stage);
              const isDone = idx < stageIdx;
              const isActive = step.id === stage;
              return (
                <span
                  key={step.id}
                  className={`sii-step-pill ${isActive ? "active" : isDone ? "done" : ""}`}
                >
                  {step.label}
                </span>
              );
            })}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-sky-200 bg-white p-1.5 text-slate-500 hover:text-slate-800"
              title="Close import panel"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 space-y-2">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
          {duplicateInfo && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
              <span>
                Existing record: <strong>{duplicateInfo.invoiceNumber || "N/A"}</strong> · Status:{" "}
                <strong>{duplicateInfo.status}</strong>
              </span>
              <button
                type="button"
                onClick={() => void runUpload(true)}
                className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Import Anyway as Revised Invoice
              </button>
            </div>
          )}
        </div>
      )}

      {/* Stage 1: Upload */}
      {stage === "upload" && (
        <div className="space-y-3">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={`sii-dropzone ${dragOver ? "drag-over" : ""}`}
          >
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => handleFilePicked(e.target.files?.[0] ?? null)}
            />
            <UploadCloud className="h-8 w-8 text-sky-600 mb-2" />
            {selectedFile ? (
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900">
                  {selectedFile.name}
                </p>
                <p className="text-xs text-slate-500">
                  {(selectedFile.size / 1024).toFixed(1)} KB · Ready to extract
                </p>
              </div>
            ) : (
              <div>
                <p className="text-sm font-semibold text-slate-800">
                  Drag & drop vendor PDF invoice here, or{" "}
                  <span className="text-sky-600 underline">browse file</span>
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Supports Indian GST pharmacy wholesaler PDFs up to 10MB
                </p>
              </div>
            )}
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={useOcr}
                onChange={(e) => setUseOcr(e.target.checked)}
                className="rounded border-slate-300"
              />
              Enable optional OCR fallback if PDF is scanned (uses GEMINI_API_KEY when configured)
            </label>

            <button
              type="button"
              disabled={!selectedFile || uploading}
              onClick={() => void runUpload(false)}
              className="btn-pharma-sky"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              Extract &amp; Review Invoice
            </button>
          </div>
        </div>
      )}

      {/* Stage 2: Processing */}
      {stage === "processing" && (
        <div className="sii-processing-card py-12">
          <Loader2 className="h-8 w-8 animate-spin text-sky-600 mb-1" />
          <p className="text-sm font-bold text-slate-900">
            Parsing invoice table coordinates and GST slabs...
          </p>
          <p className="text-xs text-slate-500">
            Matching vendor format and validating batch, expiry &amp; rate columns
          </p>
        </div>
      )}

      {/* Stage 3: Review & Edit */}
      {stage === "review" && invoiceDoc && (
        <div className="space-y-4">
          {/* Warnings */}
          {extractionMeta?.warnings && extractionMeta.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>Extraction Notices (Review Carefully)</span>
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {extractionMeta.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {cloudStorageConfigured === false && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                ImageKit cloud storage is not configured on the backend; PDF preview stays on local storage when committed.
              </span>
            </div>
          )}

          {/* Invoice Metadata Card */}
          <div className="sii-meta-panel">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="sii-badge sii-badge-info">
                  Confidence: {extractionMeta?.overallConfidence ?? 0}%
                </span>
                <span className="text-slate-500 font-medium">
                  Method: {extractionMeta?.method || "native_coordinates"} ·{" "}
                  {extractionMeta?.pageCount || 1} page(s)
                </span>
              </div>

              <button
                type="button"
                disabled={loadingPdf}
                onClick={() => void handleOpenPdfPreview()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                {loadingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
                Preview Uploaded PDF
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 text-xs">
              <div className="lg:col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">
                  Link Existing Vendor
                </label>
                <select
                  value={vendorId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setVendorId(id);
                    const found = vendors.find((v) => v.id === id);
                    if (found) {
                      setVendorName(found.vendorName);
                      if (found.gstin) setVendorGST(found.gstin);
                      if (found.dlNumber) setVendorDL(found.dlNumber);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">-- Use Extracted / Custom Vendor --</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.vendorName} {v.gstin ? `(${v.gstin})` : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Vendor Name
                </label>
                <input
                  type="text"
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Vendor GSTIN
                </label>
                <input
                  type="text"
                  value={vendorGST}
                  onChange={(e) => setVendorGST(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs uppercase"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Invoice No
                </label>
                <input
                  type="text"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Invoice Date
                </label>
                <input
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Review Items Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
              <span className="text-xs font-semibold text-slate-800">
                Extracted Line Items ({includedCount} of {rows.length} selected for import)
              </span>
              <button
                type="button"
                onClick={addEmptyRow}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Manual Row
              </button>
            </div>

            <div className="overflow-x-auto max-h-[420px]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="px-2.5 py-2">Import</th>
                    <th className="px-2.5 py-2 min-w-[220px]">
                      Medicine / Generic / Mfr
                    </th>
                    <th className="px-2.5 py-2">Schedule / HSN</th>
                    <th className="px-2.5 py-2 min-w-[110px]">Batch</th>
                    <th className="px-2.5 py-2">Expiry</th>
                    <th className="px-2.5 py-2">Unit / Pack</th>
                    <th className="px-2.5 py-2">Qty</th>
                    <th className="px-2.5 py-2">Free</th>
                    <th className="px-2.5 py-2">Rate / PTR (₹)</th>
                    <th className="px-2.5 py-2">MRP / PTC (₹)</th>
                    <th className="px-2.5 py-2">GST %</th>
                    <th className="px-2.5 py-2">Notes / Link</th>
                    <th className="px-2.5 py-2 text-right">Del</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row, idx) => (
                    <tr
                      key={idx}
                      className={row.included ? "bg-white" : "bg-slate-50 opacity-55"}
                    >
                      <td className="px-2.5 py-2">
                        <input
                          type="checkbox"
                          checked={row.included}
                          onChange={(e) =>
                            updateRow(idx, {
                              included: e.target.checked,
                              importAction: e.target.checked
                                ? row.matchedInventoryId
                                  ? "link_existing"
                                  : "create_new"
                                : "skip",
                            })
                          }
                        />
                      </td>
                      <td className="px-2.5 py-2 space-y-1">
                        <input
                          type="text"
                          value={row.medicineName}
                          onChange={(e) =>
                            updateRow(idx, { medicineName: e.target.value })
                          }
                          placeholder="Medicine brand name"
                          className="w-full rounded border border-slate-200 px-2 py-1 text-xs font-medium"
                        />
                        <div className="grid grid-cols-2 gap-1">
                          <input
                            type="text"
                            value={row.genericName ?? row.salt ?? ""}
                            onChange={(e) =>
                              updateRow(idx, {
                                genericName: e.target.value,
                                salt: e.target.value,
                              })
                            }
                            placeholder="Generic / Salt"
                            className="w-full rounded border border-slate-200 px-1.5 py-0.5 text-[11px]"
                          />
                          <input
                            type="text"
                            value={row.manufacturer ?? ""}
                            onChange={(e) =>
                              updateRow(idx, { manufacturer: e.target.value })
                            }
                            placeholder="Manufacturer"
                            className="w-full rounded border border-slate-200 px-1.5 py-0.5 text-[11px]"
                          />
                        </div>
                        {row.warnings && row.warnings.length > 0 && (
                          <p className="text-[10.5px] text-amber-700">
                            {row.warnings[0]}
                          </p>
                        )}
                      </td>
                      <td className="px-2.5 py-2 space-y-1">
                        <select
                          value={row.scheduleCategory || "General"}
                          onChange={(e) =>
                            updateRow(idx, { scheduleCategory: e.target.value })
                          }
                          className="w-24 rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px]"
                        >
                          <option value="General">General</option>
                          <option value="OTC">OTC</option>
                          <option value="Schedule H">Schedule H</option>
                          <option value="Schedule H1">Schedule H1</option>
                          <option value="Schedule X">Schedule X</option>
                        </select>
                        <input
                          type="text"
                          value={row.hsnCode || ""}
                          onChange={(e) =>
                            updateRow(idx, { hsnCode: e.target.value })
                          }
                          placeholder="HSN Code"
                          className="w-24 rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[11px]"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <input
                          type="text"
                          value={row.batch}
                          onChange={(e) =>
                            updateRow(idx, { batch: e.target.value })
                          }
                          className="w-24 rounded border border-slate-200 px-2 py-1 text-xs font-mono"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <input
                          type="date"
                          value={row.expiry ? row.expiry.slice(0, 10) : ""}
                          onChange={(e) =>
                            updateRow(idx, { expiry: e.target.value })
                          }
                          className="rounded border border-slate-200 px-1.5 py-1 text-xs"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <div className="flex items-center gap-1">
                          <select
                            value={row.unit}
                            onChange={(e) =>
                              updateRow(idx, { unit: e.target.value })
                            }
                            className="rounded border border-slate-200 px-1.5 py-1 text-xs bg-white"
                          >
                            <option value="Tablets">Tabs</option>
                            <option value="Capsules">Caps</option>
                            <option value="Strip">Strip</option>
                            <option value="Syrup">Syrup</option>
                            <option value="Injection">Inj</option>
                            <option value="Ointment">Oint</option>
                            <option value="Powder">Powder</option>
                            <option value="Sachets">Sachets</option>
                            <option value="Number">Unit</option>
                          </select>
                          <input
                            type="number"
                            min={1}
                            value={row.unitsPerStrip || 1}
                            onChange={(e) =>
                              updateRow(idx, {
                                unitsPerStrip: Number(e.target.value) || 1,
                              })
                            }
                            title="Units per Strip/Pack"
                            className="w-12 rounded border border-slate-200 px-1.5 py-1 text-xs text-center tabular-nums"
                          />
                        </div>
                      </td>
                      <td className="px-2.5 py-2">
                        <input
                          type="number"
                          min={0}
                          value={row.purchaseQty ?? ""}
                          onChange={(e) =>
                            updateRow(idx, {
                              purchaseQty:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            })
                          }
                          className="w-16 rounded border border-slate-200 px-2 py-1 text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <input
                          type="number"
                          min={0}
                          value={row.freeQty ?? 0}
                          onChange={(e) =>
                            updateRow(idx, {
                              freeQty: Number(e.target.value) || 0,
                            })
                          }
                          className="w-14 rounded border border-slate-200 px-2 py-1 text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2.5 py-2 space-y-1">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={row.purchaseRate ?? ""}
                          onChange={(e) => {
                            const val =
                              e.target.value === ""
                                ? null
                                : Number(e.target.value);
                            updateRow(idx, {
                              purchaseRate: val,
                              ptr: val,
                            });
                          }}
                          title="Purchase Rate"
                          className="w-20 rounded border border-slate-200 px-2 py-1 text-xs tabular-nums"
                        />
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={row.ptr ?? ""}
                          onChange={(e) =>
                            updateRow(idx, {
                              ptr:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            })
                          }
                          placeholder="PTR ₹"
                          title="PTR (Price to Retailer)"
                          className="w-20 rounded border border-slate-200 px-2 py-0.5 text-[11px] tabular-nums"
                        />
                      </td>
                      <td className="px-2.5 py-2 space-y-1">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={row.mrp ?? ""}
                          onChange={(e) => {
                            const val =
                              e.target.value === ""
                                ? null
                                : Number(e.target.value);
                            updateRow(idx, {
                              mrp: val,
                              ptc: val,
                            });
                          }}
                          title="MRP"
                          className="w-20 rounded border border-slate-200 px-2 py-1 text-xs tabular-nums"
                        />
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={row.ptc ?? ""}
                          onChange={(e) =>
                            updateRow(idx, {
                              ptc:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            })
                          }
                          placeholder="PTC ₹"
                          title="PTC (Price to Consumer)"
                          className="w-20 rounded border border-slate-200 px-2 py-0.5 text-[11px] tabular-nums"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        <input
                          type="number"
                          min={0}
                          max={28}
                          step="any"
                          value={row.gst ?? 0}
                          onChange={(e) =>
                            updateRow(idx, {
                              gst: Number(e.target.value) || 0,
                            })
                          }
                          className="w-14 rounded border border-slate-200 px-2 py-1 text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2.5 py-2">
                        {row.suggestedMatches &&
                        row.suggestedMatches.length > 0 ? (
                          <select
                            value={
                              row.importAction === "link_existing"
                                ? row.matchedInventoryId || ""
                                : "__NEW__"
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "__NEW__") {
                                updateRow(idx, {
                                  importAction: "create_new",
                                  matchedInventoryId: null,
                                });
                              } else {
                                updateRow(idx, {
                                  importAction: "link_existing",
                                  matchedInventoryId: val,
                                });
                              }
                            }}
                            className="max-w-[140px] rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px]"
                          >
                            <option value="__NEW__">Create New Batch</option>
                            {row.suggestedMatches.map((m) => (
                              <option key={m.inventoryId} value={m.inventoryId}>
                                Link: {m.name} ({m.batchNumber || "NoBatch"})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            New batch
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setRows((prev) =>
                              prev.filter((_, rIdx) => rIdx !== idx)
                            )
                          }
                          className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Actions Footer */}
          <div className="space-y-2">
            {importing && (
              <div className="flex items-center justify-end gap-2 text-xs font-medium text-teal-700">
                <CloudUpload className="h-4 w-4 animate-pulse" />
                <span>
                  Committing inventory stock and archiving invoice PDF securely to cloud storage...
                </span>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                placeholder="Optional remarks for purchase invoice..."
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="flex-1 min-w-[220px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetPanel}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Start Over
                </button>
                <button
                  type="button"
                  disabled={importing || includedCount === 0}
                  onClick={() => void handleBulkImport()}
                  className="btn-pharma-primary"
                >
                  {importing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  {importing
                    ? "Saving Stock & PDF..."
                    : `Bulk Import ${includedCount} Item(s) to Stock`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Stage 4: Summary */}
      {stage === "summary" && importSummary && (
        <div className="rounded-xl border border-emerald-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Invoice Bulk Import Complete
                </h4>
                <p className="text-xs text-slate-600">
                  Summary of imported, skipped, and validation-flagged rows
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={resetPanel}
              className="btn-pharma-sky"
            >
              Upload Another PDF Invoice
            </button>
          </div>

          {/* Cloud PDF Attachment Badge / Status */}
          {cloudStorageInfo?.status === "failed" && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                <p className="font-semibold">
                  Stock imported, but PDF upload to cloud storage failed
                  {cloudStorageInfo.statusCode ? ` (HTTP ${cloudStorageInfo.statusCode})` : ""}
                </p>
                <p className="mt-0.5 text-rose-700">
                  {cloudStorageInfo.message ||
                    "Could not store invoice PDF on ImageKit. Local copy was preserved where available."}
                </p>
              </div>
            </div>
          )}

          {cloudStorageInfo?.status === "skipped_unconfigured" && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <p className="font-semibold">Cloud PDF Upload Skipped</p>
                <p className="mt-0.5">
                  {cloudStorageInfo.message ||
                    "ImageKit credentials are not configured; inventory was committed cleanly using local storage."}
                </p>
              </div>
            </div>
          )}

          {(invoiceDoc?.pdfFilePath ||
            invoiceDoc?.pdfFileId ||
            cloudStorageInfo?.uploaded) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/75 px-4 py-3 text-xs">
              <div className="flex items-center gap-2 min-w-0 text-teal-900">
                <ShieldCheck className="h-4 w-4 shrink-0 text-teal-600" />
                <div className="min-w-0">
                  <span className="inline-flex items-center rounded-full bg-teal-100 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-teal-800 mr-2">
                    Private Cloud PDF Attached
                  </span>
                  <span className="font-medium truncate">
                    {invoiceDoc?.pdfFileName ||
                      cloudStorageInfo?.fileName ||
                      invoiceDoc?.uploadedPDF?.originalName ||
                      "invoice.pdf"}
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={openingSignedPdf}
                onClick={() => void handleViewAttachedPdf()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60"
              >
                {openingSignedPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="h-3.5 w-3.5" />
                )}
                View Attached PDF
              </button>
            </div>
          )}

          {pdfActionError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{pdfActionError}</span>
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            <div className="sii-stat-box ok">
              <span className="text-[11px] font-bold uppercase">Imported</span>
              <strong className="text-xl font-extrabold tabular-nums">
                {importSummary.importedCount}
              </strong>
            </div>
            <div className="sii-stat-box skip">
              <span className="text-[11px] font-bold uppercase">Skipped</span>
              <strong className="text-xl font-extrabold tabular-nums">
                {importSummary.skippedCount}
              </strong>
            </div>
            <div className="sii-stat-box fail">
              <span className="text-[11px] font-bold uppercase">Failed</span>
              <strong className="text-xl font-extrabold tabular-nums">
                {importSummary.failedCount}
              </strong>
            </div>
          </div>

          {importSummary.failedRows.length > 0 && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-1">
              <p className="font-semibold">Failed Rows:</p>
              {importSummary.failedRows.map((fr, idx) => (
                <p key={idx}>
                  Row {fr.rowNumber} ({fr.medicineName}): {fr.errors.join(", ")}
                </p>
              ))}
            </div>
          )}

          {importSummary.importedItems.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Medicine</th>
                    <th className="px-3 py-2">Batch</th>
                    <th className="px-3 py-2">Stock Added (Units)</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {importSummary.importedItems.map((it, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 tabular-nums">{it.rowNumber}</td>
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {it.medicineName}
                      </td>
                      <td className="px-3 py-2 font-mono">{it.batch || "—"}</td>
                      <td className="px-3 py-2 font-semibold text-emerald-700 tabular-nums">
                        +{it.stockAdded} ({it.unit})
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatInr(it.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Inline PDF Viewer Modal */}
      {showPdfModal && pdfPreviewUrl && (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h4 className="text-sm font-bold text-slate-900">
                Original Invoice PDF — {invoiceDoc?.uploadedPDF?.originalName}
              </h4>
              <button
                type="button"
                onClick={() => setShowPdfModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <iframe
              src={pdfPreviewUrl}
              title="Uploaded Purchase Invoice PDF"
              className="h-full w-full flex-1 border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
}
