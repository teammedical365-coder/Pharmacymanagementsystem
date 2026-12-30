import { getRoleHomePath, getServerSession } from "@/lib/auth";
import { LoginForm } from "@/components/auth/login-form";

interface LoginPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;

  const session = await getServerSession();
  const activeSession = session
    ? {
        name: session.name,
        email: session.email,
        role: session.role,
        homePath: getRoleHomePath(session.role),
      }
    : null;

  return <LoginForm nextPath={rawNext} activeSession={activeSession} />;
}
