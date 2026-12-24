/**
 * Shared 0đ OpenFreeMap Positron styling & OSM raster fallback helpers
 * for both Internal Admin/CTV Map and Public PDP Mini-Map.
 */

export const OPENFREEMAP_POSITRON_STYLE_URL =
  "https://tiles.openfreemap.org/styles/positron";

export interface MapLibreLayerLike {
  id: string;
  type: string;
  source?: string;
  "source-layer"?: string;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MapLibreStyleLike {
  version: number;
  name?: string;
  sources: Record<string, unknown>;
  layers: MapLibreLayerLike[];
  [key: string]: unknown;
}

export const VIETNAMESE_FIRST_TEXT_FIELD = [
  "coalesce",
  ["get", "name"],
  ["get", "name:vi"],
  ["get", "name_en"],
] as const;

/**
 * Dynamically finds the first symbol (label) layer ID in a MapLibre style.
 * Injecting district fill/line layers strictly before this ID guarantees
 * all street names, waterways, and place labels render natively ABOVE district tints.
 */
export function findFirstSymbolLayerId(
  style: Pick<MapLibreStyleLike, "layers"> | null | undefined,
): string | undefined {
  if (!style || !Array.isArray(style.layers)) return undefined;
  const firstSymbol = style.layers.find((layer) => layer?.type === "symbol");
  return firstSymbol?.id;
}

function textFieldReferencesName(textField: unknown): boolean {
  if (typeof textField === "string") {
    return /name/i.test(textField);
  }
  if (Array.isArray(textField)) {
    const serialized = JSON.stringify(textField);
    return /"name(?:_en|:vi|:latin|:nonlatin)?"/.test(serialized);
  }
  return false;
}

/**
 * Deep-clones an OpenFreeMap Positron style JSON and adjusts it for calm readability:
 * - Soft warm-neutral background (`#F4F5F2`)
 * - Soft muted water fill (`#DCEBF5`) and park/green fill (`#E3EFE0`)
 * - Vietnamese-first label preference (`name` -> `name:vi` -> `name_en`)
 *   so full Vietnamese street diacritics render cleanly.
 */
/** Soft-light palette: clean grey-white land, blue-grey water, white roads with thin grey casing. */
export const CALM_LAND = "#F1F2F1";
export const CALM_WATER = "#C9D9E4";
export const CALM_PARK = "#E7ECE5";
const CALM_BUILDING = "#E9EAEB";
const CALM_ROAD_FILL = "#FFFFFF";
const CALM_ROAD_CASING = "#CDD1D4";
const CALM_LABEL = "#6B7280";
const CALM_LABEL_HALO = "#FFFFFF";

function applyCalmLayerPaint(layer: MapLibreLayerLike): void {
  const id = String(layer.id || "");
  const sourceLayer = String(layer["source-layer"] || "");

  if (layer.type === "line") {
    if (sourceLayer === "water" || sourceLayer === "waterway" || /^water/i.test(id)) {
      layer.paint = { ...(layer.paint || {}), "line-color": CALM_WATER };
    } else if (sourceLayer === "transportation" && !/rail|ferry|aeroway|tunnel_rail|path|pedestrian|track|service/i.test(id)) {
      layer.paint = {
        ...(layer.paint || {}),
        "line-color": /casing|outline/i.test(id) ? CALM_ROAD_CASING : CALM_ROAD_FILL,
      };
    } else if (sourceLayer === "transportation") {
      layer.paint = { ...(layer.paint || {}), "line-color": "#E3E6E8" };
    }
    return;
  }

  if (layer.type === "fill") {
    if (sourceLayer === "building" || /building/i.test(id)) {
      layer.paint = { ...(layer.paint || {}), "fill-color": CALM_BUILDING };
    } else if (sourceLayer === "landuse" || /landuse|residential/i.test(id)) {
      layer.paint = { ...(layer.paint || {}), "fill-color": CALM_LAND };
    }
    return;
  }

  if (layer.type === "symbol") {
    layer.paint = {
      ...(layer.paint || {}),
      "text-color": CALM_LABEL,
      "text-halo-color": CALM_LABEL_HALO,
      "text-halo-width": 1.2,
    };
  }
}

export function createCalmPositronStyle<T extends MapLibreStyleLike>(rawStyle: T): T {
  const cloned = JSON.parse(JSON.stringify(rawStyle)) as T;
  if (!Array.isArray(cloned.layers)) {
    return cloned;
  }

  for (const layer of cloned.layers) {
    if (!layer || typeof layer !== "object") continue;

    if (layer.type === "background") {
      layer.paint = {
        ...(layer.paint || {}),
        "background-color": CALM_LAND,
      };
      continue;
    }

    applyCalmLayerPaint(layer);
    const id = String(layer.id || "");
    const sourceLayer = String(layer["source-layer"] || "");

    if (layer.type === "fill") {
      if (sourceLayer === "water" || /^water/i.test(id)) {
        layer.paint = {
          ...(layer.paint || {}),
          "fill-color": CALM_WATER,
        };
      } else if (
        sourceLayer === "park" ||
        sourceLayer === "landcover" ||
        /park|wood|grass|forest|green/i.test(id)
      ) {
        layer.paint = {
          ...(layer.paint || {}),
          "fill-color": CALM_PARK,
        };
      }
      continue;
    }

    if (
      layer.type === "symbol" &&
      layer.layout &&
      textFieldReferencesName(layer.layout["text-field"])
    ) {
      layer.layout = {
        ...layer.layout,
        "text-field": [
          "coalesce",
          ["get", "name"],
          ["get", "name:vi"],
          ["get", "name_en"],
        ],
      };
    }
  }

  return cloned;
}

/**
 * Commercially free 0đ MapLibre v8 raster style using OpenStreetMap standard tiles
 * with muted saturation/contrast — used as WebGL fallback when OpenFreeMap vector
 * style or tiles fail to load.
 */
export function createOsmMutedRasterStyle(): MapLibreStyleLike {
  return {
    version: 8,
    name: "OSM Muted Raster Fallback",
    sources: {
      "osm-raster": {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 19,
        attribution: "© OpenStreetMap contributors",
      },
    },
    layers: [
      {
        id: "background",
        type: "background",
        paint: {
          "background-color": CALM_LAND,
        },
      },
      {
        id: "osm-raster-layer",
        type: "raster",
        source: "osm-raster",
        paint: {
          "raster-saturation": -0.68,
          "raster-brightness-min": 0.06,
          "raster-contrast": -0.08,
        },
      },
    ],
  };
}
