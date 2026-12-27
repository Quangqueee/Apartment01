import { z } from "zod";
import type {
  ApartmentCategory,
  ApartmentStatus,
  FeatureTag,
  RoomType,
} from "./types";
import type {
  LiveApartmentComparisonSnapshot,
  PushSuggestionAnalysis,
} from "./push-suggestion-diff";
import { analyzePushSuggestionItem } from "./push-suggestion-diff";
import { todayVietnamIso } from "./apartment-availability";
import { getSafeInventorySheetUrl } from "./inventory-sheet";
import { normalizeSearchText, tokenizeSearchKeywords } from "./utils";

export const DRAFT_INBOX_COLLECTION = "apartment_draft_inbox";

export const DRAFT_INBOX_STATUSES = [
  "pending",
  "published",
  "dismissed",
] as const;

export type DraftInboxStatus = (typeof DRAFT_INBOX_STATUSES)[number];
export type DraftEntryType = "draft" | "push_suggestion";
export type DraftFeedbackDecision =
  | "confirmed_dup_push"
  | "confirmed_dup_phone"
  | "confirmed_dup_price"
  | "confirmed_dup_dismiss"
  | "false_positive_published";

export interface DraftDuplicateWarning {
  id: string;
  publicNumber?: number | null;
  sourceCode?: string;
  title?: string;
  price?: number;
  area?: number;
  roomType?: string;
  landlordPhoneNumber?: string;
  webFreshnessStr?: string;
  imageMatchCount?: number;
  source?: "tool_image" | "tool_history" | "web_live";
  confidence: "high" | "medium";
  reason: string;
}

export interface DraftAutoPhoneBackfill {
  apartmentId: string;
  publicNumber?: number | null;
  sourceCode?: string;
  oldPhone: string;
  newPhone: string;
  at: string;
}

export interface DraftApartmentData {
  title: string;
  sourceCode: string;
  roomName: string;
  category: ApartmentCategory;
  roomType: RoomType;
  district: string;
  area: number;
  price: number;
  commission: string;
  details: string;
  address: string;
  landlordPhoneNumber: string;
  inventorySheetUrl?: string;
  status: ApartmentStatus;
  tags: FeatureTag[];
  imageUrls: string[];
  serviceFees: string;
  electricityFee: string;
  waterFee: string;
  internetFee: string;
  deposit: string;
  minimumLease: string;
  availabilityCheckedAt: string;
  expectedAvailableDate?: string;
  furniture?: string;
  notes?: string;
}

export interface DraftInboxItem {
  id: string;
  dedupeKey: string;
  sourceApp: string;
  entryType?: DraftEntryType;
  createdByTool?: string;
  syncBatchId?: string;
  sourcePostedAt: string;
  cardSummary: string;
  rawText: string;
  expectedMediaCount: number;
  downloadedImageCount: number;
  uploadedImageCount: number;
  uploadedBytes?: number;
  skippedVideoCount: number;
  truncatedImageCount: number;
  storagePaths: string[];
  duplicateWarnings?: DraftDuplicateWarning[];
  imageMatchCount?: number;
  imageMatchReasons?: string[];
  matchedSourceDraftId?: string;
  matchedLiveApartmentId?: string;
  autoPhoneBackfilled?: DraftAutoPhoneBackfill | null;
  feedbackDecision?: DraftFeedbackDecision | null;
  feedbackAt?: string;
  apartment: DraftApartmentData;
  reviewStatus: DraftInboxStatus;
  reviewNotes?: string;
  publishedApartmentId?: string;
  publishedPublicNumber?: number | null;
  partnerSyncStatus?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
  /** Cờ đánh dấu bản ghi rút gọn cho thẻ danh sách (chưa kèm rawText, details dài, toàn bộ imageUrls). */
  isLite?: boolean;
  /** Tổng số ảnh thực tế trong apartment.imageUrls trước khi rút gọn còn ảnh bìa. */
  totalImageCount?: number;
  /** Phân tích thay đổi thực chất vs vụn vặt cho thẻ Gợi ý Push (B2). */
  pushAnalysis?: PushSuggestionAnalysis | null;
}

export interface DraftInboxCounts {
  pending: number;
  pushSuggestions: number;
  published: number;
  dismissed: number;
  total: number;
  withDuplicates: number;
}

export interface DraftBatchSummary {
  batchId: string;
  total: number;
  pending: number;
  published: number;
  dismissed: number;
  uploadedBytes: number;
  latestAt: string;
}

export const DRAFT_FEEDBACK_VALUES = [
  "confirmed_dup_push",
  "confirmed_dup_phone",
  "confirmed_dup_price",
  "confirmed_dup_dismiss",
  "false_positive_published",
] as const;

export const draftInboxPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("mark_published"),
    publishedApartmentId: z.string().trim().min(1).max(200),
    publishedPublicNumber: z.number().int().positive().nullable().optional(),
    partnerSyncStatus: z.string().trim().max(50).optional(),
    keptImageUrls: z.array(z.string().max(2000)).max(50).optional(),
    feedbackDecision: z.enum(DRAFT_FEEDBACK_VALUES).optional(),
  }),
  z.object({
    action: z.literal("dismiss"),
    reviewNotes: z.string().trim().max(1000).optional().default(""),
    feedbackDecision: z.enum(DRAFT_FEEDBACK_VALUES).optional(),
  }),
  z.object({
    action: z.literal("restore"),
  }),
  z.object({
    action: z.literal("record_feedback"),
    feedbackDecision: z.enum(DRAFT_FEEDBACK_VALUES),
    targetApartmentId: z.string().trim().max(200).optional(),
    targetPublicNumber: z.number().int().positive().nullable().optional(),
    resolveAs: z.enum(["published", "dismissed"]).optional(),
    reviewNotes: z.string().trim().max(1000).optional(),
  }),
]);

export type DraftInboxPatchInput = z.infer<typeof draftInboxPatchSchema>;

export const draftBulkDeleteSchema = z.object({
  mode: z.enum(["ids", "batch", "dismissed", "pending_duplicates"]),
  ids: z.array(z.string().trim().min(3).max(128)).max(2000).optional(),
  batchId: z.string().trim().min(3).max(128).optional(),
  deletePublishedApartments: z.boolean().optional().default(false),
});

export type DraftBulkDeleteInput = z.infer<typeof draftBulkDeleteSchema>;

export function extractStorageObjectPathFromUrl(url: string): string | null {
  if (!url || typeof url !== "string") return null;
  try {
    const parsed = new URL(url);
    const match = /\/o\/([^?]+)/.exec(parsed.pathname);
    if (!match?.[1]) return null;
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function isDraftInboxStoragePath(objectPath: string): boolean {
  return (
    typeof objectPath === "string" &&
    objectPath.startsWith("apartments/draft-inbox/") &&
    !objectPath.includes("..")
  );
}

export function isApartmentStoragePath(objectPath: string): boolean {
  return (
    typeof objectPath === "string" &&
    objectPath.startsWith("apartments/") &&
    !objectPath.includes("..")
  );
}

export function formatBytesReadable(bytes: number | undefined): string {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(2)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export type DraftStatusTabFilter = "all" | "push_suggestions" | DraftInboxStatus;

export interface DraftInboxQueryFilter {
  status?: DraftStatusTabFilter;
  district?: string;
  batchId?: string;
  onlyDuplicates?: boolean;
  dateFrom?: string;
  dateTo?: string;
  q?: string;
  excludeId?: string;
}

export interface DraftCleanPushCandidate {
  draftId: string;
  apartmentId: string;
  publicNumber: number | null;
}

export interface DraftCleanPushSummary {
  cleanMatches: DraftCleanPushCandidate[];
  substantiveDiffMatches: DraftCleanPushCandidate[];
  substantiveDiffCount: number;
  manualSeoDiffCount: number;
  skippedCount: number;
  partialImageCount: number;
}

const VALID_QUICK_APPROVE_ROOM_TYPES = new Set<RoomType>([
  "studio",
  "1n1k",
  "2n1k",
  "3n1k",
  "4n1k",
  "duplex",
  "penthouse",
  "other",
]);

export function normalizeDraftPhoneDigitsSet(raw?: string): string {
  if (!raw) return "";
  const list = raw
    .split(/[,;\n/|]+/)
    .map((part) => {
      let d = part.replace(/\D/g, "");
      if (d.startsWith("84") && d.length >= 10 && d.length <= 12) {
        d = `0${d.slice(2)}`;
      }
      return d;
    })
    .filter((d) => d.length >= 8);
  return Array.from(new Set(list)).sort().join(",");
}

export function extractDraftItemIsoDate(item: DraftInboxItem): string {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(item.sourcePostedAt || "");
  if (m) {
    return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  if (item.createdAt && item.createdAt.length >= 10) {
    return item.createdAt.slice(0, 10);
  }
  return "";
}

export function isDraftQuickApprovable(item: DraftInboxItem): boolean {
  const a = item.apartment;
  if (!a) return false;
  const hasTitleOrAddr = Boolean((a.title || a.address || "").trim());
  const hasSourceCode = Boolean((a.sourceCode || "").trim());
  const hasDistrict = Boolean((a.district || "").trim());
  const hasAddress = Boolean((a.address || "").trim());
  const imageCount =
    typeof item.totalImageCount === "number"
      ? item.totalImageCount
      : Array.isArray(a.imageUrls)
        ? a.imageUrls.filter((u) => String(u || "").trim().length > 0).length
        : 0;
  const hasImages =
    imageCount > 0 ||
    (Array.isArray(a.imageUrls) &&
      a.imageUrls.some((u) => String(u || "").trim().length > 0));
  return (
    item.reviewStatus === "pending" &&
    item.entryType !== "push_suggestion" &&
    (!Array.isArray(item.duplicateWarnings) || item.duplicateWarnings.length === 0) &&
    hasTitleOrAddr &&
    hasSourceCode &&
    hasDistrict &&
    hasAddress &&
    hasImages &&
    (Boolean(a.roomType) || VALID_QUICK_APPROVE_ROOM_TYPES.has("studio"))
  );
}

export function computeDraftInboxGlobalStats(items: DraftInboxItem[]): {
  counts: DraftInboxCounts;
  batches: DraftBatchSummary[];
  totalUploadedBytes: number;
} {
  const counts: DraftInboxCounts = {
    pending: 0,
    pushSuggestions: 0,
    published: 0,
    dismissed: 0,
    total: items.length,
    withDuplicates: 0,
  };
  const batchMap = new Map<string, DraftBatchSummary>();
  let totalUploadedBytes = 0;

  for (const item of items) {
    const bytes = Math.max(0, Number(item.uploadedBytes) || 0);
    totalUploadedBytes += bytes;
    const isPushSuggestion = item.entryType === "push_suggestion";

    if (item.reviewStatus === "pending") {
      if (isPushSuggestion) counts.pushSuggestions += 1;
      else counts.pending += 1;
    } else if (item.reviewStatus === "published") {
      counts.published += 1;
    } else if (item.reviewStatus === "dismissed") {
      counts.dismissed += 1;
    }

    if (
      item.reviewStatus === "pending" &&
      !isPushSuggestion &&
      Array.isArray(item.duplicateWarnings) &&
      item.duplicateWarnings.length > 0
    ) {
      counts.withDuplicates += 1;
    }

    if (item.syncBatchId) {
      const prev = batchMap.get(item.syncBatchId) || {
        batchId: item.syncBatchId,
        total: 0,
        pending: 0,
        published: 0,
        dismissed: 0,
        uploadedBytes: 0,
        latestAt: item.createdAt || "",
      };
      prev.total += 1;
      prev.uploadedBytes += bytes;
      if (item.reviewStatus === "pending") prev.pending += 1;
      else if (item.reviewStatus === "published") prev.published += 1;
      else if (item.reviewStatus === "dismissed") prev.dismissed += 1;
      if ((item.createdAt || "") > prev.latestAt) {
        prev.latestAt = item.createdAt || "";
      }
      batchMap.set(item.syncBatchId, prev);
    }
  }

  const batches = Array.from(batchMap.values()).sort((a, b) =>
    b.latestAt.localeCompare(a.latestAt),
  );
  return { counts, batches, totalUploadedBytes };
}

export function filterDraftInboxItems(
  items: DraftInboxItem[],
  filter: DraftInboxQueryFilter,
): DraftInboxItem[] {
  const statusFilter = filter.status || "all";
  const districtFilter = (filter.district || "all").trim();
  const batchFilter = (filter.batchId || "all").trim();
  const onlyDuplicates = Boolean(filter.onlyDuplicates);
  const dateFrom = (filter.dateFrom || "").trim();
  const dateTo = (filter.dateTo || "").trim();
  const excludeId = (filter.excludeId || "").trim();
  const qRaw = (filter.q || "").trim();
  const qTokens = qRaw ? tokenizeSearchKeywords(qRaw) : [];
  const qDigits = qRaw.replace(/\D/g, "");
  const hasAlpha = qTokens.some((t) => /[a-z]/.test(t));

  return items.filter((item) => {
    if (excludeId && item.id === excludeId) return false;
    const isPushSuggestion = item.entryType === "push_suggestion";
    if (statusFilter === "push_suggestions") {
      if (!(item.reviewStatus === "pending" && isPushSuggestion)) return false;
    } else if (statusFilter === "pending") {
      if (!(item.reviewStatus === "pending" && !isPushSuggestion)) return false;
    } else if (statusFilter !== "all" && item.reviewStatus !== statusFilter) {
      return false;
    }

    const a = item.apartment || ({} as DraftApartmentData);
    if (districtFilter && districtFilter !== "all" && a.district !== districtFilter) {
      return false;
    }
    if (batchFilter && batchFilter !== "all" && (item.syncBatchId || "") !== batchFilter) {
      return false;
    }
    if (
      onlyDuplicates &&
      (!Array.isArray(item.duplicateWarnings) || item.duplicateWarnings.length === 0)
    ) {
      return false;
    }
    if (dateFrom || dateTo) {
      const d = extractDraftItemIsoDate(item);
      if (!d) return false;
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
    }
    if (qTokens.length === 0) return true;

    const rawHaystack = [
      a.title,
      a.address,
      a.sourceCode,
      a.roomName,
      a.district,
      a.landlordPhoneNumber,
      a.commission,
      a.details,
      item.cardSummary,
      item.syncBatchId,
      item.sourcePostedAt,
      ...(item.duplicateWarnings || []).flatMap((w) => [
        w.sourceCode,
        w.title,
        w.landlordPhoneNumber,
        w.publicNumber ? `HR-${String(w.publicNumber).padStart(6, "0")}` : "",
      ]),
      item.rawText,
    ]
      .filter(Boolean)
      .join(" ");

    if (qDigits.length >= 6 && rawHaystack.replace(/\D/g, "").includes(qDigits)) {
      return true;
    }

    const normHay = normalizeSearchText(rawHaystack);
    const hayWords = normHay.split(" ");
    return qTokens.every((tok) => {
      if (hayWords.includes(tok)) return true;
      if (/^\d{1,3}$/.test(tok) && hasAlpha) {
        const letterHouse = new RegExp(`^${tok}[a-z]$`);
        return hayWords.some((w) => letterHouse.test(w));
      }
      return hayWords.some((w) => w.includes(tok));
    });
  });
}

export function computeDraftCleanPushSummary(
  items: DraftInboxItem[],
  liveMap?: ReadonlyMap<string, LiveApartmentComparisonSnapshot>,
): DraftCleanPushSummary {
  const cleanMatches: DraftCleanPushCandidate[] = [];
  const substantiveDiffMatches: DraftCleanPushCandidate[] = [];
  let substantiveDiffCount = 0;
  let manualSeoDiffCount = 0;
  let skippedCount = 0;
  let partialImageCount = 0;

  for (const item of items) {
    if (item.reviewStatus !== "pending" || item.entryType !== "push_suggestion") {
      continue;
    }
    const analysis =
      item.pushAnalysis ?? analyzePushSuggestionItem(item, liveMap);
    if (!analysis || !analysis.liveExists || analysis.multipleLiveTargets) {
      skippedCount += 1;
      continue;
    }
    if (analysis.hasPartialImages) {
      skippedCount += 1;
      partialImageCount += 1;
      continue;
    }
    if (analysis.hasSubstantiveDiff) {
      substantiveDiffCount += 1;
      if (analysis.seoEditStatus === "manual_edited") {
        manualSeoDiffCount += 1;
      }
      substantiveDiffMatches.push({
        draftId: item.id,
        apartmentId: analysis.targetApartmentId,
        publicNumber: analysis.targetPublicNumber,
      });
      skippedCount += 1;
      continue;
    }
    if (analysis.hasPhoneDiff || !analysis.isCleanForQuickPush) {
      skippedCount += 1;
      continue;
    }
    cleanMatches.push({
      draftId: item.id,
      apartmentId: analysis.targetApartmentId,
      publicNumber: analysis.targetPublicNumber,
    });
  }

  return {
    cleanMatches,
    substantiveDiffMatches,
    substantiveDiffCount,
    manualSeoDiffCount,
    skippedCount,
    partialImageCount,
  };
}

/**
 * Rút gọn bản nháp chỉ giữ các trường nhẹ cần thiết cho thẻ danh sách,
 * giảm ~88-92% dung lượng JSON truyền qua mạng và lưu trong sessionStorage.
 */
export function toLiteDraftInboxItem(item: DraftInboxItem): DraftInboxItem {
  if (item.isLite) return item;
  const apt = item.apartment || ({} as DraftApartmentData);
  const fullImages = Array.isArray(apt.imageUrls)
    ? apt.imageUrls.filter((u) => typeof u === "string" && u.trim().length > 0)
    : [];
  const coverOnly = fullImages.length > 0 ? [fullImages[0]] : [];

  const safeSheetUrl = getSafeInventorySheetUrl(apt.inventorySheetUrl);

  return {
    ...item,
    isLite: true,
    totalImageCount: fullImages.length,
    rawText: "",
    cardSummary: (item.cardSummary || "").slice(0, 240),
    storagePaths: [],
    apartment: {
      ...apt,
      details: "",
      imageUrls: coverOnly,
      ...(safeSheetUrl ? { inventorySheetUrl: safeSheetUrl } : { inventorySheetUrl: "" }),
      notes: apt.notes ? apt.notes.slice(0, 220) : apt.notes,
      furniture: apt.furniture ? apt.furniture.slice(0, 220) : apt.furniture,
    },
  };
}

export function isFullDraftInboxItem(
  item: DraftInboxItem | null | undefined,
): item is DraftInboxItem {
  return Boolean(item && !item.isLite);
}

const DRAFT_ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Chuẩn hóa "Dự kiến ngày trống" từ bản nháp:
 * chỉ chấp nhận chuỗi `YYYY-MM-DD` hợp lệ theo lịch dương, mọi giá trị rỗng/rác trả về `""`.
 */
export function normalizeDraftExpectedAvailableDate(raw?: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  const match = DRAFT_ISO_DATE_RE.exec(trimmed);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return "";
  }
  return trimmed;
}

function normalizeDraftFeeField(raw?: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

export interface DraftPrefillLeaseAndAvailability {
  serviceFees: string;
  electricityFee: string;
  waterFee: string;
  internetFee: string;
  expectedAvailableDate: string;
  availabilityCheckedAt: string;
  status: ApartmentStatus;
}

/**
 * Trích nguyên trạng 4 nhóm chi phí dịch vụ, ngày dự kiến trống và trạng thái từ bản nháp
 * để nạp vào form duyệt/tạo căn hộ và luồng Duyệt nhanh (Quick Approve).
 * Giữ nguyên chuỗi rỗng khi bản nháp không có dữ liệu, không tự điền giá trị rác.
 */
export function getDraftPrefillLeaseAndAvailability(
  draft: Partial<DraftApartmentData> | null | undefined,
  options?: { todayIso?: string },
): DraftPrefillLeaseAndAvailability {
  const todayIso = options?.todayIso || todayVietnamIso();
  const expectedAvailableDate = normalizeDraftExpectedAvailableDate(
    draft?.expectedAvailableDate,
  );
  const availabilityCheckedAt =
    normalizeDraftExpectedAvailableDate(draft?.availabilityCheckedAt) ||
    todayIso;
  const baseStatus: ApartmentStatus =
    draft?.status === "rented" ? "rented" : "available";
  const status: ApartmentStatus =
    expectedAvailableDate && expectedAvailableDate > todayIso
      ? "rented"
      : baseStatus;

  return {
    serviceFees: normalizeDraftFeeField(draft?.serviceFees),
    electricityFee: normalizeDraftFeeField(draft?.electricityFee),
    waterFee: normalizeDraftFeeField(draft?.waterFee),
    internetFee: normalizeDraftFeeField(draft?.internetFee),
    expectedAvailableDate,
    availabilityCheckedAt,
    status,
  };
}
