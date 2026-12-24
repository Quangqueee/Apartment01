import { adminDb } from "@/firebase/admin-init";
import { resolveMapPinStatus } from "./apartment-availability";
import { toApartment } from "./apartment-mapper";
import { fetchApartmentPrivateMapsServer } from "./apartment-pii-server";
import type { Apartment, MapApartmentPin } from "./types";

export const BASE_SNAPSHOT_TTL_MS = 30 * 60 * 1000; // 30 phút
export const OVERLAY_TTL_MS = 60 * 60 * 1000; // 60 phút
export const OVERLAY_MAX_ENTRIES = 1000;

export interface BaseApartmentPrivatePatch {
  address?: string;
  rawTitle?: string;
  sourceCode?: string;
  commission?: number | string;
  landlordPhoneNumber?: string;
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
}

export type BaseSnapshotLoader = () => Promise<{
  docsRead: number;
  privateDocsRead: number;
  items: BaseApartmentRecord[];
}>;

// SINGLE-INSTANCE ONLY (maxInstances: 1)
const globalSnapshotStore = globalThis as typeof globalThis & {
  __hrBaseSnapshot?: BaseSnapshotData | null;
  __hrBaseSnapshotInflight?: Promise<BaseSnapshotData> | null;
  __hrBaseSnapshotGen?: number;
  __hrRuntimeOverlay?: Map<string, RuntimeOverlayEntry>;
  __hrOverlayVersion?: number;
};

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
    actualLandlordPhone: _alp,
    ownerPhone: _op,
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
    const apt = toApartment(docSnap as unknown as Record<string, unknown>);
    const contact = contactMap.get(docSnap.id);
    const staff = staffMap.get(docSnap.id);
    if (contact) matchedPrivateCount += 1;
    if (staff) matchedPrivateCount += 1;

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

    items.push({
      id: docSnap.id,
      apt,
      rawTitle,
      address,
      sourceCode,
      commission,
      landlordPhoneNumber,
      rawData,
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

export function clearBaseSnapshotForTests(): void {
  globalSnapshotStore.__hrBaseSnapshot = null;
  globalSnapshotStore.__hrBaseSnapshotInflight = null;
  globalSnapshotStore.__hrBaseSnapshotGen = 0;
  globalSnapshotStore.__hrRuntimeOverlay = new Map();
  globalSnapshotStore.__hrOverlayVersion = 0;
}
