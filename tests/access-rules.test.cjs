const fs = require('node:fs');
const cp = require('node:child_process');
const pathModule = require('node:path');
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, collectionGroup, query, where, getDocs, writeBatch, serverTimestamp } = require('firebase/firestore');
let env;
// Cache one Firestore instance per uid: writeBatch(db(uid)) and doc(db(uid), …) must share the same instance.
const dbCache = new Map();
const db = uid => {
  const key = uid || '__anon__';
  if (!dbCache.has(key)) dbCache.set(key, uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
  return dbCache.get(key);
};
const path = (uid, name) => doc(db(uid), name);
before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run with Firebase emulators:exec; live Firebase is never used.');
  env = await initializeTestEnvironment({ projectId: 'demo-apartment-access', firestore: { rules: fs.readFileSync('firestore.rules', 'utf8') } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const firestore = context.firestore();
    const seed = {
      'users/director': { role: 'director' }, 'users/admin_a': { role: 'admin' }, 'users/admin_b': { role: 'admin' },
      'users/viewer': { role: 'user' }, 'users/other': { role: 'user' }, 'users/landlord': { role: 'landlord' },
      'users/customer_a': { role: 'user', ownerAdminId: 'admin_a' },
      'users/ctv_a': { role: 'collaborator', ownerAdminId: 'admin_a' },
      'users/unowned': { role: 'user' },
      'apartments/apt': { ownerAdminId: 'admin_a', landlordId: 'landlord', submissionStatus: 'published', title: 'Studio Giáp Nhị', district: 'Hoàng Mai' },
      'apartments/apt/private/contact': { address: 'Số 4 Ngõ 213 Giáp Nhị', landlordPhoneNumber: 'DISPLAY', contactPhone: '0987654321', adminNotes: 'Internal', landlordId: 'landlord' },
      'apartments/apt/private/staff': { sourceCode: 'SRC-101', commission: '50%', details: 'Raw details', rawTitle: 'Studio Số 4 Ngõ 213 Giáp Nhị' },
      'apartments/pending': { landlordId: 'landlord', submissionStatus: 'pending', title: 'Pending studio' },
      'apartments/pending/private/contact': { address: 'Số 9 Pending', landlordPhoneNumber: '0909998888', landlordId: 'landlord' },
      'apartments/pending/private/staff': { sourceCode: 'SRC-PEND', commission: '40%' },
      'short_term_apartments/apt': { submissionStatus: 'published', landlordId: 'landlord' },
      'landlordContacts/apartments~apt': { phone: 'PRIVATE' },
      'landlordContacts/short_term_apartments~apt': { phone: 'PRIVATE_SHORT' },
      'user_bookings/a': { ownerAdminId: 'admin_a', userId: 'customer_a', status: 'pending' },
      'ctv_bookings/a': { ownerAdminId: 'admin_a', ctvId: 'ctv_a', status: 'pending' },
      'guest_consultations/a': { ownerAdminId: 'admin_a', status: 'pending' },
      'user_bookings/b': { ownerAdminId: 'admin_b', userId: 'other', status: 'pending' },
      'user_bookings/unowned': { userId: 'viewer', status: 'pending' },
      'stay_bookings/stay': { userId: 'viewer', status: 'pending' },
      'payments/payment': { userId: 'viewer' },
      'notifications/n': { recipientId: 'viewer', isRead: false },
    };
    await Promise.all(Object.entries(seed).map(([name, data]) => setDoc(doc(firestore, name), data)));
  });
});
after(async () => { if (env) await env.cleanup(); });
const seedGrant = (kind = 'bookings', recipient = 'viewer', active = true) => env.withSecurityRulesDisabled(async context =>
  setDoc(doc(context.firestore(), `shareGrants/admin_a~${kind}~${recipient}`), { ownerAdminId: 'admin_a', kind, recipientUid: recipient, active }));

test('director inherits apartment/stay/payment/notification administration and all managed data', async () => {
  for (const name of ['apartments/pending', 'users/customer_a', 'users/unowned', 'user_bookings/b', 'ctv_bookings/a', 'guest_consultations/a', 'stay_bookings/stay', 'payments/payment', 'notifications/n']) await assertSucceeds(getDoc(path('director', name)));
  await assertSucceeds(updateDoc(path('director', 'apartments/apt'), { title: 'Updated' }));
  await assertSucceeds(updateDoc(path('director', 'stay_bookings/stay'), { status: 'confirmed' }));
  await assertSucceeds(deleteDoc(path('director', 'guest_consultations/a')));
});
test('only director reads private phone by ID/list; admin and all other roles fail direct database reads', async () => {
  for (const name of ['landlordContacts/apartments~apt', 'landlordContacts/short_term_apartments~apt']) {
    await assertSucceeds(getDoc(path('director', name)));
    for (const uid of ['admin_a', 'viewer', 'ctv_a', 'landlord', null]) await assertFails(getDoc(path(uid, name)));
  }
  await assertSucceeds(getDocs(collection(db('director'), 'landlordContacts')));
  await assertFails(getDocs(collection(db('admin_a'), 'landlordContacts')));
  for (const uid of ['director', 'admin_a', 'viewer']) await assertFails(setDoc(path(uid, 'landlordContacts/apartments~apt'), { phone: '123456789' }));
  const publicDoc = await assertSucceeds(getDoc(path(null, 'apartments/apt')));
  const viewerDoc = await assertSucceeds(getDoc(path('viewer', 'apartments/apt')));
  for (const snap of [publicDoc, viewerDoc]) {
    const data = snap.data();
    for (const piiKey of ['address', 'landlordPhoneNumber', 'contactPhone', 'sourceCode', 'commission', 'adminNotes', 'inventorySheetUrl', 'geo', 'actualLandlordPhone', 'ownerPhone']) {
      assert.equal(piiKey in data, false, `Public root apartment must omit ${piiKey}`);
    }
    assert.ok(!JSON.stringify(data).includes('PRIVATE'));
    assert.ok(!JSON.stringify(data).includes('DISPLAY'));
  }
  await assertFails(updateDoc(path('admin_a', 'apartments/apt'), { actualLandlordPhone: '123456789' }));
});
test('admin has full operational read/write on customers and schedules while never reading private phone or audit logs', async () => {
  for (const name of ['users/customer_a', 'users/unowned', 'users/ctv_a', 'user_bookings/a', 'user_bookings/b', 'ctv_bookings/a', 'guest_consultations/a']) await assertSucceeds(getDoc(path('admin_a', name)));
  await assertSucceeds(updateDoc(path('admin_a', 'user_bookings/a'), { status: 'approved' }));
  await assertSucceeds(updateDoc(path('admin_a', 'user_bookings/b'), { status: 'approved' }));
  await assertSucceeds(getDocs(collection(db('admin_a'), 'user_bookings')));
  await assertSucceeds(getDocs(collection(db('admin_a'), 'users')));
  await assertFails(getDoc(path('admin_a', 'landlordContacts/apartments~apt')));
  await assertFails(getDocs(collection(db('admin_a'), 'accessAudit')));
  await assertSucceeds(getDocs(collection(db('director'), 'accessAudit')));
  for (const uid of ['viewer', 'ctv_a', 'landlord', null]) {
    await assertFails(getDoc(path(uid, 'user_bookings/b')));
    await assertFails(getDocs(collection(db(uid), 'users')));
  }
});
test('pending/rejected requests never authorize a direct ID read', async () => {
  for (const status of ['pending', 'rejected']) {
    await env.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), 'shareRequests/r'), {
      ownerAdminId: 'admin_a', kind: 'bookings', status, proposedRecipients: ['viewer'],
    }));
    await assertFails(getDoc(path('viewer', 'user_bookings/a')));
  }
});
test('revoking admin role immediately blocks all operational reads and writes in Firestore rules', async () => {
  await assertSucceeds(getDoc(path('admin_b', 'users/customer_a')));
  await assertSucceeds(getDoc(path('admin_b', 'user_bookings/a')));
  await assertSucceeds(updateDoc(path('admin_b', 'user_bookings/a'), { status: 'contacted', adminNotes: 'Lead handled', updatedAt: serverTimestamp() }));
  // Director revokes admin_b -> role becomes user.
  await env.withSecurityRulesDisabled(async context => updateDoc(doc(context.firestore(), 'users/admin_b'), { role: 'user' }));
  await assertFails(getDoc(path('admin_b', 'users/customer_a')));
  await assertFails(getDoc(path('admin_b', 'user_bookings/a')));
  await assertFails(getDoc(path('admin_b', 'ctv_bookings/a')));
  await assertFails(getDoc(path('admin_b', 'guest_consultations/a')));
  await assertFails(updateDoc(path('admin_b', 'user_bookings/a'), { status: 'approved', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(path('admin_b', 'user_bookings/a')));
  await assertFails(getDoc(path('admin_b', 'landlordContacts/apartments~apt')));
  await assertFails(getDocs(collection(db('admin_b'), 'users')));
});

test('external CTV cannot read shared schedules even with historical grants; personal schedules remain accessible', async () => {
  for (const uid of ['ctv_a', 'viewer', 'landlord']) {
    await seedGrant('bookings', uid);
    await assertFails(getDoc(path(uid, 'user_bookings/a')));
    await assertFails(getDoc(path(uid, 'guest_consultations/a')));
    await assertFails(getDocs(query(collection(db(uid), 'user_bookings'), where('ownerAdminId', '==', 'admin_a'))));
  }
  await assertSucceeds(getDoc(path('ctv_a', 'ctv_bookings/a')));
  await assertSucceeds(getDocs(query(collection(db('ctv_a'), 'ctv_bookings'), where('ctvId', '==', 'ctv_a'))));
  await assertSucceeds(updateDoc(path('ctv_a', 'ctv_bookings/a'), { clientName: 'Own customer' }));
});

test('assignment metadata cannot be spoofed or overwritten directly by clients', async () => {
  await env.withSecurityRulesDisabled(async context => {
    for (const name of ['user_bookings/a', 'ctv_bookings/a', 'guest_consultations/a']) await updateDoc(doc(context.firestore(), name), { assignedAdminId: 'admin_b', assignedBy: 'director' });
  });
  for (const name of ['user_bookings/a', 'ctv_bookings/a', 'guest_consultations/a']) {
    await assertSucceeds(getDoc(path('admin_b', name)));
    await assertSucceeds(updateDoc(path('admin_b', name), { status: 'contacted', adminNotes: 'Lead handled', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(path('admin_b', name), { ownerAdminId: 'admin_b' }));
    await assertFails(updateDoc(path('admin_b', name), { assignedAdminId: 'admin_a' }));
    await assertFails(updateDoc(path('admin_a', name), { assignedAdminId: 'admin_a' }));
    await assertFails(updateDoc(path('director', name), { assignedAdminId: 'admin_a' })); // Server API only.
  }
  await assertSucceeds(getDocs(query(collection(db('admin_b'), 'user_bookings'), where('assignedAdminId', '==', 'admin_b'))));
  await assertFails(getDoc(path('admin_b', 'landlordContacts/apartments~apt')));
  await assertFails(setDoc(path('admin_a', 'user_bookings/forged_assignment'), { ownerAdminId: 'admin_a', assignedAdminId: 'admin_b' }));
  await assertFails(setDoc(path('viewer', 'user_bookings/forged_assignment'), { userId: 'viewer', apartmentId: 'apt', status: 'pending', ownerAdminId: 'admin_a', assignedAdminId: 'admin_b' }));
  await assertFails(setDoc(path('ctv_a', 'ctv_bookings/forged_assignment'), { ctvId: 'ctv_a', apartmentId: 'apt', status: 'pending', ownerAdminId: 'admin_a', assignedAdminId: 'admin_b' }));
});
test('CTV and customer scopes independent; read grant never gives write/delete/share', async () => {
  await seedGrant('collaborators');
  await assertSucceeds(getDoc(path('viewer', 'users/ctv_a')));
  await assertFails(getDoc(path('viewer', 'users/customer_a')));
  await seedGrant('customers'); await seedGrant('bookings');
  await env.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), 'customerVisibility/customer_a'), { legacy: true, adminReaders: [] }));
  await assertSucceeds(getDoc(path('viewer', 'users/customer_a')));
  for (const name of ['users/customer_a', 'users/ctv_a', 'user_bookings/a', 'ctv_bookings/a', 'guest_consultations/a']) {
    await assertFails(updateDoc(path('viewer', name), { phone: '123456789' }));
    await assertFails(deleteDoc(path('viewer', name)));
    await assertFails(updateDoc(path('viewer', name), { ownerAdminId: 'viewer' }));
  }
  await assertFails(setDoc(path('viewer', 'shareGrants/admin_a~bookings~other'), { active: true }));
});
test('all admins read customers and operational metadata while direct writes to metadata and staff profiles stay blocked', async () => {
  await env.withSecurityRulesDisabled(async context => {
    const firestore = context.firestore();
    await setDoc(doc(firestore, 'users/legacy'), { role: 'user', createdAt: { seconds: 0 } });
    await setDoc(doc(firestore, 'customerVisibility/legacy'), { legacy: true, adminReaders: [] });
    await setDoc(doc(firestore, 'users/new'), { role: 'user', createdAt: { seconds: 0 }, landlordApprovalStatus: 'pending' });
  });
  for (const uid of ['admin_a', 'admin_b']) {
    await assertSucceeds(getDoc(path(uid, 'users/legacy')));
    await assertSucceeds(getDoc(path(uid, 'users/new')));
    await assertSucceeds(getDoc(path(uid, 'customerVisibility/legacy')));
    await assertSucceeds(getDocs(collection(db(uid), 'shareRequests')));
    await assertFails(getDoc(path(uid, 'landlordContacts/apartments~apt')));
    await assertFails(getDocs(collection(db(uid), 'accessAudit')));
  }
  await assertFails(setDoc(path('admin_a', 'customerVisibility/new'), { legacy: true, adminReaders: ['admin_a'] }));
  await assertFails(setDoc(path('viewer', 'customerVisibility/new'), { legacy: true }));
  await assertFails(updateDoc(path('admin_b', 'users/admin_a'), { interests: 'Cannot edit staff' }));
  await assertFails(deleteDoc(path('admin_b', 'users/admin_a')));
  await assertFails(updateDoc(path('admin_b', 'users/director'), { interests: 'Cannot edit director' }));
  await assertFails(deleteDoc(path('admin_b', 'users/director')));
});
test('legacy transition snapshot script runs and rolls back cleanly without changing profiles or grants', async () => {
  const folder = fs.mkdtempSync(pathModule.join(process.cwd(), '.test-runtime', 'legacy-emulator-'));
  const file = pathModule.join(folder, 'snapshot.json');
  const run = extra => cp.execFileSync(process.execPath, ['scripts/customer-legacy.cjs', '--project', 'demo-apartment-access', '--snapshot', file, ...extra], {
    cwd: process.cwd(), env: process.env, encoding: 'utf8', timeout: 60000,
  });
  await env.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), 'customerVisibility/customer_a'), { legacy: false, adminReaders: ['admin_b'] }));
  run([]);
  const frozen = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(frozen.customerIds.includes('customer_a'));
  assert.ok(!frozen.customerIds.includes('director')); assert.ok(!frozen.customerIds.includes('ctv_a'));
  run(['--apply', '--operator', 'director']);
  assert.match(run(['--apply', '--operator', 'director']), /Already applied/);
  run(['--apply', '--rollback', '--operator', 'director']);
  await env.withSecurityRulesDisabled(async context => {
    assert.equal((await getDoc(doc(context.firestore(), 'users/customer_a'))).data().role, 'user');
    assert.equal((await getDoc(doc(context.firestore(), 'users/director'))).data().role, 'director');
    assert.deepEqual((await getDoc(doc(context.firestore(), 'customerVisibility/customer_a'))).data().adminReaders, ['admin_b']);
  });
});
test('legacy admin access snapshot script runs and rolls back cleanly; direct client writes to accessConfig denied', async () => {
  const folder = fs.mkdtempSync(pathModule.join(process.cwd(), '.test-runtime', 'admin-emulator-'));
  const file = pathModule.join(folder, 'snapshot.json');
  const run = extra => cp.execFileSync(process.execPath, ['scripts/legacy-admin-access.cjs', '--project', 'demo-apartment-access', '--snapshot', file, ...extra], {
    cwd: process.cwd(), env: process.env, encoding: 'utf8', timeout: 60000,
  });
  run([]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).adminUids, ['admin_a', 'admin_b']);
  run(['--apply', '--operator', 'director']);
  assert.match(run(['--apply', '--operator', 'director']), /Already applied/);
  await assertFails(setDoc(path('admin_a', 'accessConfig/legacyAdminAccess'), { adminUids: ['admin_a'] }));
  await assertFails(setDoc(path('viewer', 'accessConfig/legacyAdminAccess'), { adminUids: ['viewer'] }));
  run(['--apply', '--rollback', '--operator', 'director']);
});

test('no role elevation/profile spoofing, owner replacement, forged reviewer or audit mutations', async () => {
  for (const uid of ['viewer', 'admin_a', 'director']) {
    await assertFails(updateDoc(path(uid, `users/${uid}`), { role: uid === 'director' ? 'admin' : 'director' }));
    await assertFails(setDoc(path(uid, 'shareRequests/forged'), { status: 'approved', reviewedBy: 'director', ownerAdminId: 'admin_a' }));
    await assertFails(setDoc(path(uid, 'shareGrants/admin_a~bookings~viewer'), { active: true }));
    await assertFails(setDoc(path(uid, 'accessAudit/forged'), { actorUid: 'director' }));
  }
  await assertFails(updateDoc(path('admin_a', 'users/director'), { role: 'user' }));
  await assertFails(deleteDoc(path('admin_a', 'users/director')));
  await assertFails(updateDoc(path('admin_a', 'user_bookings/a'), { ownerAdminId: 'admin_b' }));
  await assertFails(updateDoc(path('viewer', 'users/viewer'), { ownerAdminId: 'admin_a' }));
  await assertFails(setDoc(path('new_user', 'users/new_user'), { role: 'director' }));
});

test('customerWork, customerLeadVisibility and operationsBulk reject all direct client writes', async () => {
  await env.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), 'customerWork/users~customer_a'), { assignedAdminId: 'admin_b', revision: 1, status: 'new' }));
  await assertSucceeds(getDoc(path('admin_b', 'users/customer_a')));
  await assertSucceeds(getDoc(path('admin_b', 'customerWork/users~customer_a')));
  await assertFails(getDoc(path('ctv_a', 'users/customer_a')));
  for (const uid of ['director', 'admin_a', 'admin_b', 'ctv_a', 'viewer']) {
    await assertFails(setDoc(path(uid, 'customerWork/users~customer_a'), { assignedAdminId: uid, revision: 2 }));
    await assertFails(setDoc(path(uid, 'customerLeadVisibility/ctv_bookings~a'), { legacy: true, adminReaders: [uid] }));
    await assertFails(setDoc(path(uid, 'operationsBulk/forged'), { actorUid: 'director' }));
    await assertFails(getDoc(path(uid, 'operationsBulk/forged')));
  }
});
test('non-staff cannot read or write customerLeads or forge protected user fields', async () => {
  await assertSucceeds(getDoc(path('ctv_a', 'ctv_bookings/a')));
  await assertFails(updateDoc(path('viewer', 'users/viewer'), { assignedAdminId: 'admin_b', referralCtvId: 'ctv_a' }));
  await assertFails(getDoc(path('admin_b', 'landlordContacts/apartments~apt')));
});
test('client cannot recreate an old or shared booking ID and inherit frozen rights for a different new customer', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'legacyBookingAccess/user_bookings~a'), { enabled: true });
    await setDoc(doc(context.firestore(), 'customerWork/ctv_bookings~a'), { assignedAdminId: 'admin_b', revision: 1 });
    await setDoc(doc(context.firestore(), 'customerLeadVisibility/guest_consultations~a'), { adminReaders: ['admin_b'] });
  });
  await assertSucceeds(deleteDoc(path('admin_a', 'user_bookings/a')));
  await assertSucceeds(deleteDoc(path('admin_a', 'ctv_bookings/a')));
  await assertSucceeds(deleteDoc(path('admin_a', 'guest_consultations/a')));
  await assertFails(setDoc(path('admin_a', 'user_bookings/a'), { ownerAdminId: 'admin_a', createdByAdminId: 'admin_a', status: 'approved', name: 'Different new customer' }));
  await assertFails(setDoc(path('admin_a', 'ctv_bookings/a'), { ownerAdminId: 'admin_a', ctvId: 'ctv_a', status: 'approved' }));
  await assertFails(setDoc(path('viewer', 'user_bookings/a'), { userId: 'viewer', ownerAdminId: 'admin_a', apartmentId: 'apt', status: 'pending' }));
  await assertFails(setDoc(path('ctv_a', 'ctv_bookings/a'), { ctvId: 'ctv_a', ownerAdminId: 'admin_a', apartmentId: 'apt', status: 'pending' }));
  await assertSucceeds(setDoc(path('admin_a', 'user_bookings/fresh_id'), { ownerAdminId: 'admin_a', status: 'approved' }));
});
test('server-created manual leads have the same ID read policy and deny all direct client writes', async () => {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'customerLeads/manual'), { ownerAdminId: 'admin_a', displayName: 'Manual', phoneNumber: '0901234567' });
    await setDoc(doc(context.firestore(), 'customerLeadVisibility/customerLeads~manual'), { adminReaders: ['admin_b'] });
  });
  for (const uid of ['director', 'admin_a', 'admin_b']) await assertSucceeds(getDoc(path(uid, 'customerLeads/manual')));
  for (const uid of ['ctv_a', 'viewer', null]) await assertFails(getDoc(path(uid, 'customerLeads/manual')));
  for (const uid of ['director', 'admin_a', 'admin_b']) {
    await assertFails(updateDoc(path(uid, 'customerLeads/manual'), { ownerAdminId: uid }));
    await assertFails(deleteDoc(path(uid, 'customerLeads/manual')));
  }
});
test('lead baseline migration runs against real emulator metadata, reruns safely, and rollback preserves explicit grants and source records', async () => {
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const app = initializeApp({ projectId: 'demo-apartment-access' }, 'operations-migration');
  const admin = getFirestore(app);
  try {
    const cutoff = (await admin.doc('ctv_bookings/a').get()).readTime.toDate().toISOString();
    await admin.doc('accessConfig/customerLegacy').set({ status: 'complete', capturedAt: cutoff });
    await admin.doc('accessConfig/legacyAdminAccess').set({ status: 'complete', adminUids: ['admin_a', 'admin_b'] });
    const before = (await admin.doc('ctv_bookings/a').get()).data();
    const folder = fs.mkdtempSync(pathModule.join(process.cwd(), '.test-runtime', 'operations-emulator-'));
    const file = pathModule.join(folder, 'snapshot.json');
    const run = extra => cp.execFileSync(process.execPath, ['scripts/operations-legacy.cjs', '--project', 'demo-apartment-access', '--snapshot', file, ...extra], { cwd: process.cwd(), env: process.env, encoding: 'utf8', timeout: 60000 });
    run([]);
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(manifest.eligible.some(e => e.key === 'ctv_bookings~a'));
    assert.ok(!manifest.eligible.some(e => e.key === 'user_bookings~a'));
    assert.ok(manifest.bookings.some(e => e.key === 'user_bookings~a'));
    await admin.doc('ctv_bookings/after').set({ ownerAdminId: 'admin_a', ctvId: 'ctv_a', status: 'pending', createdAt: { seconds: 0 } });
    run(['--apply', '--operator', 'director']);
    assert.match(run(['--apply', '--operator', 'director']), /Already applied/);
    await assertSucceeds(getDoc(path('admin_b', 'ctv_bookings/a')));
    await assertSucceeds(getDoc(path('admin_b', 'user_bookings/a')));
    await admin.doc('customerLeadVisibility/ctv_bookings~a').update({ adminReaders: ['admin_b'] });
    run(['--apply', '--rollback', '--operator', 'director']);
    assert.match(run(['--apply', '--rollback', '--operator', 'director']), /Already applied/);
    assert.deepEqual((await admin.doc('ctv_bookings/a').get()).data(), before);
    assert.equal((await admin.doc('users/director').get()).data().role, 'director');
    assert.equal((await admin.doc('landlordContacts/apartments~apt').get()).data().phone, 'PRIVATE');
  } finally { await deleteApp(app); }
});

test('operations API uses real Firestore transactions for multi-page snapshots, concurrent retries and quiet customer reassignment', async () => {
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const load = require('./load-typescript.cjs');
  const app = initializeApp({ projectId: 'demo-apartment-access' }, 'operations-api-test'), admin = getFirestore(app);
  const { POST } = load('src/app/api/operations/route.ts', { '@/firebase/admin-init': { adminDb: admin, adminAuth: {
    verifyIdToken: async token => ({ uid: token }), getUser: async uid => ({ uid, disabled: false }),
  } } });
  const call = async (actor, input) => { const r = await POST(new Request('http://localhost/api/operations', { method: 'POST', headers: { Authorization: `Bearer ${actor}` }, body: JSON.stringify(input) })); return { status: r.status, data: await r.json() }; };
  try {
    const batch = admin.batch();
    for (let i = 0; i < 61; i++) batch.set(admin.doc(`users/bulk_${i}`), { role: 'user', displayName: `Emulator batch ${i}`, ownerAdminId: 'admin_a' });
    await batch.commit();
    const listed = await call('director', { action: 'customers', pageSize: 25, filters: { search: 'Emulator batch' } });
    assert.equal(listed.status, 200, JSON.stringify(listed.data)); assert.equal(listed.data.total, 61); assert.equal(listed.data.rows.length, 25);
    const preview = await call('director', { action: 'preview', operation: 'assign', adminIds: ['admin_b'], selection: { mode: 'filter', filters: { search: 'Emulator batch' } } });
    assert.equal(preview.status, 200, JSON.stringify(preview.data)); assert.equal(preview.data.total, 61);
    await admin.doc('users/after_preview').set({ role: 'user', displayName: 'Emulator batch later' });
    const input = { action: 'apply', jobId: preview.data.jobId, offset: 0 };
    const [a, b] = await Promise.all([call('director', input), call('director', input)]);
    assert.equal(a.status, 200, JSON.stringify(a.data)); assert.equal(b.status, 200, JSON.stringify(b.data));
    assert.equal(a.data.processed, 50); assert.equal(b.data.processed, 50);
    const done = await call('director', { ...input, offset: 50 }); assert.equal(done.status, 200, JSON.stringify(done.data)); assert.equal(done.data.processed, 61);
    assert.equal((await admin.collection('customerWork').get()).size, 61);
    assert.equal((await admin.doc('customerWork/users~after_preview').get()).exists, false);
    assert.equal((await admin.collection('accessAudit').get()).size, 2);
    assert.equal((await admin.collection('notifications').get()).size, 2); // Original business notification + 1 summary work_assigned notification for admin_b.
    await assertSucceeds(getDoc(path('admin_b', 'users/bulk_0')));
    const work = await call('admin_b', { action: 'work-update', key: 'users~bulk_0', revision: 1, status: 'in_progress' }); assert.equal(work.status, 200, JSON.stringify(work.data));
    const adminPreview = await call('admin_b', { action: 'preview', operation: 'grant', adminIds: ['admin_a'], selection: { mode: 'ids', keys: ['users~bulk_0'] } }); assert.equal(adminPreview.status, 200);
    const nonStaffDenied = await call('viewer', { action: 'preview', operation: 'grant', adminIds: ['admin_a'], selection: { mode: 'ids', keys: ['users~bulk_0'] } }); assert.equal(nonStaffDenied.status, 403);
    const expired = await call('director', { action: 'preview', operation: 'assign', adminIds: ['admin_a'], selection: { mode: 'ids', keys: ['users~bulk_0'] } });
    await admin.doc(`operationsBulk/${expired.data.jobId}`).update({ expiresAtMs: 0 });
    assert.equal((await call('director', { action: 'apply', jobId: expired.data.jobId, offset: 0 })).status, 409);
  } finally { await deleteApp(app); }
});
test('existing personal/landlord/public permissions and new viewing/counter protections retained', async () => {
  await env.withSecurityRulesDisabled(async context => setDoc(doc(context.firestore(), 'users/new_partner'), {
    role: 'user', landlordApprovalStatus: 'pending', landlordRequestData: { displayName: 'Partner' },
  }));
  await assertSucceeds(getDoc(path('admin_b', 'users/new_partner')));
  await assertSucceeds(updateDoc(path('admin_b', 'users/new_partner'), { landlordApprovalStatus: 'rejected', landlordRejectionReason: 'Application review' }));
  await assertSucceeds(getDoc(path('viewer', 'user_bookings/unowned')));
  await assertSucceeds(updateDoc(path('viewer', 'user_bookings/unowned'), { notes: 'Personal edit', viewingPreferences: { mode: 'video' } }));
  await assertSucceeds(getDoc(path('ctv_a', 'ctv_bookings/a')));
  await assertSucceeds(updateDoc(path('ctv_a', 'ctv_bookings/a'), { clientName: 'Personal edit', viewingPreferences: { mode: 'in_person' } }));
  // Once confirmed, user/CTV can no longer self-edit their booking.
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), 'user_bookings/unowned'), { status: 'confirmed' });
    await updateDoc(doc(context.firestore(), 'ctv_bookings/a'), { status: 'confirmed' });
  });
  await assertFails(updateDoc(path('viewer', 'user_bookings/unowned'), { notes: 'After confirmed' }));
  await assertFails(updateDoc(path('ctv_a', 'ctv_bookings/a'), { clientName: 'After confirmed' }));
  // Client cannot forge publicNumber / creationFingerprint or read/write listingCounters / stay_inventory.
  await assertFails(setDoc(path('admin_a', 'apartments/forged_num'), { ownerAdminId: 'admin_a', publicNumber: 9999 }));
  await assertFails(updateDoc(path('admin_a', 'apartments/apt'), { publicNumber: 9999 }));
  await assertFails(getDoc(path('director', 'listingCounters/apartments')));
  await assertFails(setDoc(path('director', 'listingCounters/apartments'), { last: 9999 }));
  await assertFails(getDoc(path('director', 'stay_inventory/apt')));
  await assertSucceeds(getDoc(path('landlord', 'apartments/pending')));
  await assertSucceeds(updateDoc(path('landlord', 'apartments/pending'), { title: 'Landlord edit' }));
  await assertFails(updateDoc(path('landlord', 'apartments/pending'), { submissionStatus: 'published' }));
  await assertSucceeds(getDoc(path(null, 'apartments/apt')));
  await assertFails(getDoc(path(null, 'apartments/pending')));
  await assertSucceeds(setDoc(path('viewer', 'user_bookings/new'), { userId: 'viewer', apartmentId: 'apt', status: 'pending', ownerAdminId: 'admin_a' }));
  await assertFails(setDoc(path('viewer', 'user_bookings/forged'), { userId: 'viewer', apartmentId: 'apt', status: 'pending', ownerAdminId: 'admin_b' }));
  await assertSucceeds(setDoc(path('admin_a', 'user_bookings/manual'), { ownerAdminId: 'admin_a', createdByAdminId: 'admin_a', status: 'approved' }));
  await assertFails(setDoc(path('admin_a', 'user_bookings/forged'), { ownerAdminId: 'admin_b', createdByAdminId: 'admin_a' }));
});

test('agent role only reads/updates assigned bookings and assigned customers in Firestore rules', async () => {
  await env.withSecurityRulesDisabled(async context => {
    const fsDb = context.firestore();
    await setDoc(doc(fsDb, 'users/agent_1'), { role: 'agent' });
    await setDoc(doc(fsDb, 'customerAccessState/records'), { updatedAt: { seconds: 1 } });
    await updateDoc(doc(fsDb, 'ctv_bookings/a'), { assignedAdminId: 'agent_1' });
    await setDoc(doc(fsDb, 'customerWork/users~customer_a'), { assignedAdminId: 'agent_1', status: 'new', revision: 1 });
    await setDoc(doc(fsDb, 'apartments/apt/private/staff'), { commission: '50%' });
    await setDoc(doc(fsDb, 'short_term_apartments/st_pub'), { submissionStatus: 'published', title: 'Short Term' });
    await setDoc(doc(fsDb, 'short_term_commissions/st_pub'), { commission: '15%' });
  });
  // Allowed for agent_1 (assigned work + normal CTV features):
  await assertSucceeds(getDoc(path('agent_1', 'ctv_bookings/a')));
  await assertSucceeds(updateDoc(path('agent_1', 'ctv_bookings/a'), { status: 'contacted', adminNotes: 'Đã dẫn xem', updatedAt: serverTimestamp() }));
  await assertSucceeds(getDoc(path('agent_1', 'users/customer_a')));
  await assertSucceeds(getDoc(path('agent_1', 'customerWork/users~customer_a')));
  await assertSucceeds(getDoc(path('agent_1', 'customerAccessState/records')));
  await assertSucceeds(getDoc(path('agent_1', 'apartments/apt/private/staff')));
  await assertSucceeds(getDoc(path('agent_1', 'short_term_commissions/st_pub')));
  await assertSucceeds(setDoc(path('agent_1', 'ctv_bookings/agent_own_booking'), { ctvId: 'agent_1', apartmentId: 'apt', ownerAdminId: 'admin_a', status: 'pending', clientName: 'Own Client' }));
  await assertSucceeds(getDoc(path('agent_1', 'ctv_bookings/agent_own_booking')));
  await assertSucceeds(updateDoc(path('agent_1', 'ctv_bookings/agent_own_booking'), { clientName: 'Own Client Edited' }));
  // Strictly denied for agent_1:
  await assertFails(deleteDoc(path('agent_1', 'ctv_bookings/a')));
  await assertFails(deleteDoc(path('agent_1', 'ctv_bookings/agent_own_booking')));
  await assertFails(updateDoc(path('agent_1', 'ctv_bookings/a'), { clientPhone: '0999999999', updatedAt: serverTimestamp() }));
  await assertFails(getDoc(path('agent_1', 'user_bookings/b')));
  await assertFails(getDoc(path('agent_1', 'users/unowned')));
  await assertFails(getDocs(collection(db('agent_1'), 'users')));
  await assertFails(updateDoc(path('agent_1', 'users/customer_a'), { interests: 'Cannot mutate profile' }));
  await assertFails(getDoc(path('agent_1', 'landlordContacts/apartments~apt')));
  await assertFails(getDocs(collection(db('agent_1'), 'accessAudit')));
  await assertFails(setDoc(path('agent_1', 'customerWork/users~customer_a'), { assignedAdminId: 'agent_1', status: 'completed', revision: 2 }));
});

test('apartments root forbids PII fields; /private/{contact,staff} & collectionGroup enforce role/status; guest_consultations create denied', async () => {
  await env.withSecurityRulesDisabled(async context => {
    const fsDb = context.firestore();
    await setDoc(doc(fsDb, 'users/agent_1'), { role: 'agent' });
    await setDoc(doc(fsDb, 'users/landlord_other'), { role: 'landlord' });
  });

  // 1. Anonymous & viewer cannot read private/contact or private/staff or collectionGroup('private')
  for (const uid of [null, 'viewer']) {
    await assertFails(getDoc(path(uid, 'apartments/apt/private/contact')));
    await assertFails(getDoc(path(uid, 'apartments/apt/private/staff')));
    await assertFails(getDocs(collectionGroup(db(uid), 'private')));
  }

  // 2. CTV & agent read private/staff ONLY when parent apartment is published, fail on pending and private/contact
  for (const uid of ['ctv_a', 'agent_1']) {
    await assertSucceeds(getDoc(path(uid, 'apartments/apt/private/staff')));
    await assertFails(getDoc(path(uid, 'apartments/pending/private/staff')));
    await assertFails(getDoc(path(uid, 'apartments/apt/private/contact')));
    await assertFails(getDoc(path(uid, 'apartments/pending/private/contact')));
    await assertFails(setDoc(path(uid, 'apartments/apt/private/staff'), { sourceCode: 'FORGED' }));
    await assertFails(getDocs(collectionGroup(db(uid), 'private')));
  }

  // 3. Landlord batch-creates root + private/contact (getAfter), reads/updates own private/contact, deletes private/* before parent, fails private/staff write
  const batch = writeBatch(db('landlord'));
  batch.set(path('landlord', 'apartments/landlord_batch'), {
    landlordId: 'landlord',
    submissionStatus: 'pending',
    title: 'Studio Hoàng Mai',
  });
  batch.set(path('landlord', 'apartments/landlord_batch/private/contact'), {
    address: 'Số 10 Ngõ 5',
    landlordPhoneNumber: '0912345678',
    landlordId: 'landlord',
  });
  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(path('landlord', 'apartments/landlord_batch/private/contact')));
  await assertSucceeds(updateDoc(path('landlord', 'apartments/landlord_batch/private/contact'), { contactPhone: '0987654321' }));
  await assertFails(setDoc(path('landlord', 'apartments/landlord_batch/private/staff'), { sourceCode: 'FORGED' }));
  await assertFails(updateDoc(path('landlord', 'apartments/apt/private/staff'), { commission: '99%' }));
  await assertFails(getDoc(path('landlord', 'apartments/apt/private/staff')));
  await assertFails(getDoc(path('landlord_other', 'apartments/apt/private/contact')));
  await assertFails(deleteDoc(path('landlord_other', 'apartments/apt/private/contact')));

  // Seed private/staff on landlord_batch so landlord can verify deleting private/contact + private/staff before parent doc
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'apartments/landlord_batch/private/staff'), { sourceCode: 'LL-1' });
  });
  await assertSucceeds(deleteDoc(path('landlord', 'apartments/landlord_batch/private/contact')));
  await assertSucceeds(deleteDoc(path('landlord', 'apartments/landlord_batch/private/staff')));
  await assertSucceeds(deleteDoc(path('landlord', 'apartments/landlord_batch')));

  // 4. Admin & director read/write private/contact, private/staff & collectionGroup('private'), while invalid docId fails
  for (const uid of ['admin_a', 'director']) {
    await assertSucceeds(getDoc(path(uid, 'apartments/apt/private/contact')));
    await assertSucceeds(getDoc(path(uid, 'apartments/apt/private/staff')));
    await assertSucceeds(updateDoc(path(uid, 'apartments/apt/private/contact'), { adminNotes: `Updated by ${uid}` }));
    await assertSucceeds(updateDoc(path(uid, 'apartments/apt/private/staff'), { commission: '60%' }));
    await assertSucceeds(getDocs(collectionGroup(db(uid), 'private')));
    await assertFails(setDoc(path(uid, 'apartments/apt/private/other'), { foo: 'bar' }));
  }

  // 5. Root apartments create/update reject every ROOT_PII_FORBIDDEN_FIELDS key (including geo & inventorySheetUrl)
  for (const piiKey of ['address', 'landlordPhoneNumber', 'contactPhone', 'sourceCode', 'commission', 'adminNotes', 'inventorySheetUrl', 'geo']) {
    const forgedValue = piiKey === 'geo' ? { lat: 21.0285, lng: 105.8542, precision: 'exact' } : 'leak';
    await assertFails(setDoc(path('admin_a', `apartments/forged_${piiKey}`), {
      ownerAdminId: 'admin_a',
      title: 'Clean',
      [piiKey]: forgedValue,
    }));
    await assertFails(updateDoc(path('admin_a', 'apartments/apt'), { [piiKey]: forgedValue }));
    await assertFails(setDoc(path('landlord', `apartments/ll_forged_${piiKey}`), {
      landlordId: 'landlord',
      submissionStatus: 'pending',
      title: 'Clean',
      [piiKey]: forgedValue,
    }));
    await assertFails(updateDoc(path('landlord', 'apartments/pending'), { [piiKey]: forgedValue }));
  }

  // Writing geo into private/contact succeeds for authorized roles (admin, director, owning landlord)
  await assertSucceeds(updateDoc(path('admin_a', 'apartments/apt/private/contact'), {
    geo: { lat: 21.0285, lng: 105.8542, precision: 'exact' },
  }));
  await assertSucceeds(updateDoc(path('director', 'apartments/apt/private/contact'), {
    geo: { lat: 21.0286, lng: 105.8543, precision: 'exact' },
  }));
  await assertSucceeds(updateDoc(path('landlord', 'apartments/pending/private/contact'), {
    geo: { lat: 21.029, lng: 105.855, precision: 'exact' },
  }));
  await assertFails(updateDoc(path('landlord', 'apartments/pending/private/contact'), {
    inventorySheetUrl: 'https://docs.google.com/spreadsheets/d/123',
  }));
  await assertSucceeds(updateDoc(path('admin_a', 'apartments/apt/private/contact'), {
    inventorySheetUrl: 'https://docs.google.com/spreadsheets/d/123',
  }));

  // 6. guest_consultations direct client create is completely blocked (server API only)
  for (const uid of [null, 'viewer', 'admin_a']) {
    await assertFails(setDoc(path(uid, 'guest_consultations/client_forged'), {
      name: 'Guest',
      phone: '0912345678',
      apartmentId: 'apt',
      status: 'pending',
    }));
  }
});

test('migrate-apartment-geo.cjs safely handles dry-run, --limit, preserving contact.geo, --apply, --verify-only, and --rollback', async () => {
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const app = initializeApp({ projectId: 'demo-apartment-access' }, 'geo-migration-test');
  const admin = getFirestore(app);
  let backupFile = null;
  try {
    // Seed legacy root.geo cases across both apartments and short_term_apartments
    await admin.doc('apartments/apt_copy').set({
      submissionStatus: 'published',
      title: 'Copy Geo Apt',
      geo: { lat: 21.01, lng: 105.81, precision: 'exact' },
    });
    await admin.doc('apartments/apt_keep_newer').set({
      submissionStatus: 'published',
      title: 'Keep Newer Contact Geo',
      geo: { lat: 21.0, lng: 105.8, precision: 'stale' },
    });
    await admin.doc('apartments/apt_keep_newer/private/contact').set({
      address: 'New addr',
      geo: { lat: 21.09, lng: 105.89, precision: 'manual' },
    });
    await admin.doc('apartments/apt_invalid_geo').set({
      submissionStatus: 'published',
      title: 'Out Of Bounds Geo Apt',
      geo: { lat: 999, lng: 105.82 },
    });
    await admin.doc('short_term_apartments/st_copy').set({
      submissionStatus: 'published',
      title: 'ST Copy Geo',
      geo: { lat: 21.05, lng: 105.85, precision: 'exact' },
    });

    const { isValidGeo } = require('../scripts/migrate-apartment-geo.cjs');
    assert.equal(isValidGeo({ lat: 999, lng: 105.82 }), false);
    assert.equal(isValidGeo({ lat: -91, lng: 181 }), false);
    assert.equal(isValidGeo({ lat: 21.01, lng: 105.81 }), true);

    const run = extra => cp.execFileSync(
      process.execPath,
      ['scripts/migrate-apartment-geo.cjs', '--project', 'demo-apartment-access', ...extra],
      { cwd: process.cwd(), env: process.env, encoding: 'utf8', timeout: 60000 },
    );

    // 1. Default dry-run writes nothing
    const drySummary = JSON.parse(run([]));
    assert.equal(drySummary.mode, 'dry-run');
    assert.equal(drySummary.stats.docsWithRootGeo, 4);
    assert.equal(drySummary.stats.needingCopyToContact, 2);
    assert.equal(drySummary.stats.needingRootDeleteOnly, 1);
    assert.equal(drySummary.stats.invalidRootGeo, 1);
    assert.equal((await admin.doc('apartments/apt_copy').get()).data().geo.lat, 21.01);
    assert.equal((await admin.doc('apartments/apt_copy/private/contact').get()).exists, false);
    assert.equal((await admin.doc('apartments/apt_invalid_geo/private/contact').get()).exists, false);

    // 2. --verify-only fails while root.geo still exists
    assert.throws(() => run(['--verify-only']));

    // 3. --limit caps processed docs in dry-run
    const limitedSummary = JSON.parse(run(['--limit', '1']));
    assert.equal(limitedSummary.stats.plannedDocs, 1);
    assert.equal(limitedSummary.stats.limitReached, true);

    // 4. --apply migrates safely, preserves newer contact.geo, deletes invalid root.geo without copying, writes backup, passes verify-only
    const applySummary = JSON.parse(run(['--apply', '--batch-size', '2']));
    assert.equal(applySummary.mode, 'apply');
    assert.ok(applySummary.backupFile && fs.existsSync(applySummary.backupFile));
    backupFile = applySummary.backupFile;
    assert.equal(applySummary.verification.totalRootGeoDocs, 0);

    const aptCopyRoot = (await admin.doc('apartments/apt_copy').get()).data();
    const aptCopyContact = (await admin.doc('apartments/apt_copy/private/contact').get()).data();
    assert.equal('geo' in aptCopyRoot, false);
    assert.equal(aptCopyContact.geo.lat, 21.01);

    const aptKeepRoot = (await admin.doc('apartments/apt_keep_newer').get()).data();
    const aptKeepContact = (await admin.doc('apartments/apt_keep_newer/private/contact').get()).data();
    assert.equal('geo' in aptKeepRoot, false);
    assert.equal(aptKeepContact.geo.lat, 21.09);

    const aptInvalidRoot = (await admin.doc('apartments/apt_invalid_geo').get()).data();
    assert.equal('geo' in aptInvalidRoot, false);
    assert.equal((await admin.doc('apartments/apt_invalid_geo/private/contact').get()).exists, false);

    const stCopyRoot = (await admin.doc('short_term_apartments/st_copy').get()).data();
    const stCopyContact = (await admin.doc('short_term_apartments/st_copy/private/contact').get()).data();
    assert.equal('geo' in stCopyRoot, false);
    assert.equal(stCopyContact.geo.lat, 21.05);

    const verifySummary = JSON.parse(run(['--verify-only']));
    assert.equal(verifySummary.verification.totalRootGeoDocs, 0);

    // 5. --rollback restores exact pre-mutation state
    const rollbackSummary = JSON.parse(run(['--rollback', backupFile]));
    assert.equal(rollbackSummary.mode, 'rollback');
    assert.equal((await admin.doc('apartments/apt_copy').get()).data().geo.lat, 21.01);
    assert.equal((await admin.doc('apartments/apt_copy/private/contact').get()).exists, false);
    assert.equal((await admin.doc('apartments/apt_keep_newer').get()).data().geo.lat, 21.0);
    assert.equal((await admin.doc('apartments/apt_keep_newer/private/contact').get()).data().geo.lat, 21.09);
    assert.deepEqual((await admin.doc('apartments/apt_invalid_geo').get()).data().geo, { lat: 999, lng: 105.82 });
    assert.equal((await admin.doc('apartments/apt_invalid_geo/private/contact').get()).exists, false);
    assert.equal((await admin.doc('short_term_apartments/st_copy').get()).data().geo.lat, 21.05);
  } finally {
    if (backupFile && fs.existsSync(backupFile)) {
      fs.unlinkSync(backupFile);
    }
    await deleteApp(app);
  }
});
