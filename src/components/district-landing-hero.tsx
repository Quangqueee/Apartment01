import Image from "next/image";
import Link from "next/link";
import { ChevronRight, MapPin, Phone, Sparkles } from "lucide-react";
import { DISTRICT_LANDINGS, districtPath, type DistrictLanding } from "@/lib/districts";
import type { Locale } from "@/lib/i18n";
import { localizeHref } from "@/lib/i18n-routes";
import { SITE, SITE_PATHS } from "@/lib/site";

export default function DistrictLandingHero({
  landing,
  totalResults,
  locale = "vi",
}: {
  landing: DistrictLanding;
  totalResults: number;
  locale?: Locale;
}) {
  const isEn = locale === "en";
  const displayName = isEn ? landing.enName : landing.name;
  const displayIntro = isEn ? landing.enIntro : landing.intro;
  const displayHighlights = isEn
    ? landing.enHighlights
    : (landing.highlights ?? []);
  const formattedTotal = totalResults.toLocaleString(isEn ? "en-US" : "vi-VN");
  const otherDistricts = DISTRICT_LANDINGS.filter(
    (item) => item.slug !== landing.slug,
  );
  const telHref = `tel:${SITE.telephone.replace(/\s/g, "")}`;

  return (
    <section className="relative bg-[#FAFBF9]">
      {/* Hero banner */}
      <div className="relative h-[300px] w-full overflow-hidden sm:h-[380px] md:h-[440px] lg:h-[480px]">
        <Image
          src={landing.image}
          alt={
            isEn
              ? `Apartments for rent in ${displayName}, Hanoi`
              : `Căn hộ cho thuê tại ${displayName}, Hà Nội`
          }
          fill
          priority
          fetchPriority="high"
          quality={80}
          sizes="100vw"
          className="object-cover object-[center_42%]"
        />
        {/* Overlay gradient xanh rêu sang trọng, giữ ảnh sáng rõ ở phần trên */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#13241D]/88 via-[#1E332A]/42 to-[#13241D]/15" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#13241D]/55 via-transparent to-transparent" />

        <div className="absolute inset-0 flex flex-col justify-end">
          <div className="mx-auto w-full max-w-[1440px] px-4 pb-12 pt-6 sm:pb-14 md:px-6 lg:px-8">
            <nav
              aria-label="Breadcrumb"
              className="mb-3 flex flex-wrap items-center gap-1.5 text-xs font-medium text-white/80 sm:text-sm"
            >
              <Link
                href={localizeHref(SITE_PATHS.home, locale)}
                className="transition-colors hover:text-[#F1D47E]"
              >
                {isEn ? "Home" : "Trang chủ"}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
              <Link
                href={localizeHref(SITE_PATHS.search, locale)}
                className="transition-colors hover:text-[#F1D47E]"
              >
                {isEn ? "Apartments" : "Căn hộ"}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
              <span className="font-semibold text-white">{displayName}</span>
            </nav>

            <p className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-[#F1D47E] sm:text-xs">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>Hanoi Residences · {displayName}</span>
            </p>
            <h1 className="font-headline max-w-3xl text-3xl font-bold leading-[1.15] tracking-tight text-white drop-shadow-sm sm:text-4xl lg:text-5xl">
              {isEn
                ? `Apartments for Rent in ${displayName}`
                : `Căn hộ cho thuê tại ${displayName}`}
            </h1>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <p className="inline-flex items-center gap-2 rounded-full border border-[#CDA533]/50 bg-[#1A2E26]/70 px-4 py-1.5 text-sm font-semibold text-white shadow-sm backdrop-blur-md">
                <MapPin className="h-4 w-4 shrink-0 text-[#CDA533]" />
                <span className="tabular-nums">
                  {isEn
                    ? `${formattedTotal} listings`
                    : `${formattedTotal} căn đang đăng`}
                </span>
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Khối giới thiệu quận + CTA + chuyển nhanh quận khác */}
      <div className="relative z-10 mx-auto -mt-8 w-full max-w-[1440px] px-4 md:px-6 lg:px-8">
        <div className="overflow-hidden rounded-3xl border border-stone-200/80 bg-white p-5 shadow-[0_12px_36px_rgba(30,51,42,0.06)] sm:p-7">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start lg:gap-10">
            <div className="min-w-0">
              <p className="text-sm leading-relaxed text-stone-600 md:text-[15px] md:leading-7">
                {displayIntro}{" "}
                <span className="font-semibold text-[#1E332A]">
                  {isEn ? "Currently " : "Hiện có "}
                  <span className="tabular-nums">{formattedTotal}</span>{" "}
                  {isEn ? "apartments listed." : "căn đang đăng."}
                </span>
              </p>

              {displayHighlights.length > 0 && (
                <ul className="mt-4 flex flex-wrap gap-2">
                  {displayHighlights.map((item) => (
                    <li
                      key={item}
                      className="rounded-full border border-[#2D4A3E]/15 bg-[#F7F8F5] px-3.5 py-1.5 text-xs font-semibold text-[#1E332A] sm:text-[13px]"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <a
              href={telHref}
              className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-full bg-[#2D4A3E] px-6 py-3 text-sm font-bold text-white shadow-[0_8px_20px_rgba(45,74,62,0.2)] transition-all hover:-translate-y-0.5 hover:bg-[#233B31] active:scale-[0.98] lg:w-auto lg:min-w-[228px]"
            >
              <Phone className="h-4 w-4 shrink-0 text-[#CDA533]" />
              <span className="tabular-nums">
                {isEn
                  ? `Call ${SITE.telephoneDisplay}`
                  : `Tư vấn ${SITE.telephoneDisplay}`}
              </span>
            </a>
          </div>

          <div className="mt-6 border-t border-stone-100 pt-5">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-[#B89124]">
              {isEn ? "Explore other districts" : "Khám phá quận khác"}
            </p>
            <div className="flex flex-wrap gap-2">
              {otherDistricts.map((item) => (
                <Link
                  key={item.slug}
                  href={districtPath(item.name, locale)}
                  className="inline-flex min-h-[36px] items-center rounded-full border border-stone-200 bg-[#FAFBF9] px-3.5 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-[#CDA533] hover:bg-[#FAF7EE] hover:text-[#1E332A] sm:text-[13px]"
                >
                  {isEn ? item.enName : item.name}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
