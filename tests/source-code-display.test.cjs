const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

const { getPublicListingCode, getReadableListingCode, getDisplaySourceCode, getDownloadListingCode } = load('src/lib/source-code.ts');

test('legacy document IDs are not exposed as public listing codes', () => {
  const full = 'HR-f0jYSXHLUt94UCKfeKgc';
  assert.equal(getPublicListingCode('f0jYSXHLUt94UCKfeKgc'), 'Chưa cấp mã');
  assert.equal(getReadableListingCode(full), 'HR-F0JYS-FEKGC');
  assert.equal(getReadableListingCode('INTERNAL-42'), 'INTERNAL-42');
  assert.equal(getReadableListingCode(''), '');
  assert.equal(getDownloadListingCode('firestore-id', 1304), 'HR-001304');
  assert.equal(getDownloadListingCode('abcdef123456', null), 'HR-ABCDEF');
});

test('public users and collaborators see public code while agent/admin/director keep internal source code', () => {
  assert.equal(getPublicListingCode('firestore-id', 1), 'HR-000001');
  assert.equal(getPublicListingCode('firestore-id', 1304), 'HR-001304');
  for (const role of ['user', 'landlord', 'collaborator']) {
    assert.equal(getDisplaySourceCode('OWNER-A12', role, 'firestore-id', 1304), 'HR-001304');
  }
  for (const role of ['agent', 'admin', 'director']) {
    assert.equal(getDisplaySourceCode('OWNER-A12', role, 'firestore-id', 1304), 'OWNER-A12');
  }
});
