const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./load-typescript.cjs");

const read = (f) => fs.readFileSync(f, "utf8");

// =========================================================================
// 1. Split View 1-1 synchronization with map viewport (in-memory, 0 DB reads)
// =========================================================================

test("split view helpers: filterPinsByViewport, sortMapPins & mapPinToApartmentCardData sync 1-1 without Firestore reads", () => {
  const {
    filterPinsByViewport,
    sortMapPins,
    mapPinToApartmentCardData,
  } = load("src/lib/map-pins-cache.ts");

  const pins = Array.from({ length: 20 }, (_, i) => ({
    id: `apt-${i + 1}`,
    slug: `can-ho-${i + 1}-hr-${i + 1}`,
    lat: 21.02 + i * 0.001,
    lng: 105.81 + i * 0.001,
    price: 8 + (i % 5),
    district: "Cầu Giấy",
    roomType: "1n1k",
    category: "serviced_apartment",
    status: "available",
    area: 35 + i,
    address: `Số ${i + 1} Xuân Thủy`,
    sourceCode: `SRC-${i + 1}`,
    commission: "100%",
    publicCode: `HR-${String(i + 1).padStart(6, "0")}`,
    thumbnail: `https://example.com/${i + 1}.jpg`,
    updatedAt: 1_700_000_000_000 + i * 1000,
  }));

  // Viewport includes 15 pins (more than SSR page size 12)
  const inView = filterPinsByViewport(pins, {
    south: 21.02,
    north: 21.0345,
    west: 105.81,
    east: 105.8245,
  });
  assert.equal(inView.length, 15);

  const sortedByPrice = sortMapPins(inView, "price_asc");
  assert.ok(sortedByPrice[0].price <= sortedByPrice[sortedByPrice.length - 1].price);

  // Synthesized Apartment has own `sourceCode` property so ApartmentCard never triggers getApartmentById()
  const cardApt = mapPinToApartmentCardData(inView[14]);
  assert.equal(Object.prototype.hasOwnProperty.call(cardApt, "sourceCode"), true);
  assert.equal(cardApt.id, "apt-15");
  assert.equal(cardApt.publicNumber, 15);
  assert.equal(cardApt.sourceCode, "SRC-15");
  assert.deepEqual(cardApt.imageUrls, ["https://example.com/15.jpg"]);

  // Preserves SSR fallback apartment details when present
  const ssrFallback = {
    ...cardApt,
    title: "SSR Full Title",
    imageUrls: ["https://example.com/a.jpg", "https://example.com/b.jpg"],
  };
  const merged = mapPinToApartmentCardData(inView[14], ssrFallback);
  assert.equal(merged.title, "SSR Full Title");
  assert.equal(merged.imageUrls.length, 2);
});

test("split view layout wires full filteredMapPins + area filter + viewport pagination with zero DB reads on pan/zoom", () => {
  const layout = read("src/components/search-split-layout.tsx");
  assert.match(layout, /filterPinsByViewport\(areaScopedMapPins, viewport\)/);
  assert.match(layout, /mapPinToApartmentCardData\(pin, apartmentsById\.get\(pin\.id\)\)/);
  assert.match(layout, /SPLIT_LIST_PAGE_SIZE/);
  assert.match(layout, /Bỏ lọc theo khung nhìn/);
  assert.match(layout, /\{effectiveViewMode === "grid" && paginationNode\}/);
});

// =========================================================================
// 2. Desktop "Ẩn bộ lọc" button inside Filter sidebar header (no duplicate)
// =========================================================================

test("desktop Hide Filters button lives inside SearchSidebar title row and toolbar only shows Show Filters when hidden", () => {
  const sidebar = read("src/components/search-sidebar.tsx");
  const layout = read("src/components/search-split-layout.tsx");

  // SearchSidebar renders Hide filters in same header row as Filters title
  assert.match(sidebar, /useSearchSidebarHide/);
  assert.match(sidebar, /isEn \? "Hide filters" : "Ẩn bộ lọc"/);

  // SearchSplitLayout provides hide callback into aside and only renders Show filters when !showSidebar
  assert.match(layout, /SearchSidebarHideContext\.Provider value=\{handleHideSidebar\}/);
  assert.match(layout, /sidebarNode && !showSidebar/);
  assert.match(layout, /isEn \? "Show filters" : "Hiện bộ lọc"/);
  assert.doesNotMatch(layout, /"Ẩn bộ lọc"/);
});

// =========================================================================
// 3. POI mini-popup solid white background & 100% VI/EN localization
// =========================================================================

test("all 10 POI layers and every distinct subtype across public/data/pois/*.json translate cleanly in VI and EN", () => {
  const {
    HANOI_POI_LAYERS,
    localizePoiLayerLabel,
    localizePoiLayerShortLabel,
    localizePoiSubtype,
    getPoiDirectionsLabel,
  } = load("src/lib/hanoi-poi-layers.ts");

  assert.equal(HANOI_POI_LAYERS.length, 10);
  for (const layer of HANOI_POI_LAYERS) {
    const vi = localizePoiLayerLabel(layer, "vi");
    const en = localizePoiLayerLabel(layer, "en");
    assert.ok(vi && vi.length > 0, `${layer.id} missing VI label`);
    assert.ok(en && en.length > 0, `${layer.id} missing EN label`);
    assert.ok(localizePoiLayerShortLabel(layer, "vi").length > 0);
    assert.ok(localizePoiLayerShortLabel(layer, "en").length > 0);
  }

  // Every raw English subtype in all 10 static POI JSON files must map to Vietnamese (no raw English leakage!)
  const poiDir = path.join(process.cwd(), "public", "data", "pois");
  const rawEnglishBlocklist = new Set([
    "surface",
    "hospital",
    "clinic",
    "school",
    "university",
    "college",
    "convenience",
    "supermarket",
    "mall",
    "department_store",
    "multi-storey",
    "underground",
    "street_side",
    "on_kerb",
    "sheds",
    "carports",
    "garage_boxes",
    "rooftop",
    "shoulder",
    "lane",
    "metro_2a",
    "metro_3",
    "subway",
    "station",
    "halt",
    "park",
    "embassy",
    "consulate",
    "liaison",
  ]);

  for (const layer of HANOI_POI_LAYERS) {
    const file = path.join(poiDir, `${layer.id}.json`);
    const payload = JSON.parse(fs.readFileSync(file, "utf8"));
    const subtypes = new Set(
      (payload.items || []).map((it) => it.subtype).filter(Boolean),
    );
    for (const sub of subtypes) {
      const vi = localizePoiSubtype(sub, "vi", layer.id);
      const en = localizePoiSubtype(sub, "en", layer.id);
      assert.ok(vi && vi.length > 0, `Missing VI translation for ${layer.id}:${sub}`);
      assert.equal(
        rawEnglishBlocklist.has(vi.toLowerCase()),
        false,
        `Raw English leaked in VI for ${layer.id}:${sub} -> ${vi}`,
      );
      assert.ok(en && en.length > 0, `Missing EN translation for ${layer.id}:${sub}`);
    }
  }

  assert.equal(getPoiDirectionsLabel("vi"), "Chỉ đường Google Maps");
  assert.equal(getPoiDirectionsLabel("en"), "Directions in Google Maps");
});

test("POI mini-popup CSS restores solid white surface isolated from apartment popup and floats above markers", () => {
  const css = read("src/app/globals.css");
  const map = read("src/components/search-split-map.tsx");

  // Apartment popup transparent override excludes .hr-poi-popup-shell
  assert.match(
    css,
    /\.hr-map-popup:not\(\.hr-poi-popup-shell\)\s+\.leaflet-popup-content-wrapper/,
  );
  // POI popup shell explicitly sets solid white background + border + shadow
  assert.match(
    css,
    /\.hr-poi-popup-shell\s+\.leaflet-popup-content-wrapper\s*\{[\s\S]*?background:\s*#ffffff\s*!important/,
  );
  assert.match(css, /\.leaflet-popup-pane\s*\{\s*z-index:\s*700\s*!important/);

  // POI popup binds on popupPane with isolated hr-poi-popup-shell class
  assert.match(map, /pane:\s*"popupPane"/);
  assert.match(map, /className:\s*"hr-poi-popup-shell"/);
  assert.match(map, /getPoiDetailParts\(item,\s*locale,\s*cfg\.id\)/);
});

// =========================================================================
// 4. 3-tier Geocoder: Internal Inherit (0đ) -> Goong Forward -> Geoapify
// =========================================================================

test("Tier 0 (internal inherit): strips room/floor, prioritizes manual donor, skips self & suspect clusters, spends 0 API calls", async () => {
  const {
    buildInternalGeoIndex,
    geocodeAddress3Tier,
  } = load("src/lib/goong-geocoder.ts");

  const suspectClusterDocIds = new Set(["bad-cluster-1"]);
  const index = buildInternalGeoIndex(
    [
      {
        id: "donor-auto",
        publicNumber: 101,
        district: "Tây Hồ",
        address: "P.201 Số 12 Ngõ 52 Tô Ngọc Vân",
        geo: {
          lat: 21.0641,
          lng: 105.8242,
          precision: "exact",
          source: "geoapify",
          confidence: 0.85,
        },
      },
      {
        id: "donor-manual",
        publicNumber: 102,
        district: "Tây Hồ",
        address: "Tầng 5, Số 12, Ngõ 52 Tô Ngọc Vân",
        geo: {
          lat: 21.06455,
          lng: 105.82466,
          precision: "exact",
          source: "manual",
        },
      },
      {
        id: "bad-cluster-1",
        publicNumber: 103,
        district: "Cầu Giấy",
        address: "Số 88 Xuân Thủy",
        geo: {
          lat: 21.0368,
          lng: 105.7822,
          precision: "exact",
          source: "geoapify",
          confidence: 0.9,
        },
      },
      {
        id: "street-only",
        publicNumber: 104,
        district: "Ba Đình",
        address: "Số 99 Đội Cấn",
        geo: {
          lat: 21.0358,
          lng: 105.8172,
          precision: "street",
          source: "geoapify",
          confidence: 0.45,
        },
      },
    ],
    suspectClusterDocIds,
  );

  let fetchCalls = 0;
  const neverFetch = async () => {
    fetchCalls += 1;
    throw new Error("Should not call external API on Tier 0 hit");
  };

  // Matches manual donor despite different room/floor prefix
  const res = await geocodeAddress3Tier({
    apartmentId: "target-1",
    rawAddress: "Phòng 405, Tầng 4, Số 12 Ngõ 52 Tô Ngọc Vân",
    district: "Tây Hồ",
    internalIndex: index,
    goongApiKey: "test-goong",
    geoapifyApiKey: "test-geoapify",
    maxCredits: 5,
    fetchImpl: neverFetch,
  });

  assert.equal(fetchCalls, 0);
  assert.equal(res.found, true);
  assert.equal(res.provider, "internal_inherit");
  assert.equal(res.apiCalls, 0);
  assert.equal(res.creditsSpent, 0);
  assert.equal(res.geo.lat, 21.06455);
  assert.equal(res.geo.lng, 105.82466);
  assert.equal(res.geo.source, "internal_inherit");
  assert.match(res.geo.queryUsed, /HR-000102/);

  // Suspect cluster & street-only donors are NOT indexed for inheritance
  assert.equal(index.size, 2); // house + building key for Tô Ngọc Vân only
});

test("Tier 1 (Goong Maps Forward Geocoding): uses ONLY /geocode endpoint, enforces rate limit, and returns goong provider", async () => {
  const {
    createRateLimiter,
    geocodeAddress3Tier,
  } = load("src/lib/goong-geocoder.ts");

  const calledUrls = [];
  const callTimestamps = [];
  const mockFetch = async (url) => {
    calledUrls.push(String(url));
    callTimestamps.push(Date.now());
    const u = new URL(url);
    assert.equal(u.origin + u.pathname, "https://rsapi.goong.io/geocode");
    assert.equal(u.searchParams.get("api_key"), "secret-goong-key");
    return {
      ok: true,
      status: 200,
      json: async () => ({
        status: "OK",
        results: [
          {
            formatted_address: "Số 2 Ngách 35 Ngõ 285 Đội Cấn, Liễu Giai, Ba Đình, Hà Nội",
            compound: { district: "Ba Đình", province: "Hà Nội" },
            types: ["street_address"],
            geometry: { location: { lat: 21.035912, lng: 105.817432 } },
          },
        ],
      }),
    };
  };

  const limiter = createRateLimiter(10); // 100ms spacing for fast deterministic test
  const [r1, r2] = await Promise.all([
    geocodeAddress3Tier({
      rawAddress: "P.301 Số 2 Ngách 35 Ngõ 285 Đội Cấn",
      district: "Ba Đình",
      goongApiKey: "secret-goong-key",
      geoapifyApiKey: "backup-geoapify",
      maxCredits: 5,
      goongRateLimiter: limiter,
      fetchImpl: mockFetch,
    }),
    geocodeAddress3Tier({
      rawAddress: "Số 18 Ngõ 12 Đào Tấn",
      district: "Ba Đình",
      goongApiKey: "secret-goong-key",
      geoapifyApiKey: "backup-geoapify",
      maxCredits: 5,
      goongRateLimiter: limiter,
      fetchImpl: mockFetch,
    }),
  ]);

  assert.equal(r1.found, true);
  assert.equal(r1.provider, "goong");
  assert.equal(r1.geo.source, "goong");
  assert.equal(r1.geo.precision, "exact");
  assert.equal(r1.apiCalls, 1);
  assert.equal(r2.found, true);
  assert.equal(r2.provider, "goong");
  assert.equal(calledUrls.length, 2);
  // Every URL is strictly Goong Forward Geocoding (never Place Detail or Autocomplete)
  for (const u of calledUrls) {
    assert.match(u, /^https:\/\/rsapi\.goong\.io\/geocode\?/);
    assert.doesNotMatch(u, /Place\/Detail|AutoComplete/i);
  }
  assert.ok(
    callTimestamps[1] - callTimestamps[0] >= 80,
    "Rate limiter should space consecutive Goong requests",
  );
});

test("Tier 1 -> Tier 2 fallback: smoothly switches to Geoapify when Goong hits 429/error OR when GOONG_API_KEY is missing, prioritizing alley before street", async () => {
  const { geocodeAddress3Tier } = load("src/lib/goong-geocoder.ts");
  const { selectPrioritizedQueries } = load("src/lib/geoapify-geocoder.ts");
  const { buildGeocodeQueries } = load("src/lib/vietnamese-address-parser.ts");

  // 1. Verify selectPrioritizedQueries ALWAYS keeps alley before street even under maxQueries=4
  const fullQueries = buildGeocodeQueries("Số 2 Ngách 35 Ngõ 285 Đội Cấn", "Ba Đình").filter(
    (q) => q.precision !== "district",
  );
  fullQueries.push({ query: "Đội Cấn, Ba Đình, Hà Nội", precision: "street" });
  const prioritized = selectPrioritizedQueries(fullQueries, 4);
  assert.deepEqual(
    prioritized.map((q) => q.precision),
    ["exact", "sub_alley", "alley", "street"],
  );

  // 2. Scenario A: GOONG_API_KEY configured, but Goong returns 429 -> seamless Geoapify alley fallback
  const seenProviders = [];
  const resAfter429 = await geocodeAddress3Tier({
    rawAddress: "Số 2 Ngách 35 Ngõ 285 Đội Cấn",
    district: "Ba Đình",
    goongApiKey: "quota-hit-key",
    geoapifyApiKey: "geoapify-key",
    maxCredits: 6,
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes("rsapi.goong.io")) {
        seenProviders.push("goong");
        return { ok: false, status: 429, json: async () => ({ status: "OVER_QUERY_LIMIT" }) };
      }
      seenProviders.push("geoapify");
      const q = new URL(s).searchParams.get("text") || "";
      const isAlley = /^Ngõ 285 Đội Cấn/i.test(q);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          features: isAlley
            ? [
                {
                  geometry: { coordinates: [105.8173, 21.0359] },
                  properties: {
                    result_type: "street",
                    city_district: "Ba Đình",
                    rank: { confidence: 0.82 },
                  },
                },
              ]
            : [],
        }),
      };
    },
  });

  assert.equal(resAfter429.found, true);
  assert.equal(resAfter429.provider, "geoapify");
  assert.equal(resAfter429.geo.precision, "alley");
  assert.equal(resAfter429.goongDisabledForBatch, true);
  assert.equal(resAfter429.usedFallbackFromGoong, true);
  assert.equal(seenProviders[0], "goong");
  assert.ok(seenProviders.includes("geoapify"));

  // 3. Scenario B: GOONG_API_KEY NOT configured -> goes straight to Geoapify (0 Goong calls)
  let goongCallsWhenNoKey = 0;
  const resNoGoongKey = await geocodeAddress3Tier({
    rawAddress: "Số 12 Ngõ 52 Tô Ngọc Vân",
    district: "Tây Hồ",
    goongApiKey: "",
    geoapifyApiKey: "geoapify-key",
    maxCredits: 4,
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes("rsapi.goong.io")) {
        goongCallsWhenNoKey += 1;
        throw new Error("Should not call Goong without key");
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          features: [
            {
              geometry: { coordinates: [105.8245, 21.0642] },
              properties: {
                result_type: "building",
                city_district: "Tây Hồ",
                rank: { confidence: 0.88 },
              },
            },
          ],
        }),
      };
    },
  });

  assert.equal(goongCallsWhenNoKey, 0);
  assert.equal(resNoGoongKey.found, true);
  assert.equal(resNoGoongKey.provider, "geoapify");
  assert.equal(resNoGoongKey.geo.precision, "exact");
});

test("security & UI safety: GOONG_API_KEY is server-only, documented in .env.example, and low-confidence rows default unticked", () => {
  const goongMod = read("src/lib/goong-geocoder.ts");
  const modal = read("src/components/admin/admin-data-tools-modal.tsx");
  const route = read("src/app/api/apartments/geocode/route.ts");
  const envExample = read(".env.example");

  // Never expose NEXT_PUBLIC_GOONG_API_KEY anywhere
  assert.doesNotMatch(goongMod, /NEXT_PUBLIC_GOONG/i);
  assert.doesNotMatch(route, /NEXT_PUBLIC_GOONG/i);
  assert.doesNotMatch(modal, /process\.env\.GOONG_API_KEY/);
  assert.match(envExample, /GOONG_API_KEY=/);

  // Low-confidence / street-level results are unticked by default in Step 3
  assert.match(modal, /!i\.lowConfidence/);
  assert.match(modal, /i\.newGeo\?\.precision !== "street"/);
  // Modal displays all 3 provider labels
  assert.match(modal, /Kế thừa nội bộ/);
  assert.match(modal, /label:\s*"Goong"/);
  assert.match(modal, /label:\s*"Geoapify"/);

  // Route preserves verified source on apply_confirmed and protects manual via dual-read
  assert.match(route, /ALLOWED_APPLY_SOURCES/);
  assert.match(route, /const existingGeo = contactData\.geo \?\? data\.geo;/);
  assert.match(route, /isProtectedManualGeo\(existingGeo\)/);
});
