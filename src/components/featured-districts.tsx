"use client";

import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  Wallet,
  PawPrint,
  CheckCircle2,
  Users,
} from "lucide-react";
import { districtPath, getDistrictByName } from "@/lib/districts";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { formatRentPrice, localizeDistrictName } from "@/lib/i18n";
import { localizeHref } from "@/lib/i18n-routes";

type DistrictStat = {
  name: string;
  count: number;
};

export default function FeaturedDistricts({
  stats,
}: {
  stats: DistrictStat[];
}) {
  const { locale, currency } = useLocaleCurrency();
  const isEn = locale === "en";
  const under8Label =
    currency === "USD" || isEn
      ? `${isEn ? "Under" : "Dưới"} ${formatRentPrice(8, currency, locale)}${isEn ? "/mo" : "/tháng"}`
      : "Dưới 8.000.000đ/tháng";

  const quickNeedCards = [
    {
      title: under8Label,
      description: isEn
        ? "Budget-friendly picks for professionals and students"
        : "Tối ưu ngân sách cho người đi làm và sinh viên",
      href: localizeHref("/tim-kiem?price=0-8", locale),
      icon: Wallet,
    },
    {
      title: isEn ? "Pet friendly" : "Cho phép nuôi thú cưng",
      description: isEn
        ? "Apartments that welcome cats and dogs"
        : "Danh sách căn hộ thân thiện với chó mèo",
      href: localizeHref("/tim-kiem?tags=pet_friendly", locale),
      icon: PawPrint,
    },
    {
      title: isEn ? "Available now" : "Đang trống, ở ngay",
      description: isEn
        ? "Confirmed vacant units ready for immediate move-in"
        : "Căn đã xác nhận trống, sẵn sàng bàn giao chìa khóa",
      href: localizeHref("/tim-kiem?available=now", locale),
      icon: CheckCircle2,
    },
    {
      title: isEn ? "1–2 bedroom units" : "Căn 1–2 phòng ngủ",
      description: isEn
        ? "Spacious layouts for couples and young families"
        : "Không gian rộng rãi cho cặp đôi và gia đình trẻ",
      href: localizeHref("/tim-kiem?roomType=1n1k,2n1k", locale),
      icon: Users,
    },
  ] as const;

  return (
    <section className="space-y-10">
      {/* Tiêu đề & Lưới 8 Quận nội đô */}
      <div>
        <div className="mb-8 flex flex-col gap-2 text-center md:flex-row md:items-end md:justify-between md:text-left">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
              {isEn ? "Across central Hanoi" : "Phủ khắp trung tâm Hà Nội"}
            </p>
            <h2 className="mt-1 font-headline text-2xl font-bold tracking-tight text-[#1E332A] md:text-3xl">
              {isEn
                ? "Explore apartments across 8 central districts"
                : "Tìm căn hộ theo 8 quận nội đô"}
            </h2>
          </div>
          <Link
            href={localizeHref("/tim-kiem", locale)}
            className="inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-[#2D4A3E] transition-colors hover:text-[#B89124]"
          >
            <span>{isEn ? "View all districts" : "Xem toàn bộ quận"}</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3.5 sm:gap-4 lg:grid-cols-4 lg:gap-5">
          {stats.map((district) => {
            const landing = getDistrictByName(district.name);
            const imageUrl = landing?.image || "";
            const displayName = localizeDistrictName(district.name, locale);

            return (
              <Link
                key={district.name}
                href={localizeHref(districtPath(district.name), locale)}
                className="group relative h-[180px] overflow-hidden rounded-2xl bg-[#2D4A3E] shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl sm:h-[210px] lg:h-[225px]"
              >
                {imageUrl && (
                  <Image
                    src={imageUrl}
                    alt={
                      isEn
                        ? `Apartments for rent in ${displayName}, Hanoi`
                        : `Căn hộ cho thuê tại quận ${district.name}, Hà Nội`
                    }
                    fill
                    quality={60}
                    sizes="(max-width: 640px) 50vw, (max-width: 1024px) 50vw, 25vw"
                    className="object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                )}

                <div className="absolute inset-0 bg-gradient-to-t from-[#16261F]/90 via-[#1E332A]/45 to-black/20 transition-colors duration-300 group-hover:from-[#1E332A]/95 group-hover:via-[#2D4A3E]/60" />

                <div className="absolute inset-x-0 bottom-0 flex flex-col items-start gap-1.5 p-4 sm:p-5">
                  <span className="font-headline text-lg font-bold leading-tight text-white sm:text-xl">
                    {displayName}
                  </span>
                  <span className="inline-flex items-center rounded-full border border-[#CDA533]/50 bg-[#182922]/75 px-3 py-1 text-[11px] font-semibold tabular-nums text-[#F1D47E] backdrop-blur-sm transition-colors group-hover:border-[#CDA533] group-hover:bg-[#CDA533] group-hover:text-[#1A2D25]">
                    {district.count > 0
                      ? `${district.count.toLocaleString(isEn ? "en-US" : "vi-VN")} ${isEn ? "apartments" : "căn hộ"}`
                      : isEn
                        ? "Updating"
                        : "Đang cập nhật"}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* 4 thẻ nhu cầu nhanh */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {quickNeedCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.href}
              href={card.href}
              className="group flex items-start gap-3.5 rounded-2xl border border-stone-200 bg-white p-4 transition-all hover:-translate-y-0.5 hover:border-[#CDA533] hover:shadow-md"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2D4A3E]/10 text-[#2D4A3E] transition-colors group-hover:bg-[#2D4A3E] group-hover:text-[#CDA533]">
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[#1E332A] group-hover:text-[#2D4A3E]">
                  {card.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-stone-600">
                  {card.description}
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Banner mở bản đồ căn hộ
      <Link
        href="/tim-kiem?view=map"
        className="group flex flex-col items-start justify-between gap-5 overflow-hidden rounded-3xl bg-gradient-to-r from-[#1E332A] via-[#2D4A3E] to-[#1E332A] p-6 text-white shadow-lg sm:flex-row sm:items-center md:p-8"
      >
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#CDA533]/40 bg-[#CDA533]/15 text-[#CDA533]">
            <Map className="h-6 w-6" />
          </div>
          <div>
            <h3 className="font-headline text-xl font-bold tracking-tight text-white md:text-2xl">
              Tìm căn hộ trực quan trên bản đồ Hà Nội
            </h3>
            <p className="mt-1 max-w-xl text-sm text-stone-200">
              Xem nhanh vị trí gần nơi làm việc, trường học và so sánh giá thuê
              từng khu phố ngay trên cùng một màn hình.
            </p>
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#CDA533] px-5 py-3 text-sm font-bold text-[#1A2D25] transition-all group-hover:gap-3 group-hover:bg-[#B89124]">
          <span>Mở bản đồ căn hộ</span>
          <ArrowRight className="h-4 w-4" />
        </span>
      </Link> */}
    </section>
  );
}
