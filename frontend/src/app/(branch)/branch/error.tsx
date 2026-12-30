"use client";

import { RouteErrorView } from "@/components/ui/route-error-view";

export default function BranchError({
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
      backHref="/branch"
      backLabel="Back to Branch Console"
    />
  );
}
