import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Plus,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";
import { fetchProtectedBackend } from "@/lib/auth";
import { StatusBadge } from "@/components/ui/status-badge";
import { TenantPortalPill } from "@/components/ui/tenant-portal-pill";

interface SuperAdminOverviewPayload {
  metrics: {
    totalTenants: number;
    activeTenants: number;
    suspendedOrLockedTenants: number;
    totalBranches: number;
    activeBranches: number;
    lockedBranches: number;
    totalUsers: number;
  };
  recentTenants: Array<{
    id: string;
    name: string;
    slug: string;
    subdomain: string;
    customDomain: string | null;
    plan: string;
    status: string;
    maxSubBranches: number;
    whiteLabelEnabled: boolean;
    primaryColor: string;
    branchCount: number;
    subBranchCount: number;
    createdAt: string;
  }>;
}

export default async function SuperAdminOverviewPage() {
  const { metrics, recentTenants } =
    await fetchProtectedBackend<SuperAdminOverviewPayload>(
      "/api/v1/super-admin/overview"
    );

  return (
    <div className="centraladmin-page">
      <div className="centraladmin-container space-y-6">
        {/* HMS Central Admin Hero Header */}
        <div className="cad-header-row">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="cad-title-icon-box">
              <ShieldCheck className="h-6 w-6 text-blue-600" />
            </div>
            <div>
              <h1 className="cad-main-title">
                Central Administration Dashboard
              </h1>
              <p className="mt-0.5 text-sm font-medium text-slate-600">
                Onboard master pharmacy tenants, manage outlets, and configure
                platform governance.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link href="/super-admin/tenants" className="cad-btn-secondary">
              <Building2 className="h-4 w-4" />
              <span>Tenants Directory</span>
            </Link>
            <Link
              href="/super-admin/tenants?new=1"
              className="cad-btn-primary"
            >
              <Plus className="h-4 w-4" />
              <span>Onboard Master Tenant</span>
            </Link>
          </div>
        </div>

        {/* HMS 4-Stat Metric Row */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="cad-kpi-tile tone-teal">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Total Tenants
                </p>
                <p className="mt-2.5 text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums">
                  {metrics.totalTenants}
                </p>
                <p className="mt-1 text-xs font-medium text-slate-500 tabular-nums">
                  {metrics.activeTenants} active organizations
                </p>
              </div>
              <div className="cad-kpi-icon">
                <Building2 className="h-5 w-5" />
              </div>
            </div>
            <div className="cad-kpi-line" />
          </div>

          <div className="cad-kpi-tile tone-blue">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Active Outlets
                </p>
                <p className="mt-2.5 text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums">
                  {metrics.activeBranches}
                </p>
                <p className="mt-1 text-xs font-medium text-slate-500 tabular-nums">
                  {metrics.totalBranches} total across network
                </p>
              </div>
              <div className="cad-kpi-icon">
                <Store className="h-5 w-5" />
              </div>
            </div>
            <div className="cad-kpi-line" />
          </div>

          <div className="cad-kpi-tile tone-amber">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Suspended / Locked
                </p>
                <p className="mt-2.5 text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums">
                  {metrics.suspendedOrLockedTenants}
                </p>
                <p className="mt-1 text-xs font-medium text-slate-500 tabular-nums">
                  {metrics.lockedBranches} restricted outlets
                </p>
              </div>
              <div className="cad-kpi-icon">
                <AlertTriangle className="h-5 w-5" />
              </div>
            </div>
            <div className="cad-kpi-line" />
          </div>

          <div className="cad-kpi-tile tone-purple">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Platform Users
                </p>
                <p className="mt-2.5 text-3xl font-extrabold tracking-tight text-slate-900 tabular-nums">
                  {metrics.totalUsers}
                </p>
                <p className="mt-1 text-xs font-medium text-slate-500">
                  Master &amp; outlet staff accounts
                </p>
              </div>
              <div className="cad-kpi-icon">
                <Users className="h-5 w-5" />
              </div>
            </div>
            <div className="cad-kpi-line" />
          </div>
        </section>

        {/* HMS Tenants Quick-List Card */}
        <section className="h-detail-table-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 bg-white">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 border border-blue-100">
                <Building2 className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  Pharmacy Tenants
                </h2>
                <p className="text-[11px] text-slate-500">
                  Click any organization to inspect outlets, staff, and white-label controls
                </p>
              </div>
            </div>
            <Link
              href="/super-admin/tenants"
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
            >
              <span>View all tenants</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {recentTenants.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Building2 className="mx-auto h-9 w-9 text-slate-300" />
              <h3 className="mt-3 text-sm font-bold text-slate-950">
                No pharmacy tenants yet
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Provision your first pharmacy organization, main HQ branch, and
                HQ administrator to start onboarding outlets.
              </p>
              <div className="mt-5">
                <Link
                  href="/super-admin/tenants?new=1"
                  className="cad-btn-primary"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create First Pharmacy Tenant</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="h-detail-staff-table w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="px-6 py-3">Pharmacy &amp; Portal URL</th>
                    <th className="px-6 py-3">Plan</th>
                    <th className="px-6 py-3">Outlets</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Console</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {recentTenants.map((tenant) => (
                    <tr
                      key={tenant.id}
                      className="transition-colors hover:bg-sky-50/40"
                    >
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
                          {tenant.branchCount}
                        </span>{" "}
                        ({tenant.subBranchCount}/{tenant.maxSubBranches} sub)
                      </td>
                      <td className="px-6 py-4">
                        <StatusBadge value={tenant.status} />
                      </td>
                      <td className="px-6 py-4 text-right">
                        <Link
                          href={`/super-admin/tenants/${tenant.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
                        >
                          <span>Manage</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
