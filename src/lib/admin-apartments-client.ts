"use client";

import {
  collection,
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
import { isMissingLeaseTerms } from "@/lib/lease-terms-extractor";
import { matchesAllSearchTokens, planApartmentTextSearch } from "@/lib/utils";
import type { Apartment, ApartmentCategory } from "@/lib/types";

const COLLECTION = "apartments";
export const ADMIN_APARTMENTS_PAGE_SIZE = 12;

export type AdminCategoryFilter =
  | "all"
  | ApartmentCategory
  | "missing_code"
  | "unlabeled"
  | "missing_lease_terms";

export type AdminSortOption =
  | "newest"
  | "price-asc"
  | "price-desc"
  | "source-asc"
  | "available-first";

const VALID_CATEGORY_SET = new Set<string>(
  APARTMENT_CATEGORIES.map((item) => item.value),
);

function mapApartment(docSnap: { id: string; data: () => unknown }): Apartment {
  return { id: docSnap.id, ...(docSnap.data() as object) } as Apartment;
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

function sortAdminApartments(
  items: Apartment[],
  sortBy: AdminSortOption,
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
      const aRented = a.status === "rented" ? 1 : 0;
      const bRented = b.status === "rented" ? 1 : 0;
      if (aRented !== bRented) return aRented - bRented;
    }
    return (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0);
  });
  return copy;
}

async function firstWhereEqual(
  field: "sourceCode" | "landlordPhoneNumber" | "publicNumber",
  value: string | number,
): Promise<Apartment | null> {
  const snap = await getDocs(
    query(apartmentsCol(), where(field, "==", value), limit(1)),
  );
  if (snap.empty) return null;
  return mapApartment(snap.docs[0]);
}

async function findExactAdminApartment(
  raw: string,
): Promise<Apartment | null> {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^[A-Za-z0-9]{16,}$/.test(trimmed)) {
    const snap = await getDoc(doc(db, COLLECTION, trimmed));
    if (snap.exists()) return mapApartment(snap);
  }

  const lookups: Array<Promise<Apartment | null>> = [
    firstWhereEqual("sourceCode", trimmed),
  ];

  const hrMatch = /^(?:HR[- ]?|#)0*(\d{1,12})$/i.exec(trimmed);
  if (hrMatch) {
    lookups.push(firstWhereEqual("publicNumber", Number(hrMatch[1])));
  }

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length >= 8) {
    lookups.push(firstWhereEqual("landlordPhoneNumber", trimmed));
    if (digits !== trimmed) {
      lookups.push(firstWhereEqual("landlordPhoneNumber", digits));
    }
  }

  const found = await Promise.all(lookups);
  return found.find((item): item is Apartment => item !== null) ?? null;
}

export async function getAdminApartmentCounts(): Promise<{
  total: number;
  published: number;
  pushRequested: number;
  error?: string;
}> {
  try {
    const col = apartmentsCol();
    const [allSnap, publishedSnap, pushSnap] = await Promise.all([
      getCountFromServer(col),
      getCountFromServer(
        query(col, where("submissionStatus", "==", "published")),
      ),
      getCountFromServer(query(col, where("isPushRequested", "==", true))),
    ]);
    return {
      total: allSnap.data().count,
      published: publishedSnap.data().count,
      pushRequested: pushSnap.data().count,
    };
  } catch (error) {
    console.error("getAdminApartmentCounts:", error);
    return {
      total: 0,
      published: 0,
      pushRequested: 0,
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
  const sortBy = options.sortBy ?? "newest";
  const cursorId = options.cursorId ?? null;

  try {
    if (
      searchQuery &&
      !cursorId &&
      !pushRequestedOnly &&
      categoryFilter === "all"
    ) {
      const exact = await findExactAdminApartment(searchQuery);
      if (exact) {
        return { apartments: [exact], nextCursorId: null, total: 1 };
      }
    }

    const col = apartmentsCol();
    const plan = searchQuery ? planApartmentTextSearch(searchQuery) : null;

    // Nhánh 1: Hàng chờ đẩy từ chủ nhà
    if (pushRequestedOnly) {
      const snap = await getDocs(
        query(col, where("isPushRequested", "==", true), limit(120)),
      );
      let items = snap.docs
        .map(mapApartment)
        .filter((apt) => matchesAdminCategoryFilter(apt, categoryFilter));
      if (plan) {
        items = items.filter((apt) =>
          matchesAllSearchTokens(apt, plan.meaningfulTokens, [
            apt.landlordPhoneNumber,
          ]),
        );
      }
      items = sortAdminApartments(items, sortBy);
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
    const canUseNativeCursorQuery =
      !plan &&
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

      const apartments = pageSnap.docs.map(mapApartment);
      const last = pageSnap.docs[pageSnap.docs.length - 1];
      return {
        apartments,
        nextCursorId:
          last && pageSnap.docs.length === pageSize ? last.id : null,
        total: countSnap ? countSnap.data().count : 0,
      };
    }

    // Nhánh 3: tìm từ khóa, lọc thiếu mã / chưa gán nhãn / thiếu chi phí, hoặc sắp xếp theo mã ID / trạng thái
    const baseQuery = plan
      ? query(
          col,
          where("searchKeywords", "array-contains", plan.firestoreValue),
          orderBy("createdAt", "desc"),
          limit(500),
        )
      : query(col, orderBy("createdAt", "desc"), limit(500));

    const snap = await getDocs(baseQuery);
    let items = snap.docs.map(mapApartment);

    // Nếu tìm bằng anchor token ít kết quả (vd gõ số nhà, prefix, mã HR), quét rộng thêm
    if (plan && items.length < 3) {
      const broadSnap = await getDocs(
        query(col, orderBy("createdAt", "desc"), limit(500)),
      );
      const byId = new Map<string, Apartment>();
      for (const apt of items) byId.set(apt.id, apt);
      for (const d of broadSnap.docs) {
        if (!byId.has(d.id)) byId.set(d.id, mapApartment(d));
      }
      items = [...byId.values()];
    }

    if (plan) {
      items = items.filter((apt) =>
        matchesAllSearchTokens(apt, plan.meaningfulTokens, [
          apt.landlordPhoneNumber,
        ]),
      );
    }
    items = items.filter((apt) =>
      matchesAdminCategoryFilter(apt, categoryFilter),
    );
    items = sortAdminApartments(items, sortBy);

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
