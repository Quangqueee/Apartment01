const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-typescript.cjs');

const MockNextResponse = {
  json: (body, options = {}) => ({
    status: options.status || 200,
    json: async () => body,
  }),
};

function createAuthHarness(users = {}, extraDocs = {}) {
  const docs = new Map([
    ...Object.entries(users).map(([uid, data]) => [`users/${uid}`, data]),
    ...Object.entries(extraDocs),
  ]);
  const verifyCalls = [];

  const snap = (docPath) => ({
    id: docPath.split('/').at(-1),
    path: docPath,
    exists: docs.has(docPath),
    data: () => docs.get(docPath),
  });

  const adminDb = {
    doc: (docPath) => ({
      path: docPath,
      id: docPath.split('/').at(-1),
      get: async () => snap(docPath),
    }),
    getAll: async (...refs) => Promise.all(refs.map((r) => snap(r.path))),
  };

  const adminAuth = {
    verifyIdToken: async (token, checkRevoked) => {
      verifyCalls.push({ token, checkRevoked });
      if (token === 'revoked-token' || token === 'invalid-token') {
        throw new Error('Firebase ID token has been revoked or is invalid.');
      }
      return { uid: token, email: `${token}@hanoiresidences.test` };
    },
  };

  return { docs, verifyCalls, adminDb, adminAuth };
}

function makeRequest(bearerToken) {
  return {
    headers: {
      get: (name) => {
        if (name.toLowerCase() !== 'authorization') return null;
        return bearerToken === undefined ? null : bearerToken;
      },
    },
  };
}

test('server-auth rejects missing/invalid/revoked tokens with 401 and always calls verifyIdToken(..., true)', async () => {
  const harness = createAuthHarness({
    admin1: { role: 'admin', displayName: 'Admin' },
  });

  const serverAuth = load('src/lib/server-auth.ts', {
    'next/server': { NextResponse: MockNextResponse },
    '@/firebase/admin-init': { adminDb: harness.adminDb, adminAuth: harness.adminAuth },
  });

  for (const badAuth of [undefined, '', 'Basic abc', 'Bearer ', 'Bearer invalid-token', 'Bearer revoked-token']) {
    await assert.rejects(
      () => serverAuth.requireActor(makeRequest(badAuth)),
      (err) => err instanceof serverAuth.ServerAuthError && err.status === 401,
      `Expected 401 ServerAuthError for header=${JSON.stringify(badAuth)}`,
    );
  }

  for (const badToken of ['', '   ', 'invalid-token', 'revoked-token']) {
    await assert.rejects(
      () => serverAuth.verifyIdTokenActor(badToken),
      (err) => err instanceof serverAuth.ServerAuthError && err.status === 401,
    );
  }

  const actor = await serverAuth.requireActor(makeRequest('Bearer admin1'));
  assert.equal(actor.uid, 'admin1');
  assert.equal(actor.role, 'admin');
  assert.ok(harness.verifyCalls.length > 0);
  assert.ok(
    harness.verifyCalls.every((c) => c.checkRevoked === true),
    'All verifyIdToken calls must check revoked tokens (checkRevoked === true)',
  );
});

test('server-auth rejects missing profile, disabled account, and role mismatches with 403; formats authErrorResponse', async () => {
  const harness = createAuthHarness({
    director1: { role: 'director', displayName: 'Director' },
    admin1: { role: 'admin', displayName: 'Admin' },
    agent1: { role: 'agent', displayName: 'Agent' },
    ctv1: { role: 'collaborator', displayName: 'CTV' },
    landlord1: { role: 'landlord', displayName: 'Landlord' },
    user1: { role: 'user', displayName: 'User' },
    disabledAdmin: { role: 'admin', displayName: 'Locked', disabled: true },
    invalidRole: { role: 'superuser', displayName: 'Bad Role' },
  });

  const serverAuth = load('src/lib/server-auth.ts', {
    'next/server': { NextResponse: MockNextResponse },
    '@/firebase/admin-init': { adminDb: harness.adminDb, adminAuth: harness.adminAuth },
  });

  // Missing user doc / disabled / unknown role -> 403
  for (const uid of ['orphan_uid', 'disabledAdmin', 'invalidRole']) {
    await assert.rejects(
      () => serverAuth.requireActor(makeRequest(`Bearer ${uid}`)),
      (err) => err instanceof serverAuth.ServerAuthError && err.status === 403,
    );
  }

  // requireStaff allows director, admin, agent, collaborator; denies landlord, user
  for (const okUid of ['director1', 'admin1', 'agent1', 'ctv1']) {
    const actor = await serverAuth.requireStaff(makeRequest(`Bearer ${okUid}`));
    assert.equal(actor.uid, okUid);
  }
  for (const denyUid of ['landlord1', 'user1']) {
    await assert.rejects(
      () => serverAuth.requireStaff(makeRequest(`Bearer ${denyUid}`)),
      (err) => err instanceof serverAuth.ServerAuthError && err.status === 403,
    );
  }

  // requireAdmin allows director, admin; denies agent, collaborator, landlord, user
  for (const okUid of ['director1', 'admin1']) {
    const actor = await serverAuth.requireAdmin(makeRequest(`Bearer ${okUid}`));
    assert.equal(actor.uid, okUid);
  }
  for (const denyUid of ['agent1', 'ctv1', 'landlord1', 'user1']) {
    await assert.rejects(
      () => serverAuth.requireAdmin(makeRequest(`Bearer ${denyUid}`)),
      (err) => err instanceof serverAuth.ServerAuthError && err.status === 403,
    );
  }

  // requireDirector allows only director
  assert.equal((await serverAuth.requireDirector(makeRequest('Bearer director1'))).uid, 'director1');
  for (const denyUid of ['admin1', 'agent1', 'ctv1', 'landlord1', 'user1']) {
    await assert.rejects(
      () => serverAuth.requireDirector(makeRequest(`Bearer ${denyUid}`)),
      (err) => err instanceof serverAuth.ServerAuthError && err.status === 403,
    );
  }

  // authErrorResponse formatting
  const formatted401 = serverAuth.authErrorResponse(new serverAuth.ServerAuthError(401, 'Chưa đăng nhập'));
  assert.equal(formatted401.status, 401);
  assert.deepEqual(await formatted401.json(), { error: 'Chưa đăng nhập' });

  const formatted403 = serverAuth.authErrorResponse(new serverAuth.ServerAuthError(403, 'Cấm truy cập'));
  assert.equal(formatted403.status, 403);
  assert.deepEqual(await formatted403.json(), { error: 'Cấm truy cập' });

  assert.equal(serverAuth.authErrorResponse(new Error('Other')), null);
});

test('actions.ts live actions enforce idToken, role, and landlord apartment ownership', async () => {
  const harness = createAuthHarness(
    {
      director1: { role: 'director' },
      admin1: { role: 'admin' },
      ctv1: { role: 'collaborator' },
      landlord1: { role: 'landlord' },
      landlord2: { role: 'landlord' },
      disabledAdmin: { role: 'admin', disabled: true },
    },
    {
      'apartments/apt-owned': { landlordId: 'landlord1' },
      'short_term_apartments/st-owned': { landlordId: 'landlord1' },
      'apartments/apt-other': { landlordId: 'landlord2' },
    },
  );

  const revalidatedCalls = [];
  const aiCalls = [];
  const batchCalls = [];

  const actions = load('src/app/actions.ts', {
    '@/firebase/admin-init': { adminDb: harness.adminDb, adminAuth: harness.adminAuth },
    '@/lib/apartment-cache': {
      revalidateApartmentListings: async (ids) => {
        revalidatedCalls.push(ids);
      },
    },
    '@/ai/flows/generate-listing-summary': {
      generateListingSummary: async (input) => {
        aiCalls.push(input);
        return {
          description: 'Mô tả AI',
          seoTitle: 'SEO Title',
          seoDescription: 'SEO Desc',
          highlights: ['Gần hồ'],
        };
      },
      generateListingSummariesBatch: async (items) => {
        batchCalls.push(items);
        return { results: { [items[0].id]: { description: 'OK', seoTitle: 'T', seoDescription: 'D', highlights: [] } }, errors: {} };
      },
    },
    '@/lib/data': {
      getApartments: async () => ({ apartments: [], totalResults: 0, nextCursor: null }),
      getCachedHomeApartmentsPage: async () => ({ apartments: [], totalResults: 0, nextCursor: null }),
      getCachedLoadMoreApartments: async () => ({ apartments: [], totalResults: 0, nextCursor: null }),
    },
  });

  const summaryInput = {
    title: 'Studio Tây Hồ',
    roomType: 'studio',
    district: 'Tây Hồ',
    price: 8,
  };

  // generateSummaryAction: rejects unauthenticated, non-admin, disabled admin
  assert.ok((await actions.generateSummaryAction(summaryInput, '')).error);
  assert.ok((await actions.generateSummaryAction(summaryInput, 'invalid-token')).error);
  assert.ok((await actions.generateSummaryAction(summaryInput, 'ctv1')).error);
  assert.ok((await actions.generateSummaryAction(summaryInput, 'landlord1')).error);
  assert.ok((await actions.generateSummaryAction(summaryInput, 'disabledAdmin')).error);
  assert.equal(aiCalls.length, 0);

  // generateSummaryAction: allows admin & director
  const sumRes = await actions.generateSummaryAction(summaryInput, 'admin1');
  assert.equal(sumRes.error, undefined);
  assert.equal(sumRes.seoTitle, 'SEO Title');
  assert.equal(aiCalls.length, 1);

  // generateSummariesBatchAction: rejects unauthenticated, non-admin, disabled admin; allows director
  const batchItem = { ...summaryInput, id: 'apt-1' };
  assert.ok((await actions.generateSummariesBatchAction([batchItem], '')).error);
  assert.ok((await actions.generateSummariesBatchAction([batchItem], 'ctv1')).error);
  assert.ok((await actions.generateSummariesBatchAction([batchItem], 'disabledAdmin')).error);
  assert.equal(batchCalls.length, 0);

  const batchOk = await actions.generateSummariesBatchAction([batchItem], 'director1');
  assert.equal(batchOk.error, undefined);
  assert.equal(batchCalls.length, 1);

  // revalidateApartmentCacheAction: rejects unauth, CTV, disabled admin
  assert.equal((await actions.revalidateApartmentCacheAction('')).success, false);
  assert.equal((await actions.revalidateApartmentCacheAction('ctv1', 'apt-owned')).success, false);
  assert.equal((await actions.revalidateApartmentCacheAction('disabledAdmin')).success, false);

  // landlord cannot revalidate global cache without owned IDs, or non-existent/other landlord's apartment
  assert.equal((await actions.revalidateApartmentCacheAction('landlord1')).success, false);
  assert.equal((await actions.revalidateApartmentCacheAction('landlord1', 'missing-apt')).success, false);
  assert.equal((await actions.revalidateApartmentCacheAction('landlord1', 'apt-other')).success, false);
  assert.equal((await actions.revalidateApartmentCacheAction('landlord1', ['apt-owned', 'apt-other'])).success, false);
  assert.equal(revalidatedCalls.length, 0);

  // landlord succeeds for own apartments (long-term & short-term)
  assert.equal((await actions.revalidateApartmentCacheAction('landlord1', ['apt-owned', 'st-owned'])).success, true);
  assert.deepEqual(revalidatedCalls[0], ['apt-owned', 'st-owned']);

  // admin & director succeed globally
  assert.equal((await actions.revalidateApartmentCacheAction('admin1')).success, true);
  assert.equal((await actions.revalidateApartmentCacheAction('director1', 'apt-other')).success, true);
  assert.equal(revalidatedCalls.length, 3);
});
