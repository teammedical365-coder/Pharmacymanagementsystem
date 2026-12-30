import {
  fetchProtectedBackend,
  type AccessContext,
  type AccessTenant,
} from "@/lib/auth";
import { StockTransfersPanel } from "@/components/pharmacy/stock-transfers-panel";

interface HqStockTransfersPayload {
  access: AccessContext;
  tenant?: AccessTenant | null;
}

export default async function HqStockTransfersPage() {
  const data = await fetchProtectedBackend<HqStockTransfersPayload>(
    "/api/v1/dashboard/hq"
  );
  const resolvedTenant = data.access.tenant ?? data.tenant ?? null;
  const stockTransferEnabled = Boolean(resolvedTenant?.modules?.stock_transfer);

  return (
    <StockTransfersPanel
      mode="hq"
      moduleEnabled={stockTransferEnabled}
    />
  );
}
