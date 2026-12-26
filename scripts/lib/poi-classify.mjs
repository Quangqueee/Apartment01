/**
 * Pure (no network, no fs) POI classification helpers for the 10-layer Hanoi static map.
 *
 * Used by `scripts/sync-hanoi-pois.mjs` (live OSM/Overpass sync) and by unit tests.
 * Every `classify*` function takes a raw OSM element and returns a POI item or `null`.
 *
 * Layers produced here: universities, schools, hospitals, clinics, convenience,
 * supermarkets, parking. (metro / parks / embassies stay in the sync script, unchanged.)
 */

export const POI_DATASET_SCHEMA = "b3";

export const POI_LAYER_IDS = Object.freeze([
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
]);

/** Absolute floor per layer: a sync result below this is treated as truncated and never written. */
export const POI_MIN_COUNT = Object.freeze({
  universities: 40,
  schools: 500,
  hospitals: 50,
  clinics: 100,
  convenience: 500,
  supermarkets: 50,
  parking: 150,
  metro: 30,
  parks: 100,
  embassies: 40,
});

/** Minimum share of the previously published count that a re-sync must keep (when a file exists). */
export const POI_MIN_RETAIN_RATIO = Object.freeze({
  universities: 0.5,
  schools: 0.6,
  hospitals: 0.3,
  clinics: 0.6,
  convenience: 0.7,
  supermarkets: 0.3,
  parking: 0.7,
  metro: 0.7,
  parks: 0.7,
  embassies: 0.7,
});

// ---------------------------------------------------------------- helpers

export function round5(n) {
  return Number(Number(n).toFixed(5));
}

/** Accent-insensitive normalisation. `đ` must be mapped BEFORE NFKD stripping. */
export function normalizeVi(value) {
  return String(value || "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function cleanText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getElementCoords(el) {
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat: round5(lat), lng: round5(lng) };
}

export function buildAddress(tags = {}) {
  const parts = [];
  const house = cleanText(tags["addr:housenumber"]);
  const street = cleanText(tags["addr:street"]);
  if (house && street) parts.push(`${house} ${street}`);
  else if (street) parts.push(street);
  else if (cleanText(tags["addr:full"])) parts.push(cleanText(tags["addr:full"]));
  const ward = cleanText(tags["addr:subdistrict"] || tags["addr:ward"]);
  const district = cleanText(tags["addr:district"] || tags["addr:city_district"]);
  if (ward && !parts.join(" ").toLowerCase().includes(ward.toLowerCase())) parts.push(ward);
  if (district && !parts.join(" ").toLowerCase().includes(district.toLowerCase())) {
    parts.push(district);
  }
  const joined = parts.join(", ").trim();
  return joined.length > 0 ? joined.slice(0, 120) : undefined;
}

export function extractName(tags = {}) {
  const raw = cleanText(tags["name:vi"] || tags.name || tags["name:en"] || "");
  if (!raw || raw.length < 2) return "";
  if (/^[\d\s\-./_#]+$/.test(raw)) return "";
  return raw;
}

function allNames(tags = {}, displayName = "") {
  return normalizeVi(
    [
      displayName,
      tags.name,
      tags["name:vi"],
      tags["name:en"],
      tags.official_name,
      tags.short_name,
      tags.alt_name,
      tags.brand,
      tags.operator,
    ]
      .filter(Boolean)
      .join(" "),
  );
}

export function makePoiItem({ id, name, lat, lng, layerId, tier, address, subtype, extra, _synthesized }) {
  const item = { id, name, lat: round5(lat), lng: round5(lng), layerId, tier };
  if (address) item.address = address;
  if (subtype) item.subtype = subtype;
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (value === undefined || value === null || value === "") continue;
      if (Array.isArray(value) && value.length === 0) continue;
      item[key] = value;
    }
  }
  if (_synthesized) item._synthesized = true;
  return item;
}

/** Radius de-duplication; keeps tier-1 / real-name / addressed entries first. */
export function dedupePois(items, radiusMeters) {
  const sorted = [...items].sort((a, b) => {
    const tierDiff = (a.tier ?? 2) - (b.tier ?? 2);
    if (tierDiff !== 0) return tierDiff;
    const synthDiff = (a._synthesized ? 1 : 0) - (b._synthesized ? 1 : 0);
    if (synthDiff !== 0) return synthDiff;
    const addrDiff = (b.address ? 1 : 0) - (a.address ? 1 : 0);
    if (addrDiff !== 0) return addrDiff;
    const nameLenDiff = b.name.length - a.name.length;
    if (nameLenDiff !== 0) return nameLenDiff;
    return a.id.localeCompare(b.id);
  });
  const kept = [];
  for (const item of sorted) {
    let duplicate = false;
    for (const existing of kept) {
      if (Math.abs(item.lat - existing.lat) > 0.0015 || Math.abs(item.lng - existing.lng) > 0.0015) {
        continue;
      }
      if (haversineMeters(item.lat, item.lng, existing.lat, existing.lng) <= radiusMeters) {
        duplicate = true;
        break;
      }
    }
    if (!duplicate) kept.push(item);
  }
  return kept.map(({ _synthesized, ...clean }) => clean);
}

// ------------------------------------------------------- education

const NON_ACADEMIC_FACILITY = /\b(ky tuc xa|ktx|thu vien|nha thi dau|san van dong|nha xe|bai do xe|bai gui xe|cang tin|canteen|nha an|cong truong|nha de xe|nha hieu bo)\b/;
const CENTER_OR_TUTORING =
  /\b(trung tam|luyen thi|ngoai ngu|anh ngu|tieng anh|ielts|toeic|toefl|english|language|tin hoc|gia su|day them|hoc them|kumon|day lai xe|dao tao lai xe|ky nang|nang khieu|vo thuat|cau lac bo|club)\b/;
const SCHOOL_LEVEL_WORDS =
  /\b(mam non|mau giao|nha tre|kindergarten|preschool|tieu hoc|primary|thcs|trung hoc co so|thpt|trung hoc pho thong|trung hoc|lien cap|high school|secondary|cap 1|cap 2|cap 3|k 12|k12)\b/;
const COLLEGE_WORDS = /\b(cao dang|college of|cao dang nghe)\b/;
const VOCATIONAL_WORDS = /\b(trung cap|day nghe|hoc nghe|truong nghe|vocational|trung tam giao duc nghe nghiep|cao dang nghe)\b/;
const UNIVERSITY_WORDS = /\b(dai hoc|hoc vien|nhac vien|university)\b/;
const INTL_UNIVERSITY_PATTERNS = [
  /\brmit\b/,
  /\bvinuni\b/,
  /\bvin university\b/,
  /\bbuv\b/,
  /\bbritish university vietnam\b/,
  /\bfulbright\b/,
  /\binternational (school|university)\b/,
  /\btruong quoc te\b/,
  /\bswinburne\b/,
  /\bhanoi school of business\b/,
];
const INTL_SCHOOL_PATTERNS = [
  /\binternational\b/,
  /\bquoc te\b/,
  /\bunis\b/,
  /\bbis\b/,
  /\bbvis\b/,
  /\bconcordia\b/,
  /\bsis\b/,
  /\bbritish\b/,
  /\blycee\b/,
  /\balexandre yersin\b/,
  /\bhanoi academy\b/,
  /\bvinschool\b/,
  /\bth school\b/,
  /\bdewey\b/,
  /\bolympia\b/,
  /\bhorizon\b/,
  /\bst\.? ?paul\b/,
  /\bjapanese school\b/,
  /\btruong nhat ban\b/,
  /\bkorean\b/,
  /\bsingapore\b/,
  /\bwellspring\b/,
  /\btrue north\b/,
  /\breigate\b/,
  /\bwestlink\b/,
  /\bsentia\b/,
  /\balfred nobel\b/,
  /\bparkcity\b/,
  /\bnewton grammar\b/,
  /\bbrighton college\b/,
  /\bdwight\b/,
  /\bgems\b/,
  /\bhanoi french\b/,
  /\btruong phap\b/,
];

const UNIVERSITY_BRANCH_WORDS =
  /\b(co so|phan hieu|campus|phan vien|chi nhanh|nha [a-z]\d{0,2}|giang duong|trung tam|truong thanh vien|truong truc thuoc)\b/;
const STARTS_UNIVERSITY = /^(truong )?(dai hoc|hoc vien|nhac vien|university)\b/;

export function isInternationalUniversity(tags = {}, displayName = "") {
  const names = allNames(tags, displayName);
  if (!names) return false;
  if (/\b(san khau|dien anh|theatre|cinema)\b/.test(names)) return false;
  return INTL_UNIVERSITY_PATTERNS.some((re) => re.test(names));
}

export function isInternationalSchool(tags = {}, displayName = "") {
  const names = allNames(tags, displayName);
  if (!names) return false;
  if (/\b(san khau|dien anh|theatre|cinema)\b/.test(names)) return false;
  return INTL_SCHOOL_PATTERNS.some((re) => re.test(names));
}

/** Returns "university" | "school" | null for an education element. */
export function classifyEducationKind(tags = {}, displayName = "") {
  const names = allNames(tags, displayName);
  if (!names) return null;
  if (NON_ACADEMIC_FACILITY.test(names)) return null;
  const amenity = tags.amenity;
  const hasSchoolLevel = SCHOOL_LEVEL_WORDS.test(names);
  const looksUniversity = UNIVERSITY_WORDS.test(names);
  const looksCollege = COLLEGE_WORDS.test(names);
  const looksVocational = VOCATIONAL_WORDS.test(names);

  // Tutoring / language / training centers are never universities or schools.
  if (CENTER_OR_TUTORING.test(names) && !hasSchoolLevel && !looksUniversity) return null;

  if (looksCollege || looksVocational) return "school";
  if (hasSchoolLevel && !STARTS_UNIVERSITY.test(names)) return "school";
  if (looksUniversity) return "university";
  if (amenity === "university") return "university";
  if (amenity === "college") return null; // unnamed-level college: cannot prove bachelor level
  if (amenity === "school" || amenity === "kindergarten") return "school";
  return null;
}

export function schoolLevelOf(tags = {}, displayName = "") {
  const names = allNames(tags, displayName);
  if (tags.amenity === "kindergarten" || /\b(mam non|mau giao|nha tre|kindergarten|preschool)\b/.test(names)) {
    return "kindergarten";
  }
  if (VOCATIONAL_WORDS.test(names)) return "vocational";
  if (COLLEGE_WORDS.test(names) || tags.amenity === "college") return "college";
  const isced = String(tags["isced:level"] || "");
  const primary = /\b(tieu hoc|primary)\b/.test(names);
  const lower = /\b(thcs|trung hoc co so)\b/.test(names);
  const upper = /\b(thpt|trung hoc pho thong|high school)\b/.test(names);
  if (/\blien cap\b|\bk 12\b|\bk12\b/.test(names) || [primary, lower, upper].filter(Boolean).length > 1) {
    return "multi_level";
  }
  if (/\bth\s*(va|&)\s*thcs\b/.test(names) || /\bthcs\s*(va)?\s*thpt\b/.test(names)) return "multi_level";
  if (primary) return "primary";
  if (lower) return "lower_secondary";
  if (upper) return "upper_secondary";
  if (isced.includes(";")) return "multi_level";
  if (isced === "1") return "primary";
  if (isced === "2") return "lower_secondary";
  if (isced === "3") return "upper_secondary";
  if (isced === "0") return "kindergarten";
  return "school";
}

export function classifyUniversity(el, coords) {
  const name = extractName(el.tags);
  if (!name) return null;
  if (classifyEducationKind(el.tags, name) !== "university") return null;
  const names = allNames(el.tags, name);
  const international = isInternationalUniversity(el.tags, name);
  const branch =
    UNIVERSITY_BRANCH_WORDS.test(names) || /(^|[(,\-–]\s*)khoa\s/i.test(name);
  return makePoiItem({
    id: `universities-${el.type}-${el.id}`,
    name,
    lat: coords.lat,
    lng: coords.lng,
    layerId: "universities",
    tier: branch ? 2 : 1,
    address: buildAddress(el.tags),
    subtype: /\b(hoc vien)\b/.test(names) ? "academy" : /\bnhac vien\b/.test(names) ? "conservatory" : "university",
    extra: {
      scope: international ? "international" : undefined,
      campus: branch ? "branch" : "main",
    },
  });
}

export function classifySchool(el, coords) {
  const name = extractName(el.tags);
  if (!name) return null;
  if (classifyEducationKind(el.tags, name) !== "school") return null;
  const level = schoolLevelOf(el.tags, name);
  const international = isInternationalSchool(el.tags, name) && level !== "college" && level !== "vocational";
  return makePoiItem({
    id: `schools-${el.type}-${el.id}`,
    name,
    lat: coords.lat,
    lng: coords.lng,
    layerId: "schools",
    tier: international || level === "college" || level === "vocational" || level === "upper_secondary" ? 1 : 2,
    address: buildAddress(el.tags),
    subtype: level,
    extra: { scope: international ? "international" : "local" },
  });
}

/**
 * Splits education elements into universities / schools with absolute disjointness
 * (by OSM key, normalised name and 20m proximity of the same normalised name).
 */
export function buildEducationLayers(elements, isWithin) {
  const seen = new Map();
  for (const el of elements) {
    const key = `${el.type}-${el.id}`;
    if (!seen.has(key)) seen.set(key, el);
  }
  const uniRaw = [];
  const schoolRaw = [];
  for (const el of seen.values()) {
    const coords = getElementCoords(el);
    if (!coords || !isWithin(coords.lat, coords.lng)) continue;
    const uni = classifyUniversity(el, coords);
    if (uni) {
      uniRaw.push(uni);
      continue;
    }
    const school = classifySchool(el, coords);
    if (school) schoolRaw.push(school);
  }
  const universities = dedupePois(uniRaw, 35);
  const uniNames = new Set(universities.map((u) => normalizeVi(u.name)));
  const schools = dedupePois(
    schoolRaw.filter((s) => !uniNames.has(normalizeVi(s.name))),
    35,
  );
  return { universities, schools };
}

// ---------------------------------------------------------- health

const SPA_LIKE = /\b(spa|massage|nail|salon|tham my vien|beauty|wax|tattoo|phun xam|goi dau|xong hoi|karaoke|cham soc da|tri mun|nhuom toc)\b/;
const STRONG_MEDICAL =
  /\b(phong kham|benh vien|nha khoa|bac si|xet nghiem|da khoa|tram y te|trung tam y te|clinic|dental|hospital|dentist|bs)\b/;
const HOSPITAL_NAME =
  /^(benh vien|hospital|quan y vien|vien (nhi|phu san|lao|mat|y hoc|tim|huyet hoc|ung buou|da lieu|rang ham mat|tam than|dieu duong|bong|cac benh|suc khoe|nhi trung uong|k)\b|bv\b)|\b(benh vien|hospital)\b/;
const CLINIC_PREFIX = /^(phong kham|trung tam|nha khoa|tram y te|phong mach|clinic|nha thuoc|co so)/;
const INTL_HOSPITAL = /\b(quoc te|international|vinmec|fv|hanoi french|viet phap|raffles|hong ngoc|thu cuc|vietlife|hoan my)\b/;
const SPECIALTY_NAME =
  /\b(nhi|phu san|san|mat|rang ham mat|tim|lao|phoi|ung buou|k|than kinh|tam than|da lieu|y hoc co truyen|phuc hoi chuc nang|noi tiet|bong|truyen mau|huyet hoc|tai mui hong|chan thuong|chinh hinh|nong nghiep|tham my|tieu hoa|gan|xuong khop|da|nam hoc|hiem muon|ung thu|lao phoi|cac benh nhiet doi|y hoc|mat hoa|nha khoa)\b/;

export function classifyHealthKind(tags = {}, displayName = "") {
  const names = allNames(tags, displayName);
  if (!names) return null;
  const amenity = tags.amenity || "";
  const healthcare = tags.healthcare || "";
  const medicalTag =
    ["hospital", "clinic", "doctors", "dentist", "health_post"].includes(amenity) ||
    ["hospital", "clinic", "doctor", "dentist", "laboratory", "centre", "health_post"].includes(healthcare);
  if (!medicalTag) return null;
  if (SPA_LIKE.test(names) && !(["clinic", "doctors", "dentist", "hospital"].includes(amenity) && STRONG_MEDICAL.test(names))) {
    return null;
  }
  if (/\b(nha thuoc|pharmacy|thu y|thuc pham chuc nang)\b/.test(names)) return null;
  if (CLINIC_PREFIX.test(names) && !/^benh vien\b/.test(names)) return "clinic";
  const isHospitalByName = HOSPITAL_NAME.test(names);
  if (isHospitalByName && !/^phong kham\b/.test(names)) return "hospital";
  if (amenity === "hospital" || healthcare === "hospital") {
    // Tagged hospital but name says clinic/dental/centre -> clinic list
    if (/\b(phong kham|nha khoa|clinic|dental|trung tam|tram y te)\b/.test(names)) return "clinic";
    return "hospital";
  }
  return "clinic";
}

export function classifyHospital(el, coords) {
  const name = extractName(el.tags);
  if (!name) return null;
  if (classifyHealthKind(el.tags, name) !== "hospital") return null;
  const names = allNames(el.tags, name);
  const speciality = cleanText(el.tags["healthcare:speciality"] || "");
  let subtype = "hospital_general";
  if (INTL_HOSPITAL.test(names) && /\b(quoc te|international|vinmec|fv|hanoi french|viet phap|raffles)\b/.test(names)) {
    subtype = "hospital_international";
  } else if (/\bda khoa\b|\bgeneral\b/.test(names)) {
    subtype = "hospital_general";
  } else if ((speciality && speciality !== "general") || SPECIALTY_NAME.test(names.replace(/^benh vien\s*/, ""))) {
    subtype = "hospital_specialty";
  }
  return makePoiItem({
    id: `hospitals-${el.type}-${el.id}`,
    name,
    lat: coords.lat,
    lng: coords.lng,
    layerId: "hospitals",
    tier: subtype === "hospital_specialty" ? 2 : 1,
    address: buildAddress(el.tags),
    subtype,
    extra: { hours: cleanText(el.tags.opening_hours).slice(0, 80) },
  });
}

export function classifyClinic(el, coords) {
  const name = extractName(el.tags);
  if (!name) return null;
  if (classifyHealthKind(el.tags, name) !== "clinic") return null;
  const names = allNames(el.tags, name);
  const amenity = el.tags.amenity || "";
  const healthcare = el.tags.healthcare || "";
  const speciality = cleanText(el.tags["healthcare:speciality"] || "");
  let subtype = "clinic";
  if (amenity === "dentist" || healthcare === "dentist" || /\b(nha khoa|dental|dentist|rang)\b/.test(names)) subtype = "dentist";
  else if (healthcare === "laboratory" || /\b(xet nghiem|laboratory|diagnostic|medlatec|chan doan)\b/.test(names)) subtype = "laboratory";
  else if (amenity === "health_post" || healthcare === "health_post" || /\b(tram y te|trung tam y te)\b/.test(names)) subtype = "health_station";
  else if (/\bda khoa\b/.test(names)) subtype = "clinic_general";
  else if (amenity === "doctors" || healthcare === "doctor" || /\b(bac si|bs|dr)\b/.test(names)) subtype = "doctors";
  else if ((speciality && speciality !== "general") || SPECIALTY_NAME.test(names)) subtype = "clinic_specialty";
  return makePoiItem({
    id: `clinics-${el.type}-${el.id}`,
    name,
    lat: coords.lat,
    lng: coords.lng,
    layerId: "clinics",
    tier: subtype === "clinic_general" || subtype === "health_station" || subtype === "laboratory" ? 1 : 2,
    address: buildAddress(el.tags),
    subtype,
    extra: { hours: cleanText(el.tags.opening_hours).slice(0, 80) },
  });
}

export function buildHealthLayers(elements, isWithin) {
  const seen = new Map();
  for (const el of elements) {
    const key = `${el.type}-${el.id}`;
    if (!seen.has(key)) seen.set(key, el);
  }
  const hospRaw = [];
  const clinRaw = [];
  for (const el of seen.values()) {
    const coords = getElementCoords(el);
    if (!coords || !isWithin(coords.lat, coords.lng)) continue;
    const h = classifyHospital(el, coords);
    if (h) {
      hospRaw.push(h);
      continue;
    }
    const c = classifyClinic(el, coords);
    if (c) clinRaw.push(c);
  }
  const hospitals = dedupePois(hospRaw, 35);
  const hospNames = new Set(hospitals.map((h) => normalizeVi(h.name)));
  const clinics = dedupePois(
    clinRaw.filter((c) => !hospNames.has(normalizeVi(c.name))),
    15,
  );
  return { hospitals, clinics };
}

// ---------------------------------------------------- retail

const STATIONERY = /\b(van phong pham|stationery|but muc|sach vo|nha sach|photocopy)\b/;
const COSMETIC = /\b(hoa my pham|my pham|cosmetic|cosmetics|beauty|nuoc hoa|perfume|duoc my pham|spa)\b/;
const NON_FOOD_SUPERMARKET =
  /\b(pet mart|cho meo|thu cung|dien may|mediamart|media mart|bep gas|tailor|quan ao|the gioi di dong|fpt shop|pizza hut|auto|kinh cuong luc|hoa lua|tinh dau|van khan|showroom|shop 10k|online uy tin)\b/;
const GENERIC_SUPERMARKET_PLACEHOLDER = /^(shopping mall|supermarket|sieu thi)$/;
const LOCAL_MARKET_NAME = /^(khu )?cho\b|\bcho (dem|phien|dan sinh|dau moi)\b/;
const SMALL_GROCERY = /\b(tap hoa|bach hoa|tien loi|mini ?mart|mini)\b/;
const MINI_CHAIN =
  /(?:win|vin)mart\s*\+|\b(circle[\s-]*k|gs[\s-]*25|7[\s-]*eleven|brg mart|family[\s-]*mart|ministop|fujimart[\s-]*mini|shop[\s-]*(&|and)[\s-]*go|okono|t[\s-]*mart|bach hoa xanh|vinmart plus|winmart plus|co\.?op[\s-]*food|cooplink|satrafoods|kiot)\b/i;
const HYPERMARKET = /\b(big c|go thang long|go long bien|go ha dong|go smart city|go viet nam|lotte mart|mm mega market|mega market|emart|aeon|dai sieu thi|hypermarket)\b/;
const HYPERMARKET_RAW = /\bgo!/i;
const MALL_LIKE =
  /\b(trung tam thuong mai|ttm|plaza|mall|vincom|royal city|times city|trang tien|indochina|the loop|savico|the garden|tasco mall|lotte center|parkson|crescent|mac plaza|discovery|artemis|pico|mipec|hanoi centre|west lake|golden palace|nguyen kim|complex|shophouse|center)\b/;
const SUPERMARKET_LIKE =
  /\b(sieu thi|supermarket|mart|market|co op|coop|winmart|fivimart|hapro|intimex|lan chi|tops|aeon|emart|big c|lotte|hyper|fresh|organic|nam an|marketplace|bach hoa|thuc pham)\b/;
const FRESH_FOOD = /\b(thuc pham sach|nong san|rau sach|rau cu|organic|thuc pham huu co|hoa qua|trai cay|thuc pham tuoi|farm|clean food|green)\b/;

function convenienceTier(subtype, synthesized, isChain) {
  if (subtype === "marketplace") return 1;
  if (isChain) return 1;
  return synthesized ? 2 : 2;
}

export function classifyConvenience(el, coords) {
  const tags = el.tags || {};
  const amenity = tags.amenity;
  const shop = tags.shop || "";
  const realName = extractName(tags);
  const brand = cleanText(tags.brand || tags.operator || "");
  const street = cleanText(tags["addr:street"] || "");

  if (amenity === "marketplace") {
    if (!realName) return null;
    const n = normalizeVi(realName);
    if (!/^(khu )?cho\b|\bcho (dem|phien|dan sinh|dau moi)\b|\bmarket\b/.test(n)) return null;
    if (/\b(trung tam thuong mai|ttm|plaza|mall|sieu thi|vincom)\b/.test(n)) return null;
    return makePoiItem({
      id: `convenience-${el.type}-${el.id}`,
      name: realName,
      lat: coords.lat,
      lng: coords.lng,
      layerId: "convenience",
      tier: 1,
      address: buildAddress(tags),
      subtype: "marketplace",
    });
  }

  if (!["convenience", "general", "grocery", "greengrocer", "health_food", "farm", "supermarket"].includes(shop)) {
    return null;
  }
  let name = realName || brand;
  let synthesized = false;
  if (!name && street) {
    name = `Cửa hàng tiện lợi - ${street}`;
    synthesized = true;
  }
  if (!name) return null;
  const norm = allNames(tags, name);
  if (STATIONERY.test(norm) || COSMETIC.test(norm)) return null;

  // Traditional local market mis-tagged as shop=supermarket
  if (shop === "supermarket" && LOCAL_MARKET_NAME.test(normalizeVi(name)) && !MALL_LIKE.test(norm)) {
    return makePoiItem({
      id: `convenience-${el.type}-${el.id}`,
      name,
      lat: coords.lat,
      lng: coords.lng,
      layerId: "convenience",
      tier: 1,
      address: buildAddress(tags),
      subtype: "marketplace",
    });
  }

  const rawJoined = [name, tags.brand, tags.operator].filter(Boolean).join(" ");
  const isChain = MINI_CHAIN.test(rawJoined) || /(?:win|vin)mart\s*\+/i.test(rawJoined);
  let subtype;
  if (FRESH_FOOD.test(norm) || shop === "greengrocer" || shop === "health_food" || shop === "farm") subtype = "fresh_food";
  else if (isChain || (shop === "convenience" && /\b(tien loi|24 7|24h)\b/.test(norm))) subtype = isChain ? "minimarket" : "convenience";
  else if (/\btap hoa\b/.test(norm) || shop === "grocery") subtype = "grocery";
  else if (/\bbach hoa\b/.test(norm) || shop === "general") subtype = "general_store";
  else if (shop === "supermarket") subtype = SMALL_GROCERY.test(norm) ? "minimarket" : null;
  else subtype = "convenience";
  if (!subtype) return null;
  return makePoiItem({
    id: `convenience-${el.type}-${el.id}`,
    name,
    lat: coords.lat,
    lng: coords.lng,
    layerId: "convenience",
    tier: convenienceTier(subtype, synthesized, isChain),
    address: buildAddress(tags),
    subtype,
    extra: { hours: cleanText(tags.opening_hours).slice(0, 80) },
    _synthesized: synthesized,
  });
}

export function classifySupermarket(el, coords) {
  const tags = el.tags || {};
  const shop = tags.shop || "";
  if (!["supermarket", "mall", "department_store"].includes(shop)) return null;
  const name = extractName(tags) || cleanText(tags.brand || "");
  if (!name) return null;
  const norm = allNames(tags, name);
  const nameNorm = normalizeVi(name);
  const raw = [name, tags.brand, tags.operator].filter(Boolean).join(" ");
  if (STATIONERY.test(norm) || COSMETIC.test(norm) || NON_FOOD_SUPERMARKET.test(norm)) return null;
  if (GENERIC_SUPERMARKET_PLACEHOLDER.test(nameNorm)) return null;
  // Pure street address without retail keyword (e.g. "30 cầu gỗ")
  if (/^\d+\s+[a-z\s]+$/.test(nameNorm) && !SUPERMARKET_LIKE.test(norm) && !MALL_LIKE.test(norm)) return null;
  // Traditional local market mis-tagged as shop=supermarket belongs in convenience (marketplace)
  if (LOCAL_MARKET_NAME.test(nameNorm) && !MALL_LIKE.test(norm)) return null;
  // Small grocery / convenience chains belong to the convenience layer.
  if (MINI_CHAIN.test(raw) || SMALL_GROCERY.test(norm)) return null;

  let subtype;
  if ((HYPERMARKET.test(norm) || HYPERMARKET_RAW.test(raw)) && !MALL_LIKE.test(norm)) subtype = "hypermarket";
  else if (shop === "mall" || MALL_LIKE.test(norm)) subtype = "mall";
  else if (shop === "department_store") {
    if (!SUPERMARKET_LIKE.test(norm)) return null;
    subtype = SUPERMARKET_LIKE.test(norm) && /\b(sieu thi|supermarket|mart|market)\b/.test(norm) ? "supermarket" : "department_store";
  } else {
    subtype = "supermarket";
  }
  return makePoiItem({
    id: `supermarkets-${el.type}-${el.id}`,
    name,
    lat: coords.lat,
    lng: coords.lng,
    layerId: "supermarkets",
    tier: subtype === "supermarket" ? 2 : 1,
    address: buildAddress(tags),
    subtype,
  });
}

export function buildRetailLayers(elements, isWithin) {
  const seen = new Map();
  for (const el of elements) {
    const key = `${el.type}-${el.id}`;
    if (!seen.has(key)) seen.set(key, el);
  }
  const convRaw = [];
  const superRaw = [];
  for (const el of seen.values()) {
    const coords = getElementCoords(el);
    if (!coords || !isWithin(coords.lat, coords.lng)) continue;
    if (el.tags?.amenity === "marketplace") {
      const c = classifyConvenience(el, coords);
      if (c) convRaw.push(c);
      continue;
    }
    if (["mall", "department_store"].includes(el.tags?.shop)) {
      const s = classifySupermarket(el, coords);
      if (s) superRaw.push(s);
      continue;
    }
    if (el.tags?.shop === "supermarket") {
      const s = classifySupermarket(el, coords);
      if (s) {
        superRaw.push(s);
        continue;
      }
    }
    const c = classifyConvenience(el, coords);
    if (c) convRaw.push(c);
  }
  const supermarkets = dedupePois(superRaw, 40);
  // Markets are never merged by radius with shops: dedupe them separately.
  const markets = dedupePois(convRaw.filter((c) => c.subtype === "marketplace"), 60);
  const shops = dedupePois(
    convRaw.filter((c) => c.subtype !== "marketplace"),
    25,
  );
  return { convenience: [...markets, ...shops], supermarkets };
}

// ---------------------------------------------------- parking

const PRIVATE_NAME = /\b(rieng|noi bo|can bo|nhan vien|cu dan|chu ho|tu nhan)\b/;
const PRIVATE_ACCESS = new Set(["private", "no", "residents", "permit", "delivery", "employees", "staff", "agricultural", "forestry"]);

export function buildParkingLabel(tags = {}, motorcycle = false) {
  const realName = extractName(tags);
  if (realName) return { name: realName, synthesized: false };
  const kind = String(tags.parking || "").toLowerCase();
  let base = motorcycle ? "Bãi gửi xe máy" : "Bãi gửi xe";
  if (!motorcycle) {
    if (kind === "underground") base = "Hầm gửi xe";
    else if (kind === "multi-storey" || kind === "rooftop") base = "Nhà gửi xe nhiều tầng";
    else if (kind === "surface") base = "Bãi gửi xe nổi";
    else if (kind === "street_side" || kind === "lane") base = "Điểm đỗ xe ven đường";
  }
  const street = cleanText(tags["addr:street"] || tags.operator || "");
  return { name: street ? `${base} - ${street}` : base, synthesized: true };
}

function parsePositiveInt(v) {
  const n = Number.parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function classifyParking(el, coords) {
  const tags = el.tags || {};
  const amenity = tags.amenity;
  if (amenity !== "parking" && amenity !== "motorcycle_parking") return null;
  const access = String(tags.access || "").toLowerCase();
  if (PRIVATE_ACCESS.has(access)) return null;
  const parkingKind = String(tags.parking || "").toLowerCase();
  if (parkingKind === "garage_boxes" || parkingKind === "carports") return null;
  const motorcycleLot = amenity === "motorcycle_parking";
  const { name, synthesized } = buildParkingLabel(tags, motorcycleLot);
  const norm = normalizeVi(name);
  if (PRIVATE_NAME.test(norm)) return null;
  // Customer-only lots are kept only when they belong to a named building / mall.
  if (access === "customers" && synthesized) return null;

  const basement =
    parkingKind === "underground" ||
    tags.location === "underground" ||
    /\b(ham|tang ham|basement)\b/.test(norm) ||
    Number.parseInt(String(tags.layer || "0"), 10) < 0;
  let subtype = motorcycleLot ? "motorcycle" : basement ? "underground" : parkingKind || "surface";

  const vehicles = [];
  if (motorcycleLot || tags.motorcycle === "yes" || parsePositiveInt(tags["capacity:motorcycle"]) || /\bxe may\b/.test(norm)) {
    vehicles.push("motorcycle");
  }
  if (tags.motorcar === "yes" || parsePositiveInt(tags["capacity:motorcar"]) || parsePositiveInt(tags["capacity:car"])) {
    vehicles.push("car");
  }
  if (tags.bicycle === "yes" || parsePositiveInt(tags["capacity:bicycle"])) vehicles.push("bicycle");

  const capacity =
    parsePositiveInt(tags.capacity) ||
    parsePositiveInt(tags["capacity:motorcar"]) + parsePositiveInt(tags["capacity:motorcycle"]) ||
    undefined;
  const fee = tags.fee === "yes" || tags.fee === "no" ? tags.fee : undefined;
  const charge = cleanText(tags.charge || tags["fee:amount"] || "").slice(0, 60) || undefined;
  const hours = cleanText(tags.opening_hours).slice(0, 80) || undefined;
  const isBig =
    !synthesized &&
    (subtype === "multi-storey" || subtype === "underground" || (capacity && capacity >= 50));
  return makePoiItem({
    id: `parking-${el.type}-${el.id}`,
    name,
    lat: coords.lat,
    lng: coords.lng,
    layerId: "parking",
    tier: isBig || (!synthesized && access === "customers") ? 1 : 2,
    address: buildAddress(tags),
    subtype,
    extra: {
      access: access === "customers" ? "customers" : undefined,
      vehicles,
      fee,
      charge,
      capacity,
      hours,
    },
    _synthesized: synthesized,
  });
}

export function buildParkingLayer(elements, isWithin) {
  const seen = new Map();
  for (const el of elements) {
    const key = `${el.type}-${el.id}`;
    if (!seen.has(key)) seen.set(key, el);
  }
  const raw = [];
  for (const el of seen.values()) {
    const coords = getElementCoords(el);
    if (!coords || !isWithin(coords.lat, coords.lng)) continue;
    const item = classifyParking(el, coords);
    if (item) raw.push(item);
  }
  return dedupePois(raw, 30);
}

// ------------------------------------------------ write guard

/**
 * Decide whether freshly synced layers may replace the published files.
 * Never allows empty / truncated results to overwrite working data.
 * @param {Record<string, {items: unknown[]}|unknown[]>} fresh  layerId -> items
 * @param {Record<string, number>} previousCounts layerId -> count currently published
 * @returns {{ok: boolean, problems: string[]}}
 */
export function validateSyncResult(fresh, previousCounts = {}) {
  const problems = [];
  for (const [layerId, value] of Object.entries(fresh)) {
    const items = Array.isArray(value) ? value : value?.items;
    const n = Array.isArray(items) ? items.length : 0;
    if (n === 0) {
      problems.push(`${layerId}: empty result`);
      continue;
    }
    const floor = POI_MIN_COUNT[layerId] ?? 1;
    if (n < floor) problems.push(`${layerId}: ${n} items < floor ${floor}`);
    const prev = previousCounts[layerId];
    const ratio = POI_MIN_RETAIN_RATIO[layerId] ?? 0.7;
    if (typeof prev === "number" && prev > 0 && n < Math.floor(prev * ratio)) {
      problems.push(`${layerId}: ${n} items < ${Math.round(ratio * 100)}% of previous ${prev}`);
    }
  }
  return { ok: problems.length === 0, problems };
}
