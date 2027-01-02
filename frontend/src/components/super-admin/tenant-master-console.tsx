"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Edit3,
  Loader2,
  Palette,
  Plus,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { cn, formatDateTime } from "@/lib/utils";
import { formatInr, formatShortDate } from "@/lib/hostname-resolver";
import type { TenantModuleKey, TenantModules } from "@/lib/auth";
import { BrandMark } from "@/components/ui/brand-mark";
import { StatusBadge } from "@/components/ui/status-badge";
import { TenantPortalPill } from "@/components/ui/tenant-portal-pill";
import { resolveExternalCustomDomain } from "@/lib/hostname-resolver";
import { WebsiteSyncAdminTab } from "@/components/super-admin/website-sync-admin-tab";

export interface TenantDetailBranch {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  isMainBranch: boolean;
  status: "ACTIVE" | "SUSPENDED" | "LOCKED";
  pharmacyRegistrationNumber?: string;
  gstin: string;
  stateCode: string;
  drugLicense20B: string;
  drugLicense21B: string;
  address: string;
  phone: string;
  staffCount?: number;
  inventoryCount?: number;
  lowStockCount?: number;
  totalBills?: number;
  totalSales?: number;
  todaySales?: number;
  createdAt: string;
}

export interface TenantDetailUser {
  id: string;
  name: string;
  email: string;
  role: "HQ_ADMIN" | "BRANCH_MANAGER" | "PHARMACIST" | "CASHIER";
  branchId: string | null;
  branchName: string | null;
  branchCode: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface TenantDetailPayload {
  tenant: {
    id: string;
    name: string;
    slug: string;
    subdomain: string;
    customDomain: string | null;
    status: "ACTIVE" | "SUSPENDED" | "LOCKED";
    lockReason: string | null;
    plan: "STARTER" | "GROWTH" | "ENTERPRISE";
    maxSubBranches: number;
    modules: TenantModules;
    branding: {
      displayName: string;
      logoUrl: string;
      primaryColor: string;
      accentColor: string;
      invoiceFooter: string;
      supportPhone: string;
    };
    createdAt: string;
    updatedAt: string;
  };
  usage: {
    subBranchCount: number;
    maxSubBranches: number;
    totalBranches: number;
  };
  branches: TenantDetailBranch[];
  users: TenantDetailUser[];
}

const MODULE_META: Array<{
  key: TenantModuleKey;
  label: string;
  description: string;
}> = [
  {
    key: "white_label",
    label: "White-Label Portal",
    description: "Custom domain, brand colors & invoice footer",
  },
  {
    key: "pos_billing",
    label: "POS Retail Billing",
    description: "Counter billing with FEFO batch & GST printing",
  },
  {
    key: "multi_branch",
    label: "Multi-Branch Network",
    description: "Central HQ visibility across pharmacy outlets",
  },
  {
    key: "stock_transfer",
    label: "Inter-Branch Stock Transfer",
    description: "Outlet stock indents and FEFO dispatches",
  },
  {
    key: "gst_reports",
    label: "GST Compliance Reports",
    description: "GSTR & HSN tax summary exports",
  },
  {
    key: "whatsapp_alerts",
    label: "WhatsApp Alerts",
    description: "Digital bill sharing via WhatsApp",
  },
  {
    key: "schedule_h1_register",
    label: "Schedule H1 Register",
    description: "Schedule H1 & X prescription audit register",
  },
];

type ConsoleTab = "overview" | "outlets" | "branding" | "website-sync";

export function TenantMasterConsole({
  initialData,
}: {
  initialData: TenantDetailPayload;
}) {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<ConsoleTab>("overview");
  const [tenant, setTenant] = useState(initialData.tenant);
  const [usage, setUsage] = useState(initialData.usage);
  const [branches, setBranches] = useState(initialData.branches);
  const [users, setUsers] = useState(initialData.users);

  // Overview: Subscription & Modules state
  const [plan, setPlan] = useState(initialData.tenant.plan);
  const [maxSubBranches, setMaxSubBranches] = useState(
    initialData.tenant.maxSubBranches
  );
  const [savingSub, setSavingSub] = useState(false);
  const [subFeedback, setSubFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [modules, setModules] = useState<TenantModules>(
    initialData.tenant.modules
  );
  const [savingModuleKey, setSavingModuleKey] = useState<TenantModuleKey | null>(
    null
  );
  const [moduleFeedback, setModuleFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // White-Label Branding Tab state
  const [brandDisplayName, setBrandDisplayName] = useState(
    initialData.tenant.branding.displayName
  );
  const [brandLogoUrl, setBrandLogoUrl] = useState(
    initialData.tenant.branding.logoUrl
  );
  const [brandPrimaryColor, setBrandPrimaryColor] = useState(
    initialData.tenant.branding.primaryColor
  );
  const [brandAccentColor, setBrandAccentColor] = useState(
    initialData.tenant.branding.accentColor
  );
  const [brandSupportPhone, setBrandSupportPhone] = useState(
    initialData.tenant.branding.supportPhone
  );
  const [brandInvoiceFooter, setBrandInvoiceFooter] = useState(
    initialData.tenant.branding.invoiceFooter
  );
  const [brandCustomDomain, setBrandCustomDomain] = useState(
    initialData.tenant.customDomain ?? ""
  );
  const [brandWhiteLabelEnabled, setBrandWhiteLabelEnabled] = useState(
    Boolean(initialData.tenant.modules.white_label)
  );
  const [savingBranding, setSavingBranding] = useState(false);
  const [brandingFeedback, setBrandingFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Status Kill-Switch & Delete Tenant Modals
  const [statusModalTarget, setStatusModalTarget] = useState<
    "SUSPENDED" | "LOCKED" | null
  >(null);
  const [lockReasonInput, setLockReasonInput] = useState("");
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingTenant, setDeletingTenant] = useState(false);

  // Global feedback / impersonation
  const [impersonatingKey, setImpersonatingKey] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Sub-Outlets & Staff state
  const [updatingBranchId, setUpdatingBranchId] = useState<string | null>(null);
  const [outletFeedback, setOutletFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [outletModalOpen, setOutletModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] =
    useState<TenantDetailBranch | null>(null);
  const [oName, setOName] = useState("");
  const [oCode, setOCode] = useState("");
  const [oPhone, setOPhone] = useState("");
  const [oAddress, setOAddress] = useState("");
  const [oPharmacyRegNo, setOPharmacyRegNo] = useState("");
  const [oGstin, setOGstin] = useState("");
  const [oDl20B, setODl20B] = useState("");
  const [oDl21B, setODl21B] = useState("");
  const [oOverrideQuota, setOOverrideQuota] = useState(false);
  const [mgrName, setMgrName] = useState("");
  const [mgrEmail, setMgrEmail] = useState("");
  const [mgrPassword, setMgrPassword] = useState("");
  const [mgrRole, setMgrRole] = useState<
    "BRANCH_MANAGER" | "PHARMACIST" | "CASHIER"
  >("BRANCH_MANAGER");
  const [savingOutlet, setSavingOutlet] = useState(false);
  const [outletModalError, setOutletModalError] = useState<string | null>(null);

  const [staffSearch, setStaffSearch] = useState("");
  const [staffBranchFilter, setStaffBranchFilter] = useState("ALL");
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<TenantDetailUser | null>(null);
  const [sName, setSName] = useState("");
  const [sEmail, setSEmail] = useState("");
  const [sPassword, setSPassword] = useState("");
  const [sRole, setSRole] = useState<
    "HQ_ADMIN" | "BRANCH_MANAGER" | "PHARMACIST" | "CASHIER"
  >("BRANCH_MANAGER");
  const [sBranchId, setSBranchId] = useState("");
  const [savingStaff, setSavingStaff] = useState(false);
  const [staffModalError, setStaffModalError] = useState<string | null>(null);
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);

  async function refreshTenantDetail() {
    const res = await apiFetch<TenantDetailPayload & { ok?: boolean }>(
      `/api/v1/super-admin/tenants/${tenant.id}`,
      { method: "GET", credentials: "include" }
    );
    if (res.ok && res.data) {
      setTenant(res.data.tenant);
      setUsage(res.data.usage);
      setBranches(res.data.branches);
      setUsers(res.data.users);
      setPlan(res.data.tenant.plan);
      setMaxSubBranches(res.data.tenant.maxSubBranches);
      setModules(res.data.tenant.modules);
      setBrandDisplayName(res.data.tenant.branding.displayName);
      setBrandLogoUrl(res.data.tenant.branding.logoUrl);
      setBrandPrimaryColor(res.data.tenant.branding.primaryColor);
      setBrandAccentColor(res.data.tenant.branding.accentColor);
      setBrandSupportPhone(res.data.tenant.branding.supportPhone);
      setBrandInvoiceFooter(res.data.tenant.branding.invoiceFooter);
      setBrandCustomDomain(res.data.tenant.customDomain ?? "");
      setBrandWhiteLabelEnabled(Boolean(res.data.tenant.modules.white_label));
    }
  }

  async function handleSaveSubscription(e: FormEvent) {
    e.preventDefault();
    setSavingSub(true);
    setSubFeedback(null);

    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        `/api/v1/super-admin/tenants/${tenant.id}/subscription`,
        {
          method: "PATCH",
          credentials: "include",
          body: JSON.stringify({
            plan,
            maxSubBranches: Number(maxSubBranches),
          }),
        }
      );

      if (!res.ok || !res.data?.ok) {
        setSubFeedback({
          type: "error",
          text: res.data?.error ?? "Failed to update subscription settings.",
        });
        setSavingSub(false);
        return;
      }

      setSubFeedback({
        type: "success",
        text: "Subscription & outlet quota saved.",
      });
      await refreshTenantDetail();
    } catch {
      setSubFeedback({
        type: "error",
        text: "Network error while saving settings.",
      });
    } finally {
      setSavingSub(false);
    }
  }

  async function handleToggleModule(key: TenantModuleKey) {
    const previousValue = modules[key];
    const nextValue = !previousValue;

    setModules((prev) => ({ ...prev, [key]: nextValue }));
    if (key === "white_label") {
      setBrandWhiteLabelEnabled(nextValue);
    }
    setSavingModuleKey(key);
    setModuleFeedback(null);

    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        `/api/v1/super-admin/tenants/${tenant.id}/modules`,
        {
          method: "PATCH",
          credentials: "include",
          body: JSON.stringify({ [key]: nextValue }),
        }
      );

      if (!res.ok || !res.data?.ok) {
        setModules((prev) => ({ ...prev, [key]: previousValue }));
        if (key === "white_label") {
          setBrandWhiteLabelEnabled(previousValue);
        }
        setModuleFeedback({
          type: "error",
          text: res.data?.error ?? "Failed to update module.",
        });
        return;
      }

      setModuleFeedback({
        type: "success",
        text: `${key.replace(/_/g, " ")} ${nextValue ? "enabled" : "disabled"}.`,
      });
      await refreshTenantDetail();
    } catch {
      setModules((prev) => ({ ...prev, [key]: previousValue }));
      setModuleFeedback({
        type: "error",
        text: "Network error while updating module.",
      });
    } finally {
      setSavingModuleKey(null);
    }
  }

  async function handleSaveBranding(e: FormEvent) {
    e.preventDefault();
    setSavingBranding(true);
    setBrandingFeedback(null);

    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        `/api/v1/super-admin/tenants/${tenant.id}/branding`,
        {
          method: "PATCH",
          credentials: "include",
          body: JSON.stringify({
            displayName: brandDisplayName.trim(),
            logoUrl: brandLogoUrl.trim(),
            primaryColor: brandPrimaryColor,
            accentColor: brandAccentColor,
            supportPhone: brandSupportPhone.trim(),
            invoiceFooter: brandInvoiceFooter.trim(),
            whiteLabelEnabled: brandWhiteLabelEnabled,
            customDomain: brandCustomDomain.trim() || null,
          }),
        }
      );

      if (!res.ok || !res.data?.ok) {
        setBrandingFeedback({
          type: "error",
          text: res.data?.error ?? "Failed to save white-label branding.",
        });
        setSavingBranding(false);
        return;
      }

      setBrandingFeedback({
        type: "success",
        text: "White-label branding & custom domain updated cleanly.",
      });
      await refreshTenantDetail();
    } catch {
      setBrandingFeedback({
        type: "error",
        text: "Network error while saving branding.",
      });
    } finally {
      setSavingBranding(false);
    }
  }

  async function handleChangeTenantStatus(
    nextStatus: "ACTIVE" | "SUSPENDED" | "LOCKED",
    reason?: string
  ) {
    setUpdatingStatus(true);
    setStatusError(null);

    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        `/api/v1/super-admin/tenants/${tenant.id}/status`,
        {
          method: "PATCH",
          credentials: "include",
          body: JSON.stringify({
            status: nextStatus,
            lockReason: nextStatus === "ACTIVE" ? null : reason,
          }),
        }
      );

      if (!res.ok || !res.data?.ok) {
        setStatusError(res.data?.error ?? "Failed to update status.");
        setUpdatingStatus(false);
        return;
      }

      setStatusModalTarget(null);
      setLockReasonInput("");
      await refreshTenantDetail();
    } catch {
      setStatusError("Network error while updating tenant status.");
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleBranchStatusChange(
    branchId: string,
    nextStatus: "ACTIVE" | "SUSPENDED" | "LOCKED"
  ) {
    setUpdatingBranchId(branchId);
    setOutletFeedback(null);

    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        `/api/v1/super-admin/tenants/${tenant.id}/branches/${branchId}/status`,
        {
          method: "PATCH",
          credentials: "include",
          body: JSON.stringify({ status: nextStatus }),
        }
      );

      if (!res.ok || !res.data?.ok) {
        setOutletFeedback({
          type: "error",
          text: res.data?.error ?? "Failed to update outlet status.",
        });
        setUpdatingBranchId(null);
        return;
      }

      setOutletFeedback({
        type: "success",
        text: `Outlet status updated to ${nextStatus}.`,
      });
      await refreshTenantDetail();
    } catch {
      setOutletFeedback({
        type: "error",
        text: "Network error while updating outlet status.",
      });
    } finally {
      setUpdatingBranchId(null);
    }
  }

  async function handleImpersonate(branchId?: string) {
    const key = branchId ?? "HQ";
    setImpersonatingKey(key);
    setGlobalError(null);

    try {
      const res = await apiFetch<{
        ok?: boolean;
        redirectTo?: string;
        error?: string;
      }>("/api/v1/super-admin/impersonate", {
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          tenantId: tenant.id,
          ...(branchId ? { branchId } : {}),
        }),
      });

      if (!res.ok || !res.data?.ok) {
        setGlobalError(res.data?.error ?? "Unable to start impersonation.");
        setImpersonatingKey(null);
        return;
      }

      window.location.assign(
        res.data.redirectTo ?? (branchId ? "/branch" : "/hq")
      );
    } catch {
      setGlobalError("Network error while launching support session.");
      setImpersonatingKey(null);
    }
  }

  async function handleDeleteTenant() {
    setDeletingTenant(true);
    setGlobalError(null);
    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        `/api/v1/super-admin/tenants/${tenant.id}`,
        { method: "DELETE", credentials: "include" }
      );
      if (!res.ok || !res.data?.ok) {
        setGlobalError(res.data?.error ?? "Unable to delete tenant.");
        setDeletingTenant(false);
        setDeleteConfirmOpen(false);
        return;
      }
      router.push("/super-admin/tenants");
    } catch {
      setGlobalError("Network error while deleting tenant.");
      setDeletingTenant(false);
      setDeleteConfirmOpen(false);
    }
  }

  function openCreateOutletModal() {
    setEditingBranch(null);
    setOName("");
    setOCode(`BR-0${branches.length + 1}`);
    setOPhone("");
    setOAddress("");
    setOPharmacyRegNo("");
    setOGstin("");
    setODl20B("");
    setODl21B("");
    setOOverrideQuota(usage.subBranchCount >= usage.maxSubBranches);
    setMgrName("");
    setMgrEmail("");
    setMgrPassword("");
    setMgrRole("BRANCH_MANAGER");
    setOutletModalError(null);
    setOutletModalOpen(true);
  }

  function openEditOutletModal(b: TenantDetailBranch) {
    setEditingBranch(b);
    setOName(b.name);
    setOCode(b.code);
    setOPhone(b.phone || "");
    setOAddress(b.address || "");
    setOPharmacyRegNo(b.pharmacyRegistrationNumber || "");
    setOGstin(b.gstin || "");
    setODl20B(b.drugLicense20B || "");
    setODl21B(b.drugLicense21B || "");
    setOOverrideQuota(false);
    setOutletModalError(null);
    setOutletModalOpen(true);
  }

  async function handleSaveOutlet(e: FormEvent) {
    e.preventDefault();
    setSavingOutlet(true);
    setOutletModalError(null);
    setOutletFeedback(null);

    try {
      const cleanGstin = oGstin.trim().toUpperCase();
      if (editingBranch) {
        const res = await apiFetch<{ ok?: boolean; error?: string }>(
          `/api/v1/super-admin/tenants/${tenant.id}/branches/${editingBranch.id}`,
          {
            method: "PUT",
            credentials: "include",
            body: JSON.stringify({
              name: oName.trim(),
              code: oCode.trim().toUpperCase(),
              phone: oPhone.trim(),
              address: oAddress.trim(),
              pharmacyRegistrationNumber: oPharmacyRegNo.trim(),
              gstin: cleanGstin,
              drugLicense20B: oDl20B.trim().toUpperCase(),
              drugLicense21B: oDl21B.trim().toUpperCase(),
            }),
          }
        );

        if (!res.ok || !res.data?.ok) {
          setOutletModalError(res.data?.error ?? "Unable to update outlet.");
          setSavingOutlet(false);
          return;
        }
        setOutletFeedback({
          type: "success",
          text: `Updated outlet "${oName.trim()}".`,
        });
      } else {
        const res = await apiFetch<{ ok?: boolean; error?: string }>(
          `/api/v1/super-admin/tenants/${tenant.id}/branches`,
          {
            method: "POST",
            credentials: "include",
            body: JSON.stringify({
              name: oName.trim(),
              code: oCode.trim().toUpperCase(),
              phone: oPhone.trim(),
              address: oAddress.trim(),
              pharmacyRegistrationNumber: oPharmacyRegNo.trim(),
              gstin: cleanGstin,
              drugLicense20B: oDl20B.trim().toUpperCase(),
              drugLicense21B: oDl21B.trim().toUpperCase(),
              overrideQuota: oOverrideQuota,
              managerName: mgrName.trim() || undefined,
              managerEmail: mgrEmail.trim().toLowerCase() || undefined,
              managerPassword: mgrPassword || undefined,
              managerRole: mgrRole,
            }),
          }
        );

        if (!res.ok || !res.data?.ok) {
          setOutletModalError(
            res.data?.error ?? "Unable to create sub-outlet."
          );
          setSavingOutlet(false);
          return;
        }
        setOutletFeedback({
          type: "success",
          text: `Created sub-outlet "${oName.trim()}".`,
        });
      }

      setOutletModalOpen(false);
      await refreshTenantDetail();
    } catch {
      setOutletModalError("Network error while saving outlet.");
    } finally {
      setSavingOutlet(false);
    }
  }

  function openAddStaffModal() {
    setEditingUser(null);
    setSName("");
    setSEmail("");
    setSPassword("");
    setSRole("BRANCH_MANAGER");
    setSBranchId(branches[0]?.id ?? "");
    setStaffModalError(null);
    setStaffModalOpen(true);
  }

  function openEditStaffModal(u: TenantDetailUser) {
    setEditingUser(u);
    setSName(u.name);
    setSEmail(u.email);
    setSPassword("");
    setSRole(u.role);
    setSBranchId(u.branchId ?? branches[0]?.id ?? "");
    setStaffModalError(null);
    setStaffModalOpen(true);
  }

  async function handleSaveStaff(e: FormEvent) {
    e.preventDefault();
    setSavingStaff(true);
    setStaffModalError(null);
    setOutletFeedback(null);

    try {
      if (editingUser) {
        const res = await apiFetch<{ ok?: boolean; error?: string }>(
          `/api/v1/super-admin/tenants/${tenant.id}/users/${editingUser.id}`,
          {
            method: "PATCH",
            credentials: "include",
            body: JSON.stringify({
              name: sName.trim(),
              role: sRole,
              branchId: sBranchId || null,
              ...(sPassword ? { newPassword: sPassword } : {}),
            }),
          }
        );

        if (!res.ok || !res.data?.ok) {
          setStaffModalError(res.data?.error ?? "Unable to update user.");
          setSavingStaff(false);
          return;
        }
        setOutletFeedback({
          type: "success",
          text: `Updated staff account "${sName.trim()}".`,
        });
      } else {
        const res = await apiFetch<{ ok?: boolean; error?: string }>(
          `/api/v1/super-admin/tenants/${tenant.id}/users`,
          {
            method: "POST",
            credentials: "include",
            body: JSON.stringify({
              name: sName.trim(),
              email: sEmail.trim().toLowerCase(),
              password: sPassword,
              role: sRole,
              branchId: sBranchId || null,
            }),
          }
        );

        if (!res.ok || !res.data?.ok) {
          setStaffModalError(res.data?.error ?? "Unable to create user.");
          setSavingStaff(false);
          return;
        }
        setOutletFeedback({
          type: "success",
          text: `Created staff login "${sEmail.trim().toLowerCase()}".`,
        });
      }

      setStaffModalOpen(false);
      await refreshTenantDetail();
    } catch {
      setStaffModalError("Network error while saving user.");
    } finally {
      setSavingStaff(false);
    }
  }

  async function handleToggleUserActive(u: TenantDetailUser) {
    setTogglingUserId(u.id);
    setOutletFeedback(null);
    try {
      const res = await apiFetch<{ ok?: boolean; error?: string }>(
        `/api/v1/super-admin/tenants/${tenant.id}/users/${u.id}`,
        {
          method: "PATCH",
          credentials: "include",
          body: JSON.stringify({ isActive: !u.isActive }),
        }
      );
      if (!res.ok || !res.data?.ok) {
        setOutletFeedback({
          type: "error",
          text: res.data?.error ?? "Unable to toggle user status.",
        });
        return;
      }
      setOutletFeedback({
        type: "success",
        text: `${u.name} marked ${!u.isActive ? "Active" : "Inactive"}.`,
      });
      await refreshTenantDetail();
    } catch {
      setOutletFeedback({
        type: "error",
        text: "Network error toggling user status.",
      });
    } finally {
      setTogglingUserId(null);
    }
  }

  const quotaPct =
    usage.maxSubBranches > 0
      ? Math.min(
          Math.round((usage.subBranchCount / usage.maxSubBranches) * 100),
          100
        )
      : 0;

  const filteredUsers = users.filter((u) => {
    if (staffBranchFilter !== "ALL" && u.branchId !== staffBranchFilter) {
      return false;
    }
    const q = staffSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.role.toLowerCase().includes(q)
    );
  });

  return (
    <div className="centraladmin-page">
      <div className="centraladmin-container space-y-6">
        {/* HMS Organization Profile Hero Banner */}
        <div className="h-detail-hero-banner space-y-4">
          {/* Top Pill + Back Button */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-[11px] font-bold text-sky-700">
              <Building2 className="h-3.5 w-3.5" />
              <span>Organization Profile</span>
            </span>

            <Link
              href="/super-admin/tenants"
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1 text-xs font-bold text-slate-700 shadow-2xs hover:bg-slate-50 hover:text-slate-950"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Tenants</span>
            </Link>
          </div>

          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-4 min-w-0">
              <BrandMark
                displayName={tenant.branding.displayName}
                logoUrl={tenant.branding.logoUrl}
                size="lg"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 truncate">
                    {tenant.name}
                  </h1>
                  <StatusBadge value={tenant.plan} showDot={false} />
                  <StatusBadge value={tenant.status} />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <TenantPortalPill
                    slug={tenant.slug || tenant.subdomain}
                    customDomain={tenant.customDomain}
                  />
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                    {usage.totalBranches} outlet(s)
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {tenant.status === "ACTIVE" ? (
                <button
                  type="button"
                  disabled={impersonatingKey === "HQ"}
                  onClick={() => void handleImpersonate()}
                  className="cad-btn-primary"
                >
                  {impersonatingKey === "HQ" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UserCheck className="h-3.5 w-3.5" />
                  )}
                  <span>Impersonate HQ</span>
                </button>
              ) : null}

              {tenant.status !== "ACTIVE" ? (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => void handleChangeTenantStatus("ACTIVE")}
                  className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  Reactivate Tenant
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusError(null);
                      setLockReasonInput("");
                      setStatusModalTarget("SUSPENDED");
                    }}
                    className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-800 hover:bg-amber-100"
                  >
                    Suspend
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStatusError(null);
                      setLockReasonInput("");
                      setStatusModalTarget("LOCKED");
                    }}
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                  >
                    Lock Account
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                title="Delete Tenant"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>

          {tenant.status !== "ACTIVE" && tenant.lockReason ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <span className="font-semibold">
                  {tenant.status} Reason:
                </span>{" "}
                {tenant.lockReason}
              </div>
            </div>
          ) : null}

          {globalError ? (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{globalError}</span>
            </div>
          ) : null}
        </div>

        {/* HMS Multi-Colored Pill Tab Bar */}
        <div className="cad-tabs-scroll-wrapper">
          {(
            [
              {
                id: "overview",
                label: "Overview & Controls",
                theme: "tab-theme-blue",
              },
              {
                id: "outlets",
                label: `Sub-Outlets & Staff (${branches.length})`,
                theme: "tab-theme-teal",
              },
              {
                id: "branding",
                label: "White-Label Branding",
                theme: "tab-theme-purple",
              },
              {
                id: "website-sync",
                label: "Website Sync",
                theme: "tab-theme-teal",
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "cad-tab-pill",
                tab.theme,
                activeTab === tab.id && "active"
              )}
            >
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* TAB 1: OVERVIEW & CONTROLS */}
        {activeTab === "overview" ? (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleSaveSubscription}
                className="space-y-5 rounded-[18px] border border-[#dbeafe] bg-white p-6 shadow-xs lg:col-span-8"
              >
                <div>
                  <h2 className="text-sm font-semibold text-slate-950">
                    Subscription & Outlet Quota
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Configure organization tier and maximum sub-outlet allowance.
                  </p>
                </div>

                {subFeedback ? (
                  <div
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs",
                      subFeedback.type === "success"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-rose-200 bg-rose-50 text-rose-700"
                    )}
                  >
                    {subFeedback.type === "success" ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0" />
                    )}
                    <span>{subFeedback.text}</span>
                  </div>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Subscription Plan
                    </label>
                    <select
                      value={plan}
                      onChange={(e) =>
                        setPlan(
                          e.target.value as "STARTER" | "GROWTH" | "ENTERPRISE"
                        )
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                    >
                      <option value="STARTER">Starter</option>
                      <option value="GROWTH">Growth</option>
                      <option value="ENTERPRISE">Enterprise</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Max Sub-Outlets Quota
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={maxSubBranches}
                      onChange={(e) =>
                        setMaxSubBranches(Number(e.target.value))
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end border-t border-slate-100 pt-4">
                  <button
                    type="submit"
                    disabled={savingSub}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-medium text-white hover:opacity-95 disabled:opacity-60"
                  >
                    {savingSub ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span>Save Subscription</span>
                  </button>
                </div>
              </form>

              <div className="space-y-4 lg:col-span-4">
                <div className="rounded-[18px] border border-[#dbeafe] bg-white p-6 shadow-xs space-y-4">
                  <h3 className="text-sm font-bold text-slate-950">
                    Sub-Outlet Capacity
                  </h3>
                  <div>
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="text-slate-500">Allocated Outlets</span>
                      <span className="font-semibold tabular-nums text-slate-950">
                        {usage.subBranchCount} / {usage.maxSubBranches}
                      </span>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-blue-600 transition-all"
                        style={{ width: `${quotaPct}%` }}
                      />
                    </div>
                  </div>
                  <p className="text-xs text-slate-500">
                    Total outlets including Main HQ:{" "}
                    <strong className="tabular-nums text-slate-900">
                      {usage.totalBranches}
                    </strong>
                  </p>
                </div>

                <div className="rounded-[18px] border border-[#dbeafe] bg-white p-6 shadow-xs space-y-2 text-xs">
                  <h3 className="text-sm font-bold text-slate-950">
                    Metadata
                  </h3>
                  <div className="flex justify-between text-slate-500 pt-1">
                    <span>Slug</span>
                    <span className="font-mono text-slate-800">
                      {tenant.slug}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-500">
                    <span>Created</span>
                    <span className="text-slate-800">
                      {formatDateTime(tenant.createdAt)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Platform Modules Section */}
            <section className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-950">
                  Enabled SaaS Modules
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Toggle platform capabilities directly for {tenant.name}.
                </p>
              </div>

              {moduleFeedback ? (
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-4 py-3 text-xs",
                    moduleFeedback.type === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  )}
                >
                  <span>{moduleFeedback.text}</span>
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {MODULE_META.map((mod) => {
                  const enabled = modules[mod.key];
                  const busy = savingModuleKey === mod.key;
                  return (
                    <div
                      key={mod.key}
                      className="flex items-center justify-between gap-4 rounded-[16px] border border-[#dbeafe] bg-white p-4 shadow-2xs transition hover:border-blue-300"
                    >
                      <div>
                        <p className="text-xs font-semibold text-slate-950">
                          {mod.label}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {mod.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleToggleModule(mod.key)}
                        aria-label={`Toggle ${mod.label}`}
                        className={cn(
                          "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition",
                          enabled
                            ? "bg-[var(--brand-primary)]"
                            : "bg-slate-200",
                          busy ? "opacity-60" : ""
                        )}
                      >
                        <span
                          className={cn(
                            "inline-block h-5 w-5 rounded-full bg-white shadow-2xs transition-transform",
                            enabled ? "translate-x-5" : "translate-x-0"
                          )}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : null}

        {/* TAB 2: SUB-OUTLETS & STAFF */}
        {activeTab === "outlets" ? (
          <div className="space-y-6">
            {outletFeedback ? (
              <div
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-4 py-3 text-xs",
                  outletFeedback.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                )}
              >
                {outletFeedback.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{outletFeedback.text}</span>
              </div>
            ) : null}

            {/* Outlets Table */}
            <section className="h-detail-table-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 bg-white">
                <div>
                  <h2 className="text-sm font-bold text-slate-950">
                    Pharmacy Outlets ({branches.length})
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                    Sub-outlet quota: {usage.subBranchCount} /{" "}
                    {usage.maxSubBranches} used
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openCreateOutletModal}
                  className="cad-btn-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Sub-Outlet</span>
                </button>
              </div>

              {branches.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <Building2 className="mx-auto h-7 w-7 text-slate-300" />
                  <p className="mt-2 text-xs font-medium text-slate-600">
                    No outlets configured yet.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="h-detail-staff-table w-full text-left text-xs">
                    <thead>
                      <tr>
                        <th className="px-5 py-3">Outlet</th>
                        <th className="px-5 py-3">GSTIN / Licenses</th>
                        <th className="px-5 py-3">Staff & Stock</th>
                        <th className="px-5 py-3">Live Sales</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {branches.map((b) => (
                        <tr key={b.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-4">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-semibold text-slate-900">
                                {b.code}
                              </span>
                              <span className="font-semibold text-slate-950">
                                {b.name}
                              </span>
                              {b.isMainBranch ? (
                                <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800 border border-teal-200">
                                  Main HQ
                                </span>
                              ) : (
                                <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 border border-sky-200">
                                  Sub-Outlet
                                </span>
                              )}
                            </div>
                            {b.phone || b.address ? (
                              <p className="mt-1 text-[11px] text-slate-500">
                                {[b.phone, b.address].filter(Boolean).join(" · ")}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-5 py-4 font-mono text-[11px] text-slate-600">
                            <div>
                              Reg No:{" "}
                              {b.pharmacyRegistrationNumber || "Not configured"}
                            </div>
                            <div>GST: {b.gstin || "Not configured"}</div>
                            <div>
                              DL 20/20B: {b.drugLicense20B || "—"} · DL 21/21B:{" "}
                              {b.drugLicense21B || "—"}
                            </div>
                          </td>
                          <td className="px-5 py-4 tabular-nums text-slate-700">
                            <div className="font-medium">
                              {b.staffCount ?? 0} staff
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {b.inventoryCount ?? 0} SKUs (
                              {b.lowStockCount ?? 0} low)
                            </div>
                          </td>
                          <td className="px-5 py-4 tabular-nums">
                            <div className="font-semibold text-emerald-700">
                              Today {formatInr(b.todaySales ?? 0)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Total {formatInr(b.totalSales ?? 0)} (
                              {b.totalBills ?? 0} bills)
                            </div>
                          </td>
                          <td className="px-5 py-4">
                            <StatusBadge value={b.status} />
                          </td>
                          <td className="px-5 py-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditOutletModal(b)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                                title="Edit outlet"
                              >
                                <Edit3 className="h-3 w-3" />
                                <span>Edit</span>
                              </button>

                              <select
                                aria-label={`Status for ${b.code}`}
                                disabled={updatingBranchId === b.id}
                                value={b.status}
                                onChange={(e) =>
                                  void handleBranchStatusChange(
                                    b.id,
                                    e.target.value as
                                      | "ACTIVE"
                                      | "SUSPENDED"
                                      | "LOCKED"
                                  )
                                }
                                className="rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-700"
                              >
                                <option value="ACTIVE">Active</option>
                                <option value="SUSPENDED">Suspended</option>
                                <option value="LOCKED">Locked</option>
                              </select>

                              {tenant.status === "ACTIVE" &&
                              b.status === "ACTIVE" ? (
                                <button
                                  type="button"
                                  disabled={impersonatingKey === b.id}
                                  onClick={() => void handleImpersonate(b.id)}
                                  className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  {impersonatingKey === b.id
                                    ? "Opening..."
                                    : "Impersonate Branch"}
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Staff & Users Section */}
            <section className="h-detail-table-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 bg-white">
                <div>
                  <h2 className="text-sm font-bold text-slate-950">
                    Staff &amp; Users ({users.length})
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Assign outlet managers, pharmacists, cashiers, or HQ admins.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={staffSearch}
                      onChange={(e) => setStaffSearch(e.target.value)}
                      placeholder="Filter users..."
                      className="rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <select
                    value={staffBranchFilter}
                    onChange={(e) => setStaffBranchFilter(e.target.value)}
                    aria-label="Filter users by branch"
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <option value="ALL">All Outlets</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={openAddStaffModal}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Add Staff</span>
                  </button>
                </div>
              </div>

              {filteredUsers.length === 0 ? (
                <div className="px-6 py-10 text-center text-xs text-slate-500">
                  No staff accounts match your filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="h-detail-staff-table w-full text-left text-xs">
                    <thead>
                      <tr>
                        <th className="px-5 py-3">User</th>
                        <th className="px-5 py-3">Role</th>
                        <th className="px-5 py-3">Assigned Outlet</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3">Last Login</th>
                        <th className="px-5 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50/60">
                          <td className="px-5 py-3.5">
                            <div className="font-semibold text-slate-950">
                              {u.name}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {u.email}
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={cn(
                                "inline-block rounded-md border px-2 py-0.5 text-[10.5px] font-extrabold uppercase tracking-wide",
                                u.role === "HQ_ADMIN"
                                  ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                                  : u.role === "BRANCH_MANAGER"
                                    ? "border-blue-200 bg-blue-50 text-blue-700"
                                    : u.role === "PHARMACIST"
                                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                      : "border-amber-200 bg-amber-50 text-amber-800"
                              )}
                            >
                              {u.role.replace(/_/g, " ")}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-slate-600">
                            {u.branchCode
                              ? `${u.branchCode} · ${u.branchName}`
                              : "HQ Scope"}
                          </td>
                          <td className="px-5 py-3.5">
                            <StatusBadge
                              value={u.isActive ? "ACTIVE" : "SUSPENDED"}
                            />
                          </td>
                          <td className="px-5 py-3.5 text-slate-500">
                            {u.lastLoginAt
                              ? formatShortDate(u.lastLoginAt)
                              : "Never"}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditStaffModal(u)}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Edit / Reset
                              </button>
                              <button
                                type="button"
                                disabled={togglingUserId === u.id}
                                onClick={() => void handleToggleUserActive(u)}
                                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                {u.isActive ? "Disable" : "Activate"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        ) : null}

        {/* TAB 3: WHITE-LABEL BRANDING */}
        {activeTab === "branding" ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleSaveBranding}
              className="space-y-5 rounded-[18px] border border-[#dbeafe] bg-white p-6 text-xs shadow-xs lg:col-span-8"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-950 flex items-center gap-2">
                    <Palette className="h-4 w-4 text-[var(--brand-primary)]" />
                    <span>White-Label Portal Branding</span>
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Customize portal logo, colors, custom domain, and GST invoice footer for {tenant.name}.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setBrandWhiteLabelEnabled((prev) => !prev)
                  }
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition",
                    brandWhiteLabelEnabled
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-slate-200 bg-slate-50 text-slate-600"
                  )}
                >
                  <span>
                    White-Label:{" "}
                    {brandWhiteLabelEnabled ? "Enabled" : "Disabled"}
                  </span>
                </button>
              </div>

              {brandingFeedback ? (
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs",
                    brandingFeedback.type === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  )}
                >
                  {brandingFeedback.type === "success" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{brandingFeedback.text}</span>
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block font-medium text-slate-700">
                    Display Brand Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={brandDisplayName}
                    onChange={(e) => setBrandDisplayName(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Custom Domain (Optional)
                  </label>
                  <input
                    type="text"
                    value={brandCustomDomain}
                    onChange={(e) => setBrandCustomDomain(e.target.value)}
                    placeholder="portal.pharmacy.in"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                  />
                  {brandCustomDomain.trim() &&
                    !resolveExternalCustomDomain(
                      brandCustomDomain,
                      tenant.slug
                    ) && (
                      <p className="mt-1 text-[11px] font-medium text-amber-700">
                        Internal platform domain ignored — clear this field to
                        use path-based /{tenant.slug}/login.
                      </p>
                    )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block font-medium text-slate-700">
                    Logo Image URL (https:// or /path)
                  </label>
                  <input
                    type="text"
                    value={brandLogoUrl}
                    onChange={(e) => setBrandLogoUrl(e.target.value)}
                    placeholder="https://example.com/logo.png"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Support Phone
                  </label>
                  <input
                    type="text"
                    value={brandSupportPhone}
                    onChange={(e) => setBrandSupportPhone(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block font-medium text-slate-700">
                    Primary Theme Color
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      type="color"
                      value={brandPrimaryColor}
                      onChange={(e) => setBrandPrimaryColor(e.target.value)}
                      className="h-9 w-12 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                    />
                    <input
                      type="text"
                      value={brandPrimaryColor}
                      onChange={(e) => setBrandPrimaryColor(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700">
                    Accent Theme Color
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <input
                      type="color"
                      value={brandAccentColor}
                      onChange={(e) => setBrandAccentColor(e.target.value)}
                      className="h-9 w-12 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                    />
                    <input
                      type="text"
                      value={brandAccentColor}
                      onChange={(e) => setBrandAccentColor(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  GST Invoice Footer Message
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={brandInvoiceFooter}
                  onChange={(e) => setBrandInvoiceFooter(e.target.value)}
                  placeholder="e.g., Goods once sold will not be taken back without original bill."
                  className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                />
              </div>

              <div className="flex justify-end border-t border-slate-100 pt-4">
                <button
                  type="submit"
                  disabled={savingBranding}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
                >
                  {savingBranding ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>Save White-Label Branding</span>
                </button>
              </div>
            </form>

            {/* Live Preview Badge Card */}
            <div className="rounded-[18px] border border-[#dbeafe] bg-white p-6 shadow-xs space-y-4 lg:col-span-4">
              <h3 className="text-sm font-semibold text-slate-950">
                Live Portal Preview
              </h3>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <BrandMark
                    displayName={brandDisplayName || tenant.name}
                    logoUrl={brandLogoUrl}
                    size="md"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900">
                      {brandDisplayName || tenant.name}
                    </p>
                    {brandSupportPhone ? (
                      <p className="text-xs text-slate-500">
                        Ph: {brandSupportPhone}
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="pt-1">
                  <span
                    className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                    style={{ backgroundColor: brandPrimaryColor }}
                  >
                    {brandWhiteLabelEnabled
                      ? "White-Label Active"
                      : "Default Platform Theme"}
                  </span>
                </div>
                <button
                  type="button"
                  style={{ backgroundColor: brandPrimaryColor }}
                  className="w-full rounded-lg py-2 text-xs font-semibold text-white"
                >
                  Primary Brand Action
                </button>
                <div
                  style={{
                    borderColor: brandAccentColor,
                    color: brandAccentColor,
                  }}
                  className="rounded-lg border bg-white px-3 py-2 text-[11px] font-medium"
                >
                  Invoice Footer:{" "}
                  {brandInvoiceFooter || "Thank you for visiting!"}
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {/* TAB 4: WEBSITE SYNC */}
        {activeTab === "website-sync" ? (
          <WebsiteSyncAdminTab tenantId={tenant.id} tenantName={tenant.name} />
        ) : null}

        {/* Create / Edit Sub-Outlet Modal */}
        {outletModalOpen ? (
          <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4">
                <h2 className="text-sm font-semibold text-slate-950">
                  {editingBranch
                    ? `Edit Outlet: ${editingBranch.code}`
                    : "Create Sub-Outlet"}
                </h2>
                <button
                  type="button"
                  onClick={() => setOutletModalOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form
                onSubmit={handleSaveOutlet}
                className="flex-1 overflow-y-auto space-y-4 p-5 text-xs"
              >
                {outletModalError ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                    {outletModalError}
                  </div>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Outlet Name *
                    </label>
                    <input
                      required
                      type="text"
                      value={oName}
                      onChange={(e) => setOName(e.target.value)}
                      placeholder="e.g., Indiranagar Branch"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Outlet Code *
                    </label>
                    <input
                      required
                      type="text"
                      value={oCode}
                      onChange={(e) => setOCode(e.target.value.toUpperCase())}
                      placeholder="e.g., BR-02"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Pharmacy Registration No.
                    </label>
                    <input
                      type="text"
                      value={oPharmacyRegNo}
                      onChange={(e) => setOPharmacyRegNo(e.target.value)}
                      placeholder="Registration No."
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Phone
                    </label>
                    <input
                      type="text"
                      value={oPhone}
                      onChange={(e) => setOPhone(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      GSTIN
                    </label>
                    <input
                      type="text"
                      maxLength={15}
                      value={oGstin}
                      onChange={(e) => setOGstin(e.target.value.toUpperCase())}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      DL 20 / 20B
                    </label>
                    <input
                      type="text"
                      value={oDl20B}
                      onChange={(e) =>
                        setODl20B(e.target.value.toUpperCase())
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      DL 21 / 21B
                    </label>
                    <input
                      type="text"
                      value={oDl21B}
                      onChange={(e) =>
                        setODl21B(e.target.value.toUpperCase())
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono uppercase text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Address
                  </label>
                  <input
                    type="text"
                    value={oAddress}
                    onChange={(e) => setOAddress(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>

                {!editingBranch ? (
                  <>
                    {usage.subBranchCount >= usage.maxSubBranches ? (
                      <label className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={oOverrideQuota}
                          onChange={(e) => setOOverrideQuota(e.target.checked)}
                          className="mt-0.5"
                        />
                        <span>
                          Sub-outlet quota reached ({usage.subBranchCount}/
                          {usage.maxSubBranches}). Override & auto-expand tenant
                          limit to {usage.subBranchCount + 1}.
                        </span>
                      </label>
                    ) : null}

                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                      <p className="font-semibold text-slate-800">
                        Optional: Initial Outlet Staff / Manager Login
                      </p>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <input
                          type="text"
                          placeholder="Manager Full Name"
                          value={mgrName}
                          onChange={(e) => setMgrName(e.target.value)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900"
                        />
                        <select
                          value={mgrRole}
                          onChange={(e) =>
                            setMgrRole(
                              e.target.value as
                                | "BRANCH_MANAGER"
                                | "PHARMACIST"
                                | "CASHIER"
                            )
                          }
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900"
                        >
                          <option value="BRANCH_MANAGER">Outlet Manager</option>
                          <option value="PHARMACIST">Pharmacist</option>
                          <option value="CASHIER">Cashier</option>
                        </select>
                        <input
                          type="email"
                          autoComplete="username"
                          placeholder="Manager Work Email"
                          value={mgrEmail}
                          onChange={(e) => setMgrEmail(e.target.value)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900"
                        />
                        <input
                          type="password"
                          autoComplete="new-password"
                          placeholder="Password (min 8 chars)"
                          value={mgrPassword}
                          onChange={(e) => setMgrPassword(e.target.value)}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900"
                        />
                      </div>
                    </div>
                  </>
                ) : null}

                <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setOutletModalOpen(false)}
                    className="rounded-lg border border-slate-200 px-3.5 py-2 font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingOutlet}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 font-semibold text-white hover:opacity-95 disabled:opacity-60"
                  >
                    {savingOutlet ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    <span>
                      {editingBranch ? "Save Outlet" : "Create Sub-Outlet"}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {/* Add / Edit Staff Modal */}
        {staffModalOpen ? (
          <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4">
                <h2 className="text-sm font-semibold text-slate-950">
                  {editingUser ? "Edit / Reset Staff Login" : "Add Tenant Staff"}
                </h2>
                <button
                  type="button"
                  onClick={() => setStaffModalOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveStaff} className="space-y-4 p-5 text-xs">
                {staffModalError ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                    {staffModalError}
                  </div>
                ) : null}

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={sName}
                    onChange={(e) => setSName(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Work Email *
                  </label>
                  <input
                    required
                    disabled={Boolean(editingUser)}
                    type="email"
                    autoComplete="username"
                    value={sEmail}
                    onChange={(e) => setSEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900 disabled:bg-slate-100"
                  />
                </div>

                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    {editingUser
                      ? "Reset Password (optional, min 8 chars)"
                      : "Password * (min 8 chars)"}
                  </label>
                  <input
                    required={!editingUser}
                    minLength={8}
                    type="password"
                    autoComplete="new-password"
                    value={sPassword}
                    onChange={(e) => setSPassword(e.target.value)}
                    placeholder={
                      editingUser ? "Leave blank to keep unchanged" : ""
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-slate-900"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Role *
                    </label>
                    <select
                      value={sRole}
                      onChange={(e) =>
                        setSRole(
                          e.target.value as
                            | "HQ_ADMIN"
                            | "BRANCH_MANAGER"
                            | "PHARMACIST"
                            | "CASHIER"
                        )
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900"
                    >
                      <option value="BRANCH_MANAGER">Outlet Manager</option>
                      <option value="PHARMACIST">Pharmacist</option>
                      <option value="CASHIER">Cashier</option>
                      <option value="HQ_ADMIN">Master Pharmacy Admin</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Assigned Outlet *
                    </label>
                    <select
                      value={sBranchId}
                      onChange={(e) => setSBranchId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-900"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.code} — {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setStaffModalOpen(false)}
                    className="rounded-lg border border-slate-200 px-3.5 py-2 font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingStaff}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 font-semibold text-white hover:opacity-95 disabled:opacity-60"
                  >
                    {savingStaff ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    <span>{editingUser ? "Save User" : "Create Staff"}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {/* Status Reason Modal */}
        {statusModalTarget ? (
          <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-200/70 px-5 py-4">
                <h2 className="text-sm font-semibold text-slate-950">
                  {statusModalTarget === "LOCKED"
                    ? "Lock Tenant Account"
                    : "Suspend Tenant Account"}
                </h2>
                <button
                  type="button"
                  onClick={() => setStatusModalTarget(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleChangeTenantStatus(
                    statusModalTarget,
                    lockReasonInput.trim()
                  );
                }}
                className="space-y-4 p-5"
              >
                {statusError ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {statusError}
                  </div>
                ) : null}
                <p className="text-xs text-slate-600">
                  Provide a reason shown on the lock screen for{" "}
                  <strong>{tenant.name}</strong> users.
                </p>
                <textarea
                  required
                  minLength={3}
                  rows={3}
                  value={lockReasonInput}
                  onChange={(e) => setLockReasonInput(e.target.value)}
                  placeholder="Reason for suspension / lock..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setStatusModalTarget(null)}
                    className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={updatingStatus}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-60"
                  >
                    {updatingStatus ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : null}
                    Confirm {statusModalTarget}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {/* Delete Tenant Confirmation Modal */}
        {deleteConfirmOpen ? (
          <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <h2 className="text-sm font-semibold text-rose-700">
                  Delete Pharmacy Tenant
                </h2>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmOpen(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-4 p-5">
                <p className="text-xs leading-relaxed text-slate-600">
                  Permanently remove <strong>{tenant.name}</strong> and all of
                  its outlets, staff accounts, inventory, purchase invoices, and
                  bills? This cannot be undone.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmOpen(false)}
                    className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingTenant}
                    onClick={() => void handleDeleteTenant()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-60"
                  >
                    {deletingTenant ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    Delete Permanently
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
