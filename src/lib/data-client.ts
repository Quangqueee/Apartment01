
'use client';

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  Query,
  DocumentData,
} from "firebase/firestore";
import { getFirestore } from "firebase/firestore";
import { initializeFirebase } from "@/firebase";
import { Apartment, UserProfile } from "./types";
import { toApartment } from "./apartment-doc-mapper";
import { mergeApartmentPrivateDocs } from "./apartment-pii";
import { matchesApartmentSearch } from "./utils";
import { isPriceInRange, parsePriceRange } from "./price-range";
import { mergeFavoriteIds } from "./favorites";


// Initialize Firebase on the client
const { auth, firestore } = initializeFirebase();
const apartmentsCollection = collection(firestore, "apartments");
const usersCollection = collection(firestore, "users");

const ROLE_CACHE_TTL_MS = 30_000;
let cachedRoleEntry: { uid: string; role: string | null; fetchedAt: number } | null = null;
let pendingRoleFetch: { uid: string; promise: Promise<string | null> } | null = null;

export async function getCurrentClientUserRole(
  explicitRole?: string | null,
): Promise<{ uid: string | null; role: string | null }> {
  const uid = auth.currentUser?.uid ?? null;
  if (!uid) {
    cachedRoleEntry = null;
    pendingRoleFetch = null;
    return { uid: null, role: null };
  }
  if (typeof explicitRole === "string" && explicitRole.trim()) {
    const normalized = explicitRole.trim();
    cachedRoleEntry = { uid, role: normalized, fetchedAt: Date.now() };
    return { uid, role: normalized };
  }
  const now = Date.now();
  if (
    cachedRoleEntry &&
    cachedRoleEntry.uid === uid &&
    now - cachedRoleEntry.fetchedAt < ROLE_CACHE_TTL_MS
  ) {
    return { uid, role: cachedRoleEntry.role };
  }
  if (pendingRoleFetch && pendingRoleFetch.uid === uid) {
    const role = await pendingRoleFetch.promise;
    return { uid, role };
  }
  const promise = getDoc(doc(usersCollection, uid))
    .then((snap) => {
      const r = snap.exists() ? (snap.data()?.role as unknown) : null;
      const role = typeof r === "string" && r.trim() ? r.trim() : null;
      cachedRoleEntry = { uid, role, fetchedAt: Date.now() };
      return role;
    })
    .catch(() => null)
    .finally(() => {
      if (pendingRoleFetch?.uid === uid) {
        pendingRoleFetch = null;
      }
    });
  pendingRoleFetch = { uid, promise };
  const role = await promise;
  return { uid, role };
}

async function hydrateSingleApartmentWithPrivate(
  apt: Apartment,
  access: { uid: string | null; role: string | null },
): Promise<Apartment> {
  if (!access.uid) return apt;
  const isAdmin = access.role === "admin" || access.role === "director";
  const isCtvOrAgent =
    access.role === "collaborator" || access.role === "agent";
  const isOwnerLandlord = Boolean(
    apt.landlordId && apt.landlordId === access.uid,
  );
  const canReadContact = isAdmin || isOwnerLandlord;
  const canReadStaff =
    isAdmin || (isCtvOrAgent && apt.submissionStatus === "published");

  if (!canReadContact && !canReadStaff) return apt;

  const [contactSnap, staffSnap] = await Promise.all([
    canReadContact
      ? getDoc(doc(firestore, "apartments", apt.id, "private", "contact")).catch(
          () => null,
        )
      : Promise.resolve(null),
    canReadStaff
      ? getDoc(doc(firestore, "apartments", apt.id, "private", "staff")).catch(
          () => null,
        )
      : Promise.resolve(null),
  ]);

  const hasContactDoc =
    typeof contactSnap?.exists === "function"
      ? contactSnap.exists()
      : Boolean(contactSnap?.exists);
  const rawContactData = hasContactDoc
    ? (contactSnap?.data() as Record<string, unknown>)
    : null;
  const contactData =
    rawContactData && !isAdmin
      ? (() => {
          const { inventorySheetUrl: _hidden, ...rest } = rawContactData;
          return rest;
        })()
      : rawContactData;

  const hasStaffDoc =
    typeof staffSnap?.exists === "function"
      ? staffSnap.exists()
      : Boolean(staffSnap?.exists);

  return mergeApartmentPrivateDocs(
    apt,
    contactData,
    hasStaffDoc
      ? (staffSnap?.data() as Record<string, unknown>)
      : null,
  );
}

export async function hydrateApartmentsWithPrivateClient(
  apartments: Apartment[],
  options?: { role?: string | null },
): Promise<Apartment[]> {
  if (apartments.length === 0) return [];
  const access = await getCurrentClientUserRole(options?.role);
  if (!access.uid) return apartments;

  const hydrated: Apartment[] = [];
  const CHUNK_SIZE = 20;
  for (let i = 0; i < apartments.length; i += CHUNK_SIZE) {
    const chunk = apartments.slice(i, i + CHUNK_SIZE);
    const results = await Promise.all(
      chunk.map((apt) => hydrateSingleApartmentWithPrivate(apt, access)),
    );
    hydrated.push(...results);
  }
  return hydrated;
}

// This function is intended to run on the client side.
export async function getApartmentById(
  id: string,
  options?: { role?: string | null },
): Promise<Apartment | null> {
  if (!id) return null;
  const docRef = doc(firestore, "apartments", id);
  try {
    const docSnap = await getDoc(docRef);
    if (docSnap.exists()) {
      const baseApt = toApartment(docSnap);
      const access = await getCurrentClientUserRole(options?.role);
      return await hydrateSingleApartmentWithPrivate(baseApt, access);
    }
    return null;
  } catch (error) {
    console.error("Error fetching apartment client-side:", error);
    // In case of permissions errors, it might be better to fail silently
    // or handle it in the UI layer.
    return null;
  }
}

// Client-side version of getApartments for the admin dashboard
export async function getApartments(
  options: {
    query?: string;
    district?: string;
    priceRange?: string;
    roomType?: string;
    page?: number;
    limit?: number;
    sortBy?: string;
    searchBy?: "title" | "sourceCode" | "sourceCodeOrAddress" | "titleOrSourceCode";
    landlordId?: string;
    role?: string | null;
  } = {}
) {
  const {
    query: searchQuery,
    district,
    priceRange,
    roomType,
    page = 1,
    limit: pageSize = 1000, // Default to a large number for admin
    sortBy = "newest",
    searchBy = "sourceCodeOrAddress",
    landlordId,
    role,
  } = options;

  let baseQuery: Query = apartmentsCollection;
  const whereClauses = [];

  // --- Build Where Clauses (excluding price) ---
  if (landlordId) {
    whereClauses.push(where("landlordId", "==", landlordId));
  }
  if (district) {
    whereClauses.push(where("district", "==", district));
  }
  if (roomType) {
    whereClauses.push(where("roomType", "==", roomType));
  }

  if (whereClauses.length > 0) {
    baseQuery = query(baseQuery, ...whereClauses);
  }

  // Initial fetch from Firestore
  const querySnapshot = await getDocs(baseQuery);
  let allMatchingApartments = await hydrateApartmentsWithPrivateClient(
    querySnapshot.docs.map(toApartment),
    { role },
  );

  // --- Client-side Price Filtering with rounding logic ---
  if (priceRange) {
    const parsedRange = parsePriceRange(priceRange);
    allMatchingApartments = allMatchingApartments.filter((apt) =>
      isPriceInRange(apt.price, parsedRange)
    );
  }

  // --- Client-side Text Search linh hoạt ---
  if (searchQuery) {
    allMatchingApartments = allMatchingApartments.filter((apt) =>
      matchesApartmentSearch(apt, searchQuery),
    );
  }
  // --- Client-side Sorting ---
  if (sortBy === 'price-asc') {
    allMatchingApartments.sort((a, b) => a.price - b.price);
  } else if (sortBy === 'price-desc') {
    allMatchingApartments.sort((a, b) => b.price - a.price);
  } else { // 'newest' or default
    allMatchingApartments.sort((a, b) => {
      const dateA = a.updatedAt.seconds > 0 ? a.updatedAt : a.createdAt;
      const dateB = b.updatedAt.seconds > 0 ? b.updatedAt : b.createdAt;
      return dateB.seconds - dateA.seconds;
    });
  }

  // --- Client-side Pagination ---
  const totalResults = allMatchingApartments.length;
  const startIndex = (page - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  const paginatedApartments = allMatchingApartments.slice(startIndex, endIndex);

  return {
    apartments: paginatedApartments,
    totalResults,
  };
}

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  if (!userId) return null;
  const userRef = doc(usersCollection, userId);
  try {
    const docSnap = await getDoc(userRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      return {
        id: docSnap.id,
        email: data.email,
        displayName: data.displayName,
        phoneNumber: data.phoneNumber,
        address: data.address,
        createdAt: data.createdAt
      } as UserProfile;
    }
    return null;
  } catch (error) {
    console.error("Error fetching user profile client-side:", error);
    return null;
  }
}

export async function getFullFavoriteApartments(userId: string): Promise<Apartment[]> {
  if (!userId) return [];

  try {
    const favoritesCol = collection(usersCollection, userId, "favorites");
    const q = query(favoritesCol, orderBy("addedAt", "desc"));
    const snapshot = await getDocs(q);
    const subcollectionIds = snapshot.docs.map((favDoc) => favDoc.id);

    const userSnap = await getDoc(doc(usersCollection, userId));
    const favoriteIds = mergeFavoriteIds(
      userSnap.data()?.favorites,
      subcollectionIds,
    );

    if (favoriteIds.length === 0) return [];

    const apartmentPromises = favoriteIds.map((id) => getApartmentById(id));
    const apartments = await Promise.all(apartmentPromises);

    return apartments.filter((apt): apt is Apartment => apt !== null);
  } catch (error) {
    console.error("getFullFavoriteApartments:", error);
    return [];
  }
}
