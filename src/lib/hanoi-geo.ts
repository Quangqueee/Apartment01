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
