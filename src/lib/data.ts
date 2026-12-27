import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  setDoc,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  endBefore,
  limitToLast,
  Query,
  QueryConstraint,
  DocumentData,
  Timestamp,
  getCountFromServer,
  arrayUnion,
  arrayRemove,
} from "firebase/firestore";
import { gunzipSync, gzipSync } from "node:zlib";
import { unstable_cache } from "next/cache";
import { firestore } from "@/firebase/server-init";
import { adminDb } from "@/firebase/admin-init";
import { Apartment, ApartmentCategory, Favorite, FeatureTag, MapApartmentPin, UserProfile } from "./types";
import { buildApartmentSlug } from "./apartment-url";
import { isPreciseInternalGeo } from "./hanoi-geo";
import { getPublicListingCode } from "./source-code";
import {
  planApartmentTextSearch,
  scoreApartmentSearchMatch,
} from "./utils";
import { isPriceInRange, parsePriceRange } from "./price-range";
import {
  APARTMENTS_CACHE_TAG,
  DISTRICT_STATS_CACHE_TAG,
  MAP_PINS_CACHE_TAG,
} from "./apartment-cache-tag";
import {
  applyOverlayToMapPins,
  applyOverlayToRecord,
  getApartmentSnapshotGeneration,
  getOverlayVersion,
  getPublicIndexGeneration,
  getPublicIndexVersion,
  getRuntimeOverlaySnapshot,
  loadApartmentBaseSnapshotSingleflight,
  loadPublicApartmentsIndex,
  peekWarmApartmentGeo,
  PUBLIC_INDEX_TTL_MS,
  type PublicApartmentIndexItem,
} from "./apartment-snapshot";
import { LISTING_REVALIDATE } from "./cache-policy";
import { mergeFavoriteIds, normalizeFavoriteIds } from "./favorites";
import {
  toApartment,
  toApartmentCardPayload,
  toPublicApartment,
} from "./apartment-mapper";
import { extractApartmentGeo } from "./apartment-pii";
import {
  fetchApartmentPrivateMapsServer,
} from "./apartment-pii-server";
import {
  getApartmentAvailabilityStatus,
  getAvailabilitySortRank,
  getAvailabilitySortRankWithToday,
  getVietnamTodayStartMs,
  matchesAvailabilityFilter,
  normalizeAvailabilityFilter,
  resolveMapPinStatus,
} from "./apartment-availability";
import { APARTMENT_CATEGORIES, normalizeApartmentCategory } from "./constants";
import { computeDistrictRoomMedians, type DistrictRoomMedianStat } from "./district-median";
import { parseDistrictParam } from "./districts";

export { toApartment } from "./apartment-mapper";

function getApartmentRecencySeconds(
  apt: Pick<Apartment, "createdAt" | "updatedAt">,
): number {
  const created = apt.createdAt?.seconds ?? 0;
  const updated = apt.updatedAt?.seconds ?? 0;
  return Math.max(created, updated);
}

function compareApartmentsBySort(
  a: Apartment,
  b: Apartment,
  sortBy: string,
  nowMs: number = Date.now(),
): number {
  if (sortBy === "price-asc") {
    return (
      (a.price || 0) - (b.price || 0) ||
      getApartmentRecencySeconds(b) - getApartmentRecencySeconds(a)
    );
  }
  if (sortBy === "price-desc") {
    return (
      (b.price || 0) - (a.price || 0) ||
      getApartmentRecencySeconds(b) - getApartmentRecencySeconds(a)
    );
  }
  if (sortBy === "available") {
    const rankA = getAvailabilitySortRank(a, nowMs);
    const rankB = getAvailabilitySortRank(b, nowMs);
    if (rankA.tier !== rankB.tier) return rankA.tier - rankB.tier;
    if (rankA.dateMs !== rankB.dateMs) return rankA.dateMs - rankB.dateMs;
  }
  return getApartmentRecencySeconds(b) - getApartmentRecencySeconds(a);
}

function getSearchRelevanceTier(score: number): number {
  if (score >= 180) return 3; // khớp chính xác mã nguồn / HR / ID / SĐT
  if (score >= 40) return 2; // khớp chính trên tiêu đề / địa chỉ / quận / loại phòng / hạng mục
  return 1; // khớp phụ trong mô tả
}

export const HOME_INNER_DISTRICTS = [
  "Đống Đa",
  "Thanh Xuân",
  "Ba Đình",
  "Cầu Giấy",
  "Hai Bà Trưng",
  "Tây Hồ",
  "Hoàn Kiếm",
  "Nam Từ Liêm",
] as const;

const apartmentsCollection = collection(firestore, "apartments");
const usersCollection = collection(firestore, "users");

export const toFavorite = (docSnap: DocumentData): Favorite => {
  const data = docSnap.data();
  return { id: docSnap.id, addedAt: data.addedAt }
}

type PublicSearchPoolEntry = {
  apt: Apartment;
  rawTitle: string;
  address: string;
  sourceCode: string;
  commission?: number | string;
};

type PublicPoolSortKey =
  | "newest"
  | "recency"
  | "available"
  | "price-asc"
  | "price-desc";

function sortApartmentsSchwartzian(
  list: Apartment[],
  sortKey: PublicPoolSortKey,
  nowMs: number,
): Apartment[] {
  if (sortKey === "available") {
    const todayStartMs = getVietnamTodayStartMs(nowMs);
    const keyed = list.map((apt) => {
      const rank = getAvailabilitySortRankWithToday(apt, nowMs, todayStartMs);
      return {
        apt,
        tier: rank.tier,
        dateMs: rank.dateMs,
        recency: getApartmentRecencySeconds(apt),
      };
    });
    keyed.sort(
      (a, b) =>
        a.tier - b.tier || a.dateMs - b.dateMs || b.recency - a.recency,
    );
    return keyed.map((item) => item.apt);
  }
  const out = [...list];
  if (sortKey === "price-asc") {
    out.sort(
      (a, b) =>
        (a.price || 0) - (b.price || 0) ||
        getApartmentRecencySeconds(b) - getApartmentRecencySeconds(a),
    );
    return out;
  }
  if (sortKey === "price-desc") {
    out.sort(
      (a, b) =>
        (b.price || 0) - (a.price || 0) ||
        getApartmentRecencySeconds(b) - getApartmentRecencySeconds(a),
    );
    return out;
  }
  if (sortKey === "recency") {
    out.sort(
      (a, b) => getApartmentRecencySeconds(b) - getApartmentRecencySeconds(a),
    );
    return out;
  }
  out.sort(
    (a, b) =>
      (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0) ||
      getApartmentRecencySeconds(b) - getApartmentRecencySeconds(a),
  );
  return out;
}

const PUBLIC_SEARCH_POOL_TTL_MS = PUBLIC_INDEX_TTL_MS; // 24 giờ
// SINGLE-INSTANCE ONLY (maxInstances: 1)
const globalSearchPoolStore = globalThis as typeof globalThis & {
  __hrPublicSearchPool?: {
    fetchedAt: number;
    indexGeneratedAt: number;
    indexVersion: number;
    items: PublicSearchPoolEntry[];
    sortedByKey?: Partial<
      Record<PublicPoolSortKey, { dayStartMs: number; items: Apartment[] }>
    >;
  } | null;
};

function indexItemToPublicSearchEntry(
  item: PublicApartmentIndexItem,
): PublicSearchPoolEntry {
  const hasViAi = Boolean(item.aiSeoTitle || item.aiHighlights?.length);
  const hasEnAi = Boolean(item.aiEnSeoTitle || item.aiEnHighlights?.length);
  const aiContent =
    hasViAi || hasEnAi
      ? {
          ...(item.aiSeoTitle ? { seoTitle: item.aiSeoTitle } : {}),
          ...(item.aiHighlights?.length
            ? { highlights: item.aiHighlights }
            : {}),
          ...(hasEnAi
            ? {
                en: {
                  ...(item.aiEnSeoTitle
                    ? { seoTitle: item.aiEnSeoTitle }
                    : {}),
                  ...(item.aiEnHighlights?.length
                    ? { highlights: item.aiEnHighlights }
                    : {}),
                },
              }
            : {}),
        }
      : null;

  const apt: Apartment = {
    id: item.id,
    publicNumber: item.publicNumber,
    title: item.title,
    category: item.category,
    roomType: item.roomType,
    district: item.district,
    area: item.area,
    price: item.price,
    status: item.status,
    submissionStatus: item.submissionStatus,
    tags: item.tags,
    imageUrls: item.imageUrls,
    ...(item.deposit ? { deposit: item.deposit } : {}),
    ...(item.minimumLease ? { minimumLease: item.minimumLease } : {}),
    ...(item.availabilityCheckedAt
      ? { availabilityCheckedAt: item.availabilityCheckedAt }
      : {}),
    ...(item.expectedAvailableDate
      ? { expectedAvailableDate: item.expectedAvailableDate }
      : {}),
    ...(item.manualUnconfirmed ? { manualUnconfirmed: true } : {}),
    isFeatured: item.isFeatured,
    details: item.searchableDetails || "",
    aiContent,
    createdAt: { seconds: item.createdAtSec, nanoseconds: 0 },
    updatedAt: { seconds: item.updatedAtSec, nanoseconds: 0 },
    sourceCode: "",
    address: "",
    landlordPhoneNumber: "",
  };

  return {
    apt,
    rawTitle: item.title,
    address: item.displayAddress,
    sourceCode: "",
  };
}

async function getSortedPublicApartmentsFromPool(
  sortKey: PublicPoolSortKey,
  nowMs: number,
): Promise<Apartment[]> {
  const items = await getCachedPublicSearchPool();
  const cached = globalSearchPoolStore.__hrPublicSearchPool;
  const todayStartMs =
    sortKey === "available" ? getVietnamTodayStartMs(nowMs) : 0;

  if (cached && cached.items === items) {
    const existing = cached.sortedByKey?.[sortKey];
    if (
      existing &&
      (sortKey !== "available" || existing.dayStartMs === todayStartMs)
    ) {
      return existing.items;
    }
    const sorted = sortApartmentsSchwartzian(
      items.map((entry) => entry.apt),
      sortKey,
      nowMs,
    );
    if (!cached.sortedByKey) cached.sortedByKey = {};
    cached.sortedByKey[sortKey] = { dayStartMs: todayStartMs, items: sorted };
    return sorted;
  }

  return sortApartmentsSchwartzian(
    items.map((entry) => entry.apt),
    sortKey,
    nowMs,
  );
}

// Cache danh sách tìm kiếm trên RAM server (24 giờ, dẫn xuất hoàn toàn từ Public Index Snapshot, 0 PII, 0 reads khi Cold Start).
async function getCachedPublicSearchPool(): Promise<PublicSearchPoolEntry[]> {
  const genBefore = getPublicIndexGeneration();
  const index = await loadPublicApartmentsIndex({
    reason: "public_search_pool",
  });
  const indexVersion = getPublicIndexVersion();
  const cached = globalSearchPoolStore.__hrPublicSearchPool;
  if (
    cached &&
    cached.indexGeneratedAt === index.generatedAt &&
    cached.indexVersion === indexVersion &&
    Date.now() - cached.fetchedAt < PUBLIC_SEARCH_POOL_TTL_MS
  ) {
    return cached.items;
  }

  const items = index.items.map(indexItemToPublicSearchEntry);

  if (genBefore === getPublicIndexGeneration()) {
    globalSearchPoolStore.__hrPublicSearchPool = {
      fetchedAt: Date.now(),
      indexGeneratedAt: index.generatedAt,
      indexVersion,
      items,
    };
  }
  return items;
}

export async function getApartments(
  options: {
    query?: string;
    /** @deprecated Dùng `districts`. Giữ tương thích ngược. */
    district?: string;
    districts?: string[];
    category?: string;
    priceRange?: string;
    roomType?: string;
    availability?: string;
    tags?: string | string[];
    page?: number;
    limit?: number;
    sortBy?: string;
    cursor?: string;
    before?: string;
    skipCount?: boolean;
    totalHint?: number;
    searchBy?: "title" | "sourceCode" | "sourceCodeOrAddress" | "titleOrSourceCode";
  } = {}
) {
  const {
    query: searchQuery,
    district,
    districts,
    category,
    priceRange,
    roomType,
    availability,
    tags,
    page = 1,
    limit: pageSize = 9,
    sortBy = "newest",
    cursor,
    before,
    skipCount = false,
    totalHint,
  } = options;

  const whereClauses: QueryConstraint[] = [];

  // Chỉ hiển thị công khai các tin đã published. Yêu cầu chạy
  // backfillSubmissionStatusAction() một lần trước khi filter này lên production,
  // vì Firestore loại bỏ hẳn các document không có field submissionStatus khi
  // dùng toán tử so sánh (==) trên field đó.
  whereClauses.push(where("submissionStatus", "==", "published"));

  // Multi-select filter: chuẩn hóa cả mảng `districts` và chuỗi `district` cũ (slug/tên, dấu phẩy).
  const districtArray = parseDistrictParam([
    ...(districts ?? []),
    ...(district ? [district] : []),
  ]);
  const districtSet = districtArray.length > 0 ? new Set(districtArray) : null;
  const roomTypeArray =
    roomType && roomType !== "all"
      ? roomType.split(",").map((r) => r.trim()).filter(Boolean)
      : [];
  const categoryArray =
    category && category !== "all"
      ? category.split(",").map((c) => c.trim()).filter(Boolean)
      : [];
  const matchesCategory = (apt: Apartment) =>
    categoryArray.length === 0 ||
    categoryArray.includes(normalizeApartmentCategory(apt.category));
  const nowMs = Date.now();
  const availabilityFilter = normalizeAvailabilityFilter(availability);
  const isFilteringAvailability = availabilityFilter !== "any";
  const sortByAvailabilityDate =
    sortBy === "available" ||
    (isFilteringAvailability &&
      sortBy !== "price-asc" &&
      sortBy !== "price-desc");
  const effectiveSort = sortByAvailabilityDate ? "available" : sortBy;
  const tagsArray = (
    Array.isArray(tags)
      ? tags
      : typeof tags === "string"
        ? tags.split(",")
        : []
  )
    .map((t) => t.trim())
    .filter((t) => t && t !== "all");
  const matchesAvailability = (apt: Apartment) =>
    matchesAvailabilityFilter(apt, availabilityFilter, nowMs);
  const matchesTags = (apt: Apartment) =>
    tagsArray.length === 0 ||
    tagsArray.every(
      (tag) => Array.isArray(apt.tags) && apt.tags.includes(tag as FeatureTag),
    );

  // Firestore giới hạn tổng tích disjunctions của các toán tử 'in' tối đa 30/query.
  // Đẩy tối đa các bộ lọc vừa ngưỡng xuống Firestore; phần vượt ngưỡng lọc in-memory để không lỗi.
  let disjunctionBudget = 1;
  const tryReserveDisjunction = (count: number) => {
    if (count <= 0) return false;
    if (count === 1) return true;
    if (disjunctionBudget * count <= 30) {
      disjunctionBudget *= count;
      return true;
    }
    return false;
  };

  const pushDistrictToFirestore = tryReserveDisjunction(districtArray.length);
  const pushRoomTypeToFirestore = tryReserveDisjunction(roomTypeArray.length);
  const pushCategoryToFirestore = tryReserveDisjunction(categoryArray.length);

  if (pushDistrictToFirestore) {
    whereClauses.push(
      districtArray.length === 1
        ? where("district", "==", districtArray[0])
        : where("district", "in", districtArray),
    );
  }
  if (pushRoomTypeToFirestore) {
    whereClauses.push(
      roomTypeArray.length === 1
        ? where("roomType", "==", roomTypeArray[0])
        : where("roomType", "in", roomTypeArray),
    );
  }
  if (pushCategoryToFirestore) {
    whereClauses.push(
      categoryArray.length === 1
        ? where("category", "==", categoryArray[0])
        : where("category", "in", categoryArray),
    );
  }

  const hasInMemoryOnlyFilter =
    (districtArray.length > 0 && !pushDistrictToFirestore) ||
    (roomTypeArray.length > 0 && !pushRoomTypeToFirestore) ||
    (categoryArray.length > 0 && !pushCategoryToFirestore);

  const parsedPriceRange =
    priceRange && priceRange !== "all" ? parsePriceRange(priceRange) : null;

  const matchesAllFiltersInMemory = (apt: Apartment) => {
    if (districtSet && !districtSet.has(apt.district)) {
      return false;
    }
    if (roomTypeArray.length > 0 && !roomTypeArray.includes(apt.roomType)) {
      return false;
    }
    if (!matchesCategory(apt)) {
      return false;
    }
    if (parsedPriceRange && !isPriceInRange(apt.price, parsedPriceRange)) {
      return false;
    }
    if (!matchesAvailability(apt) || !matchesTags(apt)) {
      return false;
    }
    return true;
  };

  const trimmedQuery = searchQuery?.trim() || "";
  const numericCode = /^(?:HR[- ]?|#)?0*(\d{1,12})$/i.exec(trimmedQuery)?.[1];
  const isExplicitPublicCode = /^(?:HR[- ]?|#)\d{1,12}$/i.test(trimmedQuery);
  if (numericCode && isExplicitPublicCode) {
    const targetNum = Number(numericCode);
    try {
      const pool = await getCachedPublicSearchPool();
      const matchedEntry = pool.find(
        (entry) => entry.apt.publicNumber === targetNum,
      );
      if (matchedEntry) {
        const match = matchesAllFiltersInMemory(matchedEntry.apt);
        return {
          apartments: match && page <= 1 ? [matchedEntry.apt] : [],
          totalResults: match ? 1 : 0,
          nextCursor: null,
        };
      }
      return { apartments: [], totalResults: 0, nextCursor: null };
    } catch (poolError) {
      console.error(
        "Public apartment number pool lookup failed, falling back to Firestore:",
        poolError,
      );
      try {
        const matches = await adminDb
          .collection("apartments")
          .where("publicNumber", "==", targetNum)
          .limit(2)
          .get();
        if (
          matches.size === 1 &&
          matches.docs[0].data().submissionStatus === "published"
        ) {
          const found = await getDoc(
            doc(firestore, "apartments", matches.docs[0].id),
          );
          if (found.exists()) {
            const apartment = toApartment(found);
            const match = matchesAllFiltersInMemory(apartment);
            return {
              apartments: match && page <= 1 ? [apartment] : [],
              totalResults: match ? 1 : 0,
              nextCursor: null,
            };
          }
        }
      } catch (error) {
        console.error("Public apartment number lookup failed:", error);
      }
      return { apartments: [], totalResults: 0, nextCursor: null };
    }
  }

  const publicCodeId = /^HR-([A-Za-z0-9_-]{1,128})$/i.exec(trimmedQuery)?.[1];
  if (publicCodeId) {
    try {
      const pool = await getCachedPublicSearchPool();
      const matchedEntry = pool.find((entry) => entry.apt.id === publicCodeId);
      if (matchedEntry) {
        const matches = matchesAllFiltersInMemory(matchedEntry.apt);
        return {
          apartments: matches && page <= 1 ? [matchedEntry.apt] : [],
          totalResults: matches ? 1 : 0,
          nextCursor: null,
        };
      }
      return { apartments: [], totalResults: 0, nextCursor: null };
    } catch (poolError) {
      console.error(
        "Public listing code pool lookup failed, falling back to Firestore:",
        poolError,
      );
      try {
        const found = await getDoc(doc(firestore, "apartments", publicCodeId));
        if (found.exists() && found.data().submissionStatus === "published") {
          const apartment = toApartment(found);
          const matches = matchesAllFiltersInMemory(apartment);
          return {
            apartments: matches && page <= 1 ? [apartment] : [],
            totalResults: matches ? 1 : 0,
            nextCursor: null,
          };
        }
      } catch (error) {
        console.error("Public listing code lookup failed:", error);
      }
      return { apartments: [], totalResults: 0, nextCursor: null };
    }
  }

  const searchPlan = searchQuery?.trim()
    ? planApartmentTextSearch(searchQuery)
    : null;

  let isFilteringPrice = false;
  if (priceRange && priceRange !== "all") {
    const parsedRange = parsePriceRange(priceRange);
    if (parsedRange) {
      isFilteringPrice = true;
      if (parsedRange.min > 0) whereClauses.push(where("price", ">=", parsedRange.min));
      if (parsedRange.max !== null && parsedRange.max < Infinity) {
        whereClauses.push(where("price", "<=", parsedRange.max));
      }
    }
  }

  const applySort = (inputQuery: Query, reversed = false) => {
    const dir = (value: "asc" | "desc"): "asc" | "desc" =>
      reversed ? (value === "asc" ? "desc" : "asc") : value;

    if (isFilteringPrice) {
      return query(
        inputQuery,
        orderBy("price", dir(sortBy === "price-desc" ? "desc" : "asc")),
      );
    }
    if (sortBy === "price-asc") return query(inputQuery, orderBy("price", dir("asc")));
    if (sortBy === "price-desc") return query(inputQuery, orderBy("price", dir("desc")));
    // "Mới nhất" / đẩy top: rank theo createdAt. Push ghi createdAt + updatedAt = now.
    // Không orderBy updatedAt — sửa tin cũng cập nhật updatedAt, sẽ đẩy nhầm lên đầu.
    return query(inputQuery, orderBy("createdAt", dir("desc")));
  };

  const buildSortedQuery = (searchValue?: string, reversed = false) => {
    const clauses = [...whereClauses];
    if (searchValue) {
      clauses.push(where("searchKeywords", "array-contains", searchValue));
    }
    const filteredQuery =
      clauses.length > 0 ? query(apartmentsCollection, ...clauses) : apartmentsCollection;
    return applySort(filteredQuery, reversed);
  };

  const paginateSlice = (
    matched: Apartment[],
    totalResults: number,
  ): {
    apartments: Apartment[];
    totalResults: number;
    nextCursor: string | null;
  } => {
    if (totalResults === 0) {
      return { apartments: [], totalResults: 0, nextCursor: null };
    }
    const maxPage = Math.max(1, Math.ceil(totalResults / pageSize));
    const safePage = Math.min(Math.max(1, page), maxPage);
    let paginatedApartments: Apartment[] = [];
    if (cursor) {
      const cursorIndex = matched.findIndex((apt) => apt.id === cursor);
      const start = cursorIndex >= 0 ? cursorIndex + 1 : 0;
      paginatedApartments = matched.slice(start, start + pageSize);
    } else if (before) {
      const beforeIndex = matched.findIndex((apt) => apt.id === before);
      const end = beforeIndex >= 0 ? beforeIndex : matched.length;
      const start = Math.max(0, end - pageSize);
      paginatedApartments = matched.slice(start, end);
    } else {
      const startIndex = (safePage - 1) * pageSize;
      paginatedApartments = matched.slice(startIndex, startIndex + pageSize);
    }
    const lastApartment = paginatedApartments[paginatedApartments.length - 1];
    return {
      apartments: paginatedApartments,
      totalResults,
      nextCursor: lastApartment?.id ?? null,
    };
  };

  const fallbackQueryAndFilter = async (): Promise<{
    apartments: Apartment[];
    totalResults: number;
    nextCursor: string | null;
  }> => {
    console.warn(
      "[getApartments] Pool failed, running bounded Firestore fallback (limit 300)",
    );
    const simpleBase = query(
      applySort(
        query(apartmentsCollection, where("submissionStatus", "==", "published")),
      ),
      limit(300),
    );
    const snap = await getDocs(simpleBase);
    let matched = snap.docs.map(toApartment).filter(matchesAllFiltersInMemory);
    if (searchPlan) {
      const scored = matched
        .map((apt) => ({
          apt,
          score: scoreApartmentSearchMatch(
            apt,
            searchPlan.meaningfulTokens,
            [],
            searchPlan.normalizedPhrase,
            searchPlan.rawQuery,
          ),
        }))
        .filter((entry) => entry.score > 0);
      scored.sort((a, b) => {
        if (sortBy === "price-asc") {
          return (
            (a.apt.price || 0) - (b.apt.price || 0) ||
            getApartmentRecencySeconds(b.apt) - getApartmentRecencySeconds(a.apt)
          );
        }
        if (sortBy === "price-desc") {
          return (
            (b.apt.price || 0) - (a.apt.price || 0) ||
            getApartmentRecencySeconds(b.apt) - getApartmentRecencySeconds(a.apt)
          );
        }
        const tierDiff =
          getSearchRelevanceTier(b.score) - getSearchRelevanceTier(a.score);
        if (tierDiff !== 0) return tierDiff;
        if (sortByAvailabilityDate) {
          const availDiff = compareApartmentsBySort(a.apt, b.apt, "available", nowMs);
          if (availDiff !== 0) return availDiff;
        }
        const recencyDiff =
          getApartmentRecencySeconds(b.apt) - getApartmentRecencySeconds(a.apt);
        if (recencyDiff !== 0) return recencyDiff;
        return b.score - a.score;
      });
      matched = scored.map((entry) => entry.apt);
    } else {
      matched.sort((a, b) => compareApartmentsBySort(a, b, effectiveSort, nowMs));
    }
    return paginateSlice(matched, matched.length);
  };

  // Tìm kiếm từ khóa chính xác giống Admin trên RAM cache server:
  // đối chiếu rawTitle + address thật (không bỏ sót địa chỉ "/" như 285/53/19 Đội Cấn dù publicTitle đã che),
  // không cho tìm bằng SĐT chủ nhà hoặc mã nguồn nội bộ, và luôn trả về bản publicDoc sạch.
  if (searchPlan) {
    try {
      const pool = await getCachedPublicSearchPool();
      const todayStartMs = sortByAvailabilityDate
        ? getVietnamTodayStartMs(nowMs)
        : 0;
      const scored: Array<{
        apt: Apartment;
        score: number;
        tier: number;
        availTier: number;
        availDateMs: number;
        recency: number;
      }> = [];

      for (const entry of pool) {
        if (!matchesAllFiltersInMemory(entry.apt)) continue;
        const score = scoreApartmentSearchMatch(
          {
            ...entry.apt,
            title: entry.rawTitle || entry.apt.title,
            address: entry.address,
            sourceCode: undefined,
            landlordPhoneNumber: undefined,
          },
          searchPlan.meaningfulTokens,
          entry.rawTitle && entry.rawTitle !== entry.apt.title
            ? [entry.apt.title]
            : [],
          searchPlan.normalizedPhrase,
          searchPlan.rawQuery,
        );
        if (score > 0) {
          const rank = sortByAvailabilityDate
            ? getAvailabilitySortRankWithToday(entry.apt, nowMs, todayStartMs)
            : null;
          scored.push({
            apt: entry.apt,
            score,
            tier: getSearchRelevanceTier(score),
            availTier: rank ? rank.tier : 0,
            availDateMs: rank ? rank.dateMs : 0,
            recency: getApartmentRecencySeconds(entry.apt),
          });
        }
      }

      scored.sort((a, b) => {
        if (sortBy === "price-asc") {
          return (
            (a.apt.price || 0) - (b.apt.price || 0) || b.recency - a.recency
          );
        }
        if (sortBy === "price-desc") {
          return (
            (b.apt.price || 0) - (a.apt.price || 0) || b.recency - a.recency
          );
        }
        const tierDiff = b.tier - a.tier;
        if (tierDiff !== 0) return tierDiff;
        if (sortByAvailabilityDate) {
          if (a.availTier !== b.availTier) return a.availTier - b.availTier;
          if (a.availDateMs !== b.availDateMs) {
            return a.availDateMs - b.availDateMs;
          }
        }
        if (b.recency !== a.recency) return b.recency - a.recency;
        return b.score - a.score;
      });

      const matched = scored.map((entry) => entry.apt);
      return paginateSlice(matched, matched.length);
    } catch (error) {
      console.error("Smart apartment search failed, using fallback:", error);
      try {
        return await fallbackQueryAndFilter();
      } catch (fallbackError) {
        console.error("Smart apartment search fallback failed:", fallbackError);
        return { apartments: [], totalResults: 0, nextCursor: null };
      }
    }
  }

  // Phục vụ toàn bộ truy vấn lọc công khai từ RAM pool dùng chung (0ms I/O, không gọi Client Web SDK Firestore).
  // Dùng danh sách đã sắp xếp sẵn theo sortKey trên RAM để lọc & đổi Sắp xếp phản hồi tức thì (< 1ms).
  try {
    const poolSortKey: PublicPoolSortKey =
      effectiveSort === "price-asc" ||
      effectiveSort === "price-desc" ||
      effectiveSort === "available"
        ? effectiveSort
        : isFilteringPrice
          ? "recency"
          : "newest";
    const sortedPool = await getSortedPublicApartmentsFromPool(
      poolSortKey,
      nowMs,
    );
    const hasAnyFilter =
      Boolean(districtSet) ||
      roomTypeArray.length > 0 ||
      categoryArray.length > 0 ||
      Boolean(parsedPriceRange) ||
      isFilteringAvailability ||
      tagsArray.length > 0;
    const matched = hasAnyFilter
      ? sortedPool.filter(matchesAllFiltersInMemory)
      : sortedPool;
    return paginateSlice(matched, matched.length);
  } catch (error) {
    console.error("Public search pool failed, falling back to Firestore:", error);
    if (hasInMemoryOnlyFilter || isFilteringAvailability || sortBy === "available" || tagsArray.length > 0) {
      try {
        return await fallbackQueryAndFilter();
      } catch (fallbackErr) {
        console.warn("Filtered apartment fallback query failed:", fallbackErr);
        return { apartments: [], totalResults: 0, nextCursor: null };
      }
    }
  }

  const baseQuery = buildSortedQuery();
  let totalResults = skipCount ? (totalHint ?? 0) : 0;
  const isSimpleFirstPage = !cursor && !before && page <= 1;

  // Trang 1: chạy count + docs song song để bớt 1 round-trip Firestore.
  if (isSimpleFirstPage) {
    try {
      const listingQuery = query(baseQuery, limit(pageSize));
      const [countSnapshot, firstPageSnapshot] = await Promise.all([
        skipCount ? Promise.resolve(null) : getCountFromServer(baseQuery),
        getDocs(listingQuery),
      ]);
      if (!skipCount && countSnapshot) {
        totalResults = countSnapshot.data().count;
      }
      const firstPageApartments = firstPageSnapshot.docs.map(toApartment);
      const lastOnPage = firstPageApartments[firstPageApartments.length - 1];
      return {
        apartments: firstPageApartments,
        totalResults,
        nextCursor: lastOnPage?.id ?? null,
      };
    } catch (error) {
      console.error("First-page apartment query failed, using fallback:", error);
      return await fallbackQueryAndFilter();
    }
  }

  if (!skipCount) {
    try {
      const countSnapshot = await getCountFromServer(baseQuery);
      totalResults = countSnapshot.data().count;
    } catch (error) {
      console.error("Count apartment query failed, using fallback:", error);
      return await fallbackQueryAndFilter();
    }
  }

  if (!skipCount && totalResults === 0) {
    return { apartments: [], totalResults: 0, nextCursor: null as string | null };
  }

  const requestedPage = Math.max(1, page);
  // skipCount + missing totalHint used to yield totalResults=0 → maxPage=1 →
  // every "page 2+" request was clamped back to page 1.
  const maxPage =
    totalResults > 0
      ? Math.max(1, Math.ceil(totalResults / pageSize))
      : requestedPage;
  const safePage = Math.min(requestedPage, maxPage);
  let paginatedApartments: Apartment[] = [];

  if (before) {
    try {
      const beforeRef = doc(firestore, "apartments", before);
      const beforeSnap = await getDoc(beforeRef);
      if (beforeSnap.exists()) {
        const prevQuery = query(
          baseQuery,
          endBefore(beforeSnap),
          limitToLast(pageSize),
        );
        const prevSnapshot = await getDocs(prevQuery);
        paginatedApartments = prevSnapshot.docs.map(toApartment);
      } else {
        const firstPageSnapshot = await getDocs(query(baseQuery, limit(pageSize)));
        paginatedApartments = firstPageSnapshot.docs.map(toApartment);
      }
    } catch (error) {
      console.error("Previous-page pagination failed:", error);
      const firstPageSnapshot = await getDocs(query(baseQuery, limit(pageSize)));
      paginatedApartments = firstPageSnapshot.docs.map(toApartment);
    }
  } else if (cursor) {
    try {
      const cursorRef = doc(firestore, "apartments", cursor);
      const cursorSnap = await getDoc(cursorRef);
      if (cursorSnap.exists()) {
        const cursorQuery = query(baseQuery, startAfter(cursorSnap), limit(pageSize));
        const cursorSnapshot = await getDocs(cursorQuery);
        paginatedApartments = cursorSnapshot.docs.map(toApartment);
      } else {
        const firstPageSnapshot = await getDocs(query(baseQuery, limit(pageSize)));
        paginatedApartments = firstPageSnapshot.docs.map(toApartment);
      }
    } catch (error) {
      console.error("Cursor pagination failed:", error);
      const firstPageSnapshot = await getDocs(query(baseQuery, limit(pageSize)));
      paginatedApartments = firstPageSnapshot.docs.map(toApartment);
    }
  } else if (safePage > 1) {
    const fetchForwardOffset = async () => {
      const fetchLimit = safePage * pageSize;
      const offsetSnapshot = await getDocs(query(baseQuery, limit(fetchLimit)));
      const allFetchedApartments = offsetSnapshot.docs.map(toApartment);
      const startIndex = (safePage - 1) * pageSize;
      return allFetchedApartments.slice(startIndex, startIndex + pageSize);
    };

    const forwardReads = safePage * pageSize;
    const reverseReads = totalResults - (safePage - 1) * pageSize;
    const useReverse =
      totalResults > 0 && reverseReads > 0 && reverseReads < forwardReads;

    if (useReverse) {
      try {
        const reverseQuery = query(
          buildSortedQuery(undefined, true),
          limit(reverseReads),
        );
        const reverseSnapshot = await getDocs(reverseQuery);
        paginatedApartments = reverseSnapshot.docs
          .map(toApartment)
          .reverse()
          .slice(0, pageSize);
      } catch (error) {
        console.error("Reverse pagination failed, using forward offset:", error);
        paginatedApartments = await fetchForwardOffset();
      }
    } else {
      paginatedApartments = await fetchForwardOffset();
    }
  } else {
    const firstPageSnapshot = await getDocs(query(baseQuery, limit(pageSize)));
    paginatedApartments = firstPageSnapshot.docs.map(toApartment);
  }

  const lastApartment = paginatedApartments[paginatedApartments.length - 1];

  return {
    apartments: paginatedApartments,
    totalResults,
    nextCursor: lastApartment?.id ?? null,
  };
}

/** Count-only query — avoids fetching apartment docs for district stats. */
export async function getPublishedCountByDistrict(
  district: string,
): Promise<number> {
  const countQuery = query(
    apartmentsCollection,
    where("submissionStatus", "==", "published"),
    where("district", "==", district),
  );
  const snapshot = await getCountFromServer(countQuery);
  return snapshot.data().count;
}

type HomeApartmentsPage = {
  apartments: Apartment[];
  totalResults: number;
  nextCursor: string | null;
};

function cloneListingPage(result: HomeApartmentsPage): HomeApartmentsPage {
  return JSON.parse(JSON.stringify(result)) as HomeApartmentsPage;
}

export const getCachedHomeApartments = unstable_cache(
  async () => {
    const result = await getApartments({
      page: 1,
      limit: 12,
      sortBy: "newest",
    });
    return cloneListingPage({
      ...result,
      apartments: result.apartments.map(toApartmentCardPayload),
    });
  },
  ["home-apartments-v5"],
  { revalidate: LISTING_REVALIDATE, tags: [APARTMENTS_CACHE_TAG] },
);

/**
 * 12 căn hộ nổi bật trên Trang chủ:
 * ưu tiên các căn được Admin gắn `isFeatured = true` (mới nhất lên đầu),
 * nếu chưa đủ 12 căn thì tự bù thêm căn mới nhất từ `getCachedHomeApartments`.
 */
export const getCachedFeaturedHomeApartments = unstable_cache(
  async () => {
    const [home, featuredSnap] = await Promise.all([
      getCachedHomeApartments(),
      adminDb
        .collection("apartments")
        .where("isFeatured", "==", true)
        .limit(40)
        .get()
        .catch((err) => {
          console.warn("getCachedFeaturedHomeApartments:", err);
          return null;
        }),
    ]);

    const featured = (featuredSnap?.docs ?? [])
      .map((d) => toApartment(d as unknown as Record<string, unknown>))
      .filter((apt) => apt.submissionStatus === "published")
      .sort((a, b) => getApartmentRecencySeconds(b) - getApartmentRecencySeconds(a))
      .map(toApartmentCardPayload);

    const nowMs = Date.now();
    const seen = new Set<string>();
    const deduped: Apartment[] = [];
    for (const apt of [...featured, ...home.apartments]) {
      if (seen.has(apt.id)) continue;
      seen.add(apt.id);
      deduped.push(apt);
    }

    // Ưu tiên căn đang trống (available) mới nhất lên đầu lưới Trang chủ
    const combined = deduped
      .sort((a, b) => {
        const aAvail = getApartmentAvailabilityStatus(a, nowMs).state === "available" ? 0 : 1;
        const bAvail = getApartmentAvailabilityStatus(b, nowMs).state === "available" ? 0 : 1;
        if (aAvail !== bAvail) return aAvail - bAvail;
        return getApartmentRecencySeconds(b) - getApartmentRecencySeconds(a);
      })
      .slice(0, 12);

    return cloneListingPage({
      apartments: combined,
      totalResults: home.totalResults,
      nextCursor: null,
    });
  },
  ["home-featured-apartments-v2"],
  { revalidate: LISTING_REVALIDATE, tags: [APARTMENTS_CACHE_TAG] },
);

/** Cache từng trang chủ (lọc mặc định). Count lấy từ getCachedHomeApartments — không đưa vào cache key. */
export const getCachedHomeApartmentsPage = unstable_cache(
  async (page: number, pageSize: number) => {
    const home = await getCachedHomeApartments();
    const result = await getApartments({
      page,
      limit: pageSize,
      sortBy: "newest",
      skipCount: true,
      totalHint: home.totalResults,
    });
    return cloneListingPage({
      ...result,
      apartments: result.apartments.map(toApartmentCardPayload),
      totalResults: home.totalResults,
    });
  },
  ["home-apartments-page-v6"],
  { revalidate: LISTING_REVALIDATE, tags: [APARTMENTS_CACHE_TAG] },
);

/** Cache listing công khai (tìm kiếm / landing quận). Key = args, không gồm totalHint. */
export const getCachedPublishedApartments = unstable_cache(
  async (
    queryText: string,
    district: string,
    priceRange: string,
    roomType: string,
    page: number,
    pageSize: number,
    sortBy: string,
    cursor: string,
    before: string,
    category = "",
    availability = "",
    tags = "",
  ) => {
    const result = await getApartments({
      query: queryText || undefined,
      district: district || undefined,
      category: category || undefined,
      priceRange: priceRange || undefined,
      roomType: roomType || undefined,
      availability: availability || undefined,
      tags: tags || undefined,
      page,
      limit: pageSize,
      sortBy: sortBy || undefined,
      cursor: cursor || undefined,
      before: before || undefined,
    });
    return cloneListingPage({
      ...result,
      apartments: result.apartments.map(toApartmentCardPayload),
    });
  },
  ["published-apartments-v7"],
  { revalidate: LISTING_REVALIDATE, tags: [APARTMENTS_CACHE_TAG] },
);

/**
 * Cache nhẹ dành riêng cho phân trang & nút "Xem thêm căn hộ" trên mobile:
 * - Bắt buộc `skipCount: true` (tránh gọi `getCountFromServer` lặp lại)
 * - Dùng `cursor` để luôn đọc đúng `pageSize` doc O(1) thay vì O(page * pageSize)
 * - Rút gọn qua `toApartmentCardPayload` để nhẹ hơn ~75-85% trên mạng di động.
 */
export const getCachedLoadMoreApartments = unstable_cache(
  async (
    queryText: string,
    district: string,
    priceRange: string,
    roomType: string,
    page: number,
    pageSize: number,
    sortBy: string,
    cursor: string,
    category = "",
    availability = "",
    tags = "",
  ) => {
    const result = await getApartments({
      query: queryText || undefined,
      district: district || undefined,
      category: category || undefined,
      priceRange: priceRange || undefined,
      roomType: roomType || undefined,
      availability: availability || undefined,
      tags: tags || undefined,
      page,
      limit: pageSize,
      sortBy: sortBy || "newest",
      cursor: cursor || undefined,
      skipCount: true,
    });
    return cloneListingPage({
      apartments: result.apartments.map(toApartmentCardPayload),
      totalResults: result.totalResults,
      nextCursor: result.nextCursor,
    });
  },
  ["apartments-load-more-v4"],
  { revalidate: LISTING_REVALIDATE, tags: [APARTMENTS_CACHE_TAG] },
);

export const getCachedFeaturedDistrictStats = unstable_cache(
  async () => {
    try {
      const pool = await getCachedPublicSearchPool();
      const byDistrict = new Map<string, number>();
      for (const entry of pool) {
        const d = entry.apt.district;
        if (d) byDistrict.set(d, (byDistrict.get(d) ?? 0) + 1);
      }
      return HOME_INNER_DISTRICTS.map((name) => ({
        name,
        count: byDistrict.get(name) ?? 0,
      }));
    } catch (err) {
      console.warn("getCachedFeaturedDistrictStats pool fallback:", err);
      return Promise.all(
        HOME_INNER_DISTRICTS.map(async (name) => {
          try {
            const snap = await adminDb
              .collection("apartments")
              .where("submissionStatus", "==", "published")
              .where("district", "==", name)
              .count()
              .get();
            return { name, count: snap.data().count };
          } catch {
            return { name, count: await getPublishedCountByDistrict(name) };
          }
        }),
      );
    }
  },
  ["featured-district-stats-v5"],
  { revalidate: LISTING_REVALIDATE, tags: [APARTMENTS_CACHE_TAG] },
);

/** Tính giá thuê trung vị theo loại căn (Studio, 1N1K, 2N1K) cho từng quận từ shared RAM pool (0 reads phụ). */
export const getCachedDistrictPricingStats = unstable_cache(
  async (district: string): Promise<DistrictRoomMedianStat[]> => {
    try {
      const pool = await getCachedPublicSearchPool();
      const rows = pool
        .filter((entry) => entry.apt.district === district)
        .map((entry) => ({
          roomType: typeof entry.apt.roomType === "string" ? entry.apt.roomType : "",
          price: typeof entry.apt.price === "number" ? entry.apt.price : 0,
          status:
            entry.apt.status === "rented"
              ? ("rented" as const)
              : ("available" as const),
          submissionStatus: "published" as const,
        }));
      return computeDistrictRoomMedians(rows);
    } catch (err) {
      console.warn(`getCachedDistrictPricingStats (${district}):`, err);
      return computeDistrictRoomMedians([]);
    }
  },
  ["district-pricing-medians-v2"],
  { revalidate: 21600, tags: [DISTRICT_STATS_CACHE_TAG] },
);

/** Thống kê số căn đang hiển thị công khai theo từng hạng mục (tính từ RAM pool, 0 Firestore reads phụ). */
export const getCachedPublishedCategoryCounts = unstable_cache(
  async (): Promise<Record<ApartmentCategory, number>> => {
    const counts = {
      serviced_apartment: 0,
      condo: 0,
      whole_house: 0,
      office: 0,
    } as Record<ApartmentCategory, number>;
    try {
      const pool = await getCachedPublicSearchPool();
      for (const entry of pool) {
        const cat = normalizeApartmentCategory(entry.apt.category);
        if (cat in counts) counts[cat] += 1;
      }
      return counts;
    } catch (err) {
      console.warn("getCachedPublishedCategoryCounts pool fallback:", err);
      const snaps = await Promise.all(
        APARTMENT_CATEGORIES.map((cat) =>
          getCountFromServer(
            query(
              apartmentsCollection,
              where("submissionStatus", "==", "published"),
              where("category", "==", cat.value),
            ),
          ),
        ),
      );
      APARTMENT_CATEGORIES.forEach((cat, idx) => {
        counts[cat.value] = snaps[idx]?.data().count ?? 0;
      });
      return counts;
    }
  },
  ["published-category-counts-v2"],
  { revalidate: LISTING_REVALIDATE, tags: [APARTMENTS_CACHE_TAG] },
);

export async function getApartmentById(id: string): Promise<Apartment | null> {
  if (!id || typeof id !== 'string') return null;
  try {
    const docRef = doc(firestore, "apartments", id);
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) return toApartment(docSnap);
  } catch (error) {
    console.error("Error fetching apartment by ID:", error);
  }
  return null;
}

async function resolvePublicApartmentWithGeo(apt: Apartment): Promise<Apartment> {
  const warm = peekWarmApartmentGeo(apt.id);
  if (warm.hit) {
    // RAM nóng (RuntimeOverlay / BaseSnapshot) đã phản ánh trạng thái mới nhất (kể cả khi đã xóa geo = null):
    // dùng trực tiếp warm.geo, không kéo lại root.geo cũ và không phát sinh Firestore read phụ.
    return { ...apt, geo: warm.geo };
  }

  const legacyRootGeo = extractApartmentGeo(apt.geo);
  if (legacyRootGeo) {
    return { ...apt, geo: legacyRootGeo };
  }

  // RAM lạnh và root doc không còn `geo` (doc mới Pha 1 hoặc doc chưa có tọa độ):
  // fallback đọc đúng 1 doc `private/contact`, an toàn không throw nếu thiếu doc/field.
  try {
    const contactSnap = await adminDb
      .doc(`apartments/${apt.id}/private/contact`)
      .get();
    const contactGeo = contactSnap?.exists
      ? extractApartmentGeo(contactSnap.data()?.geo) ?? null
      : null;
    return { ...apt, geo: contactGeo };
  } catch (error) {
    console.warn(
      `[getPublicApartment] private/contact geo fallback failed (${apt.id}):`,
      error instanceof Error ? error.message : error,
    );
    return { ...apt, geo: null };
  }
}

/**
 * Đọc căn hộ công khai qua Admin SDK (SSR/ISR):
 * - Chỉ trả về tin có `submissionStatus === 'published'`.
 * - Luôn lọc qua `toPublicApartment` để không lộ PII và luôn làm lệch `geo` bằng HMAC.
 * - KHÔNG nuốt lỗi hạ tầng (quota/timeout/kết nối) để Next.js ra error.tsx (HTTP 500) thay vì cache 404.
 */
export async function getPublicApartmentById(id: string): Promise<Apartment | null> {
  if (typeof id !== "string") return null;
  const trimmedId = id.trim();
  if (!trimmedId) return null;

  const docSnap = await adminDb.collection("apartments").doc(trimmedId).get();
  if (!docSnap.exists) return null;

  const apt = toApartment(docSnap);
  if (apt.submissionStatus !== "published") return null;

  const aptWithGeo = await resolvePublicApartmentWithGeo(apt);
  return toPublicApartment(aptWithGeo);
}

/**
 * Tra cứu căn hộ công khai theo `publicNumber` qua Admin SDK (single-field index mặc định).
 * Chỉ trả về tin `published` và đã lọc PII; lỗi hạ tầng throw ra error.tsx (HTTP 500).
 */
export async function getPublicApartmentByPublicNumber(
  publicNumber: number,
): Promise<Apartment | null> {
  if (!Number.isSafeInteger(publicNumber) || publicNumber <= 0) return null;

  const snap = await adminDb
    .collection("apartments")
    .where("publicNumber", "==", publicNumber)
    .limit(5)
    .get();

  for (const docSnap of snap.docs) {
    const apt = toApartment(docSnap);
    if (apt.submissionStatus === "published") {
      const aptWithGeo = await resolvePublicApartmentWithGeo(apt);
      return toPublicApartment(aptWithGeo);
    }
  }

  return null;
}

export async function createApartment(data: Omit<Apartment, "id">): Promise<Apartment> {
  const docRef = await addDoc(apartmentsCollection, data);
  const newDoc = await getDoc(docRef);
  return toApartment(newDoc);
}

export async function updateApartment(id: string, data: Partial<Omit<Apartment, "id">>): Promise<Apartment> {
  const docRef = doc(firestore, "apartments", id);
  await updateDoc(docRef, data);
  const updatedDoc = await getDoc(docRef);
  return toApartment(updatedDoc);
}

export async function deleteApartment(id: string): Promise<void> {
  const docRef = doc(firestore, "apartments", id);
  await deleteDoc(docRef);
}

export async function addFavorite(userId: string, apartmentId: string) {
  try {
    const favoriteRef = doc(usersCollection, userId, "favorites", apartmentId);
    const userRef = doc(firestore, "users", userId);
    await setDoc(favoriteRef, { addedAt: Timestamp.now() });
    await setDoc(userRef, { favorites: arrayUnion(apartmentId) }, { merge: true });
  } catch (error) {
    console.error("addFavorite:", error);
    throw error;
  }
}

export async function removeFavorite(userId: string, apartmentId: string) {
  try {
    const favoriteRef = doc(usersCollection, userId, "favorites", apartmentId);
    const userRef = doc(firestore, "users", userId);
    await deleteDoc(favoriteRef);
    await setDoc(userRef, { favorites: arrayRemove(apartmentId) }, { merge: true });
  } catch (error) {
    console.error("removeFavorite:", error);
    throw error;
  }
}

export async function isApartmentFavorited(userId: string, apartmentId: string): Promise<boolean> {
  try {
    const favoriteRef = doc(usersCollection, userId, "favorites", apartmentId);
    const docSnap = await getDoc(favoriteRef);
    if (docSnap.exists()) return true;
    const userSnap = await getDoc(doc(firestore, "users", userId));
    return normalizeFavoriteIds(userSnap.data()?.favorites).includes(apartmentId);
  } catch (error) {
    console.error("isApartmentFavorited:", error);
    return false;
  }
}

export async function getFavoriteApartments(userId: string): Promise<Favorite[]> {
  if (!userId) return [];
  try {
    const favoritesCol = collection(usersCollection, userId, "favorites");
    const q = query(favoritesCol, orderBy("addedAt", "desc"));
    const snapshot = await getDocs(q);
    const fromSub = snapshot.docs.map(toFavorite);
    const userSnap = await getDoc(doc(firestore, "users", userId));
    const mergedIds = mergeFavoriteIds(
      userSnap.data()?.favorites,
      fromSub.map((fav) => fav.id),
    );
    const addedAtById = new Map(fromSub.map((fav) => [fav.id, fav.addedAt]));
    return mergedIds.map((id) => ({
      id,
      addedAt: addedAtById.get(id) ?? { seconds: 0, nanoseconds: 0 },
    }));
  } catch (error) {
    console.error("getFavoriteApartments:", error);
    return [];
  }
}

export async function getFullFavoriteApartments(userId: string): Promise<Apartment[]> {
  if (!userId) return [];
  const favoriteIds = await getFavoriteApartments(userId);
  if (favoriteIds.length === 0) return [];
  const apartmentPromises = favoriteIds.map(fav => getApartmentById(fav.id));
  const apartments = await Promise.all(apartmentPromises);
  return apartments.filter((apt): apt is Apartment => apt !== null);
}

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  if (!userId) return null;
  const userRef = doc(firestore, "users", userId);
  const docSnap = await getDoc(userRef);
  if (docSnap.exists()) {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      email: data.email,
      displayName: data.displayName,
      phoneNumber: data.phoneNumber,
      address: data.address,
      createdAt: data.createdAt,
    };
  }
  return null;
}

export async function updateUserProfile(userId: string, data: Partial<Omit<UserProfile, "id" | "email" | "createdAt">>) {
  const userRef = doc(firestore, "users", userId);
  return await updateDoc(userRef, data);
}

export async function getRelatedApartments(currentApartment: Apartment): Promise<Apartment[]> {
  if (!currentApartment || !currentApartment.district) return [];

  try {
    // Đọc bằng Admin SDK để tránh lỗi rules trên SSR; vẫn bắt buộc lọc submissionStatus == published.
    const snapshot = await adminDb
      .collection("apartments")
      .where("submissionStatus", "==", "published")
      .where("district", "==", currentApartment.district)
      .limit(24)
      .get();
    const fetched: Apartment[] = [];

    snapshot.forEach((docSnap) => {
      if (docSnap.id === currentApartment.id) return;
      const apt = toApartment(docSnap);
      if (apt.submissionStatus && apt.submissionStatus !== "published") return;
      fetched.push(apt);
    });

    const isRented = (apt: Apartment) =>
      apt.status === "rented" ||
      getApartmentAvailabilityStatus(apt).state === "rented";

    const currentPrice = Number(currentApartment.price) || 0;
    const nonRentedAll = fetched.filter((apt) => !isRented(apt));

    const filterWithinRatio = (
      pool: Apartment[],
      ratio: number,
    ): Apartment[] => {
      if (currentPrice <= 0) return pool;
      const tolerance = currentPrice * ratio;
      return pool.filter(
        (apt) => Math.abs(apt.price - currentPrice) <= tolerance,
      );
    };

    const strict15Pool = filterWithinRatio(nonRentedAll, 0.15);
    let candidatePool = strict15Pool;

    if (candidatePool.length < 4) {
      candidatePool = filterWithinRatio(nonRentedAll, 0.3);
    }
    if (candidatePool.length < 4) {
      candidatePool = filterWithinRatio(nonRentedAll, 0.45);
    }
    if (candidatePool.length < 4) {
      candidatePool = nonRentedAll;
    }
    if (candidatePool.length < 2) {
      candidatePool = fetched;
    }

    const strictPriceLimit =
      currentPrice > 0 ? Math.max(currentPrice * 0.15, 1) : 3;
    const scoreLimit = currentPrice > 0 ? Math.max(currentPrice * 0.45, 3) : 3;

    const scored = candidatePool.map((apt) => {
      let score = 0;

      const priceDiff = Math.abs(apt.price - currentPrice);
      if (currentPrice <= 0 || priceDiff <= strictPriceLimit) {
        score += 4;
      }

      if (apt.roomType === currentApartment.roomType) score += 5;

      const priceScore = Math.max(0, 3 - (priceDiff / scoreLimit) * 3);
      score += priceScore;

      return { ...apt, score, rented: isRented(apt) };
    });

    scored.sort(
      (a, b) => Number(a.rented) - Number(b.rented) || b.score - a.score,
    );

    const result = scored.slice(0, 6).map((apt) => {
      const { score: _score, rented: _rented, ...rest } = apt;
      return rest as Apartment;
    });

    return result;

  } catch (error) {
    console.error("Lỗi khi tìm căn hộ gợi ý:", error);
    return [];
  }
}

export interface InternalMapPinsOptions {
  query?: string;
  /** @deprecated Dùng `districts`. Giữ tương thích ngược. */
  district?: string;
  districts?: string[];
  category?: string;
  priceRange?: string;
  roomType?: string;
  availability?: string;
  tags?: string | string[];
}

export async function getInternalMapPins(
  options: InternalMapPinsOptions = {},
): Promise<{ pins: MapApartmentPin[]; totalWithCoords: number }> {
  const {
    query: searchQuery,
    district,
    districts,
    category,
    priceRange,
    roomType,
    availability,
    tags,
  } = options;

  const snapshot = await loadApartmentBaseSnapshotSingleflight({
    reason: "internal_map_pins_query",
  });
  const overlayMap = getRuntimeOverlaySnapshot();
  const pool: PublicSearchPoolEntry[] = [];
  for (const record of snapshot.items) {
    const resolved = applyOverlayToRecord(record, overlayMap.get(record.id), {
      forPublic: true,
    });
    if (!resolved) continue;
    pool.push({
      apt: resolved.apt,
      rawTitle: resolved.rawTitle,
      address: resolved.address,
      sourceCode: resolved.sourceCode,
      commission: resolved.commission,
    });
  }
  const nowMs = Date.now();

  const districtArray = parseDistrictParam([
    ...(districts ?? []),
    ...(district ? [district] : []),
  ]);
  const districtSet = districtArray.length > 0 ? new Set(districtArray) : null;
  const roomTypeArray =
    roomType && roomType !== "all"
      ? roomType.split(",").map((r) => r.trim()).filter(Boolean)
      : [];
  const categoryArray =
    category && category !== "all"
      ? category.split(",").map((c) => c.trim()).filter(Boolean)
      : [];
  const parsedPriceRange =
    priceRange && priceRange !== "all" ? parsePriceRange(priceRange) : null;
  const availabilityFilter = normalizeAvailabilityFilter(availability);
  const tagsArray = (
    Array.isArray(tags)
      ? tags
      : typeof tags === "string"
        ? tags.split(",")
        : []
  )
    .map((t) => t.trim())
    .filter((t) => t && t !== "all");

  const trimmedQuery = searchQuery?.trim() || "";
  const numericCode = /^(?:HR[- ]?|#)0*(\d{1,12})$/i.exec(trimmedQuery)?.[1];
  const publicCodeId = /^HR-([A-Za-z0-9_-]{1,128})$/i.exec(trimmedQuery)?.[1];
  const searchPlan =
    trimmedQuery && !numericCode && !publicCodeId
      ? planApartmentTextSearch(trimmedQuery)
      : null;

  const pins: MapApartmentPin[] = [];

  for (const entry of pool) {
    const { apt } = entry;
    if (!isPreciseInternalGeo(apt.geo, apt.district)) continue;

    if (districtSet && !districtSet.has(apt.district)) {
      continue;
    }
    if (roomTypeArray.length > 0 && !roomTypeArray.includes(apt.roomType)) {
      continue;
    }
    if (
      categoryArray.length > 0 &&
      !categoryArray.includes(normalizeApartmentCategory(apt.category))
    ) {
      continue;
    }
    if (parsedPriceRange && !isPriceInRange(apt.price, parsedPriceRange)) {
      continue;
    }
    if (!matchesAvailabilityFilter(apt, availabilityFilter, nowMs)) {
      continue;
    }
    if (
      tagsArray.length > 0 &&
      !tagsArray.every(
        (tag) => Array.isArray(apt.tags) && apt.tags.includes(tag as FeatureTag),
      )
    ) {
      continue;
    }

    if (numericCode) {
      if (apt.publicNumber !== Number(numericCode)) continue;
    } else if (publicCodeId) {
      if (apt.id !== publicCodeId) continue;
    } else if (searchPlan) {
      const score = scoreApartmentSearchMatch(
        {
          ...apt,
          title: entry.rawTitle || apt.title,
          address: entry.address,
          sourceCode: entry.sourceCode || undefined,
          landlordPhoneNumber: undefined,
        },
        searchPlan.meaningfulTokens,
        entry.rawTitle && entry.rawTitle !== apt.title ? [apt.title] : [],
        searchPlan.normalizedPhrase,
        searchPlan.rawQuery,
      );
      if (score <= 0) continue;
    }

    const updatedAt = getApartmentRecencySeconds(apt) * 1000;
    const createdAt = (apt.createdAt?.seconds ?? 0) * 1000 || undefined;
    const availabilityCheckedAt = apt.availabilityCheckedAt || undefined;
    const expectedAvailableDate = apt.expectedAvailableDate || undefined;
    const manualUnconfirmed = apt.manualUnconfirmed ? true : undefined;
    const status = apt.status || "available";
    const resolvedStatus = resolveMapPinStatus(
      {
        status,
        availabilityCheckedAt,
        expectedAvailableDate,
        manualUnconfirmed,
        updatedAt,
        createdAt,
      },
      nowMs,
    );

    pins.push({
      id: apt.id,
      slug: buildApartmentSlug(apt),
      lat: apt.geo!.lat,
      lng: apt.geo!.lng,
      price: apt.price || 0,
      district: apt.district || "",
      address: entry.address || entry.rawTitle || apt.title || "Căn hộ cho thuê",
      sourceCode: entry.sourceCode || "",
      commission: entry.commission ?? null,
      area: Number.isFinite(apt.area) ? apt.area : 0,
      roomType: apt.roomType || "",
      category: apt.category || "serviced_apartment",
      status,
      availabilityCheckedAt,
      expectedAvailableDate,
      manualUnconfirmed,
      createdAt,
      statusLabel: resolvedStatus.statusLabel,
      statusTone: resolvedStatus.statusTone,
      publicCode: getPublicListingCode(apt.id, apt.publicNumber),
      thumbnail: apt.imageUrls?.[0] || "",
      updatedAt,
    });
  }

  return { pins, totalWithCoords: pins.length };
}

const INTERNAL_MAP_PINS_REVALIDATE = 43200; // 12 giờ
const INTERNAL_MAP_PINS_RAM_TTL_MS = INTERNAL_MAP_PINS_REVALIDATE * 1000;
const UNSTABLE_CACHE_SAFE_MAX_BYTES = 1_800_000; // dưới ngưỡng 2MB của Next.js Data Cache

export interface InternalMapPinsSnapshot {
  version: string;
  total: number;
  generatedAt: number;
  pins: MapApartmentPin[];
}

interface CachedGzippedMapPinsEntry {
  version: string;
  total: number;
  generatedAt: number;
  gzipBase64: string;
  oversized: boolean;
}

// SINGLE-INSTANCE ONLY (maxInstances: 1)
const globalInternalMapPinsStore = globalThis as typeof globalThis & {
  __hrInternalMapPinsRamFallback?:
    | (InternalMapPinsSnapshot & { fetchedAt: number })
    | null;
  __hrInternalMapPinsDecoded?: InternalMapPinsSnapshot | null;
};

async function buildInternalMapPinsSnapshot(): Promise<InternalMapPinsSnapshot> {
  const startedAt = Date.now();
  const base = await loadApartmentBaseSnapshotSingleflight({
    reason: "internal_map_pins",
  });

  const pins: MapApartmentPin[] = [];
  let maxUpdatedAt = 0;

  for (const record of base.items) {
    if (!record.isPublished) continue;
    const { apt } = record;
    if (!isPreciseInternalGeo(apt.geo, apt.district)) continue;

    const updatedAt = getApartmentRecencySeconds(apt) * 1000;
    if (updatedAt > maxUpdatedAt) maxUpdatedAt = updatedAt;

    const createdAt = (apt.createdAt?.seconds ?? 0) * 1000 || undefined;
    const availabilityCheckedAt = apt.availabilityCheckedAt || undefined;
    const expectedAvailableDate = apt.expectedAvailableDate || undefined;
    const manualUnconfirmed = apt.manualUnconfirmed ? true : undefined;
    const status = apt.status || "available";
    const resolvedStatus = resolveMapPinStatus(
      {
        status,
        availabilityCheckedAt,
        expectedAvailableDate,
        manualUnconfirmed,
        updatedAt,
        createdAt,
      },
      startedAt,
    );

    pins.push({
      id: apt.id,
      slug: buildApartmentSlug(apt),
      lat: apt.geo!.lat,
      lng: apt.geo!.lng,
      price: apt.price || 0,
      district: apt.district || "",
      roomType: apt.roomType || "",
      category: normalizeApartmentCategory(apt.category),
      status,
      area: Number.isFinite(apt.area) ? apt.area : 0,
      address: record.address || record.rawTitle || apt.title || "Căn hộ cho thuê",
      sourceCode: record.sourceCode || "",
      commission: record.commission ?? null,
      publicCode: getPublicListingCode(apt.id, apt.publicNumber),
      thumbnail: apt.imageUrls?.[0] || "",
      updatedAt,
      availabilityCheckedAt,
      expectedAvailableDate,
      manualUnconfirmed,
      createdAt,
      statusLabel: resolvedStatus.statusLabel,
      statusTone: resolvedStatus.statusTone,
    });
  }

  const generatedAt = Date.now();
  const version = `${generatedAt}-${pins.length}-${maxUpdatedAt}`;
  console.info(
    `[hr-cache-load] ${JSON.stringify({
      source: "internal_map_pins_build",
      reason: "snapshot_projection",
      docsRead: 0,
      privateDocsRead: 0,
      pinCount: pins.length,
      ms: generatedAt - startedAt,
    })}`,
  );
  return { version, total: pins.length, generatedAt, pins };
}

const getCachedInternalMapPinsGzipped = unstable_cache(
  async (): Promise<CachedGzippedMapPinsEntry> => {
    const startedAt = Date.now();
    const genBefore = getApartmentSnapshotGeneration();
    const snapshot = await buildInternalMapPinsSnapshot();
    const rawJson = JSON.stringify(snapshot.pins);
    const rawBytes = Buffer.byteLength(rawJson, "utf8");
    const gzipBase64 = gzipSync(rawJson).toString("base64");
    const gzipBase64Bytes = Buffer.byteLength(gzipBase64, "utf8");

    console.info(
      `[hr-cache-load] ${JSON.stringify({
        source: "internal_map_pins_gzip",
        reason: "unstable_cache_miss",
        docsRead: 0,
        privateDocsRead: 0,
        rawBytes,
        gzipBase64Bytes,
        ms: Date.now() - startedAt,
      })}`,
    );

    if (gzipBase64Bytes >= UNSTABLE_CACHE_SAFE_MAX_BYTES) {
      console.warn(
        `[hr-cache-load] internal-map-pins-v3 approaching/exceeding 1.8MB Data Cache limit (${gzipBase64Bytes} bytes)`,
      );
      if (genBefore === getApartmentSnapshotGeneration()) {
        globalInternalMapPinsStore.__hrInternalMapPinsRamFallback = {
          ...snapshot,
          fetchedAt: Date.now(),
        };
      }
      return {
        version: snapshot.version,
        total: snapshot.total,
        generatedAt: snapshot.generatedAt,
        gzipBase64: "",
        oversized: true,
      };
    }

    return {
      version: snapshot.version,
      total: snapshot.total,
      generatedAt: snapshot.generatedAt,
      gzipBase64,
      oversized: false,
    };
  },
  ["internal-map-pins-v3"],
  {
    revalidate: INTERNAL_MAP_PINS_REVALIDATE,
    tags: [MAP_PINS_CACHE_TAG],
  },
);

function withOverlayMapPins(snapshot: InternalMapPinsSnapshot): InternalMapPinsSnapshot {
  const overlayMap = getRuntimeOverlaySnapshot();
  if (overlayMap.size === 0) return snapshot;
  const pins = applyOverlayToMapPins(snapshot.pins, overlayMap);
  const ovVer = getOverlayVersion();
  return {
    version: `${snapshot.version}-ov${ovVer}`,
    total: pins.length,
    generatedAt: snapshot.generatedAt,
    pins,
  };
}

export async function getCachedInternalMapPinsPayload(): Promise<InternalMapPinsSnapshot> {
  const ramFallback = globalInternalMapPinsStore.__hrInternalMapPinsRamFallback;
  if (
    ramFallback &&
    Date.now() - ramFallback.fetchedAt < INTERNAL_MAP_PINS_RAM_TTL_MS
  ) {
    return withOverlayMapPins({
      version: ramFallback.version,
      total: ramFallback.total,
      generatedAt: ramFallback.generatedAt,
      pins: ramFallback.pins,
    });
  }

  const cached = await getCachedInternalMapPinsGzipped();
  if (cached.oversized) {
    const freshRam = globalInternalMapPinsStore.__hrInternalMapPinsRamFallback;
    if (
      freshRam &&
      Date.now() - freshRam.fetchedAt < INTERNAL_MAP_PINS_RAM_TTL_MS
    ) {
      return withOverlayMapPins({
        version: freshRam.version,
        total: freshRam.total,
        generatedAt: freshRam.generatedAt,
        pins: freshRam.pins,
      });
    }
    const genBefore = getApartmentSnapshotGeneration();
    const rebuilt = await buildInternalMapPinsSnapshot();
    if (genBefore === getApartmentSnapshotGeneration()) {
      globalInternalMapPinsStore.__hrInternalMapPinsRamFallback = {
        ...rebuilt,
        fetchedAt: Date.now(),
      };
    }
    return withOverlayMapPins(rebuilt);
  }

  const decoded = globalInternalMapPinsStore.__hrInternalMapPinsDecoded;
  if (decoded && decoded.version === cached.version) {
    return withOverlayMapPins(decoded);
  }

  const pins = JSON.parse(
    gunzipSync(Buffer.from(cached.gzipBase64, "base64")).toString("utf8"),
  ) as MapApartmentPin[];
  const snapshot: InternalMapPinsSnapshot = {
    version: cached.version,
    total: cached.total,
    generatedAt: cached.generatedAt,
    pins,
  };
  globalInternalMapPinsStore.__hrInternalMapPinsDecoded = snapshot;
  return withOverlayMapPins(snapshot);
}
