import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const loadTs = require("./load-typescript.cjs");

const readFile = (relPath) =>
  fs.readFileSync(path.resolve(relPath), "utf8");

function makeMockElement(matchedSelectors = []) {
  return {
    closest(selector) {
      const parts = selector.split(",").map((s) => s.trim());
      return parts.some((part) => matchedSelectors.includes(part)) ? {} : null;
    },
  };
}

function makeMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

test("PWA zoom guard: standalone viewport builder & Lightbox/Map touch exceptions", () => {
  const zoomMod = loadTs("src/components/pwa-zoom-guard.tsx");
  const {
    buildStandaloneViewportContent,
    isZoomAllowedTarget,
    shouldBlockMultiTouchZoom,
  } = zoomMod;

  const locked = buildStandaloneViewportContent(
    "width=device-width, initial-scale=1, viewport-fit=cover",
  );
  assert.match(locked, /width=device-width/);
  assert.match(locked, /initial-scale=1/);
  assert.match(locked, /maximum-scale=1/);
  assert.match(locked, /user-scalable=no/);
  assert.match(locked, /viewport-fit=cover/);

  // Explicit zoomable surfaces must NEVER be blocked
  const lightboxEl = makeMockElement([".lightbox-dialog"]);
  const leafletEl = makeMockElement([".leaflet-container"]);
  const maplibreEl = makeMockElement([".maplibregl-map"]);
  const explicitAllowEl = makeMockElement(['[data-pwa-allow-zoom="true"]']);
  const textNodeInsideMap = { parentElement: leafletEl };
  const regularPageEl = makeMockElement([]);

  assert.equal(isZoomAllowedTarget(lightboxEl), true);
  assert.equal(isZoomAllowedTarget(leafletEl), true);
  assert.equal(isZoomAllowedTarget(maplibreEl), true);
  assert.equal(isZoomAllowedTarget(explicitAllowEl), true);
  assert.equal(isZoomAllowedTarget(textNodeInsideMap), true);
  assert.equal(isZoomAllowedTarget(regularPageEl), false);

  assert.equal(shouldBlockMultiTouchZoom(2, lightboxEl), false);
  assert.equal(shouldBlockMultiTouchZoom(2, leafletEl), false);
  assert.equal(shouldBlockMultiTouchZoom(2, maplibreEl), false);
  assert.equal(shouldBlockMultiTouchZoom(2, explicitAllowEl), false);
  assert.equal(shouldBlockMultiTouchZoom(2, textNodeInsideMap), false);

  // Regular PWA UI blocks 2-finger pinch, but allows 1-finger scroll/tap/swipe
  assert.equal(shouldBlockMultiTouchZoom(2, regularPageEl), true);
  assert.equal(shouldBlockMultiTouchZoom(1, regularPageEl), false);

  // Static SSR viewport & PwaHead remain SEO/Accessibility compliant (no maximum-scale/user-scalable=no)
  const rootShellSrc = readFile("src/components/root-shell.tsx");
  const viLayoutSrc = readFile("src/app/(vi)/layout.tsx");
  const enLayoutSrc = readFile("src/app/(en)/layout.tsx");
  assert.ok(rootShellSrc.includes("<PwaZoomGuard />"));
  assert.equal(/maximumScale\s*:|userScalable\s*:/.test(rootShellSrc), false);
  assert.equal(/maximumScale\s*:|userScalable\s*:/.test(viLayoutSrc), false);
  assert.equal(/maximumScale\s*:|userScalable\s*:/.test(enLayoutSrc), false);

  const globalsCss = readFile("src/app/globals.css");
  assert.ok(globalsCss.includes('html[data-pwa-standalone="true"]'));
  assert.ok(globalsCss.includes("font-size: max(16px, 1rem) !important;"));

  // Lightbox and both Maps declare data-pwa-allow-zoom="true"
  const lightboxSrc = readFile("src/components/image-lightbox.tsx");
  const pdpMapSrc = readFile("src/components/pdp-location-map-canvas.tsx");
  const splitMapSrc = readFile("src/components/search-split-map.tsx");
  assert.ok(lightboxSrc.includes('data-pwa-allow-zoom="true"'));
  assert.ok(lightboxSrc.includes("requestPwaViewportReset()"));
  assert.ok(pdpMapSrc.includes('data-pwa-allow-zoom="true"'));
  assert.ok(splitMapSrc.includes('data-pwa-allow-zoom="true"'));
});

test("LocaleCurrency store: SSR-safe snapshot, referential stability, rapid toggles, and storage fallback", () => {
  const { createLocaleCurrencyStore } = loadTs(
    "src/context/locale-currency-context.tsx",
  );
  const { LOCALE_STORAGE_KEY, CURRENCY_STORAGE_KEY } = loadTs("src/lib/i18n.ts");

  const local = makeMemoryStorage({
    [LOCALE_STORAGE_KEY]: "en",
    [CURRENCY_STORAGE_KEY]: "USD",
  });
  const session = makeMemoryStorage();

  const store = createLocaleCurrencyStore({
    getLocalStorage: () => local,
    getSessionStorage: () => session,
  });

  // Server snapshot always defaults to vi/VND (0 hydration mismatch, 0 CDN variance)
  assert.deepEqual(store.getServerSnapshot(), {
    locale: "vi",
    currency: "VND",
    hydrated: false,
  });

  // Client snapshot reads persisted preference synchronously and preserves object reference
  const snap1 = store.getSnapshot();
  const snap2 = store.getSnapshot();
  assert.strictEqual(snap1, snap2, "getSnapshot must be referentially stable");
  assert.deepEqual(snap1, { locale: "en", currency: "USD", hydrated: true });

  let notifyCount = 0;
  const unsub = store.subscribe(() => {
    notifyCount += 1;
  });

  // Setting same value must NOT emit redundant re-renders
  store.setLocale("en");
  store.setCurrency("USD");
  assert.equal(notifyCount, 0);

  // Rapid consecutive toggles must never suffer stale closure
  store.toggleLocale(); // en -> vi
  store.toggleLocale(); // vi -> en
  store.toggleLocale(); // en -> vi
  assert.equal(store.getSnapshot().locale, "vi");
  assert.equal(local.getItem(LOCALE_STORAGE_KEY), "vi");
  assert.equal(session.getItem(LOCALE_STORAGE_KEY), "vi");
  assert.equal(notifyCount, 3);

  store.toggleCurrency(); // USD -> VND
  store.toggleCurrency(); // VND -> USD
  assert.equal(store.getSnapshot().currency, "USD");
  assert.equal(notifyCount, 5);

  // Cross-tab storage sync updates snapshot cleanly
  local.setItem(LOCALE_STORAGE_KEY, "en");
  local.setItem(CURRENCY_STORAGE_KEY, "VND");
  store.syncFromStorage();
  assert.deepEqual(store.getSnapshot(), {
    locale: "en",
    currency: "VND",
    hydrated: true,
  });
  assert.equal(notifyCount, 6);
  unsub();

  // Fallback to sessionStorage when localStorage throws
  const failingLocal = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
  };
  const fallbackSession = makeMemoryStorage({
    [LOCALE_STORAGE_KEY]: "en",
    [CURRENCY_STORAGE_KEY]: "USD",
  });
  const fallbackStore = createLocaleCurrencyStore({
    getLocalStorage: () => failingLocal,
    getSessionStorage: () => fallbackSession,
  });
  assert.deepEqual(fallbackStore.getSnapshot(), {
    locale: "en",
    currency: "USD",
    hydrated: true,
  });
  fallbackStore.setLocale("vi");
  assert.equal(fallbackSession.getItem(LOCALE_STORAGE_KEY), "vi");
});

test("Mobile Header & Menu Drawer: minimalist header, independent Portal z-index layering, and clean SSR", () => {
  const headerSrc = readFile("src/components/header.tsx");
  const mobileNavSrc = readFile("src/components/mobile-nav.tsx");
  const bookingWidgetSrc = readFile("src/components/booking-widget.tsx");
  const dialogSrc = readFile("src/components/ui/dialog.tsx");
  const bulkDialogSrc = readFile("src/components/bulk-image-download-dialog.tsx");
  const toastSrc = readFile("src/components/ui/toast.tsx");

  // Mobile right actions block has NO favorites link and NO yellow phone call link
  const mobileActionsStart = headerSrc.indexOf(
    "Mobile right actions:",
  );
  const mobileActionsEnd = headerSrc.indexOf("</header>", mobileActionsStart);
  assert.ok(mobileActionsStart > 0 && mobileActionsEnd > mobileActionsStart);
  const mobileActionsBlock = headerSrc.slice(mobileActionsStart, mobileActionsEnd);
  assert.equal(mobileActionsBlock.includes('href="/favorites"'), false);
  assert.equal(mobileActionsBlock.includes("HOTLINE_TEL_HREF"), false);
  assert.ok(mobileActionsBlock.includes("handleToggleMobileLocale"));
  assert.ok(mobileActionsBlock.includes("handleToggleMobileMenu"));
  assert.ok(mobileActionsBlock.includes("gap-2.5"));

  // Mutual exclusion + dynamic rect positioning + scroll lock cleanup
  assert.ok(headerSrc.includes("getBoundingClientRect()"));
  assert.ok(headerSrc.includes("setIsMobileLocaleOpen(false)"));
  assert.ok(headerSrc.includes("setIsMobileMenuOpen(false)"));
  assert.ok(headerSrc.includes("document.body.style.overflow = prevBodyOverflow"));
  assert.ok(headerSrc.includes("createPortal("));

  // Drawer does NOT depend on --site-header-height (prevents seasonal banner overlap)
  const drawerStart = headerSrc.indexOf('id="mobile-navigation-drawer"');
  assert.ok(drawerStart > 0);
  const drawerBlock = headerSrc.slice(drawerStart);
  assert.equal(drawerBlock.includes("top-[var(--site-header-height)]"), false);
  assert.ok(drawerBlock.includes("pt-[max(0.875rem,var(--safe-top))]"));
  assert.ok(drawerBlock.includes("pb-[max(2rem,calc(var(--safe-bottom)+1.5rem))]"));
  assert.ok(drawerBlock.includes("LocaleCurrencyControlGrid"));
  assert.ok(drawerBlock.includes("canViewInternalMap"));
  assert.ok(drawerBlock.includes("canAccessAdminPanel"));
  assert.ok(drawerBlock.includes("canSeeCollaboratorGuide"));

  // Exact z-index hierarchy across codebase:
  // Header/BookingWidget (60) < MobileNav (65) < Mobile Drawer (70) < Mobile Locale Popover (72) < Lightbox/Dialog (75) < BulkDialog (85) < Toast (100)
  assert.ok(bookingWidgetSrc.includes("z-[60]"));
  assert.ok(mobileNavSrc.includes("z-[65]"));
  assert.ok(drawerBlock.includes("z-[70]"));
  assert.ok(headerSrc.includes("z-[72]"));
  assert.ok(dialogSrc.includes("z-[75]"));
  assert.ok(bulkDialogSrc.includes("z-[85]"));
  assert.ok(toastSrc.includes("z-[100]"));

  // SSR render of Header succeeds cleanly without window/document
  const linkStub = ({ children, href, ...props }) =>
    React.createElement("a", { href, ...props }, children);
  const Header = loadTs("src/components/header.tsx", {
    "next/link": { __esModule: true, default: linkStub },
    "next/navigation": {
      usePathname: () => "/",
      useSearchParams: () => new URLSearchParams(),
    },
    "@/context/auth-context": {
      useAuth: () => ({ user: null, userData: null, favoriteIds: [] }),
    },
    "@/context/compare-context": {
      useCompare: () => ({ items: [], viewingCartItems: [], proposalItems: [] }),
    },
    "./user-nav": { __esModule: true, default: () => null },
    "./notification-bell": { __esModule: true, default: () => null },
    "./district-nav": { __esModule: true, default: () => null },
  }).default;

  const html = renderToStaticMarkup(React.createElement(Header));
  assert.ok(html.includes("Hanoi Residences"));
  assert.ok(html.includes("VI · VND"));
});

test("Bulk image download dialog: streamlined iOS save wording & Android primary direct save", () => {
  const dialogSrc = readFile("src/components/bulk-image-download-dialog.tsx");

  // Removed technical "Nhịp 1 / Nhịp 2" phrasing and iOS "chia sẻ" labels
  assert.equal(dialogSrc.includes("Nhịp 1"), false);
  assert.equal(dialogSrc.includes("Nhịp 2"), false);
  assert.equal(dialogSrc.includes("để lưu / chia sẻ"), false);
  assert.equal(dialogSrc.includes("Lưu vào Ảnh / Chia sẻ ngay"), false);
  assert.equal(dialogSrc.includes("Lưu / Chia sẻ đợt"), false);
  assert.equal(dialogSrc.includes("Lưu tệp ZIP qua bảng chia sẻ"), false);

  // iOS clean bilingual save labels + Download icon
  assert.ok(dialogSrc.includes("Chuẩn bị ${selectedCount} ảnh để lưu"));
  assert.ok(dialogSrc.includes("Lưu ${batch.files.length} ảnh về máy"));
  assert.ok(
    dialogSrc.includes(
      "Lưu đợt ${batch.batchIndex + 1} (${batch.startOrder}–${batch.endOrder})",
    ),
  );
  assert.ok(
    dialogSrc.includes(
      "Save batch ${batch.batchIndex + 1} (${batch.startOrder}–${batch.endOrder})",
    ),
  );

  // Android puts direct_files save FIRST as primary button and keeps share secondary
  const androidBlockStart = dialogSrc.indexOf("/* Android (Chrome,");
  const androidBlockEnd = dialogSrc.indexOf(
    'env.platform === "webview"',
    androidBlockStart,
  );
  assert.ok(androidBlockStart > 0 && androidBlockEnd > androidBlockStart);
  const androidBlock = dialogSrc.slice(androidBlockStart, androidBlockEnd);
  const directIdx = androidBlock.indexOf('startPreparation("direct_files")');
  const shareIdx = androidBlock.indexOf('startPreparation("share")');
  assert.ok(directIdx > 0 && shareIdx > directIdx, "Android direct save must precede secondary share button");
  assert.ok(androidBlock.includes("Lưu ${selectedCount} ảnh về máy"));
  assert.ok(androidBlock.includes("Gửi sang Zalo / ứng dụng khác"));

  // Preserved invariants: direct Cloud Storage fetch (0 proxy calls) and PWA safe footer
  assert.equal(dialogSrc.includes("/api/download-image"), false);
  assert.ok(dialogSrc.includes("pwa-safe-footer"));
});

test("ImageLightbox & ApartmentImageGallery: instant open windowing, index sync on close, smooth GPU zoom & PWA guard harmony", () => {
  const noopComponent = () => null;
  const lightboxMod = loadTs("src/components/image-lightbox.tsx", {
    "next/dynamic": { __esModule: true, default: () => noopComponent },
    "@/components/ui/dialog": {
      Dialog: noopComponent,
      DialogContent: noopComponent,
      DialogTitle: noopComponent,
    },
    "@/components/ui/carousel": {
      Carousel: noopComponent,
      CarouselContent: noopComponent,
      CarouselItem: noopComponent,
      CarouselNext: noopComponent,
      CarouselPrevious: noopComponent,
    },
    "./ui/button": { Button: noopComponent },
    "@/context/auth-context": { useAuth: () => ({ userData: null }) },
    "@/components/pwa-zoom-guard": { requestPwaViewportReset: () => {} },
  });

  const galleryMod = loadTs("src/components/apartment-image-gallery.tsx", {
    "next/image": { __esModule: true, default: noopComponent },
    "next/dynamic": { __esModule: true, default: () => noopComponent },
    "@/context/locale-currency-context": {
      useLocaleCurrency: () => ({ locale: "vi", currency: "VND" }),
    },
  });

  const {
    clampSlideIndex,
    shouldAlignOpenSession,
    resolveFinalMobileSlideIndex,
    shouldRenderLightboxSlideImage,
    clampZoomTranslate,
    computeFocalZoomTranslate,
  } = lightboxMod;
  const { clampGalleryIndex, computeDesktopPreviewIndices } = galleryMod;

  // 0) Open-session alignment guard: align ONCE on closed -> open, NEVER re-trigger mid-swipe
  assert.equal(shouldAlignOpenSession(false, false), false);
  assert.equal(shouldAlignOpenSession(true, false), true);
  assert.equal(shouldAlignOpenSession(true, true), false);

  // Live mobile scroll index resolution across consecutive swipes (0 -> 1 -> 2 -> 7 -> 15)
  assert.equal(resolveFinalMobileSlideIndex(0, 390, 0, 16), 0);
  assert.equal(resolveFinalMobileSlideIndex(390, 390, 0, 16), 1);
  assert.equal(resolveFinalMobileSlideIndex(780, 390, 1, 16), 2);
  assert.equal(resolveFinalMobileSlideIndex(2730, 390, 2, 16), 7);
  assert.equal(resolveFinalMobileSlideIndex(5850, 390, 7, 16), 15);
  assert.equal(resolveFinalMobileSlideIndex(99999, 390, 7, 16), 15);
  assert.equal(resolveFinalMobileSlideIndex(0, 0, 5, 16), 5);

  // 1) Windowed slide rendering: 20-photo listing opened at index 0 renders ONLY ±1 neighbor (saves bandwidth & open time)
  const visited0 = new Set([0]);
  const mobileRenderedAt0 = Array.from({ length: 20 }, (_, i) => i).filter((i) =>
    shouldRenderLightboxSlideImage(i, 0, visited0, 20, false),
  );
  assert.deepEqual(mobileRenderedAt0, [0, 1]);

  const desktopLoopRenderedAt0 = Array.from({ length: 20 }, (_, i) => i).filter(
    (i) => shouldRenderLightboxSlideImage(i, 0, visited0, 20, true),
  );
  assert.deepEqual(desktopLoopRenderedAt0, [0, 1, 19]);

  // After swiping to slide 7, only neighbors (6, 7, 8) + previously visited (0) render
  const visited0And7 = new Set([0, 7]);
  const mobileRenderedAt7 = Array.from({ length: 20 }, (_, i) => i).filter((i) =>
    shouldRenderLightboxSlideImage(i, 7, visited0And7, 20, false),
  );
  assert.deepEqual(mobileRenderedAt7, [0, 6, 7, 8]);

  // 2) Index clamping & Desktop preview sync when exiting Lightbox
  assert.equal(clampSlideIndex(-3, 16), 0);
  assert.equal(clampSlideIndex(99, 16), 15);
  assert.equal(clampGalleryIndex(9, 16), 9);

  // Within first 5 photos -> preserve stable [0..4] desktop collage order
  assert.deepEqual(computeDesktopPreviewIndices(16, 2), [0, 1, 2, 3, 4]);
  // Beyond first 5 photos (e.g. photo #10, index 9) -> promote synced photo to main 2x2 hero slot with 0 duplicates
  assert.deepEqual(computeDesktopPreviewIndices(16, 9), [9, 0, 1, 2, 3]);

  // 3) Smooth GPU zoom math: focal-point anchor & edge clamping
  const bounds = {
    centerX: 200,
    centerY: 400,
    stageWidth: 400,
    stageHeight: 800,
    imageWidth: 400,
    imageHeight: 300,
  };
  assert.deepEqual(clampZoomTranslate(1, { x: 80, y: 80 }, bounds), { x: 0, y: 0 });
  const clampedAt2x = clampZoomTranslate(2, { x: 500, y: 500 }, bounds);
  assert.deepEqual(clampedAt2x, { x: 200, y: 0 }); // imageWidth*2=800 -> maxX=200; imageHeight*2=600 < stageHeight=800 -> maxY=0

  const focal = computeFocalZoomTranslate(
    2.5,
    1,
    { x: 0, y: 0 },
    { x: 300, y: 400 },
    { x: 300, y: 400 },
    bounds,
  );
  // Tapping 100px right of center at 1x -> zooming to 2.5x shifts image left by 150px so tapped pixel stays under finger
  assert.equal(Math.round(focal.x), -150);
  assert.equal(Math.round(focal.y), 0);

  // 4) Source invariants: JS chunk preload, non-looping open alignment, close sync, memoized slides, no Footer unmount jank
  const lightboxSrc = readFile("src/components/image-lightbox.tsx");
  const gallerySrc = readFile("src/components/apartment-image-gallery.tsx");
  const pdpClientSrc = readFile("src/components/apartment-details-page-client.tsx");
  const shortTermClientSrc = readFile("src/components/short-term-detail-client.tsx");

  assert.ok(gallerySrc.includes("preloadImageLightboxChunk"));
  assert.ok(gallerySrc.includes("onIndexChange={syncGalleryToIndex}"));
  assert.ok(gallerySrc.includes("alignMobileScrollerToIndex"));
  assert.ok(lightboxSrc.includes("onCloseAutoFocus={(event) => event.preventDefault()}"));
  assert.ok(lightboxSrc.includes("detectIsMobileViewport"));
  assert.ok(lightboxSrc.includes("didAlignOpenSessionRef"));
  assert.ok(lightboxSrc.includes("shouldAlignOpenSession(isOpen, didAlignOpenSessionRef.current)"));
  assert.ok(lightboxSrc.includes("const LightboxZoomImage = memo(function LightboxZoomImage"));
  assert.ok(lightboxSrc.includes("resolveCurrentSlideForClose"));
  assert.ok(lightboxSrc.includes("requestAnimationFrame"));
  assert.ok(lightboxSrc.includes('stage.addEventListener("touchstart", onTouchStart, { passive: false })'));
  assert.ok(lightboxSrc.includes('stage.addEventListener("touchmove", onTouchMove, { passive: false })'));
  assert.equal(lightboxSrc.includes("backdrop-blur-md"), false);
  assert.equal(lightboxSrc.includes("setScale("), false, "Active zoom/pan must not call React setState per frame");
  assert.equal(lightboxSrc.includes("setTranslate("), false, "Active zoom/pan must not call React setState per frame");
  assert.equal(lightboxSrc.includes('decoding={priority ? "sync" : "async"}'), false, "Slide img attributes must stay stable mid-swipe");
  assert.equal(
    /useLayoutEffect\([\s\S]*?\},\s*\[[^\]]*\bselectedIndex\b/.test(lightboxSrc),
    false,
    "Mobile Lightbox initial alignment must NOT depend on selectedIndex (prevents mid-swipe scrollLeft jump loop)",
  );
  assert.ok(lightboxSrc.includes('data-pwa-allow-zoom="true"'));
  assert.ok(lightboxSrc.includes('WebkitTouchCallout: "default"'));
  assert.ok(lightboxSrc.includes("requestPwaViewportReset()"));

  // Both long-term & short-term PDP use ApartmentImageGallery and keep Footer mounted cleanly
  assert.ok(pdpClientSrc.includes("<ApartmentImageGallery"));
  assert.ok(shortTermClientSrc.includes("<ApartmentImageGallery"));
  assert.equal(pdpClientSrc.includes("{!isGalleryLightboxOpen && <Footer />}"), false);
});

