/**
 * Static 0đ Hanoi POI & 12-District Boundary Loader, Cache & Viewport Filter.
 *
 * Serves real pre-synced OpenStreetMap (ODbL) POIs and geoBoundaries VNM ADM2
 * (CC BY 3.0 IGO) 12-district polygons from CDN-cached `/data/*.json` files.
 * Zero runtime Overpass API calls.
 */

import { HANOI_DISTRICTS_GEOJSON } from "@/data/hanoi-districts-geo";

export type HanoiPoiLayerId =
  | "universities"
  | "schools"
  | "hospitals"
  | "clinics"
  | "convenience"
  | "supermarkets"
  | "parking"
  | "metro"
  | "parks"
  | "embassies";

export interface HanoiPoiItem {
  id: string;
  name: string;
  lat: number;
  lng: number;
  layerId: HanoiPoiLayerId;
  tier?: 1 | 2;
  address?: string;
  /** Classification key (see POI_SUBTYPE_LABELS), always shown in the detail popup. */
  subtype?: string;
  /** "international" for international schools / universities, "local" otherwise. */
  scope?: "international" | "local";
  /** University hierarchy: main campus vs. branch / faculty. */
  campus?: "main" | "branch";
  /** Parking: "customers" = guests of a named building / mall only. */
  access?: "customers";
  /** Parking: vehicle types when known ("car" | "motorcycle" | "bicycle"). */
  vehicles?: string[];
  /** Parking: "yes" | "no" when mapped. */
  fee?: "yes" | "no";
  charge?: string;
  capacity?: number;
  hours?: string;
}

export interface HanoiPoiLayerPayload {
  layerId: HanoiPoiLayerId;
  version: string;
  generatedAt: string;
  count: number;
  items: HanoiPoiItem[];
}

export interface HanoiPoiManifestLayerEntry {
  file: string;
  count: number;
  bytes: number;
}

export interface HanoiPoiManifest {
  version: string;
  generatedAt: string;
  source: string;
  districtsFile: string;
  layers: Record<HanoiPoiLayerId, HanoiPoiManifestLayerEntry>;
}

export interface HanoiPoiLayerConfig {
  id: HanoiPoiLayerId;
  label: string;
  labelEn: string;
  shortLabel: string;
  shortLabelEn: string;
  iconKey: string;
  /** Inner SVG geometry for a 24x24 Lucide icon viewBox (stroke="currentColor"). */
  svgPaths: string;
  strokeColor: string;
  bgColor: string;
  borderColor: string;
  minZoom: number;
  tier1MinZoom: number;
  maxVisible: number;
  gridPx: number;
}

export interface HanoiDistrictGeoFeature {
  type: "Feature";
  properties: {
    name: string;
    slug: string;
    fillColor: string;
    strokeColor: string;
  };
  geometry:
    | {
        type: "Polygon";
        coordinates: number[][][];
      }
    | {
        type: "MultiPolygon";
        coordinates: number[][][][];
      };
}

export interface HanoiDistrictGeoCollection {
  type: "FeatureCollection";
  metadata?: {
    source: string;
    license: string;
    boundaryID?: string;
    generatedAt: string;
    districtCount: number;
  };
  features: HanoiDistrictGeoFeature[];
}

export interface PoiGeoBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export type PoiProjectFn = (lat: number, lng: number) => { x: number; y: number };

/**
 * Approved Gate 0 pastel palette for all 12 Hanoi urban districts (matching HANOI_DISTRICTS).
 */
export const HANOI_DISTRICT_PASTEL_PALETTE: Record<
  string,
  { fill: string; stroke: string }
> = {
  "Ba Đình": { fill: "#5EEAD4", stroke: "#0F766E" },
  "Hoàn Kiếm": { fill: "#FDE047", stroke: "#A16207" },
  "Tây Hồ": { fill: "#7DD3FC", stroke: "#0369A1" },
  "Cầu Giấy": { fill: "#C4B5FD", stroke: "#6D28D9" },
  "Đống Đa": { fill: "#FDA4AF", stroke: "#BE123C" },
  "Hai Bà Trưng": { fill: "#FDBA74", stroke: "#C2410C" },
  "Thanh Xuân": { fill: "#86EFAC", stroke: "#15803D" },
  "Hoàng Mai": { fill: "#F0ABFC", stroke: "#A21CAF" },
  "Long Biên": { fill: "#BEF264", stroke: "#4D7C0F" },
  "Nam Từ Liêm": { fill: "#93C5FD", stroke: "#1D4ED8" },
  "Bắc Từ Liêm": { fill: "#FCD34D", stroke: "#B45309" },
  "Hà Đông": { fill: "#F9A8D4", stroke: "#9D174D" },
};

/**
 * Exact 10 POI utility layers with non-colliding colors vs the 4 apartment node colors
 * (Purple #7C3AED, Green #16A34A, Yellow #CA8A04, Gray #64748B) and distinct Lucide icons.
 */
export const HANOI_POI_LAYERS: ReadonlyArray<HanoiPoiLayerConfig> = [
  {
    id: "universities",
    label: "Trường đại học",
    labelEn: "Universities",
    shortLabel: "Đại học",
    shortLabelEn: "Universities",
    iconKey: "graduation-cap",
    svgPaths:
      '<path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
    strokeColor: "#4338CA",
    bgColor: "#EEF2FF",
    borderColor: "#A5B4FC",
    tier1MinZoom: 13,
    minZoom: 15,
    maxVisible: 60,
    gridPx: 26,
  },
  {
    id: "schools",
    label: "Trường học",
    labelEn: "Schools",
    shortLabel: "Trường học",
    shortLabelEn: "Schools",
    iconKey: "school",
    svgPaths:
      '<path d="M14 22v-4a2 2 0 1 0-4 0v4"/><path d="m18 10 3.447 1.724a1 1 0 0 1 .553.894V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7.382a1 1 0 0 1 .553-.894L6 10"/><path d="M18 5v17"/><path d="m4 6 7.106-3.553a2 2 0 0 1 1.788 0L20 6"/><path d="M6 5v17"/><circle cx="12" cy="9" r="2"/>',
    strokeColor: "#2563EB",
    bgColor: "#EFF6FF",
    borderColor: "#93C5FD",
    tier1MinZoom: 14,
    minZoom: 16,
    maxVisible: 70,
    gridPx: 28,
  },
  {
    id: "hospitals",
    label: "Bệnh viện",
    labelEn: "Hospitals",
    shortLabel: "Bệnh viện",
    shortLabelEn: "Hospitals",
    iconKey: "hospital",
    svgPaths:
      '<path d="M12 6v4"/><path d="M14 14h-4"/><path d="M14 18h-4"/><path d="M14 8h-4"/><path d="M18 12h2a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h2"/><path d="M18 22V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v18"/>',
    strokeColor: "#DC2626",
    bgColor: "#FEF2F2",
    borderColor: "#FCA5A5",
    tier1MinZoom: 13,
    minZoom: 14,
    maxVisible: 50,
    gridPx: 26,
  },
  {
    id: "clinics",
    label: "Phòng khám",
    labelEn: "Clinics",
    shortLabel: "Phòng khám",
    shortLabelEn: "Clinics",
    iconKey: "stethoscope",
    svgPaths:
      '<path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/>',
    strokeColor: "#C026D3",
    bgColor: "#FDF4FF",
    borderColor: "#F0ABFC",
    tier1MinZoom: 15,
    minZoom: 16,
    maxVisible: 70,
    gridPx: 28,
  },
  {
    id: "convenience",
    label: "Tạp hóa & Tiện lợi",
    labelEn: "Groceries & Convenience",
    shortLabel: "Tạp hóa",
    shortLabelEn: "Groceries",
    iconKey: "shopping-basket",
    svgPaths:
      '<path d="m15 11-1 9"/><path d="m19 11-4-7"/><path d="M2 11h20"/><path d="m3.5 11 1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4"/><path d="M4.5 15.5h15"/><path d="m5 11 4-7"/><path d="m9 11 1 9"/>',
    strokeColor: "#EA580C",
    bgColor: "#FFF7ED",
    borderColor: "#FDBA74",
    tier1MinZoom: 15,
    minZoom: 17,
    maxVisible: 80,
    gridPx: 30,
  },
  {
    id: "supermarkets",
    label: "Siêu thị & TTTM",
    labelEn: "Supermarkets & Malls",
    shortLabel: "Siêu thị",
    shortLabelEn: "Supermarkets",
    iconKey: "shopping-cart",
    svgPaths:
      '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
    strokeColor: "#BE185D",
    bgColor: "#FDF2F8",
    borderColor: "#F9A8D4",
    tier1MinZoom: 13,
    minZoom: 14,
    maxVisible: 70,
    gridPx: 26,
  },
  {
    id: "parking",
    label: "Bãi đỗ xe",
    labelEn: "Parking",
    shortLabel: "Bãi đỗ xe",
    shortLabelEn: "Parking",
    iconKey: "square-parking",
    svgPaths:
      '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 17V7h4a3 3 0 0 1 0 6H9"/>',
    strokeColor: "#0284C7",
    bgColor: "#F0F9FF",
    borderColor: "#7DD3FC",
    tier1MinZoom: 15,
    minZoom: 17,
    maxVisible: 80,
    gridPx: 30,
  },
  {
    id: "metro",
    label: "Ga Metro & tàu",
    labelEn: "Metro & Train Stations",
    shortLabel: "Metro",
    shortLabelEn: "Metro",
    iconKey: "train-front",
    svgPaths:
      '<path d="M8 3.1V7a4 4 0 0 0 8 0V3.1"/><path d="m9 15-1-1"/><path d="m15 15 1-1"/><path d="M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z"/><path d="m8 19-2 3"/><path d="m16 19 2 3"/>',
    strokeColor: "#0D9488",
    bgColor: "#F0FDFA",
    borderColor: "#5EEAD4",
    tier1MinZoom: 13,
    minZoom: 13,
    maxVisible: 50,
    gridPx: 26,
  },
  {
    id: "parks",
    label: "Công viên",
    labelEn: "Parks",
    shortLabel: "Công viên",
    shortLabelEn: "Parks",
    iconKey: "trees",
    svgPaths:
      '<path d="M10 10v.2A3 3 0 0 1 8.9 16H5a3 3 0 0 1-1-5.8V10a3 3 0 0 1 6 0Z"/><path d="M7 16v6"/><path d="M13 19v3"/><path d="M12 19h8.3a1 1 0 0 0 .7-1.7L18 14h.3a1 1 0 0 0 .7-1.7L16 9h.2a1 1 0 0 0 .8-1.7L13 3l-1.4 1.5"/>',
    strokeColor: "#4D7C0F",
    bgColor: "#F7FEE7",
    borderColor: "#BEF264",
    tier1MinZoom: 13,
    minZoom: 13,
    maxVisible: 50,
    gridPx: 26,
  },
  {
    id: "embassies",
    label: "Đại sứ quán",
    labelEn: "Embassies",
    shortLabel: "ĐS quán",
    shortLabelEn: "Embassies",
    iconKey: "landmark",
    svgPaths:
      '<line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/>',
    strokeColor: "#854D0E",
    bgColor: "#FAF5EF",
    borderColor: "#D6B48C",
    tier1MinZoom: 13,
    minZoom: 13,
    maxVisible: 50,
    gridPx: 26,
  },
];

export const POI_SUBTYPE_LABELS: Readonly<
  Record<string, { vi: string; en: string }>
> = Object.freeze({
  // Y tế (hospitals)
  hospital: { vi: "Bệnh viện", en: "Hospital" },
  hospital_general: { vi: "Bệnh viện đa khoa", en: "General hospital" },
  hospital_specialty: { vi: "Bệnh viện chuyên khoa", en: "Specialty hospital" },
  hospital_international: { vi: "Bệnh viện quốc tế", en: "International hospital" },
  clinic: { vi: "Phòng khám", en: "Clinic" },
  clinic_general: { vi: "Phòng khám đa khoa", en: "General clinic" },
  clinic_specialty: { vi: "Phòng khám chuyên khoa", en: "Specialty clinic" },
  laboratory: { vi: "Trung tâm xét nghiệm", en: "Medical laboratory" },
  health_station: { vi: "Trạm y tế", en: "Health station" },
  pharmacy: { vi: "Nhà thuốc", en: "Pharmacy" },
  doctors: { vi: "Phòng khám bác sĩ", en: "Doctor's office" },
  dentist: { vi: "Phòng khám nha khoa", en: "Dentist" },
  // Giáo dục (universities & schools)
  school: { vi: "Trường học", en: "School" },
  university: { vi: "Trường đại học", en: "University" },
  academy: { vi: "Học viện", en: "Academy (university level)" },
  conservatory: { vi: "Nhạc viện", en: "Conservatory" },
  college: { vi: "Trường cao đẳng", en: "College" },
  vocational: { vi: "Trường trung cấp / nghề", en: "Vocational school" },
  kindergarten: { vi: "Trường mầm non", en: "Kindergarten" },
  primary: { vi: "Trường tiểu học", en: "Primary school" },
  lower_secondary: { vi: "Trường THCS", en: "Lower secondary school" },
  upper_secondary: { vi: "Trường THPT", en: "Upper secondary school" },
  multi_level: { vi: "Trường liên cấp", en: "Multi-level school" },
  // Tạp hóa & Tiện lợi (convenience)
  convenience: { vi: "Cửa hàng tiện lợi", en: "Convenience store" },
  minimarket: { vi: "Siêu thị mini", en: "Minimarket" },
  grocery: { vi: "Tạp hóa", en: "Grocery store" },
  general_store: { vi: "Cửa hàng bách hóa", en: "General store" },
  fresh_food: { vi: "Thực phẩm sạch", en: "Fresh & clean food" },
  marketplace: { vi: "Chợ dân sinh", en: "Local market" },
  // Siêu thị & TTTM (supermarkets)
  supermarket: { vi: "Siêu thị", en: "Supermarket" },
  mall: { vi: "Trung tâm thương mại (TTTM)", en: "Shopping mall" },
  department_store: { vi: "Trung tâm bách hóa", en: "Department store" },
  hypermarket: { vi: "Đại siêu thị", en: "Hypermarket" },
  // Bãi gửi xe (parking)
  surface: { vi: "Bãi gửi xe ngoài trời", en: "Surface parking" },
  underground: { vi: "Hầm gửi xe", en: "Underground parking" },
  "multi-storey": { vi: "Nhà gửi xe nhiều tầng", en: "Multi-storey parking" },
  rooftop: { vi: "Bãi gửi xe tầng mái", en: "Rooftop parking" },
  street_side: { vi: "Đỗ xe ven đường", en: "Street-side parking" },
  on_kerb: { vi: "Đỗ xe trên vỉa hè", en: "Kerbside parking" },
  shoulder: { vi: "Đỗ xe lề đường", en: "Roadside shoulder parking" },
  lane: { vi: "Đỗ xe làn đường", en: "Roadside lane parking" },
  sheds: { vi: "Nhà để xe có mái che", en: "Covered parking shed" },
  carports: { vi: "Khu để xe có mái che", en: "Carport parking" },
  garage_boxes: { vi: "Khu nhà để xe riêng", en: "Garage boxes" },
  parking: { vi: "Bãi gửi xe", en: "Parking lot" },
  motorcycle: { vi: "Bãi gửi xe máy", en: "Motorcycle parking" },
  // Metro & tàu (metro)
  metro_2a: {
    vi: "Tuyến Metro 2A (Cát Linh – Hà Đông)",
    en: "Metro Line 2A (Cat Linh – Ha Dong)",
  },
  metro_3: {
    vi: "Tuyến Metro 3 (Nhổn – Ga Hà Nội)",
    en: "Metro Line 3 (Nhon – Hanoi Station)",
  },
  subway: { vi: "Ga tàu điện / Metro", en: "Metro station" },
  station: { vi: "Nhà ga", en: "Train station" },
  halt: { vi: "Điểm dừng tàu", en: "Train halt" },
  // Công viên (parks)
  park: { vi: "Công viên", en: "Park" },
  garden: { vi: "Vườn hoa", en: "Garden" },
  playground: { vi: "Sân chơi", en: "Playground" },
  // Đại sứ quán (embassies)
  embassy: { vi: "Đại sứ quán", en: "Embassy" },
  consulate: { vi: "Lãnh sự quán", en: "Consulate" },
  liaison: { vi: "Văn phòng liên lạc", en: "Liaison office" },
  diplomatic: { vi: "Cơ quan ngoại giao", en: "Diplomatic mission" },
});

export function localizePoiLayerLabel(
  cfg: Pick<HanoiPoiLayerConfig, "label" | "labelEn">,
  locale: "vi" | "en" = "vi",
): string {
  return locale === "en" ? cfg.labelEn : cfg.label;
}

export function localizePoiLayerShortLabel(
  cfg: Pick<HanoiPoiLayerConfig, "shortLabel" | "shortLabelEn">,
  locale: "vi" | "en" = "vi",
): string {
  return locale === "en" ? cfg.shortLabelEn : cfg.shortLabel;
}

export function localizePoiSubtype(
  subtype: string | undefined | null,
  locale: "vi" | "en" = "vi",
  layerId?: HanoiPoiLayerId,
): string {
  const raw = typeof subtype === "string" ? subtype.trim() : "";
  if (!raw) return "";
  const key = raw.toLowerCase();
  void layerId;
  const mapped = POI_SUBTYPE_LABELS[key];
  if (mapped) {
    return locale === "en" ? mapped.en : mapped.vi;
  }
  // Tránh làm lọt nhãn kỹ thuật OSM tiếng Anh gốc dạng snake_case/kebab-case ra giao diện tiếng Việt
  if (/^[a-z0-9_-]+$/.test(key)) {
    if (locale === "en") {
      const words = key.replace(/[_-]+/g, " ").trim();
      return words ? words.charAt(0).toUpperCase() + words.slice(1) : "";
    }
    return "";
  }
  return raw;
}

const VEHICLE_LABELS: Record<string, { vi: string; en: string }> = {
  car: { vi: "ô tô", en: "car" },
  motorcycle: { vi: "xe máy", en: "motorbike" },
  bicycle: { vi: "xe đạp", en: "bicycle" },
};

/**
 * Human readable detail lines for the POI popup (classification first, then
 * hierarchy / scope / parking facts when the dataset has them).
 */
export function getPoiDetailParts(
  item: Pick<
    HanoiPoiItem,
    "subtype" | "scope" | "campus" | "access" | "vehicles" | "fee" | "charge" | "capacity" | "hours"
  >,
  locale: "vi" | "en" = "vi",
  layerId?: HanoiPoiLayerId,
): string[] {
  const vi = locale !== "en";
  const parts: string[] = [];
  const subtype = localizePoiSubtype(item.subtype, locale, layerId);
  if (subtype) parts.push(subtype);
  if (item.scope === "international") parts.push(vi ? "Quốc tế" : "International");
  if (item.campus === "main") parts.push(vi ? "Cơ sở chính" : "Main campus");
  else if (item.campus === "branch") parts.push(vi ? "Cơ sở phụ / khoa" : "Branch / faculty");
  if (item.access === "customers") parts.push(vi ? "Dành cho khách của tòa nhà" : "Building customers only");
  if (Array.isArray(item.vehicles) && item.vehicles.length > 0) {
    const names = item.vehicles
      .map((v) => VEHICLE_LABELS[v]?.[vi ? "vi" : "en"])
      .filter(Boolean)
      .join(", ");
    if (names) parts.push((vi ? "Loại xe: " : "Vehicles: ") + names);
  }
  if (item.fee === "no") parts.push(vi ? "Miễn phí" : "Free");
  else if (item.fee === "yes") {
    parts.push(
      item.charge
        ? (vi ? "Phí: " : "Fee: ") + item.charge
        : vi
          ? "Có thu phí"
          : "Paid",
    );
  } else if (item.charge) {
    parts.push((vi ? "Phí: " : "Fee: ") + item.charge);
  }
  if (typeof item.capacity === "number" && item.capacity > 0) {
    parts.push(vi ? `Sức chứa: ${item.capacity} chỗ` : `Capacity: ${item.capacity} spaces`);
  }
  if (item.hours) parts.push((vi ? "Giờ mở cửa: " : "Hours: ") + item.hours);
  return parts;
}

export function getPoiDirectionsLabel(locale: "vi" | "en" = "vi"): string {
  return locale === "en"
    ? "Directions in Google Maps"
    : "Chỉ đường Google Maps";
}

export const HANOI_POI_LAYER_BY_ID: Readonly<
  Record<HanoiPoiLayerId, HanoiPoiLayerConfig>
> = Object.freeze(
  HANOI_POI_LAYERS.reduce(
    (acc, layer) => {
      acc[layer.id] = layer;
      return acc;
    },
    {} as Record<HanoiPoiLayerId, HanoiPoiLayerConfig>,
  ),
);

export function getHanoiPoiLayerConfig(
  layerId: HanoiPoiLayerId,
): HanoiPoiLayerConfig {
  return HANOI_POI_LAYER_BY_ID[layerId];
}

/** Layer ids that no longer exist -> their replacements (stale session prefs / old browsers). */
export const LEGACY_POI_LAYER_ID_MAP: Readonly<Record<string, ReadonlyArray<HanoiPoiLayerId>>> =
  Object.freeze({
    local_schools: ["schools", "universities"],
    international_schools: ["schools"],
  });

/** Maps any persisted layer id list to valid current ids (legacy ids migrated, unknown dropped, deduped). */
export function migratePoiLayerIds(ids: ReadonlyArray<unknown>): HanoiPoiLayerId[] {
  const out: HanoiPoiLayerId[] = [];
  const push = (id: string) => {
    if (HANOI_POI_LAYER_BY_ID[id as HanoiPoiLayerId] && !out.includes(id as HanoiPoiLayerId)) {
      out.push(id as HanoiPoiLayerId);
    }
  };
  for (const raw of ids) {
    if (typeof raw !== "string") continue;
    const legacy = LEGACY_POI_LAYER_ID_MAP[raw];
    if (legacy) legacy.forEach(push);
    else push(raw);
  }
  return out;
}

// ===============================================================
// Versioned RAM + IndexedDB cache (`hr_hanoi_poi_cache`)
// ===============================================================

const POI_DB_NAME = "hr_hanoi_poi_cache";
const POI_DB_VERSION = 2;
const POI_STORE_NAME = "datasets";
const MANIFEST_URL = "/data/pois/manifest.json";
const DISTRICTS_URL = "/data/hanoi-districts-12.json";

interface IdbCacheRecord<T> {
  version: string;
  cachedAt: number;
  data: T;
}

let manifestRamCache: HanoiPoiManifest | null = null;
let manifestInflight: Promise<HanoiPoiManifest | null> | null = null;
const poiLayerRamCache = new Map<HanoiPoiLayerId, HanoiPoiItem[]>();
const poiLayerInflight = new Map<HanoiPoiLayerId, Promise<HanoiPoiItem[]>>();
let districtsRamCache: HanoiDistrictGeoCollection | null = null;
let districtsInflight: Promise<HanoiDistrictGeoCollection> | null = null;

function openPoiCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(POI_DB_NAME, POI_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(POI_STORE_NAME)) {
        db.createObjectStore(POI_STORE_NAME);
      } else {
        // v2 (10-layer dataset): drop everything cached under legacy layer ids / old schema.
        req.transaction?.objectStore(POI_STORE_NAME).clear();
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readIdbRecord<T>(key: string): Promise<IdbCacheRecord<T> | null> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return null;
  }
  try {
    const db = await openPoiCacheDb();
    try {
      return await new Promise<IdbCacheRecord<T> | null>((resolve, reject) => {
        const tx = db.transaction(POI_STORE_NAME, "readonly");
        const req = tx.objectStore(POI_STORE_NAME).get(key);
        req.onsuccess = () => {
          const val = req.result as IdbCacheRecord<T> | undefined;
          if (val && typeof val.version === "string" && val.data !== undefined) {
            resolve(val);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

async function writeIdbRecord<T>(
  key: string,
  version: string,
  data: T,
): Promise<void> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return;
  }
  try {
    const db = await openPoiCacheDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(POI_STORE_NAME, "readwrite");
        const record: IdbCacheRecord<T> = {
          version,
          cachedAt: Date.now(),
          data,
        };
        tx.objectStore(POI_STORE_NAME).put(record, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // IndexedDB unavailable or quota exceeded — RAM cache remains active.
  }
}

function createInternalFetchSignal(timeoutMs = 12_000): AbortSignal | undefined {
  if (
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function"
  ) {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

export async function fetchHanoiPoiManifest(
  _signal?: AbortSignal,
): Promise<HanoiPoiManifest | null> {
  if (manifestRamCache) return manifestRamCache;
  if (manifestInflight) return manifestInflight;

  manifestInflight = (async () => {
    try {
      const res = await fetch(MANIFEST_URL, {
        signal: createInternalFetchSignal(10_000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as HanoiPoiManifest;
      if (!json || typeof json.version !== "string" || !json.layers) {
        return null;
      }
      manifestRamCache = json;
      return json;
    } catch {
      return null;
    } finally {
      manifestInflight = null;
    }
  })();

  return manifestInflight;
}

export async function fetchHanoiPoiLayer(
  layerId: HanoiPoiLayerId,
  _signal?: AbortSignal,
): Promise<HanoiPoiItem[]> {
  if (!HANOI_POI_LAYER_BY_ID[layerId]) return [];
  const ramHit = poiLayerRamCache.get(layerId);
  if (ramHit) return ramHit;

  const existingInflight = poiLayerInflight.get(layerId);
  if (existingInflight) return existingInflight;

  const task = (async (): Promise<HanoiPoiItem[]> => {
    const idbKey = `poi:${layerId}`;
    const manifest = await fetchHanoiPoiManifest();
    const expectedVersion = manifest?.version || null;

    const idbHit = await readIdbRecord<HanoiPoiItem[]>(idbKey);
    if (
      idbHit &&
      Array.isArray(idbHit.data) &&
      (!expectedVersion || idbHit.version === expectedVersion)
    ) {
      poiLayerRamCache.set(layerId, idbHit.data);
      return idbHit.data;
    }

    const url = manifest?.layers?.[layerId]?.file || `/data/pois/${layerId}.json`;
    try {
      const res = await fetch(url, {
        signal: createInternalFetchSignal(15_000),
      });
      if (!res.ok) {
        if (idbHit && Array.isArray(idbHit.data)) {
          poiLayerRamCache.set(layerId, idbHit.data);
          return idbHit.data;
        }
        throw new Error(`POI layer "${layerId}" HTTP ${res.status}`);
      }
      const payload = (await res.json()) as HanoiPoiLayerPayload;
      if (!Array.isArray(payload?.items)) {
        throw new Error(`POI layer "${layerId}" invalid payload`);
      }
      const items = payload.items;
      poiLayerRamCache.set(layerId, items);
      const version =
        typeof payload?.version === "string"
          ? payload.version
          : expectedVersion || "v1";
      void writeIdbRecord(idbKey, version, items);
      return items;
    } catch (err) {
      if (idbHit && Array.isArray(idbHit.data)) {
        poiLayerRamCache.set(layerId, idbHit.data);
        return idbHit.data;
      }
      throw err;
    }
  })();

  poiLayerInflight.set(layerId, task);
  try {
    return await task;
  } finally {
    poiLayerInflight.delete(layerId);
  }
}

function enrichDistrictCollectionColors(
  collection: {
    type: "FeatureCollection";
    metadata?: HanoiDistrictGeoCollection["metadata"];
    features: Array<{
      type: "Feature";
      properties: {
        name: string;
        slug: string;
        fillColor?: string;
        strokeColor?: string;
      };
      geometry: HanoiDistrictGeoFeature["geometry"];
    }>;
  },
): HanoiDistrictGeoCollection {
  return {
    type: "FeatureCollection",
    ...(collection.metadata ? { metadata: collection.metadata } : {}),
    features: collection.features.map((feature) => {
      const palette = HANOI_DISTRICT_PASTEL_PALETTE[feature.properties.name];
      return {
        type: "Feature",
        properties: {
          name: feature.properties.name,
          slug: feature.properties.slug,
          fillColor: feature.properties.fillColor || palette?.fill || "#CBD5E1",
          strokeColor:
            feature.properties.strokeColor || palette?.stroke || "#475569",
        },
        geometry: feature.geometry,
      };
    }),
  };
}

function getFallbackDistrictsGeoJson(): HanoiDistrictGeoCollection {
  return enrichDistrictCollectionColors(HANOI_DISTRICTS_GEOJSON);
}

export async function fetchHanoiDistrictsGeoJson(
  _signal?: AbortSignal,
): Promise<HanoiDistrictGeoCollection> {
  if (districtsRamCache) return districtsRamCache;
  if (districtsInflight) return districtsInflight;

  districtsInflight = (async (): Promise<HanoiDistrictGeoCollection> => {
    const idbKey = "districts:hanoi-12";
    const manifest = await fetchHanoiPoiManifest();
    const expectedVersion = manifest?.version || null;

    const idbHit = await readIdbRecord<HanoiDistrictGeoCollection>(idbKey);
    if (
      idbHit &&
      Array.isArray(idbHit.data?.features) &&
      idbHit.data.features.length === 12 &&
      (!expectedVersion || idbHit.version === expectedVersion)
    ) {
      const enriched = enrichDistrictCollectionColors(idbHit.data);
      districtsRamCache = enriched;
      return enriched;
    }

    const url = manifest?.districtsFile || DISTRICTS_URL;
    try {
      const res = await fetch(url, {
        signal: createInternalFetchSignal(15_000),
      });
      if (!res.ok) {
        if (idbHit && Array.isArray(idbHit.data?.features)) {
          return enrichDistrictCollectionColors(idbHit.data);
        }
        return getFallbackDistrictsGeoJson();
      }
      const raw = (await res.json()) as HanoiDistrictGeoCollection;
      if (!Array.isArray(raw?.features) || raw.features.length === 0) {
        return getFallbackDistrictsGeoJson();
      }
      const enriched = enrichDistrictCollectionColors(raw);
      districtsRamCache = enriched;
      const version =
        expectedVersion ||
        raw.metadata?.generatedAt?.slice(0, 10) ||
        "v1";
      void writeIdbRecord(idbKey, version, enriched);
      return enriched;
    } catch {
      if (idbHit && Array.isArray(idbHit.data?.features)) {
        return enrichDistrictCollectionColors(idbHit.data);
      }
      return getFallbackDistrictsGeoJson();
    }
  })();

  try {
    return await districtsInflight;
  } finally {
    districtsInflight = null;
  }
}

/**
 * Viewport bounds + zoom tier + pixel-grid anti-overlap filter.
 * Runs synchronously in < 5ms even on 1,200+ POIs.
 *
 * - `zoom < config.tier1MinZoom` -> returns `[]` (caller shows zoom-in prompt).
 * - `config.tier1MinZoom <= zoom < config.minZoom` -> tier 1 items only.
 * - `zoom >= config.minZoom` -> all tiers (tier 1 prioritized over tier 2).
 */
export function filterVisiblePoisInBounds(
  items: ReadonlyArray<HanoiPoiItem>,
  config: Pick<
    HanoiPoiLayerConfig,
    "tier1MinZoom" | "minZoom" | "maxVisible" | "gridPx"
  >,
  bounds: PoiGeoBounds,
  zoom: number,
  projectFn: PoiProjectFn,
): HanoiPoiItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  if (zoom < config.tier1MinZoom) return [];

  const tier1Only = zoom < config.minZoom;
  const inBounds: HanoiPoiItem[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (
      item.lat < bounds.south ||
      item.lat > bounds.north ||
      item.lng < bounds.west ||
      item.lng > bounds.east
    ) {
      continue;
    }
    if (tier1Only && item.tier !== 1) {
      continue;
    }
    inBounds.push(item);
  }

  if (inBounds.length === 0) return [];

  // Prioritize tier 1 landmarks over tier 2, with deterministic tie-breaking
  inBounds.sort((a, b) => {
    const tierDiff = (a.tier ?? 2) - (b.tier ?? 2);
    if (tierDiff !== 0) return tierDiff;
    return a.id.localeCompare(b.id);
  });

  const cellSize = Math.max(1, config.gridPx);
  const maxVisible = Math.max(0, config.maxVisible);
  const occupiedCells = new Set<string>();
  const visible: HanoiPoiItem[] = [];

  for (let i = 0; i < inBounds.length; i++) {
    if (visible.length >= maxVisible) break;
    const item = inBounds[i];
    const pt = projectFn(item.lat, item.lng);
    const cellKey = `${Math.floor(pt.x / cellSize)}:${Math.floor(pt.y / cellSize)}`;
    if (occupiedCells.has(cellKey)) continue;
    occupiedCells.add(cellKey);
    visible.push(item);
  }

  return visible;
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
