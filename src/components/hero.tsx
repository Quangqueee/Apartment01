"use client";

import { Suspense } from "react";
import Image from "next/image";
import { Star } from "lucide-react";
import FilterControls from "./filter-controls";
import { useLocaleCurrency } from "@/context/locale-currency-context";

export default function Hero({
  totalListings,
  districtCount,
}: {
  totalListings?: number;
  districtCount?: number;
}) {
  const { locale, currency } = useLocaleCurrency();
  const isEn = locale === "en";
  const displayDistrictCount =
    typeof districtCount === "number" && districtCount > 0 ? districtCount : 8;

  return (
    <section className="relative flex min-h-[640px] w-full items-start overflow-hidden md:items-center lg:min-h-[720px]">
      {/* Ảnh nền Hero tràn lên tận đỉnh, hòa với Header xanh rêu */}
      <div className="absolute inset-0 z-0">
        <Image
          src="/images/hero-bg.webp"
          alt={
            isEn
              ? "Hanoi Residences — Apartments for rent in Hanoi"
              : "Hanoi Residences — Không gian sống cho thuê tại Hà Nội"
          }
          fill
          priority
          fetchPriority="high"
          quality={60}
          sizes="100vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#13221C]/75 via-[#182922]/55 to-[#121F1A]/85" />
      </div>

      <div className="container relative z-10 mx-auto px-4 pb-12 pt-[calc(var(--site-header-height)+2rem)] sm:pt-[calc(var(--site-header-height)+2.5rem)] md:px-6 md:pb-16 md:pt-[calc(var(--site-header-height)+3rem)] lg:pb-20 lg:pt-[calc(var(--site-header-height)+3.5rem)]">
        <div className="mx-auto max-w-5xl space-y-5 md:space-y-8">
          {/* Tiêu đề chính editorial */}
          <div className="max-w-2xl space-y-3 md:space-y-4">
            <h1 className="font-serif text-[36px] font-semibold leading-[1.16] tracking-[-0.01em] text-white sm:text-5xl lg:text-[64px]">
              {isEn ? (
                <>
                  Apartments for rent
                  <br />
                  in Hanoi<span className="text-[#CDA533]">.</span>
                </>
              ) : (
                <>
                  Căn hộ cho thuê
                  <br />
                  tại Hà Nội<span className="text-[#CDA533]">.</span>
                </>
              )}
            </h1>

            <p className="max-w-xl text-xs leading-relaxed text-stone-200/95 sm:text-base">
              {isEn
                ? "Curated serviced apartments, condominiums, whole houses, and office spaces with transparent details, updated daily."
                : "Căn hộ dịch vụ, chung cư, nhà nguyên căn và sàn văn phòng chọn lọc với thông tin minh bạch, cập nhật liên tục mỗi ngày."}
            </p>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-stone-100 sm:text-sm">
              <span className="inline-flex items-center gap-0.5 text-[#CDA533]">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} className="h-3.5 w-3.5 fill-current" />
                ))}
              </span>
              <span>
                {isEn ? "In-person viewing support" : "Hỗ trợ dẫn xem trực tiếp"}
              </span>
              <span className="text-stone-400">·</span>
              <span className="font-semibold text-white">
                {isEn
                  ? "0% tenant brokerage fee"
                  : "Người thuê không mất phí môi giới"}
              </span>
            </div>
          </div>

          {/* Hộp tìm kiếm có hàng tab loại hình ở mép trên */}
          <Suspense
            fallback={
              <div className="h-36 w-full max-w-5xl rounded-2xl bg-white/95 shadow-xl" />
            }
          >
            <FilterControls totalListings={totalListings} />
          </Suspense>

          {/* Dải 3 chỉ số nổi bật phía dưới */}
          <div className="grid grid-cols-3 gap-4 pt-1 sm:max-w-xl sm:gap-8">
            <div className="border-l-2 border-[#CDA533]/80 pl-3.5">
              <p className="text-xl font-bold tracking-tight text-white tabular-nums sm:text-2xl">
                {typeof totalListings === "number" && totalListings > 0
                  ? `${totalListings.toLocaleString(isEn ? "en-US" : "vi-VN")}+`
                  : "500+"}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-stone-200/90 sm:text-xs">
                {isEn ? "Curated listings" : "Bất động sản chọn lọc"}
              </p>
            </div>

            <div className="border-l-2 border-[#CDA533]/80 pl-3.5">
              <p className="text-xl font-bold tracking-tight text-white tabular-nums sm:text-2xl">
                {displayDistrictCount} {isEn ? "Districts" : "Quận"}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-stone-200/90 sm:text-xs">
                {isEn ? "Across central Hanoi" : "Khắp nội thành Hà Nội"}
              </p>
            </div>

            <div className="border-l-2 border-[#CDA533]/80 pl-3.5">
              <p className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                {isEn ? (currency === "USD" ? "$0 fee" : "0% fee") : "0đ phí"}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-stone-200/90 sm:text-xs">
                {isEn ? "Advisory & viewings" : "Tư vấn & dẫn xem nhà"}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
