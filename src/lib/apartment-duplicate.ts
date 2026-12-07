export type DuplicateConfidence = "high" | "medium";

export interface DuplicateCandidateInput {
  title?: string;
  address?: string;
  district?: string;
  sourceCode?: string;
  roomType?: string;
  category?: string;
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
  category?: string;
  status?: string;
  submissionStatus?: string;
  landlordPhoneNumber?: string;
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
  category?: string;
  status?: string;
  submissionStatus?: string;
  landlordPhoneNumber?: string;
  imageUrls?: string[];
}

const ROOM_TYPE_LABELS: Record<string, string> = {
  studio: "Studio",
  "1n1k": "1 Phòng ngủ",
  "2n1k": "2 Phòng ngủ",
  "3n1k": "3 Phòng ngủ",
  "4n1k": "4 Phòng ngủ",
  duplex: "Duplex",
  penthouse: "Penthouse",
  other: "Khác",
};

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

function normalizeRoomType(roomType?: string | null): string {
  if (!roomType) return "";
  const val = String(roomType).trim().toLowerCase();
  if (!val || val === "other") return "";
  return val;
}

function normalizeCategory(category?: string | null): string {
  if (!category) return "";
  return String(category).trim().toLowerCase();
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
  "ngo",
  "ngach",
  "hem",
  "can",
  "ho",
  "cho",
  "thue",
  "chung",
  "cu",
  "mini",
  "chdv",
  "studio",
  "duplex",
  "penthouse",
  "phong",
  "ngu",
  "tang",
  "lau",
  "dep",
  "moi",
  "xinh",
  "sieu",
  "cuc",
  "vip",
  "cao",
  "cap",
  "full",
  "do",
  "noi",
  "that",
  "view",
  "ban",
  "cong",
  "thang",
  "may",
  "gia",
  "re",
  "tot",
  "thoang",
  "sang",
  "rong",
  "bep",
  "rieng",
  "khep",
  "kin",
  "gac",
  "xep",
  "mat",
  "tien",
  "trung",
  "tam",
  "oto",
  "cua",
  "so",
  "toa",
]);

interface ParsedAddress {
  houseNumber: string | null;
  subAlley: string | null;
  alley: string | null;
  streetTokens: string[];
}

function stripNonAddressNumbers(normalized: string): string {
  return normalized
    // Dạng phòng: 1n1k, 2pn, 1 phong ngu, 2 wc
    .replace(/\b\d+\s*(?:n\d*k|pn|phong\s*ngu|wc|vs)\b/g, " ")
    // Diện tích & giá: 35m2, 40 m2, 8tr, 10 trieu
    .replace(/\b\d+\s*(?:m2|met|tr|trieu|usd)\b/g, " ")
    // Tầng / lầu / phòng cụ thể: tang 5, lau 3, phong 301, p 402
    .replace(/\b(?:tang|lau|floor)\s*\d+[a-z]?\b/g, " ")
    .replace(/\b(?:phong|p)\s*\d{3,4}[a-z]?\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseAddress(
  address?: string | null,
  title?: string | null,
  district?: string | null,
): ParsedAddress {
  const rawAddressNorm = normalizeVietnameseText(address);
  const rawTitleNorm = normalizeVietnameseText(title);
  const cleanedAddress = stripNonAddressNumbers(rawAddressNorm);
  const cleanedTitle = stripNonAddressNumbers(rawTitleNorm);

  // Chỉ trích xuất số nhà / ngõ từ địa chỉ chi tiết; chỉ fallback sang tiêu đề khi địa chỉ trống
  const numberSource = cleanedAddress || cleanedTitle;

  let houseNumber: string | null = null;
  let subAlley: string | null = null;
  let alley: string | null = null;

  // 1. Ngõ dạng "ngo 52/31/12" hoặc "ngo 52/12" hoặc "ngo 52"
  const alleySlash3 = numberSource.match(
    /\b(?:ngo|hem)\s+(\d+[a-z]?)\/(\d+[a-z]?)\/(\d+[a-z]?)\b/,
  );
  const alleySlash2 = !alleySlash3
    ? numberSource.match(/\b(?:ngo|hem)\s+(\d+[a-z]?)\/(\d+[a-z]?)\b/)
    : null;
  const alleySingle =
    !alleySlash3 && !alleySlash2
      ? numberSource.match(/\b(?:ngo|hem)\s+(\d+[a-z]?)\b/)
      : null;

  if (alleySlash3) {
    alley = alleySlash3[1];
    subAlley = alleySlash3[2];
    houseNumber = alleySlash3[3];
  } else if (alleySlash2) {
    alley = alleySlash2[1];
    houseNumber = alleySlash2[2];
  } else if (alleySingle) {
    alley = alleySingle[1];
  }

  // 2. Ngách dạng "ngach 31/52" hoặc "ngach 31"
  if (!subAlley) {
    const subAlleySlash = numberSource.match(
      /\bngach\s+(\d+[a-z]?)\/(\d+[a-z]?)\b/,
    );
    const subAlleySingle = !subAlleySlash
      ? numberSource.match(/\bngach\s+(\d+[a-z]?)\b/)
      : null;
    if (subAlleySlash) {
      subAlley = subAlleySlash[1];
      if (!alley) alley = subAlleySlash[2];
    } else if (subAlleySingle) {
      subAlley = subAlleySingle[1];
    }
  }

  // 3. Số nhà tường minh: "so 12", "so nha 12a", "so 12/52"
  if (!houseNumber) {
    const explicitHouseSlash3 = numberSource.match(
      /\bso(?:\s+nha)?\s+(\d+[a-z]?)\/(\d+[a-z]?)\/(\d+[a-z]?)\b/,
    );
    const explicitHouseSlash2 = !explicitHouseSlash3
      ? numberSource.match(/\bso(?:\s+nha)?\s+(\d+[a-z]?)\/(\d+[a-z]?)\b/)
      : null;
    const explicitHouseSingle =
      !explicitHouseSlash3 && !explicitHouseSlash2
        ? numberSource.match(/\bso(?:\s+nha)?\s+(\d+[a-z]?)\b/)
        : null;

    if (explicitHouseSlash3) {
      houseNumber = explicitHouseSlash3[1];
      if (!subAlley) subAlley = explicitHouseSlash3[2];
      if (!alley) alley = explicitHouseSlash3[3];
    } else if (explicitHouseSlash2) {
      houseNumber = explicitHouseSlash2[1];
      if (!alley) alley = explicitHouseSlash2[2];
    } else if (explicitHouseSingle) {
      houseNumber = explicitHouseSingle[1];
    }
  }

  // 4. Số nhà ở đầu chuỗi (không đi sau ngo/ngach/hem): "12/31/52 ...", "12/52 ...", "88a ..."
  if (!houseNumber) {
    const leadingSlash3 = numberSource.match(
      /^(?:nha\s+)?(\d+[a-z]?)\/(\d+[a-z]?)\/(\d+[a-z]?)\b/,
    );
    const leadingSlash2 = !leadingSlash3
      ? numberSource.match(/^(?:nha\s+)?(\d+[a-z]?)\/(\d+[a-z]?)\b/)
      : null;
    const leadingSingle =
      !leadingSlash3 && !leadingSlash2
        ? numberSource.match(/^(?:nha\s+)?(\d+[a-z]?)\b/)
        : null;

    if (leadingSlash3) {
      houseNumber = leadingSlash3[1];
      if (!subAlley) subAlley = leadingSlash3[2];
      if (!alley) alley = leadingSlash3[3];
    } else if (leadingSlash2) {
      houseNumber = leadingSlash2[1];
      if (!alley) alley = leadingSlash2[2];
    } else if (leadingSingle) {
      houseNumber = leadingSingle[1];
    }
  }

  // 5. Trích xuất token tên phố / khu vực / tên tòa (loại bỏ số, stop words và tên quận)
  const districtTokens = new Set(
    normalizeVietnameseText(district)
      .split(/\s+/)
      .filter((t) => t.length >= 2),
  );

  const extractStreetTokens = (text: string): string[] => {
    const cleaned = text
      .replace(/\//g, " ")
      .replace(/\b\d+[a-z]?\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    return Array.from(
      new Set(
        cleaned
          .split(/\s+/)
          .filter(
            (token) =>
              token.length >= 2 &&
              !STOP_WORDS.has(token) &&
              !districtTokens.has(token),
          ),
      ),
    );
  };

  const addressStreetTokens = extractStreetTokens(cleanedAddress);
  const streetTokens =
    addressStreetTokens.length >= 2
      ? addressStreetTokens
      : Array.from(
          new Set([
            ...addressStreetTokens,
            ...extractStreetTokens(cleanedTitle),
          ]),
        );

  return {
    houseNumber,
    subAlley,
    alley,
    streetTokens,
  };
}

function tokenOverlapMetrics(
  a: string[],
  b: string[],
): { shared: number; minRatio: number; jaccard: number } {
  if (a.length === 0 || b.length === 0) {
    return { shared: 0, minRatio: 0, jaccard: 0 };
  }
  const setB = new Set(b);
  let shared = 0;
  for (const token of a) {
    if (setB.has(token)) shared += 1;
  }
  const union = a.length + b.length - shared;
  return {
    shared,
    minRatio: shared / Math.min(a.length, b.length),
    jaccard: union > 0 ? shared / union : 0,
  };
}

interface SpecComparison {
  conflict: boolean;
  hasComparedUnitSpecs: boolean;
  sameRoomType: boolean;
  priceExact: boolean;
  priceNear: boolean;
  areaExact: boolean;
  areaNear: boolean;
  hasBothPrice: boolean;
  hasBothArea: boolean;
}

function compareUnitSpecs(
  candRoomType: string,
  aptRoomType: string,
  candCategory: string,
  aptCategory: string,
  candPrice: number,
  aptPrice: number,
  candArea: number,
  aptArea: number,
): SpecComparison {
  // Khác hạng mục rõ rệt (VD: CHDV vs Nhà nguyên căn / Văn phòng)
  if (candCategory && aptCategory && candCategory !== aptCategory) {
    return {
      conflict: true,
      hasComparedUnitSpecs: false,
      sameRoomType: false,
      priceExact: false,
      priceNear: false,
      areaExact: false,
      areaNear: false,
      hasBothPrice: false,
      hasBothArea: false,
    };
  }

  // Khác dạng phòng rõ rệt (VD: Studio vs 1N1K, 1N1K vs 2N1K) -> khác căn
  if (candRoomType && aptRoomType && candRoomType !== aptRoomType) {
    return {
      conflict: true,
      hasComparedUnitSpecs: false,
      sameRoomType: false,
      priceExact: false,
      priceNear: false,
      areaExact: false,
      areaNear: false,
      hasBothPrice: false,
      hasBothArea: false,
    };
  }

  const sameRoomType = Boolean(candRoomType && aptRoomType && candRoomType === aptRoomType);

  const hasCandPrice = Number.isFinite(candPrice) && candPrice > 0;
  const hasAptPrice = Number.isFinite(aptPrice) && aptPrice > 0;
  const hasBothPrice = hasCandPrice && hasAptPrice;

  const hasCandArea = Number.isFinite(candArea) && candArea > 0;
  const hasAptArea = Number.isFinite(aptArea) && aptArea > 0;
  const hasBothArea = hasCandArea && hasAptArea;

  let priceExact = false;
  let priceNear = false;
  let priceConflict = false;

  if (hasBothPrice) {
    const diff = Math.abs(candPrice - aptPrice);
    const ratio = diff / Math.max(candPrice, aptPrice);
    priceExact = diff <= 0.5 || ratio <= 0.05;
    priceNear = diff <= 1.0 && ratio <= 0.12;
    priceConflict = diff > 1.5 || ratio > 0.18;
  }

  let areaExact = false;
  let areaNear = false;
  let areaConflict = false;

  if (hasBothArea) {
    const diff = Math.abs(candArea - aptArea);
    const ratio = diff / Math.max(candArea, aptArea);
    areaExact = diff <= 3 || ratio <= 0.08;
    areaNear = diff <= 6 && ratio <= 0.15;
    areaConflict = diff > 8 || ratio > 0.22;
  }

  if (priceConflict || areaConflict) {
    return {
      conflict: true,
      hasComparedUnitSpecs: hasBothPrice || hasBothArea,
      sameRoomType,
      priceExact,
      priceNear,
      areaExact,
      areaNear,
      hasBothPrice,
      hasBothArea,
    };
  }

  return {
    conflict: false,
    hasComparedUnitSpecs: hasBothPrice || hasBothArea,
    sameRoomType,
    priceExact,
    priceNear,
    areaExact,
    areaNear,
    hasBothPrice,
    hasBothArea,
  };
}

/**
 * So khớp danh sách căn hiện có với căn đang nhập/duyệt để trả về các căn nghi trùng.
 *
 * Nguyên tắc nghiệp vụ:
 * 1. Trùng mã nguồn nội bộ = cùng 1 tòa nhà, KHÔNG mặc định là trùng căn hộ.
 * 2. Trong cùng 1 tòa nhà có nhiều dạng phòng, nhiều diện tích và nhiều mức giá ->
 *    chỉ báo trùng khi cùng dạng phòng và giá/diện tích trùng hoặc rất sát.
 * 3. Trong cùng 1 con phố có rất nhiều căn hộ khác nhau ->
 *    khác số nhà hoặc khác mã nguồn thì bỏ qua; chỉ trùng tên phố không bao giờ tự báo trùng,
 *    chỉ gợi ý mức "Nghi trùng" nếu chưa có số nhà/mã nguồn xung đột VÀ trùng khít cả dạng phòng, giá & diện tích.
 */
export function findDuplicateApartments(
  candidate: DuplicateCandidateInput,
  existingList: ExistingApartmentLite[],
  limit = 5,
): DuplicateMatchItem[] {
  const excludeId = (candidate.excludeId || "").trim();
  const candCode = normalizeSourceCode(candidate.sourceCode);
  const candDistrict = normalizeVietnameseText(candidate.district);
  const candRoomType = normalizeRoomType(candidate.roomType);
  const candCategory = normalizeCategory(candidate.category);
  const candParsed = parseAddress(
    candidate.address,
    candidate.title,
    candidate.district,
  );

  const candPrice = Number(candidate.price);
  const candArea = Number(candidate.area);
  const hasCandPrice = Number.isFinite(candPrice) && candPrice > 0;
  const hasCandArea = Number.isFinite(candArea) && candArea > 0;

  // Chưa có ít nhất giá hoặc diện tích thì chưa đủ dữ kiện để kết luận trùng căn (tránh báo oan cùng tòa/cùng phố)
  if (!hasCandPrice && !hasCandArea) {
    return [];
  }

  const matches: DuplicateMatchItem[] = [];

  for (const apt of existingList) {
    if (!apt?.id || (excludeId && apt.id === excludeId)) continue;
    if (apt.submissionStatus === "rejected") continue;

    const aptCode = normalizeSourceCode(apt.sourceCode);
    const aptDistrict = normalizeVietnameseText(apt.district);
    const sameDistrict =
      Boolean(candDistrict) && Boolean(aptDistrict) && candDistrict === aptDistrict;

    // Nếu cả 2 đều có quận và khác quận (và không trùng mã nguồn) -> bỏ qua
    const sameSourceCode =
      candCode.length >= 3 && Boolean(aptCode) && candCode === aptCode;
    const sourceCodeConflict =
      candCode.length >= 3 && aptCode.length >= 3 && candCode !== aptCode;

    if (!sameSourceCode && candDistrict && aptDistrict && !sameDistrict) {
      continue;
    }

    // Bước 1: Kiểm tra thông số căn hộ trước (dạng phòng, hạng mục, giá, diện tích)
    const aptRoomType = normalizeRoomType(apt.roomType);
    const aptCategory = normalizeCategory(apt.category);
    const aptPrice = Number(apt.price);
    const aptArea = Number(apt.area);

    const spec = compareUnitSpecs(
      candRoomType,
      aptRoomType,
      candCategory,
      aptCategory,
      candPrice,
      aptPrice,
      candArea,
      aptArea,
    );

    // Khác dạng phòng / khác hạng mục / chênh giá hoặc diện tích quá nhiều -> chắc chắn khác căn
    if (spec.conflict || !spec.hasComparedUnitSpecs) {
      continue;
    }

    // Bước 2: So khớp vị trí / tòa nhà
    const aptParsed = parseAddress(apt.address, apt.title, apt.district);
    const streetMetrics = tokenOverlapMetrics(
      candParsed.streetTokens,
      aptParsed.streetTokens,
    );

    const sameStreet =
      (streetMetrics.shared >= 2 && streetMetrics.minRatio >= 0.75) ||
      (streetMetrics.shared >= 1 &&
        candParsed.streetTokens.length === 1 &&
        aptParsed.streetTokens.length === 1 &&
        streetMetrics.jaccard === 1);

    const houseConflict =
      Boolean(candParsed.houseNumber) &&
      Boolean(aptParsed.houseNumber) &&
      candParsed.houseNumber !== aptParsed.houseNumber;

    const alleyConflict =
      Boolean(candParsed.alley) &&
      Boolean(aptParsed.alley) &&
      candParsed.alley !== aptParsed.alley;

    const subAlleyConflict =
      Boolean(candParsed.subAlley) &&
      Boolean(aptParsed.subAlley) &&
      candParsed.subAlley !== aptParsed.subAlley;

    const addressNumberConflict = houseConflict || alleyConflict || subAlleyConflict;

    // Khác số nhà hoặc khác ngõ trên cùng tuyến phố (và không cùng mã nguồn) -> chắc chắn khác tòa nhà
    if (!sameSourceCode && addressNumberConflict) {
      continue;
    }

    const sameHouseNumber =
      Boolean(candParsed.houseNumber) &&
      Boolean(aptParsed.houseNumber) &&
      candParsed.houseNumber === aptParsed.houseNumber &&
      !alleyConflict &&
      !subAlleyConflict;

    const sameAlley =
      Boolean(candParsed.alley) &&
      Boolean(aptParsed.alley) &&
      candParsed.alley === aptParsed.alley &&
      !houseConflict &&
      !subAlleyConflict;

    const sameSpecificAddress =
      sameStreet && sameHouseNumber && (!candDistrict || !aptDistrict || sameDistrict);

    const sameBuilding = sameSourceCode || sameSpecificAddress;

    // Bước 3: Chấm điểm & phân loại mức độ trùng
    let score = 0;
    let confidence: DuplicateConfidence | null = null;
    const reasons: string[] = [];

    const roomLabel =
      (candRoomType && ROOM_TYPE_LABELS[candRoomType]) ||
      (aptRoomType && ROOM_TYPE_LABELS[aptRoomType]) ||
      "";

    if (sameBuilding) {
      // A. Đã xác định CÙNG TÒA NHÀ (trùng mã nguồn hoặc trùng số nhà + tên phố)
      if (sameSourceCode) {
        score += 45;
        reasons.push(`Cùng tòa nhà (mã nguồn ${apt.sourceCode})`);
      }
      if (sameSpecificAddress) {
        score += sameSourceCode ? 15 : 45;
        reasons.push("Trùng số nhà & tuyến phố");
      }
      if (spec.sameRoomType && roomLabel) {
        score += 15;
        reasons.push(`Cùng dạng phòng ${roomLabel}`);
      }

      if (spec.hasBothPrice && spec.hasBothArea) {
        if (spec.priceExact && spec.areaExact) {
          score += 35;
          reasons.push("Giá & diện tích trùng khớp");
          // Nếu khác mã nguồn nhưng trùng địa chỉ số nhà + thông số -> giữ mức medium để kiểm tra
          confidence = sourceCodeConflict ? "medium" : "high";
        } else if (
          (spec.priceExact && spec.areaNear) ||
          (spec.priceNear && spec.areaExact)
        ) {
          score += 22;
          reasons.push(
            spec.priceExact
              ? "Giá trùng khớp, diện tích gần tương đương"
              : "Diện tích trùng khớp, giá gần tương đương",
          );
          confidence = "medium";
        } else {
          // Cả giá lẫn diện tích đều lệch đáng kể -> khả năng cao là căn khác trong cùng tòa
          continue;
        }
      } else if (spec.hasBothPrice && spec.priceExact) {
        // Mới so được giá (một bên thiếu diện tích)
        score += 20;
        reasons.push("Giá gần như trùng nhau");
        confidence = "medium";
      } else if (spec.hasBothArea && spec.areaExact) {
        // Mới so được diện tích (một bên thiếu giá)
        score += 20;
        reasons.push("Diện tích gần như trùng nhau");
        confidence = "medium";
      } else {
        continue;
      }
    } else if (sameDistrict && sameStreet && !sourceCodeConflict) {
      // B. CHỈ cùng tuyến phố (hoặc cùng ngõ nhưng chưa có số nhà khớp):
      // Một tuyến phố có rất nhiều căn hộ -> chỉ gợi ý "Nghi trùng" (medium) khi:
      // - Không xung đột mã nguồn & không xung đột số nhà/ngõ
      // - Khớp chặt tên phố (>= 85% với ít nhất 2 từ, hoặc cùng ngõ + tên phố)
      // - Trùng khít cả dạng phòng + giá rất sát + diện tích rất sát
      const strongStreetMatch =
        sameAlley ||
        (streetMetrics.shared >= 2 && streetMetrics.minRatio >= 0.85);

      if (
        strongStreetMatch &&
        spec.sameRoomType &&
        spec.hasBothPrice &&
        spec.hasBothArea &&
        spec.priceExact &&
        spec.areaExact
      ) {
        score = sameAlley ? 64 : 56;
        confidence = "medium";
        reasons.push(
          sameAlley
            ? "Cùng ngõ & tuyến phố (chưa đủ số nhà để phân biệt)"
            : "Cùng tuyến phố (chưa có số nhà cụ thể)",
        );
        if (roomLabel) {
          reasons.push(`Cùng dạng phòng ${roomLabel}`);
        }
        reasons.push("Giá & diện tích gần như trùng khớp");
      }
    }

    if (confidence && score >= 55 && reasons.length > 0) {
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
        category: apt.category,
        status: apt.status,
        submissionStatus: apt.submissionStatus,
        landlordPhoneNumber: apt.landlordPhoneNumber,
        imageUrl: Array.isArray(apt.imageUrls) ? apt.imageUrls[0] : undefined,
        confidence,
        score,
        reasons,
      });
    }
  }

  return matches
    .sort((a, b) => {
      if (a.confidence !== b.confidence) {
        return a.confidence === "high" ? -1 : 1;
      }
      return b.score - a.score;
    })
    .slice(0, limit);
}
