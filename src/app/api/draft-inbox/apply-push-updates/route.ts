import { NextRequest, NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import {
  generateListingSummariesBatch,
  isAiProviderPausedError,
  type BatchSummaryItemInput,
  type BatchSummaryResult,
} from "@/ai/flows/generate-listing-summary";
import { adminDb } from "@/firebase/admin-init";
import {
  SEO_BATCH_CALL_TIMEOUT_MS,
  formatSeoPauseMessage,
  normalizeRetryAfterSec,
  resolveSeoBatchBudgetMs,
  type SeoBatchPauseReason,
} from "@/lib/seo-batch-guard";
import { todayVietnamIso } from "@/lib/apartment-availability";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { toApartment } from "@/lib/apartment-doc-mapper";
import {
  extractApartmentGeo,
  maskPublicAddressInMultilineText,
  stripUndefinedDeep,
} from "@/lib/apartment-pii";
import {
  patchBaseSnapshotRecordInPlace,
  patchCachedApartments,
  type CachedApartmentPatchItem,
} from "@/lib/apartment-snapshot";
import { sanitizePublicDetails } from "@/lib/ctv-share-kit";
import {
  DRAFT_INBOX_COLLECTION,
  type DraftFeedbackDecision,
  type DraftInboxItem,
} from "@/lib/draft-inbox";
import { patchDraftInboxCacheItem } from "@/lib/draft-inbox-cache";
import { requireDraftAdmin } from "@/lib/draft-inbox-server";
import {
  toDuplicateLiteCandidate,
  upsertDuplicateCandidateInCache,
} from "@/lib/duplicate-candidates-cache";
import {
  getSafeInventorySheetUrl,
  normalizeInventorySheetUrl,
} from "@/lib/inventory-sheet";
import {
  buildSubstantiveApartmentUpdateFromDraft,
  detectLiveSeoEditStatus,
  type LiveApartmentComparisonSnapshot,
} from "@/lib/push-suggestion-diff";
import { patchPushLiveComparisonCache } from "@/lib/push-suggestion-server";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  sanitizeDisplayAddressFromExact,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";
import type { AiContent, Apartment } from "@/lib/types";
import { generateSearchKeywords } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;
const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{3,128}$/;

const applyPushUpdatesSchema = z.object({
  actionMode: z.enum(["update_seo_push", "update_keep_seo", "push_only"]),
  pushIfAvailable: z.boolean().optional(),
  allowOverwriteManualSeo: z.boolean().optional().default(false),
  items: z
    .array(
      z.object({
        draftId: z.string().trim().regex(DOC_ID_PATTERN, "Mã bản nháp không hợp lệ."),
        apartmentId: z.string().trim().regex(DOC_ID_PATTERN, "Mã căn hộ không hợp lệ."),
        publicNumber: z.number().int().positive().nullable().optional(),
        applyInventorySheetUrl: z.boolean().optional().default(false),
      }),
    )
    .min(1)
    .max(10),
});

function buildLiveSnapshotFromDocs(
  id: string,
  aptSnap: FirebaseFirestore.DocumentSnapshot | undefined,
  contactSnap: FirebaseFirestore.DocumentSnapshot | undefined,
  staffSnap: FirebaseFirestore.DocumentSnapshot | undefined,
): { snapshot: LiveApartmentComparisonSnapshot; rawData: Record<string, unknown> } {
  if (!aptSnap || !aptSnap.exists) {
    return { snapshot: { id, exists: false }, rawData: {} };
  }
  const rawData = (aptSnap.data() || {}) as Record<string, unknown>;
  const apt = toApartment(aptSnap as unknown as Record<string, unknown>);
  const contact = contactSnap?.exists
    ? ((contactSnap.data() || {}) as Record<string, unknown>)
    : {};
  const staff = staffSnap?.exists
    ? ((staffSnap.data() || {}) as Record<string, unknown>)
    : {};

  const hasLegacyRootSeo = Boolean(
    (typeof rawData.listingSummary === "string" && rawData.listingSummary.trim()) ||
      (typeof rawData.seoTitle === "string" && rawData.seoTitle.trim()) ||
      (typeof rawData.seoDescription === "string" &&
        rawData.seoDescription.trim()) ||
      (Array.isArray(rawData.highlights) && rawData.highlights.length > 0),
  );

  const effectiveGeo =
    extractApartmentGeo(contact.geo) ?? extractApartmentGeo(apt.geo);

  return {
    rawData,
    snapshot: {
      id,
      exists: true,
      publicNumber: apt.publicNumber ?? null,
      title: apt.title,
      rawTitle:
        typeof staff.rawTitle === "string" && staff.rawTitle.trim()
          ? staff.rawTitle.trim()
          : apt.title,
      district: apt.district,
      address:
        typeof contact.address === "string"
          ? contact.address.trim()
          : apt.address || "",
      sourceCode:
        typeof staff.sourceCode === "string"
          ? staff.sourceCode.trim()
          : apt.sourceCode || "",
      landlordPhoneNumber:
        typeof contact.landlordPhoneNumber === "string"
          ? contact.landlordPhoneNumber.trim()
          : apt.landlordPhoneNumber || "",
      inventorySheetUrl:
        (typeof contact.landlordId === "string" && contact.landlordId.trim()) ||
        apt.landlordId
          ? ""
          : (getSafeInventorySheetUrl(contact.inventorySheetUrl) ?? ""),
      ...(typeof contact.landlordId === "string" && contact.landlordId.trim()
        ? { landlordId: contact.landlordId.trim() }
        : apt.landlordId
          ? { landlordId: apt.landlordId }
          : {}),
      commission:
        staff.commission !== undefined && staff.commission !== null
          ? (staff.commission as string | number)
          : apt.commission,
      category: apt.category,
      roomType: apt.roomType,
      area: apt.area,
      price: apt.price,
      status: apt.status,
      isFeatured: Boolean(apt.isFeatured),
      tags: apt.tags,
      details:
        typeof staff.details === "string" && staff.details.trim()
          ? staff.details
          : apt.details || "",
      electricityFee: apt.electricityFee,
      waterFee: apt.waterFee,
      internetFee: apt.internetFee,
      serviceFees: apt.serviceFees,
      pricingSource: apt.pricingSource,
      needsReview: apt.needsReview,
      pricingBreakdown: apt.pricingBreakdown ?? null,
      deposit: apt.deposit,
      minimumLease: apt.minimumLease,
      aiContent: apt.aiContent ?? null,
      hasLegacyRootSeo,
      hasManualGeo: effectiveGeo?.source === "manual",
    },
  };
}

function sanitizeBilingualSeoForPublic(params: {
  vi: {
    seoTitle?: string;
    seoDescription?: string;
    description?: string;
    highlights?: unknown[];
  };
  en?: {
    seoTitle?: string;
    seoDescription?: string;
    description?: string;
    highlights?: unknown[];
  } | null;
  district: string;
  exactAddress: string;
  tags: string[];
}) {
  const { vi, en, district, exactAddress, tags } = params;

  const viSeoTitle = cleanSeoTitle(
    maskPublicAddressInText(vi.seoTitle || "", district, exactAddress),
    district,
  );
  const viSeoDescription = stripSensitiveSeoText(
    maskPublicAddressInText(vi.seoDescription || "", district, exactAddress),
  )
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const viDescription = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(vi.description || "", district, exactAddress),
  );
  const viHighlights = dedupeApartmentHighlights(
    (vi.highlights || []).map((h) =>
      typeof h === "string"
        ? maskPublicAddressInText(h, district, exactAddress)
        : h,
    ),
    { tags, includeTagLabels: false, maxItems: 5 },
  );

  const enSeoTitle = en
    ? cleanSeoTitle(
        stripSensitiveSeoText(
          maskPublicAddressInText(en.seoTitle || "", district, exactAddress),
        ),
        district,
      )
    : "";
  const enSeoDescription = en
    ? stripSensitiveSeoText(
        maskPublicAddressInText(en.seoDescription || "", district, exactAddress),
      )
        .replace(/\n+/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim()
    : "";
  const enDescription = en
    ? stripSensitiveSeoText(
        maskPublicAddressInMultilineText(
          en.description || "",
          district,
          exactAddress,
        ),
      )
    : "";
  const enHighlights = en
    ? dedupeApartmentHighlights(
        (en.highlights || []).map((h) =>
          typeof h === "string"
            ? maskPublicAddressInText(h, district, exactAddress)
            : h,
        ),
        { tags, includeTagLabels: false, maxItems: 5 },
      )
    : [];

  return {
    vi: {
      seoTitle: viSeoTitle,
      seoDescription: viSeoDescription,
      description: viDescription,
      highlights: viHighlights,
    },
    en: {
      seoTitle: enSeoTitle,
      seoDescription: enSeoDescription,
      description: enDescription,
      highlights: enHighlights,
    },
  };
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const parsed = applyPushUpdatesSchema.parse(await request.json());
    const { actionMode, allowOverwriteManualSeo } = parsed;
    const defaultPush = actionMode !== "update_keep_seo";
    const pushIfAvailable =
      typeof parsed.pushIfAvailable === "boolean"
        ? parsed.pushIfAvailable
        : defaultPush;

    // 1. Đọc đúng các bản nháp & căn hộ live được chọn (tối đa 10 căn/lượt, tuyệt đối không quét kho)
    const uniqueAptIds = Array.from(
      new Set(parsed.items.map((it) => it.apartmentId)),
    );
    const uniqueDraftIds = Array.from(
      new Set(parsed.items.map((it) => it.draftId)),
    );

    const aptRefs = uniqueAptIds.flatMap((id) => [
      adminDb.doc(`apartments/${id}`),
      adminDb.doc(`apartments/${id}/private/contact`),
      adminDb.doc(`apartments/${id}/private/staff`),
    ]);
    const draftRefs = uniqueDraftIds.map((id) =>
      adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${id}`),
    );

    const [aptSnaps, draftSnaps] = await Promise.all([
      adminDb.getAll(...aptRefs),
      adminDb.getAll(...draftRefs),
    ]);

    const liveById = new Map<
      string,
      { snapshot: LiveApartmentComparisonSnapshot; rawData: Record<string, unknown> }
    >();
    uniqueAptIds.forEach((id, idx) => {
      liveById.set(
        id,
        buildLiveSnapshotFromDocs(
          id,
          aptSnaps[idx * 3],
          aptSnaps[idx * 3 + 1],
          aptSnaps[idx * 3 + 2],
        ),
      );
    });

    const draftById = new Map<string, DraftInboxItem>();
    for (const snap of draftSnaps) {
      if (snap.exists) {
        draftById.set(snap.id, {
          ...(snap.data() as Omit<DraftInboxItem, "id">),
          id: snap.id,
        });
      }
    }

    type PreparedTask = {
      draftId: string;
      apartmentId: string;
      draft: DraftInboxItem;
      live: LiveApartmentComparisonSnapshot;
      rawData: Record<string, unknown>;
      merged?: ReturnType<typeof buildSubstantiveApartmentUpdateFromDraft>;
      nextInventorySheetUrl?: string;
    };

    const readyTasks: PreparedTask[] = [];
    const failedItems: Array<{
      draftId: string;
      apartmentId: string;
      code?: string;
      reason: string;
    }> = [];

    for (const reqItem of parsed.items) {
      const draft = draftById.get(reqItem.draftId);
      if (!draft) {
        failedItems.push({
          draftId: reqItem.draftId,
          apartmentId: reqItem.apartmentId,
          reason: "Không tìm thấy thẻ Gợi ý Push.",
        });
        continue;
      }
      if (
        draft.reviewStatus === "published" &&
        draft.publishedApartmentId &&
        draft.publishedApartmentId !== reqItem.apartmentId
      ) {
        failedItems.push({
          draftId: reqItem.draftId,
          apartmentId: reqItem.apartmentId,
          reason: "Thẻ này đã được chốt với một căn hộ khác.",
        });
        continue;
      }

      const liveEntry = liveById.get(reqItem.apartmentId);
      if (!liveEntry || !liveEntry.snapshot.exists) {
        failedItems.push({
          draftId: reqItem.draftId,
          apartmentId: reqItem.apartmentId,
          code: "MISSING_APARTMENT",
          reason: "Căn hộ trên website không còn tồn tại.",
        });
        continue;
      }

      const seoInfo = detectLiveSeoEditStatus(liveEntry.snapshot);
      if (
        actionMode === "update_seo_push" &&
        seoInfo.status === "manual_edited" &&
        !allowOverwriteManualSeo
      ) {
        failedItems.push({
          draftId: reqItem.draftId,
          apartmentId: reqItem.apartmentId,
          code: "MANUAL_SEO_CONFIRM_REQUIRED",
          reason:
            "Bài SEO của căn hộ đã được chỉnh sửa thủ công — cần xác nhận ghi đè hoặc chọn giữ nguyên SEO cũ.",
        });
        continue;
      }

      let nextInventorySheetUrl: string | undefined;
      if (reqItem.applyInventorySheetUrl) {
        if (liveEntry.snapshot.landlordId?.trim()) {
          failedItems.push({
            draftId: reqItem.draftId,
            apartmentId: reqItem.apartmentId,
            code: "LANDLORD_APARTMENT_SHEET_LOCKED",
            reason:
              "Không thể gắn link Bảng hàng cho căn hộ do chủ nhà tự nộp.",
          });
          continue;
        }
        const checkedSheet = normalizeInventorySheetUrl(
          draft.apartment?.inventorySheetUrl,
        );
        if (!checkedSheet.ok || !checkedSheet.value) {
          failedItems.push({
            draftId: reqItem.draftId,
            apartmentId: reqItem.apartmentId,
            code: "INVALID_INVENTORY_SHEET_URL",
            reason: !checkedSheet.ok
              ? checkedSheet.error
              : "Thẻ Gợi ý Push không có đường dẫn Bảng hàng hợp lệ để áp dụng.",
          });
          continue;
        }
        nextInventorySheetUrl = checkedSheet.value;
      }

      const merged =
        actionMode === "push_only"
          ? undefined
          : buildSubstantiveApartmentUpdateFromDraft(draft, liveEntry.snapshot);

      readyTasks.push({
        draftId: reqItem.draftId,
        apartmentId: reqItem.apartmentId,
        draft,
        live: liveEntry.snapshot,
        rawData: liveEntry.rawData,
        merged,
        nextInventorySheetUrl,
      });
    }

    // 2. Nếu chọn Tạo lại SEO VI & EN: gọi luồng AI song ngữ tiết kiệm có sẵn với chốt chặn chống treo (45–60s)
    const generatedSeoByDraftId = new Map<
      string,
      ReturnType<typeof sanitizeBilingualSeoForPublic>
    >();
    let aiPauseInfo: {
      reason: SeoBatchPauseReason;
      retryAfterSec: number;
      message: string;
    } | null = null;

    if (actionMode === "update_seo_push" && readyTasks.length > 0) {
      const aiInputs: BatchSummaryItemInput[] = readyTasks.map((task) => {
        const m = task.merged!;
        const district = (task.live.district || "Hà Nội").trim();
        const safePublicTitle =
          maskPublicAddressInText(
            task.live.title || task.live.rawTitle || "Căn hộ cho thuê",
            district,
            task.live.address || "",
          ) || `Căn hộ tại ${district}`;

        return {
          id: task.draftId,
          title: safePublicTitle,
          roomType: m.roomType,
          district,
          address: "",
          price: m.price,
          area: m.area,
          detailedInformation: m.rawDetails,
          category: m.category,
          tags: m.tags,
          electricityFee: m.electricityFee || undefined,
          waterFee: m.waterFee || undefined,
          internetFee: m.internetFee || undefined,
          serviceFees: m.serviceFees || undefined,
          deposit: m.deposit || undefined,
          minimumLease: m.minimumLease || undefined,
          mode: "both",
        };
      });

      const budgetMs = resolveSeoBatchBudgetMs(process.env.SEO_BATCH_BUDGET_MS);
      const timeoutSentinel = Symbol("push_seo_deadline");
      let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
      let batchAi: BatchSummaryResult = { results: {}, errors: {} };

      try {
        const raced = await Promise.race([
          generateListingSummariesBatch(aiInputs, {
            useCache: true,
            mode: "both",
            budgetMs,
            perCallTimeoutMs: Math.min(SEO_BATCH_CALL_TIMEOUT_MS, budgetMs),
            failFast: true,
          }),
          new Promise<typeof timeoutSentinel>((resolve) => {
            deadlineTimer = setTimeout(() => resolve(timeoutSentinel), budgetMs);
            if (typeof deadlineTimer.unref === "function") deadlineTimer.unref();
          }),
        ]);
        if (raced === timeoutSentinel) {
          const retryAfterSec = 20;
          aiPauseInfo = {
            reason: "timeout",
            retryAfterSec,
            message: formatSeoPauseMessage("timeout", retryAfterSec),
          };
        } else {
          batchAi = raced;
          if (raced.paused) {
            const reason: SeoBatchPauseReason =
              raced.pauseReason || "rate_limited";
            const retryAfterSec = normalizeRetryAfterSec(
              raced.retryAfterSec,
              reason === "timeout" ? 20 : 30,
            );
            aiPauseInfo = {
              reason,
              retryAfterSec,
              message:
                raced.pauseMessage ||
                formatSeoPauseMessage(reason, retryAfterSec),
            };
          }
        }
      } catch (err) {
        if (isAiProviderPausedError(err)) {
          aiPauseInfo = {
            reason: err.reason,
            retryAfterSec: err.retryAfterSec,
            message: err.message,
          };
        } else {
          const errMsg =
            err instanceof Error && err.message
              ? err.message
              : "Lỗi gọi AI tạo nội dung SEO song ngữ.";
          batchAi = {
            results: {},
            errors: Object.fromEntries(aiInputs.map((i) => [i.id, errMsg])),
          };
        }
      } finally {
        if (deadlineTimer) clearTimeout(deadlineTimer);
      }

      const survivingTasks: PreparedTask[] = [];
      for (const task of readyTasks) {
        const aiOut = batchAi.results[task.draftId];
        if (!aiOut || !aiOut.en) {
          failedItems.push({
            draftId: task.draftId,
            apartmentId: task.apartmentId,
            code: aiPauseInfo ? "AI_PAUSED" : "AI_GENERATION_FAILED",
            reason:
              batchAi.errors[task.draftId] ||
              aiPauseInfo?.message ||
              "Không tạo đủ nội dung SEO song ngữ VI + EN. Dữ liệu cũ được giữ nguyên an toàn.",
          });
          continue;
        }

        const district = (task.live.district || "Hà Nội").trim();
        const exactAddr = [
          task.live.address || "",
          task.draft.apartment?.address || "",
        ]
          .filter(Boolean)
          .join(" ");

        const cleaned = sanitizeBilingualSeoForPublic({
          vi: {
            seoTitle: aiOut.seoTitle,
            seoDescription: aiOut.seoDescription,
            description: aiOut.description,
            highlights: aiOut.highlights,
          },
          en: {
            seoTitle: aiOut.en.seoTitle,
            seoDescription: aiOut.en.seoDescription,
            description: aiOut.en.description,
            highlights: aiOut.en.highlights,
          },
          district,
          exactAddress: exactAddr,
          tags: task.merged!.tags,
        });

        if (
          (!cleaned.vi.seoTitle && !cleaned.vi.description) ||
          (!cleaned.en.seoTitle && !cleaned.en.description)
        ) {
          failedItems.push({
            draftId: task.draftId,
            apartmentId: task.apartmentId,
            code: "AI_EMPTY_AFTER_SANITIZE",
            reason:
              "Nội dung SEO VI/EN sau làm sạch bị rỗng. Đã giữ nguyên SEO cũ.",
          });
          continue;
        }

        generatedSeoByDraftId.set(task.draftId, cleaned);
        survivingTasks.push(task);
      }

      readyTasks.length = 0;
      readyTasks.push(...survivingTasks);
    }

    if (readyTasks.length === 0) {
      if (aiPauseInfo) {
        const status = aiPauseInfo.reason === "timeout" ? 503 : 429;
        return NextResponse.json(
          {
            ok: false,
            paused: true,
            pauseReason: aiPauseInfo.reason,
            retryAfterSec: aiPauseInfo.retryAfterSec,
            error: aiPauseInfo.message,
            updatedApartmentIds: [],
            pushedApartmentIds: [],
            resolvedDrafts: [],
            failedItems,
          },
          {
            status,
            headers: {
              ...NO_STORE_HEADERS,
              "Retry-After": String(aiPauseInfo.retryAfterSec),
            },
          },
        );
      }
      return NextResponse.json(
        {
          ok: failedItems.length === 0,
          updatedApartmentIds: [],
          pushedApartmentIds: [],
          resolvedDrafts: [],
          failedItems,
        },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    // 3. Ghi Firestore theo lô nguyên tử, TUYỆT ĐỐI bảo vệ geo, SĐT/liên hệ, địa chỉ gốc, mã căn, category, isFeatured, imageUrls
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const today = todayVietnamIso(new Date(nowMs));
    const batch = adminDb.batch();

    const updatedApartmentIds: string[] = [];
    const pushedApartmentIds: string[] = [];
    const affectedDistricts = new Set<string>();
    const cachePatchItems: CachedApartmentPatchItem[] = [];
    const resolvedDrafts: Array<{
      draftId: string;
      apartmentId: string;
      publicNumber: number | null;
      pushed: boolean;
      seoRegenerated: boolean;
      inventorySheetUpdated: boolean;
    }> = [];

    readyTasks.forEach((task, index) => {
      const tsMillis = nowMs + (readyTasks.length - index);
      const ts = Timestamp.fromMillis(tsMillis);
      const tsSec = Math.floor(tsMillis / 1000);
      const district = (task.live.district || "Hà Nội").trim();
      if (district) affectedDistricts.add(district);

      const aptRef = adminDb.doc(`apartments/${task.apartmentId}`);
      const contactRef = adminDb.doc(
        `apartments/${task.apartmentId}/private/contact`,
      );
      const staffRef = adminDb.doc(
        `apartments/${task.apartmentId}/private/staff`,
      );
      const draftRef = adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${task.draftId}`);

      const publicNumber = task.live.publicNumber ?? null;
      const shouldPush =
        actionMode === "push_only" ||
        (pushIfAvailable && Boolean(task.merged?.draftIsAvailable));

      const rootUpdate: Record<string, unknown> = {
        updatedAt: ts,
      };
      const aptCachePatch: Partial<Apartment> = {
        updatedAt: { seconds: tsSec, nanoseconds: 0 },
      };

      if (shouldPush) {
        rootUpdate.status = "available";
        rootUpdate.manualUnconfirmed = false;
        rootUpdate.availabilityCheckedAt = today;
        rootUpdate.expectedAvailableDate = "";
        rootUpdate.createdAt = ts;

        aptCachePatch.status = "available";
        aptCachePatch.manualUnconfirmed = false;
        aptCachePatch.availabilityCheckedAt = today;
        aptCachePatch.expectedAvailableDate = "";
        aptCachePatch.createdAt = { seconds: tsSec, nanoseconds: 0 };
        pushedApartmentIds.push(task.apartmentId);
      }

      let seoRegenerated = false;
      let nextSeoFlags: CachedApartmentPatchItem["seoFlags"];

      if (actionMode !== "push_only" && task.merged) {
        const m = task.merged;
        rootUpdate.price = m.price;
        rootUpdate.area = m.area;
        rootUpdate.roomType = m.roomType;
        rootUpdate.tags = m.tags;
        rootUpdate.electricityFee = m.electricityFee;
        rootUpdate.waterFee = m.waterFee;
        rootUpdate.internetFee = m.internetFee;
        rootUpdate.serviceFees = m.serviceFees;
        if (m.pricingSource) rootUpdate.pricingSource = m.pricingSource;
        rootUpdate.needsReview = m.needsReview;
        rootUpdate.pricingBreakdown = stripUndefinedDeep(m.pricingBreakdown);
        rootUpdate.deposit = m.deposit;
        rootUpdate.minimumLease = m.minimumLease;

        const paddedCode =
          typeof publicNumber === "number" && publicNumber > 0
            ? String(publicNumber).padStart(6, "0")
            : "";
        const publicCodeTokens = paddedCode
          ? `HR-${paddedCode} HR${paddedCode} ${publicNumber}`
          : "";
        const publicTitle =
          maskPublicAddressInText(
            task.live.title || task.live.rawTitle || "",
            district,
            task.live.address || "",
          ) || `Căn hộ tại ${district}`;

        rootUpdate.searchKeywords = Array.from(
          new Set([
            ...generateSearchKeywords(
              [
                publicTitle,
                sanitizeDisplayAddressFromExact(task.live.address || ""),
                district,
                m.roomType,
                task.live.category || "",
                publicCodeTokens,
              ]
                .filter(Boolean)
                .join(" "),
            ),
            ...(paddedCode ? [`hr-${paddedCode}`] : []),
          ]),
        );

        aptCachePatch.price = m.price;
        aptCachePatch.area = m.area;
        aptCachePatch.roomType = m.roomType;
        aptCachePatch.tags = m.tags;
        aptCachePatch.electricityFee = m.electricityFee;
        aptCachePatch.waterFee = m.waterFee;
        aptCachePatch.internetFee = m.internetFee;
        aptCachePatch.serviceFees = m.serviceFees;
        if (m.pricingSource) aptCachePatch.pricingSource = m.pricingSource;
        aptCachePatch.needsReview = m.needsReview;
        aptCachePatch.pricingBreakdown = m.pricingBreakdown;
        aptCachePatch.deposit = m.deposit;
        aptCachePatch.minimumLease = m.minimumLease;

        if (actionMode === "update_seo_push") {
          const gen = generatedSeoByDraftId.get(task.draftId)!;
          const firestoreAiContent = {
            seoTitle: gen.vi.seoTitle,
            seoDescription: gen.vi.seoDescription,
            description: gen.vi.description,
            highlights: gen.vi.highlights,
            updatedAt: ts,
            seoSource: "ai" as const,
            manuallyEdited: false,
            en: {
              seoTitle: gen.en.seoTitle,
              seoDescription: gen.en.seoDescription,
              description: gen.en.description,
              highlights: gen.en.highlights,
              updatedAt: ts,
            },
          };
          rootUpdate.aiContent = firestoreAiContent;
          rootUpdate.details = "";
          if (task.live.hasLegacyRootSeo) {
            rootUpdate.listingSummary = FieldValue.delete();
            rootUpdate.seoTitle = FieldValue.delete();
            rootUpdate.seoDescription = FieldValue.delete();
            rootUpdate.highlights = FieldValue.delete();
          }

          const ramAiContent: AiContent = {
            seoTitle: gen.vi.seoTitle,
            seoDescription: gen.vi.seoDescription,
            description: gen.vi.description,
            highlights: gen.vi.highlights,
            updatedAt: nowIso,
            seoSource: "ai",
            manuallyEdited: false,
            en: {
              seoTitle: gen.en.seoTitle,
              seoDescription: gen.en.seoDescription,
              description: gen.en.description,
              highlights: gen.en.highlights,
              updatedAt: nowIso,
            },
          };
          aptCachePatch.aiContent = ramAiContent;
          aptCachePatch.details = "";
          seoRegenerated = true;
          nextSeoFlags = {
            hasSeoVi: true,
            hasSeoEn: true,
            hasLegacyRoot: false,
          };
        } else {
          // update_keep_seo: giữ nguyên 100% aiContent cũ; chỉ cập nhật public details nếu căn chưa có aiContent.description
          const hasExistingAiDesc = Boolean(
            task.live.aiContent?.description &&
              task.live.aiContent.description.trim(),
          );
          if (!hasExistingAiDesc) {
            const safePublicDetails = stripSensitiveSeoText(
              maskPublicAddressInMultilineText(
                sanitizePublicDetails(m.rawDetails),
                district,
                task.live.address || "",
              ),
            );
            rootUpdate.details = safePublicDetails;
            aptCachePatch.details = safePublicDetails;
          }
        }

        // Chỉ cập nhật `details` thô (và commission nếu có) trên `private/staff` — giữ nguyên `sourceCode` & `rawTitle`
        batch.set(
          staffRef,
          {
            details: m.rawDetails,
            ...(m.commission !== undefined ? { commission: m.commission } : {}),
            updatedAt: ts,
          },
          { merge: true },
        );
      }

      batch.update(aptRef, rootUpdate);

      // CHỈ cập nhật link Bảng hàng khi người duyệt chủ động chọn áp dụng (`applyInventorySheetUrl: true`)
      if (task.nextInventorySheetUrl !== undefined) {
        batch.set(
          contactRef,
          {
            inventorySheetUrl: task.nextInventorySheetUrl,
            updatedAt: ts,
          },
          { merge: true },
        );
      }

      const feedbackDecision: DraftFeedbackDecision = shouldPush
        ? "confirmed_dup_push"
        : "confirmed_dup_price";
      const sheetSuffix = task.nextInventorySheetUrl
        ? " + Cập nhật Bảng hàng"
        : "";
      const noteLabel =
        actionMode === "update_seo_push"
          ? `Cập nhật giá/nội dung + Tạo lại SEO VI & EN${shouldPush ? " + Push lên đầu" : ""}${sheetSuffix}`
          : actionMode === "update_keep_seo"
            ? `Cập nhật giá/nội dung (giữ nguyên SEO cũ)${shouldPush ? " + Push lên đầu" : ""}${sheetSuffix}`
            : `Chỉ Push lên đầu (giữ nguyên nội dung & SEO cũ)${sheetSuffix}`;

      const draftPatch: Partial<DraftInboxItem> = {
        reviewStatus: "published",
        publishedApartmentId: task.apartmentId,
        publishedPublicNumber: publicNumber,
        matchedLiveApartmentId: task.apartmentId,
        feedbackDecision,
        feedbackAt: nowIso,
        reviewNotes: noteLabel,
        reviewedByUid: auth.actor.uid,
        reviewedByName: auth.actor.displayName,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      };
      batch.update(draftRef, draftPatch);

      updatedApartmentIds.push(task.apartmentId);
      const privatePatch =
        task.merged || task.nextInventorySheetUrl !== undefined
          ? {
              ...(task.merged ? { commission: task.merged.commission } : {}),
              ...(task.nextInventorySheetUrl !== undefined
                ? { inventorySheetUrl: task.nextInventorySheetUrl }
                : {}),
            }
          : undefined;
      cachePatchItems.push({
        id: task.apartmentId,
        aptPatch: aptCachePatch,
        ...(privatePatch ? { privatePatch } : {}),
        ...(nextSeoFlags ? { seoFlags: nextSeoFlags } : {}),
      });

      patchDraftInboxCacheItem(task.draftId, draftPatch);
      patchBaseSnapshotRecordInPlace(task.apartmentId, {
        aptPatch: aptCachePatch,
        ...(privatePatch ? { privatePatch } : {}),
      });
      patchPushLiveComparisonCache(task.apartmentId, {
        ...(task.merged
          ? {
              price: task.merged.price,
              area: task.merged.area,
              roomType: task.merged.roomType,
              tags: task.merged.tags,
              electricityFee: task.merged.electricityFee,
              waterFee: task.merged.waterFee,
              internetFee: task.merged.internetFee,
              serviceFees: task.merged.serviceFees,
              pricingSource: task.merged.pricingSource,
              needsReview: task.merged.needsReview,
              pricingBreakdown: task.merged.pricingBreakdown,
              deposit: task.merged.deposit,
              minimumLease: task.merged.minimumLease,
              details: task.merged.rawDetails,
              commission: task.merged.commission,
            }
          : {}),
        ...(task.nextInventorySheetUrl !== undefined
          ? { inventorySheetUrl: task.nextInventorySheetUrl }
          : {}),
        ...(aptCachePatch.aiContent
          ? { aiContent: aptCachePatch.aiContent, hasLegacyRootSeo: false }
          : {}),
        ...(shouldPush ? { status: "available" } : {}),
      });
      upsertDuplicateCandidateInCache(
        toDuplicateLiteCandidate(task.apartmentId, {
          title: task.live.rawTitle || task.live.title,
          address: task.live.address,
          district: task.live.district,
          sourceCode: task.live.sourceCode,
          publicNumber: task.live.publicNumber,
          price: task.merged?.price ?? task.live.price,
          area: task.merged?.area ?? task.live.area,
          roomType: task.merged?.roomType ?? task.live.roomType,
          category: task.live.category,
          status: shouldPush ? "available" : task.live.status,
          submissionStatus: "published",
          landlordPhoneNumber: task.live.landlordPhoneNumber,
        }),
      );

      resolvedDrafts.push({
        draftId: task.draftId,
        apartmentId: task.apartmentId,
        publicNumber,
        pushed: shouldPush,
        seoRegenerated,
        inventorySheetUpdated: Boolean(task.nextInventorySheetUrl),
      });
    });

    await batch.commit();

    // 4. Chỉ vá đúng các căn vừa cập nhật trên RAM cache server (0 quét toàn kho)
    patchCachedApartments(cachePatchItems, {
      reason: `api_apply_push_updates_${actionMode}`,
    });
    await revalidateApartmentListings(updatedApartmentIds, {
      scope: "public_listing",
      districts:
        affectedDistricts.size > 0
          ? Array.from(affectedDistricts)
          : undefined,
      ramPatched: true,
    }).catch((err) => {
      console.warn(
        "POST /api/draft-inbox/apply-push-updates: revalidateApartmentListings failed:",
        err,
      );
    });

    return NextResponse.json(
      {
        ok: !aiPauseInfo,
        ...(aiPauseInfo
          ? {
              paused: true,
              pauseReason: aiPauseInfo.reason,
              retryAfterSec: aiPauseInfo.retryAfterSec,
              error: aiPauseInfo.message,
            }
          : {}),
        actionMode,
        updatedApartmentIds,
        pushedApartmentIds,
        resolvedDrafts,
        failedItems,
      },
      {
        headers: aiPauseInfo
          ? {
              ...NO_STORE_HEADERS,
              "Retry-After": String(aiPauseInfo.retryAfterSec),
            }
          : NO_STORE_HEADERS,
      },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error:
            error.issues[0]?.message ||
            "Yêu cầu cập nhật Gợi ý Push không hợp lệ.",
        },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("POST /api/draft-inbox/apply-push-updates error:", error);
    return NextResponse.json(
      { error: "Không thể áp dụng cập nhật Gợi ý Push." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
