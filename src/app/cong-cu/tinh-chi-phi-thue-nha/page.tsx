import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";
import EvnCostCalculator from "@/components/evn-cost-calculator";

export const metadata: Metadata = {
  title: "Tính tổng chi phí thuê nhà thật tại Hà Nội (so sánh điện EVN)",
  description:
    "Công cụ ước tính tổng chi phí thuê căn hộ thực tế hàng tháng tại Hà Nội gồm giá thuê gốc, điện dịch vụ so với bậc thang EVN, nước, dịch vụ và mạng internet.",
  alternates: {
    canonical: "/cong-cu/tinh-chi-phi-thue-nha",
  },
};

export default function EvnCostCalculatorPage() {
  return (
    <>
      <Header />
      <div className="min-h-screen bg-[#F7F8F5] py-10 lg:py-14">
        <div className="container mx-auto space-y-8 px-4 md:px-6">
          <nav
            aria-label="Breadcrumb"
            className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500"
          >
            <Link href="/" className="hover:text-[#2D4A3E] hover:underline">
              Trang chủ
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <Link
              href="/cam-nang"
              className="hover:text-[#2D4A3E] hover:underline"
            >
              Cẩm nang
            </Link>
            <ChevronRight className="h-3.5 w-3.5" />
            <span className="font-semibold text-[#1E332A]">
              Tính tổng chi phí thuê nhà
            </span>
          </nav>

          <div className="max-w-3xl space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
              Công cụ minh bạch chi phí
            </p>
            <h1 className="font-headline text-3xl font-bold tracking-tight text-[#1E332A] md:text-4xl">
              Tính tổng chi phí thuê nhà thật tại Hà Nội
            </h1>
            <p className="text-sm leading-relaxed text-stone-600 md:text-base">
              Đừng chỉ nhìn giá thuê niêm yết. Nhập thêm số người ở, mùa dùng
              điều hòa và các khoản phụ phí để biết chính xác số tiền cần dự trù
              mỗi tháng và chênh lệch giữa điện dịch vụ với bậc thang EVN.
            </p>
          </div>

          <EvnCostCalculator />
        </div>
      </div>
      <Footer />
    </>
  );
}
