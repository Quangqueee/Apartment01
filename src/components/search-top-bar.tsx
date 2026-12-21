"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, MapPin, Search, X } from "lucide-react";
import { HANOI_DISTRICTS } from "@/lib/constants";
import { buildSearchHref, districtFromPathname } from "@/lib/districts";
import { normalizeAvailabilityFilter } from "@/lib/apartment-availability";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export default function SearchTopBar() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  const [selectedDistrict, setSelectedDistrict] = useState("all");
  const [queryText, setQueryText] = useState("");

  useEffect(() => {
    const fromQuery =
      searchParams.get("district")?.split(",").filter(Boolean) || [];
    const fromPath = districtFromPathname(pathname);
    const activeDistricts =
      fromQuery.length > 0 ? fromQuery : fromPath ? [fromPath] : [];
    setSelectedDistrict(activeDistricts.length === 1 ? activeDistricts[0] : "all");
    setQueryText(searchParams.get("query") || "");
  }, [pathname, searchParams]);

  const navigateWith = (nextDistrict: string, nextQuery: string) => {
    const districts =
      nextDistrict && nextDistrict !== "all" ? [nextDistrict] : [];
    const available = normalizeAvailabilityFilter(searchParams.get("available"));
    const rawView = searchParams.get("view");
    const currentView =
      rawView === "split" || rawView === "map" ? rawView : undefined;
    const href = buildSearchHref({
      query: nextQuery.trim() || undefined,
      districts,
      category: searchParams.get("category") || undefined,
      price: searchParams.get("price") || undefined,
      roomType: searchParams.get("roomType") || undefined,
      available: available !== "any" ? available : undefined,
      tags: searchParams.get("tags") || undefined,
      sort: searchParams.get("sort") || undefined,
      view: currentView,
    });
    startTransition(() => {
      router.push(href);
    });
  };

  return (
    <div className="hidden lg:block border-b border-stone-200/80 bg-[#faf9f6]">
      <div className="mx-auto w-full max-w-[1920px] px-8 py-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigateWith(selectedDistrict, queryText);
          }}
          className="mx-auto flex w-full max-w-4xl items-center rounded-full border border-stone-200/90 bg-white p-1.5 shadow-[0_2px_10px_rgba(24,24,27,0.05)] transition-all focus-within:border-stone-400 focus-within:shadow-[0_4px_16px_rgba(27,58,47,0.08)]"
        >
          {/* Chọn Quận */}
          <div className="w-[225px] shrink-0">
            <Select
              value={selectedDistrict}
              onValueChange={(val) => {
                setSelectedDistrict(val);
                navigateWith(val, queryText);
              }}
            >
              <SelectTrigger
                aria-label="Chọn khu vực quận"
                className="h-10 w-full rounded-full border-0 bg-transparent px-3.5 text-sm font-medium text-stone-800 shadow-none transition-colors hover:bg-stone-50 focus:ring-0 focus:ring-offset-0"
              >
                <div className="flex items-center gap-2 truncate">
                  <MapPin
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-[#1B3A2F]"
                  />
                  <SelectValue placeholder="Tất cả quận" />
                </div>
              </SelectTrigger>
              <SelectContent className="z-[100] border-stone-200 bg-white shadow-lg">
                <SelectItem value="all">Tất cả quận (Hà Nội)</SelectItem>
                {HANOI_DISTRICTS.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <span
            aria-hidden="true"
            className="mx-1 h-6 w-px shrink-0 bg-stone-200"
          />

          {/* Ô tìm kiếm từ khóa */}
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
            />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Tìm theo phố, ngõ (VD: 285 Đội Cấn), tòa nhà, mã HR..."
              aria-label="Tìm theo phố, ngõ, tòa nhà hoặc mã HR"
              className="h-10 w-full bg-transparent pl-9 pr-9 text-sm text-stone-900 placeholder:text-stone-400 outline-none"
            />
            {queryText && (
              <button
                type="button"
                onClick={() => {
                  setQueryText("");
                  navigateWith(selectedDistrict, "");
                }}
                aria-label="Xóa từ khóa"
                className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[#1B3A2F] px-5 text-sm font-semibold text-white transition-all hover:bg-[#142c24] active:scale-[0.98] disabled:opacity-60"
          >
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            <span>Tìm kiếm</span>
          </button>
        </form>
      </div>
    </div>
  );
}
