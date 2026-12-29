"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { localizeHref } from "@/lib/i18n-routes";

export function HomeFeaturedHeading() {
  const { locale } = useLocaleCurrency();
  return (
    <h2
      id="latest-apartments-heading"
      className="font-headline text-2xl font-bold tracking-tight text-[#1E332A] md:text-3xl"
    >
      {locale === "en" ? "Featured Apartments" : "Căn hộ nổi bật"}
    </h2>
  );
}

export function HomeFeaturedCta() {
  const { locale } = useLocaleCurrency();
  return (
    <Link
      href={localizeHref("/tim-kiem", locale)}
      className="inline-flex items-center gap-2.5 rounded-full bg-[#2D4A3E] px-8 py-3.5 text-sm font-bold text-white shadow-[0_10px_28px_rgba(45,74,62,0.22)] transition-all hover:-translate-y-0.5 hover:bg-[#233B31] active:scale-95"
    >
      <span>{locale === "en" ? "View all apartments" : "Xem tất cả căn hộ"}</span>
      <ArrowRight className="h-4 w-4 text-[#CDA533]" />
    </Link>
  );
}

export function HomeFeaturedEmpty() {
  const { locale } = useLocaleCurrency();
  return (
    <div className="flex h-52 flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-[#F7F8F5] text-center">
      <p className="text-base font-bold text-[#1E332A]">
        {locale === "en"
          ? "Featured apartments are being updated"
          : "Hiện đang cập nhật danh sách căn hộ nổi bật"}
      </p>
      <Link
        href={localizeHref("/tim-kiem", locale)}
        className="mt-3 text-sm font-semibold text-[#2D4A3E] underline hover:text-[#B89124]"
      >
        {locale === "en"
          ? "Browse all apartments in Hanoi"
          : "Tìm toàn bộ căn hộ tại Hà Nội"}
      </Link>
    </div>
  );
}
