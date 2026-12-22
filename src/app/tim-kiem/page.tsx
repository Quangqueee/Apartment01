import type { Metadata } from "next";
import SearchResults from "@/components/search-results";
import { formatDistrictHeading, parseDistrictParam } from "@/lib/districts";
import { SITE_PATHS } from "@/lib/site";
type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Không nướng HTML lúc build. Data listing nằm trong unstable_cache (tag apartments). */
export const dynamic = "force-dynamic";

export const generateMetadata = async ({
  searchParams,
}: PageProps): Promise<Metadata> => {
  const sParams = await searchParams;
  const selectedDistricts = parseDistrictParam(sParams.district);
  const districtHeading = formatDistrictHeading(selectedDistricts);
  const title = districtHeading
    ? `Căn hộ cho thuê tại ${districtHeading}`
    : "Tìm kiếm căn hộ";
  const description = districtHeading
    ? `Kết quả tìm kiếm căn hộ cho thuê tại ${districtHeading}, Hà Nội theo loại phòng và ngân sách.`
    : "Kết quả tìm kiếm căn hộ cho thuê tại Hà Nội theo khu vực, loại phòng và ngân sách.";

  return {
    title,
    description,
    alternates: {
      canonical: SITE_PATHS.search,
      languages: {
        "vi-VN": SITE_PATHS.search,
        "x-default": SITE_PATHS.search,
      },
    },
  };
};

export default async function SearchResultsPage({ searchParams }: PageProps) {
  const sParams = await searchParams;
  return <SearchResults searchParams={sParams} />;
}
