import { Suspense } from "react";
import Image from "next/image";
import { Star } from "lucide-react";
import FilterControls from "./filter-controls";

export default function Hero({ totalListings }: { totalListings?: number }) {
  return (
    <section className="relative flex min-h-[640px] w-full items-start overflow-hidden md:items-center lg:min-h-[720px]">
      {/* Ảnh nền Hero tràn lên tận đỉnh hòa với Header trong suốt */}
      <div className="absolute inset-0 z-0">
        <Image
          src="/images/hero-bg.webp"
          alt="Hanoi Residences — Không gian sống cho thuê tại Hà Nội"
          fill
          priority
          fetchPriority="high"
          quality={60}
          sizes="100vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#0e0e0d]/70 via-[#141311]/55 to-[#121210]/85" />
      </div>

      <div className="container relative z-10 mx-auto px-4 pb-12 pt-[calc(var(--site-header-height)+2rem)] sm:pt-[calc(var(--site-header-height)+2.5rem)] md:px-6 md:pb-16 md:pt-[calc(var(--site-header-height)+3rem)] lg:pb-20 lg:pt-[calc(var(--site-header-height)+3.5rem)]">
        <div className="mx-auto max-w-5xl space-y-5 md:space-y-9">
          {/* Tiêu đề chính phong cách editorial Nestliving */}
          <div className="max-w-2xl space-y-3 md:space-y-4">
            <h1 className="font-serif text-[36px] font-semibold leading-[1.16] tracking-[-0.01em] text-white sm:text-5xl lg:text-[64px]">
              Căn hộ cho thuê
              <br />
              tại Hà Nội<span className="text-[#e5c46a]">.</span>
            </h1>

            <p className="max-w-xl text-xs leading-relaxed text-stone-200/90 sm:text-base">
              Căn hộ dịch vụ, chung cư, nhà nguyên căn và sàn văn phòng chọn lọc
              với thông tin minh bạch, cập nhật liên tục mỗi ngày.
            </p>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-stone-200/90 sm:text-sm">
              <span className="inline-flex items-center gap-0.5 text-[#e5be54]">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star key={i} className="h-3.5 w-3.5 fill-current" />
                ))}
              </span>
              <span>Hỗ trợ dẫn xem trực tiếp</span>
              <span className="text-stone-400">·</span>
              <span className="font-semibold text-white">
                Người thuê không mất phí môi giới
              </span>
            </div>
          </div>

          {/* Thanh tìm kiếm Nestliving */}
          <Suspense
            fallback={
              <div className="h-36 w-full max-w-5xl rounded-2xl bg-white/90 animate-pulse" />
            }
          >
            <FilterControls totalListings={totalListings} />
          </Suspense>

          {/* Thanh 3 chỉ số nổi bật phía dưới kiểu Nestliving */}
          <div className="grid grid-cols-3 gap-4 pt-1 sm:max-w-xl sm:gap-8">
            <div className="border-l-2 border-[#cda533]/80 pl-3.5">
              <p className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                {typeof totalListings === "number" && totalListings > 0
                  ? `${totalListings.toLocaleString("vi-VN")}+`
                  : "500+"}
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-stone-300 sm:text-xs">
                Bất động sản chọn lọc
              </p>
            </div>

            <div className="border-l-2 border-[#cda533]/80 pl-3.5">
              <p className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                12 Quận
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-stone-300 sm:text-xs">
                Khắp nội thành Hà Nội
              </p>
            </div>

            <div className="border-l-2 border-[#cda533]/80 pl-3.5">
              <p className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                0đ phí
              </p>
              <p className="mt-0.5 text-[11px] font-medium text-stone-300 sm:text-xs">
                Tư vấn &amp; dẫn xem nhà
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
