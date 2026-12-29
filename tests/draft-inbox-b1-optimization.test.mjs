import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const loadTs = require("./load-typescript.cjs");
const rootDir = process.cwd();

function makeMockDraft(index, overrides = {}) {
  const districts = ["Ba Đình", "Cầu Giấy", "Tây Hồ", "Đống Đa", "Thanh Xuân"];
  const district = overrides.district || districts[index % districts.length];
  const reviewStatus =
    overrides.reviewStatus ||
    (index < 400
      ? "pending"
      : index < 500
        ? "pending"
        : index < 1500
          ? "published"
          : "dismissed");
  const entryType =
    overrides.entryType ||
    (index >= 400 && index < 500 ? "push_suggestion" : "draft");
  const hasDup =
    overrides.duplicateWarnings !== undefined
      ? overrides.duplicateWarnings.length > 0
      : entryType === "draft" && reviewStatus === "pending" && index % 5 === 0;
  const imgs = Array.from(
    { length: 12 },
    (_, imgIdx) =>
      `https://firebasestorage.googleapis.com/v0/b/test-bucket/o/apartments%2Fdraft-inbox%2Fd_${index}_${imgIdx}.jpg?alt=media&token=tok_${index}_${imgIdx}`,
  );
  const storagePaths = Array.from(
    { length: 12 },
    (_, imgIdx) => `apartments/draft-inbox/d_${index}_${imgIdx}.jpg`,
  );
  return {
    id: overrides.id || `draft_${String(index).padStart(4, "0")}`,
    dedupeKey: `dk_${index}`,
    sourceApp: "tp_source",
    entryType,
    syncBatchId: overrides.syncBatchId || `batch_${(index % 4) + 1}`,
    sourcePostedAt: overrides.sourcePostedAt || `10:30 0${(index % 9) + 1}/12/2026`,
    cardSummary: `Căn hộ mẫu ${index} tại ${district}`,
    rawText:
      overrides.rawText ||
      `TIN GỐC DÀI #${index}: Địa chỉ 12/34/5 Đào Tấn, ${district}. Giá 8.5tr, diện tích 45m2. ` +
        "Nội thất đầy đủ máy giặt riêng, ban công thoáng mát, thang máy tốc độ cao. ".repeat(18),
    expectedMediaCount: 12,
    downloadedImageCount: 12,
    uploadedImageCount: 12,
    uploadedBytes: 1_200_000,
    skippedVideoCount: 0,
    truncatedImageCount: 0,
    storagePaths,
    duplicateWarnings:
      overrides.duplicateWarnings !== undefined
        ? overrides.duplicateWarnings
        : hasDup
          ? [
              {
                id: `apt_live_${index}`,
                publicNumber: 1000 + index,
                sourceCode: `SRC-${index}`,
                title: `Căn live ${index}`,
                price: 8.5,
                area: 45,
                roomType: "1n1k",
                landlordPhoneNumber: "0912345678",
                imageMatchCount: 12,
                confidence: "high",
                reason: "Trùng mã nguồn",
              },
            ]
          : [],
    apartment: {
      title: overrides.title || `Ngõ 12 Đào Tấn #${index}`,
      sourceCode: overrides.sourceCode || `TP-${1000 + index}`,
      roomName: `P${(index % 6) + 1}01`,
      category: "serviced_apartment",
      roomType: "1n1k",
      district,
      area: 45,
      price: overrides.price ?? 8.5,
      commission: "50%",
      details:
        overrides.details ||
        `Mô tả chi tiết căn #${index}: ` +
          "Full nội thất giường tủ điều hòa nóng lạnh tủ lạnh máy giặt riêng ban công rộng. ".repeat(15),
      address: overrides.address || `Số 5 Ngách 34 Ngõ 12 Đào Tấn, ${district}`,
      landlordPhoneNumber: overrides.landlordPhoneNumber || "0912345678",
      status: "available",
      tags: ["pet_friendly"],
      imageUrls: overrides.imageUrls || imgs,
      serviceFees: "150k/người",
      electricityFee: "4.000đ/số",
      waterFee: "100k/người",
      internetFee: "100k/phòng",
      deposit: "1 tháng",
      minimumLease: "6 tháng",
      availabilityCheckedAt: "2026-12-20",
    },
    reviewStatus,
    createdAt: `2026-12-${String((index % 20) + 1).padStart(2, "0")}T08:00:00.000Z`,
    updatedAt: `2026-12-${String((index % 20) + 1).padStart(2, "0")}T08:00:00.000Z`,
  };
}

test("B1.1: Creating apartment & quick-approve updates only target apartment in RAM and never triggers full warehouse scan or full index rebuild", async () => {
  // 1. Source guard: apartment-form.tsx & drafts/page.tsx must not invoke ID-less revalidateApartmentCacheAction on create/batch-quick-approve
  const formSrc = fs.readFileSync(
    path.join(rootDir, "src/components/apartment-form.tsx"),
    "utf8",
  );
  assert.ok(
    formSrc.includes("if (apartment?.id)"),
    "ApartmentForm must only call revalidateApartmentCacheAction when editing an existing apartment?.id",
  );
  assert.ok(
    !formSrc.includes("revalidateApartmentCacheAction(cacheToken, apartment?.id)"),
    "ApartmentForm must not pass undefined apartment?.id on creation",
  );

  const draftsPageSrc = fs.readFileSync(
    path.join(rootDir, "src/app/(vi)/[adminPath]/drafts/page.tsx"),
    "utf8",
  );
  assert.ok(
    !/void\s+revalidateCacheWithAuth\(\s*\)/.test(draftsPageSrc),
    "Batch quick approve must NOT call ID-less revalidateCacheWithAuth()",
  );

  // 2. Runtime verification: POST /api/apartments/create patches ONLY created apartment in RAM & warm BaseSnapshot without scanning Firestore
  const records = new Map([
    ["listingCounters/apartments", { last: 2500 }],
    ["users/admin1", { role: "admin" }],
  ]);
  let fullCollectionScanCount = 0;
  let fullPublicIndexRebuildCount = 0;
  const patchedIds = [];
  const upsertedBaseRecords = [];
  const revalidatedCalls = [];

  const snapshot = (docPath) => ({
    id: docPath.split("/").at(-1),
    exists: records.has(docPath),
    data: () => records.get(docPath),
  });
  const makeDocRef = (docPath) => ({
    path: docPath,
    id: docPath.split("/").at(-1),
    get: async () => snapshot(docPath),
    set: async (data) => records.set(docPath, data),
  });
  const mockDb = {
    doc: makeDocRef,
    collection: (name) => ({
      get: async () => {
        fullCollectionScanCount += 1;
        throw new Error(`Unexpected full scan on collection(${name})`);
      },
      doc: (id) => makeDocRef(`${name}/${id || "auto_1"}`),
    }),
    collectionGroup: (name) => ({
      get: async () => {
        fullCollectionScanCount += 1;
        throw new Error(`Unexpected full scan on collectionGroup(${name})`);
      },
    }),
    runTransaction: async (cb) =>
      cb({
        get: async (ref) => snapshot(ref.path),
        create: (ref, data) => records.set(ref.path, data),
        set: (ref, data) => records.set(ref.path, data),
        update: (ref, data) =>
          records.set(ref.path, { ...records.get(ref.path), ...data }),
      }),
  };

  const { POST } = loadTs("src/app/api/apartments/create/route.ts", {
    "next/server": {
      NextResponse: {
        json: (body, options = {}) => ({
          status: options.status || 200,
          json: async () => body,
        }),
      },
      after: (fn) => {
        void Promise.resolve().then(fn);
      },
    },
    "firebase-admin/firestore": {
      FieldValue: { serverTimestamp: () => "ts" },
    },
    "@/firebase/admin-init": {
      adminDb: mockDb,
      adminAuth: { verifyIdToken: async (tok) => ({ uid: tok }) },
    },
    "@/lib/apartment-snapshot": {
      patchCachedApartments: (items) => {
        for (const it of items) patchedIds.push(it.id);
      },
      upsertBaseSnapshotRecordInPlace: (rec) => {
        upsertedBaseRecords.push(rec);
        return true;
      },
      loadPublicApartmentsIndex: async () => {
        fullPublicIndexRebuildCount += 1;
      },
    },
    "@/lib/apartment-cache": {
      revalidateApartmentListings: async (id, opts) => {
        revalidatedCalls.push({ id, opts });
      },
    },
  });

  const reqId = "11111111-2222-4333-8444-555555555555";
  const res = await POST({
    headers: {
      get: (k) => (k === "authorization" ? "Bearer admin1" : null),
    },
    json: async () => ({
      kind: "admin",
      requestId: reqId,
      data: {
        title: "Căn hộ 1N1K Đào Tấn",
        sourceCode: "TP-9001",
        roomType: "1n1k",
        district: "Ba Đình",
        area: 45,
        price: 8.5,
        details: "Full đồ máy giặt riêng",
        address: "Số 12 Đào Tấn, Ba Đình",
        landlordPhoneNumber: "0912345678",
        imageUrls: ["https://cdn.example.com/1.jpg"],
      },
    }),
  });

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.created, true);
  assert.equal(body.publicNumber, 2501);
  assert.equal(fullCollectionScanCount, 0, "Must do 0 full collection scans");
  assert.equal(fullPublicIndexRebuildCount, 0, "Must do 0 full public index rebuilds");
  assert.deepEqual(patchedIds, [reqId]);
  assert.equal(upsertedBaseRecords.length, 1);
  assert.equal(upsertedBaseRecords[0].id, reqId);
  assert.equal(revalidatedCalls.length, 1);
  assert.equal(revalidatedCalls[0].id, reqId);
  assert.equal(revalidatedCalls[0].opts.ramPatched, true);
  assert.deepEqual(revalidatedCalls[0].opts.districts, ["Ba Đình"]);

  // 3. Defense-in-depth: revalidateApartmentCacheAction without force/IDs on public_listing must NOT forceRebuild public index
  let forceRebuildTriggered = 0;
  const actionsMod = loadTs("src/app/actions.ts", {
    "@/firebase/admin-init": { adminDb: mockDb },
    "@/lib/server-auth": {
      ServerAuthError: class extends Error {},
      verifyIdTokenActor: async () => ({ uid: "admin1", role: "admin" }),
    },
    "@/lib/apartment-cache": {
      revalidateApartmentListings: async () => {},
    },
    "@/lib/apartment-snapshot": {
      loadPublicApartmentsIndex: async (opts) => {
        if (opts?.forceRebuild) forceRebuildTriggered += 1;
      },
      patchCachedApartmentsByIdsFromFirestore: async () => {},
      syncApartmentsIndexNow: async () => {
        forceRebuildTriggered += 1;
      },
    },
  });

  const actionRes = await actionsMod.revalidateApartmentCacheAction("admin-tok");
  assert.equal(actionRes.success, true);
  assert.equal(
    forceRebuildTriggered,
    0,
    "Unforced ID-less public_listing revalidation must never trigger full Firestore index rebuild",
  );
});

test("B1.2: Outbound partner sync runs in background without blocking apartment creation and logs retry queue & errors on failure", async () => {
  const outboxDocs = new Map();
  const scheduledJobs = [];
  const savedEnv = {
    PARTNER_SYNC_ENABLED: process.env.PARTNER_SYNC_ENABLED,
    PARTNER_SYNC_SITE_ID: process.env.PARTNER_SYNC_SITE_ID,
    PARTNER_SYNC_TARGET_URL: process.env.PARTNER_SYNC_TARGET_URL,
    PARTNER_SYNC_FALLBACK_URLS: process.env.PARTNER_SYNC_FALLBACK_URLS,
    PARTNER_SYNC_SECRET: process.env.PARTNER_SYNC_SECRET,
  };
  const savedFetch = globalThis.fetch;

  Object.assign(process.env, {
    PARTNER_SYNC_ENABLED: "true",
    PARTNER_SYNC_SITE_ID: "site-local",
    PARTNER_SYNC_TARGET_URL: "https://partner-slow.example.com/api/partner-sync/apartments",
    PARTNER_SYNC_FALLBACK_URLS: "",
    PARTNER_SYNC_SECRET: "shared-secret-xyz",
  });

  let releasePartnerFetch;
  const partnerFetchGate = new Promise((resolve) => {
    releasePartnerFetch = resolve;
  });
  let fetchCalledCount = 0;

  globalThis.fetch = async () => {
    fetchCalledCount += 1;
    await partnerFetchGate;
    return new Response(JSON.stringify({ error: "Partner gateway timeout 503" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const mockDb = {
      doc: (docPath) => ({
        path: docPath,
        get: async () => ({
          exists: outboxDocs.has(docPath),
          data: () => outboxDocs.get(docPath),
        }),
        set: async (data, opts) => {
          const prev = opts?.merge ? outboxDocs.get(docPath) || {} : {};
          outboxDocs.set(docPath, { ...prev, ...data });
        },
      }),
      getAll: async () => {
        throw new Error("alreadyHydrated=true must skip redundant private doc getAll");
      },
    };

    const partnerSyncServer = loadTs("src/lib/partner-sync-server.ts", {
      "next/server": {
        after: (fn) => scheduledJobs.push(fn),
      },
      "@/firebase/admin-init": {
        adminDb: mockDb,
        adminStorage: {},
        adminStorageBucketName: "test-bucket",
      },
    });

    const t0 = Date.now();
    const immediateResult =
      partnerSyncServer.scheduleApartmentPartnerSyncInBackground({
        apartmentId: "apt_bg_1",
        publicNumber: 3001,
        apartmentData: {
          title: "Studio Tây Hồ 40m²",
          sourceCode: "TH-3001",
          district: "Tây Hồ",
          area: 40,
          price: 9.5,
          address: "18 Quảng An, Tây Hồ",
          landlordPhoneNumber: "0988777666",
          commission: "50%",
          details: "Full đồ view hồ",
          imageUrls: ["https://cdn.example.com/th1.jpg"],
          syncMeta: { originType: "local", originSiteId: "site-local" },
        },
      });
    const elapsedMs = Date.now() - t0;

    // 1. Response returns immediately with status="queued", BEFORE network fetch even runs
    assert.equal(immediateResult.status, "queued");
    assert.ok(elapsedMs < 50, `Expected immediate return (<50ms), took ${elapsedMs}ms`);
    assert.equal(fetchCalledCount, 0, "Partner HTTP fetch must not run synchronously before response");
    assert.equal(scheduledJobs.length, 1);

    // 2. Start background job: outbox immediately records "queued" while waiting on slow partner
    const bgPromise = scheduledJobs[0]();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(outboxDocs.get("partner_sync_outbox/apt_bg_1")?.status, "queued");
    assert.equal(fetchCalledCount, 1);

    // 3. Partner fails with 503 -> background job finishes and persists status="failed", attempts=1, lastError in outbox for retry
    const origError = console.error;
    console.error = () => {};
    try {
      releasePartnerFetch();
      await bgPromise;
    } finally {
      console.error = origError;
    }

    const finalOutbox = outboxDocs.get("partner_sync_outbox/apt_bg_1");
    assert.ok(finalOutbox, "Failed background sync must be persisted in partner_sync_outbox");
    assert.equal(finalOutbox.status, "failed");
    assert.equal(finalOutbox.attempts, 1);
    assert.equal(finalOutbox.httpStatus, 503);
    assert.match(finalOutbox.lastError, /503|Partner gateway timeout/);
  } finally {
    globalThis.fetch = savedFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("B1.3: Draft Inbox per-tab lite pagination shrinks payload >90%, restores sessionStorage without overflow, and keeps counts/filters/search exact across all 2,000 items", async () => {
  // Build 2,000 realistic drafts (~8+ MB raw JSON)
  const all2000 = Array.from({ length: 2000 }, (_, i) => makeMockDraft(i));
  // Plant a unique keyword deep in rawText on item #385 (page 8 of pending!) and a unique phone on item #1890 (dismissed)
  all2000[385] = makeMockDraft(385, {
    district: "Ba Đình",
    reviewStatus: "pending",
    entryType: "draft",
    rawText: "Căn hộ đặc biệt có BỂ SỤC JACUZZI RIÊNG TRÊN SÂN THƯỢNG cực hiếm tại Đào Tấn",
  });
  all2000[455] = makeMockDraft(455, {
    district: "Tây Hồ",
    reviewStatus: "pending",
    entryType: "push_suggestion",
    price: 8.5,
    landlordPhoneNumber: "0912345678",
    duplicateWarnings: [
      {
        id: "apt_clean_push_455",
        publicNumber: 1455,
        sourceCode: "SRC-455",
        title: "Căn Tây Hồ 455",
        price: 8.5,
        area: 45,
        landlordPhoneNumber: "0912345678",
        imageMatchCount: 12,
        confidence: "high",
        reason: "Trùng 12 ảnh",
      },
    ],
  });

  const fullPayloadBytes = Buffer.byteLength(JSON.stringify(all2000), "utf8");
  assert.ok(
    fullPayloadBytes > 5 * 1024 * 1024,
    `Expected raw 2,000-item payload > 5MB (actual: ${fullPayloadBytes} bytes)`,
  );

  let firestoreDraftReads = 0;
  const draftCacheMod = loadTs("src/lib/draft-inbox-cache.ts", {
    "@/firebase/admin-init": {
      adminDb: {
        collection: () => ({
          orderBy: () => ({
            limit: () => ({
              get: async () => {
                firestoreDraftReads += 1;
                return {
                  docs: all2000.map((d) => ({
                    id: d.id,
                    data: () => d,
                  })),
                };
              },
            }),
          }),
        }),
      },
    },
  });
  draftCacheMod.invalidateDraftInboxServerCache();

  const routeMod = loadTs("src/app/api/draft-inbox/route.ts", {
    "next/server": {
      NextResponse: {
        json: (body, init = {}) => ({
          status: init.status || 200,
          headers: new Map(),
          json: async () => body,
        }),
      },
    },
    "@/firebase/admin-init": { adminDb: {} },
    "@/lib/draft-inbox-cache": draftCacheMod,
    "@/lib/draft-inbox-server": {
      requireDraftAdmin: async () => ({
        actor: { uid: "admin1", role: "admin", displayName: "Admin" },
      }),
    },
  });

  const callGet = async (queryString) => {
    const url = new URL(`https://example.com/api/draft-inbox${queryString}`);
    const res = await routeMod.GET({ nextUrl: url });
    return res.json();
  };

  // 1. Load pending tab page 1 (limit=50, lite=1)
  const page1 = await callGet("?status=pending&limit=50&offset=0&lite=1");
  assert.equal(firestoreDraftReads, 1);
  assert.equal(page1.items.length, 50);
  assert.equal(page1.counts.total, 2000);
  assert.equal(page1.counts.pending, 400);
  assert.equal(page1.counts.pushSuggestions, 100);
  assert.equal(page1.counts.published, 1000);
  assert.equal(page1.counts.dismissed, 500);
  assert.equal(page1.counts.withDuplicates, 80);
  assert.equal(page1.totalFiltered, 400);
  assert.equal(page1.hasMore, true);
  assert.equal(page1.filteredIds.length, 400);

  // Verify lite items stripped heavy fields & shrunk payload drastically
  const page1Bytes = Buffer.byteLength(JSON.stringify(page1), "utf8");
  assert.ok(
    page1Bytes < 120 * 1024,
    `Expected lite page 1 response < 120KB (actual: ${page1Bytes} bytes vs ${fullPayloadBytes} bytes)`,
  );
  assert.equal(page1.items[0].isLite, true);
  assert.equal(page1.items[0].rawText, "");
  assert.equal(page1.items[0].apartment.details, "");
  assert.equal(page1.items[0].apartment.imageUrls.length, 1);
  assert.equal(page1.items[0].totalImageCount, 12);

  // 2. Full-dataset search & filters work across items NOT on page 1 (0 extra Firestore reads!)
  const searchDeep = await callGet(
    "?status=pending&q=jacuzzi%20sân%20thượng&limit=50&offset=0&lite=1",
  );
  assert.equal(firestoreDraftReads, 1, "Must serve search from warm server RAM cache");
  assert.equal(searchDeep.totalFiltered, 1);
  assert.equal(searchDeep.items[0].id, "draft_0385");
  assert.equal(searchDeep.counts.total, 2000, "Global tab counts must remain full-dataset");

  // District + onlyDuplicates + batchId filter across all 2,000 items
  const filteredDup = await callGet(
    "?status=pending&district=Ba%20Đình&onlyDuplicates=1&limit=20&offset=0&lite=1",
  );
  assert.equal(firestoreDraftReads, 1);
  assert.equal(filteredDup.totalFiltered, 80); // indices 0,5,10...395 all % 5 === 0 -> Ba Đình!
  assert.equal(filteredDup.items.length, 20);
  assert.equal(filteredDup.hasMore, true);

  // 3. Batch detail hydration (?ids=...) returns full details & all 12 imageUrls with 0 Firestore reads
  const hydratedBatch = await callGet("?ids=draft_0385,draft_0001");
  assert.equal(firestoreDraftReads, 1);
  assert.equal(hydratedBatch.items.length, 2);
  assert.equal(hydratedBatch.items[0].isLite, undefined);
  assert.match(hydratedBatch.items[0].rawText, /JACUZZI/);
  assert.equal(hydratedBatch.items[0].apartment.imageUrls.length, 12);
  assert.ok(hydratedBatch.items[0].apartment.details.length > 200);

  // 4. Direct DB refresh button (?fresh=1) bypasses server RAM cache
  await callGet("?status=pending&limit=50&offset=0&lite=1&fresh=1");
  assert.equal(firestoreDraftReads, 2, "fresh=1 must reload directly from Firestore");

  // 5. Browser sessionStorage cache with strict 5MB quota simulation NEVER overflows and updates counts/tabs in-place
  const storageMap = new Map();
  storageMap.set("hr_draft_inbox_cache_v1", "x".repeat(1000)); // legacy key to be purged
  let usedBytes = 0;
  const QUOTA_5MB = 5 * 1024 * 1024;
  const mockSessionStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => {
      const str = String(v);
      const nextSize =
        usedBytes -
        Buffer.byteLength(storageMap.get(k) || "", "utf8") +
        Buffer.byteLength(str, "utf8");
      if (nextSize > QUOTA_5MB) {
        const err = new Error("QuotaExceededError");
        err.name = "QuotaExceededError";
        throw err;
      }
      storageMap.set(k, str);
      usedBytes = nextSize;
    },
    removeItem: (k) => {
      if (storageMap.has(k)) {
        usedBytes -= Buffer.byteLength(storageMap.get(k), "utf8");
        storageMap.delete(k);
      }
    },
  };

  const prevWindow = globalThis.window;
  globalThis.window = { sessionStorage: mockSessionStorage };
  try {
    const clientCache = loadTs("src/lib/draft-inbox-client-cache.ts");
    const qKey = clientCache.buildDraftInboxQueryKey({ status: "pending" });
    const wrote = clientCache.writeDraftInboxQueryCache({
      queryKey: qKey,
      status: "pending",
      items: page1.items,
      totalFiltered: page1.totalFiltered,
      hasMore: page1.hasMore,
      filteredIds: page1.filteredIds,
      quickApprovableIds: page1.quickApprovableIds,
      cleanPushSummary: page1.cleanPushSummary,
      counts: page1.counts,
      batches: page1.batches,
      totalUploadedBytes: page1.totalUploadedBytes,
      pendingQueueIds: page1.pendingQueueIds,
    });
    assert.equal(wrote, true);
    assert.equal(storageMap.has("hr_draft_inbox_cache_v1"), false, "Legacy overflow key must be cleaned");
    assert.ok(
      usedBytes < 200 * 1024,
      `sessionStorage usage must stay compact (<200KB, actual: ${usedBytes} bytes)`,
    );

    const restored = clientCache.readDraftInboxQueryCache(qKey);
    assert.ok(restored);
    assert.equal(restored.page.items.length, 50);
    assert.equal(restored.counts.pending, 400);

    // Patching an item to published updates tab list & global counts immediately
    const targetId = page1.items[0].id; // draft_0000 (has duplicate warning)
    clientCache.patchDraftInboxClientCacheItem(targetId, {
      reviewStatus: "published",
      publishedApartmentId: "apt_new_0",
    });
    const afterPublish = clientCache.readDraftInboxQueryCache(qKey);
    assert.equal(afterPublish.page.items.some((i) => i.id === targetId), false);
    assert.equal(afterPublish.counts.pending, 399);
    assert.equal(afterPublish.counts.published, 1001);
    assert.equal(afterPublish.counts.withDuplicates, 79);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test("B1.4: check-duplicate and storage-stats reuse warm server RAM BaseSnapshot & DraftInboxCache (0 Firestore reads when warm, fallback when cold)", async () => {
  // Prepare shared snapshot module
  const mockStorageFiles = [
    {
      name: "apartments/draft-inbox/live_shared.jpg",
      metadata: { size: 500_000 },
    },
    {
      name: "apartments/draft-inbox/draft_only.jpg",
      metadata: { size: 300_000 },
    },
    {
      name: "apartments/draft-inbox/truly_orphan.jpg",
      metadata: { size: 200_000 },
    },
  ];

  let firestoreApartmentScans = 0;
  let firestoreCollectionGroupScans = 0;
  let firestoreDraftScans = 0;

  const mockAdminDb = {
    collection: (name) => {
      if (name === "apartments") {
        return {
          get: async () => {
            firestoreApartmentScans += 1;
            return {
              size: 1,
              docs: [
                {
                  id: "apt_warm_1",
                  data: () => ({
                    title: "Căn hộ Đào Tấn",
                    district: "Ba Đình",
                    roomType: "1n1k",
                    category: "serviced_apartment",
                    area: 45,
                    price: 8.5,
                    status: "available",
                    submissionStatus: "published",
                    publicNumber: 1234,
                    imageUrls: [
                      "https://firebasestorage.googleapis.com/v0/b/test-bucket/o/apartments%2Fdraft-inbox%2Flive_shared.jpg?alt=media",
                    ],
                  }),
                },
              ],
            };
          },
          where: () => ({
            select: () => ({
              limit: () => ({
                get: async () => {
                  firestoreApartmentScans += 1;
                  return { docs: [] };
                },
              }),
            }),
          }),
          select: () => ({
            get: async () => {
              firestoreApartmentScans += 1;
              return { docs: [] };
            },
          }),
          orderBy: () => ({
            limit: () => ({
              get: async () => {
                firestoreDraftScans += 1;
                return {
                  docs: [
                    {
                      id: "draft_warm_1",
                      data: () =>
                        makeMockDraft(1, {
                          id: "draft_warm_1",
                          imageUrls: [
                            "https://firebasestorage.googleapis.com/v0/b/test-bucket/o/apartments%2Fdraft-inbox%2Fdraft_only.jpg?alt=media",
                          ],
                        }),
                    },
                  ],
                };
              },
            }),
          }),
        };
      }
      return {
        select: () => ({
          get: async () => {
            firestoreDraftScans += 1;
            return { docs: [] };
          },
        }),
        orderBy: () => ({
          limit: () => ({
            get: async () => {
              firestoreDraftScans += 1;
              return {
                docs: [
                  {
                    id: "draft_warm_1",
                    data: () => ({
                      ...makeMockDraft(1, { id: "draft_warm_1" }),
                      storagePaths: ["apartments/draft-inbox/draft_only.jpg"],
                      apartment: {
                        ...makeMockDraft(1).apartment,
                        imageUrls: [
                          "https://firebasestorage.googleapis.com/v0/b/test-bucket/o/apartments%2Fdraft-inbox%2Fdraft_only.jpg?alt=media",
                        ],
                      },
                    }),
                  },
                ],
              };
            },
          }),
        }),
      };
    },
    collectionGroup: () => ({
      where: () => ({
        limit: () => ({
          get: async () => {
            firestoreCollectionGroupScans += 1;
            return { docs: [] };
          },
        }),
      }),
    }),
  };

  const snapMod = loadTs("src/lib/apartment-snapshot.ts", {
    "next/server": { after: (fn) => void Promise.resolve().then(fn) },
    "@/firebase/admin-init": {
      adminDb: mockAdminDb,
      adminStorage: {
        bucket: () => ({
          name: "test-bucket",
          getFiles: async () => [mockStorageFiles],
          file: () => ({}),
        }),
      },
      adminStorageBucketName: "test-bucket",
    },
    "./apartment-pii-server": {
      fetchApartmentPrivateMapsServer: async () => ({
        contactMap: new Map([
          [
            "apt_warm_1",
            {
              address: "Số 12 Đào Tấn, Ba Đình",
              landlordPhoneNumber: "0912345678",
            },
          ],
        ]),
        staffMap: new Map([
          [
            "apt_warm_1",
            {
              rawTitle: "Số 12 Đào Tấn Studio",
              sourceCode: "TP-WARM-01",
              commission: "50%",
            },
          ],
        ]),
      }),
      fetchApartmentPrivateMapsByIdsServer: async () => ({
        contactMap: new Map(),
        staffMap: new Map(),
      }),
    },
  });
  snapMod.clearBaseSnapshotForTests();

  // Warm BaseSnapshot once
  await snapMod.loadApartmentBaseSnapshotSingleflight({ reason: "test_warm" });
  assert.equal(firestoreApartmentScans, 1);

  // Warm DraftInboxCache once
  const draftCacheMod = loadTs("src/lib/draft-inbox-cache.ts", {
    "@/firebase/admin-init": { adminDb: mockAdminDb },
  });
  draftCacheMod.invalidateDraftInboxServerCache();
  await draftCacheMod.getCachedDraftInboxItems();
  assert.equal(firestoreDraftScans, 1);

  // 1. check-duplicate with warm BaseSnapshot -> 0 Firestore reads for both sourceCode and district!
  const dupCacheMod = loadTs("src/lib/duplicate-candidates-cache.ts", {
    "next/cache": { unstable_cache: (fn) => fn },
    "@/firebase/admin-init": { adminDb: mockAdminDb },
    "@/lib/apartment-snapshot": snapMod,
    "@/lib/apartment-pii-server": {
      hydrateApartmentsWithPrivateServer: async () => [],
    },
  });

  const checkDupRoute = loadTs("src/app/api/apartments/check-duplicate/route.ts", {
    "next/server": {
      NextResponse: {
        json: (body, init = {}) => ({
          status: init.status || 200,
          headers: new Map(),
          json: async () => body,
        }),
      },
    },
    "@/firebase/admin-init": { adminDb: mockAdminDb },
    "@/lib/server-auth": {
      ServerAuthError: class extends Error {},
      requireActor: async () => ({ uid: "admin1", role: "admin" }),
    },
    "@/lib/apartment-snapshot": snapMod,
    "@/lib/duplicate-candidates-cache": dupCacheMod,
    "@/lib/apartment-pii-server": {
      getFullApartmentServer: async () => null,
    },
  });

  const dupRes = await checkDupRoute.POST({
    json: async () => ({
      title: "Số 12 Đào Tấn",
      address: "Số 12 Đào Tấn, Ba Đình",
      district: "Ba Đình",
      sourceCode: "TP-WARM-01",
      roomType: "1n1k",
      category: "serviced_apartment",
      price: 8.5,
      area: 45,
    }),
  });
  const dupJson = await dupRes.json();
  assert.equal(
    firestoreApartmentScans,
    1,
    "check-duplicate must NOT scan apartments collection when BaseSnapshot is warm",
  );
  assert.equal(
    firestoreCollectionGroupScans,
    0,
    "check-duplicate must NOT scan collectionGroup('private') when BaseSnapshot is warm",
  );
  assert.ok(dupJson.matches.length >= 1);
  assert.equal(dupJson.matches[0].id, "apt_warm_1");
  assert.equal(dupJson.matches[0].sourceCode, "TP-WARM-01");

  // 2. inspectDraftStorage with warm BaseSnapshot + warm DraftInboxCache -> 0 extra Firestore reads!
  const draftServerMod = loadTs("src/lib/draft-inbox-server.ts", {
    "@/firebase/admin-init": {
      adminDb: mockAdminDb,
      adminStorage: {
        bucket: () => ({
          name: "test-bucket",
          getFiles: async () => [mockStorageFiles],
        }),
      },
      adminStorageBucketName: "test-bucket",
    },
    "@/lib/apartment-snapshot": snapMod,
    "@/lib/draft-inbox-cache": draftCacheMod,
    "@/lib/apartment-cache": { revalidateApartmentListings: async () => {} },
    "@/lib/duplicate-candidates-cache": dupCacheMod,
  });

  const stats = await draftServerMod.inspectDraftStorage();
  assert.equal(
    firestoreApartmentScans,
    1,
    "inspectDraftStorage must reuse warm BaseSnapshot with 0 Firestore apartment scans",
  );
  assert.equal(
    firestoreDraftScans,
    1,
    "inspectDraftStorage must reuse warm DraftInboxCache with 0 Firestore draft scans",
  );
  assert.equal(stats.totalFiles, 3);
  assert.equal(stats.referencedFiles, 2); // live_shared.jpg + draft_only.jpg
  assert.equal(stats.orphanFiles, 1); // truly_orphan.jpg
  assert.deepEqual(stats.orphanPaths, ["apartments/draft-inbox/truly_orphan.jpg"]);

  snapMod.clearBaseSnapshotForTests();
  draftCacheMod.invalidateDraftInboxServerCache();
});
