"use client";

import {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Apartment } from "@/lib/types";
import { fetchApartmentsAction } from "@/app/actions";
import ApartmentCard from "./apartment-card";
import { Button } from "./ui/button";
import { useAuth } from "@/context/auth-context";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";

type ApartmentListProps = {
  initialApartments: Apartment[];
  searchParams: {
    q?: string;
    query?: string;
    district?: string;
    category?: string;
    price?: string;
    roomType?: string;
    sort?: string;
  };
  totalInitialResults: number;
};

const PAGE_SIZE = 12;
const MOBILE_SKELETON_COUNT = 4;

function subscribeMd(onChange: () => void) {
  const media = window.matchMedia("(min-width: 768px)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function getMdSnapshot() {
  return window.matchMedia("(min-width: 768px)").matches;
}

function ApartmentCardShimmerSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="flex h-full flex-col overflow-hidden rounded-xl border border-gray-200 bg-white sm:rounded-2xl"
    >
      <div className="img-shimmer relative aspect-[4/3] w-full" />
      <div className="flex flex-1 flex-col gap-3 p-3.5 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="img-shimmer relative h-5 w-24 rounded-md" />
          <div className="img-shimmer relative h-4 w-16 rounded-md" />
        </div>
        <div className="img-shimmer relative h-4 w-3/4 rounded-md" />
        <div className="img-shimmer relative h-3.5 w-1/2 rounded-md" />
        <div className="mt-1 grid grid-cols-3 gap-2 border-t border-gray-100 pt-2.5">
          <div className="img-shimmer relative h-3.5 rounded" />
          <div className="img-shimmer relative h-3.5 rounded" />
          <div className="img-shimmer relative h-3.5 rounded" />
        </div>
      </div>
    </div>
  );
}

export default function ApartmentList({
  initialApartments,
  searchParams,
  totalInitialResults,
}: ApartmentListProps) {
  const { favoriteIds: favoriteIdList } = useAuth();
  const { toast } = useToast();
  const isDesktop = useSyncExternalStore(subscribeMd, getMdSnapshot, () => false);
  const favoriteIds = useMemo(
    () => new Set<string>(favoriteIdList),
    [favoriteIdList],
  );

  const [pageItems, setPageItems] = useState<Record<number, Apartment[]>>({
    1: initialApartments,
  });
  const [favoriteOverrides, setFavoriteOverrides] = useState<
    Record<string, boolean>
  >({});
  const [currentPage, setCurrentPage] = useState(1);
  const [loadedThrough, setLoadedThrough] = useState(1);
  const [isLoading, setIsLoading] = useState(false);

  const pageItemsRef = useRef(pageItems);
  const inFlightRef = useRef<Map<number, Promise<Apartment[] | undefined>>>(
    new Map(),
  );
  const generationRef = useRef(0);
  const gridRef = useRef<HTMLDivElement>(null);
  const loadMoreTriggerRef = useRef<HTMLDivElement>(null);
  const gridMinHeightRef = useRef(0);
  const shouldSnapRef = useRef(false);
  pageItemsRef.current = pageItems;

  const totalPages = Math.max(1, Math.ceil(totalInitialResults / PAGE_SIZE));

  const queryParam = searchParams.query || searchParams.q;
  const districtParam = searchParams.district;
  const categoryParam = searchParams.category;
  const priceParam = searchParams.price;
  const roomTypeParam = searchParams.roomType;
  const sortParam = searchParams.sort;

  useEffect(() => {
    generationRef.current += 1;
    inFlightRef.current.clear();
    const initialMap: Record<number, Apartment[]> = { 1: initialApartments };
    pageItemsRef.current = initialMap;
    setPageItems(initialMap);
    setFavoriteOverrides({});
    setCurrentPage(1);
    setLoadedThrough(1);
    setIsLoading(false);
  }, [initialApartments, totalInitialResults]);

  const handleFavoriteToggle = useCallback(
    (apartmentId: string, isFavorited: boolean) => {
      setFavoriteOverrides((prev) =>
        prev[apartmentId] === isFavorited
          ? prev
          : { ...prev, [apartmentId]: isFavorited },
      );
    },
    [],
  );

  /**
   * Tải 1 trang (dùng chung cho bấm nút & prefetch nền).
   * - Luôn dùng `cursor` từ phần tử cuối của trang trước -> đọc đúng 12 doc O(1) thay vì O(N²).
   * - Gộp request trùng qua `inFlightRef` nên bấm khi đang prefetch không bắn 2 lần.
   */
  const fetchPage = useCallback(
    async (
      page: number,
      options: { silent?: boolean } = {},
    ): Promise<Apartment[] | undefined> => {
      if (page < 1 || page > totalPages) return pageItemsRef.current[page];
      const cached = pageItemsRef.current[page];
      if (cached) return cached;

      const existing = inFlightRef.current.get(page);
      if (existing) {
        if (!options.silent) {
          setIsLoading(true);
          try {
            return await existing;
          } finally {
            setIsLoading(false);
          }
        }
        return existing;
      }

      const previousPage = pageItemsRef.current[page - 1];
      const cursor = previousPage?.[previousPage.length - 1]?.id;
      const gen = generationRef.current;

      const promise = (async (): Promise<Apartment[] | undefined> => {
        try {
          const result = await fetchApartmentsAction({
            query: queryParam,
            district: districtParam,
            category: categoryParam,
            priceRange: priceParam,
            roomType: roomTypeParam,
            sortBy: sortParam,
            page,
            cursor,
            limit: PAGE_SIZE,
            skipCount: true,
            totalHint: totalInitialResults,
          });

          if (gen !== generationRef.current) return undefined;

          if ("error" in result && result.error) {
            if (!options.silent) {
              toast({
                variant: "destructive",
                title: "Không tải được căn hộ",
                description: result.error,
              });
            }
            return undefined;
          }

          const fetched = result.apartments ?? [];
          pageItemsRef.current = { ...pageItemsRef.current, [page]: fetched };
          if (!options.silent) {
            setPageItems(pageItemsRef.current);
          }
          return fetched;
        } catch (error) {
          console.error("Lỗi khi tải trang căn hộ:", error);
          if (!options.silent && gen === generationRef.current) {
            toast({
              variant: "destructive",
              title: "Không tải được căn hộ",
              description: "Vui lòng thử lại sau.",
            });
          }
          return undefined;
        } finally {
          inFlightRef.current.delete(page);
        }
      })();

      inFlightRef.current.set(page, promise);

      if (!options.silent) {
        setIsLoading(true);
        try {
          return await promise;
        } finally {
          if (gen === generationRef.current) {
            setIsLoading(false);
          }
        }
      }

      return promise;
    },
    [
      categoryParam,
      districtParam,
      priceParam,
      queryParam,
      roomTypeParam,
      sortParam,
      toast,
      totalInitialResults,
      totalPages,
    ],
  );

  // Tự prefetch ngầm đúng 1 trang tiếp theo khi người dùng mobile cuộn gần nút "Xem thêm căn hộ"
  // -> bấm nút là bung danh sách tức thì (0ms chờ server), không tốn read nếu người dùng không cuộn tới cuối.
  const hasMoreMobile = loadedThrough < totalPages;
  useEffect(() => {
    if (isDesktop || !hasMoreMobile) return;
    const node = loadMoreTriggerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const nextPage = loadedThrough + 1;
    if (pageItemsRef.current[nextPage]) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void fetchPage(nextPage, { silent: true });
        }
      },
      { rootMargin: "420px 0px" },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [fetchPage, hasMoreMobile, isDesktop, loadedThrough]);

  const snapToListTop = useCallback(() => {
    const heading = document.getElementById("apartments-list");
    if (!heading) return;
    const header = document.querySelector("header");
    const headerOffset = (header?.getBoundingClientRect().height ?? 96) + 12;
    const viewportTop = heading.getBoundingClientRect().top;
    if (viewportTop >= 0 && viewportTop <= headerOffset + 24) return;
    window.scrollTo({
      top: Math.max(0, window.scrollY + viewportTop - headerOffset),
      behavior: "auto",
    });
  }, []);

  const goToPage = useCallback(
    async (page: number) => {
      if (page === currentPage) return;
      if (Math.abs(page - currentPage) !== 1) return;
      const loaded =
        pageItemsRef.current[page] ?? (await fetchPage(page, { silent: false }));
      if (!loaded) return;
      setPageItems(pageItemsRef.current);
      shouldSnapRef.current = true;
      setCurrentPage(page);
      setLoadedThrough((value) => Math.max(value, page));
    },
    [currentPage, fetchPage],
  );

  const loadMoreApartments = useCallback(async () => {
    const nextPage = loadedThrough + 1;
    const prefetched = pageItemsRef.current[nextPage];
    const loaded = prefetched ?? (await fetchPage(nextPage, { silent: false }));
    if (!loaded) return;
    // Đồng bộ state từ ref nếu trang đã được prefetch ngầm trước đó
    setPageItems({ ...pageItemsRef.current });
    setLoadedThrough(nextPage);
    setCurrentPage(nextPage);
  }, [fetchPage, loadedThrough]);

  // Giữ nguyên reference của từng object `Apartment` để `React.memo(ApartmentCard)` không re-render các thẻ cũ!
  const apartments = useMemo(() => {
    if (isDesktop) {
      return pageItems[currentPage] ?? [];
    }
    const merged: Apartment[] = [];
    const seen = new Set<string>();
    for (let p = 1; p <= loadedThrough; p += 1) {
      const batch = pageItems[p];
      if (!batch) continue;
      for (const apt of batch) {
        if (!seen.has(apt.id)) {
          seen.add(apt.id);
          merged.push(apt);
        }
      }
    }
    return merged;
  }, [currentPage, isDesktop, loadedThrough, pageItems]);

  const latestBatchStartIndex = Math.max(0, (loadedThrough - 1) * PAGE_SIZE);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!isDesktop || !grid) return;
    const height = grid.getBoundingClientRect().height;
    if (height > gridMinHeightRef.current) {
      gridMinHeightRef.current = height;
      grid.style.minHeight = `${height}px`;
    }
    if (shouldSnapRef.current) {
      shouldSnapRef.current = false;
      snapToListTop();
    }
  }, [apartments, currentPage, isDesktop, snapToListTop]);

  return (
    <>
      {apartments.length > 0 || isLoading ? (
        <>
          <div
            ref={gridRef}
            className="grid grid-cols-1 gap-6 overflow-x-hidden sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 xl:gap-8"
          >
            {apartments.map((apartment, index) => {
              const favorited =
                apartment.id in favoriteOverrides
                  ? favoriteOverrides[apartment.id]
                  : favoriteIds.has(apartment.id);
              const isEagerNewBatch =
                !isDesktop &&
                loadedThrough > 1 &&
                index >= latestBatchStartIndex &&
                index < latestBatchStartIndex + 2;
              return (
                <div key={apartment.id} className="apartment-card-cv">
                  <ApartmentCard
                    apartment={apartment}
                    isFavorited={favorited}
                    onFavoriteToggle={handleFavoriteToggle}
                    imagePriority={index < 2}
                    eagerImage={isEagerNewBatch}
                  />
                </div>
              );
            })}

            {!isDesktop &&
              isLoading &&
              Array.from({ length: MOBILE_SKELETON_COUNT }).map((_, i) => (
                <ApartmentCardShimmerSkeleton key={`skel-${loadedThrough}-${i}`} />
              ))}
          </div>

          {hasMoreMobile ? (
            <div
              ref={loadMoreTriggerRef}
              className="mt-10 flex justify-center md:hidden"
            >
              <Button
                onClick={loadMoreApartments}
                disabled={isLoading}
                className="relative min-w-[210px] cursor-pointer rounded-full border-none bg-gradient-to-r from-[#cfb56f] to-[#b88e22] px-10 py-6 font-semibold tracking-wide text-white shadow-[0_10px_30px_rgba(205,165,51,0.3)] transition-all duration-300 ease-out hover:from-[#d6b03f] hover:to-[#d3ac42] hover:scale-105 hover:shadow-[0_15px_35px_rgba(205,165,51,0.45)] active:scale-95"
              >
                {isLoading ? (
                  <span className="inline-flex items-center gap-2 text-sm font-bold">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang tải thêm...
                  </span>
                ) : (
                  <span className="text-sm font-bold tracking-wider antialiased drop-shadow-sm">
                    Xem thêm căn hộ
                  </span>
                )}
              </Button>
            </div>
          ) : null}

          {totalPages > 1 ? (
            <nav
              aria-label="Phân trang danh sách căn hộ"
              className="mt-12 hidden flex-wrap items-center justify-center gap-2 overflow-x-hidden md:flex"
            >
              <button
                type="button"
                disabled={currentPage <= 1 || isLoading}
                onClick={() => goToPage(currentPage - 1)}
                className={cn(
                  "inline-flex h-9 items-center gap-1 rounded-xl border px-3 text-sm font-semibold transition-colors",
                  currentPage <= 1 || isLoading
                    ? "cursor-not-allowed border-gray-100 text-gray-300"
                    : "border-gray-200 text-gray-700 hover:border-[#cda533] hover:text-[#cda533]",
                )}
              >
                <ChevronLeft className="h-4 w-4" /> Trước
              </button>

              <span className="min-w-[7.5rem] px-2 text-center text-sm font-semibold text-gray-600">
                Trang {currentPage} / {totalPages}
              </span>

              <button
                type="button"
                disabled={currentPage >= totalPages || isLoading}
                onClick={() => goToPage(currentPage + 1)}
                onMouseEnter={() => {
                  if (currentPage < totalPages && !pageItemsRef.current[currentPage + 1]) {
                    void fetchPage(currentPage + 1, { silent: true });
                  }
                }}
                className={cn(
                  "inline-flex h-9 items-center gap-1 rounded-xl border px-3 text-sm font-semibold transition-colors",
                  currentPage >= totalPages || isLoading
                    ? "cursor-not-allowed border-gray-100 text-gray-300"
                    : "border-gray-200 text-gray-700 hover:border-[#cda533] hover:text-[#cda533]",
                )}
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    Sau <ChevronRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </nav>
          ) : null}
        </>
      ) : (
        <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed text-center">
          <h2 className="font-headline text-2xl">Không tìm thấy căn hộ nào</h2>
          <p className="mt-2 text-muted-foreground">
            Hãy thử thay đổi bộ lọc hoặc từ khóa tìm kiếm của bạn.
          </p>
        </div>
      )}
    </>
  );
}
