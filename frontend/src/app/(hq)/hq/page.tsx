import { getServerSession } from "@/lib/auth";
import { HqWebsiteSyncCard } from "@/components/hq/hq-website-sync-card";
import { PharmacyDashboardBilling } from "@/components/pharmacy/pharmacy-dashboard-billing";

export default async function HqPharmacyPage() {
  const session = await getServerSession();
  const isHqOwner = session?.role === "HQ_ADMIN";

  return (
    <PharmacyDashboardBilling
      topBanner={isHqOwner ? <HqWebsiteSyncCard isHqOwner={isHqOwner} /> : null}
    />
  );
}
