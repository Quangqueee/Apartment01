"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { APARTMENT_CATEGORIES, ROOM_TYPES } from "@/lib/constants";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  formatRentPrice,
  localizeCategoryLabel,
  localizeDistrictName,
  localizeRoomTypeLabel,
  type Currency,
  type Locale,
} from "@/lib/i18n";
import {
  getAvailabilityFilterLabel,
  normalizeAvailabilityFilter,
} from "@/lib/apartment-availability";
import { parseDistrictParam, serializeDistrictParam } from "@/lib/districts";
import { localizeHref } from "@/lib/i18n-routes";
import {
  parsePriceRange,
  PRICE_FILTER_MIN,
} from "@/lib/price-range";
import { useSearchDraft } from "@/components/search-draft-context";

type SearchTag = {
  id: string;
  label: string;
  remove: (params: URLSearchParams) => void;
};

const getRoomTypeLabel = (value: string, locale: Locale) =>
  localizeRoomTypeLabel(
    value,
    ROOM_TYPES.find((item) => item.value === value)?.label || value,
    locale,
  );

const getCategoryLabel = (value: string, locale: Locale) =>
  localizeCategoryLabel(
    value,
    APARTMENT_CATEGORIES.find((item) => item.value === value)?.label || value,
    locale,
  );

const formatPriceTag = (
  priceParam: string,
  locale: Locale,
  currency: Currency,
) => {
  const range = parsePriceRange(priceParam);
  const hasMin = range.min > PRICE_FILTER_MIN;
  const hasMax = range.max !== null;
  const isEn = locale === "en";

  if (currency === "USD") {
    const minStr = hasMin ? formatRentPrice(range.min, "USD", locale) : "";
    const maxStr = hasMax && range.max !== null ? formatRentPrice(range.max, "USD", locale) : "";
    if (hasMin && hasMax) return `${isEn ? "Budget" : "Ngân sách"}: ${minStr} – ${maxStr}/${isEn ? "mo" : "tháng"}`;
    if (hasMin) return `${isEn ? "Budget: from" : "Ngân sách: từ"} ${minStr}/${isEn ? "mo" : "tháng"}`;
    if (hasMax) return `${isEn ? "Budget: up to" : "Ngân sách: đến"} ${maxStr}/${isEn ? "mo" : "tháng"}`;
    return isEn ? "Budget" : "Ngân sách";
  }

  if (isEn) {
    if (hasMin && hasMax) return `Budget: ${range.min} – ${range.max}M VND/mo`;
    if (hasMin) return `Budget: from ${range.min}M VND/mo`;
    if (hasMax) return `Budget: up to ${range.max}M VND/mo`;
    return "Budget";
  }

  if (hasMin && hasMax) return `Ngân sách: ${range.min} – ${range.max} tr/tháng`;
  if (hasMin) return `Ngân sách: từ ${range.min} tr/tháng`;
  if (hasMax) return `Ngân sách: đến ${range.max} tr/tháng`;
  return "Ngân sách";
};

export default function SearchFilterTags({
  initialQueryString = "",
}: {
  initialQueryString?: string;
} = {}) {
  const router = useRouter();
  const sharedDraft = useSearchDraft();
  const { locale, currency } = useLocaleCurrency();
  const isEn = locale === "en";
  const searchParams = useMemo(
    () => new URLSearchParams(initialQueryString),
    [initialQueryString],
  );

  const query = searchParams.get("query") || "";
  const categories = Array.from(
    new Set(searchParams.get("category")?.split(",").filter(Boolean) || []),
  );
  const districts = parseDistrictParam(searchParams.getAll("district"));
  const roomTypes = Array.from(
    new Set(searchParams.get("roomType")?.split(",").filter(Boolean) || []),
  );
  const price = searchParams.get("price") || "";
  const availability = normalizeAvailabilityFilter(
    searchParams.get("available"),
  );

  const tags: SearchTag[] = [];

  if (query) {
    tags.push({
      id: "query",
      label: `"${query}"`,
      remove: (params) => {
        params.delete("query");
      },
    });
  }

  categories.forEach((cat) => {
    tags.push({
      id: `category-${cat}`,
      label: getCategoryLabel(cat, locale),
      remove: (params) => {
        const next = (params.get("category") || "")
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item && item !== cat);
        if (next.length > 0) params.set("category", next.join(","));
        else params.delete("category");
      },
    });
  });

  districts.forEach((district) => {
    tags.push({
      id: `district-${district}`,
      label: localizeDistrictName(district, locale),
      remove: (params) => {
        const next = parseDistrictParam(params.getAll("district")).filter(
          (item) => item !== district,
        );
        const serialized = serializeDistrictParam(next);
        if (serialized) params.set("district", serialized);
        else params.delete("district");
      },
    });
  });

  roomTypes.forEach((roomType) => {
    tags.push({
      id: `roomType-${roomType}`,
      label: getRoomTypeLabel(roomType, locale),
      remove: (params) => {
        const next = (params.get("roomType") || "")
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item && item !== roomType);
        if (next.length > 0) params.set("roomType", next.join(","));
        else params.delete("roomType");
      },
    });
  });

  if (availability !== "any") {
    tags.push({
      id: "available",
      label: getAvailabilityFilterLabel(availability, locale),
      remove: (params) => {
        params.delete("available");
      },
    });
  }

  if (price) {
    tags.push({
      id: "price",
      label: formatPriceTag(price, locale, currency),
      remove: (params) => {
        params.delete("price");
      },
    });
  }

  const applyParams = (updater: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString());
    if (sharedDraft) {
      if (sharedDraft.activeSort && sharedDraft.activeSort !== "newest") {
        params.set("sort", sharedDraft.activeSort);
      } else {
        params.delete("sort");
      }
      if (sharedDraft.activeView !== "grid") {
        params.set("view", sharedDraft.activeView);
      } else {
        params.delete("view");
      }
    }
    updater(params);
    params.delete("page");
    params.delete("cursor");
    params.delete("before");
    const queryString = params.toString();
    const nextHref = localizeHref(
      queryString ? `/tim-kiem?${queryString}` : "/tim-kiem",
      locale,
    );
    router.push(nextHref, {
      scroll: false,
    });
  };

  if (tags.length === 0) return null;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 overflow-x-hidden">
      {tags.map((tag) => (
        <button
          key={tag.id}
          type="button"
          onClick={() => applyParams(tag.remove)}
          aria-label={isEn ? `Remove filter ${tag.label}` : `Bỏ bộ lọc ${tag.label}`}
          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-stone-200 bg-[#faf9f6] px-3 py-1 text-xs font-semibold text-stone-800 transition-colors hover:border-[#2D4A3E]/40 hover:bg-[#2D4A3E]/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E]/50"
        >
          <span className="truncate">{tag.label}</span>
          <X className="h-3.5 w-3.5 shrink-0 text-stone-400" />
        </button>
      ))}
      {tags.length > 1 && (
        <button
          type="button"
          onClick={() =>
            router.push(localizeHref("/tim-kiem", locale), { scroll: false })
          }
          className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold text-stone-500 underline underline-offset-4 transition-colors hover:text-stone-900"
        >
          {isEn ? "Clear all" : "Xóa tất cả"}
        </button>
      )}
    </div>
  );
}
