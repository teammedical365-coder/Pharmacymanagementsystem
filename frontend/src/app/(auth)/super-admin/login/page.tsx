import type { Metadata } from "next";
import { getRoleHomePath, getServerSession } from "@/lib/auth";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Super Admin Sign In — Medical 365",
  robots: {
    index: false,
    follow: false,
  },
};

interface SuperAdminLoginPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function SuperAdminLoginPage({
  searchParams,
}: SuperAdminLoginPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;

  const session = await getServerSession();
  const activeSession =
    session && session.role === "SUPER_ADMIN"
      ? {
          name: session.name,
          email: session.email,
          role: session.role,
          homePath: getRoleHomePath(session.role),
        }
      : null;

  return (
    <LoginForm
      portalMode="super_admin"
      nextPath={rawNext}
      activeSession={activeSession}
    />
  );
}
