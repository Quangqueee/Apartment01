import type { Metadata } from "next";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { CostCalculatorPageClient } from "@/components/help/help-pages-client";

export const metadata: Metadata = {
  title: "Tính tổng chi phí thuê nhà thật tại Hà Nội",
  description:
    "Công cụ ước tính tổng chi phí thuê căn hộ thực tế hàng tháng tại Hà Nội gồm giá thuê gốc, điện dịch vụ, nước (theo người hoặc theo khối), phí dịch vụ chung và mạng internet.",
  alternates: {
    canonical: "/cong-cu/tinh-chi-phi-thue-nha",
    languages: {
      "vi-VN": "/cong-cu/tinh-chi-phi-thue-nha",
      en: "/en/tools/rent-cost-calculator",
      "x-default": "/cong-cu/tinh-chi-phi-thue-nha",
    },
  },
};

export default function EvnCostCalculatorPage() {
  return (
    <>
      <Header />
      <CostCalculatorPageClient />
      <Footer />
    </>
  );
}
