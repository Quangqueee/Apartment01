/**
 * Bộ làm sạch & khử trùng ngữ nghĩa cho nội dung SEO căn hộ (dùng chung cho:
 *  - Pre-sanitize trước khi gửi tin thô sang Groq AI
 *  - Post-sanitize output AI (seoTitle, seoDescription, description, highlights)
 *  - Hiển thị công khai trên trang so sánh, chi tiết căn hộ, proposal, CTV share kit, JSON-LD
 *    -> tự sửa sạch luôn cả các căn hộ cũ đã đăng trước đó mà không cần chạy lại AI).
 */

const VN_PHONE_RE = /(?:\+?84|0)(?:[\s.\-()]*\d){8,10}\b/g;

const VI_WORD_END = "(?![a-zA-ZÀ-ỹĐđ0-9])";

// Dòng chứa thông tin nội bộ / hoa hồng / mã nguồn / SĐT / mật khẩu cửa
// Chạy trên chuỗi đã bỏ dấu (`foldVi`) để `\b` chính xác 100% với mọi ký tự tiếng Việt (đ, ộ, ế, ể, ử...).
const SENSITIVE_LINE_FOLDED_PATTERNS: RegExp[] = [
  // Hoa hồng, HH, cắt phí, back khách, chiết khấu
  /(?:^|[\s(*\-•✓:[\]])(?:hoa\s*hong|h\.?h\s*[:=\-]|\bhh\b(?:\s*ctv|\s*sale|\s*\d|\s*:|\s*-)|\bback\s*(?:khach|\d)|\bcat\s*phi\b|\bphi\s*moi\s*gioi\b|\bchiet\s*khau\s*(?:ctv|sale|moi\s*gioi|\d))/,
  // Mẫu hoa hồng đặc trưng BĐS VN: "50%/12th", "40% / 6 tháng", "100% TĐ", "100% tiến độ", "50% 2,3c1"
  /\b\d{1,3}\s*%\s*(?:\/\s*\d{1,2}\s*(?:th(?:ang)?|t|nam)\b|(?:td|tien\s*do)\b|\d(?:[.,]\d)*\s*c\s*\d\b)/,
  // Mã nguồn / mã nội bộ / mật khẩu cửa / pass cửa / số phòng cụ thể
  /(?:^|[\s\-•✓:*[\]])(?:ma\s*nguon|ma\s*noi\s*bo|ma\s*can\s*noi\s*bo|pass\s*cua|mat\s*khau\s*cua|so\s*phong\s*cu\s*the)\b/,
  // Dòng liên hệ chủ nhà / SĐT / Zalo
  /(?:^|[\s\-•✓:*[\]])(?:sdt\b|so\s*dien\s*thoai\b|hotline\b|zalo\b|lien\s*he\s*chu\b|call\s*chu\b|goi\s*chu\b|chu\s*nha\s*:)/,
  // Dòng nhãn raw chỉ dùng nội bộ khi gửi cho AI
  /^\s*(?:[-•*+]\s*)?(?:ten\s*phong|ma\s*nguon|hoa\s*hong|hh|dia\s*chi\s*(?:full|chinh\s*xac|chi\s*tiet)|sdt(?:\s*chu\s*nha)?|so\s*dien\s*thoai(?:\s*chu\s*nha)?)\s*:/,
];

// Cụm hoa hồng/mã nguồn xen giữa một câu văn prose (VD: "...giá 8tr/tháng, hoa hồng 50%/12th.")
const INLINE_COMMISSION_PATTERNS: RegExp[] = [
  /\s*[\(\[]\s*(?:hoa\s*h[oồ]ng|hh|c[aắ]t\s*ph[ií]|back\s*kh[aá]ch|m[aã]\s*ngu[oồ]n)[^\)\]]*[\)\]]/gi,
  /(?:^|[,;·|–—\-]\s*|\s+)(?:hoa\s*h[oồ]ng|hh(?:\s*(?:ctv|sale)|(?=\s*[:=\-\d]))|ph[ií]\s*m[oô]i\s*gi[oớ]i|c[aắ]t\s*ph[ií])\s*[:=\-]?\s*(?:h[aấ]p\s*d[aẫ]n\s*)?(?:[^.,;\n|·–—\-]|[-–—](?=\s*\d)){0,60}/gi,
  new RegExp(
    `(?:^|[,;·|–—\\-]\\s*|\\s+)\\d{1,3}\\s*%\\s*(?:\\/\\s*\\d{1,2}\\s*(?:th(?:[aá]ng)?|t|n[aă]m)${VI_WORD_END}|(?:t[đd]|ti[eế]n\\s*[đd][oộ])${VI_WORD_END}|\\d(?:[.,]\\d)*\\s*c\\s*\\d${VI_WORD_END})(?:\\s*[-–—,]\\s*\\d{1,3}\\s*%\\s*(?:\\/\\s*\\d{1,2}\\s*(?:th(?:[aá]ng)?|t|n[aă]m)${VI_WORD_END}|(?:t[đd]|ti[eế]n\\s*[đd][oộ])${VI_WORD_END}|\\d(?:[.,]\\d)*\\s*c\\s*\\d${VI_WORD_END}))*`,
    "gi",
  ),
  /(?:^|[,;·|–—\-]\s*|\s+)m[aã]\s*(?:ngu[oồ]n|n[oộ]i\s*b[oộ])\s*[:=\-]?\s*[A-ZÀ-ỸĐ0-9._\-\s]{2,28}(?=[.,;\n)|]|$)/gi,
];

const STOP_WORDS = new Set([
  "cho",
  "phep",
  "duoc",
  "co",
  "va",
  "voi",
  "la",
  "rat",
  "cac",
  "cua",
  "tai",
  "o",
  "trong",
  "ngoai",
  "den",
  "ra",
  "vao",
  "ngay",
  "don",
  "xach",
  "vali",
  "de",
  "tot",
  "dep",
  "cao",
  "san",
  "hop",
  "ly",
  "tu",
  "khi",
  "can",
  "ho",
  "phong",
  "nha",
]);

function foldVi(text: string): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase();
}

function normalizeForCompare(text: string): string {
  return foldVi(text)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeSemantic(text: string): Set<string> {
  const words = normalizeForCompare(text)
    .split(" ")
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const w of a) {
    if (b.has(w)) shared += 1;
  }
  const union = a.size + b.size - shared;
  return union > 0 ? shared / union : 0;
}

/** Kiểm tra 1 dòng có chứa thông tin nội bộ (hoa hồng, mã nguồn, SĐT, pass cửa...) hay không. */
export function isSensitiveSeoLine(line: string): boolean {
  const trimmed = String(line || "").trim();
  if (!trimmed) return false;
  if (VN_PHONE_RE.test(trimmed)) {
    VN_PHONE_RE.lastIndex = 0;
    return true;
  }
  VN_PHONE_RE.lastIndex = 0;
  const folded = foldVi(trimmed);
  return SENSITIVE_LINE_FOLDED_PATTERNS.some((re) => re.test(folded));
}

function stripInlineSensitive(text: string): string {
  let out = String(text || "").replace(VN_PHONE_RE, "");
  for (const re of INLINE_COMMISSION_PATTERNS) {
    out = out.replace(re, "");
  }
  // Dọn dấu câu lơ lửng sau khi cắt cụm nội bộ
  out = out
    .replace(/\(\s*\)/g, "")
    .replace(/\[\s*\]/g, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/([,;])\s*([.,;])/g, "$2")
    .replace(/([|·])\s*([|·])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[,;·|–—\-\s]+/, "")
    .trim();
  return out;
}

/**
 * Làm sạch tin thô TRƯỚC khi gửi sang Groq AI để LLM không bao giờ nhìn thấy
 * hoa hồng, mã nguồn nội bộ, SĐT chủ nhà, tên phòng cụ thể hay pass cửa.
 */
export function sanitizeInputForSeoAi(rawText?: string | null): string {
  if (!rawText) return "";
  const lines = String(rawText).replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (kept.length > 0 && kept[kept.length - 1] !== "") kept.push("");
      continue;
    }
    if (
      /^\s*(?:[-•*+]\s*)?(?:t[eê]n\s*ph[oò]ng|m[aã]\s*ngu[oồ]n|hoa\s*h[oồ]ng|hh|[đd][iị]a\s*ch[iỉ]\s*(?:full|ch[ií]nh\s*x[aá]c|chi\s*ti[eế]t)|s[đd]t(?:\s*ch[uủ]\s*nh[aà])?|s[oố]\s*[đd]i[eệ]n\s*tho[aạ]i(?:\s*ch[uủ]\s*nh[aà])?)\s*:/i.test(
        trimmed,
      )
    ) {
      continue;
    }
    if (isSensitiveSeoLine(trimmed)) {
      continue;
    }
    // Bỏ mã viết tắt hoa hồng/cọc kiểu "50% 2,3c1, 100% TĐ 1c1"
    const cleaned = stripInlineSensitive(trimmed)
      .replace(/\b\d+(?:[.,]\d+)?\s*c\s*\d\b/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (cleaned) kept.push(cleaned);
  }

  while (kept.length > 0 && kept[kept.length - 1] === "") kept.pop();
  return kept.join("\n").trim();
}

/**
 * Chuẩn hóa địa chỉ hiển thị công khai từ địa chỉ chính xác:
 *  - Bỏ SĐT, số phòng/tầng ở cuối, số nhà đầu chuỗi (`Số nhà`, `Số`, `SN`, `\d+[a-zA-Z]?`)
 *  - Bỏ mọi tầng ngách/hẻm/kiệt và ngõ có nhiều cấp xoẹt (`Ngõ 213/29/4`, `Ngõ 213/29`, `92/31/2D`)
 *  - Giữ lại tối đa `Ngõ <số> <Tên phố>` nếu chỉ có 1 cấp ngõ đơn không lồng ngách/xoẹt; ngược lại chỉ giữ tên phố/khu vực.
 */
export function sanitizeDisplayAddressFromExact(rawAddress?: string | null): string {
  let work = String(rawAddress || "")
    .replace(/[⁄∕]/g, "/")
    .replace(VN_PHONE_RE, "")
    .trim();
  if (!work) return "";

  // Bỏ số phòng / tầng ở cuối chuỗi (hỗ trợ cả tiếng Việt có dấu như "- P.302, Tầng 3")
  let prev = "";
  while (work !== prev) {
    prev = work;
    work = work
      .replace(
        /\s*[-–—,:|]\s*(?:p\.?\s*[\p{L}]?\d[\p{L}0-9./\-]*|ph[oò]ng\s+[\p{L}0-9./\-]+|t[aầ]ng\s+[\p{L}0-9./\-]+(?:\s+(?:tum|th[uư][oợ]ng))?)\s*$/iu,
        "",
      )
      .trim();
  }
  if (!work) return "";

  // Bỏ số nhà gắn sau "Mặt phố 273 ..." nếu có
  work = work.replace(
    /^(m[aặ]t\s*ph[oố]\s+)\d+[a-zA-Z]?\s+(?!pn\b|wc\b|m2\b|m²\b|tr\b|tri[eệ]u\b|th[aá]ng\b|t[aầ]ng\b|ph[oò]ng\b)/i,
    "$1",
  );

  // Vòng lặp hội tụ có giới hạn để xử lý mọi thứ tự giữa số nhà, ngách/hẻm/kiệt và ngõ lồng nhau
  let hadSubAlley = false;
  for (let i = 0; i < 6; i += 1) {
    const beforeIter = work;

    // 1. Bỏ số nhà / chuỗi xoẹt ở đầu (VD: "273 Tôn Đức Thắng", "Số 15B Phố Huế", "92/31/2D Nguyễn Khánh Toàn", "Số 4 Giáp Nhị")
    if (!/^(?:m[aặ]t\s*ph[oố]|khu|chung\s*c[uư]|vinhomes|t[oò]a)(?![a-zA-ZÀ-ỹĐđ0-9])/i.test(work)) {
      work = work
        .replace(
          /^(?:(?:s[oố]\s*nh[aà]|s[oố]|sn|nh[aà](?:\s*s[oố])?)\s*\.?\s*)?(?:\d+[a-zA-Z]?|\?)(?:\s*\/\s*[\da-zA-Z?]+)*(?:\s*[-–]\s*\d+[a-zA-Z]?)?(?:\s*(?:[,.\s]\s*)+|$)/i,
          "",
        )
        .replace(/^[,.\-\s]+/, "")
        .trim();
    }

    // 2. Bỏ các tầng ngách/hẻm/kiệt ở đầu
    if (/^(?:ng[aá]ch|h[eẻ]m|ki[eệ]t)(?![a-zA-ZÀ-ỹĐđ0-9])/i.test(work)) {
      hadSubAlley = true;
      work = work
        .replace(
          /^(?:ng[aá]ch|h[eẻ]m|ki[eệ]t)\s+[\da-zA-Z?]+(?:\s*\/\s*[\da-zA-Z?]+)*(?:\s*(?:[,.\s]\s*)+|$)/i,
          "",
        )
        .replace(/^[,.\-\s]+/, "")
        .trim();
    }

    // 3. Xử lý ngõ ở đầu
    if (/^ng[oõ](?![a-zA-ZÀ-ỹĐđ0-9])/i.test(work)) {
      if (hadSubAlley) {
        // Sau ngách/hẻm/kiệt, bỏ luôn ngõ đứng sau (VD: "Ngách 29/4 Ngõ 213 Giáp Nhị" -> "Giáp Nhị")
        work = work
          .replace(
            /^ng[oõ]\s+[\da-zA-Z?]+(?:\s*\/\s*[\da-zA-Z?]+)*(?:\s*(?:[,.\s]\s*)+|$)/i,
            "",
          )
          .replace(/^[,.\-\s]+/, "")
          .trim();
      } else if (/^ng[oõ]\s+[\da-zA-Z?]+\s*\//i.test(work)) {
        // Ngõ có chuỗi xoẹt (VD: "Ngõ 213/29/4 Giáp Nhị", "Ngõ 213/29, Số 4 Giáp Nhị") -> bỏ toàn bộ ngõ lồng
        work = work
          .replace(
            /^ng[oõ]\s+[\da-zA-Z?]+(?:\s*\/\s*[\da-zA-Z?]+)+(?:\s*(?:[,.\s]\s*)+|$)/i,
            "",
          )
          .replace(/^[,.\-\s]+/, "")
          .trim();
      } else if (/^ng[oõ]\s+[\da-zA-Z?]+[\s,.\-]+(?:ng[aá]ch|h[eẻ]m|ki[eệ]t)(?![a-zA-ZÀ-ỹĐđ0-9])/i.test(work)) {
        // Ngõ theo sau bởi ngách/hẻm/kiệt (VD: "Ngõ 213, Ngách 29, Số 4 Giáp Nhị") -> bỏ ngõ, vòng lặp tiếp bỏ ngách & số nhà
        work = work
          .replace(
            /^ng[oõ]\s+[\da-zA-Z?]+(?:\s*(?:[,.\s]\s*)+|$)/i,
            "",
          )
          .replace(/^[,.\-\s]+/, "")
          .trim();
      } else {
        // Ngõ 1 cấp đơn: nếu có số nhà phía sau "Ngõ 68" thì bỏ số nhà, giữ "Ngõ 68 <Phố>"
        work = work
          .replace(
            /^(ng[oõ]\s+\d+[a-zA-Z]?)(?:\s*,\s*|\s+)(?:s[oố]\s*nh[aà]|s[oố]|sn|nh[aà](?:\s*s[oố])?)\s*\.?\s*\d+[a-zA-Z]?(?:\s*\/\s*[\da-zA-Z?]+)*(?:\s*(?:[,.\s]\s*)+|$)/i,
            "$1 ",
          )
          .trim();
      }
    }

    if (work === beforeIter) break;
  }

  work = work
    .replace(/\/\?+/g, "")
    .replace(/^\?+\s*/, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^[,.\-\s]+|[,.\-\s]+$/g, "");

  if (work.replace(/[^a-zA-ZÀ-ỹĐđ]/g, "").length < 4) {
    return "";
  }
  return work;
}

/**
 * Che địa chỉ chính xác (số nhà, ngách/hẻm/kiệt, ngõ lồng nhiều cấp) xuất hiện ở đầu hoặc giữa tiêu đề công khai.
 * Đảm bảo tính bất biến (idempotent) và không cắt các thông số căn hộ hợp lệ (45m², 2PN/1WC, 10tr/tháng, 50%).
 */
export function maskPublicAddressInText(
  text?: string | null,
  district?: string | null,
  exactAddress?: string | null,
): string {
  let out = String(text || "").replace(/[⁄∕]/g, "/").trim();
  if (!out) return "";

  const cleanDistrict = String(district || "").trim();
  const rawExact = String(exactAddress || "").replace(/[⁄∕]/g, "/").trim();
  if (rawExact) {
    const safeExact = sanitizeDisplayAddressFromExact(rawExact) || cleanDistrict;
    const escapedExact = rawExact
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/\s+/g, "\\s+");
    out = out.replace(new RegExp(escapedExact, "gi"), safeExact);
  }

  if (
    /^(?:(?:s[oố]\s*nh[aà]|s[oố]|sn|nh[aà](?:\s*s[oố])?)\s*\.?\s*\d|(?:ng[aá]ch|h[eẻ]m|ki[eệ]t)\s+[\da-zA-Z?]|ng[oõ]\s+\d+[a-zA-Z]?\s*\/|\d+[a-zA-Z]?(?:\s*\/\s*[\da-zA-Z?]+)+\s|\d+[a-zA-Z]?\s+(?!pn\b|wc\b|m2\b|m²\b|tr\b|tri[eệ]u\b|th[aá]ng\b|t[aầ]ng\b|ph[oò]ng\b|%|ng[uủ]\b|kh[aá]ch\b|c[aă]n\b|km\b|ph[uú]t\b|gi[oờ]\b))/i.test(
      out,
    )
  ) {
    const cleanedStart = sanitizeDisplayAddressFromExact(out);
    if (cleanedStart) {
      out = cleanedStart;
    }
  }

  out = out
    .replace(
      /(?:^|(?<=[\s,;(\-–—]))(?:s[oố]\s*nh[aà]|s[oố]|sn)\s*\.?\s*\d+[a-zA-Z]?(?:\s*[\/\-]\s*[\da-zA-Z?]+)*(?![a-zA-ZÀ-ỹĐđ0-9])(?!\s*(?:pn|wc|m2|m²|tr|tri[eệ]u|th[aá]ng|%|ng[uủ]|ph[oò]ng)\b)/gi,
      "",
    )
    .replace(
      /(?:^|(?<=[\s,;(\-–—]))ng[oõ]\s+[\da-zA-Z?/]+(?:\s*,?\s*(?:ng[aá]ch|h[eẻ]m|ki[eệ]t)\s+[\da-zA-Z?/]+)+/gi,
      "",
    )
    .replace(
      /(?:^|(?<=[\s,;(\-–—]))(?:ng[aá]ch|h[eẻ]m|ki[eệ]t)\s+[\da-zA-Z?/]+(?:\s*,?\s*ng[oõ]\s+[\da-zA-Z?/]+)?/gi,
      "",
    )
    .replace(
      /(?:^|(?<=[\s,;(\-–—]))ng[oõ]\s+\d+[a-zA-Z]?(?:\s*\/\s*[\da-zA-Z?]+)+/gi,
      "",
    )
    .replace(
      /\b\d+[a-zA-Z]?(?:\s*\/\s*[\da-zA-Z?]+)+\b(?!\s*(?:pn|wc|m2|m²|tr|tri[eệ]u|th[aá]ng|%))/gi,
      "",
    )
    .replace(
      /((?:^|(?<=[\s,;(\-–—]))(?:t[aạ]i|[oở]|g[aầ]n|[đd][iị]a\s*ch[iỉ]|khu\s*v[uự]c|m[aặ]t\s*ph[oố]|ph[oố]|[đd][uư][oờ]ng)\s+)\d+[a-zA-Z]?\s+(?!pn\b|wc\b|m2\b|m²\b|m\b|km\b|ph[uú]t\b|gi[oờ]\b|tr\b|tri[eệ]u\b|th[aá]ng\b|t[aầ]ng\b|ph[oò]ng\b|ng[uủ]\b|%)/gi,
      "$1",
    );

  return out
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/([,;])\s*([.,;])+/g, "$2")
    .replace(/(t[aạ]i|[oở]|khu\s*v[uự]c)\s*,\s*/gi, "$1 ")
    .replace(/\s{2,}/g, " ")
    .replace(/^[,.\-–—\s]+|[,.\-–—\s]+$/g, "")
    .trim();
}

/**
 * Tạo chuỗi vị trí công khai an toàn cho prompt AI (KHÔNG lộ số nhà cụ thể hay tên phòng).
 * Ưu tiên `title` (địa chỉ hiển thị đã làm sạch) thay vì `address` nội bộ.
 */
export function buildPublicLocationForSeo(
  title?: string | null,
  address?: string | null,
  district?: string | null,
): string {
  const cleanDistrict = String(district || "").trim();
  const base = String(title || "").trim() || String(address || "").trim();
  if (!base) return cleanDistrict ? `${cleanDistrict}, Hà Nội` : "Hà Nội";

  const work = sanitizeDisplayAddressFromExact(base);
  if (!work) return cleanDistrict ? `${cleanDistrict}, Hà Nội` : "Hà Nội";
  return work;
}

/**
 * Làm sạch văn bản / Markdown SEO do AI sinh ra:
 *  - Xóa mọi dòng/bullet/cụm hoa hồng, mã nguồn nội bộ, SĐT, pass cửa
 *  - Khử các bullet trùng lặp trong cùng một mục `## ...`
 *  - Giữ nguyên cấu trúc Markdown H2, bullet points và các % hợp lệ (VD: "100% ánh sáng tự nhiên", "VAT 10%")
 */
export function stripSensitiveSeoText(text?: string | null): string {
  if (!text) return "";
  const lines = String(text)
    .replace(/\r\n/g, "\n")
    .replace(/^[ \t]+/gm, "")
    .split("\n");

  const result: string[] = [];
  let sectionBulletNorms = new Set<string>();
  let sectionBulletTokens: Set<string>[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (result.length > 0 && result[result.length - 1] !== "") {
        result.push("");
      }
      continue;
    }

    if (/^#{1,4}\s+/.test(trimmed)) {
      sectionBulletNorms = new Set();
      sectionBulletTokens = [];
      result.push(trimmed);
      continue;
    }

    const bulletMatch = /^([-*•✓])\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      const body = bulletMatch[2].trim();
      if (isSensitiveSeoLine(body)) continue;
      const cleanedBody = stripInlineSensitive(body);
      if (cleanedBody.length < 3) continue;
      // Bỏ bullet bị rỗng sau dấu ':' (VD: "- Hoa hồng:")
      if (/^[^:]{1,30}:\s*$/.test(cleanedBody)) continue;

      const norm = normalizeForCompare(cleanedBody);
      const toks = tokenizeSemantic(cleanedBody);
      const isDupBullet =
        sectionBulletNorms.has(norm) ||
        (toks.size >= 3 &&
          sectionBulletTokens.some((prev) => jaccardSimilarity(prev, toks) >= 0.78));
      if (isDupBullet) continue;

      sectionBulletNorms.add(norm);
      sectionBulletTokens.push(toks);
      result.push(`- ${cleanedBody}`);
      continue;
    }

    // Dòng đoạn văn prose: tách theo câu để bỏ đúng câu lỡ nhắc hoa hồng, giữ lại các câu đẹp khác
    if (isSensitiveSeoLine(trimmed)) {
      const sentences = trimmed
        .split(/(?<=[.!?])\s+/)
        .map((s) => (isSensitiveSeoLine(s) ? stripInlineSensitive(s) : s))
        .filter((s) => s.length >= 8 && !isSensitiveSeoLine(s));
      if (sentences.length > 0) {
        result.push(sentences.join(" ").trim());
      }
      continue;
    }

    const cleanedLine = stripInlineSensitive(trimmed);
    if (cleanedLine) result.push(cleanedLine);
  }

  while (result.length > 0 && result[result.length - 1] === "") {
    result.pop();
  }
  return result.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Làm sạch `seoTitle` và sửa lỗi lặp tên quận nhiều lần (VD: "tại Đống Đa, Đống Đa", "Quận Cầu Giấy - Quận Cầu Giấy", "Cầu Giấy tại Quận Cầu Giấy"). */
export function cleanSeoTitle(title?: string | null, district?: string | null): string {
  let out = stripInlineSensitive(String(title || "").replace(/\s+/g, " ").trim());
  const dist = String(district || "").trim();
  if (dist) {
    const escaped = dist.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const dupSepRe = new RegExp(
      `((?:qu[aậ]n\\s+)?${escaped}(?:\\s+district)?)\\s*(?:,|[-–—|])\\s*(?:qu[aậ]n\\s+)?${escaped}(?:\\s+district)?`,
      "gi",
    );
    const dupPrepRe = new RegExp(
      `(?<!(?:ng[oõ]\\s+\\d+[a-z]?|ph[oố]|[đd][uư][oờ]ng)\\s)(?:qu[aậ]n\\s+)?${escaped}\\s+((?:t[aạ]i|[oở]|in)\\s+(?:qu[aậ]n\\s+)?${escaped}(?:\\s+district)?)`,
      "gi",
    );
    let prev = "";
    while (out !== prev) {
      prev = out;
      out = out.replace(dupSepRe, "$1").replace(dupPrepRe, "$1");
    }
  }
  return out.replace(/[\s,–—\-|]+$/, "").trim();
}

type HighlightTopic = "pet" | "lake_view" | "full_furniture" | "free_hours" | null;

const NEGATIVE_PET_RE =
  /\b(?:khong|ko|k|kh|cam|mien|no|not)\s*(?:nhan|nuoi|cho\s*nuoi|cho\s*phep)?\s*(?:pet|thu\s*cung|cho\s*meo|cho|meo)\b/;
const POSITIVE_PET_RE =
  /\b(?:thu\s*cung|nuoi\s*pet|nhan\s*pet|cho\s*pet|(?:ho\s*tro|chap\s*nhan|than\s*thien(?:\s*voi)?)\s*pet|pet\s*(?:friendly|nho|ok|duoc)|cho\s*meo|nuoi\s*cho|nuoi\s*meo)\b/;
const GENERIC_PET_ONLY_RE =
  /^(?:co\s*)?(?:duoc\s*)?(?:cho\s*phep\s*)?(?:chap\s*nhan\s*)?(?:ho\s*tro\s*)?(?:nhan\s*)?(?:nuoi\s*)?(?:thu\s*cung|pet|cho\s*meo)(?:\s*friendly|\s*ok)?$/;

const LAKE_VIEW_RE =
  /\b(?:view\s*(?:(?:truc\s*dien|toan\s*canh|thang|ra|huong|dep|thoang|goc|cuc\s*dep)\s*)*ho|tam\s*nhin\s*(?:(?:ra|thang|huong|truc\s*dien|toan\s*canh)\s*)*ho|nhin\s*(?:(?:ra|thang|truc\s*dien|toan\s*canh)\s*)*ho|huong\s*(?:ra\s*)?ho|lake\s*view)\b(?!\s*(?:tro|khau|gia\s*dinh))/;
const GENERIC_LAKE_VIEW_ONLY_RE =
  /^(?:co\s*)?(?:view\s*ho|tam\s*nhin\s*ho|nhin\s*ra\s*ho|lake\s*view)(?:\s*dep|\s*thoang)?$/;

const FULL_FURNITURE_RE =
  /\b(?:full\s*(?:noi\s*that|do)|noi\s*that\s*(?:full|day\s*du)|day\s*du\s*(?:noi\s*that|do\s*dung|tien\s*nghi\s*co\s*ban))\b/;
const GENERIC_FULL_FURNITURE_ONLY_RE =
  /^(?:can\s*ho\s*)?(?:trang\s*bi\s*)?(?:full\s*(?:noi\s*that|do)|noi\s*that\s*(?:full\s*do|full|day\s*du|co\s*ban)|day\s*du\s*(?:noi\s*that|do))(?:\s*(?:hien\s*dai|moi|dep|cao\s*cap|tien\s*nghi))?(?:\s*(?:don|chi\s*viec|xach\s*vali|san\s*sang)?\s*vao\s*o\s*ngay)?$/;

const FREE_HOURS_RE =
  /\b(?:gio\s*giac\s*tu\s*do|tu\s*do\s*gio\s*giac)\b/;

function classifyHighlightTopic(norm: string): HighlightTopic {
  if (POSITIVE_PET_RE.test(norm) && !NEGATIVE_PET_RE.test(norm)) {
    return "pet";
  }
  if (LAKE_VIEW_RE.test(norm)) {
    return "lake_view";
  }
  if (FULL_FURNITURE_RE.test(norm) && GENERIC_FULL_FURNITURE_ONLY_RE.test(norm)) {
    return "full_furniture";
  }
  if (FREE_HOURS_RE.test(norm) && norm.split(" ").length <= 7) {
    return "free_hours";
  }
  return null;
}

function isSpecificPetText(norm: string): boolean {
  return !GENERIC_PET_ONLY_RE.test(norm) && norm.split(" ").length >= 3;
}

function isSpecificLakeViewText(norm: string): boolean {
  return !GENERIC_LAKE_VIEW_ONLY_RE.test(norm) && norm.split(" ").length >= 3;
}

function cleanHighlightItem(raw: string): string {
  const s = stripInlineSensitive(
    String(raw || "")
      .replace(/^[\s\-•*✓✔▪►➤+]+/, "")
      .replace(/\s+/g, " ")
      .replace(/[.;,]+$/, "")
      .trim(),
  );
  if (!s) return "";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export interface DedupeHighlightsOptions {
  tags?: string[] | null;
  /**
   * - `true` (dùng khi HIỂN THỊ trên web: so sánh, chi tiết, proposal): gộp tag `pet_friendly` / `lake_view`
   *   cùng `aiContent.highlights` nhưng chỉ giữ **1 dòng duy nhất** (ưu tiên câu chi tiết hơn, VD
   *   "Chấp nhận nuôi pet và xe điện (check trước)" thay vì hiện cả 2 dòng!).
   * - `false` (dùng khi LƯU `aiContent.highlights` mới từ AI): khử trùng trong chính mảng highlights
   *   và bỏ câu generic lặp lại tag đã tích sẵn (`Cho phép nuôi pet` nếu đã có tag `pet_friendly`).
   */
  includeTagLabels?: boolean;
  maxItems?: number;
}

export function dedupeApartmentHighlights(
  rawHighlights?: unknown[] | null,
  options: DedupeHighlightsOptions = {},
): string[] {
  const { tags = [], includeTagLabels = false, maxItems } = options;
  const tagSet = new Set(Array.isArray(tags) ? tags : []);
  const hasPetTag = tagSet.has("pet_friendly");
  const hasLakeTag = tagSet.has("lake_view");

  const cleanedInputs: string[] = [];
  for (const item of Array.isArray(rawHighlights) ? rawHighlights : []) {
    if (typeof item !== "string") continue;
    if (isSensitiveSeoLine(item)) continue;
    const cleaned = cleanHighlightItem(item);
    if (cleaned.length < 3 || isSensitiveSeoLine(cleaned)) continue;
    cleanedInputs.push(cleaned);
  }

  type Entry = {
    text: string;
    norm: string;
    tokens: Set<string>;
    topic: HighlightTopic;
    fromTag: boolean;
  };

  const kept: Entry[] = [];

  const upsertEntry = (text: string, fromTag: boolean) => {
    const norm = normalizeForCompare(text);
    if (!norm) return;
    const tokens = tokenizeSemantic(text);
    const topic = classifyHighlightTopic(norm);

    // Khi lưu output AI (includeTagLabels=false): nếu user đã bật tag `pet_friendly` / `lake_view`
    // mà AI chỉ viết câu chung chung lặp lại tag -> bỏ để nhường chỗ cho điểm nổi bật thực chất.
    if (!includeTagLabels && !fromTag) {
      if (topic === "pet" && hasPetTag && !isSpecificPetText(norm)) return;
      if (topic === "lake_view" && hasLakeTag && !isSpecificLakeViewText(norm)) return;
    }

    // 1. Trùng cùng nhóm chủ đề (pet / lake_view / full_furniture / free_hours)
    if (topic) {
      const sameIdx = kept.findIndex((e) => e.topic === topic);
      if (sameIdx >= 0) {
        const prev = kept[sameIdx];
        if (topic === "pet") {
          const prevRich = !prev.fromTag && isSpecificPetText(prev.norm);
          const curRich = !fromTag && isSpecificPetText(norm);
          // Ưu tiên câu có điều kiện/chi tiết hơn (VD: "Chấp nhận nuôi pet và xe điện (check trước)")
          if (curRich && !prevRich) {
            kept[sameIdx] = { text, norm, tokens, topic, fromTag };
          } else if (curRich && prevRich && text.length > prev.text.length + 4) {
            kept[sameIdx] = { text, norm, tokens, topic, fromTag };
          }
          // Nếu cả 2 đều generic -> giữ bản nhãn chuẩn ("Cho phép thú cưng")
          return;
        }
        if (topic === "lake_view") {
          const prevRich = !prev.fromTag && isSpecificLakeViewText(prev.norm);
          const curRich = !fromTag && isSpecificLakeViewText(norm);
          if (curRich && !prevRich) {
            kept[sameIdx] = { text, norm, tokens, topic, fromTag };
          }
          return;
        }
        // full_furniture / free_hours -> giữ câu rõ hơn, bỏ câu lặp
        if (text.length > prev.text.length + 6) {
          kept[sameIdx] = { text, norm, tokens, topic, fromTag };
        }
        return;
      }
    }

    // 2. Trùng chính xác / bao hàm chuỗi / trùng từ khóa ngữ nghĩa cao (Jaccard >= 0.65)
    for (let i = 0; i < kept.length; i += 1) {
      const prev = kept[i];
      if (prev.norm === norm) return;
      if (
        (prev.norm.length >= 10 && norm.includes(prev.norm)) ||
        (norm.length >= 10 && prev.norm.includes(norm))
      ) {
        if (!prev.fromTag && text.length > prev.text.length) {
          kept[i] = { text, norm, tokens, topic, fromTag };
        }
        return;
      }
      if (
        prev.tokens.size >= 2 &&
        tokens.size >= 2 &&
        jaccardSimilarity(prev.tokens, tokens) >= 0.65
      ) {
        if (!prev.fromTag && text.length > prev.text.length + 4) {
          kept[i] = { text, norm, tokens, topic, fromTag };
        }
        return;
      }
    }

    kept.push({ text, norm, tokens, topic, fromTag });
  };

  if (includeTagLabels) {
    if (hasPetTag) upsertEntry("Cho phép thú cưng", true);
    if (hasLakeTag) upsertEntry("Tầm nhìn hồ", true);
  }

  for (const text of cleanedInputs) {
    upsertEntry(text, false);
  }

  const out = kept.map((e) => e.text);
  return typeof maxItems === "number" && maxItems > 0 ? out.slice(0, maxItems) : out;
}
