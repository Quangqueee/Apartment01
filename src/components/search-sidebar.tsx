"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  USD_EXCHANGE_RATE,
  localizeCategoryLabel,
  localizeDistrictName,
  localizeRoomTypeLabel,
} from "@/lib/i18n";
import { canAccessInternalMap } from "@/lib/rbac";
import { APARTMENT_CATEGORIES, HANOI_DISTRICTS, ROOM_TYPES } from "@/lib/constants";
import {
  AVAILABILITY_FILTER_OPTIONS,
  getAvailabilityFilterLabel,
  type AvailabilityFilterValue,
  normalizeAvailabilityFilter,
} from "@/lib/apartment-availability";
import type { ApartmentCategory } from "@/lib/types";
import {
  buildSearchHref,
  districtFromPathname,
  parseDistrictParam,
} from "@/lib/districts";
import { localizeHref } from "@/lib/i18n-routes";
import {
  parsePriceInput,
  parsePriceRange,
  serializePriceRange,
  PRICE_FILTER_MIN,
} from "@/lib/price-range";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import FloatingPriceInput from "@/components/floating-price-input";
import { useSearchSidebarHide } from "@/components/search-sidebar-context";
import { useSearchDraft } from "@/components/search-draft-context";
import { cn } from "@/lib/utils";
import { Loader2, RotateCcw, Search, SlidersHorizontal } from "lucide-react";

const toggleValue = (list: string[], value: string) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

const ROUND_CHECK_CLASS =
  "h-4 w-4 shrink-0 cursor-pointer appearance-none rounded-full border border-stone-300 bg-white transition-colors checked:border-[#1B3A2F] checked:bg-[#1B3A2F] checked:shadow-[inset_0_0_0_3px_white] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B3A2F]/30";

const chipClass = (active: boolean) =>
  cn(
    "inline-flex h-9 max-w-full items-center rounded-full border px-3 text-sm font-semibold transition-colors",
    active
      ? "border-[#1B3A2F] bg-[#1B3A2F] text-white"
      : "border-stone-200 bg-white text-stone-700 active:bg-stone-50",
  );

type FilterSnapshot = {
  query: string;
  categories: string[];
  districts: string[];
  roomTypes: string[];
  availability: AvailabilityFilterValue;
  priceMinInput: string;
  priceMaxInput: string;
};

export default function SearchSidebar({
  className,
  onApplied,
  hideQuery = false,
  hideTopQuery = false,
  hideDistricts = false,
  autoApply = false,
  categoryCounts,
  basePath = "/tim-kiem",
  onHideSidebar,
}: {
  className?: string;
  onApplied?: () => void;
  hideQuery?: boolean;
  hideTopQuery?: boolean;
  hideDistricts?: boolean;
  autoApply?: boolean;
  categoryCounts?: Partial<Record<ApartmentCategory, number>>;
  basePath?: string;
  onHideSidebar?: () => void;
}) {
  const contextHideSidebar = useSearchSidebarHide();
  const handleHideSidebar = onHideSidebar ?? contextHideSidebar;
  const rawSharedDraft = useSearchDraft();
  const isSearchBase = basePath === "/tim-kiem" || basePath === "/en/search";
  const sharedDraft = isSearchBase ? rawSharedDraft : null;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { userData } = useAuth();
  const { locale, currency } = useLocaleCurrency();
  const effectiveBasePath = localizeHref(basePath, locale);
  const isEn = locale === "en";
  const isUsd = currency === "USD";
  const canUseMap = canAccessInternalMap(userData);
  const [localPending, startTransition] = useTransition();
  const prevCurrencyRef = useRef(currency);

  const millionsToDisplayInput = (millions: number | null | undefined, useUsd: boolean) => {
    if (millions === null || millions === undefined || !Number.isFinite(millions) || millions <= 0) {
      return "";
    }
    if (useUsd) return String(Math.round((millions * 1_000_000) / USD_EXCHANGE_RATE));
    return String(millions);
  };

  const displayInputToMillions = (raw: string, useUsd: boolean): number | null => {
    const parsed = parsePriceInput(raw);
    if (parsed === null) return null;
    if (useUsd) return Number(((parsed * USD_EXCHANGE_RATE) / 1_000_000).toFixed(2));
    return parsed;
  };

  const [localQuery, setLocalQuery] = useState("");
  const [localCategories, setLocalCategories] = useState<string[]>([]);
  const [localDistricts, setLocalDistricts] = useState<string[]>([]);
  const [localRoomTypes, setLocalRoomTypes] = useState<string[]>([]);
  const [localAvailability, setLocalAvailability] = useState<AvailabilityFilterValue>("any");
  const [localPriceMinInput, setLocalPriceMinInput] = useState("");
  const [localPriceMaxInput, setLocalPriceMaxInput] = useState("");

  useEffect(() => {
    if (sharedDraft) return;
    const urlPriceRange = parsePriceRange(searchParams.get("price") || "");
    const isDefaultMin = urlPriceRange.min === PRICE_FILTER_MIN;
    const isDefaultMax = urlPriceRange.max === null;

    setLocalQuery(searchParams.get("query") || "");
    setLocalCategories(searchParams.get("category")?.split(",").filter(Boolean) || []);
    const fromQuery = parseDistrictParam(searchParams.getAll("district"));
    const fromPath = districtFromPathname(pathname);
    setLocalDistricts(
      fromQuery.length > 0 ? fromQuery : fromPath ? [fromPath] : [],
    );
    setLocalRoomTypes(searchParams.get("roomType")?.split(",").filter(Boolean) || []);
    setLocalAvailability(normalizeAvailabilityFilter(searchParams.get("available")));
    setLocalPriceMinInput(isDefaultMin ? "" : millionsToDisplayInput(urlPriceRange.min, isUsd));
    setLocalPriceMaxInput(isDefaultMax ? "" : millionsToDisplayInput(urlPriceRange.max, isUsd));
    prevCurrencyRef.current = currency;
  }, [sharedDraft, pathname, searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (sharedDraft) return;
    const prevCurrency = prevCurrencyRef.current;
    if (prevCurrency === currency) return;
    const prevUsd = prevCurrency === "USD";
    const nextUsd = currency === "USD";
    setLocalPriceMinInput((cur) =>
      cur.trim() ? millionsToDisplayInput(displayInputToMillions(cur, prevUsd), nextUsd) : "",
    );
    setLocalPriceMaxInput((cur) =>
      cur.trim() ? millionsToDisplayInput(displayInputToMillions(cur, prevUsd), nextUsd) : "",
    );
    prevCurrencyRef.current = currency;
  }, [sharedDraft, currency]);

  const query = sharedDraft ? sharedDraft.draft.query : localQuery;
  const categories = sharedDraft ? sharedDraft.draft.categories : localCategories;
  const districts = sharedDraft ? sharedDraft.draft.districts : localDistricts;
  const roomTypes = sharedDraft ? sharedDraft.draft.roomTypes : localRoomTypes;
  const availability = sharedDraft ? sharedDraft.draft.availability : localAvailability;
  const priceMinInput = sharedDraft ? sharedDraft.draft.priceMinInput : localPriceMinInput;
  const priceMaxInput = sharedDraft ? sharedDraft.draft.priceMaxInput : localPriceMaxInput;
  const isPending = sharedDraft ? sharedDraft.isPending : localPending;

  const setQuery = sharedDraft ? sharedDraft.setQuery : setLocalQuery;
  const setCategories = sharedDraft ? sharedDraft.setCategories : setLocalCategories;
  const setDistricts = sharedDraft ? sharedDraft.setDistricts : setLocalDistricts;
  const setRoomTypes = sharedDraft ? sharedDraft.setRoomTypes : setLocalRoomTypes;
  const setAvailability = sharedDraft ? sharedDraft.setAvailability : setLocalAvailability;
  const setPriceMinInput = sharedDraft ? sharedDraft.setPriceMinInput : setLocalPriceMinInput;
  const setPriceMaxInput = sharedDraft ? sharedDraft.setPriceMaxInput : setLocalPriceMaxInput;

  const navigateWith = (next: FilterSnapshot) => {
    if (sharedDraft) {
      sharedDraft.applyAll(
        {
          query: next.query,
          categories: next.categories,
          districts: next.districts,
          roomTypes: next.roomTypes,
          availability: next.availability,
          priceMinInput: next.priceMinInput,
          priceMaxInput: next.priceMaxInput,
        },
        { onDone: onApplied },
      );
      return;
    }
    const currentSort = searchParams.get("sort");
    const rawView = searchParams.get("view");
    const currentView =
      canUseMap && (rawView === "split" || rawView === "map")
        ? rawView
        : undefined;
    const rawMin = displayInputToMillions(next.priceMinInput, isUsd) ?? PRICE_FILTER_MIN;
    const rawMax = displayInputToMillions(next.priceMaxInput, isUsd);
    const normalizedMin = rawMax !== null ? Math.min(rawMin, rawMax) : rawMin;
    const normalizedMax = rawMax !== null ? Math.max(rawMin, rawMax) : null;
    const hasPriceFilter =
      normalizedMin > PRICE_FILTER_MIN || normalizedMax !== null;

    const currentUrlDistricts = parseDistrictParam(
      searchParams.getAll("district"),
    );
    const fromPath = districtFromPathname(pathname);
    const effectiveDistricts = hideDistricts
      ? currentUrlDistricts.length > 0
        ? currentUrlDistricts
        : fromPath
          ? [fromPath]
          : []
      : next.districts;

    const toTargetHref = (input: Parameters<typeof buildSearchHref>[0]) => {
      const searchHref = buildSearchHref({ ...input, locale });
      if (isSearchBase) return searchHref;
      const qs = searchHref.split("?")[1] || "";
      const params = new URLSearchParams(qs);
      params.delete("view");
      const nextQs = params.toString();
      return nextQs ? `${effectiveBasePath}?${nextQs}` : effectiveBasePath;
    };

    startTransition(() => {
      router.push(
        toTargetHref({
          query:
            hideQuery || hideTopQuery
              ? (searchParams.get("query") || "").trim()
              : next.query.trim(),
          category: next.categories.join(","),
          districts: effectiveDistricts,
          price: hasPriceFilter
            ? serializePriceRange({
                min: normalizedMin,
                max: normalizedMax,
              })
            : undefined,
          roomType: next.roomTypes.join(","),
          available:
            next.availability !== "any" ? next.availability : undefined,
          sort: currentSort || undefined,
          view: isSearchBase ? currentView : undefined,
        }),
        { scroll: false },
      );
      onApplied?.();
    });
  };

  const currentSnapshot = (): FilterSnapshot => ({
    query,
    categories,
    districts,
    roomTypes,
    availability,
    priceMinInput,
    priceMaxInput,
  });

  const applyFilters = () => {
    if (sharedDraft) {
      sharedDraft.applyAll(undefined, { onDone: onApplied });
      return;
    }
    navigateWith(currentSnapshot());
  };

  const resetFilters = () => {
    if (sharedDraft) {
      sharedDraft.resetFilters({
        keepQuery: hideQuery || hideTopQuery,
        keepDistricts: hideDistricts,
        onDone: onApplied,
      });
      return;
    }
    const currentSort = searchParams.get("sort");
    const rawView = searchParams.get("view");
    const currentView =
      canUseMap && (rawView === "split" || rawView === "map")
        ? rawView
        : undefined;
    const keptQuery =
      hideQuery || hideTopQuery
        ? (searchParams.get("query") || "").trim()
        : "";
    const currentUrlDistricts = parseDistrictParam(
      searchParams.getAll("district"),
    );
    const fromPath = districtFromPathname(pathname);
    const keptDistricts = hideDistricts
      ? currentUrlDistricts.length > 0
        ? currentUrlDistricts
        : fromPath
          ? [fromPath]
          : []
      : [];

    if (!hideQuery && !hideTopQuery) setLocalQuery("");
    setLocalCategories([]);
    if (!hideDistricts) setLocalDistricts([]);
    setLocalRoomTypes([]);
    setLocalAvailability("any");
    setLocalPriceMinInput("");
    setLocalPriceMaxInput("");
    const searchHref = buildSearchHref({
      query: keptQuery || undefined,
      districts: keptDistricts,
      sort: currentSort || undefined,
      view: isSearchBase ? currentView : undefined,
      locale,
    });
    const nextHref =
      isSearchBase
        ? searchHref
        : (() => {
            const qs = searchHref.split("?")[1] || "";
            const params = new URLSearchParams(qs);
            params.delete("view");
            const nextQs = params.toString();
            return nextQs ? `${effectiveBasePath}?${nextQs}` : effectiveBasePath;
          })();
    startTransition(() => {
      router.push(nextHref, { scroll: false });
      onApplied?.();
    });
  };

  const urlPriceStr = searchParams.get("price") || "";
  const urlPriceParsed = parsePriceRange(urlPriceStr);
  const urlMinStr =
    urlPriceParsed.min === PRICE_FILTER_MIN
      ? ""
      : millionsToDisplayInput(urlPriceParsed.min, isUsd);
  const urlMaxStr =
    urlPriceParsed.max === null
      ? ""
      : millionsToDisplayInput(urlPriceParsed.max, isUsd);
  const localPriceDirty =
    priceMinInput.trim() !== urlMinStr || priceMaxInput.trim() !== urlMaxStr;

  const urlCategoriesSorted = (searchParams.get("category")?.split(",").filter(Boolean) || []).sort().join(",");
  const urlRoomTypesSorted = (searchParams.get("roomType")?.split(",").filter(Boolean) || []).sort().join(",");
  const urlAvailability = normalizeAvailabilityFilter(searchParams.get("available"));
  const urlFromQuery = parseDistrictParam(searchParams.getAll("district"));
  const urlFromPath = districtFromPathname(pathname);
  const urlDistrictsSorted = (
    urlFromQuery.length > 0 ? urlFromQuery : urlFromPath ? [urlFromPath] : []
  ).sort().join(",");
  const localPendingChanges =
    (!hideQuery && !hideTopQuery && query.trim() !== (searchParams.get("query") || "").trim()) ||
    [...categories].sort().join(",") !== urlCategoriesSorted ||
    (!hideDistricts && [...districts].sort().join(",") !== urlDistrictsSorted) ||
    [...roomTypes].sort().join(",") !== urlRoomTypesSorted ||
    availability !== urlAvailability ||
    localPriceDirty;

  const isPriceDirty = sharedDraft ? sharedDraft.isPriceDirty : localPriceDirty;
  const hasPendingChanges = sharedDraft
    ? sharedDraft.hasPendingChanges
    : localPendingChanges;

  const handleCategoryToggle = (value: string) => {
    const next = toggleValue(categories, value);
    setCategories(next);
    if (autoApply) navigateWith({ ...currentSnapshot(), categories: next });
  };

  const handleDistrictToggle = (value: string) => {
    const next = toggleValue(districts, value);
    setDistricts(next);
    if (autoApply) navigateWith({ ...currentSnapshot(), districts: next });
  };

  const handleRoomTypeToggle = (value: string) => {
    const next = toggleValue(roomTypes, value);
    setRoomTypes(next);
    if (autoApply) navigateWith({ ...currentSnapshot(), roomTypes: next });
  };

  const handleAvailabilitySelect = (value: AvailabilityFilterValue) => {
    setAvailability(value);
    if (autoApply) navigateWith({ ...currentSnapshot(), availability: value });
  };

  const filterFields = (
    <>
      {/* Ngày trống kiểu Nestliving AVAILABILITY */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
          {isEn ? "Availability" : "Ngày trống"}
        </p>
        <div
          role="radiogroup"
          aria-label={isEn ? "Filter by availability" : "Lọc theo ngày trống"}
          className="space-y-0.5"
        >
          {AVAILABILITY_FILTER_OPTIONS.map((opt) => {
            const checked = availability === opt.value;
            return (
              <label
                key={opt.value}
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm transition-colors",
                  checked
                    ? "bg-[#1B3A2F]/[0.07] font-semibold text-[#1B3A2F]"
                    : "text-stone-700 hover:bg-stone-200/50",
                )}
              >
                <input
                  type="radio"
                  name={hideQuery ? "availability-mobile" : "availability-desktop"}
                  value={opt.value}
                  checked={checked}
                  onChange={() => handleAvailabilitySelect(opt.value)}
                  className={ROUND_CHECK_CLASS}
                />
                <span>{getAvailabilityFilterLabel(opt.value, locale)}</span>
              </label>
            );
          })}
        </div>
      </div>

      <hr className="border-stone-200/70" />

      {/* Hạng mục */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
          {isEn ? "Property type" : "Hạng mục"}
        </p>
        <div className="flex flex-wrap gap-1.5 overflow-x-hidden">
          {APARTMENT_CATEGORIES.map((item) => {
            const checked = categories.includes(item.value);
            const count = categoryCounts?.[item.value];
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={checked}
                onClick={() => handleCategoryToggle(item.value)}
                className={cn(
                  "inline-flex h-8 max-w-full items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors",
                  checked
                    ? "border-[#1B3A2F] bg-[#1B3A2F] text-white"
                    : "border-stone-200 bg-white text-stone-700 hover:border-stone-300",
                )}
              >
                <span>{localizeCategoryLabel(item.value, item.label, locale)}</span>
                {typeof count === "number" && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[10px] font-bold tabular-nums",
                      checked
                        ? "bg-white/20 text-white"
                        : "bg-stone-100 text-stone-600",
                    )}
                  >
                    {count.toLocaleString(isEn ? "en-US" : "vi-VN")}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Khu vực: chỉ hiện trên Mobile (Desktop chọn quận ở SearchTopBar) */}
      {!hideDistricts && (
        <>
          <hr className="border-stone-200/70" />
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                {isEn ? "District" : "Khu vực"}
              </p>
              {districts.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDistricts([]);
                    if (autoApply) navigateWith({ ...currentSnapshot(), districts: [] });
                  }}
                  className="text-[11px] font-semibold text-[#2D4A3E] underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E]/50"
                >
                  {isEn ? "Clear" : "Xóa chọn"}
                </button>
              )}
            </div>
            {hideQuery ? (
              <div className="flex flex-wrap gap-2 overflow-x-hidden">
                {HANOI_DISTRICTS.map((district) => {
                  const checked = districts.includes(district);
                  return (
                    <button
                      key={district}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => handleDistrictToggle(district)}
                      className={chipClass(checked)}
                    >
                      {localizeDistrictName(district, locale)}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-x-1 gap-y-0.5 overflow-x-hidden">
                {HANOI_DISTRICTS.map((district) => {
                  const checked = districts.includes(district);
                  return (
                    <label
                      key={district}
                      className={cn(
                        "flex cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm transition-colors",
                        checked
                          ? "bg-[#1B3A2F]/[0.07] font-semibold text-[#1B3A2F]"
                          : "text-stone-700 hover:bg-stone-200/50",
                      )}
                    >
                      <input
                        type="checkbox"
                        className={ROUND_CHECK_CLASS}
                        checked={checked}
                        onChange={() => handleDistrictToggle(district)}
                      />
                      <span className="truncate">{localizeDistrictName(district, locale)}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      <hr className="border-stone-200/70" />

      {/* Loại phòng */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
          {isEn ? "Layout" : "Loại phòng"}
        </p>
        {hideQuery ? (
          <div className="flex flex-wrap gap-2 overflow-x-hidden">
            {ROOM_TYPES.map((roomType) => {
              const checked = roomTypes.includes(roomType.value);
              return (
                <button
                  key={roomType.value}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => handleRoomTypeToggle(roomType.value)}
                  className={chipClass(checked)}
                >
                  {localizeRoomTypeLabel(roomType.value, roomType.label, locale)}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-x-1 gap-y-0.5 overflow-x-hidden">
            {ROOM_TYPES.map((roomType) => {
              const checked = roomTypes.includes(roomType.value);
              return (
                <label
                  key={roomType.value}
                  className={cn(
                    "flex cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm transition-colors",
                    checked
                      ? "bg-[#1B3A2F]/[0.07] font-semibold text-[#1B3A2F]"
                      : "text-stone-700 hover:bg-stone-200/50",
                  )}
                >
                  <input
                    type="checkbox"
                    className={ROUND_CHECK_CLASS}
                    checked={checked}
                    onChange={() => handleRoomTypeToggle(roomType.value)}
                  />
                  <span className="truncate">
                    {localizeRoomTypeLabel(roomType.value, roomType.label, locale)}
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      <hr className="border-stone-200/70" />

      {/* Ngân sách */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
          {isUsd
            ? isEn
              ? "Budget (USD/mo)"
              : "Ngân sách (USD/tháng)"
            : isEn
              ? "Budget (M VND/mo)"
              : "Ngân sách (tr/tháng)"}
        </p>
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2.5">
          <FloatingPriceInput
            id={hideQuery ? "search-price-min-mobile" : "search-price-min"}
            label={isEn ? "Min" : "Tối thiểu"}
            value={priceMinInput}
            onChange={setPriceMinInput}
          />
          <span className="mb-1.5 text-sm text-stone-300">–</span>
          <FloatingPriceInput
            id={hideQuery ? "search-price-max-mobile" : "search-price-max"}
            label={isEn ? "Max" : "Tối đa"}
            value={priceMaxInput}
            onChange={setPriceMaxInput}
          />
        </div>
        {autoApply && (
          <button
            type="submit"
            disabled={isPending || !isPriceDirty}
            className={cn(
              "mt-1 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-all",
              isPriceDirty
                ? "bg-[#1B3A2F] text-white shadow-sm hover:bg-[#142c24] active:scale-[0.98]"
                : "border border-stone-200 bg-white text-stone-400 cursor-not-allowed",
            )}
          >
            {isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : isEn ? (
              "Apply budget"
            ) : (
              "Áp dụng mức giá"
            )}
          </button>
        )}
      </div>
    </>
  );

  const actionButtons = (
    <div
      className={cn(
        "gap-2",
        hideQuery ? "grid grid-cols-2" : "flex flex-col",
      )}
    >
      <button
        type="button"
        onClick={resetFilters}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded-2xl border border-stone-200 bg-white font-bold uppercase tracking-widest text-stone-600 shadow-sm transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600",
          hideQuery
            ? "h-12 text-[11px]"
            : "h-10 w-full text-[11px] order-2",
        )}
      >
        <RotateCcw className="h-3.5 w-3.5" /> {isEn ? "Clear filters" : "Xóa lọc"}
      </button>
      <Button
        type="submit"
        disabled={isPending}
        className={cn(
          "rounded-2xl text-sm font-bold uppercase tracking-[0.1em] text-white transition-all",
          hasPendingChanges
            ? "bg-[#1B3A2F] shadow-[0_8px_20px_rgba(27,58,47,0.28)] ring-2 ring-[#CDA533]/60 hover:bg-[#142c24]"
            : "bg-[#1B3A2F]/90 shadow-[0_4px_12px_rgba(27,58,47,0.16)] hover:bg-[#142c24]",
          hideQuery ? "h-12 w-full" : "h-11 w-full order-1",
        )}
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <>
            <Search className="mr-1.5 h-4 w-4" />
            {isEn ? "Apply filters" : "Áp dụng bộ lọc"}
          </>
        )}
      </Button>
    </div>
  );

  return (
    <form
      className={cn(
        "flex min-h-0 flex-col overflow-hidden",
        hideQuery ? "min-h-0 flex-1" : "h-auto",
        className,
      )}
      onSubmit={(event) => {
        event.preventDefault();
        applyFilters();
      }}
    >
      {!hideQuery && (
        <div className="mb-3.5 shrink-0 border-b border-stone-200/80 pb-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <h2 className="truncate font-body text-base font-bold tracking-tight text-stone-900">
                {isEn ? "Filters" : "Bộ lọc"}
              </h2>
              {isPending && (
                <Loader2
                  aria-label={isEn ? "Filtering" : "Đang lọc"}
                  className="h-3.5 w-3.5 shrink-0 animate-spin text-[#1B3A2F]"
                />
              )}
            </div>
            {handleHideSidebar && (
              <button
                type="button"
                onClick={handleHideSidebar}
                className="hidden lg:inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#2D4A3E]/25 bg-[#F3F6F4] px-2.5 py-1 text-xs font-semibold text-[#2D4A3E] transition-colors hover:bg-[#e7efe9]"
              >
                <SlidersHorizontal className="h-3 w-3 shrink-0" />
                <span>{isEn ? "Hide filters" : "Ẩn bộ lọc"}</span>
              </button>
            )}
          </div>
          {hasPendingChanges && !isPending && (
            <div
              role="status"
              aria-live="polite"
              className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-200/90 bg-amber-50/90 px-2.5 py-1.5 text-[11px] font-medium leading-snug text-amber-800"
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
              />
              <span>
                {isEn ? "Unapplied filter changes" : "Có thay đổi chưa áp dụng"}
              </span>
            </div>
          )}
        </div>
      )}

      <div
        className={cn(
          "min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain",
          hideQuery
            ? "min-h-0 flex-1 space-y-4 pb-2"
            : "space-y-4 pb-1",
        )}
      >
        {!hideQuery && !hideTopQuery ? (
          <div className="space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
              Từ khóa
            </label>
            <div className="relative">
              <Input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Địa chỉ hoặc mã nguồn"
                className="h-11 rounded-xl bg-white pr-11 text-base md:text-sm"
              />
              <button
                type="submit"
                disabled={isPending}
                aria-label="Tìm kiếm"
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-stone-500 transition-colors hover:bg-stone-100 hover:text-[#1B3A2F] disabled:opacity-60"
              >
                {isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        ) : null}
        {filterFields}
      </div>

      {!autoApply && (
        <div
          className={cn(
            "shrink-0 border-t border-stone-200/80 pt-3",
            hideQuery
              ? "bg-white pb-[max(0.75rem,var(--safe-bottom))]"
              : "mt-3 bg-[#faf9f6] pb-1",
          )}
        >
          {actionButtons}
        </div>
      )}
    </form>
  );
}
