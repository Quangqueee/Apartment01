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

function createMockNextServer() {
  class MockNextResponse extends Response {
    constructor(body, init = {}) {
      super(body, init);
    }

    static json(data, init = {}) {
      const headers = new Headers(init.headers || {});
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      return new MockNextResponse(JSON.stringify(data), {
        ...init,
        headers,
      });
    }

    static redirect(url, status = 307) {
      return new MockNextResponse(null, {
        status: typeof status === "number" ? status : 307,
        headers: { Location: String(url) },
      });
    }

    static next() {
      return new MockNextResponse(null, {
        status: 200,
        headers: { "x-middleware-next": "1" },
      });
    }
  }

  return {
    NextResponse: MockNextResponse,
    NextRequest: Request,
    after: (cb) => cb(),
  };
}

test("1. apphosting.yaml sets minInstances: 0, maxInstances: 1, concurrency: 80, cpu: 1, memoryMiB: 1024 and preserves env", () => {
  const yaml = fs.readFileSync(path.join(rootDir, "apphosting.yaml"), "utf8");
  assert.match(yaml, /runConfig:\s*\r?\n\s+minInstances:\s*0\b/);
  assert.match(yaml, /\bmaxInstances:\s*1\b/);
  assert.match(yaml, /\bconcurrency:\s*80\b/);
  assert.match(yaml, /\bcpu:\s*1\b/);
  assert.match(yaml, /\bmemoryMiB:\s*1024\b/);
  assert.match(yaml, /NEXT_PUBLIC_BASE_URL/);
  assert.match(yaml, /NEXT_PUBLIC_ADMIN_SECRET_PATH/);
  assert.match(yaml, /secret:\s*REVALIDATE_SECRET/);
  assert.match(yaml, /secret:\s*PARTNER_SYNC_SECRET/);
});

test("2. robots.ts allows search/AI-search bots, disallows /tim-kiem?* & /en/search?* and training scrapers", () => {
  const robotsMod = loadTsModule("src/app/robots.ts", {});
  const config = robotsMod.default();
  assert.ok(Array.isArray(config.rules));

  const googleRule = config.rules.find((r) => r.userAgent === "Googlebot");
  const bingRule = config.rules.find((r) => r.userAgent === "Bingbot");
  const wildcardRule = config.rules.find((r) => r.userAgent === "*");
  assert.ok(googleRule, "Googlebot rule must exist");
  assert.ok(bingRule, "Bingbot rule must exist");
  assert.ok(wildcardRule, "Wildcard rule must exist");
  assert.ok(googleRule.allow.includes("/"));
  assert.ok(bingRule.allow.includes("/"));
  assert.ok(googleRule.disallow.includes("/api/"));
  assert.ok(googleRule.disallow.includes("/tim-kiem?*"), "must disallow filtered /tim-kiem?*");
  assert.ok(bingRule.disallow.includes("/tim-kiem?*"), "must disallow filtered /tim-kiem?*");
  assert.ok(wildcardRule.disallow.includes("/tim-kiem?*"), "must disallow filtered /tim-kiem?*");
  assert.ok(googleRule.disallow.includes("/en/search?*"), "must disallow filtered /en/search?*");
  assert.ok(bingRule.disallow.includes("/en/search?*"), "must disallow filtered /en/search?*");
  assert.ok(wildcardRule.disallow.includes("/en/search?*"), "must disallow filtered /en/search?*");
  assert.equal(googleRule.disallow.includes("/tim-kiem"), false, "root /tim-kiem must remain crawlable");
  assert.equal(googleRule.disallow.includes("/en/search"), false, "root /en/search must remain crawlable");

  const aiRule = config.rules.find(
    (r) => Array.isArray(r.userAgent) && r.userAgent.includes("OAI-SearchBot"),
  );
  assert.ok(aiRule, "AI search crawler rule must exist");
  for (const searchBot of ["OAI-SearchBot", "PerplexityBot", "Claude-SearchBot"]) {
    assert.ok(aiRule.userAgent.includes(searchBot), `${searchBot} must remain allowed`);
  }
  assert.ok(aiRule.disallow.includes("/tim-kiem?*"));
  assert.ok(aiRule.disallow.includes("/en/search?*"));
  for (const blockedBot of ["Bytespider", "CCBot", "Amazonbot", "meta-externalagent"]) {
    assert.equal(aiRule.userAgent.includes(blockedBot), false, `${blockedBot} must not be in allowed AI rule`);
  }

  const blockedRule = config.rules.find(
    (r) => Array.isArray(r.userAgent) && r.userAgent.includes("Bytespider"),
  );
  assert.ok(blockedRule, "Blocked scraper rule must exist");
  for (const bot of [
    "Bytespider",
    "AhrefsBot",
    "SemrushBot",
    "MJ12bot",
    "CCBot",
    "Amazonbot",
    "meta-externalagent",
  ]) {
    assert.ok(blockedRule.userAgent.includes(bot), `${bot} must be blocked`);
  }
  assert.ok(blockedRule.disallow.includes("/"));
  assert.ok(blockedRule.disallow.includes("/huong-dan-cong-viec"));
  assert.ok(blockedRule.disallow.includes("/de-xuat/"));
});

test("3. sitemap.ts reads loadPublicApartmentsIndex (>2,000 items, real lastmod, district max lastmod, build fallback)", async () => {
  const sitemapSrc = fs.readFileSync(path.join(rootDir, "src/app/sitemap.ts"), "utf8");
  assert.equal(sitemapSrc.includes("adminDb"), false, "sitemap.ts must not query Firestore");
  assert.match(sitemapSrc, /export const revalidate = 3600;/);

  const items = [];
  for (let i = 1; i <= 2505; i += 1) {
    const isCauGiay = i <= 1500;
    items.push({
      id: `apt-${i}`,
      publicNumber: i,
      title: `Studio ${i}`,
      district: isCauGiay ? "Cầu Giấy" : "Tây Hồ",
      slug: `/can-ho/studio-${i}-hr-${i}`,
      submissionStatus: "published",
      createdAtSec: 1_700_000_000,
      updatedAtSec: isCauGiay ? 1_710_000_000 + i : 1_720_000_000,
      seoUpdatedAtSec: i === 42 ? 1_730_000_000 : undefined,
    });
  }

  let loaderCalls = 0;
  const sitemapMod = loadTsModule("src/app/sitemap.ts", {
    "@/lib/apartment-snapshot": {
      loadPublicApartmentsIndex: async () => {
        loaderCalls += 1;
        return {
          schemaVersion: 1,
          generatedAt: 1_725_000_000_000,
          count: items.length,
          items,
        };
      },
    },
  });

  assert.equal(sitemapMod.revalidate, 3600);
  const entries = await sitemapMod.default();
  assert.equal(loaderCalls, 1);

  const aptEntries = entries.filter((e) => e.url.includes("/can-ho/"));
  assert.equal(aptEntries.length, 2505, "must not truncate at 2,000 apartments");

  const apt42 = aptEntries.find((e) => e.url.endsWith("/can-ho/studio-42-hr-42"));
  assert.equal(apt42.lastModified.getTime(), 1_730_000_000 * 1000);

  const cauGiayEntry = entries.find((e) => e.url.endsWith("/cau-giay"));
  assert.equal(cauGiayEntry.lastModified.getTime(), 1_730_000_000 * 1000);

  const tayHoEntry = entries.find((e) => e.url.endsWith("/tay-ho"));
  assert.equal(tayHoEntry.lastModified.getTime(), 1_720_000_000 * 1000);

  // Build-safe fallback when loadPublicApartmentsIndex throws
  const failingSitemapMod = loadTsModule("src/app/sitemap.ts", {
    "@/lib/apartment-snapshot": {
      loadPublicApartmentsIndex: async () => {
        throw new Error("GCS unavailable during build");
      },
    },
  });
  const origConsoleError = console.error;
  console.error = () => {};
  try {
    const fallbackEntries = await failingSitemapMod.default();
    assert.ok(fallbackEntries.length >= 20);
    assert.ok(fallbackEntries.some((e) => e.url.endsWith("/cau-giay")));
    assert.equal(fallbackEntries.some((e) => e.url.includes("/can-ho/")), false);
  } finally {
    console.error = origConsoleError;
  }
});

test("4. GET /api/site-theme returns public s-maxage=600, SWR=86400; PUT returns private, no-store", async () => {
  const nextServer = createMockNextServer();
  const mod = loadTsModule("src/app/api/site-theme/route.ts", {
    "next/server": nextServer,
    "next/cache": { revalidatePath: () => {} },
    "@/lib/draft-inbox-server": {
      requireDraftAdmin: async () => ({
        error: nextServer.NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
      }),
    },
    "@/lib/seasonal-theme-server": {
      getSeasonalThemeConfigServer: async () => ({ activeTemplateId: "none" }),
      invalidateSeasonalThemeCache: () => {},
      saveSeasonalThemeConfigServer: async (cfg) => cfg,
    },
  });

  const getRes = await mod.GET();
  assert.equal(getRes.status, 200);
  assert.equal(
    getRes.headers.get("Cache-Control"),
    "public, s-maxage=600, stale-while-revalidate=86400",
  );

  const putUnauthRes = await mod.PUT(
    new Request("https://hanoiresidences.site/api/site-theme", { method: "PUT" }),
  );
  assert.equal(putUnauthRes.status, 401);
  assert.equal(putUnauthRes.headers.get("Cache-Control"), "private, no-store");

  const authedMod = loadTsModule("src/app/api/site-theme/route.ts", {
    "next/server": nextServer,
    "next/cache": { revalidatePath: () => {} },
    "@/lib/draft-inbox-server": {
      requireDraftAdmin: async () => ({ actor: { uid: "admin-1" } }),
    },
    "@/lib/seasonal-theme": {
      seasonalThemeConfigSchema: { parse: (v) => v },
    },
    "@/lib/seasonal-theme-server": {
      getSeasonalThemeConfigServer: async () => ({ activeTemplateId: "none" }),
      invalidateSeasonalThemeCache: () => {},
      saveSeasonalThemeConfigServer: async (cfg) => cfg,
    },
  });

  const putOkRes = await authedMod.PUT(
    new Request("https://hanoiresidences.site/api/site-theme", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activeTemplateId: "tet" }),
    }),
  );
  assert.equal(putOkRes.status, 200);
  assert.equal(putOkRes.headers.get("Cache-Control"), "private, no-store");
});

test("5. GET /api/download-image sets public, max-age=86400, s-maxage=86400 on 200 image and private, no-store on errors", async () => {
  const nextServer = createMockNextServer();
  const mod = loadTsModule("src/app/api/download-image/route.ts", {
    "next/server": nextServer,
  });

  const badRes = await mod.GET(
    new Request("https://hanoiresidences.site/api/download-image?url=https://evil.example.com/a.jpg"),
  );
  assert.equal(badRes.status, 403);
  assert.equal(badRes.headers.get("Cache-Control"), "private, no-store");

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(new Uint8Array([137, 80, 78, 71]), {
      status: 200,
      headers: { "Content-Type": "image/png", "Content-Length": "4" },
    });

  try {
    const okRes = await mod.GET(
      new Request(
        "https://hanoiresidences.site/api/download-image?url=https%3A%2F%2Ffirebasestorage.googleapis.com%2Fv0%2Fb%2Fbucket%2Fo%2Fa.png&filename=photo.png",
      ),
    );
    assert.equal(okRes.status, 200);
    assert.equal(
      okRes.headers.get("Cache-Control"),
      "public, max-age=86400, s-maxage=86400",
    );
    assert.equal(okRes.headers.get("X-Content-Type-Options"), "nosniff");
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("6. Upload metadata includes cacheControl: public, max-age=31536000, immutable", () => {
  const files = [
    "src/components/apartment-form.tsx",
    "src/components/short-term-form.tsx",
    "src/app/(vi)/(public)/profile/edit/page.tsx",
    "src/lib/partner-sync-server.ts",
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(rootDir, rel), "utf8");
    assert.match(
      content,
      /cacheControl:\s*["']public, max-age=31536000, immutable["']/,
      `${rel} must set cacheControl: "public, max-age=31536000, immutable"`,
    );
  }
});

test("7. Public SSR pages set revalidate = 600, have zero cookies()/headers() reads, and no middleware.ts forces Cloud CDN no-store", async () => {
  const revalidate600Files = [
    "src/app/(vi)/page.tsx",
    "src/app/(vi)/apartments/[id]/page.tsx",
    "src/app/(vi)/can-ho/[slug]/page.tsx",
    "src/app/(vi)/can-ho-ngan-han/page.tsx",
    "src/app/(vi)/can-ho-ngan-han/[id]/page.tsx",
    "src/app/(vi)/ba-dinh/page.tsx",
    "src/app/(vi)/bac-tu-liem/page.tsx",
    "src/app/(vi)/cau-giay/page.tsx",
    "src/app/(vi)/dong-da/page.tsx",
    "src/app/(vi)/ha-dong/page.tsx",
    "src/app/(vi)/hai-ba-trung/page.tsx",
    "src/app/(vi)/hoan-kiem/page.tsx",
    "src/app/(vi)/hoang-mai/page.tsx",
    "src/app/(vi)/long-bien/page.tsx",
    "src/app/(vi)/nam-tu-liem/page.tsx",
    "src/app/(vi)/tay-ho/page.tsx",
    "src/app/(vi)/thanh-xuan/page.tsx",
  ];

  for (const rel of revalidate600Files) {
    const content = fs.readFileSync(path.join(rootDir, rel), "utf8");
    assert.match(content, /export const revalidate = 600;/, `${rel} must export literal revalidate = 600`);
    assert.equal(/\b(cookies|headers|draftMode)\s*\(/.test(content), false, `${rel} must not read cookies(), headers(), or draftMode()`);
    assert.equal(content.includes("next/headers"), false, `${rel} must not import next/headers`);
  }

  for (const rel of [
    "src/app/(vi)/tim-kiem/page.tsx",
    "src/app/(vi)/layout.tsx",
    "src/app/(en)/layout.tsx",
    "src/components/root-shell.tsx",
    "src/lib/district-page.tsx",
    "src/components/search-results.tsx",
  ]) {
    const content = fs.readFileSync(path.join(rootDir, rel), "utf8");
    assert.equal(/\b(cookies|headers|draftMode)\s*\(/.test(content), false, `${rel} must not read cookies(), headers(), or draftMode()`);
    assert.equal(content.includes("next/headers"), false, `${rel} must not import next/headers`);
  }

  // Không dùng src/middleware.ts vì Firebase App Hosting ép Cache-Control: no-store lên mọi route đi qua middleware
  assert.equal(
    fs.existsSync(path.join(rootDir, "src/middleware.ts")),
    false,
    "src/middleware.ts must be removed so App Hosting Cloud CDN caches public HTML routes",
  );
  assert.equal(
    fs.existsSync(path.join(rootDir, "middleware.ts")),
    false,
    "root middleware.ts must not exist",
  );

  // Verify declarative redirects in next.config.js replace middleware cleanly
  const configPath = path.join(rootDir, "next.config.js");
  delete require.cache[require.resolve(configPath)];
  const nextConfig = require(configPath);
  const redirects = await nextConfig.redirects();

  const wwwRule = redirects.find(
    (r) =>
      r.source === "/:path*" &&
      r.has?.some((h) => h.type === "host" && h.value === "www.hanoiresidences.site"),
  );
  assert.ok(wwwRule, "www -> apex permanent redirect must exist in next.config.js");
  assert.equal(wwwRule.destination, "https://hanoiresidences.site/:path*");
  assert.equal(wwwRule.statusCode, 301);

  const expectedSearchKeys = [
    "query",
    "q",
    "category",
    "district",
    "price",
    "roomType",
    "available",
    "tags",
    "sort",
    "page",
    "cursor",
    "before",
  ];
  for (const key of expectedSearchKeys) {
    const rule = redirects.find(
      (r) =>
        r.source === "/" &&
        r.destination === "/tim-kiem" &&
        r.has?.some((h) => h.type === "query" && h.key === key),
    );
    assert.ok(rule, `home search-intent redirect for query "${key}" must exist`);
    assert.equal(rule.statusCode, 307);
  }

  // Marketing/tracking query params must NOT redirect away from home
  for (const marketingKey of ["utm_source", "utm_medium", "fbclid", "gclid"]) {
    const badRule = redirects.find((r) =>
      r.has?.some((h) => h.type === "query" && h.key === marketingKey),
    );
    assert.equal(badRule, undefined, `marketing param "${marketingKey}" must not trigger redirect`);
  }
});

test("8. Stream C non-public/write API routes enforce Cache-Control: private, no-store", async () => {
  const excludedRelativeRoutes = new Set([
    // Stream A
    "revalidate/route.ts",
    "apartments/create/route.ts",
    "apartments/[id]/route.ts",
    "apartments/geo/route.ts",
    "apartments/geocode/route.ts",
    "apartments/normalize-fees/route.ts",
    "apartments/backfill-legacy/route.ts",
    "telesale/apartment-status/route.ts",
    "draft-inbox/batch-push/route.ts",
    "partner-sync/inbox/[id]/review/route.ts",
    "internal/map-pins/images/route.ts",
    "admin/sync-index/route.ts",
    // Stream B
    "admin/seo-audit/route.ts",
    "admin/seo-batch/route.ts",
    // Stream C public/special cache routes
    "site-theme/route.ts",
    "download-image/route.ts",
    "internal/map-pins/route.ts",
  ]);

  const apiRoot = path.join(rootDir, "src/app/api");
  const routeFiles = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "route.ts") {
        const rel = path.relative(apiRoot, full).replace(/\\/g, "/");
        if (!excludedRelativeRoutes.has(rel)) routeFiles.push(rel);
      }
    }
  }
  walk(apiRoot);

  assert.ok(routeFiles.length >= 25);
  const opsSyncAuthSrc = fs.readFileSync(
    path.join(rootDir, "src/lib/ops-sync-auth.ts"),
    "utf8",
  );
  assert.match(
    opsSyncAuthSrc,
    /"Cache-Control":\s*"private, no-store"/,
    "src/lib/ops-sync-auth.ts must enforce Cache-Control: private, no-store",
  );

  for (const rel of routeFiles) {
    const content = fs.readFileSync(path.join(apiRoot, rel), "utf8");
    if (rel.startsWith("internal/ops-sync/")) {
      assert.match(
        content,
        /from\s+["']@\/lib\/ops-sync-auth["']/,
        `src/app/api/${rel} must delegate responses/headers through @/lib/ops-sync-auth`,
      );
      assert.match(content, /\bverifyOpsSyncAuth\(/);
      assert.match(content, /\brespondWithOpsEtag\(/);
      assert.match(content, /\bopsSyncErrorResponse\(/);
      continue;
    }
    assert.match(
      content,
      /private,\s*no-store/,
      `src/app/api/${rel} must enforce Cache-Control: private, no-store`,
    );
  }

  // Runtime header verification on representative Stream C private/write APIs
  const nextServer = createMockNextServer();
  const telesaleMod = loadTsModule("src/app/api/telesale/route.ts", {
    "next/server": nextServer,
    "@/firebase/admin-init": { adminDb: {} },
    "@/lib/telesale-server": {
      getCachedTelesaleApartments: async () => [],
      requireTelesaleAdmin: async () => ({
        error: nextServer.NextResponse.json({ error: "Forbidden" }, { status: 403 }),
      }),
    },
  });
  const telesaleRes = await telesaleMod.GET(new Request("https://hanoiresidences.site/api/telesale"));
  assert.equal(telesaleRes.status, 403);
  assert.equal(telesaleRes.headers.get("Cache-Control"), "private, no-store");

  const dealsMod = loadTsModule("src/app/api/deals/route.ts", {
    "next/server": nextServer,
    "@/firebase/admin-init": { adminDb: {} },
    "@/lib/server-auth": {
      requireRole: async () => {
        throw new Error("Unauthorized");
      },
      requireAdmin: async () => {
        throw new Error("Unauthorized");
      },
      authErrorResponse: () =>
        nextServer.NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    },
    "@/lib/telegram-bot": {
      lookupApartmentRawInfo: async () => null,
      notifyTelegramNewDeal: async () => {},
      notifyTelegramSafe: async () => {},
    },
  });
  const dealsRes = await dealsMod.GET(new Request("https://hanoiresidences.site/api/deals"));
  assert.equal(dealsRes.status, 401);
  assert.equal(dealsRes.headers.get("Cache-Control"), "private, no-store");
});

test("9. next.config.js sets images.unoptimized === true and emits expected public s-maxage vs private no-store headers", async () => {
  const configPath = path.join(rootDir, "next.config.js");
  const prevAdminSecret = process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH;

  function loadNextConfigFresh() {
    delete require.cache[require.resolve(configPath)];
    return require(configPath);
  }

  try {
    process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH = "custom-admin-path";
    const nextConfig = loadNextConfigFresh();
    assert.equal(nextConfig.images?.unoptimized, true);
    assert.equal(nextConfig.experimental?.isrFlushToDisk, false);
    assert.ok(
      typeof nextConfig.cacheMaxMemorySize === "number" &&
        nextConfig.cacheMaxMemorySize > 0,
      "cacheMaxMemorySize must stay enabled (> 0)",
    );
    assert.ok(
      nextConfig.htmlLimitedBots instanceof RegExp,
      "htmlLimitedBots must remain configured for iOS PWA",
    );

    const rules = await nextConfig.headers();
    const getCacheControl = (source) => {
      const rule = rules.find((r) => r.source === source);
      assert.ok(rule, `header rule for ${source} must exist`);
      const header = rule.headers.find(
        (h) => h.key.toLowerCase() === "cache-control",
      );
      return header?.value;
    };

    assert.equal(
      getCacheControl("/sitemap.xml"),
      "public, s-maxage=3600, stale-while-revalidate=86400",
      "/sitemap.xml must emit 1-hour public CDN SWR Cache-Control",
    );

    const expectedPublicRoutes = [
      "/",
      "/tim-kiem",
      "/apartments/:path*",
      "/can-ho/:path*",
      "/ba-dinh",
      "/bac-tu-liem",
      "/cau-giay",
      "/dong-da",
      "/ha-dong",
      "/hai-ba-trung",
      "/hoan-kiem",
      "/hoang-mai",
      "/long-bien",
      "/nam-tu-liem",
      "/tay-ho",
      "/thanh-xuan",
      "/en",
      "/en/:path*",
    ];

    for (const route of expectedPublicRoutes) {
      assert.equal(
        getCacheControl(route),
        "public, s-maxage=600, stale-while-revalidate=86400",
        `${route} must emit public CDN SWR Cache-Control`,
      );
    }

    const expectedPrivateRoutes = [
      "/custom-admin-path/:path*",
      "/admin/:path*",
      "/ban-do",
      "/favorites",
      "/profile/:path*",
      "/de-xuat/:path*",
    ];

    for (const route of expectedPrivateRoutes) {
      assert.equal(
        getCacheControl(route),
        "private, no-store",
        `${route} must emit private, no-store`,
      );
    }
  } finally {
    if (prevAdminSecret === undefined) {
      delete process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH;
    } else {
      process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH = prevAdminSecret;
    }
    delete require.cache[require.resolve(configPath)];
  }
});
