"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  IndianRupee,
  Loader2,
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
  batchNumber: string;
  unitsPerStrip: number;
  unit: string;
  availableUnits: number;
  sellingPrice: number;
  cgstPercent: number;
  sgstPercent: number;
  billingUnit: "PACK" | "LOOSE";
  qty: number;
}

export function PharmacyDashboardBilling() {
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
  const [patientName, setPatientName] = useState("Walk-in Customer");
  const [patientPhone, setPatientPhone] = useState("");
  const [doctorName, setDoctorName] = useState("");
  const [prescriptionRef, setPrescriptionRef] = useState("");
  const [paymentMode, setPaymentMode] = useState<
    "CASH" | "UPI" | "CARD" | "ONLINE"
  >("CASH");
  const [discountPercent, setDiscountPercent] = useState("0");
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
    setDiscountPercent("0");
    setCart([]);
    setMedSearch("");
    setErrorMsg(null);
    setBillingModalOpen(true);
  }

  function addToCart(inv: InventoryItem) {
    const ups = Math.max(1, Number(inv.unitsPerStrip) || 1);
    const defaultBillingUnit: "PACK" | "LOOSE" =
      ups > 1 && inv.stock >= ups ? "PACK" : "LOOSE";

    setCart((prev) => {
      const existing = prev.find((c) => c.inventoryId === inv.id);
      if (existing) {
        const mult = existing.billingUnit === "PACK" ? existing.unitsPerStrip : 1;
        if ((existing.qty + 1) * mult > inv.stock) return prev;
        return prev.map((c) =>
          c.inventoryId === inv.id ? { ...c, qty: c.qty + 1 } : c
        );
      }
      return [
        ...prev,
        {
          inventoryId: inv.id,
          name: inv.name,
          batchNumber: inv.batchNumber || "",
          unitsPerStrip: ups,
          unit: inv.unit || "Tablets",
          availableUnits: inv.stock,
          sellingPrice: Number(inv.sellingPrice) || 0,
          cgstPercent: Number(inv.cgstPercent) || 0,
          sgstPercent: Number(inv.sgstPercent) || 0,
          billingUnit: defaultBillingUnit,
          qty: 1,
        },
      ];
    });
  }

  const billCalculations = useMemo(() => {
    let subtotal = 0;
    for (const c of cart) {
      const rate =
        c.billingUnit === "PACK" && c.unitsPerStrip > 1
          ? c.sellingPrice
          : c.sellingPrice / Math.max(1, c.unitsPerStrip);
      subtotal += rate * c.qty;
    }
    const pct = Math.max(0, Math.min(100, Number(discountPercent) || 0));
    const discountAmount = (subtotal * pct) / 100;
    const grandTotal = Math.max(0, subtotal - discountAmount);
    const factor = subtotal > 0 ? grandTotal / subtotal : 1;

    let taxableAmount = 0;
    let totalTax = 0;
    for (const c of cart) {
      const rate =
        c.billingUnit === "PACK" && c.unitsPerStrip > 1
          ? c.sellingPrice
          : c.sellingPrice / Math.max(1, c.unitsPerStrip);
      const lineNet = rate * c.qty * factor;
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
  }, [cart, discountPercent]);

  async function handleCheckoutSubmit(e: FormEvent) {
    e.preventDefault();
    if (cart.length === 0) {
      setErrorMsg("Add at least one medicine to generate a walk-in bill.");
      return;
    }

    for (const c of cart) {
      const requiredUnits =
        c.billingUnit === "PACK" && c.unitsPerStrip > 1
          ? c.qty * c.unitsPerStrip
          : c.qty;
      if (requiredUnits > c.availableUnits) {
        setErrorMsg(
          `Requested quantity for ${c.name} exceeds available stock (${c.availableUnits} units).`
        );
        return;
      }
    }

    setSubmittingBill(true);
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
          discountPercent: Number(discountPercent) || 0,
          items: cart.map((c) => ({
            inventoryId: c.inventoryId,
            qty: c.qty,
            billingUnit: c.billingUnit,
          })),
        }),
      });

      if (!res.ok || !res.data?.ok || !res.data.bill) {
        setErrorMsg(res.data?.error ?? "Unable to generate walk-in bill.");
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
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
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
              className="flex flex-1 flex-col overflow-y-auto p-6 space-y-5 text-xs"
            >
              {/* Patient & Prescription Details */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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

              {/* Medicine Picker */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={medSearch}
                    onChange={(e) => setMedSearch(e.target.value)}
                    placeholder="Search in-stock medicines by name, salt, or batch..."
                    className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs"
                  />
                </div>

                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                  {sellableInventory.length === 0 ? (
                    <p className="p-3 text-center text-slate-500">
                      No matching non-expired in-stock batches available.
                    </p>
                  ) : (
                    sellableInventory.slice(0, 20).map((inv) => {
                      const ups = Math.max(1, Number(inv.unitsPerStrip) || 1);
                      return (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-emerald-50/40"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {inv.name}{" "}
                              <span className="font-normal text-slate-500">
                                {inv.salt ? `(${inv.salt})` : ""}
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Batch: {inv.batchNumber || "—"} · Exp:{" "}
                              {formatShortDate(inv.expiryDate)} · Stock:{" "}
                              <strong>{inv.stock} units</strong>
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
              </div>

              {/* Cart Items */}
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Medicine & Batch</th>
                      <th className="px-3 py-2">Sell By</th>
                      <th className="px-3 py-2">Qty</th>
                      <th className="px-3 py-2">Rate</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2 text-right">Del</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cart.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-8 text-center text-slate-500"
                        >
                          Select medicines above to build the prescription bill.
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
                        const maxQty = Math.max(
                          1,
                          Math.floor(c.availableUnits / mult)
                        );
                        return (
                          <tr key={c.inventoryId}>
                            <td className="px-3 py-2">
                              <p className="font-semibold text-slate-900">
                                {c.name}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                Batch {c.batchNumber || "—"} · Avail:{" "}
                                {c.availableUnits} units
                              </p>
                            </td>
                            <td className="px-3 py-2">
                              {c.unitsPerStrip > 1 ? (
                                <select
                                  value={c.billingUnit}
                                  onChange={(e) => {
                                    const nextUnit = e.target.value as
                                      | "PACK"
                                      | "LOOSE";
                                    setCart((prev) =>
                                      prev.map((row, rIdx) =>
                                        rIdx === idx
                                          ? {
                                              ...row,
                                              billingUnit: nextUnit,
                                              qty: 1,
                                            }
                                          : row
                                      )
                                    );
                                  }}
                                  className="rounded border border-slate-200 bg-white px-2 py-1"
                                >
                                  <option value="PACK">
                                    Pack ({c.unitsPerStrip})
                                  </option>
                                  <option value="LOOSE">
                                    Loose ({c.unit})
                                  </option>
                                </select>
                              ) : (
                                <span className="text-slate-600">{c.unit}</span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                type="number"
                                min={1}
                                max={maxQty}
                                value={c.qty}
                                onChange={(e) => {
                                  const next = Math.max(
                                    1,
                                    Math.min(maxQty, Number(e.target.value) || 1)
                                  );
                                  setCart((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx ? { ...row, qty: next } : row
                                    )
                                  );
                                }}
                                className="w-16 rounded border border-slate-200 px-2 py-1 text-center tabular-nums"
                              />
                            </td>
                            <td className="px-3 py-2 tabular-nums">
                              {formatInr(rate)}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">
                              {formatInr(rate * c.qty)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setCart((prev) =>
                                    prev.filter((_, rIdx) => rIdx !== idx)
                                  )
                                }
                                className="p-1 text-rose-600 hover:bg-rose-50 rounded"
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

              {/* Payment & Totals Summary */}
              <div className="grid gap-4 sm:grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Payment Mode
                    </label>
                    <select
                      value={paymentMode}
                      onChange={(e) =>
                        setPaymentMode(
                          e.target.value as "CASH" | "UPI" | "CARD" | "ONLINE"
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
                      type="number"
                      min={0}
                      max={100}
                      step="any"
                      value={discountPercent}
                      onChange={(e) => setDiscountPercent(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 tabular-nums"
                    />
                  </div>
                </div>

                <div className="space-y-1 text-right tabular-nums">
                  <p className="text-slate-600">
                    Subtotal: <strong>{formatInr(billCalculations.subtotal)}</strong>
                  </p>
                  {billCalculations.discountAmount > 0 && (
                    <p className="text-rose-600">
                      Discount ({discountPercent}%): -
                      {formatInr(billCalculations.discountAmount)}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Incl. Taxable {formatInr(billCalculations.taxableAmount)} · CGST{" "}
                    {formatInr(billCalculations.cgstAmount)} · SGST{" "}
                    {formatInr(billCalculations.sgstAmount)}
                  </p>
                  <p className="text-lg font-bold text-slate-900">
                    Grand Total: {formatInr(billCalculations.grandTotal)}
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBillingModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-700"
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
