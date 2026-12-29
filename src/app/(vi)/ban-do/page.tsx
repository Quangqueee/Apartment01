import { Suspense } from "react";
import type { Metadata } from "next";
import InternalMapPage from "@/components/internal-map-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Bản đồ căn hộ nội bộ",
  robots: {
    index: false,
    follow: false,
  },
};

export default function BanDoPage() {
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-[66] flex h-[100dvh] w-full items-center justify-center bg-[#F7F8F5] text-sm font-medium text-stone-500">
          Đang tải bản đồ...
        </div>
      }
    >
      <InternalMapPage />
    </Suspense>
  );
}
