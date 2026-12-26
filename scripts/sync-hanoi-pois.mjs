#!/usr/bin/env node
/**
 * Offline 0đ Geospatial Dataset Sync Script for Hanoi Rental Map System.
 *
 * Fetches genuine, commercially free datasets:
 *  1. 12 Hanoi District Boundaries (`public/data/hanoi-districts-12.json`)
 *     from geoBoundaries VNM ADM2 (OCHA ROAP / Govt of Viet Nam, CC BY 3.0 IGO).
 *  2. 10 Hanoi POI layers (classification in scripts/lib/poi-classify.mjs; atomic write, never overwrites with empty/truncated data; flags: --layers=a,b --dry-run --refresh-districts) (`public/data/pois/<layerId>.json` + `manifest.json`)
 *     from OpenStreetMap Overpass API (ODbL) via maps.mail.ru with retry/backoff.
 *
 * Pure Node 22 ESM — zero external CLI dependencies.
 * Usage: node scripts/sync-hanoi-pois.mjs [--layers=a,b] [--dry-run] [--refresh-districts]
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  POI_DATASET_SCHEMA,
  POI_LAYER_IDS,
  buildEducationLayers,
  buildHealthLayers,
  buildParkingLayer,
  buildRetailLayers,
  buildAddress,
  cleanText,
  dedupePois,
  extractName,
  getElementCoords,
  haversineMeters,
  makePoiItem,
  normalizeVi,
  round5,
  validateSyncResult,
} from "./lib/poi-classify.mjs";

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
  "https://overpass.openstreetmap.fr/api/interpreter",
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

export function buildDistrictSpatialChecker(districtFeatures, bufferMeters = 2000) {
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
async function syncStableLayers(isWithinHanoiDistricts, layers, wanted) {
  // 6. Metro & Rail Stations (merge OSM with canonical Hanoi Metro Line 2A & Line 3)
  if (wanted.has("metro")) {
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
  if (wanted.has("parks")) {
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
  if (wanted.has("embassies")) {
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

}

async function syncPoiLayers(isWithinHanoiDistricts, wanted) {
  const layers = {};
  const needEdu = wanted.has("universities") || wanted.has("schools");
  const needHealth = wanted.has("hospitals") || wanted.has("clinics");
  const needRetail = wanted.has("convenience") || wanted.has("supermarkets");

  if (needEdu) {
    const els = [
      ...(await queryOverpass(
        `nwr["amenity"~"^(university|college)$"](${HANOI_BBOX});`,
        "universities_colleges",
      )),
    ];
    for (const [label, bbox] of [
      ["north", HANOI_SCHOOLS_NORTH_BBOX],
      ["south", HANOI_SCHOOLS_SOUTH_BBOX],
    ]) {
      els.push(...(await queryOverpass(`nwr["amenity"="school"](${bbox});`, `schools_${label}`)));
      els.push(
        ...(await queryOverpass(`nwr["amenity"="kindergarten"](${bbox});`, `kindergartens_${label}`)),
      );
    }
    const { universities, schools } = buildEducationLayers(els, isWithinHanoiDistricts);
    layers.universities = universities;
    layers.schools = schools;
  }

  if (needHealth) {
    const els = [];
    for (const [label, bbox] of [
      ["north", HANOI_SCHOOLS_NORTH_BBOX],
      ["south", HANOI_SCHOOLS_SOUTH_BBOX],
    ]) {
      els.push(
        ...(await queryOverpass(
          `nwr["amenity"~"^(hospital|clinic|doctors|dentist|health_post)$"](${bbox});` +
            `nwr["healthcare"~"^(hospital|clinic|doctor|dentist|laboratory|centre|health_post)$"](${bbox});`,
          `health_${label}`,
        )),
      );
    }
    const { hospitals, clinics } = buildHealthLayers(els, isWithinHanoiDistricts);
    layers.hospitals = hospitals;
    layers.clinics = clinics;
  }

  if (needRetail) {
    const els = [];
    for (const [label, bbox] of [
      ["north", HANOI_SCHOOLS_NORTH_BBOX],
      ["south", HANOI_SCHOOLS_SOUTH_BBOX],
    ]) {
      els.push(
        ...(await queryOverpass(
          `nwr["shop"~"^(convenience|general|grocery|greengrocer|health_food|farm)$"](${bbox});`,
          `shops_${label}`,
        )),
      );
    }
    els.push(
      ...(await queryOverpass(`nwr["amenity"="marketplace"](${HANOI_BBOX});`, "marketplaces")),
    );
    els.push(
      ...(await queryOverpass(
        `nwr["shop"~"^(supermarket|mall|department_store)$"](${HANOI_BBOX});`,
        "supermarkets_malls",
      )),
    );
    const { convenience, supermarkets } = buildRetailLayers(els, isWithinHanoiDistricts);
    layers.convenience = convenience;
    layers.supermarkets = supermarkets;
  }

  if (wanted.has("parking")) {
    const els = [];
    for (const [label, bbox] of [
      ["north", HANOI_SCHOOLS_NORTH_BBOX],
      ["south", HANOI_SCHOOLS_SOUTH_BBOX],
    ]) {
      els.push(
        ...(await queryOverpass(
          `nwr["amenity"~"^(parking|motorcycle_parking)$"](${bbox});`,
          `parking_${label}`,
        )),
      );
    }
    layers.parking = buildParkingLayer(els, isWithinHanoiDistricts);
  }

  await syncStableLayers(isWithinHanoiDistricts, layers, wanted);

  for (const id of Object.keys(layers)) {
    if (!wanted.has(id)) delete layers[id];
  }
  return layers;
}

function parseArgs(argv) {
  const args = { layers: [], dryRun: false, refreshDistricts: false };
  for (const arg of argv) {
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--refresh-districts") args.refreshDistricts = true;
    else if (arg.startsWith("--layers=")) {
      args.layers = arg
        .slice("--layers=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  const unknown = args.layers.filter((id) => !POI_LAYER_IDS.includes(id));
  if (unknown.length > 0) {
    throw new Error(`Unknown layer id(s): ${unknown.join(", ")}. Valid: ${POI_LAYER_IDS.join(", ")}`);
  }
  return args;
}

function readJsonIfExists(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

/** Writes every file to `<file>.tmp` first and only then renames, so a crash never leaves half-written data. */
function writeFilesAtomically(files) {
  const tmpPaths = [];
  try {
    for (const { filePath, content } of files) {
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, content, "utf8");
      tmpPaths.push([tmp, filePath]);
    }
  } catch (err) {
    for (const [tmp] of tmpPaths) fs.rmSync(tmp, { force: true });
    throw err;
  }
  for (const [tmp, filePath] of tmpPaths) fs.renameSync(tmp, filePath);
}

async function main() {
  const startedAt = Date.now();
  const args = parseArgs(process.argv.slice(2));
  const wanted = new Set(args.layers.length > 0 ? args.layers : POI_LAYER_IDS);
  fs.mkdirSync(PUBLIC_POIS_DIR, { recursive: true });

  const districtsPath = path.join(PUBLIC_DATA_DIR, "hanoi-districts-12.json");
  const pendingFiles = [];
  let districtsCollection;
  if (args.refreshDistricts) {
    districtsCollection = await fetchHanoiDistricts();
    pendingFiles.push({ filePath: districtsPath, content: JSON.stringify(districtsCollection) });
  } else {
    districtsCollection = readJsonIfExists(districtsPath);
    if (!Array.isArray(districtsCollection?.features) || districtsCollection.features.length !== 12) {
      throw new Error("Existing hanoi-districts-12.json is missing/invalid; rerun with --refresh-districts.");
    }
  }
  const isWithinHanoiDistricts = buildDistrictSpatialChecker(districtsCollection.features, 2000);

  const manifestPath = path.join(PUBLIC_POIS_DIR, "manifest.json");
  const prevManifest = readJsonIfExists(manifestPath);
  const previousCounts = {};
  for (const [id, entry] of Object.entries(prevManifest?.layers || {})) {
    previousCounts[id] = entry?.count ?? 0;
  }
  // Legacy layers feed the retention check of the layers that replaced them.
  if (previousCounts.local_schools || previousCounts.international_schools) {
    previousCounts.schools = Math.floor(
      ((previousCounts.local_schools || 0) + (previousCounts.international_schools || 0)) * 0.7,
    );
    previousCounts.universities = Math.floor((previousCounts.local_schools || 0) * 0.05);
  }

  const fresh = await syncPoiLayers(isWithinHanoiDistricts, wanted);

  // Absolute guard: nothing is written when any layer is empty / truncated.
  const verdict = validateSyncResult(fresh, previousCounts);
  if (!verdict.ok) {
    console.error("[sync-hanoi-pois] REFUSING to overwrite published data:");
    for (const p of verdict.problems) console.error(`  - ${p}`);
    process.exit(1);
  }

  // Hard disjointness: a university is never repeated in schools.
  if (fresh.universities && fresh.schools) {
    const uniIds = new Set(fresh.universities.map((i) => i.id));
    const uniNames = new Set(fresh.universities.map((i) => normalizeVi(i.name)));
    for (const s of fresh.schools) {
      if (uniIds.has(s.id) || uniNames.has(normalizeVi(s.name))) {
        throw new Error(`Overlap between universities and schools: ${s.name}`);
      }
    }
  }

  const generatedAt = new Date().toISOString();
  const version = `${generatedAt.slice(0, 10)}-${POI_DATASET_SCHEMA}`;
  const manifestLayers = {};

  for (const layerId of POI_LAYER_IDS) {
    let items = fresh[layerId];
    if (!items) {
      // Unchanged layer: republish the existing items under the new dataset version.
      const existing = readJsonIfExists(path.join(PUBLIC_POIS_DIR, `${layerId}.json`));
      items = existing?.items;
      if (!Array.isArray(items) || items.length === 0) {
        throw new Error(`Layer "${layerId}" has no existing data and was not synced; run without --layers.`);
      }
    }
    const content = JSON.stringify({ layerId, version, generatedAt, count: items.length, items });
    pendingFiles.push({ filePath: path.join(PUBLIC_POIS_DIR, `${layerId}.json`), content });
    manifestLayers[layerId] = {
      file: `/data/pois/${layerId}.json`,
      count: items.length,
      bytes: Buffer.byteLength(content, "utf8"),
    };
  }

  const manifest = {
    version,
    generatedAt,
    source: "OpenStreetMap (ODbL) + geoBoundaries VNM ADM2 (CC BY 3.0 IGO)",
    districtsFile: "/data/hanoi-districts-12.json",
    layers: manifestLayers,
  };
  pendingFiles.push({ filePath: manifestPath, content: JSON.stringify(manifest, null, 2) + "\n" });

  const summary = Object.entries(manifestLayers)
    .map(([id, l]) => `${id}=${l.count}`)
    .join(", ");
  if (args.dryRun) {
    console.info(`[sync-hanoi-pois] DRY RUN (nothing written). ${summary}`);
    return;
  }

  writeFilesAtomically(pendingFiles);
  for (const legacy of ["local_schools.json", "international_schools.json"]) {
    fs.rmSync(path.join(PUBLIC_POIS_DIR, legacy), { force: true });
  }
  console.info(
    `[sync-hanoi-pois] Done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s - version ${version}: ${summary}`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[sync-hanoi-pois] FATAL (published data untouched):", err);
    process.exit(1);
  });
}
