const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./load-typescript.cjs");

const VALID_SHEET_URL =
  "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=0";
const VALID_SHEET_URL_2 =
  "https://drive.google.com/drive/folders/1XyZ9876543210AbCdEf";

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
            set: (k, v) => headers.set(String(k).toLowerCase(), String(v)),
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

test("normalizeInventorySheetUrl & canViewInventorySheet validate safe protocols and roles", () => {
  const {
    normalizeInventorySheetUrl,
    getSafeInventorySheetUrl,
    canViewInventorySheet,
  } = load("src/lib/inventory-sheet.ts");

  assert.deepEqual(normalizeInventorySheetUrl(""), { ok: true, value: "" });
  assert.deepEqual(normalizeInventorySheetUrl(undefined), { ok: true, value: "" });
  assert.deepEqual(normalizeInventorySheetUrl(`  ${VALID_SHEET_URL}  `), {
    ok: true,
    value: VALID_SHEET_URL,
  });
  assert.equal(getSafeInventorySheetUrl(VALID_SHEET_URL_2), VALID_SHEET_URL_2);
  assert.equal(
    getSafeInventorySheetUrl("http://sheets.internal.example/apt-1"),
    "http://sheets.internal.example/apt-1",
  );

  for (const unsafe of [
    "javascript:alert(1)",
    "JAVASCRIPT:void(0)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://files.example.com/sheet.xlsx",
    "/relative/path",
    "https://docs.google.com/with space",
    `https://docs.google.com/${"a".repeat(2050)}`,
  ]) {
    assert.equal(
      normalizeInventorySheetUrl(unsafe).ok,
      false,
      `Expected unsafe URL to be rejected: ${unsafe}`,
    );
    assert.equal(getSafeInventorySheetUrl(unsafe), null);
  }

  assert.equal(canViewInventorySheet("admin"), true);
  assert.equal(canViewInventorySheet("director"), true);
  assert.equal(canViewInventorySheet("agent"), true);
  assert.equal(canViewInventorySheet("collaborator"), false);
  assert.equal(canViewInventorySheet("landlord"), false);
  assert.equal(canViewInventorySheet("user"), false);
  assert.equal(canViewInventorySheet(null), false);
  assert.equal(canViewInventorySheet(undefined), false);
});

test("sourceCode supports 5-digit HN-00001 format while preserving HR-xxxxxx public code", () => {
  const {
    getDisplaySourceCode,
    getPublicListingCode,
    hasHyphenSourceCode,
  } = load("src/lib/source-code.ts");

  assert.equal(hasHyphenSourceCode("HN-00001"), true);
  assert.equal(getPublicListingCode("apt-1", 105), "HR-000105");
  assert.equal(getDisplaySourceCode("HN-00001", "admin", "apt-1", 105), "HN-00001");
  assert.equal(getDisplaySourceCode("HN-00001", "director", "apt-1", 105), "HN-00001");
  assert.equal(getDisplaySourceCode("HN-00001", "agent", "apt-1", 105), "HN-00001");
  assert.equal(getDisplaySourceCode("HN-00001", "collaborator", "apt-1", 105), "HR-000105");
  assert.equal(getDisplaySourceCode("HN-00001", "user", "apt-1", 105), "HR-000105");
  assert.equal(getDisplaySourceCode("HN-00001", null, "apt-1", 105), "HR-000105");
});

test("PII split, public mappers, CTV share kit, ops-sync, partner-sync & firestore.rules never leak inventorySheetUrl", () => {
  const {
    ROOT_PII_FORBIDDEN_FIELDS,
    splitApartmentWritePayload,
    mergeApartmentPrivateDocs,
  } = load("src/lib/apartment-pii.ts");
  const { toApartment } = load("src/lib/apartment-doc-mapper.ts");
  const { toPublicApartment, toApartmentCardPayload } = load(
    "src/lib/apartment-mapper.ts",
  );
  const { buildZaloSharePost } = load("src/lib/ctv-share-kit.ts");
  const { buildOutboundApartmentPayload } = load(
    "src/lib/partner-sync-server.ts",
    {
      "@/firebase/admin-init": { adminDb: {} },
    },
  );
  const { mapPublicIndexItemToOpsListing, getOpsListingDetailsPayload, clearOpsSyncCachesForTests } =
    load("src/lib/ops-sync-server.ts", {
      "@/firebase/admin-init": { adminDb: {} },
      "@/lib/apartment-snapshot": {
        loadPublicApartmentsIndex: async () => ({
          schemaVersion: 1,
          generatedAt: Date.now(),
          count: 1,
          items: [
            {
              id: "apt-ops-1",
              publicNumber: 88,
              title: "Studio Tây Hồ",
              displayAddress: "Tây Hồ",
              slug: "studio-tay-ho-hr-000088",
              category: "serviced_apartment",
              roomType: "studio",
              district: "Tây Hồ",
              area: 35,
              price: 7.5,
              status: "available",
              submissionStatus: "published",
              tags: [],
              imageUrls: ["https://cdn.example.com/1.jpg"],
              isFeatured: false,
              hasSeoVi: false,
              hasSeoEn: false,
              hasLegacyRoot: false,
              hasMissingLeaseTerms: false,
              createdAtSec: 1700000000,
              updatedAtSec: 1700000000,
              inventorySheetUrl: VALID_SHEET_URL,
            },
          ],
        }),
        getPublicApartmentIndexByIdMap: () => new Map(),
      },
    });
  clearOpsSyncCachesForTests();

  assert.equal(ROOT_PII_FORBIDDEN_FIELDS.includes("inventorySheetUrl"), true);

  const { publicDoc, contactDoc, staffDoc } = splitApartmentWritePayload(
    {
      title: "Studio Tây Hồ",
      sourceCode: "HN-00001",
      category: "serviced_apartment",
      roomType: "studio",
      district: "Tây Hồ",
      area: 35,
      price: 7.5,
      address: "Số 12 Ngõ 50 Đặng Thai Mai",
      landlordPhoneNumber: "0912345678",
      inventorySheetUrl: VALID_SHEET_URL,
      commission: "50%",
      details: "Full đồ thoáng sáng",
      imageUrls: ["https://cdn.example.com/1.jpg"],
    },
    { publicNumber: 88 },
  );

  assert.equal("inventorySheetUrl" in publicDoc, false);
  assert.equal("inventorySheetUrl" in staffDoc, false);
  assert.equal(contactDoc.inventorySheetUrl, VALID_SHEET_URL);
  assert.equal(
    JSON.stringify(publicDoc.searchKeywords).includes("spreadsheets"),
    false,
  );

  // Landlord-owned listing never stores or merges inventorySheetUrl
  const landlordSplit = splitApartmentWritePayload({
    title: "Căn hộ chủ nhà",
    district: "Ba Đình",
    roomType: "1n1k",
    area: 45,
    price: 9,
    address: "Ba Đình",
    landlordId: "landlord-uid-99",
    inventorySheetUrl: VALID_SHEET_URL,
    details: "Chủ nhà gửi",
  });
  assert.equal("inventorySheetUrl" in landlordSplit.contactDoc, false);
  const mergedLandlord = mergeApartmentPrivateDocs(
    { id: "apt-l1", landlordId: "landlord-uid-99" },
    { landlordId: "landlord-uid-99", inventorySheetUrl: VALID_SHEET_URL },
    null,
  );
  assert.equal("inventorySheetUrl" in mergedLandlord, false);

  // Non-landlord merges inventorySheetUrl cleanly
  const mergedAdmin = mergeApartmentPrivateDocs(
    { id: "apt-1", title: "Studio Tây Hồ", district: "Tây Hồ" },
    contactDoc,
    staffDoc,
  );
  assert.equal(mergedAdmin.inventorySheetUrl, VALID_SHEET_URL);

  // Root doc mapper strips stray inventorySheetUrl
  const fromRoot = toApartment({
    id: "apt-1",
    data: () => ({
      title: "Studio",
      district: "Tây Hồ",
      inventorySheetUrl: VALID_SHEET_URL,
    }),
  });
  assert.equal("inventorySheetUrl" in fromRoot, false);

  // Public mappers & CTV Zalo share kit never contain inventorySheetUrl
  const pubApt = toPublicApartment(mergedAdmin);
  const cardApt = toApartmentCardPayload(mergedAdmin);
  assert.equal("inventorySheetUrl" in pubApt, false);
  assert.equal("inventorySheetUrl" in cardApt, false);
  assert.equal(JSON.stringify(pubApt).includes("spreadsheets"), false);
  assert.equal(JSON.stringify(cardApt).includes("spreadsheets"), false);

  const zaloPost = buildZaloSharePost(mergedAdmin, {
    shareUrl: "https://hanoiresidences.vn/can-ho/test-hr-000088",
  });
  assert.equal(zaloPost.includes("spreadsheets"), false);
  assert.equal(zaloPost.includes(VALID_SHEET_URL), false);

  // Ops-sync listings & partner-sync outbound payload never leak inventorySheetUrl
  const opsListing = mapPublicIndexItemToOpsListing({
    id: "apt-ops-1",
    publicNumber: 88,
    title: "Studio Tây Hồ",
    displayAddress: "Tây Hồ",
    slug: "studio-tay-ho-hr-000088",
    category: "serviced_apartment",
    roomType: "studio",
    district: "Tây Hồ",
    area: 35,
    price: 7.5,
    status: "available",
    submissionStatus: "published",
    tags: [],
    imageUrls: ["https://cdn.example.com/1.jpg"],
    isFeatured: false,
    hasSeoVi: false,
    hasSeoEn: false,
    hasLegacyRoot: false,
    hasMissingLeaseTerms: false,
    createdAtSec: 1700000000,
    updatedAtSec: 1700000000,
    inventorySheetUrl: VALID_SHEET_URL,
  });
  assert.equal("inventorySheetUrl" in opsListing, false);
  assert.equal(JSON.stringify(opsListing).includes("spreadsheets"), false);

  const partnerTrusted = buildOutboundApartmentPayload({
    apartmentId: "apt-1",
    publicNumber: 88,
    apartmentData: mergedAdmin,
    originSiteId: "site-a",
    mode: "trusted",
  });
  assert.equal("inventorySheetUrl" in partnerTrusted.apartment, false);
  assert.equal(JSON.stringify(partnerTrusted).includes("spreadsheets"), false);

  // Firestore rules check
  const rulesText = fs.readFileSync(
    path.join(process.cwd(), "firestore.rules"),
    "utf8",
  );
  assert.match(rulesText, /noRootPiiFields[\s\S]*'inventorySheetUrl'/);
  assert.match(rulesText, /!\('inventorySheetUrl' in request\.resource\.data\)/);
  // Ensure ops-sync details loader reference exists too
  assert.equal(typeof getOpsListingDetailsPayload, "function");
});

test("ops-sync listings/details (ctv_safe) strips inventorySheetUrl even when contact doc has it", async () => {
  const docs = new Map([
    [
      "apartments/apt-ops-1",
      {
        title: "Studio Tây Hồ",
        district: "Tây Hồ",
        category: "serviced_apartment",
        roomType: "studio",
        price: 7.5,
        area: 35,
        status: "available",
        submissionStatus: "published",
        publicNumber: 88,
        imageUrls: ["https://cdn.example.com/1.jpg"],
      },
    ],
    [
      "apartments/apt-ops-1/private/staff",
      {
        sourceCode: "HN-00001",
        commission: "50%",
        details: "Full đồ cơ bản",
      },
    ],
    [
      "apartments/apt-ops-1/private/contact",
      {
        address: "Số 12 Ngõ 50 Đặng Thai Mai",
        landlordPhoneNumber: "0912345678",
        inventorySheetUrl: VALID_SHEET_URL,
      },
    ],
  ]);

  const adminDbMock = {
    doc: (p) => ({ path: p, id: p.split("/").at(-1) }),
    getAll: async (...refs) =>
      refs.map((r) => ({
        id: r.id,
        exists: docs.has(r.path),
        data: () => docs.get(r.path),
      })),
  };

  const {
    getOpsListingDetailsPayload,
    parseOpsListingDetailsParams,
    clearOpsSyncCachesForTests,
  } = load("src/lib/ops-sync-server.ts", {
    "@/firebase/admin-init": { adminDb: adminDbMock },
    "@/lib/apartment-snapshot": {
      loadPublicApartmentsIndex: async () => ({
        schemaVersion: 1,
        generatedAt: Date.now(),
        count: 1,
        items: [
          {
            id: "apt-ops-1",
            publicNumber: 88,
            title: "Studio Tây Hồ",
            displayAddress: "Tây Hồ",
            slug: "studio-tay-ho-hr-000088",
            category: "serviced_apartment",
            roomType: "studio",
            district: "Tây Hồ",
            area: 35,
            price: 7.5,
            status: "available",
            submissionStatus: "published",
            tags: [],
            imageUrls: ["https://cdn.example.com/1.jpg"],
            isFeatured: false,
            hasSeoVi: false,
            hasSeoEn: false,
            hasLegacyRoot: false,
            hasMissingLeaseTerms: false,
            createdAtSec: 1700000000,
            updatedAtSec: 1700000000,
          },
        ],
      }),
      getPublicApartmentIndexByIdMap: () => new Map(),
    },
  });
  clearOpsSyncCachesForTests();

  const params = parseOpsListingDetailsParams(
    new URLSearchParams("ids=apt-ops-1"),
  );
  const payload = await getOpsListingDetailsPayload(params);
  assert.equal(payload.businessData.items.length, 1);
  const serialized = JSON.stringify(payload.businessData);
  assert.equal(serialized.includes("inventorySheetUrl"), false);
  assert.equal(serialized.includes("spreadsheets"), false);
  assert.equal(serialized.includes("0912345678"), false);
});

test("GET /api/internal/apartments/[id]/inventory-sheet enforces RBAC, no-store, cold-start 1-read limit, and overlay coherence", async () => {
  const docs = new Map([
    ["users/admin", { role: "admin", email: "admin@test.vn" }],
    ["users/director", { role: "director", email: "dir@test.vn" }],
    ["users/agent", { role: "agent", email: "agent@test.vn" }],
    ["users/ctv", { role: "collaborator", email: "ctv@test.vn" }],
    ["users/landlord", { role: "landlord", email: "ll@test.vn" }],
    ["users/customer", { role: "user", email: "u@test.vn" }],
    [
      "apartments/apt-1/private/contact",
      {
        address: "Số 10 Xuân Diệu",
        landlordPhoneNumber: "0911222333",
        adminNotes: "Bí mật nội bộ",
        inventorySheetUrl: VALID_SHEET_URL,
      },
    ],
    [
      "apartments/apt-ll/private/contact",
      {
        landlordId: "landlord",
        landlordPhoneNumber: "0988777666",
        inventorySheetUrl: VALID_SHEET_URL,
      },
    ],
  ]);

  const readPaths = [];
  let collectionScanCalled = false;
  const adminDbMock = {
    doc: (p) => ({
      path: p,
      id: p.split("/").at(-1),
      get: async () => {
        readPaths.push(p);
        return {
          id: p.split("/").at(-1),
          exists: docs.has(p),
          data: () => docs.get(p),
        };
      },
    }),
    collection: () => {
      collectionScanCalled = true;
      throw new Error("Cold-start must NEVER scan collection apartments!");
    },
    collectionGroup: () => {
      collectionScanCalled = true;
      throw new Error("Cold-start must NEVER scan collectionGroup private!");
    },
  };

  // Clear global RAM caches before test
  globalThis.__hrBaseSnapshot = null;
  globalThis.__hrRuntimeOverlay = new Map();

  const { patchCachedApartments } = load("src/lib/apartment-snapshot.ts", {
    "next/server": { after: () => {} },
    "@/firebase/admin-init": {
      adminDb: adminDbMock,
      adminStorage: { bucket: () => ({ file: () => ({}) }) },
      adminStorageBucketName: "test-bucket",
    },
  });

  const { GET } = load(
    "src/app/api/internal/apartments/[id]/inventory-sheet/route.ts",
    {
      "next/server": makeNextResponseStub(),
      "@/firebase/admin-init": {
        adminDb: adminDbMock,
        adminAuth: { verifyIdToken: async (tok) => ({ uid: tok }) },
      },
      "@/lib/apartment-snapshot": load("src/lib/apartment-snapshot.ts", {
        "next/server": { after: () => {} },
        "@/firebase/admin-init": {
          adminDb: adminDbMock,
          adminStorage: { bucket: () => ({ file: () => ({}) }) },
          adminStorageBucketName: "test-bucket",
        },
      }),
    },
  );

  const callGet = (aptId, token) =>
    GET(
      makeRequest(
        `https://hanoiresidences.vn/api/internal/apartments/${aptId}/inventory-sheet`,
        { token },
      ),
      { params: Promise.resolve({ id: aptId }) },
    );

  // 1. Denied roles
  assert.equal((await callGet("apt-1", undefined)).status, 401);
  assert.equal((await callGet("apt-1", "customer")).status, 403);
  assert.equal((await callGet("apt-1", "landlord")).status, 403);
  assert.equal((await callGet("apt-1", "ctv")).status, 403);

  // 2. Allowed roles on cold RAM: reads ONLY 1 contact doc (plus user auth doc), never scans BaseSnapshot, never leaks phone/notes
  readPaths.length = 0;
  for (const roleToken of ["admin", "director", "agent"]) {
    readPaths.length = 0;
    const res = await callGet("apt-1", roleToken);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    const body = await res.json();
    assert.deepEqual(body, { inventorySheetUrl: VALID_SHEET_URL });
    assert.equal(collectionScanCalled, false);
    const nonUserReads = readPaths.filter((p) => !p.startsWith("users/"));
    assert.deepEqual(nonUserReads, ["apartments/apt-1/private/contact"]);
  }

  // 3. Landlord-owned listing returns null even if stray field existed
  const llRes = await callGet("apt-ll", "agent");
  assert.equal(llRes.status, 200);
  assert.deepEqual(await llRes.json(), { inventorySheetUrl: null });

  // 4. RuntimeOverlay patch updates agent view immediately with 0 apartment Firestore reads
  patchCachedApartments(
    [
      {
        id: "apt-1",
        privatePatch: { inventorySheetUrl: VALID_SHEET_URL_2 },
      },
    ],
    { scheduleSnapshotSync: false },
  );
  readPaths.length = 0;
  const warmRes = await callGet("apt-1", "agent");
  assert.equal(warmRes.status, 200);
  assert.deepEqual(await warmRes.json(), {
    inventorySheetUrl: VALID_SHEET_URL_2,
  });
  const warmAptReads = readPaths.filter((p) => !p.startsWith("users/"));
  assert.deepEqual(warmAptReads, []);
});

test("POST /api/apartments/create carries valid inventorySheetUrl for admin, rejects unsafe URL & blocks landlord", async () => {
  const records = new Map([
    ["listingCounters/apartments", { last: 2000 }],
    ["users/admin", { role: "admin" }],
    ["users/landlord", { role: "landlord" }],
  ]);
  globalThis.__hrBaseSnapshot = null;
  globalThis.__hrRuntimeOverlay = new Map();

  const snapshot = (p) => ({
    id: p.split("/").at(-1),
    exists: records.has(p),
    data: () => records.get(p),
  });
  const makeDocRef = (p) => ({
    path: p,
    id: p.split("/").at(-1),
    get: async () => snapshot(p),
  });
  const db = {
    doc: makeDocRef,
    collection: (name) => ({
      doc: (id) => makeDocRef(`${name}/${id || `doc_${records.size + 1}`}`),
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

  const { POST } = load("src/app/api/apartments/create/route.ts", {
    "next/server": { ...makeNextResponseStub(), after: () => {} },
    "next/cache": { revalidateTag: () => {}, revalidatePath: () => {} },
    "firebase-admin/firestore": { FieldValue: { serverTimestamp: () => "ts" } },
    "@/firebase/admin-init": {
      adminDb: db,
      adminAuth: { verifyIdToken: async (t) => ({ uid: t }) },
      adminStorage: { bucket: () => ({ file: () => ({}) }) },
      adminStorageBucketName: "test-bucket",
    },
    "@/lib/utils": { generateSearchKeywords: (v) => [v] },
    "@/lib/apartment-cache": { revalidateApartmentListings: async () => {} },
  });

  const baseData = {
    title: "Studio Đặng Thai Mai",
    roomType: "studio",
    district: "Tây Hồ",
    area: 35,
    price: 8,
    details: "Phòng thoáng sáng đầy đủ nội thất cơ bản.",
    imageUrls: [],
    status: "available",
  };

  // 1. Admin creates with 5-digit HN-00001 + valid inventorySheetUrl
  const okId = "11111111-1111-4111-8111-111111111111";
  const okRes = await POST(
    makeRequest("https://hanoiresidences.vn/api/apartments/create", {
      token: "admin",
      body: {
        kind: "admin",
        requestId: okId,
        data: {
          ...baseData,
          sourceCode: "HN-00001",
          address: "Số 12 Đặng Thai Mai",
          landlordPhoneNumber: "0912345678",
          inventorySheetUrl: VALID_SHEET_URL,
          tags: [],
        },
      },
    }),
  );
  assert.equal(okRes.status, 200);
  assert.equal("inventorySheetUrl" in records.get(`apartments/${okId}`), false);
  assert.equal(
    "inventorySheetUrl" in records.get(`apartments/${okId}/private/staff`),
    false,
  );
  assert.equal(
    records.get(`apartments/${okId}/private/staff`).sourceCode,
    "HN-00001",
  );
  assert.equal(
    records.get(`apartments/${okId}/private/contact`).inventorySheetUrl,
    VALID_SHEET_URL,
  );

  // 2. Admin with unsafe javascript: URL rejected with 400
  const badId = "22222222-2222-4222-8222-222222222222";
  const badRes = await POST(
    makeRequest("https://hanoiresidences.vn/api/apartments/create", {
      token: "admin",
      body: {
        kind: "admin",
        requestId: badId,
        data: {
          ...baseData,
          sourceCode: "HN-00002",
          address: "Số 14 Đặng Thai Mai",
          landlordPhoneNumber: "0912345678",
          inventorySheetUrl: "javascript:alert(1)",
          tags: [],
        },
      },
    }),
  );
  assert.equal(badRes.status, 400);
  assert.equal(records.has(`apartments/${badId}`), false);

  // 3. Landlord attempting to pass inventorySheetUrl rejected with 400
  const llId = "33333333-3333-4333-8333-333333333333";
  const llRes = await POST(
    makeRequest("https://hanoiresidences.vn/api/apartments/create", {
      token: "landlord",
      body: {
        kind: "landlord",
        requestId: llId,
        data: {
          ...baseData,
          contactPhone: "0912345678",
          inventorySheetUrl: VALID_SHEET_URL,
        },
      },
    }),
  );
  assert.equal(llRes.status, 400);
  assert.equal(records.has(`apartments/${llId}`), false);
});

test("Draft inbox lite projection & Push Suggestion analysis handle inventorySheetUrl as optional suggestion", () => {
  const { toLiteDraftInboxItem } = load("src/lib/draft-inbox.ts");
  const { analyzePushSuggestionItem } = load("src/lib/push-suggestion-diff.ts");

  const draft = {
    id: "draft_push_sheet_1",
    dedupeKey: "dk_sheet_1",
    sourceApp: "tp_source",
    entryType: "push_suggestion",
    sourcePostedAt: "10:00 27/12/2026",
    cardSummary: "Studio Tây Hồ",
    rawText: "Phòng studio thoáng sáng 35m2 giá 7.5tr",
    expectedMediaCount: 3,
    downloadedImageCount: 3,
    uploadedImageCount: 0,
    skippedVideoCount: 0,
    truncatedImageCount: 0,
    storagePaths: [],
    imageMatchCount: 3,
    duplicateWarnings: [
      {
        id: "apt_live_sheet_1",
        publicNumber: 501,
        sourceCode: "HN-00001",
        title: "Studio Tây Hồ",
        price: 7.5,
        area: 35,
        roomType: "studio",
        landlordPhoneNumber: "0912345678",
        imageMatchCount: 3,
        confidence: "high",
        reason: "Trùng 3 ảnh",
      },
    ],
    apartment: {
      title: "Studio Tây Hồ",
      sourceCode: "HN-00001",
      roomName: "P302",
      category: "serviced_apartment",
      roomType: "studio",
      district: "Tây Hồ",
      area: 35,
      price: 7.5,
      commission: "50%",
      details: "Phòng studio thoáng sáng 35m2 giá 7.5tr",
      address: "Số 12 Đặng Thai Mai",
      landlordPhoneNumber: "0912345678",
      inventorySheetUrl: VALID_SHEET_URL_2,
      status: "available",
      tags: [],
      imageUrls: [
        "https://cdn.example.com/1.jpg",
        "https://cdn.example.com/2.jpg",
      ],
      serviceFees: "",
      electricityFee: "",
      waterFee: "",
      internetFee: "",
      deposit: "1 tháng",
      minimumLease: "12 tháng",
      availabilityCheckedAt: "2026-12-27",
    },
    reviewStatus: "pending",
    createdAt: "2026-12-27T03:00:00Z",
    updatedAt: "2026-12-27T03:00:00Z",
  };

  const lite = toLiteDraftInboxItem(draft);
  assert.equal(lite.isLite, true);
  assert.equal(lite.rawText, "");
  assert.equal(lite.apartment.details, "");
  assert.equal(lite.apartment.inventorySheetUrl, VALID_SHEET_URL_2);

  // Case 1: Live apartment has an older sheet link -> replace_existing, diffs unaffected
  const liveMapReplace = new Map([
    [
      "apt_live_sheet_1",
      {
        id: "apt_live_sheet_1",
        exists: true,
        publicNumber: 501,
        title: "Studio Tây Hồ",
        district: "Tây Hồ",
        sourceCode: "HN-00001",
        landlordPhoneNumber: "0912345678",
        inventorySheetUrl: VALID_SHEET_URL,
        price: 7.5,
        area: 35,
        roomType: "studio",
        status: "available",
        details: "Phòng studio thoáng sáng 35m2 giá 7.5tr",
      },
    ],
  ]);
  const analysisReplace = analyzePushSuggestionItem(draft, liveMapReplace);
  assert.equal(analysisReplace.hasSubstantiveDiff, false);
  assert.equal(analysisReplace.isCleanForQuickPush, true);
  assert.deepEqual(analysisReplace.inventorySheetSuggestion, {
    currentUrl: VALID_SHEET_URL,
    suggestedUrl: VALID_SHEET_URL_2,
    mode: "replace_existing",
  });

  // Case 2: Live apartment is empty -> fill_empty
  const liveMapEmpty = new Map([
    [
      "apt_live_sheet_1",
      { ...liveMapReplace.get("apt_live_sheet_1"), inventorySheetUrl: "" },
    ],
  ]);
  const analysisEmpty = analyzePushSuggestionItem(draft, liveMapEmpty);
  assert.deepEqual(analysisEmpty.inventorySheetSuggestion, {
    currentUrl: "",
    suggestedUrl: VALID_SHEET_URL_2,
    mode: "fill_empty",
  });

  // Case 3: Landlord-owned live apartment -> no suggestion allowed
  const liveMapLandlord = new Map([
    [
      "apt_live_sheet_1",
      {
        ...liveMapReplace.get("apt_live_sheet_1"),
        landlordId: "landlord-uid-1",
      },
    ],
  ]);
  const analysisLandlord = analyzePushSuggestionItem(draft, liveMapLandlord);
  assert.equal(analysisLandlord.inventorySheetSuggestion, null);
});

test("POST /api/draft-inbox/apply-push-updates & batch-push never auto-overwrite sheet, apply only on opt-in, skip AI on push_only, and block landlord listings", async () => {
  const docs = new Map();
  let aiCallCount = 0;

  const resetFixtures = () => {
    docs.clear();
    aiCallCount = 0;
    globalThis.__hrBaseSnapshot = null;
    globalThis.__hrRuntimeOverlay = new Map();

    docs.set("users/admin", { role: "admin", displayName: "Admin" });
    docs.set("apartments/apt_1", {
      title: "Studio Tây Hồ",
      district: "Tây Hồ",
      price: 7.5,
      area: 35,
      roomType: "studio",
      status: "available",
      submissionStatus: "published",
      publicNumber: 501,
    });
    docs.set("apartments/apt_1/private/contact", {
      address: "Số 12 Đặng Thai Mai",
      landlordPhoneNumber: "0912345678",
      inventorySheetUrl: VALID_SHEET_URL,
    });
    docs.set("apartments/apt_1/private/staff", {
      sourceCode: "HN-00001",
      commission: "50%",
      details: "Phòng cũ",
    });

    docs.set("apartments/apt_ll", {
      title: "Căn hộ chủ nhà",
      district: "Ba Đình",
      price: 8,
      area: 40,
      roomType: "1n1k",
      status: "available",
      submissionStatus: "published",
      publicNumber: 502,
      landlordId: "landlord-uid-1",
    });
    docs.set("apartments/apt_ll/private/contact", {
      landlordId: "landlord-uid-1",
      address: "Ba Đình",
      landlordPhoneNumber: "0988777666",
    });
    docs.set("apartments/apt_ll/private/staff", {
      sourceCode: "",
      details: "Tin chủ nhà",
    });

    docs.set("apartment_draft_inbox/draft_1", {
      entryType: "push_suggestion",
      reviewStatus: "pending",
      apartment: {
        title: "Studio Tây Hồ",
        sourceCode: "HN-00001",
        price: 7.5,
        area: 35,
        roomType: "studio",
        district: "Tây Hồ",
        details: "Phòng mới",
        inventorySheetUrl: VALID_SHEET_URL_2,
      },
    });
    docs.set("apartment_draft_inbox/draft_2", {
      entryType: "push_suggestion",
      reviewStatus: "pending",
      apartment: {
        title: "Căn hộ chủ nhà",
        sourceCode: "HN-00002",
        price: 8,
        area: 40,
        roomType: "1n1k",
        district: "Ba Đình",
        details: "Tin chủ nhà",
        inventorySheetUrl: VALID_SHEET_URL_2,
      },
    });
    docs.set("apartment_draft_inbox/draft_bad", {
      entryType: "push_suggestion",
      reviewStatus: "pending",
      apartment: {
        title: "Studio Tây Hồ",
        sourceCode: "HN-00001",
        price: 7.5,
        area: 35,
        roomType: "studio",
        district: "Tây Hồ",
        details: "Phòng mới",
        inventorySheetUrl: "javascript:alert(1)",
      },
    });
  };

  const makeSnap = (p) => ({
    id: p.split("/").at(-1),
    exists: docs.has(p),
    data: () => docs.get(p),
  });
  const adminDbMock = {
    doc: (p) => ({
      path: p,
      id: p.split("/").at(-1),
      get: async () => makeSnap(p),
    }),
    getAll: async (...args) => {
      const refs = args.filter((a) => a && typeof a.path === "string");
      return refs.map((r) => makeSnap(r.path));
    },
    batch: () => {
      const ops = [];
      return {
        set: (ref, data, opts) => ops.push({ type: "set", ref, data, opts }),
        update: (ref, data) => ops.push({ type: "update", ref, data }),
        commit: async () => {
          for (const op of ops) {
            const prev = docs.get(op.ref.path) || {};
            if (op.type === "set" && !op.opts?.merge) {
              docs.set(op.ref.path, { ...op.data });
            } else {
              docs.set(op.ref.path, { ...prev, ...op.data });
            }
          }
        },
      };
    },
  };

  const sharedMocks = {
    "next/server": { ...makeNextResponseStub(), after: () => {} },
    "firebase-admin/firestore": {
      FieldValue: { delete: () => undefined, serverTimestamp: () => "ts" },
      Timestamp: {
        fromMillis: (ms) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0 }),
      },
    },
    "@/firebase/admin-init": {
      adminDb: adminDbMock,
      adminAuth: { verifyIdToken: async (t) => ({ uid: t }) },
      adminStorage: { bucket: () => ({ file: () => ({}) }) },
      adminStorageBucketName: "test-bucket",
    },
    "@/lib/apartment-cache": { revalidateApartmentListings: async () => {} },
    "@/ai/flows/generate-listing-summary": {
      generateListingSummariesBatch: async () => {
        aiCallCount += 1;
        throw new Error("AI must not be called in push_only mode!");
      },
      isAiProviderPausedError: () => false,
    },
  };

  const applyRoute = load(
    "src/app/api/draft-inbox/apply-push-updates/route.ts",
    sharedMocks,
  );
  const batchPushRoute = load(
    "src/app/api/draft-inbox/batch-push/route.ts",
    sharedMocks,
  );
  const snapshotMod = load("src/lib/apartment-snapshot.ts", sharedMocks);

  // A. apply-push-updates WITHOUT applyInventorySheetUrl -> keeps old sheet link, 0 AI calls
  resetFixtures();
  const keepRes = await applyRoute.POST(
    makeRequest("https://hanoiresidences.vn/api/draft-inbox/apply-push-updates", {
      token: "admin",
      body: {
        actionMode: "push_only",
        items: [{ draftId: "draft_1", apartmentId: "apt_1", publicNumber: 501 }],
      },
    }),
  );
  assert.equal(keepRes.status, 200);
  const keepJson = await keepRes.json();
  assert.equal(keepJson.resolvedDrafts[0].inventorySheetUpdated, false);
  assert.equal(
    docs.get("apartments/apt_1/private/contact").inventorySheetUrl,
    VALID_SHEET_URL,
  );
  assert.equal(aiCallCount, 0);

  // B. apply-push-updates WITH applyInventorySheetUrl: true + push_only -> updates sheet, patches overlay, 0 AI calls
  resetFixtures();
  const applyRes = await applyRoute.POST(
    makeRequest("https://hanoiresidences.vn/api/draft-inbox/apply-push-updates", {
      token: "admin",
      body: {
        actionMode: "push_only",
        items: [
          {
            draftId: "draft_1",
            apartmentId: "apt_1",
            publicNumber: 501,
            applyInventorySheetUrl: true,
          },
        ],
      },
    }),
  );
  assert.equal(applyRes.status, 200);
  const applyJson = await applyRes.json();
  assert.equal(applyJson.resolvedDrafts[0].inventorySheetUpdated, true);
  assert.equal(
    docs.get("apartments/apt_1/private/contact").inventorySheetUrl,
    VALID_SHEET_URL_2,
  );
  assert.equal(
    snapshotMod.peekWarmApartmentInventorySheet("apt_1").inventorySheetUrl,
    VALID_SHEET_URL_2,
  );
  assert.equal(aiCallCount, 0);

  // C. apply-push-updates rejects landlord-owned apartment & unsafe URL when applyInventorySheetUrl: true
  resetFixtures();
  const lockedRes = await applyRoute.POST(
    makeRequest("https://hanoiresidences.vn/api/draft-inbox/apply-push-updates", {
      token: "admin",
      body: {
        actionMode: "push_only",
        items: [
          {
            draftId: "draft_1",
            apartmentId: "apt_ll",
            applyInventorySheetUrl: true,
          },
          {
            draftId: "draft_bad",
            apartmentId: "apt_1",
            applyInventorySheetUrl: true,
          },
        ],
      },
    }),
  );
  assert.equal(lockedRes.status, 200);
  const lockedJson = await lockedRes.json();
  assert.equal(lockedJson.resolvedDrafts.length, 0);
  assert.equal(lockedJson.failedItems.length, 2);
  assert.equal(lockedJson.failedItems[0].code, "LANDLORD_APARTMENT_SHEET_LOCKED");
  assert.equal(lockedJson.failedItems[1].code, "INVALID_INVENTORY_SHEET_URL");
  assert.equal(
    "inventorySheetUrl" in docs.get("apartments/apt_ll/private/contact"),
    false,
  );
  assert.equal(
    docs.get("apartments/apt_1/private/contact").inventorySheetUrl,
    VALID_SHEET_URL,
  );

  // D. batch-push: default false preserves old link; explicit true updates link + RuntimeOverlay; landlord blocked
  resetFixtures();
  const bpKeep = await batchPushRoute.POST(
    makeRequest("https://hanoiresidences.vn/api/draft-inbox/batch-push", {
      token: "admin",
      body: {
        items: [{ draftId: "draft_1", apartmentId: "apt_1", publicNumber: 501 }],
      },
    }),
  );
  assert.equal(bpKeep.status, 200);
  assert.equal(
    docs.get("apartments/apt_1/private/contact").inventorySheetUrl,
    VALID_SHEET_URL,
  );

  resetFixtures();
  const bpApply = await batchPushRoute.POST(
    makeRequest("https://hanoiresidences.vn/api/draft-inbox/batch-push", {
      token: "admin",
      body: {
        items: [
          {
            draftId: "draft_1",
            apartmentId: "apt_1",
            publicNumber: 501,
            applyInventorySheetUrl: true,
          },
          {
            draftId: "draft_2",
            apartmentId: "apt_ll",
            publicNumber: 502,
            applyInventorySheetUrl: true,
          },
        ],
      },
    }),
  );
  assert.equal(bpApply.status, 200);
  const bpApplyJson = await bpApply.json();
  assert.equal(bpApplyJson.resolvedDrafts.length, 1);
  assert.equal(bpApplyJson.resolvedDrafts[0].inventorySheetUpdated, true);
  assert.equal(bpApplyJson.failedDrafts.length, 1);
  assert.equal(bpApplyJson.failedDrafts[0].apartmentId, "apt_ll");
  assert.equal(
    "inventorySheetUrl" in docs.get("apartments/apt_ll/private/contact"),
    false,
  );
  assert.equal(
    docs.get("apartments/apt_1/private/contact").inventorySheetUrl,
    VALID_SHEET_URL_2,
  );
  assert.equal(
    snapshotMod.peekWarmApartmentInventorySheet("apt_1").inventorySheetUrl,
    VALID_SHEET_URL_2,
  );
  assert.equal(aiCallCount, 0);
});

test("UI components open inventorySheetUrl with rel=noopener noreferrer and isolate agent vs CTV/public", () => {
  const pdpClient = fs.readFileSync(
    path.join(process.cwd(), "src/components/apartment-details-page-client.tsx"),
    "utf8",
  );
  const pdpInfo = fs.readFileSync(
    path.join(process.cwd(), "src/components/apartment-information.tsx"),
    "utf8",
  );
  const aptForm = fs.readFileSync(
    path.join(process.cwd(), "src/components/apartment-form.tsx"),
    "utf8",
  );

  // Only agent calls /inventory-sheet API on PDP; CTV/public/landlord never call it
  assert.match(pdpClient, /if \(!isAgent \|\| !user \|\| !initialApartment\.id\) return;/);
  assert.match(pdpClient, /\/api\/internal\/apartments\/.*\/inventory-sheet/);

  // Links always use safe rel="noopener noreferrer"
  assert.match(
    pdpInfo,
    /href=\{safeInventorySheetUrl\}[\s\S]*?target="_blank"[\s\S]*?rel="noopener noreferrer"/,
  );
  assert.match(
    aptForm,
    /apartment\?\.landlordId[\s\S]*?Bảng hàng nội bộ \(đã khóa\)/,
  );
});
