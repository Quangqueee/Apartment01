import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const PARTNER_SYNC_HEADERS = {
  siteId: "x-sync-site-id",
  timestamp: "x-sync-timestamp",
  signature: "x-sync-signature",
  deliveryId: "x-sync-delivery-id",
} as const;

export const PARTNER_SYNC_MAX_CLOCK_SKEW_MS = 5 * 60 * 1000; // 5 phút chống replay

export type PartnerSyncPayloadMode = "sanitized" | "trusted";

export interface PartnerSyncConfig {
  enabled: boolean;
  siteId: string;
  targetUrl: string;
  targetUrls: string[];
  secret: string;
  allowedOriginSites: string[];
  payloadMode: PartnerSyncPayloadMode;
}

export const PARTNER_SYNC_ENDPOINT_PATH = "/api/partner-sync/apartments";
export const PARTNER_SYNC_STATUS_ENDPOINT_PATH =
  "/api/partner-sync/status-reminders";

/** Chuyển danh sách URL đồng bộ chính/dự phòng sang endpoint khác trên cùng origin đối tác. */
export function derivePartnerSyncEndpointUrls(
  targetUrls: string[],
  endpointPath: string,
): string[] {
  const normalizedPath = endpointPath.startsWith("/")
    ? endpointPath
    : `/${endpointPath}`;
  const out: string[] = [];
  for (const rawUrl of targetUrls) {
    try {
      const parsed = new URL(rawUrl);
      parsed.pathname = normalizedPath;
      parsed.search = "";
      parsed.hash = "";
      out.push(parsed.toString());
    } catch {
      // skip invalid url
    }
  }
  return Array.from(new Set(out));
}

/**
 * Tên miền dự phòng mặc định theo mã hệ thống để đồng bộ không bị gián đoạn
 * khi một trong các tên miền chưa trỏ DNS, đang chuyển miền hoặc tạm lỗi.
 */
const DEFAULT_PARTNER_FALLBACK_TARGETS: Record<string, string[]> = {
  // Website 1 (Hanoi Residences) -> gửi sang Website 2 (Thuê Nhà Hà Nội / thuenhahanoi.com.vn) kèm link gốc Firebase dự phòng
  hanoiresidences: [
    "https://thuenhahanoi.com.vn/api/partner-sync/apartments",
    "https://www.thuenhahanoi.com.vn/api/partner-sync/apartments",
    "https://hunganhland--hunganhland-94ddc.asia-southeast1.hosted.app/api/partner-sync/apartments",
    "https://hunganhland-94ddc.web.app/api/partner-sync/apartments",
    "https://hunganhland-94ddc.firebaseapp.com/api/partner-sync/apartments",
  ],
  "hanoi-residences": [
    "https://thuenhahanoi.com.vn/api/partner-sync/apartments",
    "https://www.thuenhahanoi.com.vn/api/partner-sync/apartments",
    "https://hunganhland--hunganhland-94ddc.asia-southeast1.hosted.app/api/partner-sync/apartments",
    "https://hunganhland-94ddc.web.app/api/partner-sync/apartments",
    "https://hunganhland-94ddc.firebaseapp.com/api/partner-sync/apartments",
  ],
  // Website 2 (Thuê Nhà Hà Nội / hunganhland) -> gửi sang Website 1 (Hanoi Residences)
  hunganhland: [
    "https://hanoiresidences.site/api/partner-sync/apartments",
    "https://hanoiresidences.com/api/partner-sync/apartments",
    "https://quang-apartment.web.app/api/partner-sync/apartments",
    "https://quang-apartment.firebaseapp.com/api/partner-sync/apartments",
  ],
  thuenhahanoi: [
    "https://hanoiresidences.site/api/partner-sync/apartments",
    "https://hanoiresidences.com/api/partner-sync/apartments",
    "https://quang-apartment.web.app/api/partner-sync/apartments",
    "https://quang-apartment.firebaseapp.com/api/partner-sync/apartments",
  ],
};

export function normalizePartnerSyncTargetUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    if (!cleanPath || cleanPath === "/") {
      parsed.pathname = PARTNER_SYNC_ENDPOINT_PATH;
    } else {
      parsed.pathname = cleanPath;
    }
    return parsed.toString();
  } catch {
    return "";
  }
}

function parseTargetUrlList(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/[\n,;]+/)
    .map((entry) => normalizePartnerSyncTargetUrl(entry))
    .filter(Boolean);
}

export function getPartnerSyncConfig(
  env: Record<string, string | undefined> = process.env,
): PartnerSyncConfig {
  const siteId = (
    env.PARTNER_SYNC_SITE_ID ||
    env.NEXT_PUBLIC_SITE_ID ||
    "hanoi-residences"
  ).trim();
  const primaryList = parseTargetUrlList(env.PARTNER_SYNC_TARGET_URL);
  const fallbackList = parseTargetUrlList(env.PARTNER_SYNC_FALLBACK_URLS);
  const builtinFallbacks =
    primaryList.length > 0 || fallbackList.length > 0
      ? DEFAULT_PARTNER_FALLBACK_TARGETS[siteId.toLowerCase()] || []
      : [];

  const targetUrls = Array.from(
    new Set([...primaryList, ...fallbackList, ...builtinFallbacks]),
  );
  const targetUrl = targetUrls[0] || "";
  const secret = (env.PARTNER_SYNC_SECRET || "").trim();
  const enabledFlag = (env.PARTNER_SYNC_ENABLED || "").trim().toLowerCase();
  const enabled = enabledFlag === "true" || enabledFlag === "1";
  const allowedOriginSites = (env.PARTNER_SYNC_ALLOWED_SITES || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const rawPayloadMode = (env.PARTNER_SYNC_PAYLOAD_MODE || "")
    .trim()
    .toLowerCase();
  // Mặc định `trusted`: đối tác (site anh em) nhận đầy đủ thông tin nguồn căn hộ.
  // Chỉ chuyển sang `sanitized` khi cấu hình rõ PARTNER_SYNC_PAYLOAD_MODE=sanitized.
  const payloadMode: PartnerSyncPayloadMode =
    rawPayloadMode === "sanitized" ? "sanitized" : "trusted";

  return {
    enabled,
    siteId,
    targetUrl,
    targetUrls,
    secret,
    allowedOriginSites,
    payloadMode,
  };
}

export const partnerSyncApartmentPayloadSchema = z.object({
  originSiteId: z.string().trim().min(2).max(80),
  originApartmentId: z.string().trim().min(1).max(128),
  originPublicNumber: z.number().int().positive().nullable().optional(),
  sentAt: z.string().trim().min(1).max(60),
  apartment: z.object({
    title: z.string().trim().min(1).max(300),
    sourceCode: z.string().trim().max(100).optional().default(""),
    category: z
      .enum(["serviced_apartment", "condo", "whole_house", "office"])
      .optional()
      .default("serviced_apartment"),
    roomType: z.enum([
      "studio",
      "1n1k",
      "2n1k",
      "3n1k",
      "4n1k",
      "duplex",
      "penthouse",
      "other",
    ]),
    district: z.string().trim().min(1).max(150),
    area: z.number().finite().nonnegative(),
    price: z.number().finite().nonnegative(),
    details: z.string().max(50000).optional().default(""),
    address: z.string().trim().max(500).optional().default(""),
    landlordPhoneNumber: z.string().trim().max(200).optional().default(""),
    commission: z.union([z.string().max(100), z.number().finite()]).optional().default(""),
    status: z.enum(["available", "rented"]).optional().default("available"),
    tags: z.array(z.enum(["pet_friendly", "lake_view"])).max(2).optional().default([]),
    imageUrls: z.array(z.string().trim().min(1).max(2000)).max(50).default([]),
    serviceFees: z.string().max(1000).optional().default(""),
    electricityFee: z.string().max(200).optional().default(""),
    waterFee: z.string().max(200).optional().default(""),
    internetFee: z.string().max(200).optional().default(""),
    deposit: z.string().max(200).optional().default(""),
    minimumLease: z.string().max(200).optional().default(""),
    availabilityCheckedAt: z.string().max(20).optional().default(""),
    expectedAvailableDate: z.string().max(20).optional().default(""),
    aiContent: z
      .object({
        seoTitle: z.string().max(300).optional(),
        seoDescription: z.string().max(1000).optional(),
        description: z.string().max(50000).optional(),
        highlights: z.array(z.string().max(500)).max(20).optional(),
      })
      .nullable()
      .optional(),
  }),
});

export type PartnerSyncApartmentPayload = z.infer<
  typeof partnerSyncApartmentPayloadSchema
>;

export type PartnerSyncOutboundApartmentPayload = Omit<
  PartnerSyncApartmentPayload,
  "apartment"
> & {
  apartment: Omit<
    PartnerSyncApartmentPayload["apartment"],
    "sourceCode" | "address" | "landlordPhoneNumber" | "commission"
  > &
    Partial<
      Pick<
        PartnerSyncApartmentPayload["apartment"],
        "sourceCode" | "address" | "landlordPhoneNumber" | "commission"
      >
    >;
};

export type PartnerInboxReviewStatus = "pending" | "approved" | "rejected";

export interface PartnerApartmentInboxItem {
  id: string;
  originSiteId: string;
  originApartmentId: string;
  originPublicNumber?: number | null;
  deliveryId?: string;
  apartment: PartnerSyncApartmentPayload["apartment"];
  reviewStatus: PartnerInboxReviewStatus;
  reviewNotes?: string;
  importedApartmentId?: string;
  importedPublicNumber?: number;
  mirroredImageCount?: number;
  failedImageCount?: number;
  reviewedByUid?: string;
  reviewedByName?: string;
  receivedAt: string;
  reviewedAt?: string;
  updatedAt: string;
}

export interface PartnerSyncOutboxItem {
  id: string; // apartmentId gốc
  apartmentId: string;
  publicNumber?: number | null;
  title: string;
  sourceCode?: string;
  district?: string;
  price?: number;
  targetUrl: string;
  triedUrls?: string[];
  status: "queued" | "sent" | "failed" | "skipped";
  duplicateOnPartner?: boolean;
  partnerInboxId?: string;
  httpStatus?: number;
  lastError?: string;
  attempts: number;
  createdAt: string;
  updatedAt: string;
}

export type PartnerStatusReminderAction = "push" | "status_change" | "price_change";
export type PartnerStatusReminderState = "available" | "unconfirmed" | "rented";
export type PartnerStatusReminderStatus = "pending" | "applied" | "dismissed";

export const partnerSyncStatusEventItemSchema = z.object({
  apartmentId: z.string().trim().min(1).max(128),
  publicNumber: z.number().int().positive().nullable().optional(),
  title: z.string().trim().max(300).optional().default(""),
  sourceCode: z.string().trim().max(100).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
  landlordPhoneNumber: z.string().trim().max(200).optional(),
  commission: z.union([z.string().max(100), z.number().finite()]).optional(),
  details: z.string().max(50000).optional(),
  district: z.string().trim().max(150).optional().default(""),
  price: z.number().finite().nonnegative().optional().default(0),
  availabilityCheckedAt: z.string().trim().max(20).optional().default(""),
  linkedOriginSiteId: z.string().trim().max(80).optional().default(""),
  linkedOriginApartmentId: z.string().trim().max(128).optional().default(""),
});

export const partnerSyncStatusEventSchema = z.object({
  originSiteId: z.string().trim().min(2).max(80),
  sentAt: z.string().trim().min(1).max(60),
  action: z.enum(["push", "status_change", "price_change"]),
  nextState: z.enum(["available", "unconfirmed", "rented"]),
  actorName: z.string().trim().max(120).optional().default(""),
  eventId: z.string().trim().max(128).optional().default(""),
  syncHop: z.number().int().min(0).max(5).optional().default(0),
  triggerSource: z
    .enum(["telesale", "admin", "detail", "unknown"])
    .optional()
    .default("unknown"),
  suggestedPush: z.boolean().optional().default(false),
  items: z.array(partnerSyncStatusEventItemSchema).min(1),
});

export type PartnerSyncStatusEventPayload = z.infer<
  typeof partnerSyncStatusEventSchema
>;

export interface PartnerStatusReminderItem {
  id: string;
  originSiteId: string;
  originApartmentId: string;
  originPublicNumber?: number | null;
  title: string;
  sourceCode?: string;
  address?: string;
  landlordPhoneNumber?: string;
  commission?: string | number;
  details?: string;
  district?: string;
  price?: number;
  action: PartnerStatusReminderAction;
  nextState: PartnerStatusReminderState;
  suggestedPrice?: number;
  availabilityCheckedAt?: string;
  actorName?: string;
  eventId?: string;
  syncHop?: number;
  triggerSource?: "telesale" | "admin" | "detail" | "unknown";
  suggestedPush?: boolean;
  matchedApartmentId?: string;
  matchedPublicNumber?: number | null;
  matchedTitle?: string;
  matchedSourceCode?: string;
  reminderStatus: PartnerStatusReminderStatus;
  receivedAt: string;
  updatedAt: string;
  resolvedAt?: string;
  resolvedByUid?: string;
  resolvedByName?: string;
}

export function normalizePartnerSiteId(siteId?: string | null): string {
  return String(siteId || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** ID xác định theo (originSiteId, originApartmentId) để cập nhật nối tiếp khi đối tác đổi trạng thái/push lại. */
export function buildPartnerStatusReminderId(
  originSiteId: string,
  originApartmentId: string,
): string {
  const hash = createHash("sha256")
    .update(`${originSiteId.trim()}::${originApartmentId.trim()}`)
    .digest("hex")
    .slice(0, 32);
  return `psrem_${hash}`;
}

/**
 * Tạo chữ ký HMAC-SHA256 cho payload gửi sang đối tác: HMAC(secret, `${timestamp}.${rawBody}`).
 */
export function signPartnerSyncPayload(
  rawBody: string,
  timestamp: string,
  secret: string,
): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
}

export interface VerifySignatureResult {
  ok: boolean;
  reason?: string;
}

/**
 * Xác thực request nhận về từ website đối tác bằng timingSafeEqual + kiểm tra replay timestamp.
 */
export function verifyPartnerSyncRequest(params: {
  rawBody: string;
  siteIdHeader: string | null;
  timestampHeader: string | null;
  signatureHeader: string | null;
  secret: string;
  localSiteId: string;
  allowedOriginSites?: string[];
  nowMs?: number;
}): VerifySignatureResult {
  const {
    rawBody,
    siteIdHeader,
    timestampHeader,
    signatureHeader,
    secret,
    localSiteId,
    allowedOriginSites = [],
    nowMs = Date.now(),
  } = params;

  if (!secret) {
    return {
      ok: false,
      reason: "Server nhận chưa cấu hình PARTNER_SYNC_SECRET.",
    };
  }

  const originSite = (siteIdHeader || "").trim();
  const timestamp = (timestampHeader || "").trim();
  const signature = (signatureHeader || "").trim();

  if (!originSite || !timestamp || !signature) {
    return {
      ok: false,
      reason: "Thiếu header xác thực đồng bộ đối tác.",
    };
  }

  // Chống tự bắn về chính mình (loop guard)
  const normOrigin = normalizePartnerSiteId(originSite);
  const normLocal = normalizePartnerSiteId(localSiteId);
  if (normOrigin && normLocal && normOrigin === normLocal) {
    return {
      ok: false,
      reason: "Từ chối đồng bộ: originSiteId trùng với hệ thống hiện tại.",
    };
  }

  const normalizedAllowed = allowedOriginSites
    .map((s) => normalizePartnerSiteId(s))
    .filter(Boolean);
  if (
    normalizedAllowed.length > 0 &&
    !normalizedAllowed.includes(normOrigin)
  ) {
    return {
      ok: false,
      reason: `Website nguồn (${originSite}) không nằm trong danh sách đối tác được phép.`,
    };
  }

  const tsNum = Number(timestamp);
  if (
    !Number.isFinite(tsNum) ||
    Math.abs(nowMs - tsNum) > PARTNER_SYNC_MAX_CLOCK_SKEW_MS
  ) {
    return {
      ok: false,
      reason: "Timestamp đồng bộ đã hết hạn hoặc lệch đồng hồ quá 5 phút.",
    };
  }

  const expectedHex = signPartnerSyncPayload(rawBody, timestamp, secret);
  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const actualBuf = Buffer.from(signature, "utf8");

  if (
    expectedBuf.length !== actualBuf.length ||
    !timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return {
      ok: false,
      reason: "Chữ ký xác thực đồng bộ không hợp lệ.",
    };
  }

  return { ok: true };
}

/**
 * ID xác định theo (originSiteId, originApartmentId) để chống lưu trùng tuyệt đối.
 */
export function buildPartnerInboxId(
  originSiteId: string,
  originApartmentId: string,
): string {
  const hash = createHash("sha256")
    .update(`${originSiteId.trim()}::${originApartmentId.trim()}`)
    .digest("hex")
    .slice(0, 32);
  return `pinbox_${hash}`;
}

/**
 * Kiểm tra điều kiện chống vòng lặp vô hạn ở chiều gửi đi:
 * CHỈ gửi căn hộ gốc tạo trực tiếp trên hệ thống hiện tại (`originType === "local"`),
 * KHÔNG BAO GIỜ bắn ngược căn hộ nhận từ đối tác (`originType === "partner"`).
 */
export function isEligibleForOutboundPartnerSync(
  apartmentData: Record<string, unknown> | null | undefined,
  localSiteId: string,
): boolean {
  if (!apartmentData) return false;
  const syncMeta = apartmentData.syncMeta as
    | { originType?: string; originSiteId?: string }
    | null
    | undefined;

  if (syncMeta) {
    if (syncMeta.originType === "partner") return false;
    if (syncMeta.originSiteId && syncMeta.originSiteId !== localSiteId) {
      return false;
    }
  }
  return true;
}

const BLOCKED_HOST_PATTERNS = [
  /^169\.254\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^0\./,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
  /^metadata\.google\.internal$/i,
];

/**
 * Kiểm tra URL ảnh an toàn trước khi server tải về lưu sang Firebase Storage nội bộ (chống SSRF).
 */
export function isSafePartnerImageUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host === "127.0.0.1") return false;
    if (BLOCKED_HOST_PATTERNS.some((re) => re.test(host))) return false;
    return true;
  } catch {
    return false;
  }
}
