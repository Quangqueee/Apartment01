const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

const records = new Map();
const revalidatedIds = [];
beforeEach(() => {
  records.clear();
  revalidatedIds.length = 0;
  records.set('listingCounters/apartments', { last: 1303 });
  records.set('users/admin', { role: 'admin' });
  records.set('users/landlord', { role: 'landlord' });
  records.set('users/customer', { role: 'user' });
});
const snapshot = path => ({ id: path.split('/').at(-1), exists: records.has(path), data: () => records.get(path) });
const makeDocRef = path => ({
  path,
  id: path.split('/').at(-1),
  get: async () => snapshot(path),
  collection: sub => ({ doc: docId => makeDocRef(`${path}/${sub}/${docId}`) }),
});
const db = {
  doc: makeDocRef,
  collection: name => ({ doc: id => makeDocRef(`${name}/${id || `audit_${records.size + 1}`}`) }),
  runTransaction: async callback => callback({
    get: async ref => snapshot(ref.path),
    create: (ref, data) => { if (records.has(ref.path)) throw new Error('duplicate'); records.set(ref.path, data); },
    set: (ref, data) => records.set(ref.path, data),
    update: (ref, data) => records.set(ref.path, { ...records.get(ref.path), ...data }),
  }),
};
const { POST } = load('src/app/api/apartments/create/route.ts', {
  'next/server': { NextResponse: { json: (body, options = {}) => ({ status: options.status || 200, json: async () => body }) } },
  'next/cache': { revalidateTag: () => {}, revalidatePath: () => {} },
  'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'timestamp' } },
  '@/firebase/admin-init': { adminDb: db, adminAuth: { verifyIdToken: async token => ({ uid: token }) } },
  '@/lib/utils': { generateSearchKeywords: value => [value] },
  '@/lib/apartment-cache': { revalidateApartmentListings: async (apartmentId) => { revalidatedIds.push(apartmentId); } },
});
const id = '704a969a-bd89-45c5-af15-6e7c601e650e';
const common = { title: 'Căn A', roomType: 'studio', district: 'Tây Hồ', area: 35, price: 8,
  details: 'Đủ đồ', imageUrls: [], status: 'available' };
const adminInput = { kind: 'admin', requestId: id, data: {
  ...common, sourceCode: 'OWNER-A12', address: 'Tây Hồ', landlordPhoneNumber: '0812442111', tags: [],
} };
const call = (body, token = 'admin') => POST({ headers: { get: name => name === 'authorization' ? `Bearer ${token}` : null }, json: async () => body });

test('admin creation allocates the next public number and retry does not increment it', async () => {
  const first = await call(adminInput);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { id, publicNumber: 1304, created: true, partnerSync: { status: 'skipped' } });
  assert.equal('sourceCode' in records.get(`apartments/${id}`), false);
  assert.equal(records.get(`apartments/${id}/private/staff`).sourceCode, 'OWNER-A12');
  assert.equal(records.get(`apartments/${id}/private/contact`).address, 'Tây Hồ');
  assert.equal(records.get(`apartments/${id}/private/contact`).landlordPhoneNumber, '0812442111');
  assert.equal(records.get(`apartments/${id}`).publicNumber, 1304);
  assert.equal(records.get('listingCounters/apartments').last, 1304);
  assert.deepEqual(revalidatedIds, [id]);
  const retry = await call(adminInput);
  assert.equal((await retry.json()).created, false);
  assert.equal(records.get('listingCounters/apartments').last, 1304);
  assert.deepEqual(revalidatedIds, [id]);
});

test('landlord creation keeps source code private and uses the same sequence', async () => {
  const result = await call({ kind: 'landlord', requestId: id, data: { ...common, contactPhone: '0812442111' } }, 'landlord');
  assert.equal(result.status, 200);
  assert.equal('sourceCode' in records.get(`apartments/${id}`), false);
  assert.equal(records.get(`apartments/${id}/private/staff`).sourceCode, '');
  assert.equal(records.get(`apartments/${id}/private/contact`).contactPhone, '0812442111');
  assert.equal(records.get(`apartments/${id}`).landlordId, 'landlord');
  assert.equal(records.get(`apartments/${id}`).publicNumber, 1304);
});

test('unauthorized creation and missing counter cannot assign a number', async () => {
  assert.equal((await call(adminInput, 'customer')).status, 403);
  records.delete('listingCounters/apartments');
  assert.equal((await call(adminInput)).status, 503);
  assert.equal(records.has(`apartments/${id}`), false);
});

test('director can save actualLandlordPhone atomically in landlordContacts on creation without leaking it to apartments; admin denied', async () => {
  records.set('users/director', { role: 'director' });
  const withPhone = { ...adminInput, data: { ...adminInput.data, actualLandlordPhone: '0988111222' } };
  // Admin cannot set actualLandlordPhone
  assert.equal((await call(withPhone, 'admin')).status, 403);
  assert.equal(records.has(`apartments/${id}`), false);
  // Director succeeds: saves in landlordContacts & accessAudit, never leaks into apartments doc
  const res = await call(withPhone, 'director');
  assert.equal(res.status, 200);
  const aptDoc = records.get(`apartments/${id}`);
  assert.equal(aptDoc.publicNumber, 1304);
  assert.equal('actualLandlordPhone' in aptDoc, false);
  assert.equal(records.get(`landlordContacts/apartments~${id}`).phone, '0988111222');
  const auditEntries = [...records.entries()].filter(([k]) => k.startsWith('accessAudit/')).map(([, v]) => v);
  assert.equal(auditEntries.length, 1);
  assert.equal(auditEntries[0].action, 'phone-update');
  assert.ok(!JSON.stringify(auditEntries[0]).includes('0988111222'));
});
