import { ROOM_TYPES, normalizeApartmentCategory } from "./constants";
import { getSafeInventorySheetUrl } from "./inventory-sheet";
import {
  DEFAULT_DEPOSIT,
  DEFAULT_MINIMUM_LEASE,
  extractApartmentSpecs,
  extractLeaseTerms,
  fillMissingLeaseTerms,
} from "./lease-terms-extractor";
import {
  extractFeesFromSeoContent,
  mergeExtractedFeesIntoForm,
  normalizeApartmentFeesForSave,
  normalizeFeeValueString,
} from "./seo-fee-extractor";
import type {
  AiContent,
  ApartmentCategory,
  ApartmentPricingBreakdown,
  ApartmentStatus,
  FeatureTag,
  FeeFieldKey,
  PricingSource,
  RoomType,
} from "./types";
import type { DraftApartmentData, DraftInboxItem } from "./draft-inbox";

function normalizePhoneDigitsSet(raw?: string): string {
  if (!raw) return "";
  const list = raw
    .split(/[,;\n/|]+/)
    .map((part) => {
      let d = part.replace(/\D/g, "");
      if (d.startsWith("84") && d.length >= 10 && d.length <= 12) {
        d = `0${d.slice(2)}`;
      }
      return d;
    })
    .filter((d) => d.length >= 8);
  return Array.from(new Set(list)).sort().join(",");
}

export type LiveSeoEditStatus =
  | "manual_edited"
  | "legacy_untracked"
  | "ai_only"
  | "none";

export type PushSuggestionDiffKey =
  | "price"
  | "area"
  | "roomType"
  | "electricityFee"
  | "waterFee"
  | "internetFee"
  | "serviceFees"
  | "parkingFee"
  | "deposit"
  | "paymentCycle"
  | "minimumLease"
  | "furnishing"
  | "amenities"
  | "fireSafety"
  | "petPolicy"
  | "foreignerPolicy"
  | "ownerPolicy"
  | "curfewPolicy"
  | "evPolicy";

export interface PushSuggestionFieldDiff {
  key: PushSuggestionDiffKey;
  label: string;
  before: string;
  after: string;
}

export interface LiveApartmentComparisonSnapshot {
  id: string;
  exists: boolean;
  publicNumber?: number | null;
  title?: string;
  rawTitle?: string;
  district?: string;
  address?: string;
  sourceCode?: string;
  landlordPhoneNumber?: string;
  inventorySheetUrl?: string;
  landlordId?: string;
  commission?: string | number;
  category?: ApartmentCategory;
  roomType?: RoomType;
  area?: number;
  price?: number;
  status?: ApartmentStatus;
  isFeatured?: boolean;
  tags?: FeatureTag[];
  details?: string;
  electricityFee?: string;
  waterFee?: string;
  internetFee?: string;
  serviceFees?: string;
  pricingSource?: PricingSource;
  needsReview?: boolean;
  pricingBreakdown?: ApartmentPricingBreakdown | null;
  deposit?: string;
  minimumLease?: string;
  aiContent?: AiContent | null;
  hasLegacyRootSeo?: boolean;
  hasManualGeo?: boolean;
}

export interface PushInventorySheetSuggestion {
  currentUrl: string;
  suggestedUrl: string;
  mode: "fill_empty" | "replace_existing";
}

export interface PushSuggestionAnalysis {
  targetApartmentId: string;
  targetPublicNumber: number | null;
  liveExists: boolean;
  classification: "clean" | "substantive_diff" | "review_manual";
  isCleanForQuickPush: boolean;
  hasSubstantiveDiff: boolean;
  hasPhoneDiff: boolean;
  hasPartialImages: boolean;
  multipleLiveTargets: boolean;
  diffs: PushSuggestionFieldDiff[];
  inventorySheetSuggestion?: PushInventorySheetSuggestion | null;
  seoEditStatus: LiveSeoEditStatus;
  hasSeoVi: boolean;
  hasSeoEn: boolean;
  liveSeoTitleVi?: string;
  liveSeoTitleEn?: string;
  liveStatus?: ApartmentStatus;
  draftIsAvailable: boolean;
}

const ROOM_TYPE_LABEL_MAP = new Map<string, string>(
  ROOM_TYPES.map((r) => [r.value, r.label]),
);

const VALID_SPECIFIC_ROOM_TYPES = new Set<RoomType>([
  "studio",
  "1n1k",
  "2n1k",
  "3n1k",
  "4n1k",
  "duplex",
  "penthouse",
]);

function foldVi(input: string): string {
  return String(input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

/**
 * Loại bỏ toàn bộ nhiễu vụn vặt (khoảng trắng thừa, xuống dòng, emoji, ký tự trang trí,
 * dòng báo trống/cập nhật ngày hằng ngày, mã bài nguồn đổi nhẹ, dòng SĐT/hoa hồng)
 * trước khi trích xuất dữ kiện thực chất.
 */
export function stripTrivialListingNoise(rawText?: string | null): string {
  if (!rawText) return "";
  const lines = String(rawText)
    .replace(/\r\n/g, "\n")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, " ")
    .split("\n");

  const kept: string[] = [];
  for (const rawLine of lines) {
    const cleaned = rawLine
      .replace(/^[\s\-*•+✓✔▪►➤=#~_|/\\:;.,!?"'`()[\]{}<>]+/, "")
      .replace(/[\s=#~_*!]+$/, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) continue;

    const f = foldVi(cleaned);

    // 1. Dòng chỉ chứa dấu trang trí / phân cách
    if (!/[a-z0-9]/.test(f)) continue;

    // 2. Dòng báo trống / cập nhật ngày hằng ngày không mang thông số căn hộ
    if (
      /^(?:cap nhat|update|bao trong|check trong|ngay dang|dang ngay|tinh trang|trang thai)\b/.test(
        f,
      ) &&
      !/\b(?:gia|tr|trieu|m2|dien|nuoc|wifi|mang|coc|hop dong|pet|noi that)\b/.test(
        f,
      )
    ) {
      continue;
    }
    if (
      /^(?:hien dang trong|phong trong(?:\s+san)?|trong san(?:\s+o ngay)?|vao o ngay|san phong(?:\s+don khach)?|moi trong(?:\s+lai)?|khach vua tra(?:\s+phong)?|con\s+\d+\s+phong(?:\s+duy nhat)?|trong tu\s+(?:hom nay|ngay)?[\s0-9/.\-]*)$/.test(
        f,
      )
    ) {
      continue;
    }

    // 3. Dòng mã bài / mã tin / SĐT / Zalo / hoa hồng môi giới (không phải dữ kiện khách thuê)
    if (
      /^(?:ma\s*(?:bai|tin|can|nguon|phong)|id\s*(?:bai|tin)?|post\s*id)\s*[:#\-]?\s*[a-z0-9_.\-/]+$/i.test(
        f,
      )
    ) {
      continue;
    }
    if (
      /^(?:lien he|lh|sdt|zalo|call|hotline|hoa hong|hh|phi mg|back)\s*[:\-]/.test(
        f,
      )
    ) {
      continue;
    }

    kept.push(cleaned);
  }

  return kept.join("\n").trim();
}

export function detectLiveSeoEditStatus(
  live: LiveApartmentComparisonSnapshot,
): {
  status: LiveSeoEditStatus;
  hasSeoVi: boolean;
  hasSeoEn: boolean;
  seoTitleVi?: string;
  seoTitleEn?: string;
} {
  const ai = live.aiContent;
  const seoTitleVi = typeof ai?.seoTitle === "string" ? ai.seoTitle.trim() : "";
  const descVi = typeof ai?.description === "string" ? ai.description.trim() : "";
  const seoTitleEn =
    typeof ai?.en?.seoTitle === "string" ? ai.en.seoTitle.trim() : "";
  const descEn =
    typeof ai?.en?.description === "string" ? ai.en.description.trim() : "";

  const hasSeoVi = Boolean(descVi || seoTitleVi);
  const hasSeoEn = Boolean(descEn || seoTitleEn);
  const hasAnySeo = hasSeoVi || hasSeoEn || Boolean(live.hasLegacyRootSeo);

  if (!hasAnySeo) {
    return { status: "none", hasSeoVi: false, hasSeoEn: false };
  }

  if (
    ai?.manuallyEdited === true ||
    ai?.seoSource === "manual" ||
    ai?.seoSource === "mixed"
  ) {
    return {
      status: "manual_edited",
      hasSeoVi,
      hasSeoEn,
      ...(seoTitleVi ? { seoTitleVi } : {}),
      ...(seoTitleEn ? { seoTitleEn } : {}),
    };
  }

  if (ai?.seoSource === "ai" && ai?.manuallyEdited === false) {
    return {
      status: "ai_only",
      hasSeoVi,
      hasSeoEn,
      ...(seoTitleVi ? { seoTitleVi } : {}),
      ...(seoTitleEn ? { seoTitleEn } : {}),
    };
  }

  return {
    status: "legacy_untracked",
    hasSeoVi,
    hasSeoEn,
    ...(seoTitleVi ? { seoTitleVi } : {}),
    ...(seoTitleEn ? { seoTitleEn } : {}),
  };
}

interface CanonicalFeeTerm {
  key: string; // canonical key for equality check
  display: string; // human-readable value
}

function canonicalizeFeeField(
  rawValue: string | undefined,
  field: FeeFieldKey,
): CanonicalFeeTerm | null {
  const trimmed = String(rawValue || "").trim();
  if (!trimmed) return null;

  const f = foldVi(trimmed).replace(/\s+/g, " ").trim();
  if (
    /^(?:chua ro|chua cap nhat|dang cap nhat|lien he|thoa thuan|n\/a|-)$/.test(
      f,
    )
  ) {
    return null;
  }

  if (
    /^(?:mien phi|free|0\s*d|0\s*k|khong mat phi|khong thu)$/.test(f) ||
    /^(?:da\s+)?bao\s+gom(?:\s+trong\s+(?:gia\s+thue|tien\s+nha|phi\s+dich\s+vu|dich\s+vu))?$/.test(
      f,
    )
  ) {
    const isFree = /mien phi|free|^0/.test(f);
    return {
      key: isFree ? "free_or_included" : "free_or_included",
      display: isFree ? "Miễn phí" : trimmed,
    };
  }

  if (
    /(?:gia dan|gia nha nuoc|dong ho|cong to|hoa don)/.test(f) &&
    !/\d/.test(f)
  ) {
    return { key: "state_rate", display: trimmed };
  }

  if (/tu lap|tu keo/.test(f)) {
    return { key: "self_install", display: "Tự lắp đặt" };
  }

  if (/theo\s+(?:phi\s+)?toa\s+nha/.test(f)) {
    return { key: "building_rate", display: "Theo tòa nhà" };
  }

  const norm = normalizeFeeValueString(trimmed, field);
  if (norm.amount !== null) {
    if (norm.amount === 0) {
      return { key: "free_or_included", display: "Miễn phí" };
    }
    const unitKey =
      field === "electricity" && (!norm.unit || norm.unit === "/kWh")
        ? "/kWh"
        : norm.unit || "";
    return {
      key: `${norm.amount}|${unitKey}`,
      display: norm.display || trimmed,
    };
  }

  return {
    key: f.replace(/[^a-z0-9/]+/g, "_"),
    display: trimmed,
  };
}

function extractParkingFact(
  serviceFeesText: string,
  bodyText: string,
): CanonicalFeeTerm | null {
  const combined = `${serviceFeesText}\n${bodyText}`;
  const lines = combined.split(/\r?\n|;/);
  for (const rawLine of lines) {
    const f = foldVi(rawLine).replace(/\s+/g, " ").trim();
    if (!/\b(?:gui xe|de xe|cho de xe|phi xe|gui o to|gui oto|xe may)\b/.test(f)) {
      continue;
    }
    // Tránh nhầm dòng chỉ liệt kê tiện ích "chỗ để xe rộng" không nói phí hay miễn phí
    const freeMatch = f.match(
      /\b(?:mien phi|free)\s*(?:gui\s*|de\s*)?(?:(\d+)\s*)?xe\b|\b(?:gui|de)\s*xe\s*(?:may\s*)?(?:mien phi|free)\b/,
    );
    if (freeMatch) {
      const countPart = freeMatch[1] ? ` (${freeMatch[1]} xe)` : "";
      return {
        key: `parking_free${freeMatch[1] ? `_${freeMatch[1]}` : ""}`,
        display: `Miễn phí${countPart}`,
      };
    }
    if (/\bkhong\s+(?:co\s+)?(?:cho\s+)?(?:de|gui)\s+xe\b/.test(f)) {
      return { key: "no_parking", display: "Không có chỗ để xe" };
    }
    const feeSeg = rawLine.match(
      /(?:gửi\s*(?:xe(?:\s*máy)?|ô\s*tô|oto)|để\s*xe|phí\s*xe)\s*[:\-]?\s*(\d+(?:[.,]\d+)?\s*(?:k\d?|tr(?:iệu)?|đ|vnđ|vnd)(?:\s*\/\s*(?:xe|tháng|chiếc))?|\d{1,3}(?:[.,]\d{3})+\s*đ?(?:\s*\/\s*(?:xe|tháng|chiếc))?)/iu,
    );
    if (feeSeg?.[1]) {
      const parsed = normalizeFeeValueString(feeSeg[1], "serviceFee");
      if (parsed.amount !== null) {
        return {
          key: `parking_${parsed.amount}`,
          display: parsed.display,
        };
      }
    }
  }
  return null;
}

function stripParkingLinesFromServiceFees(serviceFeesText: string): string {
  if (!serviceFeesText.trim()) return "";
  return serviceFeesText
    .split(/\r?\n|[,;|]+/)
    .map((l) => l.trim())
    .filter((l) => {
      if (!l) return false;
      const f = foldVi(l);
      return !/\b(?:gui|de)\s+(?:xe|o to|oto)\b|\bphi\s+xe\b/.test(f);
    })
    .map((l) =>
      l
        .replace(/^(?:ph[ií]\s*)?d[iị]ch\s*v[uụ](?:\s*chung)?\s*[:\-]?\s*/iu, "")
        .trim(),
    )
    .filter(Boolean)
    .join("; ");
}

function canonicalizeDeposit(
  explicitDeposit: string | undefined,
  bodyText: string,
): { deposit: CanonicalFeeTerm | null; paymentCycle: CanonicalFeeTerm | null } {
  let deposit: CanonicalFeeTerm | null = null;
  let paymentCycle: CanonicalFeeTerm | null = null;

  const rawCombined = `${explicitDeposit || ""}\n${bodyText}`;
  const f = foldVi(rawCombined);

  const cycleMatch = f.match(
    /\b(?:dong|thanh toan)\s+(\d+)\s*(?:thang|th|t)?(?:\s*coc\s+(\d+(?:[.,]\d+)?))?|\bcoc\s+(\d+(?:[.,]\d+)?)\s*(?:thang|th)?\s*(?:dong|thanh toan)\s+(\d+)/,
  );
  if (cycleMatch) {
    const payMonths = cycleMatch[1] || cycleMatch[4];
    const depMonths = cycleMatch[2] || cycleMatch[3];
    if (payMonths) {
      paymentCycle = {
        key: `pay_${payMonths}m`,
        display: `Đóng ${payMonths} tháng/lần`,
      };
    }
    if (depMonths) {
      const normDep = depMonths.replace(",", ".");
      deposit = {
        key: `dep_${normDep}m`,
        display: `${normDep} tháng tiền nhà`,
      };
    }
  }

  if (!deposit) {
    const depSource = String(explicitDeposit || "").trim();
    const depFold = foldVi(depSource);
    const monthMatch =
      depFold.match(/^(\d+(?:[.,]\d+)?)\s*thang/) ||
      f.match(/\b(?:dat\s+)?coc\s*:?\s*(\d+(?:[.,]\d+)?)\s*thang\b/);
    if (monthMatch?.[1]) {
      const normM = monthMatch[1].replace(",", ".");
      deposit = {
        key: `dep_${normM}m`,
        display: `${normM} tháng tiền nhà`,
      };
    } else {
      const moneyMatch =
        depSource.match(
          /(\d+(?:[.,]\d+)?\s*(?:tr(?:iệu)?|k)|\d{1,3}(?:[.,]\d{3})+\s*đ?)/iu,
        ) ||
        rawCombined.match(
          /\b(?:đặt\s+)?cọc\s*:?\s*(\d+(?:[.,]\d+)?\s*(?:tr(?:iệu)?|k))/iu,
        );
      if (moneyMatch?.[1]) {
        const parsed = normalizeFeeValueString(moneyMatch[1], "serviceFee");
        if (parsed.amount !== null && parsed.amount > 0) {
          deposit = {
            key: `dep_vnd_${parsed.amount}`,
            display: parsed.display,
          };
        }
      }
    }
  }

  return { deposit, paymentCycle };
}

function canonicalizeMinimumLease(
  explicitLease: string | undefined,
  bodyText: string,
): CanonicalFeeTerm | null {
  const candidates = [String(explicitLease || "").trim(), bodyText].filter(
    Boolean,
  );
  for (const src of candidates) {
    const f = foldVi(src);
    const m =
       src === explicitLease
        ? f.match(/(\d+(?:[.,]\d+)?)\s*(nam|thang|th\b)/)
        : f.match(
            /\b(?:hop dong|hd|thue toi thieu|thoi han(?:\s+thue)?)\s*(?:toi thieu\s*)?:?\s*(\d+(?:[.,]\d+)?)\s*(nam|thang|th\b)/,
          );
    if (m?.[1] && m?.[2]) {
      const num = Number(m[1].replace(",", "."));
      if (Number.isFinite(num) && num > 0) {
        const months = m[2].startsWith("nam") ? Math.round(num * 12) : num;
        const display =
          months === 12
            ? "12 tháng (1 năm)"
            : `${months} tháng`;
        return { key: `lease_${months}m`, display };
      }
    }
  }
  return null;
}

interface CoreAmenityAndPolicyFacts {
  furnishing: CanonicalFeeTerm | null;
  washer: CanonicalFeeTerm | null;
  elevator: CanonicalFeeTerm | null;
  amenitiesMap: Map<string, string>; // key -> label
  explicitlyNegatedAmenities: Map<string, string>;
  fireSafetyMap: Map<string, string>;
  petPolicy: CanonicalFeeTerm | null;
  foreignerPolicy: CanonicalFeeTerm | null;
  ownerPolicy: CanonicalFeeTerm | null;
  curfewPolicy: CanonicalFeeTerm | null;
  evPolicy: CanonicalFeeTerm | null;
}

const CORE_AMENITY_PATTERNS: Array<{
  key: string;
  label: string;
  positive: RegExp;
  negative?: RegExp;
}> = [
  {
    key: "balcony",
    label: "Ban công / Logia",
    positive: /\b(?:ban cong|logia|lo gia)\b/,
    negative: /\b(?:khong|ko)\s+(?:co\s+)?(?:ban cong|logia)\b/,
  },
  {
    key: "loft",
    label: "Gác xép",
    positive: /\bgac xep\b/,
    negative: /\b(?:khong|ko)\s+(?:co\s+)?gac xep\b/,
  },
  {
    key: "ac",
    label: "Điều hòa",
    positive: /\bdieu hoa\b/,
    negative: /\b(?:khong|ko)\s+(?:co\s+)?dieu hoa\b/,
  },
  {
    key: "fridge",
    label: "Tủ lạnh",
    positive: /\btu lanh\b/,
    negative: /\b(?:khong|ko)\s+(?:co\s+)?tu lanh\b/,
  },
  {
    key: "water_heater",
    label: "Nóng lạnh",
    positive: /\b(?:nong lanh|binh nong lanh)\b/,
    negative: /\b(?:khong|ko)\s+(?:co\s+)?(?:binh\s+)?nong lanh\b/,
  },
  {
    key: "sofa",
    label: "Sofa",
    positive: /\bsofa\b/,
    negative: /\b(?:khong|ko)\s+(?:co\s+)?sofa\b/,
  },
  {
    key: "kitchen_hood",
    label: "Bếp từ / Hút mùi",
    positive: /\b(?:bep tu|hut mui|tu bep)\b/,
  },
  {
    key: "bathtub",
    label: "Bồn tắm",
    positive: /\bbon tam\b/,
  },
  {
    key: "smart_lock",
    label: "Khóa vân tay / Thẻ từ",
    positive: /\b(?:khoa van tay|van tay|the tu|cua van tay)\b/,
  },
  {
    key: "dryer",
    label: "Máy sấy quần áo",
    positive: /\b(?:may say|giat say)\b/,
  },
];

function extractAmenitiesAndPolicies(
  bodyText: string,
  tags?: FeatureTag[],
  furnitureHint?: string,
): CoreAmenityAndPolicyFacts {
  const f = foldVi(`${bodyText}\n${furnitureHint || ""}`)
    .replace(/\s+/g, " ")
    .trim();

  // 1. Furnishing tier
  let furnishing: CanonicalFeeTerm | null = null;
  if (
    /\b(?:nha trong|phong trong khong do|khong noi that|khong do|co ban khong do)\b/.test(
      f,
    )
  ) {
    furnishing = { key: "unfurnished", display: "Không nội thất (nhà trống)" };
  } else if (
    /\b(?:full\s*(?:noi that|do)|day du noi that|noi that day du)\b/.test(f)
  ) {
    furnishing = { key: "full", display: "Full nội thất" };
  } else if (/\b(?:noi that co ban|do co ban)\b/.test(f)) {
    furnishing = { key: "basic", display: "Nội thất cơ bản" };
  }

  // 2. Washer (private vs shared vs none)
  let washer: CanonicalFeeTerm | null = null;
  if (/\b(?:khong|ko)\s+(?:co\s+)?may giat\b/.test(f)) {
    washer = { key: "washer_none", display: "Không có máy giặt" };
  } else if (/\bmay giat\s+rieng\b|\bgiat say\s+rieng\b/.test(f)) {
    washer = { key: "washer_private", display: "Máy giặt riêng" };
  } else if (/\bmay giat\s+chung\b|\bgiat say\s+chung\b/.test(f)) {
    washer = { key: "washer_shared", display: "Máy giặt chung" };
  }

  // 3. Elevator vs Walk-up
  let elevator: CanonicalFeeTerm | null = null;
  if (
    /\b(?:thang bo|khong\s+(?:co\s+)?thang may|ko\s+thang may)\b/.test(f)
  ) {
    elevator = { key: "walkup", display: "Thang bộ (không thang máy)" };
  } else if (/\bthang may\b/.test(f)) {
    elevator = { key: "elevator", display: "Có thang máy" };
  }

  // 4. Core amenities
  const amenitiesMap = new Map<string, string>();
  const explicitlyNegatedAmenities = new Map<string, string>();
  for (const def of CORE_AMENITY_PATTERNS) {
    if (def.negative && def.negative.test(f)) {
      explicitlyNegatedAmenities.set(def.key, def.label);
    } else if (def.positive.test(f)) {
      amenitiesMap.set(def.key, def.label);
    }
  }

  // 5. Fire safety / Escape (PCCC / thoát hiểm)
  const fireSafetyMap = new Map<string, string>();
  if (/\b(?:pccc|phong chay(?:\s+chua chay)?|he thong bao chay|chua chay tu dong)\b/.test(f)) {
    fireSafetyMap.set("pccc", "Hệ thống PCCC");
  }
  if (/\b(?:thang thoat hiem|loi thoat hiem|cua thoat hiem|thoat hiem\s+rieng)\b/.test(f)) {
    fireSafetyMap.set("escape", "Lối/thang thoát hiểm");
  }
  if (/\bcua chong chay\b/.test(f)) {
    fireSafetyMap.set("fire_door", "Cửa chống cháy");
  }

  // 6. Policies: Pet, Foreigner, Live-in owner, Curfew/Hours, EV
  let petPolicy: CanonicalFeeTerm | null = null;
  if (
    /\b(?:khong|ko|cam|mien)\s*(?:nhan|nuoi|cho\s*nuoi|cho\s*phep)?\s*(?:pet|thu cung|cho meo|dong vat)\b/.test(
      f,
    )
  ) {
    petPolicy = { key: "pet_no", display: "Không nuôi thú cưng" };
  } else if (
    /\b(?:chi\s+nuoi\s+meo|nuoi\s+meo\s+khong\s+nuoi\s+cho|cho\s+nuoi\s+meo)\b/.test(
      f,
    )
  ) {
    petPolicy = { key: "pet_cat_only", display: "Chỉ nhận nuôi mèo" };
  } else if (
    /\b(?:cho\s*(?:phep\s*)?nuoi\s*(?:pet|thu cung|cho meo)|nhan\s*(?:nuoi\s*)?(?:pet|thu cung)|nuoi\s*(?:pet|thu cung|cho meo)\s*(?:ok|duoc|thoai mai|cam ket)|pet\s*friendly)\b/.test(
      f,
    ) ||
    (Array.isArray(tags) && tags.includes("pet_friendly"))
  ) {
    petPolicy = { key: "pet_yes", display: "Cho phép thú cưng" };
  }

  let foreignerPolicy: CanonicalFeeTerm | null = null;
  if (
    /\b(?:khong|ko)\s*(?:nhan|cho\s*thue)\s*(?:khach\s*)?(?:nuoc ngoai|ngoai quoc|tay|expat)\b/.test(
      f,
    )
  ) {
    foreignerPolicy = {
      key: "foreigner_no",
      display: "Không nhận khách nước ngoài",
    };
  } else if (
    /\b(?:nhan|cho\s*thue|ho\s*tro)\s*(?:khach\s*)?(?:nuoc ngoai|ngoai quoc|expat)\b|\bdang ky tam tru\s*(?:cho\s*)?(?:khach\s*)?nuoc ngoai\b/.test(
      f,
    )
  ) {
    foreignerPolicy = {
      key: "foreigner_yes",
      display: "Nhận khách nước ngoài",
    };
  }

  let ownerPolicy: CanonicalFeeTerm | null = null;
  if (/\b(?:khong|ko)\s+chung\s+chu\b/.test(f)) {
    ownerPolicy = { key: "no_owner", display: "Không chung chủ" };
  } else if (/\b(?:o\s+)?chung\s+chu\b/.test(f)) {
    ownerPolicy = { key: "with_owner", display: "Chung chủ" };
  }

  let curfewPolicy: CanonicalFeeTerm | null = null;
  const curfewHour = f.match(
    /\b(?:dong cua|gio giac|gio dong cua|ve truoc)\s*(?:luc\s*|truoc\s*)?(\d{1,2}\s*(?:h|gio)(?:\s*\d{2})?)\b/,
  );
  if (curfewHour?.[1]) {
    curfewPolicy = {
      key: `curfew_${curfewHour[1].replace(/\s+/g, "")}`,
      display: `Giới hạn giờ (${curfewHour[1].trim()})`,
    };
  } else if (/\b(?:gio giac tu do|tu do gio giac|gio tu do|24\/24|24\/7)\b/.test(f)) {
    curfewPolicy = { key: "free_hours", display: "Giờ giấc tự do" };
  }

  let evPolicy: CanonicalFeeTerm | null = null;
  if (
    /\b(?:khong|ko|cam)\s*(?:nhan|cho\s*de|cho\s*gui|sac)\s*xe\s*(?:may\s*)?dien\b/.test(
      f,
    )
  ) {
    evPolicy = { key: "ev_no", display: "Không nhận / sạc xe điện" };
  } else if (
    /\b(?:nhan|cho\s*de|cho\s*gui|co\s*cho\s*sac|ho\s*tro\s*sac)\s*xe\s*(?:may\s*)?dien\b/.test(
      f,
    )
  ) {
    evPolicy = { key: "ev_yes", display: "Nhận xe điện / có chỗ sạc" };
  }

  return {
    furnishing,
    washer,
    elevator,
    amenitiesMap,
    explicitlyNegatedAmenities,
    fireSafetyMap,
    petPolicy,
    foreignerPolicy,
    ownerPolicy,
    curfewPolicy,
    evPolicy,
  };
}

interface ExtractedCanonicalProfile {
  price: number;
  area: number;
  roomType: RoomType | null;
  electricity: CanonicalFeeTerm | null;
  water: CanonicalFeeTerm | null;
  internet: CanonicalFeeTerm | null;
  serviceFee: CanonicalFeeTerm | null;
  parking: CanonicalFeeTerm | null;
  deposit: CanonicalFeeTerm | null;
  paymentCycle: CanonicalFeeTerm | null;
  minimumLease: CanonicalFeeTerm | null;
  semantic: CoreAmenityAndPolicyFacts;
}

function buildCanonicalProfile(params: {
  price?: number;
  area?: number;
  roomType?: RoomType;
  electricityFee?: string;
  waterFee?: string;
  internetFee?: string;
  serviceFees?: string;
  deposit?: string;
  minimumLease?: string;
  tags?: FeatureTag[];
  furniture?: string;
  detailsText: string;
  aiDescription?: string;
}): ExtractedCanonicalProfile {
  const cleanBody = stripTrivialListingNoise(params.detailsText);
  const cleanAiDesc = stripTrivialListingNoise(params.aiDescription || "");
  const combinedText = [cleanBody, cleanAiDesc].filter(Boolean).join("\n");

  const specsFromText = extractApartmentSpecs(cleanBody);
  const feesFromText = extractFeesFromSeoContent({
    details: cleanBody,
    aiContent: cleanAiDesc ? { description: cleanAiDesc } : undefined,
  });
  const leaseFromText = extractLeaseTerms({
    details: cleanBody,
    aiDescription: cleanAiDesc || undefined,
  });

  const price =
    Number(params.price) > 0
      ? Number(params.price)
      : specsFromText.price && specsFromText.price > 0
        ? specsFromText.price
        : 0;
  const area =
    Number(params.area) > 0
      ? Number(params.area)
      : specsFromText.area && specsFromText.area > 0
        ? specsFromText.area
        : 0;

  const rawRt = params.roomType;
  const roomType: RoomType | null =
    rawRt && VALID_SPECIFIC_ROOM_TYPES.has(rawRt)
      ? rawRt
      : specsFromText.roomType && VALID_SPECIFIC_ROOM_TYPES.has(specsFromText.roomType)
        ? specsFromText.roomType
        : null;

  const elecRaw =
    params.electricityFee?.trim() ||
    feesFromText.fields.electricityFee ||
    leaseFromText.values.electricityFee ||
    "";
  const waterRaw =
    params.waterFee?.trim() ||
    feesFromText.fields.waterFee ||
    leaseFromText.values.waterFee ||
    "";
  const netRaw =
    params.internetFee?.trim() ||
    feesFromText.fields.internetFee ||
    leaseFromText.values.internetFee ||
    "";
  const svcRaw =
    params.serviceFees?.trim() ||
    feesFromText.fields.serviceFees ||
    leaseFromText.values.serviceFees ||
    "";

  const parking = extractParkingFact(svcRaw, combinedText);
  const svcWithoutParking = stripParkingLinesFromServiceFees(svcRaw);

  const { deposit, paymentCycle } = canonicalizeDeposit(
    params.deposit?.trim() || leaseFromText.values.deposit,
    combinedText,
  );
  const minimumLease = canonicalizeMinimumLease(
    params.minimumLease?.trim() || leaseFromText.values.minimumLease,
    combinedText,
  );

  const semantic = extractAmenitiesAndPolicies(
    combinedText,
    params.tags,
    params.furniture,
  );

  return {
    price,
    area,
    roomType,
    electricity: canonicalizeFeeField(elecRaw, "electricity"),
    water: canonicalizeFeeField(waterRaw, "water"),
    internet: canonicalizeFeeField(netRaw, "wifi"),
    serviceFee: canonicalizeFeeField(svcWithoutParking, "serviceFee"),
    parking,
    deposit,
    paymentCycle,
    minimumLease,
    semantic,
  };
}

function detectDraftIsAvailable(draftItem: DraftInboxItem): boolean {
  if (draftItem.apartment?.status === "rented") return false;
  const f = foldVi(
    `${draftItem.apartment?.details || ""}\n${draftItem.rawText || ""}`,
  );
  if (
    /^(?:da cho thue|da thue|tam het(?:\s+phong)?|het phong|closed|sold)\b/.test(
      f.trim(),
    )
  ) {
    return false;
  }
  return true;
}

/**
 * So sánh thực chất giữa 1 thẻ `Gợi ý Push` và căn hộ live tương ứng trên website:
 * - Bỏ qua hoàn toàn thay đổi vụn vặt (khoảng trắng, xuống dòng, emoji, dấu trang trí, chữ hoa/thường,
 *   ngày báo trống hằng ngày, mã bài nguồn đổi nhẹ không đổi dữ kiện).
 * - Tách riêng và liệt kê trực quan từng thay đổi thực chất (giá, diện tích, loại phòng, các khoản phí,
 *   gửi xe, đặt cọc, HĐ tối thiểu, nội thất/tiện ích cốt lõi, PCCC/thoát hiểm, quy định thuê).
 */
export function analyzePushSuggestionItem(
  draftItem: DraftInboxItem,
  liveMap?: ReadonlyMap<string, LiveApartmentComparisonSnapshot>,
): PushSuggestionAnalysis | null {
  if (draftItem.entryType !== "push_suggestion") return null;

  const liveTargets = (draftItem.duplicateWarnings || []).filter((d) =>
    Boolean(d.id && !d.id.startsWith("tp_")),
  );
  if (liveTargets.length === 0) return null;

  const multipleLiveTargets = liveTargets.length > 1;
  const primaryWarn = liveTargets[0];
  const liveSnap = liveMap?.get(primaryWarn.id);
  const liveExists = liveSnap ? liveSnap.exists : true;

  const matchImgCount = Number(
    primaryWarn.imageMatchCount ?? draftItem.imageMatchCount ?? 0,
  );
  const totalImgCount = Number(draftItem.downloadedImageCount || 0);
  const hasPartialImages =
    matchImgCount > 0 && totalImgCount > 0 && matchImgCount < totalImgCount;

  const oldPhone = (
    liveSnap?.landlordPhoneNumber ??
    primaryWarn.landlordPhoneNumber ??
    ""
  ).trim();
  const newPhone = (draftItem.apartment?.landlordPhoneNumber || "").trim();
  const wasAutoFilled =
    draftItem.autoPhoneBackfilled?.apartmentId === primaryWarn.id;
  const hasPhoneDiff =
    Boolean(newPhone) &&
    !wasAutoFilled &&
    normalizePhoneDigitsSet(oldPhone) !== normalizePhoneDigitsSet(newPhone);

  const seoInfo = liveSnap
    ? detectLiveSeoEditStatus(liveSnap)
    : {
        status: "legacy_untracked" as LiveSeoEditStatus,
        hasSeoVi: false,
        hasSeoEn: false,
      };

  const draftApt = draftItem.apartment || ({} as DraftApartmentData);
  const draftDetailsText = draftApt.details || draftItem.rawText || "";

  const liveProfile = buildCanonicalProfile({
    price: liveSnap?.price ?? primaryWarn.price,
    area: liveSnap?.area ?? primaryWarn.area,
    roomType: (liveSnap?.roomType ?? primaryWarn.roomType) as
      | RoomType
      | undefined,
    electricityFee: liveSnap?.electricityFee,
    waterFee: liveSnap?.waterFee,
    internetFee: liveSnap?.internetFee,
    serviceFees: liveSnap?.serviceFees,
    deposit: liveSnap?.deposit,
    minimumLease: liveSnap?.minimumLease,
    tags: liveSnap?.tags,
    detailsText: liveSnap?.details || "",
    aiDescription: liveSnap?.aiContent?.description || "",
  });

  const draftProfile = buildCanonicalProfile({
    price: draftApt.price,
    area: draftApt.area,
    roomType: draftApt.roomType,
    electricityFee: draftApt.electricityFee,
    waterFee: draftApt.waterFee,
    internetFee: draftApt.internetFee,
    serviceFees: draftApt.serviceFees,
    deposit: draftApt.deposit,
    minimumLease: draftApt.minimumLease,
    tags: draftApt.tags,
    furniture: draftApt.furniture,
    detailsText: draftDetailsText,
  });

  const diffs: PushSuggestionFieldDiff[] = [];

  // 1. Giá thuê
  if (
    liveProfile.price > 0 &&
    draftProfile.price > 0 &&
    Math.abs(liveProfile.price - draftProfile.price) > 0.05
  ) {
    diffs.push({
      key: "price",
      label: "Giá thuê",
      before: `${liveProfile.price} tr`,
      after: `${draftProfile.price} tr`,
    });
  }

  // 2. Diện tích
  if (
    liveProfile.area > 0 &&
    draftProfile.area > 0 &&
    Math.abs(liveProfile.area - draftProfile.area) >= 1.5
  ) {
    diffs.push({
      key: "area",
      label: "Diện tích",
      before: `${liveProfile.area} m²`,
      after: `${draftProfile.area} m²`,
    });
  }

  // 3. Loại phòng
  if (
    liveProfile.roomType &&
    draftProfile.roomType &&
    liveProfile.roomType !== draftProfile.roomType
  ) {
    diffs.push({
      key: "roomType",
      label: "Loại phòng",
      before:
        ROOM_TYPE_LABEL_MAP.get(liveProfile.roomType) || liveProfile.roomType,
      after:
        ROOM_TYPE_LABEL_MAP.get(draftProfile.roomType) || draftProfile.roomType,
    });
  }

  // Helper so sánh các trường phí/điều kiện khi bài mới có thông tin mới hoặc đổi mức phí
  const compareFeeTerm = (
    key: PushSuggestionDiffKey,
    label: string,
    liveTerm: CanonicalFeeTerm | null,
    draftTerm: CanonicalFeeTerm | null,
    options?: { flagWhenLiveMissing?: boolean; ignoreDefaultMatch?: string },
  ) => {
    if (!draftTerm) return;
    if (!liveTerm) {
      if (
        options?.flagWhenLiveMissing &&
        draftTerm.key !== options.ignoreDefaultMatch
      ) {
        diffs.push({
          key,
          label,
          before: "Chưa rõ",
          after: draftTerm.display,
        });
      }
      return;
    }
    if (liveTerm.key !== draftTerm.key) {
      diffs.push({
        key,
        label,
        before: liveTerm.display,
        after: draftTerm.display,
      });
    }
  };

  const hasLiveComparisonDoc = Boolean(liveSnap && liveSnap.exists);

  compareFeeTerm(
    "electricityFee",
    "Giá điện",
    liveProfile.electricity,
    draftProfile.electricity,
    { flagWhenLiveMissing: hasLiveComparisonDoc },
  );
  compareFeeTerm(
    "waterFee",
    "Giá nước",
    liveProfile.water,
    draftProfile.water,
    {
      flagWhenLiveMissing: hasLiveComparisonDoc,
      ignoreDefaultMatch: "free_or_included",
    },
  );
  compareFeeTerm(
    "internetFee",
    "Wifi / Mạng",
    liveProfile.internet,
    draftProfile.internet,
    {
      flagWhenLiveMissing: hasLiveComparisonDoc,
      ignoreDefaultMatch: "free_or_included",
    },
  );
  compareFeeTerm(
    "serviceFees",
    "Phí dịch vụ",
    liveProfile.serviceFee,
    draftProfile.serviceFee,
    {
      flagWhenLiveMissing: hasLiveComparisonDoc,
      ignoreDefaultMatch: "free_or_included",
    },
  );
  compareFeeTerm(
    "parkingFee",
    "Gửi xe",
    liveProfile.parking,
    draftProfile.parking,
    {
      flagWhenLiveMissing:
        hasLiveComparisonDoc &&
        draftProfile.parking !== null &&
        !draftProfile.parking.key.startsWith("parking_free"),
    },
  );
  compareFeeTerm(
    "deposit",
    "Đặt cọc",
    liveProfile.deposit,
    draftProfile.deposit,
    {
      flagWhenLiveMissing: hasLiveComparisonDoc,
      ignoreDefaultMatch: "dep_1m",
    },
  );
  compareFeeTerm(
    "paymentCycle",
    "Chu kỳ đóng tiền",
    liveProfile.paymentCycle,
    draftProfile.paymentCycle,
    {
      flagWhenLiveMissing:
        hasLiveComparisonDoc &&
        draftProfile.paymentCycle !== null &&
        draftProfile.paymentCycle.key !== "pay_1m",
    },
  );
  compareFeeTerm(
    "minimumLease",
    "HĐ tối thiểu",
    liveProfile.minimumLease,
    draftProfile.minimumLease,
    {
      flagWhenLiveMissing: hasLiveComparisonDoc,
      ignoreDefaultMatch: "lease_12m",
    },
  );

  // 4. Nội thất & tiện ích cốt lõi
  compareFeeTerm(
    "furnishing",
    "Mức nội thất",
    liveProfile.semantic.furnishing,
    draftProfile.semantic.furnishing,
  );

  const amenityChanges: string[] = [];
  if (
    liveProfile.semantic.washer &&
    draftProfile.semantic.washer &&
    liveProfile.semantic.washer.key !== draftProfile.semantic.washer.key
  ) {
    amenityChanges.push(
      `${liveProfile.semantic.washer.display} → ${draftProfile.semantic.washer.display}`,
    );
  } else if (
    hasLiveComparisonDoc &&
    !liveProfile.semantic.washer &&
    draftProfile.semantic.washer
  ) {
    amenityChanges.push(`+ ${draftProfile.semantic.washer.display}`);
  }

  if (
    liveProfile.semantic.elevator &&
    draftProfile.semantic.elevator &&
    liveProfile.semantic.elevator.key !== draftProfile.semantic.elevator.key
  ) {
    amenityChanges.push(
      `${liveProfile.semantic.elevator.display} → ${draftProfile.semantic.elevator.display}`,
    );
  }

  for (const [aKey, aLabel] of draftProfile.semantic.explicitlyNegatedAmenities) {
    if (liveProfile.semantic.amenitiesMap.has(aKey)) {
      amenityChanges.push(`Bỏ ${aLabel}`);
    }
  }

  const liveHasRichText = Boolean(
    (liveSnap?.details && liveSnap.details.trim().length >= 35) ||
      (liveSnap?.aiContent?.description &&
        liveSnap.aiContent.description.trim().length >= 50),
  );
  if (liveHasRichText) {
    for (const [aKey, aLabel] of draftProfile.semantic.amenitiesMap) {
      if (!liveProfile.semantic.amenitiesMap.has(aKey)) {
        amenityChanges.push(`+ ${aLabel}`);
      }
    }
  }

  if (amenityChanges.length > 0) {
    diffs.push({
      key: "amenities",
      label: "Nội thất / Tiện ích",
      before: "Bản đang đăng",
      after: amenityChanges.slice(0, 4).join(", "),
    });
  }

  // 5. PCCC & thoát hiểm
  if (hasLiveComparisonDoc && draftProfile.semantic.fireSafetyMap.size > 0) {
    const newFireItems: string[] = [];
    for (const [fKey, fLabel] of draftProfile.semantic.fireSafetyMap) {
      if (!liveProfile.semantic.fireSafetyMap.has(fKey)) {
        newFireItems.push(fLabel);
      }
    }
    if (newFireItems.length > 0) {
      diffs.push({
        key: "fireSafety",
        label: "PCCC / Thoát hiểm",
        before:
          liveProfile.semantic.fireSafetyMap.size > 0
            ? Array.from(liveProfile.semantic.fireSafetyMap.values()).join(", ")
            : "Chưa ghi nhận",
        after: Array.from(draftProfile.semantic.fireSafetyMap.values()).join(
          ", ",
        ),
      });
    }
  }

  // 6. Quy định thuê (thú cưng, khách nước ngoài, chung chủ, giờ giấc, xe điện)
  compareFeeTerm(
    "petPolicy",
    "Thú cưng",
    liveProfile.semantic.petPolicy,
    draftProfile.semantic.petPolicy,
    {
      flagWhenLiveMissing:
        hasLiveComparisonDoc && draftProfile.semantic.petPolicy !== null,
    },
  );
  compareFeeTerm(
    "foreignerPolicy",
    "Khách nước ngoài",
    liveProfile.semantic.foreignerPolicy,
    draftProfile.semantic.foreignerPolicy,
    {
      flagWhenLiveMissing:
        hasLiveComparisonDoc && draftProfile.semantic.foreignerPolicy !== null,
    },
  );
  compareFeeTerm(
    "ownerPolicy",
    "Chung chủ",
    liveProfile.semantic.ownerPolicy,
    draftProfile.semantic.ownerPolicy,
    {
      flagWhenLiveMissing:
        hasLiveComparisonDoc &&
        draftProfile.semantic.ownerPolicy !== null &&
        draftProfile.semantic.ownerPolicy.key === "with_owner",
    },
  );
  compareFeeTerm(
    "curfewPolicy",
    "Giờ giấc",
    liveProfile.semantic.curfewPolicy,
    draftProfile.semantic.curfewPolicy,
    {
      flagWhenLiveMissing:
        hasLiveComparisonDoc &&
        draftProfile.semantic.curfewPolicy !== null &&
        draftProfile.semantic.curfewPolicy.key !== "free_hours",
    },
  );
  compareFeeTerm(
    "evPolicy",
    "Xe điện",
    liveProfile.semantic.evPolicy,
    draftProfile.semantic.evPolicy,
    {
      flagWhenLiveMissing:
        hasLiveComparisonDoc && draftProfile.semantic.evPolicy !== null,
    },
  );

  const hasSubstantiveDiff = diffs.length > 0;
  const draftIsAvailable = detectDraftIsAvailable(draftItem);
  const isCleanForQuickPush =
    liveExists &&
    !multipleLiveTargets &&
    !hasPartialImages &&
    !hasPhoneDiff &&
    !hasSubstantiveDiff &&
    draftIsAvailable;

  const classification: PushSuggestionAnalysis["classification"] =
    hasSubstantiveDiff
      ? "substantive_diff"
      : isCleanForQuickPush
        ? "clean"
        : "review_manual";

  // Gợi ý cập nhật Bảng hàng (tùy chọn riêng biệt, không trộn vào diffs SEO và không tự ghi đè)
  const hasLandlordOwner = Boolean(liveSnap?.landlordId?.trim());
  const currentSheetUrl = getSafeInventorySheetUrl(liveSnap?.inventorySheetUrl) || "";
  const suggestedSheetUrl = getSafeInventorySheetUrl(draftApt.inventorySheetUrl) || "";
  const inventorySheetSuggestion: PushInventorySheetSuggestion | null =
    liveExists &&
    !hasLandlordOwner &&
    Boolean(suggestedSheetUrl) &&
    suggestedSheetUrl !== currentSheetUrl
      ? {
          currentUrl: currentSheetUrl,
          suggestedUrl: suggestedSheetUrl,
          mode: currentSheetUrl ? "replace_existing" : "fill_empty",
        }
      : null;

  return {
    targetApartmentId: primaryWarn.id,
    targetPublicNumber:
      liveSnap?.publicNumber ?? primaryWarn.publicNumber ?? null,
    liveExists,
    classification,
    isCleanForQuickPush,
    hasSubstantiveDiff,
    hasPhoneDiff,
    hasPartialImages,
    multipleLiveTargets,
    diffs,
    inventorySheetSuggestion,
    seoEditStatus: seoInfo.status,
    hasSeoVi: seoInfo.hasSeoVi,
    hasSeoEn: seoInfo.hasSeoEn,
    ...(seoInfo.seoTitleVi ? { liveSeoTitleVi: seoInfo.seoTitleVi } : {}),
    ...(seoInfo.seoTitleEn ? { liveSeoTitleEn: seoInfo.seoTitleEn } : {}),
    liveStatus: liveSnap?.status,
    draftIsAvailable,
  };
}

export interface MergedSubstantiveUpdatePayload {
  price: number;
  area: number;
  roomType: RoomType;
  category: ApartmentCategory;
  tags: FeatureTag[];
  electricityFee: string;
  waterFee: string;
  internetFee: string;
  serviceFees: string;
  pricingSource?: PricingSource;
  needsReview: boolean;
  pricingBreakdown: ApartmentPricingBreakdown | null;
  deposit: string;
  minimumLease: string;
  rawDetails: string;
  commission: string | number;
  draftIsAvailable: boolean;
}

/**
 * Gộp an toàn dữ liệu thực chất mới từ thẻ `Gợi ý Push` lên bản ghi căn hộ live:
 * TUYỆT ĐỐI KHÔNG đụng tới `geo`, `address`, `title`/`rawTitle`, `landlordPhoneNumber`,
 * `actualLandlordPhone`, `inventorySheetUrl`, `publicNumber`, `sourceCode`, `category`, `isFeatured`, `imageUrls`.
 */
export function buildSubstantiveApartmentUpdateFromDraft(
  draftItem: DraftInboxItem,
  live: LiveApartmentComparisonSnapshot,
): MergedSubstantiveUpdatePayload {
  const draftApt = draftItem.apartment || ({} as DraftApartmentData);
  const newRawDetails =
    (draftApt.details || "").trim() ||
    (draftItem.rawText || "").trim() ||
    (live.details || "").trim();

  const specsFromDraft = extractApartmentSpecs(newRawDetails);

  const nextPrice =
    Number(draftApt.price) > 0
      ? Math.round(Number(draftApt.price) * 100) / 100
      : specsFromDraft.price && specsFromDraft.price > 0
        ? specsFromDraft.price
        : Number(live.price) || 0;

  const nextArea =
    Number(draftApt.area) > 0
      ? Number(draftApt.area)
      : specsFromDraft.area && specsFromDraft.area > 0
        ? specsFromDraft.area
        : Number(live.area) || 0;

  const nextRoomType: RoomType =
    draftApt.roomType && VALID_SPECIFIC_ROOM_TYPES.has(draftApt.roomType)
      ? draftApt.roomType
      : specsFromDraft.roomType &&
          VALID_SPECIFIC_ROOM_TYPES.has(specsFromDraft.roomType)
        ? specsFromDraft.roomType
        : live.roomType || draftApt.roomType || "studio";

  const preservedCategory = normalizeApartmentCategory(live.category);

  // Chi phí điện/nước/mạng/dịch vụ: trích xuất từ bài mới, giữ giá trị cũ nếu bài mới không nhắc đến
  const extractedFees = extractFeesFromSeoContent({ details: newRawDetails });
  const mergedFees = mergeExtractedFeesIntoForm({
    current: {
      electricityFee: draftApt.electricityFee?.trim() || live.electricityFee || "",
      waterFee: draftApt.waterFee?.trim() || live.waterFee || "",
      serviceFees: draftApt.serviceFees?.trim() || live.serviceFees || "",
      internetFee: draftApt.internetFee?.trim() || live.internetFee || "",
    },
    currentBreakdown: live.pricingBreakdown || null,
    manualFields: new Set(),
    extracted: extractedFees,
    mode: "normalize_all",
    category: preservedCategory,
  });

  const normalizedFees = normalizeApartmentFeesForSave({
    electricityFee:
      mergedFees.values.electricityFee || live.electricityFee || "",
    waterFee: mergedFees.values.waterFee || live.waterFee || "",
    internetFee: mergedFees.values.internetFee || live.internetFee || "",
    serviceFees: mergedFees.values.serviceFees || live.serviceFees || "",
    pricingSource: mergedFees.pricingSource,
    needsReview: mergedFees.needsReview,
    pricingBreakdown: mergedFees.pricingBreakdown,
  });

  // Đặt cọc & HĐ tối thiểu
  const leaseExtracted = extractLeaseTerms({ details: newRawDetails });
  const { values: leaseFilled } = fillMissingLeaseTerms(
    {
      electricityFee: normalizedFees.electricityFee,
      waterFee: normalizedFees.waterFee,
      internetFee: normalizedFees.internetFee,
      serviceFees: normalizedFees.serviceFees,
      deposit:
        leaseExtracted.values.deposit ||
        draftApt.deposit?.trim() ||
        live.deposit ||
        "",
      minimumLease:
        leaseExtracted.values.minimumLease ||
        draftApt.minimumLease?.trim() ||
        live.minimumLease ||
        "",
    },
    leaseExtracted,
    { applyDefaults: false, splitLegacyWifi: false },
  );

  const nextDeposit =
    leaseFilled.deposit?.trim() || live.deposit?.trim() || DEFAULT_DEPOSIT;
  const nextMinimumLease =
    leaseFilled.minimumLease?.trim() ||
    live.minimumLease?.trim() ||
    DEFAULT_MINIMUM_LEASE;

  // Bảo toàn tag `lake_view` cũ; chỉ cập nhật `pet_friendly` khi bài mới nêu rõ quy định thú cưng
  const semanticDraft = extractAmenitiesAndPolicies(
    newRawDetails,
    draftApt.tags,
    draftApt.furniture,
  );
  const nextTagSet = new Set<FeatureTag>(
    (live.tags || []).filter(
      (t): t is FeatureTag => t === "pet_friendly" || t === "lake_view",
    ),
  );
  if (semanticDraft.petPolicy?.key === "pet_no") {
    nextTagSet.delete("pet_friendly");
  } else if (
    semanticDraft.petPolicy?.key === "pet_yes" ||
    semanticDraft.petPolicy?.key === "pet_cat_only"
  ) {
    nextTagSet.add("pet_friendly");
  }

  const nextCommission =
    typeof draftApt.commission === "string" && draftApt.commission.trim()
      ? draftApt.commission.trim()
      : live.commission ?? "";

  return {
    price: nextPrice,
    area: nextArea,
    roomType: nextRoomType,
    category: preservedCategory,
    tags: Array.from(nextTagSet),
    electricityFee: normalizedFees.electricityFee,
    waterFee: normalizedFees.waterFee,
    internetFee: normalizedFees.internetFee,
    serviceFees: normalizedFees.serviceFees,
    ...(normalizedFees.pricingSource
      ? { pricingSource: normalizedFees.pricingSource }
      : {}),
    needsReview: normalizedFees.needsReview,
    pricingBreakdown: normalizedFees.pricingBreakdown,
    deposit: nextDeposit,
    minimumLease: nextMinimumLease,
    rawDetails: newRawDetails,
    commission: nextCommission,
    draftIsAvailable: detectDraftIsAvailable(draftItem),
  };
}
