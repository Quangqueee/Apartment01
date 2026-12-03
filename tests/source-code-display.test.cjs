const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

const { getPublicListingCode, getReadableListingCode, getDisplaySourceCode } = load('src/lib/source-code.ts');

test('legacy document IDs are not exposed as public listing codes', () => {
  const full = 'HR-f0jYSXHLUt94UCKfeKgc';
  assert.equal(getPublicListingCode('f0jYSXHLUt94UCKfeKgc'), 'Chưa cấp mã');
  assert.equal(getReadableListingCode(full), 'HR-F0JYS-FEKGC');
  assert.equal(getReadableListingCode('INTERNAL-42'), 'INTERNAL-42');
  assert.equal(getReadableListingCode(''), '');
});

test('public users see a stable sequence while staff keep the original source code', () => {
  assert.equal(getPublicListingCode('firestore-id', 1), 'HR-000001');
  assert.equal(getPublicListingCode('firestore-id', 1304), 'HR-001304');
  assert.equal(getDisplaySourceCode('OWNER-A12', 'user', 'firestore-id', 1304), 'HR-001304');
  for (const role of ['collaborator', 'admin', 'director']) {
    assert.equal(getDisplaySourceCode('OWNER-A12', role, 'firestore-id', 1304), 'OWNER-A12');
  }
});
