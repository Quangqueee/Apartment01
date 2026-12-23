import type { Apartment, ApartmentGeo } from "@/lib/types";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface NearbyPoi {
  name: string;
  category: "Trường học" | "Bệnh viện" | "Công viên" | "Mua sắm" | "Giao thông";
  distanceHint: string;
}

export const DISTRICT_CENTERS: Record<string, GeoPoint> = {
  "Đống Đa": { lat: 21.0181, lng: 105.8292 },
  "Thanh Xuân": { lat: 20.9937, lng: 105.8058 },
  "Ba Đình": { lat: 21.0338, lng: 105.8141 },
  "Cầu Giấy": { lat: 21.0362, lng: 105.7906 },
  "Hai Bà Trưng": { lat: 21.0085, lng: 105.8515 },
  "Tây Hồ": { lat: 21.0706, lng: 105.8245 },
  "Hoàn Kiếm": { lat: 21.0285, lng: 105.8542 },
  "Nam Từ Liêm": { lat: 21.0189, lng: 105.7644 },
  "Bắc Từ Liêm": { lat: 21.0746, lng: 105.7634 },
  "Hoàng Mai": { lat: 20.9752, lng: 105.8576 },
  "Long Biên": { lat: 21.0365, lng: 105.8935 },
  "Hà Đông": { lat: 20.9714, lng: 105.7788 },
};

export const HANOI_DEFAULT_CENTER: GeoPoint = { lat: 21.0245, lng: 105.8225 };

export const DISTRICT_POIS: Record<string, NearbyPoi[]> = {
  "Đống Đa": [
    { name: "Ga Cát Linh / Đường sắt trên cao", category: "Giao thông", distanceHint: "Khu trung tâm" },
    { name: "Bệnh viện Bạch Mai & ĐH Y Hà Nội", category: "Bệnh viện", distanceHint: "Lân cận Trường Chinh" },
    { name: "Trung tâm thương mại Vincom Phạm Ngọc Thạch", category: "Mua sắm", distanceHint: "Trung tâm quận" },
    { name: "Văn Miếu – Quốc Tử Giám", category: "Công viên", distanceHint: "Di tích trung tâm" },
  ],
  "Thanh Xuân": [
    { name: "Trung tâm thương mại Royal City", category: "Mua sắm", distanceHint: "Khu Ngã Tư Sở" },
    { name: "Ga Thượng Đình / Nguyễn Trãi", category: "Giao thông", distanceHint: "Trục Nguyễn Trãi" },
    { name: "Đại học Khoa học Tự nhiên & Nhân văn", category: "Trường học", distanceHint: "Khu Thanh Xuân Trung" },
    { name: "Công viên Thanh Xuân", category: "Công viên", distanceHint: "Khu Trung Hòa – Nhân Chính" },
  ],
  "Ba Đình": [
    { name: "Tòa nhà Lotte Center & Metropolis Liễu Giai", category: "Mua sắm", distanceHint: "Trục Liễu Giai" },
    { name: "Công viên Thủ Lệ", category: "Công viên", distanceHint: "Khu Cầu Giấy – Kim Mã" },
    { name: "Bệnh viện Nhi Trung ương", category: "Bệnh viện", distanceHint: "Khu La Thành" },
    { name: "Quảng trường Ba Đình", category: "Công viên", distanceHint: "Trung tâm hành chính" },
  ],
  "Cầu Giấy": [
    { name: "Công viên Cầu Giấy", category: "Công viên", distanceHint: "Khu Dịch Vọng" },
    { name: "Đại học Quốc gia Hà Nội", category: "Trường học", distanceHint: "Trục Xuân Thủy" },
    { name: "Ga Cầu Giấy (tuyến Nhổn)", category: "Giao thông", distanceHint: "Nút giao Cầu Giấy" },
    { name: "Khu văn phòng Duy Tân – Keangnam", category: "Mua sắm", distanceHint: "Trục Phạm Hùng" },
  ],
  "Hai Bà Trưng": [
    { name: "Công viên Thống Nhất", category: "Công viên", distanceHint: "Trục Lê Duẩn – Đại Cồ Việt" },
    { name: "Đại học Bách Khoa & Kinh tế Quốc dân", category: "Trường học", distanceHint: "Khu Bạch Mai" },
    { name: "Trung tâm thương mại Vincom Bà Triệu", category: "Mua sắm", distanceHint: "Trục Bà Triệu" },
    { name: "Trung tâm thương mại Times City", category: "Mua sắm", distanceHint: "Trục Minh Khai" },
  ],
  "Tây Hồ": [
    { name: "Hồ Tây & Đường ven hồ", category: "Công viên", distanceHint: "Trung tâm quận" },
    { name: "Trung tâm thương mại Lotte Mall Tây Hồ", category: "Mua sắm", distanceHint: "Trục Võ Chí Công" },
    { name: "Công viên nước Hồ Tây", category: "Công viên", distanceHint: "Khu Lạc Long Quân" },
    { name: "Khu ngoại giao đoàn Xuân La", category: "Giao thông", distanceHint: "Kết nối sân bay Nội Bài" },
  ],
  "Hoàn Kiếm": [
    { name: "Hồ Hoàn Kiếm & Phố đi bộ", category: "Công viên", distanceHint: "Trái tim Thủ đô" },
    { name: "Tràng Tiền Plaza", category: "Mua sắm", distanceHint: "Trung tâm quận" },
    { name: "Bệnh viện Hữu nghị Việt Đức", category: "Bệnh viện", distanceHint: "Trục Tràng Thi" },
    { name: "Ga Hà Nội", category: "Giao thông", distanceHint: "Trục Lê Duẩn" },
  ],
  "Nam Từ Liêm": [
    { name: "Tòa nhà Keangnam Landmark 72", category: "Mua sắm", distanceHint: "Trục Phạm Hùng" },
    { name: "Bến xe Mỹ Đình", category: "Giao thông", distanceHint: "Trung tâm Mỹ Đình" },
    { name: "Sân vận động Quốc gia Mỹ Đình", category: "Công viên", distanceHint: "Khu Lê Đức Thọ" },
    { name: "Trung tâm thương mại The Garden", category: "Mua sắm", distanceHint: "Khu Mễ Trì" },
  ],
};

function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Kiểm tra tọa độ có nằm trong phạm vi Hà Nội hợp lý hay không.
 */
export function isValidHanoiCoords(
  lat: unknown,
  lng: unknown,
): lat is number {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 20.8 &&
    lat <= 21.35 &&
    lng >= 105.5 &&
    lng <= 106.1
  );
}

export interface DistrictBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/**
 * Vùng bao an toàn (bounding box) theo quận/huyện Hà Nội (nới ~1.2km quanh ranh giới tĩnh
 * để không loại nhầm các tuyến phố giáp ranh giữa 2 quận).
 */
export const HANOI_DISTRICT_BOUNDS: Record<string, DistrictBounds> = {
  "ba dinh": { minLat: 21.013, maxLat: 21.058, minLng: 105.79, maxLng: 105.86 },
  "hoan kiem": { minLat: 21.007, maxLat: 21.05, minLng: 105.83, maxLng: 105.876 },
  "dong da": { minLat: 20.988, maxLat: 21.036, minLng: 105.791, maxLng: 105.853 },
  "hai ba trung": { minLat: 20.981, maxLat: 21.032, minLng: 105.83, maxLng: 105.892 },
  "tay ho": { minLat: 21.026, maxLat: 21.107, minLng: 105.782, maxLng: 105.867 },
  "cau giay": { minLat: 20.995, maxLat: 21.066, minLng: 105.758, maxLng: 105.815 },
  "thanh xuan": { minLat: 20.967, maxLat: 21.017, minLng: 105.778, maxLng: 105.845 },
  "nam tu liem": { minLat: 20.97, maxLat: 21.058, minLng: 105.712, maxLng: 105.799 },
  "bac tu liem": { minLat: 21.025, maxLat: 21.115, minLng: 105.704, maxLng: 105.805 },
  "hoang mai": { minLat: 20.936, maxLat: 21.009, minLng: 105.811, maxLng: 105.91 },
  "long bien": { minLat: 20.985, maxLat: 21.095, minLng: 105.846, maxLng: 105.957 },
  "ha dong": { minLat: 20.925, maxLat: 20.999, minLng: 105.709, maxLng: 105.819 },
  "thanh tri": { minLat: 20.895, maxLat: 20.98, minLng: 105.78, maxLng: 105.905 },
  "gia lam": { minLat: 20.945, maxLat: 21.095, minLng: 105.89, maxLng: 106.035 },
  "hoai duc": { minLat: 20.96, maxLat: 21.09, minLng: 105.64, maxLng: 105.765 },
  "dong anh": { minLat: 21.06, maxLat: 21.22, minLng: 105.76, maxLng: 105.94 },
};

const KNOWN_FALLBACK_CENTROIDS: GeoPoint[] = [
  HANOI_DEFAULT_CENTER,
  // Các tọa độ tâm TP Hà Nội phổ biến do Geoapify / OSM / Google trả về khi fallback
  { lat: 21.02945, lng: 105.854444 },
  { lat: 21.028333, lng: 105.854041 },
  { lat: 21.028511, lng: 105.854167 },
  { lat: 21.027764, lng: 105.83416 },
  { lat: 21.028511, lng: 105.804817 },
  { lat: 21.0245, lng: 105.84117 },
  // Tâm quận do Geoapify trả về (phát hiện qua --audit-bad)
  { lat: 21.02009, lng: 105.83097 }, // Đống Đa
  { lat: 21.06895, lng: 105.81053 }, // Tây Hồ
  { lat: 21.03652, lng: 105.82684 }, // Ba Đình
  { lat: 21.029216, lng: 105.803363 }, // Cầu Giấy
  { lat: 21.03032, lng: 105.80139 }, // Nút giao Cầu Giấy (57 căn dồn cụm)
  { lat: 21.03228, lng: 105.80073 }, // Cụm Cầu Giấy phụ (13 căn khác địa chỉ)
  { lat: 20.99472, lng: 105.79977 }, // Thanh Xuân
  { lat: 20.99, lng: 105.85399 }, // Cụm Hoàng Mai (16 căn khác địa chỉ)
  ...Object.values(DISTRICT_CENTERS),
];

const CENTROID_TOLERANCE_DEG = 0.00025; // ~25–30m

export function normalizeDistrictKey(district?: string | null): string {
  if (!district) return "";
  return district
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim()
    .replace(/^(?:quan|huyen|thi\s+xa|tx\.?|q\.?)\s+/, "")
    .replace(/\s+/g, " ");
}

/**
 * Kiểm tra tọa độ có nằm trong bounding box an toàn của quận ghi trên căn hộ hay không.
 * Nếu thiếu tên quận hoặc chưa khai báo bounding box -> trả true (không chặn oan).
 */
export function isWithinDistrictBounds(
  lat: number,
  lng: number,
  district?: string | null,
): boolean {
  const key = normalizeDistrictKey(district);
  if (!key) return true;
  const bounds = HANOI_DISTRICT_BOUNDS[key];
  if (!bounds) return true;
  return (
    lat >= bounds.minLat &&
    lat <= bounds.maxLat &&
    lng >= bounds.minLng &&
    lng <= bounds.maxLng
  );
}

/**
 * Phát hiện tọa độ trùng khít tâm Hà Nội hoặc tâm quận fallback (~25–30m).
 */
export function isCentroidFallbackCoords(lat: number, lng: number): boolean {
  for (let i = 0; i < KNOWN_FALLBACK_CENTROIDS.length; i += 1) {
    const c = KNOWN_FALLBACK_CENTROIDS[i];
    if (
      Math.abs(lat - c.lat) <= CENTROID_TOLERANCE_DEG &&
      Math.abs(lng - c.lng) <= CENTROID_TOLERANCE_DEG
    ) {
      return true;
    }
  }
  return false;
}

const PRECISE_GEO_LEVELS = new Set(["exact", "sub_alley", "alley", "street"]);

const COARSE_GEO_LEVELS = new Set([
  "district",
  "city",
  "province",
  "county",
  "state",
  "country",
  "postcode",
  "fallback",
  "approximate",
  "match_by_city_or_disrict",
  "match_by_city_or_district",
  "match_by_country_or_state",
  "match_by_postcode",
]);

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export interface SuspectClusterResult {
  key: string;
  lat: number;
  lng: number;
  count: number;
  distinctAddressCount: number;
  docIds: string[];
}

/**
 * Phát hiện cụm tọa độ bị dồn bất thường (>= minCount căn với >= minDistinctAddresses địa chỉ khác nhau).
 */
export function detectSuspectCoordClusters(
  entries: Array<{ id: string; lat: number; lng: number; address?: string | null }>,
  options?: { minCount?: number; minDistinctAddresses?: number; gridDigits?: number },
): Map<string, SuspectClusterResult> {
  const minCount = options?.minCount ?? 5;
  const minDistinctAddresses = options?.minDistinctAddresses ?? 3;
  const gridDigits = options?.gridDigits ?? 4; // ~11m bucket
  const buckets = new Map<
    string,
    { sumLat: number; sumLng: number; count: number; addrs: Set<string>; docIds: string[] }
  >();

  for (const e of entries) {
    if (!Number.isFinite(e.lat) || !Number.isFinite(e.lng)) continue;
    const key = `${e.lat.toFixed(gridDigits)},${e.lng.toFixed(gridDigits)}`;
    let b = buckets.get(key);
    if (!b) {
      b = { sumLat: 0, sumLng: 0, count: 0, addrs: new Set(), docIds: [] };
      buckets.set(key, b);
    }
    b.sumLat += e.lat;
    b.sumLng += e.lng;
    b.count += 1;
    b.docIds.push(e.id);
    const normAddr = String(e.address || "").toLowerCase().replace(/\s+/g, " ").trim();
    if (normAddr) b.addrs.add(normAddr);
  }

  const flagged = new Map<string, SuspectClusterResult>();
  for (const [key, b] of buckets.entries()) {
    if (b.count >= minCount && b.addrs.size >= minDistinctAddresses) {
      flagged.set(key, {
        key,
        lat: Number((b.sumLat / b.count).toFixed(6)),
        lng: Number((b.sumLng / b.count).toFixed(6)),
        count: b.count,
        distinctAddressCount: b.addrs.size,
        docIds: b.docIds,
      });
    }
  }
  return flagged;
}

export type InternalGeoRejectReason =
  | "missing_geo"
  | "invalid_coords"
  | "missing_precision"
  | "coarse_precision"
  | "city_or_district_centroid"
  | "out_of_district_bounds"
  | "low_confidence"
  | "suspect_cluster";

export function diagnoseInternalGeo(
  rawGeo: unknown,
  district?: string | null,
): { valid: boolean; reason?: InternalGeoRejectReason } {
  if (!rawGeo || typeof rawGeo !== "object") {
    return { valid: false, reason: "missing_geo" };
  }
  const geo = rawGeo as Record<string, unknown>;
  if (!isValidHanoiCoords(geo.lat, geo.lng)) {
    return { valid: false, reason: "invalid_coords" };
  }

  const lat = geo.lat as number;
  const lng = geo.lng as number;

  if (typeof geo.source === "string" && geo.source.trim().toLowerCase() === "manual") {
    return { valid: true };
  }

  const rawPrecision =
    typeof geo.precision === "string" ? geo.precision.trim().toLowerCase() : "";
  if (!rawPrecision) {
    return { valid: false, reason: "missing_precision" };
  }
  if (COARSE_GEO_LEVELS.has(rawPrecision) || !PRECISE_GEO_LEVELS.has(rawPrecision)) {
    return { valid: false, reason: "coarse_precision" };
  }

  const extraLevels = [geo.geocodeAccuracy, geo.matchType, geo.resultType];
  for (const raw of extraLevels) {
    if (typeof raw === "string" && COARSE_GEO_LEVELS.has(raw.trim().toLowerCase())) {
      return { valid: false, reason: "coarse_precision" };
    }
  }

  if (isCentroidFallbackCoords(lat, lng)) {
    return { valid: false, reason: "city_or_district_centroid" };
  }

  if (district && !isWithinDistrictBounds(lat, lng, district)) {
    return { valid: false, reason: "out_of_district_bounds" };
  }

  if (typeof geo.confidence === "number" && geo.confidence > 0 && geo.confidence < 0.35) {
    return { valid: false, reason: "low_confidence" };
  }

  return { valid: true };
}

/**
 * Chỉ chấp nhận tọa độ thật mức đường / ngõ / ngách / chính xác cho Bản đồ nội bộ.
 * Loại bỏ mọi tọa độ thiếu precision, fallback mức quận/thành phố, trùng tâm hoặc lệch quận.
 */
export function isPreciseInternalGeo(
  rawGeo: unknown,
  district?: string | null,
): rawGeo is { lat: number; lng: number } {
  return diagnoseInternalGeo(rawGeo, district).valid;
}

function applyStableOffset(
  baseLat: number,
  baseLng: number,
  seed: string,
  minMeters: number,
  maxMeters: number,
): GeoPoint {
  const hAngle = stableHash(`${seed}:angle`);
  const hDist = stableHash(`${seed}:dist`);
  const angle = ((hAngle % 3600) / 3600) * Math.PI * 2;
  const distMeters = minMeters + ((hDist % 1000) / 1000) * (maxMeters - minMeters);
  // 1 độ vĩ ~ 111.320m; tại vĩ độ Hà Nội (21°), 1 độ kinh ~ 103.900m
  const latDelta = (Math.cos(angle) * distMeters) / 111320;
  const lngDelta = (Math.sin(angle) * distMeters) / 103900;
  return {
    lat: Number((baseLat + latDelta).toFixed(5)),
    lng: Number((baseLng + lngDelta).toFixed(5)),
  };
}

/**
 * Chuyển đổi `geo` nội bộ (tọa độ thật từ DB) thành tọa độ công khai đã bảo vệ riêng tư:
 * - Bỏ `queryUsed` và `geocodedAt` để không lộ số nhà / địa chỉ gốc.
 * - Với `exact`: lệch ổn định bán kính ~100–180m theo ID căn hộ.
 * - Với `sub_alley` / `alley` / `street` / `district`: chỉ jitter nhẹ ~25–40m để tránh chồng ghim.
 * - Nếu đã `publicOffsetApplied === true`, trả nguyên không lệch thêm lần 2.
 */
export function toPublicApproximateGeo(
  apartment: Pick<Apartment, "id" | "district" | "geo">,
): ApartmentGeo | null {
  const geo = apartment.geo;
  if (!geo || !isValidHanoiCoords(geo.lat, geo.lng)) {
    return null;
  }

  if (geo.publicOffsetApplied) {
    return {
      lat: geo.lat,
      lng: geo.lng,
      precision: geo.precision,
      publicOffsetApplied: true,
    };
  }

  const isExact = geo.precision === "exact";
  const offsetPoint = applyStableOffset(
    geo.lat,
    geo.lng,
    apartment.id || geo.precision,
    isExact ? 100 : 25,
    isExact ? 180 : 40,
  );

  return {
    lat: offsetPoint.lat,
    lng: offsetPoint.lng,
    precision: geo.precision,
    publicOffsetApplied: true,
  };
}

/**
 * Tọa độ hiển thị bản đồ bán kính 200m & ghim giá Split-View:
 * - Ưu tiên `geo` thật từ DB (đã làm lệch bảo vệ quyền riêng tư qua `toPublicApproximateGeo`).
 * - Chỉ fallback về tâm quận (`DISTRICT_CENTERS`) ±500m khi căn hộ chưa được geocode.
 */
export function getPublicApproximateCoords(
  apartment: Pick<Apartment, "id" | "district" | "geo">,
): GeoPoint {
  const publicGeo = toPublicApproximateGeo(apartment);
  if (publicGeo) {
    return { lat: publicGeo.lat, lng: publicGeo.lng };
  }

  const district = apartment.district?.trim() || "";
  const center = DISTRICT_CENTERS[district] || HANOI_DEFAULT_CENTER;
  const h1 = stableHash(`${apartment.id}:lat`);
  const h2 = stableHash(`${apartment.id}:lng`);
  // Độ lệch ổn định ±0.0045 độ (~±500m) theo từng ID căn hộ
  const latOffset = ((h1 % 1000) / 1000 - 0.5) * 0.009;
  const lngOffset = ((h2 % 1000) / 1000 - 0.5) * 0.009;
  return {
    lat: Number((center.lat + latOffset).toFixed(5)),
    lng: Number((center.lng + lngOffset).toFixed(5)),
  };
}

export function getDistrictPois(district?: string | null): NearbyPoi[] {
  const key = district?.trim() || "";
  return DISTRICT_POIS[key] || DISTRICT_POIS["Đống Đa"];
}
