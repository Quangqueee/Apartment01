import { maskPublicAddressInMultilineText } from "./apartment-pii";
import {
  maskPublicAddressInText,
  sanitizeDisplayAddressFromExact,
  stripSensitiveSeoText,
} from "./seo-content-cleaner";

export const EN_APARTMENT_MIN_TITLE_CHARS = 15;
export const EN_APARTMENT_MIN_DESC_CHARS = 120;
export const EN_APARTMENT_MIN_DESC_WORDS = 20;
export const EN_APARTMENT_MIN_META_DESC_CHARS = 50;
export const EN_DISTRICT_MIN_TOTAL = 5;
export const EN_DISTRICT_MIN_READY = 3;

export interface EnApartmentQualityInput {
  submissionStatus?: string | null;
  status?: string | null;
  district?: string | null;
  address?: string | null;
  aiContent?: {
    en?: {
      seoTitle?: string | null;
      description?: string | null;
      seoDescription?: string | null;
    } | null;
  } | null;
}

const DEEP_SEARCH_FILTER_KEYS = [
  "query",
  "q",
  "district",
  "category",
  "price",
  "roomType",
  "available",
  "tags",
  "sort",
  "view",
  "cursor",
  "before",
] as const;

const LOCATION_FILLER_TOKENS = new Set([
  "ha",
  "noi",
  "hanoi",
  "viet",
  "nam",
  "vietnam",
  "quan",
  "district",
  "phuong",
  "ward",
  "duong",
  "pho",
  "street",
  "st",
  "road",
  "rd",
  "avenue",
  "ave",
  "lane",
  "alley",
  "ngo",
  "ngach",
  "hem",
  "kiet",
  "so",
  "nha",
  "in",
  "at",
  "on",
  "near",
  "by",
]);

const DESCRIPTIVE_HOUSING_RE =
  /\b(?:apartment|studio|condo|condominium|penthouse|duplex|villa|house|home|flat|room|loft|suite|residence|residences|bedroom|bedrooms|[1-4]br|serviced|furnished|balcony|lake|view|rent|rental|cozy|modern|bright|spacious|luxury|quiet|sunny|new)\b/i;

function normalizeFoldedForCompare(text?: string | null): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function removePhraseTokens(source: string, phrase: string): string {
  if (!source || !phrase) return source;
  const re = new RegExp(`(?:^|\\s)${escapeRegExp(phrase)}(?=\\s|$)`, "g");
  return source.replace(re, " ").replace(/\s+/g, " ").trim();
}

function isPureAddressTitle(
  rawTitle: string,
  cleanedTitle: string,
  district?: string,
  address?: string,
): boolean {
  const normCleaned = normalizeFoldedForCompare(cleanedTitle);
  if (!normCleaned) return true;

  const sanitizedAptAddress = sanitizeDisplayAddressFromExact(address);
  const normAptAddress = normalizeFoldedForCompare(sanitizedAptAddress);
  const normDistrict = normalizeFoldedForCompare(district);

  if (normAptAddress && normCleaned === normAptAddress) {
    return true;
  }

  let remainder = normCleaned;
  if (normAptAddress) {
    remainder = removePhraseTokens(remainder, normAptAddress);
    if (normDistrict) {
      const streetOnly = removePhraseTokens(normAptAddress, normDistrict);
      if (streetOnly) {
        remainder = removePhraseTokens(remainder, streetOnly);
      }
    }
  }
  if (normDistrict) {
    remainder = removePhraseTokens(remainder, normDistrict);
  }

  const remainingWords = remainder
    .split(" ")
    .filter((w) => w.length > 0 && !LOCATION_FILLER_TOKENS.has(w));
  const remainingText = remainingWords.join(" ");

  if (
    normAptAddress &&
    (remainingWords.length < 2 || remainingText.length < 10)
  ) {
    return true;
  }

  const sanitizedRawTitle = sanitizeDisplayAddressFromExact(rawTitle);
  if (
    sanitizedRawTitle &&
    sanitizedRawTitle !== rawTitle.trim() &&
    !DESCRIPTIVE_HOUSING_RE.test(normCleaned) &&
    (remainingWords.length < 2 || remainingText.length < 10)
  ) {
    return true;
  }

  return false;
}

export function isEnApartmentIndexable(
  apt?: EnApartmentQualityInput | null,
): boolean {
  if (!apt || typeof apt !== "object") return false;
  if (apt.submissionStatus !== "published") return false;
  if (String(apt.status ?? "available") === "hidden") return false;

  const en = apt.aiContent?.en;
  if (!en || typeof en !== "object") return false;

  const district = typeof apt.district === "string" ? apt.district : undefined;
  const address = typeof apt.address === "string" ? apt.address : undefined;
  const rawTitle = typeof en.seoTitle === "string" ? en.seoTitle : "";

  const cleanedTitle = stripSensitiveSeoText(
    maskPublicAddressInText(rawTitle, district, address),
  )
    .replace(/\s+/g, " ")
    .trim();
  if (
    cleanedTitle.length < EN_APARTMENT_MIN_TITLE_CHARS ||
    !/[A-Za-z]{3,}/.test(cleanedTitle) ||
    isPureAddressTitle(rawTitle, cleanedTitle, district, address)
  ) {
    return false;
  }

  const cleanedDescription = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(en.description ?? "", district, address),
  );
  const plainDescription = cleanedDescription
    .replace(/^#{1,4}\s+/gm, "")
    .replace(/^[-*•✓]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();

  if (plainDescription.length < EN_APARTMENT_MIN_DESC_CHARS) {
    return false;
  }

  const descWordCount = plainDescription
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w)).length;
  if (descWordCount < EN_APARTMENT_MIN_DESC_WORDS) {
    return false;
  }

  const cleanedMetaDesc = stripSensitiveSeoText(
    maskPublicAddressInText(en.seoDescription ?? "", district, address),
  )
    .replace(/\s+/g, " ")
    .trim();
  if (cleanedMetaDesc.length < EN_APARTMENT_MIN_META_DESC_CHARS) {
    return false;
  }

  return true;
}

export function isEnDistrictIndexable({
  totalCount,
  enIndexableCount,
}: {
  totalCount: number;
  enIndexableCount: number;
}): boolean {
  return (
    Number(totalCount) >= EN_DISTRICT_MIN_TOTAL &&
    Number(enIndexableCount) >= EN_DISTRICT_MIN_READY
  );
}

function getParamValues(
  searchParams:
    | URLSearchParams
    | Record<string, string | string[] | undefined>,
  key: string,
): string[] {
  if (searchParams instanceof URLSearchParams) {
    return searchParams
      .getAll(key)
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
  }
  const raw = searchParams[key];
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed ? [trimmed] : [];
  }
  if (Array.isArray(raw)) {
    return raw
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
  }
  return [];
}

export function hasDeepSearchFilterParams(
  searchParams?:
    | URLSearchParams
    | Record<string, string | string[] | undefined>
    | null,
): boolean {
  if (!searchParams) return false;

  for (const key of DEEP_SEARCH_FILTER_KEYS) {
    if (getParamValues(searchParams, key).length > 0) {
      return true;
    }
  }

  const pageValues = getParamValues(searchParams, "page");
  if (pageValues.length > 0) {
    const pageNum = Number(pageValues[0]);
    if (Number.isFinite(pageNum) && pageNum > 1) {
      return true;
    }
  }

  return false;
}
