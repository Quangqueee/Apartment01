import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import {
  ADMIN_PATH,
  ROOM_TYPES,
  getApartmentCategoryMeta,
} from "@/lib/constants";
import { SITE } from "@/lib/site";
import { buildApartmentAbsoluteUrl } from "@/lib/apartment-url";
import {
  diffDaysIso,
  formatVnd,
  getDealStageMeta,
  getLeaseRenewalAlert,
  todayIsoVietnam,
  type DealRecord,
} from "@/lib/deals";
import { bookingSlot } from "@/lib/booking-workflow";
import {
  getPrivateParentApartmentId,
  mergeApartmentPrivateDocs,
} from "@/lib/apartment-pii";
import { getPublicListingCode } from "@/lib/source-code";

export interface AttributionTouch {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  gclid?: string;
  ttclid?: string;
  landingPath?: string;
  referrer?: string;
  capturedAt?: string;
}

export interface LeadAttribution {
  firstTouch?: AttributionTouch;
  lastTouch?: AttributionTouch;
}

function cleanAttributionText(val: unknown, maxLen: number): string | undefined {
  if (typeof val === "number" && Number.isFinite(val)) {
    return String(val).slice(0, maxLen);
  }
  if (typeof val !== "string") return undefined;
  const cleaned = val.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

function normalizeLandingPath(val: unknown): string | undefined {
  const cleaned = cleanAttributionText(val, 500);
  if (!cleaned) return undefined;
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      return `${parsed.pathname}${parsed.search}`.slice(0, 300) || "/";
    } catch {
      return cleaned.slice(0, 300);
    }
  }
  return cleaned.slice(0, 300);
}

const rawAttributionTouchSchema = z.object({
  utmSource: z.string().max(200).optional(),
  utm_source: z.string().max(200).optional(),
  utmMedium: z.string().max(200).optional(),
  utm_medium: z.string().max(200).optional(),
  utmCampaign: z.string().max(300).optional(),
  utm_campaign: z.string().max(300).optional(),
  utmContent: z.string().max(200).optional(),
  utm_content: z.string().max(200).optional(),
  utmTerm: z.string().max(200).optional(),
  utm_term: z.string().max(200).optional(),
  fbclid: z.string().max(300).optional(),
  gclid: z.string().max(300).optional(),
  ttclid: z.string().max(300).optional(),
  landingPath: z.string().max(500).optional(),
  landing_path: z.string().max(500).optional(),
  referrer: z.string().max(500).optional(),
  capturedAt: z.union([z.string().max(80), z.number().finite()]).optional(),
  timestamp: z.union([z.string().max(80), z.number().finite()]).optional(),
});

function sanitizeAttributionTouch(
  raw: z.infer<typeof rawAttributionTouchSchema> | null | undefined,
): AttributionTouch | undefined {
  if (!raw) return undefined;
  const touch: AttributionTouch = {};
  const utmSource = cleanAttributionText(raw.utmSource ?? raw.utm_source, 100);
  const utmMedium = cleanAttributionText(raw.utmMedium ?? raw.utm_medium, 100);
  const utmCampaign = cleanAttributionText(raw.utmCampaign ?? raw.utm_campaign, 150);
  const utmContent = cleanAttributionText(raw.utmContent ?? raw.utm_content, 100);
  const utmTerm = cleanAttributionText(raw.utmTerm ?? raw.utm_term, 100);
  const fbclid = cleanAttributionText(raw.fbclid, 200);
  const gclid = cleanAttributionText(raw.gclid, 200);
  const ttclid = cleanAttributionText(raw.ttclid, 200);
  const landingPath = normalizeLandingPath(raw.landingPath ?? raw.landing_path);
  const referrer = cleanAttributionText(raw.referrer, 300);
  const capturedAt = cleanAttributionText(raw.capturedAt ?? raw.timestamp, 64);

  if (utmSource) touch.utmSource = utmSource;
  if (utmMedium) touch.utmMedium = utmMedium;
  if (utmCampaign) touch.utmCampaign = utmCampaign;
  if (utmContent) touch.utmContent = utmContent;
  if (utmTerm) touch.utmTerm = utmTerm;
  if (fbclid) touch.fbclid = fbclid;
  if (gclid) touch.gclid = gclid;
  if (ttclid) touch.ttclid = ttclid;
  if (landingPath) touch.landingPath = landingPath;
  if (referrer) touch.referrer = referrer;
  if (capturedAt) touch.capturedAt = capturedAt;

  return Object.keys(touch).length > 0 ? touch : undefined;
}

export const attributionSchema = z
  .object({
    firstTouch: rawAttributionTouchSchema.nullable().optional(),
    lastTouch: rawAttributionTouchSchema.nullable().optional(),
  })
  .nullable()
  .optional()
  .transform((val): LeadAttribution | undefined => {
    if (!val) return undefined;
    const firstTouch = sanitizeAttributionTouch(val.firstTouch);
    const lastTouch = sanitizeAttributionTouch(val.lastTouch);
    if (!firstTouch && !lastTouch) return undefined;
    return {
      ...(firstTouch ? { firstTouch } : {}),
      ...(lastTouch ? { lastTouch } : {}),
    };
  });

export function formatAttributionLine(
  attribution?: LeadAttribution | null,
): string {
  const touch = attribution?.lastTouch || attribution?.firstTouch;
  const utmSource = (touch?.utmSource || "").trim();
  const utmCampaign = (touch?.utmCampaign || "").trim();

  let sourceLabel = "Organic";
  if (utmSource && utmCampaign) {
    sourceLabel = `${utmSource} / ${utmCampaign}`;
  } else if (utmSource) {
    sourceLabel = utmSource;
  } else if (touch?.fbclid) {
    sourceLabel = utmCampaign
      ? `Facebook Ads / ${utmCampaign}`
      : "Facebook Ads";
  } else if (touch?.gclid) {
    sourceLabel = utmCampaign ? `Google Ads / ${utmCampaign}` : "Google Ads";
  } else if (touch?.ttclid) {
    sourceLabel = utmCampaign ? `TikTok Ads / ${utmCampaign}` : "TikTok Ads";
  } else if (utmCampaign) {
    sourceLabel = utmCampaign;
  }

  const landingPath = (touch?.landingPath || "").trim();
  return `• <b>Nguồn:</b> ${escapeTelegramHtml(sourceLabel)}${
    landingPath
      ? ` · <b>Trang đích:</b> <code>${escapeTelegramHtml(landingPath)}</code>`
      : ""
  }`;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  threadId?: number;
  enabled: boolean;
  configured: boolean;
  cronSecret: string;
}

export interface TelegramSendResult {
  ok: boolean;
  skipped?: boolean;
  messageId?: number;
  error?: string;
}

/**
 * Thông tin nội bộ & thông tin thô đầy đủ của căn hộ để hiển thị trong nhóm Telegram quản trị.
 */
export interface TelegramApartmentRawInfo {
  id?: string;
  publicNumber?: number;
  sourceCode?: string;
  publicCode?: string;
  title?: string;
  address?: string;
  district?: string;
  category?: string;
  roomType?: string;
  area?: number;
  price?: number; // đơn vị triệu VND/tháng
  commission?: string | number;
  landlordPhoneNumber?: string;
  contactPhone?: string;
  electricityFee?: string;
  waterFee?: string;
  internetFee?: string;
  serviceFees?: string;
  deposit?: string;
  minimumLease?: string;
  details?: string;
  imageCount?: number;
}

export function getTelegramConfig(): TelegramConfig {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || "";
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim() || "";
  const rawThreadId = process.env.TELEGRAM_THREAD_ID?.trim() || "";
  const parsedThread =
    rawThreadId && /^\d+$/.test(rawThreadId) ? Number(rawThreadId) : undefined;
  const enabled =
    process.env.TELEGRAM_ENABLED?.trim().toLowerCase() !== "false";
  const cronSecret =
    process.env.TELEGRAM_CRON_SECRET?.trim() ||
    process.env.REVALIDATE_SECRET?.trim() ||
    "";

  return {
    botToken,
    chatId,
    threadId: parsedThread,
    enabled,
    configured: Boolean(enabled && botToken && chatId),
    cronSecret,
  };
}

export function maskTelegramChatId(chatId: string): string {
  const clean = chatId.trim();
  if (!clean) return "";
  if (clean.length <= 6) return clean;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function escapeTelegramHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function truncateText(value: string, maxLen: number): string {
  const clean = value.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

function cleanRawDetails(raw?: string | null, maxLen = 750): string {
  if (!raw) return "";
  const normalized = String(raw)
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return truncateText(normalized, maxLen);
}

function formatDateVn(isoDate?: string | null): string {
  const raw = (isoDate || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw || "Chưa rõ";
  const [y, m, d] = raw.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

function formatDateTimeVn(dt?: string | null): string {
  const raw = (dt || "").trim();
  if (!raw) return "Chưa chọn giờ";
  if (raw.includes("T")) {
    const [d, t] = raw.split("T");
    const timeShort = (t || "").slice(0, 5);
    return timeShort ? `${timeShort} · ${formatDateVn(d)}` : formatDateVn(d);
  }
  return formatDateVn(raw);
}

function nowVietnamLabel(): string {
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      timeZone: "Asia/Bangkok",
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour12: false,
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

function adminLink(subPath = ""): string {
  const base = SITE.url.replace(/\/+$/, "");
  const cleanSub = subPath.startsWith("/")
    ? subPath
    : subPath
      ? `/${subPath}`
      : "";
  return `${base}/${ADMIN_PATH}${cleanSub}`;
}

function publicApartmentLink(
  apt?:
    | Pick<
        TelegramApartmentRawInfo,
        "id" | "title" | "district" | "address" | "publicNumber" | "publicCode"
      >
    | string,
): string {
  if (!apt) return "";
  if (typeof apt === "string") {
    return `${SITE.url.replace(/\/+$/, "")}/apartments/${apt}`;
  }
  if (!apt.id) return "";
  return buildApartmentAbsoluteUrl(apt, SITE.url);
}

function bookingStatusLabel(status?: string): string {
  const map: Record<string, string> = {
    pending: "Chờ xác nhận",
    approved: "Đã tiếp nhận",
    confirmed: "Đã xác nhận",
    contacted: "Đã dẫn khách",
    failed: "Đã hủy / Từ chối",
  };
  return map[status || ""] || status || "Chưa rõ";
}

function viewingModeLabel(mode?: string): string {
  return mode === "video" ? "Xem qua video" : "Xem trực tiếp";
}

function contactChannelLabel(channel?: string): string {
  const map: Record<string, string> = {
    zalo: "Zalo",
    phone: "Gọi điện",
    whatsapp: "WhatsApp",
    email: "Email",
  };
  return map[channel || ""] || channel || "Zalo / ĐT";
}

function roomTypeLabel(roomType?: string): string {
  return (
    ROOM_TYPES.find((r) => r.value === roomType)?.label ||
    roomType ||
    "Chưa rõ"
  );
}

function formatCommissionText(commission?: string | number | null): string {
  if (commission === undefined || commission === null || commission === "") {
    return "";
  }
  if (typeof commission === "number") {
    return Number.isFinite(commission) && commission > 0
      ? commission.toLocaleString("vi-VN")
      : "";
  }
  return String(commission).trim();
}

function formatPriceMillion(price?: number | null): string {
  const num = Number(price);
  if (!Number.isFinite(num) || num <= 0) return "";
  return `${num.toLocaleString("vi-VN")} tr/tháng`;
}

/**
 * Chuyển document Firestore `apartments/{id}` sang cấu trúc thông tin nội bộ & thông tin thô chuẩn cho Telegram.
 */
export function buildApartmentRawInfo(
  id: string,
  data: Record<string, unknown> | undefined | null,
): TelegramApartmentRawInfo {
  const d = data || {};
  const rawPublicCode = getPublicListingCode(
    id,
    typeof d.publicNumber === "number" ? d.publicNumber : undefined,
  );
  const publicCode =
    rawPublicCode && rawPublicCode !== "Chưa cấp mã" ? rawPublicCode : "";
  const sourceCode = String(d.sourceCode || "").trim();

  return {
    id,
    publicNumber:
      typeof d.publicNumber === "number" ? d.publicNumber : undefined,
    sourceCode,
    publicCode,
    title: String(d.title || "").trim(),
    address: String(d.address || "").trim(),
    district: String(d.district || "").trim(),
    category: String(d.category || "").trim(),
    roomType: String(d.roomType || "").trim(),
    area: Number.isFinite(Number(d.area)) ? Number(d.area) : undefined,
    price: Number.isFinite(Number(d.price)) ? Number(d.price) : undefined,
    commission:
      typeof d.commission === "string" || typeof d.commission === "number"
        ? d.commission
        : undefined,
    landlordPhoneNumber: String(d.landlordPhoneNumber || "").trim(),
    contactPhone: String(d.contactPhone || "").trim(),
    electricityFee: String(d.electricityFee || "").trim(),
    waterFee: String(d.waterFee || "").trim(),
    internetFee: String(d.internetFee || "").trim(),
    serviceFees: String(d.serviceFees || "").trim(),
    deposit: String(d.deposit || "").trim(),
    minimumLease: String(d.minimumLease || "").trim(),
    details: String(d.details || "").trim(),
    imageCount: Array.isArray(d.imageUrls) ? d.imageUrls.length : undefined,
  };
}

async function readFullApartmentDataWithPrivate(
  adminDb: Firestore,
  aptId: string,
): Promise<Record<string, unknown> | null> {
  const aptRef = adminDb.doc(`apartments/${aptId}`);
  const contactRef = adminDb.doc(`apartments/${aptId}/private/contact`);
  const staffRef = adminDb.doc(`apartments/${aptId}/private/staff`);

  if (typeof adminDb.getAll === "function") {
    const [aptSnap, contactSnap, staffSnap] = await adminDb.getAll(
      aptRef,
      contactRef,
      staffRef,
    );
    if (!aptSnap.exists) return null;
    return mergeApartmentPrivateDocs(
      (aptSnap.data() || {}) as Record<string, unknown>,
      contactSnap.exists ? (contactSnap.data() as Record<string, unknown>) : null,
      staffSnap.exists ? (staffSnap.data() as Record<string, unknown>) : null,
    );
  }

  const aptSnap = await aptRef.get();
  if (!aptSnap.exists) return null;
  const [contactSnap, staffSnap] = await Promise.all([
    contactRef.get().catch(() => null),
    staffRef.get().catch(() => null),
  ]);
  return mergeApartmentPrivateDocs(
    (aptSnap.data() || {}) as Record<string, unknown>,
    contactSnap?.exists ? (contactSnap.data() as Record<string, unknown>) : null,
    staffSnap?.exists ? (staffSnap.data() as Record<string, unknown>) : null,
  );
}

/**
 * Tra cứu nhanh thông tin nội bộ căn hộ từ Firestore theo `apartmentId` hoặc fallback theo `sourceCode`.
 * Không bao giờ throw để đảm bảo fail-safe.
 */
export async function lookupApartmentRawInfo(
  adminDb: Firestore,
  apartmentId?: string | null,
  fallbackSourceCode?: string | null,
): Promise<TelegramApartmentRawInfo | null> {
  try {
    const cleanId = String(apartmentId || "").trim();
    if (cleanId && typeof adminDb.doc === "function") {
      const merged = await readFullApartmentDataWithPrivate(adminDb, cleanId);
      if (merged) {
        return buildApartmentRawInfo(cleanId, merged);
      }
    }
    const cleanCode = String(fallbackSourceCode || "").trim();
    if (cleanCode && !cleanCode.startsWith("HR-")) {
      if (
        typeof adminDb.collectionGroup === "function" &&
        typeof adminDb.doc === "function"
      ) {
        const cgSnap = await adminDb
          .collectionGroup("private")
          .where("sourceCode", "==", cleanCode)
          .limit(10)
          .get();
        for (const docSnap of cgSnap.docs) {
          const parentId = getPrivateParentApartmentId(docSnap, "apartments");
          if (!parentId) continue;
          const merged = await readFullApartmentDataWithPrivate(adminDb, parentId);
          if (merged) {
            return buildApartmentRawInfo(parentId, merged);
          }
        }
      }
      if (typeof adminDb.collection === "function") {
        const qSnap = await adminDb
          .collection("apartments")
          .where("sourceCode", "==", cleanCode)
          .limit(1)
          .get();
        if (!qSnap.empty) {
          const docSnap = qSnap.docs[0];
          const merged =
            typeof adminDb.doc === "function"
              ? await readFullApartmentDataWithPrivate(adminDb, docSnap.id)
              : null;
          return buildApartmentRawInfo(docSnap.id, merged || docSnap.data());
        }
      }
    }
  } catch {
    // Ignore lookup failure so alert still goes out
  }
  return null;
}

/**
 * Trình bày khối thông tin căn hộ rút gọn cho thông báo ĐẶT LỊCH / DẪN KHÁCH:
 * Chỉ giữ Mã nguồn nội bộ, Hoa hồng, SĐT nguồn/chủ nhà, (tùy chọn) Thông tin thô căn hộ và link quản trị.
 */
export function formatApartmentDetailLines(
  apt: TelegramApartmentRawInfo,
  options?: {
    index?: number;
    includeRawDetails?: boolean;
    maxDetailsChars?: number;
  },
): string[] {
  const lines: string[] = [];
  const prefix = options?.index ? `${options.index}) ` : "• ";
  const internalCode = apt.sourceCode?.trim();
  const publicCode = apt.publicCode?.trim();

  if (internalCode) {
    const publicNote =
      publicCode && publicCode !== internalCode
        ? ` (Mã khách: <code>${escapeTelegramHtml(publicCode)}</code>)`
        : "";
    lines.push(
      `${prefix}<b>Mã nguồn nội bộ:</b> <code>${escapeTelegramHtml(internalCode)}</code>${publicNote}`,
    );
  } else if (publicCode) {
    lines.push(
      `${prefix}<b>Mã căn:</b> <code>${escapeTelegramHtml(publicCode)}</code> <i>(chưa có mã nguồn nội bộ)</i>`,
    );
  } else if (apt.id) {
    lines.push(
      `${prefix}<b>ID căn:</b> <code>${escapeTelegramHtml(apt.id)}</code>`,
    );
  }

  const commText = formatCommissionText(apt.commission);
  if (commText) {
    lines.push(`• <b>Hoa hồng:</b> <b>${escapeTelegramHtml(commText)}</b>`);
  }

  const sourcePhone = apt.landlordPhoneNumber || apt.contactPhone;
  if (sourcePhone) {
    lines.push(
      `• <b>SĐT nguồn / chủ nhà:</b> <code>${escapeTelegramHtml(sourcePhone)}</code>`,
    );
  }

  if (options?.includeRawDetails && apt.details) {
    const cleaned = cleanRawDetails(apt.details, options?.maxDetailsChars ?? 1200);
    if (cleaned) {
      lines.push("• <b>Thông tin thô căn hộ:</b>");
      for (const rawLine of cleaned.split("\n")) {
        const trimmed = rawLine.trim();
        if (trimmed) {
          lines.push(`  ${escapeTelegramHtml(trimmed)}`);
        }
      }
    }
  }

  if (apt.id) {
    lines.push(
      `• 🔗 <a href="${publicApartmentLink(apt)}">Xem tin</a> · <a href="${adminLink(`/apartments/${apt.id}/edit`)}">Sửa căn</a>`,
    );
  }

  return lines;
}

/**
 * Định dạng riêng cho thông báo duyệt tin đăng mới & Partner Sync (cần thấy nhanh tổng quan tin để duyệt).
 */
function formatSubmissionSummaryLines(apt: TelegramApartmentRawInfo): string[] {
  const lines: string[] = [];
  if (apt.sourceCode?.trim()) {
    lines.push(
      `• <b>Mã nguồn nội bộ:</b> <code>${escapeTelegramHtml(apt.sourceCode.trim())}</code>`,
    );
  } else if (apt.publicCode?.trim()) {
    lines.push(
      `• <b>Mã tạm:</b> <code>${escapeTelegramHtml(apt.publicCode.trim())}</code>`,
    );
  }
  if (apt.title) {
    lines.push(`• <b>Tiêu đề:</b> ${escapeTelegramHtml(truncateText(apt.title, 120))}`);
  }
  const specParts = [
    apt.category ? getApartmentCategoryMeta(apt.category).shortLabel : "",
    apt.roomType ? roomTypeLabel(apt.roomType) : "",
    apt.district || "",
    apt.area && apt.area > 0 ? `${apt.area}m²` : "",
    formatPriceMillion(apt.price),
    typeof apt.imageCount === "number" && apt.imageCount > 0
      ? `${apt.imageCount} ảnh`
      : "",
  ].filter(Boolean);
  if (specParts.length) {
    lines.push(`• <b>Thông số:</b> ${escapeTelegramHtml(specParts.join(" · "))}`);
  }
  const commText = formatCommissionText(apt.commission);
  if (commText) {
    lines.push(`• <b>Hoa hồng:</b> <b>${escapeTelegramHtml(commText)}</b>`);
  }
  const sourcePhone = apt.landlordPhoneNumber || apt.contactPhone;
  if (sourcePhone) {
    lines.push(`• <b>SĐT liên hệ:</b> <code>${escapeTelegramHtml(sourcePhone)}</code>`);
  }
  return lines;
}

/**
 * Chia tin dài thành các đoạn <= maxLen theo ranh giới xuống dòng để không bao giờ cắt ngang thẻ HTML.
 */
function splitTelegramChunks(html: string, maxLen = 3850): string[] {
  const trimmed = html.trim();
  if (trimmed.length <= maxLen) return [trimmed];

  const lines = trimmed.split("\n");
  const chunks: string[] = [];
  let current = "";

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = line.length > maxLen ? `${line.slice(0, maxLen - 1)}…` : line;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function postSingleTelegramChunk(
  cfg: TelegramConfig,
  text: string,
  timeoutMs: number,
): Promise<TelegramSendResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const payload: Record<string, unknown> = {
      chat_id: cfg.chatId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    };
    if (cfg.threadId !== undefined) {
      payload.message_thread_id = cfg.threadId;
    }

    const res = await fetch(
      `https://api.telegram.org/bot${cfg.botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      },
    );

    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: { message_id?: number };
      description?: string;
    } | null;

    if (!res.ok || !data?.ok) {
      const errMsg =
        data?.description || `Telegram API trả về HTTP ${res.status}`;
      console.warn("[Telegram] sendMessage failed:", errMsg);
      return { ok: false, error: errMsg };
    }

    return {
      ok: true,
      messageId: data.result?.message_id,
    };
  } catch (error) {
    const errMsg =
      error instanceof Error ? error.message : "Lỗi kết nối Telegram API";
    console.warn("[Telegram] sendMessage error:", errMsg);
    return { ok: false, error: errMsg };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Gửi tin nhắn HTML tới nhóm quản trị Telegram (tự động chia nhỏ nếu vượt giới hạn 4096 ký tự).
 * Không bao giờ throw để đảm bảo fail-safe, không chặn luồng nghiệp vụ chính.
 */
export async function sendTelegramMessage(
  html: string,
  options?: { timeoutMs?: number },
): Promise<TelegramSendResult> {
  const cfg = getTelegramConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      skipped: true,
      error: "Chưa cấu hình TELEGRAM_BOT_TOKEN hoặc TELEGRAM_CHAT_ID.",
    };
  }

  const chunks = splitTelegramChunks(html, 3850);
  const timeoutMs = options?.timeoutMs ?? 6000;
  let lastResult: TelegramSendResult = { ok: false };

  for (const chunk of chunks) {
    lastResult = await postSingleTelegramChunk(cfg, chunk, timeoutMs);
    if (!lastResult.ok) return lastResult;
  }

  return lastResult;
}

export async function notifyTelegramSafe(
  runner: () => Promise<TelegramSendResult>,
): Promise<void> {
  try {
    await runner();
  } catch (error) {
    console.warn(
      "[Telegram] notify safe caught:",
      error instanceof Error ? error.message : error,
    );
  }
}

// =============================================================================
// 1. LỊCH XEM NHÀ MỚI (Khách vãng lai, Khách có tài khoản, CTV gửi khách, Admin tạo)
// =============================================================================
export async function notifyTelegramViewingBooking(params: {
  source: "ctv" | "user" | "guest" | "admin" | "manual";
  apartment: TelegramApartmentRawInfo;
  clientName: string;
  clientPhone: string;
  ctvName?: string;
  ctvPhone?: string;
  createdByName?: string;
  slots: Array<{ date: string; time: string }>;
  viewingMode?: string;
  contactChannel?: string;
  contactEmail?: string;
  moveInDate?: string;
  budget?: string;
  quotedPrice?: string;
  notes?: string;
  attribution?: LeadAttribution | null;
}): Promise<TelegramSendResult> {
  const headerMap: Record<typeof params.source, string> = {
    ctv: "🤝 <b>LỊCH DẪN KHÁCH MỚI TỪ CTV</b>",
    user: "🏠 <b>YÊU CẦU XEM NHÀ MỚI (KHÁCH ĐÃ ĐĂNG NHẬP)</b>",
    guest: "🏠 <b>YÊU CẦU XEM NHÀ MỚI (KHÁCH VÃNG LAI)</b>",
    admin: "🗓 <b>LỊCH XEM NHÀ MỚI (ADMIN TẠO)</b>",
    manual: "🗓 <b>LỊCH HẸN THỦ CÔNG MỚI (ADMIN TẠO)</b>",
  };

  const slotLines =
    params.slots.length > 0
      ? params.slots
          .slice(0, 3)
          .map((s) => formatDateTimeVn(s.time ? `${s.date}T${s.time}` : s.date))
          .join(" | ")
      : "Chưa chọn giờ";

  const lines: string[] = [
    headerMap[params.source],
    `• <b>Khách hàng:</b> ${escapeTelegramHtml(params.clientName)} — <code>${escapeTelegramHtml(params.clientPhone)}</code>`,
  ];

  if (params.ctvName) {
    lines.push(
      `• <b>CTV gửi khách:</b> ${escapeTelegramHtml(params.ctvName)}${params.ctvPhone && params.ctvPhone !== "N/A" ? ` (<code>${escapeTelegramHtml(params.ctvPhone)}</code>)` : ""}`,
    );
  }
  if (params.createdByName) {
    lines.push(`• <b>Tạo bởi:</b> ${escapeTelegramHtml(params.createdByName)}`);
  }
  lines.push(
    `• <b>Thời gian xem:</b> <b>${escapeTelegramHtml(slotLines)}</b> (${escapeTelegramHtml(viewingModeLabel(params.viewingMode))})`,
  );
  if (params.contactChannel) {
    const emailPart =
      params.contactChannel === "email" && params.contactEmail
        ? ` (${params.contactEmail})`
        : "";
    lines.push(
      `• <b>Kênh liên hệ:</b> ${escapeTelegramHtml(contactChannelLabel(params.contactChannel) + emailPart)}`,
    );
  }
  if (params.moveInDate) {
    lines.push(
      `• <b>Dự kiến chuyển vào:</b> ${escapeTelegramHtml(formatDateVn(params.moveInDate))}`,
    );
  }
  if (params.quotedPrice) {
    lines.push(`• <b>Giá báo khách:</b> ${escapeTelegramHtml(params.quotedPrice)}`);
  }
  if (params.budget) {
    lines.push(`• <b>Ngân sách:</b> ${escapeTelegramHtml(params.budget)}`);
  }
  if (params.notes?.trim()) {
    lines.push(
      `• <b>Ghi chú khách/CTV:</b> ${escapeTelegramHtml(truncateText(params.notes, 250))}`,
    );
  }
  lines.push(formatAttributionLine(params.attribution));

  lines.push("");
  lines.push("<b>━━ THÔNG TIN CĂN HỘ ━━</b>");
  lines.push(
    ...formatApartmentDetailLines(params.apartment, {
      includeRawDetails: true,
      maxDetailsChars: 1200,
    }),
  );

  lines.push("");
  lines.push(`🔗 <a href="${adminLink("/bookings")}">Mở Quản lý lịch hẹn</a>`);

  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 1B. ĐẶT LỊCH XEM NHÀ QUA GIỎ XEM NHÀ (/gio-xem-nha — Khách vãng lai & Tài khoản)
// =============================================================================
export async function notifyTelegramViewingCartBooking(params: {
  source: "user" | "guest" | "staff";
  clientName: string;
  clientPhone: string;
  slots: Array<{ date: string; time: string }>;
  viewingMode?: string;
  contactChannel?: string;
  contactEmail?: string;
  moveInDate?: string;
  budget?: string;
  notes?: string;
  apartments: TelegramApartmentRawInfo[];
  attribution?: LeadAttribution | null;
}): Promise<TelegramSendResult> {
  const customerTypeLabel =
    params.source === "user"
      ? "KHÁCH ĐÃ ĐĂNG NHẬP"
      : params.source === "staff"
        ? "NHÂN SỰ / CTV"
        : "KHÁCH VÃNG LAI";

  const slotLines = params.slots
    .slice(0, 2)
    .map((s) => formatDateTimeVn(s.time ? `${s.date}T${s.time}` : s.date))
    .join(" | ");

  const lines: string[] = [
    `🛒 <b>ĐẶT LỊCH TỪ GIỎ XEM NHÀ (${params.apartments.length} CĂN — ${customerTypeLabel})</b>`,
    `• <b>Khách hàng:</b> ${escapeTelegramHtml(params.clientName)} — <code>${escapeTelegramHtml(params.clientPhone)}</code>`,
    `• <b>Thời gian xem:</b> <b>${escapeTelegramHtml(slotLines)}</b> (${escapeTelegramHtml(viewingModeLabel(params.viewingMode))})`,
  ];

  if (params.contactChannel) {
    const emailPart =
      params.contactChannel === "email" && params.contactEmail
        ? ` (${params.contactEmail})`
        : "";
    lines.push(
      `• <b>Kênh liên hệ:</b> ${escapeTelegramHtml(contactChannelLabel(params.contactChannel) + emailPart)}`,
    );
  }
  if (params.moveInDate) {
    lines.push(
      `• <b>Dự kiến chuyển vào:</b> ${escapeTelegramHtml(formatDateVn(params.moveInDate))}`,
    );
  }
  if (params.budget) {
    lines.push(`• <b>Ngân sách:</b> ${escapeTelegramHtml(params.budget)}`);
  }
  if (params.notes?.trim()) {
    lines.push(
      `• <b>Ghi chú khách:</b> ${escapeTelegramHtml(truncateText(params.notes, 250))}`,
    );
  }
  lines.push(formatAttributionLine(params.attribution));

  const maxPerApt = params.apartments.length === 1 ? 1200 : 650;
  params.apartments.forEach((apt, idx) => {
    lines.push("");
    lines.push(`<b>━━ CĂN ${idx + 1}/${params.apartments.length} ━━</b>`);
    lines.push(
      ...formatApartmentDetailLines(apt, {
        index: idx + 1,
        includeRawDetails: true,
        maxDetailsChars: maxPerApt,
      }),
    );
  });

  lines.push("");
  lines.push(`🔗 <a href="${adminLink("/bookings")}">Mở Quản lý lịch hẹn</a>`);

  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 1C. YÊU CẦU TÌM PHÒNG THEO NHU CẦU (/tim-kiem & trang Quận)
// =============================================================================
export async function notifyTelegramCustomRequestBooking(params: {
  bookingId: string;
  customerName: string;
  customerPhone: string;
  district: string;
  budgetRange: string;
  moveInTimeframe: string;
  note?: string;
  attribution?: LeadAttribution | null;
}): Promise<TelegramSendResult> {
  const proposalQuery = new URLSearchParams({
    customerName: params.customerName,
    district: params.district,
  }).toString();

  const lines: string[] = [
    "🎯 <b>YÊU CẦU TÌM PHÒNG THEO NHU CẦU MỚI</b>",
    `• <b>Khách hàng:</b> ${escapeTelegramHtml(params.customerName)} — <code>${escapeTelegramHtml(params.customerPhone)}</code>`,
    `• <b>Khu vực tìm:</b> <b>${escapeTelegramHtml(params.district)}</b>`,
    `• <b>Ngân sách:</b> <b>${escapeTelegramHtml(params.budgetRange)}</b>`,
    `• <b>Thời gian chuyển vào:</b> ${escapeTelegramHtml(params.moveInTimeframe)}`,
  ];

  if (params.note?.trim()) {
    lines.push(
      `• <b>Ghi chú khách:</b> ${escapeTelegramHtml(truncateText(params.note, 300))}`,
    );
  }
  lines.push(formatAttributionLine(params.attribution));
  lines.push("");
  lines.push(
    `🔗 <a href="${adminLink(`/proposals?${proposalQuery}`)}">Tạo giỏ đề xuất (/de-xuat) gửi khách</a> · <a href="${adminLink("/bookings")}">Quản lý lịch hẹn</a>`,
  );

  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 2. KHÁCH XÁC NHẬN CHỌN CĂN TỪ LINK ĐỀ XUẤT (/de-xuat/[id])
// =============================================================================
export async function notifyTelegramProposalConfirmed(params: {
  proposalId: string;
  customerName: string;
  customerPhone: string;
  advisorName: string;
  apartments: TelegramApartmentRawInfo[];
  viewingDate?: string;
  viewingTime?: string;
  viewingMode?: string;
  feedback?: string;
  attribution?: LeadAttribution | null;
}): Promise<TelegramSendResult> {
  const timeStr = formatDateTimeVn(
    params.viewingTime
      ? `${params.viewingDate}T${params.viewingTime}`
      : params.viewingDate,
  );
  const lines = [
    `📋 <b>KHÁCH CHỐT XEM TỪ LINK ĐỀ XUẤT (${params.apartments.length} CĂN)</b>`,
    `• <b>Khách hàng:</b> ${escapeTelegramHtml(params.customerName)} — <code>${escapeTelegramHtml(params.customerPhone)}</code>`,
    `• <b>Chuyên viên/CTV:</b> ${escapeTelegramHtml(params.advisorName)}`,
    `• <b>Thời gian mong muốn:</b> <b>${escapeTelegramHtml(timeStr)}</b> (${escapeTelegramHtml(viewingModeLabel(params.viewingMode))})`,
  ];
  if (params.feedback?.trim()) {
    lines.push(
      `• <b>Lời nhắn khách:</b> ${escapeTelegramHtml(truncateText(params.feedback, 250))}`,
    );
  }
  lines.push(formatAttributionLine(params.attribution));

  const maxPerApt = params.apartments.length <= 2 ? 850 : 500;
  params.apartments.forEach((apt, idx) => {
    lines.push("");
    lines.push(`<b>━━ CĂN ${idx + 1}/${params.apartments.length} ━━</b>`);
    lines.push(
      ...formatApartmentDetailLines(apt, {
        index: idx + 1,
        includeRawDetails: true,
        maxDetailsChars: maxPerApt,
      }),
    );
  });

  lines.push("");
  lines.push(`🔗 <a href="${adminLink("/bookings")}">Xem lịch dẫn mới tạo</a>`);
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 3. ĐẶT PHÒNG CĂN HỘ NGẮN HẠN MỚI
// =============================================================================
export async function notifyTelegramStayBooking(params: {
  bookingId: string;
  apartmentCode?: string;
  apartmentTitle: string;
  district?: string;
  address?: string;
  roomType?: string;
  area?: number;
  nightlyPrice?: number;
  commission?: string | number;
  details?: string;
  guestName: string;
  guestPhone: string;
  guestsCount: number;
  stayType: "nightly" | "hourly";
  checkInAt: string;
  checkOutAt: string;
  rateLabel?: string;
  totalAmount: number;
  ctvName?: string;
  notes?: string;
  attribution?: LeadAttribution | null;
}): Promise<TelegramSendResult> {
  const lines = [
    "🛏 <b>ĐẶT PHÒNG CĂN HỘ NGẮN HẠN MỚI</b>",
    `• <b>Mã nguồn nội bộ:</b> <code>${escapeTelegramHtml(params.apartmentCode || "Chưa có mã")}</code>`,
  ];
  const comm = formatCommissionText(params.commission);
  if (comm) lines.push(`• <b>Hoa hồng:</b> <b>${escapeTelegramHtml(comm)}</b>`);

  lines.push(
    `• <b>Khách:</b> ${escapeTelegramHtml(params.guestName)} — <code>${escapeTelegramHtml(params.guestPhone)}</code> (${params.guestsCount} khách)`,
    `• <b>Lưu trú:</b> ${params.stayType === "hourly" ? "Theo giờ" : "Theo đêm"}${params.rateLabel ? ` (${escapeTelegramHtml(params.rateLabel)})` : ""}`,
    `• <b>Check-in → out:</b> ${escapeTelegramHtml(formatDateTimeVn(params.checkInAt))} → ${escapeTelegramHtml(formatDateTimeVn(params.checkOutAt))}`,
    `• <b>Tổng tiền:</b> <b>${escapeTelegramHtml(formatVnd(params.totalAmount))}</b>`,
  );
  if (params.ctvName) {
    lines.push(`• <b>CTV gửi:</b> ${escapeTelegramHtml(params.ctvName)}`);
  }
  if (params.notes?.trim()) {
    lines.push(
      `• <b>Ghi chú khách:</b> ${escapeTelegramHtml(truncateText(params.notes, 250))}`,
    );
  }
  lines.push(formatAttributionLine(params.attribution));
  const rawDesc = cleanRawDetails(params.details, 900);
  if (rawDesc) {
    lines.push("• <b>Thông tin thô căn hộ:</b>");
    for (const r of rawDesc.split("\n")) {
      if (r.trim()) lines.push(`  ${escapeTelegramHtml(r.trim())}`);
    }
  }
  lines.push(`🔗 <a href="${adminLink("/stay-bookings")}">Mở Đơn lưu trú ngắn hạn</a>`);
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 4. TIN ĐĂNG CĂN HỘ MỚI CHỜ DUYỆT (Chủ nhà / Thành viên gửi)
// =============================================================================
export async function notifyTelegramPendingSubmission(params: {
  apartment: TelegramApartmentRawInfo;
  submitterName?: string;
}): Promise<TelegramSendResult> {
  const lines = ["📝 <b>TIN ĐĂNG CĂN HỘ MỚI CHỜ DUYỆT</b>"];
  if (params.submitterName) {
    lines.push(`• <b>Người gửi:</b> ${escapeTelegramHtml(params.submitterName)}`);
  }
  lines.push(...formatSubmissionSummaryLines(params.apartment));
  lines.push(`🔗 <a href="${adminLink("/submissions")}">Mở Duyệt tin đăng</a>`);
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 5. CĂN HỘ ĐỐI TÁC GỬI SANG CHỜ DUYỆT (Partner Sync)
// =============================================================================
export async function notifyTelegramPartnerSyncInbox(params: {
  originSiteId: string;
  apartment: TelegramApartmentRawInfo;
}): Promise<TelegramSendResult> {
  const lines = [
    `🔄 <b>CĂN HỘ ĐỐI TÁC GỬI SANG (${escapeTelegramHtml(params.originSiteId)})</b>`,
    ...formatSubmissionSummaryLines(params.apartment),
    `🔗 <a href="${adminLink("/partner-sync")}">Mở Kho chờ duyệt đối tác</a>`,
  ];
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 6. NGƯỜI DÙNG ĐĂNG KÝ TÀI KHOẢN MỚI
// =============================================================================
export async function notifyTelegramNewUserSignup(params: {
  displayName?: string;
  email?: string;
  phoneNumber?: string;
  provider?: string;
}): Promise<TelegramSendResult> {
  const lines = [
    "👤 <b>NGƯỜI DÙNG ĐĂNG KÝ MỚI</b>",
    `• <b>Họ tên:</b> ${escapeTelegramHtml(params.displayName || "Chưa đặt tên")}`,
  ];
  if (params.email) {
    lines.push(`• <b>Email:</b> <code>${escapeTelegramHtml(params.email)}</code>`);
  }
  if (params.phoneNumber) {
    lines.push(`• <b>SĐT:</b> <code>${escapeTelegramHtml(params.phoneNumber)}</code>`);
  }
  if (params.provider) {
    lines.push(`• <b>Hình thức:</b> ${escapeTelegramHtml(params.provider)}`);
  }
  lines.push(`🔗 <a href="${adminLink("/users")}">Mở Quản lý tài khoản</a>`);
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 7. ĐĂNG KÝ LÀM CTV MỚI
// =============================================================================
export async function notifyTelegramCtvApplication(params: {
  displayName: string;
  email?: string;
  phoneNumber: string;
  dob?: string;
  gender?: string;
  introduction?: string;
}): Promise<TelegramSendResult> {
  const lines = [
    "🌟 <b>ĐƠN ĐĂNG KÝ LÀM CTV MỚI</b>",
    `• <b>Họ tên:</b> ${escapeTelegramHtml(params.displayName)}`,
    `• <b>SĐT:</b> <code>${escapeTelegramHtml(params.phoneNumber)}</code>`,
  ];
  if (params.email) {
    lines.push(`• <b>Email:</b> <code>${escapeTelegramHtml(params.email)}</code>`);
  }
  const metaParts = [
    params.dob ? `Năm sinh: ${params.dob}` : "",
    params.gender ? `Giới tính: ${params.gender}` : "",
  ].filter(Boolean);
  if (metaParts.length) {
    lines.push(`• <b>Thông tin:</b> ${escapeTelegramHtml(metaParts.join(" · "))}`);
  }
  if (params.introduction?.trim()) {
    lines.push(
      `• <b>Giới thiệu:</b> ${escapeTelegramHtml(truncateText(params.introduction, 240))}`,
    );
  }
  lines.push(`🔗 <a href="${adminLink("/users")}">Mở Xét duyệt CTV</a>`);
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 8. ĐĂNG KÝ LÀM CHỦ NHÀ / ĐỐI TÁC MỚI
// =============================================================================
export async function notifyTelegramPartnerApplication(params: {
  displayName: string;
  email?: string;
  phoneNumber: string;
  district: string;
  message?: string;
}): Promise<TelegramSendResult> {
  const lines = [
    "🏢 <b>ĐƠN ĐĂNG KÝ CHỦ NHÀ / ĐỐI TÁC MỚI</b>",
    `• <b>Đơn vị / Tên:</b> ${escapeTelegramHtml(params.displayName)}`,
    `• <b>SĐT:</b> <code>${escapeTelegramHtml(params.phoneNumber)}</code>`,
    `• <b>Khu vực có phòng:</b> ${escapeTelegramHtml(params.district)}`,
  ];
  if (params.email) {
    lines.push(`• <b>Email:</b> <code>${escapeTelegramHtml(params.email)}</code>`);
  }
  if (params.message?.trim()) {
    lines.push(
      `• <b>Lời nhắn:</b> ${escapeTelegramHtml(truncateText(params.message, 240))}`,
    );
  }
  lines.push(`🔗 <a href="${adminLink("/partners")}">Mở Duyệt Đối tác</a>`);
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 9. CHỐT LỊCH XEM NHÀ
// =============================================================================
export async function notifyTelegramBookingConfirmed(params: {
  apartmentCode: string;
  apartment?: TelegramApartmentRawInfo | null;
  clientName: string;
  clientPhone?: string;
  ctvName?: string;
  dateTime: string;
  mode: string;
  confirmedByName: string;
  assignedAdminName?: string;
}): Promise<TelegramSendResult> {
  const internalCode = params.apartment?.sourceCode || params.apartmentCode;
  const lines = [
    "✅ <b>ĐÃ CHỐT LỊCH XEM NHÀ</b>",
    `• <b>Giờ chốt:</b> <b>${escapeTelegramHtml(formatDateTimeVn(params.dateTime))}</b> (${escapeTelegramHtml(viewingModeLabel(params.mode))})`,
    `• <b>Khách:</b> ${escapeTelegramHtml(params.clientName)}${params.clientPhone ? ` — <code>${escapeTelegramHtml(params.clientPhone)}</code>` : ""}`,
  ];
  if (params.ctvName) {
    lines.push(`• <b>CTV:</b> ${escapeTelegramHtml(params.ctvName)}`);
  }
  lines.push(
    `• <b>Phụ trách dẫn:</b> ${escapeTelegramHtml(params.assignedAdminName || params.confirmedByName)}`,
    `• <b>Người chốt:</b> ${escapeTelegramHtml(params.confirmedByName)}`,
  );

  if (params.apartment) {
    lines.push(
      ...formatApartmentDetailLines(params.apartment, {
        includeRawDetails: false,
      }),
    );
  } else {
    lines.push(
      `• <b>Mã nguồn nội bộ:</b> <code>${escapeTelegramHtml(internalCode)}</code>`,
    );
  }
  lines.push(`🔗 <a href="${adminLink("/bookings")}">Mở Quản lý lịch hẹn</a>`);
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 10. PHÂN CÔNG / ĐỔI NGƯỜI DẪN KHÁCH
// =============================================================================
export async function notifyTelegramBookingAssigned(params: {
  actorName: string;
  assigneeName: string | null;
  items: Array<{
    apartmentCode: string;
    apartment?: TelegramApartmentRawInfo | null;
    clientName: string;
    clientPhone?: string;
    dateTime?: string;
    ctvName?: string;
  }>;
}): Promise<TelegramSendResult> {
  const header = params.assigneeName
    ? "📌 <b>PHÂN CÔNG DẪN KHÁCH</b>"
    : "⚠️ <b>GỠ PHÂN CÔNG LỊCH DẪN KHÁCH</b>";

  const lines = [
    header,
    `• <b>Người giao:</b> ${escapeTelegramHtml(params.actorName)}`,
    `• <b>Người nhận dẫn:</b> <b>${escapeTelegramHtml(params.assigneeName || "Chưa phân công")}</b>`,
  ];

  if (params.items.length === 1) {
    const item = params.items[0];
    lines.push(
      `• <b>Khách:</b> ${escapeTelegramHtml(item.clientName)}${item.clientPhone ? ` — <code>${escapeTelegramHtml(item.clientPhone)}</code>` : ""}`,
    );
    if (item.ctvName) {
      lines.push(`• <b>CTV:</b> ${escapeTelegramHtml(item.ctvName)}`);
    }
    if (item.dateTime) {
      lines.push(
        `• <b>Thời gian:</b> <b>${escapeTelegramHtml(formatDateTimeVn(item.dateTime))}</b>`,
      );
    }
    if (item.apartment) {
      lines.push(
        ...formatApartmentDetailLines(item.apartment, {
          includeRawDetails: false,
        }),
      );
    } else {
      lines.push(
        `• <b>Mã nguồn nội bộ:</b> <code>${escapeTelegramHtml(item.apartmentCode)}</code>`,
      );
    }
  } else {
    lines.push(`• <b>Số lượng:</b> ${params.items.length} lịch hẹn`);
    params.items.slice(0, 8).forEach((item, idx) => {
      const code = item.apartment?.sourceCode || item.apartmentCode;
      const commStr = formatCommissionText(item.apartment?.commission);
      lines.push(
        `  ${idx + 1}. <code>${escapeTelegramHtml(code)}</code>${commStr ? ` (HH: ${escapeTelegramHtml(commStr)})` : ""} · ${escapeTelegramHtml(item.clientName)}${item.dateTime ? ` — ${escapeTelegramHtml(formatDateTimeVn(item.dateTime))}` : ""}`,
      );
    });
    if (params.items.length > 8) {
      lines.push(`  … và ${params.items.length - 8} lịch khác.`);
    }
  }
  lines.push(`🔗 <a href="${adminLink("/bookings")}">Mở Quản lý lịch hẹn</a>`);
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 11. THAY ĐỔI GIỜ / CẬP NHẬT TRẠNG THÁI / HỦY LỊCH XEM NHÀ
// =============================================================================
export async function notifyTelegramBookingChanged(params: {
  kind: "cancelled" | "completed" | "rescheduled" | "status_updated";
  apartmentCode: string;
  apartment?: TelegramApartmentRawInfo | null;
  clientName: string;
  clientPhone?: string;
  ctvName?: string;
  assignedAdminName?: string;
  actorName: string;
  previousDateTime?: string;
  newDateTime?: string;
  newStatus?: string;
  note?: string;
}): Promise<TelegramSendResult> {
  const headerMap = {
    cancelled: "❌ <b>HỦY / TỪ CHỐI LỊCH XEM NHÀ</b>",
    completed: "🏁 <b>ĐÃ DẪN KHÁCH XEM NHÀ</b>",
    rescheduled: "🕒 <b>THAY ĐỔI GIỜ XEM NHÀ</b>",
    status_updated: "🔔 <b>CẬP NHẬT TRẠNG THÁI LỊCH HẸN</b>",
  };

  const internalCode = params.apartment?.sourceCode || params.apartmentCode;
  const lines = [
    headerMap[params.kind],
    `• <b>Mã nguồn nội bộ:</b> <code>${escapeTelegramHtml(internalCode)}</code>`,
    `• <b>Khách:</b> ${escapeTelegramHtml(params.clientName)}${params.clientPhone ? ` — <code>${escapeTelegramHtml(params.clientPhone)}</code>` : ""}`,
  ];
  if (params.ctvName) {
    lines.push(`• <b>CTV:</b> ${escapeTelegramHtml(params.ctvName)}`);
  }
  if (params.assignedAdminName) {
    lines.push(
      `• <b>Phụ trách dẫn:</b> ${escapeTelegramHtml(params.assignedAdminName)}`,
    );
  }
  if (params.kind === "rescheduled") {
    lines.push(
      `• <b>Giờ cũ:</b> ${escapeTelegramHtml(formatDateTimeVn(params.previousDateTime))}`,
    );
    lines.push(
      `• <b>Giờ mới:</b> <b>${escapeTelegramHtml(formatDateTimeVn(params.newDateTime))}</b>`,
    );
  } else if (params.newDateTime) {
    lines.push(
      `• <b>Thời gian:</b> ${escapeTelegramHtml(formatDateTimeVn(params.newDateTime))}`,
    );
  }
  if (params.newStatus && params.kind !== "rescheduled") {
    lines.push(
      `• <b>Trạng thái:</b> ${escapeTelegramHtml(bookingStatusLabel(params.newStatus))}`,
    );
  }
  lines.push(`• <b>Thao tác bởi:</b> ${escapeTelegramHtml(params.actorName)}`);
  if (params.note?.trim()) {
    lines.push(
      `• <b>Ghi chú:</b> ${escapeTelegramHtml(truncateText(params.note, 220))}`,
    );
  }
  if (params.apartment) {
    const commText = formatCommissionText(params.apartment.commission);
    if (commText) {
      lines.push(`• <b>Hoa hồng:</b> <b>${escapeTelegramHtml(commText)}</b>`);
    }
    const sourcePhone =
      params.apartment.landlordPhoneNumber || params.apartment.contactPhone;
    if (sourcePhone) {
      lines.push(
        `• <b>SĐT nguồn / chủ nhà:</b> <code>${escapeTelegramHtml(sourcePhone)}</code>`,
      );
    }
  }
  lines.push(`🔗 <a href="${adminLink("/bookings")}">Mở Quản lý lịch hẹn</a>`);
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 12. TIN VUI TẠO DEAL / CHỐT CỌC - KÝ HỢP ĐỒNG MỚI
// =============================================================================
export async function notifyTelegramNewDeal(params: {
  deal: DealRecord;
  apartment?: TelegramApartmentRawInfo | null;
}): Promise<TelegramSendResult> {
  const { deal } = params;
  const stageMeta = getDealStageMeta(deal.stage);
  const netCommission = Math.max(
    0,
    (deal.totalLandlordCommission || 0) - (deal.totalCtvCommission || 0),
  );
  const internalCode = params.apartment?.sourceCode || deal.apartmentCode;
  const lines = [
    "🎉 <b>CHỐT DEAL / HỢP ĐỒNG MỚI</b>",
    `• <b>Mã Deal:</b> <code>${escapeTelegramHtml(deal.code)}</code> · <b>${escapeTelegramHtml(stageMeta.label)}</b>`,
    `• <b>Căn hộ:</b> ${internalCode ? `<code>${escapeTelegramHtml(internalCode)}</code> · ` : ""}${escapeTelegramHtml(truncateText(deal.apartmentTitle, 110))}${deal.district ? ` (${escapeTelegramHtml(deal.district)})` : ""}`,
    `• <b>Khách thuê:</b> ${escapeTelegramHtml(deal.clientName)}${deal.clientPhone ? ` — <code>${escapeTelegramHtml(deal.clientPhone)}</code>` : ""}`,
    `• <b>Giá thuê:</b> <b>${escapeTelegramHtml(formatVnd(deal.monthlyRent))}/tháng</b> · HĐ ${deal.leaseMonths} tháng (${escapeTelegramHtml(formatDateVn(deal.leaseStartDate))} → ${escapeTelegramHtml(formatDateVn(deal.leaseEndDate))})`,
    `• <b>Hoa hồng Chủ nhà:</b> <b>${escapeTelegramHtml(formatVnd(deal.totalLandlordCommission))}</b> (${deal.installments.length} đợt thu)`,
  ];
  if (deal.ctvName || deal.totalCtvCommission > 0) {
    lines.push(
      `• <b>CTV chốt:</b> ${escapeTelegramHtml(deal.ctvName || "CTV")} · Chi CTV ${deal.ctvSplitPercent}% = <b>${escapeTelegramHtml(formatVnd(deal.totalCtvCommission))}</b>`,
    );
    lines.push(
      `• <b>Lợi nhuận ròng dự kiến:</b> <b>${escapeTelegramHtml(formatVnd(netCommission))}</b>`,
    );
  }
  lines.push(
    `• <b>Người tạo:</b> ${escapeTelegramHtml(deal.ownerAdminName || "Admin")}`,
  );
  lines.push(
    `🔗 <a href="${adminLink("/deals")}">Mở Quản lý Deal &amp; Hoa hồng</a>`,
  );
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 13. TIN TEST KẾT NỐI BOT
// =============================================================================
export async function sendTelegramTestMessage(
  actorName: string,
): Promise<TelegramSendResult> {
  const lines = [
    "🤖 <b>KẾT NỐI TELEGRAM BOT THÀNH CÔNG!</b>",
    `• <b>Hệ thống:</b> ${escapeTelegramHtml(SITE.name)} (${escapeTelegramHtml(SITE.url)})`,
    `• <b>Kiểm tra bởi:</b> ${escapeTelegramHtml(actorName)}`,
    `• <b>Thời gian:</b> ${escapeTelegramHtml(nowVietnamLabel())} (VN)`,
    "Bot đã sẵn sàng bắn thông báo chi tiết (kèm mã nguồn nội bộ &amp; thông tin thô căn hộ) cho toàn bộ luồng đặt lịch, đăng ký mới, duyệt tin, Deal &amp; bản tin nhắc hạn hàng ngày.",
  ];
  return sendTelegramMessage(lines.join("\n"));
}

// =============================================================================
// 14. BẢN TIN TỔNG HỢP SÁNG: LỊCH HÔM NAY + NHẮC HẠN HOA HỒNG + TÁI KÝ HĐ
// =============================================================================
function timestampToMillis(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof ts === "number" && Number.isFinite(ts)) {
    return ts;
  }
  if (typeof ts === "string") {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof ts === "object") {
    const obj = ts as {
      toMillis?: () => number;
      seconds?: number;
      _seconds?: number;
    };
    if (typeof obj.toMillis === "function") {
      return obj.toMillis();
    }
    if (typeof obj.seconds === "number") {
      return obj.seconds * 1000;
    }
    if (typeof obj._seconds === "number") {
      return obj._seconds * 1000;
    }
  }
  return null;
}

function timestampToIsoVietnam(ts: unknown): string {
  const ms = timestampToMillis(ts);
  if (ms === null || !Number.isFinite(ms)) return "";
  return todayIsoVietnam(new Date(ms));
}

export interface TelegramSlaOverdueItem {
  collection:
    | "user_bookings"
    | "ctv_bookings"
    | "guest_consultations"
    | "stay_bookings";
  id: string;
  clientName: string;
  phone: string;
  district: string;
  listingCode: string;
  waitMinutes: number;
  status: string;
}

export interface TelegramSlaCheckResult extends TelegramSendResult {
  checkedCount: number;
  overdueCount: number;
  alertedCount: number;
  items: TelegramSlaOverdueItem[];
}

export async function runTelegramSlaCheck(
  adminDb: Firestore,
  options?: { nowMs?: number; thresholdMinutes?: number },
): Promise<TelegramSlaCheckResult> {
  const nowMs = options?.nowMs ?? Date.now();
  const thresholdMinutes = Math.max(1, options?.thresholdMinutes ?? 10);
  const cutoffMs = nowMs - thresholdMinutes * 60 * 1000;

  const [
    userPendingSnap,
    ctvPendingSnap,
    guestPendingSnap,
    stayPendingSnap,
    stayAwaitingSnap,
  ] = await Promise.all([
    adminDb.collection("user_bookings").where("status", "==", "pending").get(),
    adminDb.collection("ctv_bookings").where("status", "==", "pending").get(),
    adminDb
      .collection("guest_consultations")
      .where("status", "==", "pending")
      .get(),
    adminDb.collection("stay_bookings").where("status", "==", "pending").get(),
    adminDb
      .collection("stay_bookings")
      .where("status", "==", "awaiting_payment")
      .get(),
  ]);

  type CandidateBooking = {
    collection: TelegramSlaOverdueItem["collection"];
    id: string;
    ref: FirebaseFirestore.DocumentReference;
    data: Record<string, unknown>;
    waitMinutes: number;
    apartmentId: string;
  };

  const candidates: CandidateBooking[] = [];
  const seenKeys = new Set<string>();
  let checkedCount = 0;

  const collect = (
    collection: TelegramSlaOverdueItem["collection"],
    docs: FirebaseFirestore.QueryDocumentSnapshot[],
  ) => {
    for (const docSnap of docs) {
      const key = `${collection}/${docSnap.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      checkedCount += 1;

      const data = (docSnap.data() || {}) as Record<string, unknown>;
      if (data.slaAlertedAt) continue;

      const createdMs = timestampToMillis(data.createdAt);
      if (createdMs === null || createdMs > cutoffMs) continue;

      const waitMinutes = Math.max(
        thresholdMinutes,
        Math.floor((nowMs - createdMs) / 60_000),
      );
      candidates.push({
        collection,
        id: docSnap.id,
        ref: docSnap.ref,
        data,
        waitMinutes,
        apartmentId: String(data.apartmentId || "").trim(),
      });
    }
  };

  collect("user_bookings", userPendingSnap.docs);
  collect("ctv_bookings", ctvPendingSnap.docs);
  collect("guest_consultations", guestPendingSnap.docs);
  collect("stay_bookings", stayPendingSnap.docs);
  collect("stay_bookings", stayAwaitingSnap.docs);

  if (candidates.length === 0) {
    return {
      ok: true,
      skipped: false,
      checkedCount,
      overdueCount: 0,
      alertedCount: 0,
      items: [],
    };
  }

  const aptInfoMap = new Map<string, { district: string; code: string }>();
  const longTermIds = Array.from(
    new Set(
      candidates
        .filter((c) => c.collection !== "stay_bookings" && c.apartmentId)
        .map((c) => c.apartmentId),
    ),
  ).slice(0, 60);
  const shortTermIds = Array.from(
    new Set(
      candidates
        .filter((c) => c.collection === "stay_bookings" && c.apartmentId)
        .map((c) => c.apartmentId),
    ),
  ).slice(0, 40);

  if (longTermIds.length > 0 || shortTermIds.length > 0) {
    try {
      const refs = [
        ...longTermIds.flatMap((id) => [
          adminDb.doc(`apartments/${id}`),
          adminDb.doc(`apartments/${id}/private/staff`),
        ]),
        ...shortTermIds.flatMap((id) => [
          adminDb.doc(`short_term_apartments/${id}`),
          adminDb.doc(`short_term_apartments/${id}/private/staff`),
        ]),
      ];
      const snaps = await adminDb.getAll(...refs);
      longTermIds.forEach((id, idx) => {
        const mainSnap = snaps[idx * 2];
        const staffSnap = snaps[idx * 2 + 1];
        const main = mainSnap?.data() || {};
        const staff = staffSnap?.data() || {};
        aptInfoMap.set(`long:${id}`, {
          district: String(main.district || "").trim(),
          code: String(staff.sourceCode || main.sourceCode || "").trim(),
        });
      });
      const offset = longTermIds.length * 2;
      shortTermIds.forEach((id, idx) => {
        const mainSnap = snaps[offset + idx * 2];
        const staffSnap = snaps[offset + idx * 2 + 1];
        const main = mainSnap?.data() || {};
        const staff = staffSnap?.data() || {};
        aptInfoMap.set(`short:${id}`, {
          district: String(main.district || "").trim(),
          code: String(staff.sourceCode || main.sourceCode || "").trim(),
        });
      });
    } catch (err) {
      console.warn("runTelegramSlaCheck: failed to lookup apartment metadata:", err);
    }
  }

  const overdueItems: TelegramSlaOverdueItem[] = candidates
    .map((c) => {
      const metaKey =
        c.collection === "stay_bookings"
          ? `short:${c.apartmentId}`
          : `long:${c.apartmentId}`;
      const aptMeta = aptInfoMap.get(metaKey);
      const clientName =
        String(
          c.data.clientName || c.data.guestName || c.data.name || "Khách hàng",
        ).trim() || "Khách hàng";
      const phone = String(
        c.data.clientPhone || c.data.guestPhone || c.data.phone || "",
      ).trim();
      const listingCode =
        String(
          aptMeta?.code ||
            c.data.apartmentInternalCode ||
            c.data.apartmentCode ||
            c.apartmentId ||
            c.id,
        ).trim() || c.id;
      const district = String(
        aptMeta?.district || c.data.district || "",
      ).trim();

      return {
        collection: c.collection,
        id: c.id,
        clientName,
        phone,
        district,
        listingCode,
        waitMinutes: c.waitMinutes,
        status: String(c.data.status || "pending"),
      };
    })
    .sort((a, b) => b.waitMinutes - a.waitMinutes);

  const hasStayOverdue = overdueItems.some(
    (item) => item.collection === "stay_bookings",
  );
  const lines: string[] = [
    `🚨 <b>CẢNH BÁO SLA: ${overdueItems.length} ĐƠN CHỜ XÁC NHẬN QUÁ ${thresholdMinutes} PHÚT</b>`,
    `<i>Kiểm tra lúc ${escapeTelegramHtml(nowVietnamLabel())} (VN)</i>`,
    "",
  ];
  overdueItems.slice(0, 15).forEach((item, idx) => {
    lines.push(
      `${idx + 1}. <b>${escapeTelegramHtml(item.clientName)}</b>${
        item.phone ? ` (<code>${escapeTelegramHtml(item.phone)}</code>)` : ""
      }${item.district ? ` · ${escapeTelegramHtml(item.district)}` : ""} · <code>${escapeTelegramHtml(item.listingCode)}</code> · chờ <b>${item.waitMinutes} phút</b>`,
    );
  });
  if (overdueItems.length > 15) {
    lines.push(`… và ${overdueItems.length - 15} đơn khác đang chờ.`);
  }
  lines.push("");
  lines.push(
    `🔗 <a href="${adminLink("/bookings")}">Xử lý ngay trong Quản lý lịch hẹn</a>${
      hasStayOverdue
        ? ` · <a href="${adminLink("/stay-bookings")}">Đơn ngắn hạn</a>`
        : ""
    }`,
  );

  const sendRes = await sendTelegramMessage(lines.join("\n"), {
    timeoutMs: 8000,
  });

  if (!sendRes.ok) {
    return {
      ...sendRes,
      checkedCount,
      overdueCount: overdueItems.length,
      alertedCount: 0,
      items: overdueItems,
    };
  }

  for (let offset = 0; offset < candidates.length; offset += 450) {
    const chunk = candidates.slice(offset, offset + 450);
    if (typeof adminDb.batch === "function") {
      const batch = adminDb.batch();
      for (const item of chunk) {
        batch.update(item.ref, { slaAlertedAt: FieldValue.serverTimestamp() });
      }
      await batch.commit();
    } else {
      await Promise.all(
        chunk.map((item) =>
          item.ref.update({ slaAlertedAt: FieldValue.serverTimestamp() }),
        ),
      );
    }
  }

  return {
    ...sendRes,
    checkedCount,
    overdueCount: overdueItems.length,
    alertedCount: candidates.length,
    items: overdueItems,
  };
}

export interface TelegramDailyDigestStats {
  todayIso: string;
  todayBookingsCount: number;
  newUsersTodayCount: number;
  newCtvRequestsTodayCount: number;
  pendingCtvTotalCount: number;
  overdueLandlordCount: number;
  dueSoonLandlordCount: number;
  pendingCtvPayoutCount: number;
  expiringLeasesCount: number;
}

export async function buildAndSendTelegramDailyDigest(
  adminDb: Firestore,
  options?: { triggerLabel?: string },
): Promise<TelegramSendResult & { stats: TelegramDailyDigestStats }> {
  const todayIso = todayIsoVietnam();

  const [userBookingsSnap, ctvBookingsSnap, guestSnap, dealsSnap, usersSnap] =
    await Promise.all([
      adminDb.collection("user_bookings").get(),
      adminDb.collection("ctv_bookings").get(),
      adminDb.collection("guest_consultations").get(),
      adminDb.collection("deals").limit(500).get(),
      adminDb.collection("users").get(),
    ]);

  let newUsersTodayCount = 0;
  let newCtvRequestsTodayCount = 0;
  let pendingCtvTotalCount = 0;

  for (const uDoc of usersSnap.docs) {
    const u = uDoc.data() || {};
    if (timestampToIsoVietnam(u.createdAt) === todayIso) {
      newUsersTodayCount++;
    }
    if (timestampToIsoVietnam(u.requestSubmittedAt) === todayIso) {
      newCtvRequestsTodayCount++;
    }
    if (u.requestStatus === "pending") {
      pendingCtvTotalCount++;
    }
  }

  type TodayBooking = {
    time: string;
    apartmentId: string;
    apartmentCode: string;
    clientName: string;
    clientPhone: string;
    assignee: string;
    status: string;
    ctvName: string;
  };

  const todayBookings: TodayBooking[] = [];
  const collectBookings = (
    docs: FirebaseFirestore.QueryDocumentSnapshot[],
    isCtvCol: boolean,
  ) => {
    for (const d of docs) {
      const data = d.data() || {};
      if (data.status === "failed") continue;
      const slot = bookingSlot(data);
      if (slot.day !== todayIso) continue;
      todayBookings.push({
        time: slot.time || "Cả ngày",
        apartmentId: String(data.apartmentId || ""),
        apartmentCode: String(
          data.apartmentInternalCode ||
            data.apartmentCode ||
            data.apartmentId ||
            "N/A",
        ),
        clientName: String(data.clientName || data.name || "Khách hàng"),
        clientPhone: String(data.clientPhone || data.phone || ""),
        assignee:
          String(data.assignedAdminName || "").trim() || "Chưa phân công",
        status: String(data.status || "pending"),
        ctvName: isCtvCol ? String(data.ctvName || "") : "",
      });
    }
  };

  collectBookings(userBookingsSnap.docs, false);
  collectBookings(ctvBookingsSnap.docs, true);
  collectBookings(guestSnap.docs, false);
  todayBookings.sort((a, b) => a.time.localeCompare(b.time));

  // Tra cứu nhanh mã nguồn nội bộ cho các lịch hôm nay nếu đang lưu mã công khai HR-...
  const idsNeedingSourceCode = Array.from(
    new Set(
      todayBookings
        .filter(
          (b) =>
            b.apartmentId &&
            (!b.apartmentCode || b.apartmentCode.startsWith("HR-")),
        )
        .map((b) => b.apartmentId),
    ),
  );
  if (idsNeedingSourceCode.length > 0) {
    try {
      const refs = idsNeedingSourceCode.flatMap((id) => [
        adminDb.doc(`apartments/${id}`),
        adminDb.doc(`apartments/${id}/private/staff`),
      ]);
      const snaps = await adminDb.getAll(...refs);
      const codeMap = new Map<string, string>();
      idsNeedingSourceCode.forEach((id, idx) => {
        const aptSnap = snaps[idx * 2];
        const staffSnap = snaps[idx * 2 + 1];
        if (!aptSnap?.exists) return;
        const code =
          (staffSnap?.exists && staffSnap.data()?.sourceCode) ||
          aptSnap.data()?.sourceCode;
        if (code) {
          codeMap.set(id, String(code));
        }
      });
      todayBookings.forEach((b) => {
        const internal = codeMap.get(b.apartmentId);
        if (internal) b.apartmentCode = internal;
      });
    } catch {
      // Fallback to existing code
    }
  }

  type CommissionAlert = {
    dealCode: string;
    apartmentLabel: string;
    installmentLabel: string;
    dueDate: string;
    daysDiff: number;
    amount: number;
    ctvName?: string;
  };

  const overdueLandlord: CommissionAlert[] = [];
  const dueSoonLandlord: CommissionAlert[] = [];
  const pendingCtvPayouts: CommissionAlert[] = [];

  type RenewalAlert = {
    dealCode: string;
    apartmentLabel: string;
    clientName: string;
    leaseEndDate: string;
    daysLeft: number;
  };
  const expiringLeases: RenewalAlert[] = [];

  const allDeals = dealsSnap.docs.map(
    (d) => ({ id: d.id, ...d.data() }) as DealRecord,
  );

  for (const deal of allDeals) {
    if (deal.stage === "cancelled") continue;
    const aptLabel = deal.apartmentCode
      ? `${deal.apartmentCode}`
      : truncateText(deal.apartmentTitle || deal.code, 32);

    for (const inst of deal.installments || []) {
      const days = diffDaysIso(todayIso, inst.dueDate);
      if (inst.landlordStatus === "pending" && days !== null) {
        if (days < 0) {
          overdueLandlord.push({
            dealCode: deal.code,
            apartmentLabel: aptLabel,
            installmentLabel: inst.label,
            dueDate: inst.dueDate,
            daysDiff: days,
            amount: inst.landlordAmount,
          });
        } else if (days <= 3) {
          dueSoonLandlord.push({
            dealCode: deal.code,
            apartmentLabel: aptLabel,
            installmentLabel: inst.label,
            dueDate: inst.dueDate,
            daysDiff: days,
            amount: inst.landlordAmount,
          });
        }
      }

      if (
        inst.ctvStatus === "unpaid" &&
        inst.ctvAmount > 0 &&
        (inst.landlordStatus === "received" || (days !== null && days <= 0))
      ) {
        pendingCtvPayouts.push({
          dealCode: deal.code,
          apartmentLabel: aptLabel,
          installmentLabel: inst.label,
          dueDate: inst.dueDate,
          daysDiff: days ?? 0,
          amount: inst.ctvAmount,
          ctvName: deal.ctvName || "CTV",
        });
      }
    }

    const renewal = getLeaseRenewalAlert(deal, todayIso);
    if (
      (renewal.isExpiringSoon || renewal.isExpired) &&
      renewal.daysLeft !== null
    ) {
      expiringLeases.push({
        dealCode: deal.code,
        apartmentLabel: aptLabel,
        clientName: deal.clientName || "Khách",
        leaseEndDate: deal.leaseEndDate,
        daysLeft: renewal.daysLeft,
      });
    }
  }

  overdueLandlord.sort((a, b) => a.daysDiff - b.daysDiff);
  dueSoonLandlord.sort((a, b) => a.daysDiff - b.daysDiff);
  pendingCtvPayouts.sort((a, b) => a.daysDiff - b.daysDiff);
  expiringLeases.sort((a, b) => a.daysLeft - b.daysLeft);

  const lines: string[] = [
    `☀️ <b>BẢN TIN VẬN HÀNH — ${escapeTelegramHtml(formatDateVn(todayIso))}</b>`,
  ];
  if (options?.triggerLabel) {
    lines.push(`<i>(${escapeTelegramHtml(options.triggerLabel)})</i>`);
  }

  lines.push("");
  lines.push(`<b>1. Lịch dẫn khách hôm nay (${todayBookings.length})</b>`);
  if (todayBookings.length === 0) {
    lines.push("• Chưa có lịch xem nhà nào trong hôm nay.");
  } else {
    todayBookings.slice(0, 15).forEach((b, i) => {
      const ctvTag = b.ctvName ? ` · CTV ${escapeTelegramHtml(b.ctvName)}` : "";
      lines.push(
        `${i + 1}. <b>${escapeTelegramHtml(b.time)}</b> · <code>${escapeTelegramHtml(b.apartmentCode)}</code> · ${escapeTelegramHtml(b.clientName)}${b.clientPhone ? ` (<code>${escapeTelegramHtml(b.clientPhone)}</code>)` : ""}${ctvTag} → <i>${escapeTelegramHtml(b.assignee)}</i>`,
      );
    });
    if (todayBookings.length > 15) {
      lines.push(`… và ${todayBookings.length - 15} lịch khác.`);
    }
  }

  lines.push("");
  const totalCommissionAlerts =
    overdueLandlord.length + dueSoonLandlord.length + pendingCtvPayouts.length;
  lines.push(`<b>2. Nhắc hạn Hoa hồng (${totalCommissionAlerts})</b>`);
  if (totalCommissionAlerts === 0) {
    lines.push(
      "• Không có đợt hoa hồng quá hạn, sắp hạn (≤3 ngày) hay chờ chi CTV.",
    );
  } else {
    if (overdueLandlord.length > 0) {
      lines.push(`🔴 <b>Chủ nhà quá hạn thu (${overdueLandlord.length}):</b>`);
      overdueLandlord.slice(0, 6).forEach((item) => {
        lines.push(
          `  • <code>${escapeTelegramHtml(item.dealCode)}</code> (${escapeTelegramHtml(item.apartmentLabel)}): <b>${escapeTelegramHtml(formatVnd(item.amount))}</b> — trễ ${Math.abs(item.daysDiff)} ngày (${escapeTelegramHtml(formatDateVn(item.dueDate))})`,
        );
      });
    }
    if (dueSoonLandlord.length > 0) {
      lines.push(
        `🟠 <b>Chủ nhà sắp đến hạn ≤3 ngày (${dueSoonLandlord.length}):</b>`,
      );
      dueSoonLandlord.slice(0, 6).forEach((item) => {
        const when =
          item.daysDiff === 0 ? "Hôm nay" : `còn ${item.daysDiff} ngày`;
        lines.push(
          `  • <code>${escapeTelegramHtml(item.dealCode)}</code> (${escapeTelegramHtml(item.apartmentLabel)}): <b>${escapeTelegramHtml(formatVnd(item.amount))}</b> — ${when} (${escapeTelegramHtml(formatDateVn(item.dueDate))})`,
        );
      });
    }
    if (pendingCtvPayouts.length > 0) {
      lines.push(`💸 <b>Hoa hồng CTV chờ chi (${pendingCtvPayouts.length}):</b>`);
      pendingCtvPayouts.slice(0, 6).forEach((item) => {
        lines.push(
          `  • <code>${escapeTelegramHtml(item.dealCode)}</code> · ${escapeTelegramHtml(item.ctvName || "CTV")}: <b>${escapeTelegramHtml(formatVnd(item.amount))}</b> (${escapeTelegramHtml(item.installmentLabel)})`,
        );
      });
    }
  }

  lines.push("");
  lines.push(`<b>3. Nhắc Tái ký hợp đồng ≤45 ngày (${expiringLeases.length})</b>`);
  if (expiringLeases.length === 0) {
    lines.push("• Không có hợp đồng nào sắp hết hạn trong 45 ngày tới.");
  } else {
    expiringLeases.slice(0, 8).forEach((r) => {
      const remain =
        r.daysLeft < 0
          ? `quá hạn ${Math.abs(r.daysLeft)} ngày`
          : r.daysLeft === 0
            ? "hết hạn hôm nay"
            : `còn ${r.daysLeft} ngày`;
      lines.push(
        `• <code>${escapeTelegramHtml(r.dealCode)}</code> (${escapeTelegramHtml(r.apartmentLabel)}) · Khách ${escapeTelegramHtml(r.clientName)} — <b>${remain}</b> (${escapeTelegramHtml(formatDateVn(r.leaseEndDate))})`,
      );
    });
    if (expiringLeases.length > 8) {
      lines.push(`… và ${expiringLeases.length - 8} hợp đồng khác.`);
    }
  }

  lines.push("");
  lines.push("<b>4. Tài khoản &amp; Đăng ký CTV hôm nay</b>");
  lines.push(`• Tài khoản đăng ký mới hôm nay: <b>${newUsersTodayCount}</b>`);
  lines.push(
    `• Đơn đăng ký làm CTV hôm nay: <b>${newCtvRequestsTodayCount}</b>${pendingCtvTotalCount > 0 ? ` (tổng <b>${pendingCtvTotalCount}</b> đơn CTV đang chờ duyệt)` : ""}`,
  );

  lines.push("");
  lines.push(
    `🔗 <a href="${adminLink("/bookings")}">Lịch hẹn</a> · <a href="${adminLink("/deals")}">Deals &amp; Hoa hồng</a> · <a href="${adminLink("/users")}">Tài khoản &amp; CTV</a>`,
  );

  const sendRes = await sendTelegramMessage(lines.join("\n"), {
    timeoutMs: 8000,
  });

  return {
    ...sendRes,
    stats: {
      todayIso,
      todayBookingsCount: todayBookings.length,
      newUsersTodayCount,
      newCtvRequestsTodayCount,
      pendingCtvTotalCount,
      overdueLandlordCount: overdueLandlord.length,
      dueSoonLandlordCount: dueSoonLandlord.length,
      pendingCtvPayoutCount: pendingCtvPayouts.length,
      expiringLeasesCount: expiringLeases.length,
    },
  };
}
