"use client";

import { Camera, ShieldCheck, ReceiptText, CalendarCheck2 } from "lucide-react";
import { useLocaleCurrency } from "@/context/locale-currency-context";

const VERIFICATION_STEPS = {
  vi: [
    {
      number: "01",
      title: "Khảo sát thực tế",
      description:
        "Đội ngũ khảo sát thực tế không gian, ánh sáng và tình trạng nội thất theo nguồn tin từ chủ nhà, cập nhật lại khi có thay đổi.",
      icon: Camera,
    },
    {
      number: "02",
      title: "Ghi nhận hiện trạng PCCC cơ bản",
      description:
        "Ưu tiên giới thiệu các tòa nhà có trang bị cơ bản như bình chữa cháy, lối thoát hiểm và hỗ trợ khách thuê đối chiếu thông tin với chủ nhà trước khi ký hợp đồng.",
      icon: ShieldCheck,
    },
    {
      number: "03",
      title: "Minh bạch giá thuê & phụ phí",
      description:
        "Niêm yết giá theo đồng Việt Nam tròn và công khai điện, nước, mạng, phí dịch vụ ngay khi có dữ liệu từ chủ nhà.",
      icon: ReceiptText,
    },
    {
      number: "04",
      title: "Xác nhận tình trạng trống định kỳ",
      description:
        "Cập nhật ngày trống thực tế và rà soát lại thông tin trước mỗi lịch hẹn để khách không mất thời gian xem căn đã thuê.",
      icon: CalendarCheck2,
    },
  ],
  en: [
    {
      number: "01",
      title: "On-site inspection",
      description:
        "Our team checks layout, natural light, and furnishing condition from landlord sources and updates listings whenever details change.",
      icon: Camera,
    },
    {
      number: "02",
      title: "Basic fire safety check",
      description:
        "We prioritize buildings with basic extinguishers and exit routes, and help tenants verify safety details with landlords before signing.",
      icon: ShieldCheck,
    },
    {
      number: "03",
      title: "Transparent rent & fees",
      description:
        "Rent is clearly listed in VND (with optional USD estimate) alongside electricity, water, internet, and service fees whenever available.",
      icon: ReceiptText,
    },
    {
      number: "04",
      title: "Regular availability checks",
      description:
        "Move-in dates and unit status are reconfirmed before every viewing so you never waste time visiting an already rented apartment.",
      icon: CalendarCheck2,
    },
  ],
} as const;

export default function HomeVerificationSection() {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const steps = VERIFICATION_STEPS[locale];

  return (
    <section
      aria-labelledby="verification-heading"
      className="border-b border-stone-200/70 bg-[#F7F8F5] py-12 lg:py-16"
    >
      <div className="container mx-auto px-4 md:px-6">
        <div className="mx-auto mb-8 max-w-2xl text-center lg:mb-10">
          <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
            {isEn ? "Hanoi Residences Standard" : "Tiêu chuẩn Hanoi Residences"}
          </p>
          <h2
            id="verification-heading"
            className="mt-1.5 font-headline text-2xl font-bold tracking-tight text-[#1E332A] md:text-3xl"
          >
            {isEn
              ? "Our 4-step apartment screening process"
              : "Quy trình 4 bước chọn lọc & khảo sát căn hộ"}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-stone-600">
            {isEn
              ? "Every listing is carefully screened before we recommend it, giving you peace of mind on photos, costs, and everyday living conditions."
              : "Chúng tôi chọn lọc kỹ từng căn hộ trước khi giới thiệu để bạn yên tâm về hình ảnh, chi phí và điều kiện sinh hoạt an toàn."}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.number}
                className="flex flex-col rounded-2xl border border-stone-200/80 bg-white p-5 shadow-2xs transition-colors hover:border-[#CDA533]/70"
              >
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#2D4A3E] text-[#CDA533]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="font-headline text-2xl font-bold text-[#CDA533]/80 tabular-nums">
                    {step.number}
                  </span>
                </div>
                <h3 className="text-base font-bold leading-snug text-[#1E332A]">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-stone-600">
                  {step.description}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
