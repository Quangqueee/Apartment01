"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw, Search } from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";

export function ApartmentRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Apartment route error:", error);
  }, [error]);

  return (
    <div className="flex flex-col min-h-screen bg-gray-50/50">
      <Header />
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-20">
        <div className="bg-white p-8 sm:p-10 md:p-12 rounded-[2rem] shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-gray-100 max-w-lg w-full text-center">
          <div className="w-20 h-20 bg-amber-50 rounded-full flex items-center justify-center mx-auto mb-6 border border-amber-100">
            <AlertTriangle className="h-9 w-9 text-amber-600" strokeWidth={1.5} />
          </div>

          <h1 className="text-2xl md:text-3xl font-bold text-gray-900 mb-3 font-headline tracking-tight">
            Không thể tải thông tin căn hộ lúc này
          </h1>

          <p className="text-gray-500 mb-8 leading-relaxed text-[15px] md:text-base">
            Hệ thống đang gặp gián đoạn tạm thời. Vui lòng thử tải lại trang hoặc quay về trang tìm kiếm căn hộ.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <button
              type="button"
              onClick={() => reset()}
              className="flex items-center justify-center gap-2 py-3.5 px-6 bg-gray-900 text-white rounded-xl font-semibold hover:bg-primary transition-all shadow-sm active:scale-95"
            >
              <RotateCcw className="h-4 w-4" />
              Thử lại
            </button>

            <Link
              href="/tim-kiem"
              className="flex items-center justify-center gap-2 py-3.5 px-5 bg-white text-gray-700 border border-gray-200 rounded-xl font-semibold hover:bg-gray-50 transition-all active:scale-95"
            >
              <Search className="h-4 w-4" />
              Tìm kiếm căn hộ
            </Link>

            <Link
              href="/"
              className="flex items-center justify-center gap-2 py-3.5 px-5 bg-white text-gray-700 border border-gray-200 rounded-xl font-semibold hover:bg-gray-50 transition-all active:scale-95"
            >
              <Home className="h-4 w-4" />
              Trang chủ
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
