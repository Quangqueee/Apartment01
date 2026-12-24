import type { Apartment, ApartmentGeo, PublicApartmentGeo } from "@/lib/types";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export type NearbyPoiCategory =
  | "Trường học"
  | "Bệnh viện"
  | "Công viên"
  | "Mua sắm"
  | "Giao thông";

export interface NearbyPoi {
  name: string;
  nameEn?: string;
  category: NearbyPoiCategory;
  distanceHint: string;
  distanceHintEn?: string;
}

const POI_CATEGORY_EN: Record<NearbyPoiCategory, string> = {
  "Trường học": "Education",
  "Bệnh viện": "Healthcare",
  "Công viên": "Parks & Landmarks",
  "Mua sắm": "Shopping",
  "Giao thông": "Transit",
};

export function localizePoiCategory(
  category: NearbyPoiCategory,
  locale: "vi" | "en",
): string {
  return locale === "en" ? POI_CATEGORY_EN[category] || category : category;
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
    {
      name: "Ga Cát Linh / Đường sắt trên cao",
      nameEn: "Cat Linh Metro Station (Line 2A)",
      category: "Giao thông",
      distanceHint: "Khu trung tâm",
      distanceHintEn: "Central district hub",
    },
    {
      name: "Bệnh viện Bạch Mai & ĐH Y Hà Nội",
      nameEn: "Bach Mai Hospital & Hanoi Medical Univ.",
      category: "Bệnh viện",
      distanceHint: "Lân cận Trường Chinh",
      distanceHintEn: "Near Truong Chinh St.",
    },
    {
      name: "Trung tâm thương mại Vincom Phạm Ngọc Thạch",
      nameEn: "Vincom Center Pham Ngoc Thach",
      category: "Mua sắm",
      distanceHint: "Trung tâm quận",
      distanceHintEn: "District center",
    },
    {
      name: "Văn Miếu – Quốc Tử Giám",
      nameEn: "Temple of Literature",
      category: "Công viên",
      distanceHint: "Di tích trung tâm",
      distanceHintEn: "Historic landmark",
    },
  ],
  "Thanh Xuân": [
    {
      name: "Trung tâm thương mại Royal City",
      nameEn: "Vincom Mega Mall Royal City",
      category: "Mua sắm",
      distanceHint: "Khu Ngã Tư Sở",
      distanceHintEn: "Nga Tu So area",
    },
    {
      name: "Ga Thượng Đình / Nguyễn Trãi",
      nameEn: "Thuong Dinh Metro Station",
      category: "Giao thông",
      distanceHint: "Trục Nguyễn Trãi",
      distanceHintEn: "Nguyen Trai corridor",
    },
    {
      name: "Đại học Khoa học Tự nhiên & Nhân văn",
      nameEn: "VNU University of Science & Humanities",
      category: "Trường học",
      distanceHint: "Khu Thanh Xuân Trung",
      distanceHintEn: "Thanh Xuan Trung area",
    },
    {
      name: "Công viên Thanh Xuân",
      nameEn: "Thanh Xuan Park",
      category: "Công viên",
      distanceHint: "Khu Trung Hòa – Nhân Chính",
      distanceHintEn: "Trung Hoa – Nhan Chinh area",
    },
  ],
  "Ba Đình": [
    {
      name: "Tòa nhà Lotte Center & Metropolis Liễu Giai",
      nameEn: "Lotte Center & Vinhomes Metropolis",
      category: "Mua sắm",
      distanceHint: "Trục Liễu Giai",
      distanceHintEn: "Lieu Giai corridor",
    },
    {
      name: "Công viên Thủ Lệ",
      nameEn: "Thu Le Park & Zoo",
      category: "Công viên",
      distanceHint: "Khu Cầu Giấy – Kim Mã",
      distanceHintEn: "Cau Giay – Kim Ma area",
    },
    {
      name: "Bệnh viện Nhi Trung ương",
      nameEn: "National Children's Hospital",
      category: "Bệnh viện",
      distanceHint: "Khu La Thành",
      distanceHintEn: "La Thanh area",
    },
    {
      name: "Quảng trường Ba Đình",
      nameEn: "Ba Dinh Square",
      category: "Công viên",
      distanceHint: "Trung tâm hành chính",
      distanceHintEn: "Civic center",
    },
  ],
  "Cầu Giấy": [
    {
      name: "Công viên Cầu Giấy",
      nameEn: "Cau Giay Park",
      category: "Công viên",
      distanceHint: "Khu Dịch Vọng",
      distanceHintEn: "Dich Vong area",
    },
    {
      name: "Đại học Quốc gia Hà Nội",
      nameEn: "Vietnam National University, Hanoi",
      category: "Trường học",
      distanceHint: "Trục Xuân Thủy",
      distanceHintEn: "Xuan Thuy corridor",
    },
    {
      name: "Ga Cầu Giấy (tuyến Nhổn)",
      nameEn: "Cau Giay Metro Station (Line 3)",
      category: "Giao thông",
      distanceHint: "Nút giao Cầu Giấy",
      distanceHintEn: "Cau Giay interchange",
    },
    {
      name: "Khu văn phòng Duy Tân – Keangnam",
      nameEn: "Duy Tan – Keangnam Business District",
      category: "Mua sắm",
      distanceHint: "Trục Phạm Hùng",
      distanceHintEn: "Pham Hung corridor",
    },
  ],
  "Hai Bà Trưng": [
    {
      name: "Công viên Thống Nhất",
      nameEn: "Thong Nhat Park",
      category: "Công viên",
      distanceHint: "Trục Lê Duẩn – Đại Cồ Việt",
      distanceHintEn: "Le Duan – Dai Co Viet",
    },
    {
      name: "Đại học Bách Khoa & Kinh tế Quốc dân",
      nameEn: "HUST & National Economics University",
      category: "Trường học",
      distanceHint: "Khu Bạch Mai",
      distanceHintEn: "Bach Mai area",
    },
    {
      name: "Trung tâm thương mại Vincom Bà Triệu",
      nameEn: "Vincom Center Ba Trieu",
      category: "Mua sắm",
      distanceHint: "Trục Bà Triệu",
      distanceHintEn: "Ba Trieu St.",
    },
    {
      name: "Trung tâm thương mại Times City",
      nameEn: "Vincom Mega Mall Times City",
      category: "Mua sắm",
      distanceHint: "Trục Minh Khai",
      distanceHintEn: "Minh Khai corridor",
    },
  ],
  "Tây Hồ": [
    {
      name: "Hồ Tây & Đường ven hồ",
      nameEn: "West Lake & Lakeside Promenade",
      category: "Công viên",
      distanceHint: "Trung tâm quận",
      distanceHintEn: "Heart of Tay Ho",
    },
    {
      name: "Trung tâm thương mại Lotte Mall Tây Hồ",
      nameEn: "Lotte Mall West Lake Hanoi",
      category: "Mua sắm",
      distanceHint: "Trục Võ Chí Công",
      distanceHintEn: "Vo Chi Cong corridor",
    },
    {
      name: "Công viên nước Hồ Tây",
      nameEn: "Ho Tay Water Park",
      category: "Công viên",
      distanceHint: "Khu Lạc Long Quân",
      distanceHintEn: "Lac Long Quan area",
    },
    {
      name: "Khu ngoại giao đoàn Xuân La",
      nameEn: "Xuan La Diplomatic Quarter",
      category: "Giao thông",
      distanceHint: "Kết nối sân bay Nội Bài",
      distanceHintEn: "Direct Noi Bai Airport access",
    },
  ],
  "Hoàn Kiếm": [
    {
      name: "Hồ Hoàn Kiếm & Phố đi bộ",
      nameEn: "Hoan Kiem Lake & Walking Street",
      category: "Công viên",
      distanceHint: "Trái tim Thủ đô",
      distanceHintEn: "Heart of Hanoi",
    },
    {
      name: "Tràng Tiền Plaza",
      nameEn: "Trang Tien Plaza",
      category: "Mua sắm",
      distanceHint: "Trung tâm quận",
      distanceHintEn: "Central district",
    },
    {
      name: "Bệnh viện Hữu nghị Việt Đức",
      nameEn: "Viet Duc University Hospital",
      category: "Bệnh viện",
      distanceHint: "Trục Tràng Thi",
      distanceHintEn: "Trang Thi St.",
    },
    {
      name: "Ga Hà Nội",
      nameEn: "Hanoi Railway Station",
      category: "Giao thông",
      distanceHint: "Trục Lê Duẩn",
      distanceHintEn: "Le Duan St.",
    },
  ],
  "Nam Từ Liêm": [
    {
      name: "Tòa nhà Keangnam Landmark 72",
      nameEn: "Keangnam Hanoi Landmark Tower 72",
      category: "Mua sắm",
      distanceHint: "Trục Phạm Hùng",
      distanceHintEn: "Pham Hung corridor",
    },
    {
      name: "Bến xe Mỹ Đình",
      nameEn: "My Dinh Bus Station",
      category: "Giao thông",
      distanceHint: "Trung tâm Mỹ Đình",
      distanceHintEn: "Central My Dinh",
    },
    {
      name: "Sân vận động Quốc gia Mỹ Đình",
      nameEn: "My Dinh National Stadium",
      category: "Công viên",
      distanceHint: "Khu Lê Đức Thọ",
      distanceHintEn: "Le Duc Tho area",
    },
    {
      name: "Trung tâm thương mại The Garden",
      nameEn: "The Garden Shopping Center",
      category: "Mua sắm",
      distanceHint: "Khu Mễ Trì",
      distanceHintEn: "Me Tri area",
    },
  ],
  "Hoàng Mai": [
    {
      name: "Công viên Yên Sở",
      nameEn: "Yen So Park",
      category: "Công viên",
      distanceHint: "Khu nút giao Pháp Vân",
      distanceHintEn: "Phap Van interchange area",
    },
    {
      name: "Khu đô thị & Hồ Linh Đàm",
      nameEn: "Linh Dam Lake & Urban Area",
      category: "Công viên",
      distanceHint: "Trung tâm Tây Nam quận",
      distanceHintEn: "Southwest district hub",
    },
    {
      name: "Bến xe Giáp Bát & Nước Ngầm",
      nameEn: "Giap Bat & Nuoc Ngam Bus Terminals",
      category: "Giao thông",
      distanceHint: "Trục Giải Phóng",
      distanceHintEn: "Giai Phong corridor",
    },
    {
      name: "Bệnh viện Bưu Điện",
      nameEn: "Vietnam Post Hospital",
      category: "Bệnh viện",
      distanceHint: "Khu Định Công",
      distanceHintEn: "Dinh Cong area",
    },
  ],
  "Long Biên": [
    {
      name: "Trung tâm thương mại AEON Mall Long Biên",
      nameEn: "AEON Mall Long Bien",
      category: "Mua sắm",
      distanceHint: "Trục Cổ Linh",
      distanceHintEn: "Co Linh corridor",
    },
    {
      name: "Cầu Chương Dương & Cầu Vĩnh Tuy",
      nameEn: "Chuong Duong & Vinh Tuy Bridges",
      category: "Giao thông",
      distanceHint: "Kết nối nhanh nội đô",
      distanceHintEn: "Direct inner-city bridge access",
    },
    {
      name: "Khu đô thị Vinhomes Riverside",
      nameEn: "Vinhomes Riverside Urban Area",
      category: "Công viên",
      distanceHint: "Khu Việt Hưng – Phúc Lợi",
      distanceHintEn: "Viet Hung – Phuc Loi area",
    },
    {
      name: "Bệnh viện Đa khoa Đức Giang",
      nameEn: "Duc Giang General Hospital",
      category: "Bệnh viện",
      distanceHint: "Khu Đức Giang",
      distanceHintEn: "Duc Giang area",
    },
  ],
  "Bắc Từ Liêm": [
    {
      name: "Công viên Hòa Bình",
      nameEn: "Hoa Binh Peace Park",
      category: "Công viên",
      distanceHint: "Trục Phạm Văn Đồng",
      distanceHintEn: "Pham Van Dong corridor",
    },
    {
      name: "Đại học Mỏ – Địa chất & Học viện Tài chính",
      nameEn: "HUMG & Academy of Finance",
      category: "Trường học",
      distanceHint: "Khu Đức Thắng – Cổ Nhuế",
      distanceHintEn: "Duc Thang – Co Nhue area",
    },
    {
      name: "Khu đô thị Ciputra & Ngoại Giao Đoàn",
      nameEn: "Ciputra & Diplomatic Corps Area",
      category: "Công viên",
      distanceHint: "Khu Xuân Đỉnh – Đông Ngạc",
      distanceHintEn: "Xuan Dinh – Dong Ngac area",
    },
    {
      name: "Siêu thị Mega Market Thăng Long",
      nameEn: "MM Mega Market Thang Long",
      category: "Mua sắm",
      distanceHint: "Trục Phạm Văn Đồng",
      distanceHintEn: "Pham Van Dong corridor",
    },
  ],
  "Hà Đông": [
    {
      name: "Trung tâm thương mại AEON Mall Hà Đông",
      nameEn: "AEON Mall Ha Dong",
      category: "Mua sắm",
      distanceHint: "Khu Dương Nội",
      distanceHintEn: "Duong Noi area",
    },
    {
      name: "Ga Metro Hà Đông & La Khê (Tuyến 2A)",
      nameEn: "Ha Dong & La Khe Metro Stations (Line 2A)",
      category: "Giao thông",
      distanceHint: "Trục Quang Trung",
      distanceHintEn: "Quang Trung corridor",
    },
    {
      name: "Hồ Văn Quán & Khu đô thị Văn Quán",
      nameEn: "Van Quan Lake & Urban Area",
      category: "Công viên",
      distanceHint: "Trung tâm quận Hà Đông",
      distanceHintEn: "Central Ha Dong",
    },
    {
      name: "Bệnh viện Quân y 103 & Học viện An ninh",
      nameEn: "103 Military Hospital & Security Academy",
      category: "Bệnh viện",
      distanceHint: "Khu Phúc La – Nguyễn Trãi",
      distanceHintEn: "Phuc La – Nguyen Trai area",
    },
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
    .replace(/[-_]+/g, " ")
    .trim()
    .replace(/^(?:(?:quan|huyen|thi\s+xa)\s+|(?:tx|q)(?:\.\s*|\s+))/, "")
    .replace(/\s+/g, " ")
    .trim();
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

const NORMALIZED_DISTRICT_CENTERS: Record<string, GeoPoint> = Object.fromEntries(
  Object.entries(DISTRICT_CENTERS).map(([name, point]) => [
    normalizeDistrictKey(name),
    point,
  ]),
);

const NORMALIZED_DISTRICT_POIS: Record<string, NearbyPoi[]> = Object.fromEntries(
  Object.entries(DISTRICT_POIS).map(([name, pois]) => [
    normalizeDistrictKey(name),
    pois,
  ]),
);

/**
 * Deterministic district-center fallback coordinate (±500m around `DISTRICT_CENTERS`)
 * used ONLY when no server-offset `publicGeo` exists. Never inspects raw exact coords.
 */
export function getPublicDistrictFallbackCoords(
  id: string,
  district?: string | null,
): GeoPoint {
  const trimmed = district?.trim() || "";
  const normalized = normalizeDistrictKey(trimmed);
  const center =
    DISTRICT_CENTERS[trimmed] ||
    (normalized ? NORMALIZED_DISTRICT_CENTERS[normalized] : undefined) ||
    HANOI_DEFAULT_CENTER;

  const h1 = stableHash(`${id}:lat`);
  const h2 = stableHash(`${id}:lng`);
  // Độ lệch ổn định ±0.0045 độ (~±500m) theo từng ID căn hộ quanh tâm quận
  const latOffset = ((h1 % 1000) / 1000 - 0.5) * 0.009;
  const lngOffset = ((h2 % 1000) / 1000 - 0.5) * 0.009;
  return {
    lat: Number((center.lat + latOffset).toFixed(5)),
    lng: Number((center.lng + lngOffset).toFixed(5)),
  };
}

/**
 * Client-safe sanitizer for already server-offset public coordinates.
 * NEVER computes an offset from raw exact coordinates on the client:
 * - Returns stripped `{ lat, lng, publicOffsetApplied: true }` ONLY when
 *   `geo.publicOffsetApplied === true` and coordinates are valid Hanoi coords.
 * - Otherwise returns `null` (server obfuscation lives exclusively in `public-geo-server.ts`).
 */
export function toPublicApproximateGeo(
  apartment: Pick<Apartment, "id" | "district" | "geo">,
): PublicApartmentGeo | null {
  const geo = apartment.geo;
  if (
    !geo ||
    geo.publicOffsetApplied !== true ||
    !isValidHanoiCoords(geo.lat, geo.lng)
  ) {
    return null;
  }

  return {
    lat: Number(geo.lat.toFixed(5)),
    lng: Number(geo.lng.toFixed(5)),
    publicOffsetApplied: true,
  };
}

export interface ResolvedPdpPublicCoords extends GeoPoint {
  isDistrictFallback: boolean;
}

/**
 * Resolves safe public PDP map coordinates:
 * - Uses `publicGeo` (when explicitly passed, isolating staff Firestore hydration)
 *   or `apartment.geo` ONLY when `publicOffsetApplied === true` and within Hanoi.
 * - Otherwise falls back safely to `getPublicDistrictFallbackCoords(id, district)`.
 * Zero risk of ever rendering raw un-offset coordinates on a public PDP.
 */
export function resolvePdpPublicCoords(
  apartment: Pick<Apartment, "id" | "district" | "geo">,
  publicGeo?: PublicApartmentGeo | ApartmentGeo | null,
): ResolvedPdpPublicCoords {
  const candidate = publicGeo !== undefined ? publicGeo : apartment.geo;
  if (
    candidate &&
    candidate.publicOffsetApplied === true &&
    isValidHanoiCoords(candidate.lat, candidate.lng)
  ) {
    return {
      lat: Number(candidate.lat.toFixed(5)),
      lng: Number(candidate.lng.toFixed(5)),
      isDistrictFallback: false,
    };
  }

  const fallback = getPublicDistrictFallbackCoords(
    apartment.id,
    apartment.district,
  );
  return {
    lat: fallback.lat,
    lng: fallback.lng,
    isDistrictFallback: true,
  };
}

/**
 * Tọa độ công khai hiển thị vòng tròn khu vực tương đối trên PDP:
 * - Chỉ nhận tọa độ đã được server HMAC làm lệch (`publicOffsetApplied === true`).
 * - Fallback an toàn về tâm quận (`getPublicDistrictFallbackCoords`) nếu chưa có.
 */
export function getPublicApproximateCoords(
  apartment: Pick<Apartment, "id" | "district" | "geo">,
): GeoPoint {
  const resolved = resolvePdpPublicCoords(apartment);
  return { lat: resolved.lat, lng: resolved.lng };
}

export function getDistrictPois(district?: string | null): NearbyPoi[] {
  const key = district?.trim() || "";
  if (key && DISTRICT_POIS[key]) {
    return DISTRICT_POIS[key];
  }
  const normalized = normalizeDistrictKey(key);
  if (normalized && NORMALIZED_DISTRICT_POIS[normalized]) {
    return NORMALIZED_DISTRICT_POIS[normalized];
  }
  return DISTRICT_POIS["Đống Đa"];
}

