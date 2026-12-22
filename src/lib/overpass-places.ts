export type OverpassLayerId =
  | "international_schools"
  | "local_schools"
  | "hospitals"
  | "metro"
  | "supermarkets"
  | "parks"
  | "embassies";

export interface OverpassLayerConfig {
  id: OverpassLayerId;
  label: string;
  shortLabel: string;
  color: string;
  queryBody: (bbox: string) => string;
}

export interface OverpassPlace {
  id: string;
  name: string;
  lat: number;
  lng: number;
  layerId: OverpassLayerId;
}

export const OVERPASS_LAYERS: ReadonlyArray<OverpassLayerConfig> = [
  {
    id: "international_schools",
    label: "Trường quốc tế",
    shortLabel: "QT",
    color: "#7C3AED",
    queryBody: (bbox) =>
      `nwr["amenity"="school"]["name"~"International|Quốc tế|UNIS|BIS|Concordia|SIS|British|Hanoi Academy|Lycee|Japanese|Korean",i](${bbox});`,
  },
  {
    id: "local_schools",
    label: "Trường học",
    shortLabel: "TH",
    color: "#2563EB",
    queryBody: (bbox) =>
      `nwr["amenity"="school"](${bbox});nwr["amenity"="university"](${bbox});`,
  },
  {
    id: "hospitals",
    label: "Bệnh viện & phòng khám",
    shortLabel: "BV",
    color: "#DC2626",
    queryBody: (bbox) =>
      `nwr["amenity"="hospital"](${bbox});nwr["amenity"="clinic"](${bbox});`,
  },
  {
    id: "metro",
    label: "Ga Metro & tàu",
    shortLabel: "M",
    color: "#0F766E",
    queryBody: (bbox) =>
      `nwr["railway"="station"](${bbox});nwr["station"="subway"](${bbox});`,
  },
  {
    id: "supermarkets",
    label: "Siêu thị & TTTM",
    shortLabel: "ST",
    color: "#D97706",
    queryBody: (bbox) =>
      `nwr["shop"="supermarket"](${bbox});nwr["shop"="mall"](${bbox});`,
  },
  {
    id: "parks",
    label: "Công viên",
    shortLabel: "CV",
    color: "#16A34A",
    queryBody: (bbox) => `nwr["leisure"="park"]["name"](${bbox});`,
  },
  {
    id: "embassies",
    label: "Đại sứ quán",
    shortLabel: "ĐS",
    color: "#475569",
    queryBody: (bbox) =>
      `nwr["office"="diplomatic"](${bbox});nwr["amenity"="embassy"](${bbox});`,
  },
];

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const placesCache = new Map<string, OverpassPlace[]>();

function roundCoord(val: number): string {
  return val.toFixed(2);
}

export async function fetchOverpassPlaces(
  layerId: OverpassLayerId,
  bounds: { south: number; west: number; north: number; east: number },
  signal?: AbortSignal,
): Promise<OverpassPlace[]> {
  const config = OVERPASS_LAYERS.find((l) => l.id === layerId);
  if (!config) return [];

  const s = roundCoord(bounds.south);
  const w = roundCoord(bounds.west);
  const n = roundCoord(bounds.north);
  const e = roundCoord(bounds.east);
  const cacheKey = `${layerId}:${s},${w},${n},${e}`;

  const cached = placesCache.get(cacheKey);
  if (cached) return cached;

  const bbox = `${bounds.south.toFixed(4)},${bounds.west.toFixed(4)},${bounds.north.toFixed(4)},${bounds.east.toFixed(4)}`;
  const ql = `[out:json][timeout:12];(${config.queryBody(bbox)});out center 60;`;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `data=${encodeURIComponent(ql)}`,
        signal,
      });
      if (!response.ok) continue;
      const data = (await response.json()) as {
        elements?: Array<{
          type: string;
          id: number;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }>;
      };
      const results: OverpassPlace[] = [];
      for (const el of data.elements || []) {
        const lat = el.lat ?? el.center?.lat;
        const lng = el.lon ?? el.center?.lon;
        if (typeof lat !== "number" || typeof lng !== "number") continue;
        const name = el.tags?.["name:vi"] || el.tags?.name || config.label;
        results.push({
          id: `${layerId}-${el.type}-${el.id}`,
          name,
          lat,
          lng,
          layerId,
        });
      }
      placesCache.set(cacheKey, results);
      return results;
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        return [];
      }
      // Try next endpoint silently
    }
  }

  return [];
}

/**
 * Kiểm tra điểm (lat, lng) có nằm trong đa giác polygon [[lat, lng], ...] bằng ray casting.
 */
export function isPointInPolygon(
  lat: number,
  lng: number,
  polygon: Array<[number, number]>,
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const yi = polygon[i][0];
    const xi = polygon[i][1];
    const yj = polygon[j][0];
    const xj = polygon[j][1];

    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
