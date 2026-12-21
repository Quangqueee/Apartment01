import Link from "next/link";
import { ArrowRight, MoonStar } from "lucide-react";
import {
  getCachedFeaturedDistrictStats,
  getCachedFeaturedHomeApartments,
} from "@/lib/data";
import { getSeasonalThemeConfigServer } from "@/lib/seasonal-theme-server";
import { resolveActiveSeasonalTemplate } from "@/lib/seasonal-theme";
import Header from "@/components/header";
import Footer from "@/components/footer";
import ApartmentCard from "@/components/apartment-card";
import Hero from "@/components/hero";
import FeaturedDistricts from "@/components/featured-districts";
import SeasonalThemeOverlay, {
  SeasonalTopBanner,
} from "@/components/seasonal-theme-overlay";
import DesktopScrollTop from "@/components/desktop-scroll-top";
import AboutSection from "@/app/about/page";
import { SHORT_TERM_PUBLIC_ACCESS } from "@/lib/constants";

/** ISR 120s — literal bắt buộc cho Next.js segment config. Write paths bust cache tức thì qua tag apartments. */
export const revalidate = 120;

const FALLBACK_DISTRICTS = ["Tây Hồ", "Ba Đình", "Đống Đa", "Cầu Giấy"].map(
  (name) => ({ name, count: 0 }),
);

export default async function Home() {
  let apartments: Awaited<ReturnType<typeof getCachedFeaturedHomeApartments>>["apartments"] = [];
  let totalResults = 0;
  let districtStats = FALLBACK_DISTRICTS;
  let activeTheme = null as ReturnType<typeof resolveActiveSeasonalTemplate>;

  try {
    const [homeResult, statsResult, themeConfig] = await Promise.all([
      getCachedFeaturedHomeApartments(),
      getCachedFeaturedDistrictStats(),
      getSeasonalThemeConfigServer(),
    ]);
    apartments = homeResult.apartments;
    totalResults = homeResult.totalResults;
    districtStats = statsResult;
    activeTheme = resolveActiveSeasonalTemplate(themeConfig);
  } catch (error) {
    console.error("Lỗi khi tải dữ liệu trang chủ:", error);
  }

  return (
    <>
      <Header
        topBanner={
          activeTheme ? <SeasonalTopBanner template={activeTheme} /> : undefined
        }
      />
      <SeasonalThemeOverlay template={activeTheme} />
      <Hero totalListings={totalResults} />
      <main className="bg-white">
        <div className="container mx-auto px-4 py-10 lg:py-12">
          <FeaturedDistricts stats={districtStats} />

          {SHORT_TERM_PUBLIC_ACCESS ? (
            <Link
              href="/can-ho-ngan-han"
              className="group mt-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-3xl bg-gradient-to-r from-[#1a1a1a] to-[#33301f] p-6 md:p-8 shadow-lg overflow-hidden"
            >
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#cda533]/20 text-[#cda533]">
                  <MoonStar className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-xl md:text-2xl font-black text-white tracking-tight">
                    Căn hộ ngắn hạn theo đêm
                  </h2>
                  <p className="text-sm text-gray-300 mt-1 max-w-xl">
                    Lưu trú linh hoạt vài đêm tại Hà Nội — chọn ngày, gửi yêu
                    cầu, đội ngũ xác nhận trong ngày.
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#cda533] px-5 py-3 text-sm font-bold text-white transition-all group-hover:gap-3 group-hover:bg-[#b88e22]">
                Khám phá ngay <ArrowRight className="h-4 w-4" />
              </span>
            </Link>
          ) : null}

          <div
            id="apartments-list"
            className="mt-12 mb-8 flex flex-col md:flex-row justify-between items-center md:items-end border-b border-gray-100 pb-6 gap-4 scroll-mt-32"
          >
            <div className="flex flex-col gap-1.5 text-center md:text-left w-full md:w-auto">
              <h2 className="text-2xl md:text-3xl font-headline font-extrabold tracking-tight text-stone-900 leading-tight">
                Căn hộ nổi bật
              </h2>
              <p className="text-sm font-medium text-stone-500">
                Chọn lọc {apartments.length} căn tiêu biểu trong{" "}
                <span className="font-semibold text-amber-700">
                  {totalResults.toLocaleString("vi-VN")} bất động sản
                </span>{" "}
                tại Hà Nội
              </p>
            </div>
            <Link
              href="/tim-kiem"
              className="inline-flex shrink-0 items-center gap-2 rounded-full border border-stone-200 bg-white px-5 py-2.5 text-sm font-semibold text-stone-900 shadow-xs transition-all hover:border-[#1B3A2F] hover:bg-[#1B3A2F] hover:text-white"
            >
              Xem tất cả ({totalResults.toLocaleString("vi-VN")})
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          {apartments.length > 0 ? (
            <>
              <div className="grid grid-cols-1 gap-6 overflow-x-hidden sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 xl:gap-8">
                {apartments.map((apartment, index) => (
                  <div key={apartment.id} className="apartment-card-cv">
                    <ApartmentCard
                      apartment={apartment}
                      imagePriority={index < 2}
                    />
                  </div>
                ))}
              </div>

              <div className="mt-10 flex justify-center">
                <Link
                  href="/tim-kiem"
                  className="inline-flex items-center gap-2.5 rounded-full bg-[#1B3A2F] px-8 py-3.5 text-sm font-semibold text-white shadow-[0_10px_28px_rgba(27,58,47,0.22)] transition-all hover:-translate-y-0.5 hover:bg-[#142c24] active:scale-95"
                >
                  Xem tất cả {totalResults.toLocaleString("vi-VN")} căn hộ
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </>
          ) : (
            <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-dashed text-center">
              <p className="text-lg font-semibold text-stone-800">
                Hiện chưa có căn hộ nổi bật
              </p>
            </div>
          )}

          <div
            id="about"
            className="scroll-mt-28 mt-20 border-t border-gray-100 pt-12"
          >
            <AboutSection />
          </div>
        </div>
      </main>
      <DesktopScrollTop />
      <Footer />
    </>
  );
}
