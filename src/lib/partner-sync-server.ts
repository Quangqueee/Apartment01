import { randomUUID } from "node:crypto";
import { after } from "next/server";
import {
  adminDb,
  adminStorage,
  adminStorageBucketName,
} from "@/firebase/admin-init";
import { maskPublicAddressInMultilineText, mergeApartmentPrivateDocs } from "@/lib/apartment-pii";
import { sanitizePublicDetails } from "@/lib/ctv-share-kit";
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
  type PartnerSyncOutboundApartmentPayload,
  type PartnerSyncOutboxItem,
  type PartnerSyncPayloadMode,
  type PartnerSyncStatusEventPayload,
} from "@/lib/partner-sync";
import { fitPhoneListToLength } from "@/lib/phone-list";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";
import type { Apartment } from "@/lib/types";

const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15MB — khớp storage.rules
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const OUTBOUND_FETCH_TIMEOUT_MS = 8_000;
const PRIVATE_DOCS_CHUNK_SIZE = 100; // 100 căn = 200 refs / lần getAll

type ApartmentPrivateDocs = {
  contact: Record<string, unknown> | null;
  staff: Record<string, unknown> | null;
};

/**
 * Đọc `/apartments/{id}/private/contact` + `/private/staff` theo lô (Admin SDK).
 * Sau khi `migrate-apartment-pii.cjs --apply` xóa PII ở root, đây là nguồn duy nhất
 * của address / landlordPhoneNumber / sourceCode / commission / details thô / rawTitle.
 */
async function loadApartmentPrivateDocs(
  ids: string[],
): Promise<Map<string, ApartmentPrivateDocs>> {
  const out = new Map<string, ApartmentPrivateDocs>();
  const uniqueIds = Array.from(
    new Set(ids.map((id) => String(id || "").trim()).filter(Boolean)),
  );
  for (let i = 0; i < uniqueIds.length; i += PRIVATE_DOCS_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + PRIVATE_DOCS_CHUNK_SIZE);
    const refs = chunk.flatMap((id) => [
      adminDb.doc(`apartments/${id}/private/contact`),
      adminDb.doc(`apartments/${id}/private/staff`),
    ]);
    const snaps = await adminDb.getAll(...refs);
    chunk.forEach((id, j) => {
      const contactSnap = snaps[j * 2];
      const staffSnap = snaps[j * 2 + 1];
      out.set(id, {
        contact: contactSnap?.exists
          ? ((contactSnap.data() || {}) as Record<string, unknown>)
          : null,
        staff: staffSnap?.exists
          ? ((staffSnap.data() || {}) as Record<string, unknown>)
          : null,
      });
    });
  }
  return out;
}

/**
 * Ghép dữ liệu root + `/private/{contact,staff}` trước khi đóng gói payload gửi đối tác.
 * Dữ liệu private được ưu tiên (giống `mergeApartmentPrivateDocs`), root chỉ làm fallback.
 * Lỗi đọc private không chặn đồng bộ: giữ nguyên dữ liệu caller đã truyền (caller hiện đều truyền bản đã hydrate).
 */
export async function hydrateApartmentDataForPartnerSync(
  apartmentId: string,
  apartmentData: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  try {
    const entry = (await loadApartmentPrivateDocs([apartmentId])).get(
      apartmentId.trim(),
    );
    if (!entry || (!entry.contact && !entry.staff)) return apartmentData;
    return mergeApartmentPrivateDocs(
      apartmentData as Partial<Apartment>,
      entry.contact,
      entry.staff,
    ) as unknown as Record<string, unknown>;
  } catch (err) {
    console.error("partner sync: failed reading apartment private docs:", err);
    return apartmentData;
  }
}

/** Bổ sung đầy đủ thông tin nguồn từ `/private/{contact,staff}` cho từng item nhắc trạng thái. */
async function enrichStatusItemsWithPrivate(
  items: PartnerSyncStatusEventPayload["items"],
): Promise<PartnerSyncStatusEventPayload["items"]> {
  let privateMap = new Map<string, ApartmentPrivateDocs>();
  try {
    privateMap = await loadApartmentPrivateDocs(items.map((it) => it.apartmentId));
  } catch (err) {
    console.error("partner sync: failed reading private docs for status items:", err);
  }
  return items.map((item) => {
    const entry = privateMap.get(item.apartmentId.trim());
    const contact = entry?.contact || {};
    const staff = entry?.staff || {};
    const pickString = (value: unknown, fallback: unknown) =>
      typeof value === "string" && value.trim()
        ? value
        : typeof fallback === "string"
          ? fallback
          : "";
    const commissionRaw =
      staff.commission !== undefined && staff.commission !== null
        ? staff.commission
        : item.commission;
    return {
      ...item,
      title: pickString(staff.rawTitle, item.title).trim().slice(0, 300),
      sourceCode: pickString(staff.sourceCode, item.sourceCode).trim().slice(0, 100),
      address: pickString(contact.address, item.address).trim().slice(0, 500),
      landlordPhoneNumber: fitPhoneListToLength(
        pickString(contact.landlordPhoneNumber, item.landlordPhoneNumber),
        200,
      ),
      commission:
        typeof commissionRaw === "number" && Number.isFinite(commissionRaw)
          ? commissionRaw
          : typeof commissionRaw === "string"
            ? commissionRaw.slice(0, 100)
            : "",
      details: pickString(staff.details, item.details).slice(0, 50000),
    };
  });
}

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

function sanitizeAiContentForOutbound(
  raw: unknown,
  district: string,
  rawAddress: string,
  tags: string[],
): PartnerSyncApartmentPayload["apartment"]["aiContent"] {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const seoTitle = cleanSeoTitle(
    maskPublicAddressInText(
      typeof obj.seoTitle === "string" ? obj.seoTitle : "",
      district,
      rawAddress,
    ),
    district,
  );
  const seoDescription = stripSensitiveSeoText(
    maskPublicAddressInText(
      typeof obj.seoDescription === "string" ? obj.seoDescription : "",
      district,
      rawAddress,
    ),
  );
  const description = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(
      typeof obj.description === "string" ? obj.description : "",
      district,
      rawAddress,
    ),
  );
  const maskedHighlights = Array.isArray(obj.highlights)
    ? obj.highlights.map((h) =>
        typeof h === "string"
          ? maskPublicAddressInText(h, district, rawAddress)
          : h,
      )
    : [];
  const highlights = dedupeApartmentHighlights(maskedHighlights, {
    tags,
    includeTagLabels: false,
  });

  return normalizeAiContentForSync({
    seoTitle,
    seoDescription,
    description,
    highlights,
  });
}

/**
 * Đóng gói dữ liệu kho căn hộ để gửi sang đối tác.
 * - `trusted` (mặc định): gửi đầy đủ thông tin nguồn căn hộ (address, landlordPhoneNumber, sourceCode,
 *   commission, details thô) cho site anh em tin cậy. Không bao giờ gửi actualLandlordPhone,
 *   contactPhone, adminNotes hay dữ liệu khách hàng/leads.
 * - `sanitized`: loại bỏ hoàn toàn address, landlordPhoneNumber, sourceCode, commission,
 *   che địa chỉ chính xác trong title/details/aiContent và lọc bỏ hoa hồng/SĐT/mã nguồn.
 *
 * `apartmentData` phải là bản đã ghép `/private/{contact,staff}` (xem `hydrateApartmentDataForPartnerSync`).
 */
export function buildOutboundApartmentPayload(params: {
  apartmentId: string;
  publicNumber?: number | null;
  apartmentData: Record<string, unknown>;
  originSiteId: string;
  mode?: PartnerSyncPayloadMode;
}): PartnerSyncOutboundApartmentPayload {
  const {
    apartmentId,
    publicNumber,
    apartmentData,
    originSiteId,
    mode = "trusted",
  } = params;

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

  const rawDistrict = String(apartmentData.district || "").trim();
  const district = rawDistrict || "Hà Nội";
  const rawAddress = String(apartmentData.address || "").trim();
  const rawTitle = String(apartmentData.title || "").trim();
  const rawDetails = String(apartmentData.details || "");

  const basePublicFields = {
    category,
    roomType,
    district,
    area: Math.max(0, Number(apartmentData.area) || 0),
    price: Math.max(0, Number(apartmentData.price) || 0),
    status: (apartmentData.status === "rented" ? "rented" : "available") as
      | "available"
      | "rented",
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
  };

  if (mode === "trusted") {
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
        ...basePublicFields,
        title: rawTitle || "Căn hộ cho thuê",
        sourceCode: String(apartmentData.sourceCode || "").trim(),
        details: rawDetails,
        address: rawAddress,
        landlordPhoneNumber: fitPhoneListToLength(
          String(apartmentData.landlordPhoneNumber || ""),
          200,
        ),
        commission,
        aiContent: normalizeAiContentForSync(apartmentData.aiContent),
      },
    };
  }

  const safeTitle = (
    maskPublicAddressInText(rawTitle, rawDistrict, rawAddress) ||
    (rawDistrict ? `Căn hộ tại ${rawDistrict}` : "Căn hộ cho thuê")
  ).slice(0, 300);

  const sanitizedAiContent = sanitizeAiContentForOutbound(
    apartmentData.aiContent,
    rawDistrict,
    rawAddress,
    rawTags,
  );
  const safeDetails = sanitizedAiContent?.description
    ? ""
    : stripSensitiveSeoText(
        maskPublicAddressInMultilineText(
          sanitizePublicDetails(rawDetails),
          rawDistrict,
          rawAddress,
        ),
      ).slice(0, 50000);

  return {
    originSiteId,
    originApartmentId: apartmentId,
    originPublicNumber:
      typeof publicNumber === "number" && Number.isSafeInteger(publicNumber)
        ? publicNumber
        : null,
    sentAt: new Date().toISOString(),
    apartment: {
      ...basePublicFields,
      title: safeTitle,
      details: safeDetails,
      aiContent: sanitizedAiContent,
    },
  };
}

export interface DispatchResult {
  status: "queued" | "sent" | "failed" | "skipped";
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
  alreadyHydrated?: boolean;
}): Promise<DispatchResult> {
  const {
    apartmentId,
    publicNumber,
    apartmentData: callerApartmentData,
    forceRecordOnDisabled = false,
    alreadyHydrated = false,
  } = params;
  const config = getPartnerSyncConfig();

  // Lớp bảo vệ chống vòng lặp vô hạn
  if (!isEligibleForOutboundPartnerSync(callerApartmentData, config.siteId)) {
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

  // Ghép `/private/{contact,staff}` trước khi đóng gói nếu caller chưa truyền bản đủ PII.
  const apartmentData = alreadyHydrated
    ? callerApartmentData
    : await hydrateApartmentDataForPartnerSync(
        apartmentId,
        callerApartmentData,
      );

  const payload = buildOutboundApartmentPayload({
    apartmentId,
    publicNumber,
    apartmentData,
    originSiteId: config.siteId,
    mode: config.payloadMode,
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
    sourceCode:
      payload.apartment.sourceCode ||
      String(apartmentData.sourceCode || "").trim(),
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
 * Xếp hàng đẩy căn hộ sang đối tác chạy nền sau khi đã trả HTTP response cho Admin:
 * - Nếu chưa bật đồng bộ hoặc không đủ điều kiện: trả ngay `{ status: "skipped" }` (0ms).
 * - Nếu đủ điều kiện: ghi sẵn trạng thái hàng đợi vào `partner_sync_outbox/{apartmentId}`,
 *   chạy `dispatchApartmentToPartner` ở nền (`after`), và đảm bảo mọi lỗi đều được ghi đầy đủ
 *   vào `partner_sync_outbox` + `console.error` để có thể thử lại bất kỳ lúc nào.
 */
export function scheduleApartmentPartnerSyncInBackground(params: {
  apartmentId: string;
  publicNumber?: number | null;
  apartmentData: Record<string, unknown>;
  alreadyHydrated?: boolean;
  scheduleAfter?: (fn: () => Promise<void> | void) => void;
}): DispatchResult {
  const {
    apartmentId,
    publicNumber,
    apartmentData,
    alreadyHydrated = true,
    scheduleAfter,
  } = params;
  const config = getPartnerSyncConfig();

  if (!isEligibleForOutboundPartnerSync(apartmentData, config.siteId)) {
    return {
      status: "skipped",
      error: "Căn hộ có nguồn từ đối tác nên không bắn ngược lại.",
    };
  }

  if (!config.enabled || config.targetUrls.length === 0 || !config.secret) {
    return { status: "skipped" };
  }

  const runAfter =
    scheduleAfter ??
    ((fn: () => Promise<void> | void) => {
      try {
        after(fn);
      } catch {
        void Promise.resolve().then(fn);
      }
    });

  runAfter(async () => {
    const nowIso = new Date().toISOString();
    const outboxRef =
      adminDb && typeof adminDb.doc === "function"
        ? adminDb.doc(`partner_sync_outbox/${apartmentId}`)
        : null;

    if (outboxRef && typeof outboxRef.set === "function") {
      await outboxRef
        .set(
          {
            id: apartmentId,
            apartmentId,
            publicNumber:
              typeof publicNumber === "number" ? publicNumber : null,
            title:
              String(apartmentData.title || "").trim() || "Căn hộ cho thuê",
            sourceCode: String(apartmentData.sourceCode || "").trim(),
            district: String(apartmentData.district || "").trim() || "Hà Nội",
            price: Math.max(0, Number(apartmentData.price) || 0),
            targetUrl: config.targetUrl,
            status: "queued",
            lastError: "",
            attempts: 0,
            createdAt: nowIso,
            updatedAt: nowIso,
          } satisfies PartnerSyncOutboxItem,
          { merge: true },
        )
        .catch((err) => {
          console.error("Failed queuing partner_sync_outbox:", err);
        });
    }

    try {
      await dispatchApartmentToPartner({
        apartmentId,
        publicNumber,
        apartmentData,
        alreadyHydrated,
      });
    } catch (syncError) {
      const errMsg =
        syncError instanceof Error
          ? syncError.message
          : "Lỗi không xác định khi đẩy dữ liệu đối tác ở nền.";
      console.error("partner outbound background sync failed:", syncError);
      if (outboxRef && typeof outboxRef.set === "function") {
        await outboxRef
          .set(
            {
              id: apartmentId,
              apartmentId,
              publicNumber:
                typeof publicNumber === "number" ? publicNumber : null,
              title:
                String(apartmentData.title || "").trim() || "Căn hộ cho thuê",
              sourceCode: String(apartmentData.sourceCode || "").trim(),
              district: String(apartmentData.district || "").trim() || "Hà Nội",
              price: Math.max(0, Number(apartmentData.price) || 0),
              targetUrl: config.targetUrl,
              status: "failed",
              lastError: errMsg,
              attempts: 1,
              updatedAt: new Date().toISOString(),
            },
            { merge: true },
          )
          .catch((writeErr) => {
            console.error(
              "Failed persisting background sync error to partner_sync_outbox:",
              writeErr,
            );
          });
      }
    }
  });

  return {
    status: "queued",
    targetUrl: config.targetUrl,
  };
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
            cacheControl: "public, max-age=31536000, immutable",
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
    const outboundItems =
      config.payloadMode === "sanitized"
        ? chunk.map(
            ({
              sourceCode: _sourceCode,
              address: rawAddress,
              landlordPhoneNumber: _landlordPhoneNumber,
              commission: _commission,
              details: _details,
              ...rest
            }) => {
              const district = String(rest.district || "").trim();
              return {
                ...rest,
                title: (
                  maskPublicAddressInText(rest.title, district, rawAddress) ||
                  (district ? `Căn hộ tại ${district}` : "Căn hộ cho thuê")
                ).slice(0, 300),
              };
            },
          )
        : // `trusted`: gửi đầy đủ address / landlordPhoneNumber / sourceCode / commission / details thô
          await enrichStatusItemsWithPrivate(chunk);
    const eventId = randomUUID();
    const payload = {
      originSiteId: config.siteId,
      sentAt: new Date().toISOString(),
      action,
      nextState,
      actorName: safeActor,
      eventId,
      syncHop: 0,
      triggerSource,
      suggestedPush: Boolean(suggestedPush || action === "push"),
      items: outboundItems,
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
