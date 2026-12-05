export type DuplicateConfidence = "high" | "medium";

export interface DuplicateCandidateInput {
  title?: string;
  address?: string;
  district?: string;
  sourceCode?: string;
  price?: number | string;
  area?: number | string;
  excludeId?: string;
}

export interface DuplicateMatchItem {
  id: string;
  title: string;
  address?: string;
  district: string;
  sourceCode?: string;
  publicNumber?: number;
  price: number;
  area: number;
  roomType?: string;
  status?: string;
  submissionStatus?: string;
  imageUrl?: string;
  confidence: DuplicateConfidence;
  score: number;
  reasons: string[];
}

export interface ExistingApartmentLite {
  id: string;
  title?: string;
  address?: string;
  district?: string;
  sourceCode?: string;
  publicNumber?: number;
  price?: number;
  area?: number;
  roomType?: string;
  status?: string;
  submissionStatus?: string;
  imageUrls?: string[];
}

export function normalizeVietnameseText(input?: string | null): string {
  if (!input) return "";
  return String(input)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9\s/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSourceCode(code?: string | null): string {
  if (!code) return "";
  return String(code).trim().toUpperCase().replace(/\s+/g, "");
}

const STOP_WORDS = new Set([
  "ha",
  "noi",
  "quan",
  "phuong",
  "duong",
  "pho",
  "so",
  "nha",
  "can",
  "ho",
  "cho",
  "thue",
  "chung",
  "cu",
  "mini",
  "chdv",
  "studio",
  "phong",
  "ngu",
  "tang",
  "dep",
  "full",
  "do",
  "noi",
  "that",
]);

function extractAddressTokens(text?: string | null): string[] {
  const normalized = normalizeVietnameseText(text)
    .replace(/\b(?:ngo|ngach|hem)\b/g, " ")
    .replace(/\//g, " ");
  return Array.from(
    new Set(
      normalized
        .split(/\s+/)
        .filter((token) => token.length >= 2 && !STOP_WORDS.has(token)),
    ),
  );
}

function extractLeadingStreetNumbers(text?: string | null): string[] {
  const normalized = normalizeVietnameseText(text);
  const matches = normalized.match(/\b\d+[a-z]?(?:\/\d+[a-z]?)*\b/g) || [];
  return Array.from(new Set(matches.slice(0, 3)));
}

function tokenOverlapRatio(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  let shared = 0;
  for (const token of a) {
    if (setB.has(token)) shared += 1;
  }
  return shared / Math.min(a.length, b.length);
}

/**
 * So khớp danh sách căn hiện có với căn đang nhập/duyệt để trả về các căn nghi trùng.
 */
export function findDuplicateApartments(
  candidate: DuplicateCandidateInput,
  existingList: ExistingApartmentLite[],
  limit = 5,
): DuplicateMatchItem[] {
  const excludeId = (candidate.excludeId || "").trim();
  const candCode = normalizeSourceCode(candidate.sourceCode);
  const candDistrict = normalizeVietnameseText(candidate.district);
  const candAddressRaw = `${candidate.address || ""} ${candidate.title || ""}`.trim();
  const candAddressNorm = normalizeVietnameseText(candidate.address || candidate.title);
  const candTitleNorm = normalizeVietnameseText(candidate.title);
  const candTokens = extractAddressTokens(candAddressRaw);
  const candNumbers = extractLeadingStreetNumbers(candAddressRaw);

  const candPrice = Number(candidate.price);
  const candArea = Number(candidate.area);
  const hasPrice = Number.isFinite(candPrice) && candPrice > 0;
  const hasArea = Number.isFinite(candArea) && candArea > 0;

  const matches: DuplicateMatchItem[] = [];

  for (const apt of existingList) {
    if (!apt?.id || (excludeId && apt.id === excludeId)) continue;
    if (apt.submissionStatus === "rejected") continue;

    let score = 0;
    const reasons: string[] = [];

    const aptCode = normalizeSourceCode(apt.sourceCode);
    const aptDistrict = normalizeVietnameseText(apt.district);
    const sameDistrict =
      Boolean(candDistrict) && Boolean(aptDistrict) && candDistrict === aptDistrict;

    // 1. Trùng mã nguồn nội bộ
    if (candCode.length >= 3 && aptCode && candCode === aptCode) {
      score += 100;
      reasons.push(`Trùng mã nguồn ${apt.sourceCode}`);
    }

    // 2. So khớp địa chỉ / tiêu đề trong cùng quận
    const aptAddressNorm = normalizeVietnameseText(apt.address || apt.title);
    const aptTitleNorm = normalizeVietnameseText(apt.title);
    const aptTokens = extractAddressTokens(`${apt.address || ""} ${apt.title || ""}`);
    const aptNumbers = extractLeadingStreetNumbers(
      `${apt.address || ""} ${apt.title || ""}`,
    );

    const exactAddressMatch =
      (candAddressNorm.length >= 8 &&
        aptAddressNorm.length >= 8 &&
        (candAddressNorm === aptAddressNorm ||
          candAddressNorm.includes(aptAddressNorm) ||
          aptAddressNorm.includes(candAddressNorm))) ||
      (candTitleNorm.length >= 8 &&
        aptTitleNorm.length >= 8 &&
        candTitleNorm === aptTitleNorm);

    const overlap = tokenOverlapRatio(candTokens, aptTokens);
    const sharedStreetNumber = candNumbers.some((n) => aptNumbers.includes(n));

    if (exactAddressMatch && (!candDistrict || sameDistrict)) {
      score += 85;
      reasons.push("Trùng khớp địa chỉ hiển thị / địa chỉ chi tiết");
    } else if (sameDistrict && overlap >= 0.72 && candTokens.length >= 2) {
      score += sharedStreetNumber ? 72 : 52;
      reasons.push(
        sharedStreetNumber
          ? "Cùng số nhà & tuyến phố trong quận"
          : "Địa chỉ rất giống trong cùng quận",
      );
    } else if (sameDistrict && sharedStreetNumber && overlap >= 0.5) {
      score += 55;
      reasons.push("Cùng số nhà & khu vực trong quận");
    }

    // 3. Đối chiếu giá + diện tích trong cùng quận
    const aptPrice = Number(apt.price);
    const aptArea = Number(apt.area);
    const priceClose =
      hasPrice &&
      Number.isFinite(aptPrice) &&
      aptPrice > 0 &&
      Math.abs(candPrice - aptPrice) <= 0.5;
    const areaClose =
      hasArea &&
      Number.isFinite(aptArea) &&
      aptArea > 0 &&
      Math.abs(candArea - aptArea) <= 4;

    if (sameDistrict && priceClose && areaClose) {
      if (overlap >= 0.45) {
        score += 35;
        reasons.push("Cùng quận, giá & diện tích gần như trùng nhau");
      } else if (score > 0) {
        score += 20;
        reasons.push("Giá & diện tích tương đương");
      }
    }

    if (score >= 52 && reasons.length > 0) {
      const confidence: DuplicateConfidence = score >= 75 ? "high" : "medium";
      matches.push({
        id: apt.id,
        title: apt.title || "Chưa có tiêu đề",
        address: apt.address,
        district: apt.district || "",
        sourceCode: apt.sourceCode,
        publicNumber: apt.publicNumber,
        price: Number.isFinite(aptPrice) ? aptPrice : 0,
        area: Number.isFinite(aptArea) ? aptArea : 0,
        roomType: apt.roomType,
        status: apt.status,
        submissionStatus: apt.submissionStatus,
        imageUrl: Array.isArray(apt.imageUrls) ? apt.imageUrls[0] : undefined,
        confidence,
        score,
        reasons,
      });
    }
  }

  return matches
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
