import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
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

function makeCacheHarness() {
  const calls = {
    revalidateTag: [],
    expireTag: [],
    revalidatePath: [],
    expirePath: [],
    clearRam: [],
  };
  let nowMs = 1_700_000_000_000;
  const cacheMod = loadTsModule("src/lib/apartment-cache.ts", {
    "next/cache": {
      revalidateTag: (t) => calls.revalidateTag.push(t),
      unstable_expireTag: (t) => calls.expireTag.push(t),
      revalidatePath: (p, type) => calls.revalidatePath.push(type ? `${p}:${type}` : p),
      unstable_expirePath: (p, type) => calls.expirePath.push(type ? `${p}:${type}` : p),
    },
    "@/firebase/admin-init": {
      adminDb: {},
      adminStorage: { bucket: () => ({ file: () => ({}) }) },
      adminStorageBucketName: "test-bucket",
    },
    "./apartment-pii-server": {
      fetchApartmentPrivateMapsServer: async () => ({ contactMap: new Map(), staffMap: new Map() }),
      fetchApartmentPrivateMapsByIdsServer: async () => ({ contactMap: new Map(), staffMap: new Map() }),
    },
  });
  cacheMod.resetRevalidateThrottleStateForTests();
  const deps = {
    revalidateTag: (t) => calls.revalidateTag.push(t),
    expireTag: (t) => calls.expireTag.push(t),
    revalidatePath: (p, type) => calls.revalidatePath.push(type ? `${p}:${type}` : p),
    expirePath: (p, type) => calls.expirePath.push(type ? `${p}:${type}` : p),
    now: () => nowMs,
    clearRamCaches: (scope, ramPatched) => calls.clearRam.push({ scope, ramPatched }),
  };
  return {
    cacheMod,
    calls,
    deps,
    advance(ms) {
      nowMs += ms;
    },
    resetCalls() {
      calls.revalidateTag.length = 0;
      calls.expireTag.length = 0;
      calls.revalidatePath.length = 0;
      calls.expirePath.length = 0;
      calls.clearRam.length = 0;
    },
  };
}

function makeSnapshotMod() {
  return loadTsModule("src/lib/apartment-snapshot.ts", {
    "@/firebase/admin-init": {
      adminDb: {},
      adminStorage: { bucket: () => ({ file: () => ({}) }) },
      adminStorageBucketName: "test-bucket",
    },
    "./apartment-pii-server": {
      fetchApartmentPrivateMapsServer: async () => ({ contactMap: new Map(), staffMap: new Map() }),
      fetchApartmentPrivateMapsByIdsServer: async () => ({ contactMap: new Map(), staffMap: new Map() }),
    },
  });
}

function makeRecord(id, overrides = {}) {
  const { apt: aptOverrides, ...restOverrides } = overrides;
  return {
    id,
    apt: {
      id,
      title: `Studio ${id}`,
      district: "Cầu Giấy",
      roomType: "studio",
      category: "serviced_apartment",
      price: 6_000_000,
      area: 30,
      status: "available",
      submissionStatus: "published",
      imageUrls: [],
      geo: { lat: 21.036, lng: 105.79, precision: "exact" },
      landlordPhoneNumber: "0901234567",
      contactPhone: "0987654321",
      adminNotes: "secret note",
      address: "123 Ngõ 45 Xuân Thủy",
      ...(aptOverrides || {}),
    },
    rawTitle: `Raw ${id}`,
    address: "123 Ngõ 45 Xuân Thủy",
    sourceCode: `SC-${id}`,
    commission: "1 tháng",
    landlordPhoneNumber: "0901234567",
    rawData: {},
    isPublished: true,
    isTelesaleEligible: true,
    ...restOverrides,
  };
}

test("1. Scope isolation: short_term, pii_only, map_pins, full_manual", () => {
  const h = makeCacheHarness();

  // pii_only does zero invalidation
  const rPii = h.cacheMod.applyLocalRevalidate("apt-1", { scope: "pii_only" }, h.deps);
  assert.equal(rPii.flushed, false);
  assert.equal(h.calls.revalidateTag.length, 0);
  assert.equal(h.calls.revalidatePath.length, 0);

  // short_term only touches short-term tag + /can-ho-ngan-han
  h.resetCalls();
  const rShort = h.cacheMod.applyLocalRevalidate("st-1", { scope: "short_term" }, h.deps);
  assert.equal(rShort.flushed, true);
  assert.deepEqual(h.calls.revalidateTag, ["short-term-apartments"]);
  assert.ok(h.calls.revalidatePath.includes("/can-ho-ngan-han"));
  assert.ok(h.calls.revalidatePath.includes("/can-ho-ngan-han/st-1"));
  assert.ok(!h.calls.revalidatePath.includes("/"));
  assert.ok(!h.calls.revalidatePath.includes("/tim-kiem"));
  assert.ok(!h.calls.revalidatePath.includes("/sitemap.xml"));

  // map_pins only touches map-pins tag
  h.resetCalls();
  const rMap = h.cacheMod.applyLocalRevalidate("apt-1", { scope: "map_pins" }, h.deps);
  assert.equal(rMap.flushed, true);
  assert.deepEqual(h.calls.revalidateTag, ["map-pins"]);
  assert.equal(h.calls.revalidatePath.length, 0);

  // full_manual bypasses cooldown and clears all tags
  h.resetCalls();
  const rManual = h.cacheMod.applyLocalRevalidate(undefined, { scope: "full_manual", force: true }, h.deps);
  assert.equal(rManual.flushed, true);
  assert.ok(h.calls.revalidateTag.includes("apartments"));
  assert.ok(h.calls.revalidateTag.includes("map-pins"));
  assert.ok(h.calls.revalidateTag.includes("short-term-apartments"));
  assert.ok(h.calls.revalidateTag.includes("district-pricing-stats"));
  assert.ok(h.calls.revalidatePath.includes("/"));
  assert.ok(h.calls.revalidatePath.includes("/tim-kiem"));
});

test("2. Cooldown 120s batches 10 auto-invalidations into 1 flush and flushes pendingDirty on next mutation", () => {
  const h = makeCacheHarness();
  let flushes = 0;

  // First mutation flushes immediately for Cầu Giấy
  const first = h.cacheMod.applyLocalRevalidate("a1", { scope: "public_listing", districts: ["Cầu Giấy"] }, h.deps);
  assert.equal(first.flushed, true);
  assert.ok(!h.calls.revalidatePath.includes("/sitemap.xml"));
  assert.ok(h.calls.revalidatePath.includes("/cau-giay"));
  assert.ok(!h.calls.revalidatePath.includes("/tay-ho"));
  flushes += 1;

  // Next 9 mutations within 120s are deferred
  h.resetCalls();
  for (let i = 2; i <= 10; i += 1) {
    h.advance(10_000);
    const res = h.cacheMod.applyLocalRevalidate(`a${i}`, { scope: "public_listing", districts: i === 5 ? ["Tây Hồ"] : ["Cầu Giấy"] }, h.deps);
    assert.equal(res.flushed, false);
    assert.equal(res.deferred, true);
  }
  assert.equal(h.calls.revalidateTag.length, 0);
  const pending = h.cacheMod.getPendingDirtySnapshotForTests("public_listing");
  assert.equal(pending.apartmentIds.length, 9);
  assert.ok(pending.districts.includes("tay-ho"));

  // Mutation 11 after cooldown expires (>120s from first flush) merges pendingDirty and flushes
  h.advance(40_000); // total 130s since first
  const eleventh = h.cacheMod.applyLocalRevalidate("a11", { scope: "public_listing", districts: ["Ba Đình"] }, h.deps);
  assert.equal(eleventh.flushed, true);
  flushes += 1;
  assert.equal(flushes, 2);
  assert.ok(h.calls.revalidatePath.includes("/cau-giay"));
  assert.ok(h.calls.revalidatePath.includes("/tay-ho"));
  assert.ok(h.calls.revalidatePath.includes("/ba-dinh"));
  assert.ok(h.calls.revalidatePath.includes("/apartments/a2"));
  assert.ok(h.calls.revalidatePath.includes("/apartments/a11"));
  assert.equal(h.cacheMod.getPendingDirtySnapshotForTests("public_listing"), null);

  // Confirm source file does not use setTimeout for revalidation
  const src = fs.readFileSync(path.join(rootDir, "src/lib/apartment-cache.ts"), "utf8");
  assert.ok(!src.includes("setTimeout("), "apartment-cache.ts must not call setTimeout");
});

test("3. Singleflight: 4 concurrent cold requests invoke loader exactly once", async () => {
  const snapMod = makeSnapshotMod();
  snapMod.clearBaseSnapshotForTests();

  let loaderCalls = 0;
  const loader = async () => {
    loaderCalls += 1;
    await new Promise((r) => setTimeout(r, 25));
    return {
      docsRead: 2,
      privateDocsRead: 4,
      items: [makeRecord("1"), makeRecord("2")],
    };
  };

  const results = await Promise.all([
    snapMod.loadApartmentBaseSnapshotSingleflight({ reason: "public_search_pool", loader }),
    snapMod.loadApartmentBaseSnapshotSingleflight({ reason: "internal_map_pins", loader }),
    snapMod.loadApartmentBaseSnapshotSingleflight({ reason: "telesale", loader }),
    snapMod.loadApartmentBaseSnapshotSingleflight({ reason: "draft_image_paths", loader }),
  ]);

  assert.equal(loaderCalls, 1);
  for (const res of results) {
    assert.equal(res.items.length, 2);
  }
});

test("4. Overlay race-safety, immutability, TTL and max-1000 pruning", async () => {
  const snapMod = makeSnapshotMod();
  snapMod.clearBaseSnapshotForTests();

  let nowMs = Date.now();
  const baseRec = makeRecord("r1", { apt: { price: 5_000_000, district: "Cầu Giấy" } });

  // Stale patch BEFORE snapshot starts
  snapMod.patchApartmentRuntimeOverlay("old", { aptPatch: { price: 1 } }, nowMs - 1000);

  let resolveLoader;
  const loaderPromise = new Promise((res) => { resolveLoader = res; });
  const buildPromise = snapMod.loadApartmentBaseSnapshotSingleflight({
    forceRefresh: true,
    reason: "test_race",
    now: () => nowMs,
    loader: () => loaderPromise,
  });

  // Fresh patch arrives WHILE base snapshot query is in flight
  nowMs += 500;
  snapMod.patchApartmentRuntimeOverlay("r1", { aptPatch: { price: 9_999_999 } }, nowMs);

  nowMs += 500;
  resolveLoader({ docsRead: 1, privateDocsRead: 2, items: [baseRec] });
  await buildPromise;

  const ovMap = snapMod.getRuntimeOverlaySnapshot();
  assert.equal(ovMap.has("old"), false, "patch older than snapshotStartedAt must be pruned");
  assert.equal(ovMap.has("r1"), true, "patch newer than snapshotStartedAt must survive");

  // Shallow-copy immutability
  const patched = snapMod.applyOverlayToRecord(baseRec, ovMap.get("r1"), { forPublic: true });
  assert.equal(patched.apt.price, 9_999_999);
  assert.equal(baseRec.apt.price, 5_000_000, "original cached object must not be mutated");

  // TTL > 60 minutes pruning
  snapMod.clearBaseSnapshotForTests();
  const freshNow = Date.now();
  snapMod.patchApartmentRuntimeOverlay("expired", { aptPatch: { price: 1 } }, freshNow - 61 * 60 * 1000);
  snapMod.patchApartmentRuntimeOverlay("fresh", { aptPatch: { price: 2 } }, freshNow);
  assert.equal(snapMod.getRuntimeOverlaySnapshot().has("expired"), false);
  assert.equal(snapMod.getRuntimeOverlaySnapshot().has("fresh"), true);

  // Cap at 1000 entries
  snapMod.clearBaseSnapshotForTests();
  for (let i = 0; i < 1050; i += 1) {
    snapMod.patchApartmentRuntimeOverlay(`cap-${i}`, { aptPatch: { price: i } }, freshNow + i);
  }
  assert.equal(snapMod.getRuntimeOverlaySnapshot().size, 1000);
  assert.equal(snapMod.getRuntimeOverlaySnapshot().has("cap-0"), false);
  assert.equal(snapMod.getRuntimeOverlaySnapshot().has("cap-1049"), true);
});

test("5. Patch null / rented / hidden removes from PublicSearchPool; InternalMapPins retains rented (Gray) & applies Telesale availability patches", () => {
  const snapMod = makeSnapshotMod();
  snapMod.clearBaseSnapshotForTests();

  const records = [makeRecord("a1"), makeRecord("a2"), makeRecord("a3"), makeRecord("a4")];
  const basePins = records.map((r) => ({
    id: r.id,
    slug: r.id,
    lat: 21.036,
    lng: 105.79,
    price: 6_000_000,
    district: "Cầu Giấy",
    roomType: "studio",
    category: "serviced_apartment",
    status: "available",
    area: 30,
    address: r.address,
    sourceCode: r.sourceCode,
    publicCode: r.id,
    thumbnail: "",
    updatedAt: Date.now(),
  }));

  const v0 = snapMod.getOverlayVersion();
  snapMod.patchApartmentRuntimeOverlay("a1", null); // deleted
  snapMod.patchApartmentRuntimeOverlay("a2", { aptPatch: { status: "rented" } });
  snapMod.patchApartmentRuntimeOverlay("a3", { aptPatch: { submissionStatus: "hidden" } });
  snapMod.patchApartmentRuntimeOverlay("a4", { aptPatch: { district: "Tây Hồ" } });
  const v1 = snapMod.getOverlayVersion();
  assert.ok(v1 > v0, "overlayVersion must increment");

  const ovMap = snapMod.getRuntimeOverlaySnapshot();
  const publicResolved = records
    .map((r) => snapMod.applyOverlayToRecord(r, ovMap.get(r.id), { forPublic: true }))
    .filter(Boolean);
  assert.deepEqual(publicResolved.map((r) => r.id), ["a4"]);
  assert.equal(publicResolved[0].apt.district, "Tây Hồ");

  // InternalMapPins keeps newly rented (a2) as Gray, while dropping deleted (a1) & hidden (a3)
  const pinsResolved = snapMod.applyOverlayToMapPins(basePins, ovMap);
  assert.deepEqual(pinsResolved.map((p) => p.id), ["a2", "a4"]);
  const a2Pin = pinsResolved.find((p) => p.id === "a2");
  const a4Pin = pinsResolved.find((p) => p.id === "a4");
  assert.equal(a2Pin.status, "rented");
  assert.equal(a2Pin.statusTone, "rented");
  assert.equal(a4Pin.district, "Tây Hồ");

  // Telesale overlay patches: manualUnconfirmed, future expectedAvailableDate, clearing expectedAvailableDate
  const futureDate = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const nowSec = Math.floor(Date.now() / 1000);

  snapMod.clearBaseSnapshotForTests();
  snapMod.patchApartmentRuntimeOverlay("a2", {
    aptPatch: {
      manualUnconfirmed: true,
      updatedAt: { seconds: nowSec, nanoseconds: 0 },
    },
  });
  snapMod.patchApartmentRuntimeOverlay("a4", {
    aptPatch: {
      status: "rented",
      expectedAvailableDate: futureDate,
      updatedAt: { seconds: nowSec, nanoseconds: 0 },
    },
  });
  const telesalePins = snapMod.applyOverlayToMapPins(
    basePins,
    snapMod.getRuntimeOverlaySnapshot(),
  );
  const a2Unconfirmed = telesalePins.find((p) => p.id === "a2");
  const a4Upcoming = telesalePins.find((p) => p.id === "a4");
  assert.equal(a2Unconfirmed.manualUnconfirmed, true);
  assert.equal(a2Unconfirmed.statusTone, "unconfirmed");
  assert.equal(a2Unconfirmed.updatedAt, nowSec * 1000);
  assert.equal(a4Upcoming.expectedAvailableDate, futureDate);
  assert.equal(a4Upcoming.statusTone, "upcoming");

  // Clearing expectedAvailableDate with "" reverts upcoming rented pin back to plain rented (Gray)
  snapMod.patchApartmentRuntimeOverlay("a4", {
    aptPatch: {
      status: "rented",
      expectedAvailableDate: "",
      updatedAt: { seconds: nowSec + 10, nanoseconds: 0 },
    },
  });
  const clearedPins = snapMod.applyOverlayToMapPins(
    basePins,
    snapMod.getRuntimeOverlaySnapshot(),
  );
  const a4Cleared = clearedPins.find((p) => p.id === "a4");
  assert.equal(a4Cleared.expectedAvailableDate, undefined);
  assert.equal(a4Cleared.status, "rented");
  assert.equal(a4Cleared.statusTone, "rented");
  assert.equal(a4Cleared.updatedAt, (nowSec + 10) * 1000);
});

test("6. getApartments filter branches use getCachedPublicSearchPool instead of uncached getDocs", () => {
  const dataSrc = fs.readFileSync(path.join(rootDir, "src/lib/data.ts"), "utf8");
  const start = dataSrc.indexOf("const pool = await getCachedPublicSearchPool();", dataSrc.indexOf("if (searchPlan)"));
  const end = dataSrc.indexOf("const baseQuery = buildSortedQuery();");
  assert.ok(start > 0 && end > start, "Expected unified getApartments RAM pool branch in src/lib/data.ts");
  const slice = dataSrc.slice(start, end);
  assert.ok(!slice.includes("await getDocs("), "getApartments filter branches must not call uncached getDocs()");
  assert.ok(slice.includes("getCachedPublicSearchPool()"), "getApartments filter branch must read from getCachedPublicSearchPool()");
  assert.ok(dataSrc.includes("limit(300)"), "fallbackQueryAndFilter must be bounded with limit(300)");
});

test("7. PII safety: sanitizePublicApartmentFromRecord strips phone, adminNotes and exact address", () => {
  const snapMod = makeSnapshotMod();
  const raw = makeRecord("pii-1").apt;
  const safe = snapMod.sanitizePublicApartmentFromRecord(raw);
  assert.equal("landlordPhoneNumber" in safe, false);
  assert.equal("contactPhone" in safe, false);
  assert.equal("adminNotes" in safe, false);
  assert.equal("address" in safe, false);
  assert.equal("actualLandlordPhone" in safe, false);
  assert.equal("ownerPhone" in safe, false);
  assert.equal(safe.id, "pii-1");
  assert.equal(safe.district, "Cầu Giấy");
});

test("8. Stale in-flight p1 finishing after full_manual + p2 does not overwrite snapshot or prune post-manual overlay", async () => {
  const h = makeCacheHarness();
  const snapMod = makeSnapshotMod();
  snapMod.clearBaseSnapshotForTests();

  let nowMs = Date.now();
  let resolveP1;
  let resolveP2;

  const p1 = snapMod.loadApartmentBaseSnapshotSingleflight({
    reason: "cold_start_p1",
    now: () => nowMs,
    loader: () => new Promise((res) => { resolveP1 = res; }),
  });

  // Manual full cache clear happens while p1 is still in flight
  nowMs += 50;
  h.cacheMod.clearRamForScope("full_manual", false);
  // A fresh overlay patch lands after full_manual
  nowMs += 50;
  snapMod.patchApartmentRuntimeOverlay("post-manual", { aptPatch: { price: 8_888_888 } }, nowMs);

  // Start p2 after full_manual
  const p2 = snapMod.loadApartmentBaseSnapshotSingleflight({
    reason: "after_manual_p2",
    now: () => nowMs,
    loader: () => new Promise((res) => { resolveP2 = res; }),
  });

  // p2 resolves first with fresh data
  nowMs += 100;
  resolveP2({ docsRead: 1, privateDocsRead: 2, items: [makeRecord("fresh-p2")] });
  const res2 = await p2;
  assert.equal(res2.items[0].id, "fresh-p2");

  // p1 resolves late with stale data
  nowMs += 100;
  resolveP1({ docsRead: 1, privateDocsRead: 2, items: [makeRecord("stale-p1")] });
  await p1;

  // __hrBaseSnapshot MUST still hold p2's data, and post-manual overlay must NOT be pruned
  assert.equal(globalThis.__hrBaseSnapshot.items[0].id, "fresh-p2");
  assert.equal(snapMod.getRuntimeOverlaySnapshot().has("post-manual"), true);
});

test("9. forceRefresh p2 replaces inflight so p3 coalesces onto p2 and late p1 does not clear p2 inflight", async () => {
  const snapMod = makeSnapshotMod();
  snapMod.clearBaseSnapshotForTests();

  let loaderCalls = 0;
  let resolveP1;
  let resolveP2;

  const p1 = snapMod.loadApartmentBaseSnapshotSingleflight({
    reason: "p1",
    loader: () => {
      loaderCalls += 1;
      return new Promise((res) => { resolveP1 = res; });
    },
  });

  const p2 = snapMod.loadApartmentBaseSnapshotSingleflight({
    forceRefresh: true,
    reason: "p2_force",
    loader: () => {
      loaderCalls += 1;
      return new Promise((res) => { resolveP2 = res; });
    },
  });

  // p3 (non-force) must coalesce onto p2 without triggering a 3rd loader call
  const p3 = snapMod.loadApartmentBaseSnapshotSingleflight({
    reason: "p3_normal",
    loader: () => {
      loaderCalls += 1;
      return Promise.resolve({ docsRead: 0, privateDocsRead: 0, items: [] });
    },
  });

  assert.equal(loaderCalls, 2);

  // p1 completes late while p2 is still running
  resolveP1({ docsRead: 1, privateDocsRead: 2, items: [makeRecord("stale-p1")] });
  await p1;

  // p2's inflight pointer must still be intact
  assert.ok(globalThis.__hrBaseSnapshotInflight != null, "late p1 must not clear p2 inflight");

  // p4 arriving now still coalesces onto p2
  const p4 = snapMod.loadApartmentBaseSnapshotSingleflight({
    reason: "p4_normal",
    loader: () => {
      loaderCalls += 1;
      return Promise.resolve({ docsRead: 0, privateDocsRead: 0, items: [] });
    },
  });
  assert.equal(loaderCalls, 2);

  resolveP2({ docsRead: 1, privateDocsRead: 2, items: [makeRecord("fresh-p2")] });
  const [res2, res3, res4] = await Promise.all([p2, p3, p4]);
  assert.equal(res2.items[0].id, "fresh-p2");
  assert.equal(res3.items[0].id, "fresh-p2");
  assert.equal(res4.items[0].id, "fresh-p2");
  assert.equal(globalThis.__hrBaseSnapshot.items[0].id, "fresh-p2");
  assert.equal(globalThis.__hrBaseSnapshotInflight, null);
});
