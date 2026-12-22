import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import {
  applyOverlayToRecord,
  BASE_SNAPSHOT_TTL_MS,
  getApartmentSnapshotGeneration,
  getOverlayVersion,
  getRuntimeOverlaySnapshot,
  loadApartmentBaseSnapshotSingleflight,
} from "@/lib/apartment-snapshot";
import { getApartmentAvailabilityStatus } from "@/lib/apartment-availability";
import { normalizeApartmentCategory } from "@/lib/constants";
import {
  extractNormalizedPhones,
  type TelesaleApartmentItem,
} from "@/lib/telesale";
import type { RoomType } from "@/lib/types";

const CACHE_TTL_MS = BASE_SNAPSHOT_TTL_MS; // 30 phút

type TelesaleAptCacheEntry = {
  expiresAt: number;
  snapshotFetchedAt: number;
  overlayVersion: number;
  items: TelesaleApartmentItem[];
};

// SINGLE-INSTANCE ONLY (maxInstances: 1)
const globalStore = globalThis as typeof globalThis & {
  __hrTelesaleAptCache?: TelesaleAptCacheEntry;
};

export interface TelesaleActor {
  uid: string;
  role: string;
  displayName: string;
}

export async function requireTelesaleAdmin(
  request: NextRequest,
): Promise<TelesaleActor | { error: NextResponse }> {
  try {
    const actor = await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền truy cập Telesale.",
    );
    return {
      uid: actor.uid,
      role: actor.role,
      displayName:
        actor.displayName || (actor.role === "director" ? "Giám đốc" : "Admin"),
    };
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return { error: authErr };
    throw error;
  }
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
  const base = await loadApartmentBaseSnapshotSingleflight({
    forceRefresh,
    reason: "telesale",
  });
  const overlayVersion = getOverlayVersion();
  const cached = globalStore.__hrTelesaleAptCache;
  if (
    !forceRefresh &&
    cached &&
    cached.expiresAt > nowMs &&
    cached.snapshotFetchedAt === base.fetchedAt &&
    cached.overlayVersion === overlayVersion
  ) {
    return cached.items;
  }

  const overlayMap = getRuntimeOverlaySnapshot();
  const items: TelesaleApartmentItem[] = [];

  for (const rawRecord of base.items) {
    const record = applyOverlayToRecord(rawRecord, overlayMap.get(rawRecord.id));
    if (!record || !record.isTelesaleEligible) {
      continue;
    }

    const data = record.rawData;
    const apt = record.apt;

    const createdAtMs = toMillis(apt.createdAt ?? data.createdAt);
    const updatedAtMs = toMillis(apt.updatedAt ?? data.updatedAt);
    const availabilityCheckedAt = String(
      apt.availabilityCheckedAt ?? data.availabilityCheckedAt ?? "",
    ).trim();
    const expectedAvailableDate = String(
      apt.expectedAvailableDate ?? data.expectedAvailableDate ?? "",
    ).trim();
    const status = (apt.status ?? data.status) === "rented" ? "rented" : "available";
    const manualUnconfirmed = Boolean(
      apt.manualUnconfirmed ?? data.manualUnconfirmed,
    );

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

    const landlordPhoneNumber = record.landlordPhoneNumber;
    const extracted = extractNormalizedPhones(landlordPhoneNumber);
    const normalizedPhones = extracted.map((p) => p.normalized);
    const primaryPhoneKey =
      normalizedPhones.length > 0 ? `phone:${normalizedPhones[0]}` : "no_phone";

    const publicNumberRaw = Number(apt.publicNumber ?? data.publicNumber);
    const publicNumber =
      Number.isSafeInteger(publicNumberRaw) && publicNumberRaw > 0
        ? publicNumberRaw
        : null;

    const title = (record.rawTitle || String(apt.title || data.title || "")).trim();
    const address = (record.address || String(data.address || "")).trim();
    const sourceCode = (record.sourceCode || String(data.sourceCode || "")).trim();

    items.push({
      id: record.id,
      title,
      address,
      district: String(apt.district ?? data.district ?? "").trim(),
      category: normalizeApartmentCategory(String(apt.category ?? data.category ?? "")),
      roomType: (String(apt.roomType ?? data.roomType ?? "studio") as RoomType) || "studio",
      area: Math.max(0, Number(apt.area ?? data.area) || 0),
      price: Math.max(0, Number(apt.price ?? data.price) || 0),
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

  if (base.generation === getApartmentSnapshotGeneration()) {
    globalStore.__hrTelesaleAptCache = {
      expiresAt: nowMs + CACHE_TTL_MS,
      snapshotFetchedAt: base.fetchedAt,
      overlayVersion,
      items,
    };
  }

  return items;
}
