const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

function assertNoUndefinedDeep(value, path = 'root') {
  assert.notEqual(value, undefined, `Unexpected undefined at ${path}`);
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoUndefinedDeep(item, `${path}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      for (const [k, v] of Object.entries(value)) {
        assertNoUndefinedDeep(v, `${path}.${k}`);
      }
    }
  }
}

test('splitApartmentWritePayload strips all forbidden PII fields, masks title/details/aiContent, keeps clean private docs', () => {
  const {
    ROOT_PII_FORBIDDEN_FIELDS,
    splitApartmentWritePayload,
  } = load('src/lib/apartment-pii.ts');

  const baseInput = {
    title: 'Studio 45m² tại Ngõ 213/29/4 Giáp Nhị',
    rawTitle: 'Studio 45m² tại Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị',
    category: 'serviced_apartment',
    roomType: 'studio',
    district: 'Hoàng Mai',
    area: 45,
    price: 8.5,
    address: 'Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị',
    landlordPhoneNumber: '0912345678',
    contactPhone: '0987654321',
    sourceCode: 'INTERNAL-G213',
    commission: '50%/12th',
    adminNotes: 'Ghi chú nội bộ chỉ admin xem',
    actualLandlordPhone: '0901112233',
    ownerPhone: '0904445566',
    listingSummary: 'Tóm tắt nội bộ SĐT 0912345678 hoa hồng 50%',
    landlordId: 'landlord-uid-1',
    tags: ['pet_friendly', 'lake_view'],
    details: [
      'Phòng 45m² tại Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị',
      'Mã nguồn: INTERNAL-G213',
      'Hoa hồng: 50%/12th',
      'SĐT chủ nhà: 0912345678',
    ].join('\n'),
    aiContent: {
      seoTitle: 'Căn hộ Ngõ 213/29 Giáp Nhị tại Hoàng Mai, Hoàng Mai',
      seoDescription: 'Căn hộ tại Ngõ 213/29/4 Giáp Nhị, hoa hồng 50%/12th, gọi 0912345678.',
      description: [
        '## Vị trí & Tiện nghi',
        '- Gần Ngõ 213/29/4 Giáp Nhị, thoáng sáng',
        '- Full nội thất 45m²',
        '- Hoa hồng 50%/12th cho CTV',
        '- SĐT: 0912345678',
      ].join('\n'),
      highlights: ['Full nội thất tại Ngõ 213/29 Giáp Nhị', 'Hoa hồng 50%/12th', 'Ban công thoáng'],
      updatedAt: undefined,
    },
    extraOptional: undefined,
    nestedMeta: { keep: 'ok', drop: undefined },
    updatedAt: 'ts-now',
  };

  const { publicDoc, contactDoc, staffDoc } = splitApartmentWritePayload(baseInput, {
    publicNumber: 101,
  });

  for (const field of [
    ...ROOT_PII_FORBIDDEN_FIELDS,
    'actualLandlordPhone',
    'ownerPhone',
    'listingSummary',
    'rawTitle',
  ]) {
    assert.ok(!(field in publicDoc), `publicDoc must omit ${field}`);
  }

  assert.ok(!publicDoc.title.includes('213'));
  assert.ok(!publicDoc.title.includes('29'));
  assert.match(publicDoc.title, /Giáp Nhị/);
  assert.match(publicDoc.title, /45m²/);

  assert.ok(!publicDoc.aiContent.seoTitle.includes('213'));
  assert.ok(!publicDoc.aiContent.seoTitle.includes('Hoàng Mai, Hoàng Mai'));
  assert.ok(!publicDoc.aiContent.seoDescription.includes('213'));
  assert.ok(!publicDoc.aiContent.seoDescription.includes('0912345678'));
  assert.ok(!publicDoc.aiContent.seoDescription.includes('50%/12th'));
  assert.match(publicDoc.aiContent.seoDescription, /Giáp Nhị/);

  assert.ok(!publicDoc.aiContent.description.includes('213'));
  assert.ok(!publicDoc.aiContent.description.includes('0912345678'));
  assert.ok(!publicDoc.aiContent.description.includes('50%/12th'));
  assert.match(publicDoc.aiContent.description, /^## Vị trí & Tiện nghi/m);
  assert.match(publicDoc.aiContent.description, /- Full nội thất 45m²/);
  assert.match(publicDoc.aiContent.description, /Giáp Nhị/);

  assert.ok(!publicDoc.aiContent.highlights.some((h) => h.includes('50%/12th')));
  assert.ok(!publicDoc.aiContent.highlights.some((h) => h.includes('213') || h.includes('29')));
  assert.ok(publicDoc.aiContent.highlights.some((h) => h.includes('Giáp Nhị')));
  assert.equal(publicDoc.details, '', 'details cleared when aiContent.description exists');

  assert.ok(publicDoc.searchKeywords.includes('hr-000101'));
  assert.ok(publicDoc.searchKeywords.includes('hoang mai'));
  assert.ok(!publicDoc.searchKeywords.includes('internal-g213'));
  assert.ok(!publicDoc.searchKeywords.includes('0912345678'));
  assert.ok(!publicDoc.searchKeywords.includes('213'));

  assert.deepEqual(contactDoc, {
    address: 'Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị',
    landlordPhoneNumber: '0912345678',
    contactPhone: '0987654321',
    adminNotes: 'Ghi chú nội bộ chỉ admin xem',
    landlordId: 'landlord-uid-1',
    updatedAt: 'ts-now',
  });
  assert.deepEqual(staffDoc, {
    sourceCode: 'INTERNAL-G213',
    commission: '50%/12th',
    details: baseInput.details,
    rawTitle: baseInput.rawTitle,
    updatedAt: 'ts-now',
  });

  assertNoUndefinedDeep(publicDoc, 'publicDoc');
  assertNoUndefinedDeep(contactDoc, 'contactDoc');
  assertNoUndefinedDeep(staffDoc, 'staffDoc');

  // When aiContent has no description, publicDoc.details masks street/alley address & strips PII
  const noAiResult = splitApartmentWritePayload({
    ...baseInput,
    title: '',
    aiContent: null,
  });
  assert.equal(noAiResult.publicDoc.title, 'Căn hộ tại Hoàng Mai');
  assert.ok(!noAiResult.publicDoc.details.includes('213'));
  assert.ok(!noAiResult.publicDoc.details.includes('29'));
  assert.ok(!noAiResult.publicDoc.details.includes('INTERNAL-G213'));
  assert.ok(!noAiResult.publicDoc.details.includes('50%/12th'));
  assert.ok(!noAiResult.publicDoc.details.includes('0912345678'));
  assert.match(noAiResult.publicDoc.details, /Giáp Nhị/);
  assert.match(noAiResult.publicDoc.details, /45m²/);
});

test('mergeApartmentPrivateDocs overlays contactDoc and staffDoc and falls back cleanly when absent', () => {
  const { mergeApartmentPrivateDocs } = load('src/lib/apartment-pii.ts');

  const publicApt = {
    id: 'apt-1',
    title: 'Studio tại Giáp Nhị',
    district: 'Hoàng Mai',
    details: '',
  };

  const hydrated = mergeApartmentPrivateDocs(
    publicApt,
    {
      address: 'Số 4 Ngõ 213 Giáp Nhị',
      landlordPhoneNumber: '0912345678',
      contactPhone: '0987654321',
      adminNotes: 'Note',
    },
    {
      sourceCode: 'INTERNAL-G213',
      commission: '50%/12th',
      details: 'Raw details full',
      rawTitle: 'Studio Số 4 Ngõ 213 Giáp Nhị',
    },
  );
  assert.equal(hydrated.title, 'Studio Số 4 Ngõ 213 Giáp Nhị');
  assert.equal(hydrated.address, 'Số 4 Ngõ 213 Giáp Nhị');
  assert.equal(hydrated.landlordPhoneNumber, '0912345678');
  assert.equal(hydrated.contactPhone, '0987654321');
  assert.equal(hydrated.adminNotes, 'Note');
  assert.equal(hydrated.sourceCode, 'INTERNAL-G213');
  assert.equal(hydrated.commission, '50%/12th');
  assert.equal(hydrated.details, 'Raw details full');

  const missingPrivate = mergeApartmentPrivateDocs(publicApt, null, undefined);
  assert.equal(missingPrivate.title, 'Studio tại Giáp Nhị');
  assert.equal(missingPrivate.address, '');
  assert.equal(missingPrivate.landlordPhoneNumber, '');
  assert.equal(missingPrivate.sourceCode, '');
  assert.equal(missingPrivate.details, '');
  assert.equal('contactPhone' in missingPrivate, false);
  assert.equal('adminNotes' in missingPrivate, false);
  assert.equal('commission' in missingPrivate, false);

  const legacyFallback = mergeApartmentPrivateDocs({
    ...publicApt,
    address: 'Legacy Addr',
    landlordPhoneNumber: '0900000000',
    sourceCode: 'LEG-1',
    commission: '40%',
  });
  assert.equal(legacyFallback.address, 'Legacy Addr');
  assert.equal(legacyFallback.landlordPhoneNumber, '0900000000');
  assert.equal(legacyFallback.sourceCode, 'LEG-1');
  assert.equal(legacyFallback.commission, '40%');
});

test('splitShortTermWritePayload and mergeShortTermPrivateDocs isolate unitCode/commission and mask addresses', () => {
  const {
    SHORT_TERM_ROOT_PII_FORBIDDEN_FIELDS,
    splitShortTermWritePayload,
    mergeShortTermPrivateDocs,
  } = load('src/lib/apartment-pii.ts');

  const input = {
    title: 'Căn hộ ngắn hạn tại 273 Tôn Đức Thắng',
    district: 'Đống Đa',
    roomType: 'studio',
    buildingName: 'Sun Grand',
    unitCode: 'P.502',
    address: '273 Tôn Đức Thắng',
    landlordPhoneNumber: '0912345678',
    contactPhone: '0987654321',
    sourceCode: 'ST-273',
    commission: '15%',
    adminNotes: 'Keybox 1234',
    actualLandlordPhone: '0901112233',
    ownerPhone: '0904445566',
    listingSummary: 'Summary',
    landlordId: 'landlord-st-1',
    details: 'Phòng full đồ tại Ngõ 213/29/4 Giáp Nhị\nMã nguồn: ST-273\nSĐT: 0912345678',
    aiContent: {
      seoTitle: 'Stay 273 Tôn Đức Thắng, Đống Đa, Đống Đa',
      seoDescription: 'Nghỉ dưỡng tại 273 Tôn Đức Thắng, hoa hồng 15%, gọi 0912345678.',
      description: '## Tiện nghi\n- Gần Ngõ 213/29/4 Giáp Nhị\n- SĐT: 0912345678',
      highlights: ['Giờ giấc tự do'],
    },
    updatedAt: 'ts-st',
  };

  const { publicDoc, contactDoc, staffDoc } = splitShortTermWritePayload(input);

  for (const field of [
    ...SHORT_TERM_ROOT_PII_FORBIDDEN_FIELDS,
    'actualLandlordPhone',
    'ownerPhone',
    'listingSummary',
    'rawTitle',
  ]) {
    assert.ok(!(field in publicDoc), `short-term publicDoc must omit ${field}`);
  }
  assert.equal(contactDoc.unitCode, 'P.502');
  assert.equal('commission' in staffDoc, false, 'short-term commission stays in short_term_commissions');

  assert.ok(!publicDoc.title.includes('273'));
  assert.match(publicDoc.title, /Tôn Đức Thắng/);
  assert.ok(!publicDoc.details.includes('213'));
  assert.ok(!publicDoc.details.includes('ST-273'));
  assert.ok(!publicDoc.details.includes('0912345678'));
  assert.match(publicDoc.details, /Giáp Nhị/);
  assert.ok(!publicDoc.aiContent.seoTitle.includes('273'));
  assert.ok(!publicDoc.aiContent.seoTitle.includes('Đống Đa, Đống Đa'));
  assert.ok(!publicDoc.aiContent.seoDescription.includes('273'));
  assert.ok(!publicDoc.aiContent.seoDescription.includes('0912345678'));
  assert.ok(!publicDoc.aiContent.description.includes('213'));
  assert.ok(!publicDoc.aiContent.description.includes('0912345678'));
  assert.ok(!publicDoc.searchKeywords.includes('p.502'));
  assert.ok(!publicDoc.searchKeywords.includes('st-273'));
  assert.ok(publicDoc.searchKeywords.includes('dong da'));

  assertNoUndefinedDeep(publicDoc, 'st.publicDoc');
  assertNoUndefinedDeep(contactDoc, 'st.contactDoc');
  assertNoUndefinedDeep(staffDoc, 'st.staffDoc');

  const merged = mergeShortTermPrivateDocs(
    { id: 'st-1', title: publicDoc.title, district: 'Đống Đa', details: publicDoc.details },
    contactDoc,
    staffDoc,
  );
  assert.equal(merged.unitCode, 'P.502');
  assert.equal(merged.address, '273 Tôn Đức Thắng');
  assert.equal(merged.sourceCode, 'ST-273');
  assert.equal(merged.title, input.title);
  assert.equal(merged.details, input.details);

  const fallback = mergeShortTermPrivateDocs({ id: 'st-1', title: 'Public', details: 'Clean' }, null, null);
  assert.equal(fallback.title, 'Public');
  assert.equal(fallback.details, 'Clean');
  assert.equal('unitCode' in fallback, false);
});

test('getPrivateParentApartmentId and isRootApartmentParent distinguish apartments vs short_term_apartments', () => {
  const { getPrivateParentApartmentId, isRootApartmentParent } = load('src/lib/apartment-pii.ts');

  const makeSnap = (colName, aptId) => ({
    ref: { parent: { parent: { id: aptId, parent: { id: colName } } } },
  });

  const aptSnap = makeSnap('apartments', 'apt-123');
  const stSnap = makeSnap('short_term_apartments', 'st-456');

  assert.equal(getPrivateParentApartmentId(aptSnap, 'apartments'), 'apt-123');
  assert.equal(getPrivateParentApartmentId(aptSnap, 'short_term_apartments'), null);
  assert.equal(isRootApartmentParent(aptSnap, 'apartments'), true);
  assert.equal(isRootApartmentParent(aptSnap, 'short_term_apartments'), false);

  assert.equal(getPrivateParentApartmentId(stSnap, 'short_term_apartments'), 'st-456');
  assert.equal(getPrivateParentApartmentId(stSnap, 'apartments'), null);
  assert.equal(isRootApartmentParent(stSnap, 'short_term_apartments'), true);
  assert.equal(isRootApartmentParent(stSnap, 'apartments'), false);

  assert.equal(getPrivateParentApartmentId({ ref: null }, 'apartments'), null);
  assert.equal(isRootApartmentParent({}, 'apartments'), false);
});

test('toPublicShortTermApartment strips PII/unitCode and masks addresses in title, details, and aiContent', () => {
  const { toPublicShortTermApartment } = load('src/lib/short-term-mapper.ts');

  const pub = toPublicShortTermApartment({
    id: 'st-99',
    title: 'Studio tại Ngõ 213/29/4 Giáp Nhị',
    roomType: 'studio',
    district: 'Hoàng Mai',
    area: 35,
    nightlyPrice: 700000,
    minNights: 1,
    maxGuests: 2,
    checkInTime: '14:00',
    checkOutTime: '12:00',
    amenities: ['wifi'],
    blockedDates: [],
    imageUrls: ['https://example.com/a.jpg'],
    status: 'available',
    submissionStatus: 'published',
    unitCode: 'A-305',
    address: 'Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị',
    landlordPhoneNumber: '0912345678',
    contactPhone: '0987654321',
    sourceCode: 'ST-99',
    adminNotes: 'Internal note',
    commission: '15%',
    listingSummary: 'Private summary',
    actualLandlordPhone: '0901112233',
    ownerPhone: '0904445566',
    searchKeywords: ['st-99', '213'],
    ownerAdminId: 'admin-1',
    landlordId: 'landlord-1',
    details: 'Phòng đẹp tại 273 Tôn Đức Thắng\nMã nguồn: ST-99\nHoa hồng: 15%\nSĐT: 0912345678',
    aiContent: {
      seoTitle: 'Stay Ngõ 213/29 Giáp Nhị tại Hoàng Mai, Hoàng Mai',
      seoDescription: 'Gần Ngõ 213/29/4 Giáp Nhị, gọi 0912345678, hoa hồng 50%/12th.',
      description: '## Tiện nghi\n- Địa chỉ 273 Tôn Đức Thắng\n- SĐT: 0912345678',
      highlights: ['Full đồ tại Ngõ 213/29 Giáp Nhị', 'Hoa hồng 50%/12th'],
      updatedAt: null,
    },
    createdAt: { seconds: 100, nanoseconds: 0 },
    updatedAt: { seconds: 100, nanoseconds: 0 },
  });

  for (const key of [
    'address',
    'landlordPhoneNumber',
    'contactPhone',
    'sourceCode',
    'adminNotes',
    'unitCode',
    'searchKeywords',
    'ownerAdminId',
    'landlordId',
    'commission',
    'listingSummary',
    'actualLandlordPhone',
    'ownerPhone',
  ]) {
    assert.ok(!(key in pub), `toPublicShortTermApartment must omit ${key}`);
  }

  assert.ok(!pub.title.includes('213'));
  assert.match(pub.title, /Giáp Nhị/);
  assert.ok(!/\b273\b/.test(pub.details));
  assert.ok(!pub.details.includes('ST-99'));
  assert.ok(!pub.details.includes('0912345678'));
  assert.match(pub.details, /Tôn Đức Thắng/);
  assert.ok(!pub.aiContent.seoTitle.includes('213'));
  assert.ok(!pub.aiContent.seoTitle.includes('Hoàng Mai, Hoàng Mai'));
  assert.ok(!pub.aiContent.seoDescription.includes('213'));
  assert.ok(!pub.aiContent.seoDescription.includes('0912345678'));
  assert.ok(!pub.aiContent.seoDescription.includes('50%/12th'));
  assert.ok(!/\b273\b/.test(pub.aiContent.description));
  assert.ok(!pub.aiContent.description.includes('0912345678'));
  assert.ok(!pub.aiContent.highlights.some((h) => h.includes('50%/12th')));
  assert.ok(!pub.aiContent.highlights.some((h) => h.includes('213') || h.includes('29')));
  assert.ok(pub.aiContent.highlights.some((h) => h.includes('Giáp Nhị')));
});
