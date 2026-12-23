import type { ApartmentGeoPrecision } from "./types";

export interface GeocodeQueryCandidate {
  query: string;
  precision: ApartmentGeoPrecision;
}

export interface ParsedVietnameseAddress {
  raw: string;
  cleaned: string;
  houseNumber: string;
  subAlley: string;
  alley: string;
  street: string;
  ward: string;
  district: string;
  city: string;
}

export const KNOWN_HANOI_DISTRICTS: ReadonlyArray<string> = [
  "Ba Đình",
  "Hoàn Kiếm",
  "Tây Hồ",
  "Long Biên",
  "Cầu Giấy",
  "Đống Đa",
  "Hai Bà Trưng",
  "Hoàng Mai",
  "Thanh Xuân",
  "Nam Từ Liêm",
  "Bắc Từ Liêm",
  "Hà Đông",
  "Sơn Tây",
  "Thanh Trì",
  "Gia Lâm",
  "Đông Anh",
  "Sóc Sơn",
  "Hoài Đức",
  "Thanh Oai",
  "Thường Tín",
  "Phú Xuyên",
  "Chương Mỹ",
  "Quốc Oai",
  "Thạch Thất",
  "Đan Phượng",
  "Mê Linh",
];

function normalizeSpaces(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/^[,\s-]+|[,\s-]+$/g, "")
    .trim();
}

function foldForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .trim();
}

export function findCanonicalDistrict(text: string): string {
  const folded = foldForMatch(text);
  for (const dist of KNOWN_HANOI_DISTRICTS) {
    const distFolded = foldForMatch(dist);
    const re = new RegExp(`(?:^|[,\\s])(?:q\\.?|quan|h\\.?|huyen|tx\\.?|thi xa)?\\s*${distFolded}(?:$|[,\\s])`, "i");
    if (re.test(folded)) return dist;
  }
  return "";
}

/**
 * Loại bỏ thông tin nội bộ / gây nhiễu cho geocoder:
 * ghi chú trong ngoặc, số điện thoại, số tầng, số phòng, căn hộ, mã tòa.
 */
function stripInternalNoise(raw: string): string {
  let text = String(raw || "").trim();
  if (!text) return "";

  // Bỏ nội dung trong ngoặc đơn/vuông (VD: "(gần hồ Tây)", "[mới sửa]")
  text = text.replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ");

  // Bỏ số điện thoại Việt Nam
  text = text.replace(/(?:\+84|0)(?:[\s.-]*\d){8,10}\b/g, " ");

  // Bỏ số tầng / phòng (VD: "Tầng 3", "T3", "P.302", "phòng 401", "căn 502")
  text = text.replace(
    /(?:^|[,;\s])(?:tầng|tang|lầu|lau)\s*\d+[a-z]?(?=$|[,;\s])/giu,
    " ",
  );
  text = text.replace(
    /(?:^|[,;\s])(?:p|phòng|phong)\s*\.?\s*\d+[a-z]?(?=$|[,;\s])/giu,
    " ",
  );
  text = text.replace(
    /(?:^|[,;\s])(?:căn|can)\s*(?:số|so)?\s*\d+[a-z]?(?=$|[,;\s])/giu,
    " ",
  );
  text = text.replace(/(?:^|[,;\s])t\d{1,2}(?=$|[,;\s])/giu, " ");

  // Chuẩn hóa gạch chéo xung quanh số nhà/ngõ
  text = text.replace(/\s*\/\s*/g, "/");

  // Chuyển số nhà chưa rõ dạng "285/35/?" -> "Ngách 35, Ngõ 285" hoặc "279/?" -> "Ngõ 279"
  text = text.replace(/(\d+[a-z]?)\/(\d+[a-z]?)\/\?+(?=$|[\s,])/giu, "Ngách $2, Ngõ $1");
  text = text.replace(/(\d+[a-z]?)\/\?+(?=$|[\s,])/giu, "Ngõ $1");

  // Loại bỏ ký tự rác "/?" hoặc "?" còn sót lại
  text = text.replace(/\/\?+/g, "").replace(/\?+/g, " ");

  // Bỏ ký tự dư thừa
  text = text.replace(/[;|]+/g, ", ");
  return normalizeSpaces(text);
}

/**
 * Chuẩn hóa các từ viết tắt hành chính phổ biến tại Hà Nội.
 */
function expandAbbreviations(text: string): string {
  let out = text;
  // SN / S.N -> Số
  out = out.replace(/(?:^|(?<=,\s*))(?:sn|s\.n\.?)\s+(?=\d)/giu, "Số ");
  // Đ. -> Đường (tránh đụng tên riêng)
  out = out.replace(/(?:^|(?<=[\s,]))đ\.\s*/giu, "Đường ");
  // Q. -> Quận
  out = out.replace(/(?:^|(?<=[\s,]))q\.\s*/giu, "Quận ");
  // P. followed by non-digit (word) -> Phường (tránh đụng số phòng đã strip)
  out = out.replace(/(?:^|(?<=[\s,]))p\.\s*(?=[^\d\s,])/giu, "Phường ");
  // TP. / TP -> bỏ vì luôn ghép Hà Nội, Việt Nam ở cuối
  out = out.replace(/(?:^|,\s*)(?:tp\.?|thành phố)\s*hà nội\b/giu, "");
  out = out.replace(/(?:^|,\s*)(?:hà nội|ha noi|hn)(?:,\s*(?:việt nam|viet nam|vn))?\s*$/giu, "");
  out = out.replace(/(?:^|,\s*)(?:việt nam|viet nam|vn)\s*$/giu, "");
  return normalizeSpaces(out);
}

function stripStreetPrefix(street: string): string {
  return normalizeSpaces(
    street.replace(/^(?:đường|phố|duong|pho)\s+/iu, ""),
  );
}

function cleanDistrictSegment(
  segment: string,
  hintDistrict = "",
): {
  district: string;
  ward: string;
  remainder: string;
} {
  let ward = "";
  let district = "";
  const kept: string[] = [];
  const parts = segment
    .split(",")
    .map((p) => normalizeSpaces(p))
    .filter(Boolean);
  const hintFolded = foldForMatch(hintDistrict);

  // Phát hiện trước xem có phần sau nào chứa quận/huyện tường minh hoặc khớp quận không
  const explicitDistrictIndexes = new Set<number>();
  for (let i = 0; i < parts.length; i += 1) {
    if (/^(?:quận|quan|huyện|huyen|thị xã|thi xa)\s+/iu.test(parts[i])) {
      explicitDistrictIndexes.add(i);
    }
  }

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const folded = foldForMatch(part);
    if (/^(?:phường|phuong)\s+/i.test(part)) {
      ward = normalizeSpaces(part.replace(/^(?:phường|phuong)\s+/iu, ""));
      continue;
    }
    if (explicitDistrictIndexes.has(i)) {
      const stripped = normalizeSpaces(
        part.replace(/^(?:quận|quan|huyện|huyen|thị xã|thi xa)\s+/iu, ""),
      );
      district = findCanonicalDistrict(stripped) || stripped;
      continue;
    }
    const matchedDistrict = findCanonicalDistrict(part);
    if (matchedDistrict && folded.length <= foldForMatch(matchedDistrict).length + 6) {
      const matchedFolded = foldForMatch(matchedDistrict);
      const isAmbiguousFirstSegment =
        i === 0 &&
        ((hintFolded && matchedFolded !== hintFolded) ||
          explicitDistrictIndexes.size > 0 ||
          parts.length > 1);
      if (!isAmbiguousFirstSegment) {
        district = matchedDistrict;
        continue;
      }
    }
    kept.push(part);
  }

  return {
    district,
    ward,
    remainder: normalizeSpaces(kept.join(", ")),
  };
}

/**
 * Phân tách địa chỉ Hà Nội thành cấu trúc chuẩn (số nhà, ngách, ngõ, phố, phường, quận).
 */
export function parseVietnameseAddress(
  rawAddress?: string | null,
  districtHint?: string | null,
): ParsedVietnameseAddress {
  const raw = String(rawAddress || "").trim();
  const hintDistrict =
    findCanonicalDistrict(String(districtHint || "")) ||
    normalizeSpaces(String(districtHint || ""));

  if (!raw) {
    return {
      raw: "",
      cleaned: "",
      houseNumber: "",
      subAlley: "",
      alley: "",
      street: "",
      ward: "",
      district: hintDistrict,
      city: "Hà Nội",
    };
  }

  const expanded = expandAbbreviations(stripInternalNoise(raw));
  const { district: parsedDistrict, ward, remainder } = cleanDistrictSegment(
    expanded,
    hintDistrict,
  );
  const district = parsedDistrict || hintDistrict;

  let houseNumber = "";
  let subAlley = "";
  let alley = "";
  let street = remainder;

  // Dạng 1: 3 cấp gạch chéo — VD: "285/35/2 Đội Cấn" hoặc "235/23/22L Yên Hoà"
  const threeSlashMatch = remainder.match(
    /^(?:số\s+|so\s+)?(\d+[a-z]?)\/(\d+[a-z]?)\/(\d+[a-z]?)(?:-\d+[a-z]?)?\s+(.+)$/iu,
  );
  // Dạng 2: 2 cấp gạch chéo — VD: "12/45 Chùa Bộc" hoặc "2A/22-24 Văn Cao"
  const twoSlashMatch = !threeSlashMatch
    ? remainder.match(/^(?:số\s+|so\s+)?(\d+[a-z]?)\/(\d+[a-z]?)(?:-\d+[a-z]?)?\s+(.+)$/iu)
    : null;
  // Dạng 3a: "10A Ngõ 125/38 Nguyễn Ngọc Vũ" (số nhà + ngõ + ngõ/ngách gạch chéo + phố)
  const explicitAlleySlashMatch =
    !threeSlashMatch && !twoSlashMatch
      ? remainder.match(
          /^(?:(?:số|so)\s*)?(\d+[a-z]?)[,\s]+(?:ngõ|ngo)\s*(\d+[a-z]?)\/(\d+[a-z]?)(?:-\d+[a-z]?)?\s+(.+)$/iu,
        )
      : null;
  // Dạng 3b: từ khóa tường minh — VD: "Số 2, Ngách 35, Ngõ 285 Đội Cấn", "Ngõ 285 Đội Cấn", "Ngõ 1 Nghĩa Tân Số 16B20"
  const explicitMatch =
    !threeSlashMatch && !twoSlashMatch && !explicitAlleySlashMatch
      ? remainder.match(
          /^(?:(?:số|so)\s*(\d+[a-z]?)(?:-\d+[a-z]?)?[,\s]+)?(?:(?:ngách|ngach|hẻm|hem)\s*(\d+[a-z]?)[,\s]+)?(?:(?:ngõ|ngo)\s*(\d+[a-z]?)[,\s]+)(.+)$/iu,
        )
      : null;
  // Dạng 3c: ngõ đặt theo tên chữ — VD: "Ngõ Văn Minh/10" hoặc "Số 10 Ngõ Văn Minh"
  const namedAlleySlashMatch =
    !threeSlashMatch && !twoSlashMatch && !explicitAlleySlashMatch && !explicitMatch
      ? remainder.match(/^(?:ngõ|ngo)\s+([^/,]+)\/(\d+[a-z]?)(?:-\d+[a-z]?)?(?:\s*,\s*(.*))?$/iu)
      : null;
  // Dạng 4: số nhà mặt phố — VD: "173B Trường Chinh" hoặc "Số 173B Đường Trường Chinh"
  const streetHouseMatch =
    !threeSlashMatch &&
    !twoSlashMatch &&
    !explicitAlleySlashMatch &&
    !explicitMatch &&
    !namedAlleySlashMatch
      ? remainder.match(/^(?:số\s+|so\s+)?(\d+[a-z]?)(?:-\d+[a-z]?)?\s+(.+)$/iu)
      : null;

  if (threeSlashMatch) {
    alley = threeSlashMatch[1];
    subAlley = threeSlashMatch[2];
    houseNumber = threeSlashMatch[3];
    street = stripStreetPrefix(threeSlashMatch[4]);
  } else if (twoSlashMatch) {
    alley = twoSlashMatch[1];
    houseNumber = twoSlashMatch[2];
    street = stripStreetPrefix(twoSlashMatch[3]);
  } else if (explicitAlleySlashMatch) {
    houseNumber = explicitAlleySlashMatch[1] || "";
    alley = explicitAlleySlashMatch[2] || "";
    subAlley = explicitAlleySlashMatch[3] || "";
    street = stripStreetPrefix(explicitAlleySlashMatch[4]);
  } else if (explicitMatch) {
    houseNumber = explicitMatch[1] || "";
    subAlley = explicitMatch[2] || "";
    alley = explicitMatch[3] || "";
    let rawStreet = explicitMatch[4] || "";
    // Tách số nhà nằm cuối tên ngõ/phố — VD: "NGHĨA TÂN SỐ 16B20"
    if (!houseNumber) {
      const trailingHouse = rawStreet.match(/^(.+?)[,\s]+(?:số|so)\s*(\d+[a-z0-9-]*)$/iu);
      if (trailingHouse) {
        rawStreet = trailingHouse[1];
        houseNumber = trailingHouse[2];
      }
    }
    street = stripStreetPrefix(rawStreet);
  } else if (namedAlleySlashMatch) {
    houseNumber = namedAlleySlashMatch[2] || "";
    const namedAlley = normalizeSpaces(namedAlleySlashMatch[1]);
    const extraStreet = normalizeSpaces(namedAlleySlashMatch[3] || "");
    street = stripStreetPrefix(extraStreet || `Ngõ ${namedAlley}`);
  } else if (streetHouseMatch) {
    houseNumber = streetHouseMatch[1];
    street = stripStreetPrefix(streetHouseMatch[2]);
  } else {
    street = stripStreetPrefix(remainder);
  }

  return {
    raw,
    cleaned: remainder,
    houseNumber: normalizeSpaces(houseNumber),
    subAlley: normalizeSpaces(subAlley),
    alley: normalizeSpaces(alley),
    street: normalizeSpaces(street),
    ward: normalizeSpaces(ward),
    district: normalizeSpaces(district),
    city: "Hà Nội",
  };
}

/**
 * Tạo danh sách chuỗi query ưu tiên từ chi tiết nhất đến rộng hơn (fallback từng cấp)
 * để Geoapify đọc chính xác địa chỉ Hà Nội.
 */
export function buildGeocodeQueries(
  rawAddress?: string | null,
  districtHint?: string | null,
): GeocodeQueryCandidate[] {
  const parsed = parseVietnameseAddress(rawAddress, districtHint);
  const candidates: GeocodeQueryCandidate[] = [];
  const seen = new Set<string>();

  const suffixParts = [parsed.district, parsed.city, "Việt Nam"].filter(Boolean);
  const suffix = suffixParts.join(", ");

  const pushCandidate = (body: string, precision: ApartmentGeoPrecision) => {
    const cleanBody = normalizeSpaces(body);
    if (!cleanBody) return;
    const query = suffix ? `${cleanBody}, ${suffix}` : cleanBody;
    const key = foldForMatch(query);
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ query, precision });
  };

  const { houseNumber, subAlley, alley, street: rawStreet, ward, district } = parsed;
  const streetFolded = foldForMatch(rawStreet);
  const districtFolded = foldForMatch(district);
  const matchesOtherDistrictName =
    Boolean(streetFolded) &&
    KNOWN_HANOI_DISTRICTS.some(
      (d) => foldForMatch(d) === streetFolded && foldForMatch(d) !== districtFolded,
    );
  const street =
    matchesOtherDistrictName && !/^(?:phố|pho|đường|duong)\s+/iu.test(rawStreet)
      ? `Phố ${rawStreet}`
      : rawStreet;

  if (houseNumber && subAlley && alley && street) {
    // 1. Chuẩn đầy đủ: Số 2, Ngách 35, Ngõ 285 Đội Cấn, Ba Đình, Hà Nội, Việt Nam
    pushCandidate(
      `Số ${houseNumber}, Ngách ${subAlley}, Ngõ ${alley} ${street}`,
      "exact",
    );
    // 2. Cách đọc rút gọn: Số 2 285/35 Đội Cấn, Ba Đình, Hà Nội, Việt Nam
    pushCandidate(`Số ${houseNumber} ${alley}/${subAlley} ${street}`, "exact");
    // 3. Cấp ngách/ngõ
    pushCandidate(`Ngách ${subAlley}, Ngõ ${alley} ${street}`, "sub_alley");
    // 4. Cấp ngõ
    pushCandidate(`Ngõ ${alley} ${street}`, "alley");
    // 5. Cấp phố/phường
    pushCandidate(ward ? `${street}, Phường ${ward}` : street, "street");
    if (ward) pushCandidate(street, "street");
  } else if (houseNumber && alley && street) {
    pushCandidate(`Số ${houseNumber}, Ngõ ${alley} ${street}`, "exact");
    pushCandidate(`${alley}/${houseNumber} ${street}`, "exact");
    pushCandidate(`Ngõ ${alley} ${street}`, "alley");
    pushCandidate(ward ? `${street}, Phường ${ward}` : street, "street");
    if (ward) pushCandidate(street, "street");
  } else if (subAlley && alley && street) {
    pushCandidate(`Ngách ${subAlley}, Ngõ ${alley} ${street}`, "sub_alley");
    pushCandidate(`Ngõ ${alley} ${street}`, "alley");
    pushCandidate(ward ? `${street}, Phường ${ward}` : street, "street");
    if (ward) pushCandidate(street, "street");
  } else if (alley && street) {
    pushCandidate(`Ngõ ${alley} ${street}`, "alley");
    pushCandidate(ward ? `${street}, Phường ${ward}` : street, "street");
    if (ward) pushCandidate(street, "street");
  } else if (houseNumber && street) {
    pushCandidate(`${houseNumber} ${street}`, "exact");
    pushCandidate(`Số ${houseNumber} ${street}`, "exact");
    pushCandidate(ward ? `${street}, Phường ${ward}` : street, "street");
    if (ward) pushCandidate(street, "street");
  } else if (street) {
    pushCandidate(ward ? `${street}, Phường ${ward}` : street, "street");
    if (ward) pushCandidate(street, "street");
  } else if (ward) {
    pushCandidate(`Phường ${ward}`, "district");
  }

  // Fallback cuối cùng theo quận để tránh bỏ trống nếu địa chỉ quá mơ hồ
  if (district) {
    const distQuery = `${district}, ${parsed.city}, Việt Nam`;
    const key = foldForMatch(distQuery);
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push({ query: distQuery, precision: "district" });
    }
  }

  return candidates;
}
