const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./load-typescript.cjs");

const rootDir = process.cwd();

test("normalizeDraftExpectedAvailableDate keeps valid YYYY-MM-DD calendar dates and rejects junk", () => {
  const { normalizeDraftExpectedAvailableDate } = load("src/lib/draft-inbox.ts");

  assert.equal(normalizeDraftExpectedAvailableDate("2027-01-15"), "2027-01-15");
  assert.equal(normalizeDraftExpectedAvailableDate("  2028-02-29  "), "2028-02-29");
  assert.equal(normalizeDraftExpectedAvailableDate("2026-12-28"), "2026-12-28");

  for (const bad of [
    "",
    "   ",
    null,
    undefined,
    20270115,
    "15/01/2027",
    "2027-1-5",
    "2026-02-30",
    "2026-13-01",
    "2026-00-10",
    "2026-04-31",
    "Trống ở luôn",
    "Sắp trống 15/01",
    "2027-01-15T00:00:00Z",
  ]) {
    assert.equal(
      normalizeDraftExpectedAvailableDate(bad),
      "",
      `Expected invalid date ${String(bad)} to normalize to empty string`,
    );
  }
});

test("getDraftPrefillLeaseAndAvailability preserves expectedAvailableDate and all 4 fees for upcoming drafts", () => {
  const { getDraftPrefillLeaseAndAvailability } = load("src/lib/draft-inbox.ts");

  const result = getDraftPrefillLeaseAndAvailability(
    {
      status: "available",
      expectedAvailableDate: "  2027-01-15  ",
      availabilityCheckedAt: "2026-12-27",
      electricityFee: "  4.000đ/số  ",
      waterFee: "100.000đ/người",
      internetFee: "100.000đ/phòng",
      serviceFees: "150.000đ/người (vệ sinh, thang máy)",
    },
    { todayIso: "2026-12-28" },
  );

  assert.deepEqual(result, {
    serviceFees: "150.000đ/người (vệ sinh, thang máy)",
    electricityFee: "4.000đ/số",
    waterFee: "100.000đ/người",
    internetFee: "100.000đ/phòng",
    expectedAvailableDate: "2027-01-15",
    availabilityCheckedAt: "2026-12-27",
    status: "rented",
  });
});

test("getDraftPrefillLeaseAndAvailability keeps empty fields cleanly for available drafts with missing fees", () => {
  const { getDraftPrefillLeaseAndAvailability } = load("src/lib/draft-inbox.ts");

  const result = getDraftPrefillLeaseAndAvailability(
    {
      status: "available",
      expectedAvailableDate: "",
      availabilityCheckedAt: "",
      electricityFee: "3.800đ/kWh",
      waterFee: "   ",
      internetFee: undefined,
      serviceFees: "",
      details: "Điện 4k, nước 150k, wifi 100k, dịch vụ 200k",
    },
    { todayIso: "2026-12-28" },
  );

  assert.deepEqual(result, {
    serviceFees: "",
    electricityFee: "3.800đ/kWh",
    waterFee: "",
    internetFee: "",
    expectedAvailableDate: "",
    availabilityCheckedAt: "2026-12-28",
    status: "available",
  });
});

test("getDraftPrefillLeaseAndAvailability handles null draft, invalid date, and past/today date safely", () => {
  const { getDraftPrefillLeaseAndAvailability } = load("src/lib/draft-inbox.ts");

  assert.deepEqual(
    getDraftPrefillLeaseAndAvailability(null, { todayIso: "2026-12-28" }),
    {
      serviceFees: "",
      electricityFee: "",
      waterFee: "",
      internetFee: "",
      expectedAvailableDate: "",
      availabilityCheckedAt: "2026-12-28",
      status: "available",
    },
  );

  const withPastDate = getDraftPrefillLeaseAndAvailability(
    {
      status: "available",
      expectedAvailableDate: "2026-12-20",
      availabilityCheckedAt: "not-a-date",
      electricityFee: "4.000đ/số",
      waterFee: "30.000đ/m³",
      internetFee: "Miễn phí",
      serviceFees: "100.000đ/người",
    },
    { todayIso: "2026-12-28" },
  );
  assert.equal(withPastDate.expectedAvailableDate, "2026-12-20");
  assert.equal(withPastDate.availabilityCheckedAt, "2026-12-28");
  assert.equal(withPastDate.status, "available");

  const withJunkDate = getDraftPrefillLeaseAndAvailability(
    {
      status: "available",
      expectedAvailableDate: "Trống ngay",
    },
    { todayIso: "2026-12-28" },
  );
  assert.equal(withJunkDate.expectedAvailableDate, "");
  assert.equal(withJunkDate.status, "available");
});

test("toLiteDraftInboxItem preserves expectedAvailableDate, all 4 fees, commission, and inventorySheetUrl", () => {
  const { toLiteDraftInboxItem } = load("src/lib/draft-inbox.ts");
  const sheetUrl =
    "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=0";

  const lite = toLiteDraftInboxItem({
    id: "draft_prefill_1",
    dedupeKey: "dk_prefill_1",
    sourceApp: "tp_source",
    sourcePostedAt: "09:00 28/12/2026",
    cardSummary: "Tóm tắt",
    rawText: "Tin gốc rất dài",
    expectedMediaCount: 2,
    downloadedImageCount: 2,
    uploadedImageCount: 2,
    skippedVideoCount: 0,
    truncatedImageCount: 0,
    storagePaths: ["apartments/draft-inbox/1.jpg"],
    reviewStatus: "pending",
    createdAt: "2026-12-28T02:00:00.000Z",
    updatedAt: "2026-12-28T02:00:00.000Z",
    apartment: {
      title: "12 Đào Tấn",
      sourceCode: "TP-8899",
      roomName: "301",
      category: "serviced_apartment",
      roomType: "1n1k",
      district: "Ba Đình",
      area: 45,
      price: 8.5,
      commission: "50%/12th",
      details: "Chi tiết dài...",
      address: "Số 12 Đào Tấn, Ba Đình",
      landlordPhoneNumber: "0912345678",
      inventorySheetUrl: sheetUrl,
      status: "available",
      tags: [],
      imageUrls: [
        "https://cdn.example.com/1.jpg",
        "https://cdn.example.com/2.jpg",
      ],
      electricityFee: "4.000đ/số",
      waterFee: "100.000đ/người",
      internetFee: "100.000đ/phòng",
      serviceFees: "150.000đ/người",
      deposit: "1 tháng",
      minimumLease: "1 năm",
      availabilityCheckedAt: "2026-12-28",
      expectedAvailableDate: "2027-01-20",
    },
  });

  assert.equal(lite.isLite, true);
  assert.equal(lite.apartment.expectedAvailableDate, "2027-01-20");
  assert.equal(lite.apartment.electricityFee, "4.000đ/số");
  assert.equal(lite.apartment.waterFee, "100.000đ/người");
  assert.equal(lite.apartment.internetFee, "100.000đ/phòng");
  assert.equal(lite.apartment.serviceFees, "150.000đ/người");
  assert.equal(lite.apartment.commission, "50%/12th");
  assert.equal(lite.apartment.inventorySheetUrl, sheetUrl);
});

test("ApartmentForm and Quick Approve wire draft prefill fields without wiping them to empty", () => {
  const formSrc = fs.readFileSync(
    path.join(rootDir, "src/components/apartment-form.tsx"),
    "utf8",
  );
  assert.match(formSrc, /getDraftPrefillLeaseAndAvailability\(initialDraft\)/);

  // Extract the initialDraft reset block in ApartmentForm
  const effectStart = formSrc.indexOf("if (apartment || !initialDraft) return;");
  assert.ok(effectStart > 0, "initialDraft useEffect must exist");
  const effectBlock = formSrc.slice(effectStart, effectStart + 2200);
  for (const field of [
    "serviceFees: draftPrefill.serviceFees",
    "electricityFee: draftPrefill.electricityFee",
    "waterFee: draftPrefill.waterFee",
    "internetFee: draftPrefill.internetFee",
    "availabilityCheckedAt: draftPrefill.availabilityCheckedAt",
    "expectedAvailableDate: draftPrefill.expectedAvailableDate",
    "status: draftPrefill.status",
    "inventorySheetUrl: initialDraft.inventorySheetUrl || \"\"",
  ]) {
    assert.ok(
      effectBlock.includes(field),
      `ApartmentForm initialDraft effect must include: ${field}`,
    );
  }
  assert.equal(
    /expectedAvailableDate:\s*""/.test(effectBlock),
    false,
    "ApartmentForm must not reset expectedAvailableDate to empty string",
  );
  assert.equal(
    /serviceFees:\s*""/.test(effectBlock),
    false,
    "ApartmentForm must not reset serviceFees to empty string",
  );

  // Extract publishDraftQuick saveAdminApartmentClient payload in drafts/page.tsx
  const draftsSrc = fs.readFileSync(
    path.join(rootDir, "src/app/(vi)/[adminPath]/drafts/page.tsx"),
    "utf8",
  );
  const quickStart = draftsSrc.indexOf("const draftPrefill = getDraftPrefillLeaseAndAvailability(a);");
  assert.ok(quickStart > 0, "publishDraftQuick must call getDraftPrefillLeaseAndAvailability(a)");
  const quickBlock = draftsSrc.slice(quickStart, quickStart + 1200);
  for (const field of [
    "commission: a.commission ?? \"\"",
    "status: draftPrefill.status",
    "serviceFees: draftPrefill.serviceFees",
    "electricityFee: draftPrefill.electricityFee",
    "waterFee: draftPrefill.waterFee",
    "internetFee: draftPrefill.internetFee",
    "availabilityCheckedAt: draftPrefill.availabilityCheckedAt",
    "expectedAvailableDate: draftPrefill.expectedAvailableDate",
    "inventorySheetUrl: safeDraftSheetUrl",
  ]) {
    assert.ok(
      quickBlock.includes(field),
      `Quick Approve payload must include: ${field}`,
    );
  }
});

test("Mocked POST /api/apartments/create persists prefilled expectedAvailableDate, 4 fees, commission, and inventorySheetUrl with 0 real writes", async () => {
  const { getDraftPrefillLeaseAndAvailability } = load("src/lib/draft-inbox.ts");
  const sheetUrl =
    "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit#gid=0";

  const records = new Map([
    ["listingCounters/apartments", { last: 5000 }],
    ["users/admin1", { role: "admin" }],
  ]);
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
      doc: (id) => makeDocRef(`${name}/${id || "auto_1"}`),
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
    "next/server": {
      NextResponse: {
        json: (body, options = {}) => ({
          status: options.status || 200,
          json: async () => body,
        }),
      },
      after: () => {},
    },
    "firebase-admin/firestore": {
      FieldValue: { serverTimestamp: () => "ts" },
    },
    "@/firebase/admin-init": {
      adminDb: mockDb,
      adminAuth: { verifyIdToken: async (tok) => ({ uid: tok }) },
    },
    "@/lib/apartment-snapshot": {
      patchCachedApartments: () => {},
      upsertBaseSnapshotRecordInPlace: () => true,
    },
    "@/lib/apartment-cache": {
      revalidateApartmentListings: async () => {},
    },
    "@/lib/partner-sync-server": {
      scheduleApartmentPartnerSyncInBackground: () => ({ status: "skipped" }),
    },
  });

  // Case 1: Upcoming draft with valid expectedAvailableDate + all 4 fees + commission + Bảng hàng
  const upcomingPrefill = getDraftPrefillLeaseAndAvailability(
    {
      status: "available",
      expectedAvailableDate: "2027-02-10",
      availabilityCheckedAt: "2026-12-28",
      electricityFee: "4.000đ/số",
      waterFee: "100.000đ/người",
      internetFee: "100.000đ/phòng",
      serviceFees: "150.000đ/người",
    },
    { todayIso: "2026-12-28" },
  );
  const id1 = "aaaaaaaa-bbbb-4ccc-8ddd-111111111111";
  const res1 = await POST({
    headers: { get: (k) => (k === "authorization" ? "Bearer admin1" : null) },
    json: async () => ({
      kind: "admin",
      requestId: id1,
      data: {
        title: "Ngõ 12 Đào Tấn",
        sourceCode: "TP-5001",
        roomType: "1n1k",
        district: "Ba Đình",
        area: 45,
        price: 8.5,
        commission: "50%/12th",
        details: "Full nội thất cơ bản",
        address: "Số 12 Đào Tấn, Ba Đình",
        landlordPhoneNumber: "0912345678",
        inventorySheetUrl: sheetUrl,
        imageUrls: ["https://cdn.example.com/a.jpg"],
        ...upcomingPrefill,
      },
    }),
  });
  assert.equal(res1.status, 200);
  const pub1 = records.get(`apartments/${id1}`);
  const contact1 = records.get(`apartments/${id1}/private/contact`);
  const staff1 = records.get(`apartments/${id1}/private/staff`);
  assert.equal(pub1.status, "rented");
  assert.equal(pub1.expectedAvailableDate, "2027-02-10");
  assert.equal(pub1.availabilityCheckedAt, "2026-12-28");
  assert.equal(pub1.electricityFee, "4.000đ/số");
  assert.equal(pub1.waterFee, "100.000đ/người");
  assert.equal(pub1.internetFee, "100.000đ/phòng");
  assert.equal(pub1.serviceFees, "150.000đ/người");
  assert.equal(staff1.commission, "50%/12th");
  assert.equal(contact1.inventorySheetUrl, sheetUrl);
  assert.equal(pub1.inventorySheetUrl, undefined, "inventorySheetUrl must stay in private/contact");

  // Case 2: Available draft with no expectedAvailableDate & missing fees stays cleanly empty
  const availablePrefill = getDraftPrefillLeaseAndAvailability(
    {
      status: "available",
      expectedAvailableDate: "",
      electricityFee: "",
      waterFee: "",
      internetFee: "",
      serviceFees: "",
    },
    { todayIso: "2026-12-28" },
  );
  const id2 = "aaaaaaaa-bbbb-4ccc-8ddd-222222222222";
  const res2 = await POST({
    headers: { get: (k) => (k === "authorization" ? "Bearer admin1" : null) },
    json: async () => ({
      kind: "admin",
      requestId: id2,
      data: {
        title: "Ngõ 88 Xuân Thủy",
        sourceCode: "TP-5002",
        roomType: "studio",
        district: "Cầu Giấy",
        area: 30,
        price: 6.0,
        commission: "50%",
        details: "Phòng trống ở luôn",
        address: "Số 88 Xuân Thủy, Cầu Giấy",
        landlordPhoneNumber: "0988777666",
        imageUrls: ["https://cdn.example.com/b.jpg"],
        ...availablePrefill,
      },
    }),
  });
  assert.equal(res2.status, 200);
  const pub2 = records.get(`apartments/${id2}`);
  assert.equal(pub2.status, "available");
  assert.equal(pub2.expectedAvailableDate, "");
  assert.equal(pub2.electricityFee, "");
  assert.equal(pub2.waterFee, "");
  assert.equal(pub2.internetFee, "");
  assert.equal(pub2.serviceFees, "");
});
