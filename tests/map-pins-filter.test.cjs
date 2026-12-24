const { test } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

const { filterMapPinsInMemory } = load("src/lib/map-pins-cache.ts");
const { resolveMapPinStatus } = load("src/lib/apartment-availability.ts");
const {
  buildSearchHref,
  formatDistrictHeading,
  formatDistrictTriggerLabel,
  parseDistrictParam,
  serializeDistrictParam,
} = load("src/lib/districts.ts");

const NOW_MS = new Date("2026-12-15T12:00:00+07:00").getTime();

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
    availabilityCheckedAt: "2026-12-10",
    updatedAt: NOW_MS - 2 * 24 * 60 * 60 * 1000,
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
    availabilityCheckedAt: "2026-12-12",
    updatedAt: NOW_MS - 1 * 24 * 60 * 60 * 1000,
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
    availabilityCheckedAt: "2026-12-14",
    updatedAt: NOW_MS - 12 * 60 * 60 * 1000,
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
    availabilityCheckedAt: "2026-12-05",
    updatedAt: NOW_MS - 5 * 24 * 60 * 60 * 1000,
  },
];

test("filterMapPinsInMemory returns same array when no filters active", () => {
  const result = filterMapPinsInMemory(SAMPLE_PINS, {}, NOW_MS);
  assert.equal(result, SAMPLE_PINS);
});

test("filterMapPinsInMemory supports multi-select districts (0, 1, multiple, duplicates, no match, invalid)", () => {
  assert.equal(filterMapPinsInMemory(SAMPLE_PINS, { districts: [] }, NOW_MS), SAMPLE_PINS);
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { districts: ["Ba Đình"] }, NOW_MS).map((p) => p.id),
    ["apt-1"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { district: "ba-dinh" }, NOW_MS).map((p) => p.id),
    ["apt-1"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { districts: ["Ba Đình", "Đống Đa"] }, NOW_MS).map((p) => p.id),
    ["apt-1", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { district: "ba-dinh,dong-da" }, NOW_MS).map((p) => p.id),
    ["apt-1", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, {
      districts: ["Ba Đình", "ba-dinh", "Ba Đình", "dong-da"],
    }, NOW_MS).map((p) => p.id),
    ["apt-1", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { districts: ["Hà Đông"] }, NOW_MS),
    [],
  );
  assert.equal(
    filterMapPinsInMemory(SAMPLE_PINS, { district: "khong-ton-tai" }, NOW_MS),
    SAMPLE_PINS,
  );
});

test("filterMapPinsInMemory filters by district, roomType, category, priceRange, and status", () => {
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { district: "Ba Đình,Tây Hồ" }, NOW_MS).map((p) => p.id),
    ["apt-1", "apt-2"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { roomType: "2n1k" }, NOW_MS).map((p) => p.id),
    ["apt-3"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { category: "condo" }, NOW_MS).map((p) => p.id),
    ["apt-3"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { priceRange: "5-10" }, NOW_MS).map((p) => p.id),
    ["apt-1", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { status: "now" }, NOW_MS).map((p) => p.id),
    ["apt-1", "apt-3", "apt-4"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { status: "rented" }, NOW_MS).map((p) => p.id),
    ["apt-2"],
  );
});

test("filterMapPinsInMemory filters by accent-insensitive Vietnamese query, HR code, and sourceCode", () => {
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "doi can ba dinh" }, NOW_MS).map((p) => p.id),
    ["apt-1"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "to ngoc van" }, NOW_MS).map((p) => p.id),
    ["apt-2"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "HR-202" }, NOW_MS).map((p) => p.id),
    ["apt-2"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "hr 00101" }, NOW_MS).map((p) => p.id),
    ["apt-1"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(SAMPLE_PINS, { query: "CG-DISC" }, NOW_MS).map((p) => p.id),
    ["apt-3"],
  );
});

test("filterMapPinsInMemory supports now, 1m, 2m, 3m, rented, upcoming, unconfirmed & VN UTC+7 midnight rollover", () => {
  const base = SAMPLE_PINS[0];
  const availabilityPins = [
    { ...base, id: "avail-fresh", status: "available", availabilityCheckedAt: "2026-12-10" },
    { ...base, id: "up-15d", status: "rented", expectedAvailableDate: "2026-12-30", availabilityCheckedAt: "2026-12-10" },
    { ...base, id: "up-45d", status: "rented", expectedAvailableDate: "2027-01-29", availabilityCheckedAt: "2026-12-10" },
    { ...base, id: "up-75d", status: "rented", expectedAvailableDate: "2027-02-28", availabilityCheckedAt: "2026-12-10" },
    { ...base, id: "up-110d", status: "rented", expectedAvailableDate: "2027-04-04", availabilityCheckedAt: "2026-12-10" },
    { ...base, id: "rented-fresh", status: "rented", availabilityCheckedAt: "2026-12-10", expectedAvailableDate: undefined },
    { ...base, id: "unconf-manual", status: "available", availabilityCheckedAt: "2026-12-14", manualUnconfirmed: true },
    { ...base, id: "unconf-expired", status: "available", availabilityCheckedAt: "2026-11-20", updatedAt: NOW_MS - 30 * 24 * 60 * 60 * 1000 },
    { ...base, id: "hidden-unit", status: "hidden", availabilityCheckedAt: "2026-12-14" },
  ];

  assert.deepEqual(
    filterMapPinsInMemory(availabilityPins, { status: "any" }, NOW_MS).map((p) => p.id),
    availabilityPins.map((p) => p.id),
  );
  assert.deepEqual(
    filterMapPinsInMemory(availabilityPins, { status: "now" }, NOW_MS).map((p) => p.id),
    ["avail-fresh"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(availabilityPins, { status: "1m" }, NOW_MS).map((p) => p.id),
    ["avail-fresh", "up-15d"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(availabilityPins, { status: "2m" }, NOW_MS).map((p) => p.id),
    ["avail-fresh", "up-15d", "up-45d"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(availabilityPins, { status: "3m" }, NOW_MS).map((p) => p.id),
    ["avail-fresh", "up-15d", "up-45d", "up-75d"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(availabilityPins, { status: "rented" }, NOW_MS).map((p) => p.id),
    ["rented-fresh", "hidden-unit"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(availabilityPins, { status: "upcoming" }, NOW_MS).map((p) => p.id),
    ["up-15d", "up-45d", "up-75d", "up-110d"],
  );
  assert.deepEqual(
    filterMapPinsInMemory(availabilityPins, { status: "unconfirmed" }, NOW_MS).map((p) => p.id),
    ["unconf-manual", "unconf-expired"],
  );

  // VN UTC+7 midnight rollover test for expectedAvailableDate = 2026-12-15
  const rolloverPin = {
    ...base,
    id: "rollover",
    status: "rented",
    availabilityCheckedAt: "2026-11-01",
    expectedAvailableDate: "2026-12-15",
  };
  const beforeMidnightVn = new Date("2026-12-14T23:59:59+07:00").getTime();
  const afterMidnightVn = new Date("2026-12-15T00:00:01+07:00").getTime();

  assert.deepEqual(
    filterMapPinsInMemory([rolloverPin], { status: "now" }, beforeMidnightVn),
    [],
  );
  assert.equal(resolveMapPinStatus(rolloverPin, beforeMidnightVn).statusTone, "upcoming");
  assert.equal(resolveMapPinStatus(rolloverPin, beforeMidnightVn).visualTone, "yellow");

  assert.deepEqual(
    filterMapPinsInMemory([rolloverPin], { status: "now" }, afterMidnightVn).map((p) => p.id),
    ["rollover"],
  );
  assert.equal(resolveMapPinStatus(rolloverPin, afterMidnightVn).statusTone, "available");
  assert.equal(resolveMapPinStatus(rolloverPin, afterMidnightVn).visualTone, "green");
});

test("resolveMapPinStatus maps Gate 0 3-color visual tones (green / yellow / gray)", () => {
  // Available -> green
  const green = resolveMapPinStatus(
    { status: "available", availabilityCheckedAt: "2026-12-10", updatedAt: NOW_MS },
    NOW_MS,
  );
  assert.equal(green.statusTone, "available");
  assert.equal(green.visualTone, "green");
  assert.equal(green.statusLabel, "Đang trống");

  // Upcoming -> yellow
  const upcoming = resolveMapPinStatus(
    { status: "rented", expectedAvailableDate: "2026-12-28", availabilityCheckedAt: "2026-12-10", updatedAt: NOW_MS },
    NOW_MS,
  );
  assert.equal(upcoming.statusTone, "upcoming");
  assert.equal(upcoming.visualTone, "yellow");
  assert.equal(upcoming.statusLabel, "Dự kiến trống 28/12");

  // Unconfirmed (manual) -> yellow
  const unconfManual = resolveMapPinStatus(
    { status: "available", manualUnconfirmed: true, availabilityCheckedAt: "2026-12-14", updatedAt: NOW_MS },
    NOW_MS,
  );
  assert.equal(unconfManual.statusTone, "unconfirmed");
  assert.equal(unconfManual.visualTone, "yellow");
  assert.equal(unconfManual.statusLabel, "Cần xác nhận");

  // Unconfirmed (>20d expired) -> yellow
  const unconfExpired = resolveMapPinStatus(
    { status: "available", availabilityCheckedAt: "2026-11-24", updatedAt: NOW_MS - 25 * 24 * 60 * 60 * 1000 },
    NOW_MS,
  );
  assert.equal(unconfExpired.statusTone, "unconfirmed");
  assert.equal(unconfExpired.visualTone, "yellow");

  // Rented (fresh, no future expected date) -> gray
  const rented = resolveMapPinStatus(
    { status: "rented", availabilityCheckedAt: "2026-12-10", updatedAt: NOW_MS },
    NOW_MS,
  );
  assert.equal(rented.statusTone, "rented");
  assert.equal(rented.visualTone, "gray");
  assert.equal(rented.statusLabel, "Đã cho thuê");

  // Hidden -> gray
  const hidden = resolveMapPinStatus(
    { status: "hidden", availabilityCheckedAt: "2026-12-14", updatedAt: NOW_MS },
    NOW_MS,
  );
  assert.equal(hidden.statusTone, "rented");
  assert.equal(hidden.visualTone, "gray");
  assert.equal(hidden.statusLabel, "Tạm ẩn");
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
