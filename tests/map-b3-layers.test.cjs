const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const load = require("./load-typescript.cjs");

const ROOT = process.cwd();
const POI_DIR = path.join(ROOT, "public", "data", "pois");
const lib = load("src/lib/hanoi-poi-layers.ts");

let classifyPromise;
function classify() {
  classifyPromise ||= import(pathToFileURL(path.join(ROOT, "scripts", "lib", "poi-classify.mjs")).href);
  return classifyPromise;
}

const withinAll = () => true;
let seq = 1;
const el = (tags, lat = 21.03, lon = 105.82, type = "node") => ({ type, id: seq++, lat, lon, tags });
const readLayer = (id) => JSON.parse(fs.readFileSync(path.join(POI_DIR, `${id}.json`), "utf8"));

const LAYER_IDS = [
  "universities",
  "schools",
  "hospitals",
  "clinics",
  "convenience",
  "supermarkets",
  "parking",
  "metro",
  "parks",
  "embassies",
];

// ---------------------------------------------------------------- layer set

test("B3: exactly 10 layers in the agreed order with unique ids, colors and icons", () => {
  assert.deepEqual(
    lib.HANOI_POI_LAYERS.map((l) => l.id),
    LAYER_IDS,
  );
  const apartment = new Set(["#7C3AED", "#16A34A", "#CA8A04", "#64748B"]);
  const colors = new Set();
  const icons = new Set();
  for (const l of lib.HANOI_POI_LAYERS) {
    assert.equal(apartment.has(l.strokeColor.toUpperCase()), false, `${l.id} collides with apartment color`);
    assert.equal(colors.has(l.strokeColor), false, `duplicate color ${l.strokeColor}`);
    assert.equal(icons.has(l.iconKey), false, `duplicate icon ${l.iconKey}`);
    colors.add(l.strokeColor);
    icons.add(l.iconKey);
  }
});

test("B3: manifest has the 10 layers, new dataset version and no legacy files", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(POI_DIR, "manifest.json"), "utf8"));
  assert.deepEqual(Object.keys(manifest.layers).sort(), [...LAYER_IDS].sort());
  assert.match(manifest.version, /-b3$/);
  for (const id of LAYER_IDS) assert.equal(readLayer(id).version, manifest.version, `${id} version`);
  assert.equal(fs.existsSync(path.join(POI_DIR, "local_schools.json")), false);
  assert.equal(fs.existsSync(path.join(POI_DIR, "international_schools.json")), false);
});

// --------------------------------------------------------------- universities / schools

test("B3: universities only hold university-level institutions (incl. international), schools hold the rest", async () => {
  const c = await classify();
  const cases = [
    [{ amenity: "university", name: "Trường Đại học Bách khoa Hà Nội" }, "universities", "main"],
    [{ amenity: "university", name: "Học viện Ngân hàng" }, "universities"],
    [{ amenity: "university", name: "Nhạc viện Hà Nội" }, "universities"],
    [{ amenity: "university", name: "RMIT University Vietnam" }, "universities", "intl"],
    [{ amenity: "university", name: "VinUniversity" , "name:en": "VinUni"}, "universities", "intl"],
    [{ amenity: "university", name: "British University Vietnam (BUV)" }, "universities", "intl"],
    [{ amenity: "university", name: "Trường Đại học Y Hà Nội (cơ sở 2)" }, "universities", "branch"],
    [{ amenity: "school", name: "Trường THPT Chu Văn An" }, "schools"],
    [{ amenity: "kindergarten", name: "Trường Mầm non Hoa Sen" }, "schools"],
    [{ amenity: "school", name: "Trường Tiểu học Ba Đình" }, "schools"],
    [{ amenity: "school", name: "Trường THCS Giảng Võ" }, "schools"],
    [{ amenity: "school", name: "Trường Liên cấp Olympia" }, "schools"],
    [{ amenity: "college", name: "Trường Cao đẳng Y tế Hà Nội" }, "schools"],
    [{ amenity: "college", name: "Trường Trung cấp Nghề số 1" }, "schools"],
    [{ amenity: "school", name: "Trường Quốc tế Anh Việt (British Vietnamese International School)" }, "schools", "intl"],
    [{ amenity: "college", name: "Trung tâm Ngoại ngữ ABC" }, null],
    [{ amenity: "school", name: "Trung tâm luyện thi Thủ khoa" }, null],
    [{ amenity: "university", name: "Ký túc xá Đại học Quốc gia" }, null],
  ];
  for (const [tags, expected, flag] of cases) {
    const { universities, schools } = c.buildEducationLayers([el(tags)], withinAll);
    const where = universities.length ? "universities" : schools.length ? "schools" : null;
    assert.equal(where, expected, `${tags.name} -> ${where}`);
    assert.equal(universities.length + schools.length, expected ? 1 : 0);
    const item = (universities[0] || schools[0]) ?? null;
    if (flag === "intl") assert.equal(item.scope, "international", tags.name);
    if (flag === "main" || flag === "branch") assert.equal(item.campus, flag, tags.name);
  }
  // International university must never be duplicated in the schools layer
  const both = c.buildEducationLayers(
    [
      el({ amenity: "university", name: "RMIT University Vietnam" }, 21.01, 105.84),
      el({ amenity: "school", name: "RMIT University Vietnam" }, 21.01, 105.84),
    ],
    withinAll,
  );
  assert.equal(both.universities.length, 1);
  assert.equal(both.schools.length, 0);
});

test("B3: school levels and international scope are classified", async () => {
  const c = await classify();
  const level = (tags) => c.schoolLevelOf(tags, tags.name);
  assert.equal(level({ amenity: "kindergarten", name: "Mầm non A" }), "kindergarten");
  assert.equal(level({ amenity: "school", name: "Trường Tiểu học B" }), "primary");
  assert.equal(level({ amenity: "school", name: "Trường THCS C" }), "lower_secondary");
  assert.equal(level({ amenity: "school", name: "Trường THPT D" }), "upper_secondary");
  assert.equal(level({ amenity: "school", name: "Trường liên cấp E" }), "multi_level");
  assert.equal(level({ amenity: "college", name: "Trường Cao đẳng F" }), "college");
});

test("B3: published data keeps universities and schools disjoint, international universities only in universities", () => {
  const uni = readLayer("universities").items;
  const schools = readLayer("schools").items;
  assert.ok(uni.length > 0 && schools.length > 0);
  const norm = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const uniNames = new Set(uni.map((i) => norm(i.name)));
  const uniIds = new Set(uni.map((i) => i.id));
  for (const s of schools) {
    assert.equal(uniIds.has(s.id), false, s.id);
    assert.equal(uniNames.has(norm(s.name)), false, `duplicate in schools: ${s.name}`);
    assert.notEqual(s.subtype, "university", s.name);
    assert.ok(s.scope === "international" || s.scope === "local", `${s.name} missing scope`);
    assert.ok(s.subtype, `${s.name} missing classification`);
  }
  const intlUniNames = ["rmit", "vinuni", "buv", "british university"];
  for (const key of intlUniNames) {
    assert.equal(
      schools.some((s) => norm(s.name).includes(key)),
      false,
      `${key} must not appear in schools`,
    );
  }
  for (const u of uni) {
    assert.ok(["university", "academy", "conservatory"].includes(u.subtype), `${u.name}: ${u.subtype}`);
    assert.ok(u.campus === "main" || u.campus === "branch", `${u.name} missing campus`);
    assert.equal(u.tier, u.campus === "main" ? 1 : 2);
    assert.equal(/cao dang|trung cap|mam non|tieu hoc|thcs|thpt|trung tam/.test(norm(u.name)), false, `non-university in universities: ${u.name}`);
  }
  assert.ok(schools.some((s) => s.scope === "international"), "merged international schools present");
  assert.ok(schools.some((s) => s.scope === "local"), "local schools present");
  const levels = new Set(schools.map((s) => s.subtype));
  for (const l of ["kindergarten", "primary", "lower_secondary", "upper_secondary"]) {
    assert.ok(levels.has(l), `schools must include level ${l}`);
  }
});

// ----------------------------------------------------------------- health

test("B3: hospitals are real hospitals; misplaced clinics/spas are re-routed or dropped", async () => {
  const c = await classify();
  const run = (tags) => c.buildHealthLayers([el(tags)], withinAll);
  let r = run({ amenity: "clinic", name: "Bệnh viện Đa khoa Hà Đông" });
  assert.equal(r.hospitals.length, 1);
  assert.equal(r.hospitals[0].subtype, "hospital_general");
  r = run({ amenity: "hospital", name: "Spa Thẩm mỹ viện Hoa Hồng" });
  assert.equal(r.hospitals.length + r.clinics.length, 0, "spa tagged hospital is dropped");
  r = run({ amenity: "hospital", name: "Phòng khám Đa khoa Quốc tế Thu Cúc" });
  assert.equal(r.hospitals.length, 0);
  assert.equal(r.clinics.length, 1);
  r = run({ amenity: "hospital", name: "Bệnh viện Quốc tế Vinmec Times City" });
  assert.equal(r.hospitals[0].subtype, "hospital_international");
  r = run({ amenity: "hospital", name: "Bệnh viện Nhi Trung ương" });
  assert.equal(r.hospitals[0].subtype, "hospital_specialty");
});

test("B3: clinics cover general / specialty / doctor / dental / lab / health station and drop spas", async () => {
  const c = await classify();
  const sub = (tags) => c.buildHealthLayers([el(tags)], withinAll).clinics[0]?.subtype ?? null;
  assert.equal(sub({ amenity: "clinic", name: "Phòng khám Đa khoa Cầu Giấy" }), "clinic_general");
  assert.equal(sub({ amenity: "clinic", name: "Phòng khám Tai Mũi Họng Hà Nội" }), "clinic_specialty");
  assert.equal(sub({ amenity: "doctors", name: "Phòng khám Bác sĩ Lan" }), "doctors");
  assert.equal(sub({ amenity: "dentist", name: "Nha khoa Paris" }), "dentist");
  assert.equal(sub({ healthcare: "laboratory", name: "Trung tâm Xét nghiệm Medlatec" }), "laboratory");
  assert.equal(sub({ amenity: "clinic", name: "Trạm Y tế phường Dịch Vọng" }), "health_station");
  assert.equal(sub({ amenity: "clinic", name: "Spa & Massage Lotus" }), null);
  assert.equal(sub({ amenity: "clinic", name: "Nail Beauty Salon" }), null);
});

test("B3: published hospitals / clinics contain no spa and carry classification", () => {
  const spa = /\b(spa|massage|nail|salon)\b/i;
  const hosp = readLayer("hospitals").items;
  const clin = readLayer("clinics").items;
  assert.ok(hosp.length > 0 && clin.length > 0);
  for (const h of hosp) {
    assert.match(h.subtype, /^hospital_(general|specialty|international)$/, h.name);
    assert.equal(spa.test(h.name), false, h.name);
  }
  for (const k of clin) {
    assert.ok(k.subtype, k.name);
    assert.equal(spa.test(k.name), false, k.name);
  }
  const hospNames = new Set(hosp.map((h) => h.name));
  for (const k of clin) assert.equal(hospNames.has(k.name), false, `clinic duplicated in hospitals: ${k.name}`);
});

// ----------------------------------------------------------------- retail

test("B3: convenience merges markets as 'Chợ dân sinh'; supermarkets are cleaned and tiered", async () => {
  const c = await classify();
  const r = c.buildRetailLayers(
    [
      el({ amenity: "marketplace", name: "Chợ Hôm" }),
      el({ shop: "convenience", name: "Circle K" }, 21.031, 105.83),
      el({ shop: "grocery", name: "Tạp hóa Hoa" }, 21.04, 105.84),
      el({ shop: "greengrocer", name: "Rau sạch Ba Vì" }, 21.05, 105.85),
      el({ shop: "supermarket", name: "Văn phòng phẩm Thiên Long" }, 21.06, 105.86),
      el({ shop: "supermarket", name: "Hóa mỹ phẩm Minh Châu" }, 21.07, 105.87),
      el({ shop: "supermarket", name: "Tạp hóa Mai Phương" }, 21.08, 105.88),
      el({ shop: "supermarket", name: "WinMart+ Láng Hạ" }, 21.09, 105.89),
      el({ shop: "supermarket", name: "7-Eleven" }, 21.092, 105.891),
      el({ shop: "supermarket", name: "Siêu Thị T-Mart" }, 21.094, 105.892),
      el({ shop: "supermarket", name: "Chợ Xanh Văn Quán" }, 21.096, 105.893),
      el({ shop: "supermarket", name: "30 cầu gỗ" }, 21.098, 105.894),
      el({ shop: "supermarket", name: "Pet Mart Kim Mã" }, 21.099, 105.895),
      el({ shop: "mall", name: "Vincom Center Nguyễn Chí Thanh" }, 21.01, 105.81),
      el({ shop: "supermarket", name: "Siêu thị Big C Thăng Long" }, 21.02, 105.8),
      el({ shop: "supermarket", name: "Siêu thị Hapro Mart" }, 21.015, 105.801),
    ],
    withinAll,
  );
  const sub = (list, name) => list.find((i) => i.name === name)?.subtype;
  assert.equal(sub(r.convenience, "Chợ Hôm"), "marketplace");
  assert.equal(sub(r.convenience, "Chợ Xanh Văn Quán"), "marketplace");
  assert.equal(sub(r.convenience, "Circle K"), "minimarket");
  assert.equal(sub(r.convenience, "7-Eleven"), "minimarket");
  assert.equal(sub(r.convenience, "Siêu Thị T-Mart"), "minimarket");
  assert.equal(sub(r.convenience, "Tạp hóa Hoa"), "grocery");
  assert.equal(sub(r.convenience, "Rau sạch Ba Vì"), "fresh_food");
  assert.equal(sub(r.convenience, "Tạp hóa Mai Phương"), "grocery");
  assert.equal(sub(r.convenience, "WinMart+ Láng Hạ"), "minimarket");
  const superNames = r.supermarkets.map((s) => s.name);
  assert.deepEqual(superNames.sort(), ["Siêu thị Big C Thăng Long", "Siêu thị Hapro Mart", "Vincom Center Nguyễn Chí Thanh"].sort());
  assert.equal(sub(r.supermarkets, "Vincom Center Nguyễn Chí Thanh"), "mall");
  assert.equal(sub(r.supermarkets, "Siêu thị Big C Thăng Long"), "hypermarket");
  assert.equal(sub(r.supermarkets, "Siêu thị Hapro Mart"), "supermarket");
  assert.equal(r.supermarkets.find((s) => s.subtype === "mall").tier, 1);
  assert.equal(r.supermarkets.find((s) => s.subtype === "supermarket").tier, 2);
});

test("B3: published convenience has Chợ dân sinh with explicit label; supermarkets contain no junk", () => {
  const conv = readLayer("convenience").items;
  const sup = readLayer("supermarkets").items;
  const markets = conv.filter((i) => i.subtype === "marketplace");
  assert.ok(markets.length > 0, "markets merged into convenience");
  assert.equal(lib.localizePoiSubtype("marketplace", "vi", "convenience"), "Chợ dân sinh");
  for (const m of markets) assert.deepEqual(lib.getPoiDetailParts(m, "vi", "convenience")[0], "Chợ dân sinh");
  for (const i of conv) assert.ok(i.subtype, `${i.name} missing classification`);
  const junk = /van phong pham|hoa my pham|my pham|tap hoa/;
  const norm = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").toLowerCase();
  for (const s of sup) {
    assert.equal(junk.test(norm(s.name)), false, `junk in supermarkets: ${s.name}`);
    assert.ok(["mall", "hypermarket", "department_store", "supermarket"].includes(s.subtype), `${s.name}: ${s.subtype}`);
  }
  // 'Chợ' must not appear in convenience except as marketplace-labelled items, and never in supermarkets
  assert.equal(sup.some((s) => s.subtype === "marketplace"), false);
});

// ----------------------------------------------------------------- parking

test("B3: parking keeps building/mall guest lots + motorbike lots with details; drops private ones", async () => {
  const c = await classify();
  const one = (tags) => c.buildParkingLayer([el(tags)], withinAll)[0] ?? null;
  assert.equal(one({ amenity: "parking", access: "private", name: "Bãi xe riêng" }), null);
  assert.equal(one({ amenity: "parking", access: "residents" }), null);
  assert.equal(one({ amenity: "parking", access: "customers" }), null, "unnamed customers-only lot dropped");
  const mall = one({
    amenity: "parking",
    access: "customers",
    name: "Hầm gửi xe Vincom Center",
    parking: "underground",
    fee: "yes",
    charge: "5.000đ/lượt",
    capacity: "300",
    opening_hours: "24/7",
    motorcar: "yes",
    motorcycle: "yes",
  });
  assert.equal(mall.subtype, "underground");
  assert.equal(mall.access, "customers");
  assert.deepEqual(mall.vehicles, ["motorcycle", "car"]);
  assert.equal(mall.capacity, 300);
  assert.equal(mall.hours, "24/7");
  assert.equal(mall.tier, 1);
  const moto = one({ amenity: "motorcycle_parking", name: "Gửi xe máy ngõ 12" });
  assert.equal(moto.subtype, "motorcycle");
  assert.deepEqual(moto.vehicles, ["motorcycle"]);
  const small = one({ amenity: "parking", parking: "surface" });
  assert.equal(small.tier, 2, "small unnamed lot is tier 2 (hidden at low zoom)");
  const parts = lib.getPoiDetailParts(mall, "vi", "parking");
  assert.ok(parts.some((p) => p.startsWith("Loại xe:")));
  assert.ok(parts.some((p) => p.startsWith("Phí:")));
  assert.ok(parts.some((p) => p.startsWith("Sức chứa:")));
  assert.ok(parts.some((p) => p.startsWith("Giờ mở cửa:")));
  assert.ok(parts.includes("Dành cho khách của tòa nhà"));
});

test("B3: zoom throttling for crowded / unnamed layers", () => {
  const by = lib.HANOI_POI_LAYER_BY_ID;
  assert.ok(by.convenience.minZoom >= 17 && by.convenience.tier1MinZoom >= 15);
  assert.ok(by.parking.minZoom >= 16 && by.parking.tier1MinZoom >= 15);
  const parking = readLayer("parking").items;
  assert.ok(parking.some((p) => p.tier === 2));
  assert.ok(parking.every((p) => p.access !== "private"));
});

// -------------------------------------------------------- safety / migration

test("B3: sync guard refuses empty or truncated results and passes healthy ones", async () => {
  const c = await classify();
  const items = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i) }));
  assert.equal(c.validateSyncResult({ schools: [] }, { schools: 900 }).ok, false);
  assert.equal(c.validateSyncResult({ schools: items(100) }, {}).ok, false, "below absolute floor");
  assert.equal(c.validateSyncResult({ parking: items(200) }, { parking: 1000 }).ok, false, "<70% of previous");
  assert.equal(c.validateSyncResult({ parking: items(900) }, { parking: 1000 }).ok, true);
  const src = fs.readFileSync(path.join(ROOT, "scripts", "sync-hanoi-pois.mjs"), "utf8");
  assert.ok(src.indexOf("validateSyncResult(fresh") > 0);
  assert.ok(src.indexOf("validateSyncResult(fresh") < src.indexOf("writeFilesAtomically(pendingFiles)"));
  assert.ok(src.includes("overpass.openstreetmap.fr"), "backup Overpass mirror configured");
});

test("B3: legacy layer ids from old browsers migrate safely and never crash", async () => {
  assert.deepEqual(lib.migratePoiLayerIds(["local_schools", "hospitals", "bogus", 7]), [
    "schools",
    "universities",
    "hospitals",
  ]);
  assert.deepEqual(lib.migratePoiLayerIds(["international_schools", "schools"]), ["schools"]);
  assert.deepEqual(await lib.fetchHanoiPoiLayer("local_schools"), []);
  const src = fs.readFileSync(path.join(ROOT, "src", "lib", "hanoi-poi-layers.ts"), "utf8");
  assert.match(src, /POI_DB_VERSION = 2/);
});

test("B3: static layers are untouched in quality (metro / parks / embassies) and every layer is non-empty", () => {
  for (const id of LAYER_IDS) {
    const payload = readLayer(id);
    assert.equal(payload.layerId, id);
    assert.equal(payload.count, payload.items.length);
    assert.ok(payload.count > 0, id);
    assert.equal(new Set(payload.items.map((i) => i.id)).size, payload.items.length, `${id} has duplicate ids`);
  }
  assert.equal(readLayer("metro").items.filter((i) => /Metro 2A|Metro 3/.test(i.name)).length, 20);
});

test("B3: layers stay below the apartment pins (poiPane under markerPane) and need no new dependency", () => {
  const src = fs.readFileSync(path.join(ROOT, "src", "components", "search-split-map.tsx"), "utf8");
  assert.match(src, /createPane\("poiPane"\)/);
  assert.match(src, /poiPane\.style\.zIndex = "520"/);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(!Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((d) => /overpass|osmtogeojson/.test(d)));
});
