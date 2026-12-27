"use client";

import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  OPENFREEMAP_POSITRON_STYLE_URL,
  createCalmPositronStyle,
  createOsmMutedRasterStyle,
  type MapLibreStyleLike,
} from "@/lib/openfreemap-style";
import {
  configureMapLibreWorker,
  isMapLibreWorkerError,
} from "@/lib/maplibre-worker";

export interface PdpLocationMapCanvasProps {
  lat: number;
  lng: number;
  isDistrictFallback: boolean;
  locale: "vi" | "en";
  ariaLabel: string;
  onReady?: () => void;
  onFatalError: () => void;
}

const HANOI_MAX_BOUNDS: [[number, number], [number, number]] = [
  [105.45, 20.75],
  [106.15, 21.4],
];

const STYLE_LOAD_TIMEOUT_MS = 6000;
const APPROX_ZONE_SOURCE_ID = "pdp-approx-zone";
const APPROX_ZONE_FILL_LAYER_ID = "pdp-approx-zone-fill";
const APPROX_ZONE_GLOW_LAYER_ID = "pdp-approx-zone-glow";
const APPROX_ZONE_STROKE_LAYER_ID = "pdp-approx-zone-stroke";
const APPROX_DOT_SOURCE_ID = "pdp-approx-dot";
const APPROX_DOT_HALO_LAYER_ID = "pdp-approx-dot-halo";
const APPROX_DOT_CORE_LAYER_ID = "pdp-approx-dot-core";
const APPROX_DOT_CENTER_LAYER_ID = "pdp-approx-dot-center";

function isWebGLSupported(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false });
    if (!gl) return false;
    const loseExt = gl.getExtension("WEBGL_lose_context");
    loseExt?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/**
 * Generates a closed 64-vertex geodesic GeoJSON Polygon circle around `(centerLat, centerLng)`.
 * Coordinates MUST already be server-offset approximate coords (`publicOffsetApplied === true`)
 * or deterministic district fallback coords — never exact house coordinates.
 */
function createGeodesicCircleGeoJson(
  centerLat: number,
  centerLng: number,
  radiusMeters: number,
  steps = 64,
): GeoJSON.Feature<GeoJSON.Polygon> {
  const latRad = (centerLat * Math.PI) / 180;
  const metersPerDegLat = 111320;
  const metersPerDegLng = Math.max(1, 111320 * Math.cos(latRad));
  const ring: [number, number][] = [];

  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * 2 * Math.PI;
    const dLat = (Math.sin(theta) * radiusMeters) / metersPerDegLat;
    const dLng = (Math.cos(theta) * radiusMeters) / metersPerDegLng;
    ring.push([
      Number((centerLng + dLng).toFixed(6)),
      Number((centerLat + dLat).toFixed(6)),
    ]);
  }
  // Ensure exact ring closure
  ring[ring.length - 1] = ring[0];

  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [ring],
    },
  };
}

/**
 * Generates a GeoJSON Point feature for the approximate neighborhood dot at the
 * server-offset coordinates `(centerLat, centerLng)` (consistent on every reload,
 * strictly offset from the real house number).
 */
export function createApproxLocationDotGeoJson(
  centerLat: number,
  centerLng: number,
): GeoJSON.Feature<GeoJSON.Point> {
  return {
    type: "Feature",
    properties: { approximate: true },
    geometry: {
      type: "Point",
      coordinates: [
        Number(centerLng.toFixed(6)),
        Number(centerLat.toFixed(6)),
      ],
    },
  };
}

function getGestureLocale(locale: "vi" | "en"): Record<string, string> {
  if (locale === "en") {
    return {
      "CooperativeGesturesHandler.WindowsHelpText":
        "Use Ctrl + scroll to zoom the map",
      "CooperativeGesturesHandler.MacHelpText":
        "Use ⌘ + scroll to zoom the map",
      "CooperativeGesturesHandler.MobileHelpText":
        "Use two fingers to move the map",
    };
  }
  return {
    "CooperativeGesturesHandler.WindowsHelpText":
      "Giữ Ctrl + cuộn chuột để thu phóng bản đồ",
    "CooperativeGesturesHandler.MacHelpText":
      "Giữ ⌘ + cuộn để thu phóng bản đồ",
    "CooperativeGesturesHandler.MobileHelpText":
      "Dùng 2 ngón tay để di chuyển bản đồ",
  };
}

export default function PdpLocationMapCanvas({
  lat,
  lng,
  isDistrictFallback,
  locale,
  ariaLabel,
  onReady,
  onFatalError,
}: PdpLocationMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onReadyRef = useRef(onReady);
  const onFatalErrorRef = useRef(onFatalError);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    onFatalErrorRef.current = onFatalError;
  }, [onFatalError]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (!isWebGLSupported()) {
      onFatalErrorRef.current();
      return;
    }

    let disposed = false;
    let map: maplibregl.Map | null = null;
    let usingFallbackStyle = false;
    let readySignaled = false;
    let styleErrorCount = 0;
    let fetchTimeoutId: ReturnType<typeof setTimeout> | null = null;
    let loadWatchdogId: ReturnType<typeof setTimeout> | null = null;
    let fallbackWatchdogId: ReturnType<typeof setTimeout> | null = null;

    const abortController = new AbortController();
    const radiusMeters = isDistrictFallback ? 350 : 200;
    const circleFeature = createGeodesicCircleGeoJson(lat, lng, radiusMeters, 64);
    const dotFeature = createApproxLocationDotGeoJson(lat, lng);

    const clearTimers = () => {
      if (fetchTimeoutId) {
        clearTimeout(fetchTimeoutId);
        fetchTimeoutId = null;
      }
      if (loadWatchdogId) {
        clearTimeout(loadWatchdogId);
        loadWatchdogId = null;
      }
      if (fallbackWatchdogId) {
        clearTimeout(fallbackWatchdogId);
        fallbackWatchdogId = null;
      }
    };

    const signalReady = () => {
      if (disposed || readySignaled) return;
      readySignaled = true;
      clearTimers();
      onReadyRef.current?.();
    };

    const signalFatal = () => {
      if (disposed) return;
      disposed = true;
      clearTimers();
      abortController.abort();
      try {
        map?.remove();
      } catch {
        // Ignore teardown error on lost WebGL context
      }
      map = null;
      onFatalErrorRef.current();
    };

    const ensureApproxZoneOverlay = (targetMap: maplibregl.Map) => {
      if (disposed) return;
      try {
        if (!targetMap.getSource(APPROX_ZONE_SOURCE_ID)) {
          targetMap.addSource(APPROX_ZONE_SOURCE_ID, {
            type: "geojson",
            data: circleFeature,
          });
        }
        if (!targetMap.getLayer(APPROX_ZONE_FILL_LAYER_ID)) {
          targetMap.addLayer({
            id: APPROX_ZONE_FILL_LAYER_ID,
            type: "fill",
            source: APPROX_ZONE_SOURCE_ID,
            paint: {
              "fill-color": "#2D4A3E",
              "fill-opacity": 0.14,
            },
          });
        }
        if (!targetMap.getLayer(APPROX_ZONE_GLOW_LAYER_ID)) {
          targetMap.addLayer({
            id: APPROX_ZONE_GLOW_LAYER_ID,
            type: "line",
            source: APPROX_ZONE_SOURCE_ID,
            paint: {
              "line-color": "#2D4A3E",
              "line-opacity": 0.16,
              "line-width": 6,
            },
          });
        }
        if (!targetMap.getLayer(APPROX_ZONE_STROKE_LAYER_ID)) {
          targetMap.addLayer({
            id: APPROX_ZONE_STROKE_LAYER_ID,
            type: "line",
            source: APPROX_ZONE_SOURCE_ID,
            paint: {
              "line-color": "#2D4A3E",
              "line-opacity": 0.65,
              "line-width": 2,
            },
          });
        }
        // Dấu chấm vị trí tương đối đặt tại tọa độ đã làm lệch sẵn từ phía máy chủ
        // (phối màu xanh rừng #2D4A3E + viền trắng + tâm vàng đồng #E5C564, hài hòa cả nền Sáng dịu & OSM dự phòng)
        if (!targetMap.getSource(APPROX_DOT_SOURCE_ID)) {
          targetMap.addSource(APPROX_DOT_SOURCE_ID, {
            type: "geojson",
            data: dotFeature,
          });
        }
        if (!targetMap.getLayer(APPROX_DOT_HALO_LAYER_ID)) {
          targetMap.addLayer({
            id: APPROX_DOT_HALO_LAYER_ID,
            type: "circle",
            source: APPROX_DOT_SOURCE_ID,
            paint: {
              "circle-radius": 14,
              "circle-color": "#2D4A3E",
              "circle-opacity": 0.16,
              "circle-stroke-width": 1,
              "circle-stroke-color": "#CDA533",
              "circle-stroke-opacity": 0.45,
            },
          });
        }
        if (!targetMap.getLayer(APPROX_DOT_CORE_LAYER_ID)) {
          targetMap.addLayer({
            id: APPROX_DOT_CORE_LAYER_ID,
            type: "circle",
            source: APPROX_DOT_SOURCE_ID,
            paint: {
              "circle-radius": 6.5,
              "circle-color": "#2D4A3E",
              "circle-opacity": 0.96,
              "circle-stroke-width": 2.5,
              "circle-stroke-color": "#FFFFFF",
              "circle-stroke-opacity": 1,
            },
          });
        }
        if (!targetMap.getLayer(APPROX_DOT_CENTER_LAYER_ID)) {
          targetMap.addLayer({
            id: APPROX_DOT_CENTER_LAYER_ID,
            type: "circle",
            source: APPROX_DOT_SOURCE_ID,
            paint: {
              "circle-radius": 2,
              "circle-color": "#E5C564",
              "circle-opacity": 0.95,
            },
          });
        }
      } catch {
        // Style may still be transitioning; `style.load` will re-apply cleanly.
      }
    };

    const switchToOsmFallback = () => {
      if (disposed || !map || usingFallbackStyle) return;
      usingFallbackStyle = true;
      styleErrorCount = 0;
      if (loadWatchdogId) {
        clearTimeout(loadWatchdogId);
        loadWatchdogId = null;
      }
      try {
        map.setStyle(
          createOsmMutedRasterStyle() as unknown as maplibregl.StyleSpecification,
        );
        fallbackWatchdogId = setTimeout(() => {
          if (!readySignaled) {
            signalFatal();
          }
        }, STYLE_LOAD_TIMEOUT_MS);
      } catch {
        signalFatal();
      }
    };

    let canvasEl: HTMLCanvasElement | null = null;
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      signalFatal();
    };

    const initMap = async () => {
      let initialStyle: MapLibreStyleLike;
      try {
        fetchTimeoutId = setTimeout(() => {
          abortController.abort();
        }, STYLE_LOAD_TIMEOUT_MS);

        const res = await fetch(OPENFREEMAP_POSITRON_STYLE_URL, {
          signal: abortController.signal,
          mode: "cors",
        });

        if (fetchTimeoutId) {
          clearTimeout(fetchTimeoutId);
          fetchTimeoutId = null;
        }

        if (!res.ok) {
          throw new Error(`OpenFreeMap style HTTP ${res.status}`);
        }
        const rawStyle = (await res.json()) as MapLibreStyleLike;
        if (!rawStyle || !Array.isArray(rawStyle.layers)) {
          throw new Error("Invalid OpenFreeMap style payload");
        }
        initialStyle = createCalmPositronStyle(rawStyle);
      } catch {
        if (disposed) return;
        usingFallbackStyle = true;
        initialStyle = createOsmMutedRasterStyle();
      }

      if (disposed) return;

      try {
        configureMapLibreWorker(maplibregl);
        const instance = new maplibregl.Map({
          container,
          style: initialStyle as unknown as maplibregl.StyleSpecification,
          center: [lng, lat],
          zoom: isDistrictFallback ? 13.5 : 14.5,
          minZoom: 12,
          maxZoom: 16,
          maxBounds: HANOI_MAX_BOUNDS,
          cooperativeGestures: true,
          locale: getGestureLocale(locale),
          attributionControl: false,
          dragRotate: false,
          pitchWithRotate: false,
        });

        map = instance;

        instance.addControl(
          new maplibregl.NavigationControl({ showCompass: false }),
          "top-right",
        );
        instance.addControl(
          new maplibregl.AttributionControl({ compact: true }),
          "bottom-right",
        );

        canvasEl = instance.getCanvas();
        canvasEl.addEventListener("webglcontextlost", handleContextLost, false);

        instance.on("style.load", () => {
          ensureApproxZoneOverlay(instance);
        });

        instance.on("load", () => {
          ensureApproxZoneOverlay(instance);
          if (usingFallbackStyle && styleErrorCount >= 3) {
            signalFatal();
            return;
          }
          signalReady();
        });

        instance.on("error", (ev: { error?: unknown }) => {
          if (isMapLibreWorkerError(ev?.error)) {
            signalFatal();
            return;
          }
          if (disposed) return;
          styleErrorCount += 1;
          if (!usingFallbackStyle && styleErrorCount >= 3) {
            switchToOsmFallback();
          } else if (usingFallbackStyle && !readySignaled && styleErrorCount >= 3) {
            signalFatal();
          }
        });

        if (!usingFallbackStyle) {
          loadWatchdogId = setTimeout(() => {
            if (!readySignaled) {
              switchToOsmFallback();
            }
          }, STYLE_LOAD_TIMEOUT_MS);
        } else {
          fallbackWatchdogId = setTimeout(() => {
            if (!readySignaled) {
              signalFatal();
            }
          }, STYLE_LOAD_TIMEOUT_MS);
        }
      } catch {
        signalFatal();
      }
    };

    void initMap();

    return () => {
      disposed = true;
      clearTimers();
      abortController.abort();
      const activeCanvas = canvasEl as HTMLCanvasElement | null;
      if (activeCanvas) {
        activeCanvas.removeEventListener(
          "webglcontextlost",
          handleContextLost,
          false,
        );
      }
      try {
        map?.remove();
      } catch {
        // Ignore cleanup errors during unmount
      }
      map = null;
    };
  }, [lat, lng, isDistrictFallback, locale]);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={ariaLabel}
      data-pwa-allow-zoom="true"
      className="h-full w-full"
    />
  );
}
