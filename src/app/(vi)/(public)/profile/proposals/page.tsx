"use client";

import { Suspense } from "react";
import Header from "@/components/header";
import Footer from "@/components/footer";
import ProposalsManager from "@/components/proposals-manager";

export default function MyProposalsPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#fbf8f3]">
      <Header />
      <main className="flex-1 container mx-auto px-4 py-8 md:px-6 max-w-5xl">
        <Suspense fallback={null}>
          <ProposalsManager mode="profile" />
        </Suspense>
      </main>
      <Footer />
    </div>
  );
}
