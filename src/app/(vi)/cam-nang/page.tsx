import type { Metadata } from "next";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { CamNangPageClient } from "@/components/help/help-pages-client";
import { HOME_INNER_DISTRICTS } from "@/lib/data";

export const metadata: Metadata = {
  title: "Cẩm nang thuê căn hộ nội đô Hà Nội",
  description:
    "Kinh nghiệm chọn quận, kiểm tra PCCC cơ bản, so sánh giá điện dịch vụ với bậc thang EVN và hướng dẫn đặt cọc – đăng ký tạm trú tại Hà Nội.",
  alternates: {
    canonical: "/cam-nang",
    languages: {
      "vi-VN": "/cam-nang",
      en: "/en/guide",
      "x-default": "/cam-nang",
    },
  },
};

export default function CamNangPage() {
  return (
    <>
      <Header />
      <CamNangPageClient districts={HOME_INNER_DISTRICTS} />
      <Footer />
    </>
  );
}
