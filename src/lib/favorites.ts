export const FAVORITES_PAGE_LIMIT = 30;

export const FAVORITE_PUBLIC_OMIT_FIELDS = [
  "address",
  "landlordPhoneNumber",
  "contactPhone",
  "sourceCode",
  "commission",
  "adminNotes",
  "actualLandlordPhone",
  "ownerPhone",
  "rawTitle",
  "geo",
] as const;

export type FavoriteLookupStatus =
  | "available"
  | "confirmed_unavailable"
  | "transient_error";

export function normalizeFavoriteIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (id): id is string => typeof id === "string" && id.length > 0,
  );
}

/** Newest first: arrayUnion appends to the user-doc array; extras come from the subcollection. */
export function mergeFavoriteIds(
  arrayIds: unknown,
  subcollectionIds: string[],
): string[] {
  const fromArray = normalizeFavoriteIds(arrayIds);
  const seen = new Set<string>();
  const newestFirst: string[] = [];

  for (const id of [...fromArray].reverse()) {
    if (seen.has(id)) continue;
    seen.add(id);
    newestFirst.push(id);
  }

  for (const id of subcollectionIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    newestFirst.push(id);
  }

  return newestFirst;
}

/**
 * Checks whether a Firestore apartment root document is publicly viewable.
 * Matches firestore.rules `isPublished()`: `submissionStatus == 'published'`.
 */
export function isPubliclyAvailableApartmentData(
  data: Record<string, unknown> | null | undefined,
): boolean {
  if (!data || typeof data !== "object") return false;
  const submissionStatus =
    typeof data.submissionStatus === "string"
      ? data.submissionStatus.trim().toLowerCase()
      : "";
  if (submissionStatus !== "published") return false;
  if (data.isDeleted === true || data.deleted === true || data.hidden === true) {
    return false;
  }
  return true;
}

/**
 * Classifies a resolved Firestore getDoc snapshot for a saved favorite.
 * Safety rule: NEVER classify as `confirmed_unavailable` when offline or when
 * the response came from local cache (e.g. PWA IndexedDB miss).
 */
export function classifyFavoriteSnapshotResult(params: {
  exists: boolean;
  fromCache: boolean;
  isOnline: boolean;
  data?: Record<string, unknown> | null;
}): FavoriteLookupStatus {
  const { exists, fromCache, isOnline, data } = params;
  if (exists && isPubliclyAvailableApartmentData(data)) {
    return "available";
  }
  if (!isOnline || fromCache) {
    return "transient_error";
  }
  return "confirmed_unavailable";
}

/**
 * Classifies a rejected Firestore getDoc error for a saved favorite.
 * Because `apartments/{id}` allows `get` to anyone whenever `isPublished()` is true,
 * a server-returned `permission-denied` while online deterministically indicates
 * that the listing was deleted or is no longer publicly published.
 * All network/offline/quota/timeout/auth-refresh errors remain `transient_error`
 * so user favorites are never accidentally wiped.
 */
export function classifyFavoriteFetchError(
  error: unknown,
  isOnline: boolean,
): Exclude<FavoriteLookupStatus, "available"> {
  if (!isOnline) return "transient_error";
  const rawCode = (error as { code?: unknown } | null)?.code;
  const code = typeof rawCode === "string" ? rawCode.trim().toLowerCase() : "";
  if (code === "permission-denied" || code === "firestore/permission-denied") {
    return "confirmed_unavailable";
  }
  return "transient_error";
}

/**
 * Strips any internal/PII fields and exact coordinates from a public apartment
 * snapshot before exposing it in client state. Preserves `publicGeo` if present.
 */
export function stripPublicApartmentPii(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const omitSet = new Set<string>(FAVORITE_PUBLIC_OMIT_FIELDS);
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (omitSet.has(key)) continue;
    sanitized[key] = value;
  }
  return sanitized;
}

export function removeIdsFromFavoriteList(
  currentIds: string[],
  idsToRemove: string[],
): { nextIds: string[]; changed: boolean } {
  if (idsToRemove.length === 0 || currentIds.length === 0) {
    return { nextIds: currentIds, changed: false };
  }
  const removeSet = new Set(idsToRemove);
  const nextIds = currentIds.filter((id) => !removeSet.has(id));
  return {
    nextIds,
    changed: nextIds.length !== currentIds.length,
  };
}
