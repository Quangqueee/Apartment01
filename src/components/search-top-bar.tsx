"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, Search, X } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { canAccessInternalMap } from "@/lib/rbac";
import {
  buildSearchHref,
  districtFromPathname,
  parseDistrictParam,
} from "@/lib/districts";
import { normalizeAvailabilityFilter } from "@/lib/apartment-availability";
import DistrictMultiSelect from "@/components/district-multi-select";
import { useSearchDraft } from "@/components/search-draft-context";

export default function SearchTopBar({
  initialQueryString = "",
}: {
  initialQueryString?: string;
} = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const sharedDraft = useSearchDraft();
  const searchParams = useMemo(
    () => new URLSearchParams(initialQueryString),
    [initialQueryString],
  );
  const { userData } = useAuth();
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const canUseMap = canAccessInternalMap(userData);
  const [localPending, startLocalTransition] = useTransition();

  const urlDistricts = useMemo(() => {
    const fromQuery = parseDistrictParam(searchParams.getAll("district"));
    const fromPath = districtFromPathname(pathname);
    return fromQuery.length > 0 ? fromQuery : fromPath ? [fromPath] : [];
  }, [pathname, searchParams]);
  const urlQuery = searchParams.get("query") || "";

  const [localDistricts, setLocalDistricts] = useState<string[]>(urlDistricts);
  const [localQuery, setLocalQuery] = useState(urlQuery);

  useEffect(() => {
    if (sharedDraft) return;
    setLocalDistricts(urlDistricts);
    setLocalQuery(urlQuery);
  }, [sharedDraft, urlDistricts, urlQuery]);

  const selectedDistricts = sharedDraft
    ? sharedDraft.draft.districts
    : localDistricts;
  const queryText = sharedDraft ? sharedDraft.draft.query : localQuery;
  const isPending = sharedDraft ? sharedDraft.isPending : localPending;

  const isDirty = sharedDraft
    ? sharedDraft.hasPendingChanges
    : queryText.trim() !== urlQuery.trim() ||
      [...selectedDistricts].sort().join(",") !==
        [...urlDistricts].sort().join(",");

  const handleSubmit = () => {
    if (sharedDraft) {
      sharedDraft.applyAll();
      return;
    }
    const available = normalizeAvailabilityFilter(searchParams.get("available"));
    const rawView = searchParams.get("view");
    const currentView =
      canUseMap && (rawView === "split" || rawView === "map")
        ? rawView
        : undefined;
    const href = buildSearchHref({
      query: queryText.trim() || undefined,
      districts: selectedDistricts,
      category: searchParams.get("category") || undefined,
      price: searchParams.get("price") || undefined,
      roomType: searchParams.get("roomType") || undefined,
      available: available !== "any" ? available : undefined,
      tags: searchParams.get("tags") || undefined,
      sort: searchParams.get("sort") || undefined,
      view: currentView,
      locale,
    });
    startLocalTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  return (
    <div className="hidden lg:block border-b border-stone-200/80 bg-[#faf9f6]">
      <div className="mx-auto w-full max-w-[1920px] px-8 py-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
          className="mx-auto flex w-full max-w-4xl items-center rounded-full border border-stone-200/90 bg-white p-1.5 shadow-[0_2px_10px_rgba(24,24,27,0.05)] transition-all focus-within:border-stone-400 focus-within:shadow-[0_4px_16px_rgba(27,58,47,0.08)]"
        >
          {/* Chọn nhiều Quận */}
          <div className="w-[225px] shrink-0">
            <DistrictMultiSelect
              variant="topbar"
              value={selectedDistricts}
              onChange={(next) => {
                if (sharedDraft) {
                  sharedDraft.setDistricts(next);
                } else {
                  setLocalDistricts(next);
                }
              }}
            />
          </div>

          <span
            aria-hidden="true"
            className="mx-1 h-6 w-px shrink-0 bg-stone-200"
          />

          {/* Ô tìm kiếm từ khóa — chỉ cập nhật bản nháp khi gõ, chỉ kích hoạt khi bấm Enter / Tìm kiếm / Áp dụng bộ lọc */}
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
            />
            <input
              type="text"
              value={queryText}
              onChange={(e) => {
                const nextVal = e.target.value;
                if (sharedDraft) {
                  sharedDraft.setQuery(nextVal);
                } else {
                  setLocalQuery(nextVal);
                }
              }}
              placeholder={
                isEn
                  ? "Search street, alley (e.g. 285 Doi Can), building, HR code..."
                  : "Tìm theo phố, ngõ (VD: 285 Đội Cấn), tòa nhà, mã HR..."
              }
              aria-label={
                isEn
                  ? "Search by street, alley, building or HR code"
                  : "Tìm theo phố, ngõ, tòa nhà hoặc mã HR"
              }
              className="h-10 w-full bg-transparent pl-9 pr-9 text-sm text-stone-900 placeholder:text-stone-400 outline-none"
            />
            {queryText && (
              <button
                type="button"
                onClick={() => {
                  if (sharedDraft) {
                    sharedDraft.setQuery("");
                  } else {
                    setLocalQuery("");
                  }
                }}
                aria-label={isEn ? "Clear keyword" : "Xóa từ khóa"}
                className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E]/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="relative inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[#2D4A3E] px-5 text-sm font-semibold text-white transition-all hover:bg-[#1E332A] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E]/50 focus-visible:ring-offset-1 disabled:opacity-60"
          >
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4 text-[#CDA533]" />
            )}
            <span>{isEn ? "Search" : "Tìm kiếm"}</span>
            {isDirty && (
              <span
                aria-hidden="true"
                className="h-2 w-2 rounded-full bg-[#F1D47E]"
              />
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
