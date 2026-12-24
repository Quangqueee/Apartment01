"use client";

import {
  arrayRemove,
  arrayUnion,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/firebase";
import { Apartment } from "@/lib/types";
import {
  FAVORITES_PAGE_LIMIT,
  classifyFavoriteFetchError,
  classifyFavoriteSnapshotResult,
  normalizeFavoriteIds,
  removeIdsFromFavoriteList,
  stripPublicApartmentPii,
} from "@/lib/favorites";

export const GUEST_FAVORITES_STORAGE_KEY = "hr_guest_favorites_v1";
export const GUEST_FAVORITES_EVENT = "hr:guest-favorites-changed";

function isBrowserOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

function dedupeFavoriteIds(ids: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
    if (unique.length >= FAVORITES_PAGE_LIMIT) break;
  }
  return unique;
}

export function getGuestFavoriteIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(GUEST_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return dedupeFavoriteIds(normalizeFavoriteIds(parsed));
  } catch {
    return [];
  }
}

export function setGuestFavoriteIds(ids: string[]): void {
  if (typeof window === "undefined") return;
  const clean = dedupeFavoriteIds(normalizeFavoriteIds(ids));
  try {
    if (clean.length === 0) {
      window.localStorage.removeItem(GUEST_FAVORITES_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        GUEST_FAVORITES_STORAGE_KEY,
        JSON.stringify(clean),
      );
    }
    window.dispatchEvent(new Event(GUEST_FAVORITES_EVENT));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
}

export function toggleGuestFavorite(
  apartmentId: string,
  nextIsFavorite: boolean,
): string[] {
  const current = getGuestFavoriteIds();
  const next = nextIsFavorite
    ? [apartmentId, ...current.filter((id) => id !== apartmentId)]
    : current.filter((id) => id !== apartmentId);
  setGuestFavoriteIds(next);
  return dedupeFavoriteIds(next);
}

export async function syncGuestFavoritesToFirestore(
  user: AuthUserLike,
): Promise<string[]> {
  if (!user.uid) return [];
  const guestIds = getGuestFavoriteIds();
  if (guestIds.length === 0) return [];

  await ensureUserProfile(user);

  const userRef = doc(db, "users", user.uid);
  const writes: Promise<void>[] = [
    setDoc(
      userRef,
      { favorites: arrayUnion(...guestIds) },
      { merge: true },
    ),
    ...guestIds.map((apartmentId) =>
      setDoc(doc(db, "users", user.uid, "favorites", apartmentId), {
        addedAt: serverTimestamp(),
      }),
    ),
  ];

  const results = await Promise.allSettled(writes);
  if (results.every((result) => result.status === "rejected")) {
    const failed = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    console.error("syncGuestFavoritesToFirestore:", failed?.reason);
    throw failed?.reason ?? new Error("Không thể đồng bộ yêu thích.");
  }

  setGuestFavoriteIds([]);
  return guestIds;
}

type AuthUserLike = {
  uid: string;
  email?: string | null;
  displayName?: string | null;
};

function toPlainTimestamp(ts: unknown): { seconds: number; nanoseconds: number } {
  if (!ts || typeof ts !== "object") return { seconds: 0, nanoseconds: 0 };
  const value = ts as {
    toMillis?: () => number;
    seconds?: number;
    _seconds?: number;
    nanoseconds?: number;
    _nanoseconds?: number;
  };
  if (typeof value.toMillis === "function") {
    const ms = value.toMillis();
    return {
      seconds: Math.floor(ms / 1000),
      nanoseconds: (ms % 1000) * 1e6,
    };
  }
  const seconds = value.seconds ?? value._seconds;
  if (typeof seconds === "number") {
    return {
      seconds,
      nanoseconds: value.nanoseconds ?? value._nanoseconds ?? 0,
    };
  }
  return { seconds: 0, nanoseconds: 0 };
}

export function mapApartmentSnapshot(
  id: string,
  rawData: Record<string, unknown>,
): Apartment {
  const data = stripPublicApartmentPii(rawData);
  const aiRaw = data.aiContent as Record<string, unknown> | null | undefined;
  const aiUpdatedAt = aiRaw?.updatedAt as
    | { toDate?: () => Date; seconds?: number }
    | string
    | null
    | undefined;

  let aiUpdated: string | null = null;
  if (aiUpdatedAt && typeof aiUpdatedAt === "object" && typeof aiUpdatedAt.toDate === "function") {
    aiUpdated = aiUpdatedAt.toDate().toISOString();
  } else if (aiUpdatedAt && typeof aiUpdatedAt === "object" && typeof aiUpdatedAt.seconds === "number") {
    aiUpdated = new Date(aiUpdatedAt.seconds * 1000).toISOString();
  } else if (typeof aiUpdatedAt === "string") {
    aiUpdated = aiUpdatedAt;
  }

  return {
    ...data,
    id,
    createdAt: toPlainTimestamp(data.createdAt),
    updatedAt: toPlainTimestamp(data.updatedAt),
    aiContent: aiRaw
      ? { ...aiRaw, updatedAt: aiUpdated }
      : null,
    imageUrls: Array.isArray(data.imageUrls) ? data.imageUrls : [],
  } as Apartment;
}

export async function ensureUserProfile(user: AuthUserLike): Promise<void> {
  if (!user.uid) return;
  const userRef = doc(db, "users", user.uid);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) return;
    await setDoc(userRef, {
      uid: user.uid,
      email: user.email || "",
      displayName: user.displayName || "",
      role: "user",
      favorites: [],
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.error("ensureUserProfile:", error);
    throw error;
  }
}

export async function setApartmentFavorite(
  user: AuthUserLike | null | undefined,
  apartmentId: string,
  nextIsFavorite: boolean,
): Promise<void> {
  if (!apartmentId) throw new Error("Thiếu mã căn hộ.");
  if (!user?.uid) {
    toggleGuestFavorite(apartmentId, nextIsFavorite);
    return;
  }

  await ensureUserProfile(user);

  const userRef = doc(db, "users", user.uid);
  const favoriteRef = doc(db, "users", user.uid, "favorites", apartmentId);

  const writes: Promise<void>[] = [];

  writes.push(
    setDoc(
      userRef,
      {
        favorites: nextIsFavorite
          ? arrayUnion(apartmentId)
          : arrayRemove(apartmentId),
      },
      { merge: true },
    ),
  );

  writes.push(
    nextIsFavorite
      ? setDoc(favoriteRef, { addedAt: serverTimestamp() })
      : deleteDoc(favoriteRef).then(() => undefined),
  );

  const results = await Promise.allSettled(writes);
  if (results.every((result) => result.status === "rejected")) {
    const failed = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    console.error("setApartmentFavorite:", failed?.reason);
    throw failed?.reason ?? new Error("Không lưu được yêu thích.");
  }
}

/**
 * Safely removes confirmed-unavailable apartment IDs from guest localStorage
 * and (when signed in) from the user's Firestore favorites array + legacy subcollection.
 * Uses a single arrayRemove update on `users/{uid}` to minimize writes.
 */
export async function removeUnavailableFavorites(
  user: AuthUserLike | null | undefined,
  unavailableIds: string[],
): Promise<string[]> {
  const cleanIds = dedupeFavoriteIds(normalizeFavoriteIds(unavailableIds));
  if (cleanIds.length === 0) return [];
  if (!isBrowserOnline()) return [];

  // Always clean any stale IDs from localStorage (covers guests & pre-sync remnants)
  const currentGuestIds = getGuestFavoriteIds();
  const { nextIds, changed } = removeIdsFromFavoriteList(
    currentGuestIds,
    cleanIds,
  );
  if (changed) {
    setGuestFavoriteIds(nextIds);
  }

  if (!user?.uid) {
    return cleanIds;
  }

  const userRef = doc(db, "users", user.uid);
  const writes: Promise<unknown>[] = [
    updateDoc(userRef, {
      favorites: arrayRemove(...cleanIds),
    }).catch((error: unknown) => {
      const code = String((error as { code?: unknown } | null)?.code || "");
      if (code === "not-found") return;
      throw error;
    }),
    ...cleanIds.map((apartmentId) =>
      deleteDoc(doc(db, "users", user.uid, "favorites", apartmentId)),
    ),
  ];

  await Promise.allSettled(writes);
  return cleanIds;
}

export interface FetchFavoritesResult {
  apartments: Apartment[];
  confirmedUnavailableIds: string[];
  transientErrorIds: string[];
  unavailableCount: number;
}

export async function fetchFavoriteApartmentsByIds(
  ids: string[],
): Promise<FetchFavoritesResult> {
  const idsToFetch = dedupeFavoriteIds(normalizeFavoriteIds(ids));
  if (idsToFetch.length === 0) {
    return {
      apartments: [],
      confirmedUnavailableIds: [],
      transientErrorIds: [],
      unavailableCount: 0,
    };
  }

  const onlineAtStart = isBrowserOnline();

  const lookups = await Promise.all(
    idsToFetch.map(async (apartmentId) => {
      try {
        const snap = await getDoc(doc(db, "apartments", apartmentId));
        const isOnline = onlineAtStart && isBrowserOnline();
        const data = snap.exists()
          ? (snap.data() as Record<string, unknown>)
          : null;
        const status = classifyFavoriteSnapshotResult({
          exists: snap.exists(),
          fromCache: Boolean(snap.metadata?.fromCache),
          isOnline,
          data,
        });
        if (status === "available" && data) {
          return {
            id: apartmentId,
            status,
            apartment: mapApartmentSnapshot(snap.id, data),
          };
        }
        return { id: apartmentId, status, apartment: null };
      } catch (error) {
        const isOnline = onlineAtStart && isBrowserOnline();
        const status = classifyFavoriteFetchError(error, isOnline);
        if (status === "transient_error") {
          console.warn("Tạm thời không đọc được căn yêu thích:", apartmentId, error);
        }
        return { id: apartmentId, status, apartment: null };
      }
    }),
  );

  const apartments: Apartment[] = [];
  const confirmedUnavailableIds: string[] = [];
  const transientErrorIds: string[] = [];

  for (const item of lookups) {
    if (item.status === "available" && item.apartment) {
      apartments.push(item.apartment);
    } else if (item.status === "confirmed_unavailable") {
      confirmedUnavailableIds.push(item.id);
    } else {
      transientErrorIds.push(item.id);
    }
  }

  return {
    apartments,
    confirmedUnavailableIds,
    transientErrorIds,
    unavailableCount: confirmedUnavailableIds.length,
  };
}
