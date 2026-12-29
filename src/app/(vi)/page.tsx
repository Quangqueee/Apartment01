import type { Metadata } from "next";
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
import {
  HomeFeaturedCta,
  HomeFeaturedEmpty,
  HomeFeaturedHeading,
} from "@/components/home-featured-copy";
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
import { SITE_PATHS, absoluteUrl } from "@/lib/site";
import { buildHomeFaqJsonLd } from "@/lib/structured-data";

/** ISR 600s — literal bắt buộc cho Next.js segment config. Write paths bust cache tức thì qua tag apartments. */
export const revalidate = 600;

export const metadata: Metadata = {
  alternates: {
    canonical: SITE_PATHS.home,
    languages: {
      "vi-VN": "/",
      en: "/en",
      "x-default": "/",
    },
    types: {
      "text/plain": absoluteUrl(SITE_PATHS.llms),
    },
  },
};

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

      <main className="bg-white">
        {/* (2) Hero ảnh thật + Heading + khung tìm kiếm có tab loại hình + 3 chỉ số */}
        <Hero
          totalListings={totalResults}
          districtCount={
            districtStats.filter((d) => d.count > 0).length ||
            districtStats.length
          }
        />

        {/* (3) Lưới Căn hộ nổi bật (tối đa 8 thẻ chuẩn 5 lớp) */}
        <section
          id="apartments-list"
          aria-labelledby="latest-apartments-heading"
          className="bg-white py-12 scroll-mt-24 lg:py-16"
        >
          <div className="container mx-auto px-4 md:px-6">
            <div className="mb-8 flex flex-col items-center justify-between gap-4 border-b border-stone-200/80 pb-5 md:flex-row md:items-end">
              <div className="text-center md:text-left">
                <HomeFeaturedHeading />
              </div>

              {/* <Link
                href="/tim-kiem"
                className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#2D4A3E] bg-white px-5 py-2.5 text-sm font-bold text-[#2D4A3E] transition-colors hover:bg-[#2D4A3E] hover:text-white"
              >
                <span>Xem tất cả</span>
                <ArrowRight className="h-4 w-4" />
              </Link> */}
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
                  <HomeFeaturedCta />
                </div>
              </>
            ) : (
              <HomeFeaturedEmpty />
            )}
          </div>
        </section>

        {/* (4) Lưới 8 Quận nội đô + 4 thẻ nhu cầu nhanh + banner mở bản đồ */}
        <div className="bg-white pb-12 lg:pb-16">
          <div className="container mx-auto px-4 md:px-6">
            <FeaturedDistricts stats={districtStats} />
          </div>
        </div>

        {/* (5) Cam kết Kiểm duyệt 4 bước & PCCC */}
        <HomeVerificationSection />

        {/* (6) Quy trình thuê 4 bước & CTA đánh giá Google Maps */}
        <HomeProcessReviewsSection />

        {/* (7) Hỏi đáp người thuê Hà Nội (5 câu Accordion + FAQPage Schema) */}
        <HomeFaqSection />

        {/* (8) Banner Zalo tư vấn tìm căn nhanh trong 15 phút */}
        <HomeZaloBanner />
      </main>

      <DesktopScrollTop />

      {/* (9) Footer 3 cột SEO & Pháp lý */}
      <Footer />
    </>
  );
}
