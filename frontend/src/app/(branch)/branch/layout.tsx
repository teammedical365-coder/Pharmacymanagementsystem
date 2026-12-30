import type { ReactNode } from "react";
import {
  fetchProtectedBackend,
  type AccessContext,
  type AccessTenant,
} from "@/lib/auth";
import { AppShell } from "@/components/layout/app-shell";

interface BranchLayoutPayload {
  access: AccessContext;
  tenant?: AccessTenant | null;
}

export default async function BranchLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { access, tenant: overviewTenant } =
    await fetchProtectedBackend<BranchLayoutPayload>("/api/v1/dashboard/branch");
  const { session, user, tenant, branch, impersonatorName } = access;

  return (
    <AppShell
      tier="BRANCH"
      user={{ name: user.name, email: user.email, role: user.role }}
      tenant={tenant ?? overviewTenant ?? null}
      branch={branch}
      isImpersonating={Boolean(session.impersonatedBy)}
      impersonatedBy={session.impersonatedBy}
      impersonatorName={impersonatorName}
    >
      {children}
    </AppShell>
  );
}
