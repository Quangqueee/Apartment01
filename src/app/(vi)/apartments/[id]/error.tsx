"use client";

import { ApartmentRouteError } from "@/components/apartment-route-error";

export default function ApartmentError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <ApartmentRouteError error={error} reset={reset} />;
}
