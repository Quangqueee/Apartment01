import { z } from "zod";
import type {
  ApartmentCategory,
  ApartmentStatus,
  FeatureTag,
  RoomType,
} from "./types";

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
