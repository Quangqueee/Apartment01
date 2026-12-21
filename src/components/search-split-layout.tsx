"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { List, Map } from "lucide-react";
import ApartmentCard from "@/components/apartment-card";
import type { Apartment } from "@/lib/types";
import { cn } from "@/lib/utils";

const SearchSplitMap = dynamic(() => import("@/components/search-split-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[420px] items-center justify-center rounded-2xl border border-stone-200 bg-[#F7F8F5] text-sm font-medium text-stone-500">
      Đang hiển thị bản đồ khu vực Hà Nội...
    </div>
  ),
});

interface SearchSplitLayoutProps {
  apartments: Apartment[];
  initialViewMode?: "list" | "map";
  emptyNode: React.ReactNode;
}

export default function SearchSplitLayout({
  apartments,
  initialViewMode = "list",
  emptyNode,
}: SearchSplitLayoutProps) {
  const [activeId, setActiveId] = useState<string | null>(
    apartments[0]?.id ?? null,
  );
  const [mobileView, setMobileView] = useState<"list" | "map">(initialViewMode);

  return (
    <div className="space-y-4">
      {/* Nút chuyển Danh sách / Bản đồ trên Mobile */}
      <div className="flex items-center justify-end lg:hidden">
        <div className="inline-flex rounded-full border border-stone-200 bg-[#F7F8F5] p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setMobileView("list")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition-colors",
              mobileView === "list"
                ? "bg-[#2D4A3E] text-white"
                : "text-stone-600 hover:text-[#1E332A]",
            )}
          >
            <List className="h-3.5 w-3.5" />
            Danh sách
          </button>
          <button
            type="button"
            onClick={() => setMobileView("map")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition-colors",
              mobileView === "map"
                ? "bg-[#2D4A3E] text-white"
                : "text-stone-600 hover:text-[#1E332A]",
            )}
          >
            <Map className="h-3.5 w-3.5" />
            Bản đồ giá
          </button>
        </div>
      </div>

      {/* Bố cục Split-View chuẩn Baymard: Danh sách trái + Bản đồ ghim giá Sticky phải */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,58%)_minmax(0,42%)] xl:gap-6">
        <div className={cn("min-w-0", mobileView === "map" && "hidden lg:block")}>
          {apartments.length > 0 ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-2 2xl:grid-cols-3">
              {apartments.map((apartment, index) => (
                <div
                  key={apartment.id}
                  onMouseEnter={() => setActiveId(apartment.id)}
                  onFocus={() => setActiveId(apartment.id)}
                  className={cn(
                    "rounded-2xl transition-shadow",
                    activeId === apartment.id && "ring-2 ring-[#CDA533]/70",
                  )}
                >
                  <ApartmentCard
                    apartment={apartment}
                    imagePriority={index < 2}
                  />
                </div>
              ))}
            </div>
          ) : (
            emptyNode
          )}
        </div>

        <aside
          className={cn(
            "min-w-0",
            mobileView === "list" && "hidden lg:block",
          )}
        >
          <div className="h-[520px] lg:sticky lg:top-[calc(var(--site-header-height)+1rem)] lg:h-[calc(100dvh-var(--site-header-height)-2rem)]">
            <SearchSplitMap
              apartments={apartments}
              activeId={activeId}
              onSelectApartment={setActiveId}
            />
          </div>
        </aside>
      </div>
    </div>
  );
}
