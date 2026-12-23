import {
  getCachedHomeApartments,
  getCachedHomeApartmentsPage,
  getCachedPublishedApartments,
  getCachedPublishedCategoryCounts,
} from "@/lib/data";
import Header from "@/components/header";
import Footer from "@/components/footer";
import SortControls from "@/components/sort-controls";
import SearchSidebar from "@/components/search-sidebar";
import SearchMobileBar from "@/components/search-mobile-bar";
import SearchTopBar from "@/components/search-top-bar";
import SearchFilterTags from "@/components/search-filter-tags";
import SearchPagination from "@/components/search-pagination";
import DesktopScrollTop from "@/components/desktop-scroll-top";
import SearchSplitLayout from "@/components/search-split-layout";
import CustomRequestForm from "@/components/custom-request-form";
import { APARTMENT_CATEGORIES } from "@/lib/constants";
import {
  formatDistrictHeading,
  parseDistrictParam,
  serializeDistrictParam,
  type SearchViewMode,
} from "@/lib/districts";
import { normalizeAvailabilityFilter } from "@/lib/apartment-availability";
import type { Apartment, ApartmentCategory } from "@/lib/types";
import { Suspense } from "react";
import { cn } from "@/lib/utils";
import { BadgeCheck } from "lucide-react";

export const SEARCH_PAGE_SIZE = 12;

export const toParamString = (value: unknown) => {
  if (Array.isArray(value)) return value.filter(Boolean).join(",");
  if (typeof value === "string") return value;
  return "";
};

function SearchResultsHeading({
  title,
  totalResults,
  shownStart,
  shownEnd,
  className,
}: {
  title: string;
  totalResults: number;
  shownStart: number;
  shownEnd: number;
  className?: string;
}) {
  const formattedTotal = totalResults.toLocaleString("vi-VN");

  return (
    <div
      className={cn(
        "mb-5 flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0 space-y-1.5">
        <h1 className="font-body text-2xl font-bold tracking-tight text-stone-900 md:text-[30px] md:leading-tight tabular-nums">
          {formattedTotal} {title}
        </h1>
        <p className="text-sm text-stone-500">
          {totalResults > 0
            ? `Hiển thị ${shownStart}–${shownEnd} trong ${formattedTotal} tin đăng · cập nhật tình trạng thực tế`
            : "Không có căn hộ phù hợp với bộ lọc hiện tại"}
        </p>
        <p className="flex items-center gap-1.5 text-xs text-stone-600 md:text-[13px]">
          <BadgeCheck
            aria-hidden="true"
            className="h-4 w-4 shrink-0 fill-blue-600 text-white"
          />
          <span>
            <strong className="font-semibold text-stone-800">
              Hanoi Residence Xác thực:
            </strong>{" "}
            đội ngũ kiểm tra thực tế tình trạng trống &amp; giá thuê.
          </span>
        </p>
      </div>

      <div className="flex shrink-0 items-center self-start sm:self-end">
        <SortControls />
      </div>
    </div>
  );
}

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
  const districtHeading = formatDistrictHeading(selectedDistricts);
  const baseCategoryTitle =
    selectedCategories.length === 1
      ? (
          APARTMENT_CATEGORIES.find((item) => item.value === selectedCategories[0])
            ?.label || "căn hộ"
        ).toLowerCase() + " cho thuê"
      : "căn hộ cho thuê";
  const headingTitle = districtHeading
    ? `${baseCategoryTitle} tại ${districtHeading}`
    : baseCategoryTitle;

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
                  autoApply
                  className="min-h-0"
                  categoryCounts={categoryCounts}
                />
              </Suspense>
            }
            headingNode={
              <SearchResultsHeading
                title={headingTitle}
                totalResults={totalResults}
                shownStart={shownStart}
                shownEnd={shownEnd}
              />
            }
            filterTagsNode={
              <SearchFilterTags initialQueryString={initialQueryString} />
            }
              emptyNode={
                <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-stone-200 bg-[#faf9f6]/60 px-4 text-center">
                  <h2 className="font-headline text-2xl text-stone-900">
                    Không tìm thấy căn hộ nào
                  </h2>
                  <p className="mt-2 text-sm text-stone-500">
                    Hãy thử thay đổi bộ lọc hoặc gửi nhu cầu để nhận 5 căn phù hợp qua Zalo.
                  </p>
                </div>
              }
              afterContentNode={
                <div key="search-after-content">
                  {apartments.length <= 3 && (
                    <CustomRequestForm
                      variant="prominent"
                      defaultDistrict={selectedDistricts[0] || ""}
                      className="mt-6"
                    />
                  )}

                  <SearchPagination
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

                  {apartments.length > 3 && (
                    <CustomRequestForm
                      variant="compact"
                      defaultDistrict={selectedDistricts[0] || ""}
                      className="mt-8"
                    />
                  )}
                </div>
            }
          />
        </section>
      </main>

      <DesktopScrollTop />
      <Footer />
    </div>
  );
}
