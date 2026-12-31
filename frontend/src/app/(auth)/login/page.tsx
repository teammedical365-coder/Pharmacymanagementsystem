import { headers } from "next/headers";
import { getRoleHomePath, getServerSession } from "@/lib/auth";
import {
  getRequestTenantContext,
  resolveTenantFromHost,
} from "@/lib/tenant-context";
import { LoginForm } from "@/components/auth/login-form";
import { PharmacyFinderCard } from "@/components/auth/pharmacy-finder-card";

interface LoginPageProps {
  searchParams: Promise<{
    next?: string | string[];
    tenant?: string | string[];
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const rawTenant = Array.isArray(params.tenant)
    ? params.tenant[0]
    : params.tenant;
  const querySlug = (rawTenant ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");

  const headersList = await headers();
  const headerSlug = (headersList.get("x-tenant-slug") ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
  const effectiveSlug = headerSlug || querySlug;

  let tenantContext = await getRequestTenantContext();
  if (querySlug && !headerSlug && !tenantContext.tenant) {
    const host =
      headersList.get("x-tenant-host") ?? headersList.get("host") ?? "";
    tenantContext = await resolveTenantFromHost(host, querySlug);
  }

  if (tenantContext.tenantNotFound || (effectiveSlug && !tenantContext.tenant)) {
    return (
      <LoginForm
        portalMode="tenant"
        tenantSlug={effectiveSlug}
        tenantNotFound
      />
    );
  }

  if (!tenantContext.tenant) {
    return <PharmacyFinderCard nextPath={rawNext} />;
  }

  const session = await getServerSession();
  const matchingTenantSession =
    session &&
    session.role !== "SUPER_ADMIN" &&
    session.tenantId === tenantContext.tenant.id
      ? {
          name: session.name,
          email: session.email,
          role: session.role,
          homePath: getRoleHomePath(session.role),
        }
      : null;

  return (
    <LoginForm
      portalMode="tenant"
      nextPath={rawNext}
      tenantSlug={tenantContext.tenant.slug}
      activeSession={matchingTenantSession}
    />
  );
}
