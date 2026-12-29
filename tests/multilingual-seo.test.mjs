import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);
const rootDir = process.cwd();

function loadTsModule(relPath, mocks = {}) {
  const cache = new Map();

  function resolveModule(specifier, fromDir) {
    if (specifier in mocks) return { mocked: true, exports: mocks[specifier] };
    if (specifier.startsWith("@/")) {
      const base = path.join(rootDir, "src", specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", ".js", ".cjs"]) {
        if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) {
          return { file: base + ext };
        }
      }
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const base = path.resolve(fromDir, specifier);
      for (const ext of ["", ".ts", ".tsx", ".js", ".cjs"]) {
        if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) {
          return { file: base + ext };
        }
      }
    }
    return { external: specifier };
  }

  function execFile(absPath) {
    if (cache.has(absPath)) return cache.get(absPath).exports;
    const mod = { exports: {} };
    cache.set(absPath, mod);
    const source = fs.readFileSync(absPath, "utf8");
    const { outputText } = ts.transpileModule(source, {
      fileName: absPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        jsx: ts.JsxEmit.ReactJSX,
        strict: false,
      },
    });
    const dir = path.dirname(absPath);
    const localRequire = (spec) => {
      const resolved = resolveModule(spec, dir);
      if (resolved.mocked) return resolved.exports;
      if (resolved.file) return execFile(resolved.file);
      return require(resolved.external);
    };
    const fn = new Function("require", "module", "exports", outputText);
    fn(localRequire, mod, mod.exports);
    return mod.exports;
  }

  return execFile(path.join(rootDir, relPath));
}

function makeValidEnAi(overrides = {}) {
  return {
    seoTitle: "Spacious West Lake Studio with Balcony in Tay Ho",
    seoDescription:
      "Bright 40m2 serviced studio in Tay Ho, Hanoi with balcony, elevator, and 0% tenant fee.",
    description: [
      "## Overview",
      "Spacious and sun-filled 40m2 studio apartment located on a quiet street in Tay Ho, Hanoi, ideal for expats and remote professionals.",
      "## Amenities",
      "- Full modern furniture, private washing machine, high-speed fiber internet, and weekly housekeeping included.",
    ].join("\n"),
    highlights: ["Lake breeze", "Private balcony", "Quiet lane"],
    ...overrides,
  };
}

function createMockStorageBucket() {
  const files = new Map();
  const bucket = {
    file(filePath) {
      return {
        async download() {
          if (!files.has(filePath)) {
            const err = new Error(`No such object: ${filePath}`);
            err.code = 404;
            throw err;
          }
          return [files.get(filePath)];
        },
        async save(data) {
          files.set(
            filePath,
            Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8"),
          );
        },
        async delete() {
          files.delete(filePath);
        },
      };
    },
  };
  return { bucket, files };
}

test("1. i18n-routes: classifyRouteLocale, localizeHref, and bidirectional mapPathToLocale", () => {
  const { ADMIN_PATH } = loadTsModule("src/lib/constants.ts");
  const { classifyRouteLocale, localizeHref, mapPathToLocale } = loadTsModule(
    "src/lib/i18n-routes.ts",
  );

  // Route classification
  assert.equal(classifyRouteLocale("/en"), "en");
  assert.equal(classifyRouteLocale("/en/search"), "en");
  assert.equal(classifyRouteLocale("/en/tay-ho"), "en");
  assert.equal(classifyRouteLocale("/en/apartments/studio-hr-000042"), "en");
  assert.equal(classifyRouteLocale("/en/tools/rent-cost-calculator"), "en");

  assert.equal(classifyRouteLocale("/"), "vi_seo");
  assert.equal(classifyRouteLocale("/tim-kiem"), "vi_seo");
  assert.equal(classifyRouteLocale("/tim-kiem/ba-dinh"), "vi_seo");
  assert.equal(classifyRouteLocale("/tay-ho"), "vi_seo");
  assert.equal(classifyRouteLocale("/can-ho/studio-hr-000042"), "vi_seo");
  assert.equal(classifyRouteLocale("/apartments/raw-id-123"), "vi_seo");
  assert.equal(classifyRouteLocale("/can-ho-ngan-han"), "vi_seo");
  assert.equal(classifyRouteLocale("/about"), "vi_seo");
  assert.equal(classifyRouteLocale("/faq"), "vi_seo");
  assert.equal(classifyRouteLocale("/cam-nang"), "vi_seo");
  assert.equal(classifyRouteLocale("/cong-cu/tinh-chi-phi-thue-nha"), "vi_seo");
  assert.equal(classifyRouteLocale("/chinh-sach-bao-mat"), "vi_seo");
  assert.equal(classifyRouteLocale("/dieu-khoan-dich-vu"), "vi_seo");

  for (const unloc of [
    "/ban-do",
    "/favorites",
    "/gio-xem-nha",
    "/so-sanh",
    "/de-xuat/DX-0123",
    "/profile",
    "/profile/edit",
    "/login",
    "/signup",
    "/huong-dan-cong-viec",
    "/admin/apartments",
    "/api/apartments",
    `/${ADMIN_PATH}/drafts`,
  ]) {
    assert.equal(
      classifyRouteLocale(unloc),
      "unlocalized",
      `${unloc} must be classified as unlocalized`,
    );
  }

  // localizeHref (VI -> EN, unlocalized unchanged, external/hash unchanged)
  assert.equal(localizeHref("/", "en"), "/en");
  assert.equal(
    localizeHref("/tim-kiem?district=tay-ho&available=now", "en"),
    "/en/search?district=tay-ho&available=now",
  );
  assert.equal(localizeHref("/tay-ho", "en"), "/en/tay-ho");
  assert.equal(localizeHref("/tim-kiem/ba-dinh", "en"), "/en/ba-dinh");
  assert.equal(
    localizeHref("/can-ho/studio-tay-ho-hr-000042#photos", "en"),
    "/en/apartments/studio-tay-ho-hr-000042#photos",
  );
  assert.equal(
    localizeHref("/apartments/unnumbered-id", "en"),
    "/en/apartments/unnumbered-id",
  );
  assert.equal(localizeHref("/about", "en"), "/en/about");
  assert.equal(localizeHref("/faq", "en"), "/en/faq");
  assert.equal(localizeHref("/cam-nang", "en"), "/en/guide");
  assert.equal(
    localizeHref("/cong-cu/tinh-chi-phi-thue-nha", "en"),
    "/en/tools/rent-cost-calculator",
  );
  assert.equal(localizeHref("/chinh-sach-bao-mat", "en"), "/en/privacy");
  assert.equal(localizeHref("/dieu-khoan-dich-vu", "en"), "/en/terms");

  // Unlocalized & external/special remain unchanged
  assert.equal(localizeHref("/ban-do?district=tay-ho", "en"), "/ban-do?district=tay-ho");
  assert.equal(localizeHref("/favorites", "en"), "/favorites");
  assert.equal(localizeHref("/de-xuat/DX-123", "en"), "/de-xuat/DX-123");
  assert.equal(localizeHref("https://zalo.me/0812442111", "en"), "https://zalo.me/0812442111");
  assert.equal(localizeHref("tel:+84812442111", "en"), "tel:+84812442111");
  assert.equal(localizeHref("mailto:hi@hanoiresidences.site", "en"), "mailto:hi@hanoiresidences.site");
  assert.equal(localizeHref("#top", "en"), "#top");
  assert.equal(localizeHref("/tim-kiem?district=tay-ho", "vi"), "/tim-kiem?district=tay-ho");

  // Bidirectional mapPathToLocale + search query param sanitization
  assert.equal(mapPathToLocale("/", "en"), "/en");
  assert.equal(mapPathToLocale("/en", "vi"), "/");
  assert.equal(mapPathToLocale("/tay-ho", "en"), "/en/tay-ho");
  assert.equal(mapPathToLocale("/en/tay-ho", "vi"), "/tay-ho");
  assert.equal(
    mapPathToLocale("/can-ho/studio-hr-000042", "en"),
    "/en/apartments/studio-hr-000042",
  );
  assert.equal(
    mapPathToLocale("/en/apartments/studio-hr-000042", "vi"),
    "/can-ho/studio-hr-000042",
  );
  assert.equal(
    mapPathToLocale("/en/apartments/legacy-unnumbered-id", "vi"),
    "/apartments/legacy-unnumbered-id",
  );
  assert.equal(
    mapPathToLocale("/cam-nang", "en"),
    "/en/guide",
  );
  assert.equal(
    mapPathToLocale("/en/tools/rent-cost-calculator", "vi"),
    "/cong-cu/tinh-chi-phi-thue-nha",
  );

  // Preserves valid public search filter params, strips invalid/tracking params & page=1
  const viToEnSearch = mapPathToLocale(
    "/tim-kiem",
    "en",
    "district=tay-ho&price=5-10&roomType=studio&available=now&tags=pet_friendly&sort=price-asc&view=split&page=2&utm_source=fb&fbclid=xyz&evil=1",
  );
  assert.equal(
    viToEnSearch,
    "/en/search?district=tay-ho&price=5-10&roomType=studio&available=now&tags=pet_friendly&sort=price-asc&view=split&page=2",
  );
  const enToViSearchPage1 = mapPathToLocale(
    "/en/search",
    "vi",
    new URLSearchParams("query=balcony&page=1&gclid=123"),
  );
  assert.equal(enToViSearchPage1, "/tim-kiem?query=balcony");

  // Unlocalized route stays on same path regardless of target locale
  assert.equal(mapPathToLocale("/ban-do", "en"), "/ban-do");
  assert.equal(mapPathToLocale("/favorites", "en"), "/favorites");

  // Open-redirect / unsafe-scheme neutralization
  for (const unsafeInput of [
    "//evil.com",
    "//evil.com/path?foo=bar",
    "///evil.com",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
  ]) {
    const mappedEn = mapPathToLocale(unsafeInput, "en");
    const mappedVi = mapPathToLocale(unsafeInput, "vi");
    assert.notEqual(mappedEn, "//evil.com");
    assert.notEqual(mappedEn, "/javascript:alert(1)");
    assert.equal(mappedEn.startsWith("//"), false, `EN must not return protocol-relative path for ${unsafeInput}: ${mappedEn}`);
    assert.equal(mappedVi.startsWith("//"), false, `VI must not return protocol-relative path for ${unsafeInput}: ${mappedVi}`);
    assert.equal(/javascript:|data:|https?:/i.test(mappedEn), false, `EN must neutralize scheme for ${unsafeInput}: ${mappedEn}`);
    assert.equal(/javascript:|data:|https?:/i.test(mappedVi), false, `VI must neutralize scheme for ${unsafeInput}: ${mappedVi}`);
  }
});

test("2. seo-en-quality: isEnApartmentIndexable, isEnDistrictIndexable, and hasDeepSearchFilterParams", () => {
  const {
    isEnApartmentIndexable,
    isEnDistrictIndexable,
    hasDeepSearchFilterParams,
  } = loadTsModule("src/lib/seo-en-quality.ts");

  const validEn = makeValidEnAi();

  // Valid published & rented apartments pass
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "available",
      district: "Tây Hồ",
      aiContent: { en: validEn },
    }),
    true,
  );
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "rented",
      district: "Tây Hồ",
      aiContent: { en: validEn },
    }),
    true,
    "Rented apartment meeting EN quality thresholds remains EN-indexable",
  );

  // Rejects empty/unpublished/hidden/short/stub/address-inflated EN
  assert.equal(isEnApartmentIndexable(null), false);
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "pending",
      status: "available",
      aiContent: { en: validEn },
    }),
    false,
  );
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "hidden",
      aiContent: { en: validEn },
    }),
    false,
  );
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "available",
      aiContent: { en: { ...validEn, seoTitle: "Too short" } },
    }),
    false,
  );
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "available",
      aiContent: { en: { ...validEn, seoTitle: "123456789012345678" } },
    }),
    false,
    "Title without ASCII alphabetic words must be rejected",
  );
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "available",
      aiContent: { en: { ...validEn, description: "Nice studio in Tay Ho for rent." } },
    }),
    false,
  );
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "available",
      aiContent: {
        en: {
          ...validEn,
          // >= 120 chars but fewer than 20 words
          description:
            "Supercalifragilisticexpialidocious apartment accommodation availability neighborhood conveniences furnishings",
        },
      },
    }),
    false,
    "Description with < 20 words must be rejected even if char length >= 120",
  );
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "available",
      aiContent: { en: { ...validEn, seoDescription: "Short meta desc" } },
    }),
    false,
  );
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "available",
      district: "Hoàng Mai",
      address: "Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị",
      aiContent: {
        en: {
          seoTitle: "Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị",
          seoDescription:
            "Call 0912345678 commission 50%/12th at Số 4 Ngách 29/4 Ngõ 213",
          description: validEn.description,
        },
      },
    }),
    false,
    "Address/PII-inflated EN metadata dropping below threshold after sanitization must be rejected",
  );
  assert.equal(
    isEnApartmentIndexable({
      submissionStatus: "published",
      status: "available",
      district: "Tây Hồ",
      address: "123 Xuân Diệu, Tây Hồ",
      aiContent: {
        en: {
          ...validEn,
          seoTitle: "123 Xuan Dieu, Tay Ho",
        },
      },
    }),
    false,
    "Address-only EN seoTitle must be rejected even when >= 15 chars",
  );

  // District indexing threshold: total >= 5 && enReady >= 3
  assert.equal(isEnDistrictIndexable({ totalCount: 4, enIndexableCount: 4 }), false);
  assert.equal(isEnDistrictIndexable({ totalCount: 5, enIndexableCount: 2 }), false);
  assert.equal(isEnDistrictIndexable({ totalCount: 5, enIndexableCount: 3 }), true);
  assert.equal(isEnDistrictIndexable({ totalCount: 25, enIndexableCount: 3 }), true);

  // Deep search filter params detection
  assert.equal(hasDeepSearchFilterParams(null), false);
  assert.equal(hasDeepSearchFilterParams({}), false);
  assert.equal(hasDeepSearchFilterParams({ page: "1" }), false);
  assert.equal(hasDeepSearchFilterParams(new URLSearchParams("page=1")), false);
  assert.equal(hasDeepSearchFilterParams({ page: "2" }), true);
  assert.equal(hasDeepSearchFilterParams({ district: "tay-ho" }), true);
  assert.equal(hasDeepSearchFilterParams({ query: "balcony" }), true);
  assert.equal(hasDeepSearchFilterParams({ available: "now" }), true);
  assert.equal(hasDeepSearchFilterParams({ sort: "price-asc" }), true);
  assert.equal(hasDeepSearchFilterParams(new URLSearchParams("view=split")), true);
});

test("3. apartment-snapshot: hasIndexableEn computed on buildPublicIndexItemFromRaw & preserved across VI-only patches", async () => {
  const storage = createMockStorageBucket();
  const snapMod = loadTsModule("src/lib/apartment-snapshot.ts", {
    "next/server": {
      after: (fn) => {
        void Promise.resolve().then(fn);
      },
    },
    "@/firebase/admin-init": {
      adminDb: {},
      adminStorage: { bucket: () => storage.bucket },
      adminStorageBucketName: "test-bucket",
    },
    "./apartment-pii-server": {
      fetchApartmentPrivateMapsServer: async () => ({
        contactMap: new Map(),
        staffMap: new Map(),
      }),
      fetchApartmentPrivateMapsByIdsServer: async () => ({
        contactMap: new Map(),
        staffMap: new Map(),
      }),
    },
  });
  snapMod.clearBaseSnapshotForTests();

  const enRichItem = snapMod.buildPublicIndexItemFromRaw("apt-en-rich", {
    title: "Studio Xuân Diệu",
    district: "Tây Hồ",
    roomType: "studio",
    area: 40,
    price: 10,
    status: "available",
    submissionStatus: "published",
    aiContent: {
      seoTitle: "Cho thuê Studio Xuân Diệu Tây Hồ",
      seoDescription: "Studio thoáng sáng gần hồ Tây.",
      description: "Căn hộ đầy đủ nội thất hiện đại, ban công rộng.",
      en: makeValidEnAi(),
    },
  });
  assert.equal(enRichItem.hasIndexableEn, true);

  const enThinItem = snapMod.buildPublicIndexItemFromRaw("apt-en-thin", {
    title: "Studio Cầu Giấy",
    district: "Cầu Giấy",
    roomType: "studio",
    area: 30,
    price: 7,
    status: "available",
    submissionStatus: "published",
    aiContent: {
      seoTitle: "Studio Cầu Giấy",
      en: { seoTitle: "Studio", description: "Short", seoDescription: "Tiny" },
    },
  });
  assert.equal(enThinItem.hasSeoEn, true);
  assert.equal(enThinItem.hasIndexableEn, false);

  await snapMod.loadPublicApartmentsIndex({
    forceRebuild: true,
    storage: storage.bucket,
    firestoreLoader: async () => ({
      docsRead: 2,
      privateDocsRead: 0,
      items: [enRichItem, enThinItem],
    }),
  });

  // VI-only aiContent patch must NOT wipe hasIndexableEn on apt-en-rich
  snapMod.patchCachedApartments(
    [
      {
        id: "apt-en-rich",
        aptPatch: {
          aiContent: {
            seoTitle: "Cho thuê Studio Xuân Diệu mới cập nhật",
            seoDescription: "Mô tả VI mới.",
            description: "Mô tả chi tiết VI mới.",
          },
        },
      },
    ],
    { storage: storage.bucket, debounceMs: 60_000 },
  );

  let loaded = await snapMod.loadPublicApartmentsIndex({ storage: storage.bucket });
  assert.equal(
    loaded.items.find((i) => i.id === "apt-en-rich")?.hasIndexableEn,
    true,
    "VI-only aiContent patch must preserve existing hasIndexableEn=true",
  );

  // Explicit thin EN patch recomputes hasIndexableEn -> false
  snapMod.patchCachedApartments(
    [
      {
        id: "apt-en-rich",
        aptPatch: {
          aiContent: {
            en: { seoTitle: "Short", description: "Too short", seoDescription: "Tiny" },
          },
        },
      },
    ],
    { storage: storage.bucket, debounceMs: 60_000 },
  );
  loaded = await snapMod.loadPublicApartmentsIndex({ storage: storage.bucket });
  assert.equal(
    loaded.items.find((i) => i.id === "apt-en-rich")?.hasIndexableEn,
    false,
  );

  // Explicit rich EN patch promotes apt-en-thin -> hasIndexableEn=true
  snapMod.patchCachedApartments(
    [
      {
        id: "apt-en-thin",
        aptPatch: {
          aiContent: { en: makeValidEnAi() },
        },
      },
    ],
    { storage: storage.bucket, debounceMs: 60_000 },
  );
  loaded = await snapMod.loadPublicApartmentsIndex({ storage: storage.bucket });
  assert.equal(
    loaded.items.find((i) => i.id === "apt-en-thin")?.hasIndexableEn,
    true,
  );

  // aiContent: null clears hasIndexableEn -> false
  snapMod.patchCachedApartments(
    [{ id: "apt-en-thin", aptPatch: { aiContent: null } }],
    { storage: storage.bucket, debounceMs: 60_000 },
  );
  loaded = await snapMod.loadPublicApartmentsIndex({ storage: storage.bucket });
  assert.equal(
    loaded.items.find((i) => i.id === "apt-en-thin")?.hasIndexableEn,
    false,
  );

  snapMod.clearBaseSnapshotForTests();
});

test("4. apartment-page-metadata & districts: noindex when thin & symmetric hreflang only when EN-indexable", () => {
  const { buildApartmentPageMetadata } = loadTsModule(
    "src/lib/apartment-page-metadata.ts",
  );
  const { getDistrictBySlug, getDistrictMetadata } = loadTsModule(
    "src/lib/districts.ts",
  );

  const baseApt = {
    id: "apt-meta-1",
    publicNumber: 88,
    title: "Studio Xuân Diệu",
    district: "Tây Hồ",
    roomType: "studio",
    category: "serviced_apartment",
    area: 40,
    price: 10,
    status: "available",
    submissionStatus: "published",
    tags: [],
    imageUrls: ["https://firebasestorage.googleapis.com/v0/b/demo/o/1.jpg"],
    details: "Full nội thất",
  };

  // Thin EN apartment
  const thinApt = {
    ...baseApt,
    aiContent: {
      seoTitle: "Studio Xuân Diệu Tây Hồ",
      seoDescription: "Studio đẹp gần hồ Tây",
      description: "Mô tả tiếng Việt đầy đủ.",
      en: { seoTitle: "Studio", description: "Short", seoDescription: "Tiny" },
    },
  };
  const thinEnMeta = buildApartmentPageMetadata(
    thinApt,
    "/en/apartments/studio-xuan-dieu-hr-88",
    { locale: "en" },
  );
  assert.deepEqual(thinEnMeta.robots, { index: false, follow: true });
  assert.equal(thinEnMeta.alternates.languages.en, undefined);
  assert.equal(
    thinEnMeta.alternates.languages["vi-VN"],
    "/can-ho/studio-xuan-dieu-hr-88",
  );
  assert.equal(
    thinEnMeta.alternates.languages["x-default"],
    "/can-ho/studio-xuan-dieu-hr-88",
  );

  const thinViMeta = buildApartmentPageMetadata(
    thinApt,
    "/can-ho/studio-xuan-dieu-hr-88",
    { locale: "vi" },
  );
  assert.equal(
    thinViMeta.alternates.languages.en,
    undefined,
    "VI page must omit hreflang='en' when EN counterpart is thin/noindex",
  );

  // Rich EN apartment -> symmetric hreflang & indexable
  const richApt = {
    ...baseApt,
    aiContent: {
      seoTitle: "Studio Xuân Diệu Tây Hồ",
      seoDescription: "Studio đẹp gần hồ Tây",
      description: "Mô tả tiếng Việt đầy đủ.",
      en: makeValidEnAi(),
    },
  };
  const richEnMeta = buildApartmentPageMetadata(
    richApt,
    "/en/apartments/studio-xuan-dieu-hr-88",
    { locale: "en" },
  );
  assert.equal(richEnMeta.robots, undefined);
  assert.deepEqual(richEnMeta.alternates.languages, {
    "vi-VN": "/can-ho/studio-xuan-dieu-hr-88",
    en: "/en/apartments/studio-xuan-dieu-hr-88",
    "x-default": "/can-ho/studio-xuan-dieu-hr-88",
  });

  const richViMeta = buildApartmentPageMetadata(
    richApt,
    "/can-ho/studio-xuan-dieu-hr-88",
    { locale: "vi" },
  );
  assert.deepEqual(richViMeta.alternates.languages, {
    "vi-VN": "/can-ho/studio-xuan-dieu-hr-88",
    en: "/en/apartments/studio-xuan-dieu-hr-88",
    "x-default": "/can-ho/studio-xuan-dieu-hr-88",
  });

  // District metadata: symmetric hreflang only when includeEnAlternate=true
  const tayHo = getDistrictBySlug("tay-ho");
  const enDistThin = getDistrictMetadata(tayHo, "/en/tay-ho", {
    locale: "en",
    includeEnAlternate: false,
  });
  assert.deepEqual(enDistThin.robots, { index: false, follow: true });
  assert.equal(enDistThin.alternates.languages.en, undefined);

  const viDistThin = getDistrictMetadata(tayHo, "/tay-ho", {
    locale: "vi",
    includeEnAlternate: false,
  });
  assert.equal(viDistThin.alternates.languages.en, undefined);

  const enDistReady = getDistrictMetadata(tayHo, "/en/tay-ho", {
    locale: "en",
    includeEnAlternate: true,
  });
  assert.equal(enDistReady.robots, undefined);
  assert.deepEqual(enDistReady.alternates.languages, {
    "vi-VN": "/tay-ho",
    en: "/en/tay-ho",
    "x-default": "/tay-ho",
  });

  const viDistReady = getDistrictMetadata(tayHo, "/tay-ho", {
    locale: "vi",
    includeEnAlternate: true,
  });
  assert.deepEqual(viDistReady.alternates.languages, {
    "vi-VN": "/tay-ho",
    en: "/en/tay-ho",
    "x-default": "/tay-ho",
  });
});

test("5. sitemap.ts emits EN static/qualifying districts/qualifying apartments with 0 DB reads & absolute hreflang URLs", async () => {
  const sitemapSrc = fs.readFileSync(
    path.join(rootDir, "src/app/sitemap.ts"),
    "utf8",
  );
  assert.equal(sitemapSrc.includes("adminDb"), false);
  assert.equal(sitemapSrc.includes("getDocs"), false);

  // Tay Ho: 5 published, 3 hasIndexableEn -> qualifies
  // Ba Dinh: 5 published, 2 hasIndexableEn -> excluded from EN
  const items = [];
  for (let i = 1; i <= 5; i += 1) {
    items.push({
      id: `th-${i}`,
      publicNumber: i,
      title: `Studio Tay Ho ${i}`,
      district: "Tây Hồ",
      slug: `/can-ho/studio-tay-ho-${i}-hr-${i}`,
      submissionStatus: "published",
      status: "available",
      hasIndexableEn: i <= 3,
      createdAtSec: 1_700_000_000,
      updatedAtSec: 1_710_000_000,
    });
  }
  for (let i = 1; i <= 5; i += 1) {
    items.push({
      id: `bd-${i}`,
      publicNumber: 100 + i,
      title: `Studio Ba Dinh ${i}`,
      district: "Ba Đình",
      slug: `/can-ho/studio-ba-dinh-${i}-hr-${100 + i}`,
      submissionStatus: "published",
      status: "available",
      hasIndexableEn: i <= 2,
      createdAtSec: 1_700_000_000,
      updatedAtSec: 1_710_000_000,
    });
  }

  let loaderCalls = 0;
  const sitemapMod = loadTsModule("src/app/sitemap.ts", {
    "@/lib/apartment-snapshot": {
      loadPublicApartmentsIndex: async () => {
        loaderCalls += 1;
        return {
          schemaVersion: 1,
          generatedAt: 1_725_000_000_000,
          count: items.length,
          items,
        };
      },
    },
  });

  const entries = await sitemapMod.default();
  assert.equal(loaderCalls, 1);

  const byUrl = new Map(entries.map((e) => [e.url, e]));

  // EN static pages present with absolute URL alternates
  for (const [viSuffix, enSuffix] of [
    ["", "/en"],
    ["/tim-kiem", "/en/search"],
    ["/about", "/en/about"],
    ["/faq", "/en/faq"],
    ["/cam-nang", "/en/guide"],
    ["/cong-cu/tinh-chi-phi-thue-nha", "/en/tools/rent-cost-calculator"],
    ["/chinh-sach-bao-mat", "/en/privacy"],
    ["/dieu-khoan-dich-vu", "/en/terms"],
  ]) {
    const viUrl = `https://hanoiresidences.site${viSuffix}`;
    const enUrl = `https://hanoiresidences.site${enSuffix}`;
    const viEntry = byUrl.get(viUrl);
    const enEntry = byUrl.get(enUrl);
    assert.ok(viEntry, `Missing VI static entry ${viUrl}`);
    assert.ok(enEntry, `Missing EN static entry ${enUrl}`);
    assert.equal(enEntry.alternates.languages["vi-VN"], viUrl);
    assert.equal(enEntry.alternates.languages.en, enUrl);
    assert.equal(enEntry.alternates.languages["x-default"], viUrl);
    assert.ok(enEntry.alternates.languages.en.startsWith("https://"));
  }

  // Qualifying district Tay Ho included; non-qualifying Ba Dinh omitted from EN
  const enTayHo = byUrl.get("https://hanoiresidences.site/en/tay-ho");
  const viTayHo = byUrl.get("https://hanoiresidences.site/tay-ho");
  assert.ok(enTayHo, "/en/tay-ho must be in sitemap");
  assert.equal(
    viTayHo.alternates.languages.en,
    "https://hanoiresidences.site/en/tay-ho",
  );
  assert.equal(
    enTayHo.alternates.languages["vi-VN"],
    "https://hanoiresidences.site/tay-ho",
  );

  const enBaDinh = byUrl.get("https://hanoiresidences.site/en/ba-dinh");
  const viBaDinh = byUrl.get("https://hanoiresidences.site/ba-dinh");
  assert.equal(enBaDinh, undefined, "/en/ba-dinh (only 2 EN-ready) must be omitted");
  assert.ok(viBaDinh);
  assert.equal(viBaDinh.alternates.languages.en, undefined);

  // Qualifying EN apartments emitted; thin EN apartments omitted
  const enAptRich = byUrl.get(
    "https://hanoiresidences.site/en/apartments/studio-tay-ho-1-hr-1",
  );
  const viAptRich = byUrl.get(
    "https://hanoiresidences.site/can-ho/studio-tay-ho-1-hr-1",
  );
  assert.ok(enAptRich);
  assert.equal(
    viAptRich.alternates.languages.en,
    "https://hanoiresidences.site/en/apartments/studio-tay-ho-1-hr-1",
  );
  assert.equal(
    enAptRich.alternates.languages["vi-VN"],
    "https://hanoiresidences.site/can-ho/studio-tay-ho-1-hr-1",
  );

  const enAptThin = byUrl.get(
    "https://hanoiresidences.site/en/apartments/studio-tay-ho-4-hr-4",
  );
  const viAptThin = byUrl.get(
    "https://hanoiresidences.site/can-ho/studio-tay-ho-4-hr-4",
  );
  assert.equal(enAptThin, undefined, "Thin EN apartment must be omitted from sitemap");
  assert.ok(viAptThin);
  assert.equal(viAptThin.alternates.languages.en, undefined);
});

test("6. robots.ts & next.config.js: /en/search?* disallowed, /en & /en/:path* CDN cached, and no middleware.ts", async () => {
  const robotsMod = loadTsModule("src/app/robots.ts");
  const robots = robotsMod.default();
  for (const rule of robots.rules) {
    assert.ok(
      rule.disallow.includes("/tim-kiem?*"),
      "Every robots rule must disallow /tim-kiem?*",
    );
    assert.ok(
      rule.disallow.includes("/en/search?*"),
      "Every robots rule must disallow /en/search?*",
    );
  }

  assert.equal(fs.existsSync(path.join(rootDir, "src/middleware.ts")), false);
  assert.equal(fs.existsSync(path.join(rootDir, "middleware.ts")), false);

  const configPath = path.join(rootDir, "next.config.js");
  delete require.cache[require.resolve(configPath)];
  const nextConfig = require(configPath);
  const headers = await nextConfig.headers();
  for (const route of ["/en", "/en/:path*"]) {
    const rule = headers.find((r) => r.source === route);
    assert.ok(rule, `next.config.js headers must include ${route}`);
    const cc = rule.headers.find((h) => h.key.toLowerCase() === "cache-control");
    assert.equal(cc?.value, "public, s-maxage=600, stale-while-revalidate=86400");
  }
});

test("7. Route-group layouts, RootShell, & LocaleCurrencyProvider: static <html lang>, zero dynamic opt-outs, and route locale lock", () => {
  const viLayoutSrc = fs.readFileSync(
    path.join(rootDir, "src/app/(vi)/layout.tsx"),
    "utf8",
  );
  const enLayoutSrc = fs.readFileSync(
    path.join(rootDir, "src/app/(en)/layout.tsx"),
    "utf8",
  );
  const rootShellSrc = fs.readFileSync(
    path.join(rootDir, "src/components/root-shell.tsx"),
    "utf8",
  );
  const localeCtxSrc = fs.readFileSync(
    path.join(rootDir, "src/context/locale-currency-context.tsx"),
    "utf8",
  );

  for (const [name, src] of [
    ["src/app/(vi)/layout.tsx", viLayoutSrc],
    ["src/app/(en)/layout.tsx", enLayoutSrc],
    ["src/components/root-shell.tsx", rootShellSrc],
    ["src/context/locale-currency-context.tsx", localeCtxSrc],
  ]) {
    assert.equal(/\b(cookies|headers|draftMode)\s*\(/.test(src), false, `${name} must not opt out of CDN`);
    assert.equal(src.includes("next/headers"), false, `${name} must not import next/headers`);
  }

  assert.ok(viLayoutSrc.includes('<RootShell lang="vi" routeLocale="vi">'));
  assert.ok(enLayoutSrc.includes('<RootShell lang="en" routeLocale="en">'));

  // Render RootShell directly for VI and EN to confirm static <html lang="...">
  const noop = () => null;
  const passthrough = ({ children }) => React.createElement(React.Fragment, null, children);
  const fontStub = { variable: "font-var" };
  const loadRootShell = (pathname) =>
    loadTsModule("src/components/root-shell.tsx", {
      "next/script": { __esModule: true, default: noop },
      "next/navigation": { usePathname: () => pathname },
      "@next/third-parties/google": { GoogleAnalytics: noop, GoogleTagManager: noop },
      "@/components/attribution-tracker": { __esModule: true, default: noop },
      "@/components/client-toaster": { ClientToaster: noop },
      "@/components/compare-bar": { __esModule: true, default: noop },
      "@/components/json-ld": { JsonLd: noop },
      "@/components/mobile-nav": { __esModule: true, default: noop },
      "@/components/multi-contact": { __esModule: true, default: noop },
      "@/components/navigation-progress": { NavigationProgressProvider: passthrough },
      "@/components/pwa-orientation-lock": { PwaOrientationLock: noop },
      "@/components/pwa-zoom-guard": { PwaZoomGuard: noop },
      "@/context/compare-context": { CompareProvider: passthrough },
      "@/firebase/client-provider": { FirebaseClientProvider: passthrough },
      "@/app/layout-fonts": {
        playfairDisplayLatin: fontStub,
        playfairDisplayVi: fontStub,
        plusJakartaSansLatin: fontStub,
        plusJakartaSansVi: fontStub,
      },
      "@/lib/structured-data": { buildOrganizationJsonLd: () => ({}) },
    });

  function LocaleReader() {
    const { useLocaleCurrency } = loadTsModule("src/context/locale-currency-context.tsx", {
      "next/navigation": { usePathname: () => "/en/tay-ho" },
    });
    const { locale } = useLocaleCurrency();
    return React.createElement("span", { "data-locale": locale }, locale);
  }

  const enShellMod = loadRootShell("/en/tay-ho");
  const enHtml = renderToStaticMarkup(
    React.createElement(
      enShellMod.RootShell,
      { lang: "en", routeLocale: "en" },
      React.createElement("div", null, "EN Content"),
    ),
  );
  assert.match(enHtml, /^<html lang="en"/);

  const viShellMod = loadRootShell("/tay-ho");
  const viHtml = renderToStaticMarkup(
    React.createElement(
      viShellMod.RootShell,
      { lang: "vi", routeLocale: "vi" },
      React.createElement("div", null, "VI Content"),
    ),
  );
  assert.match(viHtml, /^<html lang="vi"/);

  // Verify LocaleCurrencyProvider enforces lockedLocale based on pathname
  const enCtxMod = loadTsModule("src/context/locale-currency-context.tsx", {
    "next/navigation": { usePathname: () => "/en/tay-ho" },
  });
  function EnProbe() {
    const { locale } = enCtxMod.useLocaleCurrency();
    return React.createElement("span", { "data-locale": locale });
  }
  const enProbeHtml = renderToStaticMarkup(
    React.createElement(
      enCtxMod.LocaleCurrencyProvider,
      { routeLocale: "en" },
      React.createElement(EnProbe),
    ),
  );
  assert.match(enProbeHtml, /data-locale="en"/);

  const viCtxMod = loadTsModule("src/context/locale-currency-context.tsx", {
    "next/navigation": { usePathname: () => "/tay-ho" },
  });
  function ViProbe() {
    const { locale } = viCtxMod.useLocaleCurrency();
    return React.createElement("span", { "data-locale": locale });
  }
  const viProbeHtml = renderToStaticMarkup(
    React.createElement(
      viCtxMod.LocaleCurrencyProvider,
      { routeLocale: "vi" },
      React.createElement(ViProbe),
    ),
  );
  assert.match(viProbeHtml, /data-locale="vi"/);

  // Verify syncFromStorage only runs on unlocalized routes
  assert.match(
    localeCtxSrc,
    /if\s*\(\s*routeClass\s*===\s*"unlocalized"\s*\)\s*\{\s*sharedStore\.syncFromStorage\(\)/,
  );
  void LocaleReader;
});

test("8. Client search, help, and FAQ components localize internal hrefs for EN routes", () => {
  const read = (rel) => fs.readFileSync(path.join(rootDir, rel), "utf8");

  // Search components pass locale to buildSearchHref / localizeHref instead of hardcoding VI paths
  const draftCtx = read("src/components/search-draft-context.tsx");
  assert.match(draftCtx, /buildSearchHref\([\s\S]*?\blocale\b/);
  assert.equal(
    draftCtx.includes('pathname === "/" ? "/tim-kiem" : pathname'),
    false,
    "search-draft-context must not hardcode '/tim-kiem' without locale/localizeHref",
  );
  assert.ok(
    draftCtx.includes("localizeHref(") || draftCtx.includes('"/en/search"'),
    "search-draft-context must localize search fallback target path",
  );

  const filterTags = read("src/components/search-filter-tags.tsx");
  assert.equal(filterTags.includes('router.push(queryString ?'), false);
  assert.equal(filterTags.includes('router.push("/tim-kiem"'), false);
  assert.ok(
    filterTags.includes("localizeHref(") || filterTags.includes("buildSearchHref("),
    "search-filter-tags must localize search route with localizeHref or buildSearchHref",
  );

  const topBar = read("src/components/search-top-bar.tsx");
  assert.match(topBar, /buildSearchHref\([\s\S]*?\blocale\b/);

  const sidebar = read("src/components/search-sidebar.tsx");
  assert.match(sidebar, /buildSearchHref\([\s\S]*?\blocale\b/);
  assert.ok(
    sidebar.includes("localizeHref(") ||
      sidebar.includes('"/en/search"') ||
      sidebar.includes("isSearchBasePath"),
    "search-sidebar must support localized /en/search basePath",
  );

  const mobileBar = read("src/components/search-mobile-bar.tsx");
  assert.match(mobileBar, /buildSearchHref\([\s\S]*?\blocale\b/);

  const helpClient = read("src/components/help/help-pages-client.tsx");
  assert.match(helpClient, /localizeHref\(/);
  assert.equal(
    /href=\{SITE_PATHS\.(privacy|terms|faq|search|about|home)\}/.test(helpClient),
    false,
    "help-pages-client must wrap localized SITE_PATHS.* hrefs with localizeHref(..., locale)",
  );
  assert.match(helpClient, /localizeHref\(\s*SITE_PATHS\.privacy\s*,\s*locale\s*\)/);
  assert.match(helpClient, /localizeHref\(\s*SITE_PATHS\.faq\s*,\s*locale\s*\)/);
  assert.match(helpClient, /localizeHref\(\s*SITE_PATHS\.terms\s*,\s*locale\s*\)/);
  assert.match(helpClient, /localizeHref\(\s*["']\/tim-kiem["']\s*,\s*locale\s*\)/);
  assert.match(helpClient, /localizeHref\(\s*["']\/cam-nang["']\s*,\s*locale\s*\)/);

  const homeFaq = read("src/components/home-faq-section.tsx");
  assert.equal(
    /href=\{SITE_PATHS\.faq\}/.test(homeFaq),
    false,
    "home-faq-section must localize FAQ link instead of bare SITE_PATHS.faq",
  );
  assert.ok(
    /localizeHref\(\s*SITE_PATHS\.faq\s*,\s*locale\s*\)/.test(homeFaq) ||
      homeFaq.includes('"/en/faq"'),
    "home-faq-section must link to /en/faq when locale === 'en'",
  );
});
