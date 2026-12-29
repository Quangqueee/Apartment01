const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const load = require("./load-typescript.cjs");

const read = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");

// =========================================================================
// 1. Geocode batch ceiling raised to 100 with safe chunking & dedupe
// =========================================================================

test("geocode-batch: ceiling is 100 with [10, 25, 50, 100] options and caps oversized inputs", () => {
  const {
    GEOCODE_MAX_BATCH_SIZE,
    GEOCODE_BATCH_SIZE_OPTIONS,
    planGeocodeDryRunChunks,
  } = load("src/lib/geocode-batch.ts");

  assert.equal(GEOCODE_MAX_BATCH_SIZE, 100);
  assert.deepEqual([...GEOCODE_BATCH_SIZE_OPTIONS], [10, 25, 50, 100]);

  // 120 distinct candidates with batchSize=100 -> takes first 100 and splits into 10 chunks of 10
  const candidates = Array.from({ length: 120 }, (_, i) => ({
    id: `apt-${i + 1}`,
    address: `Số ${i + 1} Đường Xuân Thủy, Cầu Giấy`,
    primaryQuery: `${i + 1} Xuân Thủy, Cầu Giấy, Hà Nội`,
  }));

  const planned = planGeocodeDryRunChunks(candidates, 100);
  assert.equal(planned.targetIds.length, 100);
  assert.equal(planned.distinctAddressCount, 100);
  assert.equal(planned.chunks.length, 10);
  for (const chunk of planned.chunks) {
    assert.equal(chunk.length, 10);
  }
  assert.equal(new Set(planned.targetIds).size, 100);
  assert.equal(planned.targetIds[0], "apt-1");
  assert.equal(planned.targetIds[99], "apt-100");
});

test("geocode-batch: groups same-building addresses with room/floor prefixes into the same chunk for max dedupe", () => {
  const { normalizeGeocodeGroupKey, planGeocodeDryRunChunks } = load(
    "src/lib/geocode-batch.ts",
  );

  // Room/floor prefixes and accents normalize to identical building key
  const k1 = normalizeGeocodeGroupKey("P.301, Số 12 Ngõ 52 Tô Ngọc Vân, Tây Hồ");
  const k2 = normalizeGeocodeGroupKey("Tầng 5, Số 12 Ngõ 52 Tô Ngọc Vân, Tây Hồ");
  const k3 = normalizeGeocodeGroupKey("Phòng 405 - Số 12 ngõ 52 Tô Ngọc Vân, Tây Hồ");
  assert.equal(k1, k2);
  assert.equal(k2, k3);

  // 100 candidates spread across 20 buildings (5 units per building, interleaved in input)
  const interleaved = [];
  for (let unit = 1; unit <= 5; unit += 1) {
    for (let b = 1; b <= 20; b += 1) {
      interleaved.push({
        id: `b${b}-u${unit}`,
        address: `P.${unit}01 Số ${b} Ngõ 52 Tô Ngọc Vân, Tây Hồ`,
      });
    }
  }

  const planned = planGeocodeDryRunChunks(interleaved, 100);
  assert.equal(planned.targetIds.length, 100);
  assert.equal(planned.distinctAddressCount, 20);
  // 20 buildings * 5 units = 100 items, max 10 distinct buildings & 50 items per chunk -> 2 chunks of 50!
  assert.equal(planned.chunks.length, 2);
  assert.equal(planned.chunks[0].length, 50);
  assert.equal(planned.chunks[1].length, 50);

  // Every building's 5 units stay together inside the exact same chunk
  for (let b = 1; b <= 20; b += 1) {
    const chunkIdxSet = new Set();
    planned.chunks.forEach((chunk, idx) => {
      if (chunk.some((id) => id.startsWith(`b${b}-`))) {
        chunkIdxSet.add(idx);
      }
    });
    assert.equal(
      chunkIdxSet.size,
      1,
      `Building b${b} must not be split across chunks`,
    );
  }
});

test("geocode route & admin modal wire 100-unit dry-run + Step 3 apply while keeping safety invariants", () => {
  const route = read("src/app/api/apartments/geocode/route.ts");
  const modal = read("src/components/admin/admin-data-tools-modal.tsx");

  // Route enforces GEOCODE_MAX_BATCH_SIZE (100) for both dry_run and apply_confirmed
  assert.match(route, /import\s*\{\s*GEOCODE_MAX_BATCH_SIZE\s*\}\s*from\s*"@\/lib\/geocode-batch"/);
  assert.match(route, /const MAX_BATCH_SIZE = GEOCODE_MAX_BATCH_SIZE;/);
  assert.match(route, /batchSize:\s*z\.number\(\)\.int\(\)\.min\(1\)\.max\(MAX_BATCH_SIZE\)/);
  assert.match(route, /ids:\s*z\.array\(z\.string\(\)\.trim\(\)\.min\(1\)\)\.max\(MAX_BATCH_SIZE\)\.optional\(\)/);
  assert.match(route, /applyConfirmedSchema[\s\S]*?\.max\(MAX_BATCH_SIZE\)/);
  assert.match(route, /const existingGeo = contactData\.geo \?\? data\.geo;/);
  assert.match(route, /isProtectedManualGeo\(existingGeo\)/);
  assert.match(route, /inflight\.get\(dedupeKey\)/);
  assert.match(route, /createRateLimiter\(GOONG_DEFAULT_RATE_LIMIT_RPS\)/);

  // Dry-run section NEVER writes to apartments/*
  const dryRunBlock = route.slice(
    route.indexOf("BƯỚC 2: CHẠY THỬ"),
    route.indexOf('action: "dry_run"'),
  );
  assert.doesNotMatch(dryRunBlock, /batch\.update|apartments\/\$\{/);

  // Modal exposes 100 option, uses planGeocodeDryRunChunks, updates quota & progress per chunk, stops on limit, keeps low-conf unticked
  assert.match(modal, /GEOCODE_BATCH_SIZE_OPTIONS/);
  assert.match(modal, /planGeocodeDryRunChunks\(/);
  assert.match(modal, /stoppedByLimit === true/);
  assert.match(modal, /!i\.lowConfidence/);
  assert.match(modal, /setGeoProgress\(\{\s*done:\s*Math\.min\(total,\s*allItems\.length\),\s*total\s*\}\)/);
  assert.match(modal, /setGeoLastSpent\(totalSpent\)/);
});

// =========================================================================
// 2. Uppercase apartment card titles (UI presentation layer only)
// =========================================================================

test("formatCardTitleUppercase converts Vietnamese diacritics cleanly without mutating inputs", () => {
  const { formatCardTitleUppercase } = load("src/lib/utils.ts");

  assert.equal(
    formatCardTitleUppercase("Số 18 Ngõ 12/4 Đặng Thai Mai, Quảng An, Tây Hồ"),
    "SỐ 18 NGÕ 12/4 ĐẶNG THAI MAI, QUẢNG AN, TÂY HỒ",
  );
  assert.equal(
    formatCardTitleUppercase("Căn hộ 1N1K đường Nguyễn Chí Thanh - Đống Đa"),
    "CĂN HỘ 1N1K ĐƯỜNG NGUYỄN CHÍ THANH - ĐỐNG ĐA",
  );
  // NFD decomposed Vietnamese input (macOS/iOS clipboard) normalizes cleanly to NFC uppercase
  const nfdInput = "đường nguyễn khánh toàn, cầu giấy".normalize("NFD");
  assert.equal(
    formatCardTitleUppercase(nfdInput),
    "ĐƯỜNG NGUYỄN KHÁNH TOÀN, CẦU GIẤY",
  );
  assert.equal(formatCardTitleUppercase("  "), "");
  assert.equal(formatCardTitleUppercase(null), "");
  assert.equal(formatCardTitleUppercase(undefined), "");
});

test("All apartment card surfaces uppercase titles at UI layer only with safe line-height for Vietnamese diacritics", () => {
  const card = read("src/components/apartment-card.tsx");
  const map = read("src/components/search-split-map.tsx");
  const compare = read("src/components/compare-page-client.tsx");
  const compareBar = read("src/components/compare-bar.tsx");
  const proposal = read("src/components/proposal-view-client.tsx");
  const cart = read("src/components/viewing-cart-page-client.tsx");
  const css = read("src/app/globals.css");

  assert.match(card, /const displayTitle = formatCardTitleUppercase\(rawDisplayTitle\)/);
  assert.match(card, /line-clamp-2 font-semibold uppercase leading-\[1\.4\]/);

  assert.match(map, /formatCardTitleUppercase\(pin\.address\?\.trim\(\) \|\| "Căn hộ cho thuê"\)/);
  assert.match(
    css,
    /\.hr-map-card-title\s*\{[\s\S]*?line-height:\s*1\.38;[\s\S]*?text-transform:\s*uppercase;/,
  );

  assert.match(compare, /const displayTitle = formatCardTitleUppercase\(/);
  assert.match(compare, /line-clamp-2[\s\S]*?uppercase leading-\[1\.4\]/);

  assert.match(compareBar, /formatCardTitleUppercase\(item\.title\)/);
  assert.match(proposal, /const displayTitle = formatCardTitleUppercase\(/);
  assert.match(cart, /formatCardTitleUppercase\(\s*apt\.aiContent\?\.seoTitle \|\| apt\.title/);

  // Data mapper & DB write client must NEVER force-uppercase titles/addresses in database
  const mapper = read("src/lib/apartment-mapper.ts");
  assert.doesNotMatch(mapper, /formatCardTitleUppercase|toLocaleUpperCase/);
});

// =========================================================================
// 3. Public PDP mini-map offset dot + strict server-side PII protection
// =========================================================================

test("PdpLocationMapCanvas renders brand-styled approximate dot at server-offset coords alongside ~200m circle with zero Marker", () => {
  const { createApproxLocationDotGeoJson } = load(
    "src/components/pdp-location-map-canvas.tsx",
    {
      "maplibre-gl": {},
      "maplibre-gl/dist/maplibre-gl.css": {},
    },
  );
  const { toServerPublicApproximateGeo } = load("src/lib/public-geo-server.ts");
  const { resolvePdpPublicCoords, haversineDistanceMeters } = load(
    "src/lib/hanoi-geo.ts",
  );

  const exactLat = 21.06412;
  const exactLng = 105.82634;
  const prevSecret = process.env.PUBLIC_GEO_OFFSET_SECRET;
  process.env.PUBLIC_GEO_OFFSET_SECRET = "test-pdp-dot-secret-1234567890";
  let serverPublicGeo;
  try {
    serverPublicGeo = toServerPublicApproximateGeo({
      id: "apt-pdp-dot-01",
      district: "Tây Hồ",
      geo: { lat: exactLat, lng: exactLng, precision: "exact", source: "goong" },
    });
  } finally {
    if (prevSecret === undefined) delete process.env.PUBLIC_GEO_OFFSET_SECRET;
    else process.env.PUBLIC_GEO_OFFSET_SECRET = prevSecret;
  }

  assert.ok(serverPublicGeo);
  const resolved = resolvePdpPublicCoords(
    {
      id: "apt-pdp-dot-01",
      district: "Tây Hồ",
      // Simulate internal staff hydrating raw exact coords on client
      geo: { lat: exactLat, lng: exactLng, precision: "exact", source: "manual" },
    },
    serverPublicGeo,
  );
  assert.equal(resolved.isDistrictFallback, false);
  assert.equal(resolved.lat, serverPublicGeo.lat);
  assert.equal(resolved.lng, serverPublicGeo.lng);

  const dot = createApproxLocationDotGeoJson(resolved.lat, resolved.lng);
  assert.equal(dot.type, "Feature");
  assert.equal(dot.geometry.type, "Point");
  assert.deepEqual(dot.geometry.coordinates, [
    Number(serverPublicGeo.lng.toFixed(6)),
    Number(serverPublicGeo.lat.toFixed(6)),
  ]);
  const distFromRealHouse = haversineDistanceMeters(
    exactLat,
    exactLng,
    dot.geometry.coordinates[1],
    dot.geometry.coordinates[0],
  );
  assert.ok(
    distFromRealHouse >= 70 && distFromRealHouse <= 140,
    `Dot must sit 70–140m away from exact house coords, got ${distFromRealHouse}m`,
  );

  // Verify canvas layers & fallback compatibility & no Marker
  const canvasSrc = read("src/components/pdp-location-map-canvas.tsx");
  assert.match(canvasSrc, /APPROX_ZONE_FILL_LAYER_ID/);
  assert.match(canvasSrc, /APPROX_ZONE_STROKE_LAYER_ID/);
  assert.match(canvasSrc, /APPROX_DOT_SOURCE_ID = "pdp-approx-dot"/);
  assert.match(canvasSrc, /APPROX_DOT_HALO_LAYER_ID = "pdp-approx-dot-halo"/);
  assert.match(canvasSrc, /APPROX_DOT_CORE_LAYER_ID = "pdp-approx-dot-core"/);
  assert.match(canvasSrc, /APPROX_DOT_CENTER_LAYER_ID = "pdp-approx-dot-center"/);
  assert.match(canvasSrc, /"circle-color":\s*"#2D4A3E"/);
  assert.match(canvasSrc, /"circle-stroke-color":\s*"#FFFFFF"/);
  assert.match(canvasSrc, /"circle-color":\s*"#E5C564"/);
  assert.doesNotMatch(canvasSrc, /new\s+maplibregl\.Marker\b/);

  // Re-applied on style.load (both Calm Positron and OSM fallback)
  assert.match(canvasSrc, /instance\.on\("style\.load",\s*\(\)\s*=>\s*\{\s*ensureApproxZoneOverlay\(instance\);/);
});
