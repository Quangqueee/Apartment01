import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { format as formatInTimeZone, toDate } from "date-fns-tz";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatPrice(price: number) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  })
    .format(price * 1000000)
    .replace(" ₫", "  VND/tháng");
}

export function timestampSeconds(timestamp: {
  seconds?: number;
  _seconds?: number;
  nanoseconds?: number;
} | null | undefined): number | null {
  if (!timestamp) return null;
  const seconds = timestamp.seconds ?? timestamp._seconds;
  return typeof seconds === "number" ? seconds : null;
}

export function formatDate(timestamp: { seconds: number; nanoseconds: number }): string {
  const seconds = timestampSeconds(timestamp);
  if (seconds === null) {
    return "";
  }
  const date = new Date(seconds * 1000);

  // Return an ISO 8601 format string (e.g., "2023-11-15"). This is timezone-agnostic and consistent.
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function removeVietnameseTones(str: string) {
  if (!str) return "";
  str = str.toLowerCase();
  str = str.replace(/à|á|ạ|ả|ã|â|ầ|ấ|ậ|ẩ|ẫ|ă|ằ|ắ|ặ|ẳ|ẵ/g, "a");
  str = str.replace(/è|é|ẹ|ẻ|ẽ|ê|ề|ế|ệ|ể|ễ/g, "e");
  str = str.replace(/ì|í|ị|ỉ|ĩ/g, "i");
  str = str.replace(/ò|ó|ọ|ỏ|õ|ô|ồ|ố|ộ|ổ|ỗ|ơ|ờ|ớ|ợ|ở|ỡ/g, "o");
  str = str.replace(/ù|ú|ụ|ủ|ũ|ư|ừ|ứ|ự|ử|ữ/g, "u");
  str = str.replace(/ỳ|ý|ỵ|ỷ|ỹ/g, "y");
  str = str.replace(/đ/g, "d");
  str = str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  str = str.replace(/\u02C6|\u0306|\u031B/g, "");
  return str;
}

export function formatRelativeTime(timestamp: { seconds: number } | any) {
  const seconds = timestampSeconds(timestamp);
  if (seconds === null || seconds === 0) return "N/A";

  const now = new Date();
  const updateDate = new Date(seconds * 1000);
  const diffInMs = now.getTime() - updateDate.getTime();
  const diffInHours = Math.floor(diffInMs / (1000 * 60 * 60));
  const diffInDays = Math.floor(diffInHours / 24);

  if (diffInHours < 1) {
    return "Vừa xong";
  } else if (diffInHours < 24) {
    return `${diffInHours} giờ trước`;
  } else if (diffInDays < 7) {
    return `${diffInDays} ngày trước`;
  } else {
    // Trả về định dạng DD/MM/YYYY
    return updateDate.toLocaleDateString('vi-VN');
  }
}

const SEARCH_KEYWORD_MAX_GRAM = 5;

const SEARCH_STOP_WORDS = new Set([
  "can",
  "ho",
  "cho",
  "thue",
  "tai",
  "o",
  "ha",
  "noi",
  "quan",
  "phuong",
  "duong",
  "pho",
  "ngo",
  "ngach",
  "nha",
  "phong",
]);

const ROOM_TYPE_SEARCH_SYNONYMS: Record<string, string> = {
  studio: "studio",
  "1n1k": "1n1k 1pn 1 phong ngu 1 ngu",
  "2n1k": "2n1k 2pn 2 phong ngu 2 ngu",
  "3n1k": "3n1k 3pn 3 phong ngu 3 ngu",
  "4n1k": "4n1k 4pn 4 phong ngu 4 ngu",
  duplex: "duplex thong tang",
  penthouse: "penthouse",
  other: "khac",
};

const CATEGORY_SEARCH_SYNONYMS: Record<string, string> = {
  serviced_apartment: "chdv can ho dich vu apartment",
  condo: "chung cu can ho chung cu condo",
  whole_house: "nha nguyen can nha rieng mat pho",
  office: "van phong san van phong mat bang office",
};

const TAG_SEARCH_SYNONYMS: Record<string, string> = {
  pet_friendly: "pet thu cung cho meo",
  lake_view: "view ho tam nhin ho",
};

export function tokenizeSearchKeywords(text: string): string[] {
  if (!text) return [];

  const normalized = removeVietnameseTones(text)
    .replace(/[\/,\-_?.:;()[\]{}#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return normalized.split(" ").filter(Boolean);
}

function withWordInitialDStroke(phrase: string): string {
  return phrase.replace(/\bd/g, "đ");
}

export function searchKeywordIndexValues(phrase: string): string[] {
  const folded = phrase.replace(/đ/g, "d");
  return [...new Set([folded, withWordInitialDStroke(folded)])];
}

export function generateSearchKeywords(text: string): string[] {
  const words = tokenizeSearchKeywords(text);
  const keywords = new Set<string>();

  words.forEach((word) => keywords.add(word));

  for (let i = 0; i < words.length; i++) {
    let combined = "";
    for (let j = i; j < Math.min(i + SEARCH_KEYWORD_MAX_GRAM, words.length); j++) {
      combined = combined ? `${combined} ${words[j]}` : words[j];
      keywords.add(combined);
    }
  }

  for (const keyword of [...keywords]) {
    const dotted = withWordInitialDStroke(keyword);
    if (dotted !== keyword) keywords.add(dotted);
  }

  return Array.from(keywords);
}

export type ApartmentTextSearchPlan = {
  rawQuery: string;
  normalizedPhrase: string;
  tokens: string[];
  meaningfulTokens: string[];
  firestoreValue: string;
  firestoreValues: string[];
};

/**
 * Lập kế hoạch tìm kiếm thông minh:
 * - Bỏ dấu, chuẩn hóa ký tự đặc biệt.
 * - Chọn token mỏ neo (anchor) đặc trưng nhất để truy vấn Firestore không bị hụt
 *   khi người dùng gõ từ khóa không liền kề (VD: "studio tây hồ", "pet ba đình", "2pn kim mã").
 */
export function planApartmentTextSearch(query: string): ApartmentTextSearchPlan | null {
  const tokens: string[] = [];
  const seen = new Set<string>();

  for (const token of tokenizeSearchKeywords(query)) {
    if (seen.has(token)) continue;
    seen.add(token);
    tokens.push(token);
  }

  if (tokens.length === 0) return null;

  const meaningfulTokens = tokens.filter((t) => !SEARCH_STOP_WORDS.has(t));
  const activeTokens = meaningfulTokens.length > 0 ? meaningfulTokens : tokens;

  // Ưu tiên token dài nhất / đặc trưng nhất (vd tên đường, mã căn, tên quận) để làm mỏ neo Firestore
  const anchorToken = [...activeTokens].sort((a, b) => b.length - a.length)[0];
  const normalizedPhrase = tokens.join(" ");

  return {
    rawQuery: query.trim(),
    normalizedPhrase,
    tokens,
    meaningfulTokens: activeTokens,
    firestoreValue: anchorToken,
    firestoreValues: searchKeywordIndexValues(anchorToken),
  };
}

type SearchableApartment = {
  id?: string | null;
  publicNumber?: number | null;
  title?: string | null;
  address?: string | null;
  district?: string | null;
  sourceCode?: string | null;
  roomType?: string | null;
  category?: string | null;
  tags?: string[] | null;
  details?: string | null;
  landlordPhoneNumber?: string | null;
  aiContent?: {
    seoTitle?: string | null;
    description?: string | null;
    highlights?: string[] | null;
  } | null;
  searchKeywords?: string[] | null;
};

function expandTokenAliases(token: string): string[] {
  if (/^[1-4]pn$/.test(token)) {
    const n = token[0];
    return [token, `${n}n1k`, `${n}n`];
  }
  if (/^[1-4]n1k$/.test(token)) {
    const n = token[0];
    return [token, `${n}pn`];
  }
  if (token === "chdv") return ["chdv", "serviced_apartment"];
  if (token === "pet") return ["pet", "pet_friendly", "thu"];
  return [token];
}

function tokenMatchesBucket(
  token: string,
  exactSet: Set<string>,
  tokenList: string[],
  allowPrefix: boolean,
): "exact" | "prefix" | null {
  const variants = expandTokenAliases(token);
  for (const variant of variants) {
    if (exactSet.has(variant)) return "exact";
  }
  if (allowPrefix && token.length >= 2) {
    for (const variant of variants) {
      if (tokenList.some((word) => word.startsWith(variant))) {
        return "prefix";
      }
    }
  }
  return null;
}

/**
 * Chấm điểm mức độ khớp của căn hộ với truy vấn (0 = không khớp, >0 = càng cao càng liên quan).
 * Hỗ trợ tìm tiếng Việt không dấu, tìm theo prefix, mã HR-..., mã nguồn, hạng mục, dạng phòng,
 * tiện ích (pet/view hồ) và nội dung mô tả.
 */
export function scoreApartmentSearchMatch(
  apt: SearchableApartment,
  tokens: string[],
  extraFields: Array<string | null | undefined> = [],
  normalizedPhrase?: string,
): number {
  if (tokens.length === 0) return 1;

  const publicPadded =
    typeof apt.publicNumber === "number" && Number.isSafeInteger(apt.publicNumber) && apt.publicNumber > 0
      ? String(apt.publicNumber).padStart(6, "0")
      : "";
  const publicPlain =
    typeof apt.publicNumber === "number" && Number.isSafeInteger(apt.publicNumber) && apt.publicNumber > 0
      ? String(apt.publicNumber)
      : "";

  const primaryText = normalizeSearchText(
    [
      apt.title,
      apt.address,
      apt.district,
      apt.sourceCode,
      apt.landlordPhoneNumber,
      apt.id ? `HR-${apt.id}` : "",
      publicPadded ? `HR-${publicPadded} HR${publicPadded} ${publicPadded} ${publicPlain}` : "",
      ...extraFields,
    ]
      .filter(Boolean)
      .join(" "),
  );

  const metaText = normalizeSearchText(
    [
      apt.roomType ? ROOM_TYPE_SEARCH_SYNONYMS[apt.roomType] || apt.roomType : "",
      apt.category
        ? CATEGORY_SEARCH_SYNONYMS[apt.category] || apt.category
        : CATEGORY_SEARCH_SYNONYMS.serviced_apartment,
      ...(apt.tags || []).map((t) => TAG_SEARCH_SYNONYMS[t] || t),
      apt.aiContent?.seoTitle,
    ]
      .filter(Boolean)
      .join(" "),
  );

  const secondaryText = normalizeSearchText(
    [
      apt.details,
      apt.aiContent?.description,
      ...(apt.aiContent?.highlights || []),
    ]
      .filter(Boolean)
      .join(" "),
  );

  const indexedTokens = (apt.searchKeywords ?? [])
    .map((keyword) => keyword.replace(/đ/g, "d"))
    .filter(Boolean);
  const indexedSet = new Set(indexedTokens);

  const primaryList = primaryText ? primaryText.split(" ") : [];
  const primarySet = new Set(primaryList);

  const metaList = metaText ? metaText.split(" ") : [];
  const metaSet = new Set(metaList);

  const secondaryList = secondaryText ? secondaryText.split(" ") : [];
  const secondarySet = new Set(secondaryList);

  let score = 0;

  const phrase = normalizedPhrase || tokens.join(" ");
  if (phrase.length >= 2) {
    const normalizedCode = normalizeSearchText(apt.sourceCode || "");
    if (
      (normalizedCode && normalizedCode === phrase) ||
      (publicPadded && (phrase === `hr ${publicPadded}` || phrase === `hr${publicPadded}` || phrase === publicPadded))
    ) {
      score += 120;
    } else if (primaryText.includes(phrase)) {
      score += 65;
    } else if (metaText.includes(phrase)) {
      score += 30;
    }
  }

  const normalizedCode = normalizeSearchText(apt.sourceCode || "");
  const normalizedPhone = normalizeSearchText(apt.landlordPhoneNumber || "");

  for (const token of tokens) {
    const primaryHit = tokenMatchesBucket(token, primarySet, primaryList, true);
    if (primaryHit) {
      score += primaryHit === "exact" ? 18 : 10;
      continue;
    }

    if (
      token.length >= 3 &&
      ((normalizedCode && normalizedCode.includes(token)) ||
        (normalizedPhone && normalizedPhone.includes(token)))
    ) {
      score += 14;
      continue;
    }

    const indexedHit = tokenMatchesBucket(token, indexedSet, indexedTokens, false);
    if (indexedHit) {
      score += 16;
      continue;
    }

    const metaHit = tokenMatchesBucket(token, metaSet, metaList, true);
    if (metaHit) {
      score += metaHit === "exact" ? 12 : 7;
      continue;
    }

    const secondaryHit = tokenMatchesBucket(token, secondarySet, secondaryList, false);
    if (secondaryHit) {
      score += 5;
      continue;
    }

    return 0;
  }

  return score;
}

export function matchesAllSearchTokens(
  apt: SearchableApartment,
  tokens: string[],
  extraFields: Array<string | null | undefined> = [],
): boolean {
  return scoreApartmentSearchMatch(apt, tokens, extraFields) > 0;
}

export function normalizeSearchText(text: string): string {
  return removeVietnameseTones(text || "")
    .replace(/[\/,\-_?.:;()[\]{}#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchesApartmentSearch(
  apt: SearchableApartment,
  searchQuery: string,
  extraFields: Array<string | null | undefined> = [],
): boolean {
  const plan = planApartmentTextSearch(searchQuery);
  if (!plan) return true;
  return scoreApartmentSearchMatch(apt, plan.meaningfulTokens, extraFields, plan.normalizedPhrase) > 0;
}
