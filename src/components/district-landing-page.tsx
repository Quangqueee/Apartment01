import {
  getCachedDistrictPricingStats,
  getCachedPublishedApartments,
} from "@/lib/data";
import type { DistrictRoomMedianStat } from "@/lib/district-median";
import Header from "@/components/header";
import Footer from "@/components/footer";
import SearchPagination from "@/components/search-pagination";
import ApartmentCard from "@/components/apartment-card";
import CustomRequestForm from "@/components/custom-request-form";
import DistrictLandingHero from "@/components/district-landing-hero";
import { JsonLd } from "@/components/json-ld";
import type { Apartment } from "@/lib/types";
import type { DistrictLanding } from "@/lib/districts";
import { buildSearchHref } from "@/lib/districts";
import { localizeRoomTypeLabel, type Locale } from "@/lib/i18n";
import { buildDistrictSearchJsonLd } from "@/lib/structured-data";
import { SEARCH_PAGE_SIZE } from "@/components/search-results";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";

export default async function DistrictLandingPage({
  landing,
  locale = "vi",
}: {
  landing: DistrictLanding;
  locale?: Locale;
}) {
  const isEn = locale === "en";
  const displayName = isEn ? landing.enName : landing.name;
  let apartments: Apartment[] = [];
  let totalResults = 0;
  let nextCursor: string | null = null;
  let medianStats: DistrictRoomMedianStat[] = [];

  try {
    const [result, stats] = await Promise.all([
      getCachedPublishedApartments(
        "",
        landing.name,
        "",
        "",
        1,
        SEARCH_PAGE_SIZE,
        "",
        "",
        "",
      ),
      getCachedDistrictPricingStats(landing.name),
    ]);
    apartments = result.apartments;
    totalResults = result.totalResults;
    nextCursor = result.nextCursor;
    medianStats = stats;
  } catch (error) {
    console.error("Lỗi khi tải danh sách căn hộ theo quận:", error);
  }

  const totalPages = Math.max(1, Math.ceil(totalResults / SEARCH_PAGE_SIZE));
  const currentPage = 1;
  const searchHref = buildSearchHref({ districts: [landing.name], locale });

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-white">
      <JsonLd
        id="schema-district-search"
        data={buildDistrictSearchJsonLd({
          landing,
          apartments,
          totalResults,
          page: currentPage,
          pageSize: SEARCH_PAGE_SIZE,
          locale,
        })}
      />
      <Header />

      <main className="flex-1 overflow-x-hidden bg-[#FAFBF9]">
        <DistrictLandingHero
          landing={landing}
          totalResults={totalResults}
          locale={locale}
        />

        <section className="mx-auto w-full max-w-[1440px] overflow-x-hidden px-4 pb-10 pt-8 md:px-6 lg:px-8 md:pb-12 md:pt-10">
          {/* Bảng giá thuê trung vị theo loại căn (dạng thẻ chỉ số hiện đại) */}
          {medianStats.length > 0 && (
            <div className="mb-9 rounded-3xl border border-stone-200/80 bg-[#F7F8F5] p-5 shadow-2xs sm:p-6">
              <div className="mb-5">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#B89124]">
                  {isEn
                    ? "Live stats from active inventory"
                    : "Thống kê trực tiếp từ kho căn đang mở"}
                </p>
                <h2 className="mt-1 font-headline text-xl font-bold tracking-tight text-[#1E332A] md:text-2xl">
                  {isEn
                    ? `Median Monthly Rent in ${displayName}`
                    : `Giá thuê trung vị tại ${displayName}`}
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                {medianStats.map((stat) => (
                  <div
                    key={stat.roomType}
                    className="group relative overflow-hidden rounded-2xl border border-stone-200/90 bg-white p-5 shadow-[0_2px_10px_rgba(30,51,42,0.03)] transition-colors hover:border-[#CDA533]/70"
                  >
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#2D4A3E] via-[#2D4A3E] to-[#CDA533]"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <p className="inline-flex items-center rounded-full bg-[#2D4A3E]/10 px-2.5 py-0.5 text-xs font-bold text-[#2D4A3E]">
                        {localizeRoomTypeLabel(stat.roomType, stat.label, locale)}
                      </p>
                      {stat.hasEnoughSample && (
                        <span className="text-[11px] font-semibold text-stone-400 tabular-nums">
                          {isEn ? `${stat.count} units` : `${stat.count} căn`}
                        </span>
                      )}
                    </div>

                    {stat.hasEnoughSample && stat.medianVnd !== null ? (
                      <>
                        <p className="mt-3 text-2xl font-extrabold tracking-tight tabular-nums text-[#1E332A]">
                          {isEn
                            ? `${stat.medianVnd.toLocaleString("en-US")} VND`
                            : `${stat.medianVnd.toLocaleString("vi-VN")}đ`}
                          <span className="ml-1 text-xs font-medium text-stone-500">
                            {isEn ? "/mo" : "/tháng"}
                          </span>
                        </p>
                        <p className="mt-1.5 text-xs text-stone-500">
                          {isEn
                            ? `Median across ${stat.count} available units`
                            : `Trung vị từ ${stat.count} căn đang mở`}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-3 text-base font-bold text-stone-600">
                          {isEn ? "Insufficient sample size" : "Chưa đủ mẫu thống kê"}
                        </p>
                        <p className="mt-1 text-xs text-stone-400">
                          {isEn
                            ? `Currently ${stat.count} available (requires ≥ 5)`
                            : `Hiện có ${stat.count} căn đang mở (cần ≥ 5 căn)`}
                        </p>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mb-6 flex flex-wrap items-end justify-between gap-3 border-b border-stone-200/80 pb-4 overflow-x-hidden">
            <div className="min-w-0">
              <h2 className="font-headline text-xl font-bold tracking-tight text-[#1E332A] md:text-2xl">
                {isEn
                  ? `Apartments for Rent in ${displayName}`
                  : `Căn hộ đang cho thuê tại ${displayName}`}
              </h2>
              <p className="mt-1 text-sm font-semibold text-[#B89124] tabular-nums md:text-[15px]">
                {isEn
                  ? `${totalResults.toLocaleString("en-US")} apartments`
                  : `${totalResults.toLocaleString("vi-VN")} căn hộ`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={searchHref}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#2D4A3E]/25 bg-white px-4 text-sm font-semibold text-[#1E332A] transition-colors hover:border-[#CDA533] hover:bg-[#FAF7EE]"
              >
                <SlidersHorizontal className="h-4 w-4 text-[#2D4A3E]" />
                {isEn ? "Filter & sort" : "Lọc & sắp xếp nâng cao"}
              </Link>
            </div>
          </div>

          {apartments.length > 0 ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3 xl:gap-8">
              {apartments.map((apartment, index) => (
                <ApartmentCard
                  key={apartment.id}
                  apartment={apartment}
                  imagePriority={index < 2}
                />
              ))}
            </div>
          ) : (
            <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-dashed px-4 text-center">
              <h2 className="font-headline text-2xl">
                {isEn
                  ? `No apartments in ${displayName} yet`
                  : `Chưa có căn hộ tại ${displayName}`}
              </h2>
              <p className="mt-2 text-muted-foreground">
                {isEn
                  ? "Submit your request below or browse city-wide listings."
                  : "Gửi nhanh nhu cầu bên dưới hoặc xem bộ lọc tìm kiếm toàn thành phố."}
              </p>
            </div>
          )}

          {apartments.length <= 3 && (
            <CustomRequestForm
              variant="prominent"
              defaultDistrict={landing.name}
              className="mt-6"
            />
          )}

          <SearchPagination
            currentPage={currentPage}
            totalPages={totalPages}
            nextCursor={nextCursor}
            prevAnchor={apartments[0]?.id ?? null}
            query=""
            district={landing.name}
            price=""
            roomType=""
            sort=""
          />

          {apartments.length > 3 && (
            <CustomRequestForm
              variant="compact"
              defaultDistrict={landing.name}
              className="mt-8"
            />
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
