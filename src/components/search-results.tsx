import {
  getCachedHomeApartments,
  getCachedHomeApartmentsPage,
  getCachedPublishedApartments,
  getCachedPublishedCategoryCounts,
} from "@/lib/data";
import Header from "@/components/header";
import Footer from "@/components/footer";
import SearchSidebar from "@/components/search-sidebar";
import SearchMobileBar from "@/components/search-mobile-bar";
import SearchTopBar from "@/components/search-top-bar";
import SearchFilterTags from "@/components/search-filter-tags";
import SearchPagination from "@/components/search-pagination";
import DesktopScrollTop from "@/components/desktop-scroll-top";
import SearchSplitLayout from "@/components/search-split-layout";
import { SearchDraftProvider } from "@/components/search-draft-context";
import CustomRequestForm from "@/components/custom-request-form";
import {
  SearchEmptyState,
  SearchResultsHeading,
} from "@/components/search-results-heading";
import {
  parseDistrictParam,
  serializeDistrictParam,
  type SearchViewMode,
} from "@/lib/districts";
import { normalizeAvailabilityFilter } from "@/lib/apartment-availability";
import type { Apartment, ApartmentCategory } from "@/lib/types";
import { Suspense } from "react";

export const SEARCH_PAGE_SIZE = 12;

export const toParamString = (value: unknown) => {
  if (Array.isArray(value)) return value.filter(Boolean).join(",");
  if (typeof value === "string") return value;
  return "";
};

export default async function SearchResults({
  searchParams,
}: {
  searchParams: Record<string, string | string[] | undefined>;
}) {
  const query = toParamString(searchParams.query);
  const selectedDistricts = parseDistrictParam(searchParams.district);
  const district = serializeDistrictParam(selectedDistricts) || "";
  const category = toParamString(searchParams.category);
  const price = toParamString(searchParams.price);
  const roomType = toParamString(searchParams.roomType);
  const rawAvailable = toParamString(searchParams.available);
  const availabilityFilter = normalizeAvailabilityFilter(rawAvailable);
  const availableParam = availabilityFilter === "any" ? "" : availabilityFilter;
  const tags = toParamString(searchParams.tags);
  const sort = toParamString(searchParams.sort);
  const viewParam = toParamString(searchParams.view);
  const initialViewMode: SearchViewMode =
    viewParam === "map" ? "map" : viewParam === "split" ? "split" : "grid";
  const cursor = toParamString(searchParams.cursor);
  const before = toParamString(searchParams.before);
  const requestedPage = Math.max(
    1,
    Number(toParamString(searchParams.page) || "1") || 1,
  );

  const selectedCategories = category.split(",").map((c) => c.trim()).filter(Boolean);

  let apartments: Apartment[] = [];
  let totalResults = 0;
  let nextCursor: string | null = null;
  let categoryCounts: Record<ApartmentCategory, number> | undefined;

  try {
    // Cùng bộ dữ liệu/khóa cache với trang chủ khi không có bộ lọc.
    // Cursor cũ trên URL vẫn điều hướng theo page để số lượng luôn đồng bộ.
    const defaultListing =
      !query &&
      selectedDistricts.length === 0 &&
      !category &&
      !price &&
      !roomType &&
      !availableParam &&
      !tags &&
      (!sort || sort === "newest");
    const [result, counts] = await Promise.all([
      defaultListing
        ? requestedPage === 1
          ? getCachedHomeApartments()
          : getCachedHomeApartmentsPage(requestedPage, SEARCH_PAGE_SIZE)
        : getCachedPublishedApartments(
            query, district, price, roomType,
            cursor || before ? 1 : requestedPage,
            SEARCH_PAGE_SIZE, sort, cursor, before, category,
            availableParam,
            tags,
          ),
      getCachedPublishedCategoryCounts().catch(() => undefined),
    ]);
    apartments = result.apartments;
    totalResults = result.totalResults;
    nextCursor = result.nextCursor;
    categoryCounts = counts;
  } catch (error) {
    console.error("Lỗi khi tải danh sách căn hộ tìm kiếm:", error);
  }

  const totalPages = Math.max(1, Math.ceil(totalResults / SEARCH_PAGE_SIZE));
  const currentPage = Math.min(requestedPage, totalPages);
  const shownStart =
    totalResults > 0 && apartments.length > 0
      ? (currentPage - 1) * SEARCH_PAGE_SIZE + 1
      : 0;
  const shownEnd =
    shownStart > 0 ? Math.min(totalResults, shownStart + apartments.length - 1) : 0;

  const initialUrlParams = new URLSearchParams();
  for (const [key, rawVal] of Object.entries(searchParams)) {
    if (Array.isArray(rawVal)) {
      for (const item of rawVal) {
        if (typeof item === "string") initialUrlParams.append(key, item);
      }
    } else if (typeof rawVal === "string") {
      initialUrlParams.set(key, rawVal);
    }
  }
  const initialQueryString = initialUrlParams.toString();

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-white">
      <Header />
      <SearchDraftProvider initialQueryString={initialQueryString}>
        <SearchMobileBar
          categoryCounts={categoryCounts}
          initialQueryString={initialQueryString}
        />
        <SearchTopBar initialQueryString={initialQueryString} />

        <main className="flex-1 overflow-x-clip">
          <section className="mx-auto w-full max-w-[1920px] overflow-x-clip px-4 py-5 lg:px-8 md:py-6">
            <SearchSplitLayout
              apartments={apartments}
              initialViewMode={initialViewMode}
              initialQueryString={initialQueryString}
              sidebarNode={
                <Suspense
                  key="search-sidebar"
                  fallback={<div className="min-h-[420px]" />}
                >
                  <SearchSidebar
                    hideTopQuery
                    hideDistricts
                    className="min-h-0"
                    categoryCounts={categoryCounts}
                  />
                </Suspense>
              }
              headingNode={
                <SearchResultsHeading
                  key="search-heading"
                  selectedCategories={selectedCategories}
                  selectedDistricts={selectedDistricts}
                  totalResults={totalResults}
                  shownStart={shownStart}
                  shownEnd={shownEnd}
                />
              }
              filterTagsNode={
                <SearchFilterTags
                  key="search-filter-tags"
                  initialQueryString={initialQueryString}
                />
              }
              emptyNode={<SearchEmptyState key="search-empty" />}
              paginationNode={
                <SearchPagination
                  key="search-pagination"
                  placement="bottom"
                  currentPage={currentPage}
                  totalPages={totalPages}
                  nextCursor={nextCursor}
                  prevAnchor={apartments[0]?.id ?? null}
                  query={query}
                  district={district}
                  category={category}
                  price={price}
                  roomType={roomType}
                  available={availableParam}
                  tags={tags}
                  sort={sort}
                  view={initialViewMode}
                />
              }
              afterContentNode={
                <div key="search-after-content">
                  <CustomRequestForm
                    variant={apartments.length <= 3 ? "prominent" : "compact"}
                    defaultDistrict={selectedDistricts[0] || ""}
                    className={apartments.length <= 3 ? "mt-6" : "mt-8"}
                  />
                </div>
              }
            />
          </section>
        </main>
      </SearchDraftProvider>

      <DesktopScrollTop />
      <Footer />
    </div>
  );
}
