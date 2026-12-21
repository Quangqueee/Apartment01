import { Suspense } from "react";
import Image from "next/image";
import { ShieldCheck, Eye, BadgeCheck } from "lucide-react";
import FilterControls from "./filter-controls";

export default function Hero({ totalListings }: { totalListings?: number }) {
  return (
    <section className="relative flex min-h-[600px] w-full items-center overflow-hidden lg:min-h-[680px]">
      {/* Ảnh nền thật toàn khung, phủ lớp chuyển sắc xanh rêu đậm */}
      <div className="absolute inset-0 z-0">
        <Image
          src="/images/hero-bg.webp"
          alt="Không gian căn hộ cho thuê thực tế tại Hà Nội"
          fill
          priority
          fetchPriority="high"
          quality={60}
          sizes="100vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#182922]/85 via-[#2D4A3E]/60 to-[#16261F]/90" />
      </div>

      <div className="container relative z-10 mx-auto px-4 pb-12 pt-[calc(var(--site-header-height)+2rem)] md:px-6 md:pb-16 md:pt-[calc(var(--site-header-height)+2.5rem)] lg:pb-20 lg:pt-[calc(var(--site-header-height)+3rem)]">
        <div className="mx-auto max-w-5xl space-y-6 md:space-y-8">
          <div className="max-w-3xl space-y-4">
            <h1 className="font-headline text-[30px] font-bold leading-[1.2] tracking-[-0.015em] text-white sm:text-[42px] lg:text-[54px]">
              Căn hộ cho thuê tại Hà Nội — Ảnh thật, giá minh bạch
            </h1>

            {/* Thanh tín hiệu niềm tin */}
            <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-[#CDA533]/40 bg-[#182922]/70 px-4 py-2.5 text-xs font-medium text-stone-100 backdrop-blur-sm sm:rounded-full sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#CDA533]" />
                <span>100% ảnh quay chụp thực tế</span>
              </span>
              <span className="hidden text-[#CDA533]/70 sm:inline">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Eye className="h-4 w-4 shrink-0 text-[#CDA533]" />
                <span>Miễn phí xem nhà</span>
              </span>
              <span className="hidden text-[#CDA533]/70 sm:inline">·</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <BadgeCheck className="h-4 w-4 shrink-0 text-[#CDA533]" />
                <span>0đ phí môi giới khách thuê</span>
              </span>
            </div>
          </div>

          {/* Thanh lọc 4 trường VND tròn & 5 chip lọc 1 chạm */}
          <Suspense
            fallback={
              <div className="h-36 w-full max-w-5xl rounded-2xl bg-white/95 shadow-xl" />
            }
          >
            <FilterControls totalListings={totalListings} />
          </Suspense>
        </div>
      </div>
    </section>
  );
}
