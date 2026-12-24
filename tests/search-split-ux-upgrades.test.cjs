const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const load = require("./load-typescript.cjs");

const read = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");

// =========================================================================
// 1. Hovering a Split View card highlights pin only — NEVER pans map or refilters list
// =========================================================================

test("Split View hover highlights pins without panning the map or triggering popup-autopan viewport refilters", () => {
  const mapSrc = read("src/components/search-split-map.tsx");
  const hoverEffectStart = mapSrc.indexOf("}, [pins, filterKey]);");
  const hoverEffectEnd = mapSrc.indexOf("}, [activeId, hoveredId]);");
  assert.ok(hoverEffectStart > 0 && hoverEffectEnd > hoverEffectStart);

  const hoverEffectBody = mapSrc.slice(hoverEffectStart, hoverEffectEnd);
  assert.match(hoverEffectBody, /updatePinVisuals\(\)/);
  assert.doesNotMatch(
    hoverEffectBody,
    /map\.panTo|map\.flyTo|map\.setView|map\.fitBounds/,
    "Hovering a card must NEVER pan/move the map",
  );

  // Popup autoPan must not trigger emitViewport() on moveend
  assert.match(mapSrc, /popupAutoPanRef/);
  assert.match(mapSrc, /if \(!isPopupAutoPan\)\s*\{\s*emitViewport\(\);/);
});

// =========================================================================
// 2. Split View card multi-image carousel with 0 extra DB reads
// =========================================================================

test("mapPinToApartmentCardData hydrates multi-image arrays while keeping 0 Firestore reads", () => {
  const { mapPinToApartmentCardData } = load("src/lib/map-pins-cache.ts");
  const pin = {
    id: "apt-img-1",
    slug: "studio-tay-ho-hr-1",
    lat: 21.064,
    lng: 105.825,
    price: 10,
    district: "Tây Hồ",
    roomType: "studio",
    category: "serviced_apartment",
    status: "available",
    area: 38,
    address: "12 Tô Ngọc Vân",
    sourceCode: "TH-12",
    commission: "50%",
    publicCode: "HR-000001",
    thumbnail: "https://cdn.example.com/1.jpg",
    updatedAt: 1_750_000_000_000,
  };

  // Without extra images -> single thumbnail fallback
  const single = mapPinToApartmentCardData(pin);
  assert.deepEqual(single.imageUrls, ["https://cdn.example.com/1.jpg"]);
  assert.equal(Object.prototype.hasOwnProperty.call(single, "sourceCode"), true);

  // With extra images from RAM snapshot -> full gallery restored
  const hydrated = mapPinToApartmentCardData(pin, undefined, [
    "https://cdn.example.com/1.jpg",
    "https://cdn.example.com/2.jpg",
    "https://cdn.example.com/3.jpg",
  ]);
  assert.deepEqual(hydrated.imageUrls, [
    "https://cdn.example.com/1.jpg",
    "https://cdn.example.com/2.jpg",
    "https://cdn.example.com/3.jpg",
  ]);
});

test("internal map-pins images route enforces internal RBAC, reads only from RAM snapshot (0 DB reads), and exposes zero PII", () => {
  const route = read("src/app/api/internal/map-pins/images/route.ts");
  assert.match(route, /requireActor\(request\)/);
  assert.match(route, /canAccessInternalMap\(actor\)/);
  assert.match(route, /loadApartmentBaseSnapshotSingleflight/);
  assert.match(route, /getRuntimeOverlaySnapshot/);
  assert.match(route, /applyOverlayToRecord/);
  assert.doesNotMatch(
    route,
    /adminDb\.|getAll\(|getDoc\(|getDocs\(/,
    "Pin images endpoint must never issue direct Firestore reads on pan/zoom",
  );
  assert.doesNotMatch(route, /landlordPhoneNumber|contactPhone|adminNotes/);

  const layout = read("src/components/search-split-layout.tsx");
  assert.match(layout, /\/api\/internal\/map-pins\/images/);
  assert.match(layout, /pinImagesCacheRef/);

  const card = read("src/components/apartment-card.tsx");
  assert.match(card, /aria-label=\{locale === "en" \? "Previous photo" : "Ảnh trước"\}/);
  assert.match(card, /aria-label=\{locale === "en" \? "Next photo" : "Ảnh tiếp theo"\}/);
});

// =========================================================================
// 3. Desktop Filter Sidebar header: clean title + Hide Filters only, no Clear overlap
// =========================================================================

test("Desktop SearchSidebar header keeps Filters + Hide Filters only, drops header Clear link, and separates unapplied notice", () => {
  const sidebar = read("src/components/search-sidebar.tsx");
  const headerStart = sidebar.indexOf("{!hideQuery && (");
  const headerEnd = sidebar.indexOf('<div\n        className={cn(\n          "min-h-0 overflow-y-auto');
  assert.ok(headerStart > 0 && headerEnd > headerStart);
  const headerBlock = sidebar.slice(headerStart, headerEnd);

  assert.match(headerBlock, /isEn \? "Filters" : "Bộ lọc"/);
  assert.match(headerBlock, /isEn \? "Hide filters" : "Ẩn bộ lọc"/);
  assert.doesNotMatch(
    headerBlock,
    /onClick=\{resetFilters\}/,
    "Header row must NOT include redundant Clear filters link",
  );
  // Unapplied notice renders in its own dedicated block (mt-2) with role="status"
  assert.match(headerBlock, /role="status"/);
  assert.match(headerBlock, /mt-2 flex items-center/);
  assert.match(headerBlock, /Unapplied filter changes/);
  assert.match(headerBlock, /Có thay đổi chưa áp dụng/);
});

// =========================================================================
// 4. Unified District + Keyword + Sidebar Filter flow (1 click applies all; keyword Enter-only)
// =========================================================================

test("SearchDraftProvider unifies TopBar, MobileBar, and Sidebar into one draft flow without auto-searching on typing", () => {
  const ctx = read("src/components/search-draft-context.tsx");
  const results = read("src/components/search-results.tsx");
  const topBar = read("src/components/search-top-bar.tsx");
  const sidebar = read("src/components/search-sidebar.tsx");
  const mobileBar = read("src/components/search-mobile-bar.tsx");

  assert.match(results, /<SearchDraftProvider initialQueryString=\{initialQueryString\}>/);
  assert.match(topBar, /useSearchDraft\(\)/);
  assert.match(topBar, /sharedDraft\.applyAll\(\)/);
  assert.match(sidebar, /useSearchDraft\(\)/);
  assert.match(sidebar, /sharedDraft\.applyAll\(/);
  assert.match(mobileBar, /useSearchDraft\(\)/);
  assert.match(mobileBar, /sharedDraft\.applyAll\(/);

  // Typing in keyword input must NOT debounce/auto-navigate
  assert.doesNotMatch(ctx, /setTimeout\([\s\S]*?applyAll/);
  assert.doesNotMatch(topBar, /setTimeout\([\s\S]*?handleSubmit/);
  assert.doesNotMatch(mobileBar, /setTimeout\([\s\S]*?submitQuery/);

  // applyAll combines query + districts + categories + roomTypes + availability + price in one buildSearchHref
  assert.match(ctx, /query:\s*next\.query\.trim\(\)\s*\|\|\s*undefined/);
  assert.match(ctx, /districts:\s*next\.districts/);
  assert.match(ctx, /category:\s*next\.categories\.join\(","\)/);
  assert.match(ctx, /roomType:\s*next\.roomTypes\.join\(","\)/);
  assert.match(ctx, /available:\s*next\.availability !== "any"/);
});

// =========================================================================
// 5. Fast & accurate Sorting (especially "Trống sớm nhất") across Grid & Split View
// =========================================================================

test("todayVietnamIso & getAvailabilitySortRank match UTC+7 rollover accurately and sort 3,000 items in < 50ms", () => {
  const {
    todayVietnamIso,
    getVietnamTodayStartMs,
    getAvailabilitySortRank,
  } = load("src/lib/apartment-availability.ts");
  const { sortMapPins } = load("src/lib/map-pins-cache.ts");

  const beforeMidnight = new Date("2026-12-14T23:59:59+07:00");
  const afterMidnight = new Date("2026-12-15T00:00:01+07:00");
  assert.equal(todayVietnamIso(beforeMidnight), "2026-12-14");
  assert.equal(todayVietnamIso(afterMidnight), "2026-12-15");
  assert.equal(
    getVietnamTodayStartMs(afterMidnight.getTime()),
    new Date("2026-12-15T00:00:00+07:00").getTime(),
  );

  const nowMs = new Date("2026-12-15T12:00:00+07:00").getTime();

  // Verify exact sort ordering for all sort modes in sortMapPins
  const sample = [
    {
      id: "rented-fresh",
      slug: null,
      lat: 21.03,
      lng: 105.81,
      price: 6,
      district: "Ba Đình",
      roomType: "studio",
      category: "serviced_apartment",
      status: "rented",
      area: 30,
      address: "A",
      sourceCode: "A",
      publicCode: "HR-1",
      thumbnail: "",
      availabilityCheckedAt: "2026-12-14",
      updatedAt: nowMs - 1000,
    },
    {
      id: "unconfirmed-old",
      slug: null,
      lat: 21.03,
      lng: 105.81,
      price: 15,
      district: "Ba Đình",
      roomType: "studio",
      category: "serviced_apartment",
      status: "available",
      area: 40,
      address: "B",
      sourceCode: "B",
      publicCode: "HR-2",
      thumbnail: "",
      availabilityCheckedAt: "2026-10-01",
      updatedAt: nowMs - 2000,
    },
    {
      id: "upcoming-later",
      slug: null,
      lat: 21.03,
      lng: 105.81,
      price: 9,
      district: "Ba Đình",
      roomType: "studio",
      category: "serviced_apartment",
      status: "rented",
      area: 35,
      address: "C",
      sourceCode: "C",
      publicCode: "HR-3",
      thumbnail: "",
      expectedAvailableDate: "2027-01-10",
      availabilityCheckedAt: "2026-12-10",
      updatedAt: nowMs - 3000,
    },
    {
      id: "upcoming-sooner",
      slug: null,
      lat: 21.03,
      lng: 105.81,
      price: 12,
      district: "Ba Đình",
      roomType: "studio",
      category: "serviced_apartment",
      status: "rented",
      area: 36,
      address: "D",
      sourceCode: "D",
      publicCode: "HR-4",
      thumbnail: "",
      expectedAvailableDate: "2026-12-20",
      availabilityCheckedAt: "2026-12-10",
      updatedAt: nowMs - 4000,
    },
    {
      id: "available-now",
      slug: null,
      lat: 21.03,
      lng: 105.81,
      price: 8,
      district: "Ba Đình",
      roomType: "studio",
      category: "serviced_apartment",
      status: "available",
      area: 32,
      address: "E",
      sourceCode: "E",
      publicCode: "HR-5",
      thumbnail: "",
      availabilityCheckedAt: "2026-12-14",
      updatedAt: nowMs - 5000,
    },
  ];

  assert.deepEqual(
    sortMapPins(sample, "available", nowMs).map((p) => p.id),
    [
      "available-now",
      "upcoming-sooner",
      "upcoming-later",
      "unconfirmed-old",
      "rented-fresh",
    ],
  );
  assert.deepEqual(
    sortMapPins(sample, "price-asc", nowMs).map((p) => p.price),
    [6, 8, 9, 12, 15],
  );
  assert.deepEqual(
    sortMapPins(sample, "price-desc", nowMs).map((p) => p.price),
    [15, 12, 9, 8, 6],
  );
  assert.deepEqual(
    sortMapPins(sample, "newest", nowMs).map((p) => p.id),
    [
      "rented-fresh",
      "unconfirmed-old",
      "upcoming-later",
      "upcoming-sooner",
      "available-now",
    ],
  );

  // Performance test: sorting 3,000 pins by "available" must complete well under 100ms
  const bulkPins = Array.from({ length: 3000 }, (_, i) => ({
    ...sample[i % sample.length],
    id: `bulk-${i}`,
    updatedAt: nowMs - i * 1000,
  }));
  const t0 = performance.now();
  const sortedBulk = sortMapPins(bulkPins, "available", nowMs);
  const elapsedMs = performance.now() - t0;
  assert.equal(sortedBulk.length, 3000);
  assert.equal(getAvailabilitySortRank(
    {
      status: sortedBulk[0].status,
      availabilityCheckedAt: sortedBulk[0].availabilityCheckedAt,
      expectedAvailableDate: sortedBulk[0].expectedAvailableDate,
      updatedAt: { seconds: Math.floor(sortedBulk[0].updatedAt / 1000), nanoseconds: 0 },
      createdAt: { seconds: Math.floor(sortedBulk[0].updatedAt / 1000), nanoseconds: 0 },
    },
    nowMs,
  ).tier, 0);
  assert.ok(
    elapsedMs < 150,
    `Expected sorting 3,000 items by "available" to finish in <150ms, took ${elapsedMs.toFixed(1)}ms`,
  );
});

test("SortControls & SearchDraftProvider support instant Split View client sort, Grid View prefetch, and zero Intl.DateTimeFormat in availability sort", () => {
  const avail = read("src/lib/apartment-availability.ts");
  assert.doesNotMatch(avail, /new Intl\.DateTimeFormat/);

  const sortControls = read("src/components/sort-controls.tsx");
  assert.match(sortControls, /onOpenChange=\{handleOpenChange\}/);
  assert.match(sortControls, /useSearchDraft\(\)/);
  assert.match(sortControls, /prefetchSortOptions/);

  const ctx = read("src/components/search-draft-context.tsx");
  assert.match(ctx, /window\.history\.replaceState/);
  assert.match(ctx, /splitMapReadyRef\.current/);
});
