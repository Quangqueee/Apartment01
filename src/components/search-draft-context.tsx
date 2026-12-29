"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { USD_EXCHANGE_RATE } from "@/lib/i18n";
import { canAccessInternalMap } from "@/lib/rbac";
import {
  type AvailabilityFilterValue,
  normalizeAvailabilityFilter,
} from "@/lib/apartment-availability";
import {
  buildSearchHref,
  districtFromPathname,
  parseDistrictParam,
  type SearchViewMode,
} from "@/lib/districts";
import {
  parsePriceInput,
  parsePriceRange,
  PRICE_FILTER_MIN,
  serializePriceRange,
} from "@/lib/price-range";

export interface SearchDraftState {
  query: string;
  districts: string[];
  categories: string[];
  roomTypes: string[];
  availability: AvailabilityFilterValue;
  priceMinInput: string;
  priceMaxInput: string;
}

export interface SearchDraftContextValue {
  draft: SearchDraftState;
  setQuery: (value: string) => void;
  setDistricts: (value: string[]) => void;
  setCategories: (value: string[]) => void;
  setRoomTypes: (value: string[]) => void;
  setAvailability: (value: AvailabilityFilterValue) => void;
  setPriceMinInput: (value: string) => void;
  setPriceMaxInput: (value: string) => void;
  hasPendingChanges: boolean;
  isPriceDirty: boolean;
  isPending: boolean;
  applyAll: (
    overrides?: Partial<SearchDraftState>,
    options?: { onDone?: () => void },
  ) => void;
  resetFilters: (options?: {
    keepQuery?: boolean;
    keepDistricts?: boolean;
    onDone?: () => void;
  }) => void;
  activeSort: string;
  activeView: SearchViewMode;
  setActiveView: (view: SearchViewMode) => void;
  splitMapReady: boolean;
  setSplitMapReady: (ready: boolean) => void;
  isSortPending: boolean;
  applySort: (nextSort: string) => void;
  buildSortHref: (targetSort: string) => string;
  prefetchSortOptions: () => void;
}

const SearchDraftContext = createContext<SearchDraftContextValue | null>(null);

export function useSearchDraft(): SearchDraftContextValue | null {
  return useContext(SearchDraftContext);
}

function millionsToDisplayInput(
  millions: number | null | undefined,
  useUsd: boolean,
): string {
  if (
    millions === null ||
    millions === undefined ||
    !Number.isFinite(millions) ||
    millions <= 0
  ) {
    return "";
  }
  if (useUsd) {
    return String(Math.round((millions * 1_000_000) / USD_EXCHANGE_RATE));
  }
  return String(millions);
}

function displayInputToMillions(raw: string, useUsd: boolean): number | null {
  const parsed = parsePriceInput(raw);
  if (parsed === null) return null;
  if (useUsd) {
    return Number(((parsed * USD_EXCHANGE_RATE) / 1_000_000).toFixed(2));
  }
  return parsed;
}

function parseDraftFromParams(
  params: URLSearchParams,
  pathname: string,
  useUsd: boolean,
): SearchDraftState {
  const fromQuery = parseDistrictParam(params.getAll("district"));
  const fromPath = districtFromPathname(pathname);
  const urlPriceRange = parsePriceRange(params.get("price") || "");
  const isDefaultMin = urlPriceRange.min === PRICE_FILTER_MIN;
  const isDefaultMax = urlPriceRange.max === null;

  return {
    query: params.get("query") || "",
    districts: fromQuery.length > 0 ? fromQuery : fromPath ? [fromPath] : [],
    categories: params.get("category")?.split(",").filter(Boolean) || [],
    roomTypes: params.get("roomType")?.split(",").filter(Boolean) || [],
    availability: normalizeAvailabilityFilter(params.get("available")),
    priceMinInput: isDefaultMin
      ? ""
      : millionsToDisplayInput(urlPriceRange.min, useUsd),
    priceMaxInput: isDefaultMax
      ? ""
      : millionsToDisplayInput(urlPriceRange.max, useUsd),
  };
}

export function SearchDraftProvider({
  initialQueryString = "",
  children,
}: {
  initialQueryString?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { userData } = useAuth();
  const { locale, currency } = useLocaleCurrency();
  const isUsd = currency === "USD";
  const canUseMap = canAccessInternalMap(userData);
  const [isPending, startTransition] = useTransition();
  const [isSortPending, startSortTransition] = useTransition();
  const prevCurrencyRef = useRef(currency);

  const urlParams = useMemo(
    () => new URLSearchParams(initialQueryString),
    [initialQueryString],
  );

  const urlBaseline = useMemo(
    () => parseDraftFromParams(urlParams, pathname, isUsd),
    [urlParams, pathname, isUsd],
  );

  const urlSort = urlParams.get("sort") || "newest";
  const urlView: SearchViewMode = (() => {
    if (!canUseMap) return "grid";
    const raw = urlParams.get("view");
    return raw === "map" ? "map" : raw === "split" ? "split" : "grid";
  })();
  const urlTags = urlParams.get("tags") || "";

  const [draft, setDraft] = useState<SearchDraftState>(() => urlBaseline);
  const [activeSort, setActiveSort] = useState<string>(urlSort);
  const [activeView, setActiveView] = useState<SearchViewMode>(urlView);
  const [splitMapReady, setSplitMapReady] = useState<boolean>(false);

  const draftRef = useRef<SearchDraftState>(draft);
  draftRef.current = draft;
  const activeSortRef = useRef<string>(activeSort);
  activeSortRef.current = activeSort;
  const activeViewRef = useRef<SearchViewMode>(activeView);
  activeViewRef.current = activeView;
  const splitMapReadyRef = useRef<boolean>(splitMapReady);
  splitMapReadyRef.current = splitMapReady;

  // Đồng bộ lại bản nháp khi URL từ SSR thay đổi (điều hướng mới, bấm tag xóa lọc, đổi trang...)
  useEffect(() => {
    setDraft(parseDraftFromParams(urlParams, pathname, isUsd));
    setActiveSort(urlParams.get("sort") || "newest");
    if (canUseMap) {
      const raw = urlParams.get("view");
      setActiveView(raw === "map" ? "map" : raw === "split" ? "split" : "grid");
    } else {
      setActiveView("grid");
    }
    prevCurrencyRef.current = currency;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQueryString, pathname, canUseMap]);

  // Quy đổi đơn vị giá khi người dùng đổi VND <-> USD mà không mất giá trị đang nhập
  useEffect(() => {
    const prevCurrency = prevCurrencyRef.current;
    if (prevCurrency === currency) return;
    const prevUsd = prevCurrency === "USD";
    const nextUsd = currency === "USD";
    setDraft((cur) => ({
      ...cur,
      priceMinInput: cur.priceMinInput.trim()
        ? millionsToDisplayInput(
            displayInputToMillions(cur.priceMinInput, prevUsd),
            nextUsd,
          )
        : "",
      priceMaxInput: cur.priceMaxInput.trim()
        ? millionsToDisplayInput(
            displayInputToMillions(cur.priceMaxInput, prevUsd),
            nextUsd,
          )
        : "",
    }));
    prevCurrencyRef.current = currency;
  }, [currency]);

  // Đồng bộ lại activeSort nếu trình duyệt popstate (Back/Forward)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      const params = new URLSearchParams(window.location.search);
      setActiveSort(params.get("sort") || "newest");
      if (canUseMap) {
        const raw = params.get("view");
        setActiveView(
          raw === "map" ? "map" : raw === "split" ? "split" : "grid",
        );
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [canUseMap]);

  const setQuery = useCallback((value: string) => {
    setDraft((prev) => (prev.query === value ? prev : { ...prev, query: value }));
  }, []);

  const setDistricts = useCallback((value: string[]) => {
    setDraft((prev) => ({ ...prev, districts: value }));
  }, []);

  const setCategories = useCallback((value: string[]) => {
    setDraft((prev) => ({ ...prev, categories: value }));
  }, []);

  const setRoomTypes = useCallback((value: string[]) => {
    setDraft((prev) => ({ ...prev, roomTypes: value }));
  }, []);

  const setAvailability = useCallback((value: AvailabilityFilterValue) => {
    setDraft((prev) =>
      prev.availability === value ? prev : { ...prev, availability: value },
    );
  }, []);

  const setPriceMinInput = useCallback((value: string) => {
    setDraft((prev) =>
      prev.priceMinInput === value ? prev : { ...prev, priceMinInput: value },
    );
  }, []);

  const setPriceMaxInput = useCallback((value: string) => {
    setDraft((prev) =>
      prev.priceMaxInput === value ? prev : { ...prev, priceMaxInput: value },
    );
  }, []);

  const isPriceDirty =
    draft.priceMinInput.trim() !== urlBaseline.priceMinInput ||
    draft.priceMaxInput.trim() !== urlBaseline.priceMaxInput;

  const hasPendingChanges = useMemo(() => {
    if (draft.query.trim() !== urlBaseline.query.trim()) return true;
    if (
      [...draft.districts].sort().join(",") !==
      [...urlBaseline.districts].sort().join(",")
    ) {
      return true;
    }
    if (
      [...draft.categories].sort().join(",") !==
      [...urlBaseline.categories].sort().join(",")
    ) {
      return true;
    }
    if (
      [...draft.roomTypes].sort().join(",") !==
      [...urlBaseline.roomTypes].sort().join(",")
    ) {
      return true;
    }
    if (draft.availability !== urlBaseline.availability) return true;
    return isPriceDirty;
  }, [draft, urlBaseline, isPriceDirty]);

  const applyAll = useCallback(
    (
      overrides?: Partial<SearchDraftState>,
      options?: { onDone?: () => void },
    ) => {
      const next: SearchDraftState = overrides
        ? { ...draftRef.current, ...overrides }
        : draftRef.current;
      if (overrides) {
        draftRef.current = next;
        setDraft(next);
      }

      const rawMin =
        displayInputToMillions(next.priceMinInput, isUsd) ?? PRICE_FILTER_MIN;
      const rawMax = displayInputToMillions(next.priceMaxInput, isUsd);
      const normalizedMin = rawMax !== null ? Math.min(rawMin, rawMax) : rawMin;
      const normalizedMax = rawMax !== null ? Math.max(rawMin, rawMax) : null;
      const hasPriceFilter =
        normalizedMin > PRICE_FILTER_MIN || normalizedMax !== null;

      const currentSort =
        activeSortRef.current && activeSortRef.current !== "newest"
          ? activeSortRef.current
          : undefined;
      const currentView =
        canUseMap &&
        (activeViewRef.current === "split" || activeViewRef.current === "map")
          ? activeViewRef.current
          : undefined;

      const href = buildSearchHref({
        query: next.query.trim() || undefined,
        districts: next.districts,
        category: next.categories.join(",") || undefined,
        price: hasPriceFilter
          ? serializePriceRange({ min: normalizedMin, max: normalizedMax })
          : undefined,
        roomType: next.roomTypes.join(",") || undefined,
        available: next.availability !== "any" ? next.availability : undefined,
        tags: urlTags || undefined,
        sort: currentSort,
        view: currentView,
        locale,
      });

      startTransition(() => {
        router.push(href, { scroll: false });
        options?.onDone?.();
      });
    },
    [canUseMap, isUsd, locale, router, urlTags],
  );

  const resetFilters = useCallback(
    (options?: {
      keepQuery?: boolean;
      keepDistricts?: boolean;
      onDone?: () => void;
    }) => {
      const current = draftRef.current;
      applyAll(
        {
          query: options?.keepQuery ? current.query : "",
          districts: options?.keepDistricts ? current.districts : [],
          categories: [],
          roomTypes: [],
          availability: "any",
          priceMinInput: "",
          priceMaxInput: "",
        },
        { onDone: options?.onDone },
      );
    },
    [applyAll],
  );

  const buildSortHref = useCallback(
    (targetSort: string) => {
      const baseQuery =
        typeof window !== "undefined"
          ? window.location.search.replace(/^\?/, "")
          : initialQueryString;
      const params = new URLSearchParams(baseQuery);
      params.delete("page");
      params.delete("cursor");
      params.delete("before");
      if (targetSort && targetSort !== "newest") {
        params.set("sort", targetSort);
      } else {
        params.delete("sort");
      }
      if (canUseMap && activeViewRef.current !== "grid") {
        params.set("view", activeViewRef.current);
      } else {
        params.delete("view");
      }
      const targetPath =
        pathname === "/"
          ? "/tim-kiem"
          : pathname === "/en"
            ? "/en/search"
            : pathname;
      const qs = params.toString();
      return qs ? `${targetPath}?${qs}` : targetPath;
    },
    [canUseMap, initialQueryString, pathname],
  );

  const applySort = useCallback(
    (nextSort: string) => {
      const normalized = nextSort || "newest";
      activeSortRef.current = normalized;
      setActiveSort(normalized);
      const href = buildSortHref(normalized);

      // Chế độ Song song đã có toàn bộ ghim trong RAM: sắp xếp tức thì tại client (< 2ms),
      // cập nhật URL chia sẻ sạch mà không tải lại toàn trang và 0 lượt đọc DB.
      if (
        canUseMap &&
        activeViewRef.current === "split" &&
        splitMapReadyRef.current &&
        typeof window !== "undefined"
      ) {
        window.history.replaceState(window.history.state, "", href);
        return;
      }

      startSortTransition(() => {
        router.push(href, { scroll: false });
      });
    },
    [buildSortHref, canUseMap, router],
  );

  const prefetchedKeyRef = useRef<string>("");
  const prefetchSortOptions = useCallback(() => {
    if (canUseMap && activeViewRef.current === "split" && splitMapReadyRef.current) {
      return;
    }
    const q = (urlParams.get("query") || "").trim();
    if (/^(?:HR[- ]?|#)\d{1,12}$/i.test(q) || /^HR-[A-Za-z0-9_-]{1,128}$/i.test(q)) {
      return;
    }
    const cacheKey = `${pathname}?${initialQueryString}`;
    if (prefetchedKeyRef.current === cacheKey) return;
    prefetchedKeyRef.current = cacheKey;

    for (const candidate of ["newest", "available", "price-asc", "price-desc"]) {
      if (candidate === activeSortRef.current) continue;
      router.prefetch(buildSortHref(candidate));
    }
  }, [buildSortHref, canUseMap, initialQueryString, pathname, router, urlParams]);

  const value = useMemo<SearchDraftContextValue>(
    () => ({
      draft,
      setQuery,
      setDistricts,
      setCategories,
      setRoomTypes,
      setAvailability,
      setPriceMinInput,
      setPriceMaxInput,
      hasPendingChanges,
      isPriceDirty,
      isPending,
      applyAll,
      resetFilters,
      activeSort,
      activeView,
      setActiveView,
      splitMapReady,
      setSplitMapReady,
      isSortPending,
      applySort,
      buildSortHref,
      prefetchSortOptions,
    }),
    [
      draft,
      setQuery,
      setDistricts,
      setCategories,
      setRoomTypes,
      setAvailability,
      setPriceMinInput,
      setPriceMaxInput,
      hasPendingChanges,
      isPriceDirty,
      isPending,
      applyAll,
      resetFilters,
      activeSort,
      activeView,
      splitMapReady,
      isSortPending,
      applySort,
      buildSortHref,
      prefetchSortOptions,
    ],
  );

  return (
    <SearchDraftContext.Provider value={value}>
      {children}
    </SearchDraftContext.Provider>
  );
}
