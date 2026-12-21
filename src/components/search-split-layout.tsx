"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Columns2, LayoutGrid, Map, SlidersHorizontal } from "lucide-react";
import ApartmentCard from "@/components/apartment-card";
import type { Apartment } from "@/lib/types";
import type { SearchViewMode } from "@/lib/districts";
import { cn } from "@/lib/utils";

const SearchSplitMap = dynamic(() => import("@/components/search-split-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[380px] items-center justify-center rounded-2xl border border-stone-200 bg-[#F7F8F5] text-sm font-medium text-stone-500">
      Đang tải bản đồ khu vực Hà Nội...
    </div>
  ),
});

interface SearchSplitLayoutProps {
  apartments: Apartment[];
  initialViewMode?: SearchViewMode;
  emptyNode: React.ReactNode;
  sidebarNode?: React.ReactNode;
  headingNode?: React.ReactNode;
  filterTagsNode?: React.ReactNode;
  afterContentNode?: React.ReactNode;
}

const VIEW_MODES: Array<{
  value: SearchViewMode;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { value: "grid", label: "Lưới", icon: LayoutGrid },
  { value: "split", label: "Song song", icon: Columns2 },
  { value: "map", label: "Bản đồ", icon: Map },
];

export default function SearchSplitLayout({
  apartments,
  initialViewMode = "grid",
  emptyNode,
  sidebarNode,
  headingNode,
  filterTagsNode,
  afterContentNode,
}: SearchSplitLayoutProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [viewMode, setViewMode] = useState<SearchViewMode>(initialViewMode);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [showSidebar, setShowSidebar] = useState<boolean>(
    initialViewMode !== "map",
  );

  // Sync with URL changes (e.g., clicking "Bản đồ" in Header while already on /tim-kiem)
  useEffect(() => {
    const raw = searchParams.get("view");
    const next: SearchViewMode =
      raw === "map" ? "map" : raw === "split" ? "split" : "grid";
    setViewMode((prev) => {
      if (prev !== next) {
        setShowSidebar(next !== "map");
      }
      return next;
    });
  }, [searchParams]);

  const handleChangeView = (next: SearchViewMode) => {
    setViewMode(next);
    if (next === "map") {
      setShowSidebar(false);
    } else if (viewMode === "map") {
      setShowSidebar(true);
    }
    const params = new URLSearchParams(searchParams.toString());
    if (next === "grid") {
      params.delete("view");
    } else {
      params.set("view", next);
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const sidebarVisibleDesktop = Boolean(sidebarNode) && showSidebar;

  return (
    <div
      className={cn(
        "grid grid-cols-1 gap-6",
        sidebarVisibleDesktop && "lg:grid-cols-[288px_minmax(0,1fr)] xl:gap-8",
      )}
    >
      {/* Sidebar lọc dọc bên trái trên desktop (lg+) */}
      {sidebarVisibleDesktop && (
        <aside className="hidden lg:block">
          <div className="sticky top-[calc(var(--site-header-height)+1rem)] max-h-[calc(100dvh-var(--site-header-height)-2rem)] overflow-x-hidden overflow-y-auto rounded-2xl border border-stone-200/80 bg-[#faf9f6] p-4">
            {sidebarNode}
          </div>
        </aside>
      )}

      <div className="min-w-0">
        {headingNode}

        {/* Thanh chuyển 3 chế độ xem + nút ẩn/hiện Sidebar lọc trên desktop */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            {sidebarNode && (
              <button
                type="button"
                onClick={() => setShowSidebar((prev) => !prev)}
                className={cn(
                  "hidden lg:inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                  showSidebar
                    ? "border-[#2D4A3E]/30 bg-[#F3F6F4] text-[#2D4A3E] hover:bg-[#e7efe9]"
                    : "border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50",
                )}
                aria-pressed={showSidebar}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{showSidebar ? "Ẩn bộ lọc" : "Hiện bộ lọc"}</span>
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Chế độ xem kết quả"
            className="inline-flex items-center rounded-full border border-stone-200 bg-[#F7F8F5] p-0.5 text-xs font-semibold"
          >
            {VIEW_MODES.map((mode) => {
              const Icon = mode.icon;
              const isActive = viewMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  onClick={() => handleChangeView(mode.value)}
                  aria-pressed={isActive}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors sm:px-3.5",
                    isActive
                      ? "bg-[#2D4A3E] text-white shadow-sm"
                      : "text-stone-600 hover:text-[#1E332A]",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="whitespace-nowrap">{mode.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {filterTagsNode}

        {/* Chế độ 1: Lưới */}
        {viewMode === "grid" && (
          <div>
            {apartments.length > 0 ? (
              <div
                className={cn(
                  "grid grid-cols-1 gap-5 sm:grid-cols-2 xl:gap-6",
                  sidebarVisibleDesktop
                    ? "lg:grid-cols-3 2xl:grid-cols-4"
                    : "lg:grid-cols-3 xl:grid-cols-4",
                )}
              >
                {apartments.map((apartment, index) => (
                  <ApartmentCard
                    key={apartment.id}
                    apartment={apartment}
                    imagePriority={index < 2}
                  />
                ))}
              </div>
            ) : (
              emptyNode
            )}
          </div>
        )}

        {/* Chế độ 2: Song song (Split-View) */}
        {viewMode === "split" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,56%)_minmax(0,44%)] xl:gap-6">
            {/* Bản đồ hiển thị gọn phía trên trên mobile, Sticky bên phải trên desktop */}
            <aside className="order-1 min-w-0 lg:order-2">
              <div className="h-[340px] lg:sticky lg:top-[calc(var(--site-header-height)+1rem)] lg:h-[calc(100dvh-var(--site-header-height)-2rem)]">
                <SearchSplitMap
                  apartments={apartments}
                  activeId={activeId}
                  onSelectApartment={setActiveId}
                />
              </div>
            </aside>

            <div className="order-2 min-w-0 lg:order-1">
              {apartments.length > 0 ? (
                <div
                  className={cn(
                    "grid grid-cols-1 gap-5 sm:grid-cols-2",
                    sidebarVisibleDesktop
                      ? "lg:grid-cols-1 xl:grid-cols-2"
                      : "lg:grid-cols-2 2xl:grid-cols-3",
                  )}
                >
                  {apartments.map((apartment, index) => (
                    <div
                      key={apartment.id}
                      onMouseEnter={() => setActiveId(apartment.id)}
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
          </div>
        )}

        {/* Chế độ 3: Bản đồ toàn khung */}
        {viewMode === "map" && (
          <div className="h-[calc(100dvh-var(--site-header-height)-11rem)] min-h-[500px] w-full">
            <SearchSplitMap
              apartments={apartments}
              activeId={activeId}
              onSelectApartment={setActiveId}
            />
          </div>
        )}

        {afterContentNode}
      </div>
    </div>
  );
}
