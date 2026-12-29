"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  ChevronRight,
  Compass,
  Heart,
  LogIn,
  RefreshCw,
  Scale,
  Sparkles,
  WifiOff,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useCompare } from "@/context/compare-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  fetchFavoriteApartmentsByIds,
  removeUnavailableFavorites,
} from "@/lib/favorites-client";
import { FAVORITES_PAGE_LIMIT } from "@/lib/favorites";
import { getApartmentAvailabilityStatus } from "@/lib/apartment-availability";
import { districtPath } from "@/lib/districts";
import {
  COMPARISON_COPY,
  formatRentPrice,
  localizeDistrictName,
} from "@/lib/i18n";
import { SITE_PATHS } from "@/lib/site";
import type { Apartment } from "@/lib/types";
import { cn } from "@/lib/utils";
import ApartmentCard from "@/components/apartment-card";
import Header from "@/components/header";
import Footer from "@/components/footer";

type FavoriteSortMode = "saved" | "available" | "price-asc" | "price-desc";

const FEATURED_DISTRICTS = [
  "Tây Hồ",
  "Ba Đình",
  "Đống Đa",
  "Cầu Giấy",
  "Hai Bà Trưng",
  "Thanh Xuân",
] as const;

export default function FavoritesPage() {
  const { user, favoriteIds, favoritesReady, loading: authLoading } = useAuth();
  const { items: compareItems } = useCompare();
  const { locale, currency } = useLocaleCurrency();
  const isEn = locale === "en";

  useEffect(() => {
    document.title = isEn
      ? "Saved Apartments | Hanoi Residences"
      : "Căn hộ yêu thích | Hanoi Residences";
  }, [isEn]);

  const [favorites, setFavorites] = useState<Apartment[]>([]);
  const [transientErrorIds, setTransientErrorIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [sortMode, setSortMode] = useState<FavoriteSortMode>("saved");
  const [retryTick, setRetryTick] = useState(0);

  // Cache already-fetched apartments during this session to avoid redundant Firestore reads
  // whenever a single item is removed or auto-cleaned.
  const fetchedCacheRef = useRef<Map<string, Apartment>>(new Map());
  const cleanedIdsRef = useRef<Set<string>>(new Set());

  const targetIds = useMemo(
    () => favoriteIds.slice(0, FAVORITES_PAGE_LIMIT),
    [favoriteIds],
  );
  const targetIdsKey = useMemo(() => targetIds.join(","), [targetIds]);

  useEffect(() => {
    let cancelled = false;

    async function loadFavorites() {
      if (authLoading || !favoritesReady) return;

      const currentIds = targetIdsKey ? targetIdsKey.split(",") : [];
      if (currentIds.length === 0) {
        if (!cancelled) {
          setFavorites([]);
          setTransientErrorIds([]);
          setLoading(false);
          setRetrying(false);
        }
        return;
      }

      const idsToFetch = currentIds.filter(
        (id) =>
          !fetchedCacheRef.current.has(id) && !cleanedIdsRef.current.has(id),
      );

      // All active IDs are already cached -> render immediately with 0 Firestore reads.
      if (idsToFetch.length === 0) {
        const ordered = currentIds
          .map((id) => fetchedCacheRef.current.get(id))
          .filter((apt): apt is Apartment => Boolean(apt));
        if (!cancelled) {
          setFavorites(ordered);
          setTransientErrorIds((prev) =>
            prev.filter((id) => currentIds.includes(id)),
          );
          setLoading(false);
          setRetrying(false);
        }
        return;
      }

      try {
        const result = await fetchFavoriteApartmentsByIds(idsToFetch);
        if (cancelled) return;

        for (const apt of result.apartments) {
          fetchedCacheRef.current.set(apt.id, apt);
        }

        const unavailableSet = new Set(result.confirmedUnavailableIds);
        if (result.confirmedUnavailableIds.length > 0) {
          for (const badId of result.confirmedUnavailableIds) {
            cleanedIdsRef.current.add(badId);
            fetchedCacheRef.current.delete(badId);
          }
          // Silently auto-clean confirmed-unavailable apartments in storage/Firestore
          // so the page count and navigation heart badge stay strictly accurate.
          void removeUnavailableFavorites(
            user,
            result.confirmedUnavailableIds,
          ).catch((error) => {
            console.warn("removeUnavailableFavorites:", error);
          });
        }

        const ordered = currentIds
          .filter((id) => !unavailableSet.has(id))
          .map((id) => fetchedCacheRef.current.get(id))
          .filter((apt): apt is Apartment => Boolean(apt));

        setFavorites(ordered);
        setTransientErrorIds(result.transientErrorIds);
      } catch (err) {
        if (cancelled) return;
        console.warn("Tạm thời không tải được danh sách yêu thích:", err);
        const ordered = currentIds
          .map((id) => fetchedCacheRef.current.get(id))
          .filter((apt): apt is Apartment => Boolean(apt));
        setFavorites(ordered);
        setTransientErrorIds(idsToFetch);
      } finally {
        if (!cancelled) {
          setLoading(false);
          setRetrying(false);
        }
      }
    }

    void loadFavorites();
    return () => {
      cancelled = true;
    };
  }, [targetIdsKey, favoritesReady, authLoading, user, retryTick]);

  const handleRetryTransient = useCallback(() => {
    setRetrying(true);
    setRetryTick((n) => n + 1);
  }, []);

  const handleFavoriteToggle = useCallback(
    (apartmentId: string, nextIsFavorited: boolean) => {
      if (!nextIsFavorited) {
        setFavorites((prev) => prev.filter((item) => item.id !== apartmentId));
        return;
      }
      const cached = fetchedCacheRef.current.get(apartmentId);
      if (cached) {
        setFavorites((prev) =>
          prev.some((item) => item.id === apartmentId)
            ? prev
            : [cached, ...prev],
        );
      }
    },
    [],
  );

  const sortedFavorites = useMemo(() => {
    const list = [...favorites];
    if (sortMode === "price-asc") {
      return list.sort((a, b) => {
        const pa = Number(a.price) > 0 ? Number(a.price) : Number.MAX_SAFE_INTEGER;
        const pb = Number(b.price) > 0 ? Number(b.price) : Number.MAX_SAFE_INTEGER;
        return pa - pb;
      });
    }
    if (sortMode === "price-desc") {
      return list.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
    }
    if (sortMode === "available") {
      const rank = (apt: Apartment) => {
        const status = getApartmentAvailabilityStatus(apt);
        if (status.state === "available") return 0;
        if (status.isFutureExpected) return 1;
        if (status.state === "unconfirmed") return 2;
        return 3;
      };
      return list.sort((a, b) => rank(a) - rank(b));
    }
    return list;
  }, [favorites, sortMode]);

  const stats = useMemo(() => {
    const availableCount = favorites.filter(
      (apt) => getApartmentAvailabilityStatus(apt).state === "available",
    ).length;
    const validPrices = favorites
      .map((apt) => Number(apt.price))
      .filter((p) => Number.isFinite(p) && p > 0);
    const minPrice = validPrices.length > 0 ? Math.min(...validPrices) : null;
    const maxPrice = validPrices.length > 0 ? Math.max(...validPrices) : null;
    return { availableCount, minPrice, maxPrice };
  }, [favorites]);

  const priceRangeDisplay = useMemo(() => {
    if (stats.minPrice === null || stats.maxPrice === null) {
      return isEn ? "Contact for pricing" : "Giá thỏa thuận";
    }
    const minLabel = formatRentPrice(stats.minPrice, currency, locale);
    const maxLabel = formatRentPrice(stats.maxPrice, currency, locale);
    const suffix = isEn ? "/mo" : "/tháng";
    if (stats.minPrice === stats.maxPrice) {
      return `${minLabel}${suffix}`;
    }
    return `${minLabel} – ${maxLabel}${suffix}`;
  }, [stats.minPrice, stats.maxPrice, currency, locale, isEn]);

  const isInitializing = authLoading || !favoritesReady || loading;

  const sortOptions: { value: FavoriteSortMode; label: string }[] = [
    { value: "saved", label: isEn ? "Recently saved" : "Mới lưu" },
    { value: "available", label: isEn ? "Available first" : "Còn trống trước" },
    { value: "price-asc", label: isEn ? "Price: Low to high" : "Giá tăng dần" },
    { value: "price-desc", label: isEn ? "Price: High to low" : "Giá giảm dần" },
  ];

  const containerClass =
    "mx-auto w-full max-w-[1440px] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] sm:px-6 lg:px-8";

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip bg-[#FAFBF9]">
      <Header />

      <main className="flex-1">
        {/* Top Hero Banner — Brand Forest Green & Brass Gold accents on clean light surface */}
        <section className="relative overflow-hidden border-b border-stone-200/80 bg-gradient-to-b from-[#EFF4F1] via-[#F7F9F7] to-[#FAFBF9]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#CDA533]/12 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -left-20 bottom-0 h-56 w-56 rounded-full bg-[#2D4A3E]/8 blur-3xl"
          />

          <div
            className={cn(
              containerClass,
              "relative py-6 sm:py-8 lg:py-10",
            )}
          >
            {/* Breadcrumb */}
            <nav
              aria-label="Breadcrumb"
              className="mb-4 flex items-center gap-1.5 text-xs font-medium text-stone-500"
            >
              <Link
                href="/"
                className="inline-flex min-h-[32px] items-center transition-colors hover:text-[#2D4A3E]"
              >
                {isEn ? "Home" : "Trang chủ"}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />
              <span className="font-semibold text-[#1E332A]">
                {isEn ? "Saved Apartments" : "Yêu thích"}
              </span>
            </nav>

            {/* Title & Actions Row */}
            <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl space-y-2">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[#CDA533]/35 bg-white/90 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#2D4A3E] shadow-2xs">
                  <Heart
                    className="h-3.5 w-3.5 fill-[#CDA533] text-[#CDA533]"
                    aria-hidden="true"
                  />
                  <span>
                    {isEn ? "Personal Shortlist" : "Bộ sưu tập cá nhân"}
                  </span>
                </div>

                <h1 className="font-headline text-2xl font-bold tracking-tight text-[#1E332A] sm:text-3xl lg:text-4xl">
                  {isEn ? "Saved Apartments" : "Căn hộ yêu thích"}
                </h1>

                <p className="text-sm leading-relaxed text-stone-600 sm:text-[15px]">
                  {isEn
                    ? "Keep track of your favorite Hanoi apartments, compare transparent monthly rents, and book free viewings anytime."
                    : "Theo dõi các căn hộ bạn quan tâm tại Hà Nội, đối chiếu giá thuê minh bạch và đặt lịch xem nhà miễn phí bất cứ lúc nào."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {compareItems.length > 0 && (
                  <Link
                    href="/so-sanh"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#2D4A3E]/25 bg-white px-4 py-2 text-xs font-bold text-[#1E332A] shadow-2xs transition-colors hover:border-[#CDA533] hover:bg-[#FAF7EE] sm:text-sm"
                  >
                    <Scale className="h-4 w-4 text-[#2D4A3E]" />
                    <span>
                      {isEn
                        ? `Compare (${compareItems.length})`
                        : `So sánh (${compareItems.length})`}
                    </span>
                  </Link>
                )}

                <Link
                  href={SITE_PATHS.search}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#2D4A3E] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#1E332A] sm:text-sm"
                >
                  <Compass className="h-4 w-4 text-[#F1D47E]" />
                  <span>
                    {isEn ? "Explore more listings" : "Khám phá thêm căn hộ"}
                  </span>
                </Link>
              </div>
            </div>

            {/* Balanced Stats & Sort Bar */}
            {!isInitializing && favorites.length > 0 && (
              <div className="mt-6 rounded-2xl border border-stone-200/90 bg-white/95 p-3.5 shadow-[0_4px_20px_rgba(30,51,42,0.04)] backdrop-blur-xs sm:p-4">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  {/* Metric pills */}
                  <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
                    <div className="flex items-center gap-2.5 rounded-xl bg-[#F4F7F5] px-3.5 py-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2D4A3E] text-[#F1D47E]">
                        <Building2 className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-stone-500">
                          {isEn ? "Saved" : "Đã lưu"}
                        </p>
                        <p className="truncate text-sm font-extrabold tabular-nums text-[#1E332A]">
                          {favorites.length}{" "}
                          <span className="font-semibold text-stone-600">
                            {isEn
                              ? favorites.length === 1
                                ? "unit"
                                : "units"
                              : "căn hộ"}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 rounded-xl bg-[#F4F7F5] px-3.5 py-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-700/12 text-emerald-700">
                        <CheckCircle2 className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-[11px] font-semibold text-stone-500">
                          {isEn ? "Available" : "Còn trống"}
                        </p>
                        <p className="truncate text-sm font-extrabold tabular-nums text-[#1E332A]">
                          {stats.availableCount}{" "}
                          <span className="font-semibold text-stone-600">
                            {isEn ? "ready" : "căn"}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="col-span-2 flex items-center gap-2.5 rounded-xl bg-[#FAF7EE] px-3.5 py-2.5 sm:col-span-1">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#CDA533]/20 text-[#9A7818]">
                        <Sparkles className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-stone-500">
                          {isEn
                            ? `Rent range (${currency})`
                            : `Khoảng giá (${currency})`}
                        </p>
                        <p className="truncate text-sm font-extrabold tabular-nums text-[#1E332A]">
                          {priceRangeDisplay}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Sort control */}
                  <div className="flex items-center justify-between gap-2 border-t border-stone-100 pt-3 lg:justify-end lg:border-t-0 lg:pt-0">
                    <label
                      htmlFor="favorites-sort-select"
                      className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-stone-500"
                    >
                      <ArrowUpDown className="h-3.5 w-3.5 text-[#2D4A3E]" />
                      <span>{isEn ? "Sort by" : "Sắp xếp"}</span>
                    </label>
                    <select
                      id="favorites-sort-select"
                      value={sortMode}
                      onChange={(e) =>
                        setSortMode(e.target.value as FavoriteSortMode)
                      }
                      className="min-h-[42px] rounded-xl border border-stone-200 bg-[#FAFBF9] px-3.5 py-2 text-xs font-bold text-[#1E332A] outline-none transition-colors focus:border-[#CDA533] sm:text-sm"
                    >
                      {sortOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Main Content Area */}
        <section
          className={cn(
            containerClass,
            "py-6 pb-16 sm:py-8 sm:pb-20 lg:py-10",
          )}
        >
          {/* Offline / transient network retry banner when some cards loaded and others could not */}
          {!isInitializing &&
            transientErrorIds.length > 0 &&
            favorites.length > 0 && (
              <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3.5 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="flex items-start gap-3 sm:items-center">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800 sm:mt-0">
                    <WifiOff className="h-4 w-4" />
                  </div>
                  <p className="leading-relaxed">
                    {isEn
                      ? "Unable to refresh some saved apartments right now due to a temporary connection issue. Your saved list is safely preserved."
                      : "Tạm thời chưa thể kết nối để tải đầy đủ một số căn hộ đã lưu. Danh sách yêu thích của bạn vẫn được giữ nguyên an toàn."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleRetryTransient}
                  disabled={retrying}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#1E332A] disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw
                    className={cn("h-3.5 w-3.5", retrying && "animate-spin")}
                  />
                  <span>{isEn ? "Try again" : "Thử lại"}</span>
                </button>
              </div>
            )}

          {/* Guest local-storage sync prompt */}
          {!isInitializing && !user && favorites.length > 0 && (
            <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-[#CDA533]/35 bg-[#FAF7EE] px-4 py-3.5 text-sm text-stone-700 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="flex items-start gap-3 sm:items-center">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#CDA533]/18 text-[#9A7818] sm:mt-0">
                  <Heart className="h-4 w-4" />
                </div>
                <span className="leading-relaxed">
                  {isEn
                    ? "These apartments are currently saved on this device. Sign in to sync your shortlist across all your devices."
                    : "Các căn hộ đang được lưu tạm trên thiết bị này. Đăng nhập để đồng bộ danh sách yêu thích lên mọi thiết bị."}
                </span>
              </div>
              <Link
                href="/login?redirect=/favorites"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#1E332A] whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5 text-[#F1D47E]" />
                <span>{isEn ? "Sign in to sync" : "Đăng nhập đồng bộ"}</span>
              </Link>
            </div>
          )}

          {/* Loading Skeleton Grid */}
          {isInitializing ? (
            <div
              aria-busy="true"
              aria-label={
                isEn ? "Loading saved apartments" : "Đang tải căn hộ yêu thích"
              }
              className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:gap-7"
            >
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white shadow-2xs"
                >
                  <div className="aspect-[4/3] w-full animate-pulse bg-stone-200/80" />
                  <div className="space-y-3 p-4">
                    <div className="h-5 w-4/5 animate-pulse rounded-md bg-stone-200/80" />
                    <div className="h-4 w-2/3 animate-pulse rounded-md bg-stone-100" />
                    <div className="flex items-center justify-between pt-2">
                      <div className="h-6 w-28 animate-pulse rounded-md bg-stone-200/80" />
                      <div className="h-8 w-20 animate-pulse rounded-full bg-stone-100" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : favorites.length === 0 && transientErrorIds.length > 0 ? (
            /* Offline / Temporary Network Error State — preserves saved IDs without showing "empty" */
            <div className="mx-auto max-w-2xl rounded-3xl border border-amber-200/90 bg-white px-5 py-12 text-center shadow-[0_8px_30px_rgba(30,51,42,0.04)] sm:px-10 sm:py-16">
              <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-amber-100/80 ring-8 ring-amber-50">
                <WifiOff
                  className="h-9 w-9 text-amber-800"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </div>

              <h2 className="font-headline text-xl font-bold tracking-tight text-[#1E332A] sm:text-2xl">
                {isEn
                  ? "Connection temporarily unavailable"
                  : "Tạm thời chưa có kết nối mạng"}
              </h2>
              <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-stone-600">
                {isEn
                  ? `We couldn't load your ${transientErrorIds.length} saved apartment${transientErrorIds.length === 1 ? "" : "s"} right now. Nothing was removed — reconnect and tap Try again.`
                  : `Chưa thể tải ${transientErrorIds.length} căn hộ bạn đã lưu lúc này. Danh sách của bạn vẫn được giữ nguyên — hãy kiểm tra mạng và bấm Thử lại.`}
              </p>

              <div className="mt-7 flex justify-center">
                <button
                  type="button"
                  onClick={handleRetryTransient}
                  disabled={retrying}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#2D4A3E] px-7 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#1E332A] disabled:opacity-60"
                >
                  <RefreshCw
                    className={cn("h-4 w-4 text-[#F1D47E]", retrying && "animate-spin")}
                  />
                  <span>{isEn ? "Try again" : "Thử lại"}</span>
                </button>
              </div>
            </div>
          ) : favorites.length === 0 ? (
            /* Refined Empty State */
            <div className="mx-auto max-w-2xl rounded-3xl border border-stone-200/90 bg-white px-5 py-12 text-center shadow-[0_8px_30px_rgba(30,51,42,0.04)] sm:px-10 sm:py-16">
              <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-[#2D4A3E]/8 ring-8 ring-[#CDA533]/10">
                <Heart
                  className="h-9 w-9 text-[#2D4A3E]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </div>

              <h2 className="font-headline text-xl font-bold tracking-tight text-[#1E332A] sm:text-2xl">
                {isEn
                  ? "Your saved list is empty"
                  : "Chưa có căn hộ yêu thích nào"}
              </h2>
              <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-stone-600">
                {isEn
                  ? "Tap the heart icon on any apartment card to save your favorite units here, compare monthly costs, and schedule free viewings."
                  : "Chạm biểu tượng trái tim trên bất kỳ căn hộ nào để lưu lại vào bộ sưu tập riêng, dễ dàng đối chiếu giá thuê và đặt lịch đi xem."}
              </p>

              <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href={SITE_PATHS.search}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#2D4A3E] px-7 py-3 text-sm font-bold text-white shadow-sm transition-all hover:bg-[#1E332A] sm:w-auto"
                >
                  <span>
                    {isEn ? "Explore apartments now" : "Khám phá căn hộ ngay"}
                  </span>
                  <ArrowRight className="h-4 w-4 text-[#F1D47E]" />
                </Link>
              </div>

              {/* Quick District Suggestions */}
              <div className="mt-9 border-t border-stone-100 pt-7">
                <p className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-stone-400">
                  {isEn ? "Popular Hanoi districts" : "Khu vực nổi bật tại Hà Nội"}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {FEATURED_DISTRICTS.map((district) => (
                    <Link
                      key={district}
                      href={districtPath(district)}
                      className="inline-flex min-h-[40px] items-center rounded-full border border-stone-200 bg-[#FAFBF9] px-4 py-1.5 text-xs font-semibold text-[#1E332A] transition-colors hover:border-[#CDA533] hover:bg-[#FAF7EE] hover:text-[#2D4A3E]"
                    >
                      {localizeDistrictName(district, locale)}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* Favorites Apartment Grid */
            <>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:gap-7">
                {sortedFavorites.map((item, idx) => (
                  <ApartmentCard
                    key={item.id}
                    apartment={item}
                    isFavorited
                    onFavoriteToggle={handleFavoriteToggle}
                    imagePriority={idx < 3}
                    eagerImage={idx < 6}
                  />
                ))}
              </div>

              {currency === "USD" && (
                <p className="mt-8 text-center text-xs text-stone-500">
                  {COMPARISON_COPY[locale].usdEstimateNote}
                </p>
              )}
            </>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}
