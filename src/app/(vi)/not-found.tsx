import Link from "next/link";
import { Home, Search, SearchX } from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";

export default function ViNotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-[#FBF8F3]">
      <Header />
      <main className="flex flex-1 flex-col items-center justify-center px-6 py-20">
        <div className="w-full max-w-lg rounded-[2rem] border border-stone-200 bg-white p-8 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)] sm:p-10 md:p-12">
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full border border-stone-200 bg-stone-50">
            <SearchX className="h-9 w-9 text-stone-400" strokeWidth={1.5} />
          </div>

          <p className="text-xs font-bold uppercase tracking-widest text-[#2D4A3E]">
            404
          </p>
          <h1 className="mt-2 font-headline text-2xl font-bold tracking-tight text-[#1E332A] md:text-3xl">
            Không tìm thấy trang
          </h1>

          <p className="mt-3 text-[15px] leading-relaxed text-stone-600 md:text-base">
            Đường dẫn bạn truy cập không tồn tại hoặc đã được chuyển sang địa
            chỉ mới trên <strong>Hanoi Residences</strong>.
          </p>

          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="/tim-kiem"
              className="flex items-center justify-center gap-2 rounded-full bg-[#2D4A3E] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E332A]"
            >
              <Search className="h-4 w-4" />
              Tìm kiếm căn hộ
            </Link>

            <Link
              href="/"
              className="flex items-center justify-center gap-2 rounded-full border border-stone-200 bg-white px-6 py-3 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-50"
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
