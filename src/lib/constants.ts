import { ApartmentCategory, RoomType } from "./types";

export const HANOI_DISTRICTS = [
  "Ba Đình",
  "Hoàn Kiếm",
  "Tây Hồ",
  "Cầu Giấy",
  "Đống Đa",
  "Hai Bà Trưng",
  "Thanh Xuân",
  "Hoàng Mai",
  "Long Biên",
  "Nam Từ Liêm",
  "Bắc Từ Liêm",
  "Hà Đông",
];

export const PRICE_RANGES = [
  { label: "Dưới 5tr", value: "0-5" },
  { label: "5 - 7tr", value: "5-7" },
  { label: "8 - 10tr", value: "8-10" },
  { label: "11 - 15tr", value: "11-15" },
  { label: "16 - 20tr", value: "16-20" },
  { label: "Trên 20tr", value: "20-" },
];

export const APARTMENT_CATEGORIES: {
  value: ApartmentCategory;
  label: string;
  shortLabel: string;
}[] = [
  { value: "serviced_apartment", label: "Căn hộ dịch vụ", shortLabel: "CHDV" },
  { value: "condo", label: "Căn hộ chung cư", shortLabel: "Chung cư" },
  { value: "whole_house", label: "Nhà nguyên căn", shortLabel: "Nhà nguyên căn" },
  { value: "office", label: "Sàn văn phòng", shortLabel: "Văn phòng" },
];

export const DEFAULT_APARTMENT_CATEGORY: ApartmentCategory = "serviced_apartment";

const VALID_CATEGORY_SET = new Set<string>(
  APARTMENT_CATEGORIES.map((item) => item.value),
);

export function normalizeApartmentCategory(
  value?: string | null,
): ApartmentCategory {
  if (value && VALID_CATEGORY_SET.has(value)) {
    return value as ApartmentCategory;
  }
  return DEFAULT_APARTMENT_CATEGORY;
}

export function getApartmentCategoryMeta(value?: string | null) {
  const normalized = normalizeApartmentCategory(value);
  return (
    APARTMENT_CATEGORIES.find((item) => item.value === normalized) ||
    APARTMENT_CATEGORIES[0]
  );
}

export const ROOM_TYPES: { label: string; value: RoomType }[] = [
  { label: "Studio", value: "studio" },
  { label: "1 phòng ngủ", value: "1n1k" },
  { label: "2 phòng ngủ", value: "2n1k" },
  { label: "3 phòng ngủ", value: "3n1k" },
  { label: "4 phòng ngủ", value: "4n1k" },
  { label: "Duplex", value: "duplex" },
  { label: "Penthouse", value: "penthouse" },
  { label: "Khác", value: "other" },
];

export const SORT_OPTIONS = [
  { label: "Mới nhất", value: "newest" },
  { label: "Trống sớm nhất", value: "available" },
  { label: "Giá: Thấp đến cao", value: "price-asc" },
  { label: "Giá: Cao đến thấp", value: "price-desc" },
];

export const MAX_APARTMENT_IMAGES = 20;

// ===== Căn hộ ngắn hạn =====
/** Hiện danh sách, chi tiết và luồng gửi yêu cầu đặt căn ngắn hạn. */
export const SHORT_TERM_PUBLIC_ACCESS = true;

// ===== Bản đồ công khai =====
/** Bật/tắt hiển thị bản đồ cho người dùng thường và khách vãng lai (nội bộ: CTV dẫn khách/Admin/Giám đốc vẫn giữ nguyên). */
export const PUBLIC_MAP_ENABLED = false;

export const STAY_BOOKING_STATUS_LABELS: Record<string, string> = {
  pending: "Chờ duyệt",
  awaiting_payment: "Chờ duyệt",
  confirmed: "Đã xác nhận",
  completed: "Hoàn tất",
  rejected: "Bị từ chối",
  cancelled: "Đã hủy",
  expired: "Hết hạn",
};

export const STAY_AMENITIES = [
  "Wifi",
  "Điều hòa",
  "Máy giặt",
  "Bếp đầy đủ",
  "TV",
  "Nóng lạnh",
  "Ban công",
  "Thang máy",
  "Chỗ để xe",
  "Máy sấy tóc",
  "Bàn làm việc",
  "View hồ",
];

export const NIGHTLY_PRICE_RANGES = [
  { label: "Dưới 500k", value: "0-500000" },
  { label: "500k - 1tr", value: "500000-1000000" },
  { label: "1tr - 2tr", value: "1000000-2000000" },
  { label: "Trên 2tr", value: "2000000-" },
];

export const APARTMENT_DELETE_LIMIT_PER_HOUR = 50;
export const APARTMENT_DELETE_WINDOW_MS = 60 * 60 * 1000;

// This path is now dynamic and controlled by an environment variable.
// It serves as a default/fallback if the env var is not set.
export const ADMIN_PATH = process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH || "admin";

const IS_CUSTOM_SITE_DEPLOYMENT =
  Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim()) &&
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() !== "quang-apartment";

export const GTM_ID = (process.env.NEXT_PUBLIC_GTM_ID ?? "").trim();

const explicitGaMeasurementId =
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() ||
  process.env.NEXT_PUBLIC_GA_ID?.trim();

export const GA_MEASUREMENT_ID =
  explicitGaMeasurementId
    ? explicitGaMeasurementId
    : process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID !== undefined ||
        process.env.NEXT_PUBLIC_GA_ID !== undefined
      ? ""
      : IS_CUSTOM_SITE_DEPLOYMENT
        ? ""
        : "G-4LKV4KFZW9";

export const META_PIXEL_ID = (
  process.env.NEXT_PUBLIC_META_PIXEL_ID ?? ""
).trim();
