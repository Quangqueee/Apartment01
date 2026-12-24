"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { Columns2, LayoutGrid, Map, SlidersHorizontal } from "lucide-react";
import ApartmentCard from "@/components/apartment-card";
import { useAuth } from "@/context/auth-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  filterMapPinsInMemory,
  readMapPinsCache,
  touchMapPinsCacheSyncedAt,
  updateMapPinCoordsInCache,
  writeMapPinsCache,
} from "@/lib/map-pins-cache";
import { canAccessInternalMap } from "@/lib/rbac";
import type { Apartment, MapApartmentPin } from "@/lib/types";
import {
  parseDistrictParam,
  serializeDistrictParam,
  type SearchViewMode,
} from "@/lib/districts";
import {
  DEFAULT_INTERNAL_MAP_PREFS,
  loadInternalMapPrefs,
  saveInternalMapPrefs,
  type InternalMapViewPrefs,
} from "@/lib/leaflet-openfreemap-layer";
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
  initialQueryString?: string;
  emptyNode: React.ReactNode;
  sidebarNode?: React.ReactNode;
  headingNode?: React.ReactNode;
  filterTagsNode?: React.ReactNode;
  afterContentNode?: React.ReactNode;
}

const MAP_FILTER_PARAM_KEYS = [
  "query",
  "district",
  "category",
  "price",
  "roomType",
  "available",
] as const;

const isMobileViewport = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(max-width: 767px)").matches;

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
  initialQueryString = "",
  emptyNode,
  sidebarNode,
  headingNode,
  filterTagsNode,
  afterContentNode,
}: SearchSplitLayoutProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useMemo(
    () => new URLSearchParams(initialQueryString),
    [initialQueryString],
  );
  const { user, userData } = useAuth();
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const canUseMap = canAccessInternalMap(userData);

  const [viewMode, setViewMode] = useState<SearchViewMode>(
    canUseMap ? initialViewMode : "grid",
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [areaFilteredIds, setAreaFilteredIds] = useState<string[] | null>(null);
  const [showSidebar, setShowSidebar] = useState<boolean>(
    !canUseMap || initialViewMode !== "map",
  );
  const [allMapPins, setAllMapPins] = useState<MapApartmentPin[]>([]);
  const [mapSyncedAt, setMapSyncedAt] = useState<number | null>(null);
  const [mapSyncing, setMapSyncing] = useState(false);
  const [mapPrefs, setMapPrefs] = useState<InternalMapViewPrefs>(
    DEFAULT_INTERNAL_MAP_PREFS,
  );
  const mapVersionRef = useRef<string | null>(null);
  const mapSyncAbortRef = useRef<AbortController | null>(null);
  const mapHydratedRef = useRef(false);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cardRefs = useRef<globalThis.Map<string, HTMLDivElement>>(
    new globalThis.Map(),
  );

  useEffect(() => {
    setMapPrefs(loadInternalMapPrefs());
  }, []);

  const handleMapPrefsChange = useCallback((next: InternalMapViewPrefs) => {
    setMapPrefs(next);
    saveInternalMapPrefs(next);
  }, []);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) {
        clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
    };
  }, []);

  const handleCardMouseEnter = (id: string) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null;
      setHoveredId(id);
    }, 120);
  };

  const handleCardMouseLeave = (id: string) => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredId((prev) => (prev === id ? null : prev));
  };

  const handleMapPinClick = (id: string) => {
    setActiveId(id);
    if (effectiveViewMode === "split") {
      const cardEl = cardRefs.current.get(id);
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    }
  };

  const handlePinCoordsUpdated = useCallback(
    (apartmentId: string, lat: number, lng: number) => {
      const now = Date.now();
      setAllMapPins((prev) =>
        prev.map((pin) =>
          pin.id === apartmentId ? { ...pin, lat, lng, updatedAt: now } : pin,
        ),
      );
      setMapSyncedAt(now);
      void updateMapPinCoordsInCache(apartmentId, lat, lng);
    },
    [],
  );

  // Sync with URL changes (e.g., clicking "Bản đồ" in Header while already on /tim-kiem)
  // On mobile (< md), fallback ?view=split to grid and strip view param from URL.
  useEffect(() => {
    if (!canUseMap) {
      setViewMode("grid");
      setShowSidebar(true);
      return;
    }
    const raw = searchParams.get("view");
    if (raw === "split" && isMobileViewport()) {
      setViewMode("grid");
      setShowSidebar(true);
      const params = new URLSearchParams(searchParams.toString());
      params.delete("view");
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      return;
    }
    const next: SearchViewMode =
      raw === "map" ? "map" : raw === "split" ? "split" : "grid";
    setViewMode((prev) => {
      if (prev !== next) {
        setShowSidebar(next !== "map");
      }
      return next;
    });
  }, [searchParams, canUseMap, pathname, router]);

  const effectiveViewMode: SearchViewMode = canUseMap ? viewMode : "grid";

  const readSearchParamJoined = useCallback(
    (key: string) => searchParams.getAll(key).filter(Boolean).join(",") || undefined,
    [searchParams],
  );

  const selectedDistricts = useMemo(
    () => parseDistrictParam(searchParams.getAll("district")),
    [searchParams],
  );

  const mapFilterQueryString = useMemo(() => {
    const params = new URLSearchParams();
    for (const key of MAP_FILTER_PARAM_KEYS) {
      const value =
        key === "district"
          ? serializeDistrictParam(selectedDistricts) || ""
          : searchParams.getAll(key).filter(Boolean).join(",");
      if (value) params.set(key, value);
    }
    return params.toString();
  }, [searchParams, selectedDistricts]);

  useEffect(() => {
    setAreaFilteredIds(null);
  }, [apartments, mapFilterQueryString]);

  const filteredMapPins = useMemo(
    () =>
      filterMapPinsInMemory(allMapPins, {
        query: readSearchParamJoined("query"),
        districts: selectedDistricts,
        category: readSearchParamJoined("category"),
        priceRange: readSearchParamJoined("price"),
        roomType: readSearchParamJoined("roomType"),
        status: readSearchParamJoined("available"),
      }),
    [allMapPins, readSearchParamJoined, selectedDistricts],
  );

  const syncMapPins = useCallback(
    async (force = false) => {
      if (!canUseMap || !user) return;
      mapSyncAbortRef.current?.abort();
      const controller = new AbortController();
      mapSyncAbortRef.current = controller;
      setMapSyncing(true);

      try {
        const token = await user.getIdToken();
        if (controller.signal.aborted) return;

        const currentVersion = !force ? mapVersionRef.current : null;
        const headers: HeadersInit = { Authorization: `Bearer ${token}` };
        let url = "/api/internal/map-pins";
        if (currentVersion) {
          headers["If-None-Match"] = `"${currentVersion}"`;
          url += `?version=${encodeURIComponent(currentVersion)}`;
        }

        const res = await fetch(url, { headers, signal: controller.signal });
        if (controller.signal.aborted) return;

        if (res.status === 304) {
          const now = Date.now();
          setMapSyncedAt(now);
          void touchMapPinsCacheSyncedAt(now);
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = (await res.json()) as {
          version?: string;
          pins?: MapApartmentPin[];
        };
        if (controller.signal.aborted) return;

        const nextVersion = typeof data.version === "string" ? data.version : "";
        const nextPins = Array.isArray(data.pins) ? data.pins : [];
        const now = Date.now();

        if (!force && nextVersion && nextVersion === mapVersionRef.current) {
          setMapSyncedAt(now);
          void touchMapPinsCacheSyncedAt(now);
          return;
        }

        mapVersionRef.current = nextVersion || null;
        setAllMapPins(nextPins);
        setMapSyncedAt(now);
        if (nextVersion) {
          void writeMapPinsCache({
            version: nextVersion,
            syncedAt: now,
            pins: nextPins,
          });
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err as { name?: string })?.name === "AbortError"
        ) {
          return;
        }
        console.error("Không thể đồng bộ dữ liệu bản đồ nội bộ:", err);
      } finally {
        if (mapSyncAbortRef.current === controller) {
          mapSyncAbortRef.current = null;
          setMapSyncing(false);
        }
      }
    },
    [canUseMap, user],
  );

  useEffect(() => {
    return () => {
      mapSyncAbortRef.current?.abort();
    };
  }, []);

  // Tầng 2 SWR: đọc tức thì từ IndexedDB (< 100ms), đồng thời đồng bộ ngầm qua /api/internal/map-pins
  useEffect(() => {
    if (
      !canUseMap ||
      (effectiveViewMode !== "map" && effectiveViewMode !== "split") ||
      !user
    ) {
      return;
    }
    if (mapHydratedRef.current) return;
    mapHydratedRef.current = true;

    let cancelled = false;
    void (async () => {
      const cached = await readMapPinsCache();
      if (cancelled) return;
      if (cached && cached.pins.length > 0) {
        mapVersionRef.current = cached.version;
        setAllMapPins(cached.pins);
        setMapSyncedAt(cached.syncedAt);
      }
      await syncMapPins(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [canUseMap, effectiveViewMode, user, syncMapPins]);

  const visibleApartments = useMemo(() => {
    if (!areaFilteredIds || !canUseMap) return apartments;
    const allowed = new Set(areaFilteredIds);
    return apartments.filter((apt) => allowed.has(apt.id));
  }, [apartments, areaFilteredIds, canUseMap]);

  const handleChangeView = (next: SearchViewMode) => {
    if (!canUseMap) return;
    if (next === "map" && isMobileViewport()) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("view");
      const qs = params.toString();
      router.push(qs ? `/ban-do?${qs}` : "/ban-do");
      return;
    }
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
                <span>
                  {isEn
                    ? showSidebar
                      ? "Hide filters"
                      : "Show filters"
                    : showSidebar
                      ? "Ẩn bộ lọc"
                      : "Hiện bộ lọc"}
                </span>
              </button>
            )}
          </div>

          {canUseMap && (
            <div
              role="group"
              aria-label="Chế độ xem kết quả"
              className="inline-flex items-center rounded-full border border-stone-200 bg-[#F7F8F5] p-0.5 text-xs font-semibold"
            >
              {VIEW_MODES.map((mode) => {
                const Icon = mode.icon;
                const isActive = effectiveViewMode === mode.value;
                return (
                  <button
                    key={mode.value}
                    type="button"
                    onClick={() => handleChangeView(mode.value)}
                    aria-pressed={isActive}
                    className={cn(
                      "items-center gap-1.5 rounded-full px-3 py-1.5 transition-colors sm:px-3.5",
                      mode.value === "split" ? "hidden md:inline-flex" : "inline-flex",
                      isActive
                        ? "bg-[#2D4A3E] text-white shadow-sm"
                        : "text-stone-600 hover:text-[#1E332A]",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="whitespace-nowrap">
                      {isEn
                        ? mode.value === "grid"
                          ? "Grid"
                          : mode.value === "split"
                            ? "Split"
                            : "Map"
                        : mode.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {filterTagsNode}

        {/* Chế độ 1: Lưới */}
        {effectiveViewMode === "grid" && (
          <div>
            {visibleApartments.length > 0 ? (
              <div
                className={cn(
                  "grid grid-cols-1 gap-5 sm:grid-cols-2 xl:gap-6",
                  sidebarVisibleDesktop
                    ? "lg:grid-cols-3 2xl:grid-cols-4"
                    : "lg:grid-cols-3 xl:grid-cols-4",
                )}
              >
                {visibleApartments.map((apartment, index) => (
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

        {/* Chế độ 2: Song song (Split-View) — chỉ mount cho nội bộ */}
        {canUseMap && effectiveViewMode === "split" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,56%)_minmax(0,44%)] xl:gap-6">
            {/* Bản đồ hiển thị gọn phía trên trên mobile, Sticky bên phải trên desktop */}
            <aside className="order-1 min-w-0 lg:order-2">
              <div className="h-[340px] lg:sticky lg:top-[calc(var(--site-header-height)+1rem)] lg:h-[calc(100dvh-var(--site-header-height)-2rem)]">
                <SearchSplitMap
                  pins={filteredMapPins}
                  loading={mapSyncing && allMapPins.length === 0}
                  syncing={mapSyncing}
                  lastSyncedAt={mapSyncedAt}
                  onForceSync={() => void syncMapPins(true)}
                  filterKey={mapFilterQueryString}
                  activeId={activeId}
                  hoveredId={hoveredId}
                  onSelectApartment={setActiveId}
                  onPinClick={handleMapPinClick}
                  onPinCoordsUpdated={handlePinCoordsUpdated}
                  onAreaFilterChange={setAreaFilteredIds}
                  selectedDistricts={selectedDistricts}
                  mapPrefs={mapPrefs}
                  onMapPrefsChange={handleMapPrefsChange}
                />
              </div>
            </aside>

            <div className="order-2 min-w-0 lg:order-1">
              {visibleApartments.length > 0 ? (
                <div
                  className={cn(
                    "grid grid-cols-1 gap-5 sm:grid-cols-2",
                    sidebarVisibleDesktop
                      ? "lg:grid-cols-1 xl:grid-cols-2"
                      : "lg:grid-cols-2 2xl:grid-cols-3",
                  )}
                >
                  {visibleApartments.map((apartment, index) => (
                    <div
                      key={apartment.id}
                      ref={(el) => {
                        if (el) {
                          cardRefs.current.set(apartment.id, el);
                        } else {
                          cardRefs.current.delete(apartment.id);
                        }
                      }}
                      onMouseEnter={() => handleCardMouseEnter(apartment.id)}
                      onMouseLeave={() => handleCardMouseLeave(apartment.id)}
                      className={cn(
                        "rounded-2xl transition-shadow",
                        (activeId === apartment.id || hoveredId === apartment.id) &&
                          "ring-2 ring-[#CDA533] shadow-md",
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

        {/* Chế độ 3: Bản đồ toàn khung — chỉ mount cho nội bộ */}
        {canUseMap && effectiveViewMode === "map" && (
          <div className="h-[calc(100dvh-var(--site-header-height)-11rem)] min-h-[500px] w-full">
            <SearchSplitMap
              pins={filteredMapPins}
              loading={mapSyncing && allMapPins.length === 0}
              syncing={mapSyncing}
              lastSyncedAt={mapSyncedAt}
              onForceSync={() => void syncMapPins(true)}
              filterKey={mapFilterQueryString}
              activeId={activeId}
              hoveredId={hoveredId}
              onSelectApartment={setActiveId}
              onPinClick={handleMapPinClick}
              onPinCoordsUpdated={handlePinCoordsUpdated}
              onAreaFilterChange={setAreaFilteredIds}
              selectedDistricts={selectedDistricts}
              mapPrefs={mapPrefs}
              onMapPrefsChange={handleMapPrefsChange}
            />
          </div>
        )}

        {afterContentNode}
      </div>
    </div>
  );
}
