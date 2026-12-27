import { adminDb } from "@/firebase/admin-init";
import { toApartment } from "@/lib/apartment-doc-mapper";
import { extractApartmentGeo } from "@/lib/apartment-pii";
import { getWarmBaseSnapshotRecordsWithOverlay } from "@/lib/apartment-snapshot";
import { getSafeInventorySheetUrl } from "@/lib/inventory-sheet";
import type { DraftInboxItem } from "@/lib/draft-inbox";
import type { LiveApartmentComparisonSnapshot } from "@/lib/push-suggestion-diff";

const PUSH_LIVE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 phút, cập nhật in-place khi duyệt Gợi ý Push
const GET_ALL_CHUNK = 100;

interface CachedLiveEntry {
  fetchedAt: number;
  snapshot: LiveApartmentComparisonSnapshot;
}

const globalPushStore = globalThis as typeof globalThis & {
  __hrPushLiveComparisonCache?: Map<string, CachedLiveEntry>;
};

function getLiveCacheMap(): Map<string, CachedLiveEntry> {
  if (!globalPushStore.__hrPushLiveComparisonCache) {
    globalPushStore.__hrPushLiveComparisonCache = new Map();
  }
  return globalPushStore.__hrPushLiveComparisonCache;
}

function hasLegacyRootSeoFields(rawData: Record<string, unknown>): boolean {
  return Boolean(
    (typeof rawData.listingSummary === "string" &&
      rawData.listingSummary.trim()) ||
      (typeof rawData.seoTitle === "string" && rawData.seoTitle.trim()) ||
      (typeof rawData.seoDescription === "string" &&
        rawData.seoDescription.trim()) ||
      (Array.isArray(rawData.highlights) && rawData.highlights.length > 0),
  );
}

/**
 * Nạp dữ liệu đối chiếu cho các căn live xuất hiện trong `Gợi ý Push`:
 * - Ưu tiên 1: Cache đối chiếu 5 phút trong RAM (`__hrPushLiveComparisonCache`, 0 Firestore reads).
 * - Ưu tiên 2: Tái sử dụng `BaseSnapshot + RuntimeOverlay` nếu đã warm trong RAM và chỉ đọc bổ sung
 *   `private/staff.details` cho các ID chưa có trong cache đối chiếu.
 * - Fallback: `adminDb.getAll` theo đúng danh sách ID (~96 căn), tuyệt đối không quét toàn kho.
 */
export async function loadPushLiveComparisonMap(
  draftItems: DraftInboxItem[],
  options?: { forceFresh?: boolean },
): Promise<Map<string, LiveApartmentComparisonSnapshot>> {
  const neededIds = new Set<string>();
  for (const item of draftItems) {
    if (item.entryType !== "push_suggestion" || item.reviewStatus !== "pending") {
      continue;
    }
    for (const warn of item.duplicateWarnings || []) {
      if (warn.id && !warn.id.startsWith("tp_")) {
        neededIds.add(warn.id.trim());
      }
    }
  }

  const out = new Map<string, LiveApartmentComparisonSnapshot>();
  if (neededIds.size === 0) return out;

  const now = Date.now();
  const cacheMap = getLiveCacheMap();
  if (options?.forceFresh) {
    for (const id of neededIds) cacheMap.delete(id);
  }

  const missingIds: string[] = [];
  for (const id of neededIds) {
    const cached = cacheMap.get(id);
    if (cached && now - cached.fetchedAt < PUSH_LIVE_CACHE_TTL_MS) {
      out.set(id, cached.snapshot);
    } else {
      missingIds.push(id);
    }
  }

  if (missingIds.length === 0) return out;

  if (!adminDb || typeof adminDb.doc !== "function" || typeof adminDb.getAll !== "function") {
    return out;
  }

  const warmBaseRecords = getWarmBaseSnapshotRecordsWithOverlay(now);
  const warmById = warmBaseRecords
    ? new Map(warmBaseRecords.map((r) => [r.id, r]))
    : null;

  if (warmById) {
    const warmHits: string[] = [];
    const coldIds: string[] = [];
    for (const id of missingIds) {
      if (warmById.has(id)) warmHits.push(id);
      else coldIds.push(id);
    }

    // Với các căn đã có trong BaseSnapshot RAM, chỉ đọc 1 doc nhẹ `private/staff` để lấy `details` thô
    for (let i = 0; i < warmHits.length; i += GET_ALL_CHUNK) {
      const chunk = warmHits.slice(i, i + GET_ALL_CHUNK);
      const staffRefs = chunk.map((id) =>
        adminDb.doc(`apartments/${id}/private/staff`),
      );
      const staffSnaps = await adminDb.getAll(...staffRefs);
      chunk.forEach((id, idx) => {
        const rec = warmById.get(id)!;
        const staffData = staffSnaps[idx]?.exists
          ? ((staffSnaps[idx].data() || {}) as Record<string, unknown>)
          : {};
        const rawDetails =
          typeof staffData.details === "string" && staffData.details.trim()
            ? staffData.details
            : rec.apt.details || "";
        const snap: LiveApartmentComparisonSnapshot = {
          id,
          exists: true,
          publicNumber: rec.apt.publicNumber ?? null,
          title: rec.apt.title,
          rawTitle: rec.rawTitle || rec.apt.title,
          district: rec.apt.district,
          address: rec.address,
          sourceCode: rec.sourceCode,
          landlordPhoneNumber: rec.landlordPhoneNumber,
          inventorySheetUrl: rec.apt.landlordId
            ? ""
            : (getSafeInventorySheetUrl(rec.inventorySheetUrl) ?? ""),
          ...(rec.apt.landlordId ? { landlordId: rec.apt.landlordId } : {}),
          commission: rec.commission,
          category: rec.apt.category,
          roomType: rec.apt.roomType,
          area: rec.apt.area,
          price: rec.apt.price,
          status: rec.apt.status,
          isFeatured: Boolean(rec.apt.isFeatured),
          tags: rec.apt.tags,
          details: rawDetails,
          electricityFee: rec.apt.electricityFee,
          waterFee: rec.apt.waterFee,
          internetFee: rec.apt.internetFee,
          serviceFees: rec.apt.serviceFees,
          pricingSource: rec.apt.pricingSource,
          needsReview: rec.apt.needsReview,
          pricingBreakdown: rec.apt.pricingBreakdown ?? null,
          deposit: rec.apt.deposit,
          minimumLease: rec.apt.minimumLease,
          aiContent: rec.apt.aiContent ?? null,
          hasLegacyRootSeo: Boolean(rec.apt.listingSummary),
          hasManualGeo: rec.apt.geo?.source === "manual",
        };
        cacheMap.set(id, { fetchedAt: now, snapshot: snap });
        out.set(id, snap);
      });
    }

    if (coldIds.length === 0) return out;
    missingIds.length = 0;
    missingIds.push(...coldIds);
  }

  // Đọc theo lô nhỏ đúng các ID còn thiếu khi BaseSnapshot lạnh hoặc căn không nằm trong BaseSnapshot
  for (let i = 0; i < missingIds.length; i += GET_ALL_CHUNK) {
    const chunk = missingIds.slice(i, i + GET_ALL_CHUNK);
    const refs = chunk.flatMap((id) => [
      adminDb.doc(`apartments/${id}`),
      adminDb.doc(`apartments/${id}/private/contact`),
      adminDb.doc(`apartments/${id}/private/staff`),
    ]);
    const snaps = await adminDb.getAll(...refs);
    chunk.forEach((id, idx) => {
      const aptSnap = snaps[idx * 3];
      const contactSnap = snaps[idx * 3 + 1];
      const staffSnap = snaps[idx * 3 + 2];

      if (!aptSnap || !aptSnap.exists) {
        const missingSnap: LiveApartmentComparisonSnapshot = {
          id,
          exists: false,
        };
        cacheMap.set(id, { fetchedAt: now, snapshot: missingSnap });
        out.set(id, missingSnap);
        return;
      }

      const rawData = (aptSnap.data() || {}) as Record<string, unknown>;
      const apt = toApartment(aptSnap as unknown as Record<string, unknown>);
      const contact = contactSnap?.exists
        ? ((contactSnap.data() || {}) as Record<string, unknown>)
        : {};
      const staff = staffSnap?.exists
        ? ((staffSnap.data() || {}) as Record<string, unknown>)
        : {};

      const effectiveGeo =
        extractApartmentGeo(contact.geo) ?? extractApartmentGeo(apt.geo);
      const snap: LiveApartmentComparisonSnapshot = {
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
        hasLegacyRootSeo: hasLegacyRootSeoFields(rawData),
        hasManualGeo: effectiveGeo?.source === "manual",
      };
      cacheMap.set(id, { fetchedAt: now, snapshot: snap });
      out.set(id, snap);
    });
  }

  return out;
}

export function patchPushLiveComparisonCache(
  id: string,
  patch: Partial<LiveApartmentComparisonSnapshot>,
): void {
  const cacheMap = getLiveCacheMap();
  const prev = cacheMap.get(id);
  if (!prev) return;
  cacheMap.set(id, {
    fetchedAt: Date.now(),
    snapshot: { ...prev.snapshot, ...patch },
  });
}

export function clearPushLiveComparisonCacheForTests(): void {
  globalPushStore.__hrPushLiveComparisonCache = new Map();
}
