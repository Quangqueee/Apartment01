const { test } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

const { filterMapPinsInMemory } = load("src/lib/map-pins-cache.ts");
const {
  buildSearchHref,
  formatDistrictHeading,
  formatDistrictTriggerLabel,
  parseDistrictParam,
  serializeDistrictParam,
} = load("src/lib/districts.ts");

const SAMPLE_PINS = [
  {
    id: "apt-1",
    slug: "studio-doi-can-1",
    lat: 21.036,
    lng: 105.817,
    price: 7.5,
    district: "Ba Đình",
    roomType: "studio",
    category: "serviced_apartment",
    status: "available",
    area: 35,
    address: "285/53/19 Đội Cấn, Ba Đình",
    sourceCode: "BD-285DC",
    commission: "50%",
    publicCode: "HR-101",
    thumbnail: "https://example.com/1.jpg",
    updatedAt: 1700000000000,
  },
  {
    id: "apt-2",
    slug: "1pn-tay-ho-2",
    lat: 21.062,
    lng: 105.825,
    price: 12,
    district: "Tây Hồ",
    roomType: "1n1k",
    category: "serviced_apartment",
    status: "rented",
    area: 50,
    address: "Số 12 Ngõ 52 Tô Ngọc Vân",
    sourceCode: "TH-TNV12",
    commission: 500000,
    publicCode: "HR-202",
    thumbnail: "https://example.com/2.jpg",
    updatedAt: 1700000100000,
  },
  {
    id: "apt-3",
    slug: "2pn-cau-giay-3",
    lat: 21.031,
    lng: 105.789,
    price: 18,
    district: "Cầu Giấy",
    roomType: "2n1k",
    category: "condo",
    status: "available",
    area: 72,
    address: "Tòa nhà Discovery, Cầu Giấy",
    sourceCode: "CG-DISC",
    commission: null,
    publicCode: "HR-303",
    thumbnail: "",
    updatedAt: 1700000200000,
  },
  {
    id: "apt-4",
    slug: "1pn-dong-da-4",
    lat: 21.018,
    lng: 105.829,
    price: 9.5,
    district: "Đống Đa",
    roomType: "1n1k",
    category: "serviced_apartment",
    status: "available",
    area: 45,
    address: "173B Trường Chinh, Đống Đa",
    sourceCode: "DD-173TC",
    commission: "50%",
    publicCode: "HR-404",
    thumbnail: "",
    updatedAt: 1700000300000,
  },
];

test("filterMapPinsInMemory returns same array when no filters active", () => {
  const result = filterMapPinsInMemory(SAMPLE_PINS, {});
  assert.equal(result, SAMPLE_PINS);
});

test("filterMapPinsInMemory supports multi-select districts (0, 1, multiple, duplicates, no match, invalid)", () => {
  assert.equal(filterMapPinsInMemory(SAMPLE_PINS, { districts: [] }), SAMPLE_PINS);
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { districts: ["Ba Đình"] }).map((p) => p.id),
    ["apt-1"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { district: "ba-dinh" }).map((p) => p.id),
    ["apt-1"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { districts: ["Ba Đình", "Đống Đa"] }).map((p) => p.id),
    ["apt-1", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { district: "ba-dinh,dong-da" }).map((p) => p.id),
    ["apt-1", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, {
      districts: ["Ba Đình", "ba-dinh", "Ba Đình", "dong-da"],
    }).map((p) => p.id),
    ["apt-1", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { districts: ["Hà Đông"] }),
    [],
  );
  assert.equal(
    filterMapPinsInMemory(SAMPLE_PINS, { district: "khong-ton-tai" }),
    SAMPLE_PINS,
  );
});

test("filterMapPinsInMemory filters by district, roomType, category, priceRange, and status", () => {
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { district: "Ba Đình,Tây Hồ" }).map((p) => p.id),
    ["apt-1", "apt-2"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { roomType: "2n1k" }).map((p) => p.id),
    ["apt-3"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { category: "condo" }).map((p) => p.id),
    ["apt-3"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { priceRange: "5-10" }).map((p) => p.id),
    ["apt-1", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { status: "now" }).map((p) => p.id),
    ["apt-1", "apt-3", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { status: "rented" }).map((p) => p.id),
    ["apt-2"],
  );
});

test("filterMapPinsInMemory filters by accent-insensitive Vietnamese query, HR code, and sourceCode", () => {
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "doi can ba dinh" }).map((p) => p.id),
    ["apt-1"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "to ngoc van" }).map((p) => p.id),
    ["apt-2"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "HR-202" }).map((p) => p.id),
    ["apt-2"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "hr 00101" }).map((p) => p.id),
    ["apt-1"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "CG-DISC" }).map((p) => p.id),
    ["apt-3"],
  );
});

test("district URL helpers parse/serialize single, comma, repeated params, spaces, duplicates, and invalid slugs", () => {
  assert.deepEqual(parseDistrictParam("ba-dinh"), ["Ba Đình"]);
  assert.deepEqual(parseDistrictParam("Ba Đình"), ["Ba Đình"]);
  assert.deepEqual(parseDistrictParam(" ba-dinh , dong-da "), ["Ba Đình", "Đống Đa"]);
  assert.deepEqual(parseDistrictParam(["ba-dinh", "dong-da", "Ba Đình"]), [
    "Ba Đình",
    "Đống Đa",
  ]);
  assert.deepEqual(parseDistrictParam("invalid-slug,  ,tay-ho,all"), ["Tây Hồ"]);

  assert.equal(serializeDistrictParam([]), undefined);
  assert.equal(serializeDistrictParam(["invalid"]), undefined);
  assert.equal(serializeDistrictParam(["Ba Đình"]), "ba-dinh");
  assert.equal(
    serializeDistrictParam(["Ba Đình", "Đống Đa", "ba-dinh"]),
    "ba-dinh,dong-da",
  );

  assert.equal(buildSearchHref({ districts: [] }), "/tim-kiem");
  assert.equal(
    buildSearchHref({ districts: ["Ba Đình"] }),
    "/tim-kiem?district=ba-dinh",
  );
  assert.equal(
    buildSearchHref({ districts: ["Ba Đình", "Đống Đa"] }),
    "/tim-kiem?district=ba-dinh%2Cdong-da",
  );
  assert.equal(
    buildSearchHref({ district: "Tây Hồ, Ba Đình" }),
    "/tim-kiem?district=tay-ho%2Cba-dinh",
  );

  assert.equal(formatDistrictHeading([]), "");
  assert.equal(formatDistrictHeading(["Ba Đình"]), "Ba Đình");
  assert.equal(formatDistrictHeading(["Ba Đình", "Đống Đa"]), "Ba Đình, Đống Đa");
  assert.equal(
    formatDistrictHeading(["Ba Đình", "Đống Đa", "Tây Hồ"]),
    "3 quận đã chọn",
  );

  assert.equal(formatDistrictTriggerLabel([]), "Tất cả quận");
  assert.equal(formatDistrictTriggerLabel(["Ba Đình"]), "Ba Đình");
  assert.equal(formatDistrictTriggerLabel(["Ba Đình", "Đống Đa"]), "Ba Đình +1");
  assert.equal(
    formatDistrictTriggerLabel(["Ba Đình", "Đống Đa", "Tây Hồ"], true),
    "Đã chọn 3 quận",
  );
});
