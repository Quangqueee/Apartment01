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

function makeFakeSlaDb(collectionsSeed = {}) {
  const store = new Map();
  const updates = [];

  for (const [col, docs] of Object.entries(collectionsSeed)) {
    for (const [id, data] of Object.entries(docs)) {
      store.set(`${col}/${id}`, { ...data });
    }
  }

  function docRef(path) {
    return {
      path,
      id: path.split('/').pop(),
      async get() {
        return new FakeDocSnapshot(this.id, store.get(path), this);
      },
      async update(patch) {
        const cur = store.get(path) || {};
        store.set(path, { ...cur, ...patch });
        updates.push({ path, patch });
      },
    };
  }

  return {
    store,
    updates,
    doc(path) {
      return docRef(path);
    },
    collection(colName) {
      const filters = [];
      let limitCount = null;
      const queryObj = {
        where(field, op, value) {
          filters.push({ field, op, value });
          return queryObj;
        },
        limit(n) {
          limitCount = n;
          return queryObj;
        },
        async get() {
          const matched = [];
          for (const [path, data] of store.entries()) {
            if (!path.startsWith(`${colName}/`)) continue;
            let ok = true;
            for (const f of filters) {
              const val = data[f.field];
              if (f.op === '==' && val !== f.value) ok = false;
              if (f.op === 'in' && (!Array.isArray(f.value) || !f.value.includes(val))) ok = false;
            }
            if (ok) {
              const id = path.slice(colName.length + 1);
              matched.push(new FakeDocSnapshot(id, data, docRef(path)));
            }
          }
          const docs = limitCount !== null ? matched.slice(0, limitCount) : matched;
          return { docs, empty: docs.length === 0, size: docs.length };
        },
      };
      return queryObj;
    },
    batch() {
      const ops = [];
      return {
        update(ref, patch) {
          ops.push({ path: ref.path, patch });
        },
        async commit() {
          for (const op of ops) {
            const cur = store.get(op.path) || {};
            store.set(op.path, { ...cur, ...op.patch });
            updates.push(op);
          }
        },
      };
    },
  };
}

function withTelegramEnv(fn) {
  const keys = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_ENABLED', 'TELEGRAM_CRON_SECRET'];
  const prev = {};
  for (const k of keys) prev[k] = process.env[k];
  process.env.TELEGRAM_BOT_TOKEN = 'bot-token-test';
  process.env.TELEGRAM_CHAT_ID = '-1001234567890';
  process.env.TELEGRAM_ENABLED = 'true';
  process.env.TELEGRAM_CRON_SECRET = 'cron-secret-value-123';
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const k of keys) {
        if (prev[k] === undefined) delete process.env[k];
        else process.env[k] = prev[k];
      }
    });
}

test('formatAttributionLine, notifyTelegramViewingBooking, and notifyTelegramCustomRequestBooking include Nguồn and Trang đích lines', async () => {
  await withTelegramEnv(async () => {
    const sentMessages = [];
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      sentMessages.push(JSON.parse(opts.body));
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { message_id: 101 } }),
        text: async () => JSON.stringify({ ok: true, result: { message_id: 101 } }),
      };
    };

    try {
      const bot = load('src/lib/telegram-bot.ts', {
        'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'SERVER_TS' } },
      });

      const line = bot.formatAttributionLine({
        firstTouch: { utmSource: 'facebook', utmCampaign: 'q1_studio', landingPath: '/tay-ho' },
        lastTouch: { utmSource: 'google', utmCampaign: 'search_cg', landingPath: '/cau-giay' },
      });
      assert.match(line, /<b>Nguồn:<\/b> google \/ search_cg/);
      assert.match(line, /<b>Trang đích:<\/b> <code>\/cau-giay<\/code>/);

      const organicLine = bot.formatAttributionLine(null);
      assert.match(organicLine, /<b>Nguồn:<\/b> Organic/);

      await bot.notifyTelegramViewingBooking({
        source: 'guest',
        bookingId: 'b-1',
        apartment: { id: 'apt-1', title: 'Studio Hồ Tây', district: 'Tây Hồ', price: 10 },
        clientName: 'Minh Anh',
        clientPhone: '0912345678',
        slots: [{ date: '2026-12-25', time: '14:00' }],
        attribution: {
          firstTouch: { fbclid: 'fb1', landingPath: '/tay-ho' },
          lastTouch: { utmSource: 'tiktok', utmCampaign: 'video_1', landingPath: '/apartments/apt-1' },
        },
      });

      await bot.notifyTelegramCustomRequestBooking({
        bookingId: 'cr-1',
        customerName: 'Thu Hà',
        customerPhone: '0987654321',
        district: 'Cầu Giấy',
        budgetRange: '8 - 10 triệu',
        moveInTimeframe: 'Trong tháng này',
        attribution: {
          firstTouch: { gclid: 'g1', landingPath: '/tim-kiem' },
          lastTouch: { gclid: 'g1', landingPath: '/tim-kiem' },
        },
      });

      assert.equal(sentMessages.length, 2);
      assert.match(sentMessages[0].text, /<b>Nguồn:<\/b> tiktok \/ video_1/);
      assert.match(sentMessages[0].text, /<b>Trang đích:<\/b> <code>\/apartments\/apt-1<\/code>/);
      assert.match(sentMessages[1].text, /<b>Nguồn:<\/b> Google Ads/);
      assert.match(sentMessages[1].text, /<b>Trang đích:<\/b> <code>\/tim-kiem<\/code>/);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});

test('runTelegramSlaCheck alerts only pending/awaiting_payment bookings > 10m without slaAlertedAt and stamps slaAlertedAt after send', async () => {
  await withTelegramEnv(async () => {
    const sentMessages = [];
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      sentMessages.push(JSON.parse(opts.body));
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, result: { message_id: 202 } }),
        text: async () => JSON.stringify({ ok: true, result: { message_id: 202 } }),
      };
    };

    try {
      const bot = load('src/lib/telegram-bot.ts', {
        'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'SERVER_TS' } },
      });

      const nowMs = Date.UTC(2026, 11, 21, 12, 0, 0);
      const oldIso = new Date(nowMs - 15 * 60 * 1000).toISOString();
      const freshIso = new Date(nowMs - 5 * 60 * 1000).toISOString();

      const db = makeFakeSlaDb({
        user_bookings: {
          'u-overdue': {
            status: 'pending',
            clientName: 'User Overdue',
            clientPhone: '0901111111',
            apartmentTitle: 'Căn 1',
            createdAt: oldIso,
          },
          'u-fresh': {
            status: 'pending',
            clientName: 'User Fresh',
            clientPhone: '0902222222',
            createdAt: freshIso,
          },
          'u-already': {
            status: 'pending',
            clientName: 'User Alerted',
            clientPhone: '0903333333',
            createdAt: oldIso,
            slaAlertedAt: oldIso,
          },
          'u-confirmed': {
            status: 'confirmed',
            clientName: 'User Confirmed',
            clientPhone: '0904444444',
            createdAt: oldIso,
          },
        },
        ctv_bookings: {
          'c-overdue': {
            status: 'pending',
            clientName: 'CTV Overdue',
            clientPhone: '0905555555',
            createdAt: { toMillis: () => nowMs - 12 * 60 * 1000 },
          },
        },
        guest_consultations: {
          'g-overdue': {
            status: 'pending',
            name: 'Guest Custom',
            phone: '0906666666',
            type: 'custom_request',
            createdAt: oldIso,
          },
        },
        stay_bookings: {
          's-awaiting': {
            status: 'awaiting_payment',
            guestName: 'Stay Guest',
            guestPhone: '0907777777',
            createdAt: oldIso,
          },
        },
      });

      const res = await bot.runTelegramSlaCheck(db, { nowMs, thresholdMinutes: 10 });
      assert.equal(res.checkedCount, 6);
      assert.equal(res.overdueCount, 4);
      assert.equal(res.alertedCount, 4);
      assert.equal(res.ok, true);
      assert.equal(sentMessages.length, 1);
      assert.match(sentMessages[0].text, /CẢNH BÁO SLA: 4 ĐƠN CHỜ XÁC NHẬN QUÁ 10 PHÚT/);
      assert.match(sentMessages[0].text, /User Overdue/);
      assert.match(sentMessages[0].text, /CTV Overdue/);
      assert.match(sentMessages[0].text, /Guest Custom/);
      assert.match(sentMessages[0].text, /Stay Guest/);
      assert.doesNotMatch(sentMessages[0].text, /User Fresh/);
      assert.doesNotMatch(sentMessages[0].text, /User Alerted/);

      assert.equal(db.store.get('user_bookings/u-overdue').slaAlertedAt, 'SERVER_TS');
      assert.equal(db.store.get('ctv_bookings/c-overdue').slaAlertedAt, 'SERVER_TS');
      assert.equal(db.store.get('guest_consultations/g-overdue').slaAlertedAt, 'SERVER_TS');
      assert.equal(db.store.get('stay_bookings/s-awaiting').slaAlertedAt, 'SERVER_TS');
      assert.equal(db.store.get('user_bookings/u-fresh').slaAlertedAt, undefined);

      // Re-running immediately should skip all 4 newly stamped bookings
      const res2 = await bot.runTelegramSlaCheck(db, { nowMs, thresholdMinutes: 10 });
      assert.equal(res2.overdueCount, 0);
      assert.equal(res2.alertedCount, 0);
      assert.equal(sentMessages.length, 1);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});

test('runTelegramSlaCheck does not stamp slaAlertedAt when Telegram send fails', async () => {
  await withTelegramEnv(async () => {
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: false,
      status: 500,
      text: async () => 'Telegram down',
    });

    try {
      const bot = load('src/lib/telegram-bot.ts', {
        'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'SERVER_TS' } },
      });
      const nowMs = Date.UTC(2026, 11, 21, 12, 0, 0);
      const db = makeFakeSlaDb({
        user_bookings: {
          'u-overdue': {
            status: 'pending',
            clientName: 'Fail Test',
            clientPhone: '0901111111',
            createdAt: new Date(nowMs - 20 * 60 * 1000).toISOString(),
          },
        },
      });

      const res = await bot.runTelegramSlaCheck(db, { nowMs, thresholdMinutes: 10 });
      assert.equal(res.overdueCount, 1);
      assert.equal(res.ok, false);
      assert.equal(res.alertedCount, 0);
      assert.equal(db.store.get('user_bookings/u-overdue').slaAlertedAt, undefined);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});

test('GET /api/telegram/digest?mode=sla_check enforces timingSafeEqual secret or admin Bearer auth', async () => {
  await withTelegramEnv(async () => {
    let slaCalls = 0;
    let authRejected = false;
    const digestRoute = load('src/app/api/telegram/digest/route.ts', {
      '@/firebase/admin-init': {
        adminDb: { collection: () => ({}) },
        adminAuth: {
          verifyIdToken: async (token) => {
            if (token === 'admin-ok') return { uid: 'admin-1' };
            authRejected = true;
            throw new Error('Invalid token');
          },
        },
      },
      '@/lib/telegram-bot': {
        getTelegramConfig: () => ({
          configured: true,
          cronSecret: process.env.TELEGRAM_CRON_SECRET,
        }),
        runTelegramSlaCheck: async () => {
          slaCalls += 1;
          return { ok: true, messageId: 500, checkedCount: 3, overdueCount: 1, alertedCount: 1, items: [] };
        },
        buildAndSendTelegramDailyDigest: async () => ({ ok: true }),
      },
    });

    // Wrong secret & no Bearer -> rejected with 401
    const badReq = new NextRequest('http://localhost/api/telegram/digest?mode=sla_check&secret=wrong-secret');
    const badRes = await digestRoute.GET(badReq);
    assert.equal(badRes.status, 401);
    assert.equal(slaCalls, 0);

    // Valid x-cron-secret -> runs SLA check
    const headerReq = new NextRequest('http://localhost/api/telegram/digest?mode=sla_check', {
      headers: { 'x-cron-secret': 'cron-secret-value-123' },
    });
    const headerRes = await digestRoute.GET(headerReq);
    assert.equal(headerRes.status, 200);
    const headerBody = await headerRes.json();
    assert.equal(headerBody.ok, true);
    assert.equal(headerBody.mode, 'sla_check');
    assert.equal(headerBody.alertedCount, 1);

    // Valid ?secret= -> runs SLA check
    const queryReq = new NextRequest(
      'http://localhost/api/telegram/digest?mode=sla_check&secret=cron-secret-value-123',
    );
    const queryRes = await digestRoute.GET(queryReq);
    assert.equal(queryRes.status, 200);

    // Valid admin Bearer -> runs SLA check
    const bearerReq = new NextRequest('http://localhost/api/telegram/digest?mode=sla_check', {
      headers: { authorization: 'Bearer admin-ok' },
    });
    // Note: Bearer admin auth in digest/route.ts checks users/{uid}.role
    const bearerRes = await (async () => {
      const fakeDigestWithDb = load('src/app/api/telegram/digest/route.ts', {
        '@/firebase/admin-init': {
          adminDb: {
            doc: () => ({
              get: async () => ({ exists: true, data: () => ({ role: 'admin', disabled: false }) }),
            }),
          },
          adminAuth: {
            verifyIdToken: async (token) => {
              if (token === 'admin-ok') return { uid: 'admin-1' };
              throw new Error('Invalid token');
            },
          },
        },
        '@/lib/telegram-bot': {
          getTelegramConfig: () => ({
            configured: true,
            cronSecret: process.env.TELEGRAM_CRON_SECRET,
          }),
          runTelegramSlaCheck: async () => {
            slaCalls += 1;
            return { ok: true, messageId: 501, checkedCount: 3, overdueCount: 1, alertedCount: 1, items: [] };
          },
          buildAndSendTelegramDailyDigest: async () => ({ ok: true }),
        },
      });
      return fakeDigestWithDb.GET(bearerReq);
    })();
    assert.equal(bearerRes.status, 200);
    assert.equal(slaCalls, 3);
    assert.equal(authRejected, false);
  });
});

test('POST /api/telegram/admin with action sla_check requires admin and runs runTelegramSlaCheck', async () => {
  await withTelegramEnv(async () => {
    let slaCalls = 0;
    class MockServerAuthError extends Error {
      constructor(status, message) {
        super(message);
        this.status = status;
      }
    }
    const adminRoute = load('src/app/api/telegram/admin/route.ts', {
      '@/firebase/admin-init': { adminDb: { collection: () => ({}) } },
      '@/lib/server-auth': {
        ServerAuthError: MockServerAuthError,
        requireAdmin: async (req) => {
          if (req.headers.get('authorization') === 'Bearer admin-ok') {
            return { uid: 'admin-1', displayName: 'Admin', role: 'admin' };
          }
          throw new MockServerAuthError(401, 'Unauthorized');
        },
        authErrorResponse: (err) =>
          err && err.status
            ? Response.json({ error: err.message }, { status: err.status })
            : null,
      },
      '@/lib/telegram-bot': {
        getTelegramConfig: () => ({ configured: true, botToken: 'x', chatId: 'y', enabled: true }),
        maskTelegramChatId: (c) => c,
        runTelegramSlaCheck: async () => {
          slaCalls += 1;
          return { ok: true, messageId: 777, checkedCount: 2, overdueCount: 1, alertedCount: 1, items: [] };
        },
        buildAndSendTelegramDailyDigest: async () => ({ ok: true }),
        sendTelegramTestMessage: async () => ({ ok: true }),
      },
    });

    const unauthReq = new NextRequest('http://localhost/api/telegram/admin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'sla_check' }),
    });
    const unauthRes = await adminRoute.POST(unauthReq);
    assert.equal(unauthRes.status, 401);
    assert.equal(slaCalls, 0);

    const okReq = new NextRequest('http://localhost/api/telegram/admin', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer admin-ok',
      },
      body: JSON.stringify({ action: 'sla_check' }),
    });
    const okRes = await adminRoute.POST(okReq);
    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.ok, true);
    assert.equal(body.alertedCount, 1);
    assert.equal(slaCalls, 1);
  });
});
