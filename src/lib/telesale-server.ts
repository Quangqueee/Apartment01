import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { fetchApartmentPrivateMapsServer } from "@/lib/apartment-pii-server";
import { getApartmentAvailabilityStatus } from "@/lib/apartment-availability";
import { normalizeApartmentCategory } from "@/lib/constants";
import {
  extractNormalizedPhones,
  type TelesaleApartmentItem,
} from "@/lib/telesale";
import type { RoomType } from "@/lib/types";

const CACHE_TTL_MS = 180_000;
const ACTOR_CACHE_TTL_MS = 5 * 60_000;

type TelesaleAptCacheEntry = {
  expiresAt: number;
  items: TelesaleApartmentItem[];
};

type CachedActorEntry = {
  expiresAt: number;
  role: string;
  displayName: string;
};

const globalStore = globalThis as typeof globalThis & {
  __hrTelesaleAptCache?: TelesaleAptCacheEntry;
  __hrTelesaleActorCache?: Map<string, CachedActorEntry>;
};

export interface TelesaleActor {
  uid: string;
  role: string;
  displayName: string;
}

export async function requireTelesaleAdmin(
  request: NextRequest,
): Promise<TelesaleActor | { error: NextResponse }> {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) {
    return {
      error: NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 }),
    };
  }

  let uid: string;
  try {
    // Check signature locally (<1ms) instead of calling Google Auth revocation endpoint on every click
    uid = (await adminAuth.verifyIdToken(bearer.slice(7), false)).uid;
  } catch {
    return {
      error: NextResponse.json(
        { error: "Phiên đăng nhập không hợp lệ." },
        { status: 401 },
      ),
    };
  }

  const nowMs = Date.now();
  const actorMap =
    globalStore.__hrTelesaleActorCache ||
    (globalStore.__hrTelesaleActorCache = new Map());
  const cachedActor = actorMap.get(uid);
  if (cachedActor && cachedActor.expiresAt > nowMs) {
    if (cachedActor.role !== "admin" && cachedActor.role !== "director") {
      return {
        error: NextResponse.json(
          { error: "Chỉ Admin hoặc Giám đốc mới có quyền truy cập Telesale." },
          { status: 403 },
        ),
      };
    }
    return {
      uid,
      role: cachedActor.role,
      displayName: cachedActor.displayName,
    };
  }

  const userSnap = await adminDb.doc(`users/${uid}`).get();
  const userData = userSnap.data() || {};
  const role = String(userData.role || "").toLowerCase();
  const displayName = String(
    userData.displayName || userData.email || (role === "director" ? "Giám đốc" : "Admin"),
  );

  actorMap.set(uid, {
    expiresAt: nowMs + ACTOR_CACHE_TTL_MS,
    role,
    displayName,
  });

  if (role !== "admin" && role !== "director") {
    return {
      error: NextResponse.json(
        { error: "Chỉ Admin hoặc Giám đốc mới có quyền truy cập Telesale." },
        { status: 403 },
      ),
    };
  }

  return {
    uid,
    role,
    displayName,
  };
}

function toMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === "object" && value !== null) {
    const obj = value as { seconds?: number; _seconds?: number; toMillis?: () => number };
    if (typeof obj.toMillis === "function") return obj.toMillis();
    const sec = obj.seconds ?? obj._seconds;
    if (typeof sec === "number" && Number.isFinite(sec) && sec > 0) {
      return sec * 1000;
    }
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  return null;
}

function computeDaysSinceCheck(params: {
  availabilityCheckedAt: string;
  expectedAvailableDate: string;
  updatedAtMs: number | null;
  createdAtMs: number | null;
  nowMs: number;
}): number | null {
  const { availabilityCheckedAt, expectedAvailableDate, updatedAtMs, createdAtMs, nowMs } = params;
  const checkedMs =
    availabilityCheckedAt && /^\d{4}-\d{2}-\d{2}$/.test(availabilityCheckedAt)
      ? new Date(`${availabilityCheckedAt}T00:00:00+07:00`).getTime()
      : NaN;
  const expectedMs =
    expectedAvailableDate && /^\d{4}-\d{2}-\d{2}$/.test(expectedAvailableDate)
      ? new Date(`${expectedAvailableDate}T00:00:00+07:00`).getTime()
      : NaN;

  let refMs = NaN;
  if (Number.isFinite(expectedMs) && expectedMs <= nowMs) {
    refMs = Number.isFinite(checkedMs) && checkedMs > expectedMs ? checkedMs : expectedMs;
  } else if (Number.isFinite(checkedMs)) {
    refMs = checkedMs;
  } else if (updatedAtMs !== null && createdAtMs !== null) {
    refMs = Math.max(updatedAtMs, createdAtMs);
  } else if (updatedAtMs !== null) {
    refMs = updatedAtMs;
  } else if (createdAtMs !== null) {
    refMs = createdAtMs;
  }
  if (!Number.isFinite(refMs)) return null;
  return Math.max(0, Math.floor((nowMs - refMs) / 86_400_000));
}

export function invalidateTelesaleApartmentsCache() {
  globalStore.__hrTelesaleAptCache = undefined;
}

/** Patch updated apartments directly inside the in-memory cache in <1ms instead of re-reading 5,200+ docs. */
export function patchCachedTelesaleApartments(
  ids: string[],
  updater: (apt: TelesaleApartmentItem) => TelesaleApartmentItem,
) {
  const cached = globalStore.__hrTelesaleAptCache;
  if (!cached || ids.length === 0) return;
  const idSet = new Set(ids);
  cached.items = cached.items.map((item) =>
    idSet.has(item.id) ? updater(item) : item,
  );
  cached.expiresAt = Date.now() + CACHE_TTL_MS;
}

export async function getCachedTelesaleApartments(
  forceRefresh = false,
): Promise<TelesaleApartmentItem[]> {
  const nowMs = Date.now();
  const cached = globalStore.__hrTelesaleAptCache;
  if (!forceRefresh && cached && cached.expiresAt > nowMs) {
    return cached.items;
  }

  const [snap, { contactMap, staffMap }] = await Promise.all([
    adminDb
      .collection("apartments")
      .select(
        "title",
        "address",
        "district",
        "category",
        "roomType",
        "area",
        "price",
        "sourceCode",
        "publicNumber",
        "landlordPhoneNumber",
        "status",
        "manualUnconfirmed",
        "availabilityCheckedAt",
        "expectedAvailableDate",
        "createdAt",
        "updatedAt",
        "submissionStatus",
      )
      .get(),
    fetchApartmentPrivateMapsServer("apartments"),
  ]);

  const items: TelesaleApartmentItem[] = [];

  for (const doc of snap.docs) {
    const data = doc.data() || {};
    const subStatus = String(data.submissionStatus || "");
    if (subStatus === "rejected" || subStatus === "pending") {
      continue;
    }

    const contact = contactMap.get(doc.id);
    const staff = staffMap.get(doc.id);

    const createdAtMs = toMillis(data.createdAt);
    const updatedAtMs = toMillis(data.updatedAt);
    const availabilityCheckedAt = String(data.availabilityCheckedAt || "").trim();
    const expectedAvailableDate = String(data.expectedAvailableDate || "").trim();
    const status = data.status === "rented" ? "rented" : "available";
    const manualUnconfirmed = Boolean(data.manualUnconfirmed);

    const availability = getApartmentAvailabilityStatus(
      {
        status,
        availabilityCheckedAt,
        expectedAvailableDate,
        manualUnconfirmed,
        createdAt: createdAtMs ? { seconds: Math.floor(createdAtMs / 1000) } : null,
        updatedAt: updatedAtMs ? { seconds: Math.floor(updatedAtMs / 1000) } : null,
      } as Parameters<typeof getApartmentAvailabilityStatus>[0],
      nowMs,
    );

    const landlordPhoneNumber = (
      typeof contact?.landlordPhoneNumber === "string"
        ? contact.landlordPhoneNumber
        : String(data.landlordPhoneNumber || "")
    ).trim();
    const extracted = extractNormalizedPhones(landlordPhoneNumber);
    const normalizedPhones = extracted.map((p) => p.normalized);
    const primaryPhoneKey =
      normalizedPhones.length > 0 ? `phone:${normalizedPhones[0]}` : "no_phone";

    const publicNumberRaw = Number(data.publicNumber);
    const publicNumber =
      Number.isSafeInteger(publicNumberRaw) && publicNumberRaw > 0
        ? publicNumberRaw
        : null;

    const title = (
      typeof staff?.rawTitle === "string" && staff.rawTitle.trim()
        ? staff.rawTitle
        : String(data.title || "")
    ).trim();
    const address = (
      typeof contact?.address === "string"
        ? contact.address
        : String(data.address || "")
    ).trim();
    const sourceCode = (
      typeof staff?.sourceCode === "string"
        ? staff.sourceCode
        : String(data.sourceCode || "")
    ).trim();

    items.push({
      id: doc.id,
      title,
      address,
      district: String(data.district || "").trim(),
      category: normalizeApartmentCategory(String(data.category || "")),
      roomType: (String(data.roomType || "studio") as RoomType) || "studio",
      area: Math.max(0, Number(data.area) || 0),
      price: Math.max(0, Number(data.price) || 0),
      sourceCode,
      publicNumber,
      landlordPhoneNumber,
      normalizedPhones,
      primaryPhoneKey,
      status,
      manualUnconfirmed,
      availabilityCheckedAt,
      expectedAvailableDate,
      availabilityState: availability.state,
      daysSinceCheck: computeDaysSinceCheck({
        availabilityCheckedAt,
        expectedAvailableDate,
        updatedAtMs,
        createdAtMs,
        nowMs,
      }),
      createdAtMs,
      updatedAtMs,
    });
  }

  globalStore.__hrTelesaleAptCache = {
    expiresAt: nowMs + CACHE_TTL_MS,
    items,
  };

  return items;
}
