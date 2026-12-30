import { redirect } from "next/navigation";
import { getRoleHomePath, getServerSession } from "@/lib/auth";

export default async function HomePage() {
  const session = await getServerSession();

  if (!session) {
    redirect("/login");
  }

  redirect(getRoleHomePath(session.role));
}
