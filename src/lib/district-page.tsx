import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DistrictLandingPage from "@/components/district-landing-page";
import { loadPublicApartmentsIndex } from "@/lib/apartment-snapshot";
import { getDistrictBySlug, getDistrictMetadata } from "@/lib/districts";
import type { Locale } from "@/lib/i18n";
import { isEnDistrictIndexable } from "@/lib/seo-en-quality";

/** District `page.tsx` files must `export const revalidate = 600` locally. Next.js cannot follow re-exports for segment config. */

const getDistrictIndexCounts = cache(async (districtName: string) => {
  try {
    const snapshot = await loadPublicApartmentsIndex({
      reason: "district_en_indexability",
    });
    const items = Array.isArray(snapshot?.items) ? snapshot.items : [];
    let totalCount = 0;
    let enIndexableCount = 0;
    for (const item of items) {
      if (item.submissionStatus && item.submissionStatus !== "published") {
        continue;
      }
      if (String(item.status ?? "available") === "hidden") {
        continue;
      }
      if (item.district !== districtName) continue;
      totalCount += 1;
      if (item.hasIndexableEn === true) {
        enIndexableCount += 1;
      }
    }
    return { totalCount, enIndexableCount };
  } catch (error) {
    console.warn("getDistrictIndexCounts fallback:", error);
    return { totalCount: 0, enIndexableCount: 0 };
  }
});

export function districtGenerateMetadata(
  slug: string,
  options?: { locale?: Locale },
) {
  const locale: Locale = options?.locale ?? "vi";
  return async function generateMetadata(): Promise<Metadata> {
    const landing = getDistrictBySlug(slug);
    if (!landing) {
      return {
        title: locale === "en" ? "District Not Found" : "Không tìm thấy khu vực",
        robots: { index: false, follow: false },
      };
    }
    const counts = await getDistrictIndexCounts(landing.name);
    const includeEnAlternate = isEnDistrictIndexable(counts);
    return getDistrictMetadata(landing, undefined, {
      locale,
      includeEnAlternate,
    });
  };
}

export function DistrictSlugPage(
  slug: string,
  options?: { locale?: Locale },
) {
  const locale: Locale = options?.locale ?? "vi";
  return async function Page() {
    const landing = getDistrictBySlug(slug);
    if (!landing) notFound();
    return <DistrictLandingPage landing={landing} locale={locale} />;
  };
}
