// Dry-run by default. Audits and migrates legacy Cloud Storage image objects
// under `apartments/` (including `apartments/draft-inbox/`) and `avatars/`
// to `Cache-Control: public, max-age=31536000, immutable`.
//
// CRITICAL SAFETY GUARANTEES:
// - Never modifies `cache/` objects (`cache/apartments-index.json.gz`, etc.).
// - Patches ONLY `{ cacheControl }` in `file.setMetadata(...)` so custom metadata
//   (`firebaseStorageDownloadTokens`), `contentType`, ACLs, storageClass, paths,
//   and bucket location remain 100% preserved.
// - Paginates via `bucket.getFiles({ autoPaginate: false, maxResults, pageToken })`
//   so `--limit <N>` stops without buffering the entire bucket in memory.
// - Writes a JSON backup manifest to `migration-backups/` before `--apply` mutates anything.
//
// Usage:
//   node scripts/migrate-storage-cache.cjs --project quang-apartment
//   node scripts/migrate-storage-cache.cjs --project quang-apartment --limit 50
//   node scripts/migrate-storage-cache.cjs --project quang-apartment --apply --limit 100
//   node scripts/migrate-storage-cache.cjs --project quang-apartment --verify-only
//   node scripts/migrate-storage-cache.cjs --project quang-apartment --rollback migration-backups/storage-cache-backup-....json

const fs = require("node:fs");
const path = require("node:path");
const {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");

const TARGET_CACHE_CONTROL = "public, max-age=31536000, immutable";
const TARGET_MAX_AGE_SECONDS = 31536000;
const DEFAULT_PREFIXES = Object.freeze(["apartments/", "avatars/"]);
const EXCLUDED_PREFIXES = Object.freeze(["cache/"]);
const DEFAULT_CONCURRENCY = 10;
const MAX_CONCURRENCY = 25;
const DEFAULT_PAGE_SIZE = 200;
const DEFAULT_BACKUP_DIR = path.resolve("migration-backups");

const IMAGE_EXTENSION_RE =
  /\.(jpe?g|png|webp|gif|avif|svg|heic|heif|bmp|ico)$/i;

function normalizeObjectPath(objectPath) {
  if (typeof objectPath !== "string") return "";
  return objectPath.replace(/^\/+/, "");
}

function isCacheExcluded(objectPath) {
  const normalized = normalizeObjectPath(objectPath);
  if (!normalized) return false;
  return EXCLUDED_PREFIXES.some(
    (prefix) =>
      normalized === prefix.slice(0, -1) || normalized.startsWith(prefix),
  );
}

function classifyStoragePath(objectPath) {
  const normalized = normalizeObjectPath(objectPath);
  if (isCacheExcluded(normalized)) return "cache_excluded";
  if (normalized.startsWith("apartments/draft-inbox/")) {
    return "apartments_draft_inbox";
  }
  if (normalized.startsWith("apartments/")) return "apartments_live";
  if (normalized.startsWith("avatars/")) return "avatars";
  return "other";
}

function isTargetImageObject(objectPath, metadata = {}) {
  const normalized = normalizeObjectPath(objectPath);
  if (!normalized || normalized.endsWith("/")) return false;
  if (isCacheExcluded(normalized)) return false;

  const contentType =
    typeof metadata.contentType === "string"
      ? metadata.contentType.trim().toLowerCase()
      : "";

  if (contentType.startsWith("image/")) return true;
  if (
    (!contentType || contentType === "application/octet-stream") &&
    IMAGE_EXTENSION_RE.test(normalized)
  ) {
    return true;
  }
  return false;
}

const CONFLICTING_CACHE_DIRECTIVES = new Set([
  "no-store",
  "no-cache",
  "private",
  "must-revalidate",
]);

function hasCompliantImmutableCacheControl(cacheControl) {
  if (typeof cacheControl !== "string" || !cacheControl.trim()) return false;
  const tokens = cacheControl
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  let hasPublic = false;
  let hasImmutable = false;
  let hasSufficientMaxAge = false;

  for (const token of tokens) {
    if (
      CONFLICTING_CACHE_DIRECTIVES.has(token) ||
      token.startsWith("no-cache=") ||
      token.startsWith("private=")
    ) {
      return false;
    }
    if (token === "public") hasPublic = true;
    else if (token === "immutable") hasImmutable = true;
    else if (token.startsWith("max-age=")) {
      const parsed = Number(token.slice("max-age=".length));
      if (!Number.isFinite(parsed) || parsed < TARGET_MAX_AGE_SECONDS) {
        return false;
      }
      hasSufficientMaxAge = true;
    }
  }

  return hasPublic && hasImmutable && hasSufficientMaxAge;
}

function extractStorageObjectPathFromUrl(url) {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  if (!trimmed.includes("://")) {
    const normalized = normalizeObjectPath(trimmed);
    return normalized || null;
  }

  try {
    const parsed = new URL(trimmed);
    const firebaseMatch = /\/o\/([^?]+)/.exec(parsed.pathname);
    if (firebaseMatch?.[1]) {
      return normalizeObjectPath(decodeURIComponent(firebaseMatch[1]));
    }
    if (
      parsed.hostname === "storage.googleapis.com" ||
      parsed.hostname.endsWith(".storage.googleapis.com")
    ) {
      const segments = parsed.pathname.split("/").filter(Boolean);
      if (segments.length >= 2) {
        return normalizeObjectPath(
          decodeURIComponent(segments.slice(1).join("/")),
        );
      }
    }
  } catch {
    return null;
  }
  return null;
}

function readCredentialIfPresent() {
  const jsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (jsonEnv) {
    return JSON.parse(jsonEnv);
  }

  const envPath =
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const candidates = [
    envPath,
    path.resolve("serviceAccountKey.json"),
    path.resolve("firebase-service-account.json"),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved)) {
      return JSON.parse(fs.readFileSync(resolved, "utf8"));
    }
  }
  return null;
}

function resolveProjectAndBucket({ projectArg, bucketArg, credential, apply }) {
  const isEmulator = Boolean(
    process.env.FIREBASE_STORAGE_EMULATOR_HOST ||
      process.env.STORAGE_EMULATOR_HOST ||
      process.env.FIRESTORE_EMULATOR_HOST,
  );
  const projectId =
    projectArg ||
    credential?.project_id ||
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    "";

  if (!projectId) {
    throw new Error(
      "Missing project ID. Pass --project <id> or configure serviceAccountKey.json.",
    );
  }
  if (apply && !isEmulator && !projectArg) {
    throw new Error("--apply requires explicit --project <id>.");
  }
  if (
    apply &&
    !isEmulator &&
    credential?.project_id &&
    projectArg !== credential.project_id
  ) {
    throw new Error(
      `--project (${projectArg}) does not match credential project_id (${credential.project_id}).`,
    );
  }

  const bucketName =
    bucketArg ||
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() ||
    `${projectId}.firebasestorage.app`;

  return { projectId, bucketName, isEmulator };
}

function initAdminClients({ projectArg, bucketArg, apply }) {
  const isEmulator = Boolean(
    process.env.FIREBASE_STORAGE_EMULATOR_HOST ||
      process.env.STORAGE_EMULATOR_HOST ||
      process.env.FIRESTORE_EMULATOR_HOST,
  );
  const credential = isEmulator ? null : readCredentialIfPresent();
  const { projectId, bucketName } = resolveProjectAndBucket({
    projectArg,
    bucketArg,
    credential,
    apply,
  });

  const existing = getApps();
  const app = existing.length
    ? existing[0]
    : credential
      ? initializeApp({
          credential: cert(credential),
          projectId,
          storageBucket: bucketName,
        })
      : isEmulator
        ? initializeApp({ projectId, storageBucket: bucketName })
        : initializeApp({
            credential: applicationDefault(),
            projectId,
            storageBucket: bucketName,
          });

  return {
    app,
    db: getFirestore(app),
    bucket: getStorage(app).bucket(bucketName),
    projectId,
    bucketName,
    isEmulator,
  };
}

function prefixCouldIncludeDraftInbox(prefixes) {
  return prefixes.some((rawPrefix) => {
    const prefix = normalizeObjectPath(rawPrefix);
    if (isCacheExcluded(prefix)) return false;
    return (
      prefix === "" ||
      "apartments/draft-inbox/".startsWith(prefix) ||
      prefix.startsWith("apartments/draft-inbox/")
    );
  });
}

async function loadLivePublishedDraftImagePaths(db) {
  const referenced = new Set();
  const col = db.collection("apartments");
  let query = typeof col.where === "function"
    ? col.where("submissionStatus", "==", "published")
    : col;
  if (typeof query.select === "function") {
    query = query.select("imageUrls", "submissionStatus");
  }
  const snap = await query.get();
  const docs = Array.isArray(snap?.docs) ? snap.docs : [];

  for (const doc of docs) {
    const data = typeof doc.data === "function" ? doc.data() || {} : {};
    if (data.submissionStatus && data.submissionStatus !== "published") {
      continue;
    }
    if (!Array.isArray(data.imageUrls)) continue;
    for (const url of data.imageUrls) {
      const objPath = extractStorageObjectPathFromUrl(String(url || ""));
      if (objPath && objPath.startsWith("apartments/draft-inbox/")) {
        referenced.add(objPath);
      }
    }
  }
  return referenced;
}

function createCategoryStats(withDraftBreakdown = false) {
  const base = {
    total: 0,
    totalBytes: 0,
    compliant: 0,
    compliantBytes: 0,
    candidates: 0,
    candidateBytes: 0,
    updated: 0,
    failed: 0,
  };
  if (withDraftBreakdown) {
    return {
      ...base,
      referencedByLivePublished: 0,
      referencedBytes: 0,
      unreferencedDrafts: 0,
      unreferencedBytes: 0,
    };
  }
  return base;
}

function categoryKeyFromClassification(classification) {
  if (classification === "apartments_live") return "apartmentsLive";
  if (classification === "apartments_draft_inbox") {
    return "apartmentsDraftInbox";
  }
  if (classification === "avatars") return "avatars";
  return "other";
}

async function runWithConcurrency(items, concurrency, worker) {
  const limit = Math.max(1, Math.min(MAX_CONCURRENCY, concurrency));
  let nextIndex = 0;
  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const current = nextIndex;
        nextIndex += 1;
        await worker(items[current], current);
      }
    },
  );
  await Promise.all(runners);
}

function writeBackupManifest({
  backupDir,
  projectId,
  bucketName,
  prefixes,
  candidates,
}) {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filePath = path.join(backupDir, `storage-cache-backup-${stamp}.json`);
  const payload = {
    version: 1,
    createdAt: new Date().toISOString(),
    projectId: projectId || null,
    bucketName,
    targetCacheControl: TARGET_CACHE_CONTROL,
    prefixes,
    count: candidates.length,
    entries: candidates.map((entry) => ({
      name: entry.name,
      previousCacheControl: entry.previousCacheControl,
      size: entry.size,
      contentType: entry.contentType,
      category: entry.category,
    })),
  };
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return filePath;
}

async function scanAndMigrateStorageCache(options = {}) {
  const {
    bucket,
    db = null,
    projectId = "",
    prefixes = DEFAULT_PREFIXES,
    apply = false,
    verifyOnly = false,
    limit = null,
    concurrency = DEFAULT_CONCURRENCY,
    pageSize = DEFAULT_PAGE_SIZE,
    skipDraftCrossref = false,
    backupDir = DEFAULT_BACKUP_DIR,
  } = options;

  if (!bucket || typeof bucket.getFiles !== "function") {
    throw new Error("A valid GCS bucket instance with getFiles() is required.");
  }
  if (apply && verifyOnly) {
    throw new Error("Cannot combine --apply and --verify-only.");
  }

  const normalizedPrefixes = (
    Array.isArray(prefixes) && prefixes.length > 0 ? prefixes : DEFAULT_PREFIXES
  ).map((p) => normalizeObjectPath(String(p ?? "")));

  const boundedConcurrency = Math.max(
    1,
    Math.min(MAX_CONCURRENCY, Number(concurrency) || DEFAULT_CONCURRENCY),
  );
  const boundedPageSize = Math.max(1, Math.min(1000, Number(pageSize) || DEFAULT_PAGE_SIZE));
  const candidateLimit =
    limit !== null && limit !== undefined ? Number(limit) : null;

  let liveDraftRefs = null;
  let draftCrossrefStatus = "skipped_prefix";
  if (prefixCouldIncludeDraftInbox(normalizedPrefixes)) {
    if (skipDraftCrossref) {
      draftCrossrefStatus = "skipped_flag";
    } else if (!db || typeof db.collection !== "function") {
      draftCrossrefStatus = "unavailable";
    } else {
      try {
        liveDraftRefs = await loadLivePublishedDraftImagePaths(db);
        draftCrossrefStatus = "ok";
      } catch (error) {
        draftCrossrefStatus = "unavailable";
        console.warn(
          `Warning: Failed to load live published draft image references from Firestore (${error?.message || error}). Continuing without cross-reference.`,
        );
      }
    }
  }

  const stats = {
    projectId: projectId || null,
    bucketName: bucket.name || null,
    mode: verifyOnly ? "verify-only" : apply ? "apply" : "dry-run",
    targetCacheControl: TARGET_CACHE_CONTROL,
    prefixes: normalizedPrefixes,
    excludedPrefixes: [...EXCLUDED_PREFIXES],
    skippedExcludedPrefixes: [],
    limit: candidateLimit,
    concurrency: boundedConcurrency,
    pageSize: boundedPageSize,
    pagesFetched: 0,
    stoppedEarlyByLimit: false,
    draftCrossrefStatus,
    livePublishedDraftRefCount: liveDraftRefs ? liveDraftRefs.size : 0,
    backupPath: null,
    buckets: {
      apartmentsLive: createCategoryStats(false),
      apartmentsDraftInbox: createCategoryStats(true),
      avatars: createCategoryStats(false),
      other: createCategoryStats(false),
    },
    totals: {
      scannedObjects: 0,
      targetImages: 0,
      targetImageBytes: 0,
      compliant: 0,
      compliantBytes: 0,
      candidates: 0,
      candidateBytes: 0,
      updated: 0,
      failed: 0,
      excludedCache: 0,
      excludedCacheBytes: 0,
      excludedNonImage: 0,
      excludedDirectoryMarkers: 0,
    },
    failures: [],
  };

  if (draftCrossrefStatus !== "ok") {
    stats.buckets.apartmentsDraftInbox.referencedByLivePublished = null;
    stats.buckets.apartmentsDraftInbox.referencedBytes = null;
    stats.buckets.apartmentsDraftInbox.unreferencedDrafts = null;
    stats.buckets.apartmentsDraftInbox.unreferencedBytes = null;
  }

  const seenNames = new Set();
  const candidates = [];

  for (const prefix of normalizedPrefixes) {
    if (isCacheExcluded(prefix)) {
      stats.skippedExcludedPrefixes.push(prefix);
      continue;
    }

    if (candidateLimit !== null && candidates.length >= candidateLimit) {
      stats.stoppedEarlyByLimit = true;
      break;
    }

    let pageToken = undefined;
    do {
      const query = {
        prefix,
        autoPaginate: false,
        maxResults: boundedPageSize,
      };
      if (pageToken) {
        query.pageToken = pageToken;
      }

      const result = await bucket.getFiles(query);
      const files = Array.isArray(result?.[0]) ? result[0] : [];
      const nextQuery = result?.[1] || null;
      const apiResponse = result?.[2] || null;
      stats.pagesFetched += 1;

      for (const file of files) {
        const name = normalizeObjectPath(file?.name || "");
        if (!name || seenNames.has(name)) continue;
        seenNames.add(name);

        const metadata = file?.metadata || {};
        const size = Math.max(0, Number(metadata.size || 0));
        stats.totals.scannedObjects += 1;

        if (name.endsWith("/")) {
          stats.totals.excludedDirectoryMarkers += 1;
          continue;
        }

        if (isCacheExcluded(name)) {
          stats.totals.excludedCache += 1;
          stats.totals.excludedCacheBytes += size;
          continue;
        }

        if (!isTargetImageObject(name, metadata)) {
          stats.totals.excludedNonImage += 1;
          continue;
        }

        const classification = classifyStoragePath(name);
        const catKey = categoryKeyFromClassification(classification);
        const catStats = stats.buckets[catKey];

        stats.totals.targetImages += 1;
        stats.totals.targetImageBytes += size;
        catStats.total += 1;
        catStats.totalBytes += size;

        if (classification === "apartments_draft_inbox" && liveDraftRefs) {
          if (liveDraftRefs.has(name)) {
            catStats.referencedByLivePublished += 1;
            catStats.referencedBytes += size;
          } else {
            catStats.unreferencedDrafts += 1;
            catStats.unreferencedBytes += size;
          }
        }

        const previousCacheControl =
          typeof metadata.cacheControl === "string"
            ? metadata.cacheControl
            : null;

        if (hasCompliantImmutableCacheControl(previousCacheControl)) {
          stats.totals.compliant += 1;
          stats.totals.compliantBytes += size;
          catStats.compliant += 1;
          catStats.compliantBytes += size;
          continue;
        }

        stats.totals.candidates += 1;
        stats.totals.candidateBytes += size;
        catStats.candidates += 1;
        catStats.candidateBytes += size;

        candidates.push({
          file,
          name,
          previousCacheControl,
          size,
          contentType:
            typeof metadata.contentType === "string"
              ? metadata.contentType
              : null,
          category: classification,
          catKey,
        });

        if (candidateLimit !== null && candidates.length >= candidateLimit) {
          stats.stoppedEarlyByLimit = true;
          break;
        }
      }

      if (stats.stoppedEarlyByLimit) {
        break;
      }

      pageToken = nextQuery?.pageToken || apiResponse?.nextPageToken || undefined;
    } while (pageToken);
  }

  if (apply && !verifyOnly && candidates.length > 0) {
    stats.backupPath = writeBackupManifest({
      backupDir,
      projectId,
      bucketName: bucket.name || "",
      prefixes: normalizedPrefixes,
      candidates,
    });

    await runWithConcurrency(candidates, boundedConcurrency, async (entry) => {
      try {
        // CRITICAL: Pass ONLY `{ cacheControl }` so custom metadata
        // (`firebaseStorageDownloadTokens`), `contentType`, ACLs, storage class,
        // and paths remain 100% preserved.
        await entry.file.setMetadata({ cacheControl: TARGET_CACHE_CONTROL });
        stats.totals.updated += 1;
        stats.buckets[entry.catKey].updated += 1;
      } catch (error) {
        stats.totals.failed += 1;
        stats.buckets[entry.catKey].failed += 1;
        stats.failures.push({
          name: entry.name,
          error: error?.message || String(error),
        });
      }
    });
  }

  return {
    ok: verifyOnly
      ? stats.totals.candidates === 0 && stats.totals.failed === 0
      : stats.totals.failed === 0,
    stats,
    candidates: candidates.map(({ name, previousCacheControl, size, category }) => ({
      name,
      previousCacheControl,
      size,
      category,
    })),
  };
}

async function rollbackStorageCache(options = {}) {
  const {
    bucket,
    backupJsonPath,
    dryRun = false,
    limit = null,
    concurrency = DEFAULT_CONCURRENCY,
  } = options;

  if (!bucket || typeof bucket.file !== "function") {
    throw new Error("A valid GCS bucket instance with file() is required.");
  }
  if (!backupJsonPath) {
    throw new Error("--rollback requires a <backupJsonPath>.");
  }

  const resolvedPath = path.resolve(backupJsonPath);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Backup manifest not found: ${resolvedPath}`);
  }

  const manifest = JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
  if (!Array.isArray(manifest?.entries)) {
    throw new Error("Invalid backup manifest: missing entries array.");
  }

  const boundedConcurrency = Math.max(
    1,
    Math.min(MAX_CONCURRENCY, Number(concurrency) || DEFAULT_CONCURRENCY),
  );
  const entryLimit =
    limit !== null && limit !== undefined ? Number(limit) : null;

  const eligibleEntries = manifest.entries.filter(
    (entry) => entry?.name && !isCacheExcluded(entry.name),
  );
  const targetEntries =
    entryLimit !== null ? eligibleEntries.slice(0, entryLimit) : eligibleEntries;

  const result = {
    mode: dryRun ? "rollback-dry-run" : "rollback",
    backupPath: resolvedPath,
    bucketName: bucket.name || manifest.bucketName || null,
    totalInManifest: manifest.entries.length,
    excludedCacheSkipped: manifest.entries.length - eligibleEntries.length,
    targeted: targetEntries.length,
    restored: 0,
    failed: 0,
    failures: [],
  };

  if (!dryRun && targetEntries.length > 0) {
    await runWithConcurrency(targetEntries, boundedConcurrency, async (entry) => {
      try {
        const file = bucket.file(entry.name);
        const restoredCacheControl =
          typeof entry.previousCacheControl === "string"
            ? entry.previousCacheControl
            : null;
        await file.setMetadata({ cacheControl: restoredCacheControl });
        result.restored += 1;
      } catch (error) {
        result.failed += 1;
        result.failures.push({
          name: entry.name,
          error: error?.message || String(error),
        });
      }
    });
  }

  return {
    ok: result.failed === 0,
    result,
  };
}

function getArgValues(args, name) {
  const values = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith(`${name}=`)) {
      values.push(arg.slice(name.length + 1));
    } else if (arg === name && i + 1 < args.length) {
      values.push(args[i + 1]);
      i += 1;
    }
  }
  return values;
}

function getArgValue(args, name) {
  const values = getArgValues(args, name);
  return values.length > 0 ? values[values.length - 1] : "";
}

function hasFlag(args, name) {
  return args.includes(name) || args.some((a) => a.startsWith(`${name}=`));
}

function parsePositiveIntArg(raw, flagName, maxAllowed = null) {
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${flagName} must be a positive integer.`);
  }
  if (maxAllowed !== null && parsed > maxAllowed) {
    throw new Error(`${flagName} cannot exceed ${maxAllowed}.`);
  }
  return parsed;
}

function parseCliArgs(args) {
  const apply = args.includes("--apply");
  const dryRunFlag = args.includes("--dry-run");
  const verifyOnly = args.includes("--verify-only");
  const skipDraftCrossref = args.includes("--skip-draft-crossref");
  const rollbackPath = getArgValue(args, "--rollback");
  const projectArg = getArgValue(args, "--project");
  const bucketArg = getArgValue(args, "--bucket");
  const prefixArgs = getArgValues(args, "--prefix");
  const limit = parsePositiveIntArg(getArgValue(args, "--limit"), "--limit");
  const concurrency =
    parsePositiveIntArg(
      getArgValue(args, "--concurrency"),
      "--concurrency",
      MAX_CONCURRENCY,
    ) ?? DEFAULT_CONCURRENCY;
  const pageSize =
    parsePositiveIntArg(
      getArgValue(args, "--page-size"),
      "--page-size",
      1000,
    ) ?? DEFAULT_PAGE_SIZE;

  if (apply && dryRunFlag) {
    throw new Error("Cannot combine --apply and --dry-run.");
  }
  if (apply && verifyOnly) {
    throw new Error("Cannot combine --apply and --verify-only.");
  }
  if (rollbackPath && verifyOnly) {
    throw new Error("Cannot combine --rollback and --verify-only.");
  }
  if (hasFlag(args, "--rollback") && !rollbackPath) {
    throw new Error("--rollback requires a path to a JSON backup manifest.");
  }

  return {
    apply,
    dryRun: dryRunFlag || (!apply && !verifyOnly && !rollbackPath),
    verifyOnly,
    skipDraftCrossref,
    rollbackPath,
    projectArg,
    bucketArg,
    prefixes: prefixArgs.length > 0 ? prefixArgs : [...DEFAULT_PREFIXES],
    limit,
    concurrency,
    pageSize,
  };
}

async function main(argv = process.argv.slice(2)) {
  const parsed = parseCliArgs(argv);
  const { db, bucket, projectId, isEmulator } = initAdminClients({
    projectArg: parsed.projectArg,
    bucketArg: parsed.bucketArg,
    apply: parsed.apply || (Boolean(parsed.rollbackPath) && !parsed.dryRun),
  });

  if (parsed.rollbackPath) {
    const rollbackDryRun = argv.includes("--dry-run");
    const outcome = await rollbackStorageCache({
      bucket,
      backupJsonPath: parsed.rollbackPath,
      dryRun: rollbackDryRun,
      limit: parsed.limit,
      concurrency: parsed.concurrency,
    });
    console.log(
      JSON.stringify({ projectId, isEmulator, ...outcome.result }, null, 2),
    );
    if (!outcome.ok) {
      process.exitCode = 1;
    }
    return outcome;
  }

  const outcome = await scanAndMigrateStorageCache({
    bucket,
    db,
    projectId,
    prefixes: parsed.prefixes,
    apply: parsed.apply,
    verifyOnly: parsed.verifyOnly,
    limit: parsed.limit,
    concurrency: parsed.concurrency,
    pageSize: parsed.pageSize,
    skipDraftCrossref: parsed.skipDraftCrossref,
  });

  console.log(JSON.stringify({ isEmulator, ...outcome.stats }, null, 2));

  if (!outcome.ok) {
    process.exitCode = 1;
  }
  return outcome;
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error?.message || "Storage cache migration failed.");
    process.exitCode = 1;
  });
}

module.exports = {
  TARGET_CACHE_CONTROL,
  TARGET_MAX_AGE_SECONDS,
  DEFAULT_PREFIXES,
  EXCLUDED_PREFIXES,
  DEFAULT_CONCURRENCY,
  MAX_CONCURRENCY,
  DEFAULT_PAGE_SIZE,
  normalizeObjectPath,
  isCacheExcluded,
  classifyStoragePath,
  isTargetImageObject,
  hasCompliantImmutableCacheControl,
  extractStorageObjectPathFromUrl,
  loadLivePublishedDraftImagePaths,
  writeBackupManifest,
  scanAndMigrateStorageCache,
  rollbackStorageCache,
  parseCliArgs,
  main,
};
