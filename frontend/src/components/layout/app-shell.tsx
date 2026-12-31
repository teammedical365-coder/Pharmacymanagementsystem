"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  Building2,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  FileText,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Menu,
  RotateCcw,
  ShieldAlert,
  Store,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import type { TenantModules } from "@/lib/auth";
import type { UserRole } from "@/lib/auth-token";
import { cn, getCurrentIndianFiscalYear, getInitials } from "@/lib/utils";
import { useThemeBranding } from "@/components/providers/theme-provider";
import { BrandMark } from "@/components/ui/brand-mark";
import { apiFetch } from "@/lib/api-client";
import { isSubdomainOrCustomDomainBrowser } from "@/lib/hostname-resolver";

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
    slug?: string;
    subdomain: string;
    plan: string;
    status: string;
    modules?: Partial<TenantModules>;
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
  themeClass?: string;
  locked?: boolean;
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
    title: "Master Pharmacy Suite",
    subtitle: "HQ & Network Control",
  },
  BRANCH: {
    title: "Pharmacy Outlet Suite",
    subtitle: "Outlet Operations",
  },
};

function getPageTitleFromPath(pathname: string, fallbackTitle: string): string {
  if (pathname === "/super-admin") return "Central Administration";
  if (pathname === "/super-admin/tenants") return "Master Pharmacy Tenants";
  if (pathname.startsWith("/super-admin/tenants/")) return "Tenant Governance";
  if (pathname === "/hq" || pathname === "/branch") return "Pharmacy & Billing";
  if (pathname.endsWith("/inventory")) return "Pharmacy Inventory";
  if (pathname.endsWith("/vendors")) return "Manage Vendors";
  if (pathname.endsWith("/purchase-invoices")) return "Purchase Invoices";
  if (pathname.endsWith("/vendor-returns")) return "Vendor Returns";
  if (pathname.endsWith("/collections")) return "Pharmacy Collections";
  if (pathname.endsWith("/stock-transfers")) return "Stock Transfers";
  if (pathname.endsWith("/oversight")) return "Network Oversight";
  return fallbackTitle;
}

function getNavItems(
  tier: ConsoleTier,
  role: UserRole,
  stockTransferEnabled: boolean
): NavItem[] {
  if (tier === "SUPER_ADMIN") {
    return [
      {
        label: "Central Dashboard",
        href: "/super-admin",
        icon: LayoutDashboard,
        themeClass: "ca-sidebar-link theme-green",
      },
      {
        label: "Tenants Directory",
        href: "/super-admin/tenants",
        icon: Building2,
        themeClass: "ca-sidebar-link theme-blue",
      },
    ];
  }

  if (tier === "HQ") {
    const items: NavItem[] = [
      {
        label: "Pharmacy & Billing",
        href: "/hq",
        icon: LayoutDashboard,
        themeClass: "pharma-sidebar-link",
      },
      {
        label: "Inventory",
        href: "/hq/inventory",
        icon: Boxes,
        themeClass: "pharma-sidebar-link",
      },
      {
        label: "Manage Vendors",
        href: "/hq/vendors",
        icon: Truck,
        themeClass: "pharma-sidebar-link",
      },
      {
        label: "Purchase Invoices",
        href: "/hq/purchase-invoices",
        icon: FileText,
        themeClass: "pharma-sidebar-link",
      },
      {
        label: "Vendor Returns",
        href: "/hq/vendor-returns",
        icon: RotateCcw,
        themeClass: "pharma-sidebar-link",
      },
      {
        label: "Collections",
        href: "/hq/collections",
        icon: Wallet,
        themeClass: "pharma-sidebar-link",
      },
      {
        label: "Stock Transfers",
        href: "/hq/stock-transfers",
        icon: ArrowLeftRight,
        themeClass: "pharma-sidebar-link",
        locked: !stockTransferEnabled,
      },
      {
        label: "Network Oversight",
        href: "/hq/oversight",
        icon: BarChart3,
        themeClass: "pharma-sidebar-link",
      },
    ];
    if (role === "SUPER_ADMIN") {
      items.push({
        label: "Central Admin",
        href: "/super-admin",
        icon: ShieldAlert,
        themeClass: "ca-sidebar-link theme-blue",
      });
    }
    return items;
  }

  const branchItems: NavItem[] = [
    {
      label: "Pharmacy & Billing",
      href: "/branch",
      icon: LayoutDashboard,
      themeClass: "pharma-sidebar-link",
    },
    {
      label: "Inventory",
      href: "/branch/inventory",
      icon: Boxes,
      themeClass: "pharma-sidebar-link",
    },
    ...(role !== "CASHIER"
      ? [
          {
            label: "Stock Transfers",
            href: "/branch/stock-transfers",
            icon: ArrowLeftRight,
            themeClass: "pharma-sidebar-link",
            locked: !stockTransferEnabled,
          },
        ]
      : []),
    {
      label: "Manage Vendors",
      href: "/branch/vendors",
      icon: Truck,
      themeClass: "pharma-sidebar-link",
    },
    {
      label: "Purchase Invoices",
      href: "/branch/purchase-invoices",
      icon: FileText,
      themeClass: "pharma-sidebar-link",
    },
    {
      label: "Vendor Returns",
      href: "/branch/vendor-returns",
      icon: RotateCcw,
      themeClass: "pharma-sidebar-link",
    },
    {
      label: "Collections",
      href: "/branch/collections",
      icon: Wallet,
      themeClass: "pharma-sidebar-link",
    },
  ];

  if (role === "HQ_ADMIN" || role === "SUPER_ADMIN") {
    branchItems.push({
      label: "Master Console",
      href: "/hq",
      icon: Store,
      themeClass: "pharma-sidebar-link",
    });
  }
  if (role === "SUPER_ADMIN") {
    branchItems.push({
      label: "Central Admin",
      href: "/super-admin",
      icon: ShieldAlert,
      themeClass: "ca-sidebar-link theme-blue",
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
  const stockTransferEnabled = tenant?.modules?.stock_transfer !== false;
  const navItems = getNavItems(tier, user.role, stockTransferEnabled);
  const tierMeta = TIER_TITLES[tier];
  const pageTitle = getPageTitleFromPath(pathname, tierMeta.title);
  const isSuperAdminShell = tier === "SUPER_ADMIN";

  const shellBrandTitle = isSuperAdminShell
    ? "Medical 365"
    : branding.displayName || tenant?.name || "Medical 365";

  const hasCustomLogo =
    !isSuperAdminShell &&
    branding.whiteLabelActive &&
    Boolean(branding.logoUrl) &&
    branding.logoUrl !== "/medical365-logo.png";

  async function handleLogout() {
    setLoggingOut(true);
    let targetRedirect =
      user.role === "SUPER_ADMIN" && !isImpersonating
        ? "/super-admin/login"
        : tenant?.slug && !isSubdomainOrCustomDomainBrowser()
          ? `/${encodeURIComponent(tenant.slug)}/login`
          : "/login";

    try {
      const res = await apiFetch<{ ok?: boolean; redirectTo?: string }>(
        "/api/v1/auth/logout",
        {
          method: "POST",
          headers: {
            "x-requested-with": "fetch",
            Accept: "application/json",
          },
        }
      );
      if (
        res.data?.redirectTo &&
        (res.data.redirectTo !== "/login" || targetRedirect === "/login")
      ) {
        targetRedirect = res.data.redirectTo;
      }
    } catch {
      // Fallback computed above handles offline/network cases cleanly
    }

    window.location.assign(targetRedirect);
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
          {!collapsed || isMobile ? (
            hasCustomLogo ? (
              <>
                <BrandMark
                  displayName={shellBrandTitle}
                  logoUrl={branding.logoUrl}
                  size="sm"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold tracking-tight text-slate-900">
                    {shellBrandTitle}
                  </p>
                  <p className="truncate text-[11px] font-medium text-slate-500">
                    {tierMeta.subtitle}
                  </p>
                </div>
              </>
            ) : (
              <BrandMark
                displayName="Medical 365"
                logoUrl="/medical365-logo.png"
                variant="full"
                size="sm"
              />
            )
          ) : (
            <BrandMark
              displayName={shellBrandTitle}
              logoUrl={hasCustomLogo ? branding.logoUrl : undefined}
              variant="icon"
              size="sm"
            />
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
              title={
                collapsed && !isMobile
                  ? item.locked
                    ? `${item.label} (Locked)`
                    : item.label
                  : undefined
              }
              className={cn(
                "sidebar-link",
                item.themeClass,
                isActive && "active",
                item.locked && !isActive && "opacity-80",
                collapsed && !isMobile && "justify-center px-3"
              )}
            >
              <span className="sidebar-link-icon">
                <Icon className="h-[18px] w-[18px]" />
              </span>
              {(!collapsed || isMobile) && (
                <>
                  <span className="sidebar-link-text">{item.label}</span>
                  {item.locked && (
                    <Lock
                      className="ml-auto h-3.5 w-3.5 shrink-0 text-amber-500"
                      aria-label="Module locked"
                    />
                  )}
                </>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Outlet / Tenant Footer Card + Sign out (with pb-5 clearance) */}
      <div className="border-t border-slate-200 p-3 pb-5">
        {(!collapsed || isMobile) && (
          <div className="mb-2.5 rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-xs font-bold text-slate-800">
                {branch
                  ? `${branch.code} · ${branch.name}`
                  : tenant
                    ? tenant.name
                    : shellBrandTitle}
              </p>
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 shrink-0">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Live
              </span>
            </div>
            <p className="truncate text-[11px] text-slate-500 mt-0.5">
              {tenant?.subdomain
                ? `${tenant.subdomain} · ${tenant.plan}`
                : tierMeta.subtitle}
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-100 disabled:opacity-60",
            collapsed && !isMobile ? "px-2" : ""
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
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 w-[238px] max-w-[85vw] border-r border-slate-200 bg-white shadow-2xl">
              {renderSidebarContent(true)}
            </aside>
          </div>
        )}

        {/* Main Workspace Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* 64px Sticky HMS Topbar */}
          <header className="no-print erp-topbar">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="inline-flex items-center justify-center rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="flex items-center gap-2 min-w-0 text-sm">
                <span className="font-bold text-slate-800 truncate">
                  {pageTitle}
                </span>
                <span className="text-slate-300 font-light">/</span>
                <span
                  className={
                    isSuperAdminShell
                      ? "ca-bc-tag shrink-0"
                      : "pharma-bc-tag shrink-0"
                  }
                >
                  {ROLE_LABELS[user.role]}
                </span>
                {branch ? (
                  <span className="hidden md:inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800">
                    {branch.code} · {branch.name}
                  </span>
                ) : tenant ? (
                  <span className="hidden md:inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-800">
                    {tenant.name}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-3.5">
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-600 tabular-nums">
                <CalendarRange className="h-3.5 w-3.5 text-teal-600" />
                {fiscalYearLabel}
              </span>

              <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3.5">
                <div className="relative">
                  <div
                    className={
                      isSuperAdminShell
                        ? "ca-avatar-circle"
                        : "pharma-avatar-circle"
                    }
                  >
                    {getInitials(user.name)}
                  </div>
                  <span className="ca-avatar-online" />
                </div>
                <div className="hidden sm:block leading-tight">
                  <p className="text-xs font-bold text-slate-900">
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
          <main className="flex-1 min-w-0">{children}</main>
        </div>
      </div>
    </div>
  );
}
