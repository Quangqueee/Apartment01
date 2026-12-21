"use client";

import { useState, useTransition, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  APARTMENT_CATEGORIES,
  HANOI_DISTRICTS,
  ROOM_TYPES,
  SHORT_TERM_PUBLIC_ACCESS,
} from "@/lib/constants";
import { buildSearchHref } from "@/lib/districts";
import {
  MapPin,
  Banknote,
  LayoutGrid,
  Loader2,
  Search,
  ChevronDown,
  Check,
  Building2,
  Building,
  Home,
  BriefcaseBusiness,
  RotateCcw,
} from "lucide-react";
import {
  parsePriceInput,
  parsePriceRange,
  serializePriceRange,
  PRICE_FILTER_MIN,
} from "@/lib/price-range";
import { cn, formatVndRound } from "@/lib/utils";
import type { ApartmentCategory } from "@/lib/types";

type FilterState = {
  query: string;
  category: ApartmentCategory;
  district: string[];
  roomType: string[];
  available: boolean;
  tags: string[];
  priceMinInput: string;
  priceMaxInput: string;
};

const DEFAULT_FILTERS: FilterState = {
  query: "",
  category: "serviced_apartment",
  district: [],
  roomType: [],
  available: false,
  tags: [],
  priceMinInput: "",
  priceMaxInput: "",
};

const CATEGORY_TABS: {
  value: ApartmentCategory;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { value: "serviced_apartment", label: "CHDV", icon: Building2 },
  { value: "condo", label: "Chung cư", icon: Building },
  { value: "whole_house", label: "Nhà nguyên căn", icon: Home },
  { value: "office", label: "Sàn văn phòng", icon: BriefcaseBusiness },
];

const VND_PRICE_PRESETS = [
  { label: "Dưới 6.000.000đ", value: "0-6" },
  { label: "6.000.000 – 8.000.000đ", value: "6-8" },
  { label: "8.000.000 – 12.000.000đ", value: "8-12" },
  { label: "12.000.000 – 18.000.000đ", value: "12-18" },
  { label: "Trên 18.000.000đ", value: "18-" },
] as const;

function FilterControlsInner({ totalListings }: { totalListings?: number }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const [rentalMode, setRentalMode] = useState<"long" | "short">("long");
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);

  useEffect(() => {
    const urlPriceRange = parsePriceRange(searchParams.get("price") || "");
    const isDefaultMin = urlPriceRange.min === PRICE_FILTER_MIN;
    const isDefaultMax = urlPriceRange.max === null;
    const urlCat = searchParams.get("category") || "";
    const validCat = APARTMENT_CATEGORIES.find((c) => c.value === urlCat)?.value;
    const rawAvailable = searchParams.get("available");

    setFilters({
      query: searchParams.get("query") || "",
      category: validCat || "serviced_apartment",
      district: searchParams.get("district")?.split(",").filter(Boolean) || [],
      roomType: searchParams.get("roomType")?.split(",").filter(Boolean) || [],
      available:
        rawAvailable === "1" ||
        rawAvailable === "true" ||
        rawAvailable === "now",
      tags:
        searchParams
          .get("tags")
          ?.split(",")
          .map((item) => item.trim())
          .filter(Boolean) || [],
      priceMinInput: isDefaultMin ? "" : String(urlPriceRange.min),
      priceMaxInput: isDefaultMax ? "" : String(urlPriceRange.max),
    });
    if (validCat) setCategoryTouched(true);
  }, [searchParams]);

  const handleApply = () => {
    if (rentalMode === "short") {
      const params = new URLSearchParams();
      if (filters.district[0]) params.set("district", filters.district[0]);
      if (filters.roomType[0]) params.set("roomType", filters.roomType[0]);
      const qs = params.toString();
      startTransition(() => {
        router.push(qs ? `/can-ho-ngan-han?${qs}` : "/can-ho-ngan-han");
      });
      return;
    }

    const rawMin = parsePriceInput(filters.priceMinInput) ?? PRICE_FILTER_MIN;
    const rawMax = parsePriceInput(filters.priceMaxInput);
    const normalizedMin = rawMax !== null ? Math.min(rawMin, rawMax) : rawMin;
    const normalizedMax = rawMax !== null ? Math.max(rawMin, rawMax) : null;
    const hasPriceFilter =
      normalizedMin > PRICE_FILTER_MIN || normalizedMax !== null;

    const currentSort = searchParams.get("sort");

    startTransition(() => {
      router.push(
        buildSearchHref({
          query: filters.query.trim(),
          category: categoryTouched ? filters.category : undefined,
          districts: filters.district,
          price: hasPriceFilter
            ? serializePriceRange({
                min: normalizedMin,
                max: normalizedMax,
              })
            : undefined,
          roomType: filters.roomType.join(","),
          available: filters.available || undefined,
          tags: filters.tags.length > 0 ? filters.tags.join(",") : undefined,
          sort: currentSort || undefined,
        }),
      );
    });
  };

  const handleSelectPricePreset = (presetValue: string) => {
    const [minStr, maxStr] = presetValue.split("-");
    setFilters((prev) => ({
      ...prev,
      priceMinInput: minStr && minStr !== "0" ? minStr : "",
      priceMaxInput: maxStr || "",
    }));
  };

  const handleReset = () => {
    setFilters(DEFAULT_FILTERS);
    setCategoryTouched(false);
    setRentalMode("long");
  };

  const hasActiveFilters =
    filters.query !== "" ||
    categoryTouched ||
    filters.district.length > 0 ||
    filters.roomType.length > 0 ||
    filters.available ||
    filters.tags.length > 0 ||
    filters.priceMinInput.trim() !== "" ||
    filters.priceMaxInput.trim() !== "";

  const categorySummary = categoryTouched
    ? APARTMENT_CATEGORIES.find((c) => c.value === filters.category)
        ?.shortLabel || "CHDV"
    : "Mọi hạng mục";

  const districtSummary =
    filters.district.length === 0
      ? "Tất cả quận"
      : filters.district.length <= 2
        ? filters.district.join(", ")
        : `${filters.district.length} quận đã chọn`;

  const roomTypeSummary =
    filters.roomType.length === 0
      ? "Mọi loại"
      : filters.roomType.length === 1
        ? ROOM_TYPES.find((r) => r.value === filters.roomType[0])?.label ||
          filters.roomType[0]
        : `${filters.roomType.length} loại phòng`;

  const priceSummary = (() => {
    const min = parsePriceInput(filters.priceMinInput);
    const max = parsePriceInput(filters.priceMaxInput);
    if (min === null && max === null) return "Mọi mức giá";
    if (min !== null && max !== null) {
      return `${formatVndRound(min)} – ${formatVndRound(max)}`;
    }
    if (min !== null) return `Từ ${formatVndRound(min)}`;
    return `Đến ${formatVndRound(max!)}`;
  })();

  return (
    <div className="w-full max-w-5xl select-none">
      {/* Hàng tab loại hình gắn trên mép trên hộp tìm kiếm (Desktop) */}
      <div className="hidden lg:flex items-end gap-1">
        {CATEGORY_TABS.map((tab) => {
          const Icon = tab.icon;
          const active =
            rentalMode === "long" &&
            categoryTouched &&
            filters.category === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => {
                setRentalMode("long");
                setCategoryTouched(true);
                setFilters((prev) => ({ ...prev, category: tab.value }));
              }}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-t-xl px-4 py-2.5 text-sm font-semibold transition-all whitespace-nowrap",
                active
                  ? "bg-white text-[#1E332A] shadow-xs"
                  : "bg-[#182922]/70 text-white/90 backdrop-blur-md hover:bg-[#1E332A]/90 hover:text-white",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Hộp tìm kiếm trắng liền khối */}
      <div
        className={cn(
          "rounded-2xl bg-white p-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.32)] sm:p-4 md:p-5",
          categoryTouched &&
            filters.category === "serviced_apartment" &&
            "lg:rounded-tl-none",
        )}
      >
        {/* Thanh phụ: Dài hạn / Ngắn hạn + Số căn thực tế góc phải */}
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-stone-100 pb-3 sm:mb-4 sm:pb-3.5">
          <div className="inline-flex items-center rounded-full bg-stone-100 p-0.5 sm:p-1">
            <button
              type="button"
              onClick={() => setRentalMode("long")}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-semibold transition-all sm:px-3.5",
                rentalMode === "long"
                  ? "bg-[#2D4A3E] text-white shadow-2xs"
                  : "text-stone-600 hover:text-[#1E332A]",
              )}
            >
              Dài hạn
            </button>
            {SHORT_TERM_PUBLIC_ACCESS && (
              <button
                type="button"
                onClick={() => setRentalMode("short")}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-semibold transition-all sm:px-3.5",
                  rentalMode === "short"
                    ? "bg-[#2D4A3E] text-white shadow-2xs"
                    : "text-stone-600 hover:text-[#1E332A]",
                )}
              >
                Ngắn hạn
              </button>
            )}
          </div>

          <div className="flex min-w-0 items-center gap-2.5">
            {typeof totalListings === "number" && totalListings > 0 && (
              <p className="truncate text-[11px] font-medium text-stone-500 sm:text-xs">
                <span className="hidden sm:inline">Hiện có </span>
                <strong className="font-semibold text-[#1E332A] tabular-nums">
                  {totalListings.toLocaleString("vi-VN")}
                </strong>{" "}
                <span className="sm:hidden">căn tại Hà Nội</span>
                <span className="hidden sm:inline">
                  bất động sản cho thuê tại Hà Nội.
                </span>
              </p>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-stone-400 transition-colors hover:text-rose-600"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">Đặt lại</span>
              </button>
            )}
          </div>
        </div>

        {/* 4 ô lọc chính + nút Tìm nhà */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.05fr)_auto] lg:items-center lg:gap-0">
          {/* 1. Từ khóa / Địa chỉ / Mã HR */}
          <div className="col-span-2 rounded-xl border border-stone-200/90 bg-stone-50/70 px-3 py-2.5 transition-colors focus-within:border-[#CDA533] focus-within:bg-white lg:col-span-1 lg:rounded-none lg:border-0 lg:bg-transparent lg:py-1 lg:pl-1 lg:pr-4">
            <label
              htmlFor="hero-search-query"
              className="hidden text-[10px] font-bold uppercase tracking-wider text-stone-400 lg:block"
            >
              Từ khóa / Địa chỉ
            </label>
            <div className="flex items-center gap-2 lg:mt-1">
              <Search className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
              <input
                id="hero-search-query"
                type="search"
                enterKeyHint="search"
                placeholder="Tìm phố, tòa nhà, mã HR-..."
                value={filters.query}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, query: e.target.value }))
                }
                onKeyDown={(e) => e.key === "Enter" && handleApply()}
                className="w-full bg-transparent text-sm font-semibold text-stone-900 placeholder:font-normal placeholder:text-stone-400 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
              />
            </div>
          </div>

          {/* 1b. Hạng mục BĐS (chỉ hiện trên mobile/tablet) */}
          <div className="col-span-1 lg:hidden">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors",
                    categoryTouched
                      ? "border-[#CDA533]/60 bg-[#FAF7EE]"
                      : "border-stone-200/90 bg-stone-50/50 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Hạng mục
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-1.5 text-xs font-semibold text-stone-900 sm:text-sm">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-[#2D4A3E]" />
                      <span className="truncate">{categorySummary}</span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                className="z-[150] w-56 rounded-2xl border-stone-200 bg-white p-2 shadow-2xl"
                align="start"
              >
                <div className="grid grid-cols-1 gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRentalMode("long");
                      setCategoryTouched(false);
                      setFilters((prev) => ({
                        ...prev,
                        category: "serviced_apartment",
                      }));
                    }}
                    className={cn(
                      "flex items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors",
                      !categoryTouched
                        ? "bg-[#F3F6F4] font-semibold text-[#2D4A3E]"
                        : "text-stone-700 hover:bg-stone-50",
                    )}
                  >
                    <span>Tất cả hạng mục</span>
                    {!categoryTouched && (
                      <Check className="h-3.5 w-3.5 text-[#2D4A3E]" />
                    )}
                  </button>
                  {CATEGORY_TABS.map((tab) => {
                    const Icon = tab.icon;
                    const active =
                      categoryTouched && filters.category === tab.value;
                    return (
                      <button
                        key={tab.value}
                        type="button"
                        onClick={() => {
                          setRentalMode("long");
                          setCategoryTouched(true);
                          setFilters((prev) => ({
                            ...prev,
                            category: tab.value,
                          }));
                        }}
                        className={cn(
                          "flex items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors",
                          active
                            ? "bg-[#F3F6F4] font-semibold text-[#2D4A3E]"
                            : "text-stone-700 hover:bg-stone-50",
                        )}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Icon className="h-3.5 w-3.5 text-stone-400" />
                          <span>{tab.label}</span>
                        </span>
                        {active && (
                          <Check className="h-3.5 w-3.5 text-[#2D4A3E]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* 2. Khu vực (Quận) */}
          <div className="col-span-1 lg:border-l lg:border-stone-200/80 lg:px-4">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-1 lg:py-1 lg:hover:bg-[#F7F8F5]",
                    filters.district.length > 0
                      ? "border-[#CDA533]/60 bg-[#FAF7EE]"
                      : "border-stone-200/90 bg-stone-50/50 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Khu vực
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-1.5 text-xs font-semibold text-stone-900 sm:text-sm lg:mt-1 lg:gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#2D4A3E] lg:h-4 lg:w-4" />
                      <span className="truncate">{districtSummary}</span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-400 lg:h-4 lg:w-4" />
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                className="z-[150] max-h-[290px] w-64 overflow-y-auto rounded-2xl border-stone-200 bg-white p-2 shadow-2xl"
                align="start"
              >
                <div className="grid grid-cols-1 gap-0.5">
                  {HANOI_DISTRICTS.map((district) => {
                    const checked = filters.district.includes(district);
                    return (
                      <button
                        key={district}
                        type="button"
                        onClick={() =>
                          setFilters((prev) => ({
                            ...prev,
                            district: checked
                              ? prev.district.filter((d) => d !== district)
                              : [...prev.district, district],
                          }))
                        }
                        className={cn(
                          "flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors",
                          checked
                            ? "bg-[#F3F6F4] font-semibold text-[#2D4A3E]"
                            : "text-stone-700 hover:bg-stone-50",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                            checked
                              ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                              : "border-stone-300 bg-white",
                          )}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <span>{district}</span>
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* 3. Loại phòng */}
          <div className="col-span-1 lg:border-l lg:border-stone-200/80 lg:px-4">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-1 lg:py-1 lg:hover:bg-[#F7F8F5]",
                    filters.roomType.length > 0
                      ? "border-[#CDA533]/60 bg-[#FAF7EE]"
                      : "border-stone-200/90 bg-stone-50/50 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Loại phòng
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-1.5 text-xs font-semibold text-stone-900 sm:text-sm lg:mt-1 lg:gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-[#2D4A3E] lg:h-4 lg:w-4" />
                      <span className="truncate">{roomTypeSummary}</span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-400 lg:h-4 lg:w-4" />
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                className="z-[150] max-h-[290px] w-56 overflow-y-auto rounded-2xl border-stone-200 bg-white p-2 shadow-2xl"
                align="start"
              >
                <div className="grid grid-cols-1 gap-0.5">
                  {ROOM_TYPES.map((item) => {
                    const checked = filters.roomType.includes(item.value);
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() =>
                          setFilters((prev) => ({
                            ...prev,
                            roomType: checked
                              ? prev.roomType.filter((r) => r !== item.value)
                              : [...prev.roomType, item.value],
                          }))
                        }
                        className={cn(
                          "flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium transition-colors",
                          checked
                            ? "bg-[#F3F6F4] font-semibold text-[#2D4A3E]"
                            : "text-stone-700 hover:bg-stone-50",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                            checked
                              ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                              : "border-stone-300 bg-white",
                          )}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* 4. Giá / tháng (VND tròn) */}
          <div className="col-span-1 lg:border-l lg:border-stone-200/80 lg:px-4">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-1 lg:py-1 lg:hover:bg-[#F7F8F5]",
                    filters.priceMinInput.trim() || filters.priceMaxInput.trim()
                      ? "border-[#CDA533]/60 bg-[#FAF7EE]"
                      : "border-stone-200/90 bg-stone-50/50 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Giá / tháng
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-1.5 text-xs font-semibold text-stone-900 sm:text-sm lg:mt-1 lg:gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Banknote className="h-3.5 w-3.5 shrink-0 text-[#2D4A3E] lg:h-4 lg:w-4" />
                      <span className="truncate tabular-nums">
                        {priceSummary}
                      </span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-400 lg:h-4 lg:w-4" />
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                className="z-[150] w-80 space-y-3 rounded-2xl border-stone-200 bg-white p-3.5 shadow-2xl"
                align="end"
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                  Khoảng giá phổ biến (VND / tháng)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {VND_PRICE_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => handleSelectPricePreset(preset.value)}
                      className="rounded-full border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold tabular-nums text-stone-700 transition-colors hover:border-[#CDA533] hover:bg-[#FAF7EE] hover:text-[#2D4A3E]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-stone-100 pt-3">
                  <div>
                    <label className="text-[11px] font-semibold text-stone-500">
                      Tối thiểu (triệu đ)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={0.5}
                      min={0}
                      placeholder="VD: 6"
                      value={filters.priceMinInput}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          priceMinInput: e.target.value,
                        }))
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-stone-200 px-2.5 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#CDA533]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-stone-500">
                      Tối đa (triệu đ)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={0.5}
                      min={0}
                      placeholder="VD: 12"
                      value={filters.priceMaxInput}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          priceMaxInput: e.target.value,
                        }))
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-stone-200 px-2.5 text-sm font-semibold tabular-nums text-stone-900 outline-none focus:border-[#CDA533]"
                    />
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* 5. Nút Tìm nhà */}
          <div className="col-span-2 pt-0.5 lg:col-span-1 lg:pl-3 lg:pt-0">
            <button
              type="button"
              onClick={handleApply}
              disabled={isPending}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] px-6 text-sm font-bold text-white shadow-sm transition-all hover:bg-[#233B31] active:scale-[0.98] disabled:opacity-70 lg:h-[52px] lg:w-auto lg:min-w-[138px]"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <Search className="h-4 w-4 text-[#CDA533]" />
                  <span>Tìm nhà</span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}

export default function FilterControls({
  totalListings,
}: {
  totalListings?: number;
} = {}) {
  return (
    <Suspense
      fallback={
        <div className="h-36 w-full max-w-5xl rounded-2xl bg-white/95 shadow-xl" />
      }
    >
      <FilterControlsInner totalListings={totalListings} />
    </Suspense>
  );
}
