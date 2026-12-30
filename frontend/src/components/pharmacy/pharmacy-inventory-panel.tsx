"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Edit3,
  FileSpreadsheet,
  History,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatInr, formatShortDate } from "@/lib/hostname-resolver";
import { SmartInvoiceImportPanel } from "./smart-invoice-import-panel";
import { WeeklyFsdaExportBar } from "./weekly-fsda-export-bar";
import type {
  ConsumptionLogRecord,
  InventoryItem,
  VendorRecord,
} from "./pharmacy-types";

const SCHEDULE_CATEGORIES = [
  "General",
  "OTC",
  "Schedule H",
  "Schedule H1",
  "Schedule X",
] as const;

const CATEGORIES = [
  "General",
  "Tablets",
  "Capsules",
  "Syrup",
  "Injection",
  "Drops",
  "Inhaler",
  "Ointment / Topical",
  "Powder / ORS",
  "IV Fluids",
  "Surgical / Consumables",
];

const CONSUMPTION_REASONS = [
  "Staff Use",
  "Emergency / First Aid",
  "Sample / Promotional",
  "Damaged / Expired Write-off",
] as const;

function getExpiryStatus(expiryDate?: string | null): {
  kind: "expired" | "expiring" | "valid" | "none";
  label: string;
} {
  if (!expiryDate) return { kind: "none", label: "No Expiry" };
  const exp = new Date(expiryDate);
  if (Number.isNaN(exp.getTime())) return { kind: "none", label: "No Expiry" };
  const now = new Date();
  const diffDays = Math.ceil(
    (exp.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays <= 0) return { kind: "expired", label: "Expired" };
  if (diffDays <= 90) return { kind: "expiring", label: `${diffDays}d left` };
  return { kind: "valid", label: formatShortDate(exp) };
}

interface ManualFormState {
  name: string;
  salt: string;
  genericName: string;
  category: string;
  scheduleCategory: string;
  manufacturer: string;
  packSize: string;
  unit: string;
  unitsPerStrip: string;
  stock: string;
  purchaseQty: string;
  freeQty: string;
  buyingPrice: string;
  sellingPrice: string;
  ptr: string;
  ptc: string;
  cgstPercent: string;
  sgstPercent: string;
  hsnCode: string;
  batchNumber: string;
  expiryDate: string;
  vendorId: string;
  vendorName: string;
  rackLocation: string;
  minStockAlertLevel: string;
}

const EMPTY_FORM: ManualFormState = {
  name: "",
  salt: "",
  genericName: "",
  category: "Tablets",
  scheduleCategory: "General",
  manufacturer: "",
  packSize: "",
  unit: "Tablets",
  unitsPerStrip: "10",
  stock: "",
  purchaseQty: "",
  freeQty: "0",
  buyingPrice: "",
  sellingPrice: "",
  ptr: "",
  ptc: "",
  cgstPercent: "6",
  sgstPercent: "6",
  hsnCode: "",
  batchNumber: "",
  expiryDate: "",
  vendorId: "",
  vendorName: "",
  rackLocation: "",
  minStockAlertLevel: "50",
};

export function PharmacyInventoryPanel() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<
    "all" | "low" | "expiring" | "expired"
  >("all");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Panels & Modals
  const [showSmartImport, setShowSmartImport] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ManualFormState>(EMPTY_FORM);
  const [savingItem, setSavingItem] = useState(false);

  // Quick Add Vendor Modal
  const [showVendorModal, setShowVendorModal] = useState(false);
  const [quickVendorName, setQuickVendorName] = useState("");
  const [quickVendorPhone, setQuickVendorPhone] = useState("");
  const [quickVendorGst, setQuickVendorGst] = useState("");
  const [savingVendor, setSavingVendor] = useState(false);

  // Consumption Modal & History
  const [consumeModalOpen, setConsumeModalOpen] = useState(false);
  const [consumeItemId, setConsumeItemId] = useState("");
  const [consumeQty, setConsumeQty] = useState("1");
  const [consumeReason, setConsumeReason] = useState<
    (typeof CONSUMPTION_REASONS)[number]
  >("Staff Use");
  const [consumeGivenTo, setConsumeGivenTo] = useState("");
  const [savingConsume, setSavingConsume] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [logs, setLogs] = useState<ConsumptionLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const [invRes, venRes] = await Promise.all([
        apiFetch<{ ok?: boolean; items?: InventoryItem[] }>(
          "/api/v1/pharmacy/inventory"
        ),
        apiFetch<{ ok?: boolean; vendors?: VendorRecord[] }>(
          "/api/v1/pharmacy/vendors"
        ),
      ]);
      if (invRes.ok && invRes.data?.ok) {
        setItems(invRes.data.items ?? []);
      }
      if (venRes.ok && venRes.data?.ok) {
        setVendors(venRes.data.vendors ?? []);
      }
    } catch {
      setErrorMsg("Failed to load inventory data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [invRes, venRes] = await Promise.all([
          apiFetch<{ ok?: boolean; items?: InventoryItem[] }>(
            "/api/v1/pharmacy/inventory"
          ),
          apiFetch<{ ok?: boolean; vendors?: VendorRecord[] }>(
            "/api/v1/pharmacy/vendors"
          ),
        ]);
        if (!active) return;
        if (invRes.ok && invRes.data?.ok) {
          setItems(invRes.data.items ?? []);
        }
        if (venRes.ok && venRes.data?.ok) {
          setVendors(venRes.data.vendors ?? []);
        }
      } catch {
        if (active) setErrorMsg("Failed to load inventory data.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const counts = useMemo(() => {
    let expired = 0;
    let expiring = 0;
    let low = 0;
    for (const item of items) {
      const exp = getExpiryStatus(item.expiryDate);
      if (item.stock > 0 && exp.kind === "expired") expired += 1;
      else if (item.stock > 0 && exp.kind === "expiring") expiring += 1;
      if (item.status === "Low Stock" || item.status === "Out of Stock") {
        low += 1;
      }
    }
    return { expired, expiring, low };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const exp = getExpiryStatus(item.expiryDate);
      if (filterMode === "expired" && !(item.stock > 0 && exp.kind === "expired")) {
        return false;
      }
      if (filterMode === "expiring" && !(item.stock > 0 && exp.kind === "expiring")) {
        return false;
      }
      if (
        filterMode === "low" &&
        item.status !== "Low Stock" &&
        item.status !== "Out of Stock"
      ) {
        return false;
      }
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.salt || "").toLowerCase().includes(q) ||
        (item.batchNumber || "").toLowerCase().includes(q) ||
        (item.vendorName || "").toLowerCase().includes(q) ||
        (item.category || "").toLowerCase().includes(q)
      );
    });
  }, [items, search, filterMode]);

  function openAddManual() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowManualForm(true);
    setShowSmartImport(false);
  }

  function openEditManual(item: InventoryItem) {
    setEditingId(item.id);
    setForm({
      name: item.name,
      salt: item.salt || "",
      genericName: item.genericName || item.salt || "",
      category: item.category || "Tablets",
      scheduleCategory: item.scheduleCategory || "General",
      manufacturer: item.manufacturer || "",
      packSize: item.packSize || "",
      unit: item.unit || "Tablets",
      unitsPerStrip: String(item.unitsPerStrip || 1),
      stock: String(item.stock),
      purchaseQty: String(item.purchaseQty || 0),
      freeQty: String(item.freeQty || 0),
      buyingPrice: String(item.buyingPrice || 0),
      sellingPrice: String(item.sellingPrice || 0),
      ptr:
        item.ptr !== null && item.ptr !== undefined ? String(item.ptr) : "",
      ptc:
        item.ptc !== null && item.ptc !== undefined ? String(item.ptc) : "",
      cgstPercent: String(item.cgstPercent || 0),
      sgstPercent: String(item.sgstPercent || 0),
      hsnCode: item.hsnCode || "",
      batchNumber: item.batchNumber || "",
      expiryDate: item.expiryDate ? item.expiryDate.slice(0, 10) : "",
      vendorId: item.vendorId || "",
      vendorName: item.vendorName || "",
      rackLocation: item.rackLocation || "",
      minStockAlertLevel: String(item.minStockAlertLevel ?? 50),
    });
    setShowManualForm(true);
    setShowSmartImport(false);
  }

  async function handleSaveMedicine(e: FormEvent) {
    e.preventDefault();
    setSavingItem(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const payload = {
        name: form.name.trim(),
        salt: (form.salt || form.genericName).trim(),
        genericName: (form.genericName || form.salt).trim(),
        category: form.category.trim() || "General",
        scheduleCategory: form.scheduleCategory.trim() || "General",
        manufacturer: form.manufacturer.trim(),
        packSize: form.packSize.trim(),
        unit: form.unit,
        unitsPerStrip: Number(form.unitsPerStrip) || 1,
        stock: Number(form.stock) || 0,
        purchaseQty: Number(form.purchaseQty) || 0,
        freeQty: Number(form.freeQty) || 0,
        buyingPrice: Number(form.buyingPrice) || 0,
        sellingPrice: Number(form.sellingPrice) || 0,
        ptr: form.ptr !== "" ? Number(form.ptr) : null,
        ptc: form.ptc !== "" ? Number(form.ptc) : null,
        cgstPercent: Number(form.cgstPercent) || 0,
        sgstPercent: Number(form.sgstPercent) || 0,
        hsnCode: form.hsnCode.trim(),
        batchNumber: form.batchNumber.trim(),
        expiryDate: form.expiryDate || null,
        vendorId: form.vendorId || null,
        vendorName: form.vendorName.trim(),
        rackLocation: form.rackLocation.trim(),
        minStockAlertLevel: Number(form.minStockAlertLevel) || 50,
      };

      const path = editingId
        ? `/api/v1/pharmacy/inventory/${editingId}`
        : "/api/v1/pharmacy/inventory";
      const method = editingId ? "PUT" : "POST";

      const res = await apiFetch<{ ok?: boolean; error?: string }>(path, {
        method,
        body: JSON.stringify(payload),
      });

      if (!res.ok || !res.data?.ok) {
        setErrorMsg(res.data?.error ?? "Unable to save inventory item.");
        setSavingItem(false);
        return;
      }

      setSuccessMsg(
        editingId
          ? "Medicine batch updated."
          : "Medicine batch added to inventory."
      );
      setShowManualForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      await loadData();
    } catch {
      setErrorMsg("Network error saving medicine.");
    } finally {
      setSavingItem(false);
    }
  }

  async function handleDeleteItem(item: InventoryItem) {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        `/api/v1/pharmacy/inventory/${item.id}`,
        { method: "DELETE" }
      );
      if (!res.ok || !res.data?.ok) {
        setErrorMsg(res.data?.error ?? "Unable to remove item.");
        return;
      }
      setSuccessMsg(`Deleted ${item.name}.`);
      await loadData();
    } catch {
      setErrorMsg("Network error deleting item.");
    }
  }

  async function handleQuickVendorCreate(e: FormEvent) {
    e.preventDefault();
    setSavingVendor(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        vendor?: VendorRecord;
      }>("/api/v1/pharmacy/vendors", {
        method: "POST",
        body: JSON.stringify({
          vendorName: quickVendorName.trim(),
          phone: quickVendorPhone.trim(),
          gstin: quickVendorGst.trim().toUpperCase(),
        }),
      });
      if (res.ok && res.data?.ok && res.data.vendor) {
        setVendors((prev) => [res.data!.vendor!, ...prev]);
        setForm((prev) => ({
          ...prev,
          vendorId: res.data!.vendor!.id,
          vendorName: res.data!.vendor!.vendorName,
        }));
        setShowVendorModal(false);
        setQuickVendorName("");
        setQuickVendorPhone("");
        setQuickVendorGst("");
      } else {
        setErrorMsg(res.data?.error ?? "Unable to create vendor.");
      }
    } catch {
      setErrorMsg("Network error adding vendor.");
    } finally {
      setSavingVendor(false);
    }
  }

  async function handleConsumeSubmit(e: FormEvent) {
    e.preventDefault();
    setSavingConsume(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        "/api/v1/pharmacy/inventory/consume",
        {
          method: "POST",
          body: JSON.stringify({
            inventoryId: consumeItemId,
            quantity: Number(consumeQty) || 1,
            reason: consumeReason,
            givenTo: consumeGivenTo.trim(),
          }),
        }
      );
      if (!res.ok || !res.data?.ok) {
        setErrorMsg(res.data?.error ?? "Unable to log consumption.");
        setSavingConsume(false);
        return;
      }
      setConsumeModalOpen(false);
      setConsumeQty("1");
      setConsumeGivenTo("");
      setSuccessMsg("Stock consumption recorded cleanly.");
      await loadData();
    } catch {
      setErrorMsg("Network error recording consumption.");
    } finally {
      setSavingConsume(false);
    }
  }

  async function openConsumptionHistory() {
    setHistoryOpen(true);
    setLoadingLogs(true);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        logs?: ConsumptionLogRecord[];
      }>("/api/v1/pharmacy/inventory/consumption-logs");
      if (res.ok && res.data?.ok) {
        setLogs(res.data.logs ?? []);
      }
    } finally {
      setLoadingLogs(false);
    }
  }

  return (
    <div className="pharmacy-management-container space-y-5">
      {/* Top HMS Pharmacy Header */}
      <div className="pharmacy-header">
        <div>
          <h1>Pharmacy Inventory</h1>
          <p className="text-xs text-slate-500 mt-1">
            Add stock manually or upload wholesaler PDFs with Smart Invoice Import.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowSmartImport((p) => !p);
              setShowManualForm(false);
            }}
            className="btn-pharma-sky"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>
              {showSmartImport ? "Hide PDF Import" : "Smart PDF Import"}
            </span>
          </button>

          <button
            type="button"
            onClick={openAddManual}
            className="btn-pharma-primary"
          >
            <Plus className="h-4 w-4" />
            <span>Manual Add</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setConsumeItemId(items.find((i) => i.stock > 0)?.id || "");
              setConsumeModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
          >
            <ClipboardList className="h-4 w-4 text-rose-600" />
            <span>Log Consumption</span>
          </button>

          <button
            type="button"
            onClick={() => void openConsumptionHistory()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50"
          >
            <History className="h-4 w-4 text-slate-500" />
            <span>Logs</span>
          </button>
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

      {/* Stage 1-4 Smart Invoice PDF Import Panel */}
      {showSmartImport && (
        <SmartInvoiceImportPanel
          vendors={vendors}
          onImportComplete={() => void loadData()}
          onClose={() => setShowSmartImport(false)}
        />
      )}

      {/* Manual Add / Edit Form */}
      {showManualForm && (
        <form
          onSubmit={handleSaveMedicine}
          className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm space-y-4 text-xs"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900">
              {editingId ? "Edit Medicine Batch" : "Add Medicine Batch Manually"}
            </h3>
            <button
              type="button"
              onClick={() => setShowManualForm(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label className="block font-semibold text-slate-600 mb-1">
                Medicine Name *
              </label>
              <input
                required
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Dolo 650mg Tablet"
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Generic / Salt Composition
              </label>
              <input
                type="text"
                value={form.genericName || form.salt}
                onChange={(e) =>
                  setForm({
                    ...form,
                    genericName: e.target.value,
                    salt: e.target.value,
                  })
                }
                placeholder="e.g., Paracetamol 650mg"
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Manufacturer
              </label>
              <input
                type="text"
                value={form.manufacturer}
                onChange={(e) =>
                  setForm({ ...form, manufacturer: e.target.value })
                }
                placeholder="e.g., Micro Labs"
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Category
                </label>
                <select
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">
                  Schedule
                </label>
                <select
                  value={form.scheduleCategory}
                  onChange={(e) =>
                    setForm({ ...form, scheduleCategory: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                >
                  {SCHEDULE_CATEGORIES.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Unit
              </label>
              <select
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
              >
                <option value="Tablets">Tablets</option>
                <option value="Capsules">Capsules</option>
                <option value="Strip">Strip</option>
                <option value="Syrup">Syrup</option>
                <option value="Injection">Injection</option>
                <option value="Ointment">Ointment</option>
                <option value="Powder">Powder</option>
                <option value="Sachets">Sachets</option>
                <option value="Number">Number</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Units / Pack
              </label>
              <input
                type="number"
                min={1}
                value={form.unitsPerStrip}
                onChange={(e) =>
                  setForm({ ...form, unitsPerStrip: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Purchase Qty (Packs)
              </label>
              <input
                type="number"
                min={0}
                value={form.purchaseQty}
                onChange={(e) => {
                  const pq = Number(e.target.value) || 0;
                  const fq = Number(form.freeQty) || 0;
                  const ups = Math.max(1, Number(form.unitsPerStrip) || 1);
                  const autoStock = ["Strip", "Capsules", "Tablets"].includes(
                    form.unit
                  )
                    ? (pq + fq) * ups
                    : pq + fq;
                  setForm({
                    ...form,
                    purchaseQty: e.target.value,
                    stock: editingId ? form.stock : String(autoStock),
                  });
                }}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Free Qty
              </label>
              <input
                type="number"
                min={0}
                value={form.freeQty}
                onChange={(e) => setForm({ ...form, freeQty: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Total Loose Stock *
              </label>
              <input
                required
                type="number"
                min={0}
                value={form.stock}
                onChange={(e) => setForm({ ...form, stock: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-sky-50/40 px-3 py-2 font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Min Alert Units
              </label>
              <input
                type="number"
                min={0}
                value={form.minStockAlertLevel}
                onChange={(e) =>
                  setForm({ ...form, minStockAlertLevel: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Buying Rate (₹)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={form.buyingPrice}
                onChange={(e) =>
                  setForm({ ...form, buyingPrice: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                PTR — Price to Retailer (₹)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={form.ptr}
                placeholder={form.buyingPrice || "Auto from buying rate"}
                onChange={(e) => setForm({ ...form, ptr: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                PTC — Price to Consumer (₹)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={form.ptc}
                placeholder={form.sellingPrice || "Auto from MRP"}
                onChange={(e) => setForm({ ...form, ptc: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                MRP / Selling Price (₹) *
              </label>
              <input
                required
                type="number"
                min={0}
                step="any"
                value={form.sellingPrice}
                onChange={(e) =>
                  setForm({ ...form, sellingPrice: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                CGST %
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={form.cgstPercent}
                onChange={(e) =>
                  setForm({ ...form, cgstPercent: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                SGST %
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={form.sgstPercent}
                onChange={(e) =>
                  setForm({ ...form, sgstPercent: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Batch Number
              </label>
              <input
                type="text"
                value={form.batchNumber}
                onChange={(e) =>
                  setForm({ ...form, batchNumber: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Expiry Date
              </label>
              <input
                type="date"
                value={form.expiryDate}
                onChange={(e) =>
                  setForm({ ...form, expiryDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                HSN Code
              </label>
              <input
                type="text"
                value={form.hsnCode}
                onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Rack Location
              </label>
              <input
                type="text"
                value={form.rackLocation}
                onChange={(e) =>
                  setForm({ ...form, rackLocation: e.target.value })
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Vendor / Distributor
              </label>
              <div className="flex gap-1.5">
                <select
                  value={form.vendorId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const v = vendors.find((x) => x.id === id);
                    setForm({
                      ...form,
                      vendorId: id,
                      vendorName: v ? v.vendorName : "",
                    });
                  }}
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2"
                >
                  <option value="">-- Select Vendor --</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.vendorName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowVendorModal(true)}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 font-bold text-indigo-700 hover:bg-indigo-100"
                  title="Quick add vendor"
                >
                  +
                </button>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowManualForm(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingItem}
              className="btn-pharma-primary"
            >
              {savingItem && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {editingId ? "Update Batch" : "Save Medicine"}
            </button>
          </div>
        </form>
      )}

      {/* Expiry Alert Banner + Search + Filter Strip */}
      {(counts.expired > 0 || counts.expiring > 0) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs ${
            counts.expired > 0
              ? "border-rose-200 bg-rose-50 text-rose-900"
              : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              <strong>{counts.expired}</strong> expired batch(es) and{" "}
              <strong>{counts.expiring}</strong> batch(es) expiring within 90 days.
            </span>
          </div>
          <div className="flex gap-1.5">
            {counts.expired > 0 && (
              <button
                type="button"
                onClick={() => setFilterMode("expired")}
                className="rounded-lg bg-rose-600 px-3 py-1 font-semibold text-white hover:bg-rose-700"
              >
                View Expired
              </button>
            )}
            {counts.expiring > 0 && (
              <button
                type="button"
                onClick={() => setFilterMode("expiring")}
                className="rounded-lg bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700"
              >
                View Expiring
              </button>
            )}
          </div>
        </div>
      )}

      {/* Weekly Inventory Export */}
      <WeeklyFsdaExportBar scope="pharmacy" mode="inventory" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by medicine, salt, batch, or vendor..."
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          {(
            [
              { id: "all", label: `All (${items.length})` },
              { id: "low", label: `Low / Out (${counts.low})` },
              { id: "expiring", label: `Expiring (${counts.expiring})` },
              { id: "expired", label: `Expired (${counts.expired})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={`rounded-full border px-3.5 py-1.5 font-bold transition ${
                filterMode === f.id
                  ? "border-emerald-600 bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Inventory Table */}
      <section className="pharma-table-card">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading inventory...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Boxes className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              No inventory batches found
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Use Manual Add or Smart PDF Invoice Import above to add stock.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Medicine & Salt</th>
                  <th className="px-4 py-3">Batch & Expiry</th>
                  <th className="px-4 py-3">Available Stock</th>
                  <th className="px-4 py-3">PTR / MRP</th>
                  <th className="px-4 py-3">GST %</th>
                  <th className="px-4 py-3">Vendor / Rack</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item) => {
                  const exp = getExpiryStatus(item.expiryDate);
                  const ups = Math.max(1, Number(item.unitsPerStrip) || 1);
                  const packs = Math.floor(item.stock / ups);
                  const loose = item.stock % ups;
                  return (
                    <tr
                      key={item.id}
                      className={
                        exp.kind === "expired" && item.stock > 0
                          ? "bg-rose-50/45 border-l-4 border-l-rose-500 hover:bg-rose-50/70"
                          : exp.kind === "expiring" && item.stock > 0
                            ? "bg-amber-50/40 border-l-4 border-l-amber-500 hover:bg-amber-50/65"
                            : "hover:bg-emerald-50/35"
                      }
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          {item.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {item.salt || item.category}
                          {item.hsnCode ? ` · HSN ${item.hsnCode}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11.5px] text-slate-800">
                          {item.batchNumber || "—"}
                        </p>
                        <span
                          className={`inline-block mt-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                            exp.kind === "expired"
                              ? "bg-rose-100 text-rose-700"
                              : exp.kind === "expiring"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {exp.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <p className="font-bold text-slate-900">
                          {item.stock} units
                        </p>
                        {ups > 1 && (
                          <p className="text-[11px] text-slate-500">
                            {packs} pack(s){loose > 0 ? ` + ${loose}` : ""} ({ups}/pack)
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        <p className="font-semibold text-slate-900">
                          MRP {formatInr(item.sellingPrice)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          PTR {formatInr(item.buyingPrice)}
                        </p>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-700">
                        {item.cgstPercent + item.sgstPercent}%
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-slate-800 truncate max-w-[140px]">
                          {item.vendorName || "—"}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {item.rackLocation || "Unassigned"}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            item.status === "In Stock"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : item.status === "Low Stock"
                                ? "border-amber-200 bg-amber-50 text-amber-800"
                                : "border-rose-200 bg-rose-50 text-rose-700"
                          }`}
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditManual(item)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            title="Edit item"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteItem(item)}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                            title="Delete item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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

      {/* Quick Add Vendor Modal */}
      {showVendorModal && (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Quick Add Vendor</h3>
              <button
                type="button"
                onClick={() => setShowVendorModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleQuickVendorCreate} className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Vendor Name *
                </label>
                <input
                  required
                  type="text"
                  value={quickVendorName}
                  onChange={(e) => setQuickVendorName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  10-Digit Phone
                </label>
                <input
                  type="text"
                  maxLength={10}
                  value={quickVendorPhone}
                  onChange={(e) =>
                    setQuickVendorPhone(e.target.value.replace(/\D/g, ""))
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  GSTIN
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={quickVendorGst}
                  onChange={(e) =>
                    setQuickVendorGst(e.target.value.toUpperCase())
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowVendorModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingVendor}
                  className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {savingVendor ? "Saving..." : "Save Vendor"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Consumption Modal */}
      {consumeModalOpen && (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Record Internal Consumption / Write-Off
              </h3>
              <button
                type="button"
                onClick={() => setConsumeModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleConsumeSubmit} className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Select Medicine Batch *
                </label>
                <select
                  required
                  value={consumeItemId}
                  onChange={(e) => setConsumeItemId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                >
                  <option value="">-- Choose In-Stock Medicine --</option>
                  {items
                    .filter((i) => i.stock > 0)
                    .map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} (Batch {i.batchNumber || "N/A"} · Avail: {i.stock})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Units to Deduct *
                  </label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={consumeQty}
                    onChange={(e) => setConsumeQty(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Reason *
                  </label>
                  <select
                    value={consumeReason}
                    onChange={(e) =>
                      setConsumeReason(
                        e.target.value as (typeof CONSUMPTION_REASONS)[number]
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                  >
                    {CONSUMPTION_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Issued To / Notes
                </label>
                <input
                  type="text"
                  value={consumeGivenTo}
                  onChange={(e) => setConsumeGivenTo(e.target.value)}
                  placeholder="Optional staff name or damage note"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConsumeModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingConsume}
                  className="rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {savingConsume ? "Saving..." : "Deduct Stock"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Consumption History Modal */}
      {historyOpen && (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="flex max-h-[82vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">
                Stock Consumption & Write-Off History
              </h3>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-5 text-xs">
              {loadingLogs ? (
                <div className="py-10 text-center text-slate-500">Loading logs...</div>
              ) : logs.length === 0 ? (
                <div className="py-10 text-center text-slate-500">
                  No consumption deductions recorded yet.
                </div>
              ) : (
                <table className="w-full text-left">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="py-2">Date</th>
                      <th className="py-2">Medicine & Batch</th>
                      <th className="py-2">Qty</th>
                      <th className="py-2">Reason</th>
                      <th className="py-2">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2.5 text-slate-500">
                          {formatShortDate(l.date)}
                        </td>
                        <td className="py-2.5 font-medium text-slate-900">
                          {l.medicineName} ({l.batchNumber || "—"})
                        </td>
                        <td className="py-2.5 font-bold text-rose-700 tabular-nums">
                          -{l.quantity}
                        </td>
                        <td className="py-2.5">{l.reason}</td>
                        <td className="py-2.5 text-slate-600">{l.givenTo || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
