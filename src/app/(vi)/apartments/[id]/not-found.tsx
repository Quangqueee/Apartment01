import Link from "next/link";
import { Home, Search, SearchX } from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";

export default function ApartmentNotFound() {
  return (
    <div className="flex flex-col min-h-screen bg-gray-50/50">
      <Header />
      <main className="flex-1 flex flex-col items-center justify-center px-6 py-20">
        <div className="bg-white p-8 sm:p-10 md:p-12 rounded-[2rem] shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-gray-100 max-w-lg w-full text-center">
          <div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-6 border border-gray-100">
            <SearchX className="h-9 w-9 text-gray-400" strokeWidth={1.5} />
          </div>

          <h1 className="text-2xl md:text-3xl font-bold text-gray-900 mb-3 font-headline tracking-tight">
            Không tìm thấy căn hộ
          </h1>

          <p className="text-gray-500 mb-8 leading-relaxed text-[15px] md:text-base">
            Rất tiếc, căn hộ bạn đang tìm không tồn tại, đã được cho thuê hoặc vừa được gỡ bỏ khỏi hệ thống của{" "}
            <strong>Hanoi Residences</strong>.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href="/tim-kiem?available=1"
              className="flex items-center justify-center gap-2 py-3.5 px-6 bg-gray-900 text-white rounded-xl font-semibold hover:bg-primary transition-all shadow-sm active:scale-95"
            >
              <Search className="h-4 w-4" />
              Xem căn đang trống
            </Link>

            <Link
              href="/tim-kiem"
              className="flex items-center justify-center gap-2 py-3.5 px-5 bg-white text-gray-700 border border-gray-200 rounded-xl font-semibold hover:bg-gray-50 transition-all active:scale-95"
            >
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
