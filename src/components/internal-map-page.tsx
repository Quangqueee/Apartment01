"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import DistrictMultiSelect from "@/components/district-multi-select";
import SearchSidebar from "@/components/search-sidebar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ROOM_TYPES } from "@/lib/constants";
import {
  filterMapPinsInMemory,
  readMapPinsCache,
  touchMapPinsCacheSyncedAt,
  updateMapPinCoordsInCache,
  writeMapPinsCache,
} from "@/lib/map-pins-cache";
import { canAccessInternalMap } from "@/lib/rbac";
import {
  parseDistrictParam,
  serializeDistrictParam,
} from "@/lib/districts";
import { normalizeAvailabilityFilter } from "@/lib/apartment-availability";
import {
  parsePriceInput,
  parsePriceRange,
  PRICE_FILTER_MIN,
  serializePriceRange,
} from "@/lib/price-range";
import type { MapApartmentPin } from "@/lib/types";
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
    <div className="flex h-full w-full items-center justify-center bg-[#F7F8F5] text-sm font-medium text-stone-500">
      Đang tải bản đồ khu vực Hà Nội...
    </div>
  ),
});

const FILTER_PARAM_KEYS = [
  "query",
  "district",
  "category",
  "price",
  "roomType",
  "available",
] as const;

const PRICE_PRESETS = [
  { label: "Tất cả giá", value: "" },
  { label: "Dưới 6tr", value: "0-6" },
  { label: "6 – 10tr", value: "6-10" },
  { label: "10 – 15tr", value: "10-15" },
  { label: "Trên 15tr", value: "15-" },
] as const;

function formatPriceChipLabel(priceParam: string): string {
  if (!priceParam.trim()) return "Giá";
  const { min, max } = parsePriceRange(priceParam);
  if (min <= PRICE_FILTER_MIN && max === null) return "Giá";
  if (min <= PRICE_FILTER_MIN && max !== null) return `≤ ${max}tr`;
  if (max === null) return `≥ ${min}tr`;
  return `${min}–${max}tr`;
}

export default function InternalMapPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, userData, loading: authLoading } = useAuth();
  const canUseMap = canAccessInternalMap(userData);

  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [priceOpen, setPriceOpen] = useState(false);
  const [roomOpen, setRoomOpen] = useState(false);
  const [minPriceDraft, setMinPriceDraft] = useState("");
  const [maxPriceDraft, setMaxPriceDraft] = useState("");

  const [activeId, setActiveId] = useState<string | null>(null);
  const [allMapPins, setAllMapPins] = useState<MapApartmentPin[]>([]);
  const [mapSyncedAt, setMapSyncedAt] = useState<number | null>(null);
  const [mapSyncing, setMapSyncing] = useState(false);
  const [mapPrefs, setMapPrefs] = useState<InternalMapViewPrefs>(
    DEFAULT_INTERNAL_MAP_PREFS,
  );
  const mapVersionRef = useRef<string | null>(null);
  const mapSyncAbortRef = useRef<AbortController | null>(null);
  const mapHydratedRef = useRef(false);

  useEffect(() => {
    setMapPrefs(loadInternalMapPrefs());
  }, []);

  const handleMapPrefsChange = useCallback((next: InternalMapViewPrefs) => {
    setMapPrefs(next);
    saveInternalMapPrefs(next);
  }, []);

  const selectedDistricts = useMemo(
    () => parseDistrictParam(searchParams.getAll("district")),
    [searchParams],
  );
  const categories = useMemo(
    () =>
      (searchParams.get("category") || "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    [searchParams],
  );
  const roomTypes = useMemo(
    () =>
      (searchParams.get("roomType") || "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    [searchParams],
  );
  const priceParam = searchParams.get("price") || "";
  const urlPrice = useMemo(() => parsePriceRange(priceParam), [priceParam]);
  const hasPrice =
    priceParam.trim() !== "" &&
    (urlPrice.min > PRICE_FILTER_MIN || urlPrice.max !== null);
  const availability = normalizeAvailabilityFilter(
    searchParams.get("available"),
  );
  const hasAvailability = availability !== "any";

  const filterCount =
    categories.length +
    selectedDistricts.length +
    roomTypes.length +
    (hasPrice ? 1 : 0) +
    (hasAvailability ? 1 : 0);

  const backToSearchHref = useMemo(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("view");
    const qs = params.toString();
    return qs ? `/tim-kiem?${qs}` : "/tim-kiem";
  }, [searchParams]);

  const mapFilterQueryString = useMemo(() => {
    const params = new URLSearchParams();
    for (const key of FILTER_PARAM_KEYS) {
      const value =
        key === "district"
          ? serializeDistrictParam(selectedDistricts) || ""
          : searchParams.getAll(key).filter(Boolean).join(",");
      if (value) params.set(key, value);
    }
    return params.toString();
  }, [searchParams, selectedDistricts]);

  useEffect(() => {
    if (!priceOpen) return;
    setMinPriceDraft(
      urlPrice.min > PRICE_FILTER_MIN ? String(urlPrice.min) : "",
    );
    setMaxPriceDraft(urlPrice.max !== null ? String(urlPrice.max) : "");
  }, [priceOpen, urlPrice]);

  // Redirect unauthorized users cleanly back to /tim-kiem preserving filter params
  useEffect(() => {
    if (authLoading) return;
    if (!user || !canUseMap) {
      router.replace(backToSearchHref);
    }
  }, [authLoading, user, canUseMap, router, backToSearchHref]);

  const replaceParams = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("view");
      params.delete("page");
      params.delete("cursor");
      params.delete("before");
      mutate(params);
      const qs = params.toString();
      router.replace(qs ? `/ban-do?${qs}` : "/ban-do", { scroll: false });
    },
    [searchParams, router],
  );

  const readJoined = useCallback(
    (key: string) =>
      searchParams.getAll(key).filter(Boolean).join(",") || undefined,
    [searchParams],
  );

  const filteredMapPins = useMemo(
    () =>
      filterMapPinsInMemory(allMapPins, {
        query: readJoined("query"),
        districts: selectedDistricts,
        category: readJoined("category"),
        priceRange: readJoined("price"),
        roomType: readJoined("roomType"),
        status: readJoined("available"),
      }),
    [allMapPins, readJoined, selectedDistricts],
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

        const nextVersion =
          typeof data.version === "string" ? data.version : "";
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

  useEffect(() => {
    if (!canUseMap || !user) return;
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
  }, [canUseMap, user, syncMapPins]);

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

  const toggleRoomType = (value: string) => {
    replaceParams((params) => {
      const next = roomTypes.includes(value)
        ? roomTypes.filter((item) => item !== value)
        : [...roomTypes, value];
      if (next.length > 0) {
        params.set("roomType", next.join(","));
      } else {
        params.delete("roomType");
      }
    });
  };

  const applyPricePreset = (value: string) => {
    replaceParams((params) => {
      if (value) params.set("price", value);
      else params.delete("price");
    });
    setPriceOpen(false);
  };

  const applyCustomPrice = () => {
    const rawMin = parsePriceInput(minPriceDraft) ?? PRICE_FILTER_MIN;
    const rawMax = parsePriceInput(maxPriceDraft);
    const min = rawMax !== null ? Math.min(rawMin, rawMax) : rawMin;
    const max = rawMax !== null ? Math.max(rawMin, rawMax) : null;
    replaceParams((params) => {
      if (min > PRICE_FILTER_MIN || max !== null) {
        params.set("price", serializePriceRange({ min, max }));
      } else {
        params.delete("price");
      }
    });
    setPriceOpen(false);
  };

  if (authLoading || !user || !canUseMap) {
    return (
      <div className="fixed inset-0 z-[70] flex h-[100dvh] w-full flex-col items-center justify-center gap-2 bg-[#F7F8F5] text-sm font-medium text-stone-600">
        <Loader2 className="h-5 w-5 animate-spin text-[#2D4A3E]" />
        <span>Đang kiểm tra quyền truy cập bản đồ...</span>
      </div>
    );
  }

  const roomChipLabel =
    roomTypes.length === 0
      ? "Loại phòng"
      : roomTypes.length === 1
        ? ROOM_TYPES.find((r) => r.value === roomTypes[0])?.label ||
          roomTypes[0]
        : `${roomTypes.length} loại phòng`;

  return (
    <div className="fixed inset-0 z-[66] flex h-[100dvh] w-full flex-col overflow-hidden bg-[#F7F8F5]">
      {/* Thanh top gọn 1 hàng nổi trên cùng */}
      <header className="shrink-0 border-b border-stone-200/80 bg-white/95 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 backdrop-blur-md">
        <div className="flex items-center gap-1.5 px-2.5">
          <Link
            href={backToSearchHref}
            aria-label="Quay lại danh sách tìm kiếm"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 text-xs font-semibold text-stone-800 shadow-sm transition-colors hover:bg-stone-50"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">Quay lại</span>
          </Link>

          {/* Thanh chip lọc nhanh cuộn ngang */}
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="shrink-0">
              <DistrictMultiSelect
                variant="topbar"
                value={selectedDistricts}
                onChange={(next) => {
                  const serialized = serializeDistrictParam(next);
                  replaceParams((params) => {
                    if (serialized) params.set("district", serialized);
                    else params.delete("district");
                  });
                }}
                className={cn(
                  "h-9 w-auto max-w-[168px] border px-2.5 text-xs font-semibold shadow-sm",
                  selectedDistricts.length > 0
                    ? "border-[#2D4A3E]/40 bg-[#F3F6F4] text-[#2D4A3E]"
                    : "border-stone-200 bg-white text-stone-700",
                )}
              />
            </div>

            <Popover open={priceOpen} onOpenChange={setPriceOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-semibold whitespace-nowrap shadow-sm transition-colors",
                    hasPrice
                      ? "border-[#2D4A3E]/40 bg-[#F3F6F4] text-[#2D4A3E]"
                      : "border-stone-200 bg-white text-stone-700",
                  )}
                >
                  <span>{formatPriceChipLabel(priceParam)}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                sideOffset={6}
                className="z-[150] w-[260px] rounded-2xl border border-stone-200 bg-white p-3 shadow-2xl"
              >
                <div className="mb-2.5 flex flex-wrap gap-1.5">
                  {PRICE_PRESETS.map((preset) => {
                    const active = priceParam === preset.value;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => applyPricePreset(preset.value)}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors",
                          active
                            ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                            : "border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100",
                        )}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    inputMode="decimal"
                    value={minPriceDraft}
                    onChange={(e) => setMinPriceDraft(e.target.value)}
                    placeholder="Từ (triệu)"
                    className="h-9 rounded-xl border border-stone-200 px-2.5 text-sm outline-none focus:border-[#2D4A3E]"
                  />
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    inputMode="decimal"
                    value={maxPriceDraft}
                    onChange={(e) => setMaxPriceDraft(e.target.value)}
                    placeholder="Đến (triệu)"
                    className="h-9 rounded-xl border border-stone-200 px-2.5 text-sm outline-none focus:border-[#2D4A3E]"
                  />
                </div>
                <button
                  type="button"
                  onClick={applyCustomPrice}
                  className="mt-2.5 h-9 w-full rounded-xl bg-[#2D4A3E] text-xs font-bold text-white transition-colors hover:bg-[#1E332A]"
                >
                  Áp dụng giá
                </button>
              </PopoverContent>
            </Popover>

            <Popover open={roomOpen} onOpenChange={setRoomOpen}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-semibold whitespace-nowrap shadow-sm transition-colors",
                    roomTypes.length > 0
                      ? "border-[#2D4A3E]/40 bg-[#F3F6F4] text-[#2D4A3E]"
                      : "border-stone-200 bg-white text-stone-700",
                  )}
                >
                  <span>{roomChipLabel}</span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                sideOffset={6}
                className="z-[150] w-[220px] rounded-2xl border border-stone-200 bg-white p-1.5 shadow-2xl"
              >
                <div className="max-h-[260px] space-y-0.5 overflow-y-auto overscroll-contain">
                  {ROOM_TYPES.map((rt) => {
                    const checked = roomTypes.includes(rt.value);
                    return (
                      <button
                        key={rt.value}
                        type="button"
                        onClick={() => toggleRoomType(rt.value)}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm transition-colors",
                          checked
                            ? "bg-[#F3F6F4] font-semibold text-[#2D4A3E]"
                            : "text-stone-700 hover:bg-stone-50",
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                            checked
                              ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                              : "border-stone-300 bg-white",
                          )}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <span className="truncate">{rt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {/* Nút mở Drawer/Bottom Sheet đầy đủ bộ lọc */}
          <button
            type="button"
            onClick={() => setFilterSheetOpen(true)}
            aria-label="Mở đầy đủ bộ lọc"
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold shadow-sm transition-colors",
              filterCount > 0
                ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                : "border-stone-200 bg-white text-stone-800 hover:bg-stone-50",
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span>{filterCount > 0 ? `Lọc (${filterCount})` : "Lọc"}</span>
          </button>
        </div>
      </header>

      {/* Vùng bản đồ full-viewport */}
      <div className="relative min-h-0 flex-1 w-full">
        <SearchSplitMap
          pins={filteredMapPins}
          loading={mapSyncing && allMapPins.length === 0}
          syncing={mapSyncing}
          lastSyncedAt={mapSyncedAt}
          onForceSync={() => void syncMapPins(true)}
          filterKey={mapFilterQueryString}
          activeId={activeId}
          onSelectApartment={setActiveId}
          onPinClick={setActiveId}
          onPinCoordsUpdated={handlePinCoordsUpdated}
          selectedDistricts={selectedDistricts}
          mapPrefs={mapPrefs}
          onMapPrefsChange={handleMapPrefsChange}
          borderless
        />
      </div>

      {/* Bottom Sheet đầy đủ bộ lọc (tái sử dụng SearchSidebar) */}
      <Sheet open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <SheetContent
          side="bottom"
          className="z-[120] flex h-auto max-h-[min(88dvh,calc(100dvh-env(safe-area-inset-top)))] flex-col gap-0 overflow-hidden rounded-t-3xl border-stone-100 bg-white px-5 pt-2 pb-0"
        >
          <div
            aria-hidden="true"
            className="mx-auto mb-1 h-1 w-10 shrink-0 rounded-full bg-stone-200"
          />
          <SheetHeader className="shrink-0 pb-2 pr-8 text-left">
            <div className="flex items-center justify-between gap-3">
              <SheetTitle className="font-headline text-xl">
                Bộ lọc bản đồ
              </SheetTitle>
              {filterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    replaceParams((params) => {
                      params.delete("category");
                      params.delete("district");
                      params.delete("price");
                      params.delete("roomType");
                      params.delete("available");
                    });
                    setFilterSheetOpen(false);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-widest text-red-600"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Xóa lọc
                </button>
              )}
            </div>
          </SheetHeader>
          <SearchSidebar
            hideQuery
            basePath="/ban-do"
            className="min-h-0 flex-1"
            onApplied={() => setFilterSheetOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}
