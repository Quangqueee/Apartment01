const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

const MockNextResponse = {
  json: (body, options = {}) => ({
    status: options.status || 200,
    json: async () => body,
  }),
};

const DELETE_SENTINEL = { __fieldDelete: true };

function applyPatch(current, patch) {
  const next = { ...(current || {}) };
  for (const [key, value] of Object.entries(patch || {})) {
    if (value === DELETE_SENTINEL) {
      delete next[key];
    } else {
      next[key] = value;
    }
  }
  return next;
}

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
    set: async (data, options) => {
      records.set(
        docPath,
        options?.merge && records.has(docPath)
          ? { ...records.get(docPath), ...data }
          : data,
      );
    },
    update: async (patch) => {
      if (!records.has(docPath)) throw new Error(`NOT_FOUND: ${docPath}`);
      records.set(docPath, applyPatch(records.get(docPath), patch));
    },
    collection: (sub) => makeCollection(docPath + '/' + sub),
  });

  const makeQuery = (prefix, filters = [], max = Infinity) => ({
    where: (field, op, value) => makeQuery(prefix, [...filters, { field, op, value }], max),
    limit: (n) => makeQuery(prefix, filters, n),
    get: async () => {
      const prefixSlash = `${prefix}/`;
      const docs = [...records.entries()]
        .filter(([p, data]) => {
          if (!p.startsWith(prefixSlash)) return false;
          if (p.slice(prefixSlash.length).includes('/')) return false;
          return filters.every(({ field, op, value }) => {
            const actual = data?.[field];
            if (op === '==') return actual === value;
            if (op === 'in') return Array.isArray(value) && value.includes(actual);
            return true;
          });
        })
        .slice(0, max)
        .map(([p, data]) => ({
          id: p.slice(prefixSlash.length),
          path: p,
          exists: true,
          data: () => data,
        }));
      return { docs, size: docs.length };
    },
  });

  const makeCollection = (prefix) => ({
    ...makeQuery(prefix),
    doc: (docId) => makeDocRef(`${prefix}/${docId || `auto_${records.size + 1}`}`),
  });

  let txCount = 0;
  const db = {
    records,
    get txCount() {
      return txCount;
    },
    doc: makeDocRef,
    collection: makeCollection,
    getAll: async (...refs) => Promise.all(refs.map((r) => snap(r.path))),
    runTransaction: async (cb) => {
      txCount += 1;
      const tx = {
        get: async (target) => {
          if (typeof target.get === 'function' && !target.path) return target.get();
          return snap(target.path);
        },
        create: (ref, data) => {
          if (records.has(ref.path)) throw new Error(`ALREADY_EXISTS: ${ref.path}`);
          records.set(ref.path, data);
        },
        set: (ref, data, options) => {
          records.set(
            ref.path,
            options?.merge && records.has(ref.path)
              ? { ...records.get(ref.path), ...data }
              : data,
          );
        },
        update: (ref, patch) => {
          records.set(ref.path, applyPatch(records.get(ref.path), patch));
        },
      };
      return cb(tx);
    },
  };
  return db;
}

function makeReq(body, token, url = 'https://hanoiresidence.site/api/test', extraHeaders = {}) {
  const normalizedExtra = Object.fromEntries(
    Object.entries(extraHeaders).map(([k, v]) => [k.toLowerCase(), v]),
  );
  return {
    url,
    json: async () => body,
    headers: {
      get: (name) => {
        const key = name.toLowerCase();
        if (key === 'authorization' && token) return `Bearer ${token}`;
        return normalizedExtra[key] ?? null;
      },
    },
  };
}

function futureDate(daysAhead) {
  const d = new Date(Date.now() + daysAhead * 86_400_000);
  return d.toISOString().slice(0, 10);
}

test('stay-bookings omits hours on nightly stays, hydrates private docs, enforces idempotency/conflicts, and rejects disabled users', async () => {
  const db = createMockDb({
    'users/ctv1': { role: 'collaborator', displayName: 'CTV Minh' },
    'users/disabled_u': { role: 'user', displayName: 'Locked', disabled: true },
    'short_term_apartments/st1': {
      submissionStatus: 'published',
      status: 'available',
      title: 'Studio Hồ Tây',
      district: 'Tây Hồ',
      roomType: 'studio',
      area: 40,
      nightlyPrice: 900_000,
      maxGuests: 2,
      checkInTime: '14:00',
      checkOutTime: '12:00',
      blockedDates: [],
    },
    'short_term_apartments/st1/private/contact': {
      address: '123 Trích Sài, Tây Hồ',
      landlordPhoneNumber: '0911223344',
    },
    'short_term_apartments/st1/private/staff': {
      sourceCode: 'ST-HT-01',
      details: 'Ban công view hồ',
    },
    'short_term_commissions/st1': {
      commission: '15%/đơn',
    },
  });

  const telegramCalls = [];
  const { POST } = load('src/app/api/stay-bookings/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts' } },
    '@/firebase/admin-init': {
      adminDb: db,
      adminAuth: { verifyIdToken: async (token) => ({ uid: token }) },
    },
    '@/lib/telegram-bot': {
      attributionSchema: require('zod').z.any().optional().nullable(),
      notifyTelegramSafe: async (fn) => fn(),
      notifyTelegramStayBooking: async (payload) => {
        telegramCalls.push(payload);
      },
    },
  });

  const checkIn = futureDate(10);
  const checkOut = futureDate(12);
  const reqId = '11111111-1111-4111-8111-111111111111';
  const payload = {
    action: 'create',
    requestId: reqId,
    apartmentId: 'st1',
    selection: { stayType: 'nightly', checkIn, checkOut },
    guestsCount: 2,
    guestName: 'Nguyễn An',
    guestPhone: '0912345678',
    notes: 'Đến lúc 15h',
  };

  // Disabled account -> 403
  const disabledRes = await POST(makeReq(payload, 'disabled_u'));
  assert.equal(disabledRes.status, 403);

  // Valid nightly stay creation
  const res1 = await POST(makeReq(payload, 'ctv1'));
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.id, reqId);
  assert.equal(body1.created, true);

  const saved = db.records.get(`stay_bookings/${reqId}`);
  assert.ok(saved, 'stay booking must be persisted');
  assert.equal('hours' in saved, false, 'nightly booking must omit hours key');
  assert.equal(saved.apartmentCode, 'ST-HT-01');
  assert.equal(saved.commissionSnapshot, '15%/đơn');
  assert.equal(saved.ctvId, 'ctv1');

  assert.equal(telegramCalls.length, 1);
  assert.equal(telegramCalls[0].apartmentCode, 'ST-HT-01');
  assert.equal(telegramCalls[0].address, '123 Trích Sài, Tây Hồ');
  assert.equal(telegramCalls[0].details, 'Ban công view hồ');
  assert.equal(telegramCalls[0].commission, '15%/đơn');

  // Idempotent retry -> 200 created: false, no duplicate Telegram alert
  const resRetry = await POST(makeReq(payload, 'ctv1'));
  assert.equal(resRetry.status, 200);
  assert.equal((await resRetry.json()).created, false);
  assert.equal(telegramCalls.length, 1);

  // Same requestId with mutated payload -> 409
  const resMismatch = await POST(makeReq({ ...payload, guestsCount: 1 }, 'ctv1'));
  assert.equal(resMismatch.status, 409);

  // Simulate confirmed booking on those dates, then new requestId overlapping -> 409
  // (use a distinct guestPhone so the 5-min phone+apartment rate limit doesn't intercept before conflict check)
  db.records.set(`stay_bookings/${reqId}`, { ...saved, status: 'confirmed' });
  const resConflict = await POST(
    makeReq(
      { ...payload, requestId: '22222222-2222-4222-8222-222222222222', guestPhone: '0933445566' },
      'ctv1',
    ),
  );
  assert.equal(resConflict.status, 409);
});

test('viewing-cart-bookings enforces RBAC collection routing, disabled 403, and transactional idempotency', async () => {
  const db = createMockDb({
    'users/admin1': { role: 'admin', displayName: 'Admin One' },
    'users/ctv1': { role: 'collaborator', displayName: 'CTV One', phoneNumber: '0909111222' },
    'users/user1': { role: 'user', displayName: 'User One' },
    'users/disabled1': { role: 'collaborator', displayName: 'Locked', disabled: true },
    'apartments/apt1': {
      submissionStatus: 'published',
      status: 'available',
      ownerAdminId: 'admin1',
      publicNumber: 42,
      title: 'Căn 1PN Tây Hồ',
    },
    'apartments/apt1/private/contact': { address: '12 Xuân Diệu' },
    'apartments/apt1/private/staff': { sourceCode: 'SRC-42', commission: '50%' },
  });

  const telegramAlerts = [];
  const { POST } = load('src/app/api/viewing-cart-bookings/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts' } },
    '@/firebase/admin-init': {
      adminDb: db,
      adminAuth: { verifyIdToken: async (token) => ({ uid: token }) },
    },
    '@/lib/telegram-bot': {
      attributionSchema: require('zod').z.any().optional().nullable(),
      buildApartmentRawInfo: (id, apt) => ({ id, title: apt.title }),
      notifyTelegramSafe: async (fn) => fn(),
      notifyTelegramViewingCartBooking: async (p) => {
        telegramAlerts.push(p);
      },
    },
  });

  const basePayload = {
    apartmentIds: ['apt1'],
    name: 'Khách Hà',
    phone: '0912345678',
    viewingMode: 'in_person',
    contactChannel: 'zalo',
    slots: [{ date: futureDate(5), time: '10:00' }],
  };

  // Disabled -> 403
  const disabledRes = await POST(
    makeReq({ ...basePayload, requestId: '33333331-3333-4333-8333-333333333331' }, 'disabled1'),
  );
  assert.equal(disabledRes.status, 403);

  // Collaborator -> ctv_bookings
  const ctvReqId = '33333332-3333-4333-8333-333333333332';
  const ctvRes = await POST(makeReq({ ...basePayload, requestId: ctvReqId }, 'ctv1'));
  assert.equal(ctvRes.status, 200);
  const ctvDocId = `cart_${ctvReqId.slice(0, 12)}_apt1`;
  assert.equal(db.records.get(`ctv_bookings/${ctvDocId}`).ctvId, 'ctv1');
  assert.equal(db.records.get(`ctv_bookings/${ctvDocId}`).status, 'pending');

  // Mark confirmed, then retry same requestId -> 200 created: false, must NOT overwrite status back to pending
  db.records.set(`ctv_bookings/${ctvDocId}`, {
    ...db.records.get(`ctv_bookings/${ctvDocId}`),
    status: 'confirmed',
  });
  const retryRes = await POST(makeReq({ ...basePayload, requestId: ctvReqId }, 'ctv1'));
  assert.equal(retryRes.status, 200);
  assert.equal((await retryRes.json()).created, false);
  assert.equal(db.records.get(`ctv_bookings/${ctvDocId}`).status, 'confirmed');

  // Mutated payload with same requestId -> 409
  const conflictRes = await POST(
    makeReq({ ...basePayload, requestId: ctvReqId, name: 'Khách Khác' }, 'ctv1'),
  );
  assert.equal(conflictRes.status, 409);

  // Admin -> user_bookings with isExternal: true, status: approved
  const adminReqId = '33333333-3333-4333-8333-333333333333';
  const adminRes = await POST(makeReq({ ...basePayload, requestId: adminReqId }, 'admin1'));
  assert.equal(adminRes.status, 200);
  const adminDoc = db.records.get(`user_bookings/cart_${adminReqId.slice(0, 12)}_apt1`);
  assert.equal(adminDoc.isExternal, true);
  assert.equal(adminDoc.createdByAdminId, 'admin1');
  assert.equal(adminDoc.status, 'approved');

  // Normal user -> user_bookings with userId, status: pending
  const userReqId = '33333334-3333-4333-8333-333333333334';
  const userRes = await POST(makeReq({ ...basePayload, requestId: userReqId }, 'user1'));
  assert.equal(userRes.status, 200);
  const userDoc = db.records.get(`user_bookings/cart_${userReqId.slice(0, 12)}_apt1`);
  assert.equal(userDoc.userId, 'user1');
  assert.equal(userDoc.status, 'pending');

  // Guest -> guest_consultations
  const guestReqId = '33333335-3333-4333-8333-333333333335';
  const guestRes = await POST(
    makeReq({ ...basePayload, requestId: guestReqId, phone: '0987111222' }),
  );
  assert.equal(guestRes.status, 200);
  assert.ok(db.records.has(`guest_consultations/cart_${guestReqId.slice(0, 12)}_apt1`));
  assert.equal(telegramAlerts.length, 4);
});

test('viewing-bookings rejects disabled accounts with 403', async () => {
  const db = createMockDb({
    'users/locked': { role: 'collaborator', disabled: true },
  });
  const { POST } = load('src/app/api/viewing-bookings/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts' } },
    '@/firebase/admin-init': {
      adminDb: db,
      adminAuth: { verifyIdToken: async (token) => ({ uid: token }) },
    },
    '@/lib/viewing-booking': {
      validViewingPhone: () => true,
      validViewingDate: () => true,
      validateViewingSlots: () => null,
      formatViewingPhone: (v) => v,
    },
  });

  const res = await POST(
    makeReq(
      {
        requestId: '44444444-4444-4444-8444-444444444444',
        apartmentId: 'apt1',
        name: 'Test',
        phone: '0912345678',
        viewingMode: 'in_person',
        contactChannel: 'zalo',
        slots: [{ date: futureDate(3), time: '10:00' }],
      },
      'locked',
    ),
  );
  assert.equal(res.status, 403);
});

test('telesale/call rejects non-object JSON with 400, executes log_call in transaction, and checks fresh non-disabled actor with verifyIdToken(..., true)', async () => {
  const db = createMockDb({
    'users/admin1': { role: 'admin', displayName: 'Admin T' },
  });
  const verifyCalls = [];
  const { POST } = load('src/app/api/telesale/call/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    '@/firebase/admin-init': {
      adminDb: db,
      adminAuth: {
        verifyIdToken: async (token, checkRevoked) => {
          verifyCalls.push({ token, checkRevoked });
          return { uid: token };
        },
      },
    },
  });

  // Non-object JSON payloads must return 400 (never 500)
  for (const badBody of [null, ['a'], 'string', 123]) {
    const res = await POST(makeReq(badBody, 'admin1'));
    assert.equal(res.status, 400, `Expected 400 for ${JSON.stringify(badBody)}`);
  }

  // Valid log_call executes inside runTransaction and increments counters atomically
  const txBefore = db.txCount;
  const call1 = await POST(
    makeReq(
      {
        mode: 'log_call',
        groupKey: 'phone:0912345678',
        displayPhone: '0912345678',
        disposition: 'no_answer',
      },
      'admin1',
    ),
  );
  assert.equal(call1.status, 200);
  assert.equal(db.txCount, txBefore + 1);
  const body1 = await call1.json();
  assert.equal(body1.contact.totalCalls, 1);
  assert.equal(body1.contact.noAnswerStreak, 1);

  assert.ok(verifyCalls.length > 0 && verifyCalls.every((c) => c.checkRevoked === true));

  // Immediately disable admin1 -> next request must get 403 (no stale RAM actor cache)
  db.records.set('users/admin1', { role: 'admin', displayName: 'Admin T', disabled: true });
  const callDisabled = await POST(
    makeReq(
      {
        mode: 'log_call',
        groupKey: 'phone:0912345678',
        disposition: 'answered_verified',
      },
      'admin1',
    ),
  );
  assert.equal(callDisabled.status, 403);
});

test('deals POST and PATCH preserve 0 totalLandlordCommission when all installments are cancelled', async () => {
  const db = createMockDb({
    'users/admin1': { role: 'admin', displayName: 'Admin Deal' },
  });
  const authMock = { verifyIdToken: async (token) => ({ uid: token }) };
  const dealsRoute = load('src/app/api/deals/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    '@/firebase/admin-init': { adminDb: db, adminAuth: authMock },
    '@/lib/telegram-bot': {
      lookupApartmentRawInfo: async () => null,
      notifyTelegramNewDeal: async () => {},
      notifyTelegramSafe: async () => {},
    },
  });
  const dealIdRoute = load('src/app/api/deals/[id]/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    '@/firebase/admin-init': { adminDb: db, adminAuth: authMock },
  });

  const postRes = await dealsRoute.POST(
    makeReq(
      {
        stage: 'signed',
        apartmentId: 'apt1',
        apartmentCode: 'HR-0001',
        apartmentTitle: 'Studio',
        district: 'Tây Hồ',
        landlordName: 'Chủ A',
        landlordPhone: '0912345678',
        clientName: 'Khách B',
        clientPhone: '0987654321',
        monthlyRent: 10_000_000,
        leaseStartDate: '2026-01-01',
        leaseMonths: 12,
        paymentCycleMonths: 12,
        totalLandlordCommission: 10_000_000,
        ctvSplitPercent: 50,
        installments: [
          {
            id: 'inst-1',
            label: 'Đợt 1',
            dueDate: '2026-01-01',
            landlordAmount: 10_000_000,
            landlordStatus: 'cancelled',
            ctvAmount: 5_000_000,
            ctvStatus: 'cancelled',
          },
        ],
      },
      'admin1',
    ),
  );
  assert.equal(postRes.status, 200);
  const createdBody = await postRes.json();
  assert.equal(createdBody.deal.totalLandlordCommission, 0);

  const patchRes = await dealIdRoute.PATCH(
    makeReq(
      {
        action: 'toggle_landlord',
        installmentId: 'inst-1',
        landlordStatus: 'cancelled',
      },
      'admin1',
    ),
    { params: Promise.resolve({ id: createdBody.id }) },
  );
  assert.equal(patchRes.status, 200);
  assert.equal(db.records.get(`deals/${createdBody.id}`).totalLandlordCommission, 0);
});

test('proposals/[id] rejects select on archived proposals (400) and does not overwrite confirmed bookings on retry', async () => {
  const db = createMockDb({
    'proposals/DX-ARCHIVED': {
      status: 'archived',
      apartmentIds: ['apt1'],
      advisorUid: 'ctv1',
      advisorName: 'CTV',
      advisorRole: 'collaborator',
    },
    'proposals/DX-ACTIVE': {
      status: 'active',
      apartmentIds: ['apt1'],
      advisorUid: 'ctv1',
      advisorName: 'CTV',
      advisorPhone: '0909111222',
      advisorRole: 'collaborator',
    },
    'apartments/apt1': {
      submissionStatus: 'published',
      status: 'available',
      ownerAdminId: 'admin1',
      publicNumber: 12,
      title: 'Studio 12',
    },
    'apartments/apt1/private/contact': { address: '12 Tây Hồ' },
    'apartments/apt1/private/staff': { sourceCode: 'HR-12', commission: '50%' },
    'ctv_bookings/proposal_DX-ACTIVE_apt1': {
      status: 'confirmed',
      apartmentId: 'apt1',
      proposalId: 'DX-ACTIVE',
    },
  });

  const { PATCH } = load('src/app/api/proposals/[id]/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts', increment: (n) => n } },
    '@/firebase/admin-init': {
      adminDb: db,
      adminAuth: { verifyIdToken: async (t) => ({ uid: t }) },
    },
    '@/lib/telegram-bot': {
      attributionSchema: require('zod').z.any().optional().nullable(),
      buildApartmentRawInfo: (id, apt) => ({ id, title: apt.title }),
      notifyTelegramProposalConfirmed: async () => {},
      notifyTelegramSafe: async () => {},
    },
  });

  const selectPayload = {
    action: 'select',
    clientSelectedIds: ['apt1'],
    clientName: 'Khách',
    clientPhone: '0912345678',
    viewingDate: futureDate(4),
    viewingTime: '14:00',
    viewingMode: 'in_person',
  };

  const archivedRes = await PATCH(makeReq(selectPayload), {
    params: Promise.resolve({ id: 'DX-ARCHIVED' }),
  });
  assert.equal(archivedRes.status, 400);
  assert.equal(db.records.has('ctv_bookings/proposal_DX-ARCHIVED_apt1'), false);

  const retryActiveRes = await PATCH(makeReq(selectPayload), {
    params: Promise.resolve({ id: 'DX-ACTIVE' }),
  });
  assert.equal(retryActiveRes.status, 200);
  assert.equal(
    db.records.get('ctv_bookings/proposal_DX-ACTIVE_apt1').status,
    'confirmed',
    'Repeat select must not reset an already-confirmed booking back to pending',
  );
});

test('landlord-actions.ts and all 13 legacy/unauthenticated actions.ts exports are removed', async () => {
  assert.equal(
    fs.existsSync(path.resolve('src/app/landlord-actions.ts')),
    false,
    'Dead unauthenticated src/app/landlord-actions.ts must remain deleted',
  );

  const actions = load('src/app/actions.ts', {
    '@/firebase/admin-init': { adminDb: createMockDb(), adminAuth: { verifyIdToken: async () => ({ uid: 'u' }) } },
    '@/lib/apartment-cache': { revalidateApartmentListings: async () => {} },
    '@/ai/flows/generate-listing-summary': {
      generateListingSummary: async () => ({}),
      generateListingSummariesBatch: async () => ({ results: {}, errors: {} }),
    },
    '@/lib/data': {
      getApartments: async () => ({ apartments: [], totalResults: 0, nextCursor: null }),
      getCachedHomeApartmentsPage: async () => ({ apartments: [], totalResults: 0, nextCursor: null }),
      getCachedLoadMoreApartments: async () => ({ apartments: [], totalResults: 0, nextCursor: null }),
    },
  });

  const removedExports = [
    'getUnmigratedApartmentsAction',
    'migrateApartmentsBatchAction',
    'getUnmigratedAiApartmentsAction',
    'migrateAiApartmentsBatchAction',
    'backfillSubmissionStatusAction',
    'createOrUpdateApartmentAction',
    'deleteApartmentAction',
    'pushApartmentAction',
    'pushApartmentsBatchAction',
    'createUserDocument',
    'updateUserProfileAction',
    'toggleFavoriteAction',
    'checkFavoriteStatusAction',
  ];

  for (const name of removedExports) {
    assert.equal(
      name in actions,
      false,
      `Legacy unauthenticated export ${name} must be removed from src/app/actions.ts`,
    );
  }
});

test('checkGuestBookingAntiAbuse blocks +84/84/hyphenated phone variants and enforces 5/15m IP cap inside runTransaction', async () => {
  const db = createMockDb({
    'guest_consultations/g1': {
      status: 'pending',
      apartmentId: 'apt-1',
      normalizedPhone: '0912345678',
      phone: '0912345678',
    },
    'user_bookings/u1': {
      status: 'pending',
      apartmentId: 'apt-2',
      phone: '+84912345678',
    },
    'guest_consultations/g2': {
      status: 'pending',
      apartmentId: 'apt-3',
      normalizedPhone: '0912345678',
      phone: '84912345678',
    },
  });

  const { checkGuestBookingAntiAbuse } = load('src/lib/booking-anti-abuse.ts', {
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts' } },
  });

  // Duplicate apartment via +84 + hyphens -> blocked with 409
  const dupVariant = await checkGuestBookingAntiAbuse({
    db,
    request: makeReq({}, null, 'https://hanoiresidence.site/api/viewing-bookings', {
      'x-forwarded-for': '203.0.113.10',
    }),
    phone: '+84 912-345-678',
    requestedApartmentIds: ['apt-1'],
  });
  assert.equal(dupVariant.allowed, false);
  assert.equal(dupVariant.status, 409);

  // 4th pending apartment succeeds, 5th exceeds MAX_PENDING_APARTMENTS_PER_GUEST (4) -> 429
  db.records.set('guest_consultations/g3', {
    status: 'pending',
    apartmentId: 'apt-4',
    normalizedPhone: '0912345678',
    phone: '0912345678',
  });
  const capVariant = await checkGuestBookingAntiAbuse({
    db,
    request: makeReq({}, null, 'https://hanoiresidence.site/api/viewing-bookings', {
      'x-forwarded-for': '203.0.113.10',
    }),
    phone: '84-912-345-678',
    requestedApartmentIds: ['apt-5'],
  });
  assert.equal(capVariant.allowed, false);
  assert.equal(capVariant.status, 429);

  // Transactional 5/15m IP cap across distinct phones
  const ipHeaders = { 'x-forwarded-for': '198.51.100.77' };
  const txBefore = db.txCount;
  for (let i = 1; i <= 5; i += 1) {
    const res = await checkGuestBookingAntiAbuse({
      db,
      request: makeReq({}, null, 'https://hanoiresidence.site/api/viewing-bookings', ipHeaders),
      phone: `093810203${i}`,
      requestedApartmentIds: [`fresh-${i}`],
    });
    assert.equal(res.allowed, true, `Request ${i} within 5/15m IP cap should pass`);
  }
  assert.equal(db.txCount, txBefore + 5);

  const sixth = await checkGuestBookingAntiAbuse({
    db,
    request: makeReq({}, null, 'https://hanoiresidence.site/api/viewing-bookings', ipHeaders),
    phone: '0938102039',
    requestedApartmentIds: ['fresh-6'],
  });
  assert.equal(sixth.allowed, false);
  assert.equal(sixth.status, 429);
});

test('POST /api/access revoking landlord clears request data & sets rejected; terminatePartnershipClient delegates to accessApi', async () => {
  const db = createMockDb({
    'users/admin1': { role: 'admin', displayName: 'Admin One' },
    'users/landlord1': {
      role: 'landlord',
      displayName: 'Landlord One',
      landlordApprovalStatus: 'approved',
      landlordRequestData: { phone: '0911223344', company: 'Demo' },
      landlordRequestSubmittedAt: '2026-01-01T00:00:00.000Z',
    },
  });

  const { POST } = load('src/app/api/access/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    'firebase-admin/firestore': {
      FieldValue: {
        serverTimestamp: () => 'ts',
        delete: () => DELETE_SENTINEL,
      },
    },
    '@/firebase/admin-init': {
      adminDb: db,
      adminAuth: {
        verifyIdToken: async (token) => ({ uid: token }),
        updateUser: async () => {},
        revokeRefreshTokens: async () => {},
      },
    },
  });

  const res = await POST(
    makeReq(
      { action: 'role', uid: 'landlord1', role: 'user', approveLandlord: false },
      'admin1',
    ),
  );
  assert.equal(res.status, 200);
  const updated = db.records.get('users/landlord1');
  assert.equal(updated.role, 'user');
  assert.equal(updated.landlordApprovalStatus, 'rejected');
  assert.equal('landlordRequestData' in updated, false);
  assert.equal('landlordRequestSubmittedAt' in updated, false);

  // Verify terminatePartnershipClient delegates role revocation to accessApi('role', ...) without client updateDoc on users,
  // and follows commit 2a2515a scoped cache invalidation:
  // - 0 deleted apartments -> skips revalidateApartmentCacheAction to avoid redundant cache churn
  // - >=1 deleted apartments -> deletes private/contact, private/staff, root doc, and calls revalidateApartmentCacheAction(token, deletedIds)
  let mockDocs = [];
  const accessApiCalls = [];
  const updateDocCalls = [];
  const deleteDocPaths = [];
  const revalidateCalls = [];
  const { terminatePartnershipClient } = load('src/lib/landlord-admin-client.ts', {
    '@/firebase': {
      db: {},
      auth: { currentUser: { getIdToken: async () => 'admin-id-token' } },
    },
    'firebase/firestore': {
      collection: () => ({}),
      query: () => ({}),
      where: () => ({}),
      orderBy: () => ({}),
      getDocs: async () => ({ docs: mockDocs, size: mockDocs.length }),
      doc: (_db, ...segments) => ({ path: segments.join('/') }),
      getDoc: async () => ({ exists: () => false }),
      updateDoc: async (...args) => {
        updateDocCalls.push(args);
      },
      deleteDoc: async (ref) => {
        deleteDocPaths.push(ref.path);
      },
      deleteField: () => ({}),
      writeBatch: () => ({}),
      Timestamp: { now: () => ({ seconds: 1, nanoseconds: 0 }) },
    },
    '@/lib/access-client': {
      customerAccessApi: async () => ({}),
      accessApi: async (action, payload) => {
        accessApiCalls.push({ action, payload });
        return { ok: true };
      },
    },
    '@/app/actions': {
      revalidateApartmentCacheAction: async (token, apartmentIds) => {
        revalidateCalls.push({ token, apartmentIds });
      },
    },
    '@/lib/notifications': { createNotification: async () => {}, notifyAdmins: async () => {} },
    '@/lib/telegram-client': { triggerTelegramEvent: async () => {} },
    '@/lib/apartment-pii': {
      mergeApartmentPrivateDocs: (a) => a,
      splitApartmentWritePayload: (a) => a,
    },
  });

  // Case 1: Landlord has 0 apartments -> skip revalidateApartmentCacheAction (commit 2a2515a)
  mockDocs = [];
  const termEmptyRes = await terminatePartnershipClient('landlord1');
  assert.equal(termEmptyRes.success, true);
  assert.equal(termEmptyRes.deletedApartmentsCount, 0);
  assert.equal(updateDocCalls.length, 0);
  assert.deepEqual(deleteDocPaths, []);
  assert.deepEqual(revalidateCalls, []);
  assert.deepEqual(accessApiCalls, [
    { action: 'role', payload: { uid: 'landlord1', role: 'user', approveLandlord: false } },
  ]);

  // Case 2: Landlord has apartments -> delete private/contact, private/staff, root doc & revalidate exact deletedIds
  mockDocs = [{ id: 'apt-ll-1' }];
  const termWithAptsRes = await terminatePartnershipClient('landlord1');
  assert.equal(termWithAptsRes.success, true);
  assert.equal(termWithAptsRes.deletedApartmentsCount, 1);
  assert.equal(updateDocCalls.length, 0);
  assert.deepEqual(
    deleteDocPaths.slice().sort(),
    [
      'apartments/apt-ll-1',
      'apartments/apt-ll-1/private/contact',
      'apartments/apt-ll-1/private/staff',
    ],
  );
  assert.deepEqual(revalidateCalls, [
    { token: 'admin-id-token', apartmentIds: ['apt-ll-1'] },
  ]);
  assert.equal(accessApiCalls.length, 2);
});

test('proposals/[id] PATCH returns 500 when transaction throws and DELETE rejects disabled staff with 403', async () => {
  const db = createMockDb({
    'users/ctv_disabled': { role: 'collaborator', displayName: 'Locked CTV', disabled: true },
    'proposals/DX-ERR': {
      status: 'active',
      apartmentIds: ['apt1'],
      advisorUid: 'ctv_disabled',
      advisorName: 'CTV',
      advisorPhone: '0909111222',
      advisorRole: 'collaborator',
    },
    'apartments/apt1': {
      submissionStatus: 'published',
      status: 'available',
      ownerAdminId: 'admin1',
      publicNumber: 12,
      title: 'Studio 12',
    },
    'apartments/apt1/private/contact': { address: '12 Tây Hồ' },
    'apartments/apt1/private/staff': { sourceCode: 'HR-12', commission: '50%' },
  });

  const failingTxDb = {
    ...db,
    runTransaction: async () => {
      throw new Error('Simulated Firestore transaction failure');
    },
  };

  const { PATCH, DELETE } = load('src/app/api/proposals/[id]/route.ts', {
    'next/server': { NextResponse: MockNextResponse },
    'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'ts', increment: (n) => n } },
    '@/firebase/admin-init': {
      adminDb: failingTxDb,
      adminAuth: { verifyIdToken: async (t) => ({ uid: t }) },
    },
    '@/lib/telegram-bot': {
      attributionSchema: require('zod').z.any().optional().nullable(),
      buildApartmentRawInfo: (id, apt) => ({ id, title: apt.title }),
      notifyTelegramProposalConfirmed: async () => {},
      notifyTelegramSafe: async () => {},
    },
  });

  const patchRes = await PATCH(
    makeReq({
      action: 'select',
      clientSelectedIds: ['apt1'],
      clientName: 'Khách',
      clientPhone: '0912345678',
      viewingDate: futureDate(4),
      viewingTime: '14:00',
      viewingMode: 'in_person',
    }),
    { params: Promise.resolve({ id: 'DX-ERR' }) },
  );
  assert.equal(patchRes.status, 500);

  const deleteRes = await DELETE(makeReq({}, 'ctv_disabled'), {
    params: Promise.resolve({ id: 'DX-ERR' }),
  });
  assert.equal(deleteRes.status, 403);
  assert.equal(db.records.has('proposals/DX-ERR'), true);
});
