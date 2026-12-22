const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

const rows = new Map();
beforeEach(() => {
  rows.clear();
  rows.set('users/admin_a', { role: 'admin', displayName: 'Agent A' });
  rows.set('users/admin_b', { role: 'admin', displayName: 'Agent B' });
  rows.set('ctv_bookings/booking', { ownerAdminId: 'admin_a', ctvId: 'ctv', apartmentCode: 'HR-apt', status: 'pending' });
});
const snap = path => ({ exists: rows.has(path), data: () => rows.get(path) });
const makeCollectionQuery = (name, filters = [], max = Infinity) => ({
  path: name,
  where: (field, op, value) => makeCollectionQuery(name, [...filters, { field, op, value }], max),
  limit: n => makeCollectionQuery(name, filters, n),
  get: async () => ({
    docs: [...rows.entries()]
      .filter(([p, d]) =>
        p.startsWith(`${name}/`) &&
        !p.slice(name.length + 1).includes('/') &&
        filters.every(({ field, op, value }) =>
          op === 'in'
            ? Array.isArray(value) && value.includes(d[field])
            : d[field] === value,
        ),
      )
      .slice(0, max)
      .map(([p, d]) => ({ id: p.slice(name.length + 1), data: () => d })),
  }),
});
const db = {
  doc: path => ({ path, get: async () => snap(path) }),
  collection: name => makeCollectionQuery(name),
  runTransaction: async callback => callback({
    get: async ref => ref.get ? ref.get() : snap(ref.path),
    update: (ref, patch) => rows.set(ref.path, { ...rows.get(ref.path), ...patch }),
    create: (ref, data) => { if (rows.has(ref.path)) throw new Error('duplicate'); rows.set(ref.path, data); },
  }),
};
const { POST } = load('src/app/api/viewing-bookings/confirm/route.ts', {
  'next/server': { NextResponse: { json: (body, options = {}) => ({ status: options.status || 200, json: async () => body }) } },
  'firebase-admin/firestore': { FieldValue: { serverTimestamp: () => 'timestamp' } },
  '@/firebase/admin-init': { adminDb: db, adminAuth: { verifyIdToken: async token => ({ uid: token }) } },
  '@/lib/viewing-booking': { validateViewingSlots: () => null },
});
const payload = { collection: 'ctv_bookings', bookingId: 'booking', date: '2026-11-01', time: '15:00', mode: 'video' };
const call = token => POST({ headers: { get: key => key === 'authorization' ? `Bearer ${token}` : null }, json: async () => payload });

test('assigned owner confirms once with durable notification', async () => {
  const first = await call('admin_a');
  assert.equal(first.status, 200);
  assert.equal((await first.json()).changed, true);
  assert.equal(rows.get('ctv_bookings/booking').status, 'confirmed');
  assert.equal(rows.get('ctv_bookings/booking').confirmedDateTime, '2026-11-01T15:00');
  assert.equal([...rows.keys()].filter(key => key.startsWith('notifications/')).length, 1);
  const retry = await call('admin_a');
  assert.equal((await retry.json()).changed, false);
  assert.equal([...rows.keys()].filter(key => key.startsWith('notifications/')).length, 1);
});

test('any internal admin can confirm viewing bookings; non-staff denied', async () => {
  const response = await call('admin_b');
  assert.equal(response.status, 200);
  assert.equal(rows.get('ctv_bookings/booking').status, 'confirmed');

  rows.set('users/ctv_user', { role: 'collaborator', displayName: 'CTV' });
  rows.set('ctv_bookings/booking', { ownerAdminId: 'admin_a', ctvId: 'ctv', apartmentCode: 'HR-apt', status: 'pending' });
  const denied = await call('ctv_user');
  assert.equal(denied.status, 403);
  assert.equal(rows.get('ctv_bookings/booking').status, 'pending');
});

test('assigned agent confirms own viewing booking and is denied on unassigned bookings', async () => {
  rows.set('users/agent_1', { role: 'agent', displayName: 'NV Dan Khach' });
  assert.equal((await call('agent_1')).status, 403);
  rows.set('ctv_bookings/booking', { ownerAdminId: 'admin_a', assignedAdminId: 'agent_1', ctvId: 'ctv', apartmentCode: 'HR-apt', status: 'pending' });
  assert.equal((await call('agent_1')).status, 200);
  assert.equal(rows.get('ctv_bookings/booking').status, 'confirmed');
  const notifs = [...rows.entries()].filter(([k]) => k.startsWith('notifications/')).map(([, v]) => v);
  assert.ok(notifs.some(n => n.recipientId === 'ctv' && n.type === 'status_update'));
  assert.ok(notifs.some(n => n.recipientId === 'admin_a' && n.type === 'work_update'));
});
