import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  getCachedFeaturedDistrictStats,
  getCachedFeaturedHomeApartments,
  HOME_INNER_DISTRICTS,
} from "@/lib/data";
import { getSeasonalThemeConfigServer } from "@/lib/seasonal-theme-server";
import { resolveActiveSeasonalTemplate } from "@/lib/seasonal-theme";
import Header from "@/components/header";
import Footer from "@/components/footer";
import Hero from "@/components/hero";
import HomeVerificationSection from "@/components/home-verification-section";
import ApartmentCard from "@/components/apartment-card";
import FeaturedDistricts from "@/components/featured-districts";
import HomeProcessReviewsSection from "@/components/home-process-reviews-section";
import HomeFaqSection from "@/components/home-faq-section";
import HomeZaloBanner from "@/components/home-zalo-banner";
import SeasonalThemeOverlay, {
  SeasonalTopBanner,
} from "@/components/seasonal-theme-overlay";
import DesktopScrollTop from "@/components/desktop-scroll-top";
import { JsonLd } from "@/components/json-ld";
import { buildHomeFaqJsonLd } from "@/lib/structured-data";

/** ISR 120s — literal bắt buộc cho Next.js segment config. Write paths bust cache tức thì qua tag apartments. */
export const revalidate = 120;

const FALLBACK_DISTRICTS = HOME_INNER_DISTRICTS.map((name) => ({
  name,
  count: 0,
}));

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
    apartments = homeResult.apartments.slice(0, 8);
    totalResults = homeResult.totalResults;
    districtStats = statsResult;
    activeTheme = resolveActiveSeasonalTemplate(themeConfig);
  } catch (error) {
    console.error("Lỗi khi tải dữ liệu trang chủ:", error);
  }

  return (
    <>
      <JsonLd id="schema-home-faq" data={buildHomeFaqJsonLd()} />

      {/* (1) Header tinh gọn */}
      <Header
        topBanner={
          activeTheme ? <SeasonalTopBanner template={activeTheme} /> : undefined
        }
      />
      <SeasonalThemeOverlay template={activeTheme} />

      <div className="bg-white">
        {/* (2) Hero ảnh thật + Heading + khung tìm kiếm có tab loại hình + 3 chỉ số */}
        <Hero
          totalListings={totalResults}
          districtCount={
            districtStats.filter((d) => d.count > 0).length ||
            districtStats.length
          }
        />

        {/* (3) Cam kết Kiểm duyệt 4 bước & PCCC */}
        <HomeVerificationSection />

        {/* (4) Lưới Căn hộ trống mới nhất (tối đa 8 thẻ chuẩn 5 lớp) */}
        <section
          id="apartments-list"
          aria-labelledby="latest-apartments-heading"
          className="bg-white py-12 scroll-mt-24 lg:py-16"
        >
          <div className="container mx-auto px-4 md:px-6">
            <div className="mb-8 flex flex-col items-center justify-between gap-4 border-b border-stone-200/80 pb-5 md:flex-row md:items-end">
              <div className="space-y-1 text-center md:text-left">
                <p className="text-xs font-bold uppercase tracking-wider text-[#B89124]">
                  Cập nhật liên tục hàng ngày
                </p>
                <h2
                  id="latest-apartments-heading"
                  className="font-headline text-2xl font-bold tracking-tight text-[#1E332A] md:text-3xl"
                >
                  Căn hộ trống mới nhất
                </h2>
                <p className="text-sm font-medium text-stone-600">
                  Hiển thị {apartments.length} căn mới xác nhận trong tổng số{" "}
                  <span className="font-bold text-[#2D4A3E] tabular-nums">
                    {totalResults.toLocaleString("vi-VN")} căn hộ
                  </span>{" "}
                  tại Hà Nội
                </p>
              </div>

              <Link
                href="/tim-kiem"
                className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#2D4A3E] bg-white px-5 py-2.5 text-sm font-bold text-[#2D4A3E] transition-colors hover:bg-[#2D4A3E] hover:text-white"
              >
                <span>Xem tất cả ({totalResults.toLocaleString("vi-VN")})</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            {apartments.length > 0 ? (
              <>
                <div className="grid grid-cols-1 gap-5 overflow-x-hidden sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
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
                    className="inline-flex items-center gap-2.5 rounded-full bg-[#2D4A3E] px-8 py-3.5 text-sm font-bold text-white shadow-[0_10px_28px_rgba(45,74,62,0.22)] transition-all hover:-translate-y-0.5 hover:bg-[#233B31] active:scale-95"
                  >
                    <span>
                      Xem tất cả {totalResults.toLocaleString("vi-VN")} căn hộ
                    </span>
                    <ArrowRight className="h-4 w-4 text-[#CDA533]" />
                  </Link>
                </div>
              </>
            ) : (
              <div className="flex h-52 flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-[#F7F8F5] text-center">
                <p className="text-base font-bold text-[#1E332A]">
                  Hiện đang cập nhật danh sách căn hộ trống mới nhất
                </p>
                <Link
                  href="/tim-kiem"
                  className="mt-3 text-sm font-semibold text-[#2D4A3E] underline hover:text-[#B89124]"
                >
                  Tìm toàn bộ căn hộ tại Hà Nội
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* (5) Lưới 8 Quận nội đô + 4 thẻ nhu cầu nhanh + banner mở bản đồ */}
        <div className="bg-white pb-12 lg:pb-16">
          <div className="container mx-auto px-4 md:px-6">
            <FeaturedDistricts stats={districtStats} />
          </div>
        </div>

        {/* (6) Quy trình thuê 4 bước & CTA đánh giá Google Maps */}
        <HomeProcessReviewsSection />

        {/* (7) Hỏi đáp người thuê Hà Nội (5 câu Accordion + FAQPage Schema) */}
        <HomeFaqSection />

        {/* (8) Banner Zalo tư vấn tìm căn nhanh trong 15 phút */}
        <HomeZaloBanner />
      </div>

      <DesktopScrollTop />

      {/* (9) Footer 3 cột SEO & Pháp lý */}
      <Footer />
    </>
  );
}
