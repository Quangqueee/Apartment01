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
        "background-color": "#F4F5F2",
      };
      continue;
    }

    const id = String(layer.id || "");
    const sourceLayer = String(layer["source-layer"] || "");

    if (layer.type === "fill") {
      if (sourceLayer === "water" || /^water/i.test(id)) {
        layer.paint = {
          ...(layer.paint || {}),
          "fill-color": "#DCEBF5",
        };
      } else if (
        sourceLayer === "park" ||
        sourceLayer === "landcover" ||
        /park|wood|grass|forest|green/i.test(id)
      ) {
        layer.paint = {
          ...(layer.paint || {}),
          "fill-color": "#E3EFE0",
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
          "background-color": "#F4F5F2",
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
