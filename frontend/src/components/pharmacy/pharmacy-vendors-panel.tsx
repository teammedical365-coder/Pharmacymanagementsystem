"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  Search,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import type { VendorRecord } from "./pharmacy-types";

export function PharmacyVendorsPanel() {
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [vendorName, setVendorName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");
  const [dlNumber, setDlNumber] = useState("");
  const [address, setAddress] = useState("");
  const [status, setStatus] = useState<"ACTIVE" | "INACTIVE">("ACTIVE");

  async function fetchVendors() {
    setLoading(true);
    try {
      const res = await apiFetch<{ ok?: boolean; vendors?: VendorRecord[] }>(
        "/api/v1/pharmacy/vendors"
      );
      if (res.ok && res.data?.ok) {
        setVendors(res.data.vendors ?? []);
      }
    } catch {
      setErrorMsg("Unable to load vendors.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ ok?: boolean; vendors?: VendorRecord[] }>(
          "/api/v1/pharmacy/vendors"
        );
        if (active && res.ok && res.data?.ok) {
          setVendors(res.data.vendors ?? []);
        }
      } catch {
        if (active) setErrorMsg("Unable to load vendors.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function openAddModal() {
    setEditingId(null);
    setVendorName("");
    setContactPerson("");
    setPhone("");
    setGstin("");
    setDlNumber("");
    setAddress("");
    setStatus("ACTIVE");
    setErrorMsg(null);
    setModalOpen(true);
  }

  function openEditModal(v: VendorRecord) {
    setEditingId(v.id);
    setVendorName(v.vendorName);
    setContactPerson(v.contactPerson || "");
    setPhone(v.phone || "");
    setGstin(v.gstin || "");
    setDlNumber(v.dlNumber || "");
    setAddress(v.address || "");
    setStatus(v.status);
    setErrorMsg(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const path = editingId
        ? `/api/v1/pharmacy/vendors/${editingId}`
        : "/api/v1/pharmacy/vendors";
      const method = editingId ? "PUT" : "POST";

      const res = await apiFetch<{ ok?: boolean; error?: string }>(path, {
        method,
        body: JSON.stringify({
          vendorName: vendorName.trim(),
          contactPerson: contactPerson.trim(),
          phone: phone.trim(),
          gstin: gstin.trim().toUpperCase(),
          dlNumber: dlNumber.trim().toUpperCase(),
          address: address.trim(),
          status,
        }),
      });

      if (!res.ok || !res.data?.ok) {
        setErrorMsg(res.data?.error ?? "Unable to save vendor.");
        setSaving(false);
        return;
      }

      setModalOpen(false);
      setSuccessMsg(
        editingId ? "Vendor updated successfully." : "Vendor added successfully."
      );
      await fetchVendors();
    } catch {
      setErrorMsg("Network error saving vendor.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(v: VendorRecord) {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        `/api/v1/pharmacy/vendors/${v.id}`,
        { method: "DELETE" }
      );
      if (!res.ok || !res.data?.ok) {
        setErrorMsg(res.data?.error ?? "Unable to delete vendor.");
        return;
      }
      setSuccessMsg(`Removed vendor ${v.vendorName}.`);
      await fetchVendors();
    } catch {
      setErrorMsg("Network error deleting vendor.");
    }
  }

  const filtered = vendors.filter((v) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      v.vendorName.toLowerCase().includes(q) ||
      (v.gstin || "").toLowerCase().includes(q) ||
      (v.phone || "").toLowerCase().includes(q) ||
      (v.contactPerson || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="pharmacy-management-container space-y-6">
      {/* Header */}
      <div className="pharmacy-header">
        <div>
          <h1>Manage Vendors & Suppliers</h1>
          <p className="text-xs text-slate-500 mt-1">
            Maintain distributor GSTINs, Drug License numbers, and Smart PDF column profiles.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" />
          Add Vendor
        </button>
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

      {/* Search Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="relative w-full max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendors by name, GSTIN, or phone..."
            className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </div>
        <span className="text-xs font-medium text-slate-500 tabular-nums">
          {filtered.length} vendor(s)
        </span>
      </div>

      {/* Vendors Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading vendors...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Truck className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              No vendors added yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Add your pharmacy wholesalers so purchase GRNs and PDF imports link cleanly.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Vendor Name</th>
                  <th className="px-5 py-3">Contact</th>
                  <th className="px-5 py-3">GSTIN / DL No</th>
                  <th className="px-5 py-3">Smart PDF Profile</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((v) => {
                  const learnedCols = Object.keys(
                    v.invoiceFormatProfile?.columnMappings || {}
                  ).length;
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {v.vendorName}
                        </p>
                        {v.address && (
                          <p className="text-[11px] text-slate-500 truncate max-w-[220px]">
                            {v.address}
                          </p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        <p>{v.contactPerson || "—"}</p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {v.phone || "—"}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-[11.5px] text-slate-700">
                        <p>GST: {v.gstin || "Not set"}</p>
                        <p className="text-slate-500">
                          DL: {v.dlNumber || "Not set"}
                        </p>
                      </td>
                      <td className="px-5 py-3.5">
                        {learnedCols > 0 ? (
                          <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
                            {learnedCols} mapped cols (
                            {v.invoiceFormatProfile?.confirmedCount || 1}x)
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Auto-detect on import
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            v.status === "ACTIVE"
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-slate-100 text-slate-600 border border-slate-200"
                          }`}
                        >
                          {v.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(v)}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            title="Edit vendor"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(v)}
                            className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                            title="Delete vendor"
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

      {/* Add / Edit Vendor Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-bold text-slate-900">
                {editingId ? "Edit Vendor" : "Add New Vendor / Supplier"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-4 p-5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Vendor / Wholesaler Name *
                </label>
                <input
                  required
                  type="text"
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  placeholder="e.g., Apollo Med Distributors Pvt Ltd"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Contact Person
                  </label>
                  <input
                    type="text"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    10-Digit Phone
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                    placeholder="9876543210"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    GSTIN (15 chars)
                  </label>
                  <input
                    type="text"
                    maxLength={15}
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Drug License No.
                  </label>
                  <input
                    type="text"
                    value={dlNumber}
                    onChange={(e) => setDlNumber(e.target.value.toUpperCase())}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as "ACTIVE" | "INACTIVE")
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="INACTIVE">INACTIVE</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {editingId ? "Save Changes" : "Create Vendor"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
