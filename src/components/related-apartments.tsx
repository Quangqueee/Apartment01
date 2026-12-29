"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { localizeHref } from "@/lib/i18n-routes";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import ApartmentCard from "@/components/apartment-card";
import { cn } from "@/lib/utils";
import type { Apartment } from "@/lib/types";

interface RelatedApartmentsProps {
  related: Apartment[];
  title?: string;
  subtitle?: string;
  viewAllHref?: string;
  embedded?: boolean;
  className?: string;
}

export default function RelatedApartments({
  related,
  title,
  subtitle,
  viewAllHref = "/",
  embedded = false,
  className,
}: RelatedApartmentsProps) {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const resolvedTitle = title ?? (isEn ? "You may also like" : "Có thể bạn cũng thích");
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    if (!scrollRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
    setCanScrollLeft(scrollLeft > 0);
    setCanScrollRight(Math.ceil(scrollLeft + clientWidth) < scrollWidth - 2);
  };

  useEffect(() => {
    if (related.length === 0) return;
    checkScroll();
    window.addEventListener("resize", checkScroll);
    return () => window.removeEventListener("resize", checkScroll);
  }, [related.length]);

  const scroll = (direction: "left" | "right") => {
    if (!scrollRef.current) return;
    const { current } = scrollRef;
    const scrollAmount =
      direction === "left" ? -current.clientWidth : current.clientWidth;
    current.scrollBy({ left: scrollAmount, behavior: "smooth" });
  };

  if (related.length === 0) return null;

  return (
    <section
      id="similar-apartments"
      aria-labelledby="similar-apartments-heading"
      className={cn("py-6 md:py-12 scroll-mt-20 overflow-x-hidden", className)}
    >
      <div className={embedded ? "w-full" : "mx-auto max-w-[1260px] px-4 md:px-6"}>
        <div
          className={cn(
            "rounded-3xl md:rounded-[2rem] bg-stone-50/80 border border-stone-200/70 shadow-sm relative",
            embedded ? "p-4 sm:p-5" : "p-4 sm:p-6 md:p-8",
          )}
        >
          <div className="flex flex-wrap items-start sm:items-center justify-between gap-3 mb-4 md:mb-6">
            <div className="min-w-0 space-y-1">
              <h2
                id="similar-apartments-heading"
                className="font-headline text-xl sm:text-2xl md:text-3xl font-bold text-stone-900"
              >
                {resolvedTitle}
              </h2>
              {subtitle && (
                <p className="text-xs sm:text-sm text-stone-600">{subtitle}</p>
              )}
            </div>
            <div className="flex items-center gap-3 sm:gap-5 shrink-0">
              <div className="hidden md:flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => scroll("left")}
                  disabled={!canScrollLeft}
                  aria-label={isEn ? "Previous apartments" : "Xem căn hộ trước"}
                  className={cn(
                    "h-11 w-11 flex items-center justify-center rounded-full border border-stone-200 bg-white transition-all motion-reduce:transition-none shadow-sm",
                    canScrollLeft
                      ? "hover:border-primary hover:text-primary hover:shadow active:scale-95 text-stone-700 cursor-pointer"
                      : "opacity-40 cursor-not-allowed text-stone-300",
                  )}
                >
                  <ChevronLeft className="h-5 w-5 stroke-[2]" />
                </button>
                <button
                  type="button"
                  onClick={() => scroll("right")}
                  disabled={!canScrollRight}
                  aria-label={isEn ? "Next apartments" : "Xem căn hộ tiếp theo"}
                  className={cn(
                    "h-11 w-11 flex items-center justify-center rounded-full border border-stone-200 bg-white transition-all motion-reduce:transition-none shadow-sm",
                    canScrollRight
                      ? "hover:border-primary hover:text-primary hover:shadow active:scale-95 text-stone-700 cursor-pointer"
                      : "opacity-40 cursor-not-allowed text-stone-300",
                  )}
                >
                  <ChevronRight className="h-5 w-5 stroke-[2]" />
                </button>
              </div>
              <Link
                href={localizeHref(viewAllHref, locale)}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-primary font-bold hover:underline text-sm md:text-base whitespace-nowrap"
              >
                {isEn ? "View all" : "Xem tất cả"} <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <div className="md:hidden text-center text-xs font-medium text-stone-500 flex items-center justify-center gap-2 mb-3">
            <span aria-hidden="true">←</span>
            <span>
              {isEn
                ? `Swipe to view ${related.length} more`
                : `Vuốt ngang để xem thêm ${related.length} căn`}
            </span>
            <span aria-hidden="true">→</span>
          </div>

          <div
            ref={scrollRef}
            onScroll={checkScroll}
            className="flex w-full gap-4 sm:gap-6 overflow-x-auto snap-x snap-mandatory py-2 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] [touch-action:pan-x_pan-y]"
          >
            {related.map((apt) => (
              <div
                key={apt.id}
                className="w-[86%] sm:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1rem)] xl:w-[calc(25%-1.125rem)] flex-shrink-0 snap-start"
              >
                <ApartmentCard apartment={apt} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
