"use client";

import {
  collection,
  collectionGroup,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  startAfter,
  where,
  type QueryConstraint,
} from "firebase/firestore";
import { db } from "@/firebase";
import { APARTMENT_CATEGORIES } from "@/lib/constants";
import {
  getApartmentAvailabilityStatus,
  type ApartmentAvailabilityState,
} from "@/lib/apartment-availability";
import {
  getPrivateParentApartmentId,
  mergeApartmentPrivateDocs,
} from "@/lib/apartment-pii";
import { isMissingLeaseTerms } from "@/lib/lease-terms-extractor";
import {
  planApartmentTextSearch,
  scoreApartmentSearchMatch,
} from "@/lib/utils";
import type { Apartment, ApartmentCategory } from "@/lib/types";

const COLLECTION = "apartments";
export const ADMIN_APARTMENTS_PAGE_SIZE = 12;

export type AdminCategoryFilter =
  | "all"
  | ApartmentCategory
  | "missing_code"
  | "unlabeled"
  | "missing_lease_terms";

export type AdminAvailabilityFilter = "all" | ApartmentAvailabilityState;

export type AdminSortOption =
  | "newest"
  | "price-asc"
  | "price-desc"
  | "source-asc"
  | "available-first";

export type CategoryCountMap = Record<ApartmentCategory, number>;

const EMPTY_CATEGORY_COUNTS: CategoryCountMap = {
  serviced_apartment: 0,
  condo: 0,
  whole_house: 0,
  office: 0,
};

const VALID_CATEGORY_SET = new Set<string>(
  APARTMENT_CATEGORIES.map((item) => item.value),
);

// Cache tạm toàn bộ kho trên RAM của phiên admin (15 phút) cho tìm kiếm & lọc nâng cao:
// đảm bảo không bỏ sót căn cũ (thiếu searchKeywords hoặc ghi địa chỉ phân cấp 12/34/5 Đào Tấn)
// và tránh đọc lại hàng nghìn doc Firestore mỗi lần đổi trạng thái / gõ từ khóa khác nhau.
const ADMIN_BROAD_CACHE_TTL_MS = 15 * 60 * 1000;
const ADMIN_BROAD_CACHE_LIMIT = 6000;
let adminBroadCache: { fetchedAt: number; items: Apartment[] } | null = null;

export function invalidateAdminApartmentsCache() {
  adminBroadCache = null;
}

/** Đọc nhanh 1 căn hộ từ RAM cache phiên admin (0 Firestore reads nếu đã tải kho trong 15 phút). */
export function findAdminBroadCacheItem(apartmentId: string): Apartment | null {
  if (!adminBroadCache) return null;
  if (Date.now() - adminBroadCache.fetchedAt >= ADMIN_BROAD_CACHE_TTL_MS) {
    return null;
  }
  return adminBroadCache.items.find((item) => item.id === apartmentId) ?? null;
}

/** Cập nhật in-place 1 căn hộ trong RAM cache thay vì xóa toàn bộ cache (tiết kiệm >1.300 reads/lần). */
export function patchAdminBroadCacheItem(
  apartmentId: string,
  patch: Partial<Apartment>,
) {
  if (!adminBroadCache) return;
  adminBroadCache = {
    fetchedAt: adminBroadCache.fetchedAt,
    items: adminBroadCache.items.map((item) =>
      item.id === apartmentId ? { ...item, ...patch } : item,
    ),
  };
}

/** Gỡ 1 căn hộ đã xóa khỏi RAM cache mà không cần đọc lại toàn bộ Firestore. */
export function removeAdminBroadCacheItem(apartmentId: string) {
  if (!adminBroadCache) return;
  adminBroadCache = {
    fetchedAt: adminBroadCache.fetchedAt,
    items: adminBroadCache.items.filter((item) => item.id !== apartmentId),
  };
}

async function getCachedAdminBroadList(): Promise<Apartment[]> {
  const now = Date.now();
  if (
    adminBroadCache &&
    now - adminBroadCache.fetchedAt < ADMIN_BROAD_CACHE_TTL_MS
  ) {
    return adminBroadCache.items;
  }
  const [snap, privateSnap] = await Promise.all([
    getDocs(
      query(
        apartmentsCol(),
        orderBy("createdAt", "desc"),
        limit(ADMIN_BROAD_CACHE_LIMIT),
      ),
    ),
    getDocs(collectionGroup(db, "private")).catch((err) => {
      console.warn("getCachedAdminBroadList private collectionGroup:", err);
      return null;
    }),
  ]);

  const rootIdSet = new Set(snap.docs.map((d) => d.id));
  const contactByAptId = new Map<string, Record<string, unknown>>();
  const staffByAptId = new Map<string, Record<string, unknown>>();

  for (const pDoc of privateSnap?.docs ?? []) {
    const parentId = getPrivateParentApartmentId(pDoc, COLLECTION);
    if (!parentId || !rootIdSet.has(parentId)) continue;
    if (pDoc.id === "contact") {
      contactByAptId.set(parentId, pDoc.data() as Record<string, unknown>);
    } else if (pDoc.id === "staff") {
      staffByAptId.set(parentId, pDoc.data() as Record<string, unknown>);
    }
  }

  const items = snap.docs.map((d) =>
    mergeApartmentPrivateDocs(
      mapApartment(d),
      contactByAptId.get(d.id),
      staffByAptId.get(d.id),
    ),
  );
  adminBroadCache = { fetchedAt: now, items };
  return items;
}

function mapApartment(docSnap: { id: string; data: () => unknown }): Apartment {
  return { id: docSnap.id, ...(docSnap.data() as object) } as Apartment;
}

async function hydrateAdminApartment(
  apt: Apartment,
  preloaded?: {
    contact?: Record<string, unknown> | null;
    staff?: Record<string, unknown> | null;
  },
): Promise<Apartment> {
  const [contactSnap, staffSnap] = await Promise.all([
    preloaded?.contact !== undefined
      ? Promise.resolve(null)
      : getDoc(doc(db, COLLECTION, apt.id, "private", "contact")).catch(
          () => null,
        ),
    preloaded?.staff !== undefined
      ? Promise.resolve(null)
      : getDoc(doc(db, COLLECTION, apt.id, "private", "staff")).catch(
          () => null,
        ),
  ]);

  const contactData =
    preloaded?.contact !== undefined
      ? preloaded.contact
      : contactSnap?.exists()
        ? (contactSnap.data() as Record<string, unknown>)
        : null;
  const staffData =
    preloaded?.staff !== undefined
      ? preloaded.staff
      : staffSnap?.exists()
        ? (staffSnap.data() as Record<string, unknown>)
        : null;

  return mergeApartmentPrivateDocs(apt, contactData, staffData);
}

async function hydrateAdminApartmentsByGetDoc(
  apartments: Apartment[],
): Promise<Apartment[]> {
  if (apartments.length === 0) return [];
  const out: Apartment[] = [];
  const CHUNK_SIZE = 20;
  for (let i = 0; i < apartments.length; i += CHUNK_SIZE) {
    const chunk = apartments.slice(i, i + CHUNK_SIZE);
    const results = await Promise.all(
      chunk.map((apt) => hydrateAdminApartment(apt)),
    );
    out.push(...results);
  }
  return out;
}

function apartmentsCol() {
  return collection(db, COLLECTION);
}

function hasValidPublicNumber(apt: Apartment): boolean {
  return (
    typeof apt.publicNumber === "number" &&
    Number.isSafeInteger(apt.publicNumber) &&
    apt.publicNumber > 0
  );
}

function hasExplicitCategory(apt: Apartment): boolean {
  return Boolean(apt.category && VALID_CATEGORY_SET.has(apt.category));
}

function matchesAdminCategoryFilter(
  apt: Apartment,
  filter: AdminCategoryFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "missing_code") return !hasValidPublicNumber(apt);
  if (filter === "unlabeled") return !hasExplicitCategory(apt);
  if (filter === "missing_lease_terms") return isMissingLeaseTerms(apt);
  return apt.category === filter;
}

function matchesAdminExtraFilters(
  apt: Apartment,
  options: {
    districtFilter: string;
    availabilityFilter: AdminAvailabilityFilter;
    roomTypeFilter: string;
  },
): boolean {
  if (
    options.districtFilter !== "all" &&
    apt.district !== options.districtFilter
  ) {
    return false;
  }
  if (
    options.availabilityFilter !== "all" &&
    getApartmentAvailabilityStatus(apt).state !== options.availabilityFilter
  ) {
    return false;
  }
  if (
    options.roomTypeFilter !== "all" &&
    apt.roomType !== options.roomTypeFilter
  ) {
    return false;
  }
  return true;
}

function availabilitySortRank(apt: Apartment): number {
  const state = getApartmentAvailabilityStatus(apt).state;
  if (state === "available") return 0;
  if (state === "unconfirmed") return 1;
  return 2;
}

function recencySeconds(apt: Apartment): number {
  return Math.max(apt.updatedAt?.seconds ?? 0, apt.createdAt?.seconds ?? 0);
}

function sortAdminApartments(
  items: Apartment[],
  sortBy: AdminSortOption,
  relevanceById?: Map<string, number>,
): Apartment[] {
  const copy = [...items];
  copy.sort((a, b) => {
    if (sortBy === "price-asc") {
      return (a.price || 0) - (b.price || 0);
    }
    if (sortBy === "price-desc") {
      return (b.price || 0) - (a.price || 0);
    }
    if (sortBy === "source-asc") {
      return (a.sourceCode || "").localeCompare(b.sourceCode || "", "vi", {
        numeric: true,
        sensitivity: "base",
      });
    }
    if (sortBy === "available-first") {
      const rankDiff = availabilitySortRank(a) - availabilitySortRank(b);
      if (rankDiff !== 0) return rankDiff;
    }
    if (relevanceById) {
      const scoreDiff =
        (relevanceById.get(b.id) ?? 0) - (relevanceById.get(a.id) ?? 0);
      if (scoreDiff !== 0) return scoreDiff;
    }
    return recencySeconds(b) - recencySeconds(a);
  });
  return copy;
}

async function allRootWherePublicNumber(value: number): Promise<Apartment[]> {
  const snap = await getDocs(
    query(apartmentsCol(), where("publicNumber", "==", value), limit(200)),
  );
  return hydrateAdminApartmentsByGetDoc(snap.docs.map(mapApartment));
}

async function allPrivateWhereEqual(
  field: "sourceCode" | "landlordPhoneNumber",
  value: string,
): Promise<Apartment[]> {
  const snap = await getDocs(
    query(collectionGroup(db, "private"), where(field, "==", value), limit(200)),
  ).catch((err) => {
    console.warn(`allPrivateWhereEqual(${field}):`, err);
    return null;
  });
  if (!snap || snap.empty) return [];

  const preloadedByParent = new Map<
    string,
    { contact?: Record<string, unknown>; staff?: Record<string, unknown> }
  >();
  for (const pDoc of snap.docs) {
    const parentId = getPrivateParentApartmentId(pDoc, COLLECTION);
    if (!parentId) continue;
    const entry = preloadedByParent.get(parentId) ?? {};
    if (pDoc.id === "contact") {
      entry.contact = pDoc.data() as Record<string, unknown>;
    } else if (pDoc.id === "staff") {
      entry.staff = pDoc.data() as Record<string, unknown>;
    }
    preloadedByParent.set(parentId, entry);
  }

  const parentIds = [...preloadedByParent.keys()];
  const hydrated: Apartment[] = [];
  const CHUNK_SIZE = 20;
  for (let i = 0; i < parentIds.length; i += CHUNK_SIZE) {
    const chunk = parentIds.slice(i, i + CHUNK_SIZE);
    const results = await Promise.all(
      chunk.map(async (parentId) => {
        const parentSnap = await getDoc(doc(db, COLLECTION, parentId)).catch(
          () => null,
        );
        if (!parentSnap || !parentSnap.exists()) return null;
        return hydrateAdminApartment(
          mapApartment(parentSnap),
          preloadedByParent.get(parentId),
        );
      }),
    );
    for (const apt of results) {
      if (apt) hydrated.push(apt);
    }
  }
  return hydrated;
}

async function findExactAdminApartments(raw: string): Promise<Apartment[]> {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const lookups: Array<Promise<Apartment[]>> = [
    allPrivateWhereEqual("sourceCode", trimmed),
  ];

  const upper = trimmed.toUpperCase();
  if (upper !== trimmed) {
    lookups.push(allPrivateWhereEqual("sourceCode", upper));
  }

  if (/^[A-Za-z0-9_-]{16,}$/.test(trimmed)) {
    lookups.push(
      getDoc(doc(db, COLLECTION, trimmed)).then(async (snap) =>
        snap.exists() ? [await hydrateAdminApartment(mapApartment(snap))] : [],
      ),
    );
  }

  const hrMatch = /^(?:HR[- ]?|#)0*(\d{1,12})$/i.exec(trimmed);
  if (hrMatch) {
    lookups.push(allRootWherePublicNumber(Number(hrMatch[1])));
  } else if (/^\d{1,6}$/.test(trimmed)) {
    lookups.push(allRootWherePublicNumber(Number(trimmed)));
  }

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length >= 8) {
    lookups.push(allPrivateWhereEqual("landlordPhoneNumber", trimmed));
    if (digits !== trimmed) {
      lookups.push(allPrivateWhereEqual("landlordPhoneNumber", digits));
    }
  }

  const groups = await Promise.all(lookups);
  const byId = new Map<string, Apartment>();
  for (const list of groups) {
    for (const apt of list) {
      if (!byId.has(apt.id)) byId.set(apt.id, apt);
    }
  }
  return [...byId.values()];
}

export async function getAdminApartmentCounts(): Promise<{
  total: number;
  published: number;
  pushRequested: number;
  byCategory: CategoryCountMap;
  error?: string;
}> {
  try {
    const col = apartmentsCol();
    const [allSnap, publishedSnap, pushSnap, ...categorySnaps] =
      await Promise.all([
        getCountFromServer(col),
        getCountFromServer(
          query(col, where("submissionStatus", "==", "published")),
        ),
        getCountFromServer(query(col, where("isPushRequested", "==", true))),
        ...APARTMENT_CATEGORIES.map((cat) =>
          getCountFromServer(query(col, where("category", "==", cat.value))),
        ),
      ]);

    const byCategory: CategoryCountMap = { ...EMPTY_CATEGORY_COUNTS };
    APARTMENT_CATEGORIES.forEach((cat, idx) => {
      byCategory[cat.value] = categorySnaps[idx]?.data().count ?? 0;
    });

    return {
      total: allSnap.data().count,
      published: publishedSnap.data().count,
      pushRequested: pushSnap.data().count,
      byCategory,
    };
  } catch (error) {
    console.error("getAdminApartmentCounts:", error);
    return {
      total: 0,
      published: 0,
      pushRequested: 0,
      byCategory: { ...EMPTY_CATEGORY_COUNTS },
      error: "Không lấy được số liệu danh sách.",
    };
  }
}

export async function listAdminApartmentsPage(options: {
  pageSize?: number;
  cursorId?: string | null;
  searchQuery?: string;
  pushRequestedOnly?: boolean;
  categoryFilter?: AdminCategoryFilter;
  districtFilter?: string;
  availabilityFilter?: AdminAvailabilityFilter;
  roomTypeFilter?: string;
  sortBy?: AdminSortOption;
}): Promise<{
  apartments: Apartment[];
  nextCursorId: string | null;
  total: number;
  error?: string;
}> {
  const pageSize = options.pageSize ?? ADMIN_APARTMENTS_PAGE_SIZE;
  const searchQuery = options.searchQuery?.trim() ?? "";
  const pushRequestedOnly = options.pushRequestedOnly === true;
  const categoryFilter = options.categoryFilter ?? "all";
  const districtFilter = options.districtFilter ?? "all";
  const availabilityFilter = options.availabilityFilter ?? "all";
  const roomTypeFilter = options.roomTypeFilter ?? "all";
  const sortBy = options.sortBy ?? "newest";
  const cursorId = options.cursorId ?? null;

  try {
    const col = apartmentsCol();
    const plan = searchQuery ? planApartmentTextSearch(searchQuery) : null;

    const scoreCandidate = (
      apt: Apartment,
      exactMatchedIds?: Set<string>,
    ): number => {
      if (!plan) return 1;
      if (exactMatchedIds?.has(apt.id)) return 1000;
      return scoreApartmentSearchMatch(
        apt,
        plan.meaningfulTokens,
        [apt.landlordPhoneNumber],
        plan.normalizedPhrase,
        plan.rawQuery,
      );
    };

    // Nhánh 1: Hàng chờ đẩy từ chủ nhà
    if (pushRequestedOnly) {
      const snap = await getDocs(
        query(col, where("isPushRequested", "==", true)),
      );
      const hydratedPushItems = await hydrateAdminApartmentsByGetDoc(
        snap.docs.map(mapApartment),
      );
      let items = hydratedPushItems.filter(
        (apt) =>
          matchesAdminCategoryFilter(apt, categoryFilter) &&
          matchesAdminExtraFilters(apt, {
            districtFilter,
            availabilityFilter,
            roomTypeFilter,
          }),
      );
      const relevanceById = new Map<string, number>();
      if (plan) {
        items = items.filter((apt) => {
          const score = scoreCandidate(apt);
          if (score > 0) relevanceById.set(apt.id, score);
          return score > 0;
        });
      }
      items = sortAdminApartments(
        items,
        sortBy,
        plan ? relevanceById : undefined,
      );
      const start = cursorId
        ? Math.max(0, items.findIndex((item) => item.id === cursorId) + 1)
        : 0;
      const pageItems = items.slice(start, start + pageSize);
      return {
        apartments: pageItems,
        nextCursorId:
          start + pageItems.length < items.length
            ? (pageItems[pageItems.length - 1]?.id ?? null)
            : null,
        total: items.length,
      };
    }

    const isExplicitCategoryFilter = VALID_CATEGORY_SET.has(categoryFilter);
    const hasExtraFilters =
      districtFilter !== "all" ||
      availabilityFilter !== "all" ||
      roomTypeFilter !== "all";
    const canUseNativeCursorQuery =
      !plan &&
      !hasExtraFilters &&
      (categoryFilter === "all" || isExplicitCategoryFilter) &&
      (sortBy === "newest" || sortBy === "price-asc" || sortBy === "price-desc");

    // Nhánh 2 (nhanh, dùng composite index trực tiếp): phân trang cursor chỉ đọc đúng `pageSize` doc/trang
    // kể cả khi có hàng chục nghìn căn hộ.
    if (canUseNativeCursorQuery) {
      const filters: QueryConstraint[] = [];
      if (isExplicitCategoryFilter) {
        filters.push(where("category", "==", categoryFilter));
      }

      const countPromise = cursorId
        ? Promise.resolve(null)
        : getCountFromServer(query(col, ...filters));

      const sortConstraint =
        sortBy === "price-asc"
          ? orderBy("price", "asc")
          : sortBy === "price-desc"
            ? orderBy("price", "desc")
            : orderBy("createdAt", "desc");

      const pageFilters: QueryConstraint[] = [...filters, sortConstraint];
      if (cursorId) {
        const cursorSnap = await getDoc(doc(db, COLLECTION, cursorId));
        if (cursorSnap.exists()) {
          pageFilters.push(startAfter(cursorSnap));
        }
      }
      pageFilters.push(limit(pageSize));

      const [pageSnap, countSnap] = await Promise.all([
        getDocs(query(col, ...pageFilters)),
        countPromise,
      ]);

      const apartments = await hydrateAdminApartmentsByGetDoc(
        pageSnap.docs.map(mapApartment),
      );
      const last = pageSnap.docs[pageSnap.docs.length - 1];
      return {
        apartments,
        nextCursorId:
          last && pageSnap.docs.length === pageSize ? last.id : null,
        total: countSnap ? countSnap.data().count : 0,
      };
    }

    // Nhánh 3: tìm từ khóa, lọc thiếu mã / chưa gán nhãn / thiếu chi phí, hoặc sắp xếp theo mã ID / trạng thái
    const byId = new Map<string, Apartment>();
    const exactMatchedIds = new Set<string>();

    if (searchQuery) {
      const exactItems = await findExactAdminApartments(searchQuery);
      for (const apt of exactItems) {
        exactMatchedIds.add(apt.id);
        byId.set(apt.id, apt);
      }

      // Khi tìm địa chỉ/từ khóa (VD "12 đào tấn" -> "12/34/5 Đào Tấn"), quét trực tiếp cache RAM
      // toàn kho (TTL 2 phút) để không bỏ sót doc cũ thiếu searchKeywords hoặc dính dấu "/".
      const allItems = await getCachedAdminBroadList();
      for (const apt of allItems) {
        if (!byId.has(apt.id)) byId.set(apt.id, apt);
      }

      // Nếu kho vượt ngưỡng cache (> 6.000 căn), gộp thêm kết quả Firestore index searchKeywords.
      if (plan && allItems.length >= ADMIN_BROAD_CACHE_LIMIT) {
        const keywordSnaps = await Promise.all(
          plan.firestoreValues.map((value) =>
            getDocs(
              query(
                col,
                where("searchKeywords", "array-contains", value),
                orderBy("createdAt", "desc"),
                limit(500),
              ),
            ),
          ),
        );
        const missingDocs: Apartment[] = [];
        for (const kwSnap of keywordSnaps) {
          for (const d of kwSnap.docs) {
            if (!byId.has(d.id)) {
              const base = mapApartment(d);
              byId.set(d.id, base);
              missingDocs.push(base);
            }
          }
        }
        if (missingDocs.length > 0) {
          const hydratedMissing =
            await hydrateAdminApartmentsByGetDoc(missingDocs);
          for (const apt of hydratedMissing) {
            byId.set(apt.id, apt);
          }
        }
      }
    } else {
      const allItems = await getCachedAdminBroadList();
      for (const apt of allItems) {
        byId.set(apt.id, apt);
      }
    }

    const relevanceById = new Map<string, number>();
    const filterAndScore = (pool: Apartment[]): Apartment[] => {
      if (!plan) return pool;
      const matched: Apartment[] = [];
      for (const apt of pool) {
        const score = scoreCandidate(apt, exactMatchedIds);
        if (score > 0) {
          relevanceById.set(apt.id, score);
          matched.push(apt);
        }
      }
      return matched;
    };

    let items = filterAndScore([...byId.values()]);

    items = items.filter(
      (apt) =>
        matchesAdminCategoryFilter(apt, categoryFilter) &&
        matchesAdminExtraFilters(apt, {
          districtFilter,
          availabilityFilter,
          roomTypeFilter,
        }),
    );
    items = sortAdminApartments(
      items,
      sortBy,
      plan ? relevanceById : undefined,
    );

    const start = cursorId
      ? Math.max(0, items.findIndex((item) => item.id === cursorId) + 1)
      : 0;
    const pageItems = items.slice(start, start + pageSize);
    return {
      apartments: pageItems,
      nextCursorId:
        start + pageItems.length < items.length
          ? (pageItems[pageItems.length - 1]?.id ?? null)
          : null,
      total: items.length,
    };
  } catch (error) {
    console.error("listAdminApartmentsPage:", error);
    return {
      apartments: [],
      nextCursorId: null,
      total: 0,
      error: "Không tải được danh sách căn hộ.",
    };
  }
}
