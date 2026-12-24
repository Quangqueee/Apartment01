import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { gunzipSync, gzipSync } from "node:zlib";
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

function createMockStorageBucket(initialFiles = {}) {
  const files = new Map();
  for (const [k, v] of Object.entries(initialFiles)) {
    files.set(k, Buffer.isBuffer(v) ? v : Buffer.from(String(v), "utf8"));
  }
  let makePublicCalled = false;
  const ops = [];

  const bucket = {
    file(filePath) {
      return {
        async download() {
          ops.push({ op: "download", path: filePath });
          if (!files.has(filePath)) {
            const err = new Error(`No such object: ${filePath}`);
            err.code = 404;
            throw err;
          }
          return [files.get(filePath)];
        },
        async save(data) {
          ops.push({ op: "save", path: filePath });
          files.set(
            filePath,
            Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8"),
          );
        },
        async delete() {
          ops.push({ op: "delete", path: filePath });
          files.delete(filePath);
        },
        async makePublic() {
          makePublicCalled = true;
          throw new Error("makePublic MUST NEVER be called");
        },
      };
    },
  };

  return {
    bucket,
    files,
    ops,
    get makePublicCalled() {
      return makePublicCalled;
    },
  };
}

function createSnapshotMod(storageBucket, adminDbMock = {}) {
  return loadTsModule("src/lib/apartment-snapshot.ts", {
    "next/server": {
      after: (fn) => {
        void Promise.resolve().then(fn);
      },
    },
    "@/firebase/admin-init": {
      adminDb: adminDbMock,
      adminStorage: {
        bucket: () => storageBucket,
      },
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
}

function makeRawFirestoreApt(id, overrides = {}) {
  return {
    title: `Căn hộ ${id} ban công thoáng`,
    district: "Ba Đình",
    roomType: "1n1k",
    category: "serviced_apartment",
    area: 45,
    price: 8.5,
    status: "available",
    submissionStatus: "published",
    tags: ["pet_friendly"],
    imageUrls: [
      `https://cdn.example.com/${id}-1.jpg`,
      `https://cdn.example.com/${id}-2.jpg`,
    ],
    details: "Full đồ, ban công rộng, thang máy, máy giặt riêng. SĐT 0909123456. Hoa hồng 50%/12th.",
    deposit: "1 tháng",
    minimumLease: "6 tháng",
    electricityFee: "4.000đ/kWh",
    waterFee: "100.000đ/người",
    internetFee: "100.000đ/phòng",
    serviceFees: "150.000đ/người",
    publicNumber: 1001,
    address: "285/53/19 Đội Cấn",
    sourceCode: "SECRET-SRC-99",
    commission: "100%",
    landlordPhoneNumber: "0912345678",
    contactPhone: "0988777666",
    adminNotes: "Pass cửa 1234#",
    actualLandlordPhone: "0901112223",
    ownerPhone: "0904445556",
    landlordId: "landlord-uid-1",
    ownerAdminId: "admin-uid-1",
    geo: { lat: 21.0355, lng: 105.8189, precision: "exact" },
    googleMapsUrl: "https://maps.google.com/?q=21.0355,105.8189",
    aiContent: {
      seoTitle: "Căn hộ 1N1K Đội Cấn Ba Đình",
      seoDescription: "Mô tả SEO sạch",
      description: "Căn hộ có ban công thoáng mát tại Đội Cấn, Ba Đình.",
      highlights: [
        "Ban công rộng thoáng",
        "Thang máy tốc độ cao",
        "Máy giặt riêng",
      ],
      updatedAt: { seconds: 1700000100, nanoseconds: 0 },
      en: {
        seoTitle: "1BR Apartment Doi Can Ba Dinh",
        description: "Bright 1BR apartment in Doi Can.",
        highlights: ["Private balcony", "Elevator"],
        updatedAt: { seconds: 1700000200, nanoseconds: 0 },
      },
    },
    createdAt: { seconds: 1700000000, nanoseconds: 0 },
    updatedAt: { seconds: 1700000150, nanoseconds: 0 },
    ...overrides,
  };
}

test("1. Cold start loads valid apartments-index.json.gz with 0 Firestore reads & 24h/12h TTLs", async () => {
  const prebuiltSnapshot = {
    schemaVersion: 1,
    generatedAt: 1_700_000_000_000,
    count: 1,
    items: [
      {
        id: "apt-1",
        publicNumber: 101,
        title: "Studio Đội Cấn",
        displayAddress: "Đội Cấn",
        slug: "/can-ho/studio-doi-can-hr-101",
        category: "serviced_apartment",
        roomType: "studio",
        district: "Ba Đình",
        area: 30,
        price: 6.5,
        status: "available",
        submissionStatus: "published",
        tags: [],
        imageUrls: ["https://cdn.example.com/1.jpg"],
        isFeatured: false,
        hasSeoVi: true,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: false,
        createdAtSec: 1700000000,
        updatedAtSec: 1700000000,
      },
    ],
  };

  const mockStorage = createMockStorageBucket({
    "cache/apartments-index.json.gz": gzipSync(JSON.stringify(prebuiltSnapshot)),
  });
  const snapMod = createSnapshotMod(mockStorage.bucket);
  snapMod.clearBaseSnapshotForTests();

  assert.equal(snapMod.BASE_SNAPSHOT_TTL_MS, 12 * 60 * 60 * 1000);
  assert.equal(snapMod.PUBLIC_INDEX_TTL_MS, 24 * 60 * 60 * 1000);

  let firestoreCalls = 0;
  const loaded = await snapMod.loadPublicApartmentsIndex({
    reason: "test_cold_start",
    storage: mockStorage.bucket,
    firestoreLoader: async () => {
      firestoreCalls += 1;
      return { docsRead: 1, privateDocsRead: 1, items: [] };
    },
  });

  assert.equal(firestoreCalls, 0);
  assert.equal(loaded.count, 1);
  assert.equal(loaded.items[0].id, "apt-1");
  assert.equal(mockStorage.makePublicCalled, false);

  // Second call uses 24h RAM cache (no Storage download either)
  const downloadsBefore = mockStorage.ops.filter((o) => o.op === "download").length;
  const loadedAgain = await snapMod.loadPublicApartmentsIndex({
    reason: "test_ram_hit",
    storage: mockStorage.bucket,
  });
  const downloadsAfter = mockStorage.ops.filter((o) => o.op === "download").length;
  assert.equal(downloadsAfter, downloadsBefore);
  assert.equal(loadedAgain.items[0].id, "apt-1");
  snapMod.clearBaseSnapshotForTests();
});

test("2. Missing / corrupt / 0-byte snapshot falls back to 1 singleflight Firestore rebuild & uploads private gz", async () => {
  const cases = [
    { name: "missing", files: {} },
    { name: "zero-bytes", files: { "cache/apartments-index.json.gz": Buffer.alloc(0) } },
    { name: "corrupt-gzip", files: { "cache/apartments-index.json.gz": Buffer.from("not-gzip-data") } },
    {
      name: "malformed-schema",
      files: {
        "cache/apartments-index.json.gz": gzipSync(JSON.stringify({ schemaVersion: 99, items: "bad" })),
      },
    },
  ];

  for (const tc of cases) {
    const mockStorage = createMockStorageBucket(tc.files);
    const snapMod = createSnapshotMod(mockStorage.bucket);
    snapMod.clearBaseSnapshotForTests();

    let rebuildCalls = 0;
    const item = snapMod.buildPublicIndexItemFromRaw(
      "rebuilt-1",
      makeRawFirestoreApt("rebuilt-1"),
      "285/53/19 Đội Cấn",
    );

    const [r1, r2] = await Promise.all([
      snapMod.loadPublicApartmentsIndex({
        reason: `fallback_${tc.name}_1`,
        storage: mockStorage.bucket,
        firestoreLoader: async () => {
          rebuildCalls += 1;
          await new Promise((r) => setTimeout(r, 15));
          return { docsRead: 1, privateDocsRead: 1, items: [item] };
        },
      }),
      snapMod.loadPublicApartmentsIndex({
        reason: `fallback_${tc.name}_2`,
        storage: mockStorage.bucket,
        firestoreLoader: async () => {
          rebuildCalls += 1;
          return { docsRead: 1, privateDocsRead: 1, items: [item] };
        },
      }),
    ]);

    assert.equal(rebuildCalls, 1, `${tc.name}: expected 1 singleflight rebuild`);
    assert.equal(r1.items.length, 1);
    assert.equal(r2.items.length, 1);
    assert.equal(mockStorage.makePublicCalled, false);

    const uploaded = mockStorage.files.get("cache/apartments-index.json.gz");
    assert.ok(uploaded && uploaded.length > 0, `${tc.name}: must upload valid gz`);
    const parsed = JSON.parse(gunzipSync(uploaded).toString("utf8"));
    assert.equal(parsed.schemaVersion, 1);
    assert.equal(parsed.items[0].id, "rebuilt-1");
    snapMod.clearBaseSnapshotForTests();
  }
});

test("3. Zero PII, zero coordinates, and strict RAM payload caps in PublicApartmentIndexItem & gz JSON", async () => {
  const mockStorage = createMockStorageBucket();
  const snapMod = createSnapshotMod(mockStorage.bucket);
  snapMod.clearBaseSnapshotForTests();

  const manyImages = Array.from({ length: 15 }, (_, i) => `https://cdn.example.com/img-${i}.jpg`);
  const longDetails = [
    "Ban công thoáng, thang máy, máy giặt riêng.",
    "SĐT chủ nhà 0912345678.",
    "Hoa hồng 50%/12th.",
    "Nội thất xịn ".repeat(60),
  ].join(" ");
  const manyHighlights = Array.from({ length: 10 }, (_, i) => `Tiện nghi nổi bật số ${i + 1}`);

  const rawApt = makeRawFirestoreApt("pii-cap-1", {
    title: "Số 285/53/19 Đội Cấn Studio 0912345678",
    imageUrls: manyImages,
    details: longDetails,
    aiContent: {
      seoTitle: "Studio Đội Cấn Ba Đình, Ba Đình",
      description: longDetails,
      highlights: manyHighlights,
      updatedAt: { seconds: 1700000500, nanoseconds: 0 },
      en: {
        seoTitle: "Studio Doi Can Ba Dinh",
        description: "Clean EN",
        highlights: manyHighlights.map((h, i) => `Highlight ${i + 1}`),
      },
    },
  });

  const item = snapMod.buildPublicIndexItemFromRaw("pii-cap-1", rawApt, "285/53/19 Đội Cấn");
  assert.ok(item);
  assert.equal(item.imageUrls.length, 8, "imageUrls must be capped <= 8");
  assert.ok((item.searchableDetails?.length ?? 0) <= 450, "searchableDetails must be <= 450 chars");
  assert.ok((item.aiHighlights?.length ?? 0) <= 6, "aiHighlights must be <= 6");
  assert.ok((item.aiEnHighlights?.length ?? 0) <= 6, "aiEnHighlights must be <= 6");
  assert.equal(item.displayAddress, "Đội Cấn");
  assert.ok(!item.title.includes("285/53/19"));
  assert.ok(!item.title.includes("0912345678"));

  await snapMod.loadPublicApartmentsIndex({
    forceRebuild: true,
    storage: mockStorage.bucket,
    firestoreLoader: async () => ({ docsRead: 1, privateDocsRead: 1, items: [item] }),
  });

  const rawJson = gunzipSync(mockStorage.files.get("cache/apartments-index.json.gz")).toString("utf8");
  const forbiddenKeys = [
    "\"address\"",
    "\"rawTitle\"",
    "\"sourceCode\"",
    "\"commission\"",
    "\"landlordPhoneNumber\"",
    "\"contactPhone\"",
    "\"adminNotes\"",
    "\"actualLandlordPhone\"",
    "\"ownerPhone\"",
    "\"landlordId\"",
    "\"ownerAdminId\"",
    "\"geo\"",
    "\"lat\"",
    "\"lng\"",
    "\"googleMapsUrl\"",
  ];
  for (const key of forbiddenKeys) {
    assert.equal(rawJson.includes(key), false, `Forbidden key ${key} leaked into gz`);
  }
  assert.equal(rawJson.includes("0912345678"), false, "Phone leaked into gz");
  assert.equal(rawJson.includes("SECRET-SRC-99"), false, "sourceCode leaked into gz");
  assert.equal(rawJson.includes("Pass cửa"), false, "adminNotes leaked into gz");
  assert.equal(rawJson.includes("21.0355"), false, "lat leaked into gz");
  assert.equal(rawJson.includes("105.8189"), false, "lng leaked into gz");
  snapMod.clearBaseSnapshotForTests();
});

test("4. patchCachedApartments updates RAM in-place without wiping caches, handles 5m debounce, 40-change checkpoint & syncApartmentsIndexNow", async () => {
  const prebuilt = {
    schemaVersion: 1,
    generatedAt: 1_700_000_000_000,
    count: 1,
    items: [
      {
        id: "apt-1",
        publicNumber: 1,
        title: "Studio cũ",
        displayAddress: "Cầu Giấy",
        slug: "/can-ho/studio-cu-hr-1",
        category: "serviced_apartment",
        roomType: "studio",
        district: "Cầu Giấy",
        area: 30,
        price: 6,
        status: "available",
        submissionStatus: "published",
        tags: [],
        imageUrls: ["https://cdn.example.com/1.jpg"],
        isFeatured: false,
        hasSeoVi: false,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: true,
        createdAtSec: 1700000000,
        updatedAtSec: 1700000000,
      },
    ],
  };

  const mockStorage = createMockStorageBucket({
    "cache/apartments-index.json.gz": gzipSync(JSON.stringify(prebuilt)),
  });
  const snapMod = createSnapshotMod(mockStorage.bucket);
  snapMod.clearBaseSnapshotForTests();

  await snapMod.loadPublicApartmentsIndex({ storage: mockStorage.bucket });

  // Simulate populated 12h internal caches that MUST NOT be wiped
  const sentinelBase = { fetchedAt: 123, items: [] };
  const sentinelMapPins = { version: "v1", total: 0, generatedAt: 123, pins: [], fetchedAt: 123 };
  const sentinelTelesale = { items: [] };
  globalThis.__hrBaseSnapshot = sentinelBase;
  globalThis.__hrInternalMapPinsRamFallback = sentinelMapPins;
  globalThis.__hrTelesaleAptCache = sentinelTelesale;

  const ovBefore = snapMod.getOverlayVersion();
  const res = snapMod.patchCachedApartments(
    [
      {
        id: "apt-1",
        aptPatch: {
          price: 7.2,
          aiContent: {
            seoTitle: "Studio Cầu Giấy Mới",
            description: "Có ban công và thang máy",
            highlights: ["Ban công thoáng"],
            en: { seoTitle: "New Studio Cau Giay", description: "Bright studio" },
          },
          electricityFee: "4.000đ/kWh",
          waterFee: "100.000đ/người",
          internetFee: "100.000đ/phòng",
          serviceFees: "150.000đ/người",
          deposit: "1 tháng",
          minimumLease: "1 năm",
        },
        privatePatch: { address: "Số 12/34 Xuân Thủy" },
        seoFlags: { hasSeoVi: true, hasSeoEn: true, hasLegacyRoot: false },
      },
      {
        id: "apt-2",
        aptPatch: {
          title: "Căn hộ 1N1K mới",
          district: "Tây Hồ",
          roomType: "1n1k",
          category: "serviced_apartment",
          area: 45,
          price: 9,
          status: "available",
          submissionStatus: "published",
          publicNumber: 2,
          imageUrls: ["https://cdn.example.com/2.jpg"],
        },
        privatePatch: { address: "Ngõ 68 Quảng An" },
      },
    ],
    { reason: "test_patch", storage: mockStorage.bucket, debounceMs: 30 },
  );

  assert.equal(res.patchedCount, 2);
  assert.equal(res.snapshotDirty, true);
  assert.equal(res.pendingChangesCount, 2);
  assert.ok(res.scheduledFlushAt !== null);

  // Internal caches must remain intact (overlay version bumped)
  assert.equal(globalThis.__hrBaseSnapshot, sentinelBase);
  assert.equal(globalThis.__hrInternalMapPinsRamFallback, sentinelMapPins);
  assert.equal(globalThis.__hrTelesaleAptCache, sentinelTelesale);
  assert.ok(snapMod.getOverlayVersion() > ovBefore);

  // Immediate RAM visibility with 0 Firestore reads
  const ramIndex = await snapMod.loadPublicApartmentsIndex({ storage: mockStorage.bucket });
  assert.equal(ramIndex.count, 2);
  const patched1 = ramIndex.items.find((i) => i.id === "apt-1");
  const inserted2 = ramIndex.items.find((i) => i.id === "apt-2");
  assert.equal(patched1.price, 7.2);
  assert.equal(patched1.displayAddress, "Xuân Thủy");
  assert.equal(patched1.hasSeoVi, true);
  assert.equal(patched1.hasSeoEn, true);
  assert.equal(patched1.hasMissingLeaseTerms, false);
  assert.equal(inserted2.displayAddress, "Ngõ 68 Quảng An");
  assert.equal(inserted2.slug, "/can-ho/can-ho-1n1k-moi-hr-2");

  // Pending marker written to Storage
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(mockStorage.files.has("cache/apartments-index.pending.json"));

  // Debounce timer flushes to Storage & deletes pending.json (0 Firestore reads)
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(mockStorage.files.has("cache/apartments-index.pending.json"), false);
  assert.equal(snapMod.getPublicIndexSyncStateForTests().snapshotDirty, false);

  // Checkpoint flush at 40 changes via scheduleAfter
  let afterCallbacks = [];
  for (let i = 0; i < 40; i += 1) {
    snapMod.patchCachedApartments(
      [{ id: `chk-${i}`, aptPatch: { title: `Apt ${i}`, district: "Ba Đình", submissionStatus: "published", status: "available", price: 5, area: 25 } }],
      {
        reason: "checkpoint_test",
        storage: mockStorage.bucket,
        debounceMs: 60_000,
        scheduleAfter: (fn) => afterCallbacks.push(fn),
      },
    );
  }
  assert.equal(afterCallbacks.length, 1, "40th change must schedule checkpoint flush");
  await afterCallbacks[0]();
  assert.equal(snapMod.getPublicIndexSyncStateForTests().snapshotDirty, false);
  assert.equal(mockStorage.files.has("cache/apartments-index.pending.json"), false);

  // syncApartmentsIndexNow default uses RAM (0 Firestore reads)
  snapMod.patchCachedApartments([{ id: "apt-2", deleted: true }], {
    reason: "test_delete",
    storage: mockStorage.bucket,
    debounceMs: 60_000,
  });
  const syncRam = await snapMod.syncApartmentsIndexNow({ storage: mockStorage.bucket });
  assert.equal(syncRam.ok, true);
  assert.equal(syncRam.source, "ram");
  assert.equal(mockStorage.files.has("cache/apartments-index.pending.json"), false);
  const syncedGz = JSON.parse(gunzipSync(mockStorage.files.get("cache/apartments-index.json.gz")).toString("utf8"));
  assert.equal(syncedGz.items.some((i) => i.id === "apt-2"), false);

  // syncApartmentsIndexNow({ rebuildFromFirestore: true }) uses Firestore
  const syncFs = await snapMod.syncApartmentsIndexNow({
    rebuildFromFirestore: true,
    storage: mockStorage.bucket,
    firestoreLoader: async () => ({
      docsRead: 1,
      privateDocsRead: 1,
      items: [snapMod.buildPublicIndexItemFromRaw("fs-1", makeRawFirestoreApt("fs-1"), "Đội Cấn")],
    }),
  });
  assert.equal(syncFs.source, "firestore");
  assert.equal(syncFs.count, 1);
  snapMod.clearBaseSnapshotForTests();
});

test("5. Incremental Cold-Start Self-Heal (O(k) vs overflowFullRebuild)", async () => {
  const baseSnapshot = {
    schemaVersion: 1,
    generatedAt: 1_700_000_000_000,
    count: 2,
    items: [
      {
        id: "apt-1",
        title: "Cũ 1",
        displayAddress: "Đội Cấn",
        slug: "/apartments/apt-1",
        category: "serviced_apartment",
        roomType: "studio",
        district: "Ba Đình",
        area: 30,
        price: 6,
        status: "available",
        submissionStatus: "published",
        tags: [],
        imageUrls: [],
        isFeatured: false,
        hasSeoVi: false,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: true,
        createdAtSec: 1700000000,
        updatedAtSec: 1700000000,
      },
      {
        id: "apt-2",
        title: "Cũ 2",
        displayAddress: "Xuân Thủy",
        slug: "/apartments/apt-2",
        category: "serviced_apartment",
        roomType: "1n1k",
        district: "Cầu Giấy",
        area: 40,
        price: 8,
        status: "available",
        submissionStatus: "published",
        tags: [],
        imageUrls: [],
        isFeatured: false,
        hasSeoVi: false,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: true,
        createdAtSec: 1700000000,
        updatedAtSec: 1700000000,
      },
    ],
  };

  // Case A: !overflowFullRebuild -> O(k) incrementalFetcher ONLY
  const storageA = createMockStorageBucket({
    "cache/apartments-index.json.gz": gzipSync(JSON.stringify(baseSnapshot)),
    "cache/apartments-index.pending.json": JSON.stringify({
      dirtySince: 1_700_000_001_000,
      lastPatchedAt: 1_700_000_005_000,
      reason: "test_heal",
      pendingIds: ["apt-2", "apt-3"],
      deletedIds: ["apt-1"],
      overflowFullRebuild: false,
    }),
  });
  const snapModA = createSnapshotMod(storageA.bucket);
  snapModA.clearBaseSnapshotForTests();

  let fullRebuildsA = 0;
  let fetchedIdsA = [];
  const healed = await snapModA.loadPublicApartmentsIndex({
    storage: storageA.bucket,
    firestoreLoader: async () => {
      fullRebuildsA += 1;
      return { docsRead: 0, privateDocsRead: 0, items: [] };
    },
    incrementalFetcher: async (ids) => {
      fetchedIdsA = ids;
      const byId = new Map();
      byId.set("apt-2", { rawData: makeRawFirestoreApt("apt-2", { price: 9.5 }), address: "15 Xuân Thủy" });
      byId.set("apt-3", { rawData: makeRawFirestoreApt("apt-3", { price: 7.5 }), address: "20 Kim Mã" });
      return { docsRead: 2, privateDocsRead: 2, byId };
    },
  });

  assert.equal(fullRebuildsA, 0, "Incremental self-heal must NOT trigger full rebuild");
  assert.deepEqual(fetchedIdsA, ["apt-2", "apt-3"]);
  assert.equal(healed.count, 2);
  assert.equal(healed.items.some((i) => i.id === "apt-1"), false);
  assert.equal(healed.items.find((i) => i.id === "apt-2").price, 9.5);
  assert.equal(healed.items.find((i) => i.id === "apt-3").displayAddress, "Kim Mã");
  assert.equal(storageA.files.has("cache/apartments-index.pending.json"), false);
  snapModA.clearBaseSnapshotForTests();

  // Case B: overflowFullRebuild: true -> triggers full rebuild
  const storageB = createMockStorageBucket({
    "cache/apartments-index.json.gz": gzipSync(JSON.stringify(baseSnapshot)),
    "cache/apartments-index.pending.json": JSON.stringify({
      dirtySince: 1_700_000_001_000,
      lastPatchedAt: 1_700_000_005_000,
      reason: "test_overflow",
      pendingIds: [],
      deletedIds: [],
      overflowFullRebuild: true,
    }),
  });
  const snapModB = createSnapshotMod(storageB.bucket);
  snapModB.clearBaseSnapshotForTests();

  let fullRebuildsB = 0;
  const rebuilt = await snapModB.loadPublicApartmentsIndex({
    storage: storageB.bucket,
    firestoreLoader: async () => {
      fullRebuildsB += 1;
      return {
        docsRead: 1,
        privateDocsRead: 1,
        items: [snapModB.buildPublicIndexItemFromRaw("overflow-1", makeRawFirestoreApt("overflow-1"), "Đội Cấn")],
      };
    },
  });
  assert.equal(fullRebuildsB, 1);
  assert.equal(rebuilt.items[0].id, "overflow-1");
  assert.equal(storageB.files.has("cache/apartments-index.pending.json"), false);
  snapModB.clearBaseSnapshotForTests();
});

test("6. data.ts getCachedPublicSearchPool uses loadPublicApartmentsIndex (0 Firestore reads) & preserves unaccented search", async () => {
  const prebuilt = {
    schemaVersion: 1,
    generatedAt: 1_700_000_000_000,
    count: 2,
    items: [
      {
        id: "search-1",
        publicNumber: 501,
        title: "Căn hộ Studio gần hồ",
        displayAddress: "Đội Cấn",
        slug: "/can-ho/can-ho-studio-gan-ho-hr-501",
        category: "serviced_apartment",
        roomType: "studio",
        district: "Ba Đình",
        area: 35,
        price: 7.5,
        status: "available",
        submissionStatus: "published",
        tags: ["pet_friendly"],
        imageUrls: ["https://cdn.example.com/s1.jpg"],
        isFeatured: false,
        searchableDetails: "Ban công rộng, thang máy, máy giặt riêng",
        aiSeoTitle: "Studio Đội Cấn Ba Đình",
        aiHighlights: ["Ban công thoáng"],
        hasSeoVi: true,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: false,
        createdAtSec: 1700000000,
        updatedAtSec: 1700000000,
      },
      {
        id: "search-2",
        publicNumber: 502,
        title: "Căn hộ 2N1K Cầu Giấy",
        displayAddress: "Xuân Thủy",
        slug: "/can-ho/can-ho-2n1k-cau-giay-hr-502",
        category: "condo",
        roomType: "2n1k",
        district: "Cầu Giấy",
        area: 70,
        price: 12,
        status: "available",
        submissionStatus: "published",
        tags: [],
        imageUrls: ["https://cdn.example.com/s2.jpg"],
        isFeatured: false,
        searchableDetails: "2 phòng ngủ rộng rãi",
        hasSeoVi: false,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: false,
        createdAtSec: 1700000100,
        updatedAtSec: 1700000100,
      },
    ],
  };

  const mockStorage = createMockStorageBucket({
    "cache/apartments-index.json.gz": gzipSync(JSON.stringify(prebuilt)),
  });
  const snapMod = createSnapshotMod(mockStorage.bucket);
  snapMod.clearBaseSnapshotForTests();

  let baseSnapshotCalled = 0;
  const dataMod = loadTsModule("src/lib/data.ts", {
    "firebase/firestore": {
      collection: () => ({}),
      doc: () => ({}),
      query: () => ({}),
      where: () => ({}),
      orderBy: () => ({}),
      limit: () => ({}),
      getDocs: async () => {
        throw new Error("getDocs must NOT be called");
      },
      getCountFromServer: async () => {
        throw new Error("getCountFromServer must NOT be called");
      },
    },
    "next/cache": {
      unstable_cache: (fn) => fn,
    },
    "@/firebase/server-init": { firestore: {} },
    "@/firebase/admin-init": {
      adminDb: {},
      adminStorage: { bucket: () => mockStorage.bucket },
      adminStorageBucketName: "test-bucket",
    },
    "./apartment-pii-server": {
      fetchApartmentPrivateMapsServer: async () => ({
        contactMap: new Map(),
        staffMap: new Map(),
      }),
    },
    "./apartment-snapshot": {
      ...snapMod,
      loadApartmentBaseSnapshotSingleflight: async () => {
        baseSnapshotCalled += 1;
        throw new Error("loadApartmentBaseSnapshotSingleflight must NOT be called by public search pool");
      },
    },
  });

  // Reset __hrPublicSearchPool
  globalThis.__hrPublicSearchPool = null;

  const resLocation = await dataMod.getApartments({ query: "studio doi can" });
  assert.equal(baseSnapshotCalled, 0);
  assert.equal(resLocation.totalResults, 1);
  assert.equal(resLocation.apartments[0].id, "search-1");

  const resAmenity = await dataMod.getApartments({ query: "ban cong" });
  assert.equal(baseSnapshotCalled, 0);
  assert.equal(resAmenity.totalResults, 1);
  assert.equal(resAmenity.apartments[0].id, "search-1");

  const dataSrc = fs.readFileSync(path.join(rootDir, "src/lib/data.ts"), "utf8");
  assert.ok(dataSrc.includes("INTERNAL_MAP_PINS_REVALIDATE = 43200"));
  snapMod.clearBaseSnapshotForTests();
});

test("7. /api/internal/map-pins/images & /api/apartments/backfill-legacy GET & /api/admin/sync-index behave cleanly without defaultFirestoreBaseLoader", async () => {
  const prebuilt = {
    schemaVersion: 1,
    generatedAt: 1_700_000_000_000,
    count: 2,
    items: [
      {
        id: "img-short",
        publicNumber: 1,
        title: "A1",
        displayAddress: "Đội Cấn",
        slug: "/can-ho/a1-hr-1",
        category: "serviced_apartment",
        roomType: "studio",
        district: "Ba Đình",
        area: 30,
        price: 6,
        status: "available",
        submissionStatus: "published",
        tags: [],
        imageUrls: ["https://cdn.example.com/a1-1.jpg", "https://cdn.example.com/a1-2.jpg"],
        isFeatured: false,
        hasSeoVi: false,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: true,
        createdAtSec: 1,
        updatedAtSec: 1,
      },
      {
        id: "img-8",
        title: "A2",
        displayAddress: "Xuân Thủy",
        slug: "/apartments/img-8",
        category: "invalid_cat",
        roomType: "1n1k",
        district: "Cầu Giấy",
        area: 40,
        price: 8,
        status: "available",
        submissionStatus: "published",
        tags: [],
        imageUrls: Array.from({ length: 8 }, (_, i) => `https://cdn.example.com/a2-${i}.jpg`),
        isFeatured: false,
        hasSeoVi: false,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: false,
        createdAtSec: 1,
        updatedAtSec: 1,
      },
    ],
  };

  const mockStorage = createMockStorageBucket({
    "cache/apartments-index.json.gz": gzipSync(JSON.stringify(prebuilt)),
  });
  const snapMod = createSnapshotMod(mockStorage.bucket);
  snapMod.clearBaseSnapshotForTests();

  const getAllCalls = [];
  const adminDbMock = {
    doc: (p) => ({
      path: p,
      async get() {
        if (p === "listingCounters/apartments") {
          return { exists: true, data: () => ({ last: 42 }) };
        }
        return { exists: false, data: () => ({}) };
      },
    }),
    async getAll(...refs) {
      getAllCalls.push(refs.map((r) => r.path));
      return refs.map((r) => {
        if (r.path === "apartments/img-8") {
          return {
            exists: true,
            data: () => ({
              submissionStatus: "published",
              status: "available",
              imageUrls: Array.from({ length: 11 }, (_, i) => `https://cdn.example.com/full-${i}.jpg`),
            }),
          };
        }
        return { exists: false, data: () => ({}) };
      });
    },
  };

  const sharedMocks = {
    "@/firebase/admin-init": {
      adminDb: adminDbMock,
      adminStorage: { bucket: () => mockStorage.bucket },
      adminStorageBucketName: "test-bucket",
    },
    "@/lib/apartment-snapshot": snapMod,
    "@/lib/server-auth": {
      requireActor: async () => ({ uid: "admin-1", role: "admin" }),
      requireAdmin: async () => ({ uid: "admin-1", role: "admin" }),
      authErrorResponse: () => null,
      ServerAuthError: class ServerAuthError extends Error {
        constructor(status, message) {
          super(message);
          this.status = status;
        }
      },
    },
    "@/lib/rbac": { canAccessInternalMap: () => true },
    "@/lib/apartment-cache": { revalidateApartmentListings: async () => {} },
    "@/lib/apartment-pii-server": {
      hydrateAllApartmentsWithPrivateServer: async () => [],
      hydrateApartmentsWithPrivateServer: async () => [],
    },
  };

  // 7a. /api/internal/map-pins/images (strictly 0 Firestore reads; 8 imgs cold vs 11 imgs warm)
  const imagesRoute = loadTsModule("src/app/api/internal/map-pins/images/route.ts", sharedMocks);
  const imgRes = await imagesRoute.POST(
    new Request("http://localhost/api/internal/map-pins/images", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ ids: ["img-short", "img-8", "img-missing"] }),
    }),
  );
  assert.equal(imgRes.status, 200);
  assert.equal(imgRes.headers.get("cache-control"), "private, no-store");
  const imgBody = await imgRes.json();
  assert.equal(imgBody.imagesById["img-short"].length, 2);
  assert.equal(imgBody.imagesById["img-8"].length, 8);
  assert.deepEqual(imgBody.imagesById["img-missing"], []);
  assert.deepEqual(getAllCalls, []);

  // Warm __hrBaseSnapshot in RAM -> returns all 11 images with 0 Firestore reads
  const warmFullUrls = Array.from({ length: 11 }, (_, i) => `https://cdn.example.com/full-${i}.jpg`);
  const warmRecord = {
    id: "img-8",
    apt: {
      id: "img-8",
      publicNumber: 2,
      title: "Img 8",
      district: "Tây Hồ",
      area: 40,
      price: 10,
      roomType: "1n1k",
      category: "serviced_apartment",
      status: "available",
      submissionStatus: "published",
      tags: [],
      imageUrls: warmFullUrls,
      isFeatured: false,
      details: "",
      address: "Tây Hồ",
      sourceCode: "",
      commission: "",
      landlordPhoneNumber: "",
    },
    rawTitle: "Img 8",
    address: "Tây Hồ",
    sourceCode: "",
    commission: "",
    landlordPhoneNumber: "",
    rawData: { submissionStatus: "published", status: "available", imageUrls: warmFullUrls },
    isPublished: true,
    isTelesaleEligible: true,
  };
  globalThis.__hrBaseSnapshot = {
    fetchedAt: Date.now(),
    snapshotStartedAt: Date.now(),
    generation: 0,
    docsRead: 1,
    privateDocsRead: 0,
    items: [warmRecord],
    byId: new Map([["img-8", warmRecord]]),
  };
  const imgWarmRes = await imagesRoute.POST(
    new Request("http://localhost/api/internal/map-pins/images", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ ids: ["img-short", "img-8", "img-missing"] }),
    }),
  );
  assert.equal(imgWarmRes.status, 200);
  const imgWarmBody = await imgWarmRes.json();
  assert.equal(imgWarmBody.imagesById["img-short"].length, 2);
  assert.equal(imgWarmBody.imagesById["img-8"].length, 11);
  assert.deepEqual(imgWarmBody.imagesById["img-missing"], []);
  assert.deepEqual(getAllCalls, []);
  snapMod.clearBaseSnapshotForTests();

  // 7b. /api/apartments/backfill-legacy GET
  globalThis.__hrBackfillLegacyStatsCache = null;
  const backfillRoute = loadTsModule("src/app/api/apartments/backfill-legacy/route.ts", sharedMocks);
  const bfRes = await backfillRoute.GET(
    new Request("http://localhost/api/apartments/backfill-legacy", {
      headers: { Authorization: "Bearer tok" },
    }),
  );
  assert.equal(bfRes.status, 200);
  assert.equal(bfRes.headers.get("cache-control"), "private, no-store");
  const bfBody = await bfRes.json();
  assert.equal(bfBody.totalApartments, 2);
  assert.equal(bfBody.missingPublicNumber, 1);
  assert.equal(bfBody.missingCategory, 1);
  assert.equal(bfBody.missingLeaseTerms, 1);
  assert.equal(bfBody.lastPublicNumber, 42);

  // 7c. /api/admin/sync-index POST
  const syncRoute = loadTsModule("src/app/api/admin/sync-index/route.ts", sharedMocks);
  const syncRes = await syncRoute.POST(
    new Request("http://localhost/api/admin/sync-index", {
      method: "POST",
      headers: { Authorization: "Bearer tok" },
      body: JSON.stringify({ rebuildFromFirestore: false }),
    }),
  );
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.headers.get("cache-control"), "private, no-store");
  const syncBody = await syncRes.json();
  assert.equal(syncBody.ok, true);
  assert.equal(syncBody.count, 2);
  assert.equal(syncBody.source, "ram");
  snapMod.clearBaseSnapshotForTests();
});

test("8. All Stream A API routes enforce Cache-Control: private, no-store and wire RAM patching", () => {
  const streamARoutes = [
    "src/app/api/revalidate/route.ts",
    "src/app/api/apartments/create/route.ts",
    "src/app/api/apartments/[id]/route.ts",
    "src/app/api/apartments/geo/route.ts",
    "src/app/api/apartments/geocode/route.ts",
    "src/app/api/apartments/normalize-fees/route.ts",
    "src/app/api/apartments/backfill-legacy/route.ts",
    "src/app/api/telesale/apartment-status/route.ts",
    "src/app/api/draft-inbox/batch-push/route.ts",
    "src/app/api/partner-sync/inbox/[id]/review/route.ts",
    "src/app/api/internal/map-pins/images/route.ts",
    "src/app/api/admin/sync-index/route.ts",
  ];

  for (const rel of streamARoutes) {
    const src = fs.readFileSync(path.join(rootDir, rel), "utf8");
    assert.ok(src.includes("private, no-store"), `${rel} must set Cache-Control: private, no-store`);
  }

  const writeRoutesExpectPatch = [
    "src/app/api/apartments/create/route.ts",
    "src/app/api/apartments/[id]/route.ts",
    "src/app/api/apartments/normalize-fees/route.ts",
    "src/app/api/apartments/backfill-legacy/route.ts",
    "src/app/api/telesale/apartment-status/route.ts",
    "src/app/api/draft-inbox/batch-push/route.ts",
    "src/app/api/partner-sync/inbox/[id]/review/route.ts",
    "src/lib/draft-inbox-server.ts",
  ];

  for (const rel of writeRoutesExpectPatch) {
    const src = fs.readFileSync(path.join(rootDir, rel), "utf8");
    assert.ok(src.includes("patchCachedApartments"), `${rel} must call patchCachedApartments`);
    assert.ok(src.includes("ramPatched"), `${rel} must pass ramPatched`);
  }
});
