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
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";
import { buildHomeFaqJsonLd } from "@/lib/structured-data";

/** ISR 600s — literal required for Next.js segment config. */
export const revalidate = 600;

export const metadata: Metadata = {
  title: {
    absolute: `${SITE.name} | Apartments & Serviced Studios for Rent in Hanoi`,
  },
  description:
    "Verified apartments, serviced studios, and condos for rent in Hanoi for expats and professionals. Real photos, transparent VND/USD pricing, and 0% tenant brokerage fee.",
  robots: {
    index: true,
    follow: true,
  },
  alternates: {
    canonical: "/en",
    languages: {
      "vi-VN": "/",
      en: "/en",
      "x-default": "/",
    },
    types: {
      "text/plain": absoluteUrl(SITE_PATHS.llms),
    },
  },
  openGraph: {
    title: `${SITE.name} | Verified Apartments for Rent in Hanoi`,
    description:
      "Verified apartments, serviced studios, and condos for rent in Hanoi for expats and professionals. Real photos, transparent VND/USD pricing, and 0% tenant brokerage fee.",
    url: absoluteUrl("/en"),
    siteName: SITE.name,
    locale: "en_US",
    type: "website",
    images: [
      {
        url: SITE.ogImage,
        width: 1200,
        height: 630,
        alt: `${SITE.name} - Apartments for Rent in Hanoi`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE.name} | Verified Apartments for Rent in Hanoi`,
    description:
      "Verified apartments, serviced studios, and condos for rent in Hanoi for expats and professionals. Real photos, transparent VND/USD pricing, and 0% tenant brokerage fee.",
    images: [SITE.ogImage],
  },
};

const FALLBACK_DISTRICTS = HOME_INNER_DISTRICTS.map((name) => ({
  name,
  count: 0,
}));

export default async function EnglishHomePage() {
  let apartments: Awaited<
    ReturnType<typeof getCachedFeaturedHomeApartments>
  >["apartments"] = [];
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
    console.error("Error loading English homepage data:", error);
  }

  return (
    <>
      <JsonLd id="schema-home-faq" data={buildHomeFaqJsonLd("en")} />

      <Header
        topBanner={
          activeTheme ? <SeasonalTopBanner template={activeTheme} /> : undefined
        }
      />
      <SeasonalThemeOverlay template={activeTheme} />

      <main className="bg-white">
        <Hero
          totalListings={totalResults}
          districtCount={
            districtStats.filter((d) => d.count > 0).length ||
            districtStats.length
          }
        />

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

        <div className="bg-white pb-12 lg:pb-16">
          <div className="container mx-auto px-4 md:px-6">
            <FeaturedDistricts stats={districtStats} />
          </div>
        </div>

        <HomeVerificationSection />

        <HomeProcessReviewsSection />

        <HomeFaqSection />

        <HomeZaloBanner />
      </main>

      <DesktopScrollTop />

      <Footer />
    </>
  );
}
