import type { UserRole } from "./rbac";

export const MAX_INVENTORY_SHEET_URL_LENGTH = 2000;

export type InventorySheetUrlValidationResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

/**
 * Chuẩn hóa & kiểm tra an toàn đường dẫn Bảng hàng (Google Sheets / Google Drive / URL nội bộ).
 * - Cho phép rỗng (trường không bắt buộc).
 * - Chỉ chấp nhận giao thức `http://` hoặc `https://` có hostname hợp lệ.
 * - Từ chối tuyệt đối `javascript:`, `data:`, `vbscript:`, `file:`, chuỗi lỗi hoặc chứa ký tự điều khiển.
 */
export function normalizeInventorySheetUrl(
  raw: unknown,
): InventorySheetUrlValidationResult {
  if (raw === undefined || raw === null) {
    return { ok: true, value: "" };
  }
  if (typeof raw !== "string") {
    return {
      ok: false,
      error: "Đường dẫn Bảng hàng phải là chuỗi URL hợp lệ.",
    };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: "" };
  }

  if (trimmed.length > MAX_INVENTORY_SHEET_URL_LENGTH) {
    return {
      ok: false,
      error: `Đường dẫn Bảng hàng quá dài (tối đa ${MAX_INVENTORY_SHEET_URL_LENGTH} ký tự).`,
    };
  }

  if (/[\u0000-\u001F\u007F\s]/.test(trimmed)) {
    return {
      ok: false,
      error: "Đường dẫn Bảng hàng không được chứa khoảng trắng hoặc ký tự điều khiển.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: "Đường dẫn Bảng hàng không hợp lệ. Chỉ chấp nhận URL bắt đầu bằng http:// hoặc https://.",
    };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== "http:" && protocol !== "https:") {
    return {
      ok: false,
      error: "Đường dẫn Bảng hàng chỉ chấp nhận giao thức http:// hoặc https://.",
    };
  }

  if (!parsed.hostname || !parsed.hostname.includes(".")) {
    return {
      ok: false,
      error: "Đường dẫn Bảng hàng phải chứa tên miền hợp lệ.",
    };
  }

  return { ok: true, value: trimmed };
}

/**
 * Trả về URL an toàn đã kiểm tra hoặc `null` nếu trống / không hợp lệ.
 * Dùng làm lớp phòng thủ khi hiển thị link và trả API.
 */
export function getSafeInventorySheetUrl(raw: unknown): string | null {
  const checked = normalizeInventorySheetUrl(raw);
  if (!checked.ok || !checked.value) return null;
  return checked.value;
}

/**
 * Chỉ cho phép `admin`, `director` và `agent` xem và mở liên kết Bảng hàng.
 * Tuyệt đối ẩn khỏi khách công khai, `user`, `landlord` và `collaborator` (CTV).
 */
export function canViewInventorySheet(
  role: UserRole | string | null | undefined,
): boolean {
  const normalized = typeof role === "string" ? role.trim().toLowerCase() : "";
  return (
    normalized === "admin" ||
    normalized === "director" ||
    normalized === "agent"
  );
}

/**
 * Nhãn hiển thị ngắn gọn cho nút mở Bảng hàng.
 */
export function getInventorySheetDisplayLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (host === "docs.google.com" && parsed.pathname.includes("/spreadsheets")) {
      return "Google Sheets";
    }
    if (host === "drive.google.com") {
      return "Google Drive";
    }
    return host.replace(/^www\./, "");
  } catch {
    return "Bảng hàng";
  }
}
