import Link from "next/link";
import { ArrowRight, Building2, Plus, ShieldCheck } from "lucide-react";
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
        {/* HMS Central Admin Header */}
        <div className="cad-header-row">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="cad-title-icon-box">
              <ShieldCheck className="h-6 w-6 text-sky-600" />
            </div>
            <div>
              <h1 className="cad-main-title">Central Pharmacy Control</h1>
              <p className="mt-0.5 text-sm text-slate-600">
                Onboard Master Pharmacy Tenants, monitor outlets, and control platform governance.
              </p>
            </div>
          </div>

          <Link
            href="/super-admin/tenants?new=1"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:opacity-95"
          >
            <Plus className="h-4 w-4" />
            <span>Onboard Master Tenant</span>
          </Link>
        </div>

        {/* 4-Stat Metric Row */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200/70 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Total Tenants</p>
            <p className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">
              {metrics.totalTenants}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {metrics.activeTenants} active
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/70 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Active Outlets</p>
            <p className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">
              {metrics.activeBranches}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {metrics.totalBranches} total across tenants
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/70 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">
              Suspended / Locked
            </p>
            <p className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">
              {metrics.suspendedOrLockedTenants}
            </p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">
              {metrics.lockedBranches} restricted outlets
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/70 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">Platform Users</p>
            <p className="mt-2.5 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">
              {metrics.totalUsers}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Master & outlet accounts
            </p>
          </div>
        </section>

        {/* Tenants Quick-List */}
        <section className="overflow-hidden rounded-xl border border-slate-200/70 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200/70 px-6 py-4">
            <h2 className="text-sm font-semibold text-slate-950">
              Pharmacy Tenants
            </h2>
            <Link
              href="/super-admin/tenants"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950"
            >
              <span>View all</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {recentTenants.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Building2 className="mx-auto h-8 w-8 text-slate-300" />
              <h3 className="mt-3 text-sm font-semibold text-slate-950">
                No pharmacy tenants yet
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Provision your first pharmacy organization, main HQ branch, and
                HQ administrator to start onboarding outlets.
              </p>
              <div className="mt-5">
                <Link
                  href="/super-admin/tenants?new=1"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-xs font-medium text-white shadow-2xs transition hover:opacity-95"
                >
                  <Plus className="h-4 w-4" />
                  Create First Pharmacy Tenant
                </Link>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200/70 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-6 py-3">Pharmacy</th>
                    <th className="px-6 py-3">Plan</th>
                    <th className="px-6 py-3">Outlets</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Open</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentTenants.map((tenant) => (
                    <tr key={tenant.id} className="hover:bg-slate-50/60">
                      <td className="px-6 py-4 space-y-1.5">
                        <div>
                          <Link
                            href={`/super-admin/tenants/${tenant.id}`}
                            className="font-semibold text-slate-950 hover:text-[var(--brand-primary)]"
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
                        <span className="font-medium text-slate-900">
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
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-950"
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
