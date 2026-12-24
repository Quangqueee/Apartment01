import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const rootDir = process.cwd();

function loadTsModule(relPath, mocks = {}) {
  const cache = new Map();

  function resolveModule(specifier, fromDir) {
    if (specifier in mocks) return { mocked: true, exports: mocks[specifier] };
    if (specifier.startsWith("@/")) {
      const base = path.join(rootDir, "src", specifier.slice(2));
      for (const ext of ["", ".ts", ".tsx", ".js", ".cjs"]) {
        if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) {
          return { file: base + ext };
        }
      }
    }
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const base = path.resolve(fromDir, specifier);
      for (const ext of ["", ".ts", ".tsx", ".js", ".cjs"]) {
        if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) {
          return { file: base + ext };
        }
      }
    }
    return { external: specifier };
  }

  function execFile(absPath) {
    if (cache.has(absPath)) return cache.get(absPath).exports;
    const mod = { exports: {} };
    cache.set(absPath, mod);
    const source = fs.readFileSync(absPath, "utf8");
    const { outputText } = ts.transpileModule(source, {
      fileName: absPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        strict: false,
      },
    });
    const dir = path.dirname(absPath);
    const localRequire = (spec) => {
      const resolved = resolveModule(spec, dir);
      if (resolved.mocked) return resolved.exports;
      if (resolved.file) return execFile(resolved.file);
      return require(resolved.external);
    };
    const fn = new Function("require", "module", "exports", outputText);
    fn(localRequire, mod, mod.exports);
    return mod.exports;
  }

  return execFile(path.join(rootDir, relPath));
}

function createNextServerMock() {
  class MockNextResponse {
    constructor(body, init = {}) {
      this._body = body;
      this.status = init.status ?? 200;
      this.headers = new Headers(init.headers || {});
    }
    async json() {
      return typeof this._body === "string" ? JSON.parse(this._body) : this._body;
    }
    static json(data, init = {}) {
      return new MockNextResponse(data, init);
    }
  }
  return {
    NextResponse: MockNextResponse,
    NextRequest: Request,
  };
}

const DELETE_SENTINEL = Symbol("FieldValue.delete");

function createHarness(options = {}) {
  const firestoreCalls = {
    collectionCalls: [],
    getAllCalls: [],
    userDocGets: [],
    batchUpdates: [],
    batchCommits: 0,
  };
  const patchCalls = [];
  const revalidateCalls = [];
  const aiCalls = [];

  const usersByUid = options.usersByUid ?? {
    "admin-1": { role: "admin", email: "admin@test.local", disabled: false },
    "director-1": { role: "director", email: "dir@test.local", disabled: false },
    "agent-1": { role: "agent", email: "agent@test.local", disabled: false },
    "ctv-1": { role: "collaborator", email: "ctv@test.local", disabled: false },
  };

  const docsByPath = new Map(Object.entries(options.docs ?? {}));

  const adminAuthMock = {
    verifyIdToken: async (token) => {
      if (token === "token-admin") return { uid: "admin-1", email: "admin@test.local" };
      if (token === "token-director") return { uid: "director-1", email: "dir@test.local" };
      if (token === "token-agent") return { uid: "agent-1", email: "agent@test.local" };
      if (token === "token-ctv") return { uid: "ctv-1", email: "ctv@test.local" };
      throw new Error("invalid token");
    },
  };

  const makeDocRef = (docPath) => ({
    path: docPath,
    id: docPath.split("/").pop(),
    async get() {
      if (docPath.startsWith("users/")) {
        firestoreCalls.userDocGets.push(docPath);
        const uid = docPath.slice("users/".length);
        const data = usersByUid[uid];
        return {
          exists: Boolean(data),
          id: uid,
          data: () => (data ? { ...data } : undefined),
        };
      }
      throw new Error(`Unexpected single doc().get() on ${docPath}`);
    },
  });

  const adminDbMock = {
    collection: (name) => {
      firestoreCalls.collectionCalls.push(name);
      return {
        get: async () => {
          throw new Error(`Full collection scan forbidden on ${name}`);
        },
      };
    },
    doc: (docPath) => makeDocRef(docPath),
    getAll: async (...refs) => {
      firestoreCalls.getAllCalls.push(refs.map((r) => r.path));
      return refs.map((ref) => {
        const data = docsByPath.get(ref.path);
        return {
          exists: Boolean(data),
          id: ref.id,
          ref,
          data: () => (data ? structuredClone(data) : undefined),
        };
      });
    },
    batch: () => {
      const ops = [];
      return {
        update: (ref, payload) => {
          ops.push({ path: ref.path, payload });
        },
        commit: async () => {
          firestoreCalls.batchCommits += 1;
          firestoreCalls.batchUpdates.push(...ops);
        },
      };
    },
  };

  const indexSnapshot = options.indexSnapshot ?? {
    schemaVersion: 1,
    generatedAt: 1_700_000_000_000,
    count: 4,
    items: [
      { id: "a1", publicNumber: 101, hasSeoVi: true, hasSeoEn: false, hasLegacyRoot: false },
      { id: "a2", publicNumber: 102, hasSeoVi: false, hasSeoEn: false, hasLegacyRoot: false },
      { id: "a3", publicNumber: 103, hasSeoVi: false, hasSeoEn: true, hasLegacyRoot: true },
      { id: "a4", publicNumber: null, hasSeoVi: true, hasSeoEn: true, hasLegacyRoot: false },
    ],
  };

  const snapshotMock = {
    loadPublicApartmentsIndex: async () => indexSnapshot,
    patchCachedApartments: (items, opts) => {
      patchCalls.push({ items, opts });
      return {
        patchedCount: items.length,
        snapshotDirty: true,
        pendingChangesCount: items.length,
        scheduledFlushAt: Date.now() + 300_000,
      };
    },
  };

  const cacheMock = {
    revalidateApartmentListings: async (ids, opts) => {
      revalidateCalls.push({ ids, opts });
    },
  };

  const aiFlowMock = {
    generateListingSummariesBatch: async (items, opts) => {
      aiCalls.push({ items, opts });
      if (options.generateBatchImpl) {
        return options.generateBatchImpl(items, opts);
      }
      const results = {};
      const errors = {};
      for (const item of items) {
        if (item.id === "fail-ai") {
          errors[item.id] = "Simulated AI timeout";
          continue;
        }
        if (opts.mode === "en_only") {
          results[item.id] = {
            seoTitle: "",
            seoDescription: "",
            description: "",
            highlights: [],
            en: {
              seoTitle: `Studio Apartment in ${item.district}`,
              seoDescription: `Cozy apartment in ${item.district}, fully furnished.`,
              description: `## Apartment Overview\n- District: ${item.district}`,
              highlights: ["Bright balcony", "Elevator access"],
            },
          };
        } else if (opts.mode === "both") {
          results[item.id] = {
            seoTitle: `Cho thuê căn hộ tại ${item.district}`,
            seoDescription: `Căn hộ đẹp tại ${item.district}, đầy đủ nội thất.`,
            description: `## Thông tin căn hộ\n- Quận: ${item.district}`,
            highlights: ["Ban công thoáng", "Thang máy"],
            en: {
              seoTitle: `Apartment for Rent in ${item.district}`,
              seoDescription: `Clean apartment in ${item.district}.`,
              description: `## Apartment Overview\n- District: ${item.district}`,
              highlights: ["Bright balcony", "Elevator access"],
            },
          };
        } else {
          results[item.id] = {
            seoTitle: `Cho thuê căn hộ tại ${item.district}`,
            seoDescription: `Căn hộ đẹp tại ${item.district}, đầy đủ nội thất.`,
            description: `## Thông tin căn hộ\n- Quận: ${item.district}`,
            highlights: ["Ban công thoáng", "Thang máy"],
          };
        }
      }
      return { results, errors };
    },
  };

  const nextServerMock = createNextServerMock();
  const firestoreSdkMock = {
    FieldValue: {
      delete: () => DELETE_SENTINEL,
    },
    Timestamp: {
      now: () => ({ seconds: 1_700_000_123, nanoseconds: 0 }),
    },
  };

  const sharedMocks = {
    "next/server": nextServerMock,
    "firebase-admin/firestore": firestoreSdkMock,
    "@/firebase/admin-init": { adminAuth: adminAuthMock, adminDb: adminDbMock },
    "@/lib/apartment-snapshot": snapshotMock,
    "@/lib/apartment-cache": cacheMock,
    "@/ai/flows/generate-listing-summary": aiFlowMock,
  };

  const auditRoute = loadTsModule("src/app/api/admin/seo-audit/route.ts", sharedMocks);
  const batchRoute = loadTsModule("src/app/api/admin/seo-batch/route.ts", sharedMocks);

  return {
    auditRoute,
    batchRoute,
    firestoreCalls,
    patchCalls,
    revalidateCalls,
    aiCalls,
  };
}

function makeRequest(url, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
}

test("1. RBAC (401/403) and Cache-Control: private, no-store on both /api/admin/seo-audit & /api/admin/seo-batch", async () => {
  const h = createHarness();

  // Unauthenticated (401)
  const audit401 = await h.auditRoute.GET(makeRequest("https://example.com/api/admin/seo-audit"));
  assert.equal(audit401.status, 401);
  assert.equal(audit401.headers.get("Cache-Control"), "private, no-store");

  const batch401 = await h.batchRoute.POST(
    makeRequest("https://example.com/api/admin/seo-batch", {
      method: "POST",
      body: { ids: ["a1"], mode: "en_only" },
    }),
  );
  assert.equal(batch401.status, 401);
  assert.equal(batch401.headers.get("Cache-Control"), "private, no-store");

  // Non-admin roles (403)
  for (const token of ["token-agent", "token-ctv"]) {
    const audit403 = await h.auditRoute.GET(
      makeRequest("https://example.com/api/admin/seo-audit", { token }),
    );
    assert.equal(audit403.status, 403);
    assert.equal(audit403.headers.get("Cache-Control"), "private, no-store");

    const batch403 = await h.batchRoute.POST(
      makeRequest("https://example.com/api/admin/seo-batch", {
        method: "POST",
        token,
        body: { ids: ["a1"], mode: "en_only" },
      }),
    );
    assert.equal(batch403.status, 403);
    assert.equal(batch403.headers.get("Cache-Control"), "private, no-store");
  }

  // Director allowed on audit (200)
  const audit200 = await h.auditRoute.GET(
    makeRequest("https://example.com/api/admin/seo-audit", { token: "token-director" }),
  );
  assert.equal(audit200.status, 200);
  assert.equal(audit200.headers.get("Cache-Control"), "private, no-store");
});

test("2. GET /api/admin/seo-audit reads strictly from loadPublicApartmentsIndex (0 Firestore apartment reads)", async () => {
  const h = createHarness();
  const res = await h.auditRoute.GET(
    makeRequest("https://example.com/api/admin/seo-audit", { token: "token-admin" }),
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "private, no-store");

  const data = await res.json();
  assert.equal(data.total, 4);
  // a1: missingEn; a2: missingVi + missingEn + missingBoth; a3: hasLegacyRoot -> missingVi + legacy; a4: complete
  assert.deepEqual(data.counts, {
    missingVi: 2,
    missingEn: 2,
    missingBoth: 1,
    legacy: 1,
  });
  assert.equal(data.items.length, 4);
  assert.deepEqual(data.items[2], {
    id: "a3",
    publicNumber: 103,
    missingVi: true,
    missingEn: false,
    missingBoth: false,
    hasLegacyRoot: true,
  });
  assert.equal(data.items[3].publicNumber, null);

  // Strictly 0 Firestore reads on apartments collection or getAll
  assert.equal(h.firestoreCalls.collectionCalls.length, 0);
  assert.equal(h.firestoreCalls.getAllCalls.length, 0);
});

test("3. POST /api/admin/seo-batch validates payload and isolates 1 failing apartment in 4-unit en_only batch while preserving aiContent.vi", async () => {
  const h = createHarness({
    docs: {
      "apartments/u1": {
        title: "25B Ngõ 68 Cầu Giấy",
        district: "Cầu Giấy",
        roomType: "studio",
        price: 7.5,
        area: 32,
        details: "Ban công thoáng, thang máy",
        tags: ["pet_friendly"],
        aiContent: {
          seoTitle: "Cho thuê Studio tại Cầu Giấy",
          seoDescription: "Studio đẹp tại Cầu Giấy.",
          description: "## Thông tin\n- Đầy đủ nội thất, giá 7.5tr",
          highlights: ["Ban công thoáng", "Thang máy"],
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      },
      "apartments/u2": {
        title: "Xuân Thủy",
        district: "Cầu Giấy",
        roomType: "1n1k",
        price: 9,
        area: 45,
        details: "Full đồ",
        aiContent: {
          seoTitle: "Căn hộ 1N1K Xuân Thủy",
          seoDescription: "Căn hộ 1 ngủ Xuân Thủy.",
          description: "## Tổng quan\n- Rộng rãi sáng đẹp",
          highlights: ["Khóa vân tay"],
        },
      },
      "apartments/fail-ai": {
        title: "Đội Cấn",
        district: "Ba Đình",
        roomType: "studio",
        price: 6,
        area: 28,
        details: "Phòng sạch",
      },
      // u4 intentionally missing in Firestore!
    },
  });

  // Invalid payloads -> 400 with private, no-store
  const badRes = await h.batchRoute.POST(
    makeRequest("https://example.com/api/admin/seo-batch", {
      method: "POST",
      token: "token-admin",
      body: { ids: [], mode: "en_only" },
    }),
  );
  assert.equal(badRes.status, 400);
  assert.equal(badRes.headers.get("Cache-Control"), "private, no-store");

  const tooManyRes = await h.batchRoute.POST(
    makeRequest("https://example.com/api/admin/seo-batch", {
      method: "POST",
      token: "token-admin",
      body: {
        ids: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"],
        mode: "en_only",
      },
    }),
  );
  assert.equal(tooManyRes.status, 400);

  // Run 4-unit batch: u1 (ok), u2 (ok), fail-ai (AI fails), u4 (doc missing -> fails)
  // Wait: also test 3 succeeding + 1 failing by using u1, u2, u3, fail-ai
  const h4 = createHarness({
    docs: {
      "apartments/u1": {
        title: "25B Ngõ 68 Cầu Giấy",
        district: "Cầu Giấy",
        roomType: "studio",
        price: 7.5,
        area: 32,
        details: "Ban công thoáng, thang máy",
        tags: ["pet_friendly"],
        aiContent: {
          seoTitle: "Cho thuê Studio tại Cầu Giấy",
          seoDescription: "Studio đẹp tại Cầu Giấy.",
          description: "## Thông tin\n- Đầy đủ nội thất, hoa hồng 50%/12th",
          highlights: ["Ban công thoáng", "Thang máy"],
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      },
      "apartments/u2": {
        title: "Xuân Thủy",
        district: "Cầu Giấy",
        roomType: "1n1k",
        price: 9,
        area: 45,
        details: "Full đồ",
        aiContent: {
          seoTitle: "Căn hộ 1N1K Xuân Thủy",
          seoDescription: "Căn hộ 1 ngủ Xuân Thủy.",
          description: "## Tổng quan\n- Rộng rãi sáng đẹp",
          highlights: ["Khóa vân tay"],
        },
      },
      "apartments/u3": {
        title: "Láng Hạ",
        district: "Đống Đa",
        roomType: "studio",
        price: 8,
        area: 35,
        details: "Gần hồ",
        aiContent: {
          seoTitle: "Studio Láng Hạ",
          seoDescription: "Studio Đống Đa.",
          description: "## Thông tin\n- View đẹp thoáng mát",
          highlights: ["Gần hồ"],
        },
      },
      "apartments/fail-ai": {
        title: "Đội Cấn",
        district: "Ba Đình",
        roomType: "studio",
        price: 6,
        area: 28,
        details: "Phòng sạch",
      },
    },
  });

  const res = await h4.batchRoute.POST(
    makeRequest("https://example.com/api/admin/seo-batch", {
      method: "POST",
      token: "token-admin",
      body: { ids: ["u1", "u2", "u3", "fail-ai"], mode: "en_only" },
    }),
  );

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "private, no-store");
  const body = await res.json();

  assert.equal(body.ok, true);
  assert.deepEqual(body.succeededIds, ["u1", "u2", "u3"]);
  assert.deepEqual(body.failedIds, ["fail-ai"]);
  assert.match(body.errors["fail-ai"], /Simulated AI timeout/);

  // Strictly 1 getAll call for exact 4 apartment refs, 0 collection scans, 0 private/staff reads
  assert.equal(h4.firestoreCalls.collectionCalls.length, 0);
  assert.equal(h4.firestoreCalls.getAllCalls.length, 1);
  assert.deepEqual(h4.firestoreCalls.getAllCalls[0], [
    "apartments/u1",
    "apartments/u2",
    "apartments/u3",
    "apartments/fail-ai",
  ]);

  // Verify sanitized existingVi was passed to AI for u1 (sensitive "hoa hồng 50%/12th" stripped)
  const aiU1Input = h4.aiCalls[0].items.find((x) => x.id === "u1");
  assert.ok(aiU1Input.existingVi);
  assert.ok(!aiU1Input.existingVi.description.includes("hoa hồng"));
  assert.equal(aiU1Input.address, "");

  // Verify Firestore batch.update ONLY used dot-field "aiContent.en" (100% preserves aiContent.vi!)
  assert.equal(h4.firestoreCalls.batchCommits, 1);
  assert.equal(h4.firestoreCalls.batchUpdates.length, 3);
  for (const op of h4.firestoreCalls.batchUpdates) {
    assert.deepEqual(Object.keys(op.payload), ["aiContent.en"]);
    assert.ok(op.payload["aiContent.en"].seoTitle.length > 0);
  }

  // Verify patchCachedApartments preserved VI fields in RAM and passed ramPatched: true to revalidate
  assert.equal(h4.patchCalls.length, 1);
  const u1Patch = h4.patchCalls[0].items.find((x) => x.id === "u1");
  assert.equal(u1Patch.aptPatch.aiContent.seoTitle, "Cho thuê Studio tại Cầu Giấy");
  assert.ok(u1Patch.aptPatch.aiContent.en.seoTitle.includes("Cầu Giấy"));
  assert.deepEqual(u1Patch.seoFlags, {
    hasSeoVi: true,
    hasSeoEn: true,
    hasLegacyRoot: false,
  });

  assert.equal(h4.revalidateCalls.length, 1);
  assert.deepEqual(h4.revalidateCalls[0], {
    ids: ["u1", "u2", "u3"],
    opts: { scope: "public_listing", ramPatched: true },
  });
});

test("4. vi_only 0-token legacy root migration cleans PII/sensitive text, preserves aiContent.en, and deletes legacy fields", async () => {
  const h = createHarness({
    docs: {
      "apartments/leg1": {
        title: "Số 12 Ngách 5 Ngõ 213 Giáp Nhị",
        district: "Hoàng Mai",
        roomType: "studio",
        price: 5.5,
        area: 25,
        listingSummary: "Phòng đẹp tại 12/5 Giáp Nhị.\nHoa hồng 50%/12th cho CTV.\nSĐT 0912345678\n- Thang máy\n- Khóa vân tay",
        seoTitle: "Số 12 Giáp Nhị Studio giá rẻ tại Hoàng Mai, Hoàng Mai",
        seoDescription: "Studio Hoàng Mai, liên hệ 0912345678.",
        highlights: ["Thang máy tốc độ cao", "Hoa hồng 50%/12th", "Khóa vân tay"],
        aiContent: {
          en: {
            seoTitle: "Existing English Title",
            seoDescription: "Existing EN desc",
            description: "Existing EN body",
            highlights: ["Elevator"],
          },
        },
      },
      "apartments/vi-ai": {
        title: "Kim Mã",
        district: "Ba Đình",
        roomType: "1n1k",
        price: 10,
        area: 42,
        details: "Ban công rộng",
      },
    },
  });

  const res = await h.batchRoute.POST(
    makeRequest("https://example.com/api/admin/seo-batch", {
      method: "POST",
      token: "token-admin",
      body: { ids: ["leg1", "vi-ai"], mode: "vi_only" },
    }),
  );

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.succeededIds, ["leg1", "vi-ai"]);
  assert.deepEqual(body.failedIds, []);

  // AI should ONLY be called for vi-ai, NEVER for leg1 (0 AI tokens for legacy!)
  assert.equal(h.aiCalls.length, 1);
  assert.deepEqual(h.aiCalls[0].items.map((x) => x.id), ["vi-ai"]);

  const leg1Summary = body.resultsSummary.find((r) => r.id === "leg1");
  assert.equal(leg1Summary.migratedLegacyZeroToken, true);
  assert.equal(leg1Summary.hasSeoVi, true);
  assert.equal(leg1Summary.hasSeoEn, true);
  assert.equal(leg1Summary.hasLegacyRoot, false);

  const leg1Update = h.firestoreCalls.batchUpdates.find((u) => u.path === "apartments/leg1").payload;
  assert.ok(!("aiContent.en" in leg1Update), "vi_only must not overwrite aiContent.en");
  assert.equal(leg1Update.listingSummary, DELETE_SENTINEL);
  assert.equal(leg1Update.seoTitle, DELETE_SENTINEL);
  assert.equal(leg1Update.seoDescription, DELETE_SENTINEL);
  assert.equal(leg1Update.highlights, DELETE_SENTINEL);

  // Sensitive text & repeated district cleaned
  assert.ok(!leg1Update["aiContent.description"].includes("0912345678"));
  assert.ok(!leg1Update["aiContent.description"].includes("Hoa hồng"));
  assert.ok(!leg1Update["aiContent.seoTitle"].includes("Hoàng Mai, Hoàng Mai"));
  assert.deepEqual(leg1Update["aiContent.highlights"], [
    "Thang máy tốc độ cao",
    "Khóa vân tay",
  ]);

  // RAM patch kept existing aiContent.en
  const leg1Patch = h.patchCalls[0].items.find((x) => x.id === "leg1");
  assert.equal(leg1Patch.aptPatch.aiContent.en.seoTitle, "Existing English Title");
  assert.deepEqual(body.countsDelta, {
    missingVi: -2,
    missingEn: 0,
    missingBoth: -1,
    legacy: -1,
  });
});

test("5. BatchSeoModal source uses new server APIs and never runs full scan / runScan on finish", () => {
  const modalSrc = fs.readFileSync(
    path.join(rootDir, "src/components/admin/batch-seo-modal.tsx"),
    "utf8",
  );
  assert.ok(modalSrc.includes('"/api/admin/seo-audit"'));
  assert.ok(modalSrc.includes('"/api/admin/seo-batch"'));
  assert.ok(modalSrc.includes('"/api/admin/sync-index"'));
  assert.ok(modalSrc.includes("rebuildFromFirestore: false"));
  assert.ok(!modalSrc.includes("listSeoAuditApartmentsClient"));
  assert.ok(!modalSrc.includes("applyAiMigrationBatchClient"));
  assert.ok(!modalSrc.includes("generateSummariesBatchAction"));

  // Ensure runScan() is only called in useEffect (on open) and Quét lại button, never inside handleStart
  const handleStartIdx = modalSrc.indexOf("const handleStart = async () =>");
  assert.ok(handleStartIdx > 0);
  const handleStartBody = modalSrc.slice(handleStartIdx);
  assert.ok(!handleStartBody.includes("runScan("), "handleStart must not call runScan()");
  assert.ok(!handleStartBody.includes("onCompleted("), "handleStart must not call onCompleted()");
});
