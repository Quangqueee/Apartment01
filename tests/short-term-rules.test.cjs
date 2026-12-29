const fs = require('node:fs');
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, getDoc, setDoc, updateDoc, deleteDoc, collectionGroup, getDocs, writeBatch } = require('firebase/firestore');

let env;
// Cache one Firestore instance per uid: writeBatch(db(uid)) and doc(db(uid), …) must share the same instance.
const dbCache = new Map();
const db = uid => {
  const key = uid || '__anon__';
  if (!dbCache.has(key)) dbCache.set(key, uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore());
  return dbCache.get(key);
};
const ref = (uid, name) => doc(db(uid), name);

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Firestore emulator required.');
  // Project riêng: `node --test` chạy các file song song; dùng chung project khiến clearFirestore()
  // của file này xóa seed `users/*` của access-rules.test.cjs (→ Null value error / PERMISSION_DENIED giả).
  env = await initializeTestEnvironment({ projectId: 'demo-apartment-short-term', firestore: { rules: fs.readFileSync('firestore.rules', 'utf8') } });
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const store = context.firestore();
    await Promise.all([
      setDoc(doc(store, 'users/admin'), { role: 'admin' }),
      setDoc(doc(store, 'users/ctv'), { role: 'collaborator' }),
      setDoc(doc(store, 'users/agent'), { role: 'agent' }),
      setDoc(doc(store, 'users/customer'), { role: 'user' }),
      setDoc(doc(store, 'users/landlord'), { role: 'landlord' }),
      setDoc(doc(store, 'users/other_landlord'), { role: 'landlord' }),
      setDoc(doc(store, 'short_term_apartments/published'), {
        submissionStatus: 'published',
        nightlyPrice: 800000,
        landlordId: 'landlord',
        title: 'Studio Giáp Nhị',
      }),
      setDoc(doc(store, 'short_term_apartments/published/private/contact'), {
        address: 'Số 4 Ngõ 213 Giáp Nhị',
        unitCode: 'P.501',
        landlordPhoneNumber: '0912345678',
        landlordId: 'landlord',
      }),
      setDoc(doc(store, 'short_term_apartments/published/private/staff'), {
        sourceCode: 'ST-PUB-01',
        details: 'Raw details published',
        rawTitle: 'Studio Số 4 Ngõ 213 Giáp Nhị',
      }),
      setDoc(doc(store, 'short_term_apartments/pending'), {
        submissionStatus: 'pending',
        nightlyPrice: 800000,
        landlordId: 'landlord',
        title: 'Pending Studio',
      }),
      setDoc(doc(store, 'short_term_apartments/pending/private/contact'), {
        address: 'Số 9 Ngõ 100',
        unitCode: 'P.102',
        landlordPhoneNumber: '0909998888',
        landlordId: 'landlord',
      }),
      setDoc(doc(store, 'short_term_apartments/pending/private/staff'), {
        sourceCode: 'ST-PEND-01',
        details: 'Raw details pending',
      }),
      setDoc(doc(store, 'short_term_commissions/published'), { commission: '10%' }),
      setDoc(doc(store, 'short_term_commissions/pending'), { commission: '10%' }),
    ]);
  });
});

after(async () => { if (env) await env.cleanup(); });

test('hoa hồng chỉ nhân sự đọc; CTV chỉ xem tin đã duyệt', async () => {
  await assertSucceeds(getDoc(ref('ctv', 'short_term_commissions/published')));
  await assertFails(getDoc(ref('ctv', 'short_term_commissions/pending')));
  await assertSucceeds(getDoc(ref('agent', 'short_term_commissions/published')));
  await assertFails(getDoc(ref('agent', 'short_term_commissions/pending')));
  await assertFails(getDoc(ref('customer', 'short_term_commissions/published')));
  await assertFails(getDoc(ref('landlord', 'short_term_commissions/published')));
  await assertSucceeds(getDoc(ref('admin', 'short_term_commissions/published')));
  await assertFails(setDoc(ref('ctv', 'short_term_commissions/published'), { commission: '100%' }));
});

test('chủ nhà chỉ tạo phòng đối tác, không ghi PII hoặc unitCode vào tin công khai', async () => {
  const base = { title: 'Studio', nightlyPrice: 800000, landlordId: 'landlord', submissionStatus: 'pending' };
  await assertSucceeds(setDoc(ref('landlord', 'short_term_apartments/valid'), { ...base, operationModel: 'partner' }));
  await assertFails(setDoc(ref('landlord', 'short_term_apartments/self'), { ...base, operationModel: 'self' }));
  await assertFails(setDoc(ref('landlord', 'short_term_apartments/with-commission'), { ...base, commission: '10%' }));

  for (const uid of [null, 'customer']) {
    const snap = await assertSucceeds(getDoc(ref(uid, 'short_term_apartments/published')));
    const data = snap.data();
    for (const key of ['address', 'landlordPhoneNumber', 'contactPhone', 'sourceCode', 'commission', 'adminNotes', 'unitCode', 'inventorySheetUrl', 'geo', 'actualLandlordPhone', 'ownerPhone']) {
      assert.equal(key in data, false, `Public short_term_apartments doc must omit ${key}`);
    }
  }

  for (const piiKey of ['address', 'landlordPhoneNumber', 'contactPhone', 'sourceCode', 'commission', 'adminNotes', 'unitCode', 'inventorySheetUrl', 'geo']) {
    const forgedValue = piiKey === 'geo' ? { lat: 21.0285, lng: 105.8542, precision: 'exact' } : 'leak';
    await assertFails(setDoc(ref('landlord', `short_term_apartments/ll_forged_${piiKey}`), {
      ...base,
      operationModel: 'partner',
      [piiKey]: forgedValue,
    }));
    await assertFails(updateDoc(ref('landlord', 'short_term_apartments/pending'), { [piiKey]: forgedValue }));
    await assertFails(setDoc(ref('admin', `short_term_apartments/adm_forged_${piiKey}`), {
      ownerAdminId: 'admin',
      title: 'Clean',
      nightlyPrice: 800000,
      [piiKey]: forgedValue,
    }));
    await assertFails(updateDoc(ref('admin', 'short_term_apartments/published'), { [piiKey]: forgedValue }));
  }
});

test('short_term_apartments/{id}/private/{contact,staff} phân quyền chặt chẽ theo vai trò và trạng thái duyệt', async () => {
  for (const uid of [null, 'customer']) {
    await assertFails(getDoc(ref(uid, 'short_term_apartments/published/private/contact')));
    await assertFails(getDoc(ref(uid, 'short_term_apartments/published/private/staff')));
    await assertFails(getDocs(collectionGroup(db(uid), 'private')));
  }

  for (const uid of ['ctv', 'agent']) {
    await assertSucceeds(getDoc(ref(uid, 'short_term_apartments/published/private/staff')));
    await assertFails(getDoc(ref(uid, 'short_term_apartments/pending/private/staff')));
    await assertFails(getDoc(ref(uid, 'short_term_apartments/published/private/contact')));
    await assertFails(getDoc(ref(uid, 'short_term_apartments/pending/private/contact')));
    await assertFails(setDoc(ref(uid, 'short_term_apartments/published/private/staff'), { sourceCode: 'FORGED' }));
    await assertFails(getDocs(collectionGroup(db(uid), 'private')));
  }

  // Landlord batch-creates parent + private/contact (getAfter), updates own contact, deletes private/* before parent, fails private/staff write
  const batch = writeBatch(db('landlord'));
  batch.set(ref('landlord', 'short_term_apartments/st_batch'), {
    title: 'Studio Hoàng Mai',
    nightlyPrice: 800000,
    landlordId: 'landlord',
    submissionStatus: 'pending',
    operationModel: 'partner',
  });
  batch.set(ref('landlord', 'short_term_apartments/st_batch/private/contact'), {
    address: 'Số 10 Ngõ 5',
    unitCode: 'P.301',
    landlordPhoneNumber: '0912345678',
    landlordId: 'landlord',
  });
  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(ref('landlord', 'short_term_apartments/st_batch/private/contact')));
  await assertSucceeds(updateDoc(ref('landlord', 'short_term_apartments/st_batch/private/contact'), { unitCode: 'P.302' }));
  await assertFails(setDoc(ref('landlord', 'short_term_apartments/st_batch/private/staff'), { sourceCode: 'FORGED' }));
  await assertFails(updateDoc(ref('landlord', 'short_term_apartments/published/private/staff'), { sourceCode: 'FORGED' }));
  await assertFails(getDoc(ref('landlord', 'short_term_apartments/published/private/staff')));
  await assertFails(getDoc(ref('other_landlord', 'short_term_apartments/published/private/contact')));
  await assertFails(deleteDoc(ref('other_landlord', 'short_term_apartments/published/private/contact')));

  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), 'short_term_apartments/st_batch/private/staff'), { sourceCode: 'ST-LL' });
  });
  await assertSucceeds(deleteDoc(ref('landlord', 'short_term_apartments/st_batch/private/contact')));
  await assertSucceeds(deleteDoc(ref('landlord', 'short_term_apartments/st_batch/private/staff')));
  await assertSucceeds(deleteDoc(ref('landlord', 'short_term_apartments/st_batch')));

  // Admin full private access + collectionGroup('private'), invalid docId blocked, private/contact.geo allowed
  await assertSucceeds(getDoc(ref('admin', 'short_term_apartments/published/private/contact')));
  await assertSucceeds(getDoc(ref('admin', 'short_term_apartments/published/private/staff')));
  await assertSucceeds(updateDoc(ref('admin', 'short_term_apartments/published/private/contact'), {
    unitCode: 'P.509',
    geo: { lat: 21.0285, lng: 105.8542, precision: 'exact' },
  }));
  await assertSucceeds(updateDoc(ref('landlord', 'short_term_apartments/pending/private/contact'), {
    geo: { lat: 21.029, lng: 105.855, precision: 'exact' },
  }));
  await assertSucceeds(updateDoc(ref('admin', 'short_term_apartments/published/private/staff'), { sourceCode: 'ST-PUB-02' }));
  await assertSucceeds(getDocs(collectionGroup(db('admin'), 'private')));
  await assertFails(setDoc(ref('admin', 'short_term_apartments/published/private/other'), { foo: 'bar' }));
});

test('đặt phòng giờ phiên bản mới chỉ được ghi qua API máy chủ', async () => {
  const base = { userId: 'customer', apartmentId: 'published', guestName: 'Khach Test', guestPhone: '0912345678',
    checkIn: '2026-11-01', checkOut: '2026-11-02', nights: 1, totalAmount: 800000, status: 'pending' };
  await assertSucceeds(setDoc(ref('customer', 'stay_bookings/legacy'), base));
  await assertFails(setDoc(ref('customer', 'stay_bookings/forged'), { ...base, bookingSchemaVersion: 2,
    stayType: 'hourly', checkInAt: '2026-11-01T10:00', checkOutAt: '2026-11-01T12:00' }));
});
