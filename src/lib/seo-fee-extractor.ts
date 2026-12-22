import type {
  ApartmentPricingBreakdown,
  FeeFieldKey,
  FeeFieldMeta,
  FeeOrigin,
  PricingSource,
  ServiceFeeBreakdownItem,
} from "./types";

export const CONDO_DEFAULT_FEES = {
  electricityFee: "Giá dân",
  waterFee: "Giá dân",
  internetFee: "Tự lắp đặt",
  serviceFees: "Theo toà nhà",
} as const;

export function isCondoCategory(category?: string | null): boolean {
  return category === "condo";
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = stripUndefinedDeep(val);
      }
    }
    return out as T;
  }
  return value;
}

export const FEE_FIELD_LABELS: Record<FeeFieldKey, string> = {
  electricity: "Giá điện",
  water: "Giá nước",
  serviceFee: "Phí dịch vụ / Phụ phí",
  wifi: "Wifi / Internet",
};

export const FEE_FIELD_TO_FLAT_KEY: Record<
  FeeFieldKey,
  "electricityFee" | "waterFee" | "serviceFees" | "internetFee"
> = {
  electricity: "electricityFee",
  water: "waterFee",
  serviceFee: "serviceFees",
  wifi: "internetFee",
};

export const FLAT_KEY_TO_FEE_FIELD: Record<
  "electricityFee" | "waterFee" | "serviceFees" | "internetFee",
  FeeFieldKey
> = {
  electricityFee: "electricity",
  waterFee: "water",
  serviceFees: "serviceFee",
  internetFee: "wifi",
};

export const FEE_FIELD_KEYS: FeeFieldKey[] = [
  "electricity",
  "water",
  "serviceFee",
  "wifi",
];

export const FEE_UNIT_OPTIONS: Record<FeeFieldKey, string[]> = {
  electricity: ["/kWh", "/số", "/tháng", ""],
  water: ["/m³", "/người", "/phòng", "/tháng", ""],
  serviceFee: ["/người", "/phòng", "/tháng", "/xe", ""],
  wifi: ["/phòng", "/tháng", "/người", ""],
};

export interface SeoFeeExtractionInput {
  aiContent?: {
    description?: string | null;
    highlights?: string[] | string | null;
    seoDescription?: string | null;
  } | null;
  details?: string | null;
  description?: string | null;
}

export interface SeoFeeExtractionResult {
  fields: {
    electricityFee: string;
    waterFee: string;
    serviceFees: string;
    internetFee: string;
  };
  breakdown: ApartmentPricingBreakdown;
  needsReview: boolean;
  reviewReasons: string[];
  foundCount: number;
  sourceExcerpts: string[];
}

export interface FeeFormDiffItem {
  key: FeeFieldKey;
  label: string;
  before: string;
  after: string;
  changed: boolean;
  skippedManual: boolean;
  origin?: FeeOrigin;
}

export interface MergeFeesResult {
  values: {
    electricityFee: string;
    waterFee: string;
    serviceFees: string;
    internetFee: string;
  };
  pricingBreakdown: ApartmentPricingBreakdown;
  pricingSource: PricingSource;
  needsReview: boolean;
  filledFields: FeeFieldKey[];
  updatedFromSeoFields: FeeFieldKey[];
  filledCondoDefaultFields: FeeFieldKey[];
  skippedManualFields: FeeFieldKey[];
  diffs: FeeFormDiffItem[];
}

export interface NormalizeApartmentFeesDocInput {
  category?: string | null;
  electricityFee?: string | null;
  waterFee?: string | null;
  serviceFees?: string | null;
  internetFee?: string | null;
  aiContent?: SeoFeeExtractionInput["aiContent"];
  details?: string | null;
  description?: string | null;
  pricingBreakdown?: ApartmentPricingBreakdown | null;
}

export interface NormalizeApartmentFeesDocResult {
  extractedFound: boolean;
  needsReview: boolean;
  reviewReasons: string[];
  changed: boolean;
  updatedFromSeoCount: number;
  filledCondoDefaultCount: number;
  primaryOrigin: "seo_ai" | "condo_default" | "mixed" | "unchanged";
  values: {
    electricityFee: string;
    waterFee: string;
    serviceFees: string;
    internetFee: string;
  };
  pricingSource: PricingSource;
  pricingBreakdown: ApartmentPricingBreakdown;
  diffs: Array<{
    field: "electricityFee" | "waterFee" | "serviceFees" | "internetFee";
    label: string;
    before: string;
    after: string;
    origin: FeeOrigin;
  }>;
}

type CategoryTag = "electricity" | "water" | "wifi" | "service";

interface ParsedFeeCandidate {
  category: FeeFieldKey;
  label: string;
  amount: number | null;
  unit: string;
  display: string;
  rawText: string;
  ambiguous: boolean;
  needsReview?: boolean;
  reviewReason?: string;
  isPrimaryServiceLabel?: boolean;
  sourcePriority: number;
}

const INCLUDED_LABEL = "Đã bao gồm";
const FREE_LABEL = "Miễn phí";

const NOISE_PATTERN =
  /\b(?:lien he|thoa thuan|tuy thuoc|tuy theo|neu co|chua ro|chua cap nhat|chua xac dinh|dang cap nhat|khong ro|n\/a)\b/i;

function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d");
}

function cleanLine(value: string): string {
  return value
    .replace(/^\s*(?:[-*•+✓✔]\s+|\d+[.)]\s+|#{1,6}\s+)+/, "")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/<[^>]*>/g, "")
    .trim();
}

export function formatVnd(amount: number): string {
  const rounded = Math.round(amount);
  const formatted = String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${formatted}đ`;
}

export function normalizeFeeUnit(rawUnit: string, field?: FeeFieldKey): string {
  const cleaned = rawUnit
    .trim()
    .replace(/^\s*\/\s*/, "")
    .replace(/\s*\/\s*(?:tháng|thg|th|month)\b/giu, "")
    .replace(/\b\d+\s*/g, "")
    .trim();

  if (!cleaned) return "";
  const f = fold(cleaned).replace(/\s+/g, " ");

  if (/^(?:so|kwh|kw|so dien|ki lo wat|kilowatt)$/.test(f)) {
    if (field === "water" || field === "wifi") return "";
    return "/kWh";
  }
  if (/^(?:m3|m³|khoi|met khoi)$/.test(f)) {
    if (field === "electricity" || field === "wifi") return "";
    return "/m³";
  }
  if (/^(?:ng|nguoi|dau nguoi|ng\.?)$/.test(f)) return "/người";
  if (/^(?:p|phong|can|ho|can ho)$/.test(f)) return "/phòng";
  if (/^(?:thang|thg|th|month)$/.test(f)) return "/tháng";
  if (/^(?:xe|chiec|xe may|o to|oto)$/.test(f)) return "/xe";
  if (/^(?:the|the tu)$/.test(f)) return "/thẻ";
  if (/^(?:lan)$/.test(f)) return "/lần";
  if (/^(?:con|be|thu cung)$/.test(f)) return "/con";

  if (field === "electricity" && /^(?:don vi|unit)$/.test(f)) return "/kWh";
  if (field === "water" && /^(?:don vi|unit)$/.test(f)) return "/m³";

  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

export function parseMoneyToken(raw: string): number | null {
  if (!raw) return null;
  const text = fold(raw)
    .replace(/\s+/g, " ")
    .replace(/vn[dđ]|dong/g, "d")
    .trim();

  // Case: 4k5 -> 4500, 12tr5 -> 12500000
  const kSplit = text.match(/^(\d+)\s*k\s*(\d)\b/);
  if (kSplit) {
    const val = (Number(kSplit[1]) + Number(kSplit[2]) / 10) * 1000;
    return Number.isFinite(val) ? Math.round(val) : null;
  }

  const trSplit = text.match(/^(\d+)\s*tr(?:ieu)?\s*(\d)\b/);
  if (trSplit) {
    const val = (Number(trSplit[1]) + Number(trSplit[2]) / 10) * 1_000_000;
    return Number.isFinite(val) ? Math.round(val) : null;
  }

  // Case: 2,5tr / 2.5tr / 1tr
  const trMatch = text.match(/^(\d+(?:[.,]\d+)?)\s*tr(?:ieu)?\b/);
  if (trMatch) {
    const num = Number(trMatch[1].replace(",", "."));
    return Number.isFinite(num) ? Math.round(num * 1_000_000) : null;
  }

  // Case: 3.8k / 3,8k / 150k / 4k
  const kMatch = text.match(/^(\d+(?:[.,]\d+)?)\s*k\b/);
  if (kMatch) {
    const num = Number(kMatch[1].replace(",", "."));
    return Number.isFinite(num) ? Math.round(num * 1000) : null;
  }

  // Case: 4.000đ / 2.500.000 / 150,000d / 4000đ
  const grouped = text.match(/^(\d{1,3}(?:[.,]\d{3})+)(?:\s*d\b)?/);
  if (grouped) {
    const num = Number(grouped[1].replace(/[.,]/g, ""));
    return Number.isFinite(num) ? Math.round(num) : null;
  }

  const plainD = text.match(/^(\d+(?:[.,]\d+)?)\s*d\b/);
  if (plainD) {
    const num = Number(plainD[1].replace(/[.,]/g, ""));
    return Number.isFinite(num) ? Math.round(num) : null;
  }

  // Bare number >= 1000 (e.g. "4000" or "150000")
  const bare = text.match(/^(\d{3,8})$/);
  if (bare) {
    const num = Number(bare[1]);
    return Number.isFinite(num) ? Math.round(num) : null;
  }

  return null;
}

function extractAmountAndUnit(segment: string, field?: FeeFieldKey): {
  amount: number | null;
  unit: string;
  display: string;
  needsReview?: boolean;
  reviewReason?: string;
} | null {
  const cleaned = segment
    .replace(/[.!。;,]+$/, "")
    .replace(/\((?:[^)]*)\)/g, "")
    .trim();
  if (!cleaned) return null;

  const folded = fold(cleaned);
  if (NOISE_PATTERN.test(folded)) return null;

  // Special non-numeric statuses
  if (/^(?:mien phi|free|khong mat phi|khong thu|0\s*d\b|0\s*vnd\b|0\s*k\b)/i.test(folded)) {
    return { amount: 0, unit: "", display: FREE_LABEL };
  }
  if (/^(?:da bao gom|bao gom)(?:\s+trong\s+(?:gia thue|tien nha|phi dich vu|dich vu))?/i.test(folded)) {
    const inService = /phi dich vu|dich vu/.test(folded);
    const inRent = /gia thue|tien nha/.test(folded);
    return {
      amount: null,
      unit: "",
      display: inService
        ? "Đã bao gồm trong phí dịch vụ"
        : inRent
          ? "Đã bao gồm trong giá thuê"
          : INCLUDED_LABEL,
    };
  }
  if (/^(?:tự\s+lắp(?:\s+đặt)?|tự\s+kéo(?:\s+mạng)?)$/iu.test(cleaned)) {
    return { amount: null, unit: "", display: "Tự lắp đặt" };
  }
  if (/^theo\s+(?:phí\s+)?t[oò][àa]\s+nhà$/iu.test(cleaned)) {
    return {
      amount: null,
      unit: "",
      display: /phí/iu.test(cleaned) ? "Theo phí toà nhà" : "Theo toà nhà",
    };
  }
  const stateRateMatch = cleaned.match(
    /^(?:theo\s+)?(giá dân|giá nhà nước|đồng hồ|công tơ|hóa đơn(?:\s+nhà nước)?)/iu,
  );
  if (stateRateMatch) {
    const rawState = fold(stateRateMatch[0]);
    if (rawState.includes("gia nha nuoc")) {
      return { amount: null, unit: "", display: "Theo giá nhà nước" };
    }
    if (rawState.includes("hoa don")) {
      return { amount: null, unit: "", display: "Theo hóa đơn" };
    }
    if (rawState.includes("cong to")) {
      return { amount: null, unit: "", display: "Theo công tơ" };
    }
    if (rawState.includes("dong ho")) {
      return { amount: null, unit: "", display: "Theo đồng hồ" };
    }
    return { amount: null, unit: "", display: "Giá dân" };
  }

  // Money + optional unit
  const moneyPattern =
    /^(\d+(?:[.,]\d{3})*(?:[.,]\d+)?\s*(?:k\s*\d?|tr(?:iệu)?\s*\d?|vnđ|vnd|đồng|đ)?)\s*(?:\/\s*([^\s,;.()]+(?:\s+[^\s,;.()]+)?))?/iu;
  const match = cleaned.match(moneyPattern);
  if (!match) return null;

  const amountToken = match[1].trim();
  const hasCurrencyOrUnit =
    /(?:k|tr|vnđ|vnd|đồng|đ)/i.test(amountToken) ||
    /^\d{1,3}(?:[.,]\d{3})+$/.test(amountToken) ||
    Boolean(match[2]);

  if (!hasCurrencyOrUnit) return null;

  const amount = parseMoneyToken(amountToken);
  if (amount === null || amount < 0) return null;

  // Guard against frequency/date false positives like "2 lần/tuần"
  if (amount === 0) {
    return { amount: 0, unit: "", display: FREE_LABEL };
  }
  if (amount < 500 && !/(?:k|tr|đ|vnd)/i.test(amountToken)) {
    return null;
  }

  let rawUnit = match[2]?.trim() || "";
  // Trim trailing connectors attached to unit
  rawUnit = rawUnit.replace(/\s+(?:và|va|hoặc|hoac|từ|tu|cho|tối|toi|bao|gồm|gom|đã|da)\b.*$/iu, "").trim();

  // Only take recognized unit phrase (handles "1 người", "m3", "xe/tháng")
  const rawNormalizedNoField = rawUnit ? normalizeFeeUnit(rawUnit) : "";
  const rawUnitFolded = fold(
    rawUnit
      .replace(/^\s*\/\s*/, "")
      .replace(/\s*\/\s*(?:tháng|thg|th|month)\b/giu, "")
      .replace(/\b\d+\s*/g, "")
      .trim(),
  ).replace(/\s+/g, " ");
  let unit = rawUnit ? normalizeFeeUnit(rawUnit, field) : "";
  let needsReview = false;
  let reviewReason: string | undefined;

  if (field === "water") {
    const isElecUnit =
      rawNormalizedNoField === "/kWh" ||
      /^(?:so|kwh|kw|so dien|ki lo wat|kilowatt|dong ho|cong to)$/.test(rawUnitFolded);
    if (isElecUnit) {
      if (amount >= 10_000 && amount <= 60_000) {
        unit = "/m³";
      } else {
        unit = "";
        needsReview = true;
        reviewReason = `Giá nước có đơn vị điện không hợp lệ ("${segment.trim()}"), cần kiểm tra`;
      }
    }
  } else if (field === "electricity") {
    const isWaterUnit =
      rawNormalizedNoField === "/m³" ||
      /^(?:m3|m³|khoi|met khoi)$/.test(rawUnitFolded);
    if (isWaterUnit) {
      unit = "";
      needsReview = true;
      reviewReason = `Giá điện có đơn vị nước (/m³) không hợp lệ ("${segment.trim()}"), cần kiểm tra`;
    }
  } else if (field === "wifi") {
    const isUtilityUnit =
      rawNormalizedNoField === "/kWh" ||
      rawNormalizedNoField === "/m³" ||
      /^(?:so|kwh|kw|so dien|ki lo wat|kilowatt|m3|m³|khoi|met khoi)$/.test(rawUnitFolded);
    if (isUtilityUnit) {
      unit = "";
      needsReview = true;
      reviewReason = `Phí Wifi/Internet có đơn vị không hợp lệ ("${segment.trim()}"), cần kiểm tra`;
    }
  }

  if (unit && !/^\/(kWh|m³|người|phòng|tháng|xe|thẻ|lần|con)$/.test(unit)) {
    const firstWord = rawUnit.split(/\s+/)[0];
    const fallbackUnit = normalizeFeeUnit(firstWord, field);
    unit = /^\/(kWh|m³|người|phòng|tháng|xe|thẻ|lần|con)$/.test(fallbackUnit)
      ? fallbackUnit
      : "";
  }

  // Default unit for electricity when purely numeric like "4k" or "4000đ"
  if (!unit && !needsReview && field === "electricity" && amount >= 1000 && amount <= 15000) {
    unit = "/kWh";
  }

  return {
    amount,
    unit,
    display: `${formatVnd(amount)}${unit}`,
    ...(needsReview ? { needsReview, reviewReason } : {}),
  };
}

export function normalizeFeeValueString(
  raw: string,
  field: FeeFieldKey,
): {
  amount: number | null;
  unit: string;
  display: string;
  needsReview?: boolean;
  reviewReason?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { amount: null, unit: "", display: "" };

  const parsed = extractAmountAndUnit(trimmed, field);
  if (parsed) return parsed;

  return { amount: null, unit: "", display: trimmed };
}

function detectCategoriesInLabel(label: string): CategoryTag[] {
  const f = fold(label).replace(/\s+/g, " ").trim();
  const tags = new Set<CategoryTag>();

  // Remove EV / appliance modifiers so "sạc xe máy điện" is never treated as electricity
  const cleanedForElec = f
    .replace(/\b(?:sac|xe(?:\s+may)?|bep|quat|thang|may|binh|dieu\s+hoa|chuong)\s+dien\b/g, " ")
    .replace(/\bdien\s+(?:tu|thoai|lanh|may)\b/g, " ");
  if (/\bdien\b/.test(cleanedForElec)) tags.add("electricity");

  // "nước uống" is a service perk, not household water utility
  const cleanedForWater = f.replace(/\bnuoc\s+uong(?:\s*\+\s*sinh\s+hoat)?\b/g, " ");
  if (/\bnuoc\b/.test(cleanedForWater)) tags.add("water");

  if (/\b(?:wifi|wi-fi|internet|mang|cap quang|net)\b/.test(f)) tags.add("wifi");

  if (
    /\b(?:dich vu|dv|dvc|dv chung|quan ly|gui xe|de xe|sac xe|o to|oto|xe may|thang may|ve sinh|don phong|thu gom rac|rac|the tu|an ninh|bao ve|giat say|giat ui|thu cung|pet|nuoc uong|phu phi)\b/.test(
      f,
    )
  ) {
    tags.add("service");
  }

  return [...tags];
}

function isPrimaryServiceLabel(label: string): boolean {
  const f = fold(label).replace(/\s+/g, " ").trim();
  return /\b(?:dich vu(?:\s+chung)?|dv(?:\s+chung)?|dvc|quan ly|phi dv|phi dich vu)\b/.test(f);
}

function isBundledAmbiguousLabel(label: string, tags: CategoryTag[]): boolean {
  if (tags.length < 2) return false;
  // Require a connector or adjacent core keywords like "điện nước"
  const f = fold(label);
  const hasConnector = /[+\/,&]|\bva\b/.test(f);
  const corePair = /\bdien\s+nuoc\b|\bnuoc\s+dien\b|\bnuoc\s+wifi\b|\bdien\s+wifi\b/.test(f);
  return hasConnector || corePair;
}

function cleanLabelDisplay(label: string): string {
  return label
    .replace(/^[-*•+\s]+/, "")
    .replace(/[:：–—\s]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeServiceItemLabel(label: string): string {
  const cleaned = cleanLabelDisplay(label);
  const f = fold(cleaned).replace(/\s+/g, " ").trim();
  if (/^(?:phi\s+)?(?:gui|de)\s+xe$/.test(f)) return "Phí gửi xe";
  return cleaned;
}

function splitCandidateClauses(text: string): string[] {
  const results: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Split by semicolons always when followed by a keyword or letter
    const semiParts = trimmed.split(/\s*;\s*/);
    for (const part of semiParts) {
      if (!part.trim()) continue;
      // Split by ". " when separating sentences like "150k/người. Thêm: gửi ô tô 2,5tr/xe"
      const dotParts = part.split(/\.\s+(?=\p{L})/u);
      for (const dotPart of dotParts) {
        if (dotPart.trim()) results.push(dotPart.trim());
      }
    }
  }
  return results;
}

function parseLabelValueLine(line: string, sourcePriority: number): ParsedFeeCandidate | null {
  const cleaned = cleanLine(line);
  // Strip leading "Thêm:" prefix
  const withoutAddPrefix = cleaned.replace(/^(?:thêm|phụ phí khác|chi phí khác)\s*:\s*/iu, "").trim();

  const match = withoutAddPrefix.match(/^([^:：–—]{2,100}?)\s*(?::|：|\s+[–—-]\s+)\s*(.+)$/);
  if (!match) return null;

  const label = cleanLabelDisplay(match[1]);
  const valuePart = match[2].trim();
  if (!label || !valuePart) return null;

  // Ignore generic header lines like "Chi phí & dịch vụ: ..." or "Dịch vụ: Điện 4k, Nước 100k..."
  if (
    /^(?:chi phi|dich vu|dv|phu phi|phi dich vu|chi phi & dich vu|chi phi dich vu)$/i.test(
      fold(label),
    ) &&
    /(?:dien|nuoc|wifi|wi-fi|internet|mang)\b/i.test(fold(valuePart)) &&
    /[;,]|(?:dien|nuoc|wifi|internet).*\d/i.test(fold(valuePart))
  ) {
    return null;
  }

  const tags = detectCategoriesInLabel(label);
  if (tags.length === 0) return null;

  const ambiguous = isBundledAmbiguousLabel(label, tags);
  const category: FeeFieldKey = ambiguous
    ? "serviceFee"
    : tags[0] === "electricity"
      ? "electricity"
      : tags[0] === "water"
        ? "water"
        : tags[0] === "wifi"
          ? "wifi"
          : "serviceFee";

  const parsedValue = extractAmountAndUnit(valuePart, category);
  if (!parsedValue) return null;

  return {
    category,
    label: category === "serviceFee" ? normalizeServiceItemLabel(label) : label,
    amount: parsedValue.amount,
    unit: parsedValue.unit,
    display: parsedValue.display,
    rawText: withoutAddPrefix,
    ambiguous,
    ...(parsedValue.needsReview ? { needsReview: true, reviewReason: parsedValue.reviewReason } : {}),
    isPrimaryServiceLabel: category === "serviceFee" && !ambiguous && isPrimaryServiceLabel(label),
    sourcePriority,
  };
}

function parseInlineCandidates(line: string, sourcePriority: number): ParsedFeeCandidate[] {
  let cleaned = cleanLine(line);
  // Strip outer header like "Dịch vụ:" or "Thêm:" or "Chi phí:"
  cleaned = cleaned.replace(
    /^(?:chi phí(?:\s*&\s*dịch vụ)?|dịch vụ|phụ phí|thêm)\s*:\s*/iu,
    "",
  );
  if (!cleaned || NOISE_PATTERN.test(fold(cleaned))) return [];

  const items: ParsedFeeCandidate[] = [];

  // 1. Handle shorthand free/included phrases ("free wifi", "bao nước", "miễn phí dịch vụ", "bao điện")
  const shorthandDefs: Array<{ re: RegExp; category: FeeFieldKey; label: string }> = [
    {
      re: /\b(free|miễn phí|bao)\s+(wi-?fi|internet|mạng|net)\b/giu,
      category: "wifi",
      label: "Wifi",
    },
    {
      re: /\b(free|miễn phí|bao)\s+(nước)(?!\s+uống)\b/giu,
      category: "water",
      label: "Nước",
    },
    {
      re: /\b(free|miễn phí|bao)\s+(dịch vụ|dv|dvc)\b/giu,
      category: "serviceFee",
      label: "Phí dịch vụ",
    },
    {
      re: /\b(free|miễn phí|bao)\s+(điện)\b/giu,
      category: "electricity",
      label: "Điện",
    },
  ];
  for (const def of shorthandDefs) {
    let m: RegExpExecArray | null;
    while ((m = def.re.exec(cleaned)) !== null) {
      const isBao = fold(m[1]) === "bao";
      items.push({
        category: def.category,
        label: def.label,
        amount: isBao ? null : 0,
        unit: "",
        display: isBao ? INCLUDED_LABEL : FREE_LABEL,
        rawText: m[0].trim(),
        ambiguous: false,
        isPrimaryServiceLabel: def.category === "serviceFee",
        sourcePriority,
      });
    }
  }

  // 2. Match comma-separated or space-separated inline fee segments
  const markerRe =
    /(?:(?<![\p{L}])(?:(?:phí|tiền|giá)\s+)?(?:(?:nước|điện|wifi|wi-?fi|internet|mạng|dịch vụ|dv|dvc|an ninh|vệ sinh|rác)(?:\s*(?:\+|\/|&|và)\s*(?:nước|điện|wifi|wi-?fi|internet|mạng|dịch vụ|dv|dvc|an ninh|vệ sinh|rác|dọn rác))+|điện\s+nước|nước\s+điện|(?<!xe\s)(?<!máy\s)(?<!sạc\s)điện|nước uống(?:\s*\+\s*sinh hoạt)?|nước|internet|wi-?fi|mạng(?:\s*wifi)?|cáp quang|net|dịch vụ chung|dv chung(?:\s*\([^)]{0,180}\))?|dvc|phí\s*dv|dịch vụ|quản lý|(?<!\p{L})dv(?=\s*[:\d])|giặt sấy|giặt ủi|gửi xe máy|gửi ô tô|gửi oto|gửi xe|để xe|sạc xe(?: máy điện)?|vệ sinh|dọn phòng|thu gom rác|rác|thang máy|thẻ từ|an ninh|bảo vệ|thú cưng|pet))\s*:?[ \t]*(?=\d|free\b|miễn phí|giá dân|theo giá|giá nhà nước|đồng hồ|công tơ|hóa đơn|đã bao gồm|bao gồm)/giu;

  const markers = [...cleaned.matchAll(markerRe)];
  for (let i = 0; i < markers.length; i++) {
    const marker = markers[i];
    const start = marker.index ?? 0;
    const end = markers[i + 1]?.index ?? cleaned.length;
    const rawLabel = cleanLabelDisplay(marker[0]);
    const rawValueSegment = cleaned
      .slice(start + marker[0].length, end)
      .trim()
      .replace(/[,;.!。•|+\s]+$/, "")
      .trim();

    if (!rawLabel || !rawValueSegment) continue;

    const tags = detectCategoriesInLabel(rawLabel);
    if (tags.length === 0) continue;

    const ambiguous = isBundledAmbiguousLabel(rawLabel, tags);
    const category: FeeFieldKey = ambiguous
      ? "serviceFee"
      : tags[0] === "electricity"
        ? "electricity"
        : tags[0] === "water"
          ? "water"
          : tags[0] === "wifi"
            ? "wifi"
            : "serviceFee";

    const parsedValue = extractAmountAndUnit(rawValueSegment, category);
    if (!parsedValue) continue;

    items.push({
      category,
      label: category === "serviceFee" ? normalizeServiceItemLabel(rawLabel) : rawLabel,
      amount: parsedValue.amount,
      unit: parsedValue.unit,
      display: parsedValue.display,
      rawText: `${rawLabel}: ${rawValueSegment}`.trim(),
      ambiguous,
      ...(parsedValue.needsReview ? { needsReview: true, reviewReason: parsedValue.reviewReason } : {}),
      isPrimaryServiceLabel: category === "serviceFee" && !ambiguous && isPrimaryServiceLabel(rawLabel),
      sourcePriority,
    });
  }

  return items;
}

function buildServiceFeeSummary(items: ParsedFeeCandidate[]): {
  flat: string;
  meta: NonNullable<ApartmentPricingBreakdown["serviceFee"]>;
  reviewReasons: string[];
} {
  // Deduplicate identical service items
  const deduped: ParsedFeeCandidate[] = [];
  for (const item of items) {
    const key = `${fold(item.label).replace(/\([^)]*\)/g, "").trim()}|${item.amount ?? ""}|${item.unit}|${fold(item.display)}`;
    if (
      deduped.some((existing) => {
        const eKey = `${fold(existing.label).replace(/\([^)]*\)/g, "").trim()}|${existing.amount ?? ""}|${existing.unit}|${fold(existing.display)}`;
        return eKey === key;
      })
    ) {
      continue;
    }
    deduped.push(item);
  }

  const reviewReasons: string[] = [];
  const ambiguousItems = deduped.filter((item) => item.ambiguous);
  for (const amb of ambiguousItems) {
    reviewReasons.push(`Cụm gộp mơ hồ cần kiểm tra: "${amb.rawText}"`);
  }

  const numericNonAmbiguous = deduped.filter(
    (item) => !item.ambiguous && item.amount !== null && item.amount > 0,
  );
  const freeOrIncluded = deduped.filter(
    (item) => !item.ambiguous && (item.amount === 0 || item.amount === null),
  );

  // If ONLY ambiguous item(s) exist
  if (numericNonAmbiguous.length === 0 && ambiguousItems.length > 0) {
    const first = ambiguousItems[0];
    const breakdown: ServiceFeeBreakdownItem[] = deduped.map((item) => ({
      label: item.label,
      amount: item.amount,
      unit: item.unit,
      display: item.display,
      rawText: item.rawText,
      ambiguous: item.ambiguous || undefined,
      sameUnitAsPrimary: item === first,
    }));
    const otherCount = Math.max(0, deduped.length - 1);
    const flatLines = [first.rawText];
    for (const extra of deduped.slice(1)) {
      flatLines.push(`${extra.label}: ${extra.display}`);
    }
    return {
      flat: flatLines.join("\n"),
      meta: {
        amount: first.amount,
        unit: first.unit,
        display: first.display,
        source: "auto_seo",
        needsReview: true,
        rawText: first.rawText,
        breakdown,
        otherUnitCount: otherCount,
      },
      reviewReasons,
    };
  }

  // If ONLY free/included items exist
  if (numericNonAmbiguous.length === 0 && freeOrIncluded.length > 0) {
    const first = freeOrIncluded[0];
    return {
      flat: first.display,
      meta: {
        amount: first.amount,
        unit: "",
        display: first.display,
        source: "auto_seo",
        rawText: first.rawText,
        breakdown: freeOrIncluded.map((item) => ({
          label: item.label,
          amount: item.amount,
          unit: item.unit,
          display: item.display,
          rawText: item.rawText,
          sameUnitAsPrimary: true,
        })),
        otherUnitCount: 0,
      },
      reviewReasons,
    };
  }

  // Choose primary unit: prefer explicit primary service label ("dịch vụ chung", "dv chung", "dvc", "quản lý")
  const primaryAnchor =
    numericNonAmbiguous.find((item) => item.isPrimaryServiceLabel) ||
    numericNonAmbiguous[0];
  const primaryUnit = primaryAnchor.unit;

  const sameUnitItems: ParsedFeeCandidate[] = [];
  const otherUnitItems: ParsedFeeCandidate[] = [];
  const breakdown: ServiceFeeBreakdownItem[] = [];

  for (const item of deduped) {
    if (item.ambiguous) {
      otherUnitItems.push(item);
      breakdown.push({
        label: item.label,
        amount: item.amount,
        unit: item.unit,
        display: item.display,
        rawText: item.rawText,
        ambiguous: true,
        sameUnitAsPrimary: false,
      });
      continue;
    }
    if (item.amount !== null && item.amount > 0 && item.unit === primaryUnit) {
      sameUnitItems.push(item);
      breakdown.push({
        label: item.label,
        amount: item.amount,
        unit: item.unit,
        display: item.display,
        rawText: item.rawText,
        sameUnitAsPrimary: true,
      });
    } else if (item.amount !== null && item.amount > 0) {
      otherUnitItems.push(item);
      breakdown.push({
        label: item.label,
        amount: item.amount,
        unit: item.unit,
        display: item.display,
        rawText: item.rawText,
        sameUnitAsPrimary: false,
      });
    } else {
      breakdown.push({
        label: item.label,
        amount: item.amount,
        unit: item.unit,
        display: item.display,
        rawText: item.rawText,
        sameUnitAsPrimary: false,
      });
    }
  }

  const summedAmount = sameUnitItems.reduce((sum, item) => sum + (item.amount || 0), 0);
  const primaryDisplay = `${formatVnd(summedAmount)}${primaryUnit}`;
  const flatLines = [primaryDisplay];
  for (const extra of otherUnitItems) {
    flatLines.push(extra.ambiguous ? extra.rawText : `${extra.label}: ${extra.display}`);
  }

  return {
    flat: flatLines.join("\n"),
    meta: {
      amount: summedAmount,
      unit: primaryUnit,
      display: primaryDisplay,
      source: "auto_seo",
      needsReview: ambiguousItems.length > 0 || undefined,
      rawText: sameUnitItems.map((i) => i.rawText).join(" | "),
      breakdown,
      otherUnitCount: otherUnitItems.length,
    },
    reviewReasons,
  };
}

export function extractFeesFromSeoContent(
  input: SeoFeeExtractionInput,
): SeoFeeExtractionResult {
  const highlightsText = Array.isArray(input.aiContent?.highlights)
    ? input.aiContent.highlights.join("\n")
    : typeof input.aiContent?.highlights === "string"
      ? input.aiContent.highlights
      : "";

  const sources: Array<{ text: string; priority: number }> = [
    { text: input.aiContent?.description || "", priority: 1 },
    { text: highlightsText, priority: 2 },
    { text: input.aiContent?.seoDescription || "", priority: 3 },
    { text: input.description || "", priority: 4 },
    { text: input.details || "", priority: 5 },
  ];

  const coreFound: Partial<Record<"electricity" | "water" | "wifi", ParsedFeeCandidate>> = {};
  const serviceItems: ParsedFeeCandidate[] = [];
  const sourceExcerpts = new Set<string>();

  for (const source of sources) {
    if (!source.text.trim()) continue;
    for (const clause of splitCandidateClauses(source.text)) {
      const labelled = parseLabelValueLine(clause, source.priority);
      const inline = parseInlineCandidates(clause, source.priority);

      const candidates =
        labelled && inline.length <= 1
          ? [labelled]
          : inline.length > 0
            ? inline
            : labelled
              ? [labelled]
              : [];

      if (candidates.length === 0) continue;

      for (const candidate of candidates) {
        if (candidate.category === "serviceFee") {
          // Only collect service items from the highest priority source that provides them,
          // unless they are clearly distinct new labels (handled by dedupe).
          serviceItems.push(candidate);
          sourceExcerpts.add(candidate.rawText);
        } else {
          if (!coreFound[candidate.category]) {
            coreFound[candidate.category] = candidate;
            sourceExcerpts.add(candidate.rawText);
          }
        }
      }
    }
  }

  // If service items exist in higher-priority SEO source (1..4), only fallback to details (5)
  // when no service items were found in SEO sources.
  const seoServiceItems = serviceItems.filter((item) => item.sourcePriority <= 4);
  const chosenServiceItems = seoServiceItems.length > 0 ? seoServiceItems : serviceItems;

  const breakdown: ApartmentPricingBreakdown = {};
  const reviewReasons: string[] = [];

  let electricityFee = "";
  let waterFee = "";
  let serviceFees = "";
  let internetFee = "";

  if (coreFound.electricity) {
    electricityFee = coreFound.electricity.display;
    breakdown.electricity = {
      amount: coreFound.electricity.amount,
      unit: coreFound.electricity.unit,
      display: coreFound.electricity.display,
      source: "auto_seo",
      rawText: coreFound.electricity.rawText,
      ...(coreFound.electricity.needsReview ? { needsReview: true } : {}),
    };
    if (coreFound.electricity.reviewReason) {
      reviewReasons.push(coreFound.electricity.reviewReason);
    }
  }

  if (coreFound.water) {
    waterFee = coreFound.water.display;
    breakdown.water = {
      amount: coreFound.water.amount,
      unit: coreFound.water.unit,
      display: coreFound.water.display,
      source: "auto_seo",
      rawText: coreFound.water.rawText,
      ...(coreFound.water.needsReview ? { needsReview: true } : {}),
    };
    if (coreFound.water.reviewReason) {
      reviewReasons.push(coreFound.water.reviewReason);
    }
  }

  if (chosenServiceItems.length > 0) {
    const svc = buildServiceFeeSummary(chosenServiceItems);
    serviceFees = svc.flat;
    breakdown.serviceFee = svc.meta;
    reviewReasons.push(...svc.reviewReasons);
  }

  if (coreFound.wifi) {
    internetFee = coreFound.wifi.display;
    breakdown.wifi = {
      amount: coreFound.wifi.amount,
      unit: coreFound.wifi.unit,
      display: coreFound.wifi.display,
      source: "auto_seo",
      rawText: coreFound.wifi.rawText,
      ...(coreFound.wifi.needsReview ? { needsReview: true } : {}),
    };
    if (coreFound.wifi.reviewReason) {
      reviewReasons.push(coreFound.wifi.reviewReason);
    }
  }

  if (reviewReasons.length > 0) {
    breakdown.reviewReasons = reviewReasons;
  }

  const foundCount = [electricityFee, waterFee, serviceFees, internetFee].filter(
    Boolean,
  ).length;

  return {
    fields: {
      electricityFee,
      waterFee,
      serviceFees,
      internetFee,
    },
    breakdown,
    needsReview: reviewReasons.length > 0,
    reviewReasons,
    foundCount,
    sourceExcerpts: [...sourceExcerpts].slice(0, 12),
  };
}

export function mergeExtractedFeesIntoForm(params: {
  current: {
    electricityFee: string;
    waterFee: string;
    serviceFees: string;
    internetFee: string;
  };
  currentBreakdown?: ApartmentPricingBreakdown | null;
  manualFields: ReadonlySet<FeeFieldKey>;
  extracted: SeoFeeExtractionResult;
  mode: "fill_empty" | "normalize_all";
  category?: string | null;
}): MergeFeesResult {
  const { current, currentBreakdown, manualFields, extracted, mode, category } = params;
  const applyCondoDefaults = isCondoCategory(category);

  const nextValues = { ...current };
  const nextBreakdown: ApartmentPricingBreakdown = {
    ...(currentBreakdown ? { ...currentBreakdown } : {}),
  };
  const filledFields: FeeFieldKey[] = [];
  const updatedFromSeoFields: FeeFieldKey[] = [];
  const filledCondoDefaultFields: FeeFieldKey[] = [];
  const skippedManualFields: FeeFieldKey[] = [];
  const diffs: FeeFormDiffItem[] = [];

  for (const key of FEE_FIELD_KEYS) {
    const flatKey = FEE_FIELD_TO_FLAT_KEY[key];
    const before = (current[flatKey] || "").trim();
    const extractedVal = (extracted.fields[flatKey] || "").trim();
    const isManual = manualFields.has(key);
    const prevSource = currentBreakdown?.[key]?.source;

    if (isManual) {
      if (extractedVal) {
        skippedManualFields.push(key);
      }
      diffs.push({
        key,
        label: FEE_FIELD_LABELS[key],
        before,
        after: before,
        changed: false,
        skippedManual: Boolean(extractedVal),
        origin: "manual",
      });
      continue;
    }

    const canWriteSeo =
      Boolean(extractedVal) &&
      (mode === "normalize_all" || !before || prevSource === "auto_seo");

    if (canWriteSeo) {
      const changed = before !== extractedVal;
      nextValues[flatKey] = extractedVal;
      if (key === "serviceFee") {
        if (extracted.breakdown.serviceFee) {
          nextBreakdown.serviceFee = {
            ...extracted.breakdown.serviceFee,
            source: "auto_seo",
            origin: "seo_ai",
          };
        }
      } else if (extracted.breakdown[key]) {
        nextBreakdown[key] = {
          ...extracted.breakdown[key]!,
          source: "auto_seo",
          origin: "seo_ai",
        };
      }

      if (changed) {
        filledFields.push(key);
        updatedFromSeoFields.push(key);
      }

      diffs.push({
        key,
        label: FEE_FIELD_LABELS[key],
        before,
        after: extractedVal,
        changed,
        skippedManual: false,
        origin: changed ? "seo_ai" : "unchanged",
      });
      continue;
    }

    // Riêng hạng mục Chung cư (category === "condo"): chỉ điền mặc định khi trường vẫn đang trống / SEO không đề cập
    if (applyCondoDefaults && !before && !extractedVal) {
      const defaultVal = CONDO_DEFAULT_FEES[flatKey];
      nextValues[flatKey] = defaultVal;
      if (key === "serviceFee") {
        nextBreakdown.serviceFee = {
          amount: null,
          unit: "",
          display: defaultVal,
          source: "auto_seo",
          origin: "condo_default",
          breakdown: [],
          otherUnitCount: 0,
        };
      } else {
        nextBreakdown[key] = {
          amount: null,
          unit: "",
          display: defaultVal,
          source: "auto_seo",
          origin: "condo_default",
        };
      }
      filledFields.push(key);
      filledCondoDefaultFields.push(key);
      diffs.push({
        key,
        label: FEE_FIELD_LABELS[key],
        before,
        after: defaultVal,
        changed: true,
        skippedManual: false,
        origin: "condo_default",
      });
      continue;
    }

    diffs.push({
      key,
      label: FEE_FIELD_LABELS[key],
      before,
      after: before,
      changed: false,
      skippedManual: false,
      origin: "unchanged",
    });
  }

  // Recompute pricingSource based on active non-empty fields
  let hasManual = false;
  let hasAuto = false;
  for (const key of FEE_FIELD_KEYS) {
    const flatKey = FEE_FIELD_TO_FLAT_KEY[key];
    if (!nextValues[flatKey].trim()) continue;
    const src = manualFields.has(key)
      ? "manual"
      : nextBreakdown[key]?.source || "manual";
    if (src === "auto_seo") hasAuto = true;
    else hasManual = true;
  }
  const pricingSource: PricingSource =
    hasAuto && hasManual ? "mixed" : hasAuto ? "auto_seo" : "manual";

  const hasFieldNeedsReview = Boolean(
    nextBreakdown.electricity?.needsReview ||
      nextBreakdown.water?.needsReview ||
      nextBreakdown.serviceFee?.needsReview ||
      nextBreakdown.wifi?.needsReview,
  );
  const reviewReasons = hasFieldNeedsReview ? extracted.reviewReasons : [];
  if (reviewReasons.length > 0) {
    nextBreakdown.reviewReasons = reviewReasons;
  } else {
    delete nextBreakdown.reviewReasons;
  }

  return {
    values: nextValues,
    pricingBreakdown: nextBreakdown,
    pricingSource,
    needsReview: hasFieldNeedsReview,
    filledFields,
    updatedFromSeoFields,
    filledCondoDefaultFields,
    skippedManualFields,
    diffs,
  };
}

export function normalizeApartmentFeesFromDoc(
  data: NormalizeApartmentFeesDocInput,
  options?: { mode?: "fill_empty" | "normalize_all"; overwriteAll?: boolean },
): NormalizeApartmentFeesDocResult {
  const mode: "fill_empty" | "normalize_all" =
    options?.mode ?? (options?.overwriteAll ? "normalize_all" : "fill_empty");

  const current = {
    electricityFee: typeof data.electricityFee === "string" ? data.electricityFee : "",
    waterFee: typeof data.waterFee === "string" ? data.waterFee : "",
    serviceFees: typeof data.serviceFees === "string" ? data.serviceFees : "",
    internetFee: typeof data.internetFee === "string" ? data.internetFee : "",
  };

  const extracted = extractFeesFromSeoContent({
    aiContent: data.aiContent || null,
    details: typeof data.details === "string" ? data.details : "",
    description: typeof data.description === "string" ? data.description : "",
  });

  const merged = mergeExtractedFeesIntoForm({
    current,
    currentBreakdown: data.pricingBreakdown || null,
    manualFields: new Set(),
    extracted,
    mode,
    category: data.category,
  });

  const changedDiffs = merged.diffs
    .filter((d) => d.changed)
    .map((d) => ({
      field: FEE_FIELD_TO_FLAT_KEY[d.key],
      label: d.label,
      before: d.before,
      after: d.after,
      origin: d.origin || ("seo_ai" as FeeOrigin),
    }));

  const updatedFromSeoCount = merged.updatedFromSeoFields.length;
  const filledCondoDefaultCount = merged.filledCondoDefaultFields.length;
  const primaryOrigin: NormalizeApartmentFeesDocResult["primaryOrigin"] =
    updatedFromSeoCount > 0 && filledCondoDefaultCount > 0
      ? "mixed"
      : updatedFromSeoCount > 0
        ? "seo_ai"
        : filledCondoDefaultCount > 0
          ? "condo_default"
          : "unchanged";

  return {
    extractedFound: extracted.foundCount > 0,
    needsReview: merged.needsReview,
    reviewReasons: extracted.reviewReasons,
    changed: changedDiffs.length > 0,
    updatedFromSeoCount,
    filledCondoDefaultCount,
    primaryOrigin,
    values: merged.values,
    pricingSource: merged.pricingSource,
    pricingBreakdown: merged.pricingBreakdown,
    diffs: changedDiffs,
  };
}

function parseMessyServiceFeesString(raw: string): {
  flat: string;
  meta: NonNullable<ApartmentPricingBreakdown["serviceFee"]>;
  reviewReasons: string[];
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Check if it looks like a single simple value first (no "+" and no newline)
  if (!trimmed.includes("\n") && !trimmed.includes("+")) {
    const single = extractAmountAndUnit(trimmed, "serviceFee");
    if (single) {
      return {
        flat: single.display,
        meta: {
          amount: single.amount,
          unit: single.unit,
          display: single.display,
          source: "manual",
          rawText: trimmed,
          breakdown: [
            {
              label: "Phí dịch vụ",
              amount: single.amount,
              unit: single.unit,
              display: single.display,
              rawText: trimmed,
              sameUnitAsPrimary: true,
            },
          ],
          otherUnitCount: 0,
        },
        reviewReasons: [],
      };
    }
  }

  // Try parsing inline additions ("dịch vụ 100k + gửi xe 100k") or multiline legacy format
  const expanded = trimmed.replace(/\s*\+\s*/g, "\n");
  const candidates: ParsedFeeCandidate[] = [];
  for (const clause of splitCandidateClauses(expanded)) {
    const labelled = parseLabelValueLine(clause, 1);
    const inline = parseInlineCandidates(clause, 1);
    const picked =
      labelled && inline.length <= 1
        ? [labelled]
        : inline.length > 0
          ? inline
          : labelled
            ? [labelled]
            : [];
    if (picked.length > 0) {
      candidates.push(...picked);
    } else {
      const bare = extractAmountAndUnit(clause, "serviceFee");
      if (bare) {
        candidates.push({
          category: "serviceFee",
          label: "Phí dịch vụ",
          amount: bare.amount,
          unit: bare.unit,
          display: bare.display,
          rawText: clause,
          ambiguous: false,
          isPrimaryServiceLabel: true,
          sourcePriority: 1,
        });
      }
    }
  }

  if (candidates.length === 0) return null;
  const summary = buildServiceFeeSummary(candidates);
  return {
    ...summary,
    meta: { ...summary.meta, source: "manual" },
  };
}

export function normalizeApartmentFeesForSave(input: {
  electricityFee?: string;
  waterFee?: string;
  serviceFees?: string;
  internetFee?: string;
  pricingSource?: PricingSource;
  needsReview?: boolean;
  pricingBreakdown?: ApartmentPricingBreakdown | null;
}): {
  electricityFee: string;
  waterFee: string;
  serviceFees: string;
  internetFee: string;
  pricingSource?: PricingSource;
  needsReview: boolean;
  pricingBreakdown: ApartmentPricingBreakdown | null;
} {
  const prev = input.pricingBreakdown || {};
  const nextBreakdown: ApartmentPricingBreakdown = {};
  const reviewReasons = new Set<string>(prev.reviewReasons || []);

  const normCore = (
    raw: string | undefined,
    field: "electricity" | "water" | "wifi",
  ): string => {
    const trimmed = (raw || "").trim();
    if (!trimmed) return "";
    const normalized = normalizeFeeValueString(trimmed, field);
    const prevMeta = prev[field];
    const meta: FeeFieldMeta = {
      amount: normalized.amount,
      unit: normalized.unit,
      display: normalized.display,
      source: prevMeta?.source || "manual",
      ...(prevMeta?.origin ? { origin: prevMeta.origin } : {}),
      ...(normalized.needsReview ? { needsReview: true } : {}),
      ...(prevMeta?.rawText ? { rawText: prevMeta.rawText } : {}),
    };
    if (normalized.reviewReason) {
      reviewReasons.add(normalized.reviewReason);
    }
    nextBreakdown[field] = meta;
    return normalized.display;
  };

  const electricityFee = normCore(input.electricityFee, "electricity");
  const waterFee = normCore(input.waterFee, "water");
  const internetFee = normCore(input.internetFee, "wifi");

  let serviceFees = (input.serviceFees || "").trim();
  if (serviceFees) {
    const prevSvc = prev.serviceFee;
    const isUnchangedAutoSvc =
      prevSvc?.source === "auto_seo" &&
      prevSvc.display &&
      (serviceFees === prevSvc.display || serviceFees.startsWith(prevSvc.display));

    if (isUnchangedAutoSvc && prevSvc) {
      nextBreakdown.serviceFee = prevSvc;
      if (prevSvc.needsReview) {
        (prev.reviewReasons || []).forEach((r) => reviewReasons.add(r));
      }
    } else {
      const parsedSvc = parseMessyServiceFeesString(serviceFees);
      if (parsedSvc) {
        serviceFees = parsedSvc.flat;
        nextBreakdown.serviceFee = {
          ...parsedSvc.meta,
          source: prevSvc?.source || "manual",
          ...(prevSvc?.origin ? { origin: prevSvc.origin } : {}),
        };
        parsedSvc.reviewReasons.forEach((r) => reviewReasons.add(r));
      } else {
        nextBreakdown.serviceFee = {
          amount: null,
          unit: "",
          display: serviceFees,
          source: prevSvc?.source || "manual",
          ...(prevSvc?.origin ? { origin: prevSvc.origin } : {}),
          breakdown: prevSvc?.breakdown || [],
          otherUnitCount: prevSvc?.otherUnitCount || 0,
        };
      }
    }
  } else {
    // Only clear stale serviceFee reasons while preserving core utility unit warnings
    for (const reason of [...reviewReasons]) {
      if (!/Giá (?:nước|điện)|Phí Wifi\/Internet/.test(reason)) {
        reviewReasons.delete(reason);
      }
    }
  }

  const hasAny = Boolean(
    electricityFee || waterFee || serviceFees || internetFee,
  );
  if (reviewReasons.size > 0) {
    nextBreakdown.reviewReasons = [...reviewReasons];
  }

  const needsReview = Boolean(
    input.needsReview ||
      nextBreakdown.electricity?.needsReview ||
      nextBreakdown.water?.needsReview ||
      nextBreakdown.serviceFee?.needsReview ||
      nextBreakdown.wifi?.needsReview ||
      reviewReasons.size > 0,
  );

  return {
    electricityFee,
    waterFee,
    serviceFees,
    internetFee,
    ...(input.pricingSource ? { pricingSource: input.pricingSource } : {}),
    needsReview,
    pricingBreakdown: hasAny ? nextBreakdown : null,
  };
}
