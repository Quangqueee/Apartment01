import { createHmac } from "node:crypto";
import {
  isCentroidFallbackCoords,
  isValidHanoiCoords,
  isWithinDistrictBounds,
} from "./hanoi-geo";
import type { Apartment, PublicApartmentGeo } from "./types";

const KEY_DERIVATION_DOMAIN = "hanoi-residences:public-geo-offset:v1";
const DEV_FALLBACK_PREFIX = "hanoi-residences:public-geo-dev-fallback:v1:";

// Keep raw distance in [71, 139)m so after 5-decimal rounding (±0.76m) and
// spherical Haversine evaluation, every offset is strictly guaranteed inside
// [70, 140]m — always enclosed by the ~200m visual circle while preventing
// exact-house recovery.
const MIN_OFFSET_METERS = 71;
const OFFSET_RANGE_METERS = 68;
const UINT32_MODULO = 0x100000000;

let hasWarnedMissingProductionSecret = false;

/**
 * Resolves the server-only HMAC key without ever crashing startup/SSR if
 * `PUBLIC_GEO_OFFSET_SECRET` has not been configured yet:
 * 1. Dedicated `PUBLIC_GEO_OFFSET_SECRET` (preferred when explicitly set).
 * 2. Domain-separated HMAC derivation from an existing provisioned App Hosting
 *    server secret (`REVALIDATE_SECRET`, `PARTNER_SYNC_SECRET`, or
 *    `TELEGRAM_INTERNAL_SECRET`) so `apphosting.yaml` stays within GCP's
 *    6-secret free-tier cap.
 * 3. Deterministic local/dev fallback (logs a single warning only in production).
 */
function resolvePublicGeoSecretKey(): Buffer {
  const dedicated = process.env.PUBLIC_GEO_OFFSET_SECRET?.trim();
  if (dedicated) {
    return Buffer.from(dedicated, "utf8");
  }

  const existingBaseSecret =
    process.env.REVALIDATE_SECRET?.trim() ||
    process.env.PARTNER_SYNC_SECRET?.trim() ||
    process.env.TELEGRAM_INTERNAL_SECRET?.trim();

  if (existingBaseSecret) {
    return createHmac("sha256", existingBaseSecret)
      .update(KEY_DERIVATION_DOMAIN)
      .digest();
  }

  if (
    process.env.NODE_ENV === "production" &&
    !hasWarnedMissingProductionSecret
  ) {
    hasWarnedMissingProductionSecret = true;
    console.warn(
      "[public-geo-server] PUBLIC_GEO_OFFSET_SECRET and fallback server secrets are unset; using deterministic project fallback key.",
    );
  }

  const projectScope =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    "local";

  return Buffer.from(`${DEV_FALLBACK_PREFIX}${projectScope}`, "utf8");
}

/**
 * Server-only non-invertible coordinate obfuscation for public PDP maps.
 * - Uses keyed HMAC-SHA256 per listing ID to apply a deterministic uniform
 *   offset strictly inside [70, 140] meters across all precisions.
 * - Rejects out-of-Hanoi, district-centroid fallback, and out-of-district coords
 *   by returning `null` (letting the PDP cleanly fall back to district center).
 * - Strips every internal/geocoder field (`precision`, `queryUsed`, `source`,
 *   `geocodedAt`, `confidence`, `matchedDistrict`, `updatedAt`).
 */
export function toServerPublicApproximateGeo(
  apartment: Pick<Apartment, "id" | "district" | "geo">,
): PublicApartmentGeo | null {
  const geo = apartment.geo;
  if (!geo || !isValidHanoiCoords(geo.lat, geo.lng)) {
    return null;
  }

  // Idempotent: never double-offset already obfuscated public coords,
  // while still strictly stripping any extraneous fields.
  if (geo.publicOffsetApplied === true) {
    return {
      lat: Number(geo.lat.toFixed(5)),
      lng: Number(geo.lng.toFixed(5)),
      publicOffsetApplied: true,
    };
  }

  // Reject city/district centroid fallbacks and out-of-district coordinates
  // so public PDP safely falls back to the apartment's district area.
  if (isCentroidFallbackCoords(geo.lat, geo.lng)) {
    return null;
  }

  if (
    apartment.district &&
    !isWithinDistrictBounds(geo.lat, geo.lng, apartment.district)
  ) {
    return null;
  }

  const key = resolvePublicGeoSecretKey();
  const stableId = String(apartment.id || "").trim() || "unknown";
  const digest = createHmac("sha256", key).update(`v1:${stableId}`).digest();

  const angle = (digest.readUInt32BE(0) / UINT32_MODULO) * 2 * Math.PI;
  const distMeters =
    MIN_OFFSET_METERS +
    (digest.readUInt32BE(4) / UINT32_MODULO) * OFFSET_RANGE_METERS;

  // 1 deg latitude ~ 111,320m; at Hanoi latitude (~21°N), 1 deg longitude ~ 103,900m
  const latDelta = (Math.cos(angle) * distMeters) / 111320;
  const lngDelta = (Math.sin(angle) * distMeters) / 103900;

  const outLat = Number((geo.lat + latDelta).toFixed(5));
  const outLng = Number((geo.lng + lngDelta).toFixed(5));

  if (!isValidHanoiCoords(outLat, outLng)) {
    return null;
  }

  return {
    lat: outLat,
    lng: outLng,
    publicOffsetApplied: true,
  };
}
