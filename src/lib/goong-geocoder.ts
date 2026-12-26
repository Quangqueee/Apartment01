import {
  geocodeAddressWithFallback,
  getGeoapifyApiKey,
  hasValidApartmentGeo,
  isWithinHanoiBounds,
  selectPrioritizedQueries,
  type GeocodeFallbackResult,
} from "./geoapify-geocoder";
import {
  haversineDistanceMeters,
  isCentroidFallbackCoords,
  isPreciseInternalGeo,
  isWithinDistrictBounds,
  normalizeDistrictKey,
} from "./hanoi-geo";
import {
  buildGeocodeQueries,
  findCanonicalDistrict,
  parseVietnameseAddress,
} from "./vietnamese-address-parser";
import type { ApartmentGeo, ApartmentGeoPrecision } from "./types";

export type GeocodeProviderName = "internal_inherit" | "goong" | "geoapify";

export const GOONG_FORWARD_GEOCODE_ENDPOINT = "https://rsapi.goong.io/geocode";
export const GOONG_DEFAULT_RATE_LIMIT_RPS = 5;
export const GOONG_DEFAULT_REQUEST_TIMEOUT_MS = 5_000;

const COARSE_GOONG_TYPES = new Set([
  "administrative_area_level_1",
  "administrative_area_level_2",
  "administrative_area_level_3",
  "locality",
  "country",
  "postal_code",
  "political",
]);

const PRECISE_GOONG_TYPES = new Set([
  "street_address",
  "premise",
  "subpremise",
  "establishment",
  "point_of_interest",
]);

const BUILDING_KEYWORD_RE =
  /\b(?:toa|toa nha|chung cu|kdt|khu do thi|vinhomes|masteri|sunshine|goldmark|imperia|royal|times city|metropolis|keangnam|indochina|discovery|tower|building|residence|residences|plaza|complex|park hill|green bay|skylake|d'capitale|d capitale|starlake|ciputra|ngoai giao doan|the matrix|the manor|the ze|mipec|mandarin|lancaster|lotte|diamond|golden|flc|ct\d+[a-z]?|hh\d+[a-z]?|n0\d+[a-z]?|17t\d+|24t\d+|34t)\b/i;

function foldAddressText(value: string): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9/\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Đọc khóa API Goong Maps CHỈ từ biến môi trường phía máy chủ (tuyệt đối không dùng NEXT_PUBLIC_*).
 */
export function getGoongApiKey(): string {
  return process.env.GOONG_API_KEY?.trim() || "";
}

/**
 * Bộ điều tiết tốc độ gọi API theo giới hạn yêu cầu/giây (mặc định ~5 req/s cho Goong Maps).
 */
export interface RateLimiter {
  acquire: (deadlineAt?: number) => Promise<boolean>;
}

export function createRateLimiter(
  requestsPerSecond: number = GOONG_DEFAULT_RATE_LIMIT_RPS,
): RateLimiter {
  const minIntervalMs = Math.max(
    1,
    Math.ceil(1000 / Math.max(1, requestsPerSecond)),
  );
  let nextSlotAt = 0;
  let queue: Promise<void> = Promise.resolve();

  return {
    acquire(deadlineAt?: number): Promise<boolean> {
      const task = queue.then(async () => {
        const now = Date.now();
        const scheduledAt = Math.max(now, nextSlotAt);
        if (deadlineAt !== undefined && scheduledAt >= deadlineAt) {
          return false;
        }
        const waitMs = scheduledAt - now;
        nextSlotAt = scheduledAt + minIntervalMs;
        if (waitMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
        return deadlineAt === undefined || Date.now() < deadlineAt;
      });
      queue = task.then(
        () => undefined,
        () => undefined,
      );
      return task;
    },
  };
}

/**
 * Chuẩn hóa khóa địa chỉ dùng để gom trùng trong lô và đối chiếu Tầng 0 (Kế thừa nội bộ).
 * Tự động lược số phòng/tầng, chuẩn hóa ngõ/ngách/phố/quận qua `parseVietnameseAddress`.
 */
export function buildNormalizedAddressKeys(
  rawAddress?: string | null,
  district?: string | null,
): {
  dedupeKey: string;
  inheritKeys: string[];
} {
  const parsed = parseVietnameseAddress(rawAddress, district);
  const districtKey = normalizeDistrictKey(parsed.district || district || "");
  const streetKey = foldAddressText(parsed.street);
  const alleyKey = foldAddressText(parsed.alley);
  const subAlleyKey = foldAddressText(parsed.subAlley);
  const houseKey = foldAddressText(parsed.houseNumber);
  const cleanedKey = foldAddressText(parsed.cleaned);

  const inheritKeys: string[] = [];
  if (houseKey && streetKey) {
    inheritKeys.push(
      `house|${districtKey}|${streetKey}|${alleyKey}|${subAlleyKey}|${houseKey}`,
    );
  }
  if (cleanedKey) {
    const words = cleanedKey.split(" ").filter(Boolean);
    const hasBuildingSignal =
      BUILDING_KEYWORD_RE.test(cleanedKey) ||
      (Boolean(houseKey) && words.length >= 2);
    if (hasBuildingSignal && words.length >= 2) {
      inheritKeys.push(`building|${districtKey}|${cleanedKey}`);
    }
  }

  const dedupeKey =
    inheritKeys[0] ||
    `raw|${districtKey}|${cleanedKey || foldAddressText(rawAddress || "")}`;

  return { dedupeKey, inheritKeys };
}

export interface InternalGeoDonorInput {
  id: string;
  publicNumber?: number | null;
  district?: string | null;
  address?: string | null;
  geo?: ApartmentGeo | null;
}

export interface InternalGeoDonorRecord {
  id: string;
  publicNumber: number | null;
  lat: number;
  lng: number;
  precision: ApartmentGeoPrecision;
  isManual: boolean;
  confidence: number;
  matchedDistrict: string;
}

export type InternalGeoIndex = Map<string, InternalGeoDonorRecord>;

function isTrustedInheritPrecision(
  precision: unknown,
): precision is ApartmentGeoPrecision {
  return (
    precision === "exact" || precision === "sub_alley" || precision === "alley"
  );
}

/**
 * Xây dựng chỉ mục Tầng 0 từ toàn bộ căn hộ đã có tọa độ chuẩn / ghim tay trong DB.
 * Ưu tiên tuyệt đối căn ghim tay (`source === "manual"`), bỏ qua các căn bị dồn cụm hoặc chỉ ở mức đường/phố.
 */
export function buildInternalGeoIndex(
  records: ReadonlyArray<InternalGeoDonorInput>,
  suspectClusterDocIds?: ReadonlySet<string>,
): InternalGeoIndex {
  const index: InternalGeoIndex = new Map();

  for (const record of records) {
    const geo = record.geo;
    if (!geo || !hasValidApartmentGeo(geo)) continue;

    const district = (record.district || "").trim();
    const isManual =
      typeof geo.source === "string" &&
      geo.source.trim().toLowerCase() === "manual";

    if (isManual) {
      if (district && !isWithinDistrictBounds(geo.lat, geo.lng, district)) {
        continue;
      }
    } else {
      if (suspectClusterDocIds?.has(record.id)) continue;
      if (!isPreciseInternalGeo(geo, district)) continue;
      if (!isTrustedInheritPrecision(geo.precision)) continue;
    }

    const rawAddress = (record.address || "").trim();
    if (!rawAddress) continue;

    const { inheritKeys } = buildNormalizedAddressKeys(rawAddress, district);
    if (inheritKeys.length === 0) continue;

    const donorPrecision: ApartmentGeoPrecision = isManual
      ? isTrustedInheritPrecision(geo.precision)
        ? geo.precision
        : "exact"
      : (geo.precision as ApartmentGeoPrecision);

    const donorConfidence = isManual
      ? 0.98
      : typeof geo.confidence === "number" && Number.isFinite(geo.confidence)
        ? Math.max(0.85, Math.min(0.95, geo.confidence))
        : 0.88;

    const candidate: InternalGeoDonorRecord = {
      id: record.id,
      publicNumber:
        typeof record.publicNumber === "number" ? record.publicNumber : null,
      lat: Number(geo.lat.toFixed(6)),
      lng: Number(geo.lng.toFixed(6)),
      precision: donorPrecision,
      isManual,
      confidence: Number(donorConfidence.toFixed(3)),
      matchedDistrict:
        geo.matchedDistrict ||
        findCanonicalDistrict(district) ||
        district,
    };

    const precisionScore = (p: ApartmentGeoPrecision) =>
      p === "exact" ? 3 : p === "sub_alley" ? 2 : p === "alley" ? 1 : 0;

    for (const key of inheritKeys) {
      const existing = index.get(key);
      if (!existing) {
        index.set(key, candidate);
        continue;
      }
      // Ưu tiên: ghim tay > độ chính xác cao hơn > độ tin cậy cao hơn
      const replace =
        (candidate.isManual && !existing.isManual) ||
        (candidate.isManual === existing.isManual &&
          (precisionScore(candidate.precision) > precisionScore(existing.precision) ||
            (precisionScore(candidate.precision) === precisionScore(existing.precision) &&
              candidate.confidence > existing.confidence)));
      if (replace) {
        index.set(key, candidate);
      }
    }
  }

  return index;
}

/**
 * Tra cứu Tầng 0 (0đ / 0 lượt gọi API): trả về tọa độ kế thừa nếu tìm thấy căn cùng tòa/số nhà đã chuẩn hóa.
 */
export function lookupInternalInheritedGeo(params: {
  apartmentId?: string;
  rawAddress: string;
  district?: string | null;
  index: InternalGeoIndex;
}): ApartmentGeo | null {
  const { apartmentId, rawAddress, district, index } = params;
  if (!index || index.size === 0 || !rawAddress.trim()) return null;

  const { inheritKeys } = buildNormalizedAddressKeys(rawAddress, district);
  for (const key of inheritKeys) {
    const donor = index.get(key);
    if (!donor) continue;
    if (apartmentId && donor.id === apartmentId) continue;

    const donorLabel =
      donor.publicNumber && donor.publicNumber > 0
        ? `HR-${String(donor.publicNumber).padStart(6, "0")}`
        : donor.id.slice(0, 8);

    return {
      lat: donor.lat,
      lng: donor.lng,
      precision: donor.precision,
      source: "internal_inherit",
      confidence: donor.confidence,
      queryUsed: donor.isManual
        ? `Kế thừa từ ${donorLabel} (ghim tay)`
        : `Kế thừa từ ${donorLabel}`,
      geocodedAt: new Date().toISOString(),
      ...(donor.matchedDistrict ? { matchedDistrict: donor.matchedDistrict } : {}),
    };
  }

  return null;
}

interface GoongGeocodeResultItem {
  formatted_address?: string;
  name?: string;
  address?: string;
  types?: string[];
  compound?: {
    district?: string;
    commune?: string;
    province?: string;
  };
  address_components?: Array<{
    long_name?: string;
    short_name?: string;
  }>;
  geometry?: {
    location?: {
      lat?: number;
      lng?: number;
    };
  };
}

interface GoongGeocodeResponse {
  status?: string;
  results?: GoongGeocodeResultItem[];
  error_message?: string;
}

function checkGoongDistrictMatch(
  item: GoongGeocodeResultItem,
  targetDistrict: string,
): { ok: boolean; matchedDistrict: string } {
  const targetCanonical =
    findCanonicalDistrict(targetDistrict) || targetDistrict.trim();
  const targetKey = normalizeDistrictKey(targetCanonical);
  if (!targetKey) return { ok: true, matchedDistrict: "" };

  const adminCandidates = [
    item.compound?.district,
    ...(Array.isArray(item.address_components)
      ? item.address_components.map((c) => c.long_name)
      : []),
  ]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);

  for (const field of adminCandidates) {
    const found = findCanonicalDistrict(field);
    if (found) {
      if (normalizeDistrictKey(found) === targetKey) {
        return { ok: true, matchedDistrict: found };
      }
      return { ok: false, matchedDistrict: found };
    }
  }

  const formatted = typeof item.formatted_address === "string" ? item.formatted_address : "";
  if (formatted) {
    const foundInFormatted = findCanonicalDistrict(formatted);
    if (foundInFormatted) {
      if (normalizeDistrictKey(foundInFormatted) === targetKey) {
        return { ok: true, matchedDistrict: foundInFormatted };
      }
      return { ok: false, matchedDistrict: foundInFormatted };
    }
  }

  return { ok: false, matchedDistrict: "" };
}

function isCoarseOnlyGoongTypes(types?: string[]): boolean {
  if (!Array.isArray(types) || types.length === 0) return false;
  const lowered = types.map((t) => String(t || "").trim().toLowerCase()).filter(Boolean);
  if (lowered.length === 0) return false;
  if (lowered.some((t) => PRECISE_GOONG_TYPES.has(t) || t === "route")) {
    return false;
  }
  return lowered.every((t) => COARSE_GOONG_TYPES.has(t));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveGoongPrecisionAndConfidence(
  item: GoongGeocodeResultItem,
  candidatePrecision: ApartmentGeoPrecision,
  parsed: ReturnType<typeof parseVietnameseAddress>,
): { precision: ApartmentGeoPrecision; confidence: number } {
  const textFolded = foldAddressText(
    `${item.name || ""} ${item.address || ""} ${item.formatted_address || ""}`,
  );
  const types = Array.isArray(item.types)
    ? item.types.map((t) => String(t || "").toLowerCase())
    : [];
  const isRouteOnly =
    types.includes("route") &&
    !types.some((t) => PRECISE_GOONG_TYPES.has(t));

  if (candidatePrecision === "street") {
    return { precision: "street", confidence: 0.45 };
  }

  if (candidatePrecision === "exact") {
    const houseFolded = foldAddressText(parsed.houseNumber);
    const alleyFolded = foldAddressText(parsed.alley);
    const hasHouseMatch =
      Boolean(houseFolded) &&
      new RegExp(`(?:^|\\s|/)${escapeRegExp(houseFolded)}(?:$|\\s|/)`, "i").test(
        textFolded,
      );
    const hasPremiseType = types.some((t) => PRECISE_GOONG_TYPES.has(t));

    if (!isRouteOnly && (hasHouseMatch || hasPremiseType || !houseFolded)) {
      return { precision: "exact", confidence: 0.92 };
    }
    if (
      alleyFolded &&
      new RegExp(`(?:ngo|ngach)\\s*${escapeRegExp(alleyFolded)}\\b`, "i").test(
        textFolded,
      )
    ) {
      return { precision: "alley", confidence: 0.78 };
    }
    return { precision: "street", confidence: 0.45 };
  }

  if (candidatePrecision === "sub_alley") {
    if (isRouteOnly) return { precision: "street", confidence: 0.45 };
    return { precision: "sub_alley", confidence: 0.84 };
  }

  if (candidatePrecision === "alley") {
    if (isRouteOnly) return { precision: "street", confidence: 0.45 };
    return { precision: "alley", confidence: 0.78 };
  }

  return { precision: "street", confidence: 0.45 };
}

export interface GoongGeocodeResult {
  found: boolean;
  geo: ApartmentGeo | null;
  apiCalls: number;
  stoppedByLimit: boolean;
  /** True khi Goong bị lỗi key / chạm quota nên chuyển thẳng sang dự phòng cho phần còn lại của lô. */
  disableGoongForBatch?: boolean;
  /** True khi gặp lỗi tạm thời (mạng, timeout, 429, 5xx, hết hạn mức) — tuyệt đối không đánh dấu Tạm bỏ qua. */
  transientError?: boolean;
  timedOut?: boolean;
  error?: string;
}

/**
 * Tầng 1 — Gọi DUY NHẤT Goong Maps Forward Geocoding API (`https://rsapi.goong.io/geocode`).
 * Tuyệt đối không gọi Place Detail hay Autocomplete để giữ chi phí thấp nhất.
 */
export async function geocodeAddressWithGoong(params: {
  rawAddress: string;
  district?: string | null;
  apiKey: string;
  maxCredits: number;
  blockedClusterPoints?: Array<{ lat: number; lng: number }>;
  fetchImpl?: typeof fetch;
  rateLimiter?: RateLimiter;
  maxQueries?: number;
  requestTimeoutMs?: number;
  deadlineAt?: number;
}): Promise<GoongGeocodeResult> {
  const { rawAddress, district, apiKey, maxCredits, blockedClusterPoints } = params;
  const fetchFn = params.fetchImpl ?? fetch;
  const maxQueries = Math.max(1, params.maxQueries ?? 3);
  const requestTimeoutMs = Math.max(
    500,
    params.requestTimeoutMs ?? GOONG_DEFAULT_REQUEST_TIMEOUT_MS,
  );
  const deadlineAt = params.deadlineAt ?? Date.now() + 14_000;

  if (!apiKey) {
    return {
      found: false,
      geo: null,
      apiCalls: 0,
      stoppedByLimit: false,
      error: "Chưa cấu hình GOONG_API_KEY.",
    };
  }

  const parsed = parseVietnameseAddress(rawAddress, district);
  const resolvedDistrict = parsed.district || district?.trim() || "";
  const allQueries = buildGeocodeQueries(rawAddress, district).filter(
    (candidate) => candidate.precision !== "district",
  );

  if (parsed.street) {
    const cleanStreetQuery = resolvedDistrict
      ? `${parsed.street}, ${resolvedDistrict}, Hà Nội`
      : `${parsed.street}, Hà Nội`;
    const normalizedStreetKey = cleanStreetQuery.trim().toLowerCase();
    if (
      !allQueries.some(
        (c) => c.query.trim().toLowerCase() === normalizedStreetKey,
      )
    ) {
      allQueries.push({ query: cleanStreetQuery, precision: "street" });
    }
  }

  if (allQueries.length === 0) {
    return {
      found: false,
      geo: null,
      apiCalls: 0,
      stoppedByLimit: false,
      error: "Không đủ thông tin địa chỉ hoặc quận để tạo truy vấn.",
    };
  }

  const limitedQueries = selectPrioritizedQueries(allQueries, maxQueries);

  let apiCalls = 0;
  let timedOut = false;
  let hadTransientFailure = false;
  let okResponses = 0;
  let lastFailure = "";
  let bestStreetFallback: ApartmentGeo | null = null;

  for (let qIdx = 0; qIdx < limitedQueries.length; qIdx += 1) {
    const candidate = limitedQueries[qIdx];
    if (Date.now() >= deadlineAt) {
      timedOut = true;
      hadTransientFailure = true;
      lastFailure = lastFailure || "Quá thời gian tra cứu Goong Maps.";
      break;
    }
    if (apiCalls >= maxCredits) {
      return {
        found: Boolean(bestStreetFallback),
        geo: bestStreetFallback,
        apiCalls,
        stoppedByLimit: !bestStreetFallback,
        ...(!bestStreetFallback ? { transientError: true } : {}),
      };
    }

    if (params.rateLimiter) {
      const slotOk = await params.rateLimiter.acquire(deadlineAt);
      if (!slotOk) {
        timedOut = true;
        hadTransientFailure = true;
        lastFailure = lastFailure || "Quá thời gian chờ giới hạn tốc độ Goong.";
        break;
      }
    }

    apiCalls += 1;
    const url = new URL(GOONG_FORWARD_GEOCODE_ENDPOINT);
    url.searchParams.set("address", candidate.query);
    url.searchParams.set("api_key", apiKey);

    try {
      const response = await fetchFn(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(
          Math.max(500, Math.min(requestTimeoutMs, deadlineAt - Date.now())),
        ),
      });

      if (!response.ok) {
        hadTransientFailure = true;
        lastFailure = `Goong trả về HTTP ${response.status}`;
        if (
          response.status === 401 ||
          response.status === 403 ||
          response.status === 429
        ) {
          return {
            found: false,
            geo: null,
            apiCalls,
            stoppedByLimit: response.status === 429,
            disableGoongForBatch: true,
            transientError: true,
            error: lastFailure,
          };
        }
        continue;
      }

      okResponses += 1;
      const payload = (await response.json()) as GoongGeocodeResponse;
      const status = String(payload?.status || "").trim().toUpperCase();
      if (status === "OVER_QUERY_LIMIT" || status === "REQUEST_DENIED") {
        return {
          found: false,
          geo: null,
          apiCalls,
          stoppedByLimit: status === "OVER_QUERY_LIMIT",
          disableGoongForBatch: true,
          transientError: true,
          error: payload?.error_message || `Goong trả về trạng thái ${status}`,
        };
      }

      const items = Array.isArray(payload?.results) ? payload.results : [];
      if (items.length === 0) continue;

      for (const item of items) {
        const lat = Number(item?.geometry?.location?.lat);
        const lng = Number(item?.geometry?.location?.lng);
        if (!isWithinHanoiBounds(lat, lng)) continue;
        if (isCoarseOnlyGoongTypes(item.types)) continue;
        if (isCentroidFallbackCoords(lat, lng)) continue;

        if (
          blockedClusterPoints &&
          blockedClusterPoints.some(
            (pt) => haversineDistanceMeters(lat, lng, pt.lat, pt.lng) <= 25,
          )
        ) {
          continue;
        }

        let matchedDistrict = "";
        if (resolvedDistrict) {
          if (!isWithinDistrictBounds(lat, lng, resolvedDistrict)) continue;
          const distCheck = checkGoongDistrictMatch(item, resolvedDistrict);
          if (!distCheck.ok) continue;
          matchedDistrict = distCheck.matchedDistrict;
        }

        const { precision, confidence } = resolveGoongPrecisionAndConfidence(
          item,
          candidate.precision,
          parsed,
        );

        const geo: ApartmentGeo = {
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          precision,
          source: "goong",
          queryUsed: candidate.query,
          geocodedAt: new Date().toISOString(),
          confidence,
          ...(matchedDistrict ? { matchedDistrict } : {}),
        };

        if (!isPreciseInternalGeo(geo, resolvedDistrict || district)) {
          continue;
        }

        // Nếu truy vấn chi tiết bị Goong hạ xuống tâm đường trong khi phía sau vẫn còn bậc ngách/đầu ngõ,
        // lưu tạm làm phương án dự phòng và thử tiếp bậc đầu ngõ trước khi chốt tâm đường.
        const hasAlleyAhead = limitedQueries
          .slice(qIdx + 1)
          .some((q) => q.precision === "sub_alley" || q.precision === "alley");
        if (precision === "street" && hasAlleyAhead) {
          if (!bestStreetFallback) bestStreetFallback = geo;
          break;
        }

        return {
          found: true,
          geo,
          apiCalls,
          stoppedByLimit: false,
        };
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === "TimeoutError" || err.name === "AbortError")
      ) {
        timedOut = true;
        hadTransientFailure = true;
        lastFailure = "Goong Maps phản hồi quá chậm (timeout).";
        continue;
      }
      return {
        found: false,
        geo: bestStreetFallback,
        apiCalls,
        stoppedByLimit: false,
        transientError: !bestStreetFallback,
        error: err instanceof Error ? err.message : "Lỗi mạng khi gọi Goong Maps.",
      };
    }
  }

  if (bestStreetFallback) {
    return {
      found: true,
      geo: bestStreetFallback,
      apiCalls,
      stoppedByLimit: false,
    };
  }

  return {
    found: false,
    geo: null,
    apiCalls,
    stoppedByLimit: false,
    ...(timedOut ? { timedOut: true } : {}),
    ...(hadTransientFailure ? { transientError: true } : {}),
    ...((okResponses === 0 || hadTransientFailure) && lastFailure
      ? { error: lastFailure }
      : {}),
  };
}

export interface ThreeTierGeocodeResult {
  found: boolean;
  geo: ApartmentGeo | null;
  provider: GeocodeProviderName | null;
  /** Tổng số lượt gọi API ngoài thực tế (0 khi kế thừa nội bộ). */
  apiCalls: number;
  /** Tương thích ngược với trường creditsSpent cũ. */
  creditsSpent: number;
  stoppedByLimit: boolean;
  goongDisabledForBatch?: boolean;
  usedFallbackFromGoong?: boolean;
  /** True khi gặp lỗi tạm thời (mạng, timeout, 429, 5xx, hết hạn mức) — tuyệt đối không đánh dấu Tạm bỏ qua. */
  transientError?: boolean;
  timedOut?: boolean;
  error?: string;
}

/**
 * Kiến trúc tra cứu tọa độ ưu tiên 3 tầng:
 * - Tầng 0: Kế thừa nội bộ từ căn cùng tòa nhà / số nhà đã chuẩn hóa (0 lượt gọi API)
 * - Tầng 1: Goong Maps Forward Geocoding API (khi có GOONG_API_KEY)
 * - Tầng 2: Dự phòng Geoapify (ưu tiên đầu ngõ trước khi hạ về tâm đường)
 */
export async function geocodeAddress3Tier(params: {
  apartmentId?: string;
  rawAddress: string;
  district?: string | null;
  internalIndex?: InternalGeoIndex;
  goongApiKey?: string;
  geoapifyApiKey?: string;
  goongDisabled?: boolean;
  maxCredits: number;
  blockedClusterPoints?: Array<{ lat: number; lng: number }>;
  fetchImpl?: typeof fetch;
  goongRateLimiter?: RateLimiter;
  goongMaxQueries?: number;
  geoapifyMaxQueries?: number;
  goongTimeoutMs?: number;
  geoapifyTimeoutMs?: number;
  deadlineAt?: number;
}): Promise<ThreeTierGeocodeResult> {
  const {
    apartmentId,
    rawAddress,
    district,
    internalIndex,
    blockedClusterPoints,
    fetchImpl,
    goongRateLimiter,
  } = params;
  const deadlineAt = params.deadlineAt ?? Date.now() + 14_000;

  // === TẦNG 0: KẾ THỪA NỘI BỘ (0đ / 0 API CALLS) ===
  if (internalIndex) {
    const inherited = lookupInternalInheritedGeo({
      apartmentId,
      rawAddress,
      district,
      index: internalIndex,
    });
    if (inherited) {
      return {
        found: true,
        geo: inherited,
        provider: "internal_inherit",
        apiCalls: 0,
        creditsSpent: 0,
        stoppedByLimit: false,
      };
    }
  }

  const goongKey =
    params.goongApiKey !== undefined ? params.goongApiKey.trim() : getGoongApiKey();
  const geoapifyKey =
    params.geoapifyApiKey !== undefined
      ? params.geoapifyApiKey.trim()
      : getGeoapifyApiKey();

  let totalApiCalls = 0;
  let remainingBudget = Math.max(0, params.maxCredits);
  let goongDisabledForBatch = Boolean(params.goongDisabled);
  let goongAttempted = false;
  let goongError: string | undefined;
  let goongTimedOut = false;
  let goongStoppedByLimit = false;
  let goongTransientError = false;

  // === TẦNG 1: GOONG MAPS FORWARD GEOCODING ===
  if (goongKey && !goongDisabledForBatch && remainingBudget > 0) {
    goongAttempted = true;
    const goongRes = await geocodeAddressWithGoong({
      rawAddress,
      district,
      apiKey: goongKey,
      maxCredits: remainingBudget,
      blockedClusterPoints,
      fetchImpl,
      rateLimiter: goongRateLimiter,
      maxQueries: params.goongMaxQueries ?? 3,
      requestTimeoutMs: params.goongTimeoutMs ?? GOONG_DEFAULT_REQUEST_TIMEOUT_MS,
      deadlineAt,
    });
    totalApiCalls += goongRes.apiCalls;
    remainingBudget = Math.max(0, remainingBudget - goongRes.apiCalls);
    if (goongRes.disableGoongForBatch) {
      goongDisabledForBatch = true;
    }
    if (goongRes.stoppedByLimit) goongStoppedByLimit = true;
    if (goongRes.transientError) goongTransientError = true;
    if (goongRes.timedOut) goongTimedOut = true;
    if (goongRes.error) goongError = goongRes.error;

    if (goongRes.found && goongRes.geo) {
      return {
        found: true,
        geo: goongRes.geo,
        provider: "goong",
        apiCalls: totalApiCalls,
        creditsSpent: totalApiCalls,
        stoppedByLimit: false,
        ...(goongDisabledForBatch ? { goongDisabledForBatch: true } : {}),
      };
    }
  }

  // === TẦNG 2: DỰ PHÒNG GEOAPIFY (0đ) ===
  if (geoapifyKey && remainingBudget > 0 && Date.now() < deadlineAt) {
    const geoapifyRes: GeocodeFallbackResult = await geocodeAddressWithFallback({
      rawAddress,
      district,
      apiKey: geoapifyKey,
      maxCredits: remainingBudget,
      blockedClusterPoints,
      fetchImpl,
      maxQueries: params.geoapifyMaxQueries ?? 4,
      requestTimeoutMs: params.geoapifyTimeoutMs ?? 5_500,
      deadlineAt,
    });
    totalApiCalls += geoapifyRes.creditsSpent;

    if (geoapifyRes.found && geoapifyRes.geo) {
      return {
        found: true,
        geo: geoapifyRes.geo,
        provider: "geoapify",
        apiCalls: totalApiCalls,
        creditsSpent: totalApiCalls,
        stoppedByLimit: false,
        ...(goongDisabledForBatch ? { goongDisabledForBatch: true } : {}),
        ...(goongAttempted ? { usedFallbackFromGoong: true } : {}),
      };
    }

    const combinedTransient = Boolean(
      geoapifyRes.transientError ||
        geoapifyRes.stoppedByLimit ||
        geoapifyRes.timedOut ||
        goongTransientError ||
        goongStoppedByLimit ||
        goongTimedOut,
    );
    return {
      found: false,
      geo: null,
      provider: null,
      apiCalls: totalApiCalls,
      creditsSpent: totalApiCalls,
      stoppedByLimit: Boolean(geoapifyRes.stoppedByLimit),
      ...(goongDisabledForBatch ? { goongDisabledForBatch: true } : {}),
      ...(goongAttempted ? { usedFallbackFromGoong: true } : {}),
      ...(combinedTransient ? { transientError: true } : {}),
      ...(geoapifyRes.timedOut || goongTimedOut ? { timedOut: true } : {}),
      ...(geoapifyRes.error || goongError
        ? { error: geoapifyRes.error || goongError }
        : {}),
    };
  }

  // Không có key ngoài hoặc đã cạn hạn mức / hết giờ
  if (!goongKey && !geoapifyKey) {
    return {
      found: false,
      geo: null,
      provider: null,
      apiCalls: 0,
      creditsSpent: 0,
      stoppedByLimit: false,
      transientError: true,
      error:
        "Không tìm thấy căn trùng để kế thừa nội bộ và chưa cấu hình GOONG_API_KEY hay GEOAPIFY_API_KEY.",
    };
  }

  const finalStoppedByLimit =
    goongStoppedByLimit || (remainingBudget <= 0 && !goongError);
  const finalTransient = Boolean(
    finalStoppedByLimit ||
      goongTransientError ||
      goongTimedOut ||
      (goongDisabledForBatch && !geoapifyKey) ||
      Date.now() >= deadlineAt,
  );

  return {
    found: false,
    geo: null,
    provider: null,
    apiCalls: totalApiCalls,
    creditsSpent: totalApiCalls,
    stoppedByLimit: finalStoppedByLimit,
    ...(goongDisabledForBatch ? { goongDisabledForBatch: true } : {}),
    ...(finalTransient ? { transientError: true } : {}),
    ...(goongTimedOut ? { timedOut: true } : {}),
    ...(goongError ? { error: goongError } : {}),
  };
}
