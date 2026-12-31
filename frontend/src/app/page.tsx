import { redirect } from "next/navigation";
import { getRoleHomePath, getServerSession } from "@/lib/auth";
import { getRequestTenantContext } from "@/lib/tenant-context";
import { PharmacyFinderCard } from "@/components/auth/pharmacy-finder-card";
import { LoginForm } from "@/components/auth/login-form";

interface HomePageProps {
  searchParams: Promise<{ tenant?: string | string[] }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const session = await getServerSession();
  if (session) {
    redirect(getRoleHomePath(session.role));
  }

  const params = await searchParams;
  const rawQueryTenant = Array.isArray(params.tenant)
    ? params.tenant[0]
    : params.tenant;
  const querySlug = (rawQueryTenant ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");

  const tenantContext = await getRequestTenantContext();

  if (tenantContext.tenant) {
    if (querySlug) {
      redirect(`/${encodeURIComponent(tenantContext.tenant.slug)}/login`);
    }
    redirect("/login");
  }

  if (tenantContext.tenantNotFound || querySlug) {
    return (
      <LoginForm
        portalMode="tenant"
        tenantSlug={querySlug}
        tenantNotFound
      />
    );
  }

  return <PharmacyFinderCard />;
}
