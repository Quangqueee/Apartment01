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

    const huongDanLayout = load('src/app/(vi)/huong-dan-cong-viec/layout.tsx');
    assert.deepEqual(huongDanLayout.metadata.robots, { index: false, follow: false });

    const adminLayout = load('src/app/(vi)/[adminPath]/layout.tsx', {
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

test('api/download-image streams incrementally, handles empty body, enforces 15MB mid-stream cutoff, and cleans up on cancel/abort', async () => {
  const { GET } = load('src/app/api/download-image/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
  });

  const originalFetch = globalThis.fetch;
  try {
    // 1. Multi-chunk valid image streams incrementally without pre-buffering all chunks
    let pulledCount = 0;
    let upstreamSignal = null;
    globalThis.fetch = async (_url, init) => {
      upstreamSignal = init?.signal ?? null;
      const chunks = [
        new Uint8Array([0xff, 0xd8, 0xff]),
        new Uint8Array([0xe0, 0x00, 0x10]),
        new Uint8Array([0x4a, 0x46, 0x49, 0x46]),
      ];
      const stream = new ReadableStream({
        pull(controller) {
          if (pulledCount < chunks.length) {
            controller.enqueue(chunks[pulledCount]);
            pulledCount += 1;
          } else {
            controller.close();
          }
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    };

    const okRes = await GET(
      new Request(
        'https://app.test/api/download-image?url=' +
          encodeURIComponent('https://firebasestorage.googleapis.com/v0/b/demo/o/stream.jpg') +
          '&filename=stream.jpg',
      ),
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('cache-control'), 'public, max-age=86400, s-maxage=86400');
    assert.equal(okRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(okRes.headers.get('content-disposition'), 'attachment; filename="stream.jpg"');
    // Only the first chunk (plus at most 1 pre-pulled by ReadableStream HWM) was touched before body consumption
    assert.ok(pulledCount < 3, `Expected incremental streaming, but pulled ${pulledCount} chunks upfront`);
    const streamedBytes = new Uint8Array(await okRes.arrayBuffer());
    assert.deepEqual(Array.from(streamedBytes), [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    assert.equal(upstreamSignal?.aborted, false);

    // 2. Empty 0-byte body (first.done === true) succeeds safely without runtime error
    globalThis.fetch = async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.close();
          },
        }),
        {
          status: 200,
          headers: { 'content-type': 'image/png' },
        },
      );
    const emptyRes = await GET(
      new Request(
        'https://app.test/api/download-image?url=' +
          encodeURIComponent('https://firebasestorage.googleapis.com/v0/b/demo/o/empty.png'),
      ),
    );
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.headers.get('cache-control'), 'public, max-age=86400, s-maxage=86400');
    assert.equal((await emptyRes.arrayBuffer()).byteLength, 0);

    // 3. Oversized first chunk without Content-Length returns 413 + private, no-store and aborts upstream
    let oversizedFirstCancelled = false;
    let oversizedFirstSignal = null;
    globalThis.fetch = async (_url, init) => {
      oversizedFirstSignal = init?.signal ?? null;
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(15 * 1024 * 1024 + 1));
        },
        cancel() {
          oversizedFirstCancelled = true;
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    };
    const bigFirstRes = await GET(
      new Request(
        'https://app.test/api/download-image?url=' +
          encodeURIComponent('https://storage.googleapis.com/demo/big-first.jpg'),
      ),
    );
    assert.equal(bigFirstRes.status, 413);
    assert.equal(bigFirstRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(oversizedFirstCancelled, true);
    assert.equal(oversizedFirstSignal?.aborted, true);

    // 4. Multi-chunk stream crossing >15MB mid-stream cancels upstream, aborts signal, and errors downstream
    let midStreamCancelled = false;
    let midStreamSignal = null;
    let midChunkIdx = 0;
    const chunk6MB = new Uint8Array(6 * 1024 * 1024);
    globalThis.fetch = async (_url, init) => {
      midStreamSignal = init?.signal ?? null;
      const stream = new ReadableStream({
        pull(controller) {
          midChunkIdx += 1;
          controller.enqueue(chunk6MB);
        },
        cancel() {
          midStreamCancelled = true;
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    };
    const midRes = await GET(
      new Request(
        'https://app.test/api/download-image?url=' +
          encodeURIComponent('https://storage.googleapis.com/demo/big-mid.jpg'),
      ),
    );
    assert.equal(midRes.status, 200);
    await assert.rejects(() => midRes.arrayBuffer(), /15MB/);
    assert.equal(midStreamCancelled, true);
    assert.equal(midStreamSignal?.aborted, true);
    assert.ok(midChunkIdx <= 4, `Expected stream cutoff around 3rd chunk (18MB), got ${midChunkIdx}`);

    // 5. Client canceling downstream body cancels upstream reader and aborts upstream fetch signal
    let cancelUpstreamCalled = false;
    let cancelSignal = null;
    globalThis.fetch = async (_url, init) => {
      cancelSignal = init?.signal ?? null;
      let sent = 0;
      const stream = new ReadableStream({
        pull(controller) {
          sent += 1;
          if (sent <= 10) controller.enqueue(new Uint8Array([1, 2, 3, 4]));
          else controller.close();
        },
        cancel() {
          cancelUpstreamCalled = true;
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    };
    const cancelRes = await GET(
      new Request(
        'https://app.test/api/download-image?url=' +
          encodeURIComponent('https://firebasestorage.googleapis.com/v0/b/demo/o/cancel.jpg'),
      ),
    );
    assert.equal(cancelRes.status, 200);
    await cancelRes.body.cancel('client-abort');
    assert.equal(cancelUpstreamCalled, true);
    assert.equal(cancelSignal?.aborted, true);

    // 6. Request AbortSignal mid-stream propagates abort & cancels upstream
    let abortUpstreamCalled = false;
    let abortSignal = null;
    const reqController = new AbortController();
    globalThis.fetch = async (_url, init) => {
      abortSignal = init?.signal ?? null;
      let count = 0;
      const stream = new ReadableStream({
        pull(controller) {
          count += 1;
          if (count === 1) {
            controller.enqueue(new Uint8Array([0xff, 0xd8]));
            return;
          }
          return new Promise(() => {});
        },
        cancel() {
          abortUpstreamCalled = true;
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    };
    const abortRes = await GET(
      new Request(
        'https://app.test/api/download-image?url=' +
          encodeURIComponent('https://firebasestorage.googleapis.com/v0/b/demo/o/slow.jpg'),
        { signal: reqController.signal },
      ),
    );
    assert.equal(abortRes.status, 200);
    const bodyReader = abortRes.body.getReader();
    const firstPart = await bodyReader.read();
    assert.equal(firstPart.done, false);
    const pendingSecond = bodyReader.read();
    reqController.abort(new Error('client-navigated-away'));
    await assert.rejects(() => pendingSecond);
    assert.equal(abortUpstreamCalled, true);
    assert.equal(abortSignal?.aborted, true);

    // 7. 4xx error keeps private, no-store
    const forbiddenRes = await GET(
      new Request(
        'https://app.test/api/download-image?url=' + encodeURIComponent('https://evil.example.com/a.jpg'),
      ),
    );
    assert.equal(forbiddenRes.status, 403);
    assert.equal(forbiddenRes.headers.get('cache-control'), 'private, no-store');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('api/internal/apartments/[id]/owner-phone always sets Vary: Authorization and Cache-Control: private, no-store on 200, 400, 401, and 403', async () => {
  class HeaderAwareNextResponse extends Response {
    static json(body, options = {}) {
      const headers = new Headers(options.headers || {});
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
      return new HeaderAwareNextResponse(JSON.stringify(body), {
        status: options.status || 200,
        headers,
      });
    }
  }

  const harness = createHarness({
    'users/admin1': { role: 'admin' },
    'users/ctv1': { role: 'collaborator' },
    'apartments/apt_001': { title: 'Studio Tay Ho', submissionStatus: 'published' },
    'apartments/apt_001/private/contact': {
      landlordPhoneNumber: '0912345678',
      ownerName: 'Anh Minh',
    },
  });
  harness.adminDb.getAll = async (...refs) => Promise.all(refs.map((r) => r.get()));

  const { GET } = load('src/app/api/internal/apartments/[id]/owner-phone/route.ts', {
    'next/server': { NextResponse: HeaderAwareNextResponse },
    '@/firebase/admin-init': { adminDb: harness.adminDb, adminAuth: harness.adminAuth },
  });

  // 401 unauthenticated (via authErrorResponse)
  const unauthRes = await GET(
    new Request('https://app.test/api/internal/apartments/apt_001/owner-phone'),
    { params: Promise.resolve({ id: 'apt_001' }) },
  );
  assert.equal(unauthRes.status, 401);
  assert.equal(unauthRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(unauthRes.headers.get('vary'), 'Authorization');

  // 403 forbidden role (via authErrorResponse)
  const forbiddenRes = await GET(
    new Request('https://app.test/api/internal/apartments/apt_001/owner-phone', {
      headers: { authorization: 'Bearer ctv1' },
    }),
    { params: Promise.resolve({ id: 'apt_001' }) },
  );
  assert.equal(forbiddenRes.status, 403);
  assert.equal(forbiddenRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(forbiddenRes.headers.get('vary'), 'Authorization');

  // 400 invalid apartment ID
  const badIdRes = await GET(
    new Request('https://app.test/api/internal/apartments/!!/owner-phone', {
      headers: { authorization: 'Bearer admin1' },
    }),
    { params: Promise.resolve({ id: '!!' }) },
  );
  assert.equal(badIdRes.status, 400);
  assert.equal(badIdRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(badIdRes.headers.get('vary'), 'Authorization');

  // 200 valid admin response
  const okRes = await GET(
    new Request('https://app.test/api/internal/apartments/apt_001/owner-phone', {
      headers: { authorization: 'Bearer admin1' },
    }),
    { params: Promise.resolve({ id: 'apt_001' }) },
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(okRes.headers.get('vary'), 'Authorization');
  const data = await okRes.json();
  assert.deepEqual(data.phones, ['0912345678']);
  assert.equal(data.ownerName, 'Anh Minh');
});

test('server-auth authErrorResponse always attaches Cache-Control: private, no-store and Vary: Authorization and merges extra headers', async () => {
  class HeaderAwareNextResponse extends Response {
    static json(body, options = {}) {
      const headers = new Headers(options.headers || {});
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
      return new HeaderAwareNextResponse(JSON.stringify(body), {
        status: options.status || 200,
        headers,
      });
    }
  }

  const harness = createHarness();
  const { ServerAuthError, authErrorResponse } = load('src/lib/server-auth.ts', {
    'next/server': { NextResponse: HeaderAwareNextResponse },
    '@/firebase/admin-init': { adminDb: harness.adminDb, adminAuth: harness.adminAuth },
  });

  const res401 = authErrorResponse(new ServerAuthError(401, 'Unauthorized'));
  assert.equal(res401.status, 401);
  assert.equal(res401.headers.get('cache-control'), 'private, no-store');
  assert.equal(res401.headers.get('vary'), 'Authorization');

  const res403 = authErrorResponse(new ServerAuthError(403, 'Forbidden'), {
    Vary: 'x-cron-secret',
    'Cache-Control': 'public, max-age=60',
    'X-Custom': '1',
  });
  assert.equal(res403.status, 403);
  assert.equal(res403.headers.get('cache-control'), 'private, no-store');
  assert.ok(res403.headers.get('vary').includes('Authorization'));
  assert.ok(res403.headers.get('vary').includes('x-cron-secret'));
  assert.equal(res403.headers.get('x-custom'), '1');
});

test('authenticated/internal API routes enforce Cache-Control: private, no-store and Vary: Authorization across success and 401/403/500 branches', async () => {
  class HeaderAwareNextResponse extends Response {
    static json(body, options = {}) {
      const headers = new Headers(options.headers || {});
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
      return new HeaderAwareNextResponse(JSON.stringify(body), {
        status: options.status || 200,
        headers,
      });
    }
  }

  function assertNoStoreVary(res, expectedVaryToken, label) {
    assert.equal(
      res.headers.get('cache-control'),
      'private, no-store',
      `${label}: expected Cache-Control: private, no-store, got ${res.headers.get('cache-control')}`,
    );
    const vary = (res.headers.get('vary') || '').toLowerCase();
    assert.ok(
      vary.includes(expectedVaryToken.toLowerCase()),
      `${label}: expected Vary to include ${expectedVaryToken}, got ${res.headers.get('vary')}`,
    );
  }

  const harness = createHarness({
    'users/admin1': { role: 'admin', displayName: 'Admin One' },
    'users/user1': { role: 'user', displayName: 'Normal User' },
    'apartments/apt1': { title: 'Studio', district: 'Tây Hồ', submissionStatus: 'published' },
  });

  const makeCollectionQuery = (prefix) => ({
    where: () => makeCollectionQuery(prefix),
    limit: () => makeCollectionQuery(prefix),
    get: async () => ({
      docs: [...harness.records.entries()]
        .filter(([p]) => p.startsWith(`${prefix}/`) && p.split('/').length === 2)
        .map(([p, v]) => ({
          id: p.split('/').at(-1),
          path: p,
          exists: true,
          data: () => v,
        })),
      size: 0,
    }),
    doc: (id) => harness.adminDb.doc(`${prefix}/${id}`),
  });

  const routeDb = {
    ...harness.adminDb,
    collection: makeCollectionQuery,
  };

  function makeNextReq(url, init = {}) {
    const req = new Request(url, init);
    req.nextUrl = new URL(url);
    return req;
  }

  const throwDb = new Proxy(routeDb, {
    get(target, prop) {
      if (prop === 'collection' || prop === 'doc' || prop === 'getAll') {
        return () => {
          throw new Error('simulated db outage');
        };
      }
      return target[prop];
    },
  });

  const nextServerMock = {
    NextResponse: HeaderAwareNextResponse,
    after: () => {},
  };

  // 1. telegram/admin (GET & POST: 200, 401, 403)
  const tgAdmin = load('src/app/api/telegram/admin/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
    '@/lib/telegram-bot': {
      buildAndSendTelegramDailyDigest: async () => ({ ok: true, messageId: 1, stats: {} }),
      getTelegramConfig: () => ({ configured: true, enabled: true, chatId: '123456', cronSecret: 's' }),
      maskTelegramChatId: () => '***56',
      runTelegramSlaCheck: async () => ({ ok: true, checkedCount: 0, overdueCount: 0, alertedCount: 0, items: [] }),
      sendTelegramTestMessage: async () => ({ ok: true, messageId: 1 }),
    },
  });
  const tgGet401 = await tgAdmin.GET(makeNextReq('https://app.test/api/telegram/admin'));
  assert.equal(tgGet401.status, 401);
  assertNoStoreVary(tgGet401, 'Authorization', 'tgAdmin GET 401');
  const tgGet403 = await tgAdmin.GET(makeNextReq('https://app.test/api/telegram/admin', { headers: { authorization: 'Bearer user1' } }));
  assert.equal(tgGet403.status, 403);
  assertNoStoreVary(tgGet403, 'Authorization', 'tgAdmin GET 403');
  const tgGet200 = await tgAdmin.GET(makeNextReq('https://app.test/api/telegram/admin', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(tgGet200.status, 200);
  assertNoStoreVary(tgGet200, 'Authorization', 'tgAdmin GET 200');
  const tgPost401 = await tgAdmin.POST(makeNextReq('https://app.test/api/telegram/admin', { method: 'POST', body: '{"action":"test"}' }));
  assert.equal(tgPost401.status, 401);
  assertNoStoreVary(tgPost401, 'Authorization', 'tgAdmin POST 401');
  const tgPost403 = await tgAdmin.POST(makeNextReq('https://app.test/api/telegram/admin', { method: 'POST', headers: { authorization: 'Bearer user1' }, body: '{"action":"test"}' }));
  assert.equal(tgPost403.status, 403);
  assertNoStoreVary(tgPost403, 'Authorization', 'tgAdmin POST 403');
  const tgPost200 = await tgAdmin.POST(makeNextReq('https://app.test/api/telegram/admin', { method: 'POST', headers: { authorization: 'Bearer admin1' }, body: '{"action":"test"}' }));
  assert.equal(tgPost200.status, 200);
  assertNoStoreVary(tgPost200, 'Authorization', 'tgAdmin POST 200');

  // 2. telegram/digest (401 + 200 with Vary: Authorization, x-cron-secret)
  const tgDigest = load('src/app/api/telegram/digest/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
    '@/lib/telegram-bot': {
      buildAndSendTelegramDailyDigest: async () => ({ ok: true, messageId: 2, stats: {} }),
      getTelegramConfig: () => ({ configured: true, enabled: true, chatId: '123', cronSecret: 'cron-secret-123' }),
      runTelegramSlaCheck: async () => ({ ok: true }),
    },
  });
  const digest401 = await tgDigest.GET(makeNextReq('https://app.test/api/telegram/digest'));
  assert.equal(digest401.status, 401);
  assertNoStoreVary(digest401, 'Authorization', 'tgDigest 401');
  assertNoStoreVary(digest401, 'x-cron-secret', 'tgDigest 401');
  const digest200 = await tgDigest.POST(makeNextReq('https://app.test/api/telegram/digest', { method: 'POST', headers: { 'x-cron-secret': 'cron-secret-123' } }));
  assert.equal(digest200.status, 200);
  assertNoStoreVary(digest200, 'Authorization', 'tgDigest 200');
  assertNoStoreVary(digest200, 'x-cron-secret', 'tgDigest 200');

  // 3. telegram/event (401)
  const tgEvent = load('src/app/api/telegram/event/route.ts', {
    'next/server': nextServerMock,
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts' } },
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
    '@/lib/telegram-bot': {
      lookupApartmentRawInfo: async () => null,
      notifyTelegramSafe: async (fn) => fn(),
      notifyTelegramCtvApplication: async () => {},
      notifyTelegramPartnerApplication: async () => {},
      notifyTelegramBookingChanged: async () => {},
      notifyTelegramViewingBooking: async () => {},
    },
  });
  const ev401 = await tgEvent.POST(makeNextReq('https://app.test/api/telegram/event', { method: 'POST', body: '{"event":"ctv_register"}' }));
  assert.equal(ev401.status, 401);
  assertNoStoreVary(ev401, 'Authorization', 'tgEvent 401');

  // 4. apartments/map-pins (200, 401, 403, 500)
  let pinsShouldThrow = false;
  const aptPins = load('src/app/api/apartments/map-pins/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
    '@/lib/data': {
      getInternalMapPins: async () => {
        if (pinsShouldThrow) throw new Error('pins failure');
        return { pins: [], totalWithCoords: 0 };
      },
    },
  });
  const pins401 = await aptPins.GET(makeNextReq('https://app.test/api/apartments/map-pins'));
  assert.equal(pins401.status, 401);
  assertNoStoreVary(pins401, 'Authorization', 'aptPins 401');
  const pins403 = await aptPins.GET(makeNextReq('https://app.test/api/apartments/map-pins', { headers: { authorization: 'Bearer user1' } }));
  assert.equal(pins403.status, 403);
  assertNoStoreVary(pins403, 'Authorization', 'aptPins 403');
  const pins200 = await aptPins.GET(makeNextReq('https://app.test/api/apartments/map-pins', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(pins200.status, 200);
  assertNoStoreVary(pins200, 'Authorization', 'aptPins 200');
  pinsShouldThrow = true;
  const aptPins500 = await aptPins.GET(makeNextReq('https://app.test/api/apartments/map-pins', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(aptPins500.status, 500);
  assertNoStoreVary(aptPins500, 'Authorization', 'aptPins 500');

  // 5. internal/map-pins (200/304 private, no-cache + ETag + Vary; 401/403/500 private, no-store + Vary)
  let internalPinsThrow = false;
  const intPins = load('src/app/api/internal/map-pins/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
    '@/lib/data': {
      getCachedInternalMapPinsPayload: async () => {
        if (internalPinsThrow) throw new Error('internal pins failure');
        return { version: 'v1', pins: [], total: 0 };
      },
    },
  });
  const intPins401 = await intPins.GET(makeNextReq('https://app.test/api/internal/map-pins'));
  assert.equal(intPins401.status, 401);
  assertNoStoreVary(intPins401, 'Authorization', 'intPins 401');
  const intPins403 = await intPins.GET(makeNextReq('https://app.test/api/internal/map-pins', { headers: { authorization: 'Bearer user1' } }));
  assert.equal(intPins403.status, 403);
  assertNoStoreVary(intPins403, 'Authorization', 'intPins 403');
  const intPins200 = await intPins.GET(makeNextReq('https://app.test/api/internal/map-pins', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(intPins200.status, 200);
  assert.equal(intPins200.headers.get('cache-control'), 'private, no-cache');
  assert.equal(intPins200.headers.get('etag'), '"v1"');
  assert.equal(intPins200.headers.get('vary'), 'Authorization');
  const intPins304 = await intPins.GET(makeNextReq('https://app.test/api/internal/map-pins', { headers: { authorization: 'Bearer admin1', 'if-none-match': '"v1"' } }));
  assert.equal(intPins304.status, 304);
  assert.equal(intPins304.headers.get('cache-control'), 'private, no-cache');
  assert.equal(intPins304.headers.get('vary'), 'Authorization');
  internalPinsThrow = true;
  const intPins500 = await intPins.GET(makeNextReq('https://app.test/api/internal/map-pins', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(intPins500.status, 500);
  assertNoStoreVary(intPins500, 'Authorization', 'intPins 500');

  // 6. deals, proposals, telesale, draft-inbox, partner-sync/inbox, admin/seo-audit, apartments/geo
  const deals = load('src/app/api/deals/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
    '@/lib/telegram-bot': { lookupApartmentRawInfo: async () => null, notifyTelegramNewDeal: async () => {}, notifyTelegramSafe: async () => {} },
  });
  const deals401 = await deals.GET(makeNextReq('https://app.test/api/deals'));
  assert.equal(deals401.status, 401);
  assertNoStoreVary(deals401, 'Authorization', 'deals GET 401');
  const deals403 = await deals.GET(makeNextReq('https://app.test/api/deals', { headers: { authorization: 'Bearer user1' } }));
  assert.equal(deals403.status, 403);
  assertNoStoreVary(deals403, 'Authorization', 'deals GET 403');
  const deals200 = await deals.GET(makeNextReq('https://app.test/api/deals', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(deals200.status, 200);
  assertNoStoreVary(deals200, 'Authorization', 'deals GET 200');

  const proposals = load('src/app/api/proposals/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
  });
  const prop401 = await proposals.GET(makeNextReq('https://app.test/api/proposals'));
  assert.equal(prop401.status, 401);
  assertNoStoreVary(prop401, 'Authorization', 'proposals GET 401');
  const prop403 = await proposals.GET(makeNextReq('https://app.test/api/proposals', { headers: { authorization: 'Bearer user1' } }));
  assert.equal(prop403.status, 403);
  assertNoStoreVary(prop403, 'Authorization', 'proposals GET 403');
  const prop200 = await proposals.GET(makeNextReq('https://app.test/api/proposals', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(prop200.status, 200);
  assertNoStoreVary(prop200, 'Authorization', 'proposals GET 200');

  const telesale = load('src/app/api/telesale/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
    '@/lib/telesale-server': {
      requireTelesaleAdmin: async (req) => {
        const { authErrorResponse, requireAdmin } = load('src/lib/server-auth.ts', {
          'next/server': nextServerMock,
          '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
        });
        try {
          const actor = await requireAdmin(req);
          return { uid: actor.uid, role: actor.role, displayName: actor.displayName };
        } catch (err) {
          return { error: authErrorResponse(err) };
        }
      },
      getCachedTelesaleApartments: async () => [],
    },
  });
  const tele401 = await telesale.GET(makeNextReq('https://app.test/api/telesale'));
  assert.equal(tele401.status, 401);
  assertNoStoreVary(tele401, 'Authorization', 'telesale GET 401');
  const tele403 = await telesale.GET(makeNextReq('https://app.test/api/telesale', { headers: { authorization: 'Bearer user1' } }));
  assert.equal(tele403.status, 403);
  assertNoStoreVary(tele403, 'Authorization', 'telesale GET 403');
  const tele200 = await telesale.GET(makeNextReq('https://app.test/api/telesale', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(tele200.status, 200);
  assertNoStoreVary(tele200, 'Authorization', 'telesale GET 200');

  const draftInbox = load('src/app/api/draft-inbox/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
    '@/lib/draft-inbox-cache': { getCachedDraftInboxItems: async () => ({ items: [], fromCache: true }) },
    '@/lib/push-suggestion-server': { loadPushLiveComparisonMap: async () => new Map() },
  });
  const draft401 = await draftInbox.GET(makeNextReq('https://app.test/api/draft-inbox'));
  assert.equal(draft401.status, 401);
  assertNoStoreVary(draft401, 'Authorization', 'draftInbox GET 401');
  const draft403 = await draftInbox.GET(makeNextReq('https://app.test/api/draft-inbox', { headers: { authorization: 'Bearer user1' } }));
  assert.equal(draft403.status, 403);
  assertNoStoreVary(draft403, 'Authorization', 'draftInbox GET 403');
  const draft200 = await draftInbox.GET(makeNextReq('https://app.test/api/draft-inbox', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(draft200.status, 200);
  assertNoStoreVary(draft200, 'Authorization', 'draftInbox GET 200');

  const partnerInbox = load('src/app/api/partner-sync/inbox/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
  });
  const ps401 = await partnerInbox.GET(makeNextReq('https://app.test/api/partner-sync/inbox'));
  assert.equal(ps401.status, 401);
  assertNoStoreVary(ps401, 'Authorization', 'partnerInbox GET 401');
  const ps403 = await partnerInbox.GET(makeNextReq('https://app.test/api/partner-sync/inbox', { headers: { authorization: 'Bearer user1' } }));
  assert.equal(ps403.status, 403);
  assertNoStoreVary(ps403, 'Authorization', 'partnerInbox GET 403');
  const ps200 = await partnerInbox.GET(makeNextReq('https://app.test/api/partner-sync/inbox', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(ps200.status, 200);
  assertNoStoreVary(ps200, 'Authorization', 'partnerInbox GET 200');

  const seoAudit = load('src/app/api/admin/seo-audit/route.ts', {
    'next/server': nextServerMock,
    '@/firebase/admin-init': { adminDb: routeDb, adminAuth: harness.adminAuth },
    '@/lib/apartment-snapshot': { loadPublicApartmentsIndex: async () => ({ schemaVersion: 1, generatedAt: 0, count: 0, items: [] }) },
  });
  const seo401 = await seoAudit.GET(makeNextReq('https://app.test/api/admin/seo-audit'));
  assert.equal(seo401.status, 401);
  assertNoStoreVary(seo401, 'Authorization', 'seoAudit GET 401');
  const seo403 = await seoAudit.GET(makeNextReq('https://app.test/api/admin/seo-audit', { headers: { authorization: 'Bearer user1' } }));
  assert.equal(seo403.status, 403);
  assertNoStoreVary(seo403, 'Authorization', 'seoAudit GET 403');
  const seo200 = await seoAudit.GET(makeNextReq('https://app.test/api/admin/seo-audit', { headers: { authorization: 'Bearer admin1' } }));
  assert.equal(seo200.status, 200);
  assertNoStoreVary(seo200, 'Authorization', 'seoAudit GET 200');

  const aptGeo500 = load('src/app/api/apartments/geo/route.ts', {
    'next/server': nextServerMock,
    'firebase-admin/firestore': { FieldValue: { delete: () => 'del' } },
    '@/firebase/admin-init': { adminDb: throwDb, adminAuth: harness.adminAuth },
    '@/lib/server-auth': {
      requireAdmin: async () => ({ uid: 'admin1', role: 'admin' }),
      authErrorResponse: () => null,
    },
    '@/lib/apartment-snapshot': { patchBaseSnapshotRecordInPlace: () => {}, patchApartmentRuntimeOverlay: () => {} },
    '@/lib/geocode-skipped-server': { clearGeocodeSkippedIdsBestEffort: async () => {} },
    '@/lib/apartment-cache': { revalidateApartmentListings: async () => {} },
  });
  const geo500Res = await aptGeo500.POST(makeNextReq('https://app.test/api/apartments/geo', {
    method: 'POST',
    headers: { authorization: 'Bearer admin1' },
    body: JSON.stringify({ apartmentId: 'apt1', lat: 21.05, lng: 105.82 }),
  }));
  assert.equal(geo500Res.status, 500);
  assertNoStoreVary(geo500Res, 'Authorization', 'aptGeo 500');
});
