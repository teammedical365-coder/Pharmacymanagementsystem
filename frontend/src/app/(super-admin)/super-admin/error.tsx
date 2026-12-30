"use client";

import { RouteErrorView } from "@/components/ui/route-error-view";

export default function SuperAdminError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <RouteErrorView
      error={error}
      reset={reset}
      backHref="/super-admin"
      backLabel="Back to Super Admin"
    />
  );
}
