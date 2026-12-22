"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { APARTMENT_CATEGORIES, HANOI_DISTRICTS, ROOM_TYPES } from "@/lib/constants";
import {
  AVAILABILITY_FILTER_OPTIONS,
  type AvailabilityFilterValue,
  normalizeAvailabilityFilter,
} from "@/lib/apartment-availability";
import type { ApartmentCategory } from "@/lib/types";
import {
  buildSearchHref,
  districtFromPathname,
  parseDistrictParam,
} from "@/lib/districts";
import {
  parsePriceInput,
  parsePriceRange,
  serializePriceRange,
  PRICE_FILTER_MIN,
} from "@/lib/price-range";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import FloatingPriceInput from "@/components/floating-price-input";
import { cn } from "@/lib/utils";
import { Loader2, RotateCcw, Search } from "lucide-react";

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
}: {
  className?: string;
  onApplied?: () => void;
  hideQuery?: boolean;
  hideTopQuery?: boolean;
  hideDistricts?: boolean;
  autoApply?: boolean;
  categoryCounts?: Partial<Record<ApartmentCategory, number>>;
  basePath?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const [query, setQuery] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [districts, setDistricts] = useState<string[]>([]);
  const [roomTypes, setRoomTypes] = useState<string[]>([]);
  const [availability, setAvailability] = useState<AvailabilityFilterValue>("any");
  const [priceMinInput, setPriceMinInput] = useState("");
  const [priceMaxInput, setPriceMaxInput] = useState("");

  useEffect(() => {
    const urlPriceRange = parsePriceRange(searchParams.get("price") || "");
    const isDefaultMin = urlPriceRange.min === PRICE_FILTER_MIN;
    const isDefaultMax = urlPriceRange.max === null;

    setQuery(searchParams.get("query") || "");
    setCategories(searchParams.get("category")?.split(",").filter(Boolean) || []);
    const fromQuery = parseDistrictParam(searchParams.getAll("district"));
    const fromPath = districtFromPathname(pathname);
    setDistricts(
      fromQuery.length > 0 ? fromQuery : fromPath ? [fromPath] : [],
    );
    setRoomTypes(searchParams.get("roomType")?.split(",").filter(Boolean) || []);
    setAvailability(normalizeAvailabilityFilter(searchParams.get("available")));
    setPriceMinInput(isDefaultMin ? "" : String(urlPriceRange.min));
    setPriceMaxInput(isDefaultMax ? "" : String(urlPriceRange.max));
  }, [pathname, searchParams]);

  const navigateWith = (next: FilterSnapshot) => {
    const currentSort = searchParams.get("sort");
    const rawView = searchParams.get("view");
    const currentView =
      rawView === "split" || rawView === "map" ? rawView : undefined;
    const rawMin = parsePriceInput(next.priceMinInput) ?? PRICE_FILTER_MIN;
    const rawMax = parsePriceInput(next.priceMaxInput);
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
      const searchHref = buildSearchHref(input);
      if (basePath === "/tim-kiem") return searchHref;
      const qs = searchHref.split("?")[1] || "";
      const params = new URLSearchParams(qs);
      params.delete("view");
      const nextQs = params.toString();
      return nextQs ? `${basePath}?${nextQs}` : basePath;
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
          view: basePath === "/tim-kiem" ? currentView : undefined,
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

  const applyFilters = () => navigateWith(currentSnapshot());

  const resetFilters = () => {
    const currentSort = searchParams.get("sort");
    const rawView = searchParams.get("view");
    const currentView =
      rawView === "split" || rawView === "map" ? rawView : undefined;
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

    if (!hideQuery && !hideTopQuery) setQuery("");
    setCategories([]);
    if (!hideDistricts) setDistricts([]);
    setRoomTypes([]);
    setAvailability("any");
    setPriceMinInput("");
    setPriceMaxInput("");
    const searchHref = buildSearchHref({
      query: keptQuery || undefined,
      districts: keptDistricts,
      sort: currentSort || undefined,
      view: basePath === "/tim-kiem" ? currentView : undefined,
    });
    const nextHref =
      basePath === "/tim-kiem"
        ? searchHref
        : (() => {
            const qs = searchHref.split("?")[1] || "";
            const params = new URLSearchParams(qs);
            params.delete("view");
            const nextQs = params.toString();
            return nextQs ? `${basePath}?${nextQs}` : basePath;
          })();
    startTransition(() => {
      router.push(nextHref, { scroll: false });
      onApplied?.();
    });
  };

  const hasSidebarActiveFilters =
    categories.length > 0 ||
    (!hideDistricts && districts.length > 0) ||
    roomTypes.length > 0 ||
    availability !== "any" ||
    priceMinInput.trim() !== "" ||
    priceMaxInput.trim() !== "";

  const urlPriceStr = searchParams.get("price") || "";
  const urlPriceParsed = parsePriceRange(urlPriceStr);
  const urlMinStr =
    urlPriceParsed.min === PRICE_FILTER_MIN ? "" : String(urlPriceParsed.min);
  const urlMaxStr =
    urlPriceParsed.max === null ? "" : String(urlPriceParsed.max);
  const isPriceDirty =
    priceMinInput.trim() !== urlMinStr || priceMaxInput.trim() !== urlMaxStr;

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
          Ngày trống
        </p>
        <div
          role="radiogroup"
          aria-label="Lọc theo ngày trống"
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
                <span>{opt.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      <hr className="border-stone-200/70" />

      {/* Hạng mục */}
      <div className="space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
          Hạng mục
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
                <span>{item.label}</span>
                {typeof count === "number" && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[10px] font-bold tabular-nums",
                      checked
                        ? "bg-white/20 text-white"
                        : "bg-stone-100 text-stone-600",
                    )}
                  >
                    {count.toLocaleString("vi-VN")}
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
                Khu vực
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
                  Xóa chọn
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
                      {district}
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
                      <span className="truncate">{district}</span>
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
          Loại phòng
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
                  {roomType.label}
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
                  <span className="truncate">{roomType.label}</span>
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
          Ngân sách (tr/tháng)
        </p>
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2.5">
          <FloatingPriceInput
            id={hideQuery ? "search-price-min-mobile" : "search-price-min"}
            label="Tối thiểu"
            value={priceMinInput}
            onChange={setPriceMinInput}
          />
          <span className="mb-1.5 text-sm text-stone-300">–</span>
          <FloatingPriceInput
            id={hideQuery ? "search-price-max-mobile" : "search-price-max"}
            label="Tối đa"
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
        <RotateCcw className="h-3.5 w-3.5" /> Đặt lại
      </button>
      <Button
        type="submit"
        disabled={isPending}
        className={cn(
          "rounded-2xl bg-[#1B3A2F] text-sm font-bold uppercase tracking-[0.14em] text-white shadow-[0_8px_20px_rgba(27,58,47,0.22)] transition-all hover:bg-[#142c24]",
          hideQuery ? "h-12 w-full" : "h-12 w-full order-1",
        )}
      >
        {isPending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <>
            <Search className="mr-2 h-4 w-4" /> Áp dụng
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
        <div className="mb-3.5 flex shrink-0 items-center justify-between border-b border-stone-200/80 pb-3">
          <div className="flex items-center gap-2">
            <h2 className="font-body text-base font-bold tracking-tight text-stone-900">
              Bộ lọc
            </h2>
            {isPending && (
              <Loader2
                aria-label="Đang lọc"
                className="h-3.5 w-3.5 animate-spin text-[#1B3A2F]"
              />
            )}
          </div>
          {hasSidebarActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-stone-600 underline underline-offset-4 transition-colors hover:text-stone-950"
            >
              Đặt lại
            </button>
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
            "shrink-0 border-t border-stone-100 bg-white pt-3",
            hideQuery
              ? "pb-[max(0.75rem,var(--safe-bottom))]"
              : "pb-1",
          )}
        >
          {actionButtons}
        </div>
      )}
    </form>
  );
}
