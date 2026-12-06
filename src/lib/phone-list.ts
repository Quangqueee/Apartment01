/**
 * Tiện ích chuẩn hóa & kiểm tra danh sách nhiều SĐT liên lạc cho 1 căn hộ.
 * Lưu trữ dạng chuỗi phân tách bởi dấu phẩy (", ") để tương thích ngược 100%
 * với dữ liệu cũ, tìm kiếm searchKeywords và thông báo Telegram.
 */

export const MAX_CONTACT_PHONES = 5;
export const MAX_PHONE_LIST_LENGTH = 150;

const SINGLE_PHONE_CHARS_REGEX = /^[0-9+(). \-]{8,24}$/;

/** Tách chuỗi SĐT (hỗ trợ dấu phẩy, chấm phẩy, gạch chéo, gạch đứng hoặc xuống dòng). */
export function parsePhoneList(raw?: string | null): string[] {
  if (!raw) return [];
  return String(raw)
    .split(/[,;/|\n]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Chuẩn hóa key để tránh trùng lặp SĐT (chỉ giữ chữ số và dấu + đầu). */
function phoneDedupKey(phone: string): string {
  return phone.replace(/[^0-9+]/g, "").toLowerCase();
}

/** Gộp mảng SĐT thành chuỗi lưu Firestore, loại bỏ phần tử rỗng và trùng lặp. */
export function serializePhoneList(
  phones: string[],
  maxCount = MAX_CONTACT_PHONES,
): string {
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const item of phones) {
    const trimmed = String(item || "").trim();
    if (!trimmed) continue;
    const key = phoneDedupKey(trimmed) || trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
    if (cleaned.length >= maxCount) break;
  }

  return cleaned.join(", ");
}

/** Chuẩn hóa 1 chuỗi chứa 1 hoặc nhiều SĐT. */
export function normalizePhoneListString(
  raw?: string | null,
  maxCount = MAX_CONTACT_PHONES,
): string {
  return serializePhoneList(parsePhoneList(raw), maxCount);
}

/** Kiểm tra 1 SĐT đơn lẻ (cho phép số, khoảng trắng, dấu chấm, gạch ngang, ngoặc, +). */
export function isValidSinglePhone(phone: string): boolean {
  const trimmed = phone.trim();
  if (!SINGLE_PHONE_CHARS_REGEX.test(trimmed)) return false;
  const digitCount = trimmed.replace(/\D/g, "").length;
  return digitCount >= 8 && digitCount <= 15;
}

/** Kiểm tra chuỗi danh sách SĐT. */
export function validatePhoneListString(
  raw?: string | null,
  options: { allowEmpty?: boolean; maxCount?: number } = {},
): {
  valid: boolean;
  phones: string[];
  normalized: string;
  error?: string;
} {
  const { allowEmpty = false, maxCount = MAX_CONTACT_PHONES } = options;
  const parsed = parsePhoneList(raw);

  if (parsed.length === 0) {
    return allowEmpty
      ? { valid: true, phones: [], normalized: "" }
      : { valid: false, phones: [], normalized: "", error: "Vui lòng nhập ít nhất 1 số điện thoại." };
  }

  if (parsed.length > maxCount) {
    return {
      valid: false,
      phones: parsed,
      normalized: serializePhoneList(parsed, maxCount),
      error: `Chỉ được lưu tối đa ${maxCount} số điện thoại.`,
    };
  }

  for (const phone of parsed) {
    if (!isValidSinglePhone(phone)) {
      return {
        valid: false,
        phones: parsed,
        normalized: serializePhoneList(parsed, maxCount),
        error: `Số điện thoại "${phone}" không hợp lệ (cần 8–15 chữ số).`,
      };
    }
  }

  const normalized = serializePhoneList(parsed, maxCount);
  if (normalized.length > MAX_PHONE_LIST_LENGTH) {
    return {
      valid: false,
      phones: parsed,
      normalized,
      error: "Danh sách số điện thoại quá dài.",
    };
  }

  return {
    valid: true,
    phones: parsePhoneList(normalized),
    normalized,
  };
}

/** Cắt chuỗi SĐT an toàn theo giới hạn độ dài mà không làm đứt giữa chừng 1 số. */
export function fitPhoneListToLength(raw: string | undefined | null, maxLength: number): string {
  const phones = parsePhoneList(raw);
  if (phones.length === 0) return "";
  let acc = "";
  for (const phone of phones) {
    const next = acc ? `${acc}, ${phone}` : phone;
    if (next.length > maxLength) {
      return acc || phone.slice(0, maxLength);
    }
    acc = next;
  }
  return acc;
}
