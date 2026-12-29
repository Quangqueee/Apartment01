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

test("P0-1 / P0-5 / P2-1 / P2-2: Root CSS, layout shell, fixed-bar GPU pinning, and PWA brand theme", () => {
  const globalsCss = readFile("src/app/globals.css");
  const rootShellSrc = readFile("src/components/root-shell.tsx");
  const viLayoutSrc = readFile("src/app/(vi)/layout.tsx");
  const enLayoutSrc = readFile("src/app/(en)/layout.tsx");
  const mobileNavSrc = readFile("src/components/mobile-nav.tsx");
  const bookingWidgetSrc = readFile("src/components/booking-widget.tsx");
  const pwaSrc = readFile("src/lib/pwa.ts");
  const manifest = JSON.parse(readFile("public/manifest.json"));

  // CSS vars for unified seasonal banner + mobile nav height
  assert.ok(globalsCss.includes("--seasonal-banner-height: 0px;"));
  assert.ok(globalsCss.includes("--mobile-nav-height: 56px;"));
  assert.ok(
    globalsCss.includes(
      "--site-header-height: calc(4rem + var(--safe-top) + var(--seasonal-banner-height));",
    ),
  );

  // Root html/body must NOT carry overflow-x: clip, min-height: 100dvh, or overscroll-behavior: none
  // (primary WebKit iOS Standalone PWA trigger for fixed-bottom bar detachment)
  const htmlBlockMatch = globalsCss.match(/^html\s*\{[\s\S]*?\}/m);
  assert.ok(htmlBlockMatch, "html rule must exist in globals.css");
  assert.equal(htmlBlockMatch[0].includes("overflow-x: clip"), false);

  const standaloneBlockMatch = globalsCss.match(
    /@media\s*\(display-mode:\s*standalone\)\s*\{[\s\S]*?\n\}/,
  );
  assert.ok(standaloneBlockMatch, "standalone media block must exist");
  assert.equal(standaloneBlockMatch[0].includes("min-height: 100dvh"), false);
  assert.equal(standaloneBlockMatch[0].includes("overscroll-behavior: none"), false);
  assert.equal(standaloneBlockMatch[0].includes("overscroll-behavior-y: none"), false);

  const dataStandaloneMatch = globalsCss.match(
    /html\[data-pwa-standalone="true"\],\s*html\[data-pwa-standalone="true"\]\s*body\s*\{[\s\S]*?\}/,
  );
  assert.ok(dataStandaloneMatch, "html[data-pwa-standalone] block must exist");
  assert.equal(dataStandaloneMatch[0].includes("min-height: 100dvh"), false);
  assert.equal(dataStandaloneMatch[0].includes("overscroll-behavior: none"), false);

  // Body in root-shell.tsx must NOT set min-h-dvh or overflow-x-clip (kept on inner shell only)
  const bodyTagMatch = rootShellSrc.match(/<body[\s\S]*?>/);
  assert.ok(bodyTagMatch, "<body> tag must exist in root-shell.tsx");
  assert.equal(bodyTagMatch[0].includes("overflow-x-clip"), false);
  assert.equal(bodyTagMatch[0].includes("min-h-dvh"), false);
  assert.ok(rootShellSrc.includes("pb-[calc(var(--mobile-nav-height)+var(--safe-bottom))]"));
  assert.ok(viLayoutSrc.includes('<RootShell lang="vi" routeLocale="vi">'));
  assert.ok(enLayoutSrc.includes('<RootShell lang="en" routeLocale="en">'));

  // GPU-safe fixed bar class & no transition: bottom jump on listing-sticky-cta
  assert.ok(globalsCss.includes(".pwa-fixed-bar"));
  assert.ok(globalsCss.includes("translate3d(0, 0, 0)"));
  assert.equal(globalsCss.includes("transition: bottom"), false);
  assert.ok(
    globalsCss.includes("bottom: calc(var(--mobile-nav-height) + var(--safe-bottom));"),
  );

  // .apartment-card-cv must NOT declare content-visibility: auto (causes iOS scrollHeight jumps)
  const globalsCssNoComments = globalsCss.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(/content-visibility\s*:\s*auto/.test(globalsCssNoComments), false);

  // MobileNav & BookingWidget mobile dock: GPU-pinned, NO backdrop-blur-md
  assert.ok(mobileNavSrc.includes("pwa-fixed-bar"));
  assert.equal(mobileNavSrc.includes("backdrop-blur-md"), false);
  assert.ok(mobileNavSrc.includes("pb-[var(--safe-bottom)]"));

  const mobileDockStart = bookingWidgetSrc.indexOf("Mobile Sticky Bottom Dock:");
  const mobileDockEnd = bookingWidgetSrc.indexOf("Modal đặt lịch", mobileDockStart);
  assert.ok(mobileDockStart > 0 && mobileDockEnd > mobileDockStart);
  const mobileDockBlock = bookingWidgetSrc.slice(mobileDockStart, mobileDockEnd);
  assert.ok(mobileDockBlock.includes("pwa-fixed-bar"));
  assert.equal(mobileDockBlock.includes("backdrop-blur-md"), false);
  assert.equal(mobileDockBlock.includes("bottom-[calc(4.75rem"), false);

  // P2-2: Brand forest green PWA theme_color & background_color
  assert.ok(pwaSrc.includes('PWA_THEME_COLOR = "#2D4A3E"'));
  assert.ok(pwaSrc.includes('PWA_BACKGROUND_COLOR = "#2D4A3E"'));
  assert.equal(manifest.theme_color, "#2D4A3E");
  assert.equal(manifest.background_color, "#2D4A3E");
});

test("Safeguard #2: PwaZoomGuard keeps 1-finger scroll off-main-thread and never mutates viewport meta at scale 1.0", () => {
  const zoomMod = loadTs("src/components/pwa-zoom-guard.tsx");
  const zoomSrc = readFile("src/components/pwa-zoom-guard.tsx");
  const { shouldResetViewportMeta, shouldBlockMultiTouchZoom } = zoomMod;

  // Never mutate viewport meta unless actually zoomed > 1.01
  assert.equal(shouldResetViewportMeta(1), false);
  assert.equal(shouldResetViewportMeta(1.0), false);
  assert.equal(shouldResetViewportMeta(1.01), false);
  assert.equal(shouldResetViewportMeta(0.98), false);
  assert.equal(shouldResetViewportMeta(Number.NaN), false);
  assert.equal(shouldResetViewportMeta(1.02), true);
  assert.equal(shouldResetViewportMeta(1.5), true);

  // 1-finger touch is passive; non-passive touchmove only attached during 2+ finger pinch
  assert.ok(zoomSrc.includes('document.addEventListener("touchstart", onTouchStartPassive, {'));
  assert.ok(zoomSrc.includes("passive: true"));
  assert.equal(
    zoomSrc.includes('document.addEventListener("touchstart", onTouchMulti, { passive: false })'),
    false,
  );
  assert.equal(
    zoomSrc.includes('document.addEventListener("touchmove", onTouchMulti, { passive: false })'),
    false,
  );
  assert.ok(zoomSrc.includes("detachMultiTouchMove()"));

  // Multi-touch blocking helper still works outside zoomable surfaces
  const regularEl = { closest: () => null };
  const mapEl = {
    closest: (sel) => (sel.includes(".leaflet-container") ? {} : null),
  };
  assert.equal(shouldBlockMultiTouchZoom(1, regularEl), false);
  assert.equal(shouldBlockMultiTouchZoom(2, regularEl), true);
  assert.equal(shouldBlockMultiTouchZoom(2, mapEl), false);
});

test("Safeguard #1 & P0-6: iOS background scroll lock restores scrollY in-place and skips restore on route navigation", () => {
  const scrollLockMod = loadTs("src/lib/mobile-scroll-lock.ts");
  const { shouldRestoreScrollAfterUnlock, isDifferentAppRoute } = scrollLockMod;

  // In-place close on same route -> restore scrollY
  assert.equal(
    shouldRestoreScrollAfterUnlock({
      lockedHref: "/tim-kiem?district=Tay+Ho",
      currentHref: "/tim-kiem?district=Tay+Ho",
      isNavigating: false,
    }),
    true,
  );

  // Navigating to new route from inside menu/modal -> NEVER pull new page to old scrollY
  assert.equal(
    shouldRestoreScrollAfterUnlock({
      lockedHref: "/",
      currentHref: "/",
      isNavigating: true,
    }),
    false,
  );
  assert.equal(
    shouldRestoreScrollAfterUnlock({
      lockedHref: "/",
      currentHref: "/tim-kiem",
      isNavigating: false,
    }),
    false,
  );

  // Route comparison helper distinguishes in-app routes from same-page / external links
  assert.equal(isDifferentAppRoute("/tim-kiem", "/"), true);
  assert.equal(isDifferentAppRoute("/tim-kiem?category=condo", "/"), true);
  assert.equal(isDifferentAppRoute("/", "/"), false);
  assert.equal(isDifferentAppRoute("/tim-kiem?page=2", "/tim-kiem"), false);
  assert.equal(isDifferentAppRoute("#top", "/"), false);
  assert.equal(isDifferentAppRoute("https://zalo.me/0812442111", "/"), false);
  assert.equal(isDifferentAppRoute("tel:+84812442111", "/"), false);

  // Source verification across Header, AuthModal, and SOP page
  const headerSrc = readFile("src/components/header.tsx");
  const authModalSrc = readFile("src/components/auth-modal.tsx");
  const sopSrc = readFile("src/app/(vi)/huong-dan-cong-viec/page.tsx");

  assert.ok(headerSrc.includes("shouldRestoreScrollAfterUnlock"));
  assert.ok(headerSrc.includes("isDifferentAppRoute"));
  assert.ok(headerSrc.includes("onClickCapture"));
  assert.equal(headerSrc.includes("document.documentElement.style.overflow"), false);

  assert.ok(authModalSrc.includes("lockBackgroundScroll"));
  assert.ok(authModalSrc.includes("isNavigating: navigatingRef.current"));

  assert.ok(sopSrc.includes("lockBackgroundScroll"));
  assert.equal(sopSrc.includes('document.body.style.overflow = "unset"'), false);
});

test("P0-2 / P0-3 / P0-4 / P1-4 / P1-8: Header safe-top, SeasonalBanner sync, and z-index collision matrix", () => {
  const headerSrc = readFile("src/components/header.tsx");
  const seasonalSrc = readFile("src/components/seasonal-theme-overlay.tsx");
  const stayWidgetSrc = readFile("src/components/stay-booking-widget.tsx");
  const multiContactSrc = readFile("src/components/multi-contact.tsx");
  const compareBarSrc = readFile("src/components/compare-bar.tsx");
  const mobileNavSrc = readFile("src/components/mobile-nav.tsx");
  const navProgressSrc = readFile("src/components/navigation-progress.tsx");
  const sopSrc = readFile("src/app/(vi)/huong-dan-cong-viec/page.tsx");

  // P0-2 & P2-1: Header always applies safe-top on single outer fixed wrapper; SeasonalTopBanner syncs height var
  assert.ok(
    headerSrc.includes(
      'className="pwa-fixed-bar fixed inset-x-0 top-0 z-[60] w-full bg-[#2D4A3E] pt-[var(--safe-top)]"',
    ),
  );
  assert.equal(headerSrc.includes('!topBanner && "pt-[var(--safe-top)]"'), false);
  assert.ok(seasonalSrc.includes("--seasonal-banner-height"));
  assert.equal(seasonalSrc.includes("pt-[var(--safe-top)]"), false);

  // P0-3: MultiContact hides on short-term PDP & /ban-do, and lifts above CompareBar when active
  assert.ok(
    multiContactSrc.includes(
      "/^\\/(apartments|can-ho|can-ho-ngan-han)\\/[^/]+/",
    ),
  );
  assert.ok(multiContactSrc.includes('pathname === "/ban-do"'));
  assert.ok(multiContactSrc.includes("compareBarVisible"));
  assert.ok(multiContactSrc.includes("z-[35]"));

  // P0-3 & P1-5: StayBookingWidget mobile CTA at z-[60] with GPU pinning & sheet dialog
  assert.ok(stayWidgetSrc.includes("listing-sticky-cta pwa-fixed-bar lg:hidden fixed left-0 right-0 z-[60]"));
  assert.ok(stayWidgetSrc.includes("dialog-sheet-mobile"));
  assert.ok(stayWidgetSrc.includes("max-h-[90dvh]"));

  // P0-4: CompareBar at z-[55], hides on /ban-do & SOP, offsets above listing CTA on detail pages
  assert.ok(compareBarSrc.includes("z-[55]"));
  assert.ok(compareBarSrc.includes("isListingDetailPage"));
  assert.ok(compareBarSrc.includes("isShortTermDetailPage"));
  assert.ok(compareBarSrc.includes('!pathname.startsWith("/ban-do")'));
  assert.ok(compareBarSrc.includes('!pathname.startsWith("/huong-dan-cong-viec")'));

  // P1-4: MobileNav hides on SOP; SOP backdrop z-[92] sits above top bar z-[90] and below drawer z-[95]
  assert.ok(mobileNavSrc.includes('pathname === "/huong-dan-cong-viec"'));
  assert.ok(sopSrc.includes("bg-black/60 z-[92]"));
  assert.ok(sopSrc.includes("bottom-[max(1.5rem,calc(var(--safe-bottom)+1rem))]"));

  // P1-8: NavigationProgressChrome aligns bottom with --mobile-nav-height
  assert.ok(
    navProgressSrc.includes("bottom-[calc(var(--mobile-nav-height)+var(--safe-bottom))]"),
  );
});

test("Safeguard #3 & P1 polish: Sticky search bar, card touch targets, map safe-bottom, admin safe-area, and 375px guards", () => {
  const searchMobileBarSrc = readFile("src/components/search-mobile-bar.tsx");
  const searchResultsSrc = readFile("src/components/search-results.tsx");
  const cardSrc = readFile("src/components/apartment-card.tsx");
  const gallerySrc = readFile("src/components/apartment-image-gallery.tsx");
  const mapSrc = readFile("src/components/search-split-map.tsx");
  const adminLayoutSrc = readFile("src/app/(vi)/[adminPath]/admin-layout-client.tsx");
  const filterControlsSrc = readFile("src/components/filter-controls.tsx");
  const sortControlsSrc = readFile("src/components/sort-controls.tsx");
  const paginationSrc = readFile("src/components/search-pagination.tsx");
  const prefModalSrc = readFile("src/components/customer-preference-modal.tsx");
  const pdpClientSrc = readFile("src/components/apartment-details-page-client.tsx");

  // Safeguard #3: SearchMobileBar stays sticky inside overflow-x-clip (not overflow-x-hidden)
  assert.ok(searchMobileBarSrc.includes("sticky top-[var(--site-header-height)] z-40"));
  assert.ok(searchResultsSrc.includes("overflow-x-clip"));

  // P1-1 / P1-2 / P1-3: Card arrows hidden on mobile, pan-x pan-y touch-action, 36px+ mobile buttons, no hasDragged useState
  assert.equal(cardSrc.includes("useState(false);\n  const hasDraggedRef"), false);
  assert.ok(cardSrc.includes("[touch-action:pan-x_pan-y]"));
  assert.ok(cardSrc.includes("hidden md:flex absolute left-2"));
  assert.ok(cardSrc.includes("hidden md:flex absolute right-2"));
  assert.ok(cardSrc.includes("h-9 w-9 md:h-7 md:w-7"));
  assert.ok(gallerySrc.includes("[touch-action:pan-x_pan-y]"));

  // P0-5: PDP removes stacked pb-[calc(9.5rem+var(--safe-bottom))] + pb-32 blank gap
  assert.equal(pdpClientSrc.includes("pb-[calc(9.5rem+var(--safe-bottom))]"), false);
  assert.equal(pdpClientSrc.includes("pb-32 lg:pb-0"), false);

  // P1-5 / P1-6 / P1-7 / P1-9: Safe-areas & 375px responsive guards
  assert.ok(prefModalSrc.includes("dialog-sheet-mobile"));
  assert.ok(mapSrc.includes("bottom-[max(0.75rem,calc(var(--safe-bottom)+0.5rem))]"));
  assert.ok(mapSrc.includes("bottom-[max(1rem,calc(var(--safe-bottom)+0.75rem))]"));
  assert.ok(adminLayoutSrc.includes("pt-[var(--safe-top)]"));
  assert.ok(adminLayoutSrc.includes("calc(var(--safe-bottom)+1rem)"));
  assert.ok(filterControlsSrc.includes("w-[min(20rem,calc(100vw-1.5rem))]"));
  assert.ok(sortControlsSrc.includes("min-w-0 max-w-full sm:min-w-[205px]"));
  assert.ok(paginationSrc.includes("h-10 w-10 sm:h-9 sm:w-9"));
});

test("Hydration guards: deterministic FAQ ARIA IDs, Suspense-safe LocaleCurrency, and devtoolSegmentExplorer disabled", () => {
  const nextConfigSrc = readFile("next.config.js");
  const localeCtxSrc = readFile("src/context/locale-currency-context.tsx");
  const heroSrc = readFile("src/components/hero.tsx");
  const faqPageSrc = readFile("src/components/help/help-pages-client.tsx");

  // Next.js 15.5 dev-only SegmentViewNode wrapper disabled to avoid useId tree-context skew in mobile Safari dev
  assert.ok(nextConfigSrc.includes("devtoolSegmentExplorer: false"));

  // useLocaleCurrency reads via useSyncExternalStore directly so selectively-hydrated <Suspense> boundaries
  // always receive getServerSnapshot on their hydration pass (prevents SearchSidebar/FilterControls mismatch)
  const hookStart = localeCtxSrc.indexOf("export function useLocaleCurrency");
  assert.ok(hookStart > 0);
  const hookBody = localeCtxSrc.slice(hookStart);
  assert.ok(hookBody.includes("useSyncExternalStore("));
  assert.ok(hookBody.includes("sharedStore.getServerSnapshot"));

  // Hero should not double-wrap FilterControls in a duplicate <Suspense>
  assert.equal(heroSrc.includes("<Suspense"), false);

  // FaqPageClient uses deterministic ARIA IDs
  assert.ok(faqPageSrc.includes("faq-page-trigger-"));
  assert.ok(faqPageSrc.includes("faq-page-panel-"));

  // Real SSR render of HomeFaqSection emits deterministic ARIA IDs (never fragile radix-_R_ IDs)
  const linkStub = ({ children, href, ...props }) =>
    React.createElement("a", { href, ...props }, children);
  const HomeFaqSection = loadTs("src/components/home-faq-section.tsx", {
    "next/link": { __esModule: true, default: linkStub },
  }).default;
  const html = renderToStaticMarkup(React.createElement(HomeFaqSection));

  assert.ok(
    html.includes('id="home-faq-trigger-0"'),
    "First FAQ trigger must have deterministic id",
  );
  assert.ok(
    html.includes('aria-controls="home-faq-panel-0"'),
    "Open FAQ trigger must point aria-controls to deterministic panel id",
  );
  assert.ok(
    html.includes('id="home-faq-panel-0"'),
    "Open FAQ panel must have matching deterministic id",
  );
  assert.ok(
    html.includes('aria-labelledby="home-faq-trigger-0"'),
    "Open FAQ panel must reference deterministic trigger id",
  );
  assert.equal(
    /radix-_R_|radix-:r/i.test(html),
    false,
    "HomeFaqSection SSR HTML must not depend on auto-generated Radix useId strings",
  );
  assert.equal(
    html.includes('aria-controls="home-faq-panel-1"'),
    false,
    "Closed FAQ trigger must not emit dangling aria-controls before opening",
  );
});

