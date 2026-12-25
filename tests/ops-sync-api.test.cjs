const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

const { todayIsoVietnam, addMonthsIso } = load("src/lib/deals.ts");

const TEST_API_KEY = "test-ops-sync-secret-key-9f8e7d6c5b4a3210";

let records;
let dbGetCalls;
let dbCountCalls;
let publicIndexCalls;
let publicIndexFixture;
let savedEnvKey;

function addDaysIso(baseIso, deltaDays) {
  const ms = Date.parse(`${baseIso}T00:00:00Z`) + deltaDays * 24 * 60 * 60 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

function makeDocSnapshot(path) {
  const data = records.get(path);
  return {
    exists: data !== undefined,
    id: path.split("/").at(-1),
    createTime: data?.__createTime || { seconds: 1766600000 },
    data: () => {
      if (!data) return undefined;
      const cloned = structuredClone(data);
      delete cloned.__createTime;
      return cloned;
    },
  };
}

function matchingDocPaths(colPath, filters) {
  return [...records.keys()]
    .filter((p) => p.startsWith(`${colPath}/`) && p.split("/").length === 2)
    .filter((p) => {
      const doc = records.get(p);
      return filters.every(([k, v]) => doc?.[k] === v);
    });
}

function makeCollection(colPath, filters = [], maxLimit = Infinity) {
  return {
    doc: (id) => ({
      path: `${colPath}/${id}`,
      get: async () => makeDocSnapshot(`${colPath}/${id}`),
    }),
    where: (key, op, value) => {
      assert.equal(op, "==");
      return makeCollection(colPath, [...filters, [key, value]], maxLimit);
    },
    limit: (n) => makeCollection(colPath, filters, n),
    count: () => ({
      get: async () => {
        dbCountCalls.set(colPath, (dbCountCalls.get(colPath) || 0) + 1);
        const count = matchingDocPaths(colPath, filters).length;
        return { data: () => ({ count }) };
      },
    }),
    get: async () => {
      dbGetCalls.set(colPath, (dbGetCalls.get(colPath) || 0) + 1);
      const docs = matchingDocPaths(colPath, filters)
        .slice(0, maxLimit)
        .map(makeDocSnapshot);
      return { size: docs.length, docs };
    },
  };
}

const adminDbMock = {
  doc: (path) => ({
    path,
    get: async () => {
      const colPath = path.split("/")[0];
      dbGetCalls.set(colPath, (dbGetCalls.get(colPath) || 0) + 1);
      return makeDocSnapshot(path);
    },
  }),
  collection: (colPath) => makeCollection(colPath),
  collectionGroup: (name) => ({
    get: async () => {
      dbGetCalls.set(`group:${name}`, (dbGetCalls.get(`group:${name}`) || 0) + 1);
      return { size: 0, docs: [] };
    },
  }),
};

const apartmentSnapshotMock = {
  loadPublicApartmentsIndex: async () => {
    publicIndexCalls += 1;
    return structuredClone(publicIndexFixture);
  },
  getPublicApartmentIndexByIdMap: () => {
    const map = new Map();
    for (const item of publicIndexFixture.items) {
      map.set(item.id, item);
    }
    return map;
  },
};

const mocks = {
  "@/firebase/admin-init": { adminDb: adminDbMock },
  "@/lib/apartment-snapshot": apartmentSnapshotMock,
};

// Dùng chung 1 instance ops-sync-server để global cache & helper clear hoạt động đồng nhất
const opsSyncServer = load("src/lib/ops-sync-server.ts", mocks);
const routeMocks = {
  ...mocks,
  "@/lib/ops-sync-server": opsSyncServer,
};

const summaryRoute = load(
  "src/app/api/internal/ops-sync/summary/route.ts",
  routeMocks,
);
const listingsRoute = load(
  "src/app/api/internal/ops-sync/listings/route.ts",
  routeMocks,
);
const crmRoute = load(
  "src/app/api/internal/ops-sync/crm/route.ts",
  routeMocks,
);
const ctvRoute = load(
  "src/app/api/internal/ops-sync/ctv/route.ts",
  routeMocks,
);

function makeRequest(url, headers = {}) {
  return new Request(url, { method: "GET", headers });
}

function seedDefaultFixtures() {
  const todayIso = todayIsoVietnam();
  const overdueDue = addDaysIso(todayIso, -3);
  const dueSoonDue = addDaysIso(todayIso, 4);
  const farDue = addDaysIso(todayIso, 20);
  const expiringEnd = addDaysIso(todayIso, 25);
  const farEnd = addMonthsIso(todayIso, 8);

  records = new Map(
    Object.entries({
      "apartments/apt_1": { submissionStatus: "published", status: "available" },
      "apartments/apt_2": { submissionStatus: "published", status: "rented" },
      "apartments/apt_pending": { submissionStatus: "pending", status: "available" },
      "short_term_apartments/st_1": { submissionStatus: "published" },
      "short_term_apartments/st_pending": { submissionStatus: "pending" },
      "stay_bookings/sb_1": { status: "pending" },
      "stay_bookings/sb_2": { status: "confirmed" },

      "users/director_1": {
        role: "director",
        displayName: "Giám đốc A",
        email: "director@example.com",
      },
      "users/admin_1": {
        role: "admin",
        displayName: "Admin B",
        email: "admin@example.com",
      },
      "users/ctv_1": {
        role: "collaborator",
        displayName: "CTV Minh",
        email: "ctv1@example.com",
        phoneNumber: "0911000111",
      },
      "users/agent_1": {
        role: "agent",
        displayName: "Agent Lan",
        email: "agent1@example.com",
        phoneNumber: "0911000222",
      },
      "users/cust_1": {
        role: "user",
        displayName: "Khách An",
        email: "an@example.com",
        phoneNumber: "0900111222",
        requestStatus: "pending",
        landlordApprovalStatus: "pending",
        createdAt: "2026-12-10T08:00:00.000Z",
        updatedAt: "2026-12-20T09:00:00.000Z",
      },

      "customerLeads/lead_1": {
        displayName: "Khách Lead CTV",
        phoneNumber: "0900333444",
        interests: "1N1K Tây Hồ 12tr",
        referralCtvId: "ctv_1",
        createdAt: "2026-12-15T08:00:00.000Z",
        updatedAt: "2026-12-22T10:00:00.000Z",
      },
      "customerWork/users~cust_1": {
        assignedAdminId: "admin_1",
        status: "in_progress",
        careNotes: "Đang chọn căn Tây Hồ",
        revision: 1,
        updatedAt: "2026-12-21T10:00:00.000Z",
      },
      "accessConfig/customerLegacy": {
        status: "complete",
        capturedAt: "2026-01-01T00:00:00.000Z",
      },

      "user_bookings/ub_1": {
        userId: "cust_1",
        clientName: "Khách An",
        clientPhone: "0900111222",
        apartmentId: "apt_1",
        apartmentCode: "HR-000101",
        dateTime: `${todayIso}T10:00`,
        status: "pending",
        assignedAdminId: null,
        createdAt: "2026-12-23T08:00:00.000Z",
        updatedAt: "2026-12-23T08:00:00.000Z",
      },
      "ctv_bookings/cb_1": {
        ctvId: "ctv_1",
        ctvName: "CTV Minh",
        clientName: "Khách CTV",
        clientPhone: "0900555666",
        apartmentId: "apt_1",
        apartmentCode: "HR-000101",
        dateTime: `${todayIso}T14:00`,
        status: "contacted",
        assignedAdminId: "agent_1",
        createdAt: "2026-12-20T08:00:00.000Z",
        updatedAt: "2026-12-24T08:00:00.000Z",
      },
      "guest_consultations/gc_1": {
        name: "Khách Vãng Lai",
        phone: "0900777888",
        budget: "10-15tr",
        status: "pending",
        dateTime: `${overdueDue}T09:00`,
        assignedAdminId: "agent_1",
        createdAt: "2026-12-19T08:00:00.000Z",
        updatedAt: "2026-12-19T08:00:00.000Z",
      },

      "proposals/DX-OLDER": {
        title: "Đề xuất cũ",
        customerName: "Khách Cũ",
        apartmentIds: ["apt_1"],
        advisorUid: "admin_1",
        advisorName: "Admin B",
        status: "active",
        workflowStatus: "sent",
        viewCount: 3,
        createdAt: "2026-12-10T08:00:00.000Z",
        updatedAt: "2026-12-12T08:00:00.000Z",
      },
      "proposals/DX-NEWER": {
        title: "Đề xuất mới",
        customerName: "Khách Mới",
        apartmentIds: ["apt_1", "apt_2"],
        advisorUid: "admin_1",
        advisorName: "Admin B",
        status: "active",
        workflowStatus: "client_confirmed",
        clientSelectedIds: ["apt_1"],
        viewCount: 7,
        createdAt: "2026-12-18T08:00:00.000Z",
        updatedAt: "2026-12-24T12:00:00.000Z",
      },

      "deals/DL-2612-0001": {
        code: "DL-2612-0001",
        stage: "collecting",
        apartmentId: "apt_1",
        apartmentCode: "HR-000101",
        apartmentTitle: "Căn hộ Tây Hồ View Hồ",
        district: "Tây Hồ",
        clientName: "Khách An",
        clientPhone: "0900111222",
        ctvId: "ctv_1",
        ctvName: "CTV Minh",
        monthlyRent: 15_000_000,
        leaseStartDate: "2026-01-01",
        leaseMonths: 12,
        leaseEndDate: expiringEnd,
        paymentCycleMonths: 3,
        totalLandlordCommission: 15_000_000,
        ctvSplitPercent: 50,
        totalCtvCommission: 7_500_000,
        renewalStatus: "none",
        leadSource: "facebook_ads",
        utmCampaign: "tayho_q4",
        installments: [
          {
            id: "inst_1",
            label: "Đợt 1",
            dueDate: overdueDue,
            landlordAmount: 5_000_000,
            landlordStatus: "received",
            landlordPaidAt: overdueDue,
            ctvAmount: 2_500_000,
            ctvStatus: "paid",
            ctvPaidAt: overdueDue,
          },
          {
            id: "inst_2",
            label: "Đợt 2",
            dueDate: overdueDue,
            landlordAmount: 5_000_000,
            landlordStatus: "pending",
            ctvAmount: 2_500_000,
            ctvStatus: "unpaid",
          },
          {
            id: "inst_3",
            label: "Đợt 3",
            dueDate: dueSoonDue,
            landlordAmount: 5_000_000,
            landlordStatus: "pending",
            ctvAmount: 2_500_000,
            ctvStatus: "unpaid",
          },
        ],
        ownerAdminId: "admin_1",
        createdAt: "2026-12-01T08:00:00.000Z",
        updatedAt: "2026-12-22T08:00:00.000Z",
      },
      "deals/DL-2612-0002": {
        code: "DL-2612-0002",
        stage: "signed",
        apartmentId: "apt_2",
        apartmentCode: "HR-000102",
        apartmentTitle: "Studio Cầu Giấy",
        district: "Cầu Giấy",
        clientName: "Khách Bình",
        clientPhone: "0900999888",
        monthlyRent: 9_000_000,
        leaseStartDate: todayIso,
        leaseMonths: 8,
        leaseEndDate: farEnd,
        paymentCycleMonths: 3,
        totalLandlordCommission: 9_000_000,
        ctvSplitPercent: 0,
        totalCtvCommission: 0,
        renewalStatus: "none",
        leadSource: "organic",
        installments: [
          {
            id: "inst_1",
            label: "Đợt 1",
            dueDate: farDue,
            landlordAmount: 9_000_000,
            landlordStatus: "pending",
            ctvAmount: 0,
            ctvStatus: "na",
          },
        ],
        ownerAdminId: "admin_1",
        createdAt: "2026-12-05T08:00:00.000Z",
        updatedAt: "2026-12-24T15:00:00.000Z",
      },
    }),
  );

  publicIndexFixture = {
    schemaVersion: 1,
    generatedAt: 1766650000000,
    count: 4,
    items: [
      {
        id: "apt_1",
        publicNumber: 101,
        title: "Căn hộ 1N1K View Hồ Tây thoáng sáng",
        displayAddress: "Khu vực Xuân Diệu, Tây Hồ",
        slug: "/can-ho/can-ho-1n1k-view-ho-tay-hr-000101",
        category: "serviced_apartment",
        roomType: "1n1k",
        district: "Tây Hồ",
        area: 50,
        price: 15,
        status: "available",
        submissionStatus: "published",
        tags: ["pet_friendly", "lake_view"],
        imageUrls: [
          "https://firebasestorage.googleapis.com/v0/b/quang-apartment/o/apt1_1.jpg?alt=media",
          "https://hanoiresidences.site/api/download-image?url=blocked",
        ],
        deposit: "1 tháng",
        minimumLease: "6 tháng",
        availabilityCheckedAt: todayIso,
        isFeatured: true,
        searchableDetails:
          "Đầy đủ PCCC, thang thoát hiểm riêng, thang máy, ban công thoáng. Điện 4k/kWh, Nước 100k/người, Dịch vụ 150k/người.",
        aiHighlights: ["View hồ trực diện", "Hệ thống báo cháy và bình chữa cháy đủ"],
        hasSeoVi: true,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: false,
        createdAtSec: 1765000000,
        updatedAtSec: 1766600000,
        // Cố tình chèn các trường nhạy cảm để chứng minh sanitizer loại sạch 100%
        landlordPhoneNumber: "0988777666",
        contactPhone: "0977666555",
        actualLandlordPhone: "0966555444",
        ownerPhone: "0955444333",
        address: "Số 12 ngõ 45 Xuân Diệu, Tây Hồ",
        geo: { lat: 21.064123, lng: 105.823456, precision: "exact" },
        sourceCode: "INTERNAL-TH-999",
        commission: "1 tháng",
        adminNotes: "Chủ nhà khó tính, chỉ cho khách nước ngoài",
        rawTitle: "RAW 12/45 Xuan Dieu",
      },
      {
        id: "apt_2",
        publicNumber: 102,
        title: "Studio hiện đại Cầu Giấy",
        displayAddress: "Khu vực Trần Thái Tông, Cầu Giấy",
        slug: "/can-ho/studio-cau-giay-hr-000102",
        category: "serviced_apartment",
        roomType: "studio",
        district: "Cầu Giấy",
        area: 32,
        price: 8.5,
        status: "rented",
        submissionStatus: "published",
        tags: [],
        imageUrls: [
          "https://firebasestorage.googleapis.com/v0/b/quang-apartment/o/apt2_1.jpg?alt=media",
        ],
        deposit: "1 tháng",
        minimumLease: "12 tháng",
        isFeatured: false,
        searchableDetails: "Điều hòa, máy giặt riêng, tủ lạnh, khóa vân tay.",
        hasSeoVi: true,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: false,
        createdAtSec: 1764000000,
        updatedAtSec: 1765500000,
      },
      {
        id: "apt_draft",
        publicNumber: 103,
        title: "Tin chờ duyệt không được lọt ra ngoài",
        displayAddress: "Đống Đa",
        slug: "/can-ho/draft",
        category: "serviced_apartment",
        roomType: "studio",
        district: "Đống Đa",
        area: 30,
        price: 10,
        status: "available",
        submissionStatus: "pending",
        tags: [],
        imageUrls: [],
        isFeatured: false,
        hasSeoVi: false,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: true,
        createdAtSec: 1766610000,
        updatedAtSec: 1766610000,
      },
      {
        id: "apt_hidden",
        publicNumber: 104,
        title: "Tin bị ẩn không được lọt ra ngoài",
        displayAddress: "Ba Đình",
        slug: "/can-ho/hidden",
        category: "serviced_apartment",
        roomType: "1n1k",
        district: "Ba Đình",
        area: 40,
        price: 12,
        status: "hidden",
        submissionStatus: "published",
        tags: [],
        imageUrls: [],
        isFeatured: false,
        hasSeoVi: false,
        hasSeoEn: false,
        hasLegacyRoot: false,
        hasMissingLeaseTerms: false,
        createdAtSec: 1766620000,
        updatedAtSec: 1766620000,
      },
    ],
  };
}

beforeEach(() => {
  savedEnvKey = process.env.OPS_INTERNAL_API_KEY;
  process.env.OPS_INTERNAL_API_KEY = TEST_API_KEY;
  dbGetCalls = new Map();
  dbCountCalls = new Map();
  publicIndexCalls = 0;
  opsSyncServer.clearOpsSyncCachesForTests();
  seedDefaultFixtures();
});

afterEach(() => {
  if (savedEnvKey === undefined) {
    delete process.env.OPS_INTERNAL_API_KEY;
  } else {
    process.env.OPS_INTERNAL_API_KEY = savedEnvKey;
  }
  opsSyncServer.clearOpsSyncCachesForTests();
});

test("chỉ export GET (read-only) và từ chối an toàn 503 / 401 kèm Cache-Control: private, no-store", async () => {
  const routes = [
    ["summary", summaryRoute, "http://localhost/api/internal/ops-sync/summary"],
    ["listings", listingsRoute, "http://localhost/api/internal/ops-sync/listings"],
    ["crm", crmRoute, "http://localhost/api/internal/ops-sync/crm"],
    ["ctv", ctvRoute, "http://localhost/api/internal/ops-sync/ctv"],
  ];

  for (const [name, mod, url] of routes) {
    assert.equal(typeof mod.GET, "function", `${name} phải export GET`);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      assert.equal(mod[method], undefined, `${name} không được export ${method}`);
    }

    // 1. Chưa cấu hình khóa server -> 503
    delete process.env.OPS_INTERNAL_API_KEY;
    const res503 = await mod.GET(makeRequest(url, { "x-ops-api-key": TEST_API_KEY }));
    assert.equal(res503.status, 503, `${name} thiếu env key phải trả 503`);
    assert.equal(res503.headers.get("Cache-Control"), "private, no-store");

    // 2. Thiếu header -> 401
    process.env.OPS_INTERNAL_API_KEY = TEST_API_KEY;
    const resMissing = await mod.GET(makeRequest(url));
    assert.equal(resMissing.status, 401, `${name} thiếu header phải trả 401`);
    assert.equal(resMissing.headers.get("Cache-Control"), "private, no-store");

    // 3. Sai khóa (khác độ dài) -> 401 (không throw RangeError từ timingSafeEqual)
    const resWrong = await mod.GET(makeRequest(url, { "x-ops-api-key": "short" }));
    assert.equal(resWrong.status, 401, `${name} sai khóa phải trả 401`);
    assert.equal(resWrong.headers.get("Cache-Control"), "private, no-store");
  }

  // Không có lượt đọc DB nào xảy ra khi xác thực thất bại
  assert.equal(dbGetCalls.size, 0);
  assert.equal(dbCountCalls.size, 0);
  assert.equal(publicIndexCalls, 0);
});

test("listings: 0 lượt đọc Firestore, lọc mặc định tin đã duyệt, không rò rỉ PII/tọa độ, URL ảnh trực tiếp", async () => {
  const res = await listingsRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/listings", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "private, no-store");
  assert.ok(res.headers.get("ETag"));

  const body = await res.json();
  // Tuyệt đối 0 lượt đọc Firestore (chỉ đọc từ PublicApartmentsIndex)
  assert.equal(dbGetCalls.size, 0);
  assert.equal(dbCountCalls.size, 0);
  assert.equal(publicIndexCalls, 1);

  // Chỉ trả 2 căn published + không bị hidden (bỏ apt_draft và apt_hidden)
  assert.equal(body.pagination.total, 2);
  assert.deepEqual(
    body.items.map((i) => i.id),
    ["apt_1", "apt_2"],
  );

  // Kiểm tra trường sạch, phụ phí 0-read, PCCC, tiện ích và ảnh trực tiếp
  const apt1 = body.items[0];
  assert.equal(apt1.publicCode, "HR-000101");
  assert.equal(apt1.terms.deposit, "1 tháng");
  assert.equal(apt1.terms.minimumLease, "6 tháng");
  assert.ok(apt1.terms.feeSnippets.length >= 2);
  assert.equal(apt1.fireSafety.mentioned, true);
  assert.ok(apt1.fireSafety.signals.includes("PCCC"));
  assert.ok(apt1.amenities.includes("Thang máy"));
  assert.deepEqual(apt1.imageUrls, [
    "https://firebasestorage.googleapis.com/v0/b/quang-apartment/o/apt1_1.jpg?alt=media",
  ]);

  // Kiểm tra tuyệt đối không rò rỉ PII chủ nhà, địa chỉ gốc hay tọa độ
  const serialized = JSON.stringify(body);
  for (const forbidden of [
    "0988777666",
    "0977666555",
    "0966555444",
    "0955444333",
    "Số 12 ngõ 45",
    "21.064123",
    "105.823456",
    "INTERNAL-TH-999",
    "Chủ nhà khó tính",
    "RAW 12/45",
    "landlordPhoneNumber",
    "contactPhone",
    "actualLandlordPhone",
    "ownerPhone",
    "sourceCode",
    "adminNotes",
    "\"geo\"",
  ]) {
    assert.equal(
      serialized.includes(forbidden),
      false,
      `listings không được rò rỉ dữ liệu nhạy cảm: ${forbidden}`,
    );
  }

  // Kiểm tra lọc minPrice, districts (slug không dấu), status, updatedSince & giới hạn pageSize
  const filteredRes = await listingsRoute.GET(
    makeRequest(
      "http://localhost/api/internal/ops-sync/listings?minPrice=12&districts=tay-ho&status=available&updatedSince=1766500000&pageSize=999",
      { "x-ops-api-key": TEST_API_KEY },
    ),
  );
  assert.equal(filteredRes.status, 200);
  const filteredBody = await filteredRes.json();
  assert.equal(filteredBody.pagination.pageSize, 200);
  assert.equal(filteredBody.pagination.total, 1);
  assert.equal(filteredBody.items[0].id, "apt_1");
});

test("ETag ổn định trả 304 Not Modified ngay cả sau khi hết TTL RAM hoặc Cold Start khi dữ liệu không đổi", async () => {
  const endpoints = [
    [summaryRoute, "http://localhost/api/internal/ops-sync/summary"],
    [listingsRoute, "http://localhost/api/internal/ops-sync/listings"],
    [crmRoute, "http://localhost/api/internal/ops-sync/crm"],
    [ctvRoute, "http://localhost/api/internal/ops-sync/ctv"],
  ];

  for (const [mod, url] of endpoints) {
    const first = await mod.GET(
      makeRequest(url, { "x-ops-api-key": TEST_API_KEY }),
    );
    assert.equal(first.status, 200);
    const etag = first.headers.get("ETag");
    assert.ok(etag);

    // Gọi lại với If-None-Match (cả dạng weak W/) khi RAM nóng -> 304
    const second = await mod.GET(
      makeRequest(url, {
        "x-ops-api-key": TEST_API_KEY,
        "if-none-match": `W/${etag}`,
      }),
    );
    assert.equal(second.status, 304);
    assert.equal(second.headers.get("Cache-Control"), "private, no-store");
    assert.equal(await second.text(), "");

    // Giả lập Cold Start / hết TTL RAM + đổi indexGeneratedAt nhưng dữ liệu nghiệp vụ giữ nguyên
    opsSyncServer.clearOpsSyncCachesForTests();
    publicIndexFixture.generatedAt += 600_000;

    const afterColdStart = await mod.GET(
      makeRequest(url, {
        "x-ops-api-key": TEST_API_KEY,
        "if-none-match": etag,
      }),
    );
    assert.equal(
      afterColdStart.status,
      304,
      `ETag của ${url} phải giữ nguyên 304 sau Cold Start khi dữ liệu gốc chưa đổi`,
    );
    assert.equal(afterColdStart.headers.get("ETag"), etag);
    assert.equal(afterColdStart.headers.get("Cache-Control"), "private, no-store");
  }

  // Khi dữ liệu nghiệp vụ thay đổi -> trả 200 với ETag mới
  const beforeChange = await listingsRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/listings", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  const oldEtag = beforeChange.headers.get("ETag");
  publicIndexFixture.items[0].price = 16;

  const afterChange = await listingsRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/listings", {
      "x-ops-api-key": TEST_API_KEY,
      "if-none-match": oldEtag,
    }),
  );
  assert.equal(afterChange.status, 200);
  assert.notEqual(afterChange.headers.get("ETag"), oldEtag);
});

test("summary, crm, ctv: khớp số liệu Quản trị & dùng chung RAM cache (0 reads bổ sung khi ấm)", async () => {
  const sumRes = await summaryRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/summary", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  assert.equal(sumRes.status, 200);
  const sum = await sumRes.json();

  // apartments chỉ dùng count(), tuyệt đối không quét get() toàn collection
  assert.equal(dbGetCalls.get("apartments") || 0, 0);
  assert.equal(dbCountCalls.get("apartments"), 2);

  assert.equal(sum.overview.totalApartments, 3);
  assert.equal(sum.overview.publishedApartments, 2);
  assert.equal(sum.overview.totalShortTerm, 2);
  assert.equal(sum.overview.pendingSubmissions, 2);
  assert.equal(sum.overview.pendingStayBookings, 1);
  assert.equal(sum.overview.totalCustomers, 4); // cust_1 (account) + lead_1 + cb_1 + gc_1 (ub_1 linked vào cust_1)
  assert.equal(sum.overview.registeredCustomers, 1);
  assert.equal(sum.overview.leadCustomers, 3);
  assert.equal(sum.overview.pendingBookings, 2);
  assert.equal(sum.overview.totalCtv, 1);
  assert.equal(sum.overview.totalAgents, 1);
  assert.equal(sum.overview.totalAdmins, 2);
  assert.equal(sum.overview.pendingCtvRequests, 1);
  assert.equal(sum.overview.pendingPartners, 1);

  // Doanh thu & cảnh báo khớp summarizeDealsRevenue
  assert.equal(sum.revenue.totalGrossReceived, 5_000_000);
  assert.equal(sum.revenue.totalGrossOverdue, 5_000_000);
  assert.equal(sum.revenue.totalGrossPending, 14_000_000);
  assert.equal(sum.revenue.totalCtvPaid, 2_500_000);
  assert.equal(sum.revenue.totalCtvUnpaid, 5_000_000);
  assert.equal(sum.revenue.netReceivedProfit, 2_500_000);
  assert.equal(sum.alerts.overdueInstallments.length, 1);
  assert.equal(sum.alerts.dueSoonInstallments.length, 1);
  assert.equal(sum.alerts.expiringLeases.length, 1);
  assert.equal(sum.alerts.expiringLeases[0].dealCode, "DL-2612-0001");
  assert.ok(sum.leadSources.byLeadSource.some((x) => x.leadSource === "facebook_ads"));

  // Snapshot lượt đọc sau summary
  const usersReadsAfterSummary = dbGetCalls.get("users") || 0;
  const dealsReadsAfterSummary = dbGetCalls.get("deals") || 0;
  assert.equal(usersReadsAfterSummary, 1);
  assert.equal(dealsReadsAfterSummary, 1);
  assert.equal(dbGetCalls.get("proposals") || 0, 0);

  // Gọi crm?section=deals và ctv ngay sau đó -> dùng chung RAM cache, 0 reads mới, KHÔNG đọc proposals
  const crmDealsRes = await crmRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/crm?section=deals", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  assert.equal(crmDealsRes.status, 200);
  const crmDeals = await crmDealsRes.json();
  assert.equal(dbGetCalls.get("users"), usersReadsAfterSummary);
  assert.equal(dbGetCalls.get("deals"), dealsReadsAfterSummary);
  assert.equal(dbGetCalls.get("proposals") || 0, 0);
  assert.equal(crmDeals.proposals, undefined);
  // Thứ tự deals khớp GET /api/deals (updatedAt giảm dần: DL-2612-0002 mới hơn DL-2612-0001)
  assert.deepEqual(
    crmDeals.deals.items.map((d) => d.code),
    ["DL-2612-0002", "DL-2612-0001"],
  );
  assert.equal(crmDeals.limits.deals.truncated, false);

  const ctvRes = await ctvRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/ctv", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  assert.equal(ctvRes.status, 200);
  const ctv = await ctvRes.json();
  assert.equal(dbGetCalls.get("users"), usersReadsAfterSummary);
  assert.equal(dbGetCalls.get("deals"), dealsReadsAfterSummary);
  assert.equal(ctv.totals.totalCtv, 2);
  assert.equal(ctv.totals.collaborators, 1);
  assert.equal(ctv.totals.agents, 1);
  const ctvMinh = ctv.items.find((x) => x.uid === "ctv_1");
  assert.equal(ctvMinh.performance.referredBookings, 1);
  assert.equal(ctvMinh.performance.completedViewings, 1);
  // ctv_1 giới thiệu 2 hồ sơ khách trong OperationCustomer: customerLeads/lead_1 + ctv_bookings/cb_1
  assert.equal(ctvMinh.performance.referredLeads, 2);
  assert.equal(ctvMinh.performance.totalDeals, 1);
  assert.equal(ctvMinh.performance.commissionExpected, 7_500_000);
  assert.equal(ctvMinh.performance.commissionPaid, 2_500_000);
  assert.equal(ctvMinh.performance.commissionUnpaid, 5_000_000);
});

test("crm: chỉ đọc proposals khi yêu cầu bao gồm proposals, sắp xếp đúng Admin và báo truncated khi chạm trần", async () => {
  // 1. Gọi riêng section=proposals từ cold cache -> CHỈ đọc proposals, 0 đọc users/deals
  const propRes = await crmRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/crm?section=proposals", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  assert.equal(propRes.status, 200);
  const propBody = await propRes.json();
  assert.equal(dbGetCalls.get("proposals"), 1);
  assert.equal(dbGetCalls.get("users") || 0, 0);
  assert.equal(dbGetCalls.get("deals") || 0, 0);
  assert.deepEqual(
    propBody.proposals.items.map((p) => p.id),
    ["DX-NEWER", "DX-OLDER"],
  );
  assert.equal(propBody.limits.proposals.truncated, false);

  // 2. Bơm vượt trần deals (>500) và proposals (>300) để xác nhận chỉ báo truncated = true
  opsSyncServer.clearOpsSyncCachesForTests();
  for (let i = 0; i < 502; i += 1) {
    records.set(`deals/DL-CAP-${i}`, {
      code: `DL-CAP-${i}`,
      stage: "signed",
      apartmentTitle: `Căn ${i}`,
      clientName: `Khách ${i}`,
      monthlyRent: 10_000_000,
      leaseStartDate: "2026-01-01",
      leaseMonths: 12,
      leaseEndDate: "2027-01-01",
      paymentCycleMonths: 3,
      totalLandlordCommission: 10_000_000,
      ctvSplitPercent: 0,
      totalCtvCommission: 0,
      installments: [],
      ownerAdminId: "admin_1",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
  }
  for (let i = 0; i < 302; i += 1) {
    records.set(`proposals/DX-CAP-${i}`, {
      title: `Proposal ${i}`,
      customerName: `Khách ${i}`,
      apartmentIds: ["apt_1"],
      advisorUid: "admin_1",
      advisorName: "Admin B",
      status: "active",
      workflowStatus: "sent",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
  }

  const allRes = await crmRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/crm?section=all&pageSize=10", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  assert.equal(allRes.status, 200);
  const allBody = await allRes.json();
  assert.equal(allBody.limits.deals.limit, 500);
  assert.equal(allBody.limits.deals.fetched, 500);
  assert.equal(allBody.limits.deals.truncated, true);
  assert.equal(allBody.limits.proposals.limit, 300);
  assert.equal(allBody.limits.proposals.fetched, 300);
  assert.equal(allBody.limits.proposals.truncated, true);
});
