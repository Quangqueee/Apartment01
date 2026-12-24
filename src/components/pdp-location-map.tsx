"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { MapPin, Navigation, ShieldCheck } from "lucide-react";
import type {
  Apartment,
  ApartmentGeo,
  PublicApartmentGeo,
} from "@/lib/types";
import {
  getDistrictPois,
  localizePoiCategory,
  resolvePdpPublicCoords,
} from "@/lib/hanoi-geo";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { PUBLIC_UI_COPY, localizeDistrictName } from "@/lib/i18n";

const PdpLocationMapCanvas = dynamic(
  () => import("./pdp-location-map-canvas"),
  { ssr: false },
);

interface PdpLocationMapProps {
  apartment: Pick<Apartment, "id" | "district" | "geo">;
  /**
   * Server-sanitized public geo from SSR (`initialApartment.geo`).
   * Passing this explicitly ensures internal staff Firestore hydration never
   * replaces the customer's approximate zone circle with raw coordinates.
   */
  publicGeo?: PublicApartmentGeo | ApartmentGeo | null;
}

/**
 * Public PDP neighborhood mini-map shell:
 * - Zero-CLS fixed-height container (`h-[260px] sm:h-[300px]`).
 * - Defers MapLibre GL JS + OpenFreeMap loading until the user scrolls within
 *   250px of `#vi-tri` via `IntersectionObserver` + `next/dynamic({ ssr: false })`.
 * - Renders ONLY an approximate ~200m (or ~350m district fallback) zone circle
 *   plus a subtle approximate location dot positioned at the server-offset
 *   coordinates (`publicOffsetApplied === true`) — never raw house coordinates —
 *   alongside 4 verified district landmarks.
 */
export default function PdpLocationMap({
  apartment,
  publicGeo,
}: PdpLocationMapProps) {
  const { locale } = useLocaleCurrency();
  const p = PUBLIC_UI_COPY[locale].pdp;

  const resolved = resolvePdpPublicCoords(apartment, publicGeo);
  const pois = getDistrictPois(apartment.district);

  const rawDistrict = apartment.district?.trim() || "";
  const displayDistrict = rawDistrict
    ? localizeDistrictName(rawDistrict, locale)
    : p.hanoi;

  const mapViewportRef = useRef<HTMLDivElement | null>(null);
  const [shouldMountMap, setShouldMountMap] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);

  const coordKey = `${apartment.id}:${resolved.lat}:${resolved.lng}:${resolved.isDistrictFallback ? "d" : "p"}:${locale}`;

  useEffect(() => {
    setMapReady(false);
    setMapFailed(false);
  }, [coordKey]);

  useEffect(() => {
    if (shouldMountMap) return;
    const node = mapViewportRef.current;
    if (!node) return;

    if (typeof IntersectionObserver === "undefined") {
      setShouldMountMap(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldMountMap(true);
          observer.disconnect();
        }
      },
      { rootMargin: "250px 0px", threshold: 0 },
    );

    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [shouldMountMap]);

  const handleMapReady = useCallback(() => {
    setMapReady(true);
  }, []);

  const handleMapFatalError = useCallback(() => {
    setMapFailed(true);
  }, []);

  const privacyCaption = resolved.isDistrictFallback
    ? p.locationDistrictFallbackNote
    : p.locationRadiusNote;
  const areaBadge = resolved.isDistrictFallback
    ? p.locationDistrictBadge
    : p.locationApproxBadge;

  return (
    <section
      id="vi-tri"
      aria-labelledby="vi-tri-title"
      className="relative z-10 isolate scroll-mt-24 border-b border-stone-200 pb-8 md:pb-10"
    >
      <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-[#B89124]">
        {p.locationEyebrow}
      </p>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2
          id="vi-tri-title"
          className="font-headline text-2xl font-bold tracking-tight text-[#1E332A]"
        >
          {p.locationTitle(displayDistrict)}
        </h2>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2D4A3E]/20 bg-[#F3F6F4] px-3 py-1 text-xs font-semibold text-[#2D4A3E]">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {areaBadge}
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-[#F7F8F5]">
        <div
          ref={mapViewportRef}
          className="relative h-[260px] w-full overflow-hidden bg-[#F1F3EE] sm:h-[300px]"
        >
          {!mapFailed && shouldMountMap && (
            <PdpLocationMapCanvas
              lat={resolved.lat}
              lng={resolved.lng}
              isDistrictFallback={resolved.isDistrictFallback}
              locale={locale}
              ariaLabel={p.locationAriaLabel(displayDistrict)}
              onReady={handleMapReady}
              onFatalError={handleMapFatalError}
            />
          )}

          {!mapFailed && (!shouldMountMap || !mapReady) && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#F4F5F2] transition-opacity duration-300"
              style={{
                backgroundImage:
                  "linear-gradient(to right, rgba(45,74,62,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(45,74,62,0.06) 1px, transparent 1px)",
                backgroundSize: "28px 28px",
              }}
            >
              <div className="flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#2D4A3E]/45 bg-[#2D4A3E]/10 shadow-xs">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#2D4A3E]/30 bg-white/80 text-[#2D4A3E]">
                  <MapPin className="h-5 w-5" />
                </div>
              </div>
              <span className="rounded-full border border-stone-200/90 bg-white/90 px-3.5 py-1 text-xs font-medium text-stone-600 shadow-2xs">
                {p.locationMapLoading}
              </span>
            </div>
          )}

          {mapFailed && (
            <div
              role="status"
              className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#F4F5F2] px-6 text-center"
              style={{
                backgroundImage:
                  "linear-gradient(to right, rgba(45,74,62,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(45,74,62,0.06) 1px, transparent 1px)",
                backgroundSize: "28px 28px",
              }}
            >
              <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#2D4A3E]/55 bg-[#2D4A3E]/12 text-[#2D4A3E]">
                <MapPin className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="max-w-md space-y-1">
                <p className="text-sm font-semibold text-[#1E332A]">
                  {p.locationTitle(displayDistrict)}
                </p>
                <p className="text-xs leading-relaxed text-stone-600">
                  {p.locationMapFallback}
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="space-y-1 border-t border-stone-200 bg-white px-4 py-2.5 text-xs text-stone-600">
          <div className="flex items-start gap-2">
            <MapPin
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#2D4A3E]"
              aria-hidden="true"
            />
            <span>{privacyCaption}</span>
          </div>
          {!mapFailed && (
            <p className="pl-5.5 text-[11px] text-stone-500">
              {p.locationScrollHint}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {pois.map((poi) => {
          const poiName = locale === "en" && poi.nameEn ? poi.nameEn : poi.name;
          const poiHint =
            locale === "en" && poi.distanceHintEn
              ? poi.distanceHintEn
              : poi.distanceHint;
          const poiCategory = localizePoiCategory(poi.category, locale);
          return (
            <div
              key={poi.name}
              className="flex items-start gap-3 rounded-xl border border-stone-200/80 bg-white px-3.5 py-3"
            >
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2D4A3E]/10 text-[#2D4A3E]">
                <Navigation className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#1E332A]">
                  {poiName}
                </p>
                <p className="text-xs text-stone-500">
                  {poiCategory} · {poiHint}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
