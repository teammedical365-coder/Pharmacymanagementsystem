import type { ReactNode } from "react";
import { fetchProtectedBackend, type AccessContext } from "@/lib/auth";
import { AppShell } from "@/components/layout/app-shell";

interface SuperAdminMePayload {
  access: AccessContext;
}

export default async function SuperAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { access } = await fetchProtectedBackend<SuperAdminMePayload>(
    "/api/v1/super-admin/me"
  );
  const { session, user, tenant, branch, impersonatorName } = access;

  return (
    <AppShell
      tier="SUPER_ADMIN"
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
