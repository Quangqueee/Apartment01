const { createHash } = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

const MockNextResponse = {
  json: (body, options = {}) => ({
    status: options.status || 200,
    json: async () => body,
  }),
};

function createMockDb(initial = {}) {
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
  });
  const makeQuery = (prefix, filters = [], max = Infinity) => ({
    where: (field, op, value) => makeQuery(prefix, [...filters, { field, op, value }], max),
    limit: (n) => makeQuery(prefix, filters, n),
    get: async () => {
      const slash = `${prefix}/`;
      const docs = [...records.entries()]
        .filter(([p, d]) => {
          if (!p.startsWith(slash) || p.slice(slash.length).includes('/')) return false;
          return filters.every(({ field, op, value }) =>
            op === 'in' ? Array.isArray(value) && value.includes(d?.[field]) : d?.[field] === value,
          );
        })
        .slice(0, max)
        .map(([p, d]) => ({ id: p.slice(slash.length), path: p, exists: true, data: () => d }));
      return { docs, size: docs.length };
    },
  });

  let txCount = 0;
  return {
    records,
    get txCount() {
      return txCount;
    },
    doc: makeDocRef,
    collection: (prefix) => ({ ...makeQuery(prefix), doc: (id) => makeDocRef(`${prefix}/${id}`) }),
    getAll: async (...refs) => Promise.all(refs.map((r) => snap(r.path))),
    runTransaction: async (cb) => {
      txCount += 1;
      return cb({
        get: async (target) => (typeof target.get === 'function' && !target.path ? target.get() : snap(target.path)),
        create: (ref, data) => {
          if (records.has(ref.path)) throw new Error(`ALREADY_EXISTS: ${ref.path}`);
          records.set(ref.path, data);
        },
        set: (ref, data, opts) => {
          records.set(
            ref.path,
            opts?.merge && records.has(ref.path) ? { ...records.get(ref.path), ...data } : data,
          );
        },
        update: (ref, patch) => {
          records.set(ref.path, { ...(records.get(ref.path) || {}), ...patch });
        },
      });
    },
  };
}

function makeReq(body, token, ip = '203.0.113.55') {
  return {
    url: 'https://hanoiresidence.site/api/test',
    json: async () => body,
    headers: {
      get: (name) => {
        const key = name.toLowerCase();
        if (key === 'authorization' && token) return `Bearer ${token}`;
        if (key === 'x-forwarded-for' && ip) return ip;
        return null;
      },
    },
  };
}

function futureDate(daysAhead) {
  return new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
}

test('verifyTurnstileToken covers dev bypass, strict production missing secret/token, valid siteverify, invalid token, and fetch error/timeout', async () => {
  const { verifyTurnstileToken } = load('src/lib/turnstile.ts');
  const prevSecret = process.env.TURNSTILE_SECRET_KEY;
  const prevEnv = process.env.NODE_ENV;
  const originalFetch = globalThis.fetch;

  try {
    // 1. Dev bypass when secret unset & NODE_ENV !== production
    delete process.env.TURNSTILE_SECRET_KEY;
    process.env.NODE_ENV = 'test';
    assert.deepEqual(await verifyTurnstileToken({ token: '' }), { ok: true, skipped: true });

    // 2. Strict production failure when secret missing
    process.env.NODE_ENV = 'production';
    const prodNoSecret = await verifyTurnstileToken({ token: 'any-token' });
    assert.equal(prodNoSecret.ok, false);
    assert.equal(prodNoSecret.skipped, false);
    assert.deepEqual(prodNoSecret.errorCodes, ['missing-secret']);

    // 3. Missing token when secret is configured
    process.env.TURNSTILE_SECRET_KEY = 'turnstile-secret-1';
    const missingToken = await verifyTurnstileToken({ token: '   ' });
    assert.equal(missingToken.ok, false);
    assert.deepEqual(missingToken.errorCodes, ['missing-input-response']);

    // 4. Valid siteverify response
    let capturedCall = null;
    globalThis.fetch = async (url, init) => {
      capturedCall = { url, init };
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const okRes = await verifyTurnstileToken({ token: 'valid-cf-token', remoteIp: '198.51.100.5' });
    assert.deepEqual(okRes, { ok: true, skipped: false });
    assert.equal(capturedCall.url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    assert.equal(capturedCall.init.method, 'POST');
    assert.ok(capturedCall.init.signal);
    const params = new URLSearchParams(capturedCall.init.body);
    assert.equal(params.get('secret'), 'turnstile-secret-1');
    assert.equal(params.get('response'), 'valid-cf-token');
    assert.equal(params.get('remoteip'), '198.51.100.5');

    // 5. Invalid token response
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    const invalidRes = await verifyTurnstileToken({ token: 'bad-cf-token' });
    assert.deepEqual(invalidRes, {
      ok: false,
      skipped: false,
      errorCodes: ['invalid-input-response'],
    });

    // 6. Non-200 HTTP error & fetch timeout/network failure
    globalThis.fetch = async () => new Response('Bad Gateway', { status: 502 });
    const httpErr = await verifyTurnstileToken({ token: 'cf-token' });
    assert.deepEqual(httpErr, { ok: false, skipped: false, errorCodes: ['http-502'] });

    globalThis.fetch = async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    };
    const netErr = await verifyTurnstileToken({ token: 'cf-token' });
    assert.deepEqual(netErr, { ok: false, skipped: false, errorCodes: ['network-error'] });
  } finally {
    globalThis.fetch = originalFetch;
    if (prevSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = prevSecret;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
});

test('consumeRateLimit writes SHA-256 rate_limits bucket transactionally, enforces cap, and resets after window expiry', async () => {
  const db = createMockDb();
  const { consumeRateLimit } = load('src/lib/booking-anti-abuse.ts', {
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts' } },
  });

  const scope = 'test_scope';
  const identifier = '203.0.113.88';
  const expectedKey = createHash('sha256').update(`${scope}:${identifier}`).digest('hex');
  const startMs = 1_700_000_000_000;

  const r1 = await consumeRateLimit({ db, scope, identifier, maxRequests: 2, windowMs: 60_000, nowMs: startMs });
  assert.deepEqual(r1, { allowed: true, remaining: 1, retryAfterSeconds: 0 });
  assert.equal(db.txCount, 1);
  assert.equal(db.records.get(`rate_limits/${expectedKey}`).count, 1);

  const r2 = await consumeRateLimit({ db, scope, identifier, maxRequests: 2, windowMs: 60_000, nowMs: startMs + 10_000 });
  assert.deepEqual(r2, { allowed: true, remaining: 0, retryAfterSeconds: 0 });
  assert.equal(db.records.get(`rate_limits/${expectedKey}`).count, 2);

  const r3 = await consumeRateLimit({ db, scope, identifier, maxRequests: 2, windowMs: 60_000, nowMs: startMs + 20_000 });
  assert.equal(r3.allowed, false);
  assert.equal(r3.remaining, 0);
  assert.equal(r3.retryAfterSeconds, 40);

  // Window expiry resets counter cleanly
  const r4 = await consumeRateLimit({ db, scope, identifier, maxRequests: 2, windowMs: 60_000, nowMs: startMs + 60_000 });
  assert.deepEqual(r4, { allowed: true, remaining: 1, retryAfterSeconds: 0 });
  assert.equal(db.records.get(`rate_limits/${expectedKey}`).count, 1);
});

test('booking endpoints return 429 on duplicate phone/IP rate limits and keep requestId idempotent retries at 200 even if Turnstile/rate-limit would fail', async () => {
  const prevSecret = process.env.TURNSTILE_SECRET_KEY;
  const prevEnv = process.env.NODE_ENV;
  const originalFetch = globalThis.fetch;

  process.env.NODE_ENV = 'production';
  process.env.TURNSTILE_SECRET_KEY = 'prod-turnstile-secret';
  globalThis.fetch = async (_url, init) => {
    const body = new URLSearchParams(init?.body || '');
    const ok = body.get('response') === 'good-token';
    return new Response(JSON.stringify({ success: ok, 'error-codes': ok ? [] : ['invalid-input-response'] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  try {
    const db = createMockDb({
      'users/user1': { role: 'user', displayName: 'Khách User' },
      'users/ctv1': { role: 'collaborator', displayName: 'CTV One' },
      'apartments/apt1': {
        submissionStatus: 'published',
        status: 'available',
        ownerAdminId: 'admin1',
        publicNumber: 101,
        title: 'Studio Tây Hồ',
      },
      'apartments/apt1/private/contact': { address: '12 Tây Hồ' },
      'apartments/apt1/private/staff': { sourceCode: 'HR-101', commission: '50%' },
      'short_term_apartments/st1': {
        submissionStatus: 'published',
        status: 'available',
        title: 'Short Stay',
        district: 'Tây Hồ',
        nightlyPrice: 800_000,
        maxGuests: 2,
        blockedDates: [],
      },
      'short_term_apartments/st1/private/contact': { address: '15 Tây Hồ' },
      'short_term_apartments/st1/private/staff': { sourceCode: 'ST-101', details: 'View đẹp' },
      'short_term_commissions/st1': { commission: '15%' },
      'proposals/DX-RATE123456789012': {
        status: 'active',
        apartmentIds: ['apt1'],
        advisorUid: 'ctv1',
        advisorName: 'CTV One',
        advisorPhone: '0909111222',
        advisorRole: 'collaborator',
      },
    });

    const mocks = {
      'next/server': { NextResponse: MockNextResponse },
      'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts', increment: (n) => n } },
      '@/firebase/admin-init': {
        adminDb: db,
        adminAuth: { verifyIdToken: async (t) => ({ uid: t }) },
      },
      '@/lib/telegram-bot': {
        attributionSchema: require('zod').z.any().optional().nullable(),
        buildApartmentRawInfo: (id, a) => ({ id, title: a.title }),
        notifyTelegramSafe: async () => {},
        notifyTelegramViewingBooking: async () => {},
        notifyTelegramViewingCartBooking: async () => {},
        notifyTelegramStayBooking: async () => {},
        notifyTelegramProposalConfirmed: async () => {},
      },
    };

    const viewingRoute = load('src/app/api/viewing-bookings/route.ts', mocks);
    const cartRoute = load('src/app/api/viewing-cart-bookings/route.ts', mocks);
    const stayRoute = load('src/app/api/stay-bookings/route.ts', mocks);
    const proposalRoute = load('src/app/api/proposals/[id]/route.ts', mocks);

    const slotDate = futureDate(6);

    // 1. viewing-bookings: create once -> 200; new requestId same phone+apt -> 429; retry original requestId with bad/missing Turnstile -> 200 { created: false }
    const vbReqId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const vbPayload = {
      requestId: vbReqId,
      apartmentId: 'apt1',
      name: 'Anh Minh',
      phone: '0912345678',
      viewingMode: 'in_person',
      contactChannel: 'zalo',
      slots: [{ date: slotDate, time: '10:00' }],
      turnstileToken: 'good-token',
    };
    const vbFirst = await viewingRoute.POST(makeReq(vbPayload, null, '203.0.113.1'));
    assert.equal(vbFirst.status, 200);

    const vbDupPhone = await viewingRoute.POST(
      makeReq({ ...vbPayload, requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2' }, null, '203.0.113.2'),
    );
    assert.equal(vbDupPhone.status, 429);
    assert.match((await vbDupPhone.json()).error, /vừa gửi yêu cầu/i);

    const vbRetry = await viewingRoute.POST(
      makeReq({ ...vbPayload, turnstileToken: '' }, null, '203.0.113.1'),
    );
    assert.equal(vbRetry.status, 200);
    assert.equal((await vbRetry.json()).created, false);

    // 2. viewing-cart-bookings: create once -> 200; new requestId same phone+apt -> 429; retry original requestId with bad Turnstile -> 200 { created: false }
    const cartReqId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
    const cartPayload = {
      requestId: cartReqId,
      apartmentIds: ['apt1'],
      name: 'Chị Lan',
      phone: '0913456789',
      viewingMode: 'in_person',
      contactChannel: 'zalo',
      slots: [{ date: slotDate, time: '11:00' }],
      turnstileToken: 'good-token',
    };
    const cartFirst = await cartRoute.POST(makeReq(cartPayload, null, '203.0.113.3'));
    assert.equal(cartFirst.status, 200);

    const cartDup = await cartRoute.POST(
      makeReq({ ...cartPayload, requestId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2' }, null, '203.0.113.4'),
    );
    assert.equal(cartDup.status, 429);

    const cartRetry = await cartRoute.POST(
      makeReq({ ...cartPayload, turnstileToken: 'bad-token' }, null, '203.0.113.3'),
    );
    assert.equal(cartRetry.status, 200);
    assert.equal((await cartRetry.json()).created, false);

    // 3. stay-bookings: create once -> 200; new requestId same phone+apt -> 429; retry original requestId with missing Turnstile -> 200 { created: false }
    const stayReqId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
    const stayPayload = {
      action: 'create',
      requestId: stayReqId,
      apartmentId: 'st1',
      selection: { stayType: 'nightly', checkIn: futureDate(15), checkOut: futureDate(17) },
      guestsCount: 2,
      guestName: 'Tuấn Anh',
      guestPhone: '0914567890',
      turnstileToken: 'good-token',
    };
    const stayFirst = await stayRoute.POST(makeReq(stayPayload, 'user1', '203.0.113.5'));
    assert.equal(stayFirst.status, 200);

    const stayDup = await stayRoute.POST(
      makeReq({ ...stayPayload, requestId: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2' }, 'user1', '203.0.113.6'),
    );
    assert.equal(stayDup.status, 429);

    const stayRetry = await stayRoute.POST(
      makeReq({ ...stayPayload, turnstileToken: '' }, 'user1', '203.0.113.5'),
    );
    assert.equal(stayRetry.status, 200);
    assert.equal((await stayRetry.json()).created, false);

    // 4. proposals/[id] select: first -> 200 created: true; retry with empty Turnstile & despite rate-limit -> 200 created: false; IP cap (>10) -> 429
    const propPayload = {
      action: 'select',
      clientSelectedIds: ['apt1'],
      clientName: 'Khách Đề Xuất',
      clientPhone: '0915678901',
      viewingDate: slotDate,
      viewingTime: '14:00',
      viewingMode: 'in_person',
      turnstileToken: 'good-token',
    };
    const propFirst = await proposalRoute.PATCH(
      makeReq(propPayload, null, '203.0.113.7'),
      { params: Promise.resolve({ id: 'DX-RATE123456789012' }) },
    );
    assert.equal(propFirst.status, 200);
    assert.equal((await propFirst.json()).created, true);

    const propRetry = await proposalRoute.PATCH(
      makeReq({ ...propPayload, turnstileToken: '' }, null, '203.0.113.7'),
      { params: Promise.resolve({ id: 'DX-RATE123456789012' }) },
    );
    assert.equal(propRetry.status, 200);
    assert.equal((await propRetry.json()).created, false);

    // Mismatched selection payload (even when allBookingsAlreadyExist === true) must NOT bypass Turnstile / rate_limits
    const propMutatedBadTurnstile = await proposalRoute.PATCH(
      makeReq(
        { ...propPayload, viewingTime: '15:00', turnstileToken: '' },
        null,
        '203.0.113.7',
      ),
      { params: Promise.resolve({ id: 'DX-RATE123456789012' }) },
    );
    assert.equal(propMutatedBadTurnstile.status, 400);

    const propMutatedRateLimited = await proposalRoute.PATCH(
      makeReq(
        { ...propPayload, viewingTime: '15:00', turnstileToken: 'good-token' },
        null,
        '203.0.113.7',
      ),
      { params: Promise.resolve({ id: 'DX-RATE123456789012' }) },
    );
    assert.equal(propMutatedRateLimited.status, 429);

    // 5. stay-bookings 409 on blocked date / overlap conflict must NOT burn stay_phone_target in rate_limits
    const blockedDay = futureDate(95);
    db.records.set('short_term_apartments/st_blocked', {
      submissionStatus: 'published',
      status: 'available',
      title: 'Blocked Stay',
      district: 'Tây Hồ',
      nightlyPrice: 800_000,
      maxGuests: 2,
      blockedDates: [blockedDay],
    });
    db.records.set('short_term_apartments/st_blocked/private/contact', { address: '18 Tây Hồ' });
    db.records.set('short_term_apartments/st_blocked/private/staff', { sourceCode: 'ST-BLK', details: 'Blocked' });
    db.records.set('short_term_commissions/st_blocked', { commission: '15%' });

    const conflictPhone = '0937554433';
    const blockedFail = await stayRoute.POST(
      makeReq(
        {
          ...stayPayload,
          requestId: 'ffffffff-ffff-4fff-8fff-fffffffffff1',
          apartmentId: 'st_blocked',
          guestPhone: conflictPhone,
          selection: { stayType: 'nightly', checkIn: blockedDay, checkOut: futureDate(96) },
        },
        'user1',
        '198.51.100.199',
      ),
    );
    assert.equal(blockedFail.status, 409);

    // Confirmed overlap on st_blocked -> 409, also must NOT burn stay_phone_target
    const overlapCheckIn = futureDate(100);
    const overlapCheckOut = futureDate(102);
    db.records.set('stay_bookings/existing_confirmed_st', {
      apartmentId: 'st_blocked',
      status: 'confirmed',
      bookingSchemaVersion: 2,
      stayType: 'nightly',
      checkIn: overlapCheckIn,
      checkOut: overlapCheckOut,
      checkInAt: `${overlapCheckIn}T14:00`,
      checkOutAt: `${overlapCheckOut}T12:00`,
    });
    const overlapFail = await stayRoute.POST(
      makeReq(
        {
          ...stayPayload,
          requestId: 'ffffffff-ffff-4fff-8fff-fffffffffff2',
          apartmentId: 'st_blocked',
          guestPhone: conflictPhone,
          selection: { stayType: 'nightly', checkIn: overlapCheckIn, checkOut: overlapCheckOut },
        },
        'user1',
        '198.51.100.199',
      ),
    );
    assert.equal(overlapFail.status, 409);

    // Subsequent valid dates with the SAME phone on st_blocked must succeed (200 created: true)
    const validAfterConflict = await stayRoute.POST(
      makeReq(
        {
          ...stayPayload,
          requestId: 'ffffffff-ffff-4fff-8fff-fffffffffff3',
          apartmentId: 'st_blocked',
          guestPhone: conflictPhone,
          selection: { stayType: 'nightly', checkIn: futureDate(110), checkOut: futureDate(112) },
        },
        'user1',
        '198.51.100.199',
      ),
    );
    assert.equal(validAfterConflict.status, 200);
    assert.equal((await validAfterConflict.json()).created, true);

    // Exhaust guest_booking_ip (5/15m) on viewing-bookings -> 6th returns 429
    const floodedViewingIp = '198.51.100.250';
    for (let i = 1; i <= 5; i += 1) {
      const res = await viewingRoute.POST(
        makeReq(
          {
            ...vbPayload,
            requestId: `dddddddd-dddd-4ddd-8ddd-dddddddddd${String(i).padStart(2, '0')}`,
            phone: `09381122${String(i).padStart(2, '0')}`,
          },
          null,
          floodedViewingIp,
        ),
      );
      assert.equal(res.status, 200, `Request ${i}/5 for viewing-bookings IP should succeed`);
    }
    const sixthViewing = await viewingRoute.POST(
      makeReq(
        {
          ...vbPayload,
          requestId: 'dddddddd-dddd-4ddd-8ddd-dddddddddd99',
          phone: '0938112299',
        },
        null,
        floodedViewingIp,
      ),
    );
    assert.equal(sixthViewing.status, 429);
    assert.match((await sixthViewing.json()).error, /liên tiếp|ít phút|15 phút/i);

    // Exhaust stay_bookings_ip (10/10m) on stay-bookings -> 11th returns 429
    const floodedStayIp = '198.51.100.251';
    for (let i = 1; i <= 10; i += 1) {
      const res = await stayRoute.POST(
        makeReq(
          {
            ...stayPayload,
            requestId: `eeeeeeee-eeee-4eee-8eee-eeeeeeeeee${String(i).padStart(2, '0')}`,
            guestPhone: `09392233${String(i).padStart(2, '0')}`,
            selection: {
              stayType: 'nightly',
              checkIn: futureDate(20 + i * 3),
              checkOut: futureDate(21 + i * 3),
            },
          },
          'user1',
          floodedStayIp,
        ),
      );
      assert.equal(res.status, 200, `Request ${i}/10 for stay-bookings IP should succeed`);
    }
    const eleventhStay = await stayRoute.POST(
      makeReq(
        {
          ...stayPayload,
          requestId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee99',
          guestPhone: '0939223399',
          selection: { stayType: 'nightly', checkIn: futureDate(80), checkOut: futureDate(81) },
        },
        'user1',
        floodedStayIp,
      ),
    );
    assert.equal(eleventhStay.status, 429);
    assert.match((await eleventhStay.json()).error, /liên tiếp|ít phút/i);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = prevSecret;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
});
