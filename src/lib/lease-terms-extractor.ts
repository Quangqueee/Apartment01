import type { RoomType } from "./types";

const EXTRACTOR_DISTRICTS = [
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
] as const;

/** Extract explicitly labelled rental costs & core specs from listing text. No AI calls. */
export const LEASE_TERM_FIELDS = [
  "electricityFee",
  "waterFee",
  "internetFee",
  "serviceFees",
  "deposit",
  "minimumLease",
] as const;

export const INCLUDED_IN_RENT = "Đã bao gồm trong giá thuê";
export const INCLUDED_IN_SERVICE = "Đã bao gồm trong phí dịch vụ";
export const DEFAULT_DEPOSIT = "1 tháng tiền nhà";
export const DEFAULT_MINIMUM_LEASE = "1 năm";
export const MISSING_LEASE_TERMS_THRESHOLD = 3;

export type LeaseTermField = (typeof LEASE_TERM_FIELDS)[number];
export type LeaseTermValues = Partial<Record<LeaseTermField, string>>;
export type LeaseTermSource = "details" | "aiDescription" | "legacyDescription";

export interface LeaseTermExtraction {
  values: LeaseTermValues;
  sources: Partial<Record<LeaseTermField, LeaseTermSource>>;
  conflicts: LeaseTermField[];
  disagreements: LeaseTermField[];
}

export interface ApartmentSpecsExtraction {
  price?: number;
  area?: number;
  roomType?: RoomType;
  commission?: string;
  district?: string;
}

interface TextSources {
  details?: string | null;
  aiDescription?: string | null;
  legacyDescription?: string | null;
}

const EMPTY_VALUE =
  /^(?:chua (?:co|cap nhat|xac dinh)|dang cap nhat|lien he|n\/?a|khong ro|tuy|-)\b/i;
const MAX_VALUE_LENGTH = 100;
const MAX_SERVICE_LENGTH = 600;

function fold(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d");
}

function cleanLine(value: string) {
  return value
    .replace(/^\s*(?:[-*•+]\s+|\d+[.)]\s+|#{1,6}\s+)+/, "")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/<[^>]*>/g, "")
    .trim();
}

export function countMissingLeaseTerms(
  record: Partial<Record<LeaseTermField, unknown>>,
): number {
  let missing = 0;
  for (const field of LEASE_TERM_FIELDS) {
    const val = record[field];
    if (typeof val !== "string" || !val.trim()) {
      missing += 1;
    }
  }
  return missing;
}

/**
 * Tự động nhận định căn hộ chưa cập nhật đủ chi phí & điều kiện thuê:
 * - Thiếu từ 3 trường trở lên trong 6 trường chi phí/điều kiện thuê, HOẶC
 * - Chưa tách cột phí mạng (`internetFee` đang trống).
 */
export function isMissingLeaseTerms(
  record: Partial<Record<LeaseTermField, unknown>>,
  threshold = MISSING_LEASE_TERMS_THRESHOLD,
): boolean {
  const internetVal = record.internetFee;
  if (typeof internetVal !== "string" || !internetVal.trim()) {
    return true;
  }
  return countMissingLeaseTerms(record) >= threshold;
}

/**
 * Tách dòng Wifi / Internet / Mạng cũ vốn bị gộp chung trong `serviceFees`
 * sang trường `internetFee` riêng biệt.
 */
export function splitLegacyWifiFromServiceFees(serviceFees?: string | null): {
  internetFee?: string;
  remainingServiceFees: string;
} {
  if (!serviceFees?.trim()) {
    return { remainingServiceFees: "" };
  }
  const lines = serviceFees
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let extractedInternet: string | undefined;
  const remaining: string[] = [];

  for (const line of lines) {
    const cleaned = cleanLine(line);
    const match = cleaned.match(
      /^(?:(?:tiền|phí|giá)\s+)?(?:wifi|wi-fi|internet|mạng|net|cáp quang)\s*(?::|：|-)?\s*(.+)$/iu,
    );
    if (match?.[1] && !extractedInternet) {
      const candidate = readableValue(match[1].trim().replace(/[.!。]+$/, "").trim());
      if (candidate && validValue(candidate, "internetFee")) {
        extractedInternet = candidate;
        continue;
      }
    }
    remaining.push(line);
  }

  return {
    internetFee: extractedInternet,
    remainingServiceFees: remaining.join("\n"),
  };
}

function isIncludedOrFreeServiceValue(value?: string | null): boolean {
  if (!value?.trim()) return true;
  const normalized = fold(value.trim());
  return (
    normalized === fold(INCLUDED_IN_RENT) ||
    /^(?:mien phi|free|da bao gom|bao gom|khong mat phi|0d)\b/.test(normalized)
  );
}

function validValue(value: string, field: LeaseTermField) {
  const text = value.replace(/[.!。]+$/, "").trim();
  const normalized = fold(text);
  if (
    text.length < 2 ||
    EMPTY_VALUE.test(normalized) ||
    /\b(?:lien he|tuy thuoc|tuy theo|neu co|chua ro|thoa thuan them)\b/.test(
      normalized,
    )
  ) {
    return false;
  }
  if (field === "deposit" || field === "minimumLease") return true;
  return /\d[\d.,]*\s*(?:k\d?|tr\b|trieu|d\b|vnd|dong)\b|\d{1,3}(?:\.\d{3})+|\b(?:mien phi|free|da bao gom|bao gom|gia dan|theo gia dan|theo gia nha nuoc|gia nha nuoc|theo dong ho|theo cong to|theo hoa don)\b/.test(
    normalized,
  );
}

function classifyLabel(label: string): LeaseTermField | null {
  const normalized = fold(label).replace(/\s+/g, " ").trim();
  if (
    /^(?:tien |phi |gia )?dien(?: sinh hoat| theo dong ho| theo so| theo cong to| gia dan)?$/.test(
      normalized,
    )
  ) {
    return "electricityFee";
  }
  if (
    /^(?:tien |phi |gia )?nuoc(?: sinh hoat| theo dong ho| theo khoi| gia dan)?$/.test(
      normalized,
    )
  ) {
    return "waterFee";
  }
  if (
    /^(?:tien |phi |gia )?(?:wifi|wi-fi|internet|mang(?: chung| wifi| internet)?|net|cap quang)$/.test(
      normalized,
    )
  ) {
    return "internetFee";
  }
  if (/^(?:tien |phi )?(?:dat coc|coc nha|coc giu nha|coc)$/.test(normalized)) {
    return "deposit";
  }
  if (
    /^(?:thoi han |ky han )?thue toi thieu$|^hop dong(?: toi thieu)?$|^hd$|^thoi han hop dong$/.test(
      normalized,
    )
  ) {
    return "minimumLease";
  }
  if (
    /^(?:phi |tien )?(?:dich vu|dv|dvc|dv chung|nuoc uong|nuoc sinh hoat|giat say|giat ui|gui xe|gui o to|gui oto|de xe|sac xe|ve sinh|rac|quan ly|thang may|phu phi)(?:\b|$)/.test(
      normalized,
    ) ||
    /^(?:phi |tien )?(?:internet|wifi|wi-fi|mang)\s*\+/.test(normalized)
  ) {
    return "serviceFees";
  }
  return null;
}

function extractLabelValue(
  line: string,
): { field: LeaseTermField; label: string; value: string } | null {
  const cleaned = cleanLine(line);
  const match = cleaned.match(/^([^:：–—]{2,80}?)\s*(?::|：|\s[–—-]\s)\s*(.+)$/);
  if (!match) return null;
  const label = match[1].trim();
  const value = match[2].trim().replace(/[.!。]+$/, "").trim();
  const field = classifyLabel(label);
  if (!field || !validValue(value, field)) return null;
  // Bỏ qua dòng tiêu đề gộp kiểu "Dịch vụ: Điện 4k5, Nước 150k, Wifi 100k..." để inlineCosts tách riêng từng khoản
  if (
    field === "serviceFees" &&
    /^(?:dich vu|dv|chi phi|phu phi)$/.test(fold(label)) &&
    /^(?:["'*•\s]+)?(?:(?:tien|phi|gia)\s+)?(?:dien|nuoc|internet|wifi|wi-fi|mang|net)\b/.test(
      fold(value),
    )
  ) {
    return null;
  }
  return { field, label, value };
}

function compactInlineValue(segment: string) {
  if (/^(?:free|miễn phí)\b/iu.test(segment)) return "Miễn phí";
  if (/^(?:đã\s+)?bao\s+gồm\b/iu.test(segment)) return INCLUDED_IN_RENT;
  const stateRate = segment.match(
    /^(?:theo\s+)?(?:giá dân|giá nhà nước|đồng hồ|công tơ|hóa đơn(?:\s+nhà nước)?)\b/iu,
  );
  if (stateRate) return stateRate[0].trim();

  const money = segment.match(
    /^\d+(?:\.\d{3})*(?:[.,]\d+)?\s*(?:k\d?|tr(?:iệu)?|đ|vnđ|vnd)?(?:\s*\/\s*(?:\d+\s*)?(?:người|ng|phòng|p|số|khối|m3|m³|xe|tháng|kwh)(?:\s*\/\s*(?:\d+\s*)?(?:người|ng|phòng|p|số|khối|m3|m³|xe|tháng|kwh))?)?/iu,
  );
  return money?.[0]?.trim() || "";
}

function inlineCosts(line: string) {
  const cleaned = cleanLine(line);
  const foldedLine = fold(cleaned);
  if (
    /\b(?:lien he|tuy thuoc|tuy theo|neu co|chua ro|thoa thuan them)\b/.test(
      foldedLine,
    )
  ) {
    return [];
  }
  const markers = [
    ...cleaned.matchAll(
      /(?:(?<!xe )(?<!máy )điện|nước uống\s*\+\s*sinh hoạt|nước|internet|wi-?fi|mạng(?:\s*wifi)?|net|cáp quang|dịch vụ chung|dv chung(?:\s*\([^)]{0,160}\))?|dvc|phí\s*dv|dịch vụ|(?<!\p{L})dv(?=\s*[:\d])|giặt sấy|gửi (?:xe|ô tô|oto)|sạc xe(?: máy điện)?|vệ sinh|thu gom rác|thang máy)\s*:?[ \t]*(?=\d|free\b|miễn phí|giá dân|theo giá|giá nhà nước|đồng hồ|công tơ|đã bao gồm|bao gồm)/giu,
    ),
  ];
  const items: Array<{ field: LeaseTermField; label: string; value: string }> =
    [];
  for (let index = 0; index < markers.length; index++) {
    const marker = markers[index];
    const label = marker[0].replace(/[:\s]+$/, "").trim();
    const segment = cleaned
      .slice(
        (marker.index || 0) + marker[0].length,
        markers[index + 1]?.index ?? cleaned.length,
      )
      .trim()
      .replace(/[,;.!。•|+\s]+$/, "")
      .trim();
    const field = classifyLabel(label);
    const value = compactInlineValue(segment);
    if (field && validValue(value, field)) {
      items.push({ field, label, value });
    }
  }

  // Các cụm viết tắt không có số: "free wifi", "bao nước", "miễn phí dịch vụ", "bao điện"
  if (
    /\b(?:free|miễn phí|bao)\s+(?:wi-?fi|internet|mạng|net)\b/iu.test(
      cleaned,
    ) &&
    !items.some((item) => item.field === "internetFee")
  ) {
    items.push({
      field: "internetFee",
      label: "Wifi",
      value: /\bbao\b/iu.test(cleaned) ? INCLUDED_IN_RENT : "Miễn phí",
    });
  }
  if (
    /\b(?:free|miễn phí|bao)\s+nước\b/iu.test(cleaned) &&
    !items.some((item) => item.field === "waterFee")
  ) {
    items.push({
      field: "waterFee",
      label: "Nước",
      value: /\bbao\b/iu.test(cleaned) ? INCLUDED_IN_RENT : "Miễn phí",
    });
  }
  if (
    /\b(?:free|miễn phí|bao)\s+(?:dịch vụ|dv|dvc)\b/iu.test(cleaned) &&
    !items.some((item) => item.field === "serviceFees")
  ) {
    items.push({
      field: "serviceFees",
      label: "Phí dịch vụ",
      value: /\bbao\b/iu.test(cleaned) ? INCLUDED_IN_RENT : "Miễn phí",
    });
  }
  if (
    /\b(?:free|miễn phí|bao)\s+điện\b/iu.test(cleaned) &&
    !items.some((item) => item.field === "electricityFee")
  ) {
    items.push({
      field: "electricityFee",
      label: "Điện",
      value: /\bbao\b/iu.test(cleaned) ? INCLUDED_IN_RENT : "Miễn phí",
    });
  }

  return items;
}

function extractInlineTerms(
  line: string,
): Array<{ field: LeaseTermField; value: string }> {
  const cleaned = cleanLine(line);
  const results: Array<{ field: LeaseTermField; value: string }> = [];

  const leaseMatch = cleaned.match(
    /(?:hợp đồng|hđ|hd|thuê tối thiểu|thời hạn)\s*(?:tối thiểu\s*)?:?\s*(\d+\s*(?:tháng|năm)(?:\s*[-–/]\s*\d+\s*(?:tháng|năm))?)/iu,
  );
  if (leaseMatch?.[1]) {
    results.push({ field: "minimumLease", value: leaseMatch[1].trim() });
  }

  const depositMatch = cleaned.match(
    /(?:đặt\s+)?cọc\s*:?\s*(\d+\s*tháng(?:\s*tiền nhà)?|\d+(?:[.,]\d+)?\s*(?:tr(?:iệu)?|k))/iu,
  );
  if (depositMatch?.[1]) {
    results.push({ field: "deposit", value: depositMatch[1].trim() });
  } else {
    const compactDeposit = cleaned.match(
      /\bcọc\s+(\d+)\s+(?:đóng|thanh toán)\s+\d+/iu,
    );
    if (compactDeposit?.[1]) {
      results.push({
        field: "deposit",
        value: `${compactDeposit[1]} tháng tiền nhà`,
      });
    }
  }

  return results;
}

function linesFrom(text: string) {
  return text.split(/\r?\n/).flatMap((line) =>
    line.split(
      /;\s*(?=(?:tiền|phí|giá|điện|nước|cọc|thuê|hợp đồng|hđ|thời hạn|internet|wi-?fi|mạng|net|dịch vụ|dv|dvc|giặt|gửi|sạc)\b)/iu,
    ),
  );
}

function normalizedAmount(value: string) {
  return fold(value)
    .replace(/\s+/g, " ")
    .replace(
      /(\d+)\s*k(\d)\b/g,
      (_, whole: string, decimal: string) =>
        String((Number(whole) + Number(decimal) / 10) * 1000),
    )
    .replace(/(\d+(?:[.,]\d+)?)\s*k\b/g, (_, amount: string) => {
      const number = Number(amount.replace(",", "."));
      return Number.isFinite(number) ? String(number * 1000) : amount;
    })
    .replace(/\d{1,3}(?:\.\d{3})+/g, (amount) => amount.replaceAll(".", ""))
    .replace(/\s*(?:vnd|dong|d)\b/g, "")
    .replace(/\/p\b/g, "/phong")
    .trim();
}

function readableValue(value: string) {
  return value
    .replace(
      /(?<![\w])([0-9]+(?:[.,][0-9]+)?)\s*k([0-9])?(?![\w])/gi,
      (_, amount: string, fraction?: string) => {
        const number =
          Number(amount.replace(",", ".")) +
          (fraction ? Number(fraction) / 10 : 0);
        return Number.isFinite(number)
          ? `${(number * 1000).toLocaleString("vi-VN")}đ`
          : amount;
      },
    )
    .replace(
      /(?<![\w])([0-9]+(?:[.,][0-9]+)?)\s*tr(?:iệu)?\b/giu,
      (_, amount: string) => {
        const number = Number(amount.replace(",", "."));
        return Number.isFinite(number)
          ? `${(number * 1000000).toLocaleString("vi-VN")}đ`
          : amount;
      },
    )
    .replace(/\b(\d{1,3}(?:\.\d{3})+)(?=\s*\/)/g, "$1đ")
    .replace(/\/ng(?!\p{L})/giu, "/người")
    .replace(/\/p(?!\p{L})/giu, "/phòng")
    .replace(/\/m3(?!\p{L})/giu, "/m³");
}

export function extractLeaseTerms(input: TextSources): LeaseTermExtraction {
  const sources: Array<[LeaseTermSource, string | null | undefined]> = [
    ["details", input.details],
    ["aiDescription", input.aiDescription],
    ["legacyDescription", input.legacyDescription],
  ];
  const values: LeaseTermValues = {};
  const selectedSources: LeaseTermExtraction["sources"] = {};
  const conflicts = new Set<LeaseTermField>();
  const disagreements = new Set<LeaseTermField>();

  for (const [source, text] of sources) {
    if (!text?.trim()) continue;
    const found: Partial<Record<LeaseTermField, string[]>> = {};
    for (const line of linesFrom(text)) {
      const labelled = extractLabelValue(line);
      const inline = inlineCosts(line);
      const parsed =
        labelled && inline.length <= 1
          ? [labelled]
          : inline.length
            ? inline
            : labelled
              ? [labelled]
              : [];
      for (const item of parsed) {
        const value = readableValue(item.value);
        const display =
          item.field === "serviceFees" ? `${item.label}: ${value}` : value;
        const items = found[item.field] || (found[item.field] = []);
        if (
          !items.some(
            (existing) =>
              normalizedAmount(existing) === normalizedAmount(display),
          )
        ) {
          items.push(display);
        }
      }

      for (const term of extractInlineTerms(line)) {
        if (parsed.some((item) => item.field === term.field)) continue;
        const value = readableValue(term.value);
        const items = found[term.field] || (found[term.field] = []);
        if (
          !items.some(
            (existing) =>
              normalizedAmount(existing) === normalizedAmount(value),
          )
        ) {
          items.push(value);
        }
      }
    }

    for (const field of LEASE_TERM_FIELDS) {
      const items = found[field];
      if (!items?.length) continue;
      if (field !== "serviceFees" && items.length > 1) {
        if (values[field]) disagreements.add(field);
        else conflicts.add(field);
        continue;
      }
      const candidate = field === "serviceFees" ? items.join("\n") : items[0];
      if (
        candidate.length >
        (field === "serviceFees" ? MAX_SERVICE_LENGTH : MAX_VALUE_LENGTH)
      ) {
        continue;
      }
      if (!values[field]) {
        values[field] = candidate;
        selectedSources[field] = source;
      } else if (
        field !== "serviceFees" &&
        normalizedAmount(values[field]) !== normalizedAmount(candidate)
      ) {
        disagreements.add(field);
      }
    }
  }

  for (const field of conflicts) {
    delete values[field];
    delete selectedSources[field];
  }
  return {
    values,
    sources: selectedSources,
    conflicts: [...conflicts],
    disagreements: [...disagreements],
  };
}

/**
 * Giữ nguyên giá trị đã nhập tay, tự điền các ô còn trống theo thứ tự:
 * 1) Giá trị trích xuất được từ mô tả (tách riêng Wifi sang `internetFee`).
 * 2) Nếu `applyDefaults = true`:
 *    - Nước không ghi -> "Đã bao gồm trong giá thuê"
 *    - Dịch vụ không ghi -> "Đã bao gồm trong giá thuê"
 *    - Wifi không ghi:
 *        + Có phí dịch vụ (không phải miễn phí / bao gồm trong giá thuê) -> "Đã bao gồm trong phí dịch vụ"
 *        + Không ghi dịch vụ (hoặc dịch vụ đã bao gồm trong giá thuê) -> "Đã bao gồm trong giá thuê"
 *    - Tiền cọc -> "1 tháng tiền nhà"
 *    - Thời hạn tối thiểu -> "1 năm"
 */
export function fillMissingLeaseTerms<
  T extends Record<LeaseTermField, string | undefined>,
>(
  current: T,
  extraction: LeaseTermExtraction,
  options?: { applyDefaults?: boolean; splitLegacyWifi?: boolean },
): { values: T; filled: LeaseTermField[] } {
  const values = { ...current };
  const filledSet = new Set<LeaseTermField>();

  // Nếu dữ liệu cũ có dòng "Wifi: ..." nằm trong `serviceFees` mà `internetFee` trống -> tách sang `internetFee`
  if (
    options?.splitLegacyWifi &&
    !values.internetFee?.trim() &&
    values.serviceFees?.trim()
  ) {
    const split = splitLegacyWifiFromServiceFees(values.serviceFees);
    if (split.internetFee) {
      values.internetFee = split.internetFee as T["internetFee"];
      filledSet.add("internetFee");
      if (split.remainingServiceFees !== values.serviceFees) {
        values.serviceFees = split.remainingServiceFees as T["serviceFees"];
        filledSet.add("serviceFees");
      }
    }
  }

  // Bước 1: điền mọi giá trị đọc được trực tiếp từ tin gốc / mô tả
  for (const field of LEASE_TERM_FIELDS) {
    if (values[field]?.trim()) continue;
    if (extraction.values[field]) {
      values[field] = extraction.values[field] as T[typeof field];
      filledSet.add(field);
    }
  }

  // Bước 2: suy luận mặc định thông minh cho các trường còn trống
  if (options?.applyDefaults) {
    if (!values.waterFee?.trim()) {
      values.waterFee = INCLUDED_IN_RENT as T["waterFee"];
      filledSet.add("waterFee");
    }

    if (!values.serviceFees?.trim()) {
      values.serviceFees = INCLUDED_IN_RENT as T["serviceFees"];
      filledSet.add("serviceFees");
    }

    if (!values.internetFee?.trim()) {
      const hasPaidServiceFee = !isIncludedOrFreeServiceValue(
        values.serviceFees,
      );
      values.internetFee = (
        hasPaidServiceFee ? INCLUDED_IN_SERVICE : INCLUDED_IN_RENT
      ) as T["internetFee"];
      filledSet.add("internetFee");
    }

    if (!values.deposit?.trim()) {
      values.deposit = DEFAULT_DEPOSIT as T["deposit"];
      filledSet.add("deposit");
    }

    if (!values.minimumLease?.trim()) {
      values.minimumLease = DEFAULT_MINIMUM_LEASE as T["minimumLease"];
      filledSet.add("minimumLease");
    }
  }

  return { values, filled: [...filledSet] };
}

/** Enrich only when every existing line remains verbatim in the new result. */
export function canEnrichServiceFees(current: string, suggested: string) {
  const currentLines = current
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const suggestedLines = suggested
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return (
    currentLines.length > 0 &&
    suggestedLines.length > currentLines.length &&
    currentLines.every((line) => suggestedLines.includes(line))
  );
}

/**
 * Trích xuất nhanh các thông số cốt lõi từ tin gốc:
 * - Hoa hồng CTV (VD: HH 50%/12th, Hoa hồng 100%, Back 70%)
 * - Giá thuê (triệu/tháng: 8tr, 8.5tr, 12tr5, 8.000.000, Giá phòng:\n- 8tr)
 * - Diện tích (35m2, 45 m², DT: 60m)
 * - Loại phòng (Studio, 1N1K/1PN, 2N1K/2PN, 3N1K/3PN, 4N1K/4PN, Duplex, Penthouse)
 * - Quận nội thành Hà Nội
 */
export function extractApartmentSpecs(
  text: string,
  extraLocationText = "",
): ApartmentSpecsExtraction {
  const result: ApartmentSpecsExtraction = {};
  if (!text?.trim()) return result;

  const folded = fold(text);

  // 1. Loại phòng
  const explicitRoom = folded.match(
    /\b(studio|1n1k|2n1k|3n1k|4n1k|duplex|penthouse)\b/,
  );
  if (explicitRoom?.[1]) {
    result.roomType = explicitRoom[1] as RoomType;
  } else {
    const bedroomMatch = folded.match(
      /\b([1-4])\s*(?:pn|phong ngu|ngu|n1k|n)\b/,
    );
    if (bedroomMatch?.[1]) {
      result.roomType = `${bedroomMatch[1]}n1k` as RoomType;
    }
  }

  // 2. Diện tích (m²)
  const labelledArea = folded.match(
    /(?:dien tich|dt|thiet ke)\s*:?\s*~?\s*(\d{2,3})\s*(?:m2|m²|m\b)/,
  );
  if (labelledArea?.[1]) {
    const parsed = Number(labelledArea[1]);
    if (parsed >= 10 && parsed <= 999) result.area = parsed;
  } else {
    const genericArea = text.match(/\b(\d{2,3})\s*(?:m2|m²)\b/i);
    if (genericArea?.[1]) {
      const parsed = Number(genericArea[1]);
      if (parsed >= 10 && parsed <= 999) result.area = parsed;
    }
  }

  // 3. Giá thuê (triệu VNĐ/tháng)
  const parseTrAmount = (
    whole: string,
    decimal?: string,
  ): number | undefined => {
    const normalized = decimal
      ? Number(`${whole}.${decimal}`)
      : Number(whole.replace(",", "."));
    if (Number.isFinite(normalized) && normalized >= 1 && normalized <= 500) {
      return Number(normalized.toFixed(2));
    }
    return undefined;
  };

  const priceLabelBlock = text.match(
    /(?:giá(?:\s*(?:phòng|thuê|cho thuê))?)\s*:?\s*(?:\r?\n\s*[-•*]?\s*)?(?:(\d+(?:[.,]\d+)?)\s*tr(?:iệu)?(?:\s*(\d))?|(\d{1,3}(?:[.,]\d{3}){2})\s*(?:vnđ|vnd|đ)?)/iu,
  );
  if (priceLabelBlock) {
    if (priceLabelBlock[1]) {
      const p = parseTrAmount(priceLabelBlock[1], priceLabelBlock[2]);
      if (p) result.price = p;
    } else if (priceLabelBlock[3]) {
      const rawVnd = Number(priceLabelBlock[3].replace(/[.,]/g, ""));
      if (Number.isFinite(rawVnd) && rawVnd >= 1_000_000) {
        result.price = Number((rawVnd / 1_000_000).toFixed(2));
      }
    }
  }

  if (result.price === undefined) {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = cleanLine(rawLine);
      if (/\b(?:cọc|coc|điện|dien|nước|nuoc|dịch vụ|wifi|xe)\b/iu.test(line)) {
        continue;
      }
      const lineTr = line.match(
        /^(\d+(?:[.,]\d+)?)\s*tr(?:iệu)?(?:\s*(\d))?(?:\s*\/\s*tháng)?$/iu,
      );
      if (lineTr?.[1]) {
        const p = parseTrAmount(lineTr[1], lineTr[2]);
        if (p) {
          result.price = p;
          break;
        }
      }
      const inlineTr = line.match(
        /\b(\d+(?:[.,]\d+)?)\s*tr(?:iệu)?(?:\s*(\d))?\s*\/\s*th(?:áng|g)?\b/iu,
      );
      if (inlineTr?.[1]) {
        const p = parseTrAmount(inlineTr[1], inlineTr[2]);
        if (p) {
          result.price = p;
          break;
        }
      }
    }
  }

  // 4. Hoa hồng CTV
  for (const rawLine of text.split(/\r?\n/)) {
    const line = cleanLine(rawLine);
    const commMatch = line.match(
      /^(?:hoa hồng(?:\s*ctv)?|hh|back|chiết khấu|ck|phí\s*(?:mg|môi giới))\s*:?\s*(.+)$/iu,
    );
    if (commMatch?.[1]) {
      const cleanedVal = commMatch[1]
        .trim()
        .replace(/[.!。]+$/, "")
        .trim();
      if (cleanedVal.length >= 2 && cleanedVal.length <= 80) {
        result.commission = cleanedVal;
        break;
      }
    }
    const inlineComm = line.match(
      /\b(?:hoa hồng|hh|back)\s*:?\s*(\d{1,3}%(?:\s*\/\s*\d+\s*(?:tháng|th|t|năm))?(?:\s*[-–,]\s*\d{1,3}%(?:\s*\/\s*\d+\s*(?:tháng|th|t|năm))?)?)/iu,
    );
    if (inlineComm?.[1]) {
      result.commission = inlineComm[1].trim();
      break;
    }
  }

  // 5. Quận Hà Nội
  const combinedLocation = fold(`${extraLocationText} ${text}`);
  const matchedDistrict = EXTRACTOR_DISTRICTS.find((d) =>
    combinedLocation.includes(fold(d)),
  );
  if (matchedDistrict) {
    result.district = matchedDistrict;
  }

  return result;
}
