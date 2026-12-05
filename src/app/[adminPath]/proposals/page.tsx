"use client";

import { Suspense } from "react";
import ProposalsManager from "@/components/proposals-manager";

export default function AdminProposalsPage() {
  return (
    <Suspense fallback={null}>
      <ProposalsManager mode="profile" />
    </Suspense>
  );
}
