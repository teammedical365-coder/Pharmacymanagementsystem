"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import {
  getBaseHost,
  getTenantPortalUrl,
  isVercelRootDomain,
} from "@/lib/hostname-resolver";
import { cn } from "@/lib/utils";
import { StatusBadge } from "@/components/ui/status-badge";
import { TenantPortalPill } from "@/components/ui/tenant-portal-pill";
import type { TenantModuleKey, TenantModules } from "@/lib/auth";

const subscribeNoop = () => () => {};

export interface TenantListItem {
  id: string;
  name: string;
  slug: string;
  subdomain: string;
  customDomain: string | null;
  status: "ACTIVE" | "SUSPENDED" | "LOCKED";
  lockReason: string | null;
  plan: "STARTER" | "GROWTH" | "ENTERPRISE";
  maxSubBranches: number;
  totalBranches: number;
  subBranchCount: number;
  activeUserCount: number;
  enabledModulesCount: number;
  totalModulesCount: number;
  modules: TenantModules;
  branding: {
    displayName: string;
    logoUrl: string;
    primaryColor: string;
    accentColor: string;
  };
  createdAt: string;
}

export interface TenantsListResponse {
  tenants: TenantListItem[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

interface TenantsDirectoryProps {
  initialData: TenantsListResponse;
  initialSearch: string;
  initialStatus: string;
  initialPlan: string;
  initialOpenNew: boolean;
}

interface CreatedTenantSummary {
  id: string;
  name: string;
  subdomain: string;
  customDomain: string | null;
  branchCode: string;
  adminEmail: string;
}

const MODULE_LABELS: Array<{ key: TenantModuleKey; label: string; hint: string }> = [
  { key: "white_label", label: "White-Label Portal", hint: "Custom branding, logo & domain" },
  { key: "pos_billing", label: "POS Retail Billing", hint: "Counter billing & thermal/A5 GST" },
  { key: "multi_branch", label: "Multi-Branch Network", hint: "Manage multiple outlets from HQ" },
  { key: "stock_transfer", label: "Stock Transfers", hint: "Inter-branch FEFO indent & dispatch" },
  { key: "gst_reports", label: "GST Reports", hint: "GSTR & HSN tax compliance summaries" },
  { key: "whatsapp_alerts", label: "WhatsApp Alerts", hint: "Send digital invoices via WhatsApp" },
  { key: "schedule_h1_register", label: "Schedule H1 Register", hint: "Controlled drug prescription tracking" },
];

const PLAN_PRESETS: Array<{
  id: "STARTER" | "GROWTH" | "ENTERPRISE";
  label: string;
  summary: string;
  defaultSubBranches: number;
}> = [
  {
    id: "STARTER",
    label: "Starter",
    summary: "Single pharmacy outlet",
    defaultSubBranches: 0,
  },
  {
    id: "GROWTH",
    label: "Growth",
    summary: "Growing regional chain",
    defaultSubBranches: 3,
  },
  {
    id: "ENTERPRISE",
    label: "Enterprise",
    summary: "Multi-branch group & white-label",
    defaultSubBranches: 10,
  },
];

function slugifyName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function TenantsDirectory({
  initialData,
  initialSearch,
  initialStatus,
  initialPlan,
  initialOpenNew,
}: TenantsDirectoryProps) {
  const router = useRouter();

  const [tenants, setTenants] = useState<TenantListItem[]>(initialData.tenants);
  const [pagination, setPagination] = useState(initialData.pagination);
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [planFilter, setPlanFilter] = useState(initialPlan);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [impersonatingId, setImpersonatingId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");

  // 3-Step Onboarding Wizard Modal state
  const [modalOpen, setModalOpen] = useState(initialOpenNew);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [creating, setCreating] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [createdSummary, setCreatedSummary] =
    useState<CreatedTenantSummary | null>(null);
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  // Step 1: Pharmacy & Plan
  const activeBaseHost = useSyncExternalStore(
    subscribeNoop,
    () => getBaseHost(),
    () => getBaseHost()
  );
  const isVercelDeployment = isVercelRootDomain(activeBaseHost);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [subdomain, setSubdomain] = useState("");
  const [subdomainEdited, setSubdomainEdited] = useState(false);
  const [customDomain, setCustomDomain] = useState("");
  const [plan, setPlan] = useState<"STARTER" | "GROWTH" | "ENTERPRISE">(
    "ENTERPRISE"
  );
  const [maxSubBranches, setMaxSubBranches] = useState(5);
  const [primaryColor, setPrimaryColor] = useState("#0d9488");

  // Step 2: Main Branch & HQ Admin
  const [branchName, setBranchName] = useState("");
  const [branchCode, setBranchCode] = useState("HQ-01");
  const [pharmacyRegNo, setPharmacyRegNo] = useState("");
  const [gstin, setGstin] = useState("");
  const [drugLicense20B, setDrugLicense20B] = useState("");
  const [drugLicense21B, setDrugLicense21B] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");

  // Step 3: Modules
  const [modules, setModules] = useState<TenantModules>({
    white_label: true,
    pos_billing: true,
    multi_branch: true,
    stock_transfer: true,
    gst_reports: true,
    whatsapp_alerts: false,
    schedule_h1_register: true,
  });

  function openNewTenantWizard() {
    setWizardStep(1);
    setWizardError(null);
    setCreatedSummary(null);
    setName("");
    setSlug("");
    setSlugEdited(false);
    setSubdomain("");
    setSubdomainEdited(false);
    setCustomDomain("");
    setPlan("ENTERPRISE");
    setMaxSubBranches(5);
    setPrimaryColor("#0d9488");
    setBranchName("");
    setBranchCode("HQ-01");
    setPharmacyRegNo("");
    setGstin("");
    setDrugLicense20B("");
    setDrugLicense21B("");
    setAdminName("");
    setAdminEmail("");
    setAdminPassword("");
    setModules({
      white_label: true,
      pos_billing: true,
      multi_branch: true,
      stock_transfer: true,
      gst_reports: true,
      whatsapp_alerts: false,
      schedule_h1_register: true,
    });
    setModalOpen(true);
  }

  async function loadTenants(
    nextPage: number,
    nextSearch = search,
    nextStatus = statusFilter,
    nextPlan = planFilter
  ) {
    setLoadingList(true);
    setListError(null);

    const params = new URLSearchParams();
    if (nextSearch.trim()) params.set("search", nextSearch.trim());
    if (nextStatus !== "ALL") params.set("status", nextStatus);
    if (nextPlan !== "ALL") params.set("plan", nextPlan);
    params.set("page", String(nextPage));
    params.set("limit", String(pagination.limit || 10));

    try {
      const res = await apiFetch<TenantsListResponse & { error?: string }>(
        `/api/v1/super-admin/tenants?${params.toString()}`,
        { method: "GET", credentials: "include" }
      );
      if (!res.ok || !res.data) {
        setListError(res.data?.error ?? "Failed to fetch tenant directory.");
        setLoadingList(false);
        return;
      }

      setTenants(res.data.tenants);
      setPagination(res.data.pagination);

      const urlParams = new URLSearchParams(params);
      if (urlParams.get("page") === "1") urlParams.delete("page");
      urlParams.delete("limit");
      const queryStr = urlParams.toString();
      router.replace(
        queryStr ? `/super-admin/tenants?${queryStr}` : "/super-admin/tenants",
        { scroll: false }
      );
    } catch {
      setListError("Network error while refreshing tenant directory.");
    } finally {
      setLoadingList(false);
    }
  }

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    void loadTenants(1, search, statusFilter, planFilter);
  }

  async function handleImpersonateHq(tenantId: string) {
    setImpersonatingId(tenantId);
    setListError(null);

    try {
      const res = await apiFetch<{
        ok?: boolean;
        redirectTo?: string;
        error?: string;
      }>("/api/v1/super-admin/impersonate", {
        method: "POST",
        credentials: "include",
        body: JSON.stringify({ tenantId }),
      });

      if (!res.ok || !res.data?.ok) {
        setListError(res.data?.error ?? "Unable to impersonate tenant HQ.");
        setImpersonatingId(null);
        return;
      }

      window.location.assign(res.data.redirectTo ?? "/hq");
    } catch {
      setListError("Network error while launching support session.");
      setImpersonatingId(null);
    }
  }

  function handleNameChange(value: string) {
    setName(value);
    const auto = slugifyName(value);
    if (!slugEdited) setSlug(auto);
    if (!subdomainEdited) setSubdomain(auto);
    if (!branchName) setBranchName(`${value.trim()} Main HQ`.trim());
  }

  function validateStep1(): boolean {
    if (name.trim().length < 2) {
      setWizardError("Pharmacy organization name must be at least 2 characters.");
      return false;
    }
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(subdomain.trim().toLowerCase())) {
      setWizardError(
        "Subdomain may only contain lowercase letters, numbers, and hyphens."
      );
      return false;
    }
    if (Number.isNaN(Number(maxSubBranches)) || Number(maxSubBranches) < 0) {
      setWizardError("Max sub-branches must be 0 or higher.");
      return false;
    }
    setWizardError(null);
    return true;
  }

  function validateStep2(): boolean {
    if (branchName.trim().length < 2) {
      setWizardError("Main branch name is required.");
      return false;
    }
    if (branchCode.trim().length < 2) {
      setWizardError("Main branch code is required (e.g. HQ-01).");
      return false;
    }
    if (adminName.trim().length < 2) {
      setWizardError("HQ Admin full name is required.");
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail.trim())) {
      setWizardError("Valid HQ Admin work email is required.");
      return false;
    }
    if (adminPassword.length < 8) {
      setWizardError("HQ Admin password must be at least 8 characters.");
      return false;
    }
    setWizardError(null);
    return true;
  }

  async function handleCreateTenant(e: FormEvent) {
    e.preventDefault();
    if (!validateStep1() || !validateStep2()) return;

    setCreating(true);
    setWizardError(null);

    try {
      const cleanGstin = gstin.trim().toUpperCase();
      const derivedState =
        cleanGstin.length >= 2 && /^\d{2}/.test(cleanGstin)
          ? cleanGstin.slice(0, 2)
          : "";

      const res = await apiFetch<{
        ok?: boolean;
        error?: string;
        tenant?: {
          id: string;
          name: string;
          subdomain: string;
          customDomain: string | null;
        };
        branch?: { code: string };
        admin?: { email: string };
      }>("/api/v1/super-admin/tenants", {
        method: "POST",
        credentials: "include",
        body: JSON.stringify({
          name: name.trim(),
          slug: (slug.trim() || slugifyName(name)).toLowerCase(),
          subdomain: subdomain.trim().toLowerCase(),
          customDomain: customDomain.trim().toLowerCase(),
          plan,
          maxSubBranches: Number(maxSubBranches),
          modules,
          branding: {
            displayName: name.trim(),
            primaryColor,
            accentColor: "#0284C7",
            supportPhone: "",
          },
          branchName: branchName.trim(),
          branchCode: branchCode.trim().toUpperCase(),
          pharmacyRegistrationNumber: pharmacyRegNo.trim(),
          gstin: cleanGstin,
          stateCode: derivedState,
          drugLicense20B: drugLicense20B.trim().toUpperCase(),
          drugLicense21B: drugLicense21B.trim().toUpperCase(),
          phone: "",
          address: "",
          adminName: adminName.trim(),
          adminEmail: adminEmail.trim().toLowerCase(),
          adminPassword,
        }),
      });

      setCreating(false);

      if (!res.ok || !res.data?.ok || !res.data.tenant) {
        setWizardError(res.data?.error ?? "Unable to create pharmacy tenant.");
        return;
      }

      setCreatedSummary({
        id: res.data.tenant.id,
        name: res.data.tenant.name,
        subdomain: res.data.tenant.subdomain,
        customDomain: res.data.tenant.customDomain,
        branchCode: res.data.branch?.code ?? branchCode.trim().toUpperCase(),
        adminEmail: res.data.admin?.email ?? adminEmail.trim().toLowerCase(),
      });

      await loadTenants(1);
    } catch {
      setCreating(false);
      setWizardError("Network error while creating tenant.");
    }
  }

  return (
    <div className="centraladmin-page">
      <div className="centraladmin-container space-y-6">
        {/* Header */}
        <div className="cad-header-row">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="cad-title-icon-box">
              <ShieldCheck className="h-6 w-6 text-blue-600" />
            </div>
            <div>
              <h1 className="cad-main-title">Master Pharmacy Tenants</h1>
              <p className="mt-0.5 text-sm font-medium text-slate-600">
                Provision tenant portals with auto-generated localhost/subdomain URLs, quotas, and modules.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openNewTenantWizard}
            className="cad-btn-primary"
          >
            <Plus className="h-4 w-4" />
            <span>New Tenant</span>
          </button>
        </div>

      {/* HMS Filter Bar */}
      <div className="cad-hospital-filter-bar">
        <form
          onSubmit={handleSearchSubmit}
          className="flex flex-1 items-center gap-2 min-w-[260px] max-w-md"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, subdomain, or domain..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loadingList}
            className="cad-btn-secondary !py-2 !px-3.5"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            {(["ALL", "ACTIVE", "SUSPENDED", "LOCKED"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setStatusFilter(s);
                  void loadTenants(1, search, s, planFilter);
                }}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-bold transition",
                  statusFilter === s
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                )}
              >
                {s === "ALL" ? "All" : s.charAt(0) + s.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          <select
            value={planFilter}
            onChange={(e) => {
              const nextPlan = e.target.value;
              setPlanFilter(nextPlan);
              void loadTenants(1, search, statusFilter, nextPlan);
            }}
            aria-label="Filter by plan"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="ALL">All Plans</option>
            <option value="STARTER">Starter</option>
            <option value="GROWTH">Growth</option>
            <option value="ENTERPRISE">Enterprise</option>
          </select>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition",
                viewMode === "cards"
                  ? "bg-white text-blue-700 shadow-2xs"
                  : "text-slate-500 hover:text-slate-900"
              )}
              title="Card grid view"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={cn(
                "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition",
                viewMode === "table"
                  ? "bg-white text-blue-700 shadow-2xs"
                  : "text-slate-500 hover:text-slate-900"
              )}
              title="Table view"
            >
              <List className="h-3.5 w-3.5" />
              <span>Table</span>
            </button>
          </div>
        </div>
      </div>

      {listError ? (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{listError}</span>
        </div>
      ) : null}

      {/* Tenants Cards Grid / Table */}
      <section className="space-y-4">
        {loadingList && tenants.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-xs text-slate-500">
            Loading pharmacy tenants...
          </div>
        ) : tenants.length === 0 ? (
          <div className="rounded-2xl border border-blue-200 bg-white px-6 py-16 text-center shadow-xs">
            <Building2 className="mx-auto h-9 w-9 text-slate-300" />
            <h3 className="mt-3 text-sm font-bold text-slate-950">
              {search || statusFilter !== "ALL" || planFilter !== "ALL"
                ? "No matching pharmacy tenants"
                : "No pharmacy tenants provisioned"}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {search || statusFilter !== "ALL" || planFilter !== "ALL"
                ? "Try clearing your filters or search query."
                : "Create your first pharmacy organization to initialize HQ and branch operations."}
            </p>
            <div className="mt-5 flex items-center justify-center gap-2">
              {(search || statusFilter !== "ALL" || planFilter !== "ALL") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("ALL");
                    setPlanFilter("ALL");
                    void loadTenants(1, "", "ALL", "ALL");
                  }}
                  className="cad-btn-secondary"
                >
                  Clear Filters
                </button>
              )}
              <button
                type="button"
                onClick={openNewTenantWizard}
                className="cad-btn-primary"
              >
                <Plus className="h-4 w-4" />
                <span>Create First Pharmacy Tenant</span>
              </button>
            </div>
          </div>
        ) : viewMode === "cards" ? (
          <div className="cad-hospitals-grid">
            {tenants.map((tenant) => (
              <div key={tenant.id} className="cad-hospital-card">
                <div>
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="cad-hospital-logo-box">
                        {tenant.branding?.logoUrl &&
                        tenant.branding.logoUrl !== "/medical365-logo.png" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={tenant.branding.logoUrl}
                            alt={tenant.name}
                            className="h-full w-full object-contain p-1"
                          />
                        ) : (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src="/medical365-icon.png"
                            alt={tenant.name}
                            className="h-full w-full object-contain p-1.5"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <Link
                          href={`/super-admin/tenants/${tenant.id}`}
                          className="block truncate text-sm font-extrabold text-slate-900 hover:text-blue-600"
                        >
                          {tenant.name}
                        </Link>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <StatusBadge value={tenant.plan} showDot={false} />
                          <StatusBadge value={tenant.status} />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs text-slate-600 mb-4">
                    <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 border border-slate-100 tabular-nums">
                      <span>Outlets</span>
                      <strong className="text-slate-900">
                        {tenant.totalBranches} ({tenant.subBranchCount}/
                        {tenant.maxSubBranches} sub)
                      </strong>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 border border-slate-100 tabular-nums">
                      <span>Modules &amp; Staff</span>
                      <strong className="text-slate-900">
                        {tenant.enabledModulesCount}/{tenant.totalModulesCount}{" "}
                        · {tenant.activeUserCount} users
                      </strong>
                    </div>
                    <div className="pt-1">
                      <TenantPortalPill
                        slug={tenant.subdomain || tenant.slug}
                        customDomain={tenant.customDomain}
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-3 flex items-center justify-between gap-2">
                  {tenant.status === "ACTIVE" ? (
                    <button
                      type="button"
                      disabled={impersonatingId === tenant.id}
                      onClick={() => void handleImpersonateHq(tenant.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-60"
                    >
                      {impersonatingId === tenant.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <UserCheck className="h-3.5 w-3.5" />
                      )}
                      <span>Impersonate</span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-400">
                      Portal {tenant.status.toLowerCase()}
                    </span>
                  )}

                  <Link
                    href={`/super-admin/tenants/${tenant.id}`}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 ml-auto"
                  >
                    <span>Manage</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="h-detail-table-card">
            <div className="overflow-x-auto">
              <table className="h-detail-staff-table w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="px-6 py-3">Pharmacy &amp; Domain</th>
                    <th className="px-6 py-3">Plan</th>
                    <th className="px-6 py-3">Branches</th>
                    <th className="px-6 py-3">Modules</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {tenants.map((tenant) => (
                    <tr key={tenant.id} className="hover:bg-sky-50/40">
                      <td className="px-6 py-4 space-y-1.5">
                        <div>
                          <Link
                            href={`/super-admin/tenants/${tenant.id}`}
                            className="font-bold text-slate-900 hover:text-blue-600"
                          >
                            {tenant.name}
                          </Link>
                        </div>
                        <TenantPortalPill
                          slug={tenant.subdomain || tenant.slug}
                          customDomain={tenant.customDomain}
                        />
                      </td>
                      <td className="px-6 py-4">
                        <StatusBadge value={tenant.plan} showDot={false} />
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-600 tabular-nums">
                        <span className="font-bold text-slate-900">
                          {tenant.totalBranches}
                        </span>{" "}
                        ({tenant.subBranchCount}/{tenant.maxSubBranches} sub)
                      </td>
                      <td className="px-6 py-4 text-xs text-slate-600 tabular-nums">
                        {tenant.enabledModulesCount} / {tenant.totalModulesCount}
                      </td>
                      <td className="px-6 py-4">
                        <StatusBadge value={tenant.status} />
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {tenant.status === "ACTIVE" ? (
                            <button
                              type="button"
                              disabled={impersonatingId === tenant.id}
                              onClick={() => void handleImpersonateHq(tenant.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-60"
                            >
                              {impersonatingId === tenant.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <UserCheck className="h-3 w-3" />
                              )}
                              <span>Impersonate</span>
                            </button>
                          ) : null}
                          <Link
                            href={`/super-admin/tenants/${tenant.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-900 hover:bg-slate-50"
                          >
                            <span>Manage</span>
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {pagination.totalPages > 1 ? (
          <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-6 py-3 text-xs text-slate-500">
            <span>
              Page {pagination.page} of {pagination.totalPages} (
              {pagination.total} tenants)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1 || loadingList}
                onClick={() => void loadTenants(pagination.page - 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Prev
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages || loadingList}
                onClick={() => void loadTenants(pagination.page + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {/* Clean 3-Step Onboarding Wizard Modal */}
      {modalOpen ? (
        <div className="hms-modal-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-200/70 px-6 py-4">
              <div>
                <h2 className="text-base font-semibold text-slate-950">
                  {createdSummary
                    ? "Pharmacy Tenant Provisioned"
                    : "Create Pharmacy Tenant"}
                </h2>
                {!createdSummary ? (
                  <p className="mt-0.5 text-xs text-slate-500">
                    Step {wizardStep} of 3 · Atomic provisioning for Tenant,
                    Main HQ Branch, and Admin
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {createdSummary ? (
              /* Clean Success Summary Card */
              <div className="space-y-6 p-6">
                <div className="flex items-start gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-4">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-sm font-semibold text-slate-950">
                      {createdSummary.name} is ready
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Main branch{" "}
                      <span className="font-mono font-medium">
                        {createdSummary.branchCode}
                      </span>{" "}
                      and HQ Administrator account were created atomically.
                    </p>
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-slate-200/70 bg-slate-50/60 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-500">Tenant Login URL</span>
                    <TenantPortalPill
                      slug={createdSummary.subdomain}
                      customDomain={createdSummary.customDomain}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">HQ Admin Email</span>
                    <span className="font-mono font-medium text-slate-900">
                      {createdSummary.adminEmail}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Main Branch Code</span>
                    <span className="font-mono font-medium text-slate-900">
                      {createdSummary.branchCode}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalOpen(false);
                      router.push(`/super-admin/tenants/${createdSummary.id}`);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-medium text-white hover:opacity-95"
                  >
                    <span>Open Tenant Workspace</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              /* 3-Step Form */
              <form
                onSubmit={handleCreateTenant}
                className="flex flex-1 flex-col overflow-hidden"
              >
                {/* Stepper */}
                <div className="grid grid-cols-3 border-b border-slate-200/70 bg-slate-50/70 px-6 py-3 text-xs">
                  {[
                    { step: 1, title: "Pharmacy & Plan" },
                    { step: 2, title: "Branch & Admin" },
                    { step: 3, title: "Modules & Launch" },
                  ].map((s) => (
                    <div
                      key={s.step}
                      className={cn(
                        "flex items-center gap-2 font-medium",
                        wizardStep === s.step
                          ? "text-slate-950"
                          : wizardStep > s.step
                            ? "text-emerald-700"
                            : "text-slate-400"
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-5 w-5 items-center justify-center rounded-full text-[11px]",
                          wizardStep === s.step
                            ? "bg-[var(--brand-primary)] text-white"
                            : wizardStep > s.step
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-slate-200/80 text-slate-500"
                        )}
                      >
                        {wizardStep > s.step ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          s.step
                        )}
                      </span>
                      <span className="truncate">{s.title}</span>
                    </div>
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-5">
                  {wizardError ? (
                    <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{wizardError}</span>
                    </div>
                  ) : null}

                  {/* STEP 1 */}
                  {wizardStep === 1 ? (
                    <div className="space-y-5">
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Pharmacy Organization Name *
                        </label>
                        <input
                          required
                          value={name}
                          onChange={(e) => handleNameChange(e.target.value)}
                          placeholder="e.g. HealthFirst Pharmacy Group"
                          className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            {isVercelDeployment
                              ? "Portal Identifier / Subdomain *"
                              : "Portal Subdomain *"}
                          </label>
                          <div className="mt-1.5 flex items-center rounded-lg border border-slate-200 focus-within:border-[var(--brand-primary)]">
                            <input
                              required
                              value={subdomain}
                              onChange={(e) => {
                                setSubdomainEdited(true);
                                setSubdomain(
                                  e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")
                                );
                              }}
                              placeholder="healthfirst"
                              className={`w-full px-3 py-2 font-mono text-xs text-slate-900 focus:outline-none ${
                                isVercelDeployment
                                  ? "rounded-lg"
                                  : "rounded-l-lg"
                              }`}
                            />
                            {!isVercelDeployment && (
                              <span className="border-l border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-500">
                                .{activeBaseHost}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 truncate font-mono text-[10.5px] text-slate-500">
                            Login URL:{" "}
                            {getTenantPortalUrl(
                              subdomain || slug || "healthfirst",
                              customDomain || null
                            )}
                          </p>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            Custom Domain (Optional)
                          </label>
                          <input
                            value={customDomain}
                            onChange={(e) => setCustomDomain(e.target.value)}
                            placeholder="portal.healthfirst.in"
                            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Subscription Plan *
                        </label>
                        <div className="mt-1.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          {PLAN_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => {
                                setPlan(preset.id);
                                setMaxSubBranches(preset.defaultSubBranches);
                              }}
                              className={cn(
                                "rounded-xl border p-3 text-left transition",
                                plan === preset.id
                                  ? "border-[var(--brand-primary)] bg-slate-50"
                                  : "border-slate-200/80 bg-white hover:border-slate-300"
                              )}
                            >
                              <div className="text-xs font-semibold text-slate-950">
                                {preset.label}
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-500">
                                {preset.summary}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            Max Sub-Branches Quota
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

                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            Brand Accent Color
                          </label>
                          <div className="mt-1.5 flex items-center gap-2">
                            <input
                              type="color"
                              value={primaryColor}
                              onChange={(e) => setPrimaryColor(e.target.value)}
                              className="h-9 w-12 cursor-pointer rounded-md border border-slate-200 bg-white p-0.5"
                            />
                            <input
                              value={primaryColor}
                              onChange={(e) => setPrimaryColor(e.target.value)}
                              className="flex-1 rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {/* STEP 2 */}
                  {wizardStep === 2 ? (
                    <div className="space-y-5">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-700">
                            Main HQ Branch Name *
                          </label>
                          <input
                            required
                            value={branchName}
                            onChange={(e) => setBranchName(e.target.value)}
                            placeholder="Flagship Central Store"
                            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            Branch Code *
                          </label>
                          <input
                            required
                            value={branchCode}
                            onChange={(e) =>
                              setBranchCode(e.target.value.toUpperCase())
                            }
                            placeholder="HQ-01"
                            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm uppercase text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            Pharmacy Registration No. (Optional)
                          </label>
                          <input
                            value={pharmacyRegNo}
                            onChange={(e) => setPharmacyRegNo(e.target.value)}
                            placeholder="Registration No."
                            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            GSTIN (Optional)
                          </label>
                          <input
                            value={gstin}
                            maxLength={15}
                            onChange={(e) =>
                              setGstin(e.target.value.toUpperCase())
                            }
                            placeholder="15-char GSTIN"
                            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs uppercase text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            DL 20 / 20B (Optional)
                          </label>
                          <input
                            value={drugLicense20B}
                            onChange={(e) =>
                              setDrugLicense20B(e.target.value.toUpperCase())
                            }
                            placeholder="Form 20 / 20B"
                            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs uppercase text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            DL 21 / 21B (Optional)
                          </label>
                          <input
                            value={drugLicense21B}
                            onChange={(e) =>
                              setDrugLicense21B(e.target.value.toUpperCase())
                            }
                            placeholder="Form 21 / 21B"
                            className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs uppercase text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="border-t border-slate-200/70 pt-4 space-y-4">
                        <p className="text-xs font-medium text-slate-500">
                          Initial HQ Administrator Credentials
                        </p>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-medium text-slate-700">
                              Admin Full Name *
                            </label>
                            <input
                              required
                              value={adminName}
                              onChange={(e) => setAdminName(e.target.value)}
                              placeholder="Dr. Priya Nair"
                              className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700">
                              Admin Work Email *
                            </label>
                            <input
                              required
                              type="email"
                              autoComplete="username"
                              value={adminEmail}
                              onChange={(e) => setAdminEmail(e.target.value)}
                              placeholder="admin@pharmacy.in"
                              className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700">
                            Initial Password (min 8 chars) *
                          </label>
                          <div className="relative mt-1.5">
                            <input
                              required
                              minLength={8}
                              type={showAdminPassword ? "text" : "password"}
                              autoComplete="new-password"
                              value={adminPassword}
                              onChange={(e) => setAdminPassword(e.target.value)}
                              placeholder="Enter strong password"
                              className="w-full rounded-lg border border-slate-200 py-2 pl-3 pr-10 text-sm text-slate-900 focus:border-[var(--brand-primary)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowAdminPassword((prev) => !prev)
                              }
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                            >
                              {showAdminPassword ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {/* STEP 3 */}
                  {wizardStep === 3 ? (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-500">
                        Select enabled SaaS capabilities for{" "}
                        <strong className="text-slate-800">{name}</strong>.
                        Modules can be toggled at any time after launch.
                      </p>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {MODULE_LABELS.map((mod) => {
                          const enabled = modules[mod.key];
                          return (
                            <button
                              key={mod.key}
                              type="button"
                              onClick={() =>
                                setModules((prev) => ({
                                  ...prev,
                                  [mod.key]: !prev[mod.key],
                                }))
                              }
                              className={cn(
                                "flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition",
                                enabled
                                  ? "border-[var(--brand-primary)] bg-slate-50/80"
                                  : "border-slate-200/80 bg-white hover:border-slate-300"
                              )}
                            >
                              <div>
                                <p className="text-xs font-semibold text-slate-950">
                                  {mod.label}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {mod.hint}
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "mt-0.5 h-4 w-7 shrink-0 rounded-full p-0.5 transition",
                                  enabled
                                    ? "bg-[var(--brand-primary)]"
                                    : "bg-slate-200"
                                )}
                              >
                                <span
                                  className={cn(
                                    "block h-3 w-3 rounded-full bg-white transition-transform",
                                    enabled ? "translate-x-3" : "translate-x-0"
                                  )}
                                />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Modal Footer */}
                <div className="flex items-center justify-between border-t border-slate-200/70 bg-slate-50/60 px-6 py-4">
                  {wizardStep > 1 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setWizardError(null);
                        setWizardStep((prev) => (prev === 3 ? 2 : 1));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Back
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                  )}

                  {wizardStep < 3 ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (wizardStep === 1 && validateStep1()) {
                          setWizardStep(2);
                        } else if (wizardStep === 2 && validateStep2()) {
                          setWizardStep(3);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Next
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={creating}
                      className="inline-flex items-center gap-2 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-medium text-white hover:opacity-95 disabled:opacity-60"
                    >
                      {creating ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : null}
                      Create Pharmacy Tenant
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}
      </div>
    </div>
  );
}
