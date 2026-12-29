const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-typescript.cjs');

function makeApartmentFixture(overrides = {}) {
  const recentSec = Math.floor(Date.now() / 1000) - 3600;
  return {
    id: 'apt-101',
    publicNumber: 101,
    title: 'Studio 45m² 2PN/1WC tại Ngõ 213/29/4 Giáp Nhị',
    sourceCode: 'INTERNAL-G213',
    category: 'serviced_apartment',
    roomType: 'studio',
    area: 45,
    district: 'Hoàng Mai',
    price: 8.5,
    commission: '50%/12th',
    details: [
      'Phòng 45m² full đồ, ban công thoáng mát',
      'Mã nguồn: INTERNAL-G213',
      'Hoa hồng: 50%/12th cho CTV',
      'SĐT chủ nhà: 0912345678',
    ].join('\n'),
    listingSummary: 'Tóm tắt nội bộ SĐT 0987654321 hoa hồng 40%',
    address: 'Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị',
    landlordPhoneNumber: '0912345678',
    contactPhone: '0987654321',
    adminNotes: 'Ghi chú nội bộ chỉ admin xem',
    searchKeywords: ['giap nhi', 'hoang mai', 'internal-g213'],
    ownerAdminId: 'admin-uid-1',
    landlordId: 'landlord-uid-1',
    syncMeta: { originType: 'local', originSiteId: 'main', originApartmentId: 'apt-101' },
    actualLandlordPhone: '0901112233',
    ownerPhone: '0904445566',
    status: 'available',
    submissionStatus: 'published',
    tags: ['pet_friendly', 'lake_view'],
    imageUrls: ['https://firebasestorage.googleapis.com/v0/b/demo/o/room.jpg'],
    deposit: '1 tháng',
    minimumLease: '12 tháng',
    availabilityCheckedAt: new Date().toISOString().slice(0, 10),
    expectedAvailableDate: '2026-01-01',
    manualUnconfirmed: false,
    aiContent: {
      seoTitle: 'Căn hộ Ngõ 213/29 Giáp Nhị tại Hoàng Mai, Hoàng Mai',
      seoDescription: 'Căn hộ thoáng sáng gần hồ, hoa hồng 50%/12th, liên hệ 0912345678.',
      description: '## Tiện nghi\n- Full nội thất 45m²\n- Hoa hồng 50%/12th\n- SĐT: 0912345678',
      highlights: ['Full nội thất', 'Hoa hồng 50%/12th', 'Ban công thoáng'],
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    createdAt: { seconds: recentSec, nanoseconds: 0 },
    updatedAt: { seconds: recentSec, nanoseconds: 0 },
    ...overrides,
  };
}

test('sanitizeDisplayAddressFromExact strips house numbers and nested alleys with safe fallbacks', () => {
  const { sanitizeDisplayAddressFromExact } = load('src/lib/seo-content-cleaner.ts');

  const cases = [
    ['273 Tôn Đức Thắng', 'Tôn Đức Thắng'],
    ['Số 15B Phố Huế', 'Phố Huế'],
    ['SN 12 Nguyễn Trãi - P.302, Tầng 3', 'Nguyễn Trãi'],
    ['Ngõ 213/29 Giáp Nhị - P.302, Tầng 3', 'Giáp Nhị'],
    ['Ngõ 213, Ngách 29, Số 4 Giáp Nhị', 'Giáp Nhị'],
    ['Ngõ 213/29, Số 4 Giáp Nhị', 'Giáp Nhị'],
    ['Ngách 8 Ngõ 100 Số 12B Tây Sơn', 'Tây Sơn'],
    ['Ngõ 213/29/4 Giáp Nhị', 'Giáp Nhị'],
    ['Ngõ 213/29 Giáp Nhị', 'Giáp Nhị'],
    ['92/31/2D Nguyễn Khánh Toàn', 'Nguyễn Khánh Toàn'],
    ['Ngách 29/4 Ngõ 213 Giáp Nhị', 'Giáp Nhị'],
    ['Số 4 Ngách 29 Ngõ 213 Giáp Nhị', 'Giáp Nhị'],
    ['Số 12 Ngõ 68/5 Cầu Giấy', 'Cầu Giấy'],
    ['273 Tôn Đức Thắng 0912345678', 'Tôn Đức Thắng'],
    ['123/45', ''],
    ['42', ''],
    ['', ''],
    [null, ''],
    [undefined, ''],
  ];

  for (const [input, expected] of cases) {
    assert.equal(
      sanitizeDisplayAddressFromExact(input),
      expected,
      `Expected sanitizeDisplayAddressFromExact(${JSON.stringify(input)}) === ${JSON.stringify(expected)}`,
    );
  }

  const singleTopAlley = sanitizeDisplayAddressFromExact('Số 12 Ngõ 68 Cầu Giấy');
  assert.ok(!/\b12\b/.test(singleTopAlley), 'House number 12 must be stripped');
  assert.match(singleTopAlley, /Cầu Giấy/);
});

test('maskPublicAddressInText masks inline addresses, preserves specs, and is idempotent', () => {
  const { maskPublicAddressInText } = load('src/lib/seo-content-cleaner.ts');

  const sentence = maskPublicAddressInText(
    'Căn hộ tại Ngõ 213/29/4 Giáp Nhị, Hoàng Mai',
    'Hoàng Mai',
    'Ngõ 213/29/4 Giáp Nhị',
  );
  assert.ok(!sentence.includes('213'), `Should strip 213 from: ${sentence}`);
  assert.ok(!sentence.includes('29'), `Should strip 29 from: ${sentence}`);
  assert.match(sentence, /Giáp Nhị/);
  assert.match(sentence, /Hoàng Mai/);

  const withSpecs = maskPublicAddressInText(
    'Studio 45m² 2PN/1WC giá 10tr/tháng ánh sáng 50% tại 92/31/2D Nguyễn Khánh Toàn',
    'Cầu Giấy',
    '92/31/2D Nguyễn Khánh Toàn',
  );
  assert.match(withSpecs, /45m²/);
  assert.match(withSpecs, /2PN\/1WC/);
  assert.match(withSpecs, /10tr\/tháng/);
  assert.match(withSpecs, /50%/);
  assert.ok(!withSpecs.includes('92/31/2D'), `Should strip 92/31/2D from: ${withSpecs}`);
  assert.match(withSpecs, /Nguyễn Khánh Toàn/);

  const bareHouse = maskPublicAddressInText(
    'Phòng đẹp tại 273 Tôn Đức Thắng, Đống Đa',
    'Đống Đa',
  );
  assert.ok(!/\b273\b/.test(bareHouse), `Should strip 273 from: ${bareHouse}`);
  assert.match(bareHouse, /Tôn Đức Thắng/);

  const once = maskPublicAddressInText(
    'Căn hộ tại Ngách 29/4 Ngõ 213 Giáp Nhị 45m² 2PN/1WC',
    'Hoàng Mai',
    'Ngách 29/4 Ngõ 213 Giáp Nhị',
  );
  const twice = maskPublicAddressInText(once, 'Hoàng Mai', 'Ngách 29/4 Ngõ 213 Giáp Nhị');
  assert.equal(twice, once, 'maskPublicAddressInText must be idempotent');
});

test('buildSafePublicLocation masks deep addresses and uses district fallback', () => {
  const { buildSafePublicLocation } = load('src/lib/ctv-share-kit.ts');

  const cases = [
    ['Ngõ 213/29/4 Giáp Nhị', 'Hoàng Mai', ['Giáp Nhị', 'Hoàng Mai'], ['213', '29', '4']],
    ['92/31/2D Nguyễn Khánh Toàn', 'Cầu Giấy', ['Nguyễn Khánh Toàn', 'Cầu Giấy'], ['92', '31', '2D']],
    ['Ngách 29/4 Ngõ 213 Giáp Nhị', 'Hoàng Mai', ['Giáp Nhị'], ['29', '213']],
    ['Ngõ 68 Cầu Giấy', 'Cầu Giấy', ['Cầu Giấy'], ['68']],
    ['Căn hộ tại Ngõ 213/29/4 Giáp Nhị', 'Hoàng Mai', ['Giáp Nhị'], ['213', '29']],
    ['Căn hộ studio 35m2 1PN/1WC giá 8tr/tháng tại 273 Tôn Đức Thắng', 'Đống Đa', ['Tôn Đức Thắng'], ['273']],
    ['Chung cư mini tại Số 12B/4 Ngách 8 Ngõ 100 Tây Sơn', 'Đống Đa', ['Tây Sơn'], ['12B', '100']],
    ['Ngõ 213/29, Số 4 Giáp Nhị', 'Hoàng Mai', ['Giáp Nhị'], ['213', '29', 'Số 4']],
    ['123/45', 'Tây Hồ', ['Khu vực Tây Hồ, Hà Nội'], ['123', '45']],
    ['', '', ['Hà Nội'], []],
  ];

  for (const [title, district, mustInclude, mustExclude] of cases) {
    const out = buildSafePublicLocation(title, district);
    for (const token of mustInclude) {
      assert.ok(out.includes(token), `${out} should include ${token}`);
    }
    for (const bad of mustExclude) {
      assert.ok(!out.includes(bad), `${out} should not include ${bad}`);
    }
  }
});

test('toPublicApartment and toApartmentCardPayload strip all PII/internal fields and mask titles', () => {
  const { toPublicApartment, toApartmentCardPayload } = load('src/lib/apartment-mapper.ts');

  const apt = makeApartmentFixture();
  const pub = toPublicApartment(apt);

  const forbiddenPublicKeys = [
    'address',
    'landlordPhoneNumber',
    'contactPhone',
    'adminNotes',
    'sourceCode',
    'commission',
    'searchKeywords',
    'ownerAdminId',
    'landlordId',
    'syncMeta',
    'listingSummary',
    'actualLandlordPhone',
    'ownerPhone',
  ];
  for (const key of forbiddenPublicKeys) {
    assert.ok(!(key in pub), `toPublicApartment must omit ${key}`);
  }
  assert.ok(!pub.title.includes('213'), `Public title must mask alley: ${pub.title}`);
  assert.match(pub.title, /45m²/);
  assert.match(pub.title, /2PN\/1WC/);
  assert.ok(!pub.aiContent.seoTitle.includes('213'), `seoTitle must mask alley: ${pub.aiContent.seoTitle}`);
  assert.ok(!pub.aiContent.seoTitle.includes('Hoàng Mai, Hoàng Mai'), 'Duplicate district should be cleaned');
  assert.ok(!pub.aiContent.seoDescription.includes('0912345678'));
  assert.ok(!pub.aiContent.seoDescription.includes('50%/12th'));
  assert.ok(!pub.aiContent.description.includes('0912345678'));
  assert.ok(!pub.aiContent.description.includes('50%/12th'));
  assert.equal(pub.details, '', 'Raw details should be cleared when aiContent.description is present');

  const aptNoAiDesc = makeApartmentFixture({ aiContent: null });
  const pubNoAi = toPublicApartment(aptNoAiDesc);
  assert.ok(!pubNoAi.details.includes('0912345678'));
  assert.ok(!pubNoAi.details.includes('INTERNAL-G213'));
  assert.ok(!pubNoAi.details.includes('50%/12th'));
  assert.match(pubNoAi.details, /Phòng 45m² full đồ/);

  const card = toApartmentCardPayload(apt);
  for (const key of ['sourceCode', 'commission', 'address', 'landlordPhoneNumber', 'contactPhone', 'adminNotes', 'details', 'searchKeywords', 'geo']) {
    assert.ok(!(key in card), `toApartmentCardPayload must omit ${key}`);
  }
  assert.ok(!card.title.includes('213'), `Card title must mask alley: ${card.title}`);
  assert.ok(!card.aiContent.seoTitle.includes('213'), `Card seoTitle must mask alley: ${card.aiContent.seoTitle}`);
  assert.equal(card.expectedAvailableDate, apt.expectedAvailableDate);
  assert.equal(card.availabilityCheckedAt, apt.availabilityCheckedAt);
  assert.equal(card.manualUnconfirmed, apt.manualUnconfirmed);
  assert.equal(card.status, apt.status);
  assert.deepEqual(card.createdAt, apt.createdAt);
  assert.deepEqual(card.updatedAt, apt.updatedAt);

  const addrMaskedPub = toPublicApartment(
    makeApartmentFixture({
      aiContent: {
        seoTitle: 'Căn hộ Ngõ 213/29 Giáp Nhị',
        seoDescription: 'Căn hộ tại Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị, hoa hồng 50%/12th, gọi 0912345678.',
        description: '## Vị trí\n- Nằm tại 273 Tôn Đức Thắng, Đống Đa\n- Full nội thất 45m²\n- Hoa hồng 50%/12th',
        highlights: ['Full nội thất tại Ngõ 213/29 Giáp Nhị', 'Gần 273 Tôn Đức Thắng'],
      },
    }),
  );
  assert.ok(!addrMaskedPub.aiContent.seoDescription.includes('213'));
  assert.ok(!addrMaskedPub.aiContent.seoDescription.includes('29'));
  assert.match(addrMaskedPub.aiContent.seoDescription, /Giáp Nhị/);
  assert.ok(!/\b273\b/.test(addrMaskedPub.aiContent.description));
  assert.match(addrMaskedPub.aiContent.description, /Tôn Đức Thắng/);
  assert.ok(!addrMaskedPub.aiContent.highlights.some((h) => h.includes('213') || /\b273\b/.test(h)));
  assert.ok(addrMaskedPub.aiContent.highlights.some((h) => h.includes('Giáp Nhị')));

  const addrMaskedCard = toApartmentCardPayload(
    makeApartmentFixture({
      aiContent: {
        seoTitle: 'Căn hộ Ngõ 213/29 Giáp Nhị',
        highlights: ['Full nội thất tại Ngõ 213/29 Giáp Nhị', 'Gần 273 Tôn Đức Thắng'],
      },
    }),
  );
  assert.ok(!addrMaskedCard.aiContent.highlights.some((h) => h.includes('213') || /\b273\b/.test(h)));
  assert.ok(addrMaskedCard.aiContent.highlights.some((h) => h.includes('Giáp Nhị')));

  const addrMaskedNoAi = toPublicApartment(
    makeApartmentFixture({
      aiContent: null,
      details: [
        'Phòng 45m² tại Ngõ 213/29/4 Giáp Nhị',
        'Gần 273 Tôn Đức Thắng',
        'Mã nguồn: INTERNAL-G213',
        'SĐT: 0912345678',
      ].join('\n'),
    }),
  );
  assert.ok(!addrMaskedNoAi.details.includes('213'));
  assert.ok(!addrMaskedNoAi.details.includes('29'));
  assert.ok(!/\b273\b/.test(addrMaskedNoAi.details));
  assert.match(addrMaskedNoAi.details, /Giáp Nhị/);
  assert.match(addrMaskedNoAi.details, /Tôn Đức Thắng/);
});

test('buildApartmentJsonLd masks streetAddress, Apartment/Breadcrumb names, and description fallback', () => {
  const { buildApartmentJsonLd } = load('src/lib/structured-data.ts');

  const apt = makeApartmentFixture({
    title: 'Căn hộ 92/31/2D Nguyễn Khánh Toàn',
    address: 'Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị',
    listingSummary: '',
    aiContent: {
      seoTitle: 'Căn hộ Ngõ 213/29 Giáp Nhị, Hoàng Mai',
      seoDescription: '',
      description: '',
      highlights: [],
    },
  });

  const ld = buildApartmentJsonLd(apt);
  const aptNode = ld['@graph'].find((n) => n['@type'] === 'Apartment');
  const breadcrumb = ld['@graph'].find((n) => n['@type'] === 'BreadcrumbList');

  assert.ok(aptNode);
  assert.ok(!aptNode.address.streetAddress.includes('213'));
  assert.ok(!aptNode.address.streetAddress.includes('29'));
  assert.match(aptNode.address.streetAddress, /Giáp Nhị/);

  assert.ok(!aptNode.name.includes('213'));
  assert.ok(!breadcrumb.itemListElement[2].name.includes('92/31/2D'));
  assert.ok(!aptNode.description.includes('0912345678'));
  assert.ok(!aptNode.description.includes('50%/12th'));

  const numericOnlyApt = makeApartmentFixture({
    title: '123/45',
    address: '99/88',
    district: 'Tây Hồ',
  });
  const numericLd = buildApartmentJsonLd(numericOnlyApt);
  const numericNode = numericLd['@graph'].find((n) => n['@type'] === 'Apartment');
  assert.equal(numericNode.address.streetAddress, 'Tây Hồ, Hà Nội');
});

test('GET /api/download-image blocks SSRF protocols, credentials, non-443 ports, non-allowlisted hosts, and private/metadata IPs', async () => {
  class MockNextResponse extends Response {}
  const { GET } = load('src/app/api/download-image/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
  });

  const originalFetch = globalThis.fetch;
  const fetchCalls = [];
  globalThis.fetch = async (input, init) => {
    fetchCalls.push({ input, init });
    return new Response(new Uint8Array([1, 2, 3]), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    });
  };

  try {
    const rejectedCases = [
      ['https://app.test/api/download-image', [400]],
      ['https://app.test/api/download-image?url=not-a-valid-url', [400]],
      ['https://app.test/api/download-image?url=http://firebasestorage.googleapis.com/v0/b/a/o/x.jpg', [400]],
      ['https://app.test/api/download-image?url=file:///etc/passwd', [400]],
      ['https://app.test/api/download-image?url=https://user:pass@firebasestorage.googleapis.com/a.jpg', [400]],
      ['https://app.test/api/download-image?url=https://firebasestorage.googleapis.com:8443/a.jpg', [400]],
      ['https://app.test/api/download-image?url=https://evil.example.com/a.jpg', [403]],
      ['https://app.test/api/download-image?url=https://169.254.169.254/latest/meta-data/', [403]],
      ['https://app.test/api/download-image?url=http://169.254.169.254/latest/meta-data/', [400, 403]],
      ['https://app.test/api/download-image?url=https://metadata.google.internal/computeMetadata/v1/', [403]],
      ['https://app.test/api/download-image?url=https://127.0.0.1/a.jpg', [403]],
      ['https://app.test/api/download-image?url=https://10.0.0.1/a.jpg', [403]],
      ['https://app.test/api/download-image?url=https://172.16.0.1/a.jpg', [403]],
      ['https://app.test/api/download-image?url=https://192.168.1.1/a.jpg', [403]],
      ['https://app.test/api/download-image?url=https://localhost/a.jpg', [403]],
      ['https://app.test/api/download-image?url=https://[::1]/a.jpg', [403]],
    ];

    for (const [reqUrl, allowedStatuses] of rejectedCases) {
      const res = await GET(new Request(reqUrl));
      assert.ok(
        allowedStatuses.includes(res.status),
        `Expected ${reqUrl} to return ${allowedStatuses.join('/')} but got ${res.status}`,
      );
    }
    assert.equal(fetchCalls.length, 0, 'Rejected SSRF targets must never invoke fetch');

    const okRes = await GET(
      new Request(
        'https://app.test/api/download-image?url=' +
          encodeURIComponent('https://firebasestorage.googleapis.com/v0/b/demo/o/photo.jpg') +
          '&filename=HR-000101.jpg',
      ),
    );
    assert.equal(okRes.status, 200);
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].init?.redirect, 'error');
    assert.equal(okRes.headers.get('content-disposition'), 'attachment; filename="HR-000101.jpg"');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('buildSearchHref emits available=now (normalizing 1/true) and tags independently of sort', () => {
  const { buildSearchHref } = load('src/lib/districts.ts');

  const href1 = buildSearchHref({ available: true });
  assert.equal(href1, '/tim-kiem?available=now');
  assert.equal(buildSearchHref({ available: '1' }), '/tim-kiem?available=now');

  const href2 = buildSearchHref({ tags: 'pet_friendly' });
  assert.equal(href2, '/tim-kiem?tags=pet_friendly');

  const href3 = buildSearchHref({
    districts: ['Tây Hồ'],
    available: true,
    tags: 'pet_friendly',
    sort: 'price-asc',
  });
  const params = new URL(href3, 'https://example.com').searchParams;
  assert.equal(params.get('available'), 'now');
  assert.equal(params.get('tags'), 'pet_friendly');
  assert.equal(params.get('sort'), 'price-asc');
  assert.equal(params.get('district'), 'tay-ho');

  assert.equal(buildSearchHref({ available: false, tags: '' }), '/tim-kiem');
});

test('PwaHead omits zoom-disabling viewport attributes; Header separates dropdown label and description; SearchResults renders single h1', async () => {
  const PwaHead = load('src/components/pwa-head.tsx').PwaHead;
  const pwaHtml = renderToStaticMarkup(React.createElement(PwaHead));
  assert.ok(!pwaHtml.includes('maximum-scale=1'), 'PwaHead must not include maximum-scale=1');
  assert.ok(!pwaHtml.includes('minimum-scale=1'), 'PwaHead must not include minimum-scale=1');
  assert.ok(!pwaHtml.includes('user-scalable=no'), 'PwaHead must not include user-scalable=no');

  const stub = ({ children }) => React.createElement('div', null, children);
  const linkStub = ({ children, href, ...props }) => React.createElement('a', { href, ...props }, children);

  const Header = load('src/components/header.tsx', {
    'next/link': { __esModule: true, default: linkStub },
    'next/navigation': {
      usePathname: () => '/tim-kiem',
      useSearchParams: () => new URLSearchParams(),
    },
    '@/firebase/provider': { useUser: () => ({ user: null }) },
    '@/context/auth-context': { useAuth: () => ({ userData: null }) },
    '@/context/compare-context': { useCompare: () => ({ items: [], viewingCartItems: [], proposalItems: [] }) },
    './user-nav': { __esModule: true, default: () => null },
    './notification-bell': { __esModule: true, default: () => null },
    './district-nav': { __esModule: true, default: () => null },
  }).default;

  const headerHtml = renderToStaticMarkup(React.createElement(Header));
  assert.ok(
    !headerHtml.includes('Sàn văn phòngMặt bằng'),
    'Dropdown label and description must not concatenate without spacing',
  );
  assert.match(headerHtml, /Sàn văn phòng<\/(?:div|p)><(?:div|p)\b[^>]*>Mặt bằng/);

  const forwardedCalls = [];
  const iconStub = (props) => React.createElement('svg', props);
  const iconProxy = new Proxy(
    { __esModule: true },
    { get: (target, prop) => (prop in target ? target[prop] : iconStub) },
  );
  const SearchResults = load('src/components/search-results.tsx', {
    '@/lib/data': {
      getCachedHomeApartments: async () => ({
        apartments: [makeApartmentFixture()],
        totalResults: 1,
        nextCursor: null,
      }),
      getCachedHomeApartmentsPage: async () => ({
        apartments: [],
        totalResults: 0,
        nextCursor: null,
      }),
      getCachedPublishedApartments: async (...args) => {
        forwardedCalls.push(args);
        return {
          apartments: [makeApartmentFixture()],
          totalResults: 1,
          nextCursor: null,
        };
      },
      getCachedPublishedCategoryCounts: async () => ({
        serviced_apartment: 1,
        condo: 0,
        whole_house: 0,
        office: 0,
      }),
    },
    '@/firebase': { auth: {}, db: {}, storage: {}, functions: {}, initializeFirebase: () => ({}) },
    '@/firebase/app': { auth: {}, db: {}, storage: {}, functions: {} },
    '@/firebase/provider': { useUser: () => ({ user: null }) },
    '@/context/auth-context': {
      useAuth: () => ({
        user: null,
        userData: null,
        favoriteIds: [],
        favoritesReady: true,
        loading: false,
      }),
    },
    'next/link': { __esModule: true, default: linkStub },
    'next/navigation': {
      usePathname: () => '/tim-kiem',
      useRouter: () => ({ push: () => {}, replace: () => {} }),
      useSearchParams: () => new URLSearchParams(),
    },
    'next/dynamic': () => () => null,
    '@/components/header': { __esModule: true, default: () => React.createElement('header', null) },
    '@/components/footer': { __esModule: true, default: () => React.createElement('footer', null) },
    '@/components/sort-controls': { __esModule: true, default: stub },
    '@/components/search-sidebar': { __esModule: true, default: stub },
    '@/components/search-mobile-bar': { __esModule: true, default: stub },
    '@/components/search-top-bar': { __esModule: true, default: stub },
    '@/components/search-filter-tags': { __esModule: true, default: stub },
    '@/components/search-pagination': { __esModule: true, default: stub },
    '@/components/custom-request-form': { __esModule: true, default: () => null },
    '@/components/desktop-scroll-top': { __esModule: true, default: () => null },
    'lucide-react': iconProxy,
    '@/components/apartment-card': {
      __esModule: true,
      default: ({ apartment }) => React.createElement('article', null, apartment.title),
    },
  }).default;

  const searchNode = await SearchResults({ searchParams: {} });
  const searchHtml = renderToStaticMarkup(searchNode);
  const h1Count = (searchHtml.match(/<h1\b/g) || []).length;
  assert.equal(h1Count, 1, `SearchResults must render exactly 1 <h1>, found ${h1Count}`);

  await SearchResults({
    searchParams: { available: '1', tags: 'pet_friendly', sort: 'price-asc' },
  });
  assert.equal(forwardedCalls.length, 1, 'Filtered search must route through getCachedPublishedApartments');
  assert.equal(forwardedCalls[0][6], 'price-asc');
  assert.equal(forwardedCalls[0][10], 'now');
  assert.equal(forwardedCalls[0][11], 'pet_friendly');
});

test('Home page.tsx catches data fetch failures with safe fallback', async () => {
  const iconStub = (props) => React.createElement('svg', props);
  const iconProxy = new Proxy(
    { __esModule: true },
    { get: (target, prop) => (prop in target ? target[prop] : iconStub) },
  );
  const Home = load('src/app/(vi)/page.tsx', {
    'next/link': { __esModule: true, default: ({ children, ...p }) => React.createElement('a', p, children) },
    'lucide-react': iconProxy,
    '@/lib/data': {
      HOME_INNER_DISTRICTS: [
        'Đống Đa',
        'Thanh Xuân',
        'Ba Đình',
        'Cầu Giấy',
        'Hai Bà Trưng',
        'Tây Hồ',
        'Hoàn Kiếm',
        'Nam Từ Liêm',
      ],
      getCachedFeaturedHomeApartments: async () => {
        throw new Error('Firestore quota exceeded');
      },
      getCachedFeaturedDistrictStats: async () => {
        throw new Error('Firestore quota exceeded');
      },
    },
    '@/lib/seasonal-theme-server': {
      getSeasonalThemeConfigServer: async () => null,
    },
    '@/lib/seasonal-theme': {
      resolveActiveSeasonalTemplate: () => null,
    },
    '@/components/header': { __esModule: true, default: () => React.createElement('header', null) },
    '@/components/footer': { __esModule: true, default: () => React.createElement('footer', null) },
    '@/components/apartment-card': {
      __esModule: true,
      default: ({ apartment }) => React.createElement('article', null, apartment.title),
    },
    '@/components/hero': {
      __esModule: true,
      default: ({ totalListings }) => React.createElement('div', { 'data-hero-total': String(totalListings) }),
    },
    '@/components/featured-districts': {
      __esModule: true,
      default: ({ stats }) => React.createElement('div', { 'data-districts': stats.map((s) => s.name).join(',') }),
    },
    '@/components/home-verification-section': { __esModule: true, default: () => null },
    '@/components/home-process-reviews-section': { __esModule: true, default: () => null },
    '@/components/home-faq-section': { __esModule: true, default: () => null },
    '@/components/home-zalo-banner': { __esModule: true, default: () => null },
    '@/components/json-ld': { JsonLd: () => null },
    '@/lib/structured-data': { buildHomeFaqJsonLd: () => ({}) },
    '@/components/seasonal-theme-overlay': {
      __esModule: true,
      default: () => null,
      SeasonalTopBanner: () => null,
    },
    '@/components/desktop-scroll-top': { __esModule: true, default: () => null },
    '@/app/about/page': { __esModule: true, default: () => null },
  }).default;

  const homeNode = await Home();
  const homeHtml = renderToStaticMarkup(homeNode);
  assert.match(homeHtml, /Hiện đang cập nhật danh sách căn hộ nổi bật/);
  assert.match(homeHtml, /data-hero-total="0"/);
  assert.match(homeHtml, /Đống Đa,Thanh Xuân,Ba Đình,Cầu Giấy,Hai Bà Trưng,Tây Hồ,Hoàn Kiếm,Nam Từ Liêm/);
});

test('getApartments filters availability and tags independently of sortBy; getCachedHomeApartments returns compact payloads; getRelatedApartments prefers non-rented', async () => {
  const mockApartments = [
    makeApartmentFixture({
      id: 'apt-avail-cheap',
      district: 'Tây Hồ',
      price: 7,
      status: 'available',
      tags: ['pet_friendly'],
      roomType: '1n1k',
    }),
    makeApartmentFixture({
      id: 'apt-avail-expensive-lake',
      district: 'Tây Hồ',
      price: 15,
      status: 'available',
      tags: ['pet_friendly', 'lake_view'],
      roomType: '1n1k',
    }),
    makeApartmentFixture({
      id: 'apt-rented-mid',
      district: 'Tây Hồ',
      price: 9,
      status: 'rented',
      tags: ['pet_friendly', 'lake_view'],
      roomType: '1n1k',
    }),
    makeApartmentFixture({
      id: 'apt-unconfirmed',
      district: 'Tây Hồ',
      price: 8,
      status: 'available',
      manualUnconfirmed: true,
      tags: ['lake_view'],
      roomType: '1n1k',
    }),
  ];

  const evaluateQuery = (q) => {
    let rows = mockApartments.map((doc) => ({ id: doc.id, data: () => ({ ...doc }), exists: () => true }));
    const constraints = q.constraints || [];
    for (const c of constraints) {
      if (c.type === 'where') {
        rows = rows.filter((snap) => {
          const val = snap.data()[c.field];
          if (c.op === '==') return val === c.val;
          if (c.op === 'in') return Array.isArray(c.val) && c.val.includes(val);
          if (c.op === '>=') return val >= c.val;
          if (c.op === '<=') return val <= c.val;
          if (c.op === 'array-contains') return Array.isArray(val) && val.includes(c.val);
          return true;
        });
      }
    }
    for (const c of constraints) {
      if (c.type === 'orderBy') {
        rows.sort((a, b) => {
          const av = c.field === 'createdAt' ? (a.data().createdAt?.seconds ?? 0) : (a.data()[c.field] ?? 0);
          const bv = c.field === 'createdAt' ? (b.data().createdAt?.seconds ?? 0) : (b.data()[c.field] ?? 0);
          return c.dir === 'asc' ? av - bv : bv - av;
        });
      }
    }
    for (const c of constraints) {
      if (c.type === 'limit') rows = rows.slice(0, c.n);
    }
    return rows;
  };

  const makeAdminQuery = (filters = [], limitNum = null) => {
    const run = () => {
      let rows = mockApartments.map((doc) => ({
        id: doc.id,
        exists: true,
        data: () => ({ ...doc }),
      }));
      for (const f of filters) {
        rows = rows.filter((snap) => {
          const val = snap.data()[f.field];
          if (f.op === '==') return val === f.val;
          if (f.op === 'in') return Array.isArray(f.val) && f.val.includes(val);
          return true;
        });
      }
      if (typeof limitNum === 'number') {
        rows = rows.slice(0, limitNum);
      }
      return rows;
    };
    return {
      where: (field, op, val) => makeAdminQuery([...filters, { field, op, val }], limitNum),
      limit: (n) => makeAdminQuery(filters, n),
      count: () => ({
        get: async () => ({ data: () => ({ count: run().length }) }),
      }),
      get: async () => {
        const docs = run();
        return { size: docs.length, docs, forEach: (cb) => docs.forEach(cb) };
      },
    };
  };

  const dataModule = load('src/lib/data.ts', {
    'next/cache': { unstable_cache: (fn) => fn },
    '@/firebase/server-init': { firestore: {} },
    '@/firebase/admin-init': {
      adminDb: {
        collection: (name) => {
          if (name === 'apartments') return makeAdminQuery();
          return {
            where: () => ({ limit: () => ({ get: async () => ({ size: 0, docs: [], forEach: () => {} }) }) }),
            get: async () => ({ size: 0, docs: [], forEach: () => {} }),
          };
        },
        collectionGroup: () => ({
          get: async () => ({ size: 0, docs: [], forEach: () => {} }),
        }),
      },
    },
    'firebase/firestore': {
      collection: (_db, name) => ({ type: 'collection', collectionName: name, constraints: [] }),
      doc: (_db, name, id) => ({ type: 'doc', collectionName: name, id }),
      query: (base, ...constraints) => ({
        type: 'query',
        collectionName: base.collectionName,
        constraints: [...(base.constraints || []), ...constraints],
      }),
      where: (field, op, val) => ({ type: 'where', field, op, val }),
      orderBy: (field, dir) => ({ type: 'orderBy', field, dir }),
      limit: (n) => ({ type: 'limit', n }),
      startAfter: (snap) => ({ type: 'startAfter', snap }),
      endBefore: (snap) => ({ type: 'endBefore', snap }),
      limitToLast: (n) => ({ type: 'limitToLast', n }),
      getDocs: async (q) => {
        const docs = evaluateQuery(q);
        return { docs, size: docs.length, forEach: (cb) => docs.forEach(cb) };
      },
      getDoc: async (ref) => {
        const found = mockApartments.find((d) => d.id === ref.id);
        return { exists: () => Boolean(found), id: ref.id, data: () => (found ? { ...found } : undefined) };
      },
      getCountFromServer: async (q) => ({ data: () => ({ count: evaluateQuery(q).length }) }),
      Timestamp: { now: () => ({ seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 }) },
      addDoc: async () => ({}),
      updateDoc: async () => ({}),
      deleteDoc: async () => ({}),
      setDoc: async () => ({}),
      arrayUnion: (...args) => args,
      arrayRemove: (...args) => args,
    },
  });

  const availAsc = await dataModule.getApartments({
    availability: 'available',
    sortBy: 'price-asc',
  });
  assert.deepEqual(
    availAsc.apartments.map((a) => a.id),
    ['apt-avail-cheap', 'apt-avail-expensive-lake'],
  );

  const petLakeDesc = await dataModule.getApartments({
    tags: 'pet_friendly,lake_view',
    sortBy: 'price-desc',
  });
  assert.deepEqual(
    petLakeDesc.apartments.map((a) => a.id),
    ['apt-avail-expensive-lake', 'apt-rented-mid'],
  );

  const bothFiltered = await dataModule.getApartments({
    availability: 'available',
    tags: 'pet_friendly,lake_view',
    sortBy: 'newest',
  });
  assert.deepEqual(
    bothFiltered.apartments.map((a) => a.id),
    ['apt-avail-expensive-lake'],
  );

  const cachedHome = await dataModule.getCachedHomeApartments();
  assert.ok(cachedHome.apartments.length > 0);
  for (const card of cachedHome.apartments) {
    assert.ok(!('sourceCode' in card), 'Cached home card must omit sourceCode');
    assert.ok(!('commission' in card), 'Cached home card must omit commission');
    assert.ok(!('address' in card), 'Cached home card must omit address');
    assert.ok(!('landlordPhoneNumber' in card), 'Cached home card must omit landlordPhoneNumber');
  }

  const related = await dataModule.getRelatedApartments(
    makeApartmentFixture({
      id: 'apt-current-rented',
      district: 'Tây Hồ',
      price: 9,
      status: 'rented',
      roomType: '1n1k',
    }),
  );
  assert.ok(related.length >= 2);
  assert.ok(
    related.every((a) => a.id !== 'apt-rented-mid') ||
      related[related.length - 1].id === 'apt-rented-mid',
    'Rented units must be excluded or ranked after non-rented alternatives',
  );
  assert.notEqual(related[0].status, 'rented');
});
