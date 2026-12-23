import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Calculator, CircleHelp, MapPin, ShieldCheck } from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { PUBLIC_MAP_ENABLED } from "@/lib/constants";
import { districtPath } from "@/lib/districts";
import { HOME_INNER_DISTRICTS } from "@/lib/data";

export const metadata: Metadata = {
  title: "Cẩm nang thuê căn hộ nội đô Hà Nội",
  description:
    "Kinh nghiệm chọn quận, kiểm tra PCCC cơ bản, so sánh giá điện dịch vụ với bậc thang EVN và hướng dẫn đặt cọc – đăng ký tạm trú tại Hà Nội.",
  alternates: {
    canonical: "/cam-nang",
  },
};

const GUIDE_CARDS = [
  {
    title: "Tính tổng chi phí thuê nhà thật (so sánh EVN)",
    description:
      "Ước tính chi phí hàng tháng gồm giá thuê gốc, điện, nước, dịch vụ và mạng trước khi chốt căn.",
    href: "/cong-cu/tinh-chi-phi-thue-nha",
    cta: "Mở công cụ tính chi phí",
    icon: Calculator,
  },
  {
    title: "Câu hỏi thường gặp khi thuê nhà Hà Nội",
    description:
      "Giải đáp chi tiết về phí môi giới, tiền cọc, thời hạn hợp đồng, thú cưng và thủ tục đăng ký tạm trú.",
    href: "/faq",
    cta: "Xem giải đáp",
    icon: CircleHelp,
  },
  ...(PUBLIC_MAP_ENABLED
    ? [
        {
          title: "Bản đồ căn hộ theo khu vực",
          description:
            "Tìm kiếm trực quan theo vị trí gần nơi làm việc, trường đại học và xem mặt bằng giá từng quận.",
          href: "/tim-kiem?view=map",
          cta: "Mở bản đồ căn hộ",
          icon: MapPin,
        },
      ]
    : []),
  {
    title: "Danh sách kiểm tra PCCC cơ bản khi xem nhà",
    description:
      "Quan sát bình chữa cháy, lối thoát hiểm, cầu thang bộ thông thoáng và trao đổi rõ với chủ nhà trước khi ký.",
    href: "/tim-kiem",
    cta: "Khám phá căn hộ đã khảo sát",
    icon: ShieldCheck,
  },
] as const;

export default function CamNangPage() {
  return (
    <>
      <Header />
      <div className="min-h-screen bg-white py-10 lg:py-14">
        <div className="container mx-auto space-y-12 px-4 md:px-6">
          <div className="max-w-3xl space-y-3">
            <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
              Cẩm nang người thuê Hà Nội
            </p>
            <h1 className="font-headline text-3xl font-bold tracking-tight text-[#1E332A] md:text-4xl">
              Kinh nghiệm thuê căn hộ nội đô minh bạch &amp; an toàn
            </h1>
            <p className="text-sm leading-relaxed text-stone-600 md:text-base">
              Tổng hợp công cụ dự toán chi phí, mặt bằng giá theo quận và những
              lưu ý thực tế giúp bạn chọn được không gian sống phù hợp ngay từ
              lần xem đầu tiên.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {GUIDE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.title}
                  href={card.href}
                  className="group flex flex-col justify-between rounded-2xl border border-stone-200 bg-[#F7F8F5] p-6 transition-all hover:-translate-y-0.5 hover:border-[#CDA533] hover:bg-white hover:shadow-md"
                >
                  <div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#2D4A3E] text-[#CDA533]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h2 className="mt-4 font-headline text-xl font-bold text-[#1E332A]">
                      {card.title}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-stone-600">
                      {card.description}
                    </p>
                  </div>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-[#2D4A3E] group-hover:text-[#B89124]">
                    <span>{card.cta}</span>
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </Link>
              );
            })}
          </div>

          <section className="rounded-3xl border border-stone-200 bg-[#FAFBF9] p-6 md:p-8">
            <h2 className="font-headline text-2xl font-bold text-[#1E332A]">
              Khám phá thị trường thuê theo 8 quận nội đô
            </h2>
            <p className="mt-1.5 text-sm text-stone-600">
              Xem danh sách căn hộ đang mở và giá thuê trung vị thực tế (khi đủ
              mẫu ≥ 5 căn) tại từng quận.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {HOME_INNER_DISTRICTS.map((district) => (
                <Link
                  key={district}
                  href={districtPath(district)}
                  className="flex items-center justify-between rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm font-bold text-[#1E332A] transition-colors hover:border-[#CDA533] hover:text-[#2D4A3E]"
                >
                  <span>{district}</span>
                  <ArrowRight className="h-4 w-4 text-[#CDA533]" />
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
      <Footer />
    </>
  );
}
