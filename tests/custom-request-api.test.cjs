const test = require('node:test');
const assert = require('node:assert/strict');
const { NextRequest } = require('next/server');
const load = require('./load-typescript.cjs');

class FakeDocSnapshot {
  constructor(id, data, ref) {
    this.id = id;
    this._data = data;
    this.exists = data !== undefined && data !== null;
    this.ref = ref;
  }
  data() {
    return this._data;
  }
}

function makeFakeBookingDb({ users = {}, seeded = {} } = {}) {
  const store = new Map();
  for (const [k, v] of Object.entries(users)) {
    store.set(`users/${k}`, { ...v });
  }
  for (const [k, v] of Object.entries(seeded)) {
    store.set(k, { ...v });
  }

  function docRef(path) {
    return {
      path,
      id: path.split('/').pop(),
      async get() {
        return new FakeDocSnapshot(this.id, store.get(path), this);
      },
      async set(data, opts) {
        if (opts && opts.merge) {
          store.set(path, { ...(store.get(path) || {}), ...data });
        } else {
          store.set(path, { ...data });
        }
      },
    };
  }

  return {
    store,
    doc(path) {
      return docRef(path);
    },
    collection(colName) {
      const filters = [];
      return {
        where(field, op, value) {
          filters.push({ field, op, value });
          return this;
        },
        async get() {
          const docs = [];
          for (const [path, data] of store.entries()) {
            if (!path.startsWith(`${colName}/`)) continue;
            let ok = true;
            for (const f of filters) {
              if (f.op === '==' && data[f.field] !== f.value) ok = false;
              if (f.op === 'in' && (!Array.isArray(f.value) || !f.value.includes(data[f.field]))) ok = false;
            }
            if (ok) docs.push(new FakeDocSnapshot(path.slice(colName.length + 1), data, docRef(path)));
          }
          return { docs, empty: docs.length === 0 };
        },
      };
    },
    async runTransaction(fn) {
      const tx = {
        async get(ref) {
          return ref.get();
        },
        create(ref, data) {
          if (store.has(ref.path)) {
            throw new Error(`Already exists: ${ref.path}`);
          }
          store.set(ref.path, { ...data });
        },
        set(ref, data, opts) {
          if (opts && opts.merge) {
            store.set(ref.path, { ...(store.get(ref.path) || {}), ...data });
          } else {
            store.set(ref.path, { ...data });
          }
        },
        update(ref, patch) {
          store.set(ref.path, { ...(store.get(ref.path) || {}), ...patch });
        },
      };
      return await fn(tx);
    },
  };
}

function loadCustomRequestRoute({ db, turnstileOk = true, rateLimitBlocks = new Set(), onTelegram }) {
  const { z } = require('zod');
  const attributionTouchSchema = z.object({
    utmSource: z.string().optional(),
    utmMedium: z.string().optional(),
    utmCampaign: z.string().optional(),
    utmTerm: z.string().optional(),
    utmContent: z.string().optional(),
    fbclid: z.string().optional(),
    gclid: z.string().optional(),
    ttclid: z.string().optional(),
    referrer: z.string().optional(),
    landingPath: z.string().optional(),
    capturedAt: z.string().optional(),
  });
  const attributionSchema = z.object({
    firstTouch: attributionTouchSchema.optional(),
    lastTouch: attributionTouchSchema.optional(),
    updatedAt: z.string().optional(),
  }).optional().nullable();

  return load('src/app/api/viewing-bookings/route.ts', {
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'SERVER_TS' } },
    '@/firebase/admin-init': {
      adminDb: db,
      adminAuth: { verifyIdToken: async () => { throw new Error('no token'); } },
    },
    '@/lib/apartment-pii-server': {
      getFullApartmentServer: async () => null,
    },
    '@/lib/turnstile': {
      verifyTurnstileToken: async () =>
        turnstileOk ? { ok: true, skipped: false } : { ok: false, error: 'bad-token' },
    },
    '@/lib/booking-anti-abuse': {
      extractClientIp: (req) => req.headers.get('x-forwarded-for') || '127.0.0.1',
      normalizePhoneKey: (p) => String(p || '').replace(/\D/g, ''),
      checkGuestBookingAntiAbuse: async () => ({ allowed: true }),
      consumeRateLimit: async ({ scope }) => ({
        allowed: !rateLimitBlocks.has(scope),
        remaining: rateLimitBlocks.has(scope) ? 0 : 4,
      }),
    },
    '@/lib/telegram-bot': {
      attributionSchema,
      buildApartmentRawInfo: () => ({}),
      notifyTelegramCustomRequestBooking: async (payload) => {
        if (onTelegram) onTelegram(payload);
        return { ok: true };
      },
      notifyTelegramViewingBooking: async () => ({ ok: true }),
      notifyTelegramSafe: async (fn) => await fn(),
    },
    '@/lib/viewing-booking': {
      buildViewingBookingPayload: () => ({}),
      formatViewingPhone: (p) => String(p || '').trim(),
      validViewingPhone: (p) => /^(0|\+?84)[35789]\d{8}$/.test(String(p || '').replace(/[\s.-]/g, '')),
      validateViewingSlots: () => null,
      validViewingDate: () => true,
      canBookViewingApartment: () => true,
    },
  });
}

test('POST /api/viewing-bookings type=custom_request validates VN phone and Turnstile', async () => {
  const db = makeFakeBookingDb();
  const routeBadPhone = loadCustomRequestRoute({ db, turnstileOk: true });

  const badPhoneReq = new NextRequest('http://localhost/api/viewing-bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' },
    body: JSON.stringify({
      type: 'custom_request',
      requestId: 'cr_invalid_phone_1',
      district: 'Tây Hồ',
      budgetRange: '8 - 10 triệu',
      moveInTimeframe: 'Tháng sau',
      name: 'Lan Anh',
      phone: '12345',
    }),
  });
  const badPhoneRes = await routeBadPhone.POST(badPhoneReq);
  assert.equal(badPhoneRes.status, 400);

  const routeBadTurnstile = loadCustomRequestRoute({ db, turnstileOk: false });
  const badTurnstileReq = new NextRequest('http://localhost/api/viewing-bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' },
    body: JSON.stringify({
      type: 'custom_request',
      requestId: 'cr_turnstile_1',
      district: 'Tây Hồ',
      budgetRange: '8 - 10 triệu',
      moveInTimeframe: 'Tháng sau',
      name: 'Lan Anh',
      phone: '0912345678',
      turnstileToken: 'bad',
    }),
  });
  const badTurnstileRes = await routeBadTurnstile.POST(badTurnstileReq);
  assert.equal(badTurnstileRes.status, 400);
});

test('POST /api/viewing-bookings type=custom_request enforces rate_limits', async () => {
  const db = makeFakeBookingDb();
  const route = loadCustomRequestRoute({
    db,
    rateLimitBlocks: new Set(['custom_request_phone']),
  });

  const req = new NextRequest('http://localhost/api/viewing-bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' },
    body: JSON.stringify({
      type: 'custom_request',
      requestId: 'cr_rl_1',
      district: 'Cầu Giấy',
      budgetRange: '10 - 12 triệu',
      moveInTimeframe: 'Ngay lập tức',
      name: 'Hoàng Nam',
      phone: '0987654321',
    }),
  });
  const res = await route.POST(req);
  assert.equal(res.status, 429);
});

test('POST /api/viewing-bookings type=custom_request persists attribution, notifies Telegram, and keeps idempotency even if attribution differs on retry', async () => {
  const db = makeFakeBookingDb({
    users: { 'admin-1': { role: 'admin', disabled: false } },
  });
  const telegramCalls = [];
  const route = loadCustomRequestRoute({
    db,
    onTelegram: (p) => telegramCalls.push(p),
  });

  const basePayload = {
    type: 'custom_request',
    requestId: 'cr_happy_1',
    district: 'Đống Đa',
    budgetRange: '7 - 9 triệu',
    moveInTimeframe: 'Cuối tháng',
    name: 'Ngọc Mai',
    phone: '+84 912 345 678',
    note: 'Cần ban công thoáng',
    turnstileToken: 'tok-1',
    attribution: {
      firstTouch: { utmSource: 'facebook', utmCampaign: 'dong_da_ads', landingPath: '/dong-da' },
      lastTouch: { utmSource: 'facebook', utmCampaign: 'dong_da_ads', landingPath: '/dong-da' },
    },
  };

  const req1 = new NextRequest('http://localhost/api/viewing-bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.9' },
    body: JSON.stringify(basePayload),
  });
  const res1 = await route.POST(req1);
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.ok, true);
  assert.equal(body1.created, true);
  assert.equal(telegramCalls.length, 1);
  assert.equal(telegramCalls[0].attribution.firstTouch.utmCampaign, 'dong_da_ads');

  const saved = db.store.get('guest_consultations/cr_happy_1');
  assert.ok(saved);
  assert.equal(saved.type, 'custom_request');
  assert.equal(saved.name, 'Ngọc Mai');
  assert.equal(saved.attribution.lastTouch.utmSource, 'facebook');
  assert.ok(db.store.has('notifications/custom_request_guest_consultations_cr_happy_1_admin-1'));

  // Retry with SAME requestId and SAME core fields, but DIFFERENT attribution and turnstileToken
  const reqRetry = new NextRequest('http://localhost/api/viewing-bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.9' },
    body: JSON.stringify({
      ...basePayload,
      turnstileToken: 'tok-2',
      attribution: {
        firstTouch: { utmSource: 'google', landingPath: '/tim-kiem' },
        lastTouch: { utmSource: 'google', landingPath: '/tim-kiem' },
      },
    }),
  });
  const resRetry = await route.POST(reqRetry);
  assert.equal(resRetry.status, 200);
  const bodyRetry = await resRetry.json();
  assert.equal(bodyRetry.created, false);
  assert.equal(telegramCalls.length, 1, 'idempotent retry must not resend Telegram');

  // Retry with DIFFERENT core field triggers 409 conflict
  const reqConflict = new NextRequest('http://localhost/api/viewing-bookings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '9.9.9.9' },
    body: JSON.stringify({
      ...basePayload,
      budgetRange: '12 - 15 triệu',
    }),
  });
  const resConflict = await route.POST(reqConflict);
  assert.equal(resConflict.status, 409);
});

test('getRelatedApartments prioritizes non-rented ±15% up to 6 listings and falls back cleanly when < 4', async () => {
  function loadDataWithDocs(docs) {
    const evaluateQuery = (q) => {
      let rows = docs.map((d) => ({ id: d.id, data: () => ({ ...d }), exists: () => true }));
      for (const c of q.constraints || []) {
        if (c.type === 'where') {
          rows = rows.filter((snap) => {
            const val = snap.data()[c.field];
            if (c.op === '==') return val === c.val;
            return true;
          });
        }
      }
      for (const c of q.constraints || []) {
        if (c.type === 'limit') rows = rows.slice(0, c.n);
      }
      return rows;
    };

    return load('src/lib/data.ts', {
      'next/cache': { unstable_cache: (fn) => fn },
      '@/firebase/server-init': { firestore: {} },
      '@/firebase/admin-init': {
        adminDb: {
          collection: (name) => {
            const makeQuery = (constraints = []) => ({
              where: (field, op, val) => makeQuery([...constraints, { type: 'where', field, op, val }]),
              limit: (n) => makeQuery([...constraints, { type: 'limit', n }]),
              get: async () => {
                const matched = evaluateQuery({ collectionName: name, constraints });
                return { docs: matched, size: matched.length, forEach: (cb) => matched.forEach(cb) };
              },
            });
            return makeQuery();
          },
        },
      },
      '@/lib/apartment-cache': {
        getCachedAllPublishedApartments: async () => [],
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
          const matched = evaluateQuery(q);
          return { docs: matched, size: matched.length, forEach: (cb) => matched.forEach(cb) };
        },
        getDoc: async () => ({ exists: () => false, data: () => undefined }),
      },
    });
  }

  const current = {
    id: 'curr',
    title: 'Current Studio',
    district: 'Tây Hồ',
    ward: 'Quảng An',
    street: 'Xuân Diệu',
    roomType: 'Studio',
    price: 10,
    submissionStatus: 'published',
    status: 'available',
  };

  // 7 non-rented inside ±15% (8.5..11.5) + 1 rented inside ±15% + 1 non-rented far price (16)
  const manyDocs = [
    current,
    { id: 'rented-in', title: 'Rented', district: 'Tây Hồ', ward: 'Quảng An', roomType: 'Studio', price: 10, submissionStatus: 'published', status: 'rented' },
    { id: 'far-out', title: 'Far', district: 'Tây Hồ', ward: 'Quảng An', roomType: 'Studio', price: 16, submissionStatus: 'published', status: 'available' },
    { id: 'in-1', title: 'In 1', district: 'Tây Hồ', ward: 'Quảng An', street: 'Xuân Diệu', roomType: 'Studio', price: 10.2, submissionStatus: 'published', status: 'available' },
    { id: 'in-2', title: 'In 2', district: 'Tây Hồ', ward: 'Quảng An', roomType: 'Studio', price: 9.5, submissionStatus: 'published', status: 'available' },
    { id: 'in-3', title: 'In 3', district: 'Tây Hồ', roomType: 'Studio', price: 11.0, submissionStatus: 'published', status: 'available' },
    { id: 'in-4', title: 'In 4', district: 'Tây Hồ', roomType: '1N1K', price: 9.0, submissionStatus: 'published', status: 'available' },
    { id: 'in-5', title: 'In 5', district: 'Tây Hồ', roomType: '1N1K', price: 11.4, submissionStatus: 'published', status: 'available' },
    { id: 'in-6', title: 'In 6', district: 'Tây Hồ', roomType: '2N1K', price: 8.6, submissionStatus: 'published', status: 'available' },
    { id: 'in-7', title: 'In 7', district: 'Tây Hồ', roomType: '2N1K', price: 11.5, submissionStatus: 'published', status: 'available' },
  ];

  const data1 = loadDataWithDocs(manyDocs);
  const relatedMany = await data1.getRelatedApartments(current);
  assert.equal(relatedMany.length, 6);
  assert.ok(relatedMany.every((a) => a.id !== 'curr'));
  assert.ok(relatedMany.every((a) => a.id !== 'rented-in' && a.id !== 'far-out'));
  assert.equal(relatedMany[0].id, 'in-1');

  // Fallback when < 4 in ±15%: 2 in ±15%, plus 1 in ±30%, plus 1 in ±45%
  const sparseDocs = [
    current,
    { id: 's-1', title: 'S1', district: 'Tây Hồ', roomType: 'Studio', price: 10.5, submissionStatus: 'published', status: 'available' },
    { id: 's-2', title: 'S2', district: 'Tây Hồ', roomType: 'Studio', price: 9.2, submissionStatus: 'published', status: 'available' },
    { id: 's-3', title: 'S3', district: 'Tây Hồ', roomType: '1N1K', price: 12.5, submissionStatus: 'published', status: 'available' },
    { id: 's-4', title: 'S4', district: 'Tây Hồ', roomType: '1N1K', price: 14.0, submissionStatus: 'published', status: 'available' },
  ];
  const data2 = loadDataWithDocs(sparseDocs);
  const relatedSparse = await data2.getRelatedApartments(current);
  assert.equal(relatedSparse.length, 4);
  assert.deepEqual(
    relatedSparse.map((a) => a.id).sort(),
    ['s-1', 's-2', 's-3', 's-4'],
  );
});
