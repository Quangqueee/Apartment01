"use client";

import { useState, useTransition, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { HANOI_DISTRICTS, ROOM_TYPES } from "@/lib/constants";
import { buildSearchHref } from "@/lib/districts";
import {
  MapPin,
  Banknote,
  LayoutGrid,
  Loader2,
  Search,
  ChevronDown,
  Check,
  Car,
  ArrowUpDown,
  Wallet,
  PawPrint,
  Sun,
} from "lucide-react";
import {
  parsePriceInput,
  parsePriceRange,
  serializePriceRange,
  PRICE_FILTER_MIN,
} from "@/lib/price-range";
import { cn, formatVndRound } from "@/lib/utils";

type FilterState = {
  query: string;
  district: string[];
  roomType: string[];
  priceMinInput: string;
  priceMaxInput: string;
};

const DEFAULT_FILTERS: FilterState = {
  query: "",
  district: [],
  roomType: [],
  priceMinInput: "",
  priceMaxInput: "",
};

const VND_PRICE_PRESETS = [
  { label: "Dưới 6.000.000đ", value: "0-6" },
  { label: "6.000.000 – 8.000.000đ", value: "6-8" },
  { label: "8.000.000 – 12.000.000đ", value: "8-12" },
  { label: "12.000.000 – 18.000.000đ", value: "12-18" },
  { label: "Trên 18.000.000đ", value: "18-" },
] as const;

const ONE_TAP_CHIPS = [
  {
    label: "Ô tô đỗ cửa",
    href: "/tim-kiem?query=%C3%B4+t%C3%B4+%C4%91%E1%BB%97+c%E1%BB%ADa",
    icon: Car,
  },
  {
    label: "Thang máy",
    href: "/tim-kiem?query=thang+m%C3%A1y",
    icon: ArrowUpDown,
  },
  {
    label: "Dưới 8 triệu",
    href: "/tim-kiem?price=0-8",
    icon: Wallet,
  },
  {
    label: "Thú cưng",
    href: "/tim-kiem?tags=pet_friendly",
    icon: PawPrint,
  },
  {
    label: "Ban công",
    href: "/tim-kiem?query=ban+c%C3%B4ng",
    icon: Sun,
  },
] as const;

function FilterControlsInner({ totalListings }: { totalListings?: number }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);

  useEffect(() => {
    const urlPriceRange = parsePriceRange(searchParams.get("price") || "");
    const isDefaultMin = urlPriceRange.min === PRICE_FILTER_MIN;
    const isDefaultMax = urlPriceRange.max === null;

    setFilters({
      query: searchParams.get("query") || "",
      district: searchParams.get("district")?.split(",").filter(Boolean) || [],
      roomType: searchParams.get("roomType")?.split(",").filter(Boolean) || [],
      priceMinInput: isDefaultMin ? "" : String(urlPriceRange.min),
      priceMaxInput: isDefaultMax ? "" : String(urlPriceRange.max),
    });
  }, [searchParams]);

  const handleApply = () => {
    const rawMin = parsePriceInput(filters.priceMinInput) ?? PRICE_FILTER_MIN;
    const rawMax = parsePriceInput(filters.priceMaxInput);
    const normalizedMin = rawMax !== null ? Math.min(rawMin, rawMax) : rawMin;
    const normalizedMax = rawMax !== null ? Math.max(rawMin, rawMax) : null;
    const hasPriceFilter =
      normalizedMin > PRICE_FILTER_MIN || normalizedMax !== null;

    startTransition(() => {
      router.push(
        buildSearchHref({
          query: filters.query.trim(),
          districts: filters.district,
          price: hasPriceFilter
            ? serializePriceRange({
                min: normalizedMin,
                max: normalizedMax,
              })
            : undefined,
          roomType: filters.roomType.join(","),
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

  const districtSummary =
    filters.district.length === 0
      ? "Tất cả quận"
      : filters.district.length === 1
        ? filters.district[0]
        : `${filters.district.length} quận đã chọn`;

  const roomTypeSummary =
    filters.roomType.length === 0
      ? "Tất cả loại"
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

  const searchButtonLabel =
    typeof totalListings === "number" && totalListings > 0
      ? `Tìm trong ${totalListings.toLocaleString("vi-VN")} căn`
      : "Tìm căn hộ";

  return (
    <div className="w-full max-w-5xl space-y-3.5">
      {/* Thanh lọc 4 trường VND tròn trên nền trắng */}
      <div className="rounded-2xl bg-white p-3 shadow-[0_24px_60px_rgba(0,0,0,0.28)] sm:p-4">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1.25fr)_auto] lg:items-center lg:gap-0">
          {/* 1. Khu vực (Quận) */}
          <div className="lg:pr-3">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3 py-2.5 text-left transition-colors lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-2 lg:py-1.5 lg:hover:bg-[#F7F8F5]",
                    filters.district.length > 0
                      ? "border-[#CDA533]/60 bg-[#FAF7EE]"
                      : "border-stone-200 bg-stone-50/70 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                    Khu vực
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-2 text-sm font-semibold text-stone-900">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <MapPin className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
                      <span className="truncate">{districtSummary}</span>
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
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

          {/* 2. Loại phòng */}
          <div className="lg:border-l lg:border-stone-200 lg:px-3">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3 py-2.5 text-left transition-colors lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-2 lg:py-1.5 lg:hover:bg-[#F7F8F5]",
                    filters.roomType.length > 0
                      ? "border-[#CDA533]/60 bg-[#FAF7EE]"
                      : "border-stone-200 bg-stone-50/70 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                    Loại phòng
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-2 text-sm font-semibold text-stone-900">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <LayoutGrid className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
                      <span className="truncate">{roomTypeSummary}</span>
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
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

          {/* 3. Ngân sách (VND tròn / tháng) */}
          <div className="lg:border-l lg:border-stone-200 lg:px-3">
            <Popover>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full flex-col rounded-xl border px-3 py-2.5 text-left transition-colors lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-2 lg:py-1.5 lg:hover:bg-[#F7F8F5]",
                    filters.priceMinInput.trim() || filters.priceMaxInput.trim()
                      ? "border-[#CDA533]/60 bg-[#FAF7EE]"
                      : "border-stone-200 bg-stone-50/70 hover:border-stone-300",
                  )}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                    Ngân sách / tháng
                  </span>
                  <span className="mt-0.5 flex w-full items-center justify-between gap-2 text-sm font-semibold text-stone-900">
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Banknote className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
                      <span className="truncate tabular-nums">{priceSummary}</span>
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-stone-400" />
                  </span>
                </button>
              </PopoverTrigger>
              <PopoverContent
                className="z-[150] w-80 space-y-3 rounded-2xl border-stone-200 bg-white p-3.5 shadow-2xl"
                align="start"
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

          {/* 4. Từ khóa / Đường phố / Mã căn */}
          <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 transition-colors focus-within:border-[#CDA533] focus-within:bg-white lg:rounded-none lg:border-0 lg:border-l lg:border-stone-200 lg:bg-transparent lg:px-4 lg:py-1.5">
            <label
              htmlFor="hero-search-query"
              className="block text-[10px] font-bold uppercase tracking-wider text-stone-500"
            >
              Từ khóa / Đường phố
            </label>
            <div className="mt-0.5 flex items-center gap-1.5">
              <Search className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
              <input
                id="hero-search-query"
                type="search"
                enterKeyHint="search"
                placeholder="Phố, ngõ, mã HR-..."
                value={filters.query}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, query: e.target.value }))
                }
                onKeyDown={(e) => e.key === "Enter" && handleApply()}
                className="w-full bg-transparent text-sm font-semibold text-stone-900 placeholder:font-normal placeholder:text-stone-400 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none"
              />
            </div>
          </div>

          {/* Nút tìm kèm số căn thực từ DB */}
          <div className="sm:col-span-2 lg:col-span-1 lg:pl-2">
            <button
              type="button"
              onClick={handleApply}
              disabled={isPending}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] px-5 text-sm font-bold text-white shadow-sm transition-all hover:bg-[#233B31] active:scale-[0.98] disabled:opacity-70 lg:h-[54px] lg:w-auto lg:min-w-[168px]"
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <Search className="h-4 w-4 shrink-0 text-[#CDA533]" />
                  <span className="whitespace-nowrap">{searchButtonLabel}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* 5 chip lọc 1 chạm */}
      <div className="flex flex-wrap items-center gap-2">
        {ONE_TAP_CHIPS.map((chip) => {
          const Icon = chip.icon;
          return (
            <Link
              key={chip.label}
              href={chip.href}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-[#182922]/70 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition-all hover:border-[#CDA533] hover:bg-[#CDA533] hover:text-[#1A2D25]"
            >
              <Icon className="h-3.5 w-3.5 shrink-0 text-[#CDA533]" />
              <span>{chip.label}</span>
            </Link>
          );
        })}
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
