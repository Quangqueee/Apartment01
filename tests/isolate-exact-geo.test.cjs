const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./load-typescript.cjs");

const DELETE_SENTINEL = Object.freeze({ __sentinel: "DELETE_FIELD" });
const SERVER_TS_SENTINEL = Object.freeze({ __sentinel: "SERVER_TIMESTAMP" });

const EXACT_GEO_TAY_HO = {
  lat: 21.06412,
  lng: 105.82634,
  precision: "exact",
  source: "manual",
  updatedAt: "2026-12-27T10:00:00.000Z",
};

const EXACT_GEO_BA_DINH = {
  lat: 21.03521,
  lng: 105.81845,
  precision: "exact",
  source: "goong",
  queryUsed: "18 Doi Can, Ba Dinh",
  updatedAt: "2026-12-27T11:00:00.000Z",
};

const LEGACY_GEO_TAY_HO = {
  lat: 21.0635,
  lng: 105.8251,
  precision: "street",
  source: "geoapify",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

function makeNextResponseStub() {
  return {
    NextResponse: {
      json: (body, options = {}) => {
        const headers = new Map(
          Object.entries(options.headers || {}).map(([k, v]) => [
            k.toLowerCase(),
            String(v),
          ]),
        );
        return {
          status: options.status || 200,
          headers: {
            get: (k) => headers.get(String(k).toLowerCase()) ?? null,
          },
          json: async () => body,
        };
      },
    },
  };
}

function makeRequest(url, { token, body } = {}) {
  const headers = new Map();
  if (token) headers.set("authorization", `Bearer ${token}`);
  return {
    url,
    nextUrl: new URL(url),
    headers: {
      get: (name) => headers.get(String(name).toLowerCase()) ?? null,
    },
    json: async () => body,
  };
}

function applyDeleteAndMerge(existing, patch, { merge }) {
  const base = merge && existing ? { ...existing } : {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (v === DELETE_SENTINEL) {
      delete base[k];
    } else {
      base[k] = v;
    }
  }
  return base;
}

function makeInMemoryAdminDb(initialDocs = {}) {
  const store = new Map(
    Object.entries(initialDocs).map(([p, data]) => [p, { ...data }]),
  );
  const readCounts = new Map();
  const batchCommits = [];

  const bumpRead = (docPath) => {
    readCounts.set(docPath, (readCounts.get(docPath) || 0) + 1);
  };

  const makeDocRef = (docPath) => {
    const parts = docPath.split("/");
    const id = parts[parts.length - 1];
    const parentColId = parts[parts.length - 2];
    const grandParentId = parts[parts.length - 3];
    const greatGrandColId = parts[parts.length - 4];

    return {
      id,
      path: docPath,
      parent: {
        id: parentColId,
        parent: grandParentId
          ? {
              id: grandParentId,
              parent: greatGrandColId ? { id: greatGrandColId } : null,
            }
          : null,
      },
      get: async () => {
        bumpRead(docPath);
        const data = store.get(docPath);
        return {
          id,
          ref: makeDocRef(docPath),
          exists: data !== undefined,
          data: () => (data !== undefined ? { ...data } : undefined),
        };
      },
      update: async (patch) => {
        const cur = store.get(docPath);
        if (!cur) throw new Error(`Missing doc for update: ${docPath}`);
        store.set(docPath, applyDeleteAndMerge(cur, patch, { merge: true }));
      },
      set: async (data, opts = {}) => {
        const cur = store.get(docPath);
        store.set(docPath, applyDeleteAndMerge(cur, data, { merge: Boolean(opts.merge) }));
      },
    };
  };

  const adminDb = {
    store,
    readCounts,
    batchCommits,
    doc: (docPath) => makeDocRef(docPath),
    collection: (colName) => ({
      doc: (docId) => makeDocRef(`${colName}/${docId}`),
      get: async () => {
        bumpRead(`collection:${colName}`);
        const docs = [];
        for (const [docPath, data] of store.entries()) {
          const parts = docPath.split("/");
          if (parts.length === 2 && parts[0] === colName) {
            docs.push({
              id: parts[1],
              ref: makeDocRef(docPath),
              exists: true,
              data: () => ({ ...data }),
            });
          }
        }
        return { size: docs.length, docs };
      },
      where: (field, op, value) => ({
        limit: () => ({
          get: async () => {
            bumpRead(`query:${colName}:${field}==${value}`);
            const docs = [];
            for (const [docPath, data] of store.entries()) {
              const parts = docPath.split("/");
              if (parts.length === 2 && parts[0] === colName && op === "==" && data[field] === value) {
                docs.push({
                  id: parts[1],
                  ref: makeDocRef(docPath),
                  exists: true,
                  data: () => ({ ...data }),
                });
              }
            }
            return { size: docs.length, docs };
          },
        }),
      }),
    }),
    collectionGroup: (groupName) => ({
      get: async () => {
        bumpRead(`collectionGroup:${groupName}`);
        const docs = [];
        for (const [docPath, data] of store.entries()) {
          const parts = docPath.split("/");
          if (parts.length === 4 && parts[2] === groupName) {
            docs.push({
              id: parts[3],
              ref: makeDocRef(docPath),
              exists: true,
              data: () => ({ ...data }),
            });
          }
        }
        return { size: docs.length, docs };
      },
    }),
    getAll: async (...refs) => Promise.all(refs.map((r) => r.get())),
    batch: () => {
      const ops = [];
      return {
        set: (ref, data, opts = {}) => {
          ops.push({ type: "set", path: ref.path, data, opts });
        },
        update: (ref, data) => {
          ops.push({ type: "update", path: ref.path, data });
        },
        commit: async () => {
          batchCommits.push([...ops]);
          for (const op of ops) {
            if (op.type === "set") {
              const cur = store.get(op.path);
              store.set(
                op.path,
                applyDeleteAndMerge(cur, op.data, { merge: Boolean(op.opts?.merge) }),
              );
            } else if (op.type === "update") {
              const cur = store.get(op.path);
              if (!cur) throw new Error(`Missing doc for batch.update: ${op.path}`);
              store.set(op.path, applyDeleteAndMerge(cur, op.data, { merge: true }));
            }
          }
        },
      };
    },
    runTransaction: async (fn) => {
      const staged = [];
      const tx = {
        get: (ref) => ref.get(),
        create: (ref, data) => {
          if (store.has(ref.path)) throw new Error(`Already exists: ${ref.path}`);
          staged.push({ type: "create", path: ref.path, data });
        },
        set: (ref, data, opts = {}) => {
          staged.push({ type: "set", path: ref.path, data, opts });
        },
        update: (ref, data) => {
          staged.push({ type: "update", path: ref.path, data });
        },
      };
      const result = await fn(tx);
      for (const op of staged) {
        if (op.type === "create") {
          store.set(op.path, { ...op.data });
        } else if (op.type === "set") {
          const cur = store.get(op.path);
          store.set(
            op.path,
            applyDeleteAndMerge(cur, op.data, { merge: Boolean(op.opts?.merge) }),
          );
        } else if (op.type === "update") {
          const cur = store.get(op.path);
          store.set(op.path, applyDeleteAndMerge(cur, op.data, { merge: true }));
        }
      }
      return result;
    },
  };

  return adminDb;
}

test("apartment-pii: geo is in ROOT_PII_FORBIDDEN_FIELDS, routed to contactDoc, and dual-read prioritizes contact.geo ?? root.geo", () => {
  const {
    ROOT_PII_FORBIDDEN_FIELDS,
    splitApartmentWritePayload,
    mergeApartmentPrivateDocs,
  } = load("src/lib/apartment-pii.ts");

  assert.equal(ROOT_PII_FORBIDDEN_FIELDS.includes("geo"), true);

  // 1. splitApartmentWritePayload removes geo from publicDoc and puts it in contactDoc
  const splitWithGeo = splitApartmentWritePayload(
    {
      title: "Studio Đặng Thai Mai",
      district: "Tây Hồ",
      roomType: "studio",
      area: 40,
      price: 10,
      address: "Số 18 Ngõ 12 Đặng Thai Mai",
      landlordPhoneNumber: "0912345678",
      sourceCode: "HN-00101",
      inventorySheetUrl: "https://docs.google.com/spreadsheets/d/abc123/edit",
      details: "Full đồ",
      geo: EXACT_GEO_TAY_HO,
    },
    { publicNumber: 101 },
  );
  assert.equal("geo" in splitWithGeo.publicDoc, false, "publicDoc must never contain geo");
  assert.equal("geo" in splitWithGeo.staffDoc, false, "staffDoc must not contain geo");
  assert.deepEqual(splitWithGeo.contactDoc.geo, EXACT_GEO_TAY_HO);
  assert.equal(splitWithGeo.contactDoc.landlordPhoneNumber, "0912345678");
  assert.equal(splitWithGeo.contactDoc.address, "Số 18 Ngõ 12 Đặng Thai Mai");

  // When geo is undefined or null, contactDoc omits geo key (so merge:true preserves existing)
  const splitNoGeo = splitApartmentWritePayload({
    title: "Studio Đặng Thai Mai",
    district: "Tây Hồ",
    roomType: "studio",
    area: 40,
    price: 10,
    address: "Số 18 Ngõ 12 Đặng Thai Mai",
    details: "Full đồ",
  });
  assert.equal("geo" in splitNoGeo.publicDoc, false);
  assert.equal("geo" in splitNoGeo.contactDoc, false);

  // 2. mergeApartmentPrivateDocs dual-read covers new, dual, legacy, and empty docs
  const basePublic = { id: "apt-1", title: "Studio", district: "Tây Hồ" };

  // New doc: only contact.geo
  const mergedNew = mergeApartmentPrivateDocs(basePublic, { geo: EXACT_GEO_TAY_HO }, null);
  assert.deepEqual(mergedNew.geo, EXACT_GEO_TAY_HO);

  // Dual doc: contact.geo overrides stale root.geo
  const mergedDual = mergeApartmentPrivateDocs(
    { ...basePublic, geo: LEGACY_GEO_TAY_HO },
    { geo: EXACT_GEO_TAY_HO },
    null,
  );
  assert.deepEqual(mergedDual.geo, EXACT_GEO_TAY_HO);

  // Legacy doc: only root.geo
  const mergedLegacy = mergeApartmentPrivateDocs(
    { ...basePublic, geo: LEGACY_GEO_TAY_HO },
    { address: "Số 18 Đặng Thai Mai" },
    null,
  );
  assert.deepEqual(mergedLegacy.geo, LEGACY_GEO_TAY_HO);

  // Neither contact.geo nor root.geo
  const mergedNone = mergeApartmentPrivateDocs(basePublic, { address: "Số 18 Đặng Thai Mai" }, null);
  assert.equal("geo" in mergedNone, false);
});

test("POST /api/apartments/create stores geo ONLY in private/contact and omits geo from root doc", async () => {
  const reqUuid = "11111111-1111-4111-8111-111111111111";
  const adminDb = makeInMemoryAdminDb({
    "users/admin-1": { role: "admin", disabled: false },
    "listingCounters/apartments": { last: 500 },
  });

  let cachedPatched = null;
  let upsertedBase = null;

  const createRoute = load("src/app/api/apartments/create/route.ts", {
    "next/server": makeNextResponseStub(),
    "firebase-admin/firestore": {
      FieldValue: {
        serverTimestamp: () => SERVER_TS_SENTINEL,
        delete: () => DELETE_SENTINEL,
      },
    },
    "@/firebase/admin-init": {
      adminAuth: { verifyIdToken: async () => ({ uid: "admin-1" }) },
      adminDb,
    },
    "@/lib/apartment-snapshot": {
      patchCachedApartments: (items) => {
        cachedPatched = items;
      },
      upsertBaseSnapshotRecordInPlace: (rec) => {
        upsertedBase = rec;
      },
    },
    "@/lib/apartment-cache": {
      revalidateApartmentListings: async () => {},
    },
    "@/lib/duplicate-candidates-cache": {
      toDuplicateLiteCandidate: (id, data) => ({ id, ...data }),
      upsertDuplicateCandidateInCache: () => {},
    },
    "@/lib/partner-sync-server": {
      scheduleApartmentPartnerSyncInBackground: () => ({ status: "skipped" }),
    },
  });

  const res = await createRoute.POST(
    makeRequest("http://localhost/api/apartments/create", {
      token: "valid-token",
      body: {
        kind: "admin",
        requestId: reqUuid,
        data: {
          title: "Studio 40m² Đặng Thai Mai",
          sourceCode: "HN-00501",
          category: "serviced_apartment",
          roomType: "studio",
          district: "Tây Hồ",
          area: 40,
          price: 11,
          details: "Full đồ ban công",
          address: "Số 18 Ngõ 12 Đặng Thai Mai",
          landlordPhoneNumber: "0912345678",
          inventorySheetUrl: "https://docs.google.com/spreadsheets/d/abc123/edit",
          imageUrls: ["https://cdn.example.com/1.jpg"],
          geo: {
            lat: EXACT_GEO_TAY_HO.lat,
            lng: EXACT_GEO_TAY_HO.lng,
            precision: "exact",
          },
        },
      },
    }),
  );

  assert.equal(res.status, 200);
  const rootDoc = adminDb.store.get(`apartments/${reqUuid}`);
  const contactDoc = adminDb.store.get(`apartments/${reqUuid}/private/contact`);

  assert.ok(rootDoc, "root apartment doc created");
  assert.ok(contactDoc, "private/contact doc created");
  assert.equal("geo" in rootDoc, false, "root doc must NOT contain exact geo");
  assert.equal(contactDoc.geo.lat, EXACT_GEO_TAY_HO.lat);
  assert.equal(contactDoc.geo.lng, EXACT_GEO_TAY_HO.lng);
  assert.equal(contactDoc.geo.source, "manual");
  assert.equal(contactDoc.landlordPhoneNumber, "0912345678");
  assert.equal(contactDoc.inventorySheetUrl, "https://docs.google.com/spreadsheets/d/abc123/edit");
  assert.ok(cachedPatched?.[0]?.aptPatch?.geo, "RAM patch retains geo for internal map");
  assert.ok(upsertedBase?.apt?.geo, "BaseSnapshot upsert retains geo for internal map");
});

test("saveAdminApartmentClient writes geo to private/contact, deletes root.geo, preserves existing PII, migrates legacy root.geo, and handles geo:null safely", async () => {
  const store = new Map([
    [
      "apartments/apt-new",
      {
        title: "Studio Tây Hồ",
        district: "Tây Hồ",
        publicNumber: 201,
      },
    ],
    [
      "apartments/apt-new/private/contact",
      {
        address: "Số 18 Đặng Thai Mai",
        landlordPhoneNumber: "0912345678",
        inventorySheetUrl: "https://docs.google.com/spreadsheets/d/sheet1/edit",
        geo: EXACT_GEO_TAY_HO,
      },
    ],
    [
      "apartments/apt-legacy",
      {
        title: "Studio cũ",
        district: "Tây Hồ",
        publicNumber: 202,
        geo: LEGACY_GEO_TAY_HO,
      },
    ],
    [
      "apartments/apt-legacy/private/contact",
      {
        address: "Số 9 Xuân Diệu",
        landlordPhoneNumber: "0988776655",
      },
    ],
    [
      "apartments/apt-no-contact",
      {
        title: "Studio chưa có contact doc",
        district: "Ba Đình",
        publicNumber: 203,
        geo: EXACT_GEO_BA_DINH,
      },
    ],
  ]);

  const recordedOps = [];
  const getDocCalls = [];

  const mockFirestore = {
    collection: () => ({}),
    doc: (_db, ...segments) => ({ path: segments.join("/") }),
    deleteField: () => DELETE_SENTINEL,
    serverTimestamp: () => SERVER_TS_SENTINEL,
    Timestamp: { now: () => ({ seconds: 1000, nanoseconds: 0 }) },
    getDoc: async (ref) => {
      getDocCalls.push(ref.path);
      const data = store.get(ref.path);
      return {
        exists: () => data !== undefined,
        data: () => (data !== undefined ? { ...data } : undefined),
      };
    },
    getDocs: async () => ({ docs: [] }),
    deleteDoc: async () => {},
    updateDoc: async () => {},
    writeBatch: () => {
      const ops = [];
      return {
        update: (ref, data) => ops.push({ type: "update", path: ref.path, data }),
        set: (ref, data, opts) => ops.push({ type: "set", path: ref.path, data, opts }),
        commit: async () => {
          recordedOps.push([...ops]);
          for (const op of ops) {
            const cur = store.get(op.path);
            if (op.type === "update" && !cur) {
              throw new Error(`Batch update missing doc: ${op.path}`);
            }
            store.set(
              op.path,
              applyDeleteAndMerge(cur, op.data, { merge: op.type === "update" || Boolean(op.opts?.merge) }),
            );
          }
        },
      };
    },
  };

  const writeClient = load("src/lib/apartments-write-client.ts", {
    "firebase/firestore": mockFirestore,
    "firebase/storage": { deleteObject: async () => {}, ref: () => ({}) },
    "@/firebase": { auth: { currentUser: null }, db: {}, storage: {} },
    "@/lib/notifications": { notifyAdmins: async () => {} },
  });

  const baseForm = {
    title: "Studio Tây Hồ",
    sourceCode: "HN-00201",
    category: "serviced_apartment",
    roomType: "studio",
    district: "Tây Hồ",
    area: 42,
    price: 12,
    details: "Full nội thất",
    address: "Số 18 Đặng Thai Mai",
    landlordPhoneNumber: "0912345678",
    imageUrls: ["https://cdn.example.com/1.jpg"],
  };

  // Case A: input.geo === undefined on migrated doc -> preserves contact.geo, no geo key in contactWritePayload, 0 contact reads
  getDocCalls.length = 0;
  await writeClient.saveAdminApartmentClient({ ...baseForm }, "apt-new");
  assert.deepEqual(getDocCalls, ["apartments/apt-new"], "Should not read private/contact when root.geo is already absent");
  const opsA = recordedOps[recordedOps.length - 1];
  const rootOpA = opsA.find((o) => o.path === "apartments/apt-new");
  const contactOpA = opsA.find((o) => o.path === "apartments/apt-new/private/contact");
  assert.equal(rootOpA.data.geo, DELETE_SENTINEL);
  assert.equal("geo" in contactOpA.data, false, "contact payload must omit geo key when input.geo is undefined");
  assert.equal(contactOpA.opts?.merge, true);
  assert.deepEqual(store.get("apartments/apt-new/private/contact").geo, EXACT_GEO_TAY_HO);
  assert.equal(
    store.get("apartments/apt-new/private/contact").inventorySheetUrl,
    "https://docs.google.com/spreadsheets/d/sheet1/edit",
    "Existing inventorySheetUrl preserved",
  );

  // Case B: input.geo === undefined on legacy doc -> migrates legacy root.geo into private/contact and deletes root.geo
  await writeClient.saveAdminApartmentClient({ ...baseForm, address: "Số 9 Xuân Diệu" }, "apt-legacy");
  assert.equal("geo" in store.get("apartments/apt-legacy"), false, "Legacy root.geo deleted");
  assert.deepEqual(
    store.get("apartments/apt-legacy/private/contact").geo,
    LEGACY_GEO_TAY_HO,
    "Legacy root.geo migrated safely into private/contact",
  );

  // Case C: explicit new geo -> updates contact.geo, deletes root.geo
  await writeClient.saveAdminApartmentClient({ ...baseForm, geo: EXACT_GEO_BA_DINH }, "apt-new");
  assert.equal("geo" in store.get("apartments/apt-new"), false);
  assert.deepEqual(store.get("apartments/apt-new/private/contact").geo, EXACT_GEO_BA_DINH);

  // Case D: explicit input.geo === null on doc whose private/contact does not exist yet -> set({ merge: true }) with deleteField(), never throws
  await writeClient.saveAdminApartmentClient({ ...baseForm, geo: null }, "apt-no-contact");
  const opsD = recordedOps[recordedOps.length - 1];
  const contactOpD = opsD.find((o) => o.path === "apartments/apt-no-contact/private/contact");
  assert.equal(contactOpD.type, "set", "Must use set(..., { merge: true }) rather than update()");
  assert.equal(contactOpD.opts?.merge, true);
  assert.equal(contactOpD.data.geo, DELETE_SENTINEL);
  assert.equal("geo" in store.get("apartments/apt-no-contact"), false);
  assert.equal("geo" in store.get("apartments/apt-no-contact/private/contact"), false);
});

test("POST /api/apartments/geo writes geo to private/contact with merge, preserves PII, deletes root.geo, and patches RAM", async () => {
  const adminDb = makeInMemoryAdminDb({
    "apartments/apt-geo-1": {
      title: "Studio Tây Hồ",
      district: "Tây Hồ",
      updatedAt: "2026-12-01T00:00:00Z",
      geo: LEGACY_GEO_TAY_HO,
    },
    "apartments/apt-geo-1/private/contact": {
      address: "Số 18 Đặng Thai Mai",
      landlordPhoneNumber: "0912345678",
      inventorySheetUrl: "https://docs.google.com/spreadsheets/d/keep-me/edit",
    },
  });

  const basePatched = [];
  const overlayPatched = [];

  const geoRoute = load("src/app/api/apartments/geo/route.ts", {
    "next/server": makeNextResponseStub(),
    "firebase-admin/firestore": {
      FieldValue: { delete: () => DELETE_SENTINEL },
    },
    "@/firebase/admin-init": { adminDb },
    "@/lib/server-auth": {
      requireAdmin: async () => ({ uid: "admin-1", role: "admin" }),
      authErrorResponse: () => null,
    },
    "@/lib/apartment-snapshot": {
      patchBaseSnapshotRecordInPlace: (id, patch) => basePatched.push({ id, patch }),
      patchApartmentRuntimeOverlay: (id, patch) => overlayPatched.push({ id, patch }),
    },
    "@/lib/geocode-skipped-server": {
      clearGeocodeSkippedIdsBestEffort: async () => {},
    },
    "@/lib/apartment-cache": {
      revalidateApartmentListings: async () => {},
    },
  });

  const res = await geoRoute.POST(
    makeRequest("http://localhost/api/apartments/geo", {
      token: "admin-token",
      body: { apartmentId: "apt-geo-1", lat: 21.064123, lng: 105.826345 },
    }),
  );

  assert.equal(res.status, 200);
  const rootAfter = adminDb.store.get("apartments/apt-geo-1");
  const contactAfter = adminDb.store.get("apartments/apt-geo-1/private/contact");

  assert.equal("geo" in rootAfter, false, "root.geo must be deleted via FieldValue.delete()");
  assert.equal(rootAfter.updatedAt, "2026-12-01T00:00:00Z", "public updatedAt must stay untouched");
  assert.equal(contactAfter.geo.lat, 21.064123);
  assert.equal(contactAfter.geo.lng, 105.826345);
  assert.equal(contactAfter.geo.source, "manual");
  assert.equal(contactAfter.address, "Số 18 Đặng Thai Mai");
  assert.equal(contactAfter.landlordPhoneNumber, "0912345678");
  assert.equal(contactAfter.inventorySheetUrl, "https://docs.google.com/spreadsheets/d/keep-me/edit");
  assert.equal(basePatched.length, 1);
  assert.equal(overlayPatched.length, 1);
});

test("POST /api/apartments/geocode apply_confirmed protects manual geo in private/contact, writes private/contact, deletes root.geo, and chunks <= 200/batch", async () => {
  const adminDb = makeInMemoryAdminDb({
    "apartments/apt-manual-private": {
      district: "Tây Hồ",
      publicNumber: 301,
    },
    "apartments/apt-manual-private/private/contact": {
      address: "Số 18 Đặng Thai Mai",
      landlordPhoneNumber: "0911111111",
      geo: { ...EXACT_GEO_TAY_HO, source: "manual" },
    },
    "apartments/apt-apply-target": {
      district: "Tây Hồ",
      publicNumber: 302,
      updatedAt: "2026-11-01T00:00:00Z",
      geo: LEGACY_GEO_TAY_HO,
    },
    "apartments/apt-apply-target/private/contact": {
      address: "Số 22 Đặng Thai Mai",
      landlordPhoneNumber: "0922222222",
      inventorySheetUrl: "https://docs.google.com/spreadsheets/d/sheet302/edit",
    },
  });

  const geocodeRoute = load("src/app/api/apartments/geocode/route.ts", {
    "next/server": makeNextResponseStub(),
    "firebase-admin/firestore": {
      FieldValue: {
        delete: () => DELETE_SENTINEL,
        serverTimestamp: () => SERVER_TS_SENTINEL,
        increment: (n) => n,
      },
    },
    "@/firebase/admin-init": { adminDb },
    "@/lib/server-auth": {
      requireAdmin: async () => ({ uid: "admin-1", role: "admin" }),
      authErrorResponse: () => null,
    },
    "@/lib/apartment-cache": {
      revalidateApartmentListings: async () => {},
    },
    "@/lib/apartment-snapshot": {
      loadApartmentBaseSnapshotSingleflight: async () => ({ items: [], byId: new Map(), fetchedAt: Date.now(), generation: 1 }),
      patchBaseSnapshotRecordInPlace: () => true,
      patchApartmentRuntimeOverlay: () => {},
    },
    "@/lib/geocode-skipped-server": {
      bumpGeocodeQuotaCache: () => {},
      clearGeocodeSkippedIdsBestEffort: async () => {},
      getGeocodeDerivedState: () => ({ suspectClusters: new Map(), blockedClusterPoints: [], clusterDocIds: new Set(), clusterByDocId: new Map(), internalGeoIndex: null }),
      getGeocodeQuotaStateCached: async () => ({ ref: null, usedCredits: 0, dailyLimit: 2000, remainingCredits: 2000 }),
      loadGeocodeSkippedMap: async () => new Map(),
      mutateGeocodeSkippedEntries: async () => false,
      resolveEffectiveBaseRecords: () => [],
    },
  });

  const res = await geocodeRoute.POST(
    makeRequest("http://localhost/api/apartments/geocode", {
      token: "admin-token",
      body: {
        action: "apply_confirmed",
        district: "Tây Hồ",
        items: [
          {
            id: "apt-manual-private",
            geo: { lat: 21.0661, lng: 105.8271, precision: "exact", source: "goong" },
          },
          {
            id: "apt-apply-target",
            geo: { lat: 21.0651, lng: 105.8241, precision: "exact", source: "goong", confidence: 0.95 },
          },
        ],
      },
    }),
  );

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.skippedManualCount, 1, "Manual geo in private/contact must be protected");
  assert.equal(body.appliedCount, 1);

  const manualContact = adminDb.store.get("apartments/apt-manual-private/private/contact");
  assert.equal(manualContact.geo.lat, EXACT_GEO_TAY_HO.lat, "Protected manual geo unchanged");

  const targetRoot = adminDb.store.get("apartments/apt-apply-target");
  const targetContact = adminDb.store.get("apartments/apt-apply-target/private/contact");
  assert.equal("geo" in targetRoot, false, "Legacy root.geo deleted");
  assert.equal(targetRoot.updatedAt, "2026-11-01T00:00:00Z", "Public updatedAt unchanged");
  assert.equal(targetContact.geo.lat, 21.0651);
  assert.equal(targetContact.geo.lng, 105.8241);
  assert.equal(targetContact.geo.source, "goong");
  assert.equal(targetContact.landlordPhoneNumber, "0922222222");
  assert.equal(targetContact.inventorySheetUrl, "https://docs.google.com/spreadsheets/d/sheet302/edit");

  // Guard: APPLY_BATCH_CHUNK_SIZE <= 200 so each WriteBatch stays <= 400 ops (< 500 limit)
  const routeSrc = fs.readFileSync(
    path.resolve("src/app/api/apartments/geocode/route.ts"),
    "utf8",
  );
  const match = /APPLY_BATCH_CHUNK_SIZE\s*=\s*(\d+)/.exec(routeSrc);
  assert.ok(match && Number(match[1]) <= 200, "APPLY_BATCH_CHUNK_SIZE must be <= 200");
});

test("Dual-read BaseSnapshot, warm map pins (+0 reads on reload), patchCachedApartmentsByIdsFromFirestore, push-suggestion-server, and data-client", async () => {
  const adminDb = makeInMemoryAdminDb({
    "apartments/apt-new": {
      title: "New Private Geo",
      district: "Tây Hồ",
      roomType: "studio",
      area: 40,
      price: 10,
      status: "available",
      submissionStatus: "published",
      createdAt: { seconds: 1700000100, nanoseconds: 0 },
      updatedAt: { seconds: 1700000100, nanoseconds: 0 },
    },
    "apartments/apt-new/private/contact": {
      address: "Số 18 Đặng Thai Mai",
      geo: EXACT_GEO_TAY_HO,
    },
    "apartments/apt-legacy": {
      title: "Legacy Root Geo",
      district: "Tây Hồ",
      roomType: "1n1k",
      area: 50,
      price: 12,
      status: "available",
      submissionStatus: "published",
      geo: LEGACY_GEO_TAY_HO,
      createdAt: { seconds: 1700000050, nanoseconds: 0 },
      updatedAt: { seconds: 1700000050, nanoseconds: 0 },
    },
    "apartments/apt-legacy/private/contact": {
      address: "Số 9 Xuân Diệu",
    },
    "apartments/apt-none": {
      title: "No Geo Doc",
      district: "Tây Hồ",
      roomType: "studio",
      area: 30,
      price: 7,
      status: "available",
      submissionStatus: "published",
      createdAt: { seconds: 1700000010, nanoseconds: 0 },
      updatedAt: { seconds: 1700000010, nanoseconds: 0 },
    },
  });

  const sharedMocks = {
    "next/server": { after: (fn) => fn() },
    "next/cache": { unstable_cache: (fn) => fn },
    "@/firebase/admin-init": {
      adminDb,
      adminStorage: null,
      adminStorageBucketName: "test-bucket",
    },
    "@/firebase/server-init": { firestore: {} },
    "firebase/firestore": {
      collection: () => ({}),
      doc: () => ({}),
      getDoc: async () => ({ exists: () => false }),
      getDocs: async () => ({ docs: [] }),
    },
  };

  const snapshotMod = load("src/lib/apartment-snapshot.ts", sharedMocks);
  snapshotMod.clearBaseSnapshotForTests();

  const base1 = await snapshotMod.loadApartmentBaseSnapshotSingleflight({
    reason: "test_cold_base",
  });
  assert.equal(base1.byId.get("apt-new").apt.geo.lat, EXACT_GEO_TAY_HO.lat);
  assert.equal(base1.byId.get("apt-legacy").apt.geo.lat, LEGACY_GEO_TAY_HO.lat);
  assert.equal(base1.byId.get("apt-none").apt.geo ?? null, null);
  assert.equal(adminDb.readCounts.get("collection:apartments"), 1);
  assert.equal(adminDb.readCounts.get("collectionGroup:private"), 1);

  // Warm BaseSnapshot + internal map pins reload must trigger 0 extra Firestore reads
  const dataMod = load("src/lib/data.ts", sharedMocks);
  const pinsRes1 = await dataMod.getInternalMapPins();
  const pinsRes2 = await dataMod.getInternalMapPins();
  assert.equal(pinsRes1.totalWithCoords, 2, "Both new private geo and legacy root geo appear as pins");
  assert.equal(pinsRes2.totalWithCoords, 2);
  assert.equal(adminDb.readCounts.get("collection:apartments"), 1, "0 extra reads when RAM is warm");
  assert.equal(adminDb.readCounts.get("collectionGroup:private"), 1, "0 extra reads when RAM is warm");

  // sanitizePublicApartmentFromRecord strips exact geo
  const sanitized = snapshotMod.sanitizePublicApartmentFromRecord(base1.byId.get("apt-new").apt);
  assert.equal("geo" in sanitized, false);

  // patchCachedApartmentsByIdsFromFirestore reads contact.geo ?? root.geo and syncs RAM
  adminDb.store.set("apartments/apt-none/private/contact", {
    address: "Số 5 Tô Ngọc Vân",
    geo: EXACT_GEO_BA_DINH,
  });
  await snapshotMod.patchCachedApartmentsByIdsFromFirestore(["apt-none"], "test_reval");
  assert.deepEqual(snapshotMod.peekWarmApartmentGeo("apt-none"), {
    hit: true,
    geo: EXACT_GEO_BA_DINH,
  });

  // push-suggestion-server cold path recognizes manual geo stored only in private/contact
  snapshotMod.clearBaseSnapshotForTests();
  const pushMod = load("src/lib/push-suggestion-server.ts", sharedMocks);
  pushMod.clearPushLiveComparisonCacheForTests();
  const cmpMap = await pushMod.loadPushLiveComparisonMap([
    {
      id: "draft-1",
      entryType: "push_suggestion",
      reviewStatus: "pending",
      duplicateWarnings: [{ id: "apt-new" }],
    },
  ]);
  assert.equal(cmpMap.get("apt-new")?.hasManualGeo, true);

  // data-client.ts getApartmentById dual-reads contact.geo with Web SDK exists() method
  const clientDocs = new Map([
    ["users/admin-1", { role: "admin" }],
    ["apartments/apt-new", { title: "Studio", district: "Tây Hồ", submissionStatus: "published" }],
    ["apartments/apt-new/private/contact", { address: "Số 18 Đặng Thai Mai", geo: EXACT_GEO_TAY_HO }],
    ["apartments/apt-new/private/staff", { sourceCode: "HN-00101" }],
  ]);
  const dataClient = load("src/lib/data-client.ts", {
    "@/firebase": {
      initializeFirebase: () => ({
        auth: { currentUser: { uid: "admin-1" } },
        firestore: {},
      }),
    },
    "firebase/firestore": {
      getFirestore: () => ({}),
      collection: (_db, name) => ({ path: name }),
      doc: (base, ...segs) => ({
        path: base?.path ? [base.path, ...segs].join("/") : segs.join("/"),
      }),
      getDoc: async (ref) => {
        const d = clientDocs.get(ref.path);
        return {
          id: ref.path.split("/").pop(),
          exists: () => d !== undefined,
          data: () => (d !== undefined ? { ...d } : undefined),
        };
      },
      getDocs: async () => ({ docs: [] }),
    },
  });
  const clientApt = await dataClient.getApartmentById("apt-new", { role: "admin" });
  assert.deepEqual(clientApt?.geo, EXACT_GEO_TAY_HO);
});

test("Public PDP SSR (getPublicApartmentById / ByPublicNumber): HMAC obfuscation, 0 extra reads when warm, stale-delete safe, and 1 fallback read when cold + new doc", async () => {
  const prevSecret = process.env.PUBLIC_GEO_OFFSET_SECRET;
  process.env.PUBLIC_GEO_OFFSET_SECRET = "isolate-geo-test-secret-key-32-chars";
  try {
    const adminDb = makeInMemoryAdminDb({
      "apartments/apt-pdp-new": {
        publicNumber: 901,
        title: "Studio Đặng Thai Mai",
        district: "Tây Hồ",
        roomType: "studio",
        area: 42,
        price: 11,
        status: "available",
        submissionStatus: "published",
        createdAt: { seconds: 1700000100, nanoseconds: 0 },
        updatedAt: { seconds: 1700000100, nanoseconds: 0 },
      },
      "apartments/apt-pdp-new/private/contact": {
        address: "Số 18 Ngõ 12 Đặng Thai Mai",
        geo: EXACT_GEO_TAY_HO,
      },
      "apartments/apt-pdp-legacy": {
        publicNumber: 902,
        title: "Studio Xuân Diệu",
        district: "Tây Hồ",
        roomType: "1n1k",
        area: 48,
        price: 13,
        status: "available",
        submissionStatus: "published",
        geo: LEGACY_GEO_TAY_HO,
        createdAt: { seconds: 1700000090, nanoseconds: 0 },
        updatedAt: { seconds: 1700000090, nanoseconds: 0 },
      },
      "apartments/apt-pdp-nogeo": {
        publicNumber: 903,
        title: "Studio chưa có tọa độ",
        district: "Tây Hồ",
        roomType: "studio",
        area: 35,
        price: 8,
        status: "available",
        submissionStatus: "published",
        createdAt: { seconds: 1700000080, nanoseconds: 0 },
        updatedAt: { seconds: 1700000080, nanoseconds: 0 },
      },
    });

    const sharedMocks = {
      "next/server": { after: (fn) => fn() },
      "next/cache": { unstable_cache: (fn) => fn },
      "@/firebase/admin-init": {
        adminDb,
        adminStorage: null,
        adminStorageBucketName: "test-bucket",
      },
      "@/firebase/server-init": { firestore: {} },
      "firebase/firestore": {
        collection: () => ({}),
        doc: () => ({}),
        getDoc: async () => ({ exists: () => false }),
        getDocs: async () => ({ docs: [] }),
      },
    };

    const snapshotMod = load("src/lib/apartment-snapshot.ts", sharedMocks);
    const dataMod = load("src/lib/data.ts", sharedMocks);
    const { haversineDistanceMeters } = load("src/lib/hanoi-geo.ts");

    // 1. Cold RAM + new Phase 1 doc (no root.geo) -> exactly 1 fallback read to private/contact + HMAC offset
    snapshotMod.clearBaseSnapshotForTests();
    const coldNew = await dataMod.getPublicApartmentById("apt-pdp-new");
    assert.ok(coldNew?.geo, "Cold new doc resolves geo via private/contact fallback");
    assert.equal(coldNew.geo.publicOffsetApplied, true);
    assert.deepEqual(Object.keys(coldNew.geo).sort(), ["lat", "lng", "publicOffsetApplied"]);
    const distNew = haversineDistanceMeters(
      EXACT_GEO_TAY_HO.lat,
      EXACT_GEO_TAY_HO.lng,
      coldNew.geo.lat,
      coldNew.geo.lng,
    );
    assert.ok(distNew >= 70 && distNew <= 140, `Expected HMAC offset [70, 140]m, got ${distNew}m`);
    assert.equal(
      adminDb.readCounts.get("apartments/apt-pdp-new/private/contact"),
      1,
      "Cold new doc should read private/contact exactly once",
    );

    // 2. Cold RAM + legacy doc (has root.geo) -> 0 private/contact reads + HMAC offset
    const coldLegacy = await dataMod.getPublicApartmentByPublicNumber(902);
    assert.ok(coldLegacy?.geo);
    assert.equal(coldLegacy.geo.publicOffsetApplied, true);
    assert.equal(
      adminDb.readCounts.get("apartments/apt-pdp-legacy/private/contact") || 0,
      0,
      "Cold legacy doc must not read private/contact",
    );

    // 3. Cold RAM + no geo anywhere (missing private/contact) -> does not throw, returns geo: null
    const coldNoGeo = await dataMod.getPublicApartmentById("apt-pdp-nogeo");
    assert.ok(coldNoGeo);
    assert.equal(coldNoGeo.geo, null);
    assert.equal(
      adminDb.readCounts.get("apartments/apt-pdp-nogeo/private/contact"),
      1,
    );

    // 4. Warm RAM (BaseSnapshot loaded) -> 0 additional private/contact reads for ALL cases
    await snapshotMod.loadApartmentBaseSnapshotSingleflight({ reason: "warm_ram" });
    const contactReadsBeforeWarm =
      adminDb.readCounts.get("apartments/apt-pdp-new/private/contact") || 0;
    const noGeoReadsBeforeWarm =
      adminDb.readCounts.get("apartments/apt-pdp-nogeo/private/contact") || 0;

    const warmNew = await dataMod.getPublicApartmentByPublicNumber(901);
    const warmNoGeo = await dataMod.getPublicApartmentById("apt-pdp-nogeo");
    assert.deepEqual(warmNew?.geo, coldNew.geo, "Warm RAM produces identical deterministic HMAC offset");
    assert.equal(warmNoGeo?.geo, null);
    assert.equal(
      adminDb.readCounts.get("apartments/apt-pdp-new/private/contact"),
      contactReadsBeforeWarm,
      "Warm RAM must perform 0 extra private/contact reads for doc with geo",
    );
    assert.equal(
      adminDb.readCounts.get("apartments/apt-pdp-nogeo/private/contact"),
      noGeoReadsBeforeWarm,
      "Warm RAM must perform 0 extra private/contact reads even when doc has no geo",
    );

    // 5. Warm RuntimeOverlay with geo: null must NOT pull back stale root.geo
    snapshotMod.patchApartmentRuntimeOverlay("apt-pdp-legacy", {
      aptPatch: { geo: null },
    });
    const afterCleared = await dataMod.getPublicApartmentById("apt-pdp-legacy");
    assert.equal(
      afterCleared?.geo,
      null,
      "When RuntimeOverlay explicitly clears geo to null, SSR must not fall back to stale root.geo",
    );
  } finally {
    if (prevSecret === undefined) {
      delete process.env.PUBLIC_GEO_OFFSET_SECRET;
    } else {
      process.env.PUBLIC_GEO_OFFSET_SECRET = prevSecret;
    }
  }
});

test("POST /api/apartments/create builds clean public apt in __hrBaseSnapshot while preserving exact normalizedGeo after OVERLAY_TTL_MS expires and sets security headers", async () => {
  const reqUuid = "22222222-2222-4222-8222-222222222222";
  const adminDb = makeInMemoryAdminDb({
    "users/admin-1": { role: "admin", disabled: false },
    "listingCounters/apartments": { last: 700 },
  });

  const sharedMocks = {
    "next/server": {
      ...makeNextResponseStub(),
      after: (fn) => fn(),
    },
    "next/cache": { unstable_cache: (fn) => fn },
    "firebase-admin/firestore": {
      FieldValue: {
        serverTimestamp: () => SERVER_TS_SENTINEL,
        delete: () => DELETE_SENTINEL,
      },
    },
    "@/firebase/admin-init": {
      adminAuth: {
        verifyIdToken: async (token) => {
          if (token === "bad") throw new Error("invalid");
          return { uid: token };
        },
      },
      adminDb,
      adminStorage: null,
      adminStorageBucketName: "test-bucket",
    },
    "@/firebase/server-init": { firestore: {} },
  };

  const snapshotMod = load("src/lib/apartment-snapshot.ts", sharedMocks);
  snapshotMod.clearBaseSnapshotForTests();

  // Warm BaseSnapshot before create
  await snapshotMod.loadApartmentBaseSnapshotSingleflight({
    reason: "test_warm_before_create",
  });

  const createRoute = load("src/app/api/apartments/create/route.ts", {
    ...sharedMocks,
    "@/lib/apartment-snapshot": snapshotMod,
    "@/lib/apartment-cache": {
      revalidateApartmentListings: async () => {},
    },
    "@/lib/duplicate-candidates-cache": {
      toDuplicateLiteCandidate: (id, data) => ({ id, ...data }),
      upsertDuplicateCandidateInCache: () => {},
    },
    "@/lib/partner-sync-server": {
      scheduleApartmentPartnerSyncInBackground: () => ({ status: "skipped" }),
    },
  });

  // 401 unauthenticated carries private, no-store & Vary: Authorization
  const unauthRes = await createRoute.POST(
    makeRequest("http://localhost/api/apartments/create", { body: {} }),
  );
  assert.equal(unauthRes.status, 401);
  assert.equal(unauthRes.headers.get("cache-control"), "private, no-store");
  assert.equal(unauthRes.headers.get("vary"), "Authorization");

  const res = await createRoute.POST(
    makeRequest("http://localhost/api/apartments/create", {
      token: "admin-1",
      body: {
        kind: "admin",
        requestId: reqUuid,
        data: {
          title: "Studio Số 18 Ngõ 12 Đặng Thai Mai",
          sourceCode: "SECRET-SRC-701",
          category: "serviced_apartment",
          roomType: "studio",
          district: "Tây Hồ",
          area: 40,
          price: 11,
          commission: "50%/12th",
          details: "Full đồ\nSĐT: 0912345678\nHoa hồng: 50%/12th",
          address: "Số 18 Ngõ 12 Đặng Thai Mai",
          landlordPhoneNumber: "0912345678",
          inventorySheetUrl: "https://docs.google.com/spreadsheets/d/secret701/edit",
          imageUrls: ["https://cdn.example.com/1.jpg"],
          geo: {
            lat: EXACT_GEO_TAY_HO.lat,
            lng: EXACT_GEO_TAY_HO.lng,
            precision: "exact",
          },
        },
      },
    }),
  );

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.equal(res.headers.get("vary"), "Authorization");

  // Simulate OVERLAY_TTL_MS expiration: RuntimeOverlay entries expire, only __hrBaseSnapshot remains
  const futureMs = Date.now() + snapshotMod.OVERLAY_TTL_MS + 60_000;
  const warmGeoAfterOverlayExpiry = snapshotMod.peekWarmApartmentGeo(reqUuid, futureMs);
  assert.equal(warmGeoAfterOverlayExpiry.hit, true);
  assert.equal(warmGeoAfterOverlayExpiry.geo?.lat, Number(EXACT_GEO_TAY_HO.lat.toFixed(6)));
  assert.equal(warmGeoAfterOverlayExpiry.geo?.lng, Number(EXACT_GEO_TAY_HO.lng.toFixed(6)));
  assert.equal(warmGeoAfterOverlayExpiry.geo?.precision, "exact");
  assert.equal(warmGeoAfterOverlayExpiry.geo?.source, "manual");

  const warmRecords = snapshotMod.getWarmBaseSnapshotRecordsWithOverlay(futureMs);
  const record = warmRecords?.find((r) => r.id === reqUuid);
  assert.ok(record, "Record exists in __hrBaseSnapshot");

  // Clean `apt` has NO root PII
  for (const forbiddenKey of [
    "address",
    "landlordPhoneNumber",
    "contactPhone",
    "sourceCode",
    "commission",
    "adminNotes",
    "inventorySheetUrl",
  ]) {
    assert.equal(forbiddenKey in record.apt, false, `BaseSnapshot apt must not contain ${forbiddenKey}`);
  }
  const aptSerialized = JSON.stringify(record.apt);
  assert.equal(aptSerialized.includes("0912345678"), false, "apt must not leak landlord phone");
  assert.equal(aptSerialized.includes("SECRET-SRC-701"), false, "apt must not leak sourceCode");
  assert.equal(aptSerialized.includes("secret701"), false, "apt must not leak inventorySheetUrl");
  assert.equal(aptSerialized.includes("50%/12th"), false, "apt must not leak commission");

  // Internal snapshot consumer fields remain intact on BaseApartmentRecord
  assert.equal(record.rawTitle, "Studio Số 18 Ngõ 12 Đặng Thai Mai");
  assert.equal(record.address, "Số 18 Ngõ 12 Đặng Thai Mai");
  assert.equal(record.sourceCode, "SECRET-SRC-701");
  assert.equal(record.landlordPhoneNumber, "0912345678");
  assert.equal(record.inventorySheetUrl, "https://docs.google.com/spreadsheets/d/secret701/edit");
});
