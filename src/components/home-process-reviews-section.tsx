"use client";

import {
  SearchCheck,
  CalendarClock,
  ClipboardCheck,
  FileSignature,
} from "lucide-react";
import { useLocaleCurrency } from "@/context/locale-currency-context";

const RENT_PROCESS_STEPS = {
  vi: [
    {
      step: "Bước 1",
      title: "Chọn căn theo nhu cầu",
      description:
        "Lọc trực tuyến theo quận, loại phòng, ngân sách VND tròn hoặc nhắn tiêu chí để chuyên viên đề xuất nhanh.",
      icon: SearchCheck,
    },
    {
      step: "Bước 2",
      title: "Đặt lịch xem nhà miễn phí",
      description:
        "Sắp xếp khung giờ linh hoạt, hỗ trợ đi xem trực tiếp nhiều căn phù hợp trong cùng một buổi.",
      icon: CalendarClock,
    },
    {
      step: "Bước 3",
      title: "Kiểm tra thực tế & bảng phí",
      description:
        "Đối chiếu thiết bị, an toàn PCCC, giá thuê cùng toàn bộ chi phí điện, nước, mạng, dịch vụ trước khi chốt.",
      icon: ClipboardCheck,
    },
    {
      step: "Bước 4",
      title: "Ký hợp đồng & đăng ký tạm trú",
      description:
        "Ký trực tiếp với chủ nhà hoặc đơn vị quản lý, bàn giao chìa khóa và hỗ trợ hướng dẫn tạm trú đầy đủ.",
      icon: FileSignature,
    },
  ],
  en: [
    {
      step: "Step 1",
      title: "Shortlist your favorites",
      description:
        "Filter online by district, layout, and budget, or send us your criteria for a curated shortlist.",
      icon: SearchCheck,
    },
    {
      step: "Step 2",
      title: "Book free viewings",
      description:
        "Pick a flexible time slot and tour multiple matching apartments in one organized trip.",
      icon: CalendarClock,
    },
    {
      step: "Step 3",
      title: "Inspect unit & fee sheet",
      description:
        "Verify appliances, basic fire safety, rent, and all utility/service fees before committing.",
      icon: ClipboardCheck,
    },
    {
      step: "Step 4",
      title: "Sign lease & register stay",
      description:
        "Sign directly with the landlord or operator, receive keys, and get full guidance for temporary residence registration.",
      icon: FileSignature,
    },
  ],
} as const;

export default function HomeProcessReviewsSection() {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const steps = RENT_PROCESS_STEPS[locale];

  return (
    <section
      aria-labelledby="process-heading"
      className="border-y border-stone-200/70 bg-[#F7F8F5] py-12 lg:py-16"
    >
      <div className="container mx-auto space-y-10 px-4 md:px-6">
        <div>
          <div className="mx-auto mb-8 max-w-2xl text-center lg:mb-10">
            <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
              {isEn ? "Simple & transparent" : "Đơn giản & rõ ràng"}
            </p>
            <h2
              id="process-heading"
              className="mt-1.5 font-headline text-2xl font-bold tracking-tight text-[#1E332A] md:text-3xl"
            >
              {isEn
                ? "A transparent 4-step rental process"
                : "Quy trình thuê nhà 4 bước minh bạch"}
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
            {steps.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-2xs"
                >
                  <div className="mb-3 flex items-center gap-2.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2D4A3E]/10 text-[#2D4A3E]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
                      {item.step}
                    </span>
                  </div>
                  <h3 className="text-base font-bold leading-snug text-[#1E332A]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-stone-600">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Khối CTA đánh giá Google Maps trung thực */}
        {/* <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#CDA533]/35 bg-white p-6 shadow-2xs md:flex-row md:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FAF7EE] text-[#2D4A3E]">
              <MapPin className="h-6 w-6 text-[#CDA533]" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#1E332A] md:text-lg">
                Đánh giá thực tế từ khách thuê trên Google Maps
              </h3>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-stone-600">
                Nếu bạn đã từng đi xem nhà hoặc thuê căn hộ qua Hanoi Residences
                tại {SITE.streetAddress}, hãy chia sẻ cảm nhận chân thực để giúp
                người thuê sau có thêm thông tin tham khảo đáng tin cậy.
              </p>
            </div>
          </div>
          <a
            href={SITE.googleMapsReviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#2D4A3E] bg-white px-5 py-2.5 text-sm font-bold text-[#2D4A3E] transition-colors hover:bg-[#2D4A3E] hover:text-white"
          >
            <span>Viết đánh giá trên Google Maps</span>
            <ExternalLink className="h-4 w-4" />
          </a>
        </div> */}
      </div>
    </section>
  );
}
