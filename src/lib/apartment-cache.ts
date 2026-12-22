import {
  revalidatePath,
  revalidateTag,
  unstable_expirePath,
  unstable_expireTag,
} from "next/cache";
import { ADMIN_PATH } from "@/lib/constants";
import {
  APARTMENTS_CACHE_TAG,
  MAP_PINS_CACHE_TAG,
} from "@/lib/apartment-cache-tag";
import { DISTRICT_LANDINGS } from "@/lib/districts";

export { APARTMENTS_CACHE_TAG, MAP_PINS_CACHE_TAG };

function normalizeApartmentIds(apartmentIds?: string | string[]): string[] {
  if (!apartmentIds) return [];
  const raw = Array.isArray(apartmentIds) ? apartmentIds : [apartmentIds];
  return Array.from(new Set(raw.filter(Boolean)));
}

const globalRevalStore = globalThis as typeof globalThis & {
  __hrPublicSearchPool?: unknown;
  __hrInternalMapPinsRamFallback?: unknown;
  __hrInternalMapPinsDecoded?: unknown;
};

function applyLocalRevalidate(apartmentIds?: string | string[]) {
  globalRevalStore.__hrPublicSearchPool = null;
  globalRevalStore.__hrInternalMapPinsRamFallback = null;
  globalRevalStore.__hrInternalMapPinsDecoded = null;
  unstable_expireTag(APARTMENTS_CACHE_TAG);
  revalidateTag(APARTMENTS_CACHE_TAG);
  unstable_expireTag(MAP_PINS_CACHE_TAG);
  revalidateTag(MAP_PINS_CACHE_TAG);
  revalidatePath("/", "layout");
  revalidatePath("/");
  unstable_expirePath("/");
  revalidatePath("/tim-kiem");
  unstable_expirePath("/tim-kiem");
  revalidatePath("/apartments");
  revalidatePath("/can-ho/[slug]", "page");
  revalidatePath("/can-ho-ngan-han");
  unstable_expirePath("/can-ho-ngan-han");
  revalidatePath(`/${ADMIN_PATH}`);
  revalidatePath(`/${ADMIN_PATH}/apartments`);
  revalidatePath("/sitemap.xml");
  unstable_expirePath("/sitemap.xml");

  for (const landing of DISTRICT_LANDINGS) {
    revalidatePath(`/${landing.slug}`);
    unstable_expirePath(`/${landing.slug}`);
  }

  for (const id of normalizeApartmentIds(apartmentIds)) {
    revalidatePath(`/apartments/${id}`);
    unstable_expirePath(`/apartments/${id}`);
    revalidatePath(`/can-ho-ngan-han/${id}`);
    unstable_expirePath(`/can-ho-ngan-han/${id}`);
  }
}

/**
 * When admin writes run on localhost, also bust App Hosting cache.
 * Skipped on production (NODE_ENV=production) to avoid a self-HTTP loop.
 * Requires REVALIDATE_SECRET on both local `.env` and App Hosting.
 */
async function pingProductionRevalidate(apartmentIds?: string | string[]) {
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
 * revalidatePath alone does NOT clear unstable_cache — need revalidateTag / expireTag.
 * expire* is immediate so push/sửa/xóa hiện ngay, không phụ thuộc TTL.
 */
export async function revalidateApartmentListings(
  apartmentIds?: string | string[],
  options?: { skipRemote?: boolean },
) {
  applyLocalRevalidate(apartmentIds);
  if (!options?.skipRemote) {
    await pingProductionRevalidate(apartmentIds);
  }
}
