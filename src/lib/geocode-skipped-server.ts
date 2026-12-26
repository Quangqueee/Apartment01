/**
 * Bộ nhớ đệm nội bộ trên server cho công cụ gắn tọa độ bản đồ (Goong):
 * 1. Lưu & đọc `system_meta/geocode_skipped_v1` kèm RAM cache (0 đọc thừa giữa các lô nhỏ).
 * 2. Lưu & đọc quota ngày `system_meta/geocode_quota_{dateKey}` kèm RAM cache 60s.
 * 3. Ghi nhớ cụm tọa độ nghi lỗi (`detectSuspectCoordClusters`) & chỉ mục kế thừa nội bộ
 *    (`buildInternalGeoIndex`) theo khóa `(snapshotFetchedAt, snapshotGeneration, overlayVersion)`,
 *    loại bỏ hoàn toàn việc tính lại 10 lần trong một lô 100 căn.
 */

import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/firebase/admin-init";
import {
  applyOverlayToRecord,
  getOverlayVersion,
  getRuntimeOverlaySnapshot,
  type BaseApartmentRecord,
  type BaseSnapshotData,
} from "./apartment-snapshot";
import { getGeocodeDailyLimit, hasValidApartmentGeo } from "./geoapify-geocoder";
import {
  GEOCODE_SKIPPED_DOC_PATH,
  parseGeocodeSkippedDoc,
  type GeocodeSkippedEntry,
} from "./geocode-queue";
import { buildInternalGeoIndex, type InternalGeoIndex } from "./goong-geocoder";
import {
  detectSuspectCoordClusters,
  type SuspectClusterResult,
} from "./hanoi-geo";

const SKIPPED_CACHE_TTL_MS = 5 * 60 * 1000; // 5 phút
const QUOTA_CACHE_TTL_MS = 60 * 1000; // 60 giây

export interface GeocodeDerivedState {
  snapshotFetchedAt: number;
  snapshotGeneration: number;
  overlayVersion: number;
  suspectClusters: Map<string, SuspectClusterResult>;
  blockedClusterPoints: Array<{ lat: number; lng: number }>;
  clusterDocIds: Set<string>;
  clusterByDocId: Map<string, { count: number; distinctAddressCount: number }>;
  internalGeoIndex: InternalGeoIndex | null;
}

interface SkippedCacheEntry {
  fetchedAt: number;
  entries: Map<string, GeocodeSkippedEntry>;
}

interface QuotaCacheEntry {
  dateKey: string;
  fetchedAt: number;
  usedCredits: number;
}

const globalGeocodeStore = globalThis as typeof globalThis & {
  __hrGeocodeDerivedCache?: GeocodeDerivedState | null;
  __hrGeocodeSkippedCache?: SkippedCacheEntry | null;
  __hrGeocodeQuotaCache?: QuotaCacheEntry | null;
};

export function clearGeocodeServerCachesForTests(): void {
  globalGeocodeStore.__hrGeocodeDerivedCache = null;
  globalGeocodeStore.__hrGeocodeSkippedCache = null;
  globalGeocodeStore.__hrGeocodeQuotaCache = null;
}

function isProtectedManualGeoLocal(rawGeo: unknown): boolean {
  return Boolean(
    rawGeo &&
      typeof rawGeo === "object" &&
      String((rawGeo as Record<string, unknown>).source || "")
        .trim()
        .toLowerCase() === "manual",
  );
}

/**
 * Áp `RuntimeOverlay` lên `BaseSnapshot` mà không mutate object gốc trong snapshot.
 * Loại bỏ các bản ghi đã bị xóa trên overlay.
 */
export function resolveEffectiveBaseRecords(
  baseSnapshot: BaseSnapshotData,
): BaseApartmentRecord[] {
  const overlayMap = getRuntimeOverlaySnapshot();
  if (overlayMap.size === 0) return baseSnapshot.items;
  const resolved: BaseApartmentRecord[] = [];
  for (const record of baseSnapshot.items) {
    const next = applyOverlayToRecord(record, overlayMap.get(record.id));
    if (next) resolved.push(next);
  }
  return resolved;
}

/**
 * Trả về trạng thái dẫn xuất đã ghi nhớ cho `(baseSnapshot, overlayVersion)`:
 * - `suspectClusters` được tính 1 lần duy nhất cho cả GET và mọi lô nhỏ của dry-run.
 * - `internalGeoIndex` chỉ xây lười (lazy) đúng 1 lần khi dry-run cần và tái sử dụng cho mọi lô tiếp theo.
 */
export function getGeocodeDerivedState(
  baseSnapshot: BaseSnapshotData,
  effectiveRecords: ReadonlyArray<BaseApartmentRecord>,
  options?: { needInternalIndex?: boolean },
): GeocodeDerivedState {
  const overlayVersion = getOverlayVersion();
  const cached = globalGeocodeStore.__hrGeocodeDerivedCache;

  let state: GeocodeDerivedState;
  if (
    cached &&
    cached.snapshotFetchedAt === baseSnapshot.fetchedAt &&
    cached.snapshotGeneration === baseSnapshot.generation &&
    cached.overlayVersion === overlayVersion
  ) {
    state = cached;
  } else {
    const coordEntries: Array<{
      id: string;
      lat: number;
      lng: number;
      address: string;
    }> = [];
    for (const record of effectiveRecords) {
      const geo = record.apt.geo;
      if (!geo || !hasValidApartmentGeo(geo) || isProtectedManualGeoLocal(geo)) {
        continue;
      }
      coordEntries.push({
        id: record.id,
        lat: geo.lat,
        lng: geo.lng,
        address: record.address || record.apt.address || "",
      });
    }

    const suspectClusters = detectSuspectCoordClusters(coordEntries, {
      minCount: 5,
      minDistinctAddresses: 3,
      gridDigits: 4,
    });
    const blockedClusterPoints: Array<{ lat: number; lng: number }> = [];
    const clusterDocIds = new Set<string>();
    const clusterByDocId = new Map<
      string,
      { count: number; distinctAddressCount: number }
    >();
    for (const cluster of suspectClusters.values()) {
      blockedClusterPoints.push({ lat: cluster.lat, lng: cluster.lng });
      for (const docId of cluster.docIds) {
        clusterDocIds.add(docId);
        clusterByDocId.set(docId, {
          count: cluster.count,
          distinctAddressCount: cluster.distinctAddressCount,
        });
      }
    }

    state = {
      snapshotFetchedAt: baseSnapshot.fetchedAt,
      snapshotGeneration: baseSnapshot.generation,
      overlayVersion,
      suspectClusters,
      blockedClusterPoints,
      clusterDocIds,
      clusterByDocId,
      internalGeoIndex: null,
    };
    globalGeocodeStore.__hrGeocodeDerivedCache = state;
  }

  if (options?.needInternalIndex && !state.internalGeoIndex) {
    state.internalGeoIndex = buildInternalGeoIndex(
      effectiveRecords.map((record) => ({
        id: record.id,
        publicNumber:
          typeof record.apt.publicNumber === "number"
            ? record.apt.publicNumber
            : null,
        district: record.apt.district || "",
        address: record.address || record.apt.address || "",
        geo: record.apt.geo,
      })),
      state.clusterDocIds,
    );
  }

  return state;
}

/**
 * Đọc bản đồ các căn hộ đang ở trạng thái *Tạm bỏ qua* từ `system_meta/geocode_skipped_v1`
 * (có RAM cache 5 phút → 0 lượt đọc Firestore thêm giữa các lô nhỏ trong 1 đợt 100 căn).
 */
export async function loadGeocodeSkippedMap(options?: {
  forceRefresh?: boolean;
  now?: () => number;
}): Promise<Map<string, GeocodeSkippedEntry>> {
  const nowFn = options?.now ?? (() => Date.now());
  const now = nowFn();
  const cached = globalGeocodeStore.__hrGeocodeSkippedCache;
  if (
    !options?.forceRefresh &&
    cached &&
    now - cached.fetchedAt < SKIPPED_CACHE_TTL_MS
  ) {
    return new Map(cached.entries);
  }

  const ref = adminDb.doc(GEOCODE_SKIPPED_DOC_PATH);
  const snap = await ref.get();
  const entries = snap.exists
    ? parseGeocodeSkippedDoc(snap.data() as Record<string, unknown>)
    : new Map<string, GeocodeSkippedEntry>();

  globalGeocodeStore.__hrGeocodeSkippedCache = {
    fetchedAt: now,
    entries: new Map(entries),
  };

  return entries;
}

/**
 * Ghi gộp thay đổi trạng thái *Tạm bỏ qua* vào duy nhất 1 document nội bộ
 * `system_meta/geocode_skipped_v1` (tuyệt đối không chạm vào collection `apartments`).
 * Đồng bộ tức thì RAM cache để các lô sau thấy ngay lập tức.
 */
export async function mutateGeocodeSkippedEntries(params: {
  upserts?: Map<string, GeocodeSkippedEntry>;
  deleteIds?: ReadonlyArray<string>;
  now?: () => number;
}): Promise<boolean> {
  const upserts = params.upserts ?? new Map<string, GeocodeSkippedEntry>();
  const deleteIds = Array.from(
    new Set((params.deleteIds ?? []).map((id) => id.trim()).filter(Boolean)),
  ).filter((id) => !upserts.has(id));

  if (upserts.size === 0 && deleteIds.length === 0) {
    return false;
  }

  const nowFn = params.now ?? (() => Date.now());
  const ref = adminDb.doc(GEOCODE_SKIPPED_DOC_PATH);

  // Cập nhật nguyên tử từng khóa dưới `entries` bằng FieldPath / set merge
  const entriesPatch: Record<string, unknown> = {};
  for (const [id, entry] of upserts.entries()) {
    entriesPatch[id] = entry;
  }
  for (const id of deleteIds) {
    entriesPatch[id] = FieldValue.delete();
  }

  await ref.set(
    {
      schemaVersion: 1,
      entries: entriesPatch,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );

  // Đồng bộ RAM cache ngay tại chỗ
  const cached = globalGeocodeStore.__hrGeocodeSkippedCache;
  if (cached) {
    for (const [id, entry] of upserts.entries()) {
      cached.entries.set(id, entry);
    }
    for (const id of deleteIds) {
      cached.entries.delete(id);
    }
    cached.fetchedAt = nowFn();
  }

  return true;
}

/**
 * Xóa nhanh 1 hoặc nhiều căn khỏi danh sách *Tạm bỏ qua* (dùng sau khi ghim tay hoặc xác nhận tọa độ).
 * An toàn best-effort: không làm lỗi luồng ghi tọa độ chính.
 */
export async function clearGeocodeSkippedIdsBestEffort(
  ids: ReadonlyArray<string>,
): Promise<void> {
  const cleanIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean)),
  );
  if (cleanIds.length === 0) return;

  // Nếu RAM cache đã có và không chứa bất kỳ ID nào trong danh sách -> bỏ qua luôn 1 lượt ghi Firestore!
  const cached = globalGeocodeStore.__hrGeocodeSkippedCache;
  const relevantIds = cached
    ? cleanIds.filter((id) => cached.entries.has(id))
    : cleanIds;
  if (relevantIds.length === 0) return;

  try {
    await mutateGeocodeSkippedEntries({ deleteIds: relevantIds });
  } catch (error) {
    console.warn(
      "[geocode-skipped] failed to clear skipped IDs:",
      error instanceof Error ? error.message : error,
    );
  }
}

/**
 * Đọc quota ngày có RAM cache ngắn (60s) để tránh đọc lặp lại 10 lần trong 1 đợt chạy 100 căn.
 */
export async function getGeocodeQuotaStateCached(
  dateKey: string,
  options?: { forceRefresh?: boolean; now?: () => number },
) {
  const nowFn = options?.now ?? (() => Date.now());
  const now = nowFn();
  const ref = adminDb.doc(`system_meta/geocode_quota_${dateKey}`);
  const dailyLimit = getGeocodeDailyLimit();

  const cached = globalGeocodeStore.__hrGeocodeQuotaCache;
  if (
    !options?.forceRefresh &&
    cached &&
    cached.dateKey === dateKey &&
    now - cached.fetchedAt < QUOTA_CACHE_TTL_MS
  ) {
    const remainingCredits = Math.max(0, dailyLimit - cached.usedCredits);
    return {
      ref,
      usedCredits: cached.usedCredits,
      dailyLimit,
      remainingCredits,
    };
  }

  const snap = await ref.get();
  const data = snap.exists ? snap.data() || {} : {};
  const usedCredits =
    typeof data.usedCredits === "number" && Number.isFinite(data.usedCredits)
      ? Math.max(0, Math.floor(data.usedCredits))
      : 0;

  globalGeocodeStore.__hrGeocodeQuotaCache = {
    dateKey,
    fetchedAt: now,
    usedCredits,
  };

  const remainingCredits = Math.max(0, dailyLimit - usedCredits);
  return { ref, usedCredits, dailyLimit, remainingCredits };
}

export function bumpGeocodeQuotaCache(
  dateKey: string,
  deltaCredits: number,
  nextTotalUsedCredits?: number,
  nowMs = Date.now(),
): void {
  const cached = globalGeocodeStore.__hrGeocodeQuotaCache;
  if (cached && cached.dateKey === dateKey) {
    cached.usedCredits =
      typeof nextTotalUsedCredits === "number"
        ? Math.max(0, Math.floor(nextTotalUsedCredits))
        : Math.max(0, cached.usedCredits + Math.max(0, Math.floor(deltaCredits)));
    cached.fetchedAt = nowMs;
  } else if (typeof nextTotalUsedCredits === "number") {
    globalGeocodeStore.__hrGeocodeQuotaCache = {
      dateKey,
      fetchedAt: nowMs,
      usedCredits: Math.max(0, Math.floor(nextTotalUsedCredits)),
    };
  }
}
