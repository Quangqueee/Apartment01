/**
 * Commercially free 0đ OpenFreeMap Positron vector basemap layer for Leaflet.
 *
 * Wraps `maplibre-gl` (dynamically imported client-side so SSR is never touched)
 * inside Leaflet's `tilePane` (z-index: 200) with `pointer-events: none` and
 * `interactive: false`, letting Leaflet own 100% of pan/zoom/touch/click UX.
 *
 * Key guarantees:
 * - Zero drift across pan, animated zoom (`zoomanim`), `viewreset`, and `resize`.
 * - Pre-symbol GeoJSON district fill & border injection strictly BEFORE the
 *   first `symbol` layer (`findFirstSymbolLayerId`), so 100% of street names
 *   and place labels render natively ABOVE pastel district tints.
 * - Deterministic automatic failover on WebGL unavailable, `webglcontextlost`,
 *   style fetch failure, 6-second initial load watchdog timeout, or >= 3 fatal
 *   tile/source errors.
 */

import type {
  LatLng,
  Layer as LeafletLayer,
  Map as LeafletMap,
  Point as LeafletPoint,
  ZoomAnimEvent,
} from "leaflet";
import type {
  DataDrivenPropertyValueSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  StyleSpecification,
} from "maplibre-gl";
import {
  HANOI_POI_LAYERS,
  type HanoiDistrictGeoCollection,
  type HanoiPoiLayerId,
} from "@/lib/hanoi-poi-layers";
import {
  OPENFREEMAP_POSITRON_STYLE_URL,
  createCalmPositronStyle,
  findFirstSymbolLayerId,
  type MapLibreStyleLike,
} from "@/lib/openfreemap-style";
import {
  configureMapLibreWorker,
  isMapLibreWorkerError,
} from "@/lib/maplibre-worker";

export type InternalBasemapMode = "openfreemap" | "osm_muted";

export interface InternalMapViewPrefs {
  showDistricts: boolean;
  enabledPoiLayers: HanoiPoiLayerId[];
  basemapMode: InternalBasemapMode;
}

export const INTERNAL_MAP_PREFS_STORAGE_KEY = "hr_internal_map_prefs_v1";

export const DEFAULT_INTERNAL_MAP_PREFS: InternalMapViewPrefs = {
  showDistricts: false,
  enabledPoiLayers: [],
  basemapMode: "openfreemap",
};

const VALID_POI_LAYER_IDS = new Set<string>(HANOI_POI_LAYERS.map((l) => l.id));

export function loadInternalMapPrefs(): InternalMapViewPrefs {
  if (typeof window === "undefined") {
    return { ...DEFAULT_INTERNAL_MAP_PREFS, enabledPoiLayers: [] };
  }
  try {
    const raw = window.sessionStorage.getItem(INTERNAL_MAP_PREFS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_INTERNAL_MAP_PREFS, enabledPoiLayers: [] };
    }
    const parsed = JSON.parse(raw) as Partial<InternalMapViewPrefs>;
    const showDistricts = parsed.showDistricts === true;
    const basemapMode: InternalBasemapMode =
      parsed.basemapMode === "osm_muted" ? "osm_muted" : "openfreemap";
    const enabledPoiLayers = Array.isArray(parsed.enabledPoiLayers)
      ? Array.from(
          new Set(
            parsed.enabledPoiLayers.filter(
              (id): id is HanoiPoiLayerId =>
                typeof id === "string" && VALID_POI_LAYER_IDS.has(id),
            ),
          ),
        )
      : [];
    return { showDistricts, enabledPoiLayers, basemapMode };
  } catch {
    return { ...DEFAULT_INTERNAL_MAP_PREFS, enabledPoiLayers: [] };
  }
}

export function saveInternalMapPrefs(prefs: InternalMapViewPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      INTERNAL_MAP_PREFS_STORAGE_KEY,
      JSON.stringify({
        showDistricts: Boolean(prefs.showDistricts),
        enabledPoiLayers: prefs.enabledPoiLayers.filter((id) =>
          VALID_POI_LAYER_IDS.has(id),
        ),
        basemapMode:
          prefs.basemapMode === "osm_muted" ? "osm_muted" : "openfreemap",
      }),
    );
  } catch {
    // Ignore sessionStorage quota or private-mode restriction
  }
}

export interface OpenFreeMapDistrictsState {
  geojson: HanoiDistrictGeoCollection | null;
  visible: boolean;
  selectedDistricts: string[];
  hoveredDistrict?: string | null;
}

export interface LeafletOpenFreeMapLayerOptions {
  pane?: string;
  loadTimeoutMs?: number;
  maxFatalErrors?: number;
  onReady?: () => void;
  onFallbackRequired?: (reason: string) => void;
}

export interface LeafletOpenFreeMapLayerInstance extends LeafletLayer {
  setDistrictsState(state: OpenFreeMapDistrictsState): void;
  isReady(): boolean;
}

interface LeafletMapWithInternals extends LeafletMap {
  _zoomAnimated?: boolean;
  _latLngToNewLayerPoint?: (
    latlng: LatLng,
    zoom: number,
    center: LatLng,
  ) => LeafletPoint;
}

const DISTRICTS_SOURCE_ID = "hanoi-districts";
const DISTRICTS_FILL_LAYER_ID = "hanoi-districts-fill";
const DISTRICTS_LINE_LAYER_ID = "hanoi-districts-line";
const DEFAULT_LOAD_TIMEOUT_MS = 6000;
const DEFAULT_MAX_FATAL_ERRORS = 3;

const OPENFREEMAP_ATTRIBUTION =
  '&copy; <a href="https://openfreemap.org" target="_blank" rel="noopener noreferrer">OpenFreeMap</a> &copy; <a href="https://openmaptiles.org" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';

let cachedWebGLSupport: boolean | null = null;
let cachedCalmPositronStyle: StyleSpecification | null = null;
let inflightCalmStylePromise: Promise<StyleSpecification> | null = null;

/**
 * Probes WebGL availability safely once per browser session.
 */
export function isWebGLSupported(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext("experimental-webgl");
    if (gl && "getExtension" in gl) {
      (gl as WebGLRenderingContext)
        .getExtension("WEBGL_lose_context")
        ?.loseContext();
    }
    cachedWebGLSupport = Boolean(gl);
    return cachedWebGLSupport;
  } catch {
    cachedWebGLSupport = false;
    return false;
  }
}

async function fetchCalmPositronStyle(): Promise<StyleSpecification> {
  if (cachedCalmPositronStyle) {
    return JSON.parse(
      JSON.stringify(cachedCalmPositronStyle),
    ) as StyleSpecification;
  }
  if (!inflightCalmStylePromise) {
    inflightCalmStylePromise = (async () => {
      const timeoutSignal =
        typeof AbortSignal !== "undefined" &&
        typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(8_000)
          : undefined;
      const res = await fetch(OPENFREEMAP_POSITRON_STYLE_URL, {
        mode: "cors",
        credentials: "omit",
        signal: timeoutSignal,
      });
      if (!res.ok) {
        throw new Error(`OpenFreeMap style HTTP ${res.status}`);
      }
      const rawStyle = (await res.json()) as MapLibreStyleLike;
      if (!rawStyle || !Array.isArray(rawStyle.layers)) {
        throw new Error("OpenFreeMap style payload is invalid");
      }
      const calm = createCalmPositronStyle(
        rawStyle,
      ) as unknown as StyleSpecification;
      cachedCalmPositronStyle = calm;
      return calm;
    })().finally(() => {
      inflightCalmStylePromise = null;
    });
  }
  const style = await inflightCalmStylePromise;
  return JSON.parse(JSON.stringify(style)) as StyleSpecification;
}

function buildDistrictPaintSpecs(
  selectedDistricts: string[],
  hoveredDistrict?: string | null,
): {
  fillOpacity: DataDrivenPropertyValueSpecification<number>;
  lineWidth: DataDrivenPropertyValueSpecification<number>;
  lineOpacity: DataDrivenPropertyValueSpecification<number>;
} {
  const hovered = hoveredDistrict?.trim() || null;

  if (selectedDistricts.length > 0) {
    const isSelectedExpr = [
      "in",
      ["get", "name"],
      ["literal", selectedDistricts],
    ];
    if (hovered) {
      const isHoveredExpr = ["==", ["get", "name"], hovered];
      return {
        fillOpacity: [
          "case",
          isSelectedExpr,
          0.2,
          isHoveredExpr,
          0.14,
          0.04,
        ] as unknown as DataDrivenPropertyValueSpecification<number>,
        lineWidth: [
          "case",
          isSelectedExpr,
          2.2,
          isHoveredExpr,
          1.8,
          1.0,
        ] as unknown as DataDrivenPropertyValueSpecification<number>,
        lineOpacity: [
          "case",
          isSelectedExpr,
          0.85,
          isHoveredExpr,
          0.65,
          0.25,
        ] as unknown as DataDrivenPropertyValueSpecification<number>,
      };
    }
    return {
      fillOpacity: [
        "case",
        isSelectedExpr,
        0.2,
        0.04,
      ] as unknown as DataDrivenPropertyValueSpecification<number>,
      lineWidth: [
        "case",
        isSelectedExpr,
        2.2,
        1.0,
      ] as unknown as DataDrivenPropertyValueSpecification<number>,
      lineOpacity: [
        "case",
        isSelectedExpr,
        0.85,
        0.25,
      ] as unknown as DataDrivenPropertyValueSpecification<number>,
    };
  }

  if (hovered) {
    const isHoveredExpr = ["==", ["get", "name"], hovered];
    return {
      fillOpacity: [
        "case",
        isHoveredExpr,
        0.2,
        0.12,
      ] as unknown as DataDrivenPropertyValueSpecification<number>,
      lineWidth: [
        "case",
        isHoveredExpr,
        2.2,
        1.25,
      ] as unknown as DataDrivenPropertyValueSpecification<number>,
      lineOpacity: [
        "case",
        isHoveredExpr,
        0.85,
        0.55,
      ] as unknown as DataDrivenPropertyValueSpecification<number>,
    };
  }

  return {
    fillOpacity: 0.12,
    lineWidth: 1.25,
    lineOpacity: 0.55,
  };
}

function isIgnorableMapLibreError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { name?: string; message?: string; status?: number };
  if (record.name === "AbortError") return true;
  if (record.status === 0) return true;
  const msg = String(record.message || "").toLowerCase();
  if (msg.includes("abort") || msg.includes("cancel")) return true;
  return false;
}

/**
 * Factory creating a Leaflet `L.Layer` subclass rendering OpenFreeMap Positron
 * via `maplibre-gl` inside Leaflet's `tilePane`.
 */
export function createLeafletOpenFreeMapLayer(
  L: typeof import("leaflet"),
  options: LeafletOpenFreeMapLayerOptions = {},
): LeafletOpenFreeMapLayerInstance {
  const targetPane = options.pane || "tilePane";
  const loadTimeoutMs = options.loadTimeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS;
  const maxFatalErrors = options.maxFatalErrors ?? DEFAULT_MAX_FATAL_ERRORS;

  class OpenFreeMapLeafletLayer
    extends L.Layer
    implements LeafletOpenFreeMapLayerInstance
  {
    private _leafletMap: LeafletMapWithInternals | null = null;
    private _container: HTMLDivElement | null = null;
    private _glMap: MapLibreMap | null = null;
    private _abortController: AbortController | null = null;
    private _watchdogTimer: ReturnType<typeof setTimeout> | null = null;
    private _canvasContextLostHandler: ((ev: Event) => void) | null = null;
    private _removed = false;
    private _ready = false;
    private _styleLoaded = false;
    private _fallbackTriggered = false;
    private _animatingZoom = false;
    private _fatalErrorCount = 0;
    private _lastWidth = 0;
    private _lastHeight = 0;
    private _districtsState: OpenFreeMapDistrictsState = {
      geojson: null,
      visible: false,
      selectedDistricts: [],
      hoveredDistrict: null,
    };
    private _lastAppliedGeoJson: HanoiDistrictGeoCollection | null = null;

    constructor() {
      super({
        pane: targetPane,
        attribution: OPENFREEMAP_ATTRIBUTION,
      });
    }

    override getAttribution(): string {
      return OPENFREEMAP_ATTRIBUTION;
    }

    isReady(): boolean {
      return this._ready && !this._removed && !this._fallbackTriggered;
    }

    setDistrictsState(state: OpenFreeMapDistrictsState): void {
      this._districtsState = {
        geojson: state.geojson,
        visible: state.visible,
        selectedDistricts: [...state.selectedDistricts],
        hoveredDistrict: state.hoveredDistrict ?? null,
      };
      this._applyDistrictsToGl();
    }

    override onAdd(map: LeafletMap): this {
      this._leafletMap = map as LeafletMapWithInternals;
      this._removed = false;
      this._ready = false;
      this._styleLoaded = false;
      this._fallbackTriggered = false;
      this._animatingZoom = false;
      this._fatalErrorCount = 0;
      this._lastAppliedGeoJson = null;

      const pane = map.getPane(targetPane) ?? map.getPane("tilePane");
      if (!pane) {
        this._triggerFallback("missing-tile-pane");
        return this;
      }

      const container = L.DomUtil.create(
        "div",
        "leaflet-layer leaflet-zoom-animated hr-openfreemap-gl-layer",
      ) as HTMLDivElement;
      container.style.position = "absolute";
      container.style.top = "0";
      container.style.left = "0";
      container.style.pointerEvents = "none";

      const size = map.getSize();
      this._lastWidth = Math.max(1, size.x);
      this._lastHeight = Math.max(1, size.y);
      container.style.width = `${this._lastWidth}px`;
      container.style.height = `${this._lastHeight}px`;

      const topLeft = map.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(container, topLeft);

      pane.appendChild(container);
      this._container = container;

      if (!isWebGLSupported()) {
        this._triggerFallback("webgl-unavailable");
        return this;
      }

      this._startWatchdog();
      void this._initMapLibre();
      return this;
    }

    override onRemove(map: LeafletMap): this {
      this._removed = true;
      this._clearWatchdog();
      this._abortController?.abort();
      this._abortController = null;

      if (this._glMap) {
        try {
          const canvas = this._glMap.getCanvas();
          if (canvas && this._canvasContextLostHandler) {
            canvas.removeEventListener(
              "webglcontextlost",
              this._canvasContextLostHandler,
            );
          }
        } catch {
          // Ignore canvas access error during teardown
        }
        try {
          this._glMap.remove();
        } catch {
          // Ignore cleanup errors if WebGL context already lost
        }
        this._glMap = null;
      }

      this._canvasContextLostHandler = null;
      if (this._container && this._container.parentNode) {
        this._container.parentNode.removeChild(this._container);
      }
      this._container = null;
      this._leafletMap = null;
      this._ready = false;
      this._styleLoaded = false;
      this._lastAppliedGeoJson = null;

      void map;
      return this;
    }

    override getEvents(): Record<string, (ev: unknown) => void> {
      return {
        move: this._onMove,
        zoom: this._onZoom,
        zoomanim: this._onZoomAnim,
        zoomend: this._onZoomEnd,
        moveend: this._onMoveEnd,
        viewreset: this._onViewReset,
        resize: this._onResize,
      };
    }

    private _startWatchdog(): void {
      this._clearWatchdog();
      this._watchdogTimer = setTimeout(() => {
        if (!this._removed && !this._ready && !this._fallbackTriggered) {
          this._triggerFallback("load-timeout");
        }
      }, loadTimeoutMs);
    }

    private _clearWatchdog(): void {
      if (this._watchdogTimer !== null) {
        clearTimeout(this._watchdogTimer);
        this._watchdogTimer = null;
      }
    }

    private _triggerFallback(reason: string): void {
      if (this._removed || this._fallbackTriggered) return;
      this._fallbackTriggered = true;
      this._clearWatchdog();
      this._abortController?.abort();
      options.onFallbackRequired?.(reason);
    }

    private async _initMapLibre(): Promise<void> {
      const controller = new AbortController();
      this._abortController = controller;

      try {
        const [maplibreglModule, calmStyle] = await Promise.all([
          import("maplibre-gl"),
          fetchCalmPositronStyle(),
        ]);

        if (
          this._removed ||
          this._fallbackTriggered ||
          controller.signal.aborted ||
          !this._leafletMap ||
          !this._container
        ) {
          return;
        }

        configureMapLibreWorker(maplibreglModule);
        const MapLibreCtor = maplibreglModule.Map;
        const center = this._leafletMap.getCenter();
        const zoom = Math.max(0, this._leafletMap.getZoom() - 1);

        const glMap = new MapLibreCtor({
          container: this._container,
          style: calmStyle,
          center: [center.lng, center.lat],
          zoom,
          bearing: 0,
          pitch: 0,
          maxPitch: 0,
          interactive: false,
          attributionControl: false,
          fadeDuration: 0,
          trackResize: false,
        });

        this._glMap = glMap;

        const canvas = glMap.getCanvas();
        if (canvas) {
          canvas.style.pointerEvents = "none";
          const onContextLost = (ev: Event) => {
            ev.preventDefault();
            this._triggerFallback("webgl-context-lost");
          };
          this._canvasContextLostHandler = onContextLost;
          canvas.addEventListener("webglcontextlost", onContextLost, false);
        }

        glMap.on("style.load", () => {
          if (this._removed || this._fallbackTriggered) return;
          this._styleLoaded = true;
          this._applyDistrictsToGl();
          this._syncViewport(true);
        });

        const markReady = () => {
          if (this._removed || this._fallbackTriggered) return;
          if (!this._ready) {
            this._ready = true;
            this._clearWatchdog();
            this._styleLoaded = true;
            this._applyDistrictsToGl();
            this._syncViewport(true);
            options.onReady?.();
          }
        };

        glMap.on("load", markReady);

        glMap.on("sourcedata", (ev: { isSourceLoaded?: boolean }) => {
          if (this._removed || this._fallbackTriggered) return;
          if (ev.isSourceLoaded) {
            this._fatalErrorCount = 0;
          }
          if (!this._ready && ev.isSourceLoaded && glMap.isStyleLoaded()) {
            markReady();
          }
        });

        glMap.on("error", (ev: { error?: unknown }) => {
          if (this._removed || this._fallbackTriggered) return;
          if (isMapLibreWorkerError(ev?.error)) {
            this._triggerFallback("worker-failed");
            return;
          }
          if (isIgnorableMapLibreError(ev?.error)) return;
          this._fatalErrorCount += 1;
          if (this._fatalErrorCount >= maxFatalErrors) {
            this._triggerFallback("tile-source-errors");
          }
        });

        this._syncViewport(true);
      } catch {
        if (this._removed || controller.signal.aborted) {
          return;
        }
        this._triggerFallback("init-or-style-failed");
      }
    }

    private _applyDistrictsToGl(): void {
      const glMap = this._glMap;
      if (this._removed || this._fallbackTriggered || !glMap) return;
      if (!this._styleLoaded && !glMap.isStyleLoaded()) return;

      const { geojson, visible, selectedDistricts, hoveredDistrict } =
        this._districtsState;
      const hasFillLayer = Boolean(glMap.getLayer(DISTRICTS_FILL_LAYER_ID));
      const hasLineLayer = Boolean(glMap.getLayer(DISTRICTS_LINE_LAYER_ID));

      if (!geojson || geojson.features.length === 0) {
        if (hasFillLayer) {
          glMap.setLayoutProperty(DISTRICTS_FILL_LAYER_ID, "visibility", "none");
        }
        if (hasLineLayer) {
          glMap.setLayoutProperty(DISTRICTS_LINE_LAYER_ID, "visibility", "none");
        }
        return;
      }

      try {
        const existingSource = glMap.getSource(DISTRICTS_SOURCE_ID) as
          | GeoJSONSource
          | undefined;
        if (!existingSource) {
          glMap.addSource(DISTRICTS_SOURCE_ID, {
            type: "geojson",
            data: geojson as unknown as GeoJSON.FeatureCollection,
          });
          this._lastAppliedGeoJson = geojson;
        } else if (this._lastAppliedGeoJson !== geojson) {
          existingSource.setData(
            geojson as unknown as GeoJSON.FeatureCollection,
          );
          this._lastAppliedGeoJson = geojson;
        }

        const beforeId = findFirstSymbolLayerId(
          glMap.getStyle() as unknown as MapLibreStyleLike,
        );
        const visibility = visible ? "visible" : "none";
        const paintSpecs = buildDistrictPaintSpecs(
          selectedDistricts,
          hoveredDistrict,
        );

        if (!hasFillLayer) {
          glMap.addLayer(
            {
              id: DISTRICTS_FILL_LAYER_ID,
              type: "fill",
              source: DISTRICTS_SOURCE_ID,
              layout: { visibility },
              paint: {
                "fill-color": ["coalesce", ["get", "fillColor"], "#CBD5E1"],
                "fill-opacity": paintSpecs.fillOpacity,
              },
            },
            beforeId,
          );
        } else {
          glMap.setLayoutProperty(
            DISTRICTS_FILL_LAYER_ID,
            "visibility",
            visibility,
          );
          glMap.setPaintProperty(
            DISTRICTS_FILL_LAYER_ID,
            "fill-opacity",
            paintSpecs.fillOpacity,
          );
        }

        if (!hasLineLayer) {
          glMap.addLayer(
            {
              id: DISTRICTS_LINE_LAYER_ID,
              type: "line",
              source: DISTRICTS_SOURCE_ID,
              layout: {
                visibility,
                "line-join": "round",
                "line-cap": "round",
              },
              paint: {
                "line-color": ["coalesce", ["get", "strokeColor"], "#475569"],
                "line-width": paintSpecs.lineWidth,
                "line-opacity": paintSpecs.lineOpacity,
              },
            },
            beforeId,
          );
        } else {
          glMap.setLayoutProperty(
            DISTRICTS_LINE_LAYER_ID,
            "visibility",
            visibility,
          );
          glMap.setPaintProperty(
            DISTRICTS_LINE_LAYER_ID,
            "line-width",
            paintSpecs.lineWidth,
          );
          glMap.setPaintProperty(
            DISTRICTS_LINE_LAYER_ID,
            "line-opacity",
            paintSpecs.lineOpacity,
          );
        }
      } catch {
        // Style might be reloading; next style.load / state change will retry cleanly
      }
    }

    private _syncViewport(forceResize = false): void {
      const map = this._leafletMap;
      const container = this._container;
      if (this._removed || !map || !container) return;

      const offset = map.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(container, offset);

      const size = map.getSize();
      const nextWidth = Math.max(1, size.x);
      const nextHeight = Math.max(1, size.y);
      const sizeChanged =
        forceResize ||
        nextWidth !== this._lastWidth ||
        nextHeight !== this._lastHeight;

      if (sizeChanged) {
        this._lastWidth = nextWidth;
        this._lastHeight = nextHeight;
        container.style.width = `${nextWidth}px`;
        container.style.height = `${nextHeight}px`;
      }

      const glMap = this._glMap;
      if (!glMap) return;

      if (sizeChanged) {
        try {
          glMap.resize();
        } catch {
          // Ignore resize errors during teardown
        }
      }

      const center = map.getCenter();
      const zoom = Math.max(0, map.getZoom() - 1);
      try {
        glMap.jumpTo({
          center: [center.lng, center.lat],
          zoom,
          bearing: 0,
          pitch: 0,
        });
      } catch {
        // Ignore camera sync errors during teardown
      }
    }

    private _onMove = (): void => {
      if (this._animatingZoom) return;
      this._syncViewport(false);
    };

    private _onZoom = (): void => {
      if (this._animatingZoom) return;
      this._syncViewport(false);
    };

    private _onZoomAnim = (rawEv: unknown): void => {
      const map = this._leafletMap;
      const container = this._container;
      if (this._removed || !map || !container) return;
      const ev = rawEv as ZoomAnimEvent;
      if (typeof map._latLngToNewLayerPoint !== "function") {
        this._syncViewport(false);
        return;
      }
      this._animatingZoom = true;
      const scale = map.getZoomScale(ev.zoom, map.getZoom());
      const nw = map.containerPointToLatLng([0, 0]);
      const offset = map._latLngToNewLayerPoint(nw, ev.zoom, ev.center);
      L.DomUtil.setTransform(container, offset, scale);
    };

    private _onZoomEnd = (): void => {
      this._animatingZoom = false;
      this._syncViewport(false);
    };

    private _onMoveEnd = (): void => {
      this._animatingZoom = false;
      this._syncViewport(false);
    };

    private _onViewReset = (): void => {
      this._animatingZoom = false;
      this._syncViewport(false);
    };

    private _onResize = (): void => {
      this._animatingZoom = false;
      this._syncViewport(true);
    };
  }

  return new OpenFreeMapLeafletLayer();
}
