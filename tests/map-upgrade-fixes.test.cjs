const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const load = require('./load-typescript.cjs');

const read = (f) => fs.readFileSync(f, 'utf8');

test('maplibre worker: detects worker-load errors and pins a same-origin URL', () => {
  const mod = load('src/lib/maplibre-worker.ts', {});
  assert.equal(mod.isMapLibreWorkerError(new Error('Worker failed to load. Check that the worker URL is correct.')), true);
  assert.equal(mod.isMapLibreWorkerError(new Error('Failed to fetch tile')), false);
  assert.match(mod.MAPLIBRE_WORKER_URL, /^\/vendor\/maplibre\/maplibre-gl-worker\.mjs$/);
});

test('maplibre worker file is served from /public and wired into both maps + build scripts', () => {
  assert.ok(fs.existsSync('public/vendor/maplibre/maplibre-gl-worker.mjs'));
  assert.match(read('src/lib/leaflet-openfreemap-layer.ts'), /configureMapLibreWorker\(maplibreglModule\)/);
  assert.match(read('src/components/pdp-location-map-canvas.tsx'), /configureMapLibreWorker\(maplibregl\)/);
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts.predev, /copy-maplibre-worker/);
  assert.match(pkg.scripts.prebuild, /copy-maplibre-worker/);
});

test('calm light style: clean land, blue-grey water, white roads with grey casing', () => {
  const { createCalmPositronStyle } = load('src/lib/openfreemap-style.ts', {});
  const out = createCalmPositronStyle({
    version: 8,
    sources: {},
    layers: [
      { id: 'background', type: 'background', paint: {} },
      { id: 'water', type: 'fill', 'source-layer': 'water', paint: {} },
      { id: 'highway_minor', type: 'line', 'source-layer': 'transportation', paint: {} },
      { id: 'highway_minor_casing', type: 'line', 'source-layer': 'transportation', paint: {} },
      { id: 'label_road', type: 'symbol', layout: { 'text-field': '{name}' }, paint: {} },
    ],
  });
  const byId = Object.fromEntries(out.layers.map((l) => [l.id, l]));
  assert.equal(byId.background.paint['background-color'], '#F1F2F1');
  assert.equal(byId.water.paint['fill-color'], '#C9D9E4');
  assert.equal(byId.highway_minor.paint['line-color'], '#FFFFFF');
  assert.equal(byId.highway_minor_casing.paint['line-color'], '#CDD1D4');
  assert.equal(byId.label_road.paint['text-color'], '#6B7280');
});

test('geocoder: per-request timeout, bounded queries and deadline instead of hanging', async () => {
  const { geocodeAddressWithFallback } = load('src/lib/geoapify-geocoder.ts', {});
  let calls = 0;
  const hang = (_url, init) =>
    new Promise((_resolve, reject) => {
      calls += 1;
      init.signal.addEventListener('abort', () => {
        const e = new Error('timeout');
        e.name = 'TimeoutError';
        reject(e);
      });
    });
  const started = Date.now();
  const res = await geocodeAddressWithFallback({
    rawAddress: 'Số 2, Ngách 35, Ngõ 285 Đội Cấn',
    district: 'Ba Đình',
    apiKey: 'k',
    maxCredits: 10,
    maxQueries: 2,
    requestTimeoutMs: 500,
    deadlineAt: Date.now() + 3000,
    fetchImpl: hang,
  });
  assert.ok(Date.now() - started < 4000, 'must return quickly');
  assert.ok(calls <= 2, 'queries capped');
  assert.equal(res.found, false);
  assert.equal(res.timedOut, true);
  assert.match(res.error || '', /chậm|timeout|Quá thời gian/i);
});

test('geocode route: bounded concurrency, time budget, dedupe, per-item results; dry-run never writes', () => {
  const src = read('src/app/api/apartments/geocode/route.ts');
  assert.match(src, /DRY_RUN_BUDGET_MS/);
  assert.match(src, /GEOCODE_CONCURRENCY/);
  assert.match(src, /inflight\.get\(dedupeKey\)/);
  const dryRun = src.slice(src.indexOf('BƯỚC 2: CHẠY THỬ'));
  assert.doesNotMatch(dryRun.slice(0, dryRun.indexOf('return NextResponse.json({\n      success: true,\n      action: "dry_run"')), /batch\.update|\.update\(\{ geo|apartments\/\$\{/);
});

test('public PDP availability hides the verified date; future expected date preserved in VI & EN; admin keeps verified date', () => {
  const info = read('src/components/apartment-information.tsx');
  assert.doesNotMatch(info, /\$\{availLabel\} \(\$\{availability\.checkedDate\}\)/);
  assert.match(read('src/app/(vi)/[adminPath]/apartments/page.tsx'), /Xác minh: \$\{availability\.checkedDate\}/);
  const { localizeAvailabilityText } = load('src/lib/i18n.ts', {});
  assert.equal(localizeAvailabilityText('available', 'Đang trống', 'vi'), 'Đang trống');
  assert.equal(localizeAvailabilityText('available', 'Đang trống', 'en'), 'Available');
  assert.equal(
    localizeAvailabilityText('rented', 'Đã cho thuê · Dự kiến trống 15/01', 'vi'),
    'Đã cho thuê · Dự kiến trống 15/01',
  );
  assert.equal(
    localizeAvailabilityText('rented', 'Đã cho thuê · Dự kiến trống 15/01', 'en'),
    'Rented · Expected available 15/01',
  );
});

test('split view list filters by map viewport in memory with a clear reset control', () => {
  const layout = read('src/components/search-split-layout.tsx');
  assert.match(layout, /onViewportChange=\{handleViewportChange\}/);
  assert.match(layout, /Bỏ lọc theo khung nhìn/);
  assert.match(layout, /pinCoordsById/);
  const fnBody = layout.slice(layout.indexOf('const handleViewportChange'), layout.indexOf('const handleMapPrefsChange'));
  assert.doesNotMatch(fnBody, /fetch\(|getDocs|getDoc\(/);
});

test('map popup: single frame with in-card close button and reliable tel: dialing', () => {
  const map = read('src/components/search-split-map.tsx');
  assert.match(map, /data-action="close-popup"/);
  assert.match(map, /closeButton: false/);
  assert.match(map, /window\.location\.assign\(telHref\)/);
  assert.match(map, /pointerdown.*stopPropagation/);
  const css = read('src/app/globals.css');
  assert.match(css, /hr-map-popup--single a\.leaflet-popup-close-button\s*\{\s*display: none !important/);
  assert.match(css, /touch-action: manipulation/);
});

test('header: pills, 3 dropdowns, icon group, merged VI · VND, bilingual copy', () => {
  const h = read('src/components/header.tsx');
  for (const k of ['pillServiced', 'pillCondo', 'pillHouse', 'h.services', 'h.area', 'h.help', 'officeFloorDesc', 'shortStayDesc', 'faqLink']) {
    assert.ok(h.includes(k), k);
  }
  assert.match(h, /category=\$\{pill\.category\}/);
  const i18n = read('src/lib/i18n.ts');
  assert.match(i18n, /pillHouse: "Nhà nguyên căn"/);
  assert.match(i18n, /pillHouse: "Whole house"/);
  assert.match(i18n, /help: "Trợ giúp"/);
  assert.match(i18n, /help: "Help"/);
});
