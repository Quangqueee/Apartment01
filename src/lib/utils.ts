import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Chuẩn hóa tiêu đề / địa chỉ hiển thị trên thẻ căn hộ sang VIẾT HOA TOÀN BỘ
 * chỉ ở lớp giao diện (hỗ trợ chuẩn đầy đủ dấu tiếng Việt, không thay đổi dữ liệu gốc trong DB).
 */
export function formatCardTitleUppercase(
  value: string | null | undefined,
): string {
  if (!value) return "";
  return value.trim().normalize("NFC").toLocaleUpperCase("vi-VN");
}

export function formatPrice(price: number) {
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
  })
    .format(price * 1000000)
    .replace(" ₫", "  VND/tháng");
}

export function formatVndRound(priceInMillion: number): string {
  if (
    typeof priceInMillion !== "number" ||
    !Number.isFinite(priceInMillion) ||
    priceInMillion <= 0
  ) {
    return "Liên hệ";
  }
  return `${Math.round(priceInMillion * 1_000_000).toLocaleString("vi-VN")}đ`;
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

export function formatRelativeTime(
  timestamp: { seconds?: number; _seconds?: number; nanoseconds?: number } | null | undefined,
  locale: "vi" | "en" = "vi",
) {
  const seconds = timestampSeconds(timestamp);
  if (seconds === null || seconds === 0) return "N/A";

  const now = new Date();
  const updateDate = new Date(seconds * 1000);
  const diffInMs = now.getTime() - updateDate.getTime();
  const diffInHours = Math.floor(diffInMs / (1000 * 60 * 60));
  const diffInDays = Math.floor(diffInHours / 24);

  if (diffInHours < 1) {
    return locale === "en" ? "Just now" : "Vừa xong";
  } else if (diffInHours < 24) {
    return locale === "en" ? `${diffInHours}h ago` : `${diffInHours} giờ trước`;
  } else if (diffInDays < 7) {
    return locale === "en" ? `${diffInDays}d ago` : `${diffInDays} ngày trước`;
  } else {
    // Trả về định dạng DD/MM/YYYY
    return updateDate.toLocaleDateString(locale === "en" ? "en-GB" : "vi-VN");
  }
}

const SEARCH_KEYWORD_MAX_GRAM = 5;

const HANOI_DISTRICT_PHRASES = [
  "nam tu liem",
  "bac tu liem",
  "hai ba trung",
  "hoan kiem",
  "thanh xuan",
  "ba dinh",
  "tay ho",
  "cau giay",
  "dong da",
  "hoang mai",
  "long bien",
  "ha dong",
] as const;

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
  whole_house: "nha nguyen can nha rieng",
  office: "van phong san van phong mat bang office",
};

const TAG_SEARCH_SYNONYMS: Record<string, string> = {
  pet_friendly: "pet thu cung cho meo",
  lake_view: "view ho tam nhin ho",
};

const ROOM_INTENT_PHRASES: Array<{ phrase: string; value: string }> = [
  { phrase: "1 phong ngu", value: "1n1k" },
  { phrase: "2 phong ngu", value: "2n1k" },
  { phrase: "3 phong ngu", value: "3n1k" },
  { phrase: "4 phong ngu", value: "4n1k" },
  { phrase: "1 ngu", value: "1n1k" },
  { phrase: "2 ngu", value: "2n1k" },
  { phrase: "3 ngu", value: "3n1k" },
  { phrase: "4 ngu", value: "4n1k" },
  { phrase: "thong tang", value: "duplex" },
  { phrase: "penthouse", value: "penthouse" },
  { phrase: "studio", value: "studio" },
  { phrase: "duplex", value: "duplex" },
  { phrase: "1n1k", value: "1n1k" },
  { phrase: "2n1k", value: "2n1k" },
  { phrase: "3n1k", value: "3n1k" },
  { phrase: "4n1k", value: "4n1k" },
  { phrase: "1pn", value: "1n1k" },
  { phrase: "2pn", value: "2n1k" },
  { phrase: "3pn", value: "3n1k" },
  { phrase: "4pn", value: "4n1k" },
];

const CATEGORY_INTENT_PHRASES: Array<{ phrase: string; value: string }> = [
  { phrase: "can ho dich vu", value: "serviced_apartment" },
  { phrase: "can ho chung cu", value: "condo" },
  { phrase: "nha nguyen can", value: "whole_house" },
  { phrase: "san van phong", value: "office" },
  { phrase: "chung cu", value: "condo" },
  { phrase: "nha rieng", value: "whole_house" },
  { phrase: "van phong", value: "office" },
  { phrase: "chdv", value: "serviced_apartment" },
  { phrase: "condo", value: "condo" },
  { phrase: "office", value: "office" },
];

const TAG_INTENT_PHRASES: Array<{ phrase: string; value: string }> = [
  { phrase: "pet friendly", value: "pet_friendly" },
  { phrase: "tam nhin ho", value: "lake_view" },
  { phrase: "thu cung", value: "pet_friendly" },
  { phrase: "cho meo", value: "pet_friendly" },
  { phrase: "view ho", value: "lake_view" },
  { phrase: "pet", value: "pet_friendly" },
];

function hasVietnameseDiacritics(str: string): boolean {
  return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(
    str,
  );
}

/** Chuẩn hóa kiểu gõ dấu cũ/mới (hoà/hòa, thuỵ/thụy) để so sánh dấu tiếng Việt chính xác. */
function normalizeTonePlacement(word: string): string {
  return word
    .toLowerCase()
    .normalize("NFC")
    .replace(/oà/g, "òa")
    .replace(/oá/g, "óa")
    .replace(/oả/g, "ỏa")
    .replace(/oã/g, "õa")
    .replace(/oạ/g, "ọa")
    .replace(/oè/g, "òe")
    .replace(/oé/g, "óe")
    .replace(/oẻ/g, "ỏe")
    .replace(/oẽ/g, "õe")
    .replace(/oẹ/g, "ọe")
    .replace(/uỳ/g, "ùy")
    .replace(/uý/g, "úy")
    .replace(/uỷ/g, "ủy")
    .replace(/uỹ/g, "ũy")
    .replace(/uỵ/g, "ụy");
}

/**
 * Tách chuẩn ký tự phân cách địa chỉ BĐS (/, \, ngõ/ngách nhiều lớp như "12/34/5 Đào Tấn")
 * và tách chữ dính số ("12/34Đào Tấn" -> "12 34 Đào Tấn", "ngõ12" -> "ngõ 12")
 * mà KHÔNG phá mã nguồn / dạng phòng ("2n1k", "1pn", "45a", "40m2", "ct2a", "dd0124").
 */
function splitAddressSeparators(text: string): string {
  return text
    .replace(/[\/\\⁄∕|,\-_?.:;()[\]{}#]+/g, " ")
    .replace(
      /(^|\s)(ngõ|ngo|ngách|ngach|hẻm|hem|kiệt|kiet|số|so|sn)(\d)/gi,
      "$1$2 $3",
    )
    .replace(
      /(\d)(?=[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]|[a-z]{3,})/gi,
      "$1 ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeRawWords(text: string): string[] {
  if (!text) return [];
  return splitAddressSeparators(text.toLowerCase().normalize("NFC"))
    .split(" ")
    .filter(Boolean);
}

/**
 * Loại bỏ cụm từ thừa câu tìm kiếm theo cách AN TOÀN với địa danh tiếng Việt:
 * KHÔNG bao giờ xóa các từ đơn sau khi bỏ dấu như "hồ/hộ", "cấn/căn", "dương/đường",
 * "ngô/ngõ", "quán/quận", "phương/phường", "hà", "nhà", "chợ/cho", "ô/ở".
 */
function stripSearchFillerPhrases(rawQuery: string): string {
  let cleaned = rawQuery.trim().normalize("NFC");
  if (!cleaned) return "";

  const tryReplace = (pattern: RegExp) => {
    const candidate = cleaned.replace(pattern, " ").replace(/\s+/g, " ").trim();
    if (candidate.length > 0) cleaned = candidate;
  };

  // Cụm câu tìm kiếm dài (cả có dấu lẫn không dấu)
  tryReplace(
    /(?:^|\s)(?:tìm\s+)?(?:căn\s+hộ|phòng)\s+cho\s+thuê(?:\s+(?:tại|ở|khu\s+vực))?(?=\s|$)/gi,
  );
  tryReplace(
    /(?:^|\s)cho\s+thuê(?:\s+(?:căn\s+hộ|phòng))?(?:\s+(?:tại|ở|khu\s+vực))?(?=\s|$)/gi,
  );
  tryReplace(
    /(?:^|\s)(?:tim\s+)?(?:can\s+ho|phong)\s+cho\s+thue(?:\s+(?:tai|o|khu\s+vuc))?(?=\s|$)/gi,
  );
  tryReplace(
    /(?:^|\s)cho\s+thue(?:\s+(?:can\s+ho|phong))?(?:\s+(?:tai|o|khu\s+vuc))?(?=\s|$)/gi,
  );
  tryReplace(/(?:^|\s)(?:tại|ở)\s+hà\s+nội(?=\s|$)/gi);
  tryReplace(/(?:^|\s)(?:tai|o)\s+ha\s+noi(?=\s|$)/gi);
  tryReplace(/(?:^|\s)hà\s+nội(?=\s|$)/gi);
  tryReplace(/(?:^|\s)ha\s+noi(?=\s|$)/gi);

  // Cụm "căn hộ / phòng" mở đầu nhưng giữ nguyên "căn hộ dịch vụ", "căn hộ chung cư", "phòng ngủ"
  tryReplace(
    /(?:^|\s)(?:tìm\s+|tim\s+)?(?:căn\s+hộ|can\s+ho)(?!\s+(?:dịch\s+vụ|dich\s+vu|chung\s+cư|chung\s+cu)\b)(?=\s)/gi,
  );
  tryReplace(
    /(?:^|\s)(?:tìm\s+|tim\s+)?(?:phòng|phong)(?!\s+(?:ngủ|ngu)\b)(?=\s)/gi,
  );

  // Giới từ / tiền tố hành chính CÓ DẤU chính xác (không ảnh hưởng Dương, Ngô, Quán, Phương, Ô...)
  tryReplace(/(?:^|\s)(?:tại|ở|khu\s+vực|quận|phường|đường|ngách|hẻm|kiệt)(?=\s)/gi);
  // "ngõ" có dấu hoặc tiền tố số nhà/ngõ/ngách/hẻm/kiệt đứng ngay trước số (không ảnh hưởng "Ngô Quyền")
  tryReplace(/(?:^|\s)ngõ(?=\s)/gi);
  tryReplace(
    /(?:^|\s)(?:số\s+nhà|so\s+nha|số|so|sn|ngo|ngach|hem|kiet)(?=\s+\d)/gi,
  );
  // "quan" không dấu chỉ bỏ khi đứng ngay trước tên quận Hà Nội (không ảnh hưởng "Quán Thánh")
  tryReplace(
    new RegExp(`(?:^|\\s)quan(?=\\s+(?:${HANOI_DISTRICT_PHRASES.join("|")})(?:\\s|$))`, "gi"),
  );
  // "phố" có dấu chỉ bỏ khi sau nó còn >= 2 từ (giữ nguyên "Phố Huế", gọn "Phố Bà Triệu" -> "Bà Triệu")
  tryReplace(/(?:^|\s)phố(?=\s+\S+\s+\S+)/gi);

  return cleaned;
}

export function tokenizeSearchKeywords(text: string): string[] {
  if (!text) return [];

  const normalized = splitAddressSeparators(removeVietnameseTones(text));
  if (!normalized) return [];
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

type ExtractedSearchIntents = {
  districts: string[];
  roomTypes: string[];
  categories: string[];
  tags: string[];
  numericOrCodeTokens: string[];
  freeTextTokens: string[];
  freeTextRawWords: string[];
};

function extractSearchIntents(
  orderedTokens: string[],
  orderedRawWords: string[],
): ExtractedSearchIntents {
  const consumed = new Array<boolean>(orderedTokens.length).fill(false);
  const districts: string[] = [];
  const roomTypes: string[] = [];
  const categories: string[] = [];
  const tags: string[] = [];

  const consumePhraseList = (
    list: ReadonlyArray<{ phrase: string; value: string }>,
    target: string[],
  ) => {
    for (const entry of list) {
      const parts = entry.phrase.split(" ");
      for (let i = 0; i <= orderedTokens.length - parts.length; i++) {
        let ok = true;
        for (let j = 0; j < parts.length; j++) {
          if (consumed[i + j] || orderedTokens[i + j] !== parts[j]) {
            ok = false;
            break;
          }
        }
        if (ok) {
          for (let j = 0; j < parts.length; j++) consumed[i + j] = true;
          if (!target.includes(entry.value)) target.push(entry.value);
        }
      }
    }
  };

  consumePhraseList(
    HANOI_DISTRICT_PHRASES.map((d) => ({ phrase: d, value: d })),
    districts,
  );
  consumePhraseList(CATEGORY_INTENT_PHRASES, categories);
  consumePhraseList(ROOM_INTENT_PHRASES, roomTypes);
  consumePhraseList(TAG_INTENT_PHRASES, tags);

  const numericOrCodeTokens: string[] = [];
  const freeTextTokens: string[] = [];
  const freeTextRawWords: string[] = [];

  for (let i = 0; i < orderedTokens.length; i++) {
    if (consumed[i]) continue;
    const tok = orderedTokens[i];
    const raw = orderedRawWords[i] ?? tok;
    if (/\d/.test(tok)) {
      numericOrCodeTokens.push(tok);
    } else if (tok === "hr" && i + 1 < orderedTokens.length && /\d/.test(orderedTokens[i + 1])) {
      numericOrCodeTokens.push(`hr${orderedTokens[i + 1]}`);
      consumed[i + 1] = true;
    } else {
      freeTextTokens.push(tok);
      freeTextRawWords.push(raw);
    }
  }

  return {
    districts,
    roomTypes,
    categories,
    tags,
    numericOrCodeTokens,
    freeTextTokens,
    freeTextRawWords,
  };
}

export type ApartmentTextSearchPlan = {
  rawQuery: string;
  cleanedRawQuery: string;
  normalizedPhrase: string;
  tokens: string[];
  meaningfulTokens: string[];
  firestoreValue: string;
  firestoreValues: string[];
};

/**
 * Lập kế hoạch tìm kiếm thông minh:
 * - Giữ nguyên cấu trúc địa danh tiếng Việt (không xóa nhầm Hồ/Cấn/Dương/Ngô/Quán/Phương/Hà...).
 * - Neo Firestore theo cụm địa danh 2-4 từ (VD: "ba trieu", "dao tan", "ho tung mau") để
 *   trả đúng căn và giảm 10x-100x lượt đọc Firestore thay vì quét từ đơn chung chung.
 */
export function planApartmentTextSearch(query: string): ApartmentTextSearchPlan | null {
  const rawTrimmed = query.trim();
  if (!rawTrimmed) return null;

  const cleanedRawQuery = stripSearchFillerPhrases(rawTrimmed);
  const orderedTokens = tokenizeSearchKeywords(cleanedRawQuery);
  const orderedRawWords = tokenizeRawWords(cleanedRawQuery);

  if (orderedTokens.length === 0) return null;

  const intents = extractSearchIntents(orderedTokens, orderedRawWords);

  // Chọn mỏ neo Firestore ưu tiên cụm địa danh liền kề (đã được index dạng n-gram trong searchKeywords)
  let anchor = "";
  if (intents.freeTextTokens.length >= 2 && intents.freeTextTokens.length <= 4) {
    anchor = intents.freeTextTokens.join(" ");
  } else if (intents.freeTextTokens.length > 4) {
    anchor = intents.freeTextTokens.slice(0, 3).join(" ");
  } else if (intents.freeTextTokens.length === 1) {
    anchor = intents.freeTextTokens[0];
  } else if (intents.districts.length > 0) {
    anchor = intents.districts[0];
  } else if (intents.numericOrCodeTokens.length > 0) {
    anchor = [...intents.numericOrCodeTokens].sort((a, b) => b.length - a.length)[0];
  } else {
    anchor = [...orderedTokens].sort((a, b) => b.length - a.length)[0];
  }

  const normalizedPhrase = orderedTokens.join(" ");

  return {
    rawQuery: rawTrimmed,
    cleanedRawQuery,
    normalizedPhrase,
    tokens: orderedTokens,
    meaningfulTokens: orderedTokens,
    firestoreValue: anchor,
    firestoreValues: searchKeywordIndexValues(anchor),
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

type PhraseMatchQuality =
  | "none"
  | "exact_diacritic"
  | "match"
  | "diacritic_mismatch";

function containsWordAlignedPhrase(
  haystackNorm: string,
  phraseNorm: string,
  allowLastPrefix: boolean,
): boolean {
  if (!haystackNorm || !phraseNorm) return false;
  if (` ${haystackNorm} `.includes(` ${phraseNorm} `)) return true;
  if (allowLastPrefix && phraseNorm.length >= 3) {
    return ` ${haystackNorm} `.includes(` ${phraseNorm}`);
  }
  return false;
}

/**
 * Kiểm tra khớp cụm từ liền kề trong CÙNG 1 trường và phân biệt xung đột dấu tiếng Việt
 * (VD: gõ "Bà Triệu" sẽ không khớp nhầm "ba triệu" trong mô tả giá thuê).
 */
function matchPhraseInField(
  rawField: string | null | undefined,
  phraseNorm: string,
  phraseRawWords: string[],
  allowLastPrefix = true,
): PhraseMatchQuality {
  if (!rawField || !phraseNorm) return "none";
  const fieldNorm = normalizeSearchText(rawField);
  if (!containsWordAlignedPhrase(fieldNorm, phraseNorm, allowLastPrefix)) {
    return "none";
  }

  const queryRawJoined = phraseRawWords.join(" ");
  if (!hasVietnameseDiacritics(queryRawJoined)) {
    return "match";
  }

  const fieldRawWords = tokenizeRawWords(rawField);
  const fieldNormWords = fieldRawWords.map((w) => removeVietnameseTones(w));
  const targetNormWords = phraseNorm.split(" ");
  const targetLen = targetNormWords.length;

  let sawMatch = false;
  let sawUnaccentedMatch = false;

  for (let i = 0; i <= fieldNormWords.length - targetLen; i++) {
    let normOk = true;
    for (let j = 0; j < targetLen; j++) {
      const isLast = j === targetLen - 1;
      const fw = fieldNormWords[i + j];
      const tw = targetNormWords[j];
      if (isLast && allowLastPrefix) {
        if (!fw.startsWith(tw)) {
          normOk = false;
          break;
        }
      } else if (fw !== tw) {
        normOk = false;
        break;
      }
    }
    if (!normOk) continue;

    sawMatch = true;
    const windowRaw = fieldRawWords.slice(i, i + targetLen);
    const windowJoined = windowRaw.join(" ");
    if (!hasVietnameseDiacritics(windowJoined)) {
      sawUnaccentedMatch = true;
      continue;
    }

    let exactTone = true;
    for (let j = 0; j < targetLen; j++) {
      const isLast = j === targetLen - 1;
      const fwTone = normalizeTonePlacement(windowRaw[j]);
      const twTone = normalizeTonePlacement(phraseRawWords[j] || targetNormWords[j]);
      if (isLast && allowLastPrefix) {
        if (!fwTone.startsWith(twTone)) {
          exactTone = false;
          break;
        }
      } else if (fwTone !== twTone) {
        exactTone = false;
        break;
      }
    }
    if (exactTone) return "exact_diacritic";
  }

  if (sawUnaccentedMatch) return "match";
  return sawMatch ? "diacritic_mismatch" : "none";
}

function tokenMatchesSingleField(
  token: string,
  fieldNorm: string,
  allowPrefix: boolean,
): "exact" | "house_letter" | "prefix" | null {
  if (!fieldNorm) return null;
  const words = fieldNorm.split(" ");
  if (words.includes(token)) return "exact";
  if (/^\d{1,4}$/.test(token)) {
    const houseRe = new RegExp(`^${token}[a-z]$`);
    if (words.some((w) => houseRe.test(w))) return "house_letter";
  }
  if (allowPrefix && token.length >= 2) {
    if (words.some((w) => w.startsWith(token))) return "prefix";
  }
  return null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Chấm điểm mức độ khớp của căn hộ với truy vấn (0 = không khớp, >0 = càng cao càng liên quan).
 * - Tách riêng ý định có cấu trúc (quận, dạng phòng, hạng mục, tiện ích) và cụm địa chỉ/từ khóa tự do.
 * - Với địa danh/cụm nhiều từ (VD: "Bà Triệu", "Đội Cấn", "Hồ Tùng Mậu"), yêu cầu khớp cụm liền kề
 *   trong cùng một trường — chấm dứt tình trạng ghép chéo từ khác trường (VD "Ba" Đình + "triệu" trong giá).
 */
export function scoreApartmentSearchMatch(
  apt: SearchableApartment,
  tokens: string[],
  extraFields: Array<string | null | undefined> = [],
  normalizedPhrase?: string,
  rawQuery?: string,
): number {
  if (tokens.length === 0) return 1;

  const publicPadded =
    typeof apt.publicNumber === "number" &&
    Number.isSafeInteger(apt.publicNumber) &&
    apt.publicNumber > 0
      ? String(apt.publicNumber).padStart(6, "0")
      : "";
  const publicPlain =
    typeof apt.publicNumber === "number" &&
    Number.isSafeInteger(apt.publicNumber) &&
    apt.publicNumber > 0
      ? String(apt.publicNumber)
      : "";

  const effectiveRaw = rawQuery ? stripSearchFillerPhrases(rawQuery) : "";
  const orderedTokens = effectiveRaw
    ? tokenizeSearchKeywords(effectiveRaw)
    : normalizedPhrase
      ? tokenizeSearchKeywords(normalizedPhrase)
      : tokens;
  const orderedRawWords = effectiveRaw
    ? tokenizeRawWords(effectiveRaw)
    : orderedTokens;

  if (orderedTokens.length === 0) return 1;

  const phrase = orderedTokens.join(" ");
  const normalizedCode = normalizeSearchText(apt.sourceCode || "");
  const compactCode = normalizedCode.replace(/\s+/g, "");
  const compactPhrase = phrase.replace(/\s+/g, "");
  const normalizedPhone = normalizeSearchText(apt.landlordPhoneNumber || "");
  const digitsPhone = String(apt.landlordPhoneNumber || "").replace(/\D/g, "");
  const digitsPhrase = phrase.replace(/\D/g, "");
  const extraRaw = extraFields.filter(Boolean).join(" ");
  const extraNorm = normalizeSearchText(extraRaw);
  const extraDigits = extraRaw.replace(/\D/g, "");

  // 1. Khớp trực tiếp mã nguồn, mã HR, document ID hoặc SĐT
  if (compactPhrase.length >= 2) {
    if (
      (compactCode && compactCode === compactPhrase) ||
      (publicPadded &&
        (compactPhrase === `hr${publicPadded}` ||
          compactPhrase === publicPadded ||
          compactPhrase === publicPlain)) ||
      (apt.id && (compactPhrase === apt.id.toLowerCase() || compactPhrase === `hr${apt.id.toLowerCase()}`))
    ) {
      return 200;
    }
    if (
      digitsPhrase.length >= 6 &&
      ((digitsPhone && digitsPhone.includes(digitsPhrase)) ||
        (extraDigits && extraDigits.includes(digitsPhrase)))
    ) {
      return 180;
    }
    if (
      orderedTokens.length === 1 &&
      compactPhrase.length >= 3 &&
      ((compactCode && compactCode.includes(compactPhrase)) ||
        (normalizedPhone && normalizedPhone.includes(compactPhrase)) ||
        (extraNorm && extraNorm.includes(compactPhrase)))
    ) {
      return 140;
    }
  }

  const intents = extractSearchIntents(orderedTokens, orderedRawWords);

  const titleRaw = apt.title || "";
  const addressRaw = apt.address || "";
  const districtRaw = apt.district || "";
  const seoTitleRaw = apt.aiContent?.seoTitle || "";
  const detailsRaw = apt.details || "";
  const descRaw = [
    apt.aiContent?.description || "",
    ...(apt.aiContent?.highlights || []),
  ]
    .filter(Boolean)
    .join(" ");

  const titleNorm = normalizeSearchText(titleRaw);
  const addressNorm = normalizeSearchText(addressRaw);
  const districtNorm = normalizeSearchText(districtRaw);
  const detailsNorm = normalizeSearchText(detailsRaw);
  const descNorm = normalizeSearchText(descRaw);

  const roomMetaNorm = normalizeSearchText(
    apt.roomType ? ROOM_TYPE_SEARCH_SYNONYMS[apt.roomType] || apt.roomType : "",
  );
  const categoryMetaNorm = normalizeSearchText(
    apt.category
      ? CATEGORY_SEARCH_SYNONYMS[apt.category] || apt.category
      : CATEGORY_SEARCH_SYNONYMS.serviced_apartment,
  );
  const tagsMetaNorm = normalizeSearchText(
    (apt.tags || []).map((t) => TAG_SEARCH_SYNONYMS[t] || t).join(" "),
  );

  let score = 0;

  // 2. Kiểm tra các ý định có cấu trúc (quận, dạng phòng, hạng mục, tiện ích)
  for (const dist of intents.districts) {
    if (districtNorm === dist || containsWordAlignedPhrase(districtNorm, dist, false)) {
      score += 40;
    } else if (
      containsWordAlignedPhrase(titleNorm, dist, false) ||
      containsWordAlignedPhrase(addressNorm, dist, false)
    ) {
      score += 32;
    } else {
      return 0;
    }
  }

  for (const roomVal of intents.roomTypes) {
    const syn = ROOM_TYPE_SEARCH_SYNONYMS[roomVal] || roomVal;
    if (
      apt.roomType === roomVal ||
      containsWordAlignedPhrase(roomMetaNorm, roomVal, false) ||
      syn.split(" ").some((w) => tokenMatchesSingleField(w, titleNorm, false))
    ) {
      score += 30;
    } else if (
      containsWordAlignedPhrase(detailsNorm, roomVal, false) ||
      containsWordAlignedPhrase(descNorm, roomVal, false)
    ) {
      score += 12;
    } else {
      return 0;
    }
  }

  for (const catVal of intents.categories) {
    const normalizedAptCat = apt.category || "serviced_apartment";
    if (
      normalizedAptCat === catVal ||
      containsWordAlignedPhrase(categoryMetaNorm, catVal, false)
    ) {
      score += 30;
    } else {
      return 0;
    }
  }

  for (const tagVal of intents.tags) {
    const synTokens = (TAG_SEARCH_SYNONYMS[tagVal] || tagVal).split(" ");
    if (
      (apt.tags || []).includes(tagVal) ||
      synTokens.some(
        (w) =>
          containsWordAlignedPhrase(tagsMetaNorm, w, false) ||
          containsWordAlignedPhrase(detailsNorm, w, false) ||
          containsWordAlignedPhrase(descNorm, w, false),
      )
    ) {
      score += 24;
    } else {
      return 0;
    }
  }

  // 3. Kiểm tra các token chứa số / mã căn / số nhà / SĐT (VD: "535", "62", "0249", "HR001287")
  const primaryIdAndAddressNorm = [
    titleNorm,
    addressNorm,
    normalizedCode,
    normalizedPhone,
    extraNorm,
    publicPadded ? `hr ${publicPadded} hr${publicPadded} ${publicPadded} ${publicPlain}` : "",
    apt.id ? apt.id.toLowerCase() : "",
  ]
    .filter(Boolean)
    .join(" ");

  const hasLocationWords = intents.freeTextTokens.length > 0;
  for (const numTok of intents.numericOrCodeTokens) {
    const tokDigits = numTok.replace(/\D/g, "");
    // Khi tìm địa chỉ kiểu "12 đào tấn", "12" khớp chính xác "12", "12/34/5", "12A"
    // nhưng KHÔNG khớp nhầm sang số nhà khác như "120" / "125".
    const isShortHouseNum = /^\d{1,3}$/.test(numTok) && hasLocationWords;
    const primaryHit = tokenMatchesSingleField(
      numTok,
      primaryIdAndAddressNorm,
      !isShortHouseNum,
    );
    if (primaryHit) {
      score +=
        primaryHit === "exact"
          ? 34
          : primaryHit === "house_letter"
            ? 26
            : 18;
      continue;
    }
    if (
      numTok.length >= 3 &&
      ((compactCode && compactCode.includes(numTok)) ||
        (tokDigits.length >= 3 &&
          ((digitsPhone && digitsPhone.includes(tokDigits)) ||
            (extraDigits && extraDigits.includes(tokDigits)))) ||
        (publicPadded && publicPadded.includes(tokDigits) && tokDigits.length >= 2))
    ) {
      score += 24;
      continue;
    }
    if (tokenMatchesSingleField(numTok, detailsNorm, false)) {
      score += 8;
      continue;
    }
    return 0;
  }

  // Cộng điểm ưu tiên cho địa chỉ phân cấp nhiều dấu "/" kiểu "12/34/5 Đào Tấn"
  if (intents.numericOrCodeTokens.length >= 2) {
    const numSeq = intents.numericOrCodeTokens.join(" ");
    if (
      containsWordAlignedPhrase(titleNorm, numSeq, false) ||
      containsWordAlignedPhrase(addressNorm, numSeq, false)
    ) {
      score += 22;
    }
  }
  if (intents.numericOrCodeTokens.length >= 1 && intents.freeTextTokens.length >= 1) {
    const firstNum = escapeRegExp(intents.numericOrCodeTokens[0]);
    const streetSeg = escapeRegExp(intents.freeTextTokens.join(" "));
    // Khớp cả "12 Đào Tấn", "12/5 Đào Tấn", "12/34/56/7 Đào Tấn", "12 ngách 34 Đào Tấn"
    const hierarchyRe = new RegExp(
      `\\b${firstNum}[a-z]?(?:\\s+(?:ngo|ngach|hem|kiet|so|nha|\\d+[a-z]?)){0,6}\\s+${streetSeg}\\b`,
    );
    const directRe = new RegExp(`\\b${firstNum}[a-z]?\\s+${streetSeg}\\b`);
    if (directRe.test(titleNorm) || directRe.test(addressNorm)) {
      score += 28;
    } else if (hierarchyRe.test(titleNorm) || hierarchyRe.test(addressNorm)) {
      score += 20;
    }
  }

  // 4. Kiểm tra phần địa chỉ / từ khóa tự do còn lại
  if (intents.freeTextTokens.length >= 2) {
    const locationPhrase = intents.freeTextTokens.join(" ");
    const titleMatch = matchPhraseInField(
      titleRaw,
      locationPhrase,
      intents.freeTextRawWords,
      true,
    );
    const addressMatch = matchPhraseInField(
      addressRaw,
      locationPhrase,
      intents.freeTextRawWords,
      true,
    );
    const seoMatch = matchPhraseInField(
      seoTitleRaw,
      locationPhrase,
      intents.freeTextRawWords,
      true,
    );
    const codeMatch = matchPhraseInField(
      apt.sourceCode,
      locationPhrase,
      intents.freeTextRawWords,
      true,
    );

    let bestPrimaryScore = 0;
    const scorePrimaryQuality = (q: PhraseMatchQuality, base: number) => {
      if (q === "exact_diacritic") return base + 25;
      if (q === "match") return base;
      // Trên tiêu đề/địa chỉ vẫn cho phép lệch dấu nhẹ (vd chủ nhà quên gõ dấu huyền), nhưng xếp thấp hơn
      if (q === "diacritic_mismatch") return Math.round(base * 0.6);
      return 0;
    };

    bestPrimaryScore = Math.max(
      scorePrimaryQuality(titleMatch, 90),
      scorePrimaryQuality(addressMatch, 85),
      scorePrimaryQuality(codeMatch, 70),
      scorePrimaryQuality(seoMatch, 60),
    );

    if (bestPrimaryScore > 0) {
      score += bestPrimaryScore;
    } else {
      // Chỉ cho phép khớp ở phần mô tả/chi tiết nếu là CỤM LIỀN KỀ và KHÔNG xung đột dấu tiếng Việt
      // (tránh "Bà Triệu" khớp nhầm "ba triệu" trong phần giá).
      const detailsMatch = matchPhraseInField(
        detailsRaw,
        locationPhrase,
        intents.freeTextRawWords,
        true,
      );
      const descMatch = matchPhraseInField(
        descRaw,
        locationPhrase,
        intents.freeTextRawWords,
        true,
      );
      const bestSecondary =
        detailsMatch === "exact_diacritic" || descMatch === "exact_diacritic"
          ? 28
          : detailsMatch === "match" || descMatch === "match"
            ? 18
            : 0;

      if (bestSecondary > 0) {
        score += bestSecondary;
      } else {
        return 0;
      }
    }
  } else if (intents.freeTextTokens.length === 1) {
    const singleTok = intents.freeTextTokens[0];
    const singleRaw = intents.freeTextRawWords[0] || singleTok;
    const titleHit = matchPhraseInField(titleRaw, singleTok, [singleRaw], true);
    const addressHit = matchPhraseInField(addressRaw, singleTok, [singleRaw], true);
    const districtHit = matchPhraseInField(districtRaw, singleTok, [singleRaw], true);
    const seoHit = matchPhraseInField(seoTitleRaw, singleTok, [singleRaw], true);
    const codeHit = compactCode && singleTok.length >= 2 && compactCode.includes(singleTok);

    if (titleHit !== "none") {
      score += titleHit === "exact_diacritic" ? 65 : titleHit === "match" ? 50 : 30;
    } else if (addressHit !== "none") {
      score += addressHit === "exact_diacritic" ? 60 : addressHit === "match" ? 45 : 28;
    } else if (codeHit) {
      score += 48;
    } else if (districtHit !== "none") {
      score += districtHit === "exact_diacritic" ? 45 : 35;
    } else if (seoHit !== "none") {
      score += 32;
    } else {
      const metaHit =
        tokenMatchesSingleField(singleTok, roomMetaNorm, true) ||
        tokenMatchesSingleField(singleTok, categoryMetaNorm, true) ||
        tokenMatchesSingleField(singleTok, tagsMetaNorm, true);
      if (metaHit) {
        score += metaHit === "exact" ? 26 : 16;
      } else {
        const detailsHit = matchPhraseInField(detailsRaw, singleTok, [singleRaw], false);
        const descHit = matchPhraseInField(descRaw, singleTok, [singleRaw], false);
        if (detailsHit === "exact_diacritic" || descHit === "exact_diacritic") {
          score += 18;
        } else if (detailsHit === "match" || descHit === "match") {
          score += 12;
        } else {
          return 0;
        }
      }
    }
  }

  return score;
}

export function matchesAllSearchTokens(
  apt: SearchableApartment,
  tokens: string[],
  extraFields: Array<string | null | undefined> = [],
  normalizedPhrase?: string,
  rawQuery?: string,
): boolean {
  return (
    scoreApartmentSearchMatch(apt, tokens, extraFields, normalizedPhrase, rawQuery) > 0
  );
}

export function normalizeSearchText(text: string): string {
  return splitAddressSeparators(removeVietnameseTones(text || ""));
}

export function matchesApartmentSearch(
  apt: SearchableApartment,
  searchQuery: string,
  extraFields: Array<string | null | undefined> = [],
): boolean {
  const plan = planApartmentTextSearch(searchQuery);
  if (!plan) return true;
  return (
    scoreApartmentSearchMatch(
      apt,
      plan.meaningfulTokens,
      extraFields,
      plan.normalizedPhrase,
      plan.rawQuery,
    ) > 0
  );
}
