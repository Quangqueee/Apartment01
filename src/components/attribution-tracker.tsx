"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { captureAttributionFromWindow } from "@/lib/attribution";

export default function AttributionTracker() {
  const pathname = usePathname();

  useEffect(() => {
    captureAttributionFromWindow();
  }, [pathname]);

  return null;
}
