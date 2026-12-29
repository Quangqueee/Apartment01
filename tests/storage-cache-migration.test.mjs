import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const migration = require("../scripts/migrate-storage-cache.cjs");

const {
  TARGET_CACHE_CONTROL,
  isCacheExcluded,
  classifyStoragePath,
  isTargetImageObject,
  hasCompliantImmutableCacheControl,
  scanAndMigrateStorageCache,
  rollbackStorageCache,
  parseCliArgs,
} = migration;

function createMockGcsBucket(initialObjects, { name = "quang-apartment.firebasestorage.app" } = {}) {
  const objects = initialObjects.map((obj) => ({
    name: obj.name,
    metadata: structuredClone(obj.metadata || {}),
  }));
  const getFilesCalls = [];
  const setMetadataCalls = [];
  const failingNames = new Set();

  function makeFileHandle(record) {
    return {
      name: record.name,
      get metadata() {
        return record.metadata;
      },
      async setMetadata(patch) {
        setMetadataCalls.push({
          name: record.name,
          patch: structuredClone(patch),
          keys: Object.keys(patch || {}),
        });
        if (failingNames.has(record.name)) {
          throw new Error(`Simulated GCS error on ${record.name}`);
        }
        // Emulate GCS JSON API metadata PATCH semantics:
        // top-level fields in `patch` are updated; untouched fields (like `metadata`,
        // `contentType`, `acl`, `storageClass`) remain preserved.
        // If someone mistakenly passes `metadata: {}`, it wipes custom metadata!
        if (Object.prototype.hasOwnProperty.call(patch, "metadata")) {
          record.metadata.metadata = structuredClone(patch.metadata);
        }
        if (Object.prototype.hasOwnProperty.call(patch, "cacheControl")) {
          if (patch.cacheControl === null) {
            delete record.metadata.cacheControl;
          } else {
            record.metadata.cacheControl = patch.cacheControl;
          }
        }
        return [structuredClone(record.metadata)];
      },
    };
  }

  return {
    name,
    getFilesCalls,
    setMetadataCalls,
    failOn(objectName) {
      failingNames.add(objectName);
    },
    getRecord(objectName) {
      return objects.find((o) => o.name === objectName);
    },
    file(objectName) {
      const record = objects.find((o) => o.name === objectName);
      if (!record) {
        throw new Error(`Mock object not found: ${objectName}`);
      }
      return makeFileHandle(record);
    },
    async getFiles(query = {}) {
      getFilesCalls.push(structuredClone(query));
      assert.equal(
        query.autoPaginate,
        false,
        "getFiles must use autoPaginate: false for bounded paging",
      );
      const prefix = query.prefix ?? "";
      const maxResults = Number(query.maxResults || 100);
      const offset = query.pageToken ? Number(query.pageToken) : 0;

      const matched = objects.filter((o) => o.name.startsWith(prefix));
      const slice = matched.slice(offset, offset + maxResults);
      const nextOffset = offset + slice.length;
      const nextPageToken = nextOffset < matched.length ? String(nextOffset) : undefined;

      const handles = slice.map(makeFileHandle);
      const nextQuery = nextPageToken ? { ...query, pageToken: nextPageToken } : null;
      return [handles, nextQuery, { nextPageToken }];
    },
  };
}

function createMockFirestore(apartments = []) {
  let getCalls = 0;
  function buildQuery(docs, filters = []) {
    return {
      where(field, op, value) {
        return buildQuery(docs, [...filters, { field, op, value }]);
      },
      select() {
        return this;
      },
      async get() {
        getCalls += 1;
        const filtered = docs.filter((d) =>
          filters.every((f) => f.op === "==" && d[f.field] === f.value),
        );
        return {
          size: filtered.length,
          docs: filtered.map((d) => ({
            id: d.id,
            data: () => d,
          })),
        };
      },
    };
  }

  return {
    getCallCount: () => getCalls,
    collection(name) {
      if (name !== "apartments") {
        throw new Error(`Unexpected collection ${name}`);
      }
      return buildQuery(apartments);
    },
  };
}

function makeTempBackupDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "storage-cache-test-"));
}

test("1. Path classification, cache/ exclusion, and cacheControl compliance helpers", () => {
  assert.equal(isCacheExcluded("cache/apartments-index.json.gz"), true);
  assert.equal(isCacheExcluded("/cache/apartments-index.json.gz"), true);
  assert.equal(isCacheExcluded("cache/"), true);
  assert.equal(isCacheExcluded("apartments/cache/img.jpg"), false);

  assert.equal(classifyStoragePath("cache/apartments-index.json.gz"), "cache_excluded");
  assert.equal(classifyStoragePath("apartments/draft-inbox/batch1/a.jpg"), "apartments_draft_inbox");
  assert.equal(classifyStoragePath("apartments/uid-1/a.jpg"), "apartments_live");
  assert.equal(classifyStoragePath("avatars/uid-1/avatar.webp"), "avatars");

  assert.equal(hasCompliantImmutableCacheControl(TARGET_CACHE_CONTROL), true);
  assert.equal(hasCompliantImmutableCacheControl("PUBLIC, MAX-AGE=31536000, IMMUTABLE"), true);
  assert.equal(hasCompliantImmutableCacheControl("public, max-age=3600"), false);
  assert.equal(hasCompliantImmutableCacheControl("public, max-age=60, immutable"), false);
  assert.equal(hasCompliantImmutableCacheControl("public, max-age=31536000, immutable, no-store"), false);
  assert.equal(hasCompliantImmutableCacheControl("public, max-age=31536000, immutable, no-cache"), false);
  assert.equal(hasCompliantImmutableCacheControl("public, max-age=31536000, immutable, private"), false);
  assert.equal(hasCompliantImmutableCacheControl("public, max-age=31536000, immutable, must-revalidate"), false);
  assert.equal(hasCompliantImmutableCacheControl("public, max-age=31536000, max-age=0, immutable"), false);
  assert.equal(hasCompliantImmutableCacheControl(undefined), false);

  assert.equal(isTargetImageObject("apartments/u1/a.jpg", { contentType: "image/jpeg" }), true);
  assert.equal(isTargetImageObject("apartments/u1/legacy.webp", {}), true);
  assert.equal(isTargetImageObject("apartments/u1/meta.json", { contentType: "application/json" }), false);
  assert.equal(isTargetImageObject("apartments/u1/", { contentType: "application/x-directory" }), false);
  assert.equal(isTargetImageObject("cache/apartments-index.json.gz", { contentType: "application/gzip" }), false);
});

test("2. Default dry-run makes 0 setMetadata calls, excludes cache/, and splits live vs draft-inbox vs avatars", async () => {
  const backupDir = makeTempBackupDir();
  try {
    const bucket = createMockGcsBucket([
      {
        name: "apartments/u1/live-legacy.jpg",
        metadata: {
          size: "1000",
          contentType: "image/jpeg",
          metadata: { firebaseStorageDownloadTokens: "tok-live-1" },
        },
      },
      {
        name: "apartments/u1/live-ok.webp",
        metadata: {
          size: "2000",
          contentType: "image/webp",
          cacheControl: TARGET_CACHE_CONTROL,
          metadata: { firebaseStorageDownloadTokens: "tok-live-2" },
        },
      },
      {
        name: "apartments/draft-inbox/b1/ref-live.jpg",
        metadata: {
          size: "3000",
          contentType: "image/jpeg",
          cacheControl: "public, max-age=3600",
          metadata: { firebaseStorageDownloadTokens: "tok-draft-1" },
        },
      },
      {
        name: "apartments/draft-inbox/b1/orphan.jpg",
        metadata: {
          size: "4000",
          contentType: "image/jpeg",
          metadata: { firebaseStorageDownloadTokens: "tok-draft-2" },
        },
      },
      {
        name: "avatars/u1/pic.png",
        metadata: {
          size: "500",
          contentType: "image/png",
          metadata: { firebaseStorageDownloadTokens: "tok-avatar-1" },
        },
      },
      {
        name: "cache/apartments-index.json.gz",
        metadata: {
          size: "9000",
          contentType: "application/gzip",
          cacheControl: "public, max-age=60",
        },
      },
      {
        name: "cache/should-never-touch.png",
        metadata: {
          size: "800",
          contentType: "image/png",
        },
      },
    ]);

    const db = createMockFirestore([
      {
        id: "apt-published",
        submissionStatus: "published",
        imageUrls: [
          "https://firebasestorage.googleapis.com/v0/b/quang-apartment.firebasestorage.app/o/apartments%2Fdraft-inbox%2Fb1%2Fref-live.jpg?alt=media&token=tok-draft-1",
        ],
      },
      {
        id: "apt-pending",
        submissionStatus: "pending_review",
        imageUrls: [
          "https://firebasestorage.googleapis.com/v0/b/quang-apartment.firebasestorage.app/o/apartments%2Fdraft-inbox%2Fb1%2Forphan.jpg?alt=media&token=tok-draft-2",
        ],
      },
    ]);

    const outcome = await scanAndMigrateStorageCache({
      bucket,
      db,
      projectId: "quang-apartment",
      prefixes: [""], // Empty prefix to prove cache/ is STILL strictly excluded!
      apply: false,
      backupDir,
    });

    assert.equal(outcome.ok, true);
    assert.equal(bucket.setMetadataCalls.length, 0, "dry-run must make 0 setMetadata calls");
    assert.equal(outcome.stats.backupPath, null);
    assert.equal(fs.readdirSync(backupDir).length, 0, "dry-run must not write backup files");

    assert.equal(outcome.stats.totals.excludedCache, 2);
    assert.equal(outcome.stats.totals.excludedCacheBytes, 9800);

    assert.equal(outcome.stats.buckets.apartmentsLive.total, 2);
    assert.equal(outcome.stats.buckets.apartmentsLive.totalBytes, 3000);
    assert.equal(outcome.stats.buckets.apartmentsLive.compliant, 1);
    assert.equal(outcome.stats.buckets.apartmentsLive.candidates, 1);

    assert.equal(outcome.stats.buckets.apartmentsDraftInbox.total, 2);
    assert.equal(outcome.stats.buckets.apartmentsDraftInbox.totalBytes, 7000);
    assert.equal(outcome.stats.buckets.apartmentsDraftInbox.candidates, 2);
    assert.equal(outcome.stats.buckets.apartmentsDraftInbox.referencedByLivePublished, 1);
    assert.equal(outcome.stats.buckets.apartmentsDraftInbox.referencedBytes, 3000);
    assert.equal(outcome.stats.buckets.apartmentsDraftInbox.unreferencedDrafts, 1);
    assert.equal(outcome.stats.buckets.apartmentsDraftInbox.unreferencedBytes, 4000);

    assert.equal(outcome.stats.buckets.avatars.total, 1);
    assert.equal(outcome.stats.buckets.avatars.totalBytes, 500);
    assert.equal(outcome.stats.buckets.avatars.candidates, 1);

    assert.equal(outcome.stats.totals.candidates, 4);
    assert.equal(
      outcome.candidates.some((c) => c.name.startsWith("cache/")),
      false,
      "cache/ objects must never appear in candidates",
    );
  } finally {
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
});

test("3. Explicit --prefix cache/ is skipped with 0 getFiles or setMetadata mutations", async () => {
  const bucket = createMockGcsBucket([
    {
      name: "cache/apartments-index.json.gz",
      metadata: { size: "1234", contentType: "application/gzip" },
    },
    {
      name: "cache/preview.png",
      metadata: { size: "456", contentType: "image/png" },
    },
  ]);

  const outcome = await scanAndMigrateStorageCache({
    bucket,
    prefixes: ["cache/", "/cache/apartments-index.json.gz"],
    apply: true,
    backupDir: makeTempBackupDir(),
  });

  assert.equal(outcome.ok, true);
  assert.equal(bucket.getFilesCalls.length, 0);
  assert.equal(bucket.setMetadataCalls.length, 0);
  assert.deepEqual(outcome.stats.skippedExcludedPrefixes, [
    "cache/",
    "cache/apartments-index.json.gz",
  ]);
});

test("4. --apply patches ONLY { cacheControl }, preserves tokens/contentType/ACLs, writes backup, and passes --verify-only", async () => {
  const backupDir = makeTempBackupDir();
  try {
    const bucket = createMockGcsBucket([
      {
        name: "apartments/u1/img1.jpg",
        metadata: {
          size: "1200",
          contentType: "image/jpeg",
          storageClass: "STANDARD",
          acl: [{ entity: "allUsers", role: "READER" }],
          metadata: { firebaseStorageDownloadTokens: "token-abc-123", customKey: "keep-me" },
        },
      },
      {
        name: "avatars/u2/av1.webp",
        metadata: {
          size: "800",
          contentType: "image/webp",
          cacheControl: "public, max-age=3600",
          acl: [{ entity: "allUsers", role: "READER" }],
          metadata: { firebaseStorageDownloadTokens: "token-xyz-789" },
        },
      },
      {
        name: "cache/apartments-index.json.gz",
        metadata: {
          size: "5000",
          contentType: "application/gzip",
          cacheControl: "public, max-age=60",
        },
      },
    ]);

    const applyOutcome = await scanAndMigrateStorageCache({
      bucket,
      prefixes: ["apartments/", "avatars/"],
      apply: true,
      skipDraftCrossref: true,
      backupDir,
    });

    assert.equal(applyOutcome.ok, true);
    assert.equal(applyOutcome.stats.totals.updated, 2);
    assert.equal(applyOutcome.stats.totals.failed, 0);
    assert.ok(applyOutcome.stats.backupPath);
    assert.equal(fs.existsSync(applyOutcome.stats.backupPath), true);

    assert.equal(bucket.setMetadataCalls.length, 2);
    for (const call of bucket.setMetadataCalls) {
      assert.deepEqual(
        call.keys,
        ["cacheControl"],
        `setMetadata for ${call.name} must pass ONLY { cacheControl }`,
      );
      assert.equal(call.patch.cacheControl, TARGET_CACHE_CONTROL);
      assert.equal(call.name.startsWith("cache/"), false);
    }

    // Verify firebaseStorageDownloadTokens, contentType, ACLs, storageClass remain untouched
    const img1 = bucket.getRecord("apartments/u1/img1.jpg");
    assert.equal(img1.metadata.cacheControl, TARGET_CACHE_CONTROL);
    assert.equal(img1.metadata.contentType, "image/jpeg");
    assert.equal(img1.metadata.storageClass, "STANDARD");
    assert.deepEqual(img1.metadata.acl, [{ entity: "allUsers", role: "READER" }]);
    assert.deepEqual(img1.metadata.metadata, {
      firebaseStorageDownloadTokens: "token-abc-123",
      customKey: "keep-me",
    });

    const av1 = bucket.getRecord("avatars/u2/av1.webp");
    assert.equal(av1.metadata.cacheControl, TARGET_CACHE_CONTROL);
    assert.equal(av1.metadata.contentType, "image/webp");
    assert.deepEqual(av1.metadata.metadata, {
      firebaseStorageDownloadTokens: "token-xyz-789",
    });

    // cache/ must remain untouched
    const cacheObj = bucket.getRecord("cache/apartments-index.json.gz");
    assert.equal(cacheObj.metadata.cacheControl, "public, max-age=60");

    // --verify-only now passes even though cache/ has max-age=60
    const verifyAfter = await scanAndMigrateStorageCache({
      bucket,
      prefixes: ["apartments/", "avatars/"],
      verifyOnly: true,
      skipDraftCrossref: true,
    });
    assert.equal(verifyAfter.ok, true);
    assert.equal(verifyAfter.stats.totals.candidates, 0);

    // --rollback restores previous cacheControl (null for img1, "public, max-age=3600" for av1)
    const rollbackOutcome = await rollbackStorageCache({
      bucket,
      backupJsonPath: applyOutcome.stats.backupPath,
    });
    assert.equal(rollbackOutcome.ok, true);
    assert.equal(rollbackOutcome.result.restored, 2);

    assert.equal(img1.metadata.cacheControl, undefined);
    assert.equal(img1.metadata.metadata.firebaseStorageDownloadTokens, "token-abc-123");
    assert.equal(av1.metadata.cacheControl, "public, max-age=3600");
    assert.equal(av1.metadata.metadata.firebaseStorageDownloadTokens, "token-xyz-789");

    // --verify-only fails again after rollback
    const verifyAfterRollback = await scanAndMigrateStorageCache({
      bucket,
      prefixes: ["apartments/", "avatars/"],
      verifyOnly: true,
      skipDraftCrossref: true,
    });
    assert.equal(verifyAfterRollback.ok, false);
    assert.equal(verifyAfterRollback.stats.totals.candidates, 2);
  } finally {
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
});

test("5. --limit <N> stops paging early without buffering later pages", async () => {
  const backupDir = makeTempBackupDir();
  try {
    const bucket = createMockGcsBucket([
      { name: "apartments/u1/1.jpg", metadata: { size: "100", contentType: "image/jpeg" } },
      { name: "apartments/u1/2.jpg", metadata: { size: "100", contentType: "image/jpeg" } },
      { name: "apartments/u1/3.jpg", metadata: { size: "100", contentType: "image/jpeg" } },
      { name: "apartments/u1/4.jpg", metadata: { size: "100", contentType: "image/jpeg" } },
      { name: "apartments/u1/5.jpg", metadata: { size: "100", contentType: "image/jpeg" } },
      { name: "avatars/u1/6.jpg", metadata: { size: "100", contentType: "image/jpeg" } },
    ]);

    const outcome = await scanAndMigrateStorageCache({
      bucket,
      prefixes: ["apartments/", "avatars/"],
      apply: true,
      limit: 2,
      pageSize: 2,
      skipDraftCrossref: true,
      backupDir,
    });

    assert.equal(outcome.ok, true);
    assert.equal(outcome.stats.stoppedEarlyByLimit, true);
    assert.equal(outcome.stats.pagesFetched, 1, "must stop after page 1 when limit=2 is reached");
    assert.equal(bucket.getFilesCalls.length, 1);
    assert.equal(outcome.stats.totals.updated, 2);
    assert.equal(bucket.setMetadataCalls.length, 2);
    assert.equal(bucket.getRecord("apartments/u1/3.jpg").metadata.cacheControl, undefined);
    assert.equal(bucket.getRecord("avatars/u1/6.jpg").metadata.cacheControl, undefined);
  } finally {
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
});

test("6. --verify-only fails when unmigrated files exist and --prefix avatars/ skips Firestore crossref", async () => {
  const bucket = createMockGcsBucket([
    { name: "avatars/u1/a.jpg", metadata: { size: "100", contentType: "image/jpeg" } },
  ]);
  const db = createMockFirestore([]);

  const outcome = await scanAndMigrateStorageCache({
    bucket,
    db,
    prefixes: ["avatars/"],
    verifyOnly: true,
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.stats.totals.candidates, 1);
  assert.equal(outcome.stats.draftCrossrefStatus, "skipped_prefix");
  assert.equal(db.getCallCount(), 0, "avatars/ scan must not query Firestore apartments");
  assert.equal(bucket.setMetadataCalls.length, 0);
});

test("7. --rollback skips cache/ entries even if present in a tampered manifest", async () => {
  const backupDir = makeTempBackupDir();
  try {
    const manifestPath = path.join(backupDir, "tampered.json");
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        entries: [
          { name: "cache/apartments-index.json.gz", previousCacheControl: "no-store" },
          { name: "apartments/u1/a.jpg", previousCacheControl: "public, max-age=120" },
        ],
      }),
    );

    const bucket = createMockGcsBucket([
      {
        name: "cache/apartments-index.json.gz",
        metadata: { size: "100", cacheControl: "public, max-age=60" },
      },
      {
        name: "apartments/u1/a.jpg",
        metadata: { size: "100", cacheControl: TARGET_CACHE_CONTROL },
      },
    ]);

    const res = await rollbackStorageCache({ bucket, backupJsonPath: manifestPath });
    assert.equal(res.ok, true);
    assert.equal(res.result.excludedCacheSkipped, 1);
    assert.equal(res.result.restored, 1);
    assert.equal(bucket.setMetadataCalls.length, 1);
    assert.equal(bucket.getRecord("cache/apartments-index.json.gz").metadata.cacheControl, "public, max-age=60");
    assert.equal(bucket.getRecord("apartments/u1/a.jpg").metadata.cacheControl, "public, max-age=120");
  } finally {
    fs.rmSync(backupDir, { recursive: true, force: true });
  }
});

test("8. parseCliArgs validates flags and bounds cleanly", () => {
  const def = parseCliArgs([]);
  assert.equal(def.dryRun, true);
  assert.equal(def.apply, false);
  assert.equal(def.concurrency, 10);

  const custom = parseCliArgs([
    "--apply",
    "--project",
    "quang-apartment",
    "--prefix",
    "apartments/",
    "--limit",
    "25",
    "--concurrency",
    "20",
  ]);
  assert.equal(custom.apply, true);
  assert.equal(custom.dryRun, false);
  assert.equal(custom.projectArg, "quang-apartment");
  assert.deepEqual(custom.prefixes, ["apartments/"]);
  assert.equal(custom.limit, 25);
  assert.equal(custom.concurrency, 20);

  assert.throws(() => parseCliArgs(["--apply", "--dry-run"]));
  assert.throws(() => parseCliArgs(["--apply", "--verify-only"]));
  assert.throws(() => parseCliArgs(["--concurrency", "26"]));
  assert.throws(() => parseCliArgs(["--limit", "0"]));
  assert.throws(() => parseCliArgs(["--rollback"]));
});
