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

function createNextServerMock() {
  class MockNextResponse {
    constructor(body, init = {}) {
      this._body = body;
      this.status = init.status ?? 200;
      this.headers = new Headers(init.headers || {});
    }
    async json() {
      return typeof this._body === "string"
        ? JSON.parse(this._body)
        : this._body;
    }
    static json(data, init = {}) {
      return new MockNextResponse(data, init);
    }
  }
  return {
    NextResponse: MockNextResponse,
    NextRequest: Request,
    after: (fn) => void Promise.resolve().then(fn),
  };
}

const DELETE_SENTINEL = Symbol("FieldValue.delete");
const SERVER_TS_SENTINEL = Symbol("FieldValue.serverTimestamp");

function makeIncrement(amount) {
  return { __increment: amount };
}

function makeRequest(url, { method = "GET", token = "token-admin", body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(url, {
    method,
    headers,
    body:
      body !== undefined
        ? typeof body === "string"
          ? body
          : JSON.stringify(body)
        : undefined,
  });
}

function makeBaseApartmentRecord(id, overrides = {}) {
  const { apt: aptOverrides, ...rest } = overrides;
  const district = aptOverrides?.district ?? "Cầu Giấy";
  const address = rest.address ?? `Số ${id} Đường Xuân Thủy, ${district}`;
  return {
    id,
    apt: {
      id,
      publicNumber: aptOverrides?.publicNumber ?? null,
      title: `Căn hộ ${id}`,
      sourceCode: `SRC-${id}`,
      category: "serviced_apartment",
      roomType: "studio",
      area: 32,
      district,
      price: 7.5,
      details: "Full nội thất",
      address,
      landlordPhoneNumber: "0912345678",
      imageUrls: [],
      status: "available",
      submissionStatus: "published",
      geo: null,
      createdAt: { seconds: 1700000000, nanoseconds: 0 },
      updatedAt: { seconds: 1700000100, nanoseconds: 0 },
      ...(aptOverrides || {}),
    },
    rawTitle: `Raw ${id}`,
    address,
    sourceCode: `SRC-${id}`,
    commission: "50%",
    landlordPhoneNumber: "0912345678",
    rawData: {},
    isPublished: true,
    isTelesaleEligible: true,
    ...rest,
  };
}

function createGeocodeHarness(options = {}) {
  const prevGoongKey = process.env.GOONG_API_KEY;
  const prevGeoapifyKey = process.env.GEOAPIFY_API_KEY;
  process.env.GOONG_API_KEY =
    options.goongApiKey !== undefined ? options.goongApiKey : "mock-goong-key";
  process.env.GEOAPIFY_API_KEY =
    options.geoapifyApiKey !== undefined ? options.geoapifyApiKey : "";

  const stats = {
    docReads: [],
    docWrites: [],
    apartmentBatchUpdates: [],
    contactBatchSets: [],
    batchCommits: 0,
    getAllCalls: [],
    baseLoaderCalls: 0,
    detectClusterCalls: 0,
    buildInternalIndexCalls: 0,
    revalidateCalls: [],
    geocode3TierCalls: [],
  };

  function cloneWithSentinels(value) {
    if (
      value === DELETE_SENTINEL ||
      value === SERVER_TS_SENTINEL ||
      typeof value !== "object" ||
      value === null
    ) {
      return value;
    }
    if (Array.isArray(value)) return value.map(cloneWithSentinels);
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = cloneWithSentinels(v);
    }
    return out;
  }

  const docs = new Map();
  for (const [k, v] of Object.entries(options.initialMetaDocs || {})) {
    docs.set(k, structuredClone(v));
  }

  const baseRecords = (options.records || []).map((r) => structuredClone(r));
  for (const rec of baseRecords) {
    docs.set(`apartments/${rec.id}`, {
      publicNumber: rec.apt.publicNumber,
      district: rec.apt.district,
      geo: rec.apt.geo ? structuredClone(rec.apt.geo) : null,
      updatedAt: structuredClone(rec.apt.updatedAt),
      status: rec.apt.status,
      submissionStatus: rec.apt.submissionStatus,
    });
    docs.set(`apartments/${rec.id}/private/contact`, {
      address: rec.address,
      landlordPhoneNumber: rec.landlordPhoneNumber,
      ...(rec.apt.geo ? { geo: structuredClone(rec.apt.geo) } : {}),
    });
  }

  function applyMergeSet(docPath, payload) {
    const existing = docs.get(docPath) ? structuredClone(docs.get(docPath)) : {};
    for (const [key, val] of Object.entries(payload)) {
      if (key === "entries" && val && typeof val === "object") {
        const nextEntries = {
          ...(existing.entries && typeof existing.entries === "object"
            ? existing.entries
            : {}),
        };
        for (const [eid, evalObj] of Object.entries(val)) {
          if (evalObj === DELETE_SENTINEL) {
            delete nextEntries[eid];
          } else {
            nextEntries[eid] = cloneWithSentinels(evalObj);
          }
        }
        existing.entries = nextEntries;
      } else if (val && typeof val === "object" && "__increment" in val) {
        existing[key] = (Number(existing[key]) || 0) + val.__increment;
      } else if (val === SERVER_TS_SENTINEL) {
        existing[key] = new Date().toISOString();
      } else if (val === DELETE_SENTINEL) {
        delete existing[key];
      } else {
        existing[key] = cloneWithSentinels(val);
      }
    }
    docs.set(docPath, existing);
  }

  const makeDocRef = (docPath) => ({
    path: docPath,
    id: docPath.split("/").pop(),
    async get() {
      stats.docReads.push(docPath);
      if (docPath === "users/admin-1") {
        return {
          exists: true,
          id: "admin-1",
          data: () => ({ role: "admin", email: "admin@test.local", disabled: false }),
        };
      }
      const data = docs.get(docPath);
      return {
        exists: Boolean(data),
        id: docPath.split("/").pop(),
        data: () => (data ? structuredClone(data) : undefined),
      };
    },
    async set(payload, setOpts) {
      stats.docWrites.push({ path: docPath, payload, setOpts });
      if (setOpts?.merge) {
        applyMergeSet(docPath, payload);
      } else {
        docs.set(docPath, structuredClone(payload));
      }
    },
    async update(payload) {
      stats.docWrites.push({ path: docPath, payload, op: "update" });
      applyMergeSet(docPath, payload);
    },
  });

  const adminDbMock = {
    doc: (docPath) => makeDocRef(docPath),
    collection: (name) => ({
      get: async () => {
        if (name !== "apartments") throw new Error(`Unexpected collection ${name}`);
        stats.baseLoaderCalls += 1;
        return {
          size: baseRecords.length,
          docs: baseRecords.map((rec) => ({
            id: rec.id,
            data: () => ({
              ...rec.apt,
              address: rec.address,
              sourceCode: rec.sourceCode,
              commission: rec.commission,
              landlordPhoneNumber: rec.landlordPhoneNumber,
            }),
          })),
        };
      },
    }),
    collectionGroup: () => ({
      get: async () => ({ docs: [] }),
    }),
    getAll: async (...refs) => {
      stats.getAllCalls.push(refs.map((r) => r.path));
      return refs.map((ref) => {
        const data = docs.get(ref.path);
        return {
          exists: Boolean(data),
          id: ref.id,
          ref,
          data: () => (data ? structuredClone(data) : undefined),
        };
      });
    },
    batch: () => {
      const ops = [];
      return {
        set: (ref, payload, setOpts) => {
          ops.push({
            type: "set",
            path: ref.path,
            payload: cloneWithSentinels(payload),
            setOpts,
          });
        },
        update: (ref, payload) => {
          ops.push({
            type: "update",
            path: ref.path,
            payload: cloneWithSentinels(payload),
          });
        },
        commit: async () => {
          stats.batchCommits += 1;
          for (const op of ops) {
            if (op.type === "set") {
              stats.contactBatchSets.push(op);
              if (op.setOpts?.merge) {
                applyMergeSet(op.path, op.payload);
              } else {
                docs.set(op.path, cloneWithSentinels(op.payload));
              }
            } else {
              stats.apartmentBatchUpdates.push(op);
              applyMergeSet(op.path, op.payload);
            }
          }
        },
      };
    },
  };

  const adminAuthMock = {
    verifyIdToken: async (token) => {
      if (token === "token-admin") return { uid: "admin-1", email: "admin@test.local" };
      throw new Error("Invalid token");
    },
  };

  const nextServerMock = createNextServerMock();
  const firestoreSdkMock = {
    FieldValue: {
      delete: () => DELETE_SENTINEL,
      increment: (n) => makeIncrement(n),
      serverTimestamp: () => SERVER_TS_SENTINEL,
    },
  };

  // Real modules wrapped with call counters so we prove zero redundant recomputations!
  const realHanoiGeo = loadTsModule("src/lib/hanoi-geo.ts");
  const instrumentedHanoiGeo = {
    ...realHanoiGeo,
    detectSuspectCoordClusters: (...args) => {
      stats.detectClusterCalls += 1;
      return realHanoiGeo.detectSuspectCoordClusters(...args);
    },
  };

  const realGoong = loadTsModule("src/lib/goong-geocoder.ts", {
    "./hanoi-geo": instrumentedHanoiGeo,
  });
  const instrumentedGoong = {
    ...realGoong,
    buildInternalGeoIndex: (...args) => {
      stats.buildInternalIndexCalls += 1;
      return realGoong.buildInternalGeoIndex(...args);
    },
    geocodeAddress3Tier: async (params) => {
      stats.geocode3TierCalls.push({
        apartmentId: params.apartmentId,
        rawAddress: params.rawAddress,
        district: params.district,
      });
      if (options.geocode3TierImpl) {
        return options.geocode3TierImpl(params);
      }
      return {
        found: false,
        geo: null,
        provider: null,
        apiCalls: 1,
        creditsSpent: 1,
        stoppedByLimit: false,
      };
    },
  };

  const piiServerMock = {
    fetchApartmentPrivateMapsServer: async () => ({
      contactMap: new Map(
        baseRecords.map((r) => [
          r.id,
          { address: r.address, landlordPhoneNumber: r.landlordPhoneNumber },
        ]),
      ),
      staffMap: new Map(
        baseRecords.map((r) => [
          r.id,
          { rawTitle: r.rawTitle, sourceCode: r.sourceCode, commission: r.commission },
        ]),
      ),
    }),
    fetchApartmentPrivateMapsByIdsServer: async () => {
      throw new Error("fetchApartmentPrivateMapsByIdsServer MUST NOT be called in geocode route!");
    },
  };

  const snapshotMod = loadTsModule("src/lib/apartment-snapshot.ts", {
    "next/server": nextServerMock,
    "@/firebase/admin-init": {
      adminDb: adminDbMock,
      adminStorage: null,
      adminStorageBucketName: "test-bucket",
    },
    "./apartment-pii-server": piiServerMock,
  });
  snapshotMod.clearBaseSnapshotForTests();

  const skippedServerMod = loadTsModule("src/lib/geocode-skipped-server.ts", {
    "firebase-admin/firestore": firestoreSdkMock,
    "@/firebase/admin-init": { adminDb: adminDbMock },
    "./apartment-snapshot": snapshotMod,
    "./hanoi-geo": instrumentedHanoiGeo,
    "./goong-geocoder": instrumentedGoong,
  });
  skippedServerMod.clearGeocodeServerCachesForTests();

  const cacheMock = {
    revalidateApartmentListings: async (ids, opts) => {
      stats.revalidateCalls.push({ ids, opts });
    },
  };

  const routeMod = loadTsModule("src/app/api/apartments/geocode/route.ts", {
    "next/server": nextServerMock,
    "firebase-admin/firestore": firestoreSdkMock,
    "@/firebase/admin-init": { adminAuth: adminAuthMock, adminDb: adminDbMock },
    "@/lib/apartment-snapshot": snapshotMod,
    "@/lib/apartment-cache": cacheMock,
    "@/lib/hanoi-geo": instrumentedHanoiGeo,
    "@/lib/goong-geocoder": instrumentedGoong,
    "@/lib/geocode-skipped-server": skippedServerMod,
  });

  return {
    routeMod,
    snapshotMod,
    skippedServerMod,
    realGoong,
    docs,
    stats,
    cleanup() {
      snapshotMod.clearBaseSnapshotForTests();
      skippedServerMod.clearGeocodeServerCachesForTests();
      if (prevGoongKey === undefined) delete process.env.GOONG_API_KEY;
      else process.env.GOONG_API_KEY = prevGoongKey;
      if (prevGeoapifyKey === undefined) delete process.env.GEOAPIFY_API_KEY;
      else process.env.GEOAPIFY_API_KEY = prevGeoapifyKey;
    },
  };
}

// =========================================================================
// TEST 1: Quận có > 100 căn khó (not_found + low_confidence + empty_address)
// vẫn quét thông suốt sang các căn mới phía sau mà không bị kẹt hay lặp lại.
// =========================================================================
test("1. District with >100 hard apartments (not_found + low_confidence + empty) flows cleanly past #100 without sticking or repeating", async () => {
  const records = [];
  // 1..70: not_found; 71..115: low_confidence (street); 116..120: empty_address; 121..150: valid exact!
  for (let i = 1; i <= 150; i += 1) {
    const id = `cg-${String(i).padStart(3, "0")}`;
    const isEmpty = i >= 116 && i <= 120;
    records.push(
      makeBaseApartmentRecord(id, {
        address: isEmpty ? "" : `Số ${i} Ngõ ${i} Xuân Thủy, Cầu Giấy`,
        apt: {
          publicNumber: 1000 + i,
          district: "Cầu Giấy",
          geo: null,
        },
      }),
    );
  }

  const h = createGeocodeHarness({
    records,
    geocode3TierImpl: async ({ apartmentId }) => {
      const idx = Number(apartmentId.replace("cg-", ""));
      if (idx <= 70) {
        return {
          found: false,
          geo: null,
          provider: null,
          apiCalls: 1,
          creditsSpent: 1,
          stoppedByLimit: false,
        };
      }
      if (idx <= 115) {
        // Low-confidence street level
        return {
          found: true,
          geo: {
            lat: Number((21.0361 + idx * 0.00001).toFixed(6)),
            lng: Number((105.7851 + idx * 0.00001).toFixed(6)),
            precision: "street",
            source: "goong",
            confidence: 0.45,
            matchedDistrict: "Cầu Giấy",
          },
          provider: "goong",
          apiCalls: 1,
          creditsSpent: 1,
          stoppedByLimit: false,
        };
      }
      // 121..150: high-confidence exact
      return {
        found: true,
        geo: {
          lat: Number((21.0375 + (idx - 120) * 0.00003).toFixed(6)),
          lng: Number((105.7885 + (idx - 120) * 0.00003).toFixed(6)),
          precision: "exact",
          source: "goong",
          confidence: 0.92,
          matchedDistrict: "Cầu Giấy",
        },
        provider: "goong",
        apiCalls: 1,
        creditsSpent: 1,
        stoppedByLimit: false,
      };
    },
  });

  try {
    // Initial GET: 150 unscanned, 0 skipped
    const get0 = await h.routeMod.GET(
      makeRequest("https://example.com/api/apartments/geocode?district=Cầu+Giấy"),
    );
    assert.equal(get0.status, 200);
    const data0 = await get0.json();
    assert.equal(data0.missingUnscannedCount, 150);
    assert.equal(data0.skippedGeoCount, 0);
    assert.equal(data0.missingItems.length, 150);
    assert.equal(data0.skippedItems.length, 0);

    // Batch 1 (100 units): processes cg-001..cg-100 (70 not_found + 30 low_confidence)
    const run1 = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "dry_run",
          district: "Cầu Giấy",
          mode: "missing_only",
          batchSize: 100,
        },
      }),
    );
    assert.equal(run1.status, 200);
    const r1 = await run1.json();
    assert.equal(r1.processedCount, 100);
    assert.equal(r1.notFoundCount, 70);
    assert.equal(r1.lowConfidenceCount, 30);
    assert.equal(r1.newlySkippedItems.length, 100);
    // Dry-run NEVER writes to apartments/* or apartments/*/private/contact
    assert.equal(h.stats.apartmentBatchUpdates.length, 0);
    assert.equal(h.stats.contactBatchSets.length, 0);

    // After Batch 1: GET immediately puts cg-001..cg-100 into skippedItems, and missingItems starts at cg-101!
    const get1 = await h.routeMod.GET(
      makeRequest("https://example.com/api/apartments/geocode?district=Cầu+Giấy"),
    );
    const data1 = await get1.json();
    assert.equal(data1.missingUnscannedCount, 50);
    assert.equal(data1.skippedGeoCount, 100);
    assert.equal(data1.missingItems[0].id, "cg-101");
    assert.equal(data1.missingItems[49].id, "cg-150");

    // Batch 2 (100 units): flows straight through cg-101..cg-150 with ZERO repeats of cg-001..cg-100!
    const run2 = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "dry_run",
          district: "Cầu Giấy",
          mode: "missing_only",
          batchSize: 100,
        },
      }),
    );
    assert.equal(run2.status, 200);
    const r2 = await run2.json();
    assert.equal(r2.processedCount, 50);
    const run2Ids = new Set(r2.items.map((i) => i.id));
    for (let i = 1; i <= 100; i += 1) {
      const oldId = `cg-${String(i).padStart(3, "0")}`;
      assert.equal(run2Ids.has(oldId), false, `Must NOT repeat ${oldId} in batch 2`);
    }
    // 15 low_confidence (101..115) + 5 empty_address (116..120) -> 20 newly skipped; 30 exact (121..150) ready!
    assert.equal(r2.newlySkippedItems.length, 20);
    const easyReady = r2.items.filter((i) => i.status === "ready" && !i.lowConfidence);
    assert.equal(easyReady.length, 30);

    // Phương án A: Admin confirms the 30 high-confidence items PLUS 1 explicitly ticked low-confidence item (cg-101)!
    const lowConfItem = r2.items.find((i) => i.id === "cg-101");
    assert.ok(lowConfItem && lowConfItem.lowConfidence);
    const applyRes = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "apply_confirmed",
          district: "Cầu Giấy",
          items: [
            ...easyReady.map((i) => ({ id: i.id, geo: i.newGeo })),
            { id: lowConfItem.id, geo: lowConfItem.newGeo },
          ],
        },
      }),
    );
    assert.equal(applyRes.status, 200);
    const applied = await applyRes.json();
    assert.equal(applied.appliedCount, 31);
    assert.equal(applied.appliedItems.length, 31);

    // Reopen GET: 0 unscanned, 119 skipped (120 minus explicitly confirmed cg-101!), 31 existing valid!
    const get2 = await h.routeMod.GET(
      makeRequest("https://example.com/api/apartments/geocode?district=Cầu+Giấy"),
    );
    const data2 = await get2.json();
    assert.equal(data2.missingUnscannedCount, 0);
    assert.equal(data2.skippedGeoCount, 119);
    assert.equal(data2.geocodedCount, 31);
    assert.equal(data2.missingItems.length, 0);
    assert.equal(data2.skippedItems.some((i) => i.id === "cg-101"), false);
    assert.equal(data2.existingItems.some((i) => i.id === "cg-101"), true);
    assert.equal(data2.existingItems.some((i) => i.id === "cg-150"), true);
  } finally {
    h.cleanup();
  }
});

// =========================================================================
// TEST 2: Căn vừa xác nhận biến mất ngay tại chỗ (UI reducer + modal source)
// và không xuất hiện lại thành thiếu tọa độ khi mở lại công cụ (kể cả sau 60p overlay TTL).
// =========================================================================
test("2. Confirmed items vanish immediately in-place and never reappear as missing on reopen (even after overlay TTL)", async () => {
  const queueMod = loadTsModule("src/lib/geocode-queue.ts");
  const initialStats = {
    totalApartments: 3,
    geocodedCount: 0,
    missingGeoCount: 3,
    missingUnscannedCount: 2,
    skippedGeoCount: 1,
    manualCount: 0,
    badGeoCount: 0,
    dateKey: "2026-12-26",
    usedCreditsToday: 5,
    dailyLimit: 2000,
    remainingCredits: 1995,
    districts: [
      {
        district: "Ba Đình",
        total: 3,
        missing: 3,
        missingUnscanned: 2,
        skipped: 1,
        valid: 0,
        manual: 0,
        bad: 0,
      },
    ],
    selectedDistrict: "Ba Đình",
    selectedSummary: {
      district: "Ba Đình",
      total: 3,
      missing: 3,
      missingUnscanned: 2,
      skipped: 1,
      valid: 0,
      manual: 0,
      bad: 0,
    },
    missingItems: [
      { id: "bd-1", publicNumber: 1, district: "Ba Đình", addressPreview: "10 Đội Cấn", hasRawAddress: true, primaryQuery: "" },
      { id: "bd-2", publicNumber: 2, district: "Ba Đình", addressPreview: "20 Kim Mã", hasRawAddress: true, primaryQuery: "" },
    ],
    skippedItems: [
      {
        id: "bd-3",
        publicNumber: 3,
        district: "Ba Đình",
        addressPreview: "30 Liễu Giai",
        hasRawAddress: true,
        reason: "low_confidence",
        attemptCount: 1,
        lastTriedAt: "2026-12-26T01:00:00Z",
        lastProvider: "goong",
        lastPrecision: "street",
        lastConfidence: 0.45,
        detail: null,
      },
    ],
    existingItems: [],
  };

  // In-place confirm of bd-1 (from missing) + bd-3 (from skipped)
  const nextStats = queueMod.applyConfirmedUpdatesToGeoStats(initialStats, [
    {
      id: "bd-1",
      publicNumber: 1,
      district: "Ba Đình",
      addressPreview: "10 Đội Cấn",
      geo: { lat: 21.0358, lng: 105.8172, precision: "exact", source: "goong", confidence: 0.92 },
    },
    {
      id: "bd-3",
      publicNumber: 3,
      district: "Ba Đình",
      addressPreview: "30 Liễu Giai",
      geo: { lat: 21.0332, lng: 105.8131, precision: "street", source: "goong", confidence: 0.45 },
    },
  ]);

  assert.equal(nextStats.geocodedCount, 2);
  assert.equal(nextStats.missingGeoCount, 1);
  assert.equal(nextStats.missingUnscannedCount, 1);
  assert.equal(nextStats.skippedGeoCount, 0);
  assert.deepEqual(nextStats.missingItems.map((i) => i.id), ["bd-2"]);
  assert.deepEqual(nextStats.skippedItems.map((i) => i.id), []);
  assert.deepEqual(nextStats.existingItems.map((i) => i.id).sort(), ["bd-1", "bd-3"]);
  assert.equal(nextStats.selectedSummary.missingUnscanned, 1);
  assert.equal(nextStats.selectedSummary.skipped, 0);
  assert.equal(nextStats.selectedSummary.valid, 2);

  // Verify modal source NEVER refetches geo stats or reloads admin apartments list inside handleGeoApplyConfirmed
  const modalSrc = fs.readFileSync(
    path.join(rootDir, "src/components/admin/admin-data-tools-modal.tsx"),
    "utf8",
  );
  const applyStart = modalSrc.indexOf("const handleGeoApplyConfirmed = async () =>");
  const applyEnd = modalSrc.indexOf("const handleRequeueSkipped = async");
  assert.ok(applyStart > 0 && applyEnd > applyStart);
  const applyBody = modalSrc.slice(applyStart, applyEnd);
  assert.ok(!applyBody.includes("loadGeoStats("), "handleGeoApplyConfirmed must NOT call loadGeoStats()");
  assert.ok(!applyBody.includes("onDataChanged"), "handleGeoApplyConfirmed must NOT call onDataChanged()");
  assert.ok(applyBody.includes("applyConfirmedUpdatesToGeoStats("));
  assert.ok(applyBody.includes("patchAdminBroadCacheItem("));
  assert.ok(modalSrc.includes("touchMapPinsCacheSyncedAt(0)"));

  // Server persistence: confirm bd-1, then expire RuntimeOverlay (>60 min) while 12h BaseSnapshot stays warm!
  const h = createGeocodeHarness({
    records: [
      makeBaseApartmentRecord("bd-1", {
        address: "Số 10 Đội Cấn, Ba Đình",
        apt: { publicNumber: 1, district: "Ba Đình", geo: null },
      }),
    ],
  });
  try {
    // Warm BaseSnapshot via GET
    const getBefore = await h.routeMod.GET(
      makeRequest("https://example.com/api/apartments/geocode?district=Ba+Đình"),
    );
    assert.equal((await getBefore.json()).missingItems.length, 1);

    // Apply confirmed geo
    const applyRes = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "apply_confirmed",
          district: "Ba Đình",
          items: [
            {
              id: "bd-1",
              geo: {
                lat: 21.0358,
                lng: 105.8172,
                precision: "exact",
                source: "goong",
                confidence: 0.92,
                matchedDistrict: "Ba Đình",
              },
            },
          ],
        },
      }),
    );
    assert.equal((await applyRes.json()).appliedCount, 1);

    // Simulate >61 minutes passing so RuntimeOverlay prunes every entry while 12h BaseSnapshot remains cached
    h.snapshotMod.pruneRuntimeOverlay(Date.now() + 65 * 60 * 1000);
    assert.equal(h.snapshotMod.getRuntimeOverlaySnapshot().size, 0);

    // Reopen GET: bd-1 MUST STILL be in existingItems, NEVER back in missingItems!
    const getAfter = await h.routeMod.GET(
      makeRequest("https://example.com/api/apartments/geocode?district=Ba+Đình"),
    );
    const dataAfter = await getAfter.json();
    assert.equal(dataAfter.missingItems.length, 0);
    assert.equal(dataAfter.existingItems.length, 1);
    assert.equal(dataAfter.existingItems[0].id, "bd-1");
    assert.equal(h.stats.baseLoaderCalls, 1, "Must keep using cached 12h BaseSnapshot (0 extra scans)");
  } finally {
    h.cleanup();
  }
});

// =========================================================================
// TEST 3: Căn Tạm bỏ qua tự quay lại hàng đợi mới khi đổi địa chỉ/quận;
// không đổi thì đứng yên cho tới khi chủ động quét lại; lỗi mạng/quota tạm thời KHÔNG đẩy vào Tạm bỏ qua.
// =========================================================================
test("3. Skipped auto-returns when address/district changes, stays skipped if unchanged, and transient/quota errors NEVER get skipped", async () => {
  const h = createGeocodeHarness({
    records: [
      makeBaseApartmentRecord("sk-1", {
        address: "Địa chỉ sai 999 ABC",
        apt: { publicNumber: 201, district: "Đống Đa", geo: null },
      }),
      makeBaseApartmentRecord("sk-2", {
        address: "Địa chỉ giữ nguyên 888 XYZ",
        apt: { publicNumber: 202, district: "Đống Đa", geo: null },
      }),
      makeBaseApartmentRecord("net-1", {
        address: "Số 15 Láng Hạ, Đống Đa",
        apt: { publicNumber: 203, district: "Đống Đa", geo: null },
      }),
      makeBaseApartmentRecord("limit-1", {
        address: "Số 25 Thái Hà, Đống Đa",
        apt: { publicNumber: 204, district: "Đống Đa", geo: null },
      }),
    ],
    geocode3TierImpl: async ({ apartmentId, rawAddress }) => {
      if (apartmentId === "sk-1" && rawAddress.includes("Chùa Bộc")) {
        return {
          found: true,
          geo: {
            lat: 21.0085,
            lng: 105.8268,
            precision: "exact",
            source: "goong",
            confidence: 0.92,
            matchedDistrict: "Đống Đa",
          },
          provider: "goong",
          apiCalls: 1,
          creditsSpent: 1,
          stoppedByLimit: false,
        };
      }
      if (apartmentId === "sk-1" || apartmentId === "sk-2") {
        return {
          found: false,
          geo: null,
          provider: null,
          apiCalls: 1,
          creditsSpent: 1,
          stoppedByLimit: false,
        };
      }
      if (apartmentId === "net-1") {
        return {
          found: false,
          geo: null,
          provider: null,
          apiCalls: 1,
          creditsSpent: 1,
          stoppedByLimit: false,
          transientError: true,
          timedOut: true,
          error: "Goong Maps phản hồi quá chậm (timeout).",
        };
      }
      // limit-1: Goong HTTP 429 / OVER_QUERY_LIMIT
      return {
        found: false,
        geo: null,
        provider: null,
        apiCalls: 1,
        creditsSpent: 1,
        stoppedByLimit: true,
        goongDisabledForBatch: true,
        transientError: true,
        error: "Goong trả về HTTP 429",
      };
    },
  });

  try {
    // 1. Run dry-run on sk-1 & sk-2 -> both deterministically not_found -> moved to Tạm bỏ qua
    const runHard = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "dry_run",
          district: "Đống Đa",
          mode: "missing_only",
          ids: ["sk-1", "sk-2"],
        },
      }),
    );
    const hardData = await runHard.json();
    assert.equal(hardData.newlySkippedItems.length, 2);

    // 2. Run dry-run on net-1 (timeout/network) and limit-1 (429 quota) -> MUST NOT be added to Tạm bỏ qua!
    const runTransient = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "dry_run",
          district: "Đống Đa",
          mode: "missing_only",
          ids: ["net-1", "limit-1"],
        },
      }),
    );
    const transData = await runTransient.json();
    assert.equal(transData.stoppedByLimit, true);
    assert.equal(transData.newlySkippedItems.length, 0, "Transient/quota errors must NEVER be skipped");

    // Verify GET: sk-1 & sk-2 in skippedItems; net-1 & limit-1 STILL in missingItems!
    const get1 = await h.routeMod.GET(
      makeRequest("https://example.com/api/apartments/geocode?district=Đống+Đa"),
    );
    const g1 = await get1.json();
    assert.deepEqual(g1.skippedItems.map((i) => i.id).sort(), ["sk-1", "sk-2"]);
    assert.deepEqual(g1.missingItems.map((i) => i.id).sort(), ["limit-1", "net-1"]);

    // 3. Address does NOT change on sk-2 -> running missing_only will NOT pick sk-2;
    //    Address DOES change on sk-1 -> sk-1 AUTOMATICALLY returns to missingItems!
    h.snapshotMod.patchApartmentRuntimeOverlay("sk-1", {
      privatePatch: { address: "Số 12 Chùa Bộc, Đống Đa" },
    });

    const get2 = await h.routeMod.GET(
      makeRequest("https://example.com/api/apartments/geocode?district=Đống+Đa"),
    );
    const g2 = await get2.json();
    assert.deepEqual(g2.skippedItems.map((i) => i.id), ["sk-2"]);
    assert.deepEqual(g2.missingItems.map((i) => i.id).sort(), ["limit-1", "net-1", "sk-1"]);

    // Run missing_only for sk-1 & sk-2 -> only sk-1 runs (and finds exact coord!), sk-2 stays untouched!
    const runRescan = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "dry_run",
          district: "Đống Đa",
          mode: "missing_only",
          ids: ["sk-1", "sk-2"],
        },
      }),
    );
    const rescanData = await runRescan.json();
    assert.deepEqual(rescanData.items.map((i) => i.id), ["sk-1"]);
    assert.equal(rescanData.items[0].status, "ready");
    assert.equal(rescanData.items[0].lowConfidence, false);

    // 4. Admin explicitly retries sk-2 via mode: "skipped_only"
    const runSkippedOnly = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "dry_run",
          district: "Đống Đa",
          mode: "skipped_only",
          batchSize: 10,
        },
      }),
    );
    const skippedOnlyData = await runSkippedOnly.json();
    assert.deepEqual(skippedOnlyData.items.map((i) => i.id), ["sk-2"]);

    // 5. Admin explicitly moves sk-2 back to Chưa quét mới via action: "requeue_skipped" (0 API calls)
    const reqRes = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "requeue_skipped",
          district: "Đống Đa",
          ids: ["sk-2"],
        },
      }),
    );
    const reqData = await reqRes.json();
    assert.deepEqual(reqData.requeuedIds, ["sk-2"]);

    const get3 = await h.routeMod.GET(
      makeRequest("https://example.com/api/apartments/geocode?district=Đống+Đa"),
    );
    const g3 = await get3.json();
    assert.equal(g3.skippedItems.length, 0);
    assert.ok(g3.missingItems.some((i) => i.id === "sk-2"));

    // 6. Direct test of geocodeAddress3Tier: Goong HTTP 429 & network errors preserve stoppedByLimit/transientError even without Geoapify key!
    const res429 = await h.realGoong.geocodeAddress3Tier({
      rawAddress: "Số 18 Ngõ 12 Đặng Thai Mai",
      district: "Tây Hồ",
      goongApiKey: "mock-key",
      geoapifyApiKey: "",
      maxCredits: 5,
      fetchImpl: async () => ({
        ok: false,
        status: 429,
        json: async () => ({ status: "OVER_QUERY_LIMIT" }),
      }),
    });
    assert.equal(res429.found, false);
    assert.equal(res429.stoppedByLimit, true, "Goong 429 without Geoapify must preserve stoppedByLimit=true");
    assert.equal(res429.transientError, true);

    // Query 1 returns 200 empty, Query 2 returns HTTP 503 -> must be transientError, NOT clean not_found!
    let callIdx = 0;
    const resPartial503 = await h.realGoong.geocodeAddress3Tier({
      rawAddress: "Số 18 Ngõ 12 Đặng Thai Mai",
      district: "Tây Hồ",
      goongApiKey: "mock-key",
      geoapifyApiKey: "",
      maxCredits: 5,
      fetchImpl: async () => {
        callIdx += 1;
        if (callIdx === 1) {
          return { ok: true, status: 200, json: async () => ({ status: "OK", results: [] }) };
        }
        return { ok: false, status: 503, json: async () => ({}) };
      },
    });
    assert.equal(resPartial503.found, false);
    assert.equal(resPartial503.transientError, true, "Partial 503 after 200 empty must remain transientError=true");
  } finally {
    h.cleanup();
  }
});

// =========================================================================
// TEST 4: Căn ghim tay nguyên vẹn, 0 đọc thừa & 0 tính cụm/index lặp lại qua 10 lượt nhỏ,
// 0 đổi updatedAt/chỉ mục công khai/sitemap, 0 rò rỉ nội bộ ra public & ops-sync.
// =========================================================================
test("4. Manual pins intact, zero redundant reads/cluster/index builds across 10 chunks, zero public/updatedAt mutation, zero PII/internal leaks", async () => {
  const records = [
    // Manual-pinned apartment (MUST NEVER be touched!)
    makeBaseApartmentRecord("manual-1", {
      address: "Số 1 Hoàng Diệu, Ba Đình",
      apt: {
        publicNumber: 1,
        district: "Ba Đình",
        geo: { lat: 21.0365, lng: 105.8398, precision: "exact", source: "manual" },
      },
    }),
    // Existing donor in same building for Tier-0 internal inherit (0 API calls)
    makeBaseApartmentRecord("donor-1", {
      address: "Số 55 Ngõ 12 Đào Tấn, Ba Đình",
      apt: {
        publicNumber: 2,
        district: "Ba Đình",
        geo: { lat: 21.0335, lng: 105.8082, precision: "exact", source: "goong", confidence: 0.94 },
      },
    }),
  ];
  // 100 missing apartments across 10 chunks of 10
  for (let i = 1; i <= 100; i += 1) {
    const id = `m-${String(i).padStart(3, "0")}`;
    records.push(
      makeBaseApartmentRecord(id, {
        address:
          i === 1
            ? "P.402 Số 55 Ngõ 12 Đào Tấn, Ba Đình" // inherits from donor-1 (0 API calls!)
            : `Số ${100 + i} Đội Cấn, Ba Đình`,
        apt: { publicNumber: 100 + i, district: "Ba Đình", geo: null },
      }),
    );
  }

  const h = createGeocodeHarness({
    records,
    geocode3TierImpl: async ({ apartmentId }) => {
      const idx = Number(apartmentId.replace("m-", ""));
      return {
        found: true,
        geo: {
          lat: Number((21.0351 + idx * 0.00001).toFixed(6)),
          lng: Number((105.8161 + idx * 0.00001).toFixed(6)),
          precision: "exact",
          source: "goong",
          confidence: 0.91,
          matchedDistrict: "Ba Đình",
        },
        provider: "goong",
        apiCalls: 1,
        creditsSpent: 1,
        stoppedByLimit: false,
      };
    },
  });

  try {
    // 1. Open tool (GET)
    const getRes = await h.routeMod.GET(
      makeRequest("https://example.com/api/apartments/geocode?district=Ba+Đình"),
    );
    assert.equal(getRes.status, 200);
    assert.equal(h.stats.detectClusterCalls, 1);
    assert.equal(h.stats.buildInternalIndexCalls, 0, "GET must NOT eagerly build internalGeoIndex");

    // 2. Run 10 sequential dry-run chunks (100 units total)
    const readyToApply = [];
    for (let c = 0; c < 10; c += 1) {
      const chunkIds = Array.from({ length: 10 }, (_, k) => {
        const num = c * 10 + k + 1;
        return `m-${String(num).padStart(3, "0")}`;
      });
      // Also sneak manual-1 into chunk 0 to prove manual pin is strictly excluded!
      if (c === 0) chunkIds.push("manual-1");

      const chunkRes = await h.routeMod.POST(
        makeRequest("https://example.com/api/apartments/geocode", {
          method: "POST",
          body: {
            action: "dry_run",
            district: "Ba Đình",
            mode: "missing_only",
            batchSize: chunkIds.length,
            ids: chunkIds,
          },
        }),
      );
      assert.equal(chunkRes.status, 200);
      const body = await chunkRes.json();
      assert.equal(body.items.some((i) => i.id === "manual-1"), false, "Manual pin must be excluded from dry-run");
      if (c === 0) {
        const inherited = body.items.find((i) => i.id === "m-001");
        assert.equal(inherited.provider, "internal_inherit");
        assert.equal(inherited.apiCalls, 0);
      }
      readyToApply.push(...body.items.filter((i) => i.status === "ready"));
    }

    // Proof of ZERO redundant reads & recomputations across GET + 10 chunks!
    assert.equal(h.stats.baseLoaderCalls, 1, "BaseSnapshot loaded once");
    assert.equal(h.stats.detectClusterCalls, 1, "Suspect clusters computed ONCE across GET + 10 chunks");
    assert.equal(h.stats.buildInternalIndexCalls, 1, "Internal geo index built ONCE across 10 chunks");
    const skippedDocReads = h.stats.docReads.filter((p) => p === "system_meta/geocode_skipped_v1");
    assert.equal(skippedDocReads.length, 1, "geocode_skipped_v1 read ONCE across GET + 10 chunks");
    const quotaDocReads = h.stats.docReads.filter((p) => p.startsWith("system_meta/geocode_quota_"));
    assert.equal(quotaDocReads.length, 1, "geocode_quota read ONCE across GET + 10 chunks");

    // Proof that route.ts does not import or call fetchApartmentPrivateMapsByIdsServer
    const routeSrc = fs.readFileSync(
      path.join(rootDir, "src/app/api/apartments/geocode/route.ts"),
      "utf8",
    );
    assert.ok(!routeSrc.includes("fetchApartmentPrivateMapsByIdsServer"));

    // 3. Attempt apply_confirmed including manual-1 + m-001:
    //    manual-1 MUST be skipped_manual, m-001 writes geo to private/contact (merge) & deletes legacy root geo (no updatedAt!), scope ONLY "map_pins"!
    const origManual = structuredClone(h.docs.get("apartments/manual-1"));
    const origManualContact = structuredClone(h.docs.get("apartments/manual-1/private/contact"));
    const origM1UpdatedAt = structuredClone(h.docs.get("apartments/m-001").updatedAt);
    const applyRes = await h.routeMod.POST(
      makeRequest("https://example.com/api/apartments/geocode", {
        method: "POST",
        body: {
          action: "apply_confirmed",
          district: "Ba Đình",
          items: [
            {
              id: "manual-1",
              geo: { lat: 21.031, lng: 105.812, precision: "exact", source: "goong" },
            },
            {
              id: "m-001",
              geo: readyToApply[0].newGeo,
            },
          ],
        },
      }),
    );
    const applyBody = await applyRes.json();
    assert.equal(applyBody.appliedCount, 1);
    assert.equal(applyBody.skippedManualCount, 1);
    assert.deepEqual(h.docs.get("apartments/manual-1"), origManual, "Manual pin root must remain 100% untouched");
    assert.deepEqual(h.docs.get("apartments/manual-1/private/contact"), origManualContact, "Manual pin private/contact must remain 100% untouched");

    // Verify interleaved [aptRef, contactRef] getAll pairs
    assert.deepEqual(h.stats.getAllCalls, [
      [
        "apartments/manual-1",
        "apartments/manual-1/private/contact",
        "apartments/m-001",
        "apartments/m-001/private/contact",
      ],
    ]);

    // Check private/contact geo write via batch.set(..., { merge: true }) and legacy root geo deletion via FieldValue.delete()
    assert.equal(h.stats.contactBatchSets.length, 1);
    assert.equal(h.stats.contactBatchSets[0].path, "apartments/m-001/private/contact");
    assert.deepEqual(h.stats.contactBatchSets[0].setOpts, { merge: true });
    assert.deepEqual(Object.keys(h.stats.contactBatchSets[0].payload), ["geo"]);
    assert.equal(h.docs.get("apartments/m-001/private/contact").geo.lat, Number(readyToApply[0].newGeo.lat.toFixed(6)));
    assert.equal(h.docs.get("apartments/m-001/private/contact").geo.lng, Number(readyToApply[0].newGeo.lng.toFixed(6)));
    assert.equal(h.docs.get("apartments/m-001/private/contact").address, "P.402 Số 55 Ngõ 12 Đào Tấn, Ba Đình");

    assert.equal(h.stats.apartmentBatchUpdates.length, 1);
    assert.deepEqual(Object.keys(h.stats.apartmentBatchUpdates[0].payload), ["geo"]);
    assert.equal("geo" in h.docs.get("apartments/m-001"), false, "Legacy root geo must be deleted");
    assert.deepEqual(
      h.docs.get("apartments/m-001").updatedAt,
      origM1UpdatedAt,
      "Public updatedAt must NEVER change when saving geo",
    );

    // Check revalidation scope: ONLY map_pins with ramPatched: true (no public_listing / sitemap rebuild!)
    assert.equal(h.stats.revalidateCalls.length, 1);
    assert.deepEqual(h.stats.revalidateCalls[0].opts, {
      scope: "map_pins",
      ramPatched: true,
    });

    // 4. Verify zero leak of internal geocode skip metadata in public mappers, PublicIndex, and Ops Sync!
    const mapperMod = loadTsModule("src/lib/apartment-mapper.ts");
    const opsMod = loadTsModule("src/lib/ops-sync-server.ts", {
      "@/firebase/admin-init": { adminDb: {} },
      "@/lib/apartment-snapshot": h.snapshotMod,
    });

    const sampleApt = makeBaseApartmentRecord("leak-check", {
      address: "Số 99 Ngách 12 Đội Cấn, Ba Đình",
      apt: {
        publicNumber: 999,
        district: "Ba Đình",
        geo: {
          lat: 21.0355,
          lng: 105.8189,
          precision: "exact",
          source: "goong",
          queryUsed: "99 Ngo 12 Doi Can",
        },
      },
    });
    const pubApt = mapperMod.toPublicApartment(sampleApt.apt);
    const cardApt = mapperMod.toApartmentCardPayload(sampleApt.apt);
    const pubIdx = h.snapshotMod.buildPublicIndexItemFromRaw(
      "leak-check",
      sampleApt.apt,
      sampleApt.address,
    );
    const opsListing = opsMod.mapPublicIndexItemToOpsListing(pubIdx);

    const combinedSerialized = JSON.stringify({ pubApt, cardApt, pubIdx, opsListing });
    for (const secretToken of ["geocode_skipped", "skipReason", "addressFingerprint", "21.0355", "105.8189", "Số 99"]) {
      assert.equal(
        combinedSerialized.includes(secretToken),
        false,
        `Internal token leaked into public/ops output: ${secretToken}`,
      );
    }

    // Verify system_meta/geocode_skipped_v1 never stores raw address text
    const skippedQueueMod = loadTsModule("src/lib/geocode-queue.ts");
    const fp = skippedQueueMod.buildGeocodeAddressFingerprint(
      "Số 99 Ngách 12 Đội Cấn",
      "Ba Đình",
    );
    assert.match(fp, /^[0-9a-f]{32}$/);
    assert.equal(fp.includes("99"), false);
  } finally {
    h.cleanup();
  }
});
