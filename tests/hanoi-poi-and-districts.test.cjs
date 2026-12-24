const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./load-typescript.cjs");

const ROOT_DIR = process.cwd();
const { HANOI_DISTRICTS } = load("src/lib/constants.ts");
const {
  HANOI_DISTRICT_PASTEL_PALETTE,
  HANOI_POI_LAYERS,
  filterVisiblePoisInBounds,
  isPointInPolygon,
} = load("src/lib/hanoi-poi-layers.ts");
const {
  OPENFREEMAP_POSITRON_STYLE_URL,
  createCalmPositronStyle,
  createOsmMutedRasterStyle,
  findFirstSymbolLayerId,
} = load("src/lib/openfreemap-style.ts");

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

test("public/data/hanoi-districts-12.json contains exact 12 HANOI_DISTRICTS with valid closed polygons & Gate 0 pastel colors", () => {
  const filePath = path.join(ROOT_DIR, "public", "data", "hanoi-districts-12.json");
  assert.equal(fs.existsSync(filePath), true, "hanoi-districts-12.json must exist");

  const data = JSON.parse(fs.readFileSync(filePath, "utf8"));
  assert.equal(data.type, "FeatureCollection");
  assert.ok(data.metadata && typeof data.metadata.source === "string" && data.metadata.source.length > 0);
  assert.ok(typeof data.metadata.license === "string" && data.metadata.license.length > 0);
  assert.ok(typeof data.metadata.generatedAt === "string" && data.metadata.generatedAt.length > 0);
  assert.equal(data.metadata.districtCount, 12);
  assert.equal(data.features.length, 12);

  const names = data.features.map((f) => f.properties.name);
  assert.deepEqual(names, HANOI_DISTRICTS);

  for (const feature of data.features) {
    const { name, slug, fillColor, strokeColor } = feature.properties;
    assert.ok(typeof slug === "string" && slug.length > 0);
    const palette = HANOI_DISTRICT_PASTEL_PALETTE[name];
    assert.ok(palette, `Palette must exist for ${name}`);
    assert.equal(fillColor, palette.fill);
    assert.equal(strokeColor, palette.stroke);

    const rings =
      feature.geometry.type === "Polygon"
        ? feature.geometry.coordinates
        : feature.geometry.type === "MultiPolygon"
          ? feature.geometry.coordinates.flat()
          : [];
    assert.ok(rings.length > 0, `${name} must have polygon rings`);

    for (const ring of rings) {
      assert.ok(ring.length >= 4, `${name} ring must have >= 4 vertices`);
      const first = ring[0];
      const last = ring[ring.length - 1];
      assert.deepEqual(first, last, `${name} polygon ring must be closed`);
      for (const [lng, lat] of ring) {
        assert.ok(lat >= 20.85 && lat <= 21.25, `${name} lat out of Hanoi range: ${lat}`);
        assert.ok(lng >= 105.65 && lng <= 106.05, `${name} lng out of Hanoi range: ${lng}`);
      }
    }
  }
});

test("public/data/pois/manifest.json and all 9 POI layers exist, are non-empty, valid, and cleanly partitioned", () => {
  const manifestPath = path.join(ROOT_DIR, "public", "data", "pois", "manifest.json");
  assert.equal(fs.existsSync(manifestPath), true, "manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.ok(typeof manifest.version === "string" && manifest.version.length > 0);
  assert.ok(typeof manifest.generatedAt === "string" && manifest.generatedAt.length > 0);
  assert.equal(manifest.districtsFile, "/data/hanoi-districts-12.json");
  assert.ok(manifest.source.includes("OpenStreetMap"));

  const expectedLayerIds = HANOI_POI_LAYERS.map((l) => l.id);
  assert.deepEqual(Object.keys(manifest.layers).sort(), [...expectedLayerIds].sort());

  const byLayer = {};
  for (const layerId of expectedLayerIds) {
    const entry = manifest.layers[layerId];
    assert.equal(entry.file, `/data/pois/${layerId}.json`);
    const absPath = path.join(ROOT_DIR, "public", entry.file.replace(/^\//, ""));
    assert.equal(fs.existsSync(absPath), true, `${entry.file} must exist`);
    const raw = fs.readFileSync(absPath, "utf8");
    assert.equal(Buffer.byteLength(raw, "utf8"), entry.bytes, `${layerId} byte size mismatch`);

    const payload = JSON.parse(raw);
    assert.equal(payload.layerId, layerId);
    assert.equal(payload.count, entry.count);
    assert.equal(payload.items.length, payload.count);
    assert.ok(payload.items.length > 0, `${layerId} must be non-empty`);

    for (const item of payload.items) {
      assert.ok(typeof item.id === "string" && item.id.length > 0);
      assert.ok(typeof item.name === "string" && item.name.trim().length > 0);
      assert.equal(item.layerId, layerId);
      assert.ok(item.tier === 1 || item.tier === 2, `${layerId} invalid tier: ${item.tier}`);
      assert.ok(item.lat >= 20.85 && item.lat <= 21.25, `${layerId} lat out of Hanoi bounds: ${item.lat}`);
      assert.ok(item.lng >= 105.65 && item.lng <= 106.05, `${layerId} lng out of Hanoi bounds: ${item.lng}`);
    }
    byLayer[layerId] = payload.items;
  }

  // Zero overlap between international_schools and local_schools (by ID and normalized name)
  const intlIds = new Set(byLayer.international_schools.map((i) => i.id));
  const intlNames = new Set(byLayer.international_schools.map((i) => normalizeVi(i.name)));
  for (const local of byLayer.local_schools) {
    assert.equal(intlIds.has(local.id), false, `Overlap ID between school layers: ${local.id}`);
    assert.equal(
      intlNames.has(normalizeVi(local.name)),
      false,
      `Overlap name between school layers: ${local.name}`,
    );
  }

  // Canonical Hanoi Metro Line 2A (12 stations) & Line 3 elevated (8 stations) present with tier 1
  const metroNamesNorm = new Map(
    byLayer.metro.map((m) => [normalizeVi(m.name), m]),
  );
  const expectedLine2A = [
    "cat linh", "la thanh", "thai ha", "lang", "thuong dinh", "vanh dai 3",
    "phung khoang", "van quan", "ha dong", "la khe", "van khe", "yen nghia",
  ];
  const expectedLine3 = [
    "nhon", "minh khai", "phu dien", "cau dien",
    "le duc tho", "dai hoc quoc gia", "chua ha", "cau giay",
  ];
  for (const stationKey of [...expectedLine2A, ...expectedLine3]) {
    const match = [...metroNamesNorm.entries()].find(([normName]) =>
      normName.includes(stationKey),
    );
    assert.ok(match, `Missing canonical Hanoi metro station: ${stationKey}`);
    assert.equal(match[1].tier, 1, `Metro station ${stationKey} must be tier 1`);
  }

  // Supermarkets must not contain mini-mart convenience chains
  for (const sup of byLayer.supermarkets) {
    assert.equal(
      /(?:win|vin)mart\s*\+|\bcircle\s*k\b|\bgs\s*25\b|\b7[\s-]*eleven\b/i.test(sup.name),
      false,
      `Mini-mart should be in convenience, not supermarkets: ${sup.name}`,
    );
  }

  // Parking keeps real public lots with helpful Vietnamese labels
  assert.ok(byLayer.parking.length >= 100, "parking layer should preserve unnamed public lots");
  assert.ok(
    byLayer.parking.some((p) => /bãi gửi xe|hầm gửi xe|nhà gửi xe/i.test(p.name)),
    "parking layer should include synthesized Vietnamese labels for unnamed public parking",
  );

  // Parks should exclude obvious mis-tagged non-parks
  for (const park of byLayer.parks) {
    const norm = normalizeVi(park.name);
    assert.equal(
      /^(kho\b|tap the\b|ngo\b|bai rac\b|bai do\b|bai xe\b)/.test(norm),
      false,
      `Mis-tagged non-park leaked into parks.json: ${park.name}`,
    );
  }
});

test("HANOI_POI_LAYERS colors do not collide with the 4 apartment node colors and icons are unique", () => {
  const APARTMENT_NODE_COLORS = new Set(["#7C3AED", "#16A34A", "#CA8A04", "#64748B"]);
  const seenStrokeColors = new Set();
  const seenIconKeys = new Set();

  assert.equal(HANOI_POI_LAYERS.length, 9);
  for (const layer of HANOI_POI_LAYERS) {
    const color = layer.strokeColor.toUpperCase();
    assert.equal(
      APARTMENT_NODE_COLORS.has(color),
      false,
      `POI layer ${layer.id} strokeColor ${color} collides with apartment node color`,
    );
    assert.equal(seenStrokeColors.has(color), false, `Duplicate POI strokeColor: ${color}`);
    seenStrokeColors.add(color);

    assert.equal(seenIconKeys.has(layer.iconKey), false, `Duplicate POI iconKey: ${layer.iconKey}`);
    seenIconKeys.add(layer.iconKey);
    assert.ok(typeof layer.svgPaths === "string" && layer.svgPaths.includes("<"), `${layer.id} must have SVG geometry`);
  }
});

test("filterVisiblePoisInBounds enforces zoom tier gating, viewport bounds, pixel-grid anti-overlap, and maxVisible cap", () => {
  const config = {
    tier1MinZoom: 13,
    minZoom: 14,
    maxVisible: 2,
    gridPx: 26,
  };
  const bounds = { south: 21.0, west: 105.8, north: 21.05, east: 105.85 };
  const items = [
    { id: "p-t2-same-cell", name: "Clinic A", lat: 21.02, lng: 105.82, layerId: "hospitals", tier: 2 },
    { id: "p-t1-same-cell", name: "Hospital A", lat: 21.0201, lng: 105.8201, layerId: "hospitals", tier: 1 },
    { id: "p-t2-far", name: "Clinic B", lat: 21.03, lng: 105.83, layerId: "hospitals", tier: 2 },
    { id: "p-t1-far", name: "Hospital B", lat: 21.04, lng: 105.84, layerId: "hospitals", tier: 1 },
    { id: "p-outside", name: "Hospital Far", lat: 21.10, lng: 105.90, layerId: "hospitals", tier: 1 },
  ];

  // Linear projection: 0.01 deg -> 100 px (so 0.0001 deg = 1 px -> same 26px cell!)
  const projectFn = (lat, lng) => ({
    x: (lng - 105.8) * 10000,
    y: (lat - 21.0) * 10000,
  });

  // Below tier1MinZoom -> empty
  assert.deepEqual(filterVisiblePoisInBounds(items, config, bounds, 12, projectFn), []);

  // Between tier1MinZoom (13) and minZoom (14) -> tier 1 only (in bounds)
  const atZ13 = filterVisiblePoisInBounds(items, config, bounds, 13, projectFn);
  assert.deepEqual(atZ13.map((i) => i.id), ["p-t1-far", "p-t1-same-cell"]);

  // At minZoom (14) -> grid dedupe keeps tier 1 over tier 2 in same cell, and caps at maxVisible=2
  const atZ14Capped = filterVisiblePoisInBounds(items, config, bounds, 14, projectFn);
  assert.equal(atZ14Capped.length, 2);
  assert.deepEqual(atZ14Capped.map((i) => i.id), ["p-t1-far", "p-t1-same-cell"]);

  // With higher maxVisible -> tier 2 in a separate cell appears, tier 2 in occupied cell is dropped
  const atZ14More = filterVisiblePoisInBounds(
    items,
    { ...config, maxVisible: 10 },
    bounds,
    14,
    projectFn,
  );
  assert.deepEqual(atZ14More.map((i) => i.id), ["p-t1-far", "p-t1-same-cell", "p-t2-far"]);
});

test("isPointInPolygon checks containment via ray casting", () => {
  const square = [
    [21.0, 105.8],
    [21.0, 105.85],
    [21.05, 105.85],
    [21.05, 105.8],
  ];
  assert.equal(isPointInPolygon(21.025, 105.825, square), true);
  assert.equal(isPointInPolygon(21.08, 105.825, square), false);
  assert.equal(isPointInPolygon(21.025, 105.825, square.slice(0, 2)), false);
});

test("openfreemap-style helpers dynamically locate first symbol layer, calm-tint Positron, prefer Vietnamese labels, and provide OSM raster fallback", () => {
  assert.equal(OPENFREEMAP_POSITRON_STYLE_URL, "https://tiles.openfreemap.org/styles/positron");

  const sampleStyle = {
    version: 8,
    sources: { openmaptiles: { type: "vector" } },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "rgb(242,243,240)" } },
      { id: "park", type: "fill", "source-layer": "park", paint: { "fill-color": "#d8e8c8" } },
      { id: "water", type: "fill", "source-layer": "water", paint: { "fill-color": "#a0c8f0" } },
      { id: "road_major", type: "line", "source-layer": "transportation", paint: { "line-color": "#fff" } },
      {
        id: "waterway_line_label",
        type: "symbol",
        layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]] },
      },
      {
        id: "highway_shield",
        type: "symbol",
        layout: { "text-field": ["get", "ref"] },
      },
    ],
  };

  assert.equal(findFirstSymbolLayerId(sampleStyle), "waterway_line_label");
  assert.equal(findFirstSymbolLayerId({ layers: [{ id: "bg", type: "background" }] }), undefined);

  const calm = createCalmPositronStyle(sampleStyle);
  // Original input is never mutated
  assert.equal(sampleStyle.layers[0].paint["background-color"], "rgb(242,243,240)");
  assert.equal(sampleStyle.layers[2].paint["fill-color"], "#a0c8f0");

  // Cloned style applies calm tints
  assert.equal(calm.layers[0].paint["background-color"], "#F4F5F2");
  assert.equal(calm.layers[1].paint["fill-color"], "#E3EFE0");
  assert.equal(calm.layers[2].paint["fill-color"], "#DCEBF5");

  // Name symbol prefers Vietnamese; road shield ref stays intact
  assert.deepEqual(calm.layers[4].layout["text-field"], [
    "coalesce",
    ["get", "name"],
    ["get", "name:vi"],
    ["get", "name_en"],
  ]);
  assert.deepEqual(calm.layers[5].layout["text-field"], ["get", "ref"]);

  // OSM Muted raster fallback style is valid MapLibre v8
  const raster = createOsmMutedRasterStyle();
  assert.equal(raster.version, 8);
  assert.ok(raster.sources["osm-raster"]);
  assert.equal(raster.sources["osm-raster"].type, "raster");
  assert.deepEqual(raster.sources["osm-raster"].tiles, [
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  ]);
  assert.ok(String(raster.sources["osm-raster"].attribution).includes("OpenStreetMap"));
  assert.ok(raster.layers.some((l) => l.type === "raster" && l.source === "osm-raster"));
});

test("fetchHanoiPoiLayer isolates caller AbortSignals and does not poison cache on transient HTTP 500", async () => {
  const freshMod = load("src/lib/hanoi-poi-layers.ts");
  const origFetch = global.fetch;

  try {
    let layerCalls = 0;
    global.fetch = async (url) => {
      if (String(url).includes("manifest.json")) {
        return {
          ok: true,
          json: async () => ({
            version: "test-v1",
            districtsFile: "/data/hanoi-districts-12.json",
            layers: {
              hospitals: { file: "/data/pois/hospitals.json", count: 1, bytes: 100 },
              parks: { file: "/data/pois/parks.json", count: 1, bytes: 100 },
            },
          }),
        };
      }
      if (String(url).includes("hospitals.json")) {
        await new Promise((r) => setTimeout(r, 25));
        return {
          ok: true,
          json: async () => ({
            version: "test-v1",
            items: [{ id: "h1", name: "Bệnh viện Bạch Mai", lat: 21.0018, lng: 105.8394, layerId: "hospitals", tier: 1 }],
          }),
        };
      }
      if (String(url).includes("parks.json")) {
        layerCalls += 1;
        if (layerCalls === 1) {
          return { ok: false, status: 500 };
        }
        return {
          ok: true,
          json: async () => ({
            version: "test-v1",
            items: [{ id: "p1", name: "Công viên Thống Nhất", lat: 21.014, lng: 105.844, layerId: "parks", tier: 1 }],
          }),
        };
      }
      return { ok: false, status: 404 };
    };

    // 1. Rapid toggle: caller 1 aborts while in-flight, caller 2 still gets real items
    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = freshMod.fetchHanoiPoiLayer("hospitals", c1.signal);
    await new Promise((r) => setTimeout(r, 5));
    c1.abort();
    const p2 = freshMod.fetchHanoiPoiLayer("hospitals", c2.signal);
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.length, 1);
    assert.equal(r2.length, 1);
    assert.equal(r2[0].id, "h1");

    // 2. Transient HTTP 500 rejects instead of caching [], and next retry succeeds
    await assert.rejects(() => freshMod.fetchHanoiPoiLayer("parks"), /HTTP 500/);
    const retried = await freshMod.fetchHanoiPoiLayer("parks");
    assert.equal(retried.length, 1);
    assert.equal(retried[0].id, "p1");
  } finally {
    global.fetch = origFetch;
  }
});

