"use client";

import { BadgeCheck } from "lucide-react";
import SortControls from "@/components/sort-controls";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  localizeCategoryLabel,
  localizeDistrictName,
} from "@/lib/i18n";
import { APARTMENT_CATEGORIES } from "@/lib/constants";
import { cn } from "@/lib/utils";

export function SearchResultsHeading({
  selectedCategories,
  selectedDistricts,
  totalResults,
  shownStart,
  shownEnd,
  className,
}: {
  selectedCategories: string[];
  selectedDistricts: string[];
  totalResults: number;
  shownStart: number;
  shownEnd: number;
  className?: string;
}) {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const formattedTotal = totalResults.toLocaleString(isEn ? "en-US" : "vi-VN");

  const singleCat =
    selectedCategories.length === 1
      ? APARTMENT_CATEGORIES.find((item) => item.value === selectedCategories[0])
      : undefined;

  const baseTitle = singleCat
    ? isEn
      ? `${localizeCategoryLabel(singleCat.value, singleCat.label, "en").toLowerCase()}s for rent`
      : `${singleCat.label.toLowerCase()} cho thuê`
    : isEn
      ? "apartments for rent"
      : "căn hộ cho thuê";

  const districtSuffix =
    selectedDistricts.length === 0
      ? ""
      : selectedDistricts.length <= 2
        ? selectedDistricts.map((d) => localizeDistrictName(d, locale)).join(", ")
        : isEn
          ? `${selectedDistricts.length} selected districts`
          : `${selectedDistricts.length} quận đã chọn`;

  const title = districtSuffix
    ? `${baseTitle} ${isEn ? "in" : "tại"} ${districtSuffix}`
    : baseTitle;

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
            ? isEn
              ? `Showing ${shownStart}–${shownEnd} of ${formattedTotal} listings · live availability`
              : `Hiển thị ${shownStart}–${shownEnd} trong ${formattedTotal} tin đăng · cập nhật tình trạng thực tế`
            : isEn
              ? "No apartments match the current filters"
              : "Không có căn hộ phù hợp với bộ lọc hiện tại"}
        </p>
        <p className="flex items-center gap-1.5 text-xs text-stone-600 md:text-[13px]">
          <BadgeCheck
            aria-hidden="true"
            className="h-4 w-4 shrink-0 fill-blue-600 text-white"
          />
          <span>
            <strong className="font-semibold text-stone-800">
              {isEn ? "Hanoi Residence Verified:" : "Hanoi Residence Xác thực:"}
            </strong>{" "}
            {isEn
              ? "availability & rent checked directly by our team."
              : "đội ngũ kiểm tra thực tế tình trạng trống & giá thuê."}
          </span>
        </p>
      </div>

      <div className="flex shrink-0 items-center self-start sm:self-end">
        <SortControls />
      </div>
    </div>
  );
}

export function SearchEmptyState() {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  return (
    <div className="flex h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-stone-200 bg-[#faf9f6]/60 px-4 text-center">
      <h2 className="font-headline text-2xl text-stone-900">
        {isEn ? "No apartments found" : "Không tìm thấy căn hộ nào"}
      </h2>
      <p className="mt-2 text-sm text-stone-500">
        {isEn
          ? "Try adjusting your filters or send your requirements to receive 5 matching options via Zalo."
          : "Hãy thử thay đổi bộ lọc hoặc gửi nhu cầu để nhận 5 căn phù hợp qua Zalo."}
      </p>
    </div>
  );
}
