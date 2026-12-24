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

function createSnapshotMod(storageBucket, adminDbMock = {}) {
  return loadTsModule("src/lib/apartment-snapshot.ts", {
    "next/server": {
      after: (fn) => {
        void Promise.resolve().then(fn);
      },
    },
    "@/firebase/admin-init": {
      adminDb: adminDbMock,
      adminStorage: { bucket: () => storageBucket },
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

test("Regression 1: Concurrent patchCachedApartments during inflight loadPublicApartmentsIndex() rebuild must not be clobbered", async () => {
  const storage = createMockStorageBucket();
  const snapMod = createSnapshotMod(storage.bucket);
  snapMod.clearBaseSnapshotForTests();

  const initialItem = snapMod.buildPublicIndexItemFromRaw("apt-1", {
    title: "Studio Ban Đầu",
    district: "Ba Đình",
    roomType: "studio",
    area: 30,
    price: 5.0,
    status: "available",
    submissionStatus: "published",
  });

  let resolveRebuild;
  const rebuildPromise = snapMod.loadPublicApartmentsIndex({
    storage: storage.bucket,
    firestoreLoader: () =>
      new Promise((resolve) => {
        resolveRebuild = () =>
          resolve({ docsRead: 1, privateDocsRead: 0, items: [initialItem] });
      }),
  });

  await new Promise((r) => setTimeout(r, 10));

  snapMod.patchCachedApartments(
    [
      {
        id: "apt-1",
        aptPatch: { price: 9.9, title: "Studio Đã Cập Nhật" },
      },
      {
        id: "apt-new",
        aptPatch: {
          title: "Căn Hộ Mới Tạo Song Song",
          district: "Tây Hồ",
          roomType: "1n1k",
          price: 11,
          area: 45,
          status: "available",
          submissionStatus: "published",
        },
      },
    ],
    { reason: "concurrent_mutation", storage: storage.bucket, debounceMs: 60_000 },
  );

  resolveRebuild();
  await rebuildPromise;
  const afterLoad = await snapMod.loadPublicApartmentsIndex({
    storage: storage.bucket,
  });

  const apt1 = afterLoad.items.find((i) => i.id === "apt-1");
  const aptNew = afterLoad.items.find((i) => i.id === "apt-new");
  assert.equal(apt1?.price, 9.9);
  assert.ok(aptNew, "Newly created apt-new during inflight rebuild must survive");
  snapMod.clearBaseSnapshotForTests();
});

test("Regression 2: en_only Batch SEO patchCachedApartments must not wipe existing searchableDetails amenities in RAM", async () => {
  const storage = createMockStorageBucket();
  const snapMod = createSnapshotMod(storage.bucket);
  snapMod.clearBaseSnapshotForTests();

  const initialItem = snapMod.buildPublicIndexItemFromRaw("ok-vi-rich", {
    title: "Studio Đội Cấn",
    district: "Ba Đình",
    roomType: "studio",
    area: 35,
    price: 8,
    status: "available",
    submissionStatus: "published",
    details: "Thang máy tốc độ cao, máy giặt riêng, ban công rộng",
    aiContent: {
      seoTitle: "Cho thuê Studio Đội Cấn Ba Đình",
      seoDescription: "Mô tả ngắn VI",
      description: "Căn hộ đẹp gần hồ Tây.",
      highlights: ["Ban công rộng", "Thang máy"],
    },
  });

  await snapMod.loadPublicApartmentsIndex({
    forceRebuild: true,
    storage: storage.bucket,
    firestoreLoader: async () => ({
      docsRead: 1,
      privateDocsRead: 0,
      items: [initialItem],
    }),
  });

  // Simulate seo-batch en_only patch (passes aiContent without details)
  snapMod.patchCachedApartments(
    [
      {
        id: "ok-vi-rich",
        aptPatch: {
          aiContent: {
            seoTitle: "Cho thuê Studio Đội Cấn Ba Đình",
            seoDescription: "Mô tả ngắn VI",
            description: "Căn hộ đẹp gần hồ Tây.",
            highlights: ["Ban công rộng", "Thang máy"],
            en: {
              seoTitle: "Studio Doi Can Ba Dinh",
              seoDescription: "Cozy studio",
              description: "Nice studio near West Lake",
              highlights: ["Balcony"],
            },
          },
        },
        seoFlags: { hasSeoVi: true, hasSeoEn: true, hasLegacyRoot: false },
      },
    ],
    { reason: "seo_batch", storage: storage.bucket, debounceMs: 60_000 },
  );

  const updated = await snapMod.loadPublicApartmentsIndex({
    storage: storage.bucket,
  });
  const item = updated.items.find((i) => i.id === "ok-vi-rich");
  assert.ok(
    item?.searchableDetails?.includes("máy giặt riêng"),
    `searchableDetails lost raw details after en_only patch: ${item?.searchableDetails}`,
  );
  snapMod.clearBaseSnapshotForTests();
});

test("Regression 3: getApartments resolves HR-000042 from public index without requiring Firestore", async () => {
  const prebuilt = {
    schemaVersion: 1,
    generatedAt: 1_700_000_000_000,
    count: 1,
    items: [
      {
        id: "v1",
        publicNumber: 42,
        title: "Căn hộ Đội Cấn",
        displayAddress: "Đội Cấn",
        slug: "/can-ho/can-ho-doi-can-hr-000042",
        category: "serviced_apartment",
        roomType: "studio",
        district: "Ba Đình",
        area: 35,
        price: 6,
        status: "available",
        submissionStatus: "published",
        tags: [],
        imageUrls: [],
        isFeatured: false,
        hasSeoVi: false,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: false,
        createdAtSec: 1700000000,
        updatedAtSec: 1700000000,
      },
    ],
  };

  const storage = createMockStorageBucket({
    "cache/apartments-index.json.gz": gzipSync(JSON.stringify(prebuilt)),
  });
  const snapMod = createSnapshotMod(storage.bucket);
  snapMod.clearBaseSnapshotForTests();

  const dataMod = loadTsModule("src/lib/data.ts", {
    "firebase/firestore": {
      collection: () => ({}),
      doc: () => ({}),
      query: () => ({}),
      where: () => ({}),
      orderBy: () => ({}),
      limit: () => ({}),
      getDoc: async () => {
        throw new Error("Firestore getDoc should not be required");
      },
      getDocs: async () => {
        throw new Error("Firestore getDocs should not be required");
      },
      getCountFromServer: async () => {
        throw new Error("Firestore count should not be required");
      },
    },
    "next/cache": { unstable_cache: (fn) => fn },
    "@/firebase/server-init": { firestore: {} },
    "@/firebase/admin-init": {
      adminDb: {
        collection: () => {
          throw new Error("adminDb.collection should not be called for public search");
        },
      },
      adminStorage: { bucket: () => storage.bucket },
      adminStorageBucketName: "test-bucket",
    },
    "./apartment-pii-server": {
      fetchApartmentPrivateMapsServer: async () => ({
        contactMap: new Map(),
        staffMap: new Map(),
      }),
    },
    "./apartment-snapshot": snapMod,
  });

  globalThis.__hrPublicSearchPool = null;
  const origConsoleError = console.error;
  console.error = () => {};
  try {
    const qHrCode = await dataMod.getApartments({ query: "HR-000042" });
    assert.deepEqual(
      qHrCode.apartments.map((a) => a.id),
      ["v1"],
    );
  } finally {
    console.error = origConsoleError;
    snapMod.clearBaseSnapshotForTests();
  }
});

test("Regression 4: patchCachedApartments must not overwrite clean public aptPatch.title with privatePatch.rawTitle", async () => {
  const storage = createMockStorageBucket();
  const snapMod = createSnapshotMod(storage.bucket);
  snapMod.clearBaseSnapshotForTests();

  await snapMod.loadPublicApartmentsIndex({
    forceRebuild: true,
    storage: storage.bucket,
    firestoreLoader: async () => ({ docsRead: 0, privateDocsRead: 0, items: [] }),
  });

  snapMod.patchCachedApartments(
    [
      {
        id: "pii-raw-title-1",
        aptPatch: {
          title: "Căn hộ Đội Cấn",
          district: "Ba Đình",
          roomType: "studio",
          category: "serviced_apartment",
          area: 35,
          price: 7.5,
          status: "available",
          submissionStatus: "published",
          publicNumber: 43,
        },
        privatePatch: {
          address: "285/53/19 Đội Cấn",
          rawTitle: "285/53/19 Đội Cấn - HA-999 - 0912345678",
          sourceCode: "HA-999",
          commission: "50%/12th",
          landlordPhoneNumber: "0912345678",
        },
      },
    ],
    { storage: storage.bucket, debounceMs: 60_000 },
  );
  await snapMod.syncApartmentsIndexNow({ storage: storage.bucket });

  const rawJson = gunzipSync(
    storage.files.get("cache/apartments-index.json.gz"),
  ).toString("utf8");
  assert.equal(rawJson.includes("HA-999"), false, `rawTitle leaked sourceCode into snapshot: ${rawJson}`);
  snapMod.clearBaseSnapshotForTests();
});
