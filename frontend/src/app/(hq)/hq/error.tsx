"use client";

import { RouteErrorView } from "@/components/ui/route-error-view";

export default function HqError({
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
      backHref="/hq"
      backLabel="Back to HQ Console"
    />
  );
}
