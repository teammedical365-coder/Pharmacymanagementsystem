import { fetchProtectedBackend } from "@/lib/auth";
import {
  TenantMasterConsole,
  type TenantDetailPayload,
} from "@/components/super-admin/tenant-master-console";

interface TenantDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function SuperAdminTenantDetailPage({
  params,
}: TenantDetailPageProps) {
  const { id } = await params;

  const data = await fetchProtectedBackend<TenantDetailPayload>(
    `/api/v1/super-admin/tenants/${encodeURIComponent(id)}`
  );

  return <TenantMasterConsole initialData={data} />;
}
