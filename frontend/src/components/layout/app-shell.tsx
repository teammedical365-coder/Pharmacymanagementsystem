"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  Building2,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  FileText,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  RotateCcw,
  ShieldAlert,
  Store,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import type { UserRole } from "@/lib/auth-token";
import { cn, getCurrentIndianFiscalYear, getInitials } from "@/lib/utils";
import { useThemeBranding } from "@/components/providers/theme-provider";
import { BrandMark } from "@/components/ui/brand-mark";
import { apiFetch } from "@/lib/api-client";

export type ConsoleTier = "SUPER_ADMIN" | "HQ" | "BRANCH";

interface AppShellProps {
  tier: ConsoleTier;
  user: {
    name: string;
    email: string;
    role: UserRole;
  };
  tenant?: {
    name: string;
    subdomain: string;
    plan: string;
    status: string;
  } | null;
  branch?: {
    name: string;
    code: string;
    status: string;
    isMainBranch: boolean;
  } | null;
  isImpersonating?: boolean;
  impersonatedBy?: string | null;
  impersonatorName?: string | null;
  children: ReactNode;
}

interface NavItem {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
  section?: string;
}

const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: "Super Admin",
  HQ_ADMIN: "Master Pharmacy Admin",
  BRANCH_MANAGER: "Outlet Manager",
  PHARMACIST: "Pharmacist",
  CASHIER: "Cashier",
};

const TIER_TITLES: Record<ConsoleTier, { title: string; subtitle: string }> = {
  SUPER_ADMIN: {
    title: "Central Admin Console",
    subtitle: "Platform Master",
  },
  HQ: {
    title: "Master Pharmacy ERP",
    subtitle: "HQ & Network Control",
  },
  BRANCH: {
    title: "Pharmacy Outlet ERP",
    subtitle: "Outlet Operations",
  },
};

function getNavItems(tier: ConsoleTier, role: UserRole): NavItem[] {
  if (tier === "SUPER_ADMIN") {
    return [
      { label: "Central Dashboard", href: "/super-admin", icon: LayoutDashboard },
      { label: "Tenants Directory", href: "/super-admin/tenants", icon: Building2 },
    ];
  }

  if (tier === "HQ") {
    const items: NavItem[] = [
      { label: "Pharmacy & Billing", href: "/hq", icon: LayoutDashboard },
      { label: "Inventory", href: "/hq/inventory", icon: Boxes },
      { label: "Manage Vendors", href: "/hq/vendors", icon: Truck },
      { label: "Purchase Invoices", href: "/hq/purchase-invoices", icon: FileText },
      { label: "Vendor Returns", href: "/hq/vendor-returns", icon: RotateCcw },
      { label: "Collections", href: "/hq/collections", icon: Wallet },
      { label: "Network Oversight", href: "/hq/oversight", icon: BarChart3 },
    ];
    if (role === "SUPER_ADMIN") {
      items.push({
        label: "Central Admin",
        href: "/super-admin",
        icon: ShieldAlert,
      });
    }
    return items;
  }

  const branchItems: NavItem[] = [
    { label: "Pharmacy & Billing", href: "/branch", icon: LayoutDashboard },
    { label: "Inventory", href: "/branch/inventory", icon: Boxes },
    { label: "Manage Vendors", href: "/branch/vendors", icon: Truck },
    { label: "Purchase Invoices", href: "/branch/purchase-invoices", icon: FileText },
    { label: "Vendor Returns", href: "/branch/vendor-returns", icon: RotateCcw },
    { label: "Collections", href: "/branch/collections", icon: Wallet },
  ];

  if (role === "HQ_ADMIN" || role === "SUPER_ADMIN") {
    branchItems.push({ label: "Master Console", href: "/hq", icon: Store });
  }
  if (role === "SUPER_ADMIN") {
    branchItems.push({
      label: "Central Admin",
      href: "/super-admin",
      icon: ShieldAlert,
    });
  }

  return branchItems;
}

function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/super-admin" || href === "/hq" || href === "/branch") {
    return pathname === href;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({
  tier,
  user,
  tenant,
  branch,
  isImpersonating = false,
  impersonatedBy,
  impersonatorName,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [exitingImpersonation, setExitingImpersonation] = useState(false);
  const [exitError, setExitError] = useState<string | null>(null);

  const pathname = usePathname();
  const branding = useThemeBranding();

  const fiscalYearLabel = getCurrentIndianFiscalYear();
  const navItems = getNavItems(tier, user.role);
  const tierMeta = TIER_TITLES[tier];
  const shellBrandTitle =
    tier === "SUPER_ADMIN" && !branding.whiteLabelActive
      ? branding.displayName
      : branding.displayName || tenant?.name || "";

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await apiFetch("/api/v1/auth/logout", {
        method: "POST",
        headers: {
          "x-requested-with": "fetch",
          Accept: "application/json",
        },
      });
    } catch {
      // Redirect to /login regardless
    }
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }

  async function handleExitImpersonation() {
    setExitingImpersonation(true);
    setExitError(null);

    try {
      const result = await apiFetch<{
        ok?: boolean;
        redirectTo?: string;
        error?: string;
      }>("/api/v1/auth/exit-impersonation", {
        method: "POST",
      });

      if (!result.ok || !result.data?.ok) {
        setExitError(result.data?.error ?? "Unable to exit support view.");
        setExitingImpersonation(false);
        return;
      }

      window.location.assign(result.data.redirectTo ?? "/super-admin");
    } catch {
      setExitError("Network error while exiting support view.");
      setExitingImpersonation(false);
    }
  }

  const renderSidebarContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col bg-white">
      {/* Brand Header (64px HMS Topbar alignment) */}
      <div className="sidebar-brand justify-between">
        <div className="flex items-center gap-2.5 overflow-hidden min-w-0">
          <BrandMark
            displayName={shellBrandTitle}
            logoUrl={branding.logoUrl}
            size="sm"
          />
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight text-slate-900">
                {shellBrandTitle}
              </p>
              <p className="truncate text-[11px] font-medium text-slate-500">
                {tierMeta.subtitle}
              </p>
            </div>
          )}
        </div>

        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close navigation drawer"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="hidden lg:inline-flex rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        )}
      </div>

      {/* HMS Navigation Pills */}
      <nav className="sidebar-nav">
        {navItems.map((item) => {
          const isActive = isNavItemActive(pathname, item.href);
          const Icon = item.icon;

          return (
            <Link
              key={`${item.label}-${item.href}`}
              href={item.href}
              onClick={() => {
                if (isMobile) setMobileOpen(false);
              }}
              title={collapsed && !isMobile ? item.label : undefined}
              className={cn(
                "sidebar-link",
                isActive && "active",
                collapsed && !isMobile && "justify-center px-3"
              )}
            >
              <span className="sidebar-link-icon">
                <Icon className="h-[18px] w-[18px]" />
              </span>
              {(!collapsed || isMobile) && (
                <span className="sidebar-link-text">{item.label}</span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Outlet / Tenant Footer Card + Sign out */}
      <div className="border-t border-slate-200 p-3 pb-5">
        {(!collapsed || isMobile) && (
          <div className="mb-2.5 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-2">
            <p className="truncate text-xs font-semibold text-slate-800">
              {branch
                ? `${branch.code} · ${branch.name}`
                : tenant
                  ? tenant.name
                  : branding.displayName}
            </p>
            {tenant?.subdomain && (
              <p className="truncate text-[11px] text-slate-500">
                {tenant.subdomain} · {tenant.plan}
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 disabled:opacity-60",
            collapsed && !isMobile ? "justify-center px-2" : ""
          )}
          title="Sign out"
        >
          {loggingOut ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          ) : (
            <LogOut className="h-4 w-4 shrink-0" />
          )}
          {(!collapsed || isMobile) && (
            <span>{loggingOut ? "Signing out..." : "Sign out"}</span>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="erp-layout flex-col">
      {/* Impersonation Amber Bar */}
      {isImpersonating && (
        <div className="no-print sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-950 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span className="truncate">
              Support View Active — Acting as <strong>{user.name}</strong> (
              {ROLE_LABELS[user.role]})
              {impersonatorName
                ? ` · by ${impersonatorName}`
                : impersonatedBy
                  ? ` · ID: ${impersonatedBy}`
                  : ""}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {exitError && (
              <span className="text-[11px] font-semibold text-rose-700">
                {exitError}
              </span>
            )}
            <button
              type="button"
              onClick={handleExitImpersonation}
              disabled={exitingImpersonation}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-950 transition-colors hover:bg-amber-100 disabled:opacity-60"
            >
              {exitingImpersonation && (
                <Loader2 className="h-3 w-3 animate-spin" />
              )}
              <span>
                {exitingImpersonation ? "Exiting..." : "Exit Support View"}
              </span>
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-1">
        {/* Desktop Collapsible HMS Sidebar (238px / 72px) */}
        <aside
          className={cn(
            "no-print erp-sidebar hidden lg:flex shrink-0 transition-all duration-200",
            collapsed ? "w-[72px]" : "w-[238px]"
          )}
        >
          <div className="sticky top-0 h-screen w-full overflow-hidden">
            {renderSidebarContent(false)}
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/35"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 w-[238px] max-w-[85vw] border-r border-slate-200 bg-white">
              {renderSidebarContent(true)}
            </aside>
          </div>
        )}

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* 64px Sticky HMS Topbar */}
          <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-2 min-w-0 text-sm">
                <span className="font-bold text-slate-900 truncate">
                  {tierMeta.title}
                </span>
                {branch ? (
                  <span className="hidden sm:inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                    {branch.code} · {branch.name}
                  </span>
                ) : tenant ? (
                  <span className="hidden sm:inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                    {tenant.name}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-4">
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 tabular-nums">
                <CalendarRange className="h-3.5 w-3.5 text-slate-400" />
                {fiscalYearLabel}
              </span>

              <div className="flex items-center gap-2.5 border-l border-slate-200 pl-4">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white">
                  {getInitials(user.name)}
                </div>
                <div className="hidden sm:block leading-tight">
                  <p className="text-xs font-semibold text-slate-900">
                    {user.name}
                  </p>
                  <p className="text-[11px] font-medium text-slate-500">
                    {ROLE_LABELS[user.role]}
                  </p>
                </div>
              </div>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 min-w-0 bg-[#f8fafc]">{children}</main>
        </div>
      </div>
    </div>
  );
}
