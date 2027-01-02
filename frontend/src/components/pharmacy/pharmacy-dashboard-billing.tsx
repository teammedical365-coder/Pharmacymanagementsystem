"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  IndianRupee,
  Loader2,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatInr, formatShortDate } from "@/lib/hostname-resolver";
import { useThemeBranding } from "@/components/providers/theme-provider";
import { WeeklyFsdaExportBar } from "./weekly-fsda-export-bar";
import type {
  BillingBranchInfo,
  InventoryItem,
  PharmacyBillRecord,
} from "./pharmacy-types";

interface DashboardSummaryResponse {
  ok?: boolean;
  summary?: {
    todayBillsCount: number;
    todaySalesTotal: number;
    overallBillsCount: number;
    overallSalesTotal: number;
    totalInventoryItems: number;
    lowStockCount: number;
    outOfStockCount: number;
    expiredCount: number;
    expiringSoonCount: number;
    totalVendors: number;
    pendingInvoicesCount: number;
  };
  branch?: BillingBranchInfo | null;
  tenant?: {
    id: string;
    name: string;
    slug: string;
    plan: string;
  } | null;
  recentBills?: PharmacyBillRecord[];
}

interface CartRow {
  inventoryId: string;
  name: string;
  salt: string;
  batchNumber: string;
  expiryDate: string | null;
  unitsPerStrip: number;
  unit: string;
  availableUnits: number;
  sellingPrice: number;
  cgstPercent: number;
  sgstPercent: number;
  billingUnit: "PACK" | "LOOSE";
  qtyInput: string;
}

function parseDraftQty(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return 0;
  return Number.parseInt(trimmed, 10) || 0;
}

function parseDraftDiscount(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === ".") return 0;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : 0;
}

export function PharmacyDashboardBilling({
  topBanner,
}: {
  topBanner?: ReactNode;
} = {}) {
  const branding = useThemeBranding();

  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<
    DashboardSummaryResponse["summary"] | null
  >(null);
  const [branch, setBranch] = useState<BillingBranchInfo | null>(null);
  const [recentBills, setRecentBills] = useState<PharmacyBillRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);

  const [billSearch, setBillSearch] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Walk-In Prescription Billing Modal
  const [billingModalOpen, setBillingModalOpen] = useState(false);
  const [medSearch, setMedSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchWrapperRef = useRef<HTMLDivElement>(null);
  const qtyInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [modalErrorMsg, setModalErrorMsg] = useState<string | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [patientName, setPatientName] = useState("Walk-in Customer");
  const [patientPhone, setPatientPhone] = useState("");
  const [doctorName, setDoctorName] = useState("");
  const [prescriptionRef, setPrescriptionRef] = useState("");
  const [paymentMode, setPaymentMode] = useState<
    "CASH" | "UPI" | "CARD" | "ONLINE"
  >("CASH");
  const [discountInput, setDiscountInput] = useState("");
  const [cart, setCart] = useState<CartRow[]>([]);
  const [submittingBill, setSubmittingBill] = useState(false);

  // Printable Tax Invoice Modal
  const [printBill, setPrintBill] = useState<PharmacyBillRecord | null>(null);

  // Billing GSTIN / Registration / DL Settings Modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editRegNo, setEditRegNo] = useState("");
  const [editGstin, setEditGstin] = useState("");
  const [editDl20B, setEditDl20B] = useState("");
  const [editDl21B, setEditDl21B] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);

  async function loadDashboard() {
    setLoading(true);
    try {
      const [sumRes, invRes] = await Promise.all([
        apiFetch<DashboardSummaryResponse>("/api/v1/pharmacy/dashboard-summary"),
        apiFetch<{ ok?: boolean; items?: InventoryItem[] }>(
          "/api/v1/pharmacy/inventory"
        ),
      ]);
      if (sumRes.ok && sumRes.data?.ok) {
        setSummary(sumRes.data.summary ?? null);
        setBranch(sumRes.data.branch ?? null);
        setRecentBills(sumRes.data.recentBills ?? []);
      }
      if (invRes.ok && invRes.data?.ok) {
        setInventory(invRes.data.items ?? []);
      }
    } catch {
      setErrorMsg("Unable to load pharmacy dashboard.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [sumRes, invRes] = await Promise.all([
          apiFetch<DashboardSummaryResponse>(
            "/api/v1/pharmacy/dashboard-summary"
          ),
          apiFetch<{ ok?: boolean; items?: InventoryItem[] }>(
            "/api/v1/pharmacy/inventory"
          ),
        ]);
        if (!active) return;
        if (sumRes.ok && sumRes.data?.ok) {
          setSummary(sumRes.data.summary ?? null);
          setBranch(sumRes.data.branch ?? null);
          setRecentBills(sumRes.data.recentBills ?? []);
        }
        if (invRes.ok && invRes.data?.ok) {
          setInventory(invRes.data.items ?? []);
        }
      } catch {
        if (active) setErrorMsg("Unable to load pharmacy dashboard.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!searchOpen) return;

    function handleMouseDown(event: MouseEvent) {
      if (
        searchWrapperRef.current &&
        !searchWrapperRef.current.contains(event.target as Node)
      ) {
        setSearchOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSearchOpen(false);
      }
    }

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [searchOpen]);

  const sellableInventory = useMemo(() => {
    const now = new Date();
    const q = medSearch.trim().toLowerCase();
    return inventory.filter((item) => {
      if (item.stock <= 0) return false;
      if (item.expiryDate && new Date(item.expiryDate) <= now) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.salt || "").toLowerCase().includes(q) ||
        (item.batchNumber || "").toLowerCase().includes(q)
      );
    });
  }, [inventory, medSearch]);

  function openNewBillModal() {
    setPatientName("Walk-in Customer");
    setPatientPhone("");
    setDoctorName("");
    setPrescriptionRef("");
    setPaymentMode("CASH");
    setDiscountInput("");
    setCart([]);
    setMedSearch("");
    setSearchOpen(false);
    setSubmitAttempted(false);
    setModalErrorMsg(null);
    setErrorMsg(null);
    setBillingModalOpen(true);
  }

  function focusRowQtyInput(inventoryId: string) {
    if (typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      const el = qtyInputRefs.current[inventoryId];
      if (el) {
        el.focus();
      }
    });
  }

  function addToCart(inv: InventoryItem) {
    const ups = Math.max(1, Number(inv.unitsPerStrip) || 1);
    const defaultBillingUnit: "PACK" | "LOOSE" =
      ups > 1 && inv.stock >= ups ? "PACK" : "LOOSE";

    setSubmitAttempted(false);
    const existing = cart.find((c) => c.inventoryId === inv.id);

    if (existing) {
      const mult =
        existing.billingUnit === "PACK" && existing.unitsPerStrip > 1
          ? existing.unitsPerStrip
          : 1;
      const maxQty = Math.floor(inv.stock / mult);
      const currentQty = parseDraftQty(existing.qtyInput);

      if (currentQty > 0) {
        if (currentQty + 1 > maxQty) {
          setModalErrorMsg(
            `Maximum available stock reached for ${inv.name} (${inv.stock} units).`
          );
        } else {
          setModalErrorMsg(null);
          setCart((prev) =>
            prev.map((c) =>
              c.inventoryId === inv.id
                ? { ...c, qtyInput: String(currentQty + 1) }
                : c
            )
          );
        }
      } else {
        setModalErrorMsg(null);
      }

      setMedSearch("");
      setSearchOpen(false);
      focusRowQtyInput(inv.id);
      return;
    }

    setModalErrorMsg(null);
    setCart((prev) => [
      ...prev,
      {
        inventoryId: inv.id,
        name: inv.name,
        salt: inv.salt || "",
        batchNumber: inv.batchNumber || "",
        expiryDate: inv.expiryDate ?? null,
        unitsPerStrip: ups,
        unit: inv.unit || "Tablets",
        availableUnits: inv.stock,
        sellingPrice: Number(inv.sellingPrice) || 0,
        cgstPercent: Number(inv.cgstPercent) || 0,
        sgstPercent: Number(inv.sgstPercent) || 0,
        billingUnit: defaultBillingUnit,
        qtyInput: "",
      },
    ]);

    setMedSearch("");
    setSearchOpen(false);
    focusRowQtyInput(inv.id);
  }

  function stepCartQty(rowIdx: number, delta: number, maxQty: number) {
    setSubmitAttempted(false);
    setModalErrorMsg(null);
    setCart((prev) =>
      prev.map((row, idx) => {
        if (idx !== rowIdx) return row;
        const current = parseDraftQty(row.qtyInput);
        const next =
          delta > 0
            ? current === 0
              ? Math.min(maxQty, 1)
              : Math.min(maxQty, current + 1)
            : Math.max(1, current - 1);
        return {
          ...row,
          qtyInput: next > 0 ? String(next) : "",
        };
      })
    );
  }

  const billCalculations = useMemo(() => {
    let subtotal = 0;
    for (const c of cart) {
      const qty = parseDraftQty(c.qtyInput);
      const rate =
        c.billingUnit === "PACK" && c.unitsPerStrip > 1
          ? c.sellingPrice
          : c.sellingPrice / Math.max(1, c.unitsPerStrip);
      subtotal += rate * qty;
    }
    const rawPct = parseDraftDiscount(discountInput);
    const pct = Math.max(0, Math.min(100, rawPct));
    const discountAmount = (subtotal * pct) / 100;
    const grandTotal = Math.max(0, subtotal - discountAmount);
    const factor = subtotal > 0 ? grandTotal / subtotal : 1;

    let taxableAmount = 0;
    let totalTax = 0;
    for (const c of cart) {
      const qty = parseDraftQty(c.qtyInput);
      const rate =
        c.billingUnit === "PACK" && c.unitsPerStrip > 1
          ? c.sellingPrice
          : c.sellingPrice / Math.max(1, c.unitsPerStrip);
      const lineNet = rate * qty * factor;
      const gstPct = (c.cgstPercent || 0) + (c.sgstPercent || 0);
      const lineTaxable = gstPct > 0 ? (lineNet * 100) / (100 + gstPct) : lineNet;
      taxableAmount += lineTaxable;
      totalTax += Math.max(0, lineNet - lineTaxable);
    }

    return {
      subtotal,
      discountAmount,
      taxableAmount,
      cgstAmount: totalTax / 2,
      sgstAmount: totalTax / 2,
      grandTotal,
    };
  }, [cart, discountInput]);

  async function handleCheckoutSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitAttempted(true);

    if (cart.length === 0) {
      const msg = "Add at least one medicine to generate a walk-in bill.";
      setModalErrorMsg(msg);
      setErrorMsg(msg);
      return;
    }

    const discountValue = parseDraftDiscount(discountInput);
    if (discountValue < 0 || discountValue > 100) {
      const msg = "Discount percentage must be between 0% and 100%.";
      setModalErrorMsg(msg);
      setErrorMsg(msg);
      return;
    }

    for (const c of cart) {
      const qty = parseDraftQty(c.qtyInput);
      const mult =
        c.billingUnit === "PACK" && c.unitsPerStrip > 1
          ? c.unitsPerStrip
          : 1;
      const maxQty = Math.floor(c.availableUnits / mult);
      if (c.qtyInput.trim() === "" || qty <= 0) {
        const msg = `Enter a valid quantity for ${c.name}.`;
        setModalErrorMsg(msg);
        focusRowQtyInput(c.inventoryId);
        return;
      }
      if (qty > maxQty) {
        const msg = `Requested quantity for ${c.name} exceeds available stock (max ${maxQty}).`;
        setModalErrorMsg(msg);
        focusRowQtyInput(c.inventoryId);
        return;
      }
    }

    setSubmittingBill(true);
    setModalErrorMsg(null);
    setErrorMsg(null);

    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        bill?: PharmacyBillRecord;
      }>("/api/v1/pharmacy/bills", {
        method: "POST",
        body: JSON.stringify({
          patientName: patientName.trim() || "Walk-in Customer",
          patientPhone: patientPhone.trim(),
          doctorName: doctorName.trim(),
          prescriptionRef: prescriptionRef.trim(),
          paymentMode,
          discountPercent: discountValue,
          items: cart.map((c) => ({
            inventoryId: c.inventoryId,
            qty: Number(c.qtyInput),
            billingUnit: c.billingUnit,
          })),
        }),
      });

      if (!res.ok || !res.data?.ok || !res.data.bill) {
        const errText = res.data?.error ?? "Unable to generate walk-in bill.";
        setModalErrorMsg(errText);
        setErrorMsg(errText);
        setSubmittingBill(false);
        return;
      }

      setBillingModalOpen(false);
      setPrintBill(res.data.bill);
      setSuccessMsg(`Invoice ${res.data.bill.billNo} created cleanly.`);
      await loadDashboard();
    } catch {
      setErrorMsg("Network error creating bill.");
    } finally {
      setSubmittingBill(false);
    }
  }

  function openBillingSettingsModal() {
    setEditRegNo(branch?.pharmacyRegistrationNumber || "");
    setEditGstin(branch?.gstin || "");
    setEditDl20B(branch?.drugLicense20B || "");
    setEditDl21B(branch?.drugLicense21B || branch?.dlNumber || "");
    setEditAddress(branch?.address || "");
    setEditPhone(branch?.phone || "");
    setSettingsOpen(true);
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        branch?: BillingBranchInfo;
      }>("/api/v1/pharmacy/billing-settings", {
        method: "PUT",
        body: JSON.stringify({
          pharmacyRegistrationNumber: editRegNo.trim(),
          gstin: editGstin.trim().toUpperCase(),
          drugLicense20B: editDl20B.trim().toUpperCase(),
          drugLicense21B: editDl21B.trim().toUpperCase(),
          address: editAddress.trim(),
          phone: editPhone.trim(),
        }),
      });

      if (!res.ok || !res.data?.ok) {
        setErrorMsg(res.data?.error ?? "Failed to update billing settings.");
        setSavingSettings(false);
        return;
      }

      setSettingsOpen(false);
      setSuccessMsg(
        "Pharmacy Registration No., GSTIN & Drug Licenses updated for printed invoices."
      );
      await loadDashboard();
    } catch {
      setErrorMsg("Network error updating settings.");
    } finally {
      setSavingSettings(false);
    }
  }

  const filteredBills = recentBills.filter((b) => {
    const q = billSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      b.billNo.toLowerCase().includes(q) ||
      (b.patientName || "").toLowerCase().includes(q) ||
      (b.patientPhone || "").toLowerCase().includes(q) ||
      (b.doctorName || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="pharmacy-management-container space-y-6">
      {/* Header */}
      <div className="no-print pharmacy-header">
        <div>
          <h1>Pharmacy Dashboard & Walk-In Billing</h1>
          <p className="text-xs text-slate-500 mt-1">
            Generate walk-in prescription bills, print GST tax invoices, and monitor outlet stock health.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openBillingSettingsModal}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50"
          >
            <Settings className="h-4 w-4 text-teal-600" />
            <span>Reg No. / GSTIN / DL</span>
          </button>

          <button
            type="button"
            onClick={openNewBillModal}
            className="btn-pharma-primary"
          >
            <Plus className="h-4 w-4" />
            <span>New Walk-In Prescription Bill</span>
          </button>
        </div>
      </div>

      {topBanner}

      {errorMsg && (
        <div className="no-print flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="no-print flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* KPI Strip */}
      {loading && !summary ? (
        <div className="no-print flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Loading live outlet metrics...</span>
        </div>
      ) : (
        <>
          <section className="no-print grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="kpi-card-accent profit">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Today&apos;s Sales
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatInr(summary?.todaySalesTotal ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {summary?.todayBillsCount ?? 0} walk-in bill(s) today
              </p>
            </div>

            <div className="kpi-card-accent sales">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Overall Revenue
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {formatInr(summary?.overallSalesTotal ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {summary?.overallBillsCount ?? 0} total invoices
              </p>
            </div>

            <div className="kpi-card-accent net">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Inventory Health
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {summary?.totalInventoryItems ?? 0} SKUs
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {summary?.lowStockCount ?? 0} low · {summary?.outOfStockCount ?? 0} out
              </p>
            </div>

            <div className="kpi-card-accent refunds">
              <p className="text-xs font-semibold uppercase text-slate-500">
                Expiry & Invoices
              </p>
              <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                {summary?.expiringSoonCount ?? 0} Expiring
              </p>
              <p className="mt-1 text-xs text-slate-500 tabular-nums">
                {summary?.expiredCount ?? 0} expired ·{" "}
                {summary?.pendingInvoicesCount ?? 0} pending PDFs
              </p>
            </div>
          </section>

          {/* Outlet Compliance Pill */}
          {branch && (
            <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-4 text-slate-600">
                <span>
                  <strong className="text-slate-900">{branch.name}</strong> ({branch.code})
                </span>
                <span className="font-mono">
                  Reg No: {branch.pharmacyRegistrationNumber || "Not configured"}
                </span>
                <span className="font-mono">
                  GSTIN: {branch.gstin || "Not configured"}
                </span>
                <span className="font-mono">
                  DL 20/20B: {branch.drugLicense20B || "Not configured"}
                </span>
                <span className="font-mono">
                  DL 21/21B: {branch.drugLicense21B || branch.dlNumber || "Not configured"}
                </span>
              </div>
              <button
                type="button"
                onClick={openBillingSettingsModal}
                className="font-semibold text-teal-700 hover:underline"
              >
                Edit Bill Header
              </button>
            </div>
          )}

          {/* Weekly Billing CSV Export */}
          <WeeklyFsdaExportBar scope="pharmacy" mode="billing" />

          {/* Recent Walk-In Prescription Bills */}
          <section className="no-print pharma-table-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-white">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <Receipt className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold text-slate-900">
                  Recent Walk-In Prescription Bills
                </h2>
              </div>

              <div className="relative w-full max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={billSearch}
                  onChange={(e) => setBillSearch(e.target.value)}
                  placeholder="Search bill no, patient, doctor..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-2 text-xs focus:border-emerald-600 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {filteredBills.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <FileText className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2 text-sm font-semibold text-slate-800">
                  No walk-in bills generated yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Click &quot;New Walk-In Prescription Bill&quot; to dispense medicines from inventory.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Bill No & Date</th>
                      <th className="px-4 py-3">Patient</th>
                      <th className="px-4 py-3">Prescribing Doctor</th>
                      <th className="px-4 py-3">Items</th>
                      <th className="px-4 py-3">Mode</th>
                      <th className="px-4 py-3 text-right">Grand Total</th>
                      <th className="px-4 py-3 text-right">Invoice</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredBills.map((bill) => (
                      <tr key={bill.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <p className="font-mono font-semibold text-slate-900">
                            {bill.billNo}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatShortDate(bill.createdAt)}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-800">
                            {bill.patientName}
                          </p>
                          {bill.patientPhone && (
                            <p className="font-mono text-[11px] text-slate-500">
                              {bill.patientPhone}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {bill.doctorName || "Self / Walk-in"}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-slate-700">
                          {bill.items.length} item(s)
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            {bill.paymentMode}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums">
                          {formatInr(bill.grandTotal)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setPrintBill(bill)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700 hover:bg-emerald-100"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>View / Print</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* New Walk-In Prescription Bill Modal */}
      {billingModalOpen && (
        <div className="no-print hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-2xl bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  New Walk-In Prescription Bill
                </h2>
                <p className="text-xs text-slate-500">
                  Enter prescription details and add available batches from branch inventory.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBillingModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={handleCheckoutSubmit}
              className="flex min-h-0 flex-1 flex-col overflow-visible text-xs"
            >
              {/* Fixed Patient Details + Floating Search Picker */}
              <div className="shrink-0 overflow-visible px-6 pt-4 pb-3 space-y-3 relative z-30">
                {modalErrorMsg && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{modalErrorMsg}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setModalErrorMsg(null)}
                      className="text-rose-500 hover:text-rose-800"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {/* Patient & Prescription Details */}
                <div className="grid gap-2.5 grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Patient Name
                    </label>
                    <input
                      type="text"
                      value={patientName}
                      onChange={(e) => setPatientName(e.target.value)}
                      placeholder="Walk-in Customer"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Patient Phone
                    </label>
                    <input
                      type="text"
                      maxLength={15}
                      value={patientPhone}
                      onChange={(e) => setPatientPhone(e.target.value)}
                      placeholder="Optional contact no."
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Prescribing Doctor Name
                    </label>
                    <input
                      type="text"
                      value={doctorName}
                      onChange={(e) => setDoctorName(e.target.value)}
                      placeholder="From paper prescription / parchi"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Prescription Ref / Date
                    </label>
                    <input
                      type="text"
                      value={prescriptionRef}
                      onChange={(e) => setPrescriptionRef(e.target.value)}
                      placeholder="Optional Rx reference"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2"
                    />
                  </div>
                </div>

                {/* Collapsible Floating Medicine Search Picker */}
                <div
                  ref={searchWrapperRef}
                  className="relative overflow-visible"
                >
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={medSearch}
                      onFocus={() => setSearchOpen(true)}
                      onChange={(e) => {
                        setMedSearch(e.target.value);
                        setSearchOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          setSearchOpen(false);
                        }
                      }}
                      placeholder="Search in-stock medicines by name, salt, or batch to add to bill..."
                      className="w-full rounded-xl border border-slate-300 bg-slate-50/70 pl-9 pr-9 py-2.5 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20"
                    />
                    {medSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setMedSearch("");
                          setSearchOpen(false);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label="Clear medicine search"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {searchOpen && (
                      <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-56 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-lg">
                        {sellableInventory.length === 0 ? (
                          <p className="p-3.5 text-center text-slate-500">
                            No matching non-expired in-stock batches available.
                          </p>
                        ) : (
                          sellableInventory.slice(0, 25).map((inv) => {
                            const ups = Math.max(
                              1,
                              Number(inv.unitsPerStrip) || 1
                            );
                            return (
                              <div
                                key={inv.id}
                                className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-emerald-50/60"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-slate-900 truncate">
                                    {inv.name}{" "}
                                    {inv.salt ? (
                                      <span className="font-normal text-slate-500">
                                        ({inv.salt})
                                      </span>
                                    ) : null}
                                  </p>
                                  <p className="text-[11px] text-slate-500">
                                    Batch:{" "}
                                    <span className="font-mono">
                                      {inv.batchNumber || "—"}
                                    </span>{" "}
                                    · Exp: {formatShortDate(inv.expiryDate)} ·
                                    Stock: <strong>{inv.stock} units</strong>
                                    {ups > 1 ? ` (${ups}/pack)` : ""}
                                  </p>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                  <span className="font-bold text-slate-800 tabular-nums">
                                    {formatInr(inv.sellingPrice)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => addToCart(inv)}
                                    className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                                  >
                                    + Add
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                </div>
              </div>

              {/* Always-Visible Added Medicines / Bill Items Table */}
              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-2">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Added Medicines / Bill Items ({cart.length})
                  </span>
                  {cart.length > 0 && (
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      Total items:{" "}
                      {cart.reduce((s, r) => s + parseDraftQty(r.qtyInput), 0)}
                    </span>
                  )}
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full text-left">
                    <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[10.5px] font-semibold uppercase text-slate-600">
                      <tr>
                        <th className="px-3 py-2">Medicine Name</th>
                        <th className="px-3 py-2">Batch</th>
                        <th className="px-3 py-2">Expiry</th>
                        <th className="px-3 py-2">Available Stock</th>
                        <th className="px-3 py-2">Qty</th>
                        <th className="px-3 py-2 text-right">Unit Price</th>
                        <th className="px-3 py-2 text-right">GST %</th>
                        <th className="px-3 py-2 text-right">Line Total</th>
                        <th className="px-3 py-2 text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {cart.length === 0 ? (
                        <tr>
                          <td
                            colSpan={9}
                            className="px-4 py-8 text-center text-slate-500"
                          >
                            No medicines added yet — search above to add batches
                          </td>
                        </tr>
                      ) : (
                        cart.map((c, idx) => {
                          const rate =
                            c.billingUnit === "PACK" && c.unitsPerStrip > 1
                              ? c.sellingPrice
                              : c.sellingPrice / Math.max(1, c.unitsPerStrip);
                          const mult =
                            c.billingUnit === "PACK" && c.unitsPerStrip > 1
                              ? c.unitsPerStrip
                              : 1;
                          const maxQty = Math.floor(c.availableUnits / mult);
                          const parsedQty = parseDraftQty(c.qtyInput);
                          const isBlankOrZero =
                            c.qtyInput.trim() === "" || parsedQty <= 0;
                          const exceedsStock = parsedQty > maxQty;
                          const showQtyError =
                            exceedsStock || (submitAttempted && isBlankOrZero);
                          const qtyErrorText = exceedsStock
                            ? `Max ${maxQty} available`
                            : "Enter qty";
                          const gstPct =
                            (c.cgstPercent || 0) + (c.sgstPercent || 0);

                          return (
                            <tr key={c.inventoryId} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2 align-top">
                                <p className="font-semibold text-slate-900">
                                  {c.name}
                                </p>
                                {c.salt && (
                                  <p className="text-[10.5px] text-slate-500 truncate max-w-[200px]">
                                    {c.salt}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2 align-top font-mono text-slate-700">
                                {c.batchNumber || "—"}
                              </td>
                              <td className="px-3 py-2 align-top text-slate-600 tabular-nums">
                                {formatShortDate(c.expiryDate)}
                              </td>
                              <td className="px-3 py-2 align-top space-y-1">
                                <span className="block font-semibold text-slate-700 tabular-nums">
                                  {c.availableUnits} units
                                </span>
                                {c.unitsPerStrip > 1 ? (
                                  <select
                                    value={c.billingUnit}
                                    onChange={(e) => {
                                      const nextUnit = e.target.value as
                                        | "PACK"
                                        | "LOOSE";
                                      setSubmitAttempted(false);
                                      setModalErrorMsg(null);
                                      setCart((prev) =>
                                        prev.map((row, rIdx) =>
                                          rIdx === idx
                                            ? {
                                                ...row,
                                                billingUnit: nextUnit,
                                              }
                                            : row
                                        )
                                      );
                                    }}
                                    className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px]"
                                  >
                                    <option value="PACK">
                                      Pack ({c.unitsPerStrip})
                                    </option>
                                    <option value="LOOSE">
                                      Loose ({c.unit})
                                    </option>
                                  </select>
                                ) : (
                                  <span className="text-[10.5px] text-slate-500">
                                    {c.unit}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 align-top">
                                <div
                                  className={`inline-flex items-center rounded-lg border bg-white ${
                                    showQtyError
                                      ? "border-rose-400 ring-1 ring-rose-200"
                                      : "border-slate-200"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    disabled={parsedQty <= 1}
                                    onClick={() => stepCartQty(idx, -1, maxQty)}
                                    className="px-2 py-1 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                                    aria-label={`Decrease quantity for ${c.name}`}
                                  >
                                    <Minus className="h-3 w-3" />
                                  </button>
                                  <input
                                    ref={(el) => {
                                      qtyInputRefs.current[c.inventoryId] = el;
                                    }}
                                    type="text"
                                    inputMode="numeric"
                                    placeholder="Qty"
                                    value={c.qtyInput}
                                    onChange={(e) => {
                                      const next = e.target.value;
                                      if (!/^\d*$/.test(next)) return;
                                      setSubmitAttempted(false);
                                      setModalErrorMsg(null);
                                      setCart((prev) =>
                                        prev.map((row, rIdx) =>
                                          rIdx === idx
                                            ? { ...row, qtyInput: next }
                                            : row
                                        )
                                      );
                                    }}
                                    className="w-14 border-x border-slate-200 py-1 text-center font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 tabular-nums focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      maxQty <= 0 || parsedQty >= maxQty
                                    }
                                    onClick={() => stepCartQty(idx, 1, maxQty)}
                                    className="px-2 py-1 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                                    aria-label={`Increase quantity for ${c.name}`}
                                  >
                                    <Plus className="h-3 w-3" />
                                  </button>
                                </div>
                                {showQtyError && (
                                  <p className="mt-1 text-[10.5px] font-semibold text-rose-600">
                                    {qtyErrorText}
                                  </p>
                                )}
                              </td>
                              <td className="px-3 py-2 align-top text-right tabular-nums">
                                {formatInr(rate)}
                              </td>
                              <td className="px-3 py-2 align-top text-right tabular-nums text-slate-600">
                                {gstPct}%
                              </td>
                              <td className="px-3 py-2 align-top text-right font-semibold tabular-nums text-slate-900">
                                {formatInr(rate * parsedQty)}
                              </td>
                              <td className="px-3 py-2 align-top text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    delete qtyInputRefs.current[c.inventoryId];
                                    setCart((prev) =>
                                      prev.filter((_, rIdx) => rIdx !== idx)
                                    );
                                  }}
                                  className="rounded p-1 text-rose-600 hover:bg-rose-50"
                                  aria-label={`Remove ${c.name}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Pinned Payment & Totals Footer */}
              <div className="shrink-0 border-t border-slate-200 bg-slate-50/80 px-6 py-4 space-y-3 rounded-b-2xl">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Payment Mode
                      </label>
                      <select
                        value={paymentMode}
                        onChange={(e) =>
                          setPaymentMode(
                            e.target.value as
                              | "CASH"
                              | "UPI"
                              | "CARD"
                              | "ONLINE"
                          )
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-semibold"
                      >
                        <option value="CASH">CASH</option>
                        <option value="UPI">UPI</option>
                        <option value="CARD">CARD</option>
                        <option value="ONLINE">ONLINE</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Discount (%)
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="0"
                        value={discountInput}
                        onChange={(e) => {
                          const next = e.target.value;
                          if (!/^\d*\.?\d{0,2}$/.test(next)) return;
                          setModalErrorMsg(null);
                          setDiscountInput(next);
                        }}
                        className={`w-full rounded-lg border bg-white px-3 py-2 tabular-nums placeholder:text-slate-400 focus:outline-none ${
                          parseDraftDiscount(discountInput) > 100
                            ? "border-rose-400 ring-1 ring-rose-200"
                            : "border-slate-200 focus:border-teal-600"
                        }`}
                      />
                      {parseDraftDiscount(discountInput) > 100 && (
                        <p className="mt-1 text-[10.5px] font-semibold text-rose-600">
                          Max 100% allowed
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-1 text-right tabular-nums">
                    <p className="text-slate-600">
                      Subtotal:{" "}
                      <strong>{formatInr(billCalculations.subtotal)}</strong>
                    </p>
                    {billCalculations.discountAmount > 0 && (
                      <p className="text-rose-600">
                        Discount (
                        {Math.min(100, parseDraftDiscount(discountInput))}%): -
                        {formatInr(billCalculations.discountAmount)}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500">
                      Incl. Taxable {formatInr(billCalculations.taxableAmount)} ·
                      CGST {formatInr(billCalculations.cgstAmount)} · SGST{" "}
                      {formatInr(billCalculations.sgstAmount)}
                    </p>
                    <p className="text-lg font-bold text-slate-900">
                      Grand Total: {formatInr(billCalculations.grandTotal)}
                    </p>
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setBillingModalOpen(false)}
                    className="rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submittingBill || cart.length === 0}
                    className="btn-pharma-primary"
                  >
                    {submittingBill ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <IndianRupee className="h-4 w-4" />
                    )}
                    Generate &amp; Print Bill
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable GST Invoice Modal */}
      {printBill && (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4 print:static print:bg-white print:p-0 print:backdrop-blur-none">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl print:max-h-none print:shadow-none print:rounded-none">
            <div className="no-print flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <span className="text-sm font-bold text-slate-900">
                GST Tax Invoice — {printBill.billNo}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print Bill
                </button>
                <button
                  type="button"
                  onClick={() => setPrintBill(null)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto p-6 space-y-4 text-xs text-slate-900">
              <div className="border-b-2 border-teal-600 pb-4 text-center">
                <h2 className="text-lg font-extrabold tracking-wide text-blue-900 uppercase">
                  {branding.displayName} — {printBill.branchSnapshot.name}
                </h2>
                <p className="mt-0.5 text-[11px] font-semibold text-slate-500">
                  Pharmacy &amp; Dispensary Section
                </p>
                {printBill.branchSnapshot.address && (
                  <p className="text-slate-600 mt-0.5">
                    {printBill.branchSnapshot.address}
                  </p>
                )}
                <p className="mt-1 font-mono text-[11px] text-slate-600">
                  {printBill.branchSnapshot.pharmacyRegistrationNumber
                    ? `Reg No: ${printBill.branchSnapshot.pharmacyRegistrationNumber} · `
                    : ""}
                  GSTIN: {printBill.branchSnapshot.gstin || "N/A"} · DL 20/20B:{" "}
                  {printBill.branchSnapshot.drugLicense20B || "N/A"} · DL 21/21B:{" "}
                  {printBill.branchSnapshot.drugLicense21B ||
                    printBill.branchSnapshot.dlNumber ||
                    "N/A"}
                  {printBill.branchSnapshot.phone
                    ? ` · Ph: ${printBill.branchSnapshot.phone}`
                    : ""}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div>
                  <p>
                    <strong>Bill No:</strong> {printBill.billNo}
                  </p>
                  <p>
                    <strong>Patient:</strong> {printBill.patientName}
                    {printBill.patientPhone ? ` (${printBill.patientPhone})` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p>
                    <strong>Date:</strong> {formatShortDate(printBill.createdAt)}
                  </p>
                  <p>
                    <strong>Doctor:</strong>{" "}
                    {printBill.doctorName || "Walk-In"}
                  </p>
                </div>
              </div>

              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-300 text-[11px] font-bold uppercase text-slate-600">
                    <th className="py-2">#</th>
                    <th className="py-2">Medicine & Batch</th>
                    <th className="py-2">Qty</th>
                    <th className="py-2">Rate</th>
                    <th className="py-2">GST</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {printBill.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2 tabular-nums">{idx + 1}</td>
                      <td className="py-2">
                        <p className="font-semibold">{it.medicineName}</p>
                        <p className="text-[10.5px] text-slate-500">
                          Batch: {it.batchNumber || "—"}
                          {it.hsnCode ? ` · HSN ${it.hsnCode}` : ""}
                        </p>
                      </td>
                      <td className="py-2 tabular-nums">
                        {it.qty}{" "}
                        {it.billingUnit === "PACK" && it.unitsPerStrip > 1
                          ? "pack(s)"
                          : it.unit}
                      </td>
                      <td className="py-2 tabular-nums">
                        {formatInr(it.unitRate)}
                      </td>
                      <td className="py-2 tabular-nums">{it.gstPercent}%</td>
                      <td className="py-2 text-right font-semibold tabular-nums">
                        {formatInr(it.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="border-t border-slate-200 pt-3 flex justify-between items-end">
                <div className="text-[11px] text-slate-500 space-y-0.5">
                  <p>
                    Payment Mode: <strong>{printBill.paymentMode}</strong> (PAID)
                  </p>
                  {branding.invoiceFooter && <p>{branding.invoiceFooter}</p>}
                </div>
                <div className="text-right space-y-0.5 tabular-nums">
                  <p>Subtotal: {formatInr(printBill.subtotal)}</p>
                  {printBill.discountAmount > 0 && (
                    <p className="text-rose-600">
                      Discount ({printBill.discountPercent}%): -
                      {formatInr(printBill.discountAmount)}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Taxable: {formatInr(printBill.taxableAmount)} · CGST:{" "}
                    {formatInr(printBill.cgstAmount)} · SGST:{" "}
                    {formatInr(printBill.sgstAmount)}
                  </p>
                  <p className="text-base font-extrabold text-slate-900">
                    Grand Total: {formatInr(printBill.grandTotal)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GSTIN / DL Settings Modal */}
      {settingsOpen && (
        <div className="no-print hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                Outlet Invoice Header & Compliance
              </h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSettings} className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Pharmacy Registration No.
                </label>
                <input
                  type="text"
                  value={editRegNo}
                  onChange={(e) => setEditRegNo(e.target.value)}
                  placeholder="State Pharmacy Registration Number"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  GSTIN (15 characters)
                </label>
                <input
                  type="text"
                  maxLength={15}
                  value={editGstin}
                  onChange={(e) => setEditGstin(e.target.value.toUpperCase())}
                  placeholder="15-char GSTIN"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    DL 20 / 20B
                  </label>
                  <input
                    type="text"
                    value={editDl20B}
                    onChange={(e) =>
                      setEditDl20B(e.target.value.toUpperCase())
                    }
                    placeholder="Form 20 / 20B"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    DL 21 / 21B
                  </label>
                  <input
                    type="text"
                    value={editDl21B}
                    onChange={(e) =>
                      setEditDl21B(e.target.value.toUpperCase())
                    }
                    placeholder="Form 21 / 21B"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Store Phone
                </label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Invoice Store Address
                </label>
                <textarea
                  rows={2}
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {savingSettings ? "Saving..." : "Save Settings"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
