import type { ReactNode } from "react";
import { fetchProtectedBackend, type AccessContext } from "@/lib/auth";
import { AppShell } from "@/components/layout/app-shell";

interface HqLayoutPayload {
  access: AccessContext;
}

export default async function HqLayout({ children }: { children: ReactNode }) {
  const { access } = await fetchProtectedBackend<HqLayoutPayload>(
    "/api/v1/dashboard/hq"
  );
  const { session, user, tenant, branch, impersonatorName } = access;

  return (
    <AppShell
      tier="HQ"
      user={{ name: user.name, email: user.email, role: user.role }}
      tenant={tenant}
      branch={branch}
      isImpersonating={Boolean(session.impersonatedBy)}
      impersonatedBy={session.impersonatedBy}
      impersonatorName={impersonatorName}
    >
      {children}
    </AppShell>
  );
}
