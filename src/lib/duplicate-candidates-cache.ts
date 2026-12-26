import { unstable_cache } from "next/cache";
import { adminDb } from "@/firebase/admin-init";
import { hydrateApartmentsWithPrivateServer } from "@/lib/apartment-pii-server";
import {
  getWarmBaseSnapshotRecordsWithOverlay,
  type BaseApartmentRecord,
} from "@/lib/apartment-snapshot";
import type { ExistingApartmentLite } from "@/lib/apartment-duplicate";

export const DUPLICATE_CANDIDATES_CACHE_TAG = "duplicate-district-candidates";
const DISTRICT_CACHE_TTL_MS = 15 * 60 * 1000; // 15 phút (tách khỏi APARTMENTS_CACHE_TAG để tránh đọc lại 200-800 doc sau mỗi lần đăng 1 căn)
const DISTRICT_CACHE_REVALIDATE_SEC = 900;

export const DUPLICATE_LITE_FIELDS = [
  "title",
  "address",
  "district",
  "sourceCode",
  "publicNumber",
  "price",
  "area",
  "roomType",
  "category",
  "status",
  "submissionStatus",
  "landlordPhoneNumber",
  "imageUrls",
] as const;

export function toDuplicateLiteCandidate(
  id: string,
  data: Record<string, unknown>,
): ExistingApartmentLite {
  const firstImage =
    Array.isArray(data.imageUrls) && typeof data.imageUrls[0] === "string"
      ? data.imageUrls[0]
      : undefined;

  return {
    id,
    title: typeof data.title === "string" ? data.title : undefined,
    address: typeof data.address === "string" ? data.address : undefined,
    district: typeof data.district === "string" ? data.district : undefined,
    sourceCode: typeof data.sourceCode === "string" ? data.sourceCode : undefined,
    publicNumber:
      typeof data.publicNumber === "number" ? data.publicNumber : undefined,
    price: typeof data.price === "number" ? data.price : Number(data.price) || 0,
    area: typeof data.area === "number" ? data.area : Number(data.area) || 0,
    roomType: typeof data.roomType === "string" ? data.roomType : undefined,
    category: typeof data.category === "string" ? data.category : undefined,
    status: typeof data.status === "string" ? data.status : undefined,
    submissionStatus:
      typeof data.submissionStatus === "string"
        ? data.submissionStatus
        : undefined,
    landlordPhoneNumber:
      typeof data.landlordPhoneNumber === "string"
        ? data.landlordPhoneNumber.trim()
        : undefined,
    imageUrls: firstImage ? [firstImage] : [],
  };
}

type DistrictEntry = {
  fetchedAt: number;
  items: ExistingApartmentLite[];
};

const globalStore = globalThis as typeof globalThis & {
  __hrDupDistrictCacheV3?: Map<string, DistrictEntry>;
};

function getMemoryMap(): Map<string, DistrictEntry> {
  if (!globalStore.__hrDupDistrictCacheV3) {
    globalStore.__hrDupDistrictCacheV3 = new Map();
  }
  return globalStore.__hrDupDistrictCacheV3;
}

const getNextCachedDistrictCandidates = unstable_cache(
  async (district: string): Promise<ExistingApartmentLite[]> => {
    const snap = await adminDb
      .collection("apartments")
      .where("district", "==", district)
      .select(...DUPLICATE_LITE_FIELDS)
      .limit(800)
      .get();

    const hydrated = await hydrateApartmentsWithPrivateServer(snap.docs);
    return hydrated.map((apt) =>
      toDuplicateLiteCandidate(apt.id, apt as unknown as Record<string, unknown>),
    );
  },
  ["duplicate-district-candidates-v3"],
  {
    revalidate: DISTRICT_CACHE_REVALIDATE_SEC,
    tags: [DUPLICATE_CANDIDATES_CACHE_TAG],
  },
);

export function baseRecordToDuplicateLiteCandidate(
  record: BaseApartmentRecord,
): ExistingApartmentLite {
  const apt = record.apt;
  const firstImage =
    Array.isArray(apt.imageUrls) && typeof apt.imageUrls[0] === "string"
      ? apt.imageUrls[0]
      : undefined;

  return {
    id: record.id,
    title: record.rawTitle || apt.title || undefined,
    address: record.address || apt.address || undefined,
    district: apt.district || undefined,
    sourceCode: record.sourceCode || apt.sourceCode || undefined,
    publicNumber:
      typeof apt.publicNumber === "number" ? apt.publicNumber : undefined,
    price: typeof apt.price === "number" ? apt.price : Number(apt.price) || 0,
    area: typeof apt.area === "number" ? apt.area : Number(apt.area) || 0,
    roomType: apt.roomType || undefined,
    category: apt.category || undefined,
    status: apt.status || undefined,
    submissionStatus: apt.submissionStatus || undefined,
    landlordPhoneNumber: record.landlordPhoneNumber
      ? record.landlordPhoneNumber.trim()
      : apt.landlordPhoneNumber?.trim() || undefined,
    imageUrls: firstImage ? [firstImage] : [],
  };
}

/**
 * Lấy danh sách ứng viên check trùng theo quận:
 * Ưu tiên số 1: Tái sử dụng BaseSnapshot + RuntimeOverlay đang warm sẵn trong RAM server (0 Firestore reads).
 * Ưu tiên số 2: RAM Map 15 phút -> Next Data Cache 15 phút khi BaseSnapshot chưa nạp.
 */
export async function getDuplicateDistrictCandidates(
  district: string,
): Promise<ExistingApartmentLite[]> {
  const key = district.trim();
  if (!key) return [];

  const warmRecords = getWarmBaseSnapshotRecordsWithOverlay();
  if (warmRecords !== null) {
    return warmRecords
      .filter((record) => (record.apt.district || "").trim() === key)
      .map(baseRecordToDuplicateLiteCandidate);
  }

  const map = getMemoryMap();
  const now = Date.now();
  const cached = map.get(key);
  if (cached && now - cached.fetchedAt < DISTRICT_CACHE_TTL_MS) {
    return cached.items;
  }
  const items = await getNextCachedDistrictCandidates(key);
  map.set(key, { fetchedAt: now, items });
  return items;
}

/** Thêm/cập nhật 1 căn mới tạo vào RAM cache quận tương ứng (0 Firestore reads). */
export function upsertDuplicateCandidateInCache(
  candidate: ExistingApartmentLite,
) {
  const key = (candidate.district || "").trim();
  if (!key || !candidate.id) return;
  const map = getMemoryMap();
  const entry = map.get(key);
  if (!entry) return;
  const idx = entry.items.findIndex((item) => item.id === candidate.id);
  if (idx >= 0) {
    const next = [...entry.items];
    next[idx] = candidate;
    entry.items = next;
  } else {
    entry.items = [candidate, ...entry.items];
  }
}

/** Gỡ 1 căn đã xóa khỏi RAM cache check trùng (0 Firestore reads). */
export function removeDuplicateCandidateFromCache(apartmentId: string) {
  if (!apartmentId) return;
  const map = getMemoryMap();
  for (const entry of map.values()) {
    if (entry.items.some((item) => item.id === apartmentId)) {
      entry.items = entry.items.filter((item) => item.id !== apartmentId);
    }
  }
}
