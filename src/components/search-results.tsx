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
import ApartmentCard from "@/components/apartment-card";
import CustomRequestForm from "@/components/custom-request-form";
import { APARTMENT_CATEGORIES } from "@/lib/constants";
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
        <Suspense fallback={null}>
          <SortControls />
        </Suspense>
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
  const district = toParamString(searchParams.district);
  const category = toParamString(searchParams.category);
  const price = toParamString(searchParams.price);
  const roomType = toParamString(searchParams.roomType);
  const rawAvailable = toParamString(searchParams.available);
  const availabilityFilter = normalizeAvailabilityFilter(rawAvailable);
  const availableParam = availabilityFilter === "any" ? "" : availabilityFilter;
  const tags = toParamString(searchParams.tags);
  const sort = toParamString(searchParams.sort);
  const cursor = toParamString(searchParams.cursor);
  const before = toParamString(searchParams.before);
  const requestedPage = Math.max(
    1,
    Number(toParamString(searchParams.page) || "1") || 1,
  );

  const selectedCategories = category.split(",").map((c) => c.trim()).filter(Boolean);
  const selectedDistricts = district.split(",").map((d) => d.trim()).filter(Boolean);
  const baseCategoryTitle =
    selectedCategories.length === 1
      ? (
          APARTMENT_CATEGORIES.find((item) => item.value === selectedCategories[0])
            ?.label || "căn hộ"
        ).toLowerCase() + " cho thuê"
      : "căn hộ cho thuê";
  const headingTitle =
    selectedDistricts.length === 1
      ? `${baseCategoryTitle} tại ${selectedDistricts[0]}`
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
      !district &&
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

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-white">
      <Header />
      <Suspense fallback={null}>
        <SearchMobileBar categoryCounts={categoryCounts} />
      </Suspense>
      <Suspense fallback={null}>
        <SearchTopBar />
      </Suspense>

      <main className="flex-1 overflow-x-clip">
        <section className="mx-auto w-full max-w-[1920px] overflow-x-clip px-4 py-5 lg:px-8 md:py-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[288px_minmax(0,1fr)] xl:gap-8">
            <aside className="hidden lg:block">
              <div className="sticky top-[calc(var(--site-header-height)+1rem)] max-h-[calc(100dvh-var(--site-header-height)-2rem)] overflow-x-hidden overflow-y-auto rounded-2xl border border-stone-200/80 bg-[#faf9f6] p-4">
                <Suspense fallback={null}>
                  <SearchSidebar
                    hideTopQuery
                    hideDistricts
                    autoApply
                    className="min-h-0"
                    categoryCounts={categoryCounts}
                  />
                </Suspense>
              </div>
            </aside>

            <div className="min-w-0 overflow-x-hidden">
              <SearchResultsHeading
                title={headingTitle}
                totalResults={totalResults}
                shownStart={shownStart}
                shownEnd={shownEnd}
              />
              <Suspense fallback={null}>
                <SearchFilterTags />
              </Suspense>
              {apartments.length > 0 ? (
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:gap-7 2xl:grid-cols-4">
                  {apartments.map((apartment, index) => (
                    <ApartmentCard
                      key={apartment.id}
                      apartment={apartment}
                      imagePriority={index < 2}
                    />
                  ))}
                </div>
              ) : (
                <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-stone-200 bg-[#faf9f6]/60 text-center px-4">
                  <h2 className="font-headline text-2xl text-stone-900">
                    Không tìm thấy căn hộ nào
                  </h2>
                  <p className="mt-2 text-sm text-stone-500">
                    Hãy thử thay đổi bộ lọc hoặc gửi nhu cầu để nhận 5 căn phù hợp qua Zalo.
                  </p>
                </div>
              )}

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
              />

              {apartments.length > 3 && (
                <CustomRequestForm
                  variant="compact"
                  defaultDistrict={selectedDistricts[0] || ""}
                  className="mt-8"
                />
              )}
            </div>
          </div>
        </section>
      </main>

      <DesktopScrollTop />
      <Footer />
    </div>
  );
}
