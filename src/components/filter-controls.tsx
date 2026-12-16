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
  PRICE_RANGES,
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
  parsePriceRange,
  serializePriceRange,
  PRICE_FILTER_MIN,
  PRICE_FILTER_MAX,
} from "@/lib/price-range";
import { cn } from "@/lib/utils";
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

const parsePriceInput = (value: string, fallback: number) => {
  if (value.trim() === "") return fallback;
  const parsed = Number(value.replace(",", "."));
  if (Number.isNaN(parsed)) return fallback;
  return Math.max(PRICE_FILTER_MIN, Math.min(PRICE_FILTER_MAX, parsed));
};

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
    const isDefaultMax =
      urlPriceRange.max === null || urlPriceRange.max === PRICE_FILTER_MAX;
    const urlCat = searchParams.get("category") || "";
    const validCat = APARTMENT_CATEGORIES.find((c) => c.value === urlCat)?.value;
    const rawAvailable = searchParams.get("available");

    setFilters({
      query: searchParams.get("query") || "",
      category: validCat || "serviced_apartment",
      district: searchParams.get("district")?.split(",").filter(Boolean) || [],
      roomType: searchParams.get("roomType")?.split(",").filter(Boolean) || [],
      available: rawAvailable === "1" || rawAvailable === "true",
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

    const minValue = parsePriceInput(filters.priceMinInput, PRICE_FILTER_MIN);
    const maxValue = parsePriceInput(filters.priceMaxInput, PRICE_FILTER_MAX);
    const normalizedMin = Math.min(minValue, maxValue);
    const normalizedMax = Math.max(minValue, maxValue);

    const serializedPrice = serializePriceRange({
      min: normalizedMin,
      max: normalizedMax,
    });

    const isNoPriceInput =
      filters.priceMinInput.trim() === "" &&
      filters.priceMaxInput.trim() === "";
    const isDefaultPrice =
      normalizedMin === PRICE_FILTER_MIN && normalizedMax === PRICE_FILTER_MAX;

    const currentSort = searchParams.get("sort");

    startTransition(() => {
      router.push(
        buildSearchHref({
          query: filters.query.trim(),
          category: filters.category,
          districts: filters.district,
          price:
            isNoPriceInput || isDefaultPrice ? undefined : serializedPrice,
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
    ? APARTMENT_CATEGORIES.find((c) => c.value === filters.category)?.shortLabel ||
      "CHDV"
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
    const min = filters.priceMinInput.trim();
    const max = filters.priceMaxInput.trim();
    if (!min && !max) return "Mọi mức giá";
    if (min && max) return `${min} – ${max}tr`;
    if (min) return `Từ ${min}tr`;
    return `Đến ${max}tr`;
  })();

  return (
    <div className="w-full max-w-5xl select-none">
      {/* Cụm Tab hạng mục gắn trên hộp tìm kiếm kiểu Nestliving (Desktop; trên mobile gộp gọn xuống lưới chọn bên dưới) */}
      <div className="hidden lg:flex items-end gap-1">
        {CATEGORY_TABS.map((tab) => {
          const Icon = tab.icon;
          const active =
            rentalMode === "long" && filters.category === tab.value;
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
                  ? "bg-white text-stone-900 shadow-xs"
                  : "bg-[#161615]/60 text-white/90 backdrop-blur-md hover:bg-[#161615]/80 hover:text-white",
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Hộp tìm kiếm trắng liền khối kiểu Nestliving */}
      <div className="rounded-2xl bg-white p-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.34)] sm:p-4 md:p-5 lg:rounded-tl-none">
        {/* Thanh phụ: Dài hạn / Ngắn hạn + Thống kê số căn */}
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-stone-100 pb-3 sm:mb-4 sm:pb-3.5">
          <div className="inline-flex items-center rounded-full bg-stone-100 p-0.5 sm:p-1">
            <button
              type="button"
              onClick={() => setRentalMode("long")}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-semibold transition-all sm:px-3.5",
                rentalMode === "long"
                  ? "bg-[#1c3326] text-white shadow-2xs"
                  : "text-stone-600 hover:text-stone-900",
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
                    ? "bg-[#1c3326] text-white shadow-2xs"
                    : "text-stone-600 hover:text-stone-900",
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
                <strong className="font-semibold text-stone-800">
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

        {/* Hàng các ô lọc chính: Mobile 2x2 gọn gàng (Hạng mục, Khu vực, Loại phòng, Giá), Desktop 5 cột liền mạch */}
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.95fr)_auto] lg:items-center lg:gap-0">
          {/* 1. Từ khóa / Địa chỉ / Mã HR */}
          <div className="col-span-2 rounded-xl border border-stone-200/90 bg-stone-50/70 px-3 py-2.5 transition-colors focus-within:border-[#cda533] focus-within:bg-white lg:col-span-1 lg:rounded-none lg:border-0 lg:bg-transparent lg:py-1 lg:pl-1 lg:pr-4">
            <label
              htmlFor="hero-search-query"
              className="hidden text-[10px] font-bold uppercase tracking-wider text-stone-400 lg:block"
            >
              Từ khóa / Địa chỉ
            </label>
            <div className="flex items-center gap-2 lg:mt-1">
              <Search className="h-4 w-4 shrink-0 text-stone-400" />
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

          {/* 1b. Hạng mục BĐS (chỉ hiện trong lưới chọn trên mobile/tablet; trên desktop nằm ở tab phía trên) */}
          <div className="col-span-1 lg:hidden">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors",
                    categoryTouched
                      ? "border-[#cda533]/60 bg-[#faf7f0]"
                      : "border-stone-200/90 bg-stone-50/50 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Hạng mục
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-1.5 text-xs sm:text-sm font-semibold text-stone-900">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 shrink-0 text-stone-400" />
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
                        ? "bg-[#faf7f0] font-semibold text-stone-900"
                        : "text-stone-700 hover:bg-stone-50",
                    )}
                  >
                    <span>Tất cả hạng mục</span>
                    {!categoryTouched && (
                      <Check className="h-3.5 w-3.5 text-[#1c3326]" />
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
                            ? "bg-[#faf7f0] font-semibold text-stone-900"
                            : "text-stone-700 hover:bg-stone-50",
                        )}
                      >
                        <span className="inline-flex items-center gap-2">
                          <Icon className="h-3.5 w-3.5 text-stone-400" />
                          <span>{tab.label}</span>
                        </span>
                        {active && (
                          <Check className="h-3.5 w-3.5 text-[#1c3326]" />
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
                    "flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-1 lg:py-1 lg:hover:bg-stone-50",
                    filters.district.length > 0
                      ? "border-[#cda533]/60 bg-[#faf7f0]"
                      : "border-stone-200/90 bg-stone-50/50 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Khu vực
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-1.5 text-xs sm:text-sm font-semibold text-stone-900 lg:mt-1 lg:gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-stone-400 lg:h-4 lg:w-4" />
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
                            ? "bg-[#faf7f0] font-semibold text-stone-900"
                            : "text-stone-700 hover:bg-stone-50",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                            checked
                              ? "border-[#1c3326] bg-[#1c3326] text-white"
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
                    "flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-1 lg:py-1 lg:hover:bg-stone-50",
                    filters.roomType.length > 0
                      ? "border-[#cda533]/60 bg-[#faf7f0]"
                      : "border-stone-200/90 bg-stone-50/50 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Loại phòng
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-1.5 text-xs sm:text-sm font-semibold text-stone-900 lg:mt-1 lg:gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-stone-400 lg:h-4 lg:w-4" />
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
                            ? "bg-[#faf7f0] font-semibold text-stone-900"
                            : "text-stone-700 hover:bg-stone-50",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                            checked
                              ? "border-[#1c3326] bg-[#1c3326] text-white"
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

          {/* 4. Ngân sách / tháng */}
          <div className="col-span-1 lg:border-l lg:border-stone-200/80 lg:px-4">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-1 lg:py-1 lg:hover:bg-stone-50",
                    filters.priceMinInput.trim() || filters.priceMaxInput.trim()
                      ? "border-[#cda533]/60 bg-[#faf7f0]"
                      : "border-stone-200/90 bg-stone-50/50 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Giá / tháng
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-1.5 text-xs sm:text-sm font-semibold text-stone-900 lg:mt-1 lg:gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Banknote className="h-3.5 w-3.5 shrink-0 text-stone-400 lg:h-4 lg:w-4" />
                      <span className="truncate">{priceSummary}</span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-stone-400 lg:h-4 lg:w-4" />
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                className="z-[150] w-72 rounded-2xl border-stone-200 bg-white p-3.5 shadow-2xl space-y-3"
                align="end"
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-stone-400">
                  Mức giá phổ biến (triệu/tháng)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {PRICE_RANGES.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => handleSelectPricePreset(preset.value)}
                      className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-semibold text-stone-700 transition-colors hover:border-[#cda533] hover:bg-[#faf7f0] hover:text-stone-900"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 border-t border-stone-100 pt-3">
                  <div>
                    <label className="text-[11px] font-semibold text-stone-500">
                      Tối thiểu (tr)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={0.5}
                      placeholder="VD: 5"
                      value={filters.priceMinInput}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          priceMinInput: e.target.value,
                        }))
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-stone-200 px-2.5 text-sm font-semibold text-stone-900 outline-none focus:border-[#cda533]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-stone-500">
                      Tối đa (tr)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step={0.5}
                      placeholder="VD: 15"
                      value={filters.priceMaxInput}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          priceMaxInput: e.target.value,
                        }))
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-stone-200 px-2.5 text-sm font-semibold text-stone-900 outline-none focus:border-[#cda533]"
                    />
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* 5. Nút Tìm nhà kiểu Nestliving */}
          <div className="col-span-2 pt-0.5 lg:col-span-1 lg:pl-3 lg:pt-0">
            <button
              type="button"
              onClick={handleApply}
              disabled={isPending}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#1c3326] px-6 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#14261c] active:scale-[0.98] disabled:opacity-70 lg:h-[52px] lg:w-auto lg:min-w-[138px]"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  <span>Tìm nhà</span>
                </>
              )}
            </button>
          </div>
        </div>

        {rentalMode === "long" && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
            <button
              type="button"
              aria-pressed={filters.available}
              onClick={() =>
                setFilters((prev) => ({ ...prev, available: !prev.available }))
              }
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                filters.available
                  ? "border-[#1c3326] bg-[#1c3326] text-white"
                  : "border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300",
              )}
            >
              Chỉ xem căn đang trống
            </button>
            <button
              type="button"
              aria-pressed={filters.tags.includes("pet_friendly")}
              onClick={() =>
                setFilters((prev) => ({
                  ...prev,
                  tags: prev.tags.includes("pet_friendly")
                    ? prev.tags.filter((item) => item !== "pet_friendly")
                    : [...prev.tags, "pet_friendly"],
                }))
              }
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                filters.tags.includes("pet_friendly")
                  ? "border-[#cda533] bg-[#cda533] text-white"
                  : "border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300",
              )}
            >
              Cho phép thú cưng
            </button>
          </div>
        )}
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
        <div className="h-36 w-full max-w-5xl rounded-2xl bg-white/90 animate-pulse" />
      }
    >
      <FilterControlsInner totalListings={totalListings} />
    </Suspense>
  );
}
