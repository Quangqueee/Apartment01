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

function makeRequest(url, { method = "POST", token = "token-admin", body } = {}) {
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

// ---------------------------------------------------------------------------
// 1. Core AI flow fail-fast on 429, quota exceeded & hanging slow provider
// ---------------------------------------------------------------------------

test("1a. Core AI batch fails fast on HTTP 429 without sleeping and returns retryAfterSec", async () => {
  const prevGroq = process.env.GROQ_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  process.env.GROQ_API_KEY = "mock-groq-key";
  process.env.GEMINI_API_KEY = "mock-gemini-key";

  const sdkCtorConfigs = [];
  let apiCalls = 0;

  class MockOpenAI {
    constructor(cfg) {
      sdkCtorConfigs.push(cfg);
      this.chat = {
        completions: {
          create: async () => {
            apiCalls += 1;
            const err = new Error("Rate limit exceeded. Please try again in 45s.");
            err.status = 429;
            err.headers = { "retry-after": "45" };
            throw err;
          },
        },
      };
    }
  }

  try {
    const flow = loadTsModule("src/ai/flows/generate-listing-summary.ts", {
      openai: { default: MockOpenAI, __esModule: true },
    });

    const startedAt = Date.now();
    const res = await flow.generateListingSummariesBatch(
      [
        {
          id: "u1",
          title: "Studio Tây Hồ",
          roomType: "studio",
          district: "Tây Hồ",
          address: "",
          price: 8,
          area: 35,
          detailedInformation: "Full đồ thoáng sáng",
        },
        {
          id: "u2",
          title: "1N1K Cầu Giấy",
          roomType: "1n1k",
          district: "Cầu Giấy",
          address: "",
          price: 9,
          area: 42,
          detailedInformation: "Ban công rộng thang máy",
        },
        {
          id: "u3",
          title: "2N1K Đống Đa",
          roomType: "2n1k",
          district: "Đống Đa",
          address: "",
          price: 12,
          area: 60,
          detailedInformation: "Gần hồ đầy đủ tiện ích",
        },
      ],
      { useCache: false, mode: "en_only", budgetMs: 10_000, failFast: true },
    );
    const elapsedMs = Date.now() - startedAt;

    assert.ok(elapsedMs < 1_000, `Expected fail-fast (<1s), took ${elapsedMs}ms`);
    assert.equal(res.paused, true);
    assert.equal(res.pauseReason, "rate_limited");
    assert.ok(res.retryAfterSec >= 45, `retryAfterSec=${res.retryAfterSec}`);
    assert.equal(Object.keys(res.results).length, 0);
    assert.equal(Object.keys(res.errors).length, 3);
    // Must NOT fall back to 3 separate single-item retries after chunk 429!
    assert.ok(apiCalls <= 2, `Expected at most 2 provider calls (Gemini + Groq), got ${apiCalls}`);
    for (const cfg of sdkCtorConfigs) {
      assert.equal(cfg.maxRetries, 0, "OpenAI SDK must set maxRetries: 0");
      assert.ok(cfg.timeout > 0 && cfg.timeout <= 30_000, "OpenAI SDK must set bounded timeout");
    }
  } finally {
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
  }
});

test("1b. Core AI batch fails fast on quota_exceeded (402) without sleeping", async () => {
  const prevGroq = process.env.GROQ_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  process.env.GROQ_API_KEY = "mock-groq-key";
  delete process.env.GEMINI_API_KEY;

  class MockOpenAI {
    constructor() {
      this.chat = {
        completions: {
          create: async () => {
            const err = new Error("Insufficient quota");
            err.status = 402;
            err.error = { code: "insufficient_quota", message: "Insufficient quota" };
            throw err;
          },
        },
      };
    }
  }

  try {
    const flow = loadTsModule("src/ai/flows/generate-listing-summary.ts", {
      openai: { default: MockOpenAI, __esModule: true },
    });

    const startedAt = Date.now();
    const res = await flow.generateListingSummariesBatch(
      [
        {
          id: "q1",
          title: "Studio Ba Đình",
          roomType: "studio",
          district: "Ba Đình",
          address: "",
          price: 8,
          area: 32,
          detailedInformation: "Đủ đồ",
        },
        {
          id: "q2",
          title: "1N1K Ba Đình",
          roomType: "1n1k",
          district: "Ba Đình",
          address: "",
          price: 10,
          area: 45,
          detailedInformation: "Thang máy",
        },
      ],
      { useCache: false, mode: "vi_only", budgetMs: 10_000, failFast: true },
    );
    const elapsedMs = Date.now() - startedAt;

    assert.ok(elapsedMs < 1_000, `Expected immediate pause (<1s), took ${elapsedMs}ms`);
    assert.equal(res.paused, true);
    assert.equal(res.pauseReason, "quota_exceeded");
    assert.ok(res.retryAfterSec >= 30);
  } finally {
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
  }
});

test("1c. Core AI batch aborts hanging upstream AI call at timeout budget instead of hanging 300s", async () => {
  const prevGroq = process.env.GROQ_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  process.env.GROQ_API_KEY = "mock-groq-key";
  delete process.env.GEMINI_API_KEY;

  let signalAborted = false;

  class MockOpenAI {
    constructor() {
      this.chat = {
        completions: {
          create: async (_body, opts) =>
            new Promise((_resolve, reject) => {
              opts?.signal?.addEventListener("abort", () => {
                signalAborted = true;
                const err = new Error("Request aborted");
                err.name = "AbortError";
                reject(err);
              });
            }),
        },
      };
    }
  }

  try {
    const flow = loadTsModule("src/ai/flows/generate-listing-summary.ts", {
      openai: { default: MockOpenAI, __esModule: true },
    });

    const startedAt = Date.now();
    const res = await flow.generateListingSummariesBatch(
      [
        {
          id: "t1",
          title: "Studio Hoàn Kiếm",
          roomType: "studio",
          district: "Hoàn Kiếm",
          address: "",
          price: 9,
          area: 30,
          detailedInformation: "Gần hồ",
        },
        {
          id: "t2",
          title: "1N1K Hoàn Kiếm",
          roomType: "1n1k",
          district: "Hoàn Kiếm",
          address: "",
          price: 11,
          area: 45,
          detailedInformation: "Có ban công",
        },
      ],
      { useCache: false, mode: "en_only", budgetMs: 250, perCallTimeoutMs: 120, failFast: true },
    );
    const elapsedMs = Date.now() - startedAt;

    assert.equal(signalAborted, true, "AbortController must abort hung upstream call");
    assert.ok(elapsedMs < 1_000, `Expected early cutoff (<1s), took ${elapsedMs}ms`);
    assert.equal(res.paused, true);
    assert.equal(res.pauseReason, "timeout");
    assert.ok(res.retryAfterSec >= 5);
  } finally {
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
  }
});

// ---------------------------------------------------------------------------
// 2. POST /api/admin/seo-batch server deadline & 429/503 pause responses
// ---------------------------------------------------------------------------

function buildSeoBatchRouteHarness({ docs, aiBatchImpl }) {
  const batchUpdates = [];
  let batchCommits = 0;
  const docsByPath = new Map(Object.entries(docs));

  const makeDocRef = (docPath) => ({
    path: docPath,
    id: docPath.split("/").pop(),
    async get() {
      const data = docsByPath.get(docPath);
      return { id: docPath.split("/").pop(), exists: data !== undefined, data: () => data, ref: makeDocRef(docPath) };
    },
  });

  const adminDbMock = {
    doc: (p) => makeDocRef(p),
    getAll: async (...refs) => Promise.all(refs.map((r) => r.get())),
    batch: () => {
      const ops = [];
      return {
        update(ref, payload) {
          ops.push({ path: ref.path, payload });
        },
        async commit() {
          batchCommits += 1;
          batchUpdates.push(...ops);
        },
      };
    },
  };

  const DELETE_SENTINEL = Symbol("FieldValue.delete");
  const route = loadTsModule("src/app/api/admin/seo-batch/route.ts", {
    "next/server": createNextServerMock(),
    "firebase-admin/firestore": {
      FieldValue: { delete: () => DELETE_SENTINEL },
      Timestamp: { now: () => ({ seconds: 1700000000, nanoseconds: 0 }) },
    },
    "@/firebase/admin-init": {
      adminDb: adminDbMock,
      adminAuth: {
        verifyIdToken: async () => ({ uid: "admin-1", email: "admin@test.local" }),
      },
    },
    "@/lib/server-auth": {
      requireAdmin: async () => ({ uid: "admin-1", role: "admin" }),
      authErrorResponse: () => null,
    },
    "@/lib/apartment-cache": { revalidateApartmentListings: async () => {} },
    "@/lib/apartment-snapshot": { patchCachedApartments: () => {} },
    "@/ai/flows/generate-listing-summary": {
      generateListingSummariesBatch: aiBatchImpl,
      isAiProviderPausedError: (err) => err?.name === "AiProviderPausedError",
    },
  });

  return { route, batchUpdates, getBatchCommits: () => batchCommits };
}

test("2a. POST /api/admin/seo-batch returns 429 + Retry-After immediately on AI rate limit and still commits 0-token legacy work", async () => {
  const h = buildSeoBatchRouteHarness({
    docs: {
      "apartments/leg1": {
        title: "Studio Giáp Nhị",
        district: "Hoàng Mai",
        roomType: "studio",
        price: 5,
        area: 28,
        listingSummary: "Căn hộ thoáng mát đầy đủ tiện nghi.",
        seoTitle: "Studio Giáp Nhị Hoàng Mai",
        seoDescription: "Cho thuê studio Giáp Nhị.",
        highlights: ["Thang máy"],
      },
      "apartments/u2": {
        title: "1N1K Kim Mã",
        district: "Ba Đình",
        roomType: "1n1k",
        price: 9,
        area: 40,
        details: "Ban công thoáng",
      },
    },
    aiBatchImpl: async () => ({
      results: {},
      errors: { u2: "AI đang chạm giới hạn tốc độ (429)." },
      paused: true,
      pauseReason: "rate_limited",
      retryAfterSec: 40,
      pauseMessage: "AI đang chạm giới hạn tốc độ (429). Vui lòng thử lại sau 40 giây.",
    }),
  });

  const res = await h.route.POST(
    makeRequest("https://example.com/api/admin/seo-batch", {
      body: { ids: ["leg1", "u2"], mode: "vi_only" },
    }),
  );

  assert.equal(res.status, 429);
  assert.equal(res.headers.get("retry-after"), "40");
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.paused, true);
  assert.equal(body.pauseReason, "rate_limited");
  assert.equal(body.retryAfterSec, 40);
  // Zero-token legacy unit still committed cleanly while AI unit paused
  assert.deepEqual(body.succeededIds, ["leg1"]);
  assert.deepEqual(body.failedIds, ["u2"]);
  assert.equal(h.getBatchCommits(), 1);
});

test("2b. POST /api/admin/seo-batch cuts off at server deadline budget when AI hangs instead of waiting 300s", async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevBudget = process.env.SEO_BATCH_BUDGET_MS;
  process.env.NODE_ENV = "test";
  process.env.SEO_BATCH_BUDGET_MS = "150";

  try {
    const h = buildSeoBatchRouteHarness({
      docs: {
        "apartments/hang1": {
          title: "Studio Láng Hạ",
          district: "Đống Đa",
          roomType: "studio",
          price: 8,
          area: 35,
          details: "Đầy đủ nội thất",
        },
      },
      aiBatchImpl: () => new Promise(() => {}), // hangs forever
    });

    const startedAt = Date.now();
    const res = await h.route.POST(
      makeRequest("https://example.com/api/admin/seo-batch", {
        body: { ids: ["hang1"], mode: "en_only" },
      }),
    );
    const elapsedMs = Date.now() - startedAt;

    assert.ok(elapsedMs < 1_000, `Route must cut off at budgetMs (~150ms), took ${elapsedMs}ms`);
    assert.equal(res.status, 503);
    assert.ok(Number(res.headers.get("retry-after")) >= 5);
    const body = await res.json();
    assert.equal(body.paused, true);
    assert.equal(body.pauseReason, "timeout");
    assert.deepEqual(body.succeededIds, []);
    assert.deepEqual(body.failedIds, ["hang1"]);
    assert.equal(h.getBatchCommits(), 0);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevBudget === undefined) delete process.env.SEO_BATCH_BUDGET_MS;
    else process.env.SEO_BATCH_BUDGET_MS = prevBudget;
  }
});

// ---------------------------------------------------------------------------
// 3. B2 Push Suggestions (/api/draft-inbox/apply-push-updates) same safety guard
// ---------------------------------------------------------------------------

function buildPushUpdatesHarness({ aiBatchImpl }) {
  let batchCommits = 0;
  const docs = new Map([
    [
      "apartments/apt-1",
      {
        publicNumber: 123,
        title: "Studio Xuân Diệu",
        district: "Tây Hồ",
        roomType: "studio",
        category: "serviced_apartment",
        area: 35,
        price: 10,
        status: "available",
        tags: [],
        aiContent: {
          seoTitle: "Old VI SEO",
          description: "Old VI description",
          seoSource: "ai",
          manuallyEdited: false,
        },
      },
    ],
    ["apartments/apt-1/private/contact", { address: "Số 10 Xuân Diệu" }],
    ["apartments/apt-1/private/staff", { details: "Giá cũ 10tr" }],
    [
      "apartment_draft_inbox/draft-1",
      {
        reviewStatus: "pending",
        apartment: {
          title: "Studio Xuân Diệu",
          district: "Tây Hồ",
          roomType: "studio",
          category: "serviced_apartment",
          area: 35,
          price: 9.5,
          status: "available",
          details: "Giảm giá còn 9.5tr, đủ đồ",
        },
      },
    ],
  ]);

  const makeRef = (docPath) => ({
    path: docPath,
    id: docPath.split("/").pop(),
    async get() {
      const data = docs.get(docPath);
      return { id: docPath.split("/").pop(), exists: data !== undefined, data: () => data, ref: makeRef(docPath) };
    },
  });

  const route = loadTsModule("src/app/api/draft-inbox/apply-push-updates/route.ts", {
    "next/server": createNextServerMock(),
    "firebase-admin/firestore": {
      FieldValue: { delete: () => Symbol("del") },
      Timestamp: {
        now: () => ({ seconds: 1700000000, nanoseconds: 0 }),
        fromMillis: (ms) => ({ seconds: Math.floor(ms / 1000), nanoseconds: 0 }),
      },
    },
    "@/firebase/admin-init": {
      adminDb: {
        doc: (p) => makeRef(p),
        getAll: async (...refs) => Promise.all(refs.map((r) => r.get())),
        batch: () => ({
          update() {},
          set() {},
          async commit() {
            batchCommits += 1;
          },
        }),
      },
    },
    "@/lib/draft-inbox-server": {
      requireDraftAdmin: async () => ({ uid: "admin-1", email: "admin@test.local", role: "admin" }),
    },
    "@/lib/apartment-cache": { revalidateApartmentListings: async () => {} },
    "@/lib/apartment-snapshot": {
      patchBaseSnapshotRecordInPlace: () => {},
      patchCachedApartments: () => {},
    },
    "@/lib/draft-inbox-cache": { patchDraftInboxCacheItem: () => {} },
    "@/lib/duplicate-candidates-cache": {
      toDuplicateLiteCandidate: () => ({}),
      upsertDuplicateCandidateInCache: () => {},
    },
    "@/lib/push-suggestion-server": { patchPushLiveComparisonCache: () => {} },
    "@/ai/flows/generate-listing-summary": {
      generateListingSummariesBatch: aiBatchImpl,
      isAiProviderPausedError: (err) => err?.name === "AiProviderPausedError",
    },
  });

  return { route, getBatchCommits: () => batchCommits };
}

test("3. B2 apply-push-updates applies the same server deadline & 429 pause guard without corrupting live SEO", async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevBudget = process.env.SEO_BATCH_BUDGET_MS;
  process.env.NODE_ENV = "test";
  process.env.SEO_BATCH_BUDGET_MS = "150";

  try {
    // 3a. Hanging AI cuts off early with 503 + paused: true + zero Firestore writes
    const hangHarness = buildPushUpdatesHarness({
      aiBatchImpl: () => new Promise(() => {}),
    });
    const startedAt = Date.now();
    const resTimeout = await hangHarness.route.POST(
      makeRequest("https://example.com/api/draft-inbox/apply-push-updates", {
        body: {
          actionMode: "update_seo_push",
          items: [{ draftId: "draft-1", apartmentId: "apt-1", publicNumber: 123 }],
        },
      }),
    );
    const elapsedMs = Date.now() - startedAt;
    assert.ok(elapsedMs < 1_000, `B2 apply-push-updates must cut off early, took ${elapsedMs}ms`);
    assert.equal(resTimeout.status, 503);
    const bodyTimeout = await resTimeout.json();
    assert.equal(bodyTimeout.paused, true);
    assert.equal(bodyTimeout.pauseReason, "timeout");
    assert.equal(bodyTimeout.failedItems[0].code, "AI_PAUSED");
    assert.equal(hangHarness.getBatchCommits(), 0);

    // 3b. 429 pause returns 429 + Retry-After + zero Firestore writes
    const rateHarness = buildPushUpdatesHarness({
      aiBatchImpl: async () => ({
        results: {},
        errors: { "draft-1": "AI chạm 429" },
        paused: true,
        pauseReason: "rate_limited",
        retryAfterSec: 35,
        pauseMessage: "AI đang chạm giới hạn tốc độ (429).",
      }),
    });
    const res429 = await rateHarness.route.POST(
      makeRequest("https://example.com/api/draft-inbox/apply-push-updates", {
        body: {
          actionMode: "update_seo_push",
          items: [{ draftId: "draft-1", apartmentId: "apt-1", publicNumber: 123 }],
        },
      }),
    );
    assert.equal(res429.status, 429);
    assert.equal(res429.headers.get("retry-after"), "35");
    const body429 = await res429.json();
    assert.equal(body429.paused, true);
    assert.equal(body429.retryAfterSec, 35);
    assert.equal(rateHarness.getBatchCommits(), 0);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevBudget === undefined) delete process.env.SEO_BATCH_BUDGET_MS;
    else process.env.SEO_BATCH_BUDGET_MS = prevBudget;
  }
});

// ---------------------------------------------------------------------------
// 4. Client UI auto-stop circuit breaker (BatchSeoModal & Push Suggestions)
// ---------------------------------------------------------------------------

test("4. Client guard auto-stops immediately on 429/timeout and after 3 consecutive failed batches", () => {
  const guard = loadTsModule("src/lib/seo-batch-guard.ts");

  assert.ok(
    guard.SEO_BATCH_SERVER_BUDGET_MS >= 45_000 && guard.SEO_BATCH_SERVER_BUDGET_MS <= 60_000,
    "Server budget must stay in 45–60s window",
  );

  // Immediate stop on 429 with retryAfterSec
  const d429 = guard.evaluateSeoBatchStep({
    httpStatus: 429,
    ok: false,
    retryAfterHeader: "45",
    paused: true,
    pauseReason: "rate_limited",
    succeededCount: 0,
    failedCount: 4,
    consecutiveFailures: 0,
  });
  assert.equal(d429.shouldStop, true);
  assert.equal(d429.stopReason, "rate_limited");
  assert.equal(d429.retryAfterSec, 45);
  assert.match(d429.message, /45/);

  // Immediate stop on server timeout pause / client abort timeout
  const dTimeout = guard.evaluateSeoBatchStep({
    httpStatus: 503,
    ok: false,
    paused: true,
    pauseReason: "timeout",
    retryAfterSec: 20,
    succeededCount: 0,
    failedCount: 4,
    consecutiveFailures: 0,
  });
  assert.equal(dTimeout.shouldStop, true);
  assert.equal(dTimeout.stopReason, "timeout");

  const dAbort = guard.evaluateSeoBatchStep({
    httpStatus: 0,
    ok: false,
    abortedByClientTimeout: true,
    succeededCount: 0,
    failedCount: 4,
    consecutiveFailures: 0,
  });
  assert.equal(dAbort.shouldStop, true);
  assert.equal(dAbort.stopReason, "timeout");

  // Consecutive failure circuit breaker (never loops overnight!)
  let consecutive = 0;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const step = guard.evaluateSeoBatchStep({
      httpStatus: 500,
      ok: false,
      succeededCount: 0,
      failedCount: 4,
      consecutiveFailures: consecutive,
    });
    consecutive = step.nextConsecutiveFailures;
    if (attempt < 3) {
      assert.equal(step.shouldStop, false);
    } else {
      assert.equal(step.shouldStop, true);
      assert.equal(step.stopReason, "consecutive_failures");
    }
  }

  // Successful batch resets failure counter
  const dSuccess = guard.evaluateSeoBatchStep({
    httpStatus: 200,
    ok: true,
    succeededCount: 3,
    failedCount: 1,
    consecutiveFailures: 2,
  });
  assert.equal(dSuccess.shouldStop, false);
  assert.equal(dSuccess.nextConsecutiveFailures, 0);

  // Verify both BatchSeoModal and drafts/page.tsx wire evaluateSeoBatchStep + AbortController timeout
  const modalSrc = fs.readFileSync(
    path.join(rootDir, "src/components/admin/batch-seo-modal.tsx"),
    "utf8",
  );
  assert.ok(modalSrc.includes("evaluateSeoBatchStep"));
  assert.ok(modalSrc.includes("SEO_BATCH_CLIENT_FETCH_TIMEOUT_MS"));
  assert.ok(modalSrc.includes("new AbortController()"));
  assert.ok(modalSrc.includes("decision.shouldStop"));

  const draftsSrc = fs.readFileSync(
    path.join(rootDir, "src/app/(vi)/[adminPath]/drafts/page.tsx"),
    "utf8",
  );
  assert.ok(draftsSrc.includes("evaluateSeoBatchStep"));
  assert.ok(draftsSrc.includes("SEO_BATCH_CLIENT_FETCH_TIMEOUT_MS"));
  assert.ok(draftsSrc.includes("decision.shouldStop"));
});

// ---------------------------------------------------------------------------
// 5. apphosting.yaml memoryMiB=1024 & firestore.rules system_meta/* lockdown
// ---------------------------------------------------------------------------

test("5. apphosting.yaml raises memoryMiB to 1024 while preserving cpu/instances/concurrency/secrets", () => {
  const yaml = fs.readFileSync(path.join(rootDir, "apphosting.yaml"), "utf8");
  assert.match(yaml, /minInstances:\s*0/);
  assert.match(yaml, /maxInstances:\s*1/);
  assert.match(yaml, /concurrency:\s*80/);
  assert.match(yaml, /cpu:\s*1/);
  assert.match(yaml, /memoryMiB:\s*1024/);
  assert.equal(/memoryMiB:\s*512/.test(yaml), false);
});

test("6. firestore.rules completely denies direct client read/write to system_meta/*", () => {
  const rules = fs.readFileSync(path.join(rootDir, "firestore.rules"), "utf8");
  // No catch-all wildcard document allow rule
  assert.equal(/match\s+\/\{document=\*\*\}/.test(rules), false);
  // No allow rule granting client access to system_meta
  assert.equal(/match\s+\/system_meta\b/.test(rules), false);
});
