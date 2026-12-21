const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

const apartment = { submissionStatus: 'published', status: 'available', ownerAdminId: 'admin', publicNumber: 1304, title: 'Studio Tây Hồ', district: 'Tây Hồ' };
const records = new Map();
beforeEach(() => { records.clear(); records.set('apartments/apt', apartment);
  records.set('apartments/apt/private/contact', { address: '123 Trích Sài, Tây Hồ', landlordPhoneNumber: '0912345678' });
  records.set('apartments/apt/private/staff', { sourceCode: 'INTERNAL-1', commission: '50%', details: 'Raw details', rawTitle: 'Studio Tây Hồ' });
  records.set('users/admin', { role: 'admin', displayName: 'Admin' });
  records.set('users/ctv', { role: 'collaborator', displayName: 'CTV', ownerAdminId: 'admin' });
  records.set('users/other_ctv', { role: 'collaborator', ownerAdminId: 'other' });
});
const snap = path => ({ id: path.split('/').at(-1), exists: records.has(path), data: () => records.get(path) });
const makeDocRef = path => ({
  path,
  id: path.split('/').at(-1),
  get: async () => snap(path),
  collection: sub => ({ doc: docId => makeDocRef(`${path}/${sub}/${docId}`) }),
});
const makeQuery = (name, filters = [], max = Infinity) => ({
  where: (field, op, values) => makeQuery(name, [...filters, { field, op, values }], max),
  limit: n => makeQuery(name, filters, n),
  get: async () => ({
    docs: [...records.entries()]
      .filter(([path, data]) =>
        path.startsWith(`${name}/`) &&
        path.split('/').length === 2 &&
        filters.every(({ field, op, values }) =>
          op === 'in'
            ? Array.isArray(values) && values.includes(data[field])
            : data[field] === values,
        ),
      )
      .slice(0, max)
      .map(([path, data]) => ({ id: path.split('/').at(-1), data: () => data })),
  }),
});
const db = {
  doc: makeDocRef,
  getAll: (...refs) => Promise.all(refs.map(ref => ref.get())),
  collection: name => makeQuery(name),
  runTransaction: async callback => callback({
    get: async ref => snap(ref.path),
    create: (ref, data) => { if (records.has(ref.path)) throw new Error('duplicate create'); records.set(ref.path, data); },
    set: (ref, data, options) => {
      records.set(
        ref.path,
        options?.merge && records.has(ref.path) ? { ...records.get(ref.path), ...data } : data,
      );
    },
    update: (ref, patch) => {
      records.set(ref.path, { ...(records.get(ref.path) || {}), ...patch });
    },
  }),
};
const { POST } = load('src/app/api/viewing-bookings/route.ts', {
  'next/server': { NextResponse: { json: (body, options = {}) => ({ status: options.status || 200, json: async () => body }) } },
  'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'timestamp' } },
  '@/firebase/admin-init': { adminDb: db, adminAuth: { verifyIdToken: async token => ({ uid: token }) } },
  '@/lib/viewing-booking': { validViewingPhone: () => true, validViewingDate: () => true, validateViewingSlots: () => null, formatViewingPhone: value => value },
  '@/lib/turnstile': { verifyTurnstileToken: async () => ({ ok: true, skipped: true }) },
});
const requestId = '704a969a-bd89-45c5-af15-6e7c601e650e';
const input = { requestId, apartmentId: 'apt', name: 'Guest Test', phone: '0812442111',
  viewingMode: 'in_person', contactChannel: 'zalo', slots: [{ date: '2026-11-01', time: '10:00' }] };
const call = (body, token) => POST({ json: async () => body, url: 'https://hanoiresidence.site/api/viewing-bookings', headers: { get: name => name === 'authorization' && token ? `Bearer ${token}` : null } });

test('guest retry returns same booking ID without writing another request', async () => {
  const first = await call(input), firstBody = await first.json();
  assert.equal(first.status, 200);
  assert.equal(firstBody.created, true);
  assert.equal(firstBody.id, requestId);
  assert.equal(records.get(`guest_consultations/${requestId}`).apartmentCode, 'HR-001304');
  const second = await call(input), secondBody = await second.json();
  assert.equal(second.status, 200);
  assert.equal(secondBody.created, false);
  assert.equal([...records.keys()].filter(path => path.startsWith('guest_consultations/')).length, 1);
  assert.equal([...records.keys()].filter(path => path.startsWith('notifications/')).length, 1);
});

test('same request ID cannot be reused with different content', async () => {
  await call(input);
  const response = await call({ ...input, name: 'Another Person' });
  assert.equal(response.status, 409);
  assert.equal([...records.keys()].filter(path => path.startsWith('guest_consultations/')).length, 1);
});

test('CTV must confirm customer consent and cannot claim another role', async () => {
  const withoutConsent = await call(input, 'ctv');
  assert.equal(withoutConsent.status, 400);
  const withConsent = await call({ ...input, clientConsent: true }, 'ctv');
  assert.equal(withConsent.status, 200);
  assert.equal(records.get(`ctv_bookings/${requestId}`).ctvId, 'ctv');
  assert.equal(records.get(`ctv_bookings/${requestId}`).status, 'pending');
});

test('admin can assign any valid collaborator and rejects non-collaborator accounts', async () => {
  const valid = await call({ ...input, adminBookingType: 'ctv', ctvId: 'other_ctv', ctvName: 'Other' }, 'admin');
  assert.equal(valid.status, 200);
  assert.equal(records.get(`ctv_bookings/${requestId}`).ctvId, 'other_ctv');

  records.set('users/normal_user', { role: 'user', displayName: 'User' });
  const invalid = await call({ ...input, requestId: '904a969a-bd89-45c5-af15-6e7c601e650f', adminBookingType: 'ctv', ctvId: 'normal_user', ctvName: 'Not CTV' }, 'admin');
  assert.equal(invalid.status, 403);
});

test('agent (CTV dan khach) retains full CTV viewing-booking capabilities', async () => {
  records.set('users/agent_ctv', { role: 'agent', displayName: 'CTV Dan Khach', phoneNumber: '0911223344' });
  const withoutConsent = await call(input, 'agent_ctv');
  assert.equal(withoutConsent.status, 400);
  const withConsent = await call({ ...input, clientConsent: true }, 'agent_ctv');
  assert.equal(withConsent.status, 200);
  const created = records.get(`ctv_bookings/${requestId}`);
  assert.equal(created.ctvId, 'agent_ctv');
  assert.equal(created.apartmentCode, 'INTERNAL-1');
  assert.equal(created.status, 'pending');

  const adminAttributed = await call({ ...input, requestId: 'a04a969a-bd89-45c5-af15-6e7c601e650e', adminBookingType: 'ctv', ctvId: 'agent_ctv', ctvName: 'CTV Dan Khach' }, 'admin');
  assert.equal(adminAttributed.status, 200);
  assert.equal(records.get('ctv_bookings/a04a969a-bd89-45c5-af15-6e7c601e650e').ctvId, 'agent_ctv');
});
