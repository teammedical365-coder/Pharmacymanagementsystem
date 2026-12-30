import {
  fetchProtectedBackend,
  type AccessContext,
  type AccessTenant,
} from "@/lib/auth";
import { StockTransfersPanel } from "@/components/pharmacy/stock-transfers-panel";

interface BranchStockTransfersPayload {
  access: AccessContext;
  tenant?: AccessTenant | null;
}

export default async function BranchStockTransfersPage() {
  const data = await fetchProtectedBackend<BranchStockTransfersPayload>(
    "/api/v1/dashboard/branch"
  );
  const resolvedTenant = data.access.tenant ?? data.tenant ?? null;
  const stockTransferEnabled = Boolean(resolvedTenant?.modules?.stock_transfer);

  return (
    <StockTransfersPanel
      mode="branch"
      moduleEnabled={stockTransferEnabled}
    />
  );
}
