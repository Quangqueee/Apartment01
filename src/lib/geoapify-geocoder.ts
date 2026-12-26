import {
  buildGeocodeQueries,
  findCanonicalDistrict,
  parseVietnameseAddress,
  type GeocodeQueryCandidate,
} from "./vietnamese-address-parser";
import {
  haversineDistanceMeters,
  isCentroidFallbackCoords,
  isPreciseInternalGeo,
  isWithinDistrictBounds,
  normalizeDistrictKey,
} from "./hanoi-geo";
import type { ApartmentGeo, ApartmentGeoPrecision } from "./types";

export const DEFAULT_GEOCODE_DAILY_LIMIT = 2000;
const HANOI_PROXIMITY_BIAS = "proximity:105.8225,21.0245";
const COARSE_GEOAPIFY_RESULT_TYPES = new Set([
  "city",
  "district",
  "county",
  "state",
  "country",
  "postcode",
  "suburb",
]);
const COARSE_GEOAPIFY_MATCH_TYPES = new Set([
  "match_by_city_or_disrict",
  "match_by_city_or_district",
  "match_by_country_or_state",
  "match_by_postcode",
]);

export function isWithinHanoiBounds(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 20.8 &&
    lat <= 21.35 &&
    lng >= 105.5 &&
    lng <= 106.1
  );
}

export function getGeocodeDailyLimit(): number {
  const raw = process.env.GEOCODE_DAILY_LIMIT?.trim();
  if (!raw) return DEFAULT_GEOCODE_DAILY_LIMIT;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_GEOCODE_DAILY_LIMIT;
  return Math.floor(parsed);
}

export function getGeoapifyApiKey(): string {
  return (
    process.env.GEOAPIFY_API_KEY?.trim() ||
    process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY?.trim() ||
    ""
  );
}

/**
 * Trả về khóa ngày `YYYY-MM-DD` theo múi giờ Việt Nam (UTC+7).
 */
export function getVietnamDateKey(now: Date = new Date()): string {
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const year = vnTime.getUTCFullYear();
  const month = String(vnTime.getUTCMonth() + 1).padStart(2, "0");
  const day = String(vnTime.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function hasValidApartmentGeo(rawGeo: unknown): rawGeo is ApartmentGeo {
  if (!rawGeo || typeof rawGeo !== "object") return false;
  const geo = rawGeo as Record<string, unknown>;
  return isWithinHanoiBounds(geo.lat, geo.lng);
}

export interface GeocodeFallbackResult {
  found: boolean;
  geo: ApartmentGeo | null;
  creditsSpent: number;
  stoppedByLimit: boolean;
  /** True khi gặp lỗi tạm thời (mạng, timeout, 429, 5xx, hết hạn mức) — tuyệt đối không đánh dấu Tạm bỏ qua. */
  transientError?: boolean;
  error?: string;
  /** Có ít nhất 1 truy vấn bị quá thời gian chờ. */
  timedOut?: boolean;
}

/**
 * Gọi Geoapify Geocoding API theo danh sách query ưu tiên từ chi tiết đến rộng.
 * Tự động dừng khi gặp kết quả hợp lệ trong phạm vi Hà Nội hoặc khi hết `maxCredits`.
 */
interface GeoapifyFeatureProps {
  result_type?: string;
  city_district?: string;
  district?: string;
  suburb?: string;
  county?: string;
  municipality?: string;
  formatted?: string;
  rank?: { match_type?: string; confidence?: number };
}

/**
 * Đối chiếu quận cũ Hà Nội từ phản hồi hành chính của Geoapify.
 * Trả về { ok, matchedDistrict } — nếu phát hiện rõ tên quận cũ khác với mục tiêu thì từ chối.
 */
function checkAdminDistrictMatch(
  props: GeoapifyFeatureProps | undefined,
  targetDistrict: string,
): { ok: boolean; matchedDistrict: string } {
  const targetCanonical = findCanonicalDistrict(targetDistrict) || targetDistrict.trim();
  const targetKey = normalizeDistrictKey(targetCanonical);
  if (!targetKey) return { ok: true, matchedDistrict: "" };

  const adminFields = [
    props?.city_district,
    props?.district,
    props?.county,
    props?.municipality,
    props?.suburb,
  ]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter(Boolean);

  for (const field of adminFields) {
    const found = findCanonicalDistrict(field);
    if (found) {
      if (normalizeDistrictKey(found) === targetKey) {
        return { ok: true, matchedDistrict: found };
      }
      // Có trường hành chính rõ ràng nhưng thuộc quận khác → loại bỏ
      return { ok: false, matchedDistrict: found };
    }
  }

  const formatted = typeof props?.formatted === "string" ? props.formatted : "";
  if (formatted) {
    const foundInFormatted = findCanonicalDistrict(formatted);
    if (foundInFormatted) {
      if (normalizeDistrictKey(foundInFormatted) === targetKey) {
        return { ok: true, matchedDistrict: foundInFormatted };
      }
      return { ok: false, matchedDistrict: foundInFormatted };
    }
  }

  // Không xác định được tên quận cũ trong dữ liệu hành chính Geoapify trả về
  return { ok: false, matchedDistrict: "" };
}

/**
 * Chọn danh sách truy vấn tối ưu theo thứ tự hạ cấp hợp lý:
 * chi tiết (exact) → ngách (sub_alley) → đầu ngõ (alley) → phố sạch (street).
 * Đảm bảo KHÔNG bao giờ bỏ qua bậc đầu ngõ để nhảy thẳng xuống tâm đường khi bị cắt bởi `maxQueries`.
 */
export function selectPrioritizedQueries(
  queries: ReadonlyArray<GeocodeQueryCandidate>,
  maxQueries: number,
): GeocodeQueryCandidate[] {
  const cap = Math.max(1, maxQueries);
  if (queries.length <= cap) return [...queries];

  const picked: GeocodeQueryCandidate[] = [];
  const pickedKeys = new Set<string>();
  const addCandidate = (c: GeocodeQueryCandidate | undefined) => {
    if (!c) return;
    const key = c.query.trim().toLowerCase();
    if (pickedKeys.has(key)) return;
    pickedKeys.add(key);
    picked.push(c);
  };

  // 1. Lấy 1 truy vấn đại diện cho từng bậc (ưu tiên đầu ngõ trước tâm đường)
  const firstExact = queries.find((q) => q.precision === "exact");
  const firstSubAlley = queries.find((q) => q.precision === "sub_alley");
  const firstAlley = queries.find((q) => q.precision === "alley");
  // Phố sạch thường nằm ở cuối danh sách (không thừa "Việt Nam" hoặc đã lọc gọn)
  const lastStreet = [...queries].reverse().find((q) => q.precision === "street");

  addCandidate(firstExact);
  addCandidate(firstSubAlley);
  addCandidate(firstAlley);
  addCandidate(lastStreet);

  // Nếu đã vượt cap, giữ theo thứ tự ưu tiên: exact -> alley (hoặc sub_alley) -> street
  if (picked.length > cap) {
    const essential: GeocodeQueryCandidate[] = [];
    const pushEssential = (c: GeocodeQueryCandidate | undefined) => {
      if (!c) return;
      if (essential.some((e) => e.query.toLowerCase() === c.query.toLowerCase())) return;
      essential.push(c);
    };
    pushEssential(firstExact);
    pushEssential(firstAlley ?? firstSubAlley);
    pushEssential(lastStreet);
    return essential.slice(0, cap);
  }

  // Nếu còn slot, bổ sung các biến thể còn lại theo thứ tự gốc (ưu tiên trước street)
  for (const candidate of queries) {
    if (picked.length >= cap) break;
    if (candidate.precision === "street") continue;
    addCandidate(candidate);
  }
  for (const candidate of queries) {
    if (picked.length >= cap) break;
    addCandidate(candidate);
  }

  // Sắp xếp lại đúng thứ tự chi tiết → ngách → đầu ngõ → phố
  const rank: Record<ApartmentGeoPrecision, number> = {
    exact: 0,
    sub_alley: 1,
    alley: 2,
    street: 3,
    district: 4,
  };
  return picked.sort((a, b) => rank[a.precision] - rank[b.precision]);
}

export async function geocodeAddressWithFallback(params: {
  rawAddress: string;
  district?: string | null;
  apiKey: string;
  maxCredits: number;
  blockedClusterPoints?: Array<{ lat: number; lng: number }>;
  fetchImpl?: typeof fetch;
  /** Số truy vấn tối đa cho 1 địa chỉ (mặc định 4) để tiết kiệm credit. */
  maxQueries?: number;
  /** Timeout cho từng request Geoapify (mặc định 6s). */
  requestTimeoutMs?: number;
  /** Mốc thời gian tuyệt đối (epoch ms) phải dừng tra cứu địa chỉ này. */
  deadlineAt?: number;
}): Promise<GeocodeFallbackResult> {
  const { rawAddress, district, apiKey, maxCredits, blockedClusterPoints } = params;
  const fetchFn = params.fetchImpl ?? fetch;
  const maxQueries = Math.max(1, params.maxQueries ?? 4);
  const requestTimeoutMs = Math.max(500, params.requestTimeoutMs ?? 6000);
  const deadlineAt = params.deadlineAt ?? Date.now() + 20000;

  if (!apiKey) {
    return {
      found: false,
      geo: null,
      creditsSpent: 0,
      stoppedByLimit: false,
      error: "Thiếu GEOAPIFY_API_KEY hoặc NEXT_PUBLIC_GEOAPIFY_API_KEY.",
    };
  }

  const parsed = parseVietnameseAddress(rawAddress, district);
  const resolvedDistrict = parsed.district || district?.trim() || "";
  const queries = buildGeocodeQueries(rawAddress, district).filter(
    (candidate) => candidate.precision !== "district",
  );

  if (parsed.street) {
    const cleanStreetQuery = resolvedDistrict
      ? `${parsed.street}, ${resolvedDistrict}, Hà Nội`
      : `${parsed.street}, Hà Nội`;
    const normalizedStreetKey = cleanStreetQuery.trim().toLowerCase();
    const alreadyExists = queries.some(
      (c) => c.query.trim().toLowerCase() === normalizedStreetKey,
    );
    if (!alreadyExists) {
      queries.push({ query: cleanStreetQuery, precision: "street" });
    }
  }

  if (queries.length === 0) {
    return {
      found: false,
      geo: null,
      creditsSpent: 0,
      stoppedByLimit: false,
      error: "Không đủ thông tin địa chỉ hoặc quận để tạo truy vấn.",
    };
  }

  let creditsSpent = 0;

  let timedOut = false;
  let hadTransientFailure = false;
  let okResponses = 0;
  let lastFailure = "";

  // Giữ bậc đầu ngõ trước khi hạ về phố sạch trong giới hạn `maxQueries`.
  const limitedQueries = selectPrioritizedQueries(queries, maxQueries);

  for (const candidate of limitedQueries) {
    if (Date.now() >= deadlineAt) {
      timedOut = true;
      hadTransientFailure = true;
      lastFailure = lastFailure || "Quá thời gian tra cứu địa chỉ này.";
      break;
    }
    if (creditsSpent >= maxCredits) {
      return {
        found: false,
        geo: null,
        creditsSpent,
        stoppedByLimit: true,
        transientError: true,
      };
    }

    creditsSpent += 1;
    const url = new URL("https://api.geoapify.com/v1/geocode/search");
    url.searchParams.set("text", candidate.query);
    url.searchParams.set("filter", "countrycode:vn");
    url.searchParams.set("bias", HANOI_PROXIMITY_BIAS);
    url.searchParams.set("lang", "vi");
    url.searchParams.set("limit", "5");
    url.searchParams.set("apiKey", apiKey);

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
        lastFailure = `Geoapify trả về HTTP ${response.status}`;
        if (response.status === 401 || response.status === 403 || response.status === 429) {
          return {
            found: false,
            geo: null,
            creditsSpent,
            stoppedByLimit: response.status === 429,
            transientError: true,
            error: `Geoapify trả về HTTP ${response.status}`,
          };
        }
        continue;
      }

      okResponses += 1;
      const payload = (await response.json()) as {
        features?: Array<{
          geometry?: { coordinates?: [number, number] };
          properties?: GeoapifyFeatureProps;
        }>;
      };

      const features = Array.isArray(payload?.features) ? payload.features : [];
      if (features.length === 0) continue;

      for (const feature of features) {
        const coords = feature?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;

        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!isWithinHanoiBounds(lat, lng)) continue;

        const props = feature?.properties;
        const resultType = String(props?.result_type || "")
          .trim()
          .toLowerCase();
        const matchType = String(props?.rank?.match_type || "")
          .trim()
          .toLowerCase();
        if (
          COARSE_GEOAPIFY_RESULT_TYPES.has(resultType) ||
          COARSE_GEOAPIFY_MATCH_TYPES.has(matchType)
        ) {
          continue;
        }

        if (isCentroidFallbackCoords(lat, lng)) continue;

        // Chặn rơi đúng vào các điểm đã bị dồn cụm động ở DB hiện tại (~25m)
        if (
          blockedClusterPoints &&
          blockedClusterPoints.some(
            (pt) => haversineDistanceMeters(lat, lng, pt.lat, pt.lng) <= 25,
          )
        ) {
          continue;
        }

        // Bắt buộc song song: khớp quận cũ Hà Nội theo dữ liệu hành chính Geoapify VÀ nằm trong bounding box
        let matchedDistrict = "";
        if (resolvedDistrict) {
          if (!isWithinDistrictBounds(lat, lng, resolvedDistrict)) continue;
          const distCheck = checkAdminDistrictMatch(props, resolvedDistrict);
          if (!distCheck.ok) continue;
          matchedDistrict = distCheck.matchedDistrict;
        }

        // Hạ mức precision nếu kết quả API chỉ khớp rộng hơn hoặc confidence thấp
        let precision: ApartmentGeoPrecision = candidate.precision;
        const rawConfidence = props?.rank?.confidence;
        const confidence =
          typeof rawConfidence === "number" && Number.isFinite(rawConfidence)
            ? Number(rawConfidence.toFixed(3))
            : undefined;
        if (confidence !== undefined && confidence > 0 && confidence < 0.35) {
          continue;
        }
        if (
          precision === "exact" &&
          confidence !== undefined &&
          confidence > 0 &&
          confidence < 0.5
        ) {
          precision = "street";
        }

        const geo: ApartmentGeo = {
          lat: Number(lat.toFixed(6)),
          lng: Number(lng.toFixed(6)),
          precision,
          source: "geoapify",
          queryUsed: candidate.query,
          geocodedAt: new Date().toISOString(),
          ...(confidence !== undefined ? { confidence } : {}),
          ...(matchedDistrict ? { matchedDistrict } : {}),
        };
        if (!isPreciseInternalGeo(geo, resolvedDistrict || district)) {
          continue;
        }

        return {
          found: true,
          geo,
          creditsSpent,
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
        lastFailure = "Geoapify phản hồi quá chậm (timeout).";
        continue;
      }
      return {
        found: false,
        geo: null,
        creditsSpent,
        stoppedByLimit: false,
        transientError: true,
        error: err instanceof Error ? err.message : "Lỗi mạng khi gọi Geoapify.",
      };
    }
  }

  return {
    found: false,
    geo: null,
    creditsSpent,
    stoppedByLimit: false,
    ...(timedOut ? { timedOut: true } : {}),
    ...(hadTransientFailure ? { transientError: true } : {}),
    ...((okResponses === 0 || hadTransientFailure) && lastFailure
      ? { error: lastFailure }
      : {}),
  };
}
