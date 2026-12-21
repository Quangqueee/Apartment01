import {
  getCachedDistrictPricingStats,
  getCachedPublishedApartments,
} from "@/lib/data";
import { Calculator } from "lucide-react";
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
import { buildDistrictSearchJsonLd } from "@/lib/structured-data";
import { SEARCH_PAGE_SIZE } from "@/components/search-results";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";

export default async function DistrictLandingPage({
  landing,
}: {
  landing: DistrictLanding;
}) {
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
  const searchHref = buildSearchHref({ districts: [landing.name] });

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
        })}
      />
      <Header />

      <main className="flex-1 overflow-x-hidden">
        <DistrictLandingHero landing={landing} totalResults={totalResults} />

        <section className="mx-auto w-full max-w-[1920px] overflow-x-hidden px-4 pb-8 pt-6 lg:px-8 md:pb-10 md:pt-8">
          {/* Bảng giá thuê trung vị theo loại căn (chỉ hiển thị khi nhóm >= 5 căn đang mở) */}
          {medianStats.length > 0 && (
            <div className="mb-7 rounded-2xl border border-stone-200 bg-[#F7F8F5] p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
                    Thống kê trực tiếp từ kho căn đang mở
                  </p>
                  <h2 className="mt-0.5 font-headline text-lg font-bold text-[#1E332A] md:text-xl">
                    Giá thuê trung vị tại {landing.name}
                  </h2>
                </div>
                <Link
                  href="/cong-cu/tinh-chi-phi-thue-nha"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#2D4A3E] bg-white px-4 py-2 text-xs font-bold text-[#2D4A3E] transition-colors hover:bg-[#2D4A3E] hover:text-white"
                >
                  <Calculator className="h-3.5 w-3.5 text-[#CDA533]" />
                  <span>Tính tổng chi phí điện EVN</span>
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {medianStats.map((stat) => (
                  <div
                    key={stat.roomType}
                    className="rounded-xl border border-stone-200 bg-white p-4"
                  >
                    <p className="text-xs font-semibold text-stone-500">
                      {stat.label}
                    </p>
                    {stat.hasEnoughSample && stat.medianVnd !== null ? (
                      <>
                        <p className="mt-1 text-xl font-extrabold tabular-nums text-[#2D4A3E]">
                          {stat.medianVnd.toLocaleString("vi-VN")}đ
                          <span className="text-xs font-medium text-stone-500">
                            /tháng
                          </span>
                        </p>
                        <p className="mt-1 text-[11px] text-stone-500">
                          Trung vị từ {stat.count} căn đang mở
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-1 text-sm font-bold text-stone-500">
                          Chưa đủ mẫu thống kê
                        </p>
                        <p className="mt-1 text-[11px] text-stone-400">
                          Hiện có {stat.count} căn đang mở (cần ≥ 5 căn)
                        </p>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mb-5 flex flex-wrap items-start justify-between gap-3 overflow-x-hidden">
            <div className="min-w-0">
              <h2 className="font-headline text-xl font-bold tracking-tight text-gray-900 md:text-2xl">
                Căn hộ đang cho thuê tại {landing.name}
              </h2>
              <p className="mt-1 text-sm font-medium text-amber-700 md:text-base">
                {totalResults.toLocaleString("vi-VN")} căn hộ
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={searchHref}
                className="inline-flex h-10 items-center gap-2 rounded-md border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:border-[#cda533] hover:text-[#cda533]"
              >
                <SlidersHorizontal className="h-4 w-4" />
                Lọc &amp; sắp xếp nâng cao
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
              <h2 className="font-headline text-2xl">Chưa có căn hộ tại {landing.name}</h2>
              <p className="mt-2 text-muted-foreground">
                Gửi nhanh nhu cầu bên dưới hoặc xem bộ lọc tìm kiếm toàn thành phố.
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
