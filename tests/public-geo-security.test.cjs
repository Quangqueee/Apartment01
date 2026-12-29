const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./load-typescript.cjs");

const ENV_KEYS = [
  "PUBLIC_GEO_OFFSET_SECRET",
  "REVALIDATE_SECRET",
  "PARTNER_SYNC_SECRET",
  "TELEGRAM_INTERNAL_SECRET",
  "FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NODE_ENV",
];

function withEnv(overrides, fn) {
  const snapshot = {};
  for (const key of ENV_KEYS) {
    snapshot[key] = process.env[key];
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) {
      process.env[key] = value;
    }
  }
  try {
    return fn();
  } finally {
    for (const key of ENV_KEYS) {
      if (snapshot[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = snapshot[key];
      }
    }
  }
}

function walkSourceFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function makeRichApartmentFixture(overrides = {}) {
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    id: "apt-sec-001",
    publicNumber: 777,
    title: "Studio 42m² tại Số 18 Ngõ 12/4 Đặng Thai Mai",
    sourceCode: "SRC-TAYHO-18",
    category: "serviced_apartment",
    roomType: "studio",
    area: 42,
    district: "Tây Hồ",
    price: 11.5,
    commission: "50%/12th",
    details: "Full đồ, ban công hồ Tây. SĐT chủ nhà: 0912345678. Mã nguồn SRC-TAYHO-18.",
    listingSummary: "Tóm tắt nội bộ SĐT 0987654321",
    address: "Số 18 Ngõ 12/4 Đặng Thai Mai, Quảng An, Tây Hồ",
    landlordPhoneNumber: "0912345678",
    contactPhone: "0987654321",
    adminNotes: "Chủ nhà khó tính, gọi trước 30p",
    searchKeywords: ["dang thai mai", "tay ho", "src-tayho-18"],
    ownerAdminId: "admin-1",
    landlordId: "landlord-1",
    syncMeta: { originType: "local", originSiteId: "main", originApartmentId: "apt-sec-001" },
    actualLandlordPhone: "0901112233",
    ownerPhone: "0904445566",
    status: "available",
    submissionStatus: "published",
    tags: ["lake_view", "pet_friendly"],
    imageUrls: ["https://firebasestorage.googleapis.com/v0/b/demo/o/tayho.jpg"],
    deposit: "1 tháng",
    minimumLease: "12 tháng",
    availabilityCheckedAt: "2026-12-20",
    geo: {
      lat: 21.06412,
      lng: 105.82634,
      precision: "exact",
      source: "geoapify",
      queryUsed: "18 Ngo 12/4 Dang Thai Mai, Tay Ho, Hanoi",
      geocodedAt: "2026-12-20T08:00:00.000Z",
      confidence: 0.96,
      matchedDistrict: "Tây Hồ",
      updatedAt: "2026-12-20T08:00:00.000Z",
    },
    aiContent: {
      seoTitle: "Căn hộ Studio 42m² Đặng Thai Mai, Tây Hồ",
      seoDescription: "Studio thoáng sáng gần hồ Tây, liên hệ 0912345678.",
      description: "## Tổng quan\n- Diện tích 42m²\n- Gần Hồ Tây",
      highlights: ["Ban công thoáng", "Gần Hồ Tây"],
      updatedAt: "2026-12-20T08:00:00.000Z",
    },
    createdAt: { seconds: nowSec - 3600, nanoseconds: 0 },
    updatedAt: { seconds: nowSec - 1800, nanoseconds: 0 },
    ...overrides,
  };
}

test("toServerPublicApproximateGeo enforces uniform [70, 140]m HMAC offset across all precisions, determinism, idempotency, and key sensitivity", () => {
  const { toServerPublicApproximateGeo } = load("src/lib/public-geo-server.ts");
  const { haversineDistanceMeters } = load("src/lib/hanoi-geo.ts");

  const baseLat = 21.06412;
  const baseLng = 105.82634;
  const precisions = ["exact", "sub_alley", "alley", "street"];

  withEnv({ PUBLIC_GEO_OFFSET_SECRET: "test-secret-alpha-32-chars-minimum" }, () => {
    for (let i = 0; i < 40; i += 1) {
      const precision = precisions[i % precisions.length];
      const apt = {
        id: `apt-hmac-${i}-${precision}`,
        district: "Tây Hồ",
        geo: {
          lat: baseLat,
          lng: baseLng,
          precision,
          source: "geoapify",
          queryUsed: `So ${i} Dang Thai Mai`,
          geocodedAt: "2026-12-20T00:00:00Z",
          confidence: 0.92,
          matchedDistrict: "Tây Hồ",
        },
      };

      const out1 = toServerPublicApproximateGeo(apt);
      const out2 = toServerPublicApproximateGeo(apt);

      assert.ok(out1, `Expected valid public geo for ${apt.id}`);
      assert.deepEqual(out1, out2, "Offset must be deterministic for same (secret, id)");
      assert.deepEqual(
        Object.keys(out1).sort(),
        ["lat", "lng", "publicOffsetApplied"],
        "Public geo must contain ONLY lat, lng, publicOffsetApplied",
      );
      assert.equal(out1.publicOffsetApplied, true);

      const dist = haversineDistanceMeters(baseLat, baseLng, out1.lat, out1.lng);
      assert.ok(
        dist >= 70 && dist <= 140,
        `Expected ${precision} offset in [70, 140]m for ${apt.id}, got ${dist}m`,
      );
      assert.ok(
        out1.lat !== baseLat || out1.lng !== baseLng,
        "Public coords must never equal exact raw coords",
      );

      // Idempotency + strict field stripping on already-offset input
      const idempotent = toServerPublicApproximateGeo({
        id: apt.id,
        district: apt.district,
        geo: {
          ...out1,
          precision: "exact",
          queryUsed: "leaked-house-number",
          source: "manual",
        },
      });
      assert.deepEqual(idempotent, out1, "Already-offset geo must not be double-offset and must strip stray keys");
    }
  });

  // Changing secret must produce distinct obfuscated coordinates (non-invertibility without secret)
  const sampleApt = {
    id: "apt-key-sensitivity-99",
    district: "Tây Hồ",
    geo: { lat: baseLat, lng: baseLng, precision: "exact" },
  };
  const outSecretA = withEnv(
    { PUBLIC_GEO_OFFSET_SECRET: "secret-A-aaaaaaaaaaaaaaaaaaaaaaaa" },
    () => toServerPublicApproximateGeo(sampleApt),
  );
  const outSecretB = withEnv(
    { PUBLIC_GEO_OFFSET_SECRET: "secret-B-bbbbbbbbbbbbbbbbbbbbbbbb" },
    () => toServerPublicApproximateGeo(sampleApt),
  );
  assert.ok(outSecretA && outSecretB);
  assert.ok(
    outSecretA.lat !== outSecretB.lat || outSecretA.lng !== outSecretB.lng,
    "Distinct PUBLIC_GEO_OFFSET_SECRET values must produce distinct coordinates",
  );
});

test("toServerPublicApproximateGeo uses safe non-crashing secret fallback chain (domain-separated existing secrets & unset dev fallback)", () => {
  const { toServerPublicApproximateGeo } = load("src/lib/public-geo-server.ts");
  const { haversineDistanceMeters } = load("src/lib/hanoi-geo.ts");

  const apt = {
    id: "apt-fallback-chain-42",
    district: "Ba Đình",
    geo: { lat: 21.0352, lng: 105.8185, precision: "exact" },
  };

  // 1. Falls back to domain-separated derivation from REVALIDATE_SECRET
  const fromRevalidate = withEnv({ REVALIDATE_SECRET: "shared-secret-value-123456" }, () =>
    toServerPublicApproximateGeo(apt),
  );
  // Compare against using the exact same string directly as PUBLIC_GEO_OFFSET_SECRET -> must differ due to domain separation!
  const fromDedicatedSameString = withEnv(
    { PUBLIC_GEO_OFFSET_SECRET: "shared-secret-value-123456" },
    () => toServerPublicApproximateGeo(apt),
  );
  assert.ok(fromRevalidate && fromDedicatedSameString);
  assert.ok(
    fromRevalidate.lat !== fromDedicatedSameString.lat ||
      fromRevalidate.lng !== fromDedicatedSameString.lng,
    "Fallback derivation from REVALIDATE_SECRET must be domain-separated",
  );
  const distReval = haversineDistanceMeters(
    apt.geo.lat,
    apt.geo.lng,
    fromRevalidate.lat,
    fromRevalidate.lng,
  );
  assert.ok(distReval >= 70 && distReval <= 140);

  // 2. Falls back to PARTNER_SYNC_SECRET when REVALIDATE_SECRET is absent
  const fromPartner = withEnv({ PARTNER_SYNC_SECRET: "partner-secret-xyz-7890" }, () =>
    toServerPublicApproximateGeo(apt),
  );
  assert.ok(fromPartner);
  const distPartner = haversineDistanceMeters(
    apt.geo.lat,
    apt.geo.lng,
    fromPartner.lat,
    fromPartner.lng,
  );
  assert.ok(distPartner >= 70 && distPartner <= 140);

  // 3. Never throws even when ALL secrets are unset (including NODE_ENV=production)
  const originalWarn = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(" "));
  try {
    const devFallback1 = withEnv({ NODE_ENV: "production", FIREBASE_PROJECT_ID: "demo-hanoi" }, () =>
      toServerPublicApproximateGeo(apt),
    );
    const devFallback2 = withEnv({ NODE_ENV: "production", FIREBASE_PROJECT_ID: "demo-hanoi" }, () =>
      toServerPublicApproximateGeo(apt),
    );
    assert.ok(devFallback1 && devFallback2);
    assert.deepEqual(devFallback1, devFallback2);
    const distFallback = haversineDistanceMeters(
      apt.geo.lat,
      apt.geo.lng,
      devFallback1.lat,
      devFallback1.lng,
    );
    assert.ok(distFallback >= 70 && distFallback <= 140);
    assert.equal(
      warnings.length,
      1,
      "Production unset-secret warning should fire at most once",
    );
  } finally {
    console.warn = originalWarn;
  }
});

test("toServerPublicApproximateGeo rejects out-of-Hanoi, out-of-district, and centroid fallback coordinates", () => {
  const { toServerPublicApproximateGeo } = load("src/lib/public-geo-server.ts");
  const { DISTRICT_CENTERS, HANOI_DEFAULT_CENTER } = load("src/lib/hanoi-geo.ts");

  withEnv({ PUBLIC_GEO_OFFSET_SECRET: "test-validation-secret-999" }, () => {
    // Missing or invalid coordinates
    assert.equal(toServerPublicApproximateGeo({ id: "a1", district: "Tây Hồ", geo: null }), null);
    assert.equal(
      toServerPublicApproximateGeo({ id: "a2", district: "Tây Hồ", geo: { lat: Number.NaN, lng: 105.8 } }),
      null,
    );
    // Out of Hanoi (Ho Chi Minh City)
    assert.equal(
      toServerPublicApproximateGeo({
        id: "a3",
        district: "Tây Hồ",
        geo: { lat: 10.7769, lng: 106.7009, precision: "exact" },
      }),
      null,
    );
    // Hanoi & District centroid fallbacks
    assert.equal(
      toServerPublicApproximateGeo({
        id: "a4",
        district: "Ba Đình",
        geo: { ...HANOI_DEFAULT_CENTER, precision: "district" },
      }),
      null,
    );
    assert.equal(
      toServerPublicApproximateGeo({
        id: "a5",
        district: "Cầu Giấy",
        geo: { ...DISTRICT_CENTERS["Cầu Giấy"], precision: "exact" },
      }),
      null,
    );
    assert.equal(
      toServerPublicApproximateGeo({
        id: "a6",
        district: "Cầu Giấy",
        geo: { lat: 21.03032, lng: 105.80139, precision: "street" },
      }),
      null,
    );
    // Out-of-district (Long Biên coordinate labeled as Hà Đông)
    assert.equal(
      toServerPublicApproximateGeo({
        id: "a7",
        district: "Hà Đông",
        geo: { lat: 21.045, lng: 105.91, precision: "exact" },
      }),
      null,
    );
  });
});

test("toPublicApartment strips all PII/internal geo fields, toApartmentCardPayload omits geo, and buildApartmentJsonLd emits zero coordinates", () => {
  const { toPublicApartment, toApartmentCardPayload } = load("src/lib/apartment-mapper.ts");
  const { buildApartmentJsonLd } = load("src/lib/structured-data.ts");
  const { haversineDistanceMeters } = load("src/lib/hanoi-geo.ts");

  withEnv({ PUBLIC_GEO_OFFSET_SECRET: "test-mapper-secret-xyz-123456" }, () => {
    const rawApt = makeRichApartmentFixture();
    const pub = toPublicApartment(rawApt);

    const forbiddenAptKeys = [
      "address",
      "landlordPhoneNumber",
      "contactPhone",
      "adminNotes",
      "sourceCode",
      "commission",
      "searchKeywords",
      "ownerAdminId",
      "landlordId",
      "syncMeta",
      "listingSummary",
      "actualLandlordPhone",
      "ownerPhone",
    ];
    for (const key of forbiddenAptKeys) {
      assert.ok(!(key in pub), `toPublicApartment must omit ${key}`);
    }

    assert.ok(pub.geo, "toPublicApartment should include server-offset public geo for valid listing");
    assert.deepEqual(
      Object.keys(pub.geo).sort(),
      ["lat", "lng", "publicOffsetApplied"],
      "toPublicApartment().geo must strip precision, queryUsed, source, geocodedAt, confidence, matchedDistrict, updatedAt",
    );
    assert.equal(pub.geo.publicOffsetApplied, true);
    const dist = haversineDistanceMeters(rawApt.geo.lat, rawApt.geo.lng, pub.geo.lat, pub.geo.lng);
    assert.ok(dist >= 70 && dist <= 140, `Expected offset in [70, 140]m, got ${dist}m`);

    // Card payload must completely omit geo
    const card = toApartmentCardPayload(rawApt);
    assert.equal("geo" in card, false, "toApartmentCardPayload must completely omit geo");

    // JSON-LD must contain zero GeoCoordinates or exact lat/lng
    const ld = buildApartmentJsonLd(pub);
    const serializedLd = JSON.stringify(ld);
    assert.ok(!serializedLd.includes("GeoCoordinates"), "JSON-LD must not emit GeoCoordinates");
    assert.ok(!serializedLd.includes('"geo"'), "JSON-LD must not contain geo field");
    assert.ok(!serializedLd.includes(String(rawApt.geo.lat)), "JSON-LD must not leak raw latitude");
    assert.ok(!serializedLd.includes(String(rawApt.geo.lng)), "JSON-LD must not leak raw longitude");
    assert.ok(!serializedLd.includes("0912345678"), "JSON-LD must not leak phone");
    assert.ok(!serializedLd.includes("SRC-TAYHO-18"), "JSON-LD must not leak sourceCode");
  });
});

test("Client geo helpers never offset or expose raw exact coords and isolate staff Firestore hydration", () => {
  const {
    toPublicApproximateGeo,
    resolvePdpPublicCoords,
    getPublicApproximateCoords,
  } = load("src/lib/hanoi-geo.ts");

  const rawGeo = {
    lat: 21.06412,
    lng: 105.82634,
    precision: "exact",
    queryUsed: "18 Dang Thai Mai",
  };
  const staffHydratedApt = { id: "apt-staff-1", district: "Tây Hồ", geo: rawGeo };

  // Client sanitizer refuses raw un-offset geo
  assert.equal(toPublicApproximateGeo(staffHydratedApt), null);

  // Without server-offset publicGeo, client safely falls back to district center
  const fallbackOnly = resolvePdpPublicCoords(staffHydratedApt);
  assert.equal(fallbackOnly.isDistrictFallback, true);
  assert.ok(fallbackOnly.lat !== rawGeo.lat || fallbackOnly.lng !== rawGeo.lng);

  // When SSR initialApartment.geo was null and staff hydrated raw geo, explicit null still isolates raw geo
  const isolatedNull = resolvePdpPublicCoords(staffHydratedApt, null);
  assert.equal(isolatedNull.isDistrictFallback, true);
  assert.ok(isolatedNull.lat !== rawGeo.lat || isolatedNull.lng !== rawGeo.lng);

  // When SSR initialApartment.geo had server-offset publicGeo, staff hydration keeps exact SSR approximate zone
  const ssrPublicGeo = { lat: 21.06501, lng: 105.82711, publicOffsetApplied: true };
  const preserved = resolvePdpPublicCoords(staffHydratedApt, ssrPublicGeo);
  assert.deepEqual(preserved, {
    lat: 21.06501,
    lng: 105.82711,
    isDistrictFallback: false,
  });

  // getPublicApproximateCoords returns server-offset coords only when publicOffsetApplied === true
  const fromOffset = getPublicApproximateCoords({
    id: "apt-staff-1",
    district: "Tây Hồ",
    geo: ssrPublicGeo,
  });
  assert.deepEqual(fromOffset, { lat: 21.06501, lng: 105.82711 });
});

test("getDistrictPois covers all 12 HANOI_DISTRICTS distinctly with bilingual vi/en metadata", () => {
  const { HANOI_DISTRICTS } = load("src/lib/constants.ts");
  const { DISTRICT_POIS, getDistrictPois, localizePoiCategory } = load("src/lib/hanoi-geo.ts");

  assert.equal(HANOI_DISTRICTS.length, 12);
  const dongDaNames = JSON.stringify(getDistrictPois("Đống Đa").map((p) => p.name));

  for (const district of HANOI_DISTRICTS) {
    assert.ok(Array.isArray(DISTRICT_POIS[district]), `DISTRICT_POIS must explicitly define ${district}`);
    const pois = getDistrictPois(district);
    assert.equal(pois.length, 4, `Expected 4 landmarks for ${district}`);
    for (const poi of pois) {
      assert.ok(poi.name && poi.name.trim().length > 2, `Missing vi name in ${district}`);
      assert.ok(poi.nameEn && poi.nameEn.trim().length > 2, `Missing en name in ${district}`);
      assert.ok(poi.distanceHint && poi.distanceHint.trim().length > 2, `Missing vi hint in ${district}`);
      assert.ok(poi.distanceHintEn && poi.distanceHintEn.trim().length > 2, `Missing en hint in ${district}`);
      assert.ok(localizePoiCategory(poi.category, "en").length > 2);
    }
  }

  for (const outerDistrict of ["Hoàng Mai", "Long Biên", "Bắc Từ Liêm", "Hà Đông"]) {
    const names = JSON.stringify(getDistrictPois(outerDistrict).map((p) => p.name));
    assert.notEqual(
      names,
      dongDaNames,
      `${outerDistrict} must NOT fall back to Đống Đa landmarks`,
    );
  }

  // Prefixed / accent-stripped lookups still resolve to the right district
  assert.deepEqual(getDistrictPois("Quận Hoàng Mai"), getDistrictPois("Hoàng Mai"));
  assert.deepEqual(getDistrictPois("ha dong"), getDistrictPois("Hà Đông"));
});

test("Static bundling, config quota, PDP lazy loading, and scope boundaries hold", () => {
  const repoRoot = path.resolve(__dirname, "..");
  const srcFiles = walkSourceFiles(path.join(repoRoot, "src"));

  // 1. ZERO "use client" files import apartment-mapper or public-geo-server
  const clientOffenders = [];
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, "utf8");
    const isClient = /^\s*["']use client["']\s*;?/m.test(content.slice(0, 300));
    if (!isClient) continue;
    if (
      /from\s+["'][^"']*apartment-mapper(?:\.ts)?["']/.test(content) ||
      /from\s+["'][^"']*public-geo-server(?:\.ts)?["']/.test(content)
    ) {
      clientOffenders.push(path.relative(repoRoot, file));
    }
  }
  assert.deepEqual(
    clientOffenders,
    [],
    `Client files must NEVER import server-only mappers: ${clientOffenders.join(", ")}`,
  );

  // 2. apphosting.yaml stays at <= 6 secrets and does not add PUBLIC_GEO_OFFSET_SECRET
  const apphosting = fs.readFileSync(path.join(repoRoot, "apphosting.yaml"), "utf8");
  const secretEntries = apphosting.match(/^\s*secret:\s*\S+/gm) || [];
  assert.ok(
    secretEntries.length <= 6,
    `apphosting.yaml must stay <= 6 free-tier secrets, found ${secretEntries.length}`,
  );
  assert.ok(
    !apphosting.includes("PUBLIC_GEO_OFFSET_SECRET"),
    "PUBLIC_GEO_OFFSET_SECRET must NOT be added to apphosting.yaml",
  );

  // 3. PUBLIC_MAP_ENABLED remains false so footer & /cam-nang are unchanged
  const { PUBLIC_MAP_ENABLED } = load("src/lib/constants.ts");
  assert.equal(PUBLIC_MAP_ENABLED, false, "PUBLIC_MAP_ENABLED must stay false");

  // 4. PdpLocationMap lazy-loads canvas without bundling maplibre-gl in the shell
  const pdpShell = fs.readFileSync(
    path.join(repoRoot, "src/components/pdp-location-map.tsx"),
    "utf8",
  );
  assert.ok(pdpShell.includes("IntersectionObserver"), "PdpLocationMap must use IntersectionObserver");
  assert.ok(pdpShell.includes("pdp-location-map-canvas"), "PdpLocationMap must dynamically load canvas");
  assert.ok(!/from\s+["']maplibre-gl["']/.test(pdpShell), "PdpLocationMap shell must not statically import maplibre-gl");

  // 5. PdpLocationMapCanvas uses cooperativeGestures + OpenFreeMap and NEVER renders a pinpoint house Marker
  const pdpCanvas = fs.readFileSync(
    path.join(repoRoot, "src/components/pdp-location-map-canvas.tsx"),
    "utf8",
  );
  assert.ok(pdpCanvas.includes("cooperativeGestures: true"), "Canvas must enable cooperativeGestures");
  assert.ok(!/new\s+maplibregl\.Marker\b/.test(pdpCanvas), "Canvas must NEVER render an exact house Marker");

  // 6. Stage 1 Layer B invariant: firestore.rules blocks 'geo' and 'inventorySheetUrl' in noRootPiiFields
  const rulesSrc = fs.readFileSync(path.join(repoRoot, "firestore.rules"), "utf8");
  const noRootPiiMatch = rulesSrc.match(
    /function\s+noRootPiiFields\s*\(data\)\s*\{[\s\S]*?\}/,
  );
  assert.ok(noRootPiiMatch, "firestore.rules must define noRootPiiFields(data)");
  assert.match(
    noRootPiiMatch[0],
    /'geo'/,
    "noRootPiiFields(data) must block root 'geo'",
  );
  assert.match(
    noRootPiiMatch[0],
    /'inventorySheetUrl'/,
    "noRootPiiFields(data) must block root 'inventorySheetUrl'",
  );
  assert.match(
    rulesSrc,
    /function\s+noShortTermRootPiiFields\s*\(data\)\s*\{[\s\S]*?noRootPiiFields\(data\)/,
    "noShortTermRootPiiFields(data) must enforce noRootPiiFields(data)",
  );
});

test("PdpLocationMap SSR shell renders #vi-tri with zero raw coord leaks, zero static OSM imgs, and localized vi/en landmarks", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const iconStub = (props) => React.createElement("svg", props);

  const loadWithLocale = (locale) =>
    load("src/components/pdp-location-map.tsx", {
      "next/dynamic": {
        __esModule: true,
        default: () => () => React.createElement("div", { "data-mock-canvas": "true" }),
      },
      "lucide-react": {
        MapPin: iconStub,
        Navigation: iconStub,
        ShieldCheck: iconStub,
      },
      "@/context/locale-currency-context": {
        useLocaleCurrency: () => ({ locale, currency: "VND" }),
      },
    }).default;

  const apt = {
    id: "apt-ha-dong-ssr",
    district: "Hà Đông",
    geo: { lat: 20.97181, lng: 105.76892, precision: "exact", queryUsed: "So 9 Quang Trung" },
  };
  const ssrPublicGeo = { lat: 20.97271, lng: 105.76951, publicOffsetApplied: true };

  // Vietnamese SSR render with pinned publicGeo
  const PdpMapVi = loadWithLocale("vi");
  const htmlVi = renderToStaticMarkup(
    React.createElement(PdpMapVi, { apartment: apt, publicGeo: ssrPublicGeo }),
  );
  assert.match(htmlVi, /id="vi-tri"/);
  assert.match(htmlVi, /Khu vực Hà Đông/);
  assert.match(htmlVi, /Khu vực ~200m/);
  assert.match(htmlVi, /AEON Mall Hà Đông/);
  assert.ok(!htmlVi.includes("20.97181"), "SSR HTML must never contain raw exact lat");
  assert.ok(!htmlVi.includes("105.76892"), "SSR HTML must never contain raw exact lng");
  assert.ok(!htmlVi.includes("tile.openstreetmap.org"), "Old static OSM img grid must be replaced");
  assert.ok(!htmlVi.includes("data-mock-canvas"), "Canvas must not mount before IntersectionObserver triggers");

  // English SSR render with district fallback (publicGeo = null even when apt.geo has raw coords)
  const PdpMapEn = loadWithLocale("en");
  const htmlEn = renderToStaticMarkup(
    React.createElement(PdpMapEn, { apartment: apt, publicGeo: null }),
  );
  assert.match(htmlEn, /Ha Dong Area/);
  assert.match(htmlEn, /District area/);
  assert.match(htmlEn, /AEON Mall Ha Dong/);
  assert.match(htmlEn, /Showing approximate district area/);
  assert.ok(!htmlEn.includes("20.97181"), "Fallback SSR HTML must never leak raw exact lat");
});

test("toPublicApartment strips legacy root omitted PII fields (rawTitle, seoTitle, seoDescription, highlights, unitCode)", () => {
  const { toPublicApartment } = load("src/lib/apartment-mapper.ts");
  const pub = withEnv({ PUBLIC_GEO_OFFSET_SECRET: "test-legacy-strip-secret" }, () =>
    toPublicApartment({
      id: "apt-legacy-pii",
      title: "Studio Đội Cấn",
      rawTitle: "RAW Số 18 Ngách 22/5 Ngõ 190 Đội Cấn 0912345678",
      seoTitle: "Legacy Số 18 Ngách 22/5",
      seoDescription: "Liên hệ 0912345678",
      highlights: ["Số 18 Ngách 22/5"],
      unitCode: "P.402",
      address: "Số 18 Ngách 22/5 Ngõ 190 Đội Cấn",
      district: "Ba Đình",
      roomType: "studio",
      area: 35,
      price: 9,
      details: "",
      landlordPhoneNumber: "0912345678",
      sourceCode: "SRC-1",
      imageUrls: [],
      createdAt: { seconds: 1, nanoseconds: 0 },
      updatedAt: { seconds: 1, nanoseconds: 0 },
    }),
  );

  const serialized = JSON.stringify(pub);
  for (const forbidden of ["rawTitle", "Số 18", "Ngách 22/5", "0912345678", "P.402", "unitCode"]) {
    assert.ok(!serialized.includes(forbidden), `Legacy PII token leaked: ${forbidden}`);
  }
});

test("normalizeDistrictKey handles hyphenated slugs and compact dot prefixes across POIs, bounds, and fallbacks", () => {
  const {
    getDistrictPois,
    resolvePdpPublicCoords,
    DISTRICT_CENTERS,
    haversineDistanceMeters,
  } = load("src/lib/hanoi-geo.ts");
  const { toServerPublicApproximateGeo } = load("src/lib/public-geo-server.ts");

  assert.deepEqual(getDistrictPois("ha-dong"), getDistrictPois("Hà Đông"));
  assert.deepEqual(getDistrictPois("bac-tu-liem"), getDistrictPois("Bắc Từ Liêm"));
  assert.deepEqual(getDistrictPois("long-bien"), getDistrictPois("Long Biên"));
  assert.deepEqual(getDistrictPois("Q.Hoàng Mai"), getDistrictPois("Hoàng Mai"));
  assert.deepEqual(getDistrictPois("quan-ha-dong"), getDistrictPois("Hà Đông"));

  // Out-of-district Ba Đình coord on a "ha-dong" slug apartment must be rejected
  withEnv({ PUBLIC_GEO_OFFSET_SECRET: "test-slug-bounds-secret" }, () => {
    assert.equal(
      toServerPublicApproximateGeo({
        id: "apt-slug-mismatch",
        district: "ha-dong",
        geo: { lat: 21.03512, lng: 105.81845, precision: "exact" },
      }),
      null,
    );
  });

  // Fallback for "ha-dong" slug must stay near Hà Đông center, not HANOI_DEFAULT_CENTER
  const fb = resolvePdpPublicCoords({ id: "apt-slug-fb", district: "ha-dong", geo: null }, null);
  assert.equal(fb.isDistrictFallback, true);
  assert.ok(
    haversineDistanceMeters(fb.lat, fb.lng, DISTRICT_CENTERS["Hà Đông"].lat, DISTRICT_CENTERS["Hà Đông"].lng) < 1000,
  );
});


