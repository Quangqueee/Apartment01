import {
  getAvailabilitySortRankWithToday,
  getVietnamTodayStartMs,
  mapPinToAvailabilityInput,
  matchesAvailabilityFilter,
  resolveMapPinStatus,
} from "@/lib/apartment-availability";
import { resolvePublicNumber } from "@/lib/apartment-url";
import { normalizeApartmentCategory } from "@/lib/constants";
import { parseDistrictParam } from "@/lib/districts";
import { isPriceInRange, parsePriceRange } from "@/lib/price-range";
import type {
  Apartment,
  ApartmentCategory,
  ApartmentStatus,
  MapApartmentPin,
  RoomType,
} from "@/lib/types";

const DB_NAME = "hr_internal_map_cache";
const DB_VERSION = 1;
const STORE_NAME = "snapshots";
const CACHE_KEY = "internal_map_pins_v2";

export interface MapPinsCacheSnapshot {
  version: string;
  syncedAt: number;
  pins: MapApartmentPin[];
}

export interface MapPinsClientFilter {
  query?: string;
  /** @deprecated Dùng `districts`. Giữ tương thích ngược. */
  district?: string;
  districts?: string[];
  category?: string;
  priceRange?: string;
  roomType?: string;
  status?: string;
}

let memoryFallback: MapPinsCacheSnapshot | null = null;

function openMapPinsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function readMapPinsCache(): Promise<MapPinsCacheSnapshot | null> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return memoryFallback;
  }
  try {
    const db = await openMapPinsDb();
    try {
      const result = await new Promise<MapPinsCacheSnapshot | null>(
        (resolve, reject) => {
          const tx = db.transaction(STORE_NAME, "readonly");
          const req = tx.objectStore(STORE_NAME).get(CACHE_KEY);
          req.onsuccess = () => {
            const val = req.result as MapPinsCacheSnapshot | undefined;
            if (
              val &&
              typeof val.version === "string" &&
              typeof val.syncedAt === "number" &&
              Array.isArray(val.pins)
            ) {
              resolve(val);
            } else {
              resolve(null);
            }
          };
          req.onerror = () => reject(req.error);
        },
      );
      if (result) {
        memoryFallback = result;
        return result;
      }
      return memoryFallback;
    } finally {
      db.close();
    }
  } catch {
    return memoryFallback;
  }
}

export async function writeMapPinsCache(
  snapshot: MapPinsCacheSnapshot,
): Promise<void> {
  memoryFallback = snapshot;
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return;
  }
  try {
    const db = await openMapPinsDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(snapshot, CACHE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // IndexedDB bị chặn hoặc hết dung lượng -> fallback về RAM tạm an toàn
  }
}

export async function touchMapPinsCacheSyncedAt(
  syncedAt: number = Date.now(),
): Promise<void> {
  const existing = await readMapPinsCache();
  if (!existing) return;
  await writeMapPinsCache({ ...existing, syncedAt });
}

function normalizeVietnamese(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}

function splitFilterValues(raw?: string): string[] {
  if (!raw || raw === "all") return [];
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item && item !== "all");
}

type NormalizedPinStatusFilter =
  | "any"
  | "now"
  | "1m"
  | "2m"
  | "3m"
  | "rented"
  | "upcoming"
  | "unconfirmed";

function normalizeStatusFilter(raw?: string): NormalizedPinStatusFilter {
  if (!raw) return "any";
  const value = raw.trim().toLowerCase();
  if (
    value === "now" ||
    value === "available" ||
    value === "1" ||
    value === "true"
  ) {
    return "now";
  }
  if (value === "1m" || value === "2m" || value === "3m") {
    return value;
  }
  if (value === "rented") return "rented";
  if (value === "upcoming") return "upcoming";
  if (value === "unconfirmed") return "unconfirmed";
  return "any";
}

function matchesPinStatusFilter(
  pin: MapApartmentPin,
  statusFilter: NormalizedPinStatusFilter,
  nowMs: number,
): boolean {
  if (statusFilter === "any") return true;
  if (
    statusFilter === "now" ||
    statusFilter === "1m" ||
    statusFilter === "2m" ||
    statusFilter === "3m"
  ) {
    if (String(pin.status) === "hidden") return false;
    return matchesAvailabilityFilter(
      mapPinToAvailabilityInput(pin),
      statusFilter,
      nowMs,
    );
  }
  const resolved = resolveMapPinStatus(pin, nowMs);
  return resolved.statusTone === statusFilter;
}

export function filterMapPinsInMemory(
  pins: MapApartmentPin[],
  filters: MapPinsClientFilter,
  nowMs: number = Date.now(),
): MapApartmentPin[] {
  const districts = parseDistrictParam([
    ...(filters.districts ?? []),
    ...(filters.district ? [filters.district] : []),
  ]);
  const roomTypes = splitFilterValues(filters.roomType);
  const categories = splitFilterValues(filters.category);
  const parsedPriceRange =
    filters.priceRange && filters.priceRange !== "all"
      ? parsePriceRange(filters.priceRange)
      : null;
  const statusFilter = normalizeStatusFilter(filters.status);

  const trimmedQuery = filters.query?.trim() || "";
  const numericCode = /^(?:HR[- ]?|#)0*(\d{1,12})$/i.exec(trimmedQuery)?.[1];
  const publicCodeId = /^HR-([A-Za-z0-9_-]{1,128})$/i.exec(trimmedQuery)?.[1];
  const queryTokens =
    trimmedQuery && !numericCode && !publicCodeId
      ? normalizeVietnamese(trimmedQuery)
          .split(/\s+/)
          .filter(Boolean)
      : [];

  if (
    districts.length === 0 &&
    roomTypes.length === 0 &&
    categories.length === 0 &&
    !parsedPriceRange &&
    statusFilter === "any" &&
    !numericCode &&
    !publicCodeId &&
    queryTokens.length === 0
  ) {
    return pins;
  }

  const districtSet = districts.length > 0 ? new Set(districts) : null;
  const roomTypeSet = roomTypes.length > 0 ? new Set(roomTypes) : null;
  const categorySet = categories.length > 0 ? new Set(categories) : null;
  const publicCodeUpper = publicCodeId ? `HR-${publicCodeId}`.toUpperCase() : "";

  const result: MapApartmentPin[] = [];
  for (let i = 0; i < pins.length; i++) {
    const pin = pins[i];
    if (districtSet && !districtSet.has(pin.district)) continue;
    if (roomTypeSet && !roomTypeSet.has(pin.roomType)) continue;
    if (
      categorySet &&
      !categorySet.has(normalizeApartmentCategory(pin.category))
    ) {
      continue;
    }
    if (parsedPriceRange && !isPriceInRange(pin.price, parsedPriceRange)) {
      continue;
    }
    if (!matchesPinStatusFilter(pin, statusFilter, nowMs)) {
      continue;
    }

    if (numericCode) {
      const targetNum = String(Number(numericCode));
      const pinCode = (pin.publicCode || "").toUpperCase();
      const matchedNumeric =
        pinCode === `HR-${targetNum}` ||
        pinCode === `HR-${numericCode}` ||
        pinCode.replace(/^HR-0*/, "") === targetNum ||
        pin.id === numericCode;
      if (!matchedNumeric) continue;
    } else if (publicCodeId) {
      const matchedId =
        pin.id === publicCodeId ||
        (pin.publicCode || "").toUpperCase() === publicCodeUpper;
      if (!matchedId) continue;
    } else if (queryTokens.length > 0) {
      const haystack = normalizeVietnamese(
        `${pin.address} ${pin.district} ${pin.sourceCode} ${pin.publicCode} ${pin.roomType}`,
      );
      let allMatched = true;
      for (let t = 0; t < queryTokens.length; t++) {
        if (!haystack.includes(queryTokens[t])) {
          allMatched = false;
          break;
        }
      }
      if (!allMatched) continue;
    }

    result.push(pin);
  }

  return result;
}

export async function updateMapPinCoordsInCache(
  apartmentId: string,
  lat: number,
  lng: number,
): Promise<void> {
  const existing = await readMapPinsCache();
  if (!existing) return;
  const now = Date.now();
  let changed = false;
  const nextPins = existing.pins.map((pin) => {
    if (pin.id !== apartmentId) return pin;
    changed = true;
    return { ...pin, lat, lng, updatedAt: now };
  });
  if (!changed) return;
  await writeMapPinsCache({
    ...existing,
    syncedAt: now,
    pins: nextPins,
  });
}

export interface MapPinViewportBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

/**
 * Lọc danh sách pin bản đồ theo khung nhìn hiện tại hoàn toàn trong bộ nhớ (0 DB reads).
 */
export function filterPinsByViewport(
  pins: ReadonlyArray<MapApartmentPin>,
  viewport: MapPinViewportBounds | null,
): MapApartmentPin[] {
  if (!viewport) return [...pins];
  const result: MapApartmentPin[] = [];
  for (let i = 0; i < pins.length; i++) {
    const pin = pins[i];
    if (
      pin.lat >= viewport.south &&
      pin.lat <= viewport.north &&
      pin.lng >= viewport.west &&
      pin.lng <= viewport.east
    ) {
      result.push(pin);
    }
  }
  return result;
}

/**
 * Sắp xếp danh sách pin theo đúng tùy chọn sort trên URL trong bộ nhớ (Schwartzian transform O(N) cho `available`).
 * Hỗ trợ cả định dạng gạch ngang (`price-asc`, `price-desc`) lẫn gạch dưới (`price_asc`, `price_desc`).
 */
export function sortMapPins(
  pins: ReadonlyArray<MapApartmentPin>,
  sort?: string | null,
  nowMs: number = Date.now(),
): MapApartmentPin[] {
  const list = [...pins];
  if (sort === "price-asc" || sort === "price_asc") {
    list.sort(
      (a, b) =>
        (a.price > 0 ? a.price : Number.MAX_SAFE_INTEGER) -
          (b.price > 0 ? b.price : Number.MAX_SAFE_INTEGER) ||
        (b.updatedAt || 0) - (a.updatedAt || 0),
    );
    return list;
  }
  if (sort === "price-desc" || sort === "price_desc") {
    list.sort(
      (a, b) =>
        (b.price || 0) - (a.price || 0) ||
        (b.updatedAt || 0) - (a.updatedAt || 0),
    );
    return list;
  }
  if (sort === "available") {
    const todayStartMs = getVietnamTodayStartMs(nowMs);
    const keyed = list.map((pin) => {
      const rank = getAvailabilitySortRankWithToday(
        mapPinToAvailabilityInput(pin),
        nowMs,
        todayStartMs,
      );
      return {
        pin,
        tier: rank.tier,
        dateMs: rank.dateMs,
        recency: pin.updatedAt || 0,
      };
    });
    keyed.sort(
      (a, b) =>
        a.tier - b.tier ||
        a.dateMs - b.dateMs ||
        b.recency - a.recency,
    );
    return keyed.map((item) => item.pin);
  }
  if (sort === "area_desc" || sort === "area-desc") {
    list.sort(
      (a, b) =>
        (b.area || 0) - (a.area || 0) ||
        (b.updatedAt || 0) - (a.updatedAt || 0),
    );
    return list;
  }
  if (sort === "area_asc" || sort === "area-asc") {
    list.sort(
      (a, b) =>
        (a.area > 0 ? a.area : Number.MAX_SAFE_INTEGER) -
          (b.area > 0 ? b.area : Number.MAX_SAFE_INTEGER) ||
        (b.updatedAt || 0) - (a.updatedAt || 0),
    );
    return list;
  }
  list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return list;
}

/**
 * Chuyển đổi MapApartmentPin sang đối tượng Apartment đầy đủ trường để ApartmentCard hiển thị
 * trực tiếp mà KHÔNG phát sinh lượt đọc Firestore (có sẵn `sourceCode` trên object).
 * Ưu tiên giữ lại bản ghi Apartment đầy đủ từ SSR nếu căn hộ thuộc trang hiện tại,
 * và bổ sung danh sách ảnh đầy đủ (`extraImageUrls`) khi đã tải từ RAM snapshot.
 */
export function mapPinToApartmentCardData(
  pin: MapApartmentPin,
  fallbackApartment?: Apartment,
  extraImageUrls?: ReadonlyArray<string>,
): Apartment {
  const validExtraImages =
    extraImageUrls && extraImageUrls.length > 0
      ? extraImageUrls.filter((u) => typeof u === "string" && u.trim().length > 0)
      : null;

  if (fallbackApartment) {
    const fallbackImages = Array.isArray(fallbackApartment.imageUrls)
      ? fallbackApartment.imageUrls
      : [];
    const mergedImages =
      fallbackImages.length > 0
        ? validExtraImages && validExtraImages.length > fallbackImages.length
          ? validExtraImages
          : fallbackImages
        : validExtraImages ?? (pin.thumbnail ? [pin.thumbnail] : []);

    return {
      ...fallbackApartment,
      imageUrls: mergedImages,
      sourceCode: fallbackApartment.sourceCode ?? pin.sourceCode ?? "",
      geo: {
        ...(fallbackApartment.geo ?? {}),
        lat: pin.lat,
        lng: pin.lng,
      },
    };
  }

  const updatedSeconds =
    Number.isFinite(pin.updatedAt) && pin.updatedAt > 0
      ? pin.updatedAt > 1e12
        ? Math.floor(pin.updatedAt / 1000)
        : Math.floor(pin.updatedAt)
      : 0;
  const createdRaw = pin.createdAt ?? pin.updatedAt;
  const createdSeconds =
    Number.isFinite(createdRaw) && createdRaw > 0
      ? createdRaw > 1e12
        ? Math.floor(createdRaw / 1000)
        : Math.floor(createdRaw)
      : updatedSeconds;
  const publicNumber =
    resolvePublicNumber({ publicCode: pin.publicCode }) ?? undefined;

  return {
    id: pin.id,
    title: pin.address?.trim() || "Căn hộ cho thuê",
    address: pin.address?.trim() || "",
    sourceCode: pin.sourceCode || "",
    publicNumber,
    category: normalizeApartmentCategory(pin.category) as ApartmentCategory,
    roomType: (pin.roomType || "other") as RoomType,
    area: Number.isFinite(pin.area) ? pin.area : 0,
    district: pin.district || "",
    price: Number.isFinite(pin.price) ? pin.price : 0,
    details: "",
    landlordPhoneNumber: "",
    commission: pin.commission ?? undefined,
    imageUrls: validExtraImages ?? (pin.thumbnail ? [pin.thumbnail] : []),
    status: (pin.status || "available") as ApartmentStatus,
    availabilityCheckedAt: pin.availabilityCheckedAt,
    expectedAvailableDate: pin.expectedAvailableDate,
    manualUnconfirmed: pin.manualUnconfirmed,
    geo: { lat: pin.lat, lng: pin.lng },
    createdAt: { seconds: createdSeconds, nanoseconds: 0 },
    updatedAt: { seconds: updatedSeconds, nanoseconds: 0 },
  };
}
