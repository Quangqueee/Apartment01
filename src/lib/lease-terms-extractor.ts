/** Extract explicitly labelled rental costs from listing text. No AI calls or inferred amounts. */
export const LEASE_TERM_FIELDS = [
  "electricityFee",
  "waterFee",
  "serviceFees",
  "deposit",
  "minimumLease",
] as const;

export type LeaseTermField = (typeof LEASE_TERM_FIELDS)[number];
export type LeaseTermValues = Partial<Record<LeaseTermField, string>>;
export type LeaseTermSource = "details" | "aiDescription" | "legacyDescription";

export interface LeaseTermExtraction {
  values: LeaseTermValues;
  sources: Partial<Record<LeaseTermField, LeaseTermSource>>;
  conflicts: LeaseTermField[];
  disagreements: LeaseTermField[];
}

interface TextSources {
  details?: string | null;
  aiDescription?: string | null;
  legacyDescription?: string | null;
}

const EMPTY_VALUE = /^(?:chua (?:co|cap nhat|xac dinh)|dang cap nhat|lien he|n\/?a|khong ro|tuy|-)\b/i;
const MAX_VALUE_LENGTH = 100;
const MAX_SERVICE_LENGTH = 600;

function fold(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/đ/g, "d");
}

function cleanLine(value: string) {
  return value
    .replace(/^\s*(?:[-*•+]\s+|\d+[.)]\s+|#{1,6}\s+)+/, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/<[^>]*>/g, "")
    .trim();
}

function validValue(value: string, field: LeaseTermField) {
  const text = value.replace(/[.!。]+$/, "").trim();
  const normalized = fold(text);
  if (text.length < 2 || EMPTY_VALUE.test(normalized) || /\b(?:lien he|tuy thuoc|tuy theo|neu co|chua ro|thoa thuan them)\b/.test(normalized)) return false;
  if (field === "deposit" || field === "minimumLease") return true;
  return /\d[\d.,]*\s*(?:k\d?|tr\b|trieu|d\b|vnd|dong)\b|\d{1,3}(?:\.\d{3})+|\b(?:mien phi|free|da bao gom|bao gom|theo gia nha nuoc|theo dong ho)\b/.test(normalized);
}

function classifyLabel(label: string): LeaseTermField | null {
  const normalized = fold(label).replace(/\s+/g, " ").trim();
  if (/^(?:tien |phi |gia )?dien(?: sinh hoat| theo dong ho| theo so)?$/.test(normalized)) return "electricityFee";
  if (/^(?:tien |phi |gia )?nuoc(?: sinh hoat| theo dong ho| theo khoi)?$/.test(normalized)) return "waterFee";
  if (/^(?:tien |phi )?(?:dat coc|coc nha|coc giu nha|coc)$/.test(normalized)) return "deposit";
  if (/^(?:thoi han |ky han )?thue toi thieu$|^hop dong(?: toi thieu)?$|^thoi han hop dong$/.test(normalized)) return "minimumLease";
  if (/^(?:phi |tien )?(?:dich vu|dvc|dv chung|nuoc uong|nuoc sinh hoat|internet|wifi|mang|giat say|giat ui|gui xe|gui o to|gui oto|de xe|sac xe|ve sinh|rac|quan ly|thang may|phu phi)(?:\b|$)/.test(normalized)) return "serviceFees";
  return null;
}

function extractLabelValue(line: string): { field: LeaseTermField; label: string; value: string } | null {
  const cleaned = cleanLine(line);
  const match = cleaned.match(/^([^:：–—]{2,80}?)\s*(?::|：|\s[–—-]\s)\s*(.+)$/);
  if (!match) return null;
  const label = match[1].trim();
  const value = match[2].trim().replace(/[.!。]+$/, "").trim();
  const field = classifyLabel(label);
  if (!field || !validValue(value, field)) return null;
  if (field === "serviceFees" && fold(label) === "dich vu" && /^(?:["'*•\s]+)?(?:(?:tien|phi|gia)\s+)?(?:dien|nuoc|internet|wifi|mang)\b/.test(fold(value))) return null;
  return { field, label, value };
}

function compactInlineValue(segment: string) {
  if (/^(?:free|miễn phí)\b/iu.test(segment)) return "Miễn phí";
  const money = segment.match(/^\d+(?:\.\d{3})*(?:[.,]\d+)?\s*(?:k\d?|tr(?:iệu)?|đ|vnđ|vnd)?(?:\s*\/\s*(?:\d+\s*)?(?:người|ng|phòng|p|số|khối|m3|m³|xe|tháng|kwh)(?:\s*\/\s*(?:người|ng|phòng|p|số|khối|m3|m³|xe|tháng|kwh))?)?/iu);
  return money?.[0]?.trim() || "";
}

function inlineCosts(line: string) {
  const cleaned = cleanLine(line);
  const markers = [...cleaned.matchAll(/(?:(?<!xe )(?<!máy )điện|nước uống\s*\+\s*sinh hoạt|nước|internet|wifi|mạng|dịch vụ chung|dv chung(?:\s*\([^)]{0,160}\))?|dvc|giặt sấy|gửi (?:xe|ô tô|oto)|sạc xe(?: máy điện)?|vệ sinh|thu gom rác)\s*:?[ \t]*(?=\d|free\b|miễn phí)/giu)];
  const items: Array<{ field: LeaseTermField; label: string; value: string }> = [];
  for (let index = 0; index < markers.length; index++) {
    const marker = markers[index];
    const label = marker[0].replace(/[:\s]+$/, "").trim();
    const segment = cleaned.slice((marker.index || 0) + marker[0].length, markers[index + 1]?.index ?? cleaned.length)
      .trim().replace(/[.!。•|+\s]+$/, "").trim();
    const field = classifyLabel(label);
    const value = compactInlineValue(segment);
    if (field && validValue(value, field)) items.push({ field, label, value });
  }
  if (/\bfree\s+dv\b|\bmiễn phí\s+(?:dịch vụ|dv)\b/iu.test(cleaned) && !items.some((item) => item.field === "serviceFees")) {
    items.push({ field: "serviceFees", label: "Phí dịch vụ", value: "Miễn phí" });
  }
  return items;
}

function linesFrom(text: string) {
  return text.split(/\r?\n/).flatMap((line) => line.split(/;\s*(?=(?:tiền|phí|giá|điện|nước|cọc|thuê|hợp đồng|thời hạn|internet|wifi|mạng|dịch vụ|dvc|giặt|gửi|sạc)\b)/iu));
}

function normalizedAmount(value: string) {
  return fold(value).replace(/\s+/g, " ").replace(/(\d+)\s*k(\d)\b/g, (_, whole: string, decimal: string) => String((Number(whole) + Number(decimal) / 10) * 1000))
    .replace(/(\d+(?:[.,]\d+)?)\s*k\b/g, (_, amount: string) => {
    const number = Number(amount.replace(",", "."));
    return Number.isFinite(number) ? String(number * 1000) : amount;
  }).replace(/\d{1,3}(?:\.\d{3})+/g, (amount) => amount.replaceAll(".", ""))
    .replace(/\s*(?:vnd|dong|d)\b/g, "").replace(/\/p\b/g, "/phong").trim();
}

function readableValue(value: string) {
  return value
    .replace(/(?<![\w])([0-9]+(?:[.,][0-9]+)?)\s*k([0-9])?(?![\w])/gi, (_, amount: string, fraction?: string) => {
      const number = Number(amount.replace(",", ".")) + (fraction ? Number(fraction) / 10 : 0);
      return Number.isFinite(number) ? `${(number * 1000).toLocaleString("vi-VN")}đ` : amount;
    })
    .replace(/(?<![\w])([0-9]+(?:[.,][0-9]+)?)\s*tr(?:iệu)?\b/giu, (_, amount: string) => {
      const number = Number(amount.replace(",", "."));
      return Number.isFinite(number) ? `${(number * 1000000).toLocaleString("vi-VN")}đ` : amount;
    })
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
      const parsed = labelled && inline.length <= 1 ? [labelled] : inline.length ? inline : labelled ? [labelled] : [];
      for (const item of parsed) {
        const value = readableValue(item.value);
        const display = item.field === "serviceFees" ? `${item.label}: ${value}` : value;
        const items = found[item.field] || (found[item.field] = []);
        if (!items.some((existing) => normalizedAmount(existing) === normalizedAmount(display))) items.push(display);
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
      if (candidate.length > (field === "serviceFees" ? MAX_SERVICE_LENGTH : MAX_VALUE_LENGTH)) continue;
      if (!values[field]) {
        values[field] = candidate;
        selectedSources[field] = source;
      } else if (field !== "serviceFees" && normalizedAmount(values[field]) !== normalizedAmount(candidate)) {
        disagreements.add(field);
      }
    }
  }

  for (const field of conflicts) {
    delete values[field];
    delete selectedSources[field];
  }
  return { values, sources: selectedSources, conflicts: [...conflicts], disagreements: [...disagreements] };
}

/** Keep manually entered values, and fill only empty fields without conflicting evidence. */
export function fillMissingLeaseTerms<T extends Record<LeaseTermField, string | undefined>>(
  current: T,
  extraction: LeaseTermExtraction,
): { values: T; filled: LeaseTermField[] } {
  const values = { ...current };
  const filled: LeaseTermField[] = [];
  for (const field of LEASE_TERM_FIELDS) {
    if (values[field]?.trim() || !extraction.values[field]) continue;
    values[field] = extraction.values[field] as T[typeof field];
    filled.push(field);
  }
  return { values, filled };
}

/** Enrich only when every existing line remains verbatim in the new result. */
export function canEnrichServiceFees(current: string, suggested: string) {
  const currentLines = current.split("\n").map((line) => line.trim()).filter(Boolean);
  const suggestedLines = suggested.split("\n").map((line) => line.trim()).filter(Boolean);
  return currentLines.length > 0 && suggestedLines.length > currentLines.length
    && currentLines.every((line) => suggestedLines.includes(line));
}
