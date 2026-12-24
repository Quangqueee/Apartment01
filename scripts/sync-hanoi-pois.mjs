#!/usr/bin/env node
/**
 * Offline 0đ Geospatial Dataset Sync Script for Hanoi Rental Map System.
 *
 * Fetches genuine, commercially free datasets:
 *  1. 12 Hanoi District Boundaries (`public/data/hanoi-districts-12.json`)
 *     from geoBoundaries VNM ADM2 (OCHA ROAP / Govt of Viet Nam, CC BY 3.0 IGO).
 *  2. 9 Real Hanoi POI Categories (`public/data/pois/<layerId>.json` + `manifest.json`)
 *     from OpenStreetMap Overpass API (ODbL) via maps.mail.ru with retry/backoff.
 *
 * Pure Node 22 ESM — zero external CLI dependencies.
 * Usage: node scripts/sync-hanoi-pois.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DATA_DIR = path.join(ROOT_DIR, "public", "data");
const PUBLIC_POIS_DIR = path.join(PUBLIC_DATA_DIR, "pois");

const USER_AGENT =
  "HanoiResidences-OfflineGeoSync/1.0 (+https://hanoiresidences.com; ODbL/CC-BY)";

const GEOBOUNDARIES_META_URL =
  "https://www.geoboundaries.org/api/current/gbOpen/VNM/ADM2/";

const OVERPASS_ENDPOINTS = [
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

// Full Hanoi urban 12-district query bbox: south,west,north,east
const HANOI_BBOX = "20.90,105.70,21.12,105.97";
const HANOI_SCHOOLS_NORTH_BBOX = "21.01,105.70,21.12,105.97";
const HANOI_SCHOOLS_SOUTH_BBOX = "20.90,105.70,21.01,105.97";

const POLITE_DELAY_MS = 1500;
const MAX_RETRIES = 3;

const CANONICAL_DISTRICTS = [
  { name: "Ba Đình", slug: "ba-dinh", fillColor: "#5EEAD4", strokeColor: "#0F766E" },
  { name: "Hoàn Kiếm", slug: "hoan-kiem", fillColor: "#FDE047", strokeColor: "#A16207" },
  { name: "Tây Hồ", slug: "tay-ho", fillColor: "#7DD3FC", strokeColor: "#0369A1" },
  { name: "Cầu Giấy", slug: "cau-giay", fillColor: "#C4B5FD", strokeColor: "#6D28D9" },
  { name: "Đống Đa", slug: "dong-da", fillColor: "#FDA4AF", strokeColor: "#BE123C" },
  { name: "Hai Bà Trưng", slug: "hai-ba-trung", fillColor: "#FDBA74", strokeColor: "#C2410C" },
  { name: "Thanh Xuân", slug: "thanh-xuan", fillColor: "#86EFAC", strokeColor: "#15803D" },
  { name: "Hoàng Mai", slug: "hoang-mai", fillColor: "#F0ABFC", strokeColor: "#A21CAF" },
  { name: "Long Biên", slug: "long-bien", fillColor: "#BEF264", strokeColor: "#4D7C0F" },
  { name: "Nam Từ Liêm", slug: "nam-tu-liem", fillColor: "#93C5FD", strokeColor: "#1D4ED8" },
  { name: "Bắc Từ Liêm", slug: "bac-tu-liem", fillColor: "#FCD34D", strokeColor: "#B45309" },
  { name: "Hà Đông", slug: "ha-dong", fillColor: "#F9A8D4", strokeColor: "#9D174D" },
];

/**
 * Verified canonical Hanoi Metro Line 2A (12 stations) and Line 3 elevated (8 stations).
 * Coordinates are matched to live OSM stations when present, with verified coordinates as fallback.
 */
const CANONICAL_METRO_STATIONS = [
  // Metro Line 2A: Cát Linh – Hà Đông (12 stations)
  { key: "cat linh", name: "Ga Cát Linh (Metro 2A)", lat: 21.02856, lng: 105.82667, line: "metro_2a" },
  { key: "la thanh", name: "Ga La Thành (Metro 2A)", lat: 21.02175, lng: 105.82112, line: "metro_2a" },
  { key: "thai ha", name: "Ga Thái Hà (Metro 2A)", lat: 21.01483, lng: 105.81805, line: "metro_2a" },
  { key: "lang", name: "Ga Láng (Metro 2A)", lat: 21.00637, lng: 105.81652, line: "metro_2a" },
  { key: "thuong dinh", name: "Ga Thượng Đình (Metro 2A)", lat: 20.99907, lng: 105.81271, line: "metro_2a" },
  { key: "vanh dai 3", name: "Ga Vành Đai 3 (Metro 2A)", lat: 20.99275, lng: 105.80379, line: "metro_2a" },
  { key: "phung khoang", name: "Ga Phùng Khoang (Metro 2A)", lat: 20.98598, lng: 105.79373, line: "metro_2a" },
  { key: "van quan", name: "Ga Văn Quán (Metro 2A)", lat: 20.97817, lng: 105.78483, line: "metro_2a" },
  { key: "ha dong", name: "Ga Hà Đông (Metro 2A)", lat: 20.97184, lng: 105.77772, line: "metro_2a" },
  { key: "la khe", name: "Ga La Khê (Metro 2A)", lat: 20.96475, lng: 105.76853, line: "metro_2a" },
  { key: "van khe", name: "Ga Văn Khê (Metro 2A)", lat: 20.95711, lng: 105.75803, line: "metro_2a" },
  { key: "yen nghia", name: "Ga Yên Nghĩa (Metro 2A)", lat: 20.95119, lng: 105.74789, line: "metro_2a" },
  // Metro Line 3 (elevated): Nhổn – Ga Hà Nội (8 operating elevated stations)
  { key: "nhon", name: "Ga Nhổn (Metro 3)", lat: 21.05378, lng: 105.73475, line: "metro_3" },
  { key: "minh khai", name: "Ga Minh Khai (Metro 3)", lat: 21.05109, lng: 105.74485, line: "metro_3" },
  { key: "phu dien", name: "Ga Phú Diễn (Metro 3)", lat: 21.04684, lng: 105.75567, line: "metro_3" },
  { key: "cau dien", name: "Ga Cầu Diễn (Metro 3)", lat: 21.04229, lng: 105.76678, line: "metro_3" },
  { key: "le duc tho", name: "Ga Lê Đức Thọ (Metro 3)", lat: 21.03781, lng: 105.77647, line: "metro_3" },
  { key: "dai hoc quoc gia", name: "Ga Đại học Quốc gia (Metro 3)", lat: 21.03693, lng: 105.78348, line: "metro_3" },
  { key: "chua ha", name: "Ga Chùa Hà (Metro 3)", lat: 21.03448, lng: 105.79458, line: "metro_3" },
  { key: "cau giay", name: "Ga Cầu Giấy (Metro 3)", lat: 21.02943, lng: 105.80344, line: "metro_3" },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function round5(n) {
  return Number(Number(n).toFixed(5));
}

/**
 * Normalize Vietnamese text for accent-insensitive comparison.
 * Replaces đ→d and Đ→D BEFORE NFKD diacritic stripping!
 */
function normalizeVi(value) {
  return String(value || "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanText(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Point-in-ring test for GeoJSON ring [[lng, lat], ...].
 */
function isPointInGeoJsonRing(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || Number.EPSILON) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isPointInGeoJsonPolygon(lat, lng, polygonCoords) {
  if (!polygonCoords || polygonCoords.length === 0) return false;
  if (!isPointInGeoJsonRing(lat, lng, polygonCoords[0])) return false;
  for (let i = 1; i < polygonCoords.length; i++) {
    if (isPointInGeoJsonRing(lat, lng, polygonCoords[i])) return false;
  }
  return true;
}

function pointToSegmentMeters(lat, lng, aLng, aLat, bLng, bLat) {
  const latScale = 111320;
  const lngScale = 103900; // at ~21°N Hanoi
  const px = (lng - aLng) * lngScale;
  const py = (lat - aLat) * latScale;
  const bx = (bLng - aLng) * lngScale;
  const by = (bLat - aLat) * latScale;
  const lenSq = bx * bx + by * by;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / lenSq)) : 0;
  const dx = px - t * bx;
  const dy = py - t * by;
  return Math.hypot(dx, dy);
}

function buildDistrictSpatialChecker(districtFeatures, bufferMeters = 2000) {
  const polygons = [];
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  for (const feature of districtFeatures) {
    const geom = feature.geometry;
    const polyList =
      geom.type === "Polygon"
        ? [geom.coordinates]
        : geom.type === "MultiPolygon"
          ? geom.coordinates
          : [];
    for (const poly of polyList) {
      let pMinLat = Infinity;
      let pMaxLat = -Infinity;
      let pMinLng = Infinity;
      let pMaxLng = -Infinity;
      for (const pt of poly[0]) {
        const [lng, lat] = pt;
        if (lat < pMinLat) pMinLat = lat;
        if (lat > pMaxLat) pMaxLat = lat;
        if (lng < pMinLng) pMinLng = lng;
        if (lng > pMaxLng) pMaxLng = lng;
      }
      if (pMinLat < minLat) minLat = pMinLat;
      if (pMaxLat > maxLat) maxLat = pMaxLat;
      if (pMinLng < minLng) minLng = pMinLng;
      if (pMaxLng > maxLng) maxLng = pMaxLng;
      polygons.push({
        coords: poly,
        outer: poly[0],
        minLat: pMinLat,
        maxLat: pMaxLat,
        minLng: pMinLng,
        maxLng: pMaxLng,
      });
    }
  }

  const latBuf = bufferMeters / 111320;
  const lngBuf = bufferMeters / 103900;

  return function isWithinHanoiDistricts(lat, lng) {
    if (
      lat < minLat - latBuf ||
      lat > maxLat + latBuf ||
      lng < minLng - lngBuf ||
      lng > maxLng + lngBuf
    ) {
      return false;
    }
    for (const poly of polygons) {
      if (
        lat >= poly.minLat &&
        lat <= poly.maxLat &&
        lng >= poly.minLng &&
        lng <= poly.maxLng &&
        isPointInGeoJsonPolygon(lat, lng, poly.coords)
      ) {
        return true;
      }
    }
    // Check 2km buffer around outer boundary edges
    for (const poly of polygons) {
      if (
        lat < poly.minLat - latBuf ||
        lat > poly.maxLat + latBuf ||
        lng < poly.minLng - lngBuf ||
        lng > poly.maxLng + lngBuf
      ) {
        continue;
      }
      const ring = poly.outer;
      for (let i = 0; i < ring.length - 1; i++) {
        const d = pointToSegmentMeters(
          lat,
          lng,
          ring[i][0],
          ring[i][1],
          ring[i + 1][0],
          ring[i + 1][1],
        );
        if (d <= bufferMeters) return true;
      }
    }
    return false;
  };
}

function roundGeometryCoords(geometry) {
  const roundRing = (ring) => {
    const out = ring.map(([lng, lat]) => [round5(lng), round5(lat)]);
    if (out.length > 0) {
      const first = out[0];
      const last = out[out.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        out.push([first[0], first[1]]);
      }
    }
    return out;
  };

  if (geometry.type === "Polygon") {
    return {
      type: "Polygon",
      coordinates: geometry.coordinates.map(roundRing),
    };
  }
  if (geometry.type === "MultiPolygon") {
    return {
      type: "MultiPolygon",
      coordinates: geometry.coordinates.map((poly) => poly.map(roundRing)),
    };
  }
  throw new Error(`Unsupported geometry type: ${geometry.type}`);
}

function computeFeatureCentroid(geometry) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  const visitRing = (ring) => {
    for (const pt of ring) {
      const lng = pt[0];
      const lat = pt[1];
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  };

  if (geometry.type === "Polygon") {
    geometry.coordinates.forEach(visitRing);
  } else if (geometry.type === "MultiPolygon") {
    geometry.coordinates.forEach((poly) => poly.forEach(visitRing));
  }

  return {
    lat: (minLat + maxLat) / 2,
    lng: (minLng + maxLng) / 2,
  };
}

async function fetchWithRetry(url, options = {}, label = url) {
  let lastError = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutMs = options.timeoutMs ?? 60000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          ...options,
          headers: {
            "User-Agent": USER_AGENT,
            ...(options.headers || {}),
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        return await res.json();
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      lastError = err;
      const backoffMs = 2000 * 2 ** (attempt - 1);
      console.warn(
        `[sync-hanoi-pois] ${label} attempt ${attempt}/${MAX_RETRIES} failed: ${err?.message || err}.` +
          (attempt < MAX_RETRIES ? ` Retrying in ${backoffMs}ms...` : ""),
      );
      if (attempt < MAX_RETRIES) {
        await sleep(backoffMs);
      }
    }
  }
  throw new Error(`${label} failed after ${MAX_RETRIES} attempts: ${lastError?.message || lastError}`);
}

async function fetchHanoiDistricts() {
  console.info("[sync-hanoi-pois] Fetching geoBoundaries VNM ADM2 metadata...");
  const meta = await fetchWithRetry(
    GEOBOUNDARIES_META_URL,
    { timeoutMs: 30000 },
    "geoBoundaries-meta",
  );
  const gjUrl = meta?.gjDownloadURL;
  if (!gjUrl || typeof gjUrl !== "string") {
    throw new Error("geoBoundaries metadata did not contain gjDownloadURL");
  }
  console.info(`[sync-hanoi-pois] Downloading full VNM ADM2 GeoJSON from ${gjUrl}...`);
  const fullGeoJson = await fetchWithRetry(
    gjUrl,
    { timeoutMs: 120000 },
    "geoBoundaries-geojson",
  );

  if (!Array.isArray(fullGeoJson?.features)) {
    throw new Error("geoBoundaries GeoJSON has no features array");
  }

  const canonicalByNorm = new Map(
    CANONICAL_DISTRICTS.map((d) => [normalizeVi(d.name), d]),
  );

  const matchedByName = new Map();

  for (const feature of fullGeoJson.features) {
    if (!feature?.geometry) continue;
    const centroid = computeFeatureCentroid(feature.geometry);
    // Filter to Hanoi centroid bbox
    if (
      centroid.lat < 20.85 ||
      centroid.lat > 21.2 ||
      centroid.lng < 105.65 ||
      centroid.lng > 106.02
    ) {
      continue;
    }

    const rawName =
      feature.properties?.shapeName ||
      feature.properties?.name ||
      feature.properties?.NAME_2 ||
      "";
    const norm = normalizeVi(rawName);
    const canonical = canonicalByNorm.get(norm);
    if (!canonical) continue;

    if (matchedByName.has(canonical.name)) {
      throw new Error(`Duplicate district match for "${canonical.name}"`);
    }

    matchedByName.set(canonical.name, {
      type: "Feature",
      properties: {
        name: canonical.name,
        slug: canonical.slug,
        fillColor: canonical.fillColor,
        strokeColor: canonical.strokeColor,
      },
      geometry: roundGeometryCoords(feature.geometry),
    });
  }

  const missing = CANONICAL_DISTRICTS.filter((d) => !matchedByName.has(d.name)).map(
    (d) => d.name,
  );
  if (missing.length > 0 || matchedByName.size !== 12) {
    throw new Error(
      `Expected exact 12/12 Hanoi districts, matched ${matchedByName.size}/12. Missing: ${missing.join(", ")}`,
    );
  }

  const orderedFeatures = CANONICAL_DISTRICTS.map((d) => matchedByName.get(d.name));
  const generatedAt = new Date().toISOString();

  const collection = {
    type: "FeatureCollection",
    metadata: {
      source: meta.boundarySource || "geoBoundaries VNM ADM2 (OCHA ROAP / Govt of Viet Nam)",
      license: meta.boundaryLicense || "CC BY 3.0 IGO",
      boundaryID: meta.boundaryID || "VNM-ADM2",
      generatedAt,
      districtCount: orderedFeatures.length,
    },
    features: orderedFeatures,
  };

  console.info(
    `[sync-hanoi-pois] Matched exact 12/12 Hanoi districts from geoBoundaries (${collection.metadata.license}).`,
  );
  return collection;
}

let overpassRequestCount = 0;

async function queryOverpass(queryBody, label) {
  if (overpassRequestCount > 0) {
    await sleep(POLITE_DELAY_MS);
  }
  overpassRequestCount += 1;

  const ql = `[out:json][timeout:45];(${queryBody});out center tags;`;
  let lastErr = null;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 55000);
        try {
          const startedAt = Date.now();
          const res = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
              "User-Agent": USER_AGENT,
            },
            body: `data=${encodeURIComponent(ql)}`,
            signal: controller.signal,
          });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status} ${res.statusText}`);
          }
          const data = await res.json();
          if (typeof data?.remark === "string" && data.remark.trim().length > 0) {
            throw new Error(`Overpass remark error: ${data.remark.trim()}`);
          }
          if (!Array.isArray(data?.elements)) {
            throw new Error("Overpass response missing elements array");
          }
          console.info(
            `[sync-hanoi-pois] Overpass [${label}] via ${new URL(endpoint).host}: ${data.elements.length} elements in ${Date.now() - startedAt}ms`,
          );
          return data.elements;
        } finally {
          clearTimeout(timer);
        }
      } catch (err) {
        lastErr = err;
        const backoffMs = 2000 * 2 ** (attempt - 1);
        console.warn(
          `[sync-hanoi-pois] Overpass [${label}] on ${endpoint} attempt ${attempt}/${MAX_RETRIES} failed: ${err?.message || err}`,
        );
        if (attempt < MAX_RETRIES) {
          await sleep(backoffMs);
        }
      }
    }
  }

  throw new Error(`Overpass [${label}] failed on all endpoints: ${lastErr?.message || lastErr}`);
}

function getElementCoords(el) {
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat: round5(lat), lng: round5(lng) };
}

function buildAddress(tags = {}) {
  const parts = [];
  const house = cleanText(tags["addr:housenumber"]);
  const street = cleanText(tags["addr:street"]);
  if (house && street) {
    parts.push(`${house} ${street}`);
  } else if (street) {
    parts.push(street);
  } else if (cleanText(tags["addr:full"])) {
    parts.push(cleanText(tags["addr:full"]));
  }
  const ward = cleanText(tags["addr:subdistrict"] || tags["addr:ward"]);
  const district = cleanText(tags["addr:district"] || tags["addr:city_district"]);
  if (ward && !parts.join(" ").toLowerCase().includes(ward.toLowerCase())) {
    parts.push(ward);
  }
  if (district && !parts.join(" ").toLowerCase().includes(district.toLowerCase())) {
    parts.push(district);
  }
  const joined = parts.join(", ").trim();
  return joined.length > 0 ? joined.slice(0, 120) : undefined;
}

function extractName(tags = {}) {
  const raw = cleanText(tags["name:vi"] || tags.name || tags["name:en"] || "");
  if (!raw || raw.length < 2) return "";
  if (/^[\d\s\-./_#]+$/.test(raw)) return "";
  return raw;
}

function dedupePois(items, radiusMeters) {
  const sorted = [...items].sort((a, b) => {
    const tierDiff = (a.tier ?? 2) - (b.tier ?? 2);
    if (tierDiff !== 0) return tierDiff;
    const synthDiff = (a._synthesized ? 1 : 0) - (b._synthesized ? 1 : 0);
    if (synthDiff !== 0) return synthDiff;
    const addrDiff = (b.address ? 1 : 0) - (a.address ? 1 : 0);
    if (addrDiff !== 0) return addrDiff;
    const nameLenDiff = b.name.length - a.name.length;
    if (nameLenDiff !== 0) return nameLenDiff;
    return a.id.localeCompare(b.id);
  });

  const kept = [];
  for (const item of sorted) {
    let duplicate = false;
    for (let i = 0; i < kept.length; i++) {
      const existing = kept[i];
      // Fast lat/lng pre-check (~0.001 deg ~ 111m)
      if (
        Math.abs(item.lat - existing.lat) > 0.0015 ||
        Math.abs(item.lng - existing.lng) > 0.0015
      ) {
        continue;
      }
      if (haversineMeters(item.lat, item.lng, existing.lat, existing.lng) <= radiusMeters) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) {
      kept.push(item);
    }
  }

  return kept.map(({ _synthesized, ...clean }) => clean);
}

const INTERNATIONAL_SCHOOL_PATTERNS = [
  /\binternational\b/i,
  /\bquoc te\b/i,
  /\bunis\b/i,
  /\bbis\b/i,
  /\bbvis\b/i,
  /\bconcordia\b/i,
  /\bsis\b/i,
  /\bbritish\b/i,
  /\blycee\b/i,
  /\balexandre yersin\b/i,
  /\bhanoi academy\b/i,
  /\bvinschool\b/i,
  /\bth school\b/i,
  /\bdewey\b/i,
  /\bolympia\b/i,
  /\bhorizon\b/i,
  /\bst\.?\s*paul\b/i,
  /\bjapanese school\b/i,
  /\btruong nhat ban\b/i,
  /\bkorean\b/i,
  /\bsingapore\b/i,
  /\bwellspring\b/i,
  /\btrue north\b/i,
  /\breigate\b/i,
  /\bwestlink\b/i,
  /\bsentia\b/i,
  /\balfred nobel\b/i,
  /\bparkcity\b/i,
  /\bnewton grammar\b/i,
  /\bbrighton college\b/i,
  /\bdwight\b/i,
  /\brmit\b/i,
  /\bvinuni\b/i,
  /\bbuv\b/i,
];

const INTERNATIONAL_UNIVERSITY_PATTERNS = [
  /\brmit\b/i,
  /\bvinuni\b/i,
  /\bbuv\b/i,
  /\bbritish university vietnam\b/i,
  /\bfulbright\b/i,
  /\binternational school\b/i,
  /\btruong quoc te\b/i,
];

function isInternationalSchool(tags = {}, displayName = "") {
  const combined = normalizeVi(
    [
      displayName,
      tags.name,
      tags["name:vi"],
      tags["name:en"],
      tags.official_name,
      tags.short_name,
      tags.alt_name,
      tags.operator,
      tags.brand,
    ]
      .filter(Boolean)
      .join(" "),
  );
  if (!combined) return false;

  // Exclude public Vietnamese theatre/cinema academy whose English name contains "Hanoi Academy"
  if (/\b(san khau|dien anh|theatre|cinema)\b/i.test(combined)) {
    return false;
  }

  // For universities/colleges, require explicit international university/school identity
  // (avoids public Vietnamese faculties like "University of Languages and International Studies")
  if (tags.amenity === "university" || tags.amenity === "college") {
    return INTERNATIONAL_UNIVERSITY_PATTERNS.some((re) => re.test(combined));
  }

  return INTERNATIONAL_SCHOOL_PATTERNS.some((re) => re.test(combined));
}

const MINI_MART_PATTERN =
  /\b(winmart\s*\+|vinmart\s*\+|circle\s*k|gs\s*25|7[\s-]*eleven|brg\s*mart|family\s*mart|ministop|fujimart\s*mini|shop\s*&\s*go|okono|t[\s-]*mart)\b/i;

function isMiniMart(tags = {}, displayName = "") {
  const combined = [displayName, tags.name, tags["name:vi"], tags["name:en"], tags.brand, tags.operator]
    .filter(Boolean)
    .join(" ");
  // Check raw string so the `+` in `WinMart+` / `VinMart+` is preserved!
  if (/(?:win|vin)mart\s*\+/i.test(combined)) return true;
  return MINI_MART_PATTERN.test(combined);
}

const MAJOR_SUPERMARKET_PATTERN =
  /\b(aeon|lotte|big c|go!|mega market|vincom|royal city|times city|trang tien plaza|indochina plaza|the loop|savico|the garden|tops market|fujimart|co\.?opmart|winmart|emart|mm mega|lan chi|brg|pico|discovery|mipec|artemis|mac plaza|tasco mall)\b/i;

const NON_PARK_NAME_PATTERN =
  /^(kho\b|tap the\b|khu tap the\b|ktt\b|ngo\b|bai rac\b|bai do\b|bai xe\b|bai gui\b|cong ty\b|chung cu\b|nha van hoa\b|tru so\b|uy ban\b|ubnd\b|cho\b|nha tre\b|truong\b|toa nha\b|ct\d+\b|no\d+\b|nha [a-z]\d*\b|khu [a-z]\d+\b|lo [a-z0-9]+\b|o dat\b|tram bien ap\b|san bong\b)/i;

const MAJOR_PARK_PATTERN =
  /\b(thong nhat|thu le|nghia do|cau giay|yen so|hoa binh|bach thao|lenin|le nin|thanh xuan|thien van hoc|linh dam|ho tay|hoan kiem|ly thai to|dien hong|hoang cau|ngoc khanh|dong da|tuoi tre|me tri|nhan chinh|den lu|thanh cong|cv |cong vien ho|thien duong|starlake|ciputra|botanic|indra gandhi|van mieu|hai ba trung)\b/i;

function isValidParkName(name) {
  const norm = normalizeVi(name);
  if (!norm || norm.length < 3) return false;
  if (NON_PARK_NAME_PATTERN.test(norm)) return false;
  // Also skip mis-tagged apartment blocks / warehouses containing "tap the" or "bai do xe"
  if (/\b(bai do xe|bai gui xe|bai rac|nha kho|kho hang|xuong )\b/.test(norm)) return false;
  return true;
}

function buildParkingLabel(tags = {}) {
  const realName = extractName(tags);
  if (realName) {
    return { name: realName, synthesized: false };
  }
  const kind = String(tags.parking || "").toLowerCase();
  let base = "Bãi gửi xe";
  if (kind === "underground") base = "Hầm gửi xe";
  else if (kind === "multi-storey" || kind === "rooftop") base = "Nhà gửi xe nhiều tầng";
  else if (kind === "surface") base = "Bãi gửi xe nổi";
  else if (kind === "street_side" || kind === "lane") base = "Điểm đỗ xe ven đường";

  const street = cleanText(tags["addr:street"] || tags.operator || "");
  return {
    name: street ? `${base} - ${street}` : base,
    synthesized: true,
  };
}

function makePoiItem({ id, name, lat, lng, layerId, tier, address, subtype, _synthesized }) {
  const item = {
    id,
    name,
    lat: round5(lat),
    lng: round5(lng),
    layerId,
    tier,
  };
  if (address) item.address = address;
  if (subtype) item.subtype = subtype;
  if (_synthesized) item._synthesized = true;
  return item;
}

async function syncAllPois(isWithinHanoiDistricts) {
  const layers = {
    hospitals: [],
    local_schools: [],
    international_schools: [],
    convenience: [],
    supermarkets: [],
    parking: [],
    metro: [],
    parks: [],
    embassies: [],
  };

  // 1. Hospitals & Clinics
  {
    const els = await queryOverpass(
      `nwr["amenity"="hospital"](${HANOI_BBOX});nwr["amenity"="clinic"](${HANOI_BBOX});`,
      "hospitals",
    );
    const raw = [];
    for (const el of els) {
      const coords = getElementCoords(el);
      if (!coords || !isWithinHanoiDistricts(coords.lat, coords.lng)) continue;
      const name = extractName(el.tags);
      if (!name) continue;
      const amenity = el.tags?.amenity === "hospital" ? "hospital" : "clinic";
      raw.push(
        makePoiItem({
          id: `hospitals-${el.type}-${el.id}`,
          name,
          lat: coords.lat,
          lng: coords.lng,
          layerId: "hospitals",
          tier: amenity === "hospital" ? 1 : 2,
          address: buildAddress(el.tags),
          subtype: amenity,
        }),
      );
    }
    layers.hospitals = dedupePois(raw, 35);
  }

  // 2. Schools & Universities (3 fast sequential queries -> disjoint partition)
  {
    const uniEls = await queryOverpass(
      `nwr["amenity"="university"](${HANOI_BBOX});nwr["amenity"="college"](${HANOI_BBOX});`,
      "universities_colleges",
    );
    const northSchoolEls = await queryOverpass(
      `nwr["amenity"="school"](${HANOI_SCHOOLS_NORTH_BBOX});`,
      "schools_north",
    );
    const southSchoolEls = await queryOverpass(
      `nwr["amenity"="school"](${HANOI_SCHOOLS_SOUTH_BBOX});`,
      "schools_south",
    );

    const seenOsm = new Map();
    for (const el of [...uniEls, ...northSchoolEls, ...southSchoolEls]) {
      const osmKey = `${el.type}-${el.id}`;
      if (!seenOsm.has(osmKey)) {
        seenOsm.set(osmKey, el);
      }
    }

    const intlRaw = [];
    const localRaw = [];

    for (const el of seenOsm.values()) {
      const coords = getElementCoords(el);
      if (!coords || !isWithinHanoiDistricts(coords.lat, coords.lng)) continue;
      const name = extractName(el.tags);
      if (!name) continue;
      const amenity = el.tags?.amenity || "school";
      const address = buildAddress(el.tags);

      if (isInternationalSchool(el.tags, name)) {
        intlRaw.push(
          makePoiItem({
            id: `international_schools-${el.type}-${el.id}`,
            name,
            lat: coords.lat,
            lng: coords.lng,
            layerId: "international_schools",
            tier: 1,
            address,
            subtype: amenity,
          }),
        );
      } else {
        localRaw.push(
          makePoiItem({
            id: `local_schools-${el.type}-${el.id}`,
            name,
            lat: coords.lat,
            lng: coords.lng,
            layerId: "local_schools",
            tier: amenity === "university" ? 1 : 2,
            address,
            subtype: amenity,
          }),
        );
      }
    }

    const intlDeduped = dedupePois(intlRaw, 35);
    const intlNameSet = new Set(intlDeduped.map((i) => normalizeVi(i.name)));
    // Extra disjointness guard: ensure no duplicate campus node sneaks into local_schools
    const localFiltered = localRaw.filter((item) => {
      if (intlNameSet.has(normalizeVi(item.name))) return false;
      for (const intl of intlDeduped) {
        if (
          Math.abs(item.lat - intl.lat) <= 0.0005 &&
          Math.abs(item.lng - intl.lng) <= 0.0005 &&
          haversineMeters(item.lat, item.lng, intl.lat, intl.lng) <= 20
        ) {
          return false;
        }
      }
      return true;
    });

    layers.international_schools = intlDeduped;
    layers.local_schools = dedupePois(localFiltered, 35);
  }

  // 3 & 4. Convenience stores & Supermarkets/Malls (keep strictly separated)
  {
    const convEls = await queryOverpass(
      `nwr["shop"="convenience"](${HANOI_BBOX});`,
      "convenience",
    );
    const superEls = await queryOverpass(
      `nwr["shop"="supermarket"](${HANOI_BBOX});nwr["shop"="mall"](${HANOI_BBOX});nwr["shop"="department_store"](${HANOI_BBOX});`,
      "supermarkets",
    );

    const convRaw = [];
    const superRaw = [];
    const seenConv = new Set();

    for (const el of convEls) {
      const coords = getElementCoords(el);
      if (!coords || !isWithinHanoiDistricts(coords.lat, coords.lng)) continue;
      const osmKey = `${el.type}-${el.id}`;
      if (seenConv.has(osmKey)) continue;

      const realName = extractName(el.tags);
      const brand = cleanText(el.tags?.brand || el.tags?.operator || "");
      const street = cleanText(el.tags?.["addr:street"] || "");
      let name = realName || brand;
      let synthesized = false;
      if (!name && street) {
        name = `Cửa hàng tiện lợi - ${street}`;
        synthesized = true;
      }
      if (!name) continue;

      seenConv.add(osmKey);
      convRaw.push(
        makePoiItem({
          id: `convenience-${osmKey}`,
          name,
          lat: coords.lat,
          lng: coords.lng,
          layerId: "convenience",
          tier: 2,
          address: buildAddress(el.tags),
          subtype: "convenience",
          _synthesized: synthesized,
        }),
      );
    }

    for (const el of superEls) {
      const coords = getElementCoords(el);
      if (!coords || !isWithinHanoiDistricts(coords.lat, coords.lng)) continue;
      const osmKey = `${el.type}-${el.id}`;
      const name = extractName(el.tags) || cleanText(el.tags?.brand || "");
      if (!name) continue;
      const shop = el.tags?.shop || "supermarket";

      // Move mis-tagged mini-mart chains into convenience instead of supermarkets
      if (shop === "supermarket" && isMiniMart(el.tags, name)) {
        if (!seenConv.has(osmKey)) {
          seenConv.add(osmKey);
          convRaw.push(
            makePoiItem({
              id: `convenience-${osmKey}`,
              name,
              lat: coords.lat,
              lng: coords.lng,
              layerId: "convenience",
              tier: 2,
              address: buildAddress(el.tags),
              subtype: "convenience",
            }),
          );
        }
        continue;
      }

      const isTier1 =
        shop === "mall" ||
        shop === "department_store" ||
        MAJOR_SUPERMARKET_PATTERN.test(normalizeVi(name));

      superRaw.push(
        makePoiItem({
          id: `supermarkets-${osmKey}`,
          name,
          lat: coords.lat,
          lng: coords.lng,
          layerId: "supermarkets",
          tier: isTier1 ? 1 : 2,
          address: buildAddress(el.tags),
          subtype: shop,
        }),
      );
    }

    layers.convenience = dedupePois(convRaw, 25);
    layers.supermarkets = dedupePois(superRaw, 40);
  }

  // 5. Public Parking (KEEP unnamed public lots with helpful Vietnamese labels)
  {
    const els = await queryOverpass(
      `nwr["amenity"="parking"](${HANOI_BBOX});`,
      "parking",
    );
    const raw = [];
    for (const el of els) {
      const coords = getElementCoords(el);
      if (!coords || !isWithinHanoiDistricts(coords.lat, coords.lng)) continue;
      const access = String(el.tags?.access || "").toLowerCase();
      if (access === "private" || access === "customers" || access === "no") {
        continue;
      }
      const { name, synthesized } = buildParkingLabel(el.tags);
      const parkingKind = String(el.tags?.parking || "surface").toLowerCase();
      const capacity = Number(el.tags?.capacity || 0);
      const isTier1 =
        !synthesized &&
        (parkingKind === "multi-storey" ||
          parkingKind === "underground" ||
          (Number.isFinite(capacity) && capacity >= 50));

      raw.push(
        makePoiItem({
          id: `parking-${el.type}-${el.id}`,
          name,
          lat: coords.lat,
          lng: coords.lng,
          layerId: "parking",
          tier: isTier1 ? 1 : 2,
          address: buildAddress(el.tags),
          subtype: parkingKind || "parking",
          _synthesized: synthesized,
        }),
      );
    }
    layers.parking = dedupePois(raw, 30);
  }

  // 6. Metro & Rail Stations (merge OSM with canonical Hanoi Metro Line 2A & Line 3)
  {
    const els = await queryOverpass(
      `nwr["station"="subway"](${HANOI_BBOX});nwr["railway"="station"](${HANOI_BBOX});nwr["railway"="halt"](${HANOI_BBOX});`,
      "metro",
    );

    const osmStations = [];
    for (const el of els) {
      if (el.tags?.railway === "subway_entrance" || el.tags?.entrance) continue;
      const coords = getElementCoords(el);
      if (!coords || !isWithinHanoiDistricts(coords.lat, coords.lng)) continue;
      const name = extractName(el.tags);
      if (!name) continue;
      osmStations.push({
        el,
        name,
        norm: normalizeVi(name),
        lat: coords.lat,
        lng: coords.lng,
        address: buildAddress(el.tags),
        isSubway:
          el.tags?.station === "subway" ||
          el.tags?.subway === "yes" ||
          /\b(metro|cat linh|nhon)\b/i.test(normalizeVi(name)),
      });
    }

    const merged = [];
    const consumedOsmIdx = new Set();

    for (const canonical of CANONICAL_METRO_STATIONS) {
      // Find closest matching OSM station within 400m (prefer name match)
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < osmStations.length; i++) {
        const st = osmStations[i];
        const d = haversineMeters(canonical.lat, canonical.lng, st.lat, st.lng);
        const nameMatch = st.norm.includes(canonical.key);
        if ((nameMatch && d <= 650) || d <= 200) {
          const score = nameMatch ? d * 0.5 : d;
          if (score < bestDist) {
            bestDist = score;
            bestIdx = i;
          }
        }
      }

      const matched = bestIdx >= 0 ? osmStations[bestIdx] : null;
      if (bestIdx >= 0) {
        consumedOsmIdx.add(bestIdx);
        // Mark all OSM station nodes within 300m of this canonical metro station as consumed
        for (let i = 0; i < osmStations.length; i++) {
          const d = haversineMeters(
            matched.lat,
            matched.lng,
            osmStations[i].lat,
            osmStations[i].lng,
          );
          if (d <= 300 && (osmStations[i].isSubway || osmStations[i].norm.includes(canonical.key))) {
            consumedOsmIdx.add(i);
          }
        }
      }

      merged.push(
        makePoiItem({
          id: `metro-${canonical.line}-${canonical.key.replace(/\s+/g, "-")}`,
          name: canonical.name,
          lat: matched ? matched.lat : canonical.lat,
          lng: matched ? matched.lng : canonical.lng,
          layerId: "metro",
          tier: 1,
          address: matched?.address,
          subtype: canonical.line,
        }),
      );
    }

    // Add remaining distinct non-duplicate rail/metro stations from OSM
    const extraRaw = [];
    for (let i = 0; i < osmStations.length; i++) {
      if (consumedOsmIdx.has(i)) continue;
      const st = osmStations[i];
      // Avoid duplicating any canonical metro station within 120m
      const nearCanonical = merged.some(
        (m) => haversineMeters(m.lat, m.lng, st.lat, st.lng) <= 120,
      );
      if (nearCanonical) continue;

      extraRaw.push(
        makePoiItem({
          id: `metro-${st.el.type}-${st.el.id}`,
          name: st.name,
          lat: st.lat,
          lng: st.lng,
          layerId: "metro",
          tier: st.isSubway || st.el.tags?.railway === "station" ? 1 : 2,
          address: st.address,
          subtype: st.isSubway ? "subway" : st.el.tags?.railway || "station",
        }),
      );
    }

    layers.metro = [...merged, ...dedupePois(extraRaw, 80)];
  }

  // 7. Parks (clean named parks, filter mis-tagged non-parks)
  {
    const els = await queryOverpass(
      `nwr["leisure"="park"](${HANOI_BBOX});`,
      "parks",
    );
    const raw = [];
    for (const el of els) {
      const coords = getElementCoords(el);
      if (!coords || !isWithinHanoiDistricts(coords.lat, coords.lng)) continue;
      const name = extractName(el.tags);
      if (!name || !isValidParkName(name)) continue;
      const isMajor = MAJOR_PARK_PATTERN.test(normalizeVi(name));
      raw.push(
        makePoiItem({
          id: `parks-${el.type}-${el.id}`,
          name,
          lat: coords.lat,
          lng: coords.lng,
          layerId: "parks",
          tier: isMajor ? 1 : 2,
          address: buildAddress(el.tags),
          subtype: "park",
        }),
      );
    }
    layers.parks = dedupePois(raw, 50);
  }

  // 8. Embassies & Diplomatic Missions
  {
    const els = await queryOverpass(
      `nwr["office"="diplomatic"](${HANOI_BBOX});nwr["amenity"="embassy"](${HANOI_BBOX});`,
      "embassies",
    );
    const raw = [];
    for (const el of els) {
      const coords = getElementCoords(el);
      if (!coords || !isWithinHanoiDistricts(coords.lat, coords.lng)) continue;
      const name = extractName(el.tags);
      if (!name) continue;
      raw.push(
        makePoiItem({
          id: `embassies-${el.type}-${el.id}`,
          name,
          lat: coords.lat,
          lng: coords.lng,
          layerId: "embassies",
          tier: 1,
          address: buildAddress(el.tags),
          subtype: cleanText(el.tags?.diplomatic || "embassy") || "embassy",
        }),
      );
    }
    layers.embassies = dedupePois(raw, 35);
  }

  return layers;
}

async function main() {
  const startedAt = Date.now();
  fs.mkdirSync(PUBLIC_POIS_DIR, { recursive: true });

  // 1. Fetch & write 12 Hanoi District polygons
  const districtsCollection = await fetchHanoiDistricts();
  const districtsPath = path.join(PUBLIC_DATA_DIR, "hanoi-districts-12.json");
  const districtsJson = JSON.stringify(districtsCollection);
  fs.writeFileSync(districtsPath, districtsJson, "utf8");
  console.info(
    `[sync-hanoi-pois] Wrote ${path.relative(ROOT_DIR, districtsPath)} (${districtsCollection.features.length} districts, ${Buffer.byteLength(districtsJson, "utf8")} bytes)`,
  );

  // Build spatial clip checker (inside 12 districts or within 2km buffer)
  const isWithinHanoiDistricts = buildDistrictSpatialChecker(
    districtsCollection.features,
    2000,
  );

  // 2. Fetch & write all 9 real Hanoi POI layers
  const layers = await syncAllPois(isWithinHanoiDistricts);

  const generatedAt = new Date().toISOString();
  const version = generatedAt.slice(0, 10);
  const manifestLayers = {};

  for (const [layerId, items] of Object.entries(layers)) {
    if (!Array.isArray(items) || items.length === 0) {
      throw new Error(`POI layer "${layerId}" returned 0 items — aborting sync.`);
    }
    const payload = {
      layerId,
      version,
      generatedAt,
      count: items.length,
      items,
    };
    const filePath = path.join(PUBLIC_POIS_DIR, `${layerId}.json`);
    const content = JSON.stringify(payload);
    fs.writeFileSync(filePath, content, "utf8");
    const bytes = Buffer.byteLength(content, "utf8");
    manifestLayers[layerId] = {
      file: `/data/pois/${layerId}.json`,
      count: items.length,
      bytes,
    };
    console.info(
      `[sync-hanoi-pois] Wrote public/data/pois/${layerId}.json (${items.length} items, ${bytes} bytes)`,
    );
  }

  // Verify zero overlap between international_schools and local_schools
  const intlIds = new Set(layers.international_schools.map((i) => i.id));
  const intlNames = new Set(layers.international_schools.map((i) => normalizeVi(i.name)));
  for (const local of layers.local_schools) {
    if (intlIds.has(local.id) || intlNames.has(normalizeVi(local.name))) {
      throw new Error(`Overlap detected between international_schools and local_schools: ${local.name}`);
    }
  }

  // 3. Write manifest.json
  const manifest = {
    version,
    generatedAt,
    source: "OpenStreetMap (ODbL) + geoBoundaries VNM ADM2 (CC BY 3.0 IGO)",
    districtsFile: "/data/hanoi-districts-12.json",
    layers: manifestLayers,
  };
  const manifestPath = path.join(PUBLIC_POIS_DIR, "manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");

  const totalPois = Object.values(manifestLayers).reduce((sum, l) => sum + l.count, 0);
  console.info(
    `[sync-hanoi-pois] Done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s — 12 districts + ${totalPois} POIs across 9 layers.`,
  );
}

main().catch((err) => {
  console.error("[sync-hanoi-pois] FATAL:", err);
  process.exit(1);
});
