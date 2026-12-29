const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const load = require("./load-typescript.cjs");

test("HeaderDropdown trigger does not render native title attribute over menu items", () => {
  const headerSource = fs.readFileSync(
    path.join(__dirname, "..", "src", "components", "header.tsx"),
    "utf8",
  );
  const dropdownStart = headerSource.indexOf("export function HeaderDropdown");
  const dropdownEnd = headerSource.indexOf("function LocaleCurrencySwitches");
  assert.ok(dropdownStart > 0 && dropdownEnd > dropdownStart);
  const dropdownBlock = headerSource.slice(dropdownStart, dropdownEnd);
  assert.equal(
    /\btitle\s*=/.test(dropdownBlock),
    false,
    "HeaderDropdown must not set native HTML title attribute that overlaps dropdown items",
  );
});

test("FAQ_ITEMS_EN has complete English parity with FAQ_ITEMS", () => {
  const { FAQ_ITEMS, FAQ_ITEMS_EN, HOME_FAQ_ITEMS, HOME_FAQ_ITEMS_EN } = load(
    "src/lib/faq.ts",
  );
  assert.equal(FAQ_ITEMS_EN.length, FAQ_ITEMS.length);
  assert.equal(HOME_FAQ_ITEMS_EN.length, HOME_FAQ_ITEMS.length);
  for (const item of FAQ_ITEMS_EN) {
    assert.ok(item.question.trim().length > 10);
    assert.ok(item.answer.trim().length > 30);
  }
});

test("classifyFavoriteSnapshotResult only marks confirmed_unavailable when online and from server", () => {
  const { classifyFavoriteSnapshotResult } = load("src/lib/favorites.ts");

  assert.equal(
    classifyFavoriteSnapshotResult({
      exists: true,
      fromCache: false,
      isOnline: true,
      data: { submissionStatus: "published" },
    }),
    "available",
  );

  // Cached published apartment while offline in PWA must still render as available
  assert.equal(
    classifyFavoriteSnapshotResult({
      exists: true,
      fromCache: true,
      isOnline: false,
      data: { submissionStatus: "published" },
    }),
    "available",
  );

  // Cache miss or offline miss must NEVER trigger auto-removal
  assert.equal(
    classifyFavoriteSnapshotResult({
      exists: false,
      fromCache: true,
      isOnline: true,
      data: null,
    }),
    "transient_error",
  );
  assert.equal(
    classifyFavoriteSnapshotResult({
      exists: false,
      fromCache: false,
      isOnline: false,
      data: null,
    }),
    "transient_error",
  );

  // Confirmed server-side deletion while online -> safe to auto-remove
  assert.equal(
    classifyFavoriteSnapshotResult({
      exists: false,
      fromCache: false,
      isOnline: true,
      data: null,
    }),
    "confirmed_unavailable",
  );

  // Confirmed server-side unpublished/hidden listing while online -> safe to auto-remove
  for (const data of [
    { submissionStatus: "pending" },
    { submissionStatus: "rejected" },
    { submissionStatus: "published", hidden: true },
    { submissionStatus: "published", isDeleted: true },
  ]) {
    assert.equal(
      classifyFavoriteSnapshotResult({
        exists: true,
        fromCache: false,
        isOnline: true,
        data,
      }),
      "confirmed_unavailable",
    );
    // Same data from cache or offline must NOT trigger removal
    assert.equal(
      classifyFavoriteSnapshotResult({
        exists: true,
        fromCache: true,
        isOnline: true,
        data,
      }),
      "transient_error",
    );
  }
});

test("classifyFavoriteFetchError protects favorites against offline and transient network errors", () => {
  const { classifyFavoriteFetchError } = load("src/lib/favorites.ts");

  // Online permission-denied on apartments/{id} means doc deleted or unpublished per firestore.rules
  assert.equal(
    classifyFavoriteFetchError({ code: "permission-denied" }, true),
    "confirmed_unavailable",
  );

  // Offline permission-denied must NEVER remove
  assert.equal(
    classifyFavoriteFetchError({ code: "permission-denied" }, false),
    "transient_error",
  );

  // Transient / network / quota / auth errors must NEVER remove
  for (const err of [
    { code: "unavailable" },
    { code: "deadline-exceeded" },
    { code: "aborted" },
    { code: "cancelled" },
    { code: "internal" },
    { code: "resource-exhausted" },
    { code: "unauthenticated" },
    { code: "failed-precondition" },
    new TypeError("Failed to fetch"),
    null,
  ]) {
    assert.equal(classifyFavoriteFetchError(err, true), "transient_error");
  }
});

test("stripPublicApartmentPii strips sensitive PII and exact geo while keeping publicGeo", () => {
  const { stripPublicApartmentPii, FAVORITE_PUBLIC_OMIT_FIELDS } = load(
    "src/lib/favorites.ts",
  );

  const raw = {
    title: "Studio 35m2 Tay Ho",
    district: "Tây Hồ",
    price: 8.5,
    submissionStatus: "published",
    publicGeo: { lat: 21.06, lng: 105.82, publicOffsetApplied: true },
    geo: { lat: 21.061234, lng: 105.823456, precision: "exact" },
    address: "Số 12 Ngõ 50 Đặng Thai Mai",
    landlordPhoneNumber: "0912345678",
    contactPhone: "0987654321",
    sourceCode: "INTERNAL-01",
    commission: "50%",
    adminNotes: "Internal note",
    actualLandlordPhone: "0900000000",
    ownerPhone: "0911111111",
    rawTitle: "Raw private title",
  };

  const clean = stripPublicApartmentPii(raw);
  for (const field of FAVORITE_PUBLIC_OMIT_FIELDS) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(clean, field),
      false,
      `Field ${field} must be stripped from public favorites payload`,
    );
  }
  assert.equal(clean.title, raw.title);
  assert.deepEqual(clean.publicGeo, raw.publicGeo);
});

test("removeIdsFromFavoriteList removes stale IDs while keeping valid order", () => {
  const { removeIdsFromFavoriteList } = load("src/lib/favorites.ts");
  const { nextIds, changed } = removeIdsFromFavoriteList(
    ["a", "b", "c", "d"],
    ["b", "d", "missing"],
  );
  assert.equal(changed, true);
  assert.deepEqual(nextIds, ["a", "c"]);

  const unchanged = removeIdsFromFavoriteList(["a", "c"], ["x"]);
  assert.equal(unchanged.changed, false);
  assert.deepEqual(unchanged.nextIds, ["a", "c"]);
});

test("FavoritesPage removes legacy faded unavailable notice", () => {
  const favoritesSource = fs.readFileSync(
    path.join(__dirname, "..", "src", "app", "(vi)", "(public)", "favorites", "page.tsx"),
    "utf8",
  );
  assert.equal(favoritesSource.includes("không còn xem được"), false);
});
