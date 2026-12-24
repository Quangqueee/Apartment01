"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  LayoutGrid,
  Map,
  SlidersHorizontal,
} from "lucide-react";
import ApartmentCard from "@/components/apartment-card";
import { SearchSidebarHideContext } from "@/components/search-sidebar-context";
import { useSearchDraft } from "@/components/search-draft-context";
import { useAuth } from "@/context/auth-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  filterMapPinsInMemory,
  filterPinsByViewport,
  mapPinToApartmentCardData,
  readMapPinsCache,
  sortMapPins,
  touchMapPinsCacheSyncedAt,
  updateMapPinCoordsInCache,
  writeMapPinsCache,
} from "@/lib/map-pins-cache";
import { canAccessInternalMap } from "@/lib/rbac";
import type { MapViewportBounds } from "@/components/search-split-map";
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
  paginationNode?: React.ReactNode;
  afterContentNode?: React.ReactNode;
}

const SPLIT_LIST_PAGE_SIZE = 12;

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
  paginationNode,
  afterContentNode,
}: SearchSplitLayoutProps) {
  const router = useRouter();
  const pathname = usePathname();
  const sharedDraft = useSearchDraft();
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
  const [viewport, setViewport] = useState<MapViewportBounds | null>(null);
  const [viewportFilterOn, setViewportFilterOn] = useState(true);
  const [splitPage, setSplitPage] = useState(1);
  const viewportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasViewportRef = useRef(false);
  const pendingScrollIdRef = useRef<string | null>(null);
  const splitListTopRef = useRef<HTMLDivElement | null>(null);
  const [showSidebar, setShowSidebar] = useState<boolean>(
    !canUseMap || initialViewMode !== "map",
  );
  const [allMapPins, setAllMapPins] = useState<MapApartmentPin[]>([]);
  const [mapPinsLoaded, setMapPinsLoaded] = useState(false);
  const [mapSyncedAt, setMapSyncedAt] = useState<number | null>(null);
  const [mapSyncing, setMapSyncing] = useState(false);
  const [pinImagesById, setPinImagesById] = useState<Record<string, string[]>>(
    {},
  );
  const pinImagesCacheRef = useRef<globalThis.Map<string, string[]>>(
    new globalThis.Map(),
  );
  const pinImagesAbortRef = useRef<AbortController | null>(null);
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

  const handleViewportChange = useCallback((next: MapViewportBounds) => {
    const applyNext = () => {
      hasViewportRef.current = true;
      setViewport((prev) =>
        prev &&
        prev.zoom === next.zoom &&
        Math.abs(prev.south - next.south) < 1e-6 &&
        Math.abs(prev.north - next.north) < 1e-6 &&
        Math.abs(prev.west - next.west) < 1e-6 &&
        Math.abs(prev.east - next.east) < 1e-6
          ? prev
          : next,
      );
    };
    if (viewportTimerRef.current) clearTimeout(viewportTimerRef.current);
    if (!hasViewportRef.current) {
      viewportTimerRef.current = null;
      applyNext();
      return;
    }
    viewportTimerRef.current = setTimeout(() => {
      viewportTimerRef.current = null;
      applyNext();
    }, 150);
  }, []);

  useEffect(() => {
    return () => {
      if (viewportTimerRef.current) clearTimeout(viewportTimerRef.current);
    };
  }, []);

  const handleMapPrefsChange = useCallback((next: InternalMapViewPrefs) => {
    setMapPrefs(next);
    saveInternalMapPrefs(next);
  }, []);

  const handleHideSidebar = useCallback(() => {
    setShowSidebar(false);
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
      if (splitUseMapSource) {
        const idx = splitViewportPins.findIndex((pin) => pin.id === id);
        if (idx >= 0) {
          const targetPage = Math.floor(idx / SPLIT_LIST_PAGE_SIZE) + 1;
          if (targetPage !== safeSplitPage) {
            pendingScrollIdRef.current = id;
            setSplitPage(targetPage);
            return;
          }
        }
      }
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
          setMapPinsLoaded(true);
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
          setMapPinsLoaded(true);
          void touchMapPinsCacheSyncedAt(now);
          return;
        }

        mapVersionRef.current = nextVersion || null;
        setAllMapPins(nextPins);
        setMapPinsLoaded(true);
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
        setMapPinsLoaded(true);
        setMapSyncedAt(cached.syncedAt);
      }
      await syncMapPins(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [canUseMap, effectiveViewMode, user, syncMapPins]);

  const apartmentsById = useMemo(() => {
    const m = new globalThis.Map<string, Apartment>();
    for (const apt of apartments) m.set(apt.id, apt);
    return m;
  }, [apartments]);

  const sortParam = sharedDraft
    ? sharedDraft.activeSort
    : searchParams.get("sort");

  const areaScopedApartments = useMemo(() => {
    if (!areaFilteredIds || !canUseMap) return apartments;
    const allowed = new Set(areaFilteredIds);
    return apartments.filter((apt) => allowed.has(apt.id));
  }, [apartments, areaFilteredIds, canUseMap]);

  // Split View: đồng bộ 1-1 từ chính tập `filteredMapPins` của bản đồ (đã gộp đủ bộ lọc + vùng khoanh vẽ),
  // lọc theo khung nhìn hoàn toàn trong bộ nhớ (0 lượt đọc DB mới khi kéo/zoom).
  const pinCoordsById = useMemo(() => {
    const m = new globalThis.Map<string, [number, number]>();
    for (const pin of allMapPins) m.set(pin.id, [pin.lat, pin.lng]);
    return m;
  }, [allMapPins]);

  const areaScopedMapPins = useMemo(() => {
    const scoped =
      areaFilteredIds && canUseMap
        ? (() => {
            const allowed = new Set(areaFilteredIds);
            return filteredMapPins.filter((pin) => allowed.has(pin.id));
          })()
        : filteredMapPins;
    return sortMapPins(scoped, sortParam);
  }, [filteredMapPins, areaFilteredIds, canUseMap, sortParam]);

  const viewportActive =
    canUseMap &&
    effectiveViewMode === "split" &&
    viewportFilterOn &&
    viewport !== null;

  const splitUseMapSource = canUseMap && effectiveViewMode === "split" && mapPinsLoaded;

  useEffect(() => {
    sharedDraft?.setActiveView(effectiveViewMode);
  }, [sharedDraft, effectiveViewMode]);

  useEffect(() => {
    sharedDraft?.setSplitMapReady(splitUseMapSource);
  }, [sharedDraft, splitUseMapSource]);

  const splitPoolCount = splitUseMapSource
    ? areaScopedMapPins.length
    : areaScopedApartments.length;

  const splitViewportPins = useMemo(() => {
    if (!splitUseMapSource) return [];
    if (!viewportActive || !viewport) return areaScopedMapPins;
    return filterPinsByViewport(areaScopedMapPins, viewport);
  }, [splitUseMapSource, areaScopedMapPins, viewportActive, viewport]);

  const splitTotalCount = splitUseMapSource
    ? splitViewportPins.length
    : areaScopedApartments.length;

  const splitTotalPages = Math.max(
    1,
    Math.ceil(splitTotalCount / SPLIT_LIST_PAGE_SIZE),
  );
  const safeSplitPage = Math.min(splitPage, splitTotalPages);

  // Reset về trang 1 mỗi khi đổi khung nhìn, tắt/bật lọc khung nhìn, khoanh vùng hoặc bộ lọc.
  useEffect(() => {
    setSplitPage(1);
  }, [viewport, viewportFilterOn, areaFilteredIds, mapFilterQueryString, sortParam]);

  // Tự cuộn tới thẻ căn hộ khi người dùng bấm nốt trên bản đồ (kể cả khi thẻ nằm ở trang sau).
  useEffect(() => {
    const targetId = pendingScrollIdRef.current;
    if (!targetId) return;
    const cardEl = cardRefs.current.get(targetId);
    if (cardEl) {
      pendingScrollIdRef.current = null;
      cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [safeSplitPage, splitViewportPins]);

  const currentSplitPagePins = useMemo(() => {
    if (!splitUseMapSource) return [];
    const start = (safeSplitPage - 1) * SPLIT_LIST_PAGE_SIZE;
    return splitViewportPins.slice(start, start + SPLIT_LIST_PAGE_SIZE);
  }, [splitUseMapSource, safeSplitPage, splitViewportPins]);

  // Nạp đủ danh sách ảnh cho tối đa 12 thẻ căn hộ đang hiện ở Split View từ RAM snapshot server
  // (0 lượt đọc Firestore; lưu cache RAM phía client để không gọi lại khi quay lại vùng cũ).
  useEffect(() => {
    if (!splitUseMapSource || !user || currentSplitPagePins.length === 0) {
      return;
    }

    const missingIds: string[] = [];
    for (const pin of currentSplitPagePins) {
      if (pinImagesCacheRef.current.has(pin.id)) continue;
      const ssrApt = apartmentsById.get(pin.id);
      if (ssrApt && Array.isArray(ssrApt.imageUrls) && ssrApt.imageUrls.length > 1) {
        pinImagesCacheRef.current.set(pin.id, ssrApt.imageUrls);
        continue;
      }
      missingIds.push(pin.id);
    }

    if (missingIds.length === 0) return;

    const timer = setTimeout(() => {
      pinImagesAbortRef.current?.abort();
      const controller = new AbortController();
      pinImagesAbortRef.current = controller;

      void (async () => {
        try {
          const token = await user.getIdToken();
          if (controller.signal.aborted) return;
          const res = await fetch("/api/internal/map-pins/images", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ ids: missingIds }),
            signal: controller.signal,
          });
          if (!res.ok || controller.signal.aborted) return;
          const payload = (await res.json()) as {
            imagesById?: Record<string, string[]>;
          };
          if (controller.signal.aborted || !payload.imagesById) return;

          if (pinImagesCacheRef.current.size > 1500) {
            pinImagesCacheRef.current.clear();
          }
          const patch: Record<string, string[]> = {};
          let hasUpdates = false;
          for (const id of missingIds) {
            const urls = Array.isArray(payload.imagesById[id])
              ? payload.imagesById[id]
              : [];
            pinImagesCacheRef.current.set(id, urls);
            if (urls.length > 1) {
              patch[id] = urls;
              hasUpdates = true;
            }
          }
          if (hasUpdates) {
            setPinImagesById((prev) => ({ ...prev, ...patch }));
          }
        } catch (err) {
          if (
            controller.signal.aborted ||
            (err as { name?: string })?.name === "AbortError"
          ) {
            return;
          }
        }
      })();
    }, 100);

    return () => {
      clearTimeout(timer);
      pinImagesAbortRef.current?.abort();
    };
  }, [splitUseMapSource, user, currentSplitPagePins, apartmentsById]);

  const visibleApartments = useMemo(() => {
    if (effectiveViewMode === "split") {
      if (splitUseMapSource) {
        return currentSplitPagePins.map((pin) => {
          const baseCard = mapPinToApartmentCardData(pin, apartmentsById.get(pin.id));
          const extraImages = pinImagesById[pin.id];
          if (extraImages && extraImages.length > baseCard.imageUrls.length) {
            return { ...baseCard, imageUrls: extraImages };
          }
          return baseCard;
        });
      }
      if (!viewportActive || !viewport) return areaScopedApartments;
      return areaScopedApartments.filter((apt) => {
        const c =
          pinCoordsById.get(apt.id) ??
          (typeof apt.geo?.lat === "number" &&
          typeof apt.geo?.lng === "number" &&
          Number.isFinite(apt.geo.lat) &&
          Number.isFinite(apt.geo.lng)
            ? ([apt.geo.lat, apt.geo.lng] as [number, number])
            : undefined);
        if (!c) return false;
        return (
          c[0] >= viewport.south &&
          c[0] <= viewport.north &&
          c[1] >= viewport.west &&
          c[1] <= viewport.east
        );
      });
    }
    return areaScopedApartments;
  }, [
    effectiveViewMode,
    splitUseMapSource,
    currentSplitPagePins,
    apartmentsById,
    pinImagesById,
    viewportActive,
    viewport,
    areaScopedApartments,
    pinCoordsById,
  ]);

  const handleChangeView = (next: SearchViewMode) => {
    if (!canUseMap) return;
    const baseQuery =
      typeof window !== "undefined"
        ? window.location.search.replace(/^\?/, "")
        : searchParams.toString();
    const params = new URLSearchParams(baseQuery);
    if (sharedDraft) {
      if (sharedDraft.activeSort && sharedDraft.activeSort !== "newest") {
        params.set("sort", sharedDraft.activeSort);
      } else {
        params.delete("sort");
      }
    }
    if (next === "map" && isMobileViewport()) {
      params.delete("view");
      const qs = params.toString();
      router.push(qs ? `/ban-do?${qs}` : "/ban-do");
      return;
    }
    setViewMode(next);
    sharedDraft?.setActiveView(next);
    if (next === "map") {
      setShowSidebar(false);
    } else if (viewMode === "map") {
      setShowSidebar(true);
    }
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
            <SearchSidebarHideContext.Provider value={handleHideSidebar}>
              {sidebarNode}
            </SearchSidebarHideContext.Provider>
          </div>
        </aside>
      )}

      <div className="min-w-0">
        {headingNode}

        {/* Thanh chuyển 3 chế độ xem + nút hiện lại Sidebar lọc trên desktop khi đang ẩn */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            {sidebarNode && !showSidebar && (
              <button
                type="button"
                onClick={() => setShowSidebar(true)}
                className="hidden lg:inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-50"
                aria-pressed={false}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{isEn ? "Show filters" : "Hiện bộ lọc"}</span>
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
          <div
            className={cn(
              "transition-opacity duration-150",
              sharedDraft?.isSortPending && "opacity-70",
            )}
          >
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
                  onViewportChange={handleViewportChange}
                  hideSearchInAreaPill={viewportFilterOn}
                  selectedDistricts={selectedDistricts}
                  mapPrefs={mapPrefs}
                  onMapPrefsChange={handleMapPrefsChange}
                />
              </div>
            </aside>

            <div ref={splitListTopRef} className="order-2 min-w-0 lg:order-1">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2D4A3E]/15 bg-[#F3F6F4] px-3 py-2 text-xs text-[#1E332A]">
                <span aria-live="polite" className="font-medium tabular-nums">
                  {viewportFilterOn
                    ? isEn
                      ? `${splitTotalCount.toLocaleString("en-US")} of ${splitPoolCount.toLocaleString("en-US")} listings in map view`
                      : `${splitTotalCount.toLocaleString("vi-VN")} / ${splitPoolCount.toLocaleString("vi-VN")} căn trong khung nhìn bản đồ`
                    : isEn
                      ? `Showing all ${splitPoolCount.toLocaleString("en-US")} matching listings`
                      : `Đang hiển thị tất cả ${splitPoolCount.toLocaleString("vi-VN")} căn phù hợp`}
                </span>
                <button
                  type="button"
                  onClick={() => setViewportFilterOn((prev) => !prev)}
                  aria-pressed={viewportFilterOn}
                  className="rounded-full border border-[#2D4A3E]/30 bg-white px-3 py-1 font-semibold text-[#2D4A3E] transition-colors hover:bg-[#2D4A3E] hover:text-white"
                >
                  {viewportFilterOn
                    ? isEn
                      ? "Show all"
                      : "Bỏ lọc theo khung nhìn"
                    : isEn
                      ? "Filter by map view"
                      : "Lọc theo khung nhìn bản đồ"}
                </button>
              </div>
              {visibleApartments.length > 0 ? (
                <>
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

                  {splitUseMapSource && splitTotalPages > 1 && (
                    <nav
                      aria-label={
                        isEn
                          ? "Map view listings pagination"
                          : "Phân trang danh sách trong khung bản đồ"
                      }
                      className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-[#FAF9F6] px-3 py-2 text-xs text-stone-700"
                    >
                      <span className="tabular-nums text-stone-500">
                        {isEn
                          ? `Showing ${((safeSplitPage - 1) * SPLIT_LIST_PAGE_SIZE + 1).toLocaleString("en-US")}–${Math.min(safeSplitPage * SPLIT_LIST_PAGE_SIZE, splitTotalCount).toLocaleString("en-US")} of ${splitTotalCount.toLocaleString("en-US")}`
                          : `Hiển thị ${((safeSplitPage - 1) * SPLIT_LIST_PAGE_SIZE + 1).toLocaleString("vi-VN")}–${Math.min(safeSplitPage * SPLIT_LIST_PAGE_SIZE, splitTotalCount).toLocaleString("vi-VN")} / ${splitTotalCount.toLocaleString("vi-VN")} căn`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safeSplitPage <= 1}
                          onClick={() => {
                            setSplitPage((p) => Math.max(1, p - 1));
                            splitListTopRef.current?.scrollIntoView({
                              behavior: "smooth",
                              block: "start",
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 font-semibold text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                          <span>{isEn ? "Prev" : "Trước"}</span>
                        </button>
                        <span className="px-2 font-semibold tabular-nums text-[#1E332A]">
                          {safeSplitPage} / {splitTotalPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeSplitPage >= splitTotalPages}
                          onClick={() => {
                            setSplitPage((p) => Math.min(splitTotalPages, p + 1));
                            splitListTopRef.current?.scrollIntoView({
                              behavior: "smooth",
                              block: "start",
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1 font-semibold text-stone-700 transition-colors hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <span>{isEn ? "Next" : "Sau"}</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </nav>
                  )}
                </>
              ) : viewportActive && splitPoolCount > 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-stone-200 bg-[#FAF9F6] px-6 py-12 text-center">
                  <p className="text-sm font-semibold text-[#1E332A]">
                    {isEn
                      ? "No apartments in the current map view"
                      : "Không có căn hộ nào trong vùng bản đồ đang xem"}
                  </p>
                  <p className="max-w-sm text-xs text-stone-500">
                    {isEn
                      ? `Zoom out, pan the map, or disable map-view filtering to see all ${splitPoolCount.toLocaleString("en-US")} matching listings.`
                      : `Hãy thu nhỏ, di chuyển bản đồ hoặc bỏ lọc theo khung nhìn để xem lại toàn bộ ${splitPoolCount.toLocaleString("vi-VN")} căn phù hợp.`}
                  </p>
                  <button
                    type="button"
                    onClick={() => setViewportFilterOn(false)}
                    className="rounded-full bg-[#2D4A3E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E332A]"
                  >
                    {isEn
                      ? `Show all ${splitPoolCount.toLocaleString("en-US")} listings`
                      : `Xem tất cả ${splitPoolCount.toLocaleString("vi-VN")} căn`}
                  </button>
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

        {effectiveViewMode === "grid" && paginationNode}
        {afterContentNode}
      </div>
    </div>
  );
}
