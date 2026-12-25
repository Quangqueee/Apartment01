const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

const { todayIsoVietnam, addMonthsIso } = load("src/lib/deals.ts");

const TEST_API_KEY = "test-ops-sync-secret-key-9f8e7d6c5b4a3210";

let records;
let dbGetCalls;
let dbCountCalls;
let dbGetAllCalls;
let dbGetAllPaths;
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
  getAll: async (...refs) => {
    dbGetAllCalls += 1;
    return refs.map((ref) => {
      dbGetAllPaths.push(ref.path);
      return makeDocSnapshot(ref.path);
    });
  },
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
const listingDetailsRoute = load(
  "src/app/api/internal/ops-sync/listings/details/route.ts",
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
  dbGetAllCalls = 0;
  dbGetAllPaths = [];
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

function seedCtvDetailsFixtures() {
  const tenImages = Array.from(
    { length: 10 },
    (_, idx) => `https://firebasestorage.googleapis.com/v0/b/demo/o/apt1-${idx + 1}.jpg?alt=media`,
  );

  records.set("apartments/apt_1", {
    publicNumber: 101,
    title: "1N1K view hồ Số 27B Ngách 12/4 Ngõ 99 Xuân Diệu - 0912.345.678",
    district: "Tây Hồ",
    category: "serviced_apartment",
    roomType: "1n1k",
    area: 48,
    price: 15,
    status: "available",
    submissionStatus: "published",
    tags: ["pet_friendly", "lake_view"],
    isFeatured: true,
    availabilityCheckedAt: "2026-12-20",
    expectedAvailableDate: "2027-01-05",
    manualUnconfirmed: false,
    electricityFee: "4.000đ/kWh (gọi chủ 0912.345.678)",
    waterFee: "100.000đ/người",
    internetFee: "100.000đ/phòng",
    serviceFees:
      "Dịch vụ 150.000đ/người, pass cửa tầng 1: 123456#\nXe máy: Miễn phí 1 xe\nVệ sinh: 2 lần/tuần · Link map: https://maps.app.goo.gl/abcXYZ",
    pricingBreakdown: {
      electricity: {
        amount: 4000,
        unit: "/kWh",
        display: "4.000đ/kWh",
        source: "manual",
      },
      water: {
        amount: 100000,
        unit: "/người",
        display: "100.000đ/người",
        source: "manual",
      },
      wifi: {
        amount: 100000,
        unit: "/phòng",
        display: "100.000đ/phòng",
        source: "manual",
      },
      serviceFee: {
        amount: 150000,
        unit: "/người",
        display: "150.000đ/người",
        source: "manual",
        otherUnitCount: 2,
        breakdown: [
          {
            label: "Gửi xe máy",
            amount: 0,
            unit: "/xe",
            display: "Miễn phí 1 xe (LH chủ 0988777666)",
            rawText: "secret raw",
          },
          {
            label: "Vệ sinh",
            amount: null,
            unit: "",
            display: "2 lần/tuần tại 21.036812, 105.782941",
            rawText: "secret raw",
          },
        ],
      },
    },
    deposit: "1 tháng tiền nhà",
    minimumLease: "12 tháng",
    design:
      "1 phòng ngủ riêng, ban công rộng, khóa vân tay. Pass cửa: 998877#. Địa chỉ Số 27B Ngách 12/4 Ngõ 99 Xuân Diệu",
    aiContent: {
      description:
        "## Tổng quan\nCăn hộ sáng thoáng tại Xuân Diệu, có thang máy và thang thoát hiểm PCCC.\n- Tọa độ: 21.036812, 105.782941",
      highlights: [
        "Ban công rộng view Hồ Tây",
        "Đầy đủ báo cháy tự động và bình chữa cháy",
        "Pass cổng chính: *1234#",
      ],
    },
    imageUrls: [
      ...tenImages,
      "https://hanoiresidences.site/api/download-image?url=https%3A%2F%2Fcdn.example.com%2Fproxy.jpg",
      "https://hanoiresidences.site/_next/image?url=https%3A%2F%2Fcdn.example.com%2Fnext.jpg&w=640",
      "https://maps.app.goo.gl/shouldNotBeInImages",
      tenImages[0], // duplicate
    ],
    floorPlanUrl: "https://cdn.example.com/floorplan-apt1.png",
    videoUrl: "https://www.google.com/maps?q=21.036812,105.782941",
    geo: { lat: 21.036812, lng: 105.782941, precision: "exact" },
    createdAt: { seconds: 1766500000, nanoseconds: 0 },
    updatedAt: { seconds: 1766600000, nanoseconds: 0 },
  });

  records.set("apartments/apt_1/private/staff", {
    sourceCode: "TH-XD-101",
    commission: "50%/12 tháng, 40%/6 tháng (Zalo chủ nhà: 0988-777-666)",
    rawTitle: "P.402 Số 27B Ngách 12/4 Ngõ 99 Xuân Diệu - Anh Hùng",
    details: [
      "Địa chỉ chính xác: Số 27B Ngách 12/4 Ngõ 99 Xuân Diệu, Tây Hồ",
      "Căn 1N1K full đồ mới tinh, có thang máy, máy giặt riêng.",
      "Đã nghiệm thu PCCC đầy đủ, có cửa chống cháy và lối thoát hiểm ngoài trời.",
      "Gửi xe tầng hầm miễn phí, xem phòng gọi chủ nhà Anh Hùng 0912.345.678 hoặc +84 988 777 666.",
      "Mật khẩu cổng chính: *9988# · Tọa độ 21.036812, 105.782941",
      "Map: https://www.google.com/maps/@21.036812,105.782941,17z",
    ].join("\n"),
    updatedAt: { seconds: 1766600000, nanoseconds: 0 },
  });

  records.set("apartments/apt_1/private/contact", {
    address: "Số 27B Ngách 12/4 Ngõ 99 Xuân Diệu, Tây Hồ, Hà Nội",
    landlordPhoneNumber: "0912345678",
    contactPhone: "+84 988 777 666 / (024) 3825 1234",
    ownerName: "Chủ nhà Nguyễn Văn Hùng",
    landlordId: "landlord_uid_99",
    adminNotes: [
      "Khách xem báo trước 30 phút, lễ tân tầng 1 hỗ trợ mở cửa.",
      "SĐT chủ nhà: 0912 345 678 - Chủ nhà: Anh Hùng",
      "Pass cửa vân tay: 123456#",
      "Ghi chú PCCC: Có biên bản kiểm tra PCCC định kỳ tại (024) 3825 1234.",
      "Vị trí map: https://maps.app.goo.gl/abcXYZ @21.036812,105.782941",
    ].join("\n"),
    updatedAt: { seconds: 1766600000, nanoseconds: 0 },
  });

  // SĐT chủ nhà thật (Director-only) — TUYỆT ĐỐI KHÔNG ĐƯỢC ĐỌC
  records.set("landlordContacts/apartments~apt_1", {
    phone: "0901112233",
  });

  // Căn thứ 2 (published, rented)
  records.set("apartments/apt_2", {
    publicNumber: 102,
    title: "Studio Xuân Thủy Cầu Giấy",
    district: "Cầu Giấy",
    category: "serviced_apartment",
    roomType: "studio",
    area: 32,
    price: 8.5,
    status: "rented",
    submissionStatus: "published",
    expectedAvailableDate: "2027-02-01",
    electricityFee: "3.800đ/kWh",
    waterFee: "80.000đ/người",
    deposit: "1 tháng",
    minimumLease: "6 tháng",
    imageUrls: ["https://cdn.example.com/apt2-1.jpg"],
    geo: { lat: 21.036, lng: 105.782 },
    createdAt: { seconds: 1766400000, nanoseconds: 0 },
    updatedAt: { seconds: 1766550000, nanoseconds: 0 },
  });
  records.set("apartments/apt_2/private/staff", {
    sourceCode: "CG-XT-102",
    commission: 50,
    details: "Studio gọn gàng gần Xuân Thủy, có bình chữa cháy mỗi tầng.",
  });
  records.set("apartments/apt_2/private/contact", {
    address: "Số 18 Ngõ 68 Xuân Thủy, Cầu Giấy",
    landlordPhoneNumber: "0977666555",
    adminNotes: "Khách cũ trả phòng đầu tháng 2.",
  });

  // Căn thứ 3 (published, available) cho bài test partial cache hit
  records.set("apartments/apt_3", {
    publicNumber: 105,
    title: "2N1K Láng Hạ Đống Đa",
    district: "Đống Đa",
    category: "condo",
    roomType: "2n1k",
    area: 65,
    price: 18,
    status: "available",
    submissionStatus: "published",
    imageUrls: ["https://cdn.example.com/apt3-1.jpg"],
    createdAt: { seconds: 1766510000, nanoseconds: 0 },
    updatedAt: { seconds: 1766560000, nanoseconds: 0 },
  });
  records.set("apartments/apt_3/private/staff", {
    sourceCode: "DD-LH-105",
    commission: "100% TĐ",
    details: "Chung cư cao cấp, hệ thống sprinkler chữa cháy tự động.",
  });
  records.set("apartments/apt_3/private/contact", {
    address: "Số 88 Láng Hạ, Đống Đa",
    landlordPhoneNumber: "0966555444",
    adminNotes: "Ưu tiên khách gia đình.",
  });

  // Căn chưa duyệt (pending), bị từ chối (rejected), và bị ẩn (hidden) -> PHẢI đưa vào missing
  records.set("apartments/apt_pending", {
    publicNumber: 103,
    title: "Căn chờ duyệt",
    district: "Tây Hồ",
    status: "available",
    submissionStatus: "pending",
  });
  records.set("apartments/apt_rejected", {
    publicNumber: 106,
    title: "Căn bị từ chối",
    district: "Ba Đình",
    status: "available",
    submissionStatus: "rejected",
  });
  records.set("apartments/apt_hidden", {
    publicNumber: 104,
    title: "Căn bị ẩn",
    district: "Ba Đình",
    status: "hidden",
    submissionStatus: "published",
  });
}

test("listings/details: chặn truy cập trái phép (503/401) và gắn đủ header chặn CDN + noindex", async () => {
  delete process.env.OPS_INTERNAL_API_KEY;
  const r503 = await listingDetailsRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/listings/details?ids=apt_1", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  assert.equal(r503.status, 503);
  assert.equal(r503.headers.get("cache-control"), "private, no-store");
  assert.equal(r503.headers.get("vary"), "x-ops-api-key");
  assert.equal(r503.headers.get("x-robots-tag"), "noindex, nofollow");

  process.env.OPS_INTERNAL_API_KEY = TEST_API_KEY;
  const r401Missing = await listingDetailsRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/listings/details?ids=apt_1"),
  );
  assert.equal(r401Missing.status, 401);
  assert.equal(r401Missing.headers.get("cache-control"), "private, no-store");
  assert.equal(r401Missing.headers.get("x-robots-tag"), "noindex, nofollow");

  const r401Wrong = await listingDetailsRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/listings/details?ids=apt_1", {
      "x-ops-api-key": "wrong-secret",
    }),
  );
  assert.equal(r401Wrong.status, 401);
  assert.equal(dbGetAllCalls, 0);
});

test("listings/details: kiểm tra giới hạn <= 20 căn/lượt và từ chối đầu vào sai định dạng (400)", async () => {
  const emptyRes = await listingDetailsRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/listings/details", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  assert.equal(emptyRes.status, 400);
  assert.equal(emptyRes.headers.get("cache-control"), "private, no-store");

  const overLimitIds = Array.from({ length: 21 }, (_, i) => `apt_${i + 1}`).join(",");
  const overRes = await listingDetailsRoute.GET(
    makeRequest(
      `http://localhost/api/internal/ops-sync/listings/details?ids=${overLimitIds}`,
      { "x-ops-api-key": TEST_API_KEY },
    ),
  );
  assert.equal(overRes.status, 400);

  const badIdRes = await listingDetailsRoute.GET(
    makeRequest(
      "http://localhost/api/internal/ops-sync/listings/details?ids=../secret",
      { "x-ops-api-key": TEST_API_KEY },
    ),
  );
  assert.equal(badIdRes.status, 400);

  const badCodeRes = await listingDetailsRoute.GET(
    makeRequest(
      "http://localhost/api/internal/ops-sync/listings/details?codes=INVALID-ABC",
      { "x-ops-api-key": TEST_API_KEY },
    ),
  );
  assert.equal(badCodeRes.status, 400);
  assert.equal(dbGetAllCalls, 0);
});

test("listings/details: chỉ đọc đúng căn được chọn (3 reads/căn), không quét kho, chỉ trả published, đầy đủ dữ liệu CTV & 0 rò rỉ PII", async () => {
  seedCtvDetailsFixtures();

  // Yêu cầu gồm: 1 id published (apt_1), 1 code published (HR-000102 -> apt_2),
  // kèm 1 pending, 1 rejected, 1 hidden, 1 không tồn tại và 1 code không có trong index
  const res = await listingDetailsRoute.GET(
    makeRequest(
      "http://localhost/api/internal/ops-sync/listings/details?ids=apt_1,apt_pending,apt_rejected,apt_hidden,apt_not_found&codes=HR-000102,HR-999999",
      { "x-ops-api-key": TEST_API_KEY },
    ),
  );

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.equal(res.headers.get("vary"), "x-ops-api-key");
  assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
  assert.ok(res.headers.get("etag"));

  // Chi phí Firestore: 0 scan toàn kho, 0 collectionGroup, 0 landlordContacts, chỉ 1 lần getAll cho đúng 6 target IDs (6*3 = 18 refs)
  assert.equal(dbGetCalls.get("apartments") || 0, 0);
  assert.equal(dbGetCalls.get("group:private") || 0, 0);
  assert.equal(dbGetCalls.get("landlordContacts") || 0, 0);
  assert.equal(dbGetAllCalls, 1);
  assert.equal(dbGetAllPaths.length, 18);
  assert.equal(
    dbGetAllPaths.some((p) => p.startsWith("landlordContacts/")),
    false,
  );

  const body = await res.json();
  assert.equal(body.schemaVersion, 1);
  assert.equal(body.mode, "ctv_safe");
  assert.equal(body.cache.firestoreReads, 18);
  assert.equal(body.cache.hits, 0);
  assert.equal(body.cache.misses, 6);

  // Chỉ trả đúng 2 căn published hợp lệ
  assert.deepEqual(
    body.items.map((x) => x.id),
    ["apt_1", "apt_2"],
  );
  // Mọi căn pending / rejected / hidden / không tồn tại đều nằm trong missing
  assert.deepEqual(body.missing, [
    "apt_pending",
    "apt_rejected",
    "apt_hidden",
    "apt_not_found",
    "HR-999999",
  ]);

  const apt1 = body.items[0];
  assert.equal(apt1.publicCode, "HR-000101");
  assert.equal(apt1.sourceCode, "TH-XD-101");
  assert.equal(apt1.district, "Tây Hồ");
  assert.equal(apt1.price, 15);
  assert.equal(apt1.area, 48);
  assert.equal(apt1.availability.expectedAvailableDate, "2027-01-05");
  // Giữ nguyên chính sách hoa hồng nhưng đã cắt SĐT/Zalo chủ nhà
  assert.match(apt1.commission.policy, /50%\/12 tháng/);
  assert.match(apt1.commission.policy, /40%\/6 tháng/);
  assert.equal(apt1.commission.numeric, null);

  // Đầy đủ bảng phụ phí & điều kiện thuê
  assert.equal(apt1.fees.electricity, "4.000đ/kWh");
  assert.equal(apt1.fees.water, "100.000đ/người");
  assert.equal(apt1.fees.internet, "100.000đ/phòng");
  assert.equal(apt1.fees.serviceFee, "150.000đ/người");
  assert.match(apt1.fees.parking, /Miễn phí 1 xe/);
  assert.equal(apt1.fees.otherExtraItems.length, 1);
  assert.equal(apt1.terms.deposit, "1 tháng tiền nhà");
  assert.equal(apt1.terms.minimumLease, "12 tháng");

  // Mô tả đầy đủ, tiện ích, PCCC, ghi chú nội bộ sạch
  assert.match(apt1.description.full, /thang máy/);
  assert.match(apt1.description.design, /ban công rộng/);
  assert.equal(apt1.fireSafety.mentioned, true);
  assert.ok(apt1.fireSafety.signals.includes("PCCC"));
  assert.ok(apt1.fireSafety.signals.includes("Cửa chống cháy"));
  assert.ok(apt1.fireSafety.signals.includes("Lối / Thang thoát hiểm"));
  assert.ok(apt1.fireSafety.notes.length >= 1);
  assert.match(apt1.internalNotes, /lễ tân tầng 1 hỗ trợ mở cửa/);

  // Trả đủ cả 10 ảnh gốc/CDN trực tiếp (không bị cắt 8 ảnh, đã loại proxy & Maps URL)
  assert.equal(apt1.imageUrls.length, 10);
  assert.equal(apt1.floorPlanUrl, "https://cdn.example.com/floorplan-apt1.png");
  assert.equal(apt1.videoUrl, null);

  const apt2 = body.items[1];
  assert.equal(apt2.publicCode, "HR-000102");
  assert.equal(apt2.sourceCode, "CG-XT-102");
  assert.equal(apt2.commission.numeric, 50);
  assert.equal(apt2.commission.policy, "50");

  // KIỂM TRA RANH GIỚI BẢO MẬT TUYỆT ĐỐI trên toàn bộ JSON trả về VÀ trong RAM cache
  const serializedResponse = JSON.stringify(body);
  const serializedRamCache = JSON.stringify(
    opsSyncServer.getOpsListingDetailsCacheSnapshotForTests(),
  );

  const forbiddenTokens = [
    "0912345678",
    "0912.345.678",
    "0912 345 678",
    "0988777666",
    "0988-777-666",
    "988 777 666",
    "3825 1234",
    "0901112233",
    "0977666555",
    "Nguyễn Văn Hùng",
    "Anh Hùng",
    "landlord_uid_99",
    "Số 27B",
    "Ngách 12/4",
    "Ngõ 99",
    "Số 18",
    "123456#",
    "998877#",
    "*9988#",
    "*1234#",
    "21.036812",
    "105.782941",
    "21.036",
    "105.782",
    "maps.app.goo.gl",
    "google.com/maps",
    "/api/download-image",
    "/_next/image",
    '"geo"',
    '"landlordPhoneNumber"',
    '"contactPhone"',
    '"address"',
    '"ownerName"',
  ];

  for (const token of forbiddenTokens) {
    assert.equal(
      serializedResponse.includes(token),
      false,
      `Phản hồi JSON tuyệt đối không được chứa "${token}"`,
    );
    assert.equal(
      serializedRamCache.includes(token),
      false,
      `Bộ đệm RAM tuyệt đối không được lưu "${token}"`,
    );
  }

  // Xác nhận đầu mối duyệt danh sách /listings hiện có vẫn giữ nguyên 0 Firestore reads
  const listRes = await listingsRoute.GET(
    makeRequest("http://localhost/api/internal/ops-sync/listings", {
      "x-ops-api-key": TEST_API_KEY,
    }),
  );
  assert.equal(listRes.status, 200);
  assert.equal(dbGetCalls.get("apartments") || 0, 0);
  assert.equal(dbGetAllCalls, 1);
});

test("listings/details: bộ đệm RAM ngắn hạn, partial hit, ETag 304 và tự làm mới khi PublicIndex cập nhật", async () => {
  seedCtvDetailsFixtures();

  // Lượt 1: Cold cache cho apt_1 & apt_2 -> 6 reads (2 * 3)
  const firstRes = await listingDetailsRoute.GET(
    makeRequest(
      "http://localhost/api/internal/ops-sync/listings/details?ids=apt_1,apt_2",
      { "x-ops-api-key": TEST_API_KEY },
    ),
  );
  assert.equal(firstRes.status, 200);
  const etag1 = firstRes.headers.get("etag");
  assert.ok(etag1);
  assert.equal(dbGetAllCalls, 1);
  assert.equal(dbGetAllPaths.length, 6);

  // Lượt 2: Gọi lại cùng danh sách -> 0 Firestore reads mới, trả 304 khi If-None-Match khớp
  const notModRes = await listingDetailsRoute.GET(
    makeRequest(
      "http://localhost/api/internal/ops-sync/listings/details?ids=apt_1,apt_2",
      {
        "x-ops-api-key": TEST_API_KEY,
        "if-none-match": etag1,
      },
    ),
  );
  assert.equal(notModRes.status, 304);
  assert.equal(dbGetAllCalls, 1);
  assert.equal(dbGetAllPaths.length, 6);

  // Lượt 3: Gọi không có If-None-Match -> 200 từ cache (hits = 2, firestoreReads = 0)
  const hitRes = await listingDetailsRoute.GET(
    makeRequest(
      "http://localhost/api/internal/ops-sync/listings/details?ids=apt_1,apt_2",
      { "x-ops-api-key": TEST_API_KEY },
    ),
  );
  assert.equal(hitRes.status, 200);
  const hitBody = await hitRes.json();
  assert.equal(hitBody.cache.hits, 2);
  assert.equal(hitBody.cache.misses, 0);
  assert.equal(hitBody.cache.firestoreReads, 0);
  assert.equal(dbGetAllCalls, 1);

  // Lượt 4: Partial hit (apt_1 đã có trong cache + apt_3 mới) -> chỉ đọc đúng 3 refs cho apt_3
  const partialRes = await listingDetailsRoute.GET(
    makeRequest(
      "http://localhost/api/internal/ops-sync/listings/details?ids=apt_1,apt_3",
      { "x-ops-api-key": TEST_API_KEY },
    ),
  );
  assert.equal(partialRes.status, 200);
  const partialBody = await partialRes.json();
  assert.equal(partialBody.cache.hits, 1);
  assert.equal(partialBody.cache.misses, 1);
  assert.equal(partialBody.cache.firestoreReads, 3);
  assert.equal(dbGetAllCalls, 2);
  assert.equal(dbGetAllPaths.length, 9);
  assert.deepEqual(
    partialBody.items.map((x) => x.id),
    ["apt_1", "apt_3"],
  );

  // Lượt 5: PublicIndex có updatedAtSec mới hơn cho apt_1 -> tự invalidate riêng apt_1 và đổi ETag
  const idxApt1 = publicIndexFixture.items.find((x) => x.id === "apt_1");
  idxApt1.updatedAtSec = 1766700000;
  records.get("apartments/apt_1").price = 16;
  records.get("apartments/apt_1").updatedAt = { seconds: 1766700000, nanoseconds: 0 };

  const refreshedRes = await listingDetailsRoute.GET(
    makeRequest(
      "http://localhost/api/internal/ops-sync/listings/details?ids=apt_1,apt_2",
      {
        "x-ops-api-key": TEST_API_KEY,
        "if-none-match": etag1,
      },
    ),
  );
  assert.equal(refreshedRes.status, 200);
  const etag2 = refreshedRes.headers.get("etag");
  assert.notEqual(etag2, etag1);
  const refreshedBody = await refreshedRes.json();
  assert.equal(refreshedBody.cache.hits, 1); // apt_2 vẫn hit cache
  assert.equal(refreshedBody.cache.misses, 1); // chỉ apt_1 miss
  assert.equal(refreshedBody.cache.firestoreReads, 3);
  assert.equal(refreshedBody.items[0].price, 16);
  assert.equal(dbGetAllCalls, 3);
  assert.equal(dbGetAllPaths.length, 12);
});
