"use client";

import { useMemo, useState } from "react";
import { Check, ChevronDown, MapPin, Search, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { HANOI_DISTRICTS } from "@/lib/constants";
import { formatDistrictTriggerLabel } from "@/lib/districts";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { localizeDistrictName } from "@/lib/i18n";
import { cn, removeVietnameseTones } from "@/lib/utils";

interface DistrictMultiSelectProps {
  value: string[];
  onChange: (next: string[]) => void;
  variant?: "hero" | "topbar";
  align?: "start" | "center" | "end";
  className?: string;
}

export default function DistrictMultiSelect({
  value,
  onChange,
  variant = "topbar",
  align = "start",
  className,
}: DistrictMultiSelectProps) {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState("");

  const filteredDistricts = useMemo(() => {
    const q = removeVietnameseTones(keyword.trim());
    if (!q) return HANOI_DISTRICTS;
    return HANOI_DISTRICTS.filter((district) =>
      removeVietnameseTones(district).includes(q),
    );
  }, [keyword]);

  const toggleDistrict = (district: string) => {
    if (value.includes(district)) {
      onChange(value.filter((item) => item !== district));
    } else {
      onChange([...value, district]);
    }
  };

  const fullLabel = formatDistrictTriggerLabel(value, false, locale);
  const compactLabel = formatDistrictTriggerLabel(value, true, locale);

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setKeyword("");
      }}
    >
      <PopoverTrigger asChild>
        {variant === "hero" ? (
          <button
            type="button"
            aria-label={isEn ? "Select district" : "Chọn khu vực quận"}
            aria-expanded={open}
            className={cn(
              "flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E]/50 focus-visible:ring-offset-1 lg:rounded-lg lg:border-0 lg:bg-transparent lg:px-1 lg:py-1 lg:hover:bg-[#F7F8F5]",
              value.length > 0
                ? "border-[#CDA533]/60 bg-[#FAF7EE]"
                : "border-stone-200/90 bg-stone-50/50 hover:border-stone-300",
              className,
            )}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
              {isEn ? "District" : "Khu vực"}
            </span>
            <span className="mt-0.5 flex w-full items-center justify-between gap-1.5 text-xs font-semibold text-stone-900 sm:text-sm lg:mt-1 lg:gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <MapPin
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-[#2D4A3E] lg:h-4 lg:w-4"
                />
                <span className="truncate whitespace-nowrap sm:hidden">
                  {compactLabel}
                </span>
                <span className="hidden truncate whitespace-nowrap sm:inline">
                  {fullLabel}
                </span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "h-3.5 w-3.5 shrink-0 text-stone-400 transition-transform lg:h-4 lg:w-4",
                  open && "rotate-180",
                )}
              />
            </span>
          </button>
        ) : (
          <button
            type="button"
            aria-label="Chọn khu vực quận"
            aria-expanded={open}
            className={cn(
              "flex h-10 w-full items-center justify-between gap-2 rounded-full px-3.5 text-sm font-medium text-stone-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E]/50 focus-visible:ring-offset-1",
              value.length > 0
                ? "bg-[#FAF7EE] font-semibold text-[#2D4A3E] hover:bg-[#F3EEDB]"
                : "bg-transparent hover:bg-stone-50",
              className,
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <MapPin
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[#2D4A3E]"
              />
              <span className="truncate whitespace-nowrap">{fullLabel}</span>
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "h-4 w-4 shrink-0 text-stone-400 transition-transform",
                open && "rotate-180",
              )}
            />
          </button>
        )}
      </PopoverTrigger>

      <PopoverContent
        align={align}
        sideOffset={6}
        collisionPadding={12}
        className="z-[150] flex max-h-[min(360px,calc(100dvh-10rem))] w-[min(17.5rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white p-0 shadow-2xl"
      >
        <div className="shrink-0 border-b border-stone-100 p-2">
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400"
            />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={isEn ? "Search district..." : "Tìm tên quận..."}
              aria-label={isEn ? "Filter districts" : "Lọc nhanh tên quận"}
              className="h-9 w-full rounded-xl border border-stone-200 bg-stone-50/70 pl-8 pr-8 text-sm text-stone-900 placeholder:text-stone-400 outline-none transition-colors focus:border-[#CDA533] focus:bg-white focus-visible:ring-2 focus-visible:ring-[#CDA533]/30"
            />
            {keyword && (
              <button
                type="button"
                onClick={() => setKeyword("")}
                aria-label={isEn ? "Clear filter" : "Xóa từ khóa lọc quận"}
                className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-stone-400 hover:bg-stone-200/70 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E]/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          {value.length > 0 && (
            <div className="mt-1.5 flex items-center justify-between px-1">
              <span className="text-[11px] font-medium text-stone-500">
                {isEn ? `${value.length} selected` : `Đã chọn ${value.length} quận`}
              </span>
              <button
                type="button"
                onClick={() => onChange([])}
                className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-[#2D4A3E] underline underline-offset-2 transition-colors hover:bg-[#FAF7EE] hover:text-[#1E332A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E]/50"
              >
                {isEn ? "Clear" : "Xóa chọn"}
              </button>
            </div>
          )}
        </div>

        <div
          role="group"
          aria-label="Danh sách quận Hà Nội"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5"
        >
          {filteredDistricts.length > 0 ? (
            <div className="grid grid-cols-1 gap-0.5">
              {filteredDistricts.map((district) => {
                const checked = value.includes(district);
                return (
                  <label
                    key={district}
                    className={cn(
                      "flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors",
                      checked
                        ? "bg-[#F3F6F4] font-semibold text-[#2D4A3E]"
                        : "font-medium text-stone-700 hover:bg-stone-50",
                    )}
                  >
                    <span className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDistrict(district)}
                        className="peer sr-only"
                      />
                      <span
                        className={cn(
                          "flex h-4 w-4 items-center justify-center rounded border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[#2D4A3E]/50 peer-focus-visible:ring-offset-1",
                          checked
                            ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                            : "border-stone-300 bg-white",
                        )}
                      >
                        {checked && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                    </span>
                    <span className="truncate">{localizeDistrictName(district, locale)}</span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="px-3 py-6 text-center text-xs font-medium text-stone-400">
              {isEn ? "No matching district" : "Không tìm thấy quận phù hợp"}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
