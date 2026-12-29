// Dry-run by default. Safely migrates legacy `root.geo` on both `apartments` and
// `short_term_apartments` into `/private/contact.geo`, deletes `root.geo`, writes a
// pre-mutation JSON backup under `migration-backups/`, and supports `--verify-only`
// and `--rollback <backupJsonPath>`.
//
// Usage:
//   node scripts/migrate-apartment-geo.cjs --project quang-apartment
//   node scripts/migrate-apartment-geo.cjs --project quang-apartment --limit 50
//   node scripts/migrate-apartment-geo.cjs --project quang-apartment --apply --batch-size 200
//   node scripts/migrate-apartment-geo.cjs --project quang-apartment --verify-only
//   node scripts/migrate-apartment-geo.cjs --project quang-apartment --rollback migration-backups/geo-backup-...json

const fs = require("node:fs");
const path = require("node:path");
const {
  applicationDefault,
  cert,
  initializeApp,
} = require("firebase-admin/app");
const {
  FieldPath,
  FieldValue,
  Timestamp,
  getFirestore,
} = require("firebase-admin/firestore");

const COLLECTIONS = ["apartments", "short_term_apartments"];
const DEFAULT_BATCH_SIZE = 200;
const MAX_BATCH_SIZE = 400;
const MAX_BATCH_OPS = 450;
const PAGE_SIZE = 250;
const BACKUP_DIR = path.resolve("migration-backups");

function getArgValue(args, name) {
  const eq = args.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  const idx = args.indexOf(name);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return "";
}

function parsePositiveIntArg(args, name, maxValue = Infinity) {
  const raw = getArgValue(args, name);
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxValue) {
    throw new Error(
      `${name} must be an integer between 1 and ${Number.isFinite(maxValue) ? maxValue : "Infinity"}.`,
    );
  }
  return parsed;
}

function readCredentialIfPresent() {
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

function initAdminFirestore(projectArg, mutating) {
  const isEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const credential = isEmulator ? null : readCredentialIfPresent();
  const projectId =
    projectArg ||
    credential?.project_id ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    "";

  if (!projectId) {
    throw new Error(
      "Missing project ID. Pass --project <id> or configure serviceAccountKey.json.",
    );
  }
  if (mutating && !isEmulator && !projectArg) {
    throw new Error("--apply / --rollback requires explicit --project <id>.");
  }
  if (
    mutating &&
    !isEmulator &&
    credential?.project_id &&
    projectArg !== credential.project_id
  ) {
    throw new Error(
      `--project (${projectArg}) does not match credential project_id (${credential.project_id}).`,
    );
  }

  if (credential) {
    initializeApp({ credential: cert(credential), projectId });
  } else if (isEmulator) {
    initializeApp({ projectId });
  } else {
    initializeApp({ credential: applicationDefault(), projectId });
  }

  return { db: getFirestore(), projectId, isEmulator };
}

function isValidGeo(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  return (
    typeof value.lat === "number" &&
    Number.isFinite(value.lat) &&
    value.lat >= -90 &&
    value.lat <= 90 &&
    typeof value.lng === "number" &&
    Number.isFinite(value.lng) &&
    value.lng >= -180 &&
    value.lng <= 180
  );
}

function serializeForBackup(value) {
  if (value instanceof Timestamp) {
    return {
      __firestoreTimestamp: {
        seconds: value.seconds,
        nanoseconds: value.nanoseconds,
      },
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => serializeForBackup(item));
  }
  if (value && typeof value === "object") {
    if (
      typeof value.seconds === "number" &&
      typeof value.nanoseconds === "number" &&
      typeof value.toDate === "function"
    ) {
      return {
        __firestoreTimestamp: {
          seconds: value.seconds,
          nanoseconds: value.nanoseconds,
        },
      };
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        out[k] = serializeForBackup(v);
      }
    }
    return out;
  }
  return value;
}

function deserializeFromBackup(value) {
  if (Array.isArray(value)) {
    return value.map((item) => deserializeFromBackup(item));
  }
  if (value && typeof value === "object") {
    if (
      value.__firestoreTimestamp &&
      typeof value.__firestoreTimestamp.seconds === "number" &&
      typeof value.__firestoreTimestamp.nanoseconds === "number"
    ) {
      return new Timestamp(
        value.__firestoreTimestamp.seconds,
        value.__firestoreTimestamp.nanoseconds,
      );
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = deserializeFromBackup(v);
    }
    return out;
  }
  return value;
}

async function batchGetContactDocs(db, collectionName, ids) {
  const map = new Map();
  const CHUNK = 200;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK);
    const refs = chunk.map((id) =>
      db.doc(`${collectionName}/${id}/private/contact`),
    );
    const snaps = await db.getAll(...refs);
    chunk.forEach((id, idx) => map.set(id, snaps[idx]));
  }
  return map;
}

function createBatchWriter(db, maxDocsPerBatch) {
  let batch = db.batch();
  let docCount = 0;
  let opCount = 0;
  let committedBatches = 0;

  return {
    async addDocumentOps(ops) {
      if (!ops || ops.length === 0) return;
      if (
        docCount > 0 &&
        (docCount >= maxDocsPerBatch || opCount + ops.length > MAX_BATCH_OPS)
      ) {
        await this.flush();
      }
      for (const op of ops) {
        if (op.type === "set") {
          batch.set(op.ref, op.data, op.options);
        } else if (op.type === "update") {
          batch.update(op.ref, op.data);
        } else if (op.type === "delete") {
          batch.delete(op.ref);
        }
      }
      docCount += 1;
      opCount += ops.length;
    },
    async flush() {
      if (opCount === 0) return;
      await batch.commit();
      committedBatches += 1;
      batch = db.batch();
      docCount = 0;
      opCount = 0;
    },
    getCommittedBatches: () => committedBatches,
  };
}

async function scanCollectionPaginated(db, collectionName, onPage) {
  let lastDoc = null;
  while (true) {
    let q = db
      .collection(collectionName)
      .orderBy(FieldPath.documentId())
      .limit(PAGE_SIZE);
    if (lastDoc) {
      q = q.startAfter(lastDoc);
    }
    const snap = await q.get();
    if (snap.empty) break;

    const shouldContinue = await onPage(snap.docs);
    if (shouldContinue === false || snap.size < PAGE_SIZE) {
      break;
    }
    lastDoc = snap.docs[snap.docs.length - 1];
  }
}

async function verifyZeroRootGeo(db) {
  const perCollection = {};
  const sampleViolations = [];
  let totalRootGeoDocs = 0;

  for (const col of COLLECTIONS) {
    let scanned = 0;
    let withRootGeo = 0;
    await scanCollectionPaginated(db, col, async (docs) => {
      for (const docSnap of docs) {
        scanned += 1;
        const data = docSnap.data() || {};
        if (Object.prototype.hasOwnProperty.call(data, "geo")) {
          withRootGeo += 1;
          totalRootGeoDocs += 1;
          if (sampleViolations.length < 50) {
            sampleViolations.push({ collection: col, id: docSnap.id });
          }
        }
      }
      return true;
    });
    perCollection[col] = { scanned, withRootGeo };
  }

  return {
    perCollection,
    totalRootGeoDocs,
    sampleViolations,
  };
}

async function collectMigrationPlan(db, limit) {
  const stats = {
    totalScanned: 0,
    docsWithRootGeo: 0,
    plannedDocs: 0,
    needingCopyToContact: 0,
    needingRootDeleteOnly: 0,
    invalidRootGeo: 0,
    limitReached: false,
    byCollection: {
      apartments: {
        scanned: 0,
        docsWithRootGeo: 0,
        needingCopyToContact: 0,
        needingRootDeleteOnly: 0,
        invalidRootGeo: 0,
      },
      short_term_apartments: {
        scanned: 0,
        docsWithRootGeo: 0,
        needingCopyToContact: 0,
        needingRootDeleteOnly: 0,
        invalidRootGeo: 0,
      },
    },
  };

  const plan = [];

  for (const col of COLLECTIONS) {
    if (limit !== null && stats.plannedDocs >= limit) {
      stats.limitReached = true;
      break;
    }

    await scanCollectionPaginated(db, col, async (docs) => {
      const legacyDocs = [];
      for (const docSnap of docs) {
        stats.totalScanned += 1;
        stats.byCollection[col].scanned += 1;
        const data = docSnap.data() || {};
        if (Object.prototype.hasOwnProperty.call(data, "geo")) {
          stats.docsWithRootGeo += 1;
          stats.byCollection[col].docsWithRootGeo += 1;
          legacyDocs.push(docSnap);
        }
      }

      if (legacyDocs.length === 0) return true;

      const remaining =
        limit !== null ? Math.max(0, limit - stats.plannedDocs) : legacyDocs.length;
      const targetDocs = legacyDocs.slice(0, remaining);
      if (targetDocs.length < legacyDocs.length) {
        stats.limitReached = true;
      }

      const contactMap = await batchGetContactDocs(
        db,
        col,
        targetDocs.map((d) => d.id),
      );

      for (const docSnap of targetDocs) {
        const rootData = docSnap.data() || {};
        const rootGeo = rootData.geo;
        const contactSnap = contactMap.get(docSnap.id);
        const contactExists = Boolean(contactSnap?.exists);
        const contactData = contactExists ? contactSnap.data() || {} : {};
        const hasContactGeoProp = Object.prototype.hasOwnProperty.call(
          contactData,
          "geo",
        );
        const contactGeoValid = isValidGeo(contactData.geo);
        const rootGeoValid = isValidGeo(rootGeo);

        let action = "delete_root_only";
        if (contactGeoValid) {
          action = "delete_root_only";
          stats.needingRootDeleteOnly += 1;
          stats.byCollection[col].needingRootDeleteOnly += 1;
        } else if (rootGeoValid) {
          action = "copy_and_delete_root";
          stats.needingCopyToContact += 1;
          stats.byCollection[col].needingCopyToContact += 1;
        } else {
          action = "delete_invalid_root_only";
          stats.invalidRootGeo += 1;
          stats.byCollection[col].invalidRootGeo += 1;
        }

        stats.plannedDocs += 1;
        plan.push({
          collection: col,
          id: docSnap.id,
          action,
          rootGeoRaw: rootGeo,
          backupEntry: {
            collection: col,
            id: docSnap.id,
            action,
            hadRootGeo: true,
            rootGeo: serializeForBackup(rootGeo),
            contactDocExisted: contactExists,
            hadContactGeo: hasContactGeoProp,
            contactGeo: hasContactGeoProp
              ? serializeForBackup(contactData.geo)
              : null,
          },
        });
      }

      if (limit !== null && stats.plannedDocs >= limit) {
        stats.limitReached = true;
        return false;
      }
      return true;
    });
  }

  return { stats, plan };
}

function writeBackupFile(projectId, isEmulator, plan) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = path.join(BACKUP_DIR, `geo-backup-${projectId}-${stamp}.json`);
  const payload = {
    version: 1,
    createdAt: new Date().toISOString(),
    projectId,
    isEmulator,
    count: plan.length,
    entries: plan.map((p) => p.backupEntry),
  };
  fs.writeFileSync(backupPath, `${JSON.stringify(payload, null, 2)}\n`, {
    encoding: "utf8",
    flag: "wx",
  });
  return backupPath;
}

async function applyPlan(db, plan, batchSize) {
  const writer = createBatchWriter(db, batchSize);
  const serverNow = FieldValue.serverTimestamp();
  let copiedCount = 0;
  let deletedRootCount = 0;

  for (const item of plan) {
    const ops = [];
    if (item.action === "copy_and_delete_root") {
      ops.push({
        type: "set",
        ref: db.doc(`${item.collection}/${item.id}/private/contact`),
        data: {
          geo: item.rootGeoRaw,
          updatedAt: serverNow,
        },
        options: { merge: true },
      });
      copiedCount += 1;
    }
    ops.push({
      type: "update",
      ref: db.doc(`${item.collection}/${item.id}`),
      data: {
        geo: FieldValue.delete(),
      },
    });
    deletedRootCount += 1;
    await writer.addDocumentOps(ops);
  }

  await writer.flush();
  return {
    copiedCount,
    deletedRootCount,
    committedBatches: writer.getCommittedBatches(),
  };
}

async function runRollback(db, projectId, isEmulator, rollbackPath, batchSize, dryRun) {
  const resolved = path.resolve(rollbackPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Backup file not found: ${resolved}`);
  }
  const backup = JSON.parse(fs.readFileSync(resolved, "utf8"));
  if (
    !backup ||
    backup.version !== 1 ||
    !Array.isArray(backup.entries)
  ) {
    throw new Error("Invalid backup JSON format.");
  }
  if (backup.projectId && backup.projectId !== projectId) {
    throw new Error(
      `Backup projectId (${backup.projectId}) does not match target project (${projectId}).`,
    );
  }

  const writer = createBatchWriter(db, batchSize);
  let restoredRootCount = 0;
  let restoredContactCount = 0;
  let deletedCreatedContactCount = 0;
  let skippedMissingRoot = 0;

  const CHUNK = 150;
  for (let i = 0; i < backup.entries.length; i += CHUNK) {
    const slice = backup.entries.slice(i, i + CHUNK);
    const rootRefs = slice.map((e) => db.doc(`${e.collection}/${e.id}`));
    const contactRefs = slice.map((e) =>
      db.doc(`${e.collection}/${e.id}/private/contact`),
    );
    const [rootSnaps, contactSnaps] = await Promise.all([
      db.getAll(...rootRefs),
      db.getAll(...contactRefs),
    ]);

    for (let idx = 0; idx < slice.length; idx += 1) {
      const entry = slice[idx];
      const rootSnap = rootSnaps[idx];
      const contactSnap = contactSnaps[idx];
      const ops = [];

      if (entry.hadRootGeo) {
        if (!rootSnap.exists) {
          skippedMissingRoot += 1;
        } else {
          ops.push({
            type: "update",
            ref: rootSnap.ref,
            data: { geo: deserializeFromBackup(entry.rootGeo) },
          });
          restoredRootCount += 1;
        }
      }

      if (entry.hadContactGeo) {
        ops.push({
          type: "set",
          ref: contactSnap.ref,
          data: { geo: deserializeFromBackup(entry.contactGeo) },
          options: { merge: true },
        });
        restoredContactCount += 1;
      } else if (contactSnap.exists) {
        const contactData = contactSnap.data() || {};
        const keys = Object.keys(contactData);
        const onlyMigrationKeys =
          keys.length > 0 &&
          keys.every((k) => k === "geo" || k === "updatedAt");
        if (!entry.contactDocExisted && onlyMigrationKeys) {
          ops.push({ type: "delete", ref: contactSnap.ref });
          deletedCreatedContactCount += 1;
        } else if (Object.prototype.hasOwnProperty.call(contactData, "geo")) {
          ops.push({
            type: "update",
            ref: contactSnap.ref,
            data: { geo: FieldValue.delete() },
          });
          restoredContactCount += 1;
        }
      }

      if (!dryRun && ops.length > 0) {
        await writer.addDocumentOps(ops);
      }
    }
  }

  if (!dryRun) {
    await writer.flush();
  }

  return {
    projectId,
    isEmulator,
    mode: dryRun ? "rollback-dry-run" : "rollback",
    backupFile: resolved,
    totalEntries: backup.entries.length,
    restoredRootCount,
    restoredContactCount,
    deletedCreatedContactCount,
    skippedMissingRoot,
    committedBatches: dryRun ? 0 : writer.getCommittedBatches(),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const verifyOnly = args.includes("--verify-only");
  const explicitDryRun = args.includes("--dry-run");
  const rollbackPath = getArgValue(args, "--rollback");
  const projectArg = getArgValue(args, "--project");
  const batchSize =
    parsePositiveIntArg(args, "--batch-size", MAX_BATCH_SIZE) ??
    DEFAULT_BATCH_SIZE;
  const limit = parsePositiveIntArg(args, "--limit");

  if (verifyOnly && (apply || rollbackPath)) {
    throw new Error("Cannot combine --verify-only with --apply or --rollback.");
  }
  if (apply && explicitDryRun) {
    throw new Error("Cannot combine --apply and --dry-run.");
  }
  if (rollbackPath && apply && explicitDryRun) {
    throw new Error("Cannot combine --rollback --apply and --dry-run.");
  }

  const isMutating = Boolean(apply || (rollbackPath && !explicitDryRun));
  const { db, projectId, isEmulator } = initAdminFirestore(projectArg, isMutating);

  if (verifyOnly) {
    const verification = await verifyZeroRootGeo(db);
    console.log(
      JSON.stringify(
        { projectId, isEmulator, mode: "verify-only", verification },
        null,
        2,
      ),
    );
    if (verification.totalRootGeoDocs > 0) {
      process.exitCode = 1;
    }
    return;
  }

  if (rollbackPath) {
    const result = await runRollback(
      db,
      projectId,
      isEmulator,
      rollbackPath,
      batchSize,
      explicitDryRun,
    );
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const { stats, plan } = await collectMigrationPlan(db, limit);
  const summary = {
    projectId,
    isEmulator,
    mode: apply ? "apply" : "dry-run",
    batchSize,
    limit,
    stats,
  };

  if (!apply) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (plan.length === 0) {
    summary.backupFile = null;
    summary.applied = { copiedCount: 0, deletedRootCount: 0, committedBatches: 0 };
    summary.verification = await verifyZeroRootGeo(db);
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  const backupPath = writeBackupFile(projectId, isEmulator, plan);
  summary.backupFile = backupPath;
  summary.applied = await applyPlan(db, plan, batchSize);
  summary.verification = await verifyZeroRootGeo(db);
  console.log(JSON.stringify(summary, null, 2));

  if (limit === null && summary.verification.totalRootGeoDocs > 0) {
    console.error(
      `Verification FAILED: ${summary.verification.totalRootGeoDocs} document(s) still retain root.geo.`,
    );
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error?.message || "Geo migration script failed.");
    process.exitCode = 1;
  });
}

module.exports = {
  isValidGeo,
  serializeForBackup,
  deserializeFromBackup,
  verifyZeroRootGeo,
  collectMigrationPlan,
  applyPlan,
  runRollback,
};
