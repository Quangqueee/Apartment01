import {
  ROOM_TYPES,
  getApartmentCategoryMeta,
} from "./constants";
import { getApartmentAvailabilityStatus } from "./apartment-availability";
import { getPublicListingCode } from "./source-code";
import {
  dedupeApartmentHighlights,
  stripSensitiveSeoText,
} from "./seo-content-cleaner";
import type { Apartment } from "./types";

const PHONE_REGEX = /(?:\+?84|0)(?:[\s.\-]*\d){8,10}\b/g;

const SENSITIVE_LINE_PATTERNS = [
  /\b(?:sđt|sdt|hotline|liên\s*hệ|lien\s*he|gọi|goi|zalo|call|phone|chủ\s*nhà|chu\s*nha|chủ\s*đầu\s*tư)\b/i,
  /\b(?:hoa\s*hồng|hoa\s*hong|hh\s*\d|hh:|back\s*\d|cắt\s*phí|cat\s*phi|phí\s*môi\s*giới|chiết\s*khấu)\b/i,
  /\b(?:mã\s*nguồn|ma\s*nguon|mã\s*nội\s*bộ|pass\s*cửa|mật\s*khẩu\s*cửa|khóa\s*từ|số\s*phòng\s*cụ\s*thể)\b/i,
];

/**
 * Loại bỏ SĐT, thông tin hoa hồng, mã nguồn nội bộ khỏi mô tả trước khi gửi cho khách thuê.
 */
export function sanitizePublicDetails(rawText?: string | null): string {
  if (!rawText) return "";

  const cleanedLines = rawText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(PHONE_REGEX, "").trim())
    .filter((line) => {
      if (!line) return false;
      return !SENSITIVE_LINE_PATTERNS.some((pattern) => pattern.test(line));
    });

  return cleanedLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Che số nhà/ngõ hẻm quá chi tiết khỏi tiêu đề công khai gửi khách, vẫn giữ tên phố & quận.
 */
export function buildSafePublicLocation(
  title?: string | null,
  district?: string | null,
): string {
  const cleanDistrict = (district || "").trim();
  const rawTitle = (title || "").replace(PHONE_REGEX, "").trim();

  if (!rawTitle) {
    return cleanDistrict ? `Khu vực ${cleanDistrict}, Hà Nội` : "Hà Nội";
  }

  // Che số nhà + ngõ/ngách đầu dòng (VD: "12/34/56 Lạc Long Quân, Tây Hồ" -> "Khu vực Lạc Long Quân, Tây Hồ")
  const stripped = rawTitle
    .replace(
      /^(?:số\s*nhà|so\s*nha|số|so|sn)?\s*\d+[a-zA-Z]?(?:[\s/\-.]+\d+[a-zA-Z]?)*\s*(?:(?:ngõ|ngo|ngách|ngach|hẻm|hem)\s*\d+[a-zA-Z]?(?:[\s/\-.]+\d+[a-zA-Z]?)*\s*)?(?:đường|duong|phố|pho)?\s*/i,
      "",
    )
    .replace(/^[,.\-\s]+/, "")
    .trim();

  if (stripped.length >= 4) {
    if (
      cleanDistrict &&
      !stripped.toLowerCase().includes(cleanDistrict.toLowerCase())
    ) {
      return `Khu vực ${stripped}, ${cleanDistrict}`;
    }
    return `Khu vực ${stripped}`;
  }

  return cleanDistrict ? `Khu vực ${cleanDistrict}, Hà Nội` : "Hà Nội";
}

function formatMonthlyVnd(price: number | string | undefined): string {
  const num = typeof price === "number" ? price : Number(price);
  if (Number.isFinite(num) && num > 0) {
    return `${(num * 1_000_000).toLocaleString("vi-VN")}đ/tháng`;
  }
  return "Liên hệ";
}

export interface ZaloShareOptions {
  shareUrl?: string;
  advisorName?: string;
  advisorPhone?: string;
  includeAdvisorContact?: boolean;
  hideDetailedAddress?: boolean;
}

/**
 * Sinh mẫu tin chuẩn Zalo / Facebook Group đã tự động ẩn SĐT chủ nhà, hoa hồng & mã nguồn nội bộ.
 */
export function buildZaloSharePost(
  apartment: Partial<Apartment>,
  options: ZaloShareOptions = {},
): string {
  const {
    shareUrl,
    advisorName,
    advisorPhone,
    includeAdvisorContact = true,
    hideDetailedAddress = true,
  } = options;

  const rawPublicCode = getPublicListingCode(
    apartment.id || "",
    apartment.publicNumber,
  );
  const publicCode =
    rawPublicCode && rawPublicCode !== "Chưa cấp mã"
      ? rawPublicCode
      : apartment.id
        ? `HR-${apartment.id.slice(0, 6).toUpperCase()}`
        : "HR";
  const categoryLabel = getApartmentCategoryMeta(apartment.category).label;
  const roomTypeLabel =
    ROOM_TYPES.find((r) => r.value === apartment.roomType)?.label ||
    apartment.roomType ||
    "Căn hộ";
  const availability = getApartmentAvailabilityStatus({
    status: apartment.status,
    availabilityCheckedAt: apartment.availabilityCheckedAt,
    manualUnconfirmed: apartment.manualUnconfirmed,
    updatedAt: apartment.updatedAt ?? { seconds: 0, nanoseconds: 0 },
    createdAt: apartment.createdAt ?? { seconds: 0, nanoseconds: 0 },
  });
  const locationText = hideDetailedAddress
    ? buildSafePublicLocation(apartment.title, apartment.district)
    : (apartment.title || "").trim() ||
      (apartment.district ? `${apartment.district}, Hà Nội` : "Hà Nội");

  const hasServiceFee = Boolean(apartment.serviceFees?.trim());
  const electricity = apartment.electricityFee?.trim() || "Theo quy định tòa nhà";
  const water = apartment.waterFee?.trim() || "Đã bao gồm trong giá thuê";
  const internet =
    apartment.internetFee?.trim() ||
    (hasServiceFee ? "Đã bao gồm trong phí dịch vụ" : "Đã bao gồm trong giá thuê");
  const serviceFees =
    apartment.serviceFees?.trim() || "Đã bao gồm trong giá thuê";
  const deposit = apartment.deposit?.trim() || "1 tháng tiền nhà";
  const minimumLease = apartment.minimumLease?.trim() || "1 năm";

  const lines: string[] = [
    `🏡 CHO THUÊ ${categoryLabel.toUpperCase()} ${roomTypeLabel.toUpperCase()} – ${apartment.district ? apartment.district.toUpperCase() : "HÀ NỘI"}`,
    `🔖 Mã căn: ${publicCode} · Trạng thái: ${availability.label}`,
    `📍 Vị trí: ${locationText}`,
    `💰 Giá thuê: ${formatMonthlyVnd(apartment.price)}`,
    `📐 Diện tích: ${apartment.area ? `${apartment.area}m²` : "Liên hệ"} · Thiết kế: ${roomTypeLabel}`,
    "",
    "📋 Chi phí & điều kiện thuê:",
    `• Điện: ${electricity}`,
    `• Nước: ${water}`,
    `• Mạng/Wifi: ${internet}`,
    `• Phí dịch vụ: ${serviceFees}`,
    `• Đặt cọc: ${deposit} · Hợp đồng tối thiểu: ${minimumLease}`,
  ];

  const highlights = dedupeApartmentHighlights(apartment.aiContent?.highlights, {
    tags: apartment.tags,
    includeTagLabels: false,
    maxItems: 5,
  })
    .map((h) => sanitizePublicDetails(h))
    .filter(Boolean);

  if (highlights.length > 0) {
    lines.push("", "✨ Điểm nổi bật:");
    highlights.forEach((item) => lines.push(`- ${item}`));
  } else {
    const cleanSummary = sanitizePublicDetails(
      stripSensitiveSeoText(apartment.aiContent?.description || apartment.details),
    );
    if (cleanSummary) {
      const preview = cleanSummary
        .split("\n")
        .slice(0, 6)
        .join("\n")
        .slice(0, 420);
      lines.push("", "✨ Thông tin thêm:", preview);
    }
  }

  const hasPetMention = highlights.some((h) =>
    /\b(?:pet|thú\s*cưng|chó\s*mèo)\b/i.test(h),
  );
  if (apartment.tags?.includes("pet_friendly") && !hasPetMention) {
    lines.push("🐾 Hỗ trợ nuôi thú cưng (trao đổi trước khi ký HĐ)");
  }

  lines.push("", "✅ Miễn phí 100% phí tư vấn & dẫn xem nhà trực tiếp.");

  if (includeAdvisorContact && (advisorPhone?.trim() || advisorName?.trim())) {
    const contactLine = [
      advisorName?.trim() ? `Tư vấn: ${advisorName.trim()}` : "",
      advisorPhone?.trim() ? `Zalo/Call: ${advisorPhone.trim()}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    if (contactLine) {
      lines.push(`📞 ${contactLine}`);
    }
  }

  if (shareUrl) {
    lines.push(`🔗 Xem ảnh & thông tin chi tiết: ${shareUrl}`);
  }

  return lines.join("\n");
}
