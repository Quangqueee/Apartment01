"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { APARTMENT_CATEGORIES } from "@/lib/constants";
import type { ApartmentCategory } from "@/lib/types";
import { cn } from "@/lib/utils";
import { buildSearchHref } from "@/lib/districts";
import {
  parsePriceRange,
  PRICE_FILTER_MIN,
  PRICE_FILTER_MAX,
} from "@/lib/price-range";
import SearchSidebar from "@/components/search-sidebar";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export default function SearchMobileBar({
  categoryCounts,
}: {
  categoryCounts?: Partial<Record<ApartmentCategory, number>>;
} = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setQuery(searchParams.get("query") || "");
  }, [searchParams]);

  const categories =
    searchParams.get("category")?.split(",").filter(Boolean) || [];
  const districts =
    searchParams.get("district")?.split(",").filter(Boolean) || [];
  const roomTypes =
    searchParams.get("roomType")?.split(",").filter(Boolean) || [];
  const availableParam = searchParams.get("available") || "";
  const availableOnly = availableParam === "1" || availableParam === "true";
  const tags =
    searchParams
      .get("tags")
      ?.split(",")
      .map((item) => item.trim())
      .filter(Boolean) || [];
  const petFriendly = tags.includes("pet_friendly");
  const priceParam = searchParams.get("price") || "";
  const urlPrice = parsePriceRange(priceParam);
  const hasPrice =
    priceParam.trim() !== "" &&
    (urlPrice.min > PRICE_FILTER_MIN ||
      (urlPrice.max !== null && urlPrice.max < PRICE_FILTER_MAX));
  const filterCount =
    categories.length +
    districts.length +
    roomTypes.length +
    (hasPrice ? 1 : 0) +
    (availableOnly ? 1 : 0) +
    tags.length;

  const navigateWith = (next: {
    query?: string;
    category?: string;
    available?: boolean;
    tags?: string;
    clearAllFilters?: boolean;
  }) => {
    startTransition(() => {
      router.push(
        buildSearchHref({
          query: next.query !== undefined ? next.query : query.trim(),
          category: next.clearAllFilters
            ? undefined
            : next.category !== undefined
              ? next.category
              : categories.join(","),
          districts: next.clearAllFilters ? [] : districts,
          price: next.clearAllFilters ? undefined : priceParam || undefined,
          roomType: next.clearAllFilters ? undefined : roomTypes.join(","),
          available: next.clearAllFilters
            ? undefined
            : next.available !== undefined
              ? next.available
              : availableOnly,
          tags: next.clearAllFilters
            ? undefined
            : next.tags !== undefined
              ? next.tags
              : tags.join(","),
          sort: searchParams.get("sort") || undefined,
        }),
      );
    });
  };

  const submitQuery = () => navigateWith({ query: query.trim() });

  const clearFilters = () => {
    navigateWith({ clearAllFilters: true });
    setOpen(false);
  };

  const activeSingleCategory =
    categories.length === 1 ? categories[0] : "";

  return (
    <div className="sticky top-[var(--site-header-height)] z-40 overflow-x-hidden border-b border-stone-200/80 bg-white lg:hidden">
      <div className="mx-auto w-full max-w-[1920px] px-3.5 pt-2.5 pb-2 space-y-2">
        <form
          className="flex w-full items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submitQuery();
          }}
        >
          <label className="sr-only" htmlFor="mobile-search-query">
            Tìm theo địa chỉ, dự án hoặc mã HR
          </label>
          <div className="relative min-w-0 flex-1">
            <button
              type="submit"
              aria-label="Tìm kiếm"
              className="absolute left-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-stone-400 transition-colors hover:text-[#cda533]"
            >
              <Search className="h-4 w-4" />
            </button>
            <input
              id="mobile-search-query"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Tìm phố, dự án, mã HR-..."
              enterKeyHint="search"
              autoComplete="off"
              className="h-10 w-full rounded-xl border border-stone-200 bg-stone-50 pl-9 pr-9 text-base font-medium text-stone-900 outline-none placeholder:text-stone-400 focus:border-[#cda533] focus:bg-white focus:ring-2 focus:ring-[#cda533]/20 [&::-webkit-search-cancel-button]:appearance-none"
            />
            {isPending ? (
              <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-stone-400" />
            ) : query ? (
              <button
                type="button"
                aria-label="Xóa từ khóa"
                onClick={() => {
                  setQuery("");
                  navigateWith({ query: "" });
                }}
                className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-stone-400 hover:bg-stone-200/70 hover:text-stone-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Mở bộ lọc"
            className={cn(
              "relative inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors",
              filterCount > 0
                ? "border-[#cda533]/50 bg-[#faf7f0] text-stone-900"
                : "border-stone-200 bg-white text-stone-800",
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Bộ lọc</span>
            {filterCount > 0 ? (
              <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#1c3326] px-1 text-[10px] font-bold leading-none text-white">
                {filterCount}
              </span>
            ) : null}
          </button>
        </form>

        {/* Thanh chip chọn nhanh hạng mục trên mobile */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          <button
            type="button"
            onClick={() => navigateWith({ category: "" })}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap",
              categories.length === 0
                ? "border-stone-900 bg-stone-900 text-white"
                : "border-stone-200 bg-stone-50 text-stone-600",
            )}
          >
            Tất cả
          </button>
          {APARTMENT_CATEGORIES.map((cat) => {
            const active = activeSingleCategory === cat.value;
            const count = categoryCounts?.[cat.value];
            return (
              <button
                key={cat.value}
                type="button"
                onClick={() =>
                  navigateWith({ category: active ? "" : cat.value })
                }
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap",
                  active
                    ? "border-[#1c3326] bg-[#1c3326] text-white"
                    : "border-stone-200 bg-stone-50 text-stone-600",
                )}
              >
                <span>{cat.shortLabel}</span>
                {typeof count === "number" && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[10px] font-bold tabular-nums",
                      active
                        ? "bg-white/20 text-white"
                        : "bg-stone-200/80 text-stone-700",
                    )}
                  >
                    {count.toLocaleString("vi-VN")}
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={availableOnly}
            onClick={() => navigateWith({ available: !availableOnly })}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap",
              availableOnly
                ? "border-[#1c3326] bg-[#1c3326] text-white"
                : "border-stone-200 bg-stone-50 text-stone-600",
            )}
          >
            Chỉ xem căn đang trống
          </button>
          <button
            type="button"
            aria-pressed={petFriendly}
            onClick={() => {
              const nextTags = petFriendly
                ? tags.filter((item) => item !== "pet_friendly")
                : [...tags, "pet_friendly"];
              navigateWith({ tags: nextTags.join(",") });
            }}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap",
              petFriendly
                ? "border-[#cda533] bg-[#cda533] text-white"
                : "border-stone-200 bg-stone-50 text-stone-600",
            )}
          >
            Cho phép thú cưng
          </button>
        </div>
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className="flex h-auto max-h-[min(88dvh,calc(100dvh-var(--safe-top)))] flex-col gap-0 overflow-hidden rounded-t-3xl border-gray-100 bg-white px-5 pt-2 pb-0 z-[70]"
        >
          <div
            aria-hidden
            className="mx-auto mb-1 h-1 w-10 shrink-0 rounded-full bg-gray-200"
          />
          <SheetHeader className="shrink-0 pb-2 pr-8 text-left">
            <div className="flex items-center justify-between gap-3">
              <SheetTitle className="font-headline text-xl">Bộ lọc</SheetTitle>
              {filterCount > 0 ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest text-red-600"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Xóa bộ lọc
                </button>
              ) : null}
            </div>
          </SheetHeader>
          <SearchSidebar
            hideQuery
            className="min-h-0 flex-1"
            categoryCounts={categoryCounts}
            onApplied={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}
