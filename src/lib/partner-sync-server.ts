import { randomUUID } from "node:crypto";
import {
  adminDb,
  adminStorage,
  adminStorageBucketName,
} from "@/firebase/admin-init";
import {
  PARTNER_SYNC_HEADERS,
  PARTNER_SYNC_STATUS_ENDPOINT_PATH,
  derivePartnerSyncEndpointUrls,
  getPartnerSyncConfig,
  isEligibleForOutboundPartnerSync,
  isSafePartnerImageUrl,
  signPartnerSyncPayload,
  type PartnerStatusReminderAction,
  type PartnerStatusReminderState,
  type PartnerSyncApartmentPayload,
  type PartnerSyncOutboxItem,
  type PartnerSyncStatusEventPayload,
} from "@/lib/partner-sync";
import { fitPhoneListToLength } from "@/lib/phone-list";

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15MB — khớp storage.rules
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const OUTBOUND_FETCH_TIMEOUT_MS = 8_000;

function extensionFromContentType(contentType: string): string {
  const lower = contentType.toLowerCase();
  if (lower.includes("webp")) return "webp";
  if (lower.includes("png")) return "png";
  if (lower.includes("gif")) return "gif";
  if (lower.includes("avif")) return "avif";
  if (lower.includes("heic")) return "heic";
  return "jpg";
}

function normalizeAiContentForSync(
  raw: unknown,
): PartnerSyncApartmentPayload["apartment"]["aiContent"] {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const seoTitle = typeof obj.seoTitle === "string" ? obj.seoTitle.slice(0, 300) : undefined;
  const seoDescription =
    typeof obj.seoDescription === "string"
      ? obj.seoDescription.slice(0, 1000)
      : undefined;
  const description =
    typeof obj.description === "string" ? obj.description.slice(0, 50000) : undefined;
  const highlights = Array.isArray(obj.highlights)
    ? obj.highlights
        .filter((h): h is string => typeof h === "string" && h.trim().length > 0)
        .map((h) => h.slice(0, 500))
        .slice(0, 20)
    : undefined;

  if (!seoTitle && !seoDescription && !description && !highlights?.length) {
    return null;
  }
  return {
    ...(seoTitle ? { seoTitle } : {}),
    ...(seoDescription ? { seoDescription } : {}),
    ...(description ? { description } : {}),
    ...(highlights?.length ? { highlights } : {}),
  };
}

/**
 * Đóng gói dữ liệu kho căn hộ để gửi sang đối tác.
 * Bao gồm đầy đủ thông tin kho phòng (địa chỉ, mã nguồn, SĐT hiển thị, hoa hồng, chi phí, ảnh)
 * nhưng TUYỆT ĐỐI loại bỏ actualLandlordPhone (landlordContacts) và mọi dữ liệu khách hàng.
 */
export function buildOutboundApartmentPayload(params: {
  apartmentId: string;
  publicNumber?: number | null;
  apartmentData: Record<string, unknown>;
  originSiteId: string;
}): PartnerSyncApartmentPayload {
  const { apartmentId, publicNumber, apartmentData, originSiteId } = params;

  const rawCategory = String(apartmentData.category || "serviced_apartment");
  const category = (
    ["serviced_apartment", "condo", "whole_house", "office"].includes(rawCategory)
      ? rawCategory
      : "serviced_apartment"
  ) as PartnerSyncApartmentPayload["apartment"]["category"];

  const rawRoomType = String(apartmentData.roomType || "studio");
  const roomType = (
    [
      "studio",
      "1n1k",
      "2n1k",
      "3n1k",
      "4n1k",
      "duplex",
      "penthouse",
      "other",
    ].includes(rawRoomType)
      ? rawRoomType
      : "other"
  ) as PartnerSyncApartmentPayload["apartment"]["roomType"];

  const rawTags = Array.isArray(apartmentData.tags)
    ? apartmentData.tags.filter(
        (t): t is "pet_friendly" | "lake_view" =>
          t === "pet_friendly" || t === "lake_view",
      )
    : [];

  const imageUrls = Array.isArray(apartmentData.imageUrls)
    ? apartmentData.imageUrls
        .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
        .slice(0, 50)
    : [];

  const commissionRaw = apartmentData.commission;
  const commission =
    typeof commissionRaw === "number" || typeof commissionRaw === "string"
      ? commissionRaw
      : "";

  return {
    originSiteId,
    originApartmentId: apartmentId,
    originPublicNumber:
      typeof publicNumber === "number" && Number.isSafeInteger(publicNumber)
        ? publicNumber
        : null,
    sentAt: new Date().toISOString(),
    apartment: {
      title: String(apartmentData.title || "").trim() || "Căn hộ cho thuê",
      sourceCode: String(apartmentData.sourceCode || "").trim(),
      category,
      roomType,
      district: String(apartmentData.district || "").trim() || "Hà Nội",
      area: Math.max(0, Number(apartmentData.area) || 0),
      price: Math.max(0, Number(apartmentData.price) || 0),
      details: String(apartmentData.details || ""),
      address: String(apartmentData.address || "").trim(),
      landlordPhoneNumber: fitPhoneListToLength(
        String(apartmentData.landlordPhoneNumber || ""),
        40,
      ),
      commission,
      status: apartmentData.status === "rented" ? "rented" : "available",
      tags: rawTags,
      imageUrls,
      serviceFees: String(apartmentData.serviceFees || ""),
      electricityFee: String(apartmentData.electricityFee || ""),
      waterFee: String(apartmentData.waterFee || ""),
      internetFee: String(apartmentData.internetFee || ""),
      deposit: String(apartmentData.deposit || ""),
      minimumLease: String(apartmentData.minimumLease || ""),
      availabilityCheckedAt: String(apartmentData.availabilityCheckedAt || ""),
      expectedAvailableDate: String(apartmentData.expectedAvailableDate || ""),
      aiContent: normalizeAiContentForSync(apartmentData.aiContent),
    },
  };
}

export interface DispatchResult {
  status: "sent" | "failed" | "skipped";
  targetUrl?: string;
  triedUrls?: string[];
  httpStatus?: number;
  partnerInboxId?: string;
  duplicateOnPartner?: boolean;
  error?: string;
}

function shouldFallbackToNextTarget(
  httpStatus: number,
  bodyJson: Record<string, unknown>,
): boolean {
  // 400/401/403 kèm JSON error từ API đối tác nghĩa là đã chạm đúng endpoint nhận -> không cần thử miền khác
  if (
    (httpStatus === 400 || httpStatus === 401 || httpStatus === 403) &&
    typeof bodyJson.error === "string" &&
    bodyJson.error.trim().length > 0
  ) {
    return false;
  }
  // 404, 405, 5xx hoặc trang HTML lỗi của proxy/hosting -> chuyển sang miền dự phòng
  return true;
}

/**
 * Chiều gửi đi: gửi căn hộ gốc mới tạo sang đầu nhận của website đối tác kèm HMAC-SHA256.
 * Hỗ trợ thử tuần tự danh sách nhiều tên miền dự phòng (`config.targetUrls`).
 * Khóa chống lặp vô hạn: chỉ gửi nếu là căn tạo trực tiếp từ hệ thống hiện tại (`originType === "local"`).
 */
export async function dispatchApartmentToPartner(params: {
  apartmentId: string;
  publicNumber?: number | null;
  apartmentData: Record<string, unknown>;
  forceRecordOnDisabled?: boolean;
}): Promise<DispatchResult> {
  const {
    apartmentId,
    publicNumber,
    apartmentData,
    forceRecordOnDisabled = false,
  } = params;
  const config = getPartnerSyncConfig();

  // Lớp bảo vệ chống vòng lặp vô hạn
  if (!isEligibleForOutboundPartnerSync(apartmentData, config.siteId)) {
    return {
      status: "skipped",
      error: "Căn hộ có nguồn từ đối tác nên không bắn ngược lại.",
    };
  }

  if (!config.enabled || config.targetUrls.length === 0 || !config.secret) {
    if (forceRecordOnDisabled) {
      return {
        status: "skipped",
        error:
          "Chưa bật PARTNER_SYNC_ENABLED hoặc thiếu PARTNER_SYNC_TARGET_URL / PARTNER_SYNC_SECRET.",
      };
    }
    return { status: "skipped" };
  }

  const outboxRef = adminDb.doc(`partner_sync_outbox/${apartmentId}`);
  const prevSnap = await outboxRef.get().catch(() => null);
  const prevData = prevSnap?.exists ? prevSnap.data() || {} : {};
  const attempts = (Number(prevData.attempts) || 0) + 1;
  const nowIso = new Date().toISOString();

  const payload = buildOutboundApartmentPayload({
    apartmentId,
    publicNumber,
    apartmentData,
    originSiteId: config.siteId,
  });

  const rawBody = JSON.stringify(payload);
  const deliveryId = randomUUID();

  let result: DispatchResult | null = null;
  let effectiveTargetUrl = config.targetUrl;
  const triedUrls: string[] = [];
  const attemptErrors: string[] = [];

  for (const targetUrl of config.targetUrls) {
    triedUrls.push(targetUrl);
    const timestamp = String(Date.now());
    const signature = signPartnerSyncPayload(rawBody, timestamp, config.secret);

    try {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        OUTBOUND_FETCH_TIMEOUT_MS,
      );

      try {
        const response = await fetch(targetUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            [PARTNER_SYNC_HEADERS.siteId]: config.siteId,
            [PARTNER_SYNC_HEADERS.timestamp]: timestamp,
            [PARTNER_SYNC_HEADERS.signature]: signature,
            [PARTNER_SYNC_HEADERS.deliveryId]: deliveryId,
          },
          body: rawBody,
          signal: controller.signal,
        });

        const bodyJson = (await response.json().catch(() => ({}))) as Record<
          string,
          unknown
        >;

        if (response.ok) {
          effectiveTargetUrl = targetUrl;
          result = {
            status: "sent",
            targetUrl,
            triedUrls,
            httpStatus: response.status,
            partnerInboxId:
              typeof bodyJson.inboxId === "string"
                ? bodyJson.inboxId
                : undefined,
            duplicateOnPartner: Boolean(bodyJson.duplicate),
          };
          break;
        }

        const errText =
          typeof bodyJson.error === "string"
            ? bodyJson.error
            : `HTTP ${response.status}`;

        if (!shouldFallbackToNextTarget(response.status, bodyJson)) {
          effectiveTargetUrl = targetUrl;
          result = {
            status: "failed",
            targetUrl,
            triedUrls,
            httpStatus: response.status,
            error: errText,
          };
          break;
        }

        attemptErrors.push(`${targetUrl} (${errText})`);
        result = {
          status: "failed",
          targetUrl,
          triedUrls,
          httpStatus: response.status,
          error: errText,
        };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.name === "AbortError"
            ? "timeout"
            : err.message
          : "lỗi mạng";
      attemptErrors.push(`${targetUrl} (${errMsg})`);
      result = {
        status: "failed",
        targetUrl,
        triedUrls,
        error: errMsg,
      };
    }
  }

  const finalResult: DispatchResult = result || {
    status: "failed",
    targetUrl: effectiveTargetUrl,
    triedUrls,
    error: "Không có đầu nhận đối tác nào phản hồi.",
  };

  if (finalResult.status === "failed" && attemptErrors.length > 1) {
    finalResult.error = `Đã thử ${attemptErrors.length} tên miền đối tác nhưng đều lỗi: ${attemptErrors.join(" | ")}`;
  }

  const outboxRecord: PartnerSyncOutboxItem = {
    id: apartmentId,
    apartmentId,
    publicNumber:
      typeof publicNumber === "number" ? publicNumber : null,
    title: payload.apartment.title,
    sourceCode: payload.apartment.sourceCode,
    district: payload.apartment.district,
    price: payload.apartment.price,
    targetUrl: effectiveTargetUrl,
    triedUrls,
    status: finalResult.status,
    ...(finalResult.duplicateOnPartner !== undefined
      ? { duplicateOnPartner: finalResult.duplicateOnPartner }
      : {}),
    ...(finalResult.partnerInboxId
      ? { partnerInboxId: finalResult.partnerInboxId }
      : {}),
    ...(finalResult.httpStatus !== undefined
      ? { httpStatus: finalResult.httpStatus }
      : {}),
    ...(finalResult.error ? { lastError: finalResult.error } : { lastError: "" }),
    attempts,
    createdAt: String(prevData.createdAt || nowIso),
    updatedAt: nowIso,
  };

  await outboxRef.set(outboxRecord, { merge: true }).catch((err) => {
    console.error("Failed writing partner_sync_outbox:", err);
  });

  return finalResult;
}

/**
 * Tải toàn bộ ảnh từ nguồn đối tác và lưu độc lập vào Firebase Storage của hệ thống hiện tại
 * theo đúng path `apartments/{approverUid}/{fileName}` trong storage.rules.
 */
export async function mirrorPartnerImagesToLocalStorage(params: {
  sourceImageUrls: string[];
  approverUid: string;
}): Promise<{
  mirroredUrls: string[];
  failedCount: number;
  totalSourceCount: number;
}> {
  const { sourceImageUrls, approverUid } = params;
  const cleanUrls = sourceImageUrls
    .map((u) => (typeof u === "string" ? u.trim() : ""))
    .filter(Boolean)
    .slice(0, 50);

  if (cleanUrls.length === 0) {
    return { mirroredUrls: [], failedCount: 0, totalSourceCount: 0 };
  }

  const bucket = adminStorage.bucket(adminStorageBucketName);
  const results: Array<string | null> = new Array(cleanUrls.length).fill(null);
  let failedCount = 0;

  const CONCURRENCY = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < cleanUrls.length) {
      const idx = cursor++;
      const url = cleanUrls[idx];

      if (!isSafePartnerImageUrl(url)) {
        failedCount += 1;
        continue;
      }

      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        IMAGE_FETCH_TIMEOUT_MS,
      );

      try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) {
          failedCount += 1;
          continue;
        }
        const contentType = res.headers.get("content-type") || "image/jpeg";
        if (!contentType.toLowerCase().startsWith("image/")) {
          failedCount += 1;
          continue;
        }
        const arrayBuf = await res.arrayBuffer();
        if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_IMAGE_BYTES) {
          failedCount += 1;
          continue;
        }

        const ext = extensionFromContentType(contentType);
        const downloadToken = randomUUID();
        const objectPath = `apartments/${approverUid}/${Date.now()}-${idx}-${randomUUID().slice(0, 8)}.${ext}`;
        const file = bucket.file(objectPath);

        await file.save(Buffer.from(arrayBuf), {
          resumable: false,
          metadata: {
            contentType,
            cacheControl: "public, max-age=31536000",
            metadata: {
              firebaseStorageDownloadTokens: downloadToken,
            },
          },
        });

        const encodedPath = encodeURIComponent(objectPath);
        results[idx] =
          `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodedPath}?alt=media&token=${downloadToken}`;
      } catch {
        failedCount += 1;
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, cleanUrls.length) }, () =>
      worker(),
    ),
  );

  return {
    mirroredUrls: results.filter((u): u is string => Boolean(u)),
    failedCount,
    totalSourceCount: cleanUrls.length,
  };
}

function sanitizeOutboundActorName(raw?: string): string {
  const cleaned = String(raw || "")
    .replace(/\S+@\S+\.\S+/g, "")
    .replace(/\+?\d[\d .-]{6,}\d/g, "")
    .trim();
  return cleaned || "Nhân sự đối tác";
}

/**
 * Gửi thông báo nhắc đối tác đồng bộ trạng thái phòng hoặc Push căn hộ lên đầu (chunk 200 item/request, không giới hạn tổng số lượng).
 */
export async function dispatchStatusReminderToPartner(params: {
  action: PartnerStatusReminderAction;
  nextState: PartnerStatusReminderState;
  actorName?: string;
  triggerSource?: "telesale" | "admin" | "detail" | "unknown";
  suggestedPush?: boolean;
  syncHop?: number;
  skipPartnerSync?: boolean;
  items: PartnerSyncStatusEventPayload["items"];
}): Promise<{
  status: "sent" | "failed" | "skipped";
  sentCount: number;
  failedCount: number;
  targetUrl?: string;
  error?: string;
}> {
  const {
    action,
    nextState,
    actorName = "",
    triggerSource = "unknown",
    suggestedPush = action === "push",
    syncHop = 0,
    skipPartnerSync = false,
    items,
  } = params;

  // Loop Guard #1: không bao giờ bắn tiếp sự kiện xuất phát từ đối tác hoặc được đánh dấu bỏ qua
  if (skipPartnerSync || syncHop > 0 || items.length === 0) {
    return { status: "skipped", sentCount: 0, failedCount: 0 };
  }

  const config = getPartnerSyncConfig();
  const targetUrls = derivePartnerSyncEndpointUrls(
    config.targetUrls,
    PARTNER_SYNC_STATUS_ENDPOINT_PATH,
  );
  if (!config.enabled || targetUrls.length === 0 || !config.secret) {
    return {
      status: "skipped",
      sentCount: 0,
      failedCount: 0,
      error: "Chưa bật PARTNER_SYNC_ENABLED hoặc thiếu URL/Secret đồng bộ đối tác.",
    };
  }

  const CHUNK_SIZE = 200;
  let sentCount = 0;
  let failedCount = 0;
  let lastTargetUrl = targetUrls[0];
  let lastError = "";
  const safeActor = sanitizeOutboundActorName(actorName);

  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const chunk = items.slice(i, i + CHUNK_SIZE);
    const eventId = randomUUID();
    const payload: PartnerSyncStatusEventPayload = {
      originSiteId: config.siteId,
      sentAt: new Date().toISOString(),
      action,
      nextState,
      actorName: safeActor,
      eventId,
      syncHop: 0,
      triggerSource,
      suggestedPush: Boolean(suggestedPush || action === "push"),
      items: chunk,
    };
    const rawBody = JSON.stringify(payload);
    const deliveryId = randomUUID();
    let chunkSent = false;

    for (const targetUrl of targetUrls) {
      const timestamp = String(Date.now());
      const signature = signPartnerSyncPayload(rawBody, timestamp, config.secret);

      try {
        const controller = new AbortController();
        const timeout = setTimeout(
          () => controller.abort(),
          OUTBOUND_FETCH_TIMEOUT_MS,
        );

        try {
          const response = await fetch(targetUrl, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              [PARTNER_SYNC_HEADERS.siteId]: config.siteId,
              [PARTNER_SYNC_HEADERS.timestamp]: timestamp,
              [PARTNER_SYNC_HEADERS.signature]: signature,
              [PARTNER_SYNC_HEADERS.deliveryId]: deliveryId,
            },
            body: rawBody,
            signal: controller.signal,
          });
          const bodyJson = (await response.json().catch(() => ({}))) as Record<
            string,
            unknown
          >;
          if (response.ok) {
            chunkSent = true;
            lastTargetUrl = targetUrl;
            break;
          }
          const errText =
            typeof bodyJson.error === "string"
              ? bodyJson.error
              : `HTTP ${response.status}`;
          lastError = errText;
          if (!shouldFallbackToNextTarget(response.status, bodyJson)) {
            break;
          }
        } finally {
          clearTimeout(timeout);
        }
      } catch (err) {
        lastError =
          err instanceof Error
            ? err.name === "AbortError"
              ? "timeout"
              : err.message
            : "lỗi mạng";
      }
    }

    if (chunkSent) {
      sentCount += chunk.length;
    } else {
      failedCount += chunk.length;
    }
  }

  return {
    status: sentCount > 0 ? "sent" : "failed",
    sentCount,
    failedCount,
    targetUrl: lastTargetUrl,
    ...(lastError ? { error: lastError } : {}),
  };
}
