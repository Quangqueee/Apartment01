import { gunzipSync, gzipSync } from "node:zlib";
import { after } from "next/server";
import {
  adminDb,
  adminStorage,
  adminStorageBucketName,
} from "@/firebase/admin-init";
import { resolveMapPinStatus } from "./apartment-availability";
import { toApartment } from "./apartment-mapper";
import {
  extractApartmentGeo,
  getPrivateParentApartmentId,
  maskPublicAddressInMultilineText,
} from "./apartment-pii";
import {
  fetchApartmentPrivateMapsByIdsServer,
  fetchApartmentPrivateMapsServer,
} from "./apartment-pii-server";
import { buildApartmentPath } from "./apartment-url";
import { normalizeApartmentCategory } from "./constants";
import { sanitizePublicDetails } from "./ctv-share-kit";
import { getSafeInventorySheetUrl } from "./inventory-sheet";
import { isMissingLeaseTerms } from "./lease-terms-extractor";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  sanitizeDisplayAddressFromExact,
  stripSensitiveSeoText,
} from "./seo-content-cleaner";
import {
  isEnApartmentIndexable,
  type EnApartmentQualityInput,
} from "./seo-en-quality";
import type {
  Apartment,
  ApartmentCategory,
  ApartmentGeo,
  ApartmentStatus,
  FeatureTag,
  MapApartmentPin,
  RoomType,
} from "./types";

export const BASE_SNAPSHOT_TTL_MS = 12 * 60 * 60 * 1000; // 12 giờ
export const PUBLIC_INDEX_TTL_MS = 24 * 60 * 60 * 1000; // 24 giờ
export const OVERLAY_TTL_MS = 60 * 60 * 1000; // 60 phút
export const OVERLAY_MAX_ENTRIES = 1000;

export const PUBLIC_INDEX_OBJECT_PATH = "cache/apartments-index.json.gz";
export const PUBLIC_INDEX_PENDING_PATH = "cache/apartments-index.pending.json";
export const PUBLIC_INDEX_DEBOUNCE_MS = 5 * 60 * 1000; // 5 phút
export const PUBLIC_INDEX_CHECKPOINT_THRESHOLD = 40;
export const PUBLIC_INDEX_PENDING_IDS_CAP = 200;
export const PUBLIC_INDEX_MAX_IMAGES = 8;
export const PUBLIC_INDEX_MAX_SEARCH_DETAILS = 450;
export const PUBLIC_INDEX_MAX_HIGHLIGHTS = 6;

export interface PublicApartmentIndexItem {
  id: string;
  publicNumber?: number;
  title: string;
  displayAddress: string;
  slug: string;
  category: ApartmentCategory;
  roomType: RoomType;
  district: string;
  area: number;
  price: number;
  status: ApartmentStatus;
  submissionStatus: "published";
  tags: FeatureTag[];
  imageUrls: string[];
  deposit?: string;
  minimumLease?: string;
  availabilityCheckedAt?: string;
  expectedAvailableDate?: string;
  manualUnconfirmed?: boolean;
  isFeatured: boolean;
  searchableDetails?: string;
  aiSeoTitle?: string;
  aiHighlights?: string[];
  aiEnSeoTitle?: string;
  aiEnHighlights?: string[];
  hasSeoVi: boolean;
  hasSeoEn: boolean;
  hasIndexableEn?: boolean;
  hasLegacyRoot: boolean;
  hasMissingLeaseTerms: boolean;
  createdAtSec: number;
  updatedAtSec: number;
  seoUpdatedAtSec?: number;
}

export interface PublicApartmentsIndexSnapshot {
  schemaVersion: 1;
  generatedAt: number;
  count: number;
  items: PublicApartmentIndexItem[];
}

export interface CachedApartmentPatchItem {
  id: string;
  deleted?: boolean;
  aptPatch?: Partial<Apartment>;
  privatePatch?: BaseApartmentPrivatePatch;
  seoFlags?: {
    hasSeoVi?: boolean;
    hasSeoEn?: boolean;
    hasIndexableEn?: boolean;
    hasLegacyRoot?: boolean;
  };
}

export interface PatchCachedApartmentsOptions {
  reason?: string;
  scheduleSnapshotSync?: boolean;
  storage?: StorageBucketLike;
  now?: () => number;
  debounceMs?: number;
  scheduleAfter?: (fn: () => Promise<void> | void) => void;
}

export interface PatchCachedApartmentsResult {
  patchedCount: number;
  snapshotDirty: boolean;
  pendingChangesCount: number;
  scheduledFlushAt: number | null;
}

export interface StorageFileLike {
  download(): Promise<[Buffer]>;
  save(
    data: Buffer | string,
    options?: {
      contentType?: string;
      resumable?: boolean;
      metadata?: Record<string, unknown>;
    },
  ): Promise<unknown>;
  delete(options?: { ignoreNotFound?: boolean }): Promise<unknown>;
}

export interface StorageBucketLike {
  file(path: string): StorageFileLike;
}

export interface PublicIndexPendingState {
  dirtySince: number;
  lastPatchedAt: number;
  reason: string;
  pendingIds: string[];
  deletedIds: string[];
  overflowFullRebuild: boolean;
}

export interface LoadPublicIndexOptions {
  forceRebuild?: boolean;
  reason?: string;
  storage?: StorageBucketLike;
  firestoreLoader?: () => Promise<{
    docsRead: number;
    privateDocsRead: number;
    items: PublicApartmentIndexItem[];
  }>;
  incrementalFetcher?: (ids: string[]) => Promise<{
    docsRead: number;
    privateDocsRead: number;
    byId: Map<
      string,
      { rawData: Record<string, unknown>; address?: string } | null
    >;
  }>;
  now?: () => number;
}

export interface BaseApartmentPrivatePatch {
  address?: string;
  rawTitle?: string;
  sourceCode?: string;
  commission?: number | string;
  landlordPhoneNumber?: string;
  inventorySheetUrl?: string;
}

export interface BaseApartmentRecord {
  id: string;
  apt: Apartment;
  rawTitle: string;
  address: string;
  sourceCode: string;
  commission?: number | string;
  /** CHỈ dùng nội bộ cho Telesale; TUYỆT ĐỐI KHÔNG copy vào output public. */
  landlordPhoneNumber: string;
  /** CHỈ dùng nội bộ cho admin/director/agent; TUYỆT ĐỐI KHÔNG copy vào output public / CTV. */
  inventorySheetUrl?: string;
  rawData: Record<string, unknown>;
  isPublished: boolean;
  isTelesaleEligible: boolean;
}

export interface BaseSnapshotData {
  fetchedAt: number;
  snapshotStartedAt: number;
  generation: number;
  docsRead: number;
  privateDocsRead: number;
  items: BaseApartmentRecord[];
  byId: Map<string, BaseApartmentRecord>;
}

export interface RuntimeOverlayEntry {
  id: string;
  patchedAt: number;
  deleted?: boolean;
  aptPatch?: Partial<Apartment>;
  privatePatch?: BaseApartmentPrivatePatch;
  seoFlags?: CachedApartmentPatchItem["seoFlags"];
}

export type BaseSnapshotLoader = () => Promise<{
  docsRead: number;
  privateDocsRead: number;
  items: BaseApartmentRecord[];
}>;

// SINGLE-INSTANCE ONLY (maxInstances: 1)
interface PublicIndexRAMCache {
  fetchedAt: number;
  generation: number;
  snapshot: PublicApartmentsIndexSnapshot;
  byId: Map<string, PublicApartmentIndexItem>;
}

interface PublicIndexSyncRuntimeState {
  snapshotDirty: boolean;
  pendingChangesCount: number;
  dirtySince: number | null;
  lastPatchedAt: number | null;
  lastReason: string;
  pendingUpsertIds: Set<string>;
  pendingDeletedIds: Set<string>;
  overflowFullRebuild: boolean;
  scheduledFlushAt: number | null;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  pendingWritePromise: Promise<void> | null;
  flushInflight: Promise<void> | null;
  checkpointInflight: boolean;
  storageOverride?: StorageBucketLike;
}

const globalSnapshotStore = globalThis as typeof globalThis & {
  __hrBaseSnapshot?: BaseSnapshotData | null;
  __hrBaseSnapshotInflight?: Promise<BaseSnapshotData> | null;
  __hrBaseSnapshotGen?: number;
  __hrRuntimeOverlay?: Map<string, RuntimeOverlayEntry>;
  __hrOverlayVersion?: number;
  __hrPublicIndexCache?: PublicIndexRAMCache | null;
  __hrPublicIndexInflight?: Promise<PublicApartmentsIndexSnapshot> | null;
  __hrPublicIndexGen?: number;
  __hrPublicIndexVersion?: number;
  __hrPublicIndexSyncState?: PublicIndexSyncRuntimeState;
  __hrPublicIndexSigtermRegistered?: boolean;
};

export function getPublicIndexVersion(): number {
  return globalSnapshotStore.__hrPublicIndexVersion ?? 0;
}

export function getPublicIndexGeneration(): number {
  return globalSnapshotStore.__hrPublicIndexGen ?? 0;
}

export function bumpPublicIndexGeneration(): number {
  const next = getPublicIndexGeneration() + 1;
  globalSnapshotStore.__hrPublicIndexGen = next;
  globalSnapshotStore.__hrPublicIndexInflight = null;
  return next;
}

function getPublicIndexSyncState(): PublicIndexSyncRuntimeState {
  if (!globalSnapshotStore.__hrPublicIndexSyncState) {
    globalSnapshotStore.__hrPublicIndexSyncState = {
      snapshotDirty: false,
      pendingChangesCount: 0,
      dirtySince: null,
      lastPatchedAt: null,
      lastReason: "",
      pendingUpsertIds: new Set(),
      pendingDeletedIds: new Set(),
      overflowFullRebuild: false,
      scheduledFlushAt: null,
      debounceTimer: null,
      pendingWritePromise: null,
      flushInflight: null,
      checkpointInflight: false,
    };
  }
  return globalSnapshotStore.__hrPublicIndexSyncState;
}

export function getApartmentSnapshotGeneration(): number {
  return globalSnapshotStore.__hrBaseSnapshotGen ?? 0;
}

export function bumpApartmentSnapshotGeneration(): number {
  const next = getApartmentSnapshotGeneration() + 1;
  globalSnapshotStore.__hrBaseSnapshotGen = next;
  globalSnapshotStore.__hrBaseSnapshotInflight = null;
  return next;
}

function getOverlayMap(): Map<string, RuntimeOverlayEntry> {
  if (!globalSnapshotStore.__hrRuntimeOverlay) {
    globalSnapshotStore.__hrRuntimeOverlay = new Map();
  }
  return globalSnapshotStore.__hrRuntimeOverlay;
}

export function getOverlayVersion(): number {
  return globalSnapshotStore.__hrOverlayVersion ?? 0;
}

export function pruneRuntimeOverlay(nowMs = Date.now()): void {
  const map = getOverlayMap();
  for (const [id, entry] of map.entries()) {
    if (nowMs - entry.patchedAt > OVERLAY_TTL_MS) {
      map.delete(id);
    }
  }
  while (map.size > OVERLAY_MAX_ENTRIES) {
    const oldestKey = map.keys().next().value as string | undefined;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
}

export function getRuntimeOverlaySnapshot(): ReadonlyMap<string, RuntimeOverlayEntry> {
  pruneRuntimeOverlay();
  return getOverlayMap();
}

/**
 * Vá một căn hộ trực tiếp trên RAM overlay (không mutate object gốc trong snapshot).
 * Truyền `patch = null` để đánh dấu xóa khỏi các cache.
 */
export function patchApartmentRuntimeOverlay(
  id: string,
  patch: Omit<RuntimeOverlayEntry, "id" | "patchedAt"> | null,
  nowMs = Date.now(),
): void {
  const cleanId = id.trim();
  if (!cleanId) return;

  const map = getOverlayMap();
  pruneRuntimeOverlay(nowMs);

  const prev = map.get(cleanId);
  if (patch === null) {
    map.delete(cleanId);
    map.set(cleanId, {
      id: cleanId,
      patchedAt: nowMs,
      deleted: true,
    });
  } else {
    map.delete(cleanId);
    map.set(cleanId, {
      id: cleanId,
      patchedAt: nowMs,
      deleted: Boolean(patch.deleted),
      aptPatch: patch.aptPatch
        ? { ...(prev?.deleted ? undefined : prev?.aptPatch), ...patch.aptPatch }
        : prev?.deleted
          ? undefined
          : prev?.aptPatch,
      privatePatch: patch.privatePatch
        ? {
            ...(prev?.deleted ? undefined : prev?.privatePatch),
            ...patch.privatePatch,
          }
        : prev?.deleted
          ? undefined
          : prev?.privatePatch,
      seoFlags: patch.seoFlags
        ? {
            ...(prev?.deleted ? undefined : prev?.seoFlags),
            ...patch.seoFlags,
          }
        : prev?.deleted
          ? undefined
          : prev?.seoFlags,
    });
  }

  // Enforce cap after insert (oldest key is first in Map insertion order).
  while (map.size > OVERLAY_MAX_ENTRIES) {
    const oldestKey = map.keys().next().value as string | undefined;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }

  globalSnapshotStore.__hrOverlayVersion =
    (globalSnapshotStore.__hrOverlayVersion ?? 0) + 1;
}

/**
 * Thay thế an toàn 1 bản ghi trong `__hrBaseSnapshot` (nếu đã nạp trong RAM) bằng shallow copy
 * mới mà không mutate object cũ. Đảm bảo các cập nhật tọa độ (`geo`) hay thông tin nội bộ
 * không bao giờ bị hết hạn sớm sau `OVERLAY_TTL_MS` (60 phút) trong suốt chu kỳ 12h của BaseSnapshot.
 */
export function patchBaseSnapshotRecordInPlace(
  id: string,
  patch: {
    aptPatch?: Partial<Apartment>;
    privatePatch?: BaseApartmentPrivatePatch;
  },
): boolean {
  const cleanId = id.trim();
  const snapshot = globalSnapshotStore.__hrBaseSnapshot;
  if (!cleanId || !snapshot) return false;

  const existing = snapshot.byId.get(cleanId);
  if (!existing) return false;

  const nextApt: Apartment = patch.aptPatch
    ? { ...existing.apt, ...patch.aptPatch }
    : existing.apt;
  const nextSubmission = String(nextApt.submissionStatus ?? "");
  const priv = patch.privatePatch;
  const nextRecord: BaseApartmentRecord = {
    ...existing,
    apt: nextApt,
    rawTitle:
      typeof priv?.rawTitle === "string" ? priv.rawTitle : existing.rawTitle,
    address:
      typeof priv?.address === "string" ? priv.address : existing.address,
    sourceCode:
      typeof priv?.sourceCode === "string"
        ? priv.sourceCode
        : existing.sourceCode,
    commission:
      priv?.commission !== undefined ? priv.commission : existing.commission,
    landlordPhoneNumber:
      typeof priv?.landlordPhoneNumber === "string"
        ? priv.landlordPhoneNumber
        : existing.landlordPhoneNumber,
    inventorySheetUrl:
      typeof priv?.inventorySheetUrl === "string"
        ? priv.inventorySheetUrl
        : existing.inventorySheetUrl,
    isPublished: nextSubmission === "published",
    isTelesaleEligible:
      nextSubmission !== "rejected" && nextSubmission !== "pending",
  };

  snapshot.byId.set(cleanId, nextRecord);
  const idx = snapshot.items.findIndex((item) => item.id === cleanId);
  if (idx >= 0) {
    snapshot.items[idx] = nextRecord;
  }
  return true;
}

/**
 * Thêm mới hoặc cập nhật 1 bản ghi trực tiếp vào `__hrBaseSnapshot` đang warm trong RAM
 * mà không thay đổi tham chiếu object snapshot gốc và không cần quét lại Firestore.
 */
export function upsertBaseSnapshotRecordInPlace(
  record: BaseApartmentRecord,
): boolean {
  const cleanId = typeof record?.id === "string" ? record.id.trim() : "";
  const snapshot = globalSnapshotStore.__hrBaseSnapshot;
  if (
    !cleanId ||
    !snapshot ||
    !(snapshot.byId instanceof Map) ||
    !Array.isArray(snapshot.items)
  ) {
    return false;
  }
  const normalized: BaseApartmentRecord = { ...record, id: cleanId };
  const existed = snapshot.byId.has(cleanId);
  snapshot.byId.set(cleanId, normalized);
  if (existed) {
    const idx = snapshot.items.findIndex((item) => item.id === cleanId);
    if (idx >= 0) {
      snapshot.items[idx] = normalized;
    } else {
      snapshot.items.unshift(normalized);
    }
  } else {
    snapshot.items.unshift(normalized);
  }
  return true;
}

/**
 * Gỡ 1 bản ghi đã xóa khỏi `__hrBaseSnapshot` đang warm trong RAM.
 */
export function removeBaseSnapshotRecordInPlace(id: string): boolean {
  const cleanId = id.trim();
  const snapshot = globalSnapshotStore.__hrBaseSnapshot;
  if (
    !cleanId ||
    !snapshot ||
    !(snapshot.byId instanceof Map) ||
    !Array.isArray(snapshot.items)
  ) {
    return false;
  }
  if (!snapshot.byId.has(cleanId)) return false;
  snapshot.byId.delete(cleanId);
  const idx = snapshot.items.findIndex((item) => item.id === cleanId);
  if (idx >= 0) {
    snapshot.items.splice(idx, 1);
  }
  return true;
}

/**
 * Trả về danh sách bản ghi kho căn hộ đã áp RuntimeOverlay NẾU `__hrBaseSnapshot`
 * đang có sẵn và còn hạn trong RAM (0 Firestore reads). Trả về `null` khi bộ đệm lạnh.
 */
export function getWarmBaseSnapshotRecordsWithOverlay(
  nowMs = Date.now(),
): BaseApartmentRecord[] | null {
  const snapshot = globalSnapshotStore.__hrBaseSnapshot;
  if (
    !snapshot ||
    typeof snapshot.fetchedAt !== "number" ||
    nowMs - snapshot.fetchedAt >= BASE_SNAPSHOT_TTL_MS ||
    !Array.isArray(snapshot.items)
  ) {
    return null;
  }
  const overlayMap = getRuntimeOverlaySnapshot();
  const out: BaseApartmentRecord[] = [];
  for (const rawRecord of snapshot.items) {
    const merged = applyOverlayToRecord(rawRecord, overlayMap.get(rawRecord.id));
    if (merged) out.push(merged);
  }
  return out;
}

/**
 * Đọc non-blocking `inventorySheetUrl` từ RAM (`RuntimeOverlay` trước, rồi `BaseSnapshot` nếu còn warm).
 * TUYỆT ĐỐI KHÔNG kích hoạt tải lại `BaseSnapshot` khi RAM đang lạnh (trả `{ hit: false }`).
 */
export function peekWarmApartmentInventorySheet(
  id: string,
  nowMs = Date.now(),
):
  | { hit: true; exists: boolean; inventorySheetUrl: string | null }
  | { hit: false } {
  const cleanId = typeof id === "string" ? id.trim() : "";
  if (!cleanId) {
    return { hit: true, exists: false, inventorySheetUrl: null };
  }

  const overlay = getRuntimeOverlaySnapshot().get(cleanId);
  if (overlay?.deleted) {
    return { hit: true, exists: false, inventorySheetUrl: null };
  }
  if (
    overlay?.aptPatch &&
    typeof overlay.aptPatch.landlordId === "string" &&
    overlay.aptPatch.landlordId.trim()
  ) {
    return { hit: true, exists: true, inventorySheetUrl: null };
  }
  if (
    overlay?.privatePatch &&
    typeof overlay.privatePatch.inventorySheetUrl === "string"
  ) {
    return {
      hit: true,
      exists: true,
      inventorySheetUrl: getSafeInventorySheetUrl(
        overlay.privatePatch.inventorySheetUrl,
      ),
    };
  }

  const snapshot = globalSnapshotStore.__hrBaseSnapshot;
  if (
    !snapshot ||
    typeof snapshot.fetchedAt !== "number" ||
    nowMs - snapshot.fetchedAt >= BASE_SNAPSHOT_TTL_MS ||
    !(snapshot.byId instanceof Map)
  ) {
    return { hit: false };
  }

  const record = snapshot.byId.get(cleanId);
  if (!record) {
    return { hit: false };
  }

  const merged = applyOverlayToRecord(record, overlay);
  if (!merged) {
    return { hit: true, exists: false, inventorySheetUrl: null };
  }
  if (merged.apt.landlordId && merged.apt.landlordId.trim()) {
    return { hit: true, exists: true, inventorySheetUrl: null };
  }

  return {
    hit: true,
    exists: true,
    inventorySheetUrl: getSafeInventorySheetUrl(merged.inventorySheetUrl),
  };
}

/**
 * Đọc non-blocking `geo` chính xác từ RAM (`RuntimeOverlay` trước, rồi `BaseSnapshot` nếu còn warm).
 * TUYỆT ĐỐI KHÔNG kích hoạt tải lại `BaseSnapshot` khi RAM đang lạnh (trả `{ hit: false }`).
 */
export function peekWarmApartmentGeo(
  id: string,
  nowMs = Date.now(),
): { hit: true; geo: ApartmentGeo | null } | { hit: false } {
  const cleanId = typeof id === "string" ? id.trim() : "";
  if (!cleanId) {
    return { hit: true, geo: null };
  }

  const overlay = getRuntimeOverlaySnapshot().get(cleanId);
  if (overlay?.deleted) {
    return { hit: true, geo: null };
  }
  if (overlay?.aptPatch && "geo" in overlay.aptPatch) {
    return {
      hit: true,
      geo: extractApartmentGeo(overlay.aptPatch.geo) ?? null,
    };
  }

  const snapshot = globalSnapshotStore.__hrBaseSnapshot;
  if (
    !snapshot ||
    typeof snapshot.fetchedAt !== "number" ||
    nowMs - snapshot.fetchedAt >= BASE_SNAPSHOT_TTL_MS ||
    !(snapshot.byId instanceof Map)
  ) {
    return { hit: false };
  }

  const record = snapshot.byId.get(cleanId);
  if (!record) {
    return { hit: false };
  }

  const merged = applyOverlayToRecord(record, overlay);
  if (!merged) {
    return { hit: true, geo: null };
  }

  return {
    hit: true,
    geo: extractApartmentGeo(merged.apt.geo) ?? null,
  };
}

function isHiddenFromPublicOverlay(
  apt: Partial<Apartment>,
  overlay?: RuntimeOverlayEntry,
): boolean {
  if (overlay?.deleted) return true;
  const sub = String(apt.submissionStatus ?? "");
  if (sub && sub !== "published") return true;
  const st = String(apt.status ?? "");
  if (st === "hidden") return true;
  // Khi overlay tường minh chuyển sang `rented`, gỡ căn khỏi pool/map ngay để không hiển thị căn vừa chốt.
  if (overlay?.aptPatch?.status === "rented") return true;
  return false;
}

/**
 * Shallow-copy record kèm overlay mà không bao giờ mutate object gốc.
 * Trả về `null` nếu record bị xóa hoặc không còn đủ điều kiện hiển thị public.
 */
export function applyOverlayToRecord(
  record: BaseApartmentRecord,
  overlay: RuntimeOverlayEntry | undefined,
  options?: { forPublic?: boolean },
): BaseApartmentRecord | null {
  if (!overlay) {
    if (options?.forPublic && !record.isPublished) return null;
    return record;
  }
  if (overlay.deleted) return null;

  const nextApt: Apartment = overlay.aptPatch
    ? { ...record.apt, ...overlay.aptPatch }
    : record.apt;

  const nextSubmission = String(nextApt.submissionStatus ?? "");
  const isPublished = nextSubmission === "published";
  const isTelesaleEligible =
    nextSubmission !== "rejected" && nextSubmission !== "pending";

  if (options?.forPublic && (!isPublished || isHiddenFromPublicOverlay(nextApt, overlay))) {
    return null;
  }

  const priv = overlay.privatePatch;
  return {
    ...record,
    apt: nextApt,
    rawTitle:
      typeof priv?.rawTitle === "string" ? priv.rawTitle : record.rawTitle,
    address: typeof priv?.address === "string" ? priv.address : record.address,
    sourceCode:
      typeof priv?.sourceCode === "string" ? priv.sourceCode : record.sourceCode,
    commission:
      priv?.commission !== undefined ? priv.commission : record.commission,
    landlordPhoneNumber:
      typeof priv?.landlordPhoneNumber === "string"
        ? priv.landlordPhoneNumber
        : record.landlordPhoneNumber,
    inventorySheetUrl:
      typeof priv?.inventorySheetUrl === "string"
        ? priv.inventorySheetUrl
        : record.inventorySheetUrl,
    isPublished,
    isTelesaleEligible,
  };
}

/**
 * Loại bỏ tuyệt đối các trường PII nhạy cảm khỏi `apt` trước khi đưa vào PublicSearchPool.
 */
export function sanitizePublicApartmentFromRecord(apt: Apartment): Apartment {
  const {
    landlordPhoneNumber: _lp,
    contactPhone: _cp,
    adminNotes: _an,
    address: _addr,
    inventorySheetUrl: _invSheet,
    actualLandlordPhone: _alp,
    ownerPhone: _op,
    geo: _geo,
    ...safe
  } = apt as Apartment & { actualLandlordPhone?: unknown; ownerPhone?: unknown };
  return safe as Apartment;
}

function extractOverlayTimestampMs(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  if (typeof value === "object" && value !== null) {
    const obj = value as { seconds?: number; _seconds?: number; toMillis?: () => number };
    if (typeof obj.toMillis === "function") {
      const ms = obj.toMillis();
      if (Number.isFinite(ms) && ms > 0) return ms;
    }
    const sec = obj.seconds ?? obj._seconds;
    if (typeof sec === "number" && Number.isFinite(sec) && sec > 0) {
      return sec * 1000;
    }
  }
  return undefined;
}

/**
 * Áp runtime overlay lên mảng `MapApartmentPin` (shallow copy, không mutate snapshot gốc).
 * Căn chuyển sang `rented` vẫn được giữ lại trên bản đồ nội bộ (nốt Xám) để Admin/CTV theo dõi;
 * chỉ loại bỏ căn bị xóa (`deleted`), không còn `published`, hoặc bị ẩn (`hidden`).
 */
export function applyOverlayToMapPins(
  pins: MapApartmentPin[],
  overlayMap: ReadonlyMap<string, RuntimeOverlayEntry>,
): MapApartmentPin[] {
  if (overlayMap.size === 0) return pins;
  const nowMs = Date.now();
  const out: MapApartmentPin[] = [];
  for (const pin of pins) {
    const ov = overlayMap.get(pin.id);
    if (!ov) {
      out.push(pin);
      continue;
    }
    if (ov.deleted) continue;
    const aptPatch = ov.aptPatch;
    const nextStatus = aptPatch?.status ?? pin.status;
    const nextSub = String(aptPatch?.submissionStatus ?? "published");
    if (nextSub !== "published" || String(nextStatus) === "hidden") {
      continue;
    }

    const geo = aptPatch?.geo;
    const patchedUpdatedAt = extractOverlayTimestampMs(aptPatch?.updatedAt);
    const nextUpdatedAt =
      patchedUpdatedAt !== undefined
        ? patchedUpdatedAt
        : typeof aptPatch?.status === "string"
          ? Math.max(pin.updatedAt || 0, ov.patchedAt)
          : pin.updatedAt;

    const nextAvailabilityCheckedAt =
      aptPatch && "availabilityCheckedAt" in aptPatch
        ? aptPatch.availabilityCheckedAt || undefined
        : pin.availabilityCheckedAt;

    const nextExpectedAvailableDate =
      aptPatch && "expectedAvailableDate" in aptPatch
        ? aptPatch.expectedAvailableDate || undefined
        : pin.expectedAvailableDate;

    const nextManualUnconfirmed =
      typeof aptPatch?.manualUnconfirmed === "boolean"
        ? aptPatch.manualUnconfirmed
        : pin.manualUnconfirmed;

    const nextSourceCode =
      typeof ov.privatePatch?.sourceCode === "string"
        ? ov.privatePatch.sourceCode
        : typeof aptPatch?.sourceCode === "string"
          ? aptPatch.sourceCode
          : pin.sourceCode;

    const nextCommission =
      ov.privatePatch && "commission" in ov.privatePatch
        ? (ov.privatePatch.commission ?? null)
        : aptPatch && "commission" in aptPatch
          ? (aptPatch.commission ?? null)
          : pin.commission;

    const nextPin: MapApartmentPin = {
      ...pin,
      ...(geo && typeof geo.lat === "number" && typeof geo.lng === "number"
        ? { lat: geo.lat, lng: geo.lng }
        : {}),
      ...(typeof aptPatch?.price === "number" ? { price: aptPatch.price } : {}),
      ...(typeof aptPatch?.district === "string"
        ? { district: aptPatch.district }
        : {}),
      status: String(nextStatus),
      ...(typeof ov.privatePatch?.address === "string" &&
      ov.privatePatch.address.trim()
        ? { address: ov.privatePatch.address.trim() }
        : {}),
      sourceCode: nextSourceCode,
      commission: nextCommission,
      updatedAt: nextUpdatedAt,
      availabilityCheckedAt: nextAvailabilityCheckedAt,
      expectedAvailableDate: nextExpectedAvailableDate,
      manualUnconfirmed: nextManualUnconfirmed,
    };

    const resolved = resolveMapPinStatus(nextPin, nowMs);
    nextPin.statusTone = resolved.statusTone;
    nextPin.statusLabel = resolved.statusLabel;

    out.push(nextPin);
  }
  return out;
}

async function defaultFirestoreBaseLoader(): Promise<{
  docsRead: number;
  privateDocsRead: number;
  items: BaseApartmentRecord[];
}> {
  const [aptSnap, { contactMap, staffMap }] = await Promise.all([
    adminDb.collection("apartments").get(),
    fetchApartmentPrivateMapsServer("apartments"),
  ]);

  const items: BaseApartmentRecord[] = [];
  let matchedPrivateCount = 0;

  for (const docSnap of aptSnap.docs) {
    const rawData = (docSnap.data() || {}) as Record<string, unknown>;
    const rawApt = toApartment(docSnap as unknown as Record<string, unknown>);
    const contact = contactMap.get(docSnap.id);
    const staff = staffMap.get(docSnap.id);
    if (contact) matchedPrivateCount += 1;
    if (staff) matchedPrivateCount += 1;

    const effectiveGeo =
      extractApartmentGeo(contact?.geo) ?? extractApartmentGeo(rawApt.geo);
    const apt: Apartment =
      effectiveGeo !== undefined
        ? { ...rawApt, geo: effectiveGeo }
        : rawApt.geo !== undefined
          ? { ...rawApt, geo: null }
          : rawApt;

    const subStatus = String(rawData.submissionStatus || "");
    const address =
      typeof contact?.address === "string" ? contact.address.trim() : "";
    const rawTitle =
      typeof staff?.rawTitle === "string" ? staff.rawTitle.trim() : "";
    const sourceCode =
      typeof staff?.sourceCode === "string"
        ? staff.sourceCode.trim()
        : apt.sourceCode || "";
    const commission =
      staff?.commission !== undefined && staff?.commission !== null
        ? (staff.commission as number | string)
        : apt.commission;
    const landlordPhoneNumber = (
      typeof contact?.landlordPhoneNumber === "string"
        ? contact.landlordPhoneNumber
        : String(rawData.landlordPhoneNumber || "")
    ).trim();
    const hasLandlordOwner = Boolean(
      (typeof contact?.landlordId === "string" && contact.landlordId.trim()) ||
        (typeof rawData.landlordId === "string" && rawData.landlordId.trim()),
    );
    const inventorySheetUrl = hasLandlordOwner
      ? ""
      : (getSafeInventorySheetUrl(contact?.inventorySheetUrl) ?? "");

    items.push({
      id: docSnap.id,
      apt,
      rawTitle,
      address,
      sourceCode,
      commission,
      landlordPhoneNumber,
      inventorySheetUrl,
      // Giữ object rỗng để tránh giữ bản sao thứ 2 của toàn bộ document Firestore trong RAM 512 MiB
      // (mọi trường cần thiết đã được chuẩn hóa đầy đủ trên `apt`).
      rawData: {},
      isPublished: subStatus === "published",
      isTelesaleEligible: subStatus !== "rejected" && subStatus !== "pending",
    });
  }

  return {
    docsRead: aptSnap.size,
    privateDocsRead: matchedPrivateCount,
    items,
  };
}

/**
 * Nạp Base Snapshot dùng chung giữa PublicSearchPool, InternalMapPins, Telesale,
 * districtPricingStats và draftImagePaths — chỉ 1 lượt đọc Firestore duy nhất khi cold cache.
 * Chống race condition: chỉ xóa các overlay entry có `patchedAt < snapshotStartedAt`.
 */
export async function loadApartmentBaseSnapshotSingleflight(options?: {
  forceRefresh?: boolean;
  reason?: string;
  loader?: BaseSnapshotLoader;
  now?: () => number;
}): Promise<BaseSnapshotData> {
  const nowFn = options?.now ?? (() => Date.now());
  const now = nowFn();
  const cached = globalSnapshotStore.__hrBaseSnapshot;
  if (
    !options?.forceRefresh &&
    cached &&
    now - cached.fetchedAt < BASE_SNAPSHOT_TTL_MS
  ) {
    return cached;
  }

  if (!options?.forceRefresh && globalSnapshotStore.__hrBaseSnapshotInflight) {
    return globalSnapshotStore.__hrBaseSnapshotInflight;
  }

  if (options?.forceRefresh) {
    bumpApartmentSnapshotGeneration();
  }

  const myGen = getApartmentSnapshotGeneration();
  const snapshotStartedAt = nowFn();
  const loader = options?.loader ?? defaultFirestoreBaseLoader;
  const reason = options?.reason ?? "unknown";

  const inflight = (async (): Promise<BaseSnapshotData> => {
    const { docsRead, privateDocsRead, items } = await loader();
    const byId = new Map<string, BaseApartmentRecord>();
    let publishedCount = 0;
    for (const item of items) {
      byId.set(item.id, item);
      if (item.isPublished) publishedCount += 1;
    }

    const finishedAt = nowFn();
    const snapshot: BaseSnapshotData = {
      fetchedAt: finishedAt,
      snapshotStartedAt,
      generation: myGen,
      docsRead,
      privateDocsRead,
      items,
      byId,
    };

    const isCurrentGen = myGen === getApartmentSnapshotGeneration();
    const overlayMap = getOverlayMap();
    if (isCurrentGen) {
      // Race-safe prune: CHỈ xóa overlay cũ hơn snapshotStartedAt khi thế hệ snapshot vẫn còn hiệu lực.
      for (const [id, entry] of overlayMap.entries()) {
        if (entry.patchedAt < snapshotStartedAt) {
          overlayMap.delete(id);
        }
      }
      globalSnapshotStore.__hrBaseSnapshot = snapshot;
    }

    console.info(
      `[hr-cache-load] ${JSON.stringify({
        source: "base_snapshot",
        reason,
        gen: myGen,
        stale: !isCurrentGen,
        docsRead,
        privateDocsRead,
        publishedCount,
        retainedOverlay: overlayMap.size,
        ms: finishedAt - snapshotStartedAt,
      })}`,
    );

    return snapshot;
  })();

  globalSnapshotStore.__hrBaseSnapshotInflight = inflight;
  try {
    return await inflight;
  } finally {
    if (globalSnapshotStore.__hrBaseSnapshotInflight === inflight) {
      globalSnapshotStore.__hrBaseSnapshotInflight = null;
    }
  }
}

export function clearPublicIndexCacheForTests(): void {
  const syncState = getPublicIndexSyncState();
  if (syncState.debounceTimer) {
    clearTimeout(syncState.debounceTimer);
    syncState.debounceTimer = null;
  }
  syncState.snapshotDirty = false;
  syncState.pendingChangesCount = 0;
  syncState.dirtySince = null;
  syncState.lastPatchedAt = null;
  syncState.lastReason = "";
  syncState.pendingUpsertIds.clear();
  syncState.pendingDeletedIds.clear();
  syncState.overflowFullRebuild = false;
  syncState.scheduledFlushAt = null;
  syncState.pendingWritePromise = null;
  syncState.flushInflight = null;
  syncState.checkpointInflight = false;
  syncState.storageOverride = undefined;

  globalSnapshotStore.__hrPublicIndexCache = null;
  globalSnapshotStore.__hrPublicIndexInflight = null;
  globalSnapshotStore.__hrPublicIndexGen = 0;
  globalSnapshotStore.__hrPublicIndexVersion = 0;
}

export function clearBaseSnapshotForTests(): void {
  globalSnapshotStore.__hrBaseSnapshot = null;
  globalSnapshotStore.__hrBaseSnapshotInflight = null;
  globalSnapshotStore.__hrBaseSnapshotGen = 0;
  globalSnapshotStore.__hrRuntimeOverlay = new Map();
  globalSnapshotStore.__hrOverlayVersion = 0;
  clearPublicIndexCacheForTests();
}

function getDefaultStorageBucket(): StorageBucketLike | null {
  if (!adminStorage || typeof adminStorage.bucket !== "function") {
    return null;
  }
  return adminStorage.bucket(adminStorageBucketName) as unknown as StorageBucketLike;
}

function isNotFoundStorageError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const errObj = error as { code?: unknown; status?: unknown; message?: unknown };
  if (errObj.code === 404 || errObj.status === 404 || errObj.code === "ENOENT") {
    return true;
  }
  const msg = typeof errObj.message === "string" ? errObj.message : "";
  return /no such object|not found|enoent/i.test(msg);
}

function extractTimestampSeconds(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.floor(parsed / 1000);
    }
  }
  if (typeof value === "object" && value !== null) {
    const obj = value as {
      seconds?: number;
      _seconds?: number;
      toMillis?: () => number;
      toDate?: () => Date;
    };
    if (typeof obj.toMillis === "function") {
      const ms = obj.toMillis();
      if (Number.isFinite(ms) && ms > 0) return Math.floor(ms / 1000);
    }
    if (typeof obj.toDate === "function") {
      const d = obj.toDate();
      if (d && Number.isFinite(d.getTime()) && d.getTime() > 0) {
        return Math.floor(d.getTime() / 1000);
      }
    }
    const sec = obj.seconds ?? obj._seconds;
    if (typeof sec === "number" && Number.isFinite(sec) && sec > 0) {
      return Math.floor(sec);
    }
  }
  return 0;
}

function extractAiObject(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

function computeSeoFlagsFromRaw(
  rawData: Record<string, unknown>,
  contactAddress?: string | null,
): {
  hasSeoVi: boolean;
  hasSeoEn: boolean;
  hasIndexableEn: boolean;
  hasLegacyRoot: boolean;
} {
  const ai = extractAiObject(rawData.aiContent);
  const hasSeoVi = Boolean(
    ai && typeof ai.description === "string" && ai.description.trim().length > 0,
  );
  const en = ai ? extractAiObject(ai.en) : null;
  const hasSeoEn = Boolean(
    en &&
      ((typeof en.description === "string" && en.description.trim().length > 0) ||
        (typeof en.seoTitle === "string" && en.seoTitle.trim().length > 0)),
  );
  const hasIndexableEn = isEnApartmentIndexable({
    submissionStatus:
      typeof rawData.submissionStatus === "string"
        ? rawData.submissionStatus
        : undefined,
    status: typeof rawData.status === "string" ? rawData.status : "available",
    district:
      typeof rawData.district === "string" ? rawData.district : undefined,
    address:
      typeof contactAddress === "string" && contactAddress.trim()
        ? contactAddress.trim()
        : typeof rawData.address === "string"
          ? rawData.address
          : undefined,
    aiContent: ai as EnApartmentQualityInput["aiContent"],
  });
  const hasLegacyRoot = Boolean(
    rawData.listingSummary ||
      rawData.seoTitle ||
      rawData.seoDescription ||
      (Array.isArray(rawData.highlights) && rawData.highlights.length > 0),
  );
  return { hasSeoVi, hasSeoEn, hasIndexableEn, hasLegacyRoot };
}

function sanitizeImageUrlsCapped(rawUrls: unknown): string[] {
  if (!Array.isArray(rawUrls)) return [];
  return rawUrls
    .filter((u): u is string => typeof u === "string" && u.trim().length > 0)
    .map((u) => u.trim())
    .slice(0, PUBLIC_INDEX_MAX_IMAGES);
}

function sanitizeSearchableDetails(
  rawDetails: string,
  aiDescription: string,
  district: string,
  rawAddress: string,
): string | undefined {
  const baseDetails = sanitizePublicDetails(rawDetails);
  const candidate = baseDetails || aiDescription;
  if (!candidate) return undefined;
  const cleaned = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(candidate, district, rawAddress),
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, PUBLIC_INDEX_MAX_SEARCH_DETAILS);
  return cleaned || undefined;
}

export function buildPublicIndexItemFromRaw(
  id: string,
  rawData: Record<string, unknown>,
  contactAddress?: string | null,
): PublicApartmentIndexItem | null {
  const subStatus = String(rawData.submissionStatus ?? "");
  const statusStr = String(rawData.status ?? "available");
  if (subStatus !== "published" || statusStr === "hidden") {
    return null;
  }

  const district =
    typeof rawData.district === "string" ? rawData.district.trim() : "";
  const rawAddress = (
    typeof contactAddress === "string" && contactAddress.trim()
      ? contactAddress
      : typeof rawData.address === "string"
        ? rawData.address
        : ""
  ).trim();
  const rawTitle =
    typeof rawData.title === "string" ? rawData.title.trim() : "";

  const publicTitle =
    stripSensitiveSeoText(
      maskPublicAddressInText(rawTitle, district, rawAddress),
    ) || (district ? `Căn hộ tại ${district}` : "Căn hộ cho thuê");
  const displayAddress = sanitizeDisplayAddressFromExact(rawAddress);
  const publicNumber =
    typeof rawData.publicNumber === "number" &&
    Number.isSafeInteger(rawData.publicNumber) &&
    rawData.publicNumber > 0
      ? rawData.publicNumber
      : undefined;

  const slug = buildApartmentPath({
    id,
    title: publicTitle,
    district,
    address: displayAddress,
    publicNumber,
  });

  const category = normalizeApartmentCategory(
    typeof rawData.category === "string" ? rawData.category : undefined,
  );
  const roomType = (
    typeof rawData.roomType === "string" && rawData.roomType.trim()
      ? rawData.roomType.trim()
      : "studio"
  ) as RoomType;
  const area = Number.isFinite(Number(rawData.area)) ? Number(rawData.area) : 0;
  const price = Number.isFinite(Number(rawData.price))
    ? Number(rawData.price)
    : 0;
  const status: ApartmentStatus =
    statusStr === "rented" ? "rented" : "available";
  const tags: FeatureTag[] = Array.isArray(rawData.tags)
    ? rawData.tags.filter(
        (t): t is FeatureTag => t === "pet_friendly" || t === "lake_view",
      )
    : [];
  const imageUrls = sanitizeImageUrlsCapped(rawData.imageUrls);

  const ai = extractAiObject(rawData.aiContent);
  const aiEn = ai ? extractAiObject(ai.en) : null;
  const aiDesc = ai && typeof ai.description === "string" ? ai.description : "";
  const rawDetails = typeof rawData.details === "string" ? rawData.details : "";

  const searchableDetails = sanitizeSearchableDetails(
    rawDetails,
    aiDesc,
    district,
    rawAddress,
  );

  const aiSeoTitleRaw =
    ai && typeof ai.seoTitle === "string"
      ? cleanSeoTitle(
          maskPublicAddressInText(ai.seoTitle, district, rawAddress),
          district,
        )
      : "";
  const aiHighlights =
    ai && Array.isArray(ai.highlights)
      ? dedupeApartmentHighlights(
          ai.highlights.map((h) =>
            typeof h === "string"
              ? maskPublicAddressInText(h, district, rawAddress)
              : h,
          ),
          {
            tags,
            includeTagLabels: false,
            maxItems: PUBLIC_INDEX_MAX_HIGHLIGHTS,
          },
        )
      : [];

  const aiEnSeoTitleRaw =
    aiEn && typeof aiEn.seoTitle === "string"
      ? stripSensitiveSeoText(
          maskPublicAddressInText(aiEn.seoTitle, district, rawAddress),
        )
      : "";
  const aiEnHighlights =
    aiEn && Array.isArray(aiEn.highlights)
      ? dedupeApartmentHighlights(
          aiEn.highlights.map((h) =>
            typeof h === "string"
              ? maskPublicAddressInText(h, district, rawAddress)
              : h,
          ),
          {
            tags,
            includeTagLabels: false,
            maxItems: PUBLIC_INDEX_MAX_HIGHLIGHTS,
          },
        )
      : [];

  const { hasSeoVi, hasSeoEn, hasIndexableEn, hasLegacyRoot } =
    computeSeoFlagsFromRaw(rawData, rawAddress);
  const hasMissingLeaseTerms = isMissingLeaseTerms(
    rawData as Record<string, unknown>,
  );

  const createdAtSec = extractTimestampSeconds(rawData.createdAt);
  const updatedAtSec = extractTimestampSeconds(rawData.updatedAt);
  const seoUpdatedAtSec = Math.max(
    extractTimestampSeconds(ai?.updatedAt),
    extractTimestampSeconds(aiEn?.updatedAt),
  );

  const item: PublicApartmentIndexItem = {
    id,
    ...(publicNumber !== undefined ? { publicNumber } : {}),
    title: publicTitle,
    displayAddress,
    slug,
    category,
    roomType,
    district,
    area,
    price,
    status,
    submissionStatus: "published",
    tags,
    imageUrls,
    ...(typeof rawData.deposit === "string" && rawData.deposit.trim()
      ? { deposit: rawData.deposit.trim() }
      : {}),
    ...(typeof rawData.minimumLease === "string" && rawData.minimumLease.trim()
      ? { minimumLease: rawData.minimumLease.trim() }
      : {}),
    ...(typeof rawData.availabilityCheckedAt === "string" &&
    rawData.availabilityCheckedAt.trim()
      ? { availabilityCheckedAt: rawData.availabilityCheckedAt.trim() }
      : {}),
    ...(typeof rawData.expectedAvailableDate === "string" &&
    rawData.expectedAvailableDate.trim()
      ? { expectedAvailableDate: rawData.expectedAvailableDate.trim() }
      : {}),
    ...(rawData.manualUnconfirmed ? { manualUnconfirmed: true } : {}),
    isFeatured: Boolean(rawData.isFeatured),
    ...(searchableDetails ? { searchableDetails } : {}),
    ...(aiSeoTitleRaw ? { aiSeoTitle: aiSeoTitleRaw } : {}),
    ...(aiHighlights.length > 0 ? { aiHighlights } : {}),
    ...(aiEnSeoTitleRaw ? { aiEnSeoTitle: aiEnSeoTitleRaw } : {}),
    ...(aiEnHighlights.length > 0 ? { aiEnHighlights } : {}),
    hasSeoVi,
    hasSeoEn,
    hasIndexableEn,
    hasLegacyRoot,
    hasMissingLeaseTerms,
    createdAtSec,
    updatedAtSec,
    ...(seoUpdatedAtSec > 0 ? { seoUpdatedAtSec } : {}),
  };

  return item;
}

async function defaultFirestorePublicIndexLoader(): Promise<{
  docsRead: number;
  privateDocsRead: number;
  items: PublicApartmentIndexItem[];
}> {
  if (!adminDb || typeof adminDb.collection !== "function") {
    return { docsRead: 0, privateDocsRead: 0, items: [] };
  }
  const [aptSnap, privateSnap] = await Promise.all([
    adminDb
      .collection("apartments")
      .where("submissionStatus", "==", "published")
      .get(),
    typeof adminDb.collectionGroup === "function"
      ? adminDb.collectionGroup("private").get()
      : Promise.resolve({
          docs: [],
        } as unknown as FirebaseFirestore.QuerySnapshot),
  ]);

  const contactAddressById = new Map<string, string>();
  let contactDocsRead = 0;
  for (const docSnap of privateSnap.docs) {
    if (docSnap.id !== "contact") continue;
    const parentId = getPrivateParentApartmentId(
      docSnap as unknown as Parameters<typeof getPrivateParentApartmentId>[0],
      "apartments",
    );
    if (!parentId) continue;
    contactDocsRead += 1;
    const data = docSnap.data() || {};
    if (typeof data.address === "string" && data.address.trim()) {
      contactAddressById.set(parentId, data.address.trim());
    }
  }

  const items: PublicApartmentIndexItem[] = [];
  for (const docSnap of aptSnap.docs) {
    const rawData = (docSnap.data() || {}) as Record<string, unknown>;
    const item = buildPublicIndexItemFromRaw(
      docSnap.id,
      rawData,
      contactAddressById.get(docSnap.id),
    );
    if (item) items.push(item);
  }

  return {
    docsRead: aptSnap.size,
    privateDocsRead: contactDocsRead,
    items,
  };
}

async function defaultIncrementalPublicFetcher(ids: string[]): Promise<{
  docsRead: number;
  privateDocsRead: number;
  byId: Map<
    string,
    { rawData: Record<string, unknown>; address?: string } | null
  >;
}> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean)),
  );
  const byId = new Map<
    string,
    { rawData: Record<string, unknown>; address?: string } | null
  >();
  if (uniqueIds.length === 0) {
    return { docsRead: 0, privateDocsRead: 0, byId };
  }

  const aptSnaps: FirebaseFirestore.DocumentSnapshot[] = [];
  for (let i = 0; i < uniqueIds.length; i += 100) {
    const chunkRefs = uniqueIds
      .slice(i, i + 100)
      .map((id) => adminDb.doc(`apartments/${id}`));
    const chunkSnaps = await adminDb.getAll(...chunkRefs);
    aptSnaps.push(...chunkSnaps);
  }

  const { contactMap } = await fetchApartmentPrivateMapsByIdsServer(
    uniqueIds,
    "apartments",
  );

  for (let i = 0; i < uniqueIds.length; i += 1) {
    const id = uniqueIds[i];
    const snap = aptSnaps[i];
    if (!snap || !snap.exists) {
      byId.set(id, null);
      continue;
    }
    const rawData = (snap.data() || {}) as Record<string, unknown>;
    const contact = contactMap.get(id);
    const address =
      typeof contact?.address === "string" ? contact.address.trim() : undefined;
    byId.set(id, { rawData, address });
  }

  return {
    docsRead: aptSnaps.length,
    privateDocsRead: contactMap.size,
    byId,
  };
}

async function downloadPublicIndexFromStorage(
  bucket: StorageBucketLike | null,
): Promise<PublicApartmentsIndexSnapshot | null> {
  if (!bucket) return null;
  try {
    const [buffer] = await bucket.file(PUBLIC_INDEX_OBJECT_PATH).download();
    if (!buffer || buffer.length === 0) return null;
    const decoded = gunzipSync(buffer).toString("utf8");
    if (!decoded.trim()) return null;
    const parsed = JSON.parse(decoded) as Partial<PublicApartmentsIndexSnapshot>;
    if (
      !parsed ||
      parsed.schemaVersion !== 1 ||
      typeof parsed.generatedAt !== "number" ||
      !Number.isFinite(parsed.generatedAt) ||
      !Array.isArray(parsed.items)
    ) {
      return null;
    }
    return {
      schemaVersion: 1,
      generatedAt: parsed.generatedAt,
      count: parsed.items.length,
      items: parsed.items.map((item) => ({
        ...item,
        hasIndexableEn: Boolean(item?.hasIndexableEn),
      })),
    };
  } catch (error) {
    if (!isNotFoundStorageError(error)) {
      console.warn(
        "[hr-cache-load] Failed to read/parse apartments-index.json.gz, falling back to Firestore:",
        error instanceof Error ? error.message : error,
      );
    }
    return null;
  }
}

async function downloadPendingFromStorage(
  bucket: StorageBucketLike | null,
): Promise<PublicIndexPendingState | null> {
  if (!bucket) return null;
  try {
    const [buffer] = await bucket.file(PUBLIC_INDEX_PENDING_PATH).download();
    if (!buffer || buffer.length === 0) return null;
    const parsed = JSON.parse(
      buffer.toString("utf8"),
    ) as Partial<PublicIndexPendingState>;
    if (
      !parsed ||
      typeof parsed.lastPatchedAt !== "number" ||
      !Number.isFinite(parsed.lastPatchedAt)
    ) {
      return null;
    }
    return {
      dirtySince:
        typeof parsed.dirtySince === "number"
          ? parsed.dirtySince
          : parsed.lastPatchedAt,
      lastPatchedAt: parsed.lastPatchedAt,
      reason: typeof parsed.reason === "string" ? parsed.reason : "",
      pendingIds: Array.isArray(parsed.pendingIds)
        ? parsed.pendingIds.filter((x): x is string => typeof x === "string")
        : [],
      deletedIds: Array.isArray(parsed.deletedIds)
        ? parsed.deletedIds.filter((x): x is string => typeof x === "string")
        : [],
      overflowFullRebuild: Boolean(parsed.overflowFullRebuild),
    };
  } catch (error) {
    if (!isNotFoundStorageError(error)) {
      console.warn(
        "[hr-cache-load] Failed to read apartments-index.pending.json:",
        error instanceof Error ? error.message : error,
      );
    }
    return null;
  }
}

async function uploadPublicIndexToStorage(
  bucket: StorageBucketLike | null,
  snapshot: PublicApartmentsIndexSnapshot,
): Promise<void> {
  if (!bucket) return;
  const payload: PublicApartmentsIndexSnapshot = {
    schemaVersion: 1,
    generatedAt: snapshot.generatedAt,
    count: snapshot.items.length,
    items: snapshot.items,
  };
  const gz = gzipSync(Buffer.from(JSON.stringify(payload), "utf8"));
  await bucket.file(PUBLIC_INDEX_OBJECT_PATH).save(gz, {
    contentType: "application/gzip",
    resumable: false,
    metadata: {
      cacheControl: "private, no-store",
    },
  });
}

async function deletePendingFromStorage(
  bucket: StorageBucketLike | null,
): Promise<void> {
  if (!bucket) return;
  try {
    await bucket.file(PUBLIC_INDEX_PENDING_PATH).delete({ ignoreNotFound: true });
  } catch (error) {
    if (!isNotFoundStorageError(error)) {
      console.warn(
        "[hr-cache-load] Failed to delete apartments-index.pending.json:",
        error instanceof Error ? error.message : error,
      );
    }
  }
}

function setPublicIndexRamCache(
  snapshot: PublicApartmentsIndexSnapshot,
  generation: number,
  nowMs: number,
): void {
  const byId = new Map<string, PublicApartmentIndexItem>();
  for (const item of snapshot.items) {
    byId.set(item.id, item);
  }
  const normalized: PublicApartmentsIndexSnapshot = {
    schemaVersion: 1,
    generatedAt: snapshot.generatedAt,
    count: snapshot.items.length,
    items: snapshot.items,
  };
  globalSnapshotStore.__hrPublicIndexCache = {
    fetchedAt: nowMs,
    generation,
    snapshot: normalized,
    byId,
  };
  globalSnapshotStore.__hrPublicIndexVersion =
    (globalSnapshotStore.__hrPublicIndexVersion ?? 0) + 1;
}

export function getPublicApartmentIndexByIdMap(): ReadonlyMap<
  string,
  PublicApartmentIndexItem
> | null {
  return globalSnapshotStore.__hrPublicIndexCache?.byId ?? null;
}

function resetPendingSyncState(syncState: PublicIndexSyncRuntimeState): void {
  if (syncState.debounceTimer) {
    clearTimeout(syncState.debounceTimer);
    syncState.debounceTimer = null;
  }
  syncState.snapshotDirty = false;
  syncState.pendingChangesCount = 0;
  syncState.dirtySince = null;
  syncState.lastPatchedAt = null;
  syncState.lastReason = "";
  syncState.pendingUpsertIds.clear();
  syncState.pendingDeletedIds.clear();
  syncState.overflowFullRebuild = false;
  syncState.scheduledFlushAt = null;
}

function ensureSigtermFlushRegistered(): void {
  if (globalSnapshotStore.__hrPublicIndexSigtermRegistered) return;
  globalSnapshotStore.__hrPublicIndexSigtermRegistered = true;
  if (typeof process !== "undefined" && typeof process.once === "function") {
    process.once("SIGTERM", () => {
      const syncState = getPublicIndexSyncState();
      if (!syncState.snapshotDirty) return;
      void flushPublicIndexToStorage({
        bucket: syncState.storageOverride ?? getDefaultStorageBucket() ?? undefined,
        reason: "sigterm_graceful_flush",
      });
    });
  }
}

async function persistPendingMarkerToStorage(
  bucket: StorageBucketLike | null,
): Promise<void> {
  if (!bucket) return;
  const syncState = getPublicIndexSyncState();
  if (!syncState.snapshotDirty) return;
  const payload: PublicIndexPendingState = {
    dirtySince: syncState.dirtySince ?? Date.now(),
    lastPatchedAt: syncState.lastPatchedAt ?? Date.now(),
    reason: syncState.lastReason,
    pendingIds: Array.from(syncState.pendingUpsertIds).slice(
      0,
      PUBLIC_INDEX_PENDING_IDS_CAP,
    ),
    deletedIds: Array.from(syncState.pendingDeletedIds).slice(
      0,
      PUBLIC_INDEX_PENDING_IDS_CAP,
    ),
    overflowFullRebuild: syncState.overflowFullRebuild,
  };
  try {
    await bucket
      .file(PUBLIC_INDEX_PENDING_PATH)
      .save(JSON.stringify(payload), {
        contentType: "application/json",
        resumable: false,
        metadata: {
          cacheControl: "private, no-store",
        },
      });
  } catch (error) {
    console.warn(
      "[hr-cache-load] Failed to write apartments-index.pending.json:",
      error instanceof Error ? error.message : error,
    );
  }
}

export async function flushPublicIndexToStorage(options?: {
  bucket?: StorageBucketLike;
  reason?: string;
  now?: () => number;
}): Promise<boolean> {
  const syncState = getPublicIndexSyncState();
  if (syncState.flushInflight) {
    await syncState.flushInflight;
    return true;
  }

  const bucket =
    options?.bucket ?? syncState.storageOverride ?? getDefaultStorageBucket();
  const nowFn = options?.now ?? (() => Date.now());

  const run = (async () => {
    if (syncState.debounceTimer) {
      clearTimeout(syncState.debounceTimer);
      syncState.debounceTimer = null;
    }
    syncState.scheduledFlushAt = null;

    if (syncState.pendingWritePromise) {
      await syncState.pendingWritePromise.catch(() => undefined);
    }

    const ramCache = globalSnapshotStore.__hrPublicIndexCache;
    if (ramCache) {
      const updatedSnapshot: PublicApartmentsIndexSnapshot = {
        schemaVersion: 1,
        generatedAt: nowFn(),
        count: ramCache.snapshot.items.length,
        items: ramCache.snapshot.items,
      };
      ramCache.snapshot = updatedSnapshot;
      ramCache.fetchedAt = updatedSnapshot.generatedAt;
      await uploadPublicIndexToStorage(bucket, updatedSnapshot);
      await deletePendingFromStorage(bucket);
      resetPendingSyncState(syncState);
      return;
    }

    // RAM is cold: loadPublicApartmentsIndex will self-heal from pending.json if present
    await loadPublicApartmentsIndex({
      reason: options?.reason ?? "flush_cold",
      storage: bucket ?? undefined,
      now: nowFn,
    });
    resetPendingSyncState(syncState);
  })();

  syncState.flushInflight = run;
  try {
    await run;
    return true;
  } catch (error) {
    console.warn(
      "[hr-cache-load] flushPublicIndexToStorage failed:",
      error instanceof Error ? error.message : error,
    );
    return false;
  } finally {
    if (syncState.flushInflight === run) {
      syncState.flushInflight = null;
    }
  }
}

function replayConcurrentOverlayOntoPublicIndex(
  snapshot: PublicApartmentsIndexSnapshot,
  startedAt: number,
): PublicApartmentsIndexSnapshot {
  const overlayMap = getOverlayMap();
  let hasConcurrent = false;
  for (const entry of overlayMap.values()) {
    if (entry.patchedAt >= startedAt) {
      hasConcurrent = true;
      break;
    }
  }
  if (!hasConcurrent) return snapshot;

  const byId = new Map<string, PublicApartmentIndexItem>();
  for (const item of snapshot.items) {
    byId.set(item.id, item);
  }

  const newlyInsertedIds: string[] = [];
  for (const [id, entry] of overlayMap.entries()) {
    if (entry.patchedAt < startedAt) continue;
    const prev = byId.get(id);
    const merged = mergePatchIntoPublicIndexItem(id, prev, {
      id,
      deleted: entry.deleted,
      aptPatch: entry.aptPatch,
      privatePatch: entry.privatePatch,
      seoFlags: entry.seoFlags,
    });
    if (merged === null) {
      byId.delete(id);
    } else {
      if (!prev) newlyInsertedIds.push(id);
      byId.set(id, merged);
    }
  }

  const nextItems: PublicApartmentIndexItem[] = [];
  const seen = new Set<string>();
  for (let i = newlyInsertedIds.length - 1; i >= 0; i -= 1) {
    const id = newlyInsertedIds[i];
    const item = byId.get(id);
    if (item && !seen.has(id)) {
      seen.add(id);
      nextItems.push(item);
    }
  }
  for (const orig of snapshot.items) {
    const item = byId.get(orig.id);
    if (item && !seen.has(orig.id)) {
      seen.add(orig.id);
      nextItems.push(item);
    }
  }

  return {
    schemaVersion: 1,
    generatedAt: snapshot.generatedAt,
    count: nextItems.length,
    items: nextItems,
  };
}

async function loadPublicApartmentsIndexInternal(
  options?: LoadPublicIndexOptions,
): Promise<{
  snapshot: PublicApartmentsIndexSnapshot;
  source: "ram" | "storage" | "storage_healed" | "firestore";
}> {
  const nowFn = options?.now ?? (() => Date.now());
  const now = nowFn();
  const cached = globalSnapshotStore.__hrPublicIndexCache;

  if (
    !options?.forceRebuild &&
    cached &&
    now - cached.fetchedAt < PUBLIC_INDEX_TTL_MS
  ) {
    return { snapshot: cached.snapshot, source: "ram" };
  }

  if (!options?.forceRebuild && globalSnapshotStore.__hrPublicIndexInflight) {
    const snap = await globalSnapshotStore.__hrPublicIndexInflight;
    return { snapshot: snap, source: "ram" };
  }

  if (options?.forceRebuild) {
    bumpPublicIndexGeneration();
  }

  const myGen = getPublicIndexGeneration();
  const startedAt = nowFn();
  const bucket = options?.storage ?? getDefaultStorageBucket();
  const firestoreLoader =
    options?.firestoreLoader ?? defaultFirestorePublicIndexLoader;
  const incrementalFetcher =
    options?.incrementalFetcher ?? defaultIncrementalPublicFetcher;
  const reason = options?.reason ?? "unknown";
  let resolvedSource: "storage" | "storage_healed" | "firestore" = "storage";

  const inflight = (async (): Promise<PublicApartmentsIndexSnapshot> => {
    if (!options?.forceRebuild) {
      const [loadedIndex, pending] = await Promise.all([
        downloadPublicIndexFromStorage(bucket),
        downloadPendingFromStorage(bucket),
      ]);

      if (loadedIndex) {
        const hasNewerPending =
          pending !== null && pending.lastPatchedAt > loadedIndex.generatedAt;

        if (!hasNewerPending) {
          resolvedSource = "storage";
          const finalIndex = replayConcurrentOverlayOntoPublicIndex(
            loadedIndex,
            startedAt,
          );
          if (myGen === getPublicIndexGeneration()) {
            setPublicIndexRamCache(finalIndex, myGen, nowFn());
          }
          console.info(
            `[hr-cache-load] ${JSON.stringify({
              source: "public_index_storage",
              reason,
              docsRead: 0,
              privateDocsRead: 0,
              count: finalIndex.items.length,
              ms: nowFn() - startedAt,
            })}`,
          );
          return finalIndex;
        }

        if (!pending.overflowFullRebuild) {
          // Fast incremental O(k) self-heal
          const byId = new Map<string, PublicApartmentIndexItem>();
          for (const item of loadedIndex.items) {
            byId.set(item.id, item);
          }
          const deletedSet = new Set(pending.deletedIds);
          for (const delId of deletedSet) {
            byId.delete(delId);
          }

          const toFetch = pending.pendingIds
            .filter((id) => !deletedSet.has(id))
            .slice(0, PUBLIC_INDEX_PENDING_IDS_CAP);

          let docsRead = 0;
          let privateDocsRead = 0;
          if (toFetch.length > 0) {
            const fetched = await incrementalFetcher(toFetch);
            docsRead = fetched.docsRead;
            privateDocsRead = fetched.privateDocsRead;
            for (const id of toFetch) {
              const entry = fetched.byId.get(id);
              if (!entry) {
                byId.delete(id);
                continue;
              }
              const built = buildPublicIndexItemFromRaw(
                id,
                entry.rawData,
                entry.address,
              );
              if (built) {
                byId.set(id, built);
              } else {
                byId.delete(id);
              }
            }
          }

          const healedItems = Array.from(byId.values());
          const healedSnapshot = replayConcurrentOverlayOntoPublicIndex(
            {
              schemaVersion: 1,
              generatedAt: Math.max(nowFn(), loadedIndex.generatedAt + 1),
              count: healedItems.length,
              items: healedItems,
            },
            startedAt,
          );

          resolvedSource = "storage_healed";
          const syncState = getPublicIndexSyncState();
          const hasConcurrentPatch =
            syncState.lastPatchedAt !== null &&
            syncState.lastPatchedAt >= startedAt;
          try {
            await uploadPublicIndexToStorage(bucket, healedSnapshot);
            if (!hasConcurrentPatch) {
              await deletePendingFromStorage(bucket);
            }
          } catch (uploadErr) {
            console.warn(
              "[hr-cache-load] Failed to persist self-healed public index:",
              uploadErr instanceof Error ? uploadErr.message : uploadErr,
            );
          }

          const finalHealed = replayConcurrentOverlayOntoPublicIndex(
            healedSnapshot,
            startedAt,
          );
          if (myGen === getPublicIndexGeneration()) {
            setPublicIndexRamCache(finalHealed, myGen, nowFn());
          }
          console.info(
            `[hr-cache-load] ${JSON.stringify({
              source: "public_index_incremental_heal",
              reason,
              docsRead,
              privateDocsRead,
              healedCount: toFetch.length,
              deletedCount: deletedSet.size,
              count: finalHealed.items.length,
              ms: nowFn() - startedAt,
            })}`,
          );
          return finalHealed;
        }
      }
    }

    // Full rebuild from Firestore (missing / corrupt / empty / overflow / forceRebuild)
    resolvedSource = "firestore";
    const { docsRead, privateDocsRead, items } = await firestoreLoader();
    const rebuiltAt = nowFn();
    const rebuiltSnapshot = replayConcurrentOverlayOntoPublicIndex(
      {
        schemaVersion: 1,
        generatedAt: rebuiltAt,
        count: items.length,
        items,
      },
      startedAt,
    );

    const syncState = getPublicIndexSyncState();
    const hasConcurrentPatchBeforeUpload =
      syncState.lastPatchedAt !== null && syncState.lastPatchedAt >= startedAt;

    try {
      await uploadPublicIndexToStorage(bucket, rebuiltSnapshot);
      const hasConcurrentPatchAfterUpload =
        syncState.lastPatchedAt !== null &&
        syncState.lastPatchedAt >= startedAt;
      if (!hasConcurrentPatchBeforeUpload && !hasConcurrentPatchAfterUpload) {
        await deletePendingFromStorage(bucket);
      }
    } catch (uploadErr) {
      console.warn(
        "[hr-cache-load] Failed to upload rebuilt public index to Storage:",
        uploadErr instanceof Error ? uploadErr.message : uploadErr,
      );
    }

    const finalRebuilt = replayConcurrentOverlayOntoPublicIndex(
      rebuiltSnapshot,
      startedAt,
    );
    if (myGen === getPublicIndexGeneration()) {
      setPublicIndexRamCache(finalRebuilt, myGen, nowFn());
      const canResetPending =
        syncState.lastPatchedAt === null || syncState.lastPatchedAt < startedAt;
      if (canResetPending) {
        resetPendingSyncState(syncState);
      }
    }

    console.info(
      `[hr-cache-load] ${JSON.stringify({
        source: "public_index_firestore_rebuild",
        reason,
        gen: myGen,
        docsRead,
        privateDocsRead,
        count: finalRebuilt.items.length,
        ms: nowFn() - startedAt,
      })}`,
    );

    return finalRebuilt;
  })();

  globalSnapshotStore.__hrPublicIndexInflight = inflight;
  try {
    const snapshot = await inflight;
    return { snapshot, source: resolvedSource };
  } finally {
    if (globalSnapshotStore.__hrPublicIndexInflight === inflight) {
      globalSnapshotStore.__hrPublicIndexInflight = null;
    }
  }
}

export async function loadPublicApartmentsIndex(
  options?: LoadPublicIndexOptions,
): Promise<PublicApartmentsIndexSnapshot> {
  const { snapshot } = await loadPublicApartmentsIndexInternal(options);
  return snapshot;
}

function mergePatchIntoPublicIndexItem(
  id: string,
  prev: PublicApartmentIndexItem | undefined,
  patch: CachedApartmentPatchItem,
): PublicApartmentIndexItem | null {
  if (patch.deleted) return null;

  const aptPatch = patch.aptPatch || {};
  const privPatch = patch.privatePatch || {};

  const nextSubmissionStatus =
    aptPatch.submissionStatus ?? prev?.submissionStatus ?? "published";
  const nextStatusStr = String(
    aptPatch.status ?? prev?.status ?? "available",
  );
  if (nextSubmissionStatus !== "published" || nextStatusStr === "hidden") {
    return null;
  }

  const nextDistrict =
    typeof aptPatch.district === "string"
      ? aptPatch.district.trim()
      : prev?.district ?? "";

  const hasNewAddress =
    typeof privPatch.address === "string" ||
    typeof aptPatch.address === "string";
  const rawAddressForMask =
    typeof privPatch.address === "string"
      ? privPatch.address.trim()
      : typeof aptPatch.address === "string"
        ? aptPatch.address.trim()
        : prev?.displayAddress ?? "";
  const nextDisplayAddress = hasNewAddress
    ? sanitizeDisplayAddressFromExact(rawAddressForMask)
    : prev?.displayAddress ?? "";

  const hasNewTitle = typeof aptPatch.title === "string";
  const rawTitle =
    typeof aptPatch.title === "string" && aptPatch.title.trim()
      ? aptPatch.title.trim()
      : prev?.title ?? "";
  const nextTitle = hasNewTitle
    ? stripSensitiveSeoText(
        maskPublicAddressInText(rawTitle, nextDistrict, rawAddressForMask),
      ) || (nextDistrict ? `Căn hộ tại ${nextDistrict}` : "Căn hộ cho thuê")
    : prev?.title ||
      (nextDistrict ? `Căn hộ tại ${nextDistrict}` : "Căn hộ cho thuê");

  const nextPublicNumber =
    typeof aptPatch.publicNumber === "number" &&
    Number.isSafeInteger(aptPatch.publicNumber) &&
    aptPatch.publicNumber > 0
      ? aptPatch.publicNumber
      : prev?.publicNumber;

  const nextSlug =
    hasNewTitle ||
    hasNewAddress ||
    "district" in aptPatch ||
    "publicNumber" in aptPatch ||
    !prev
      ? buildApartmentPath({
          id,
          title: nextTitle,
          district: nextDistrict,
          address: nextDisplayAddress,
          publicNumber: nextPublicNumber,
        })
      : prev.slug;

  const nextCategory =
    aptPatch.category !== undefined
      ? normalizeApartmentCategory(aptPatch.category)
      : prev?.category ?? normalizeApartmentCategory(undefined);
  const nextRoomType = (
    typeof aptPatch.roomType === "string" && aptPatch.roomType.trim()
      ? aptPatch.roomType.trim()
      : prev?.roomType ?? "studio"
  ) as RoomType;
  const nextArea =
    typeof aptPatch.area === "number" && Number.isFinite(aptPatch.area)
      ? aptPatch.area
      : prev?.area ?? 0;
  const nextPrice =
    typeof aptPatch.price === "number" && Number.isFinite(aptPatch.price)
      ? aptPatch.price
      : prev?.price ?? 0;
  const nextStatus: ApartmentStatus =
    nextStatusStr === "rented" ? "rented" : "available";
  const nextTags: FeatureTag[] = Array.isArray(aptPatch.tags)
    ? aptPatch.tags.filter(
        (t): t is FeatureTag => t === "pet_friendly" || t === "lake_view",
      )
    : prev?.tags ?? [];
  const nextImageUrls = Array.isArray(aptPatch.imageUrls)
    ? sanitizeImageUrlsCapped(aptPatch.imageUrls)
    : prev?.imageUrls ?? [];

  const nextDeposit =
    "deposit" in aptPatch
      ? typeof aptPatch.deposit === "string" && aptPatch.deposit.trim()
        ? aptPatch.deposit.trim()
        : undefined
      : prev?.deposit;
  const nextMinimumLease =
    "minimumLease" in aptPatch
      ? typeof aptPatch.minimumLease === "string" && aptPatch.minimumLease.trim()
        ? aptPatch.minimumLease.trim()
        : undefined
      : prev?.minimumLease;
  const nextAvailabilityCheckedAt =
    "availabilityCheckedAt" in aptPatch
      ? typeof aptPatch.availabilityCheckedAt === "string" &&
        aptPatch.availabilityCheckedAt.trim()
        ? aptPatch.availabilityCheckedAt.trim()
        : undefined
      : prev?.availabilityCheckedAt;
  const nextExpectedAvailableDate =
    "expectedAvailableDate" in aptPatch
      ? typeof aptPatch.expectedAvailableDate === "string" &&
        aptPatch.expectedAvailableDate.trim()
        ? aptPatch.expectedAvailableDate.trim()
        : undefined
      : prev?.expectedAvailableDate;
  const nextManualUnconfirmed =
    typeof aptPatch.manualUnconfirmed === "boolean"
      ? aptPatch.manualUnconfirmed
      : prev?.manualUnconfirmed;
  const nextIsFeatured =
    typeof aptPatch.isFeatured === "boolean"
      ? aptPatch.isFeatured
      : prev?.isFeatured ?? false;

  const hasAiPatch = "aiContent" in aptPatch;
  const aiObj = hasAiPatch ? extractAiObject(aptPatch.aiContent) : null;
  const aiEnObj = aiObj ? extractAiObject(aiObj.en) : null;

  let nextSearchableDetails = prev?.searchableDetails;
  if (typeof aptPatch.details === "string") {
    const aiDesc =
      aiObj && typeof aiObj.description === "string" ? aiObj.description : "";
    const recomputed = sanitizeSearchableDetails(
      aptPatch.details,
      aiDesc,
      nextDistrict,
      rawAddressForMask,
    );
    if (recomputed !== undefined) {
      nextSearchableDetails = recomputed;
    } else if (!aptPatch.details && (!aiDesc || aptPatch.aiContent === null)) {
      nextSearchableDetails = undefined;
    }
  } else if (
    !prev?.searchableDetails &&
    hasAiPatch &&
    aiObj &&
    "description" in aiObj
  ) {
    const aiDesc =
      typeof aiObj.description === "string" ? aiObj.description : "";
    const recomputed = sanitizeSearchableDetails(
      "",
      aiDesc,
      nextDistrict,
      rawAddressForMask,
    );
    if (recomputed !== undefined) {
      nextSearchableDetails = recomputed;
    }
  }

  let nextAiSeoTitle = prev?.aiSeoTitle;
  let nextAiHighlights = prev?.aiHighlights;
  let nextAiEnSeoTitle = prev?.aiEnSeoTitle;
  let nextAiEnHighlights = prev?.aiEnHighlights;

  if (hasAiPatch) {
    if (aptPatch.aiContent === null) {
      nextAiSeoTitle = undefined;
      nextAiHighlights = undefined;
      nextAiEnSeoTitle = undefined;
      nextAiEnHighlights = undefined;
    } else if (aiObj) {
      if ("seoTitle" in aiObj) {
        const cleaned =
          typeof aiObj.seoTitle === "string"
            ? cleanSeoTitle(
                maskPublicAddressInText(
                  aiObj.seoTitle,
                  nextDistrict,
                  rawAddressForMask,
                ),
                nextDistrict,
              )
            : "";
        nextAiSeoTitle = cleaned || undefined;
      }
      if ("highlights" in aiObj) {
        const hl = Array.isArray(aiObj.highlights)
          ? dedupeApartmentHighlights(
              aiObj.highlights.map((h) =>
                typeof h === "string"
                  ? maskPublicAddressInText(h, nextDistrict, rawAddressForMask)
                  : h,
              ),
              {
                tags: nextTags,
                includeTagLabels: false,
                maxItems: PUBLIC_INDEX_MAX_HIGHLIGHTS,
              },
            )
          : [];
        nextAiHighlights = hl.length > 0 ? hl : undefined;
      }
      if ("en" in aiObj) {
        if (aiObj.en === null) {
          nextAiEnSeoTitle = undefined;
          nextAiEnHighlights = undefined;
        } else if (aiEnObj) {
          if ("seoTitle" in aiEnObj) {
            const enTitle =
              typeof aiEnObj.seoTitle === "string"
                ? stripSensitiveSeoText(
                    maskPublicAddressInText(
                      aiEnObj.seoTitle,
                      nextDistrict,
                      rawAddressForMask,
                    ),
                  )
                : "";
            nextAiEnSeoTitle = enTitle || undefined;
          }
          if ("highlights" in aiEnObj) {
            const enHl = Array.isArray(aiEnObj.highlights)
              ? dedupeApartmentHighlights(
                  aiEnObj.highlights.map((h) =>
                    typeof h === "string"
                      ? maskPublicAddressInText(
                          h,
                          nextDistrict,
                          rawAddressForMask,
                        )
                      : h,
                  ),
                  {
                    tags: nextTags,
                    includeTagLabels: false,
                    maxItems: PUBLIC_INDEX_MAX_HIGHLIGHTS,
                  },
                )
              : [];
            nextAiEnHighlights = enHl.length > 0 ? enHl : undefined;
          }
        }
      }
    }
  }

  let nextHasSeoVi = prev?.hasSeoVi ?? false;
  if (patch.seoFlags?.hasSeoVi !== undefined) {
    nextHasSeoVi = patch.seoFlags.hasSeoVi;
  } else if (hasAiPatch) {
    if (aptPatch.aiContent === null) {
      nextHasSeoVi = false;
    } else if (aiObj && "description" in aiObj) {
      nextHasSeoVi = Boolean(
        typeof aiObj.description === "string" && aiObj.description.trim().length > 0,
      );
    }
  }

  let nextHasSeoEn = prev?.hasSeoEn ?? false;
  if (patch.seoFlags?.hasSeoEn !== undefined) {
    nextHasSeoEn = patch.seoFlags.hasSeoEn;
  } else if (hasAiPatch) {
    if (aptPatch.aiContent === null) {
      nextHasSeoEn = false;
    } else if (aiObj && "en" in aiObj) {
      nextHasSeoEn = Boolean(
        aiEnObj &&
          ((typeof aiEnObj.description === "string" &&
            aiEnObj.description.trim().length > 0) ||
            (typeof aiEnObj.seoTitle === "string" &&
              aiEnObj.seoTitle.trim().length > 0)),
      );
    }
  }

  let nextHasIndexableEn = Boolean(prev?.hasIndexableEn);
  if (nextSubmissionStatus !== "published" || nextStatusStr === "hidden") {
    nextHasIndexableEn = false;
  } else if (patch.seoFlags?.hasIndexableEn !== undefined) {
    nextHasIndexableEn = Boolean(patch.seoFlags.hasIndexableEn);
  } else if (hasAiPatch) {
    if (aptPatch.aiContent === null) {
      nextHasIndexableEn = false;
    } else if (aiObj && "en" in aiObj) {
      nextHasIndexableEn = isEnApartmentIndexable({
        submissionStatus: nextSubmissionStatus,
        status: nextStatusStr,
        district: nextDistrict,
        address: rawAddressForMask,
        aiContent: {
          en: aiEnObj as NonNullable<EnApartmentQualityInput["aiContent"]>["en"],
        },
      });
    }
  }

  let nextHasLegacyRoot = prev?.hasLegacyRoot ?? false;
  if (patch.seoFlags?.hasLegacyRoot !== undefined) {
    nextHasLegacyRoot = patch.seoFlags.hasLegacyRoot;
  } else if (
    "listingSummary" in aptPatch ||
    "seoTitle" in aptPatch ||
    "seoDescription" in aptPatch ||
    "highlights" in aptPatch
  ) {
    const rawAny = aptPatch as Record<string, unknown>;
    nextHasLegacyRoot = Boolean(
      rawAny.listingSummary ||
        rawAny.seoTitle ||
        rawAny.seoDescription ||
        (Array.isArray(rawAny.highlights) && rawAny.highlights.length > 0),
    );
  }

  let nextHasMissingLeaseTerms = prev?.hasMissingLeaseTerms ?? true;
  if (
    "electricityFee" in aptPatch ||
    "waterFee" in aptPatch ||
    "internetFee" in aptPatch ||
    "serviceFees" in aptPatch
  ) {
    nextHasMissingLeaseTerms = isMissingLeaseTerms({
      electricityFee: aptPatch.electricityFee,
      waterFee: aptPatch.waterFee,
      internetFee: aptPatch.internetFee,
      serviceFees: aptPatch.serviceFees,
      deposit: nextDeposit ?? "",
      minimumLease: nextMinimumLease ?? "",
    });
  } else if (!prev) {
    nextHasMissingLeaseTerms = isMissingLeaseTerms(
      aptPatch as Record<string, unknown>,
    );
  }

  const patchCreatedAt = extractTimestampSeconds(aptPatch.createdAt);
  const patchUpdatedAt = extractTimestampSeconds(aptPatch.updatedAt);
  const patchSeoUpdatedAt = Math.max(
    extractTimestampSeconds(aiObj?.updatedAt),
    extractTimestampSeconds(aiEnObj?.updatedAt),
  );

  const nextCreatedAtSec =
    patchCreatedAt > 0 ? patchCreatedAt : prev?.createdAtSec ?? 0;
  const nextUpdatedAtSec =
    patchUpdatedAt > 0 ? patchUpdatedAt : prev?.updatedAtSec ?? 0;
  const nextSeoUpdatedAtSec =
    patchSeoUpdatedAt > 0
      ? Math.max(patchSeoUpdatedAt, prev?.seoUpdatedAtSec ?? 0)
      : prev?.seoUpdatedAtSec;

  return {
    id,
    ...(nextPublicNumber !== undefined ? { publicNumber: nextPublicNumber } : {}),
    title: nextTitle,
    displayAddress: nextDisplayAddress,
    slug: nextSlug,
    category: nextCategory,
    roomType: nextRoomType,
    district: nextDistrict,
    area: nextArea,
    price: nextPrice,
    status: nextStatus,
    submissionStatus: "published",
    tags: nextTags,
    imageUrls: nextImageUrls,
    ...(nextDeposit !== undefined ? { deposit: nextDeposit } : {}),
    ...(nextMinimumLease !== undefined ? { minimumLease: nextMinimumLease } : {}),
    ...(nextAvailabilityCheckedAt !== undefined
      ? { availabilityCheckedAt: nextAvailabilityCheckedAt }
      : {}),
    ...(nextExpectedAvailableDate !== undefined
      ? { expectedAvailableDate: nextExpectedAvailableDate }
      : {}),
    ...(nextManualUnconfirmed ? { manualUnconfirmed: true } : {}),
    isFeatured: nextIsFeatured,
    ...(nextSearchableDetails ? { searchableDetails: nextSearchableDetails } : {}),
    ...(nextAiSeoTitle ? { aiSeoTitle: nextAiSeoTitle } : {}),
    ...(nextAiHighlights && nextAiHighlights.length > 0
      ? { aiHighlights: nextAiHighlights }
      : {}),
    ...(nextAiEnSeoTitle ? { aiEnSeoTitle: nextAiEnSeoTitle } : {}),
    ...(nextAiEnHighlights && nextAiEnHighlights.length > 0
      ? { aiEnHighlights: nextAiEnHighlights }
      : {}),
    hasSeoVi: nextHasSeoVi,
    hasSeoEn: nextHasSeoEn,
    hasIndexableEn: nextHasIndexableEn,
    hasLegacyRoot: nextHasLegacyRoot,
    hasMissingLeaseTerms: nextHasMissingLeaseTerms,
    createdAtSec: nextCreatedAtSec,
    updatedAtSec: nextUpdatedAtSec,
    ...(nextSeoUpdatedAtSec && nextSeoUpdatedAtSec > 0
      ? { seoUpdatedAtSec: nextSeoUpdatedAtSec }
      : {}),
  };
}

/**
 * Vá in-place cả `__hrPublicIndexCache` (index công khai) và `__hrRuntimeOverlay`
 * (cho các cache nội bộ 12h), KHÔNG BAO GIỜ xóa RAM cache.
 * Kích hoạt debounce 5 phút + pending marker trên Cloud Storage + checkpoint mỗi 40 căn + SIGTERM flush.
 */
export function patchCachedApartments(
  items: CachedApartmentPatchItem[],
  options?: PatchCachedApartmentsOptions,
): PatchCachedApartmentsResult {
  const nowFn = options?.now ?? (() => Date.now());
  const nowMs = nowFn();
  const syncState = getPublicIndexSyncState();
  const ramCache = globalSnapshotStore.__hrPublicIndexCache;
  let patchedCount = 0;

  for (const entry of items) {
    const cleanId = typeof entry?.id === "string" ? entry.id.trim() : "";
    if (!cleanId) continue;
    patchedCount += 1;

    // 1. Update 12h internal runtime overlay
    if (entry.deleted) {
      patchApartmentRuntimeOverlay(cleanId, null, nowMs);
    } else {
      patchApartmentRuntimeOverlay(
        cleanId,
        {
          aptPatch: entry.aptPatch,
          privatePatch: entry.privatePatch,
          seoFlags: entry.seoFlags,
        },
        nowMs,
      );
    }

    // 2. Update 24h public index RAM cache in-place (if loaded)
    if (ramCache) {
      const prev = ramCache.byId.get(cleanId);
      const nextItem = mergePatchIntoPublicIndexItem(cleanId, prev, entry);
      if (nextItem === null) {
        if (prev) {
          ramCache.byId.delete(cleanId);
          ramCache.snapshot.items = ramCache.snapshot.items.filter(
            (it) => it.id !== cleanId,
          );
          ramCache.snapshot.count = ramCache.snapshot.items.length;
        }
      } else {
        ramCache.byId.set(cleanId, nextItem);
        if (prev) {
          const idx = ramCache.snapshot.items.findIndex(
            (it) => it.id === cleanId,
          );
          if (idx >= 0) {
            ramCache.snapshot.items[idx] = nextItem;
          } else {
            ramCache.snapshot.items.unshift(nextItem);
          }
        } else {
          ramCache.snapshot.items.unshift(nextItem);
        }
        ramCache.snapshot.count = ramCache.snapshot.items.length;
      }
    }

    // 3. Track pending IDs for Cloud-Run-safe incremental cold-start self-heal
    if (!syncState.overflowFullRebuild) {
      const isRemoval =
        Boolean(entry.deleted) ||
        (entry.aptPatch?.submissionStatus !== undefined &&
          entry.aptPatch.submissionStatus !== "published") ||
        String(entry.aptPatch?.status ?? "") === "hidden";

      if (isRemoval) {
        syncState.pendingUpsertIds.delete(cleanId);
        syncState.pendingDeletedIds.add(cleanId);
      } else {
        syncState.pendingDeletedIds.delete(cleanId);
        syncState.pendingUpsertIds.add(cleanId);
      }

      if (
        syncState.pendingUpsertIds.size + syncState.pendingDeletedIds.size >
        PUBLIC_INDEX_PENDING_IDS_CAP
      ) {
        syncState.overflowFullRebuild = true;
      }
    }
  }

  if (patchedCount === 0) {
    return {
      patchedCount: 0,
      snapshotDirty: syncState.snapshotDirty,
      pendingChangesCount: syncState.pendingChangesCount,
      scheduledFlushAt: syncState.scheduledFlushAt,
    };
  }

  globalSnapshotStore.__hrPublicIndexVersion =
    (globalSnapshotStore.__hrPublicIndexVersion ?? 0) + 1;

  syncState.snapshotDirty = true;
  syncState.pendingChangesCount += patchedCount;
  if (syncState.dirtySince === null) {
    syncState.dirtySince = nowMs;
  }
  syncState.lastPatchedAt = nowMs;
  if (options?.reason) {
    syncState.lastReason = options.reason;
  }
  if (options?.storage) {
    syncState.storageOverride = options.storage;
  }

  if (options?.scheduleSnapshotSync === false) {
    return {
      patchedCount,
      snapshotDirty: syncState.snapshotDirty,
      pendingChangesCount: syncState.pendingChangesCount,
      scheduledFlushAt: syncState.scheduledFlushAt,
    };
  }

  ensureSigtermFlushRegistered();
  const bucket =
    options?.storage ?? syncState.storageOverride ?? getDefaultStorageBucket();
  const scheduleAfterFn =
    options?.scheduleAfter ??
    ((fn: () => Promise<void> | void) => {
      try {
        after(fn);
      } catch {
        void Promise.resolve().then(fn);
      }
    });

  // Layer 1: Private Storage dirty marker (0 Firestore reads/writes)
  const prevWrite = syncState.pendingWritePromise ?? Promise.resolve();
  syncState.pendingWritePromise = prevWrite
    .then(() => persistPendingMarkerToStorage(bucket))
    .catch(() => undefined);

  // Layer 2: 5-minute debounced timer (.unref())
  const debounceMs = options?.debounceMs ?? PUBLIC_INDEX_DEBOUNCE_MS;
  if (syncState.debounceTimer) {
    clearTimeout(syncState.debounceTimer);
  }
  syncState.scheduledFlushAt = nowMs + debounceMs;
  syncState.debounceTimer = setTimeout(() => {
    void flushPublicIndexToStorage({
      bucket: bucket ?? undefined,
      reason: "debounce_5m_flush",
      now: nowFn,
    });
  }, debounceMs);
  if (typeof syncState.debounceTimer.unref === "function") {
    syncState.debounceTimer.unref();
  }

  // Layer 3: Checkpoint flush every >= 40 accumulated changes
  if (
    syncState.pendingChangesCount >= PUBLIC_INDEX_CHECKPOINT_THRESHOLD &&
    !syncState.checkpointInflight
  ) {
    syncState.checkpointInflight = true;
    scheduleAfterFn(async () => {
      try {
        await flushPublicIndexToStorage({
          bucket: bucket ?? undefined,
          reason: "checkpoint_40_flush",
          now: nowFn,
        });
      } finally {
        syncState.checkpointInflight = false;
      }
    });
  }

  return {
    patchedCount,
    snapshotDirty: syncState.snapshotDirty,
    pendingChangesCount: syncState.pendingChangesCount,
    scheduledFlushAt: syncState.scheduledFlushAt,
  };
}

/**
 * Đọc target IDs từ Firestore (`apartments/{id}` + `private/contact` + `private/staff`)
 * và vá trực tiếp vào RAM public index + runtime overlay.
 * Dùng cho `/api/revalidate` & `revalidateApartmentCacheAction` khi nhận `ids.length > 0`.
 */
export async function patchCachedApartmentsByIdsFromFirestore(
  ids: string[],
  reason = "revalidate_by_ids",
): Promise<PatchCachedApartmentsResult> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean)),
  );
  if (uniqueIds.length === 0) {
    return patchCachedApartments([], { reason });
  }

  const patchItems: CachedApartmentPatchItem[] = [];
  for (let i = 0; i < uniqueIds.length; i += 100) {
    const chunk = uniqueIds.slice(i, i + 100);
    const refs = chunk.flatMap((id) => [
      adminDb.doc(`apartments/${id}`),
      adminDb.doc(`apartments/${id}/private/contact`),
      adminDb.doc(`apartments/${id}/private/staff`),
    ]);
    const snaps = await adminDb.getAll(...refs);
    for (let j = 0; j < chunk.length; j += 1) {
      const id = chunk[j];
      const aptSnap = snaps[j * 3];
      const contactSnap = snaps[j * 3 + 1];
      const staffSnap = snaps[j * 3 + 2];

      if (!aptSnap || !aptSnap.exists) {
        patchItems.push({ id, deleted: true });
        continue;
      }

      const rawData = (aptSnap.data() || {}) as Record<string, unknown>;
      const apt = toApartment(aptSnap as unknown as Record<string, unknown>);
      const contact = contactSnap?.exists
        ? (contactSnap.data() as Record<string, unknown>)
        : undefined;
      const staff = staffSnap?.exists
        ? (staffSnap.data() as Record<string, unknown>)
        : undefined;

      const address =
        typeof contact?.address === "string"
          ? contact.address.trim()
          : typeof rawData.address === "string"
            ? rawData.address.trim()
            : undefined;
      const effectiveGeo =
        extractApartmentGeo(contact?.geo) ?? extractApartmentGeo(apt.geo);

      const rawAptWithLease = {
        ...apt,
        geo: effectiveGeo ?? null,
        electricityFee:
          typeof rawData.electricityFee === "string"
            ? rawData.electricityFee
            : apt.electricityFee,
        waterFee:
          typeof rawData.waterFee === "string" ? rawData.waterFee : apt.waterFee,
        internetFee:
          typeof rawData.internetFee === "string"
            ? rawData.internetFee
            : apt.internetFee,
        serviceFees:
          typeof rawData.serviceFees === "string"
            ? rawData.serviceFees
            : apt.serviceFees,
      } as Partial<Apartment>;

      patchItems.push({
        id,
        aptPatch: rawAptWithLease,
        privatePatch: {
          ...(address !== undefined ? { address } : {}),
          ...(typeof staff?.rawTitle === "string"
            ? { rawTitle: staff.rawTitle }
            : {}),
          ...(typeof staff?.sourceCode === "string"
            ? { sourceCode: staff.sourceCode }
            : {}),
          ...(staff?.commission !== undefined
            ? { commission: staff.commission as number | string }
            : {}),
          ...(typeof contact?.landlordPhoneNumber === "string"
            ? { landlordPhoneNumber: contact.landlordPhoneNumber }
            : {}),
          inventorySheetUrl:
            (typeof contact?.landlordId === "string" &&
              contact.landlordId.trim()) ||
            (typeof rawData.landlordId === "string" && rawData.landlordId.trim())
              ? ""
              : (getSafeInventorySheetUrl(contact?.inventorySheetUrl) ?? ""),
        },
        seoFlags: computeSeoFlagsFromRaw(rawData, address),
      });
      patchBaseSnapshotRecordInPlace(id, {
        aptPatch: { geo: effectiveGeo ?? null },
      });
    }
  }

  return patchCachedApartments(patchItems, { reason });
}

export async function syncApartmentsIndexNow(options?: {
  rebuildFromFirestore?: boolean;
  reason?: string;
  storage?: StorageBucketLike;
  firestoreLoader?: LoadPublicIndexOptions["firestoreLoader"];
  now?: () => number;
}): Promise<{
  ok: boolean;
  count: number;
  generatedAt: number;
  source: "ram" | "firestore";
}> {
  const syncState = getPublicIndexSyncState();
  const bucket =
    options?.storage ?? syncState.storageOverride ?? getDefaultStorageBucket();
  const nowFn = options?.now ?? (() => Date.now());

  if (syncState.debounceTimer) {
    clearTimeout(syncState.debounceTimer);
    syncState.debounceTimer = null;
  }
  syncState.scheduledFlushAt = null;

  if (syncState.pendingWritePromise) {
    await syncState.pendingWritePromise.catch(() => undefined);
  }

  if (options?.rebuildFromFirestore) {
    const rebuilt = await loadPublicApartmentsIndex({
      forceRebuild: true,
      reason: options.reason ?? "admin_sync_rebuild",
      storage: bucket ?? undefined,
      firestoreLoader: options.firestoreLoader,
      now: nowFn,
    });
    resetPendingSyncState(syncState);
    return {
      ok: true,
      count: rebuilt.count,
      generatedAt: rebuilt.generatedAt,
      source: "firestore",
    };
  }

  const ramCache = globalSnapshotStore.__hrPublicIndexCache;
  if (ramCache) {
    const nextSnapshot: PublicApartmentsIndexSnapshot = {
      schemaVersion: 1,
      generatedAt: nowFn(),
      count: ramCache.snapshot.items.length,
      items: ramCache.snapshot.items,
    };
    ramCache.snapshot = nextSnapshot;
    ramCache.fetchedAt = nextSnapshot.generatedAt;
    await uploadPublicIndexToStorage(bucket, nextSnapshot);
    await deletePendingFromStorage(bucket);
    resetPendingSyncState(syncState);
    return {
      ok: true,
      count: nextSnapshot.count,
      generatedAt: nextSnapshot.generatedAt,
      source: "ram",
    };
  }

  const loaded = await loadPublicApartmentsIndexInternal({
    reason: options?.reason ?? "admin_sync_now_cold",
    storage: bucket ?? undefined,
    firestoreLoader: options?.firestoreLoader,
    now: nowFn,
  });

  // Ensure Cloud Storage has the snapshot if it came from a cold load without pending heal
  if (loaded.source === "storage") {
    await uploadPublicIndexToStorage(bucket, loaded.snapshot);
    await deletePendingFromStorage(bucket);
  }
  resetPendingSyncState(syncState);

  return {
    ok: true,
    count: loaded.snapshot.count,
    generatedAt: loaded.snapshot.generatedAt,
    source: loaded.source === "firestore" ? "firestore" : "ram",
  };
}

export function getPublicIndexSyncStateForTests(): {
  snapshotDirty: boolean;
  pendingChangesCount: number;
  scheduledFlushAt: number | null;
  overflowFullRebuild: boolean;
  pendingIds: string[];
  deletedIds: string[];
} {
  const s = getPublicIndexSyncState();
  return {
    snapshotDirty: s.snapshotDirty,
    pendingChangesCount: s.pendingChangesCount,
    scheduledFlushAt: s.scheduledFlushAt,
    overflowFullRebuild: s.overflowFullRebuild,
    pendingIds: Array.from(s.pendingUpsertIds),
    deletedIds: Array.from(s.pendingDeletedIds),
  };
}
