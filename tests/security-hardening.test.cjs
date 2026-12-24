const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

class MockNextResponse extends Response {
  static json(body, options = {}) {
    return new MockNextResponse(JSON.stringify(body), {
      status: options.status || 200,
      headers: { 'content-type': 'application/json' },
    });
  }
}

function createHarness(initial = {}) {
  const records = new Map(Object.entries(initial));
  const snap = (docPath) => ({
    id: docPath.split('/').at(-1),
    path: docPath,
    exists: records.has(docPath),
    data: () => records.get(docPath),
  });

  const makeDocRef = (docPath) => ({
    path: docPath,
    id: docPath.split('/').at(-1),
    get: async () => snap(docPath),
    create: async (data) => {
      if (records.has(docPath)) {
        const err = new Error(`ALREADY_EXISTS: ${docPath}`);
        err.code = 6;
        throw err;
      }
      records.set(docPath, data);
    },
    set: async (data, opts) => {
      records.set(
        docPath,
        opts?.merge && records.has(docPath) ? { ...records.get(docPath), ...data } : data,
      );
    },
    update: async (patch) => {
      records.set(docPath, { ...(records.get(docPath) || {}), ...patch });
    },
  });

  const adminDb = {
    records,
    doc: makeDocRef,
    collection: (prefix) => ({
      where: () => ({ limit: () => ({ get: async () => ({ docs: [], size: 0 }) }) }),
      doc: (id) => makeDocRef(`${prefix}/${id}`),
    }),
    getAll: async (...refs) => Promise.all(refs.map((r) => snap(r.path))),
    runTransaction: async (cb) =>
      cb({
        get: async (ref) => snap(ref.path),
        create: (ref, data) => {
          if (records.has(ref.path)) throw new Error('ALREADY_EXISTS');
          records.set(ref.path, data);
        },
        set: (ref, data, opts) => {
          records.set(
            ref.path,
            opts?.merge && records.has(ref.path)
              ? { ...records.get(ref.path), ...data }
              : data,
          );
        },
        update: (ref, patch) => {
          records.set(ref.path, { ...(records.get(ref.path) || {}), ...patch });
        },
      }),
  };

  const adminAuth = {
    verifyIdToken: async (token) => {
      if (!token || token === 'bad-token') throw new Error('Invalid token');
      return { uid: token, email: `${token}@hanoiresidences.test` };
    },
  };

  return { records, adminDb, adminAuth };
}

test('api/download-image enforces HTTPS, allowlist, credentials, redirect=error, image/* MIME, and 15MB limit', async () => {
  const { GET } = load('src/app/api/download-image/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
  });

  const originalFetch = globalThis.fetch;
  let fetchMode = 'valid';
  let lastFetchInit = null;

  globalThis.fetch = async (_url, init) => {
    lastFetchInit = init;
    if (fetchMode === 'non_image') {
      return new Response('<html>not image</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    if (fetchMode === 'oversized_header') {
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          'content-type': 'image/jpeg',
          'content-length': String(15 * 1024 * 1024 + 1),
        },
      });
    }
    if (fetchMode === 'oversized_stream') {
      const bigChunk = new Uint8Array(15 * 1024 * 1024 + 10);
      return new Response(bigChunk, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    }
    return new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
      status: 200,
      headers: { 'content-type': 'image/jpeg' },
    });
  };

  try {
    const httpRes = await GET(
      new Request('https://app.test/api/download-image?url=' + encodeURIComponent('http://firebasestorage.googleapis.com/a.jpg')),
    );
    assert.equal(httpRes.status, 400);

    const hostRes = await GET(
      new Request('https://app.test/api/download-image?url=' + encodeURIComponent('https://evil.example.com/a.jpg')),
    );
    assert.equal(hostRes.status, 403);

    const credRes = await GET(
      new Request('https://app.test/api/download-image?url=' + encodeURIComponent('https://user:pass@firebasestorage.googleapis.com/a.jpg')),
    );
    assert.equal(credRes.status, 400);

    fetchMode = 'non_image';
    const mimeRes = await GET(
      new Request('https://app.test/api/download-image?url=' + encodeURIComponent('https://firebasestorage.googleapis.com/v0/b/demo/o/file.html')),
    );
    assert.equal(mimeRes.status, 400);
    assert.equal(lastFetchInit?.redirect, 'error');

    fetchMode = 'oversized_header';
    const bigHeaderRes = await GET(
      new Request('https://app.test/api/download-image?url=' + encodeURIComponent('https://firebasestorage.googleapis.com/v0/b/demo/o/big.jpg')),
    );
    assert.equal(bigHeaderRes.status, 413);

    fetchMode = 'oversized_stream';
    const bigStreamRes = await GET(
      new Request('https://app.test/api/download-image?url=' + encodeURIComponent('https://storage.googleapis.com/demo/big.jpg')),
    );
    assert.equal(bigStreamRes.status, 413);

    fetchMode = 'valid';
    const okRes = await GET(
      new Request('https://app.test/api/download-image?url=' + encodeURIComponent('https://firebasestorage.googleapis.com/v0/b/demo/o/ok.jpg') + '&filename=photo.jpg'),
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(okRes.headers.get('content-disposition'), 'attachment; filename="photo.jpg"');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('api/revalidate rejects missing/wrong secret (401) and accepts x-revalidate-secret or admin Bearer token', async () => {
  const prevSecret = process.env.REVALIDATE_SECRET;
  process.env.REVALIDATE_SECRET = 'super-secret-revalidate-key';
  const harness = createHarness({
    'users/admin1': { role: 'admin' },
    'users/user1': { role: 'user' },
  });
  const revalidated = [];

  try {
    const { POST } = load('src/app/api/revalidate/route.ts', {
      'next/server': { NextResponse: MockNextResponse },
      '@/firebase/admin-init': { adminDb: harness.adminDb, adminAuth: harness.adminAuth },
      '@/lib/apartment-cache': {
        revalidateApartmentListings: async (ids) => {
          revalidated.push(ids);
        },
      },
    });

    const missingRes = await POST(new Request('https://app.test/api/revalidate', { method: 'POST', body: '{}' }));
    assert.equal(missingRes.status, 401);

    const wrongSecretRes = await POST(
      new Request('https://app.test/api/revalidate', {
        method: 'POST',
        headers: { 'x-revalidate-secret': 'wrong-secret' },
        body: '{}',
      }),
    );
    assert.equal(wrongSecretRes.status, 401);

    const nonAdminBearerRes = await POST(
      new Request('https://app.test/api/revalidate', {
        method: 'POST',
        headers: { authorization: 'Bearer user1' },
        body: '{}',
      }),
    );
    assert.equal(nonAdminBearerRes.status, 403);

    const validSecretRes = await POST(
      new Request('https://app.test/api/revalidate', {
        method: 'POST',
        headers: { 'x-revalidate-secret': 'super-secret-revalidate-key' },
        body: JSON.stringify({ apartmentIds: ['apt-1'] }),
      }),
    );
    assert.equal(validSecretRes.status, 200);

    const validAdminRes = await POST(
      new Request('https://app.test/api/revalidate', {
        method: 'POST',
        headers: { authorization: 'Bearer admin1' },
        body: JSON.stringify({ apartmentId: 'apt-2' }),
      }),
    );
    assert.equal(validAdminRes.status, 200);
    assert.deepEqual(revalidated, [['apt-1'], ['apt-2']]);
  } finally {
    if (prevSecret === undefined) delete process.env.REVALIDATE_SECRET;
    else process.env.REVALIDATE_SECRET = prevSecret;
  }
});

test('api/telegram/event rejects anonymous (401), accepts internal secret or actor, and deduplicates registrations via telegram_event_dedup', async () => {
  const prevSecret = process.env.TELEGRAM_INTERNAL_SECRET;
  process.env.TELEGRAM_INTERNAL_SECRET = 'internal-tg-secret';
  const harness = createHarness({
    'users/ctv_pending': {
      role: 'user',
      displayName: 'Pending CTV',
      email: 'ctv@test.local',
      phoneNumber: '0912345678',
      requestStatus: 'pending',
    },
    'users/admin1': { role: 'admin', displayName: 'Admin One' },
    'user_bookings/bk1': { apartmentId: 'apt1', apartmentCode: 'HR-01', name: 'Guest', phone: '0911112222', dateTime: '2026-12-25T10:00' },
  });
  const ctvAlerts = [];
  const rescheduleAlerts = [];

  try {
    const { POST } = load('src/app/api/telegram/event/route.ts', {
      'next/server': { NextResponse: MockNextResponse },
      'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts' } },
      '@/firebase/admin-init': { adminDb: harness.adminDb, adminAuth: harness.adminAuth },
      '@/lib/telegram-bot': {
        lookupApartmentRawInfo: async () => null,
        notifyTelegramSafe: async (fn) => fn(),
        notifyTelegramCtvApplication: async (p) => ctvAlerts.push(p),
        notifyTelegramPartnerApplication: async () => {},
        notifyTelegramBookingChanged: async (p) => rescheduleAlerts.push(p),
        notifyTelegramViewingBooking: async () => {},
      },
    });

    // Anonymous -> 401
    const anonRes = await POST(
      new Request('https://app.test/api/telegram/event', {
        method: 'POST',
        body: JSON.stringify({ event: 'ctv_register' }),
      }),
    );
    assert.equal(anonRes.status, 401);

    // Authenticated actor -> ctv_register creates dedup doc once and deduplicates repeat
    const firstReg = await POST(
      new Request('https://app.test/api/telegram/event', {
        method: 'POST',
        headers: { authorization: 'Bearer ctv_pending' },
        body: JSON.stringify({ event: 'ctv_register' }),
      }),
    );
    assert.equal(firstReg.status, 200);
    assert.equal(ctvAlerts.length, 1);
    assert.ok(harness.records.has('telegram_event_dedup/ctv_pending_ctv_register'));

    const dupReg = await POST(
      new Request('https://app.test/api/telegram/event', {
        method: 'POST',
        headers: { authorization: 'Bearer ctv_pending' },
        body: JSON.stringify({ event: 'ctv_register' }),
      }),
    );
    assert.equal(dupReg.status, 200);
    assert.equal((await dupReg.json()).deduplicated, true);
    assert.equal(ctvAlerts.length, 1);

    // Internal secret header accepted without Bearer token
    const internalRes = await POST(
      new Request('https://app.test/api/telegram/event', {
        method: 'POST',
        headers: { 'x-internal-telegram-secret': 'internal-tg-secret' },
        body: JSON.stringify({
          event: 'booking_rescheduled',
          collection: 'user_bookings',
          bookingId: 'bk1',
          previousDateTime: '2026-12-24T10:00',
        }),
      }),
    );
    assert.equal(internalRes.status, 200);
    assert.equal(rescheduleAlerts.length, 1);
  } finally {
    if (prevSecret === undefined) delete process.env.TELEGRAM_INTERNAL_SECRET;
    else process.env.TELEGRAM_INTERNAL_SECRET = prevSecret;
  }
});

test('api/proposals uses 18-hex-char IDs; api/proposals/[id] GET strips PII and PATCH enforces strict staff separation', async () => {
  const harness = createHarness({
    'users/ctv1': { role: 'collaborator', displayName: 'CTV One' },
    'users/user1': { role: 'user', displayName: 'Normal User' },
    'apartments/apt1': {
      submissionStatus: 'published',
      status: 'available',
      publicNumber: 77,
      title: 'Studio Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị',
      address: 'Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị',
      landlordPhoneNumber: '0912345678',
      contactPhone: '0987654321',
      sourceCode: 'SECRET-SRC-77',
      commission: '50%/12th',
      adminNotes: 'Ghi chú mật',
      district: 'Hoàng Mai',
      price: 8.5,
      area: 35,
      details: 'Phòng đẹp\nSĐT: 0912345678\nHoa hồng: 50%/12th',
      aiContent: {
        seoTitle: 'Studio Giáp Nhị',
        description: 'Mô tả sạch\nMã nguồn: SECRET-SRC-77\nSĐT: 0912345678',
        highlights: ['Full đồ'],
      },
      imageUrls: ['https://firebasestorage.googleapis.com/v0/b/demo/o/1.jpg'],
    },
    'proposals/DX-0123456789ABCDEF01': {
      id: 'DX-0123456789ABCDEF01',
      title: 'Đề xuất cho khách',
      customerName: 'Khách A',
      note: 'Ghi chú khách',
      internalNote: 'Ghi chú nội bộ KHÔNG được lộ',
      advisorUid: 'ctv1',
      advisorName: 'CTV One',
      advisorEmail: 'secret-advisor@test.local',
      advisorPhone: '0909000111',
      hideDetailedAddress: true,
      apartmentIds: ['apt1'],
      status: 'active',
      workflowStatus: 'sent',
      viewCount: 0,
    },
  });

  const proposalsRoute = load('src/app/api/proposals/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    '@/firebase/admin-init': { adminDb: harness.adminDb, adminAuth: harness.adminAuth },
  });

  const createRes = await proposalsRoute.POST(
    new Request('https://app.test/api/proposals', {
      method: 'POST',
      headers: { authorization: 'Bearer ctv1' },
      body: JSON.stringify({
        customerName: 'Anh Nam',
        apartmentIds: ['apt1'],
        advisorName: 'CTV One',
      }),
    }),
  );
  assert.equal(createRes.status, 200);
  const created = await createRes.json();
  assert.match(created.id, /^DX-[0-9A-F]{18}$/);

  const proposalIdRoute = load('src/app/api/proposals/[id]/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts', increment: (n) => n } },
    '@/firebase/admin-init': { adminDb: harness.adminDb, adminAuth: harness.adminAuth },
    '@/lib/telegram-bot': {
      buildApartmentRawInfo: (id, apt) => ({ id, title: apt.title }),
      notifyTelegramProposalConfirmed: async () => {},
      notifyTelegramSafe: async () => {},
    },
  });

  // GET strips all internal/PII fields
  const getRes = await proposalIdRoute.GET(
    new Request('https://app.test/api/proposals/DX-0123456789ABCDEF01'),
    { params: Promise.resolve({ id: 'DX-0123456789ABCDEF01' }) },
  );
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  const serialized = JSON.stringify(getBody);
  for (const secret of ['SECRET-SRC-77', '0912345678', '0987654321', '50%/12th', 'Ghi chú mật', 'Ghi chú nội bộ', 'secret-advisor@test.local', '213/29']) {
    assert.ok(!serialized.includes(secret), `GET /api/proposals/[id] leaked sensitive token: ${secret}`);
  }
  assert.equal('internalNote' in getBody.proposal, false);
  assert.equal('sourceCode' in getBody.apartments[0], false);
  assert.equal('address' in getBody.apartments[0], false);
  assert.equal('commission' in getBody.apartments[0], false);

  // Non-staff / anonymous PATCH with any staff field or unknown key -> 403
  const forbiddenPayloads = [
    { action: 'archive' },
    { action: 'activate' },
    { action: 'update', title: 'Hacked' },
    { action: 'select', clientSelectedIds: ['apt1'], clientPhone: '0912345678', title: 'Injected' },
    { action: 'select', clientSelectedIds: ['apt1'], clientPhone: '0912345678', note: 'Injected' },
    { action: 'select', clientSelectedIds: ['apt1'], clientPhone: '0912345678', internalNote: 'Injected' },
    { action: 'select', clientSelectedIds: ['apt1'], clientPhone: '0912345678', workflowStatus: 'closed' },
    { action: 'select', clientSelectedIds: ['apt1'], clientPhone: '0912345678', apartmentIds: ['apt1'] },
    { action: 'select', clientSelectedIds: ['apt1'], clientPhone: '0912345678', unknownExtra: true },
  ];

  for (const payload of forbiddenPayloads) {
    const anonPatch = await proposalIdRoute.PATCH(
      new Request('https://app.test/api/proposals/DX-0123456789ABCDEF01', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ id: 'DX-0123456789ABCDEF01' }) },
    );
    assert.equal(anonPatch.status, 403, `Anonymous PATCH must return 403 for ${JSON.stringify(payload)}`);

    const userPatch = await proposalIdRoute.PATCH(
      new Request('https://app.test/api/proposals/DX-0123456789ABCDEF01', {
        method: 'PATCH',
        headers: { authorization: 'Bearer user1' },
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ id: 'DX-0123456789ABCDEF01' }) },
    );
    assert.equal(userPatch.status, 403, `Non-staff user PATCH must return 403 for ${JSON.stringify(payload)}`);
  }
});

test('internal routes have noindex/nofollow metadata, excluded from sitemap.ts, and disallowed in robots.ts without leaking ADMIN_PATH', async () => {
  const prevSecretAdmin = process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH;
  process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH = 'secret-admin-portal-99';

  try {
    const { ADMIN_PATH } = load('src/lib/constants.ts');
    assert.equal(ADMIN_PATH, 'secret-admin-portal-99');

    const huongDanLayout = load('src/app/huong-dan-cong-viec/layout.tsx');
    assert.deepEqual(huongDanLayout.metadata.robots, { index: false, follow: false });

    const adminLayout = load('src/app/[adminPath]/layout.tsx', {
      'next/navigation': { notFound: () => { throw new Error('NOT_FOUND'); } },
      './admin-layout-client': { __esModule: true, default: () => null },
    });
    assert.deepEqual(adminLayout.metadata.robots, { index: false, follow: false });

    const robotsFn = load('src/app/robots.ts').default;
    const robotsObj = robotsFn();
    const robotsSerialized = JSON.stringify(robotsObj);
    assert.ok(!robotsSerialized.includes(ADMIN_PATH), 'robots.ts must NOT leak secret ADMIN_PATH');
    for (const rule of robotsObj.rules) {
      assert.ok(rule.disallow.includes('/huong-dan-cong-viec'), 'robots.ts must disallow /huong-dan-cong-viec');
      assert.ok(rule.disallow.includes('/de-xuat/'), 'robots.ts must disallow /de-xuat/');
    }

    const sitemapFn = load('src/app/sitemap.ts', {
      '@/lib/apartment-snapshot': {
        loadPublicApartmentsIndex: async () => ({
          schemaVersion: 1,
          generatedAt: 0,
          count: 0,
          items: [],
        }),
      },
      '@/firebase/server-init': { firestore: {} },
      'firebase/firestore': {
        collection: () => ({}),
        query: () => ({}),
        where: () => ({}),
        startAfter: () => ({}),
        limit: () => ({}),
        getDocs: async () => ({ docs: [] }),
      },
    }).default;
    const entries = await sitemapFn();
    assert.ok(
      entries.every((e) => !e.url.includes('/huong-dan-cong-viec')),
      'sitemap.ts must exclude /huong-dan-cong-viec',
    );
  } finally {
    if (prevSecretAdmin === undefined) delete process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH;
    else process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH = prevSecretAdmin;
  }
});
