import {
  buildGeocodeQueries,
  findCanonicalDistrict,
  parseVietnameseAddress,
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

function isWithinHanoiBounds(lat: unknown, lng: unknown): boolean {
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
  error?: string;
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

export async function geocodeAddressWithFallback(params: {
  rawAddress: string;
  district?: string | null;
  apiKey: string;
  maxCredits: number;
  blockedClusterPoints?: Array<{ lat: number; lng: number }>;
  fetchImpl?: typeof fetch;
}): Promise<GeocodeFallbackResult> {
  const { rawAddress, district, apiKey, maxCredits, blockedClusterPoints } = params;
  const fetchFn = params.fetchImpl ?? fetch;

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

  for (const candidate of queries) {
    if (creditsSpent >= maxCredits) {
      return {
        found: false,
        geo: null,
        creditsSpent,
        stoppedByLimit: true,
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
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403 || response.status === 429) {
          return {
            found: false,
            geo: null,
            creditsSpent,
            stoppedByLimit: response.status === 429,
            error: `Geoapify trả về HTTP ${response.status}`,
          };
        }
        continue;
      }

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
      return {
        found: false,
        geo: null,
        creditsSpent,
        stoppedByLimit: false,
        error: err instanceof Error ? err.message : "Lỗi mạng khi gọi Geoapify.",
      };
    }
  }

  return {
    found: false,
    geo: null,
    creditsSpent,
    stoppedByLimit: false,
  };
}
