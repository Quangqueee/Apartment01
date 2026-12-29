import {
  revalidatePath,
  revalidateTag,
  unstable_expirePath,
  unstable_expireTag,
} from "next/cache";
import { ADMIN_PATH } from "@/lib/constants";
import {
  APARTMENTS_CACHE_TAG,
  DISTRICT_STATS_CACHE_TAG,
  MAP_PINS_CACHE_TAG,
  SHORT_TERM_CACHE_TAG,
  type RevalidateOptions,
  type RevalidateScope,
} from "@/lib/apartment-cache-tag";
import { DISTRICT_LANDINGS } from "@/lib/districts";
import {
  bumpApartmentSnapshotGeneration,
  bumpPublicIndexGeneration,
} from "@/lib/apartment-snapshot";

export {
  APARTMENTS_CACHE_TAG,
  DISTRICT_STATS_CACHE_TAG,
  MAP_PINS_CACHE_TAG,
  SHORT_TERM_CACHE_TAG,
  type RevalidateOptions,
  type RevalidateScope,
};

export const REVALIDATE_COOLDOWN_MS = 120_000;

interface PendingDirtyBucket {
  apartmentIds: Set<string>;
  districts: Set<string>;
  hasUnspecifiedDistrict: boolean;
}

export interface RevalidateDeps {
  revalidateTag: (tag: string) => void;
  expireTag: (tag: string) => void;
  revalidatePath: (path: string, type?: "page" | "layout") => void;
  expirePath: (path: string, type?: "page" | "layout") => void;
  now: () => number;
  clearRamCaches?: (scope: RevalidateScope, ramPatched: boolean) => void;
}

function normalizeApartmentIds(apartmentIds?: string | string[]): string[] {
  if (!apartmentIds) return [];
  const raw = Array.isArray(apartmentIds) ? apartmentIds : [apartmentIds];
  return Array.from(new Set(raw.filter(Boolean)));
}

function resolveDistrictSlugs(districts?: string[]): string[] | null {
  if (!districts || districts.length === 0) return null;
  const slugs = new Set<string>();
  for (const raw of districts) {
    const clean = typeof raw === "string" ? raw.trim().toLowerCase() : "";
    if (!clean) continue;
    const match = DISTRICT_LANDINGS.find(
      (d) => d.slug.toLowerCase() === clean || d.name.toLowerCase() === clean,
    );
    if (match) slugs.add(match.slug);
  }
  return slugs.size > 0 ? Array.from(slugs) : null;
}

// SINGLE-INSTANCE ONLY (maxInstances: 1)
const globalRevalStore = globalThis as typeof globalThis & {
  __hrBaseSnapshot?: unknown;
  __hrPublicIndexCache?: unknown;
  __hrPublicIndexInflight?: unknown;
  __hrPublicSearchPool?: unknown;
  __hrInternalMapPinsRamFallback?: unknown;
  __hrInternalMapPinsDecoded?: unknown;
  __hrTelesaleAptCache?: unknown;
  __hrRuntimeOverlay?: Map<string, unknown>;
  __hrLastRevalidateAtByScope?: Record<string, number>;
  __hrPendingDirtyByScope?: Record<string, PendingDirtyBucket>;
};

function getLastRevalidateMap(): Record<string, number> {
  if (!globalRevalStore.__hrLastRevalidateAtByScope) {
    globalRevalStore.__hrLastRevalidateAtByScope = {};
  }
  return globalRevalStore.__hrLastRevalidateAtByScope;
}

function getPendingDirtyMap(): Record<string, PendingDirtyBucket> {
  if (!globalRevalStore.__hrPendingDirtyByScope) {
    globalRevalStore.__hrPendingDirtyByScope = {};
  }
  return globalRevalStore.__hrPendingDirtyByScope;
}

export function clearRamForScope(scope: RevalidateScope, ramPatched: boolean) {
  if (scope === "full_manual") {
    bumpApartmentSnapshotGeneration();
    bumpPublicIndexGeneration();
    globalRevalStore.__hrBaseSnapshot = null;
    globalRevalStore.__hrPublicIndexCache = null;
    globalRevalStore.__hrPublicIndexInflight = null;
    globalRevalStore.__hrPublicSearchPool = null;
    globalRevalStore.__hrInternalMapPinsRamFallback = null;
    globalRevalStore.__hrInternalMapPinsDecoded = null;
    globalRevalStore.__hrTelesaleAptCache = undefined;
    globalRevalStore.__hrRuntimeOverlay?.clear();
    return;
  }
  if (scope === "telesale") {
    if (!ramPatched) {
      globalRevalStore.__hrTelesaleAptCache = undefined;
    }
    return;
  }
  if (scope === "map_pins") {
    if (!ramPatched) {
      globalRevalStore.__hrInternalMapPinsRamFallback = null;
      globalRevalStore.__hrInternalMapPinsDecoded = null;
    }
    return;
  }
  if (scope === "public_listing" && !ramPatched) {
    globalRevalStore.__hrPublicSearchPool = null;
    globalRevalStore.__hrInternalMapPinsRamFallback = null;
    globalRevalStore.__hrInternalMapPinsDecoded = null;
  }
}

export function resetRevalidateThrottleStateForTests() {
  globalRevalStore.__hrLastRevalidateAtByScope = {};
  globalRevalStore.__hrPendingDirtyByScope = {};
}

export function getPendingDirtySnapshotForTests(scope: RevalidateScope) {
  const bucket = getPendingDirtyMap()[scope];
  if (!bucket) return null;
  return {
    apartmentIds: Array.from(bucket.apartmentIds),
    districts: Array.from(bucket.districts),
    hasUnspecifiedDistrict: bucket.hasUnspecifiedDistrict,
  };
}

/**
 * Pure-ish scoped revalidation core (Next.js 15.5.23 compatible).
 * Never uses setTimeout outside request context or Next 16 APIs.
 * Returns whether tags/paths were flushed immediately or deferred in pendingDirty.
 */
export function applyLocalRevalidate(
  apartmentIds?: string | string[],
  options?: RevalidateOptions,
  depsOverride?: RevalidateDeps,
): { scope: RevalidateScope; flushed: boolean; deferred: boolean } {
  const scope: RevalidateScope = options?.scope ?? "public_listing";
  const force = Boolean(options?.force || scope === "full_manual");
  const ramPatched = Boolean(options?.ramPatched);
  const ids = normalizeApartmentIds(apartmentIds);
  const districtSlugs = resolveDistrictSlugs(options?.districts);

  const deps: RevalidateDeps = depsOverride ?? {
    revalidateTag: (tag) => revalidateTag(tag),
    expireTag: (tag) => unstable_expireTag(tag),
    revalidatePath: (path, type) => revalidatePath(path, type),
    expirePath: (path, type) => unstable_expirePath(path, type),
    now: () => Date.now(),
    clearRamCaches: clearRamForScope,
  };

  if (scope === "pii_only") {
    return { scope, flushed: false, deferred: false };
  }

  if (scope === "telesale") {
    deps.clearRamCaches?.(scope, ramPatched);
    return { scope, flushed: true, deferred: false };
  }

  const now = deps.now();
  const lastMap = getLastRevalidateMap();
  const pendingMap = getPendingDirtyMap();

  if (!force) {
    const lastAt = lastMap[scope] ?? 0;
    if (lastAt > 0 && now - lastAt < REVALIDATE_COOLDOWN_MS) {
      let bucket = pendingMap[scope];
      if (!bucket) {
        bucket = {
          apartmentIds: new Set(),
          districts: new Set(),
          hasUnspecifiedDistrict: false,
        };
        pendingMap[scope] = bucket;
      }
      for (const id of ids) bucket.apartmentIds.add(id);
      if (districtSlugs) {
        for (const slug of districtSlugs) bucket.districts.add(slug);
      } else if (scope === "public_listing") {
        bucket.hasUnspecifiedDistrict = true;
      }
      deps.clearRamCaches?.(scope, ramPatched);
      return { scope, flushed: false, deferred: true };
    }
  }

  // Merge any deferred dirty items from the previous cooldown window
  const pending = pendingMap[scope];
  const mergedIds = new Set<string>(ids);
  const mergedDistricts = new Set<string>(districtSlugs ?? []);
  let hasUnspecifiedDistrict = !districtSlugs;
  if (pending) {
    for (const id of pending.apartmentIds) mergedIds.add(id);
    for (const slug of pending.districts) mergedDistricts.add(slug);
    if (pending.hasUnspecifiedDistrict) hasUnspecifiedDistrict = true;
    delete pendingMap[scope];
  }
  lastMap[scope] = now;

  deps.clearRamCaches?.(scope, ramPatched);

  if (scope === "district_stats") {
    deps.expireTag(DISTRICT_STATS_CACHE_TAG);
    deps.revalidateTag(DISTRICT_STATS_CACHE_TAG);
    return { scope, flushed: true, deferred: false };
  }

  if (scope === "short_term") {
    deps.expireTag(SHORT_TERM_CACHE_TAG);
    deps.revalidateTag(SHORT_TERM_CACHE_TAG);
    deps.revalidatePath("/can-ho-ngan-han");
    deps.expirePath("/can-ho-ngan-han");
    for (const id of mergedIds) {
      deps.revalidatePath(`/can-ho-ngan-han/${id}`);
      deps.expirePath(`/can-ho-ngan-han/${id}`);
    }
    return { scope, flushed: true, deferred: false };
  }

  if (scope === "map_pins") {
    deps.expireTag(MAP_PINS_CACHE_TAG);
    deps.revalidateTag(MAP_PINS_CACHE_TAG);
    return { scope, flushed: true, deferred: false };
  }

  if (scope === "full_manual") {
    deps.expireTag(APARTMENTS_CACHE_TAG);
    deps.revalidateTag(APARTMENTS_CACHE_TAG);
    deps.expireTag(MAP_PINS_CACHE_TAG);
    deps.revalidateTag(MAP_PINS_CACHE_TAG);
    deps.expireTag(SHORT_TERM_CACHE_TAG);
    deps.revalidateTag(SHORT_TERM_CACHE_TAG);
    deps.expireTag(DISTRICT_STATS_CACHE_TAG);
    deps.revalidateTag(DISTRICT_STATS_CACHE_TAG);
    deps.revalidatePath("/", "layout");
    deps.revalidatePath("/");
    deps.expirePath("/");
    deps.revalidatePath("/en");
    deps.expirePath("/en");
    deps.revalidatePath("/tim-kiem");
    deps.expirePath("/tim-kiem");
    deps.revalidatePath("/en/search");
    deps.expirePath("/en/search");
    deps.revalidatePath("/apartments");
    deps.revalidatePath("/can-ho/[slug]", "page");
    deps.revalidatePath("/en/apartments/[slug]", "page");
    deps.revalidatePath("/en/[district]", "page");
    deps.revalidatePath("/can-ho-ngan-han");
    deps.expirePath("/can-ho-ngan-han");
    deps.revalidatePath(`/${ADMIN_PATH}`);
    deps.revalidatePath(`/${ADMIN_PATH}/apartments`);
    for (const landing of DISTRICT_LANDINGS) {
      deps.revalidatePath(`/${landing.slug}`);
      deps.expirePath(`/${landing.slug}`);
      deps.revalidatePath(`/en/${landing.slug}`);
      deps.expirePath(`/en/${landing.slug}`);
    }
    for (const id of mergedIds) {
      deps.revalidatePath(`/apartments/${id}`);
      deps.expirePath(`/apartments/${id}`);
      deps.revalidatePath(`/en/apartments/${id}`);
      deps.expirePath(`/en/apartments/${id}`);
      deps.revalidatePath(`/can-ho-ngan-han/${id}`);
      deps.expirePath(`/can-ho-ngan-han/${id}`);
    }
    return { scope, flushed: true, deferred: false };
  }

  // Default: public_listing (excludes /sitemap.xml and /can-ho-ngan-han)
  deps.expireTag(APARTMENTS_CACHE_TAG);
  deps.revalidateTag(APARTMENTS_CACHE_TAG);
  deps.revalidatePath("/");
  deps.expirePath("/");
  deps.revalidatePath("/en");
  deps.expirePath("/en");
  deps.revalidatePath("/tim-kiem");
  deps.expirePath("/tim-kiem");
  deps.revalidatePath("/en/search");
  deps.expirePath("/en/search");
  deps.revalidatePath("/apartments");
  deps.revalidatePath("/can-ho/[slug]", "page");
  deps.revalidatePath("/en/apartments/[slug]", "page");
  deps.revalidatePath(`/${ADMIN_PATH}`);
  deps.revalidatePath(`/${ADMIN_PATH}/apartments`);

  const targetDistrictSlugs =
    !hasUnspecifiedDistrict && mergedDistricts.size > 0
      ? Array.from(mergedDistricts)
      : DISTRICT_LANDINGS.map((d) => d.slug);

  for (const slug of targetDistrictSlugs) {
    deps.revalidatePath(`/${slug}`);
    deps.expirePath(`/${slug}`);
    deps.revalidatePath(`/en/${slug}`);
    deps.expirePath(`/en/${slug}`);
  }

  for (const id of mergedIds) {
    deps.revalidatePath(`/apartments/${id}`);
    deps.expirePath(`/apartments/${id}`);
    deps.revalidatePath(`/en/apartments/${id}`);
    deps.expirePath(`/en/apartments/${id}`);
  }

  return { scope, flushed: true, deferred: false };
}

/**
 * When admin writes run on localhost, also bust App Hosting cache.
 * Skipped on production (NODE_ENV=production) to avoid a self-HTTP loop.
 * Requires REVALIDATE_SECRET on both local `.env` and App Hosting.
 */
async function pingProductionRevalidate(
  apartmentIds?: string | string[],
  options?: RevalidateOptions,
) {
  if (process.env.NODE_ENV === "production") return;
  const secret = process.env.REVALIDATE_SECRET;
  if (!secret) return;

  const base = (
    process.env.PRODUCTION_REVALIDATE_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    "https://hanoiresidences.site"
  ).replace(/\/$/, "");

  const ids = normalizeApartmentIds(apartmentIds);

  try {
    const res = await fetch(`${base}/api/revalidate`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        apartmentId: ids.length === 1 ? ids[0] : null,
        apartmentIds: ids,
        scope: options?.scope ?? "public_listing",
        force: Boolean(options?.force),
        districts: options?.districts,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error("Production revalidate failed:", res.status, detail);
    }
  } catch (error) {
    console.error("Production revalidate error:", error);
  }
}

/**
 * Bust Data Cache (unstable_cache) + route cache after apartment mutations.
 * Server-only: import this from Server Actions / Route Handlers, never from client code.
 */
export async function revalidateApartmentListings(
  apartmentIds?: string | string[],
  options?: RevalidateOptions,
) {
  applyLocalRevalidate(apartmentIds, options);
  if (!options?.skipRemote && options?.scope !== "pii_only") {
    await pingProductionRevalidate(apartmentIds, options);
  }
}
