"use client";

import { Phone, Clock } from "lucide-react";
import { ZaloSvgIcon } from "@/components/icons/zalo-icon";
import { SITE } from "@/lib/site";
import { HOTLINE_TEL_HREF, ZALO_PHONE_NUMBER } from "@/lib/zalo-contact";
import { trackEvent } from "@/lib/analytics";
import { useLocaleCurrency } from "@/context/locale-currency-context";

const ZALO_CONCIERGE_MESSAGE_VI =
  "Chào Hanoi Residences, mình đang tìm căn hộ tại Hà Nội. Nhờ gửi giúp 5 căn đang trống phù hợp với tiêu chí sau:";
const ZALO_CONCIERGE_MESSAGE_EN =
  "Hi Hanoi Residences, I'm looking for an apartment in Hanoi. Could you send 5 available units matching these criteria:";

export default function HomeZaloBanner() {
  const { locale, currency } = useLocaleCurrency();
  const isEn = locale === "en";
  const zaloUrl = `https://zalo.me/${ZALO_PHONE_NUMBER}?text=${encodeURIComponent(
    isEn ? ZALO_CONCIERGE_MESSAGE_EN : ZALO_CONCIERGE_MESSAGE_VI,
  )}`;

  return (
    <section
      aria-labelledby="zalo-banner-heading"
      className="bg-white pb-12 pt-2 lg:pb-16"
    >
      <div className="container mx-auto px-4 md:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#2D4A3E] via-[#243D33] to-[#1A2D25] p-6 text-white shadow-xl sm:p-8 lg:p-10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-[#CDA533]/15 blur-3xl"
          />

          <div className="relative flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#CDA533]/40 bg-[#CDA533]/15 px-3 py-1 text-xs font-semibold text-[#F1D47E]">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  {isEn
                    ? "Fast reply within 15 minutes"
                    : "Phản hồi nhanh trong 15 phút"}
                </span>
              </div>
              <h2
                id="zalo-banner-heading"
                className="font-headline text-2xl font-bold leading-snug tracking-tight text-white sm:text-3xl"
              >
                {isEn
                  ? "Message us on Zalo — Get 5 available apartments in 15 minutes"
                  : "Nhắn tiêu chí qua Zalo — Nhận 5 căn trống phù hợp trong 15 phút"}
              </h2>
              <p className="text-sm leading-relaxed text-stone-200 sm:text-base">
                {isEn
                  ? `Simply share your preferred district, ${currency} budget, and move-in date. Our advisors will shortlist 5 available units with real photos and clear utility fees.`
                  : "Chỉ cần gửi quận mong muốn, khoảng ngân sách VND và ngày dự kiến chuyển vào. Chuyên viên sẽ lọc sẵn 5 căn hộ đang trống, kèm ảnh thực tế và bảng phụ phí rõ ràng."}
              </p>
            </div>

            <div className="flex w-full shrink-0 flex-col gap-3 sm:w-auto sm:flex-row lg:flex-col xl:flex-row">
              <a
                href={zaloUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  trackEvent("click_zalo", { placement: "home_zalo_banner" })
                }
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#CDA533] px-6 py-3.5 text-sm font-bold text-[#1A2D25] shadow-md transition-all hover:bg-[#B89124] active:scale-[0.98]"
              >
                <ZaloSvgIcon size={20} className="shrink-0" />
                <span>
                  {isEn ? "Chat on Zalo" : "Nhắn tiêu chí qua Zalo"}
                </span>
              </a>
              <a
                href={HOTLINE_TEL_HREF}
                onClick={() =>
                  trackEvent("click_call", { placement: "home_zalo_banner" })
                }
                className="inline-flex items-center justify-center gap-2 rounded-full border border-white/30 bg-white/10 px-6 py-3.5 text-sm font-bold text-white transition-colors hover:border-[#CDA533] hover:bg-white/15"
              >
                <Phone className="h-4 w-4 shrink-0 text-[#CDA533]" />
                <span className="tabular-nums">{SITE.telephoneDisplay}</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
