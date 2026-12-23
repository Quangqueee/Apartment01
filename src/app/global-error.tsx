"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Global error:", error);
  }, [error]);

  return (
    <html lang="vi">
      <head>
        <title>Tạm thời gián đoạn | Hanoi Residences</title>
        <meta
          name="description"
          content="Hanoi Residences tạm thời gặp sự cố hiển thị. Vui lòng tải lại trang để tiếp tục tìm kiếm căn hộ tại Hà Nội."
        />
      </head>
      <body className="min-h-dvh bg-[#FBF8F3] font-sans text-stone-900 antialiased">
        <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-16 text-center">
          <div className="mx-auto max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
            <h1 className="text-xl font-bold text-[#1E332A]">
              Hệ thống tạm thời gián đoạn
            </h1>
            <p className="mt-2 text-sm text-stone-600">
              Đã xảy ra lỗi hiển thị ngoài ý muốn. Vui lòng tải lại trang để tiếp tục.
            </p>
            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => reset()}
                className="rounded-full bg-[#2D4A3E] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E332A]"
              >
                Tải lại
              </button>
              <button
                type="button"
                onClick={() => window.location.assign("/")}
                className="rounded-full border border-stone-200 bg-white px-5 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-50"
              >
                Trang chủ
              </button>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
