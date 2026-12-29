import type { Metadata } from "next";
import SearchResults from "@/components/search-results";
import { parseDistrictParam } from "@/lib/districts";
import { localizeDistrictName } from "@/lib/i18n";
import { hasDeepSearchFilterParams } from "@/lib/seo-en-quality";
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Dynamic SSR reading from shared RAM index snapshot (0 Firestore reads). */
export const dynamic = "force-dynamic";

export const generateMetadata = async ({
  searchParams,
}: PageProps): Promise<Metadata> => {
  const sParams = await searchParams;
  const selectedDistricts = parseDistrictParam(sParams.district);
  const districtHeading =
    selectedDistricts.length === 0
      ? ""
      : selectedDistricts.length <= 2
        ? selectedDistricts.map((d) => localizeDistrictName(d, "en")).join(", ")
        : `${selectedDistricts.length} districts`;

  const title = districtHeading
    ? `Apartments for Rent in ${districtHeading}, Hanoi`
    : "Search Apartments in Hanoi";
  const description = districtHeading
    ? `Browse verified apartments and serviced studios for rent in ${districtHeading}, Hanoi by layout, availability, and monthly budget.`
    : "Search verified apartments, serviced studios, and condos for rent in Hanoi by district, layout, and monthly rent.";

  const isDeepFilter = hasDeepSearchFilterParams(sParams);

  return {
    title,
    description,
    ...(isDeepFilter
      ? { robots: { index: false, follow: true } }
      : { robots: { index: true, follow: true } }),
    alternates: {
      canonical: "/en/search",
      ...(isDeepFilter
        ? {}
        : {
            languages: {
              "vi-VN": SITE_PATHS.search,
              en: "/en/search",
              "x-default": SITE_PATHS.search,
            },
          }),
    },
    openGraph: {
      title: `${title} | ${SITE.name}`,
      description,
      url: absoluteUrl("/en/search"),
      siteName: SITE.name,
      locale: "en_US",
      type: "website",
    },
  };
};

export default async function EnSearchResultsPage({ searchParams }: PageProps) {
  const sParams = await searchParams;
  return <SearchResults searchParams={sParams} />;
}
