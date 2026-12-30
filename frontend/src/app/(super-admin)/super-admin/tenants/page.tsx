import { fetchProtectedBackend } from "@/lib/auth";
import {
  TenantsDirectory,
  type TenantsListResponse,
} from "@/components/super-admin/tenants-directory";

interface TenantsPageProps {
  searchParams: Promise<{
    search?: string | string[];
    status?: string | string[];
    plan?: string | string[];
    page?: string | string[];
    new?: string | string[];
  }>;
}

function pickStr(val?: string | string[]): string {
  if (Array.isArray(val)) return val[0] ?? "";
  return val ?? "";
}

export default async function SuperAdminTenantsPage({
  searchParams,
}: TenantsPageProps) {
  const sp = await searchParams;
  const search = pickStr(sp.search).trim();
  const status = (pickStr(sp.status) || "ALL").toUpperCase();
  const plan = (pickStr(sp.plan) || "ALL").toUpperCase();
  const page = pickStr(sp.page) || "1";
  const openNew = pickStr(sp.new) === "1";

  const params = new URLSearchParams();
  if (search) params.set("search", search);
  if (status !== "ALL") params.set("status", status);
  if (plan !== "ALL") params.set("plan", plan);
  params.set("page", page);
  params.set("limit", "10");

  const data = await fetchProtectedBackend<TenantsListResponse>(
    `/api/v1/super-admin/tenants?${params.toString()}`
  );

  return (
    <TenantsDirectory
      initialData={data}
      initialSearch={search}
      initialStatus={status}
      initialPlan={plan}
      initialOpenNew={openNew}
    />
  );
}
