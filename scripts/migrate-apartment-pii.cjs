// Dry-run by default. Migrates PII/internal fields from root `apartments` and
// `short_term_apartments` documents into `/private/contact` & `/private/staff`,
// sanitizes public root fields, deletes forbidden root keys, and verifies zero legacy PII remains.
//
// Usage:
//   node scripts/migrate-apartment-pii.cjs --project quang-apartment
//   node scripts/migrate-apartment-pii.cjs --project quang-apartment --apply
//   node scripts/migrate-apartment-pii.cjs --project quang-apartment --apply --batch-size 25
//   node scripts/migrate-apartment-pii.cjs --project quang-apartment --verify-only

const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const {
  applicationDefault,
  cert,
  initializeApp,
} = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

function loadTsModule(filePath, cache = new Map()) {
  const resolved = path.resolve(filePath);
  if (cache.has(resolved)) return cache.get(resolved).exports;

  const source = fs.readFileSync(resolved, "utf8");
  const compiled = ts.transpileModule(source, {
    fileName: resolved,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = { exports: {} };
  cache.set(resolved, mod);

  function localRequire(specifier) {
    if (specifier.startsWith("@/") || specifier.startsWith(".")) {
      const base = specifier.startsWith("@/")
        ? path.resolve("src", specifier.slice(2))
        : path.resolve(path.dirname(resolved), specifier);
      const target = fs.existsSync(`${base}.ts`)
        ? `${base}.ts`
        : fs.existsSync(`${base}.tsx`)
          ? `${base}.tsx`
          : fs.existsSync(path.join(base, "index.ts"))
            ? path.join(base, "index.ts")
            : base;
      if (fs.existsSync(target) && /\.(ts|tsx)$/.test(target)) {
        return loadTsModule(target, cache);
      }
      return require(target);
    }
    return require(specifier);
  }

  new Function("require", "module", "exports", compiled)(
    localRequire,
    mod,
    mod.exports,
  );
  return mod.exports;
}

const {
  ROOT_PII_FORBIDDEN_FIELDS,
  SHORT_TERM_ROOT_PII_FORBIDDEN_FIELDS,
  extractApartmentGeo,
  splitApartmentWritePayload,
  splitShortTermWritePayload,
} = loadTsModule(path.resolve("src/lib/apartment-pii.ts"));

const LEGACY_CLEANUP_EXTRA_KEYS = [
  "actualLandlordPhone",
  "ownerPhone",
  "listingSummary",
  "seoTitle",
  "seoDescription",
  "highlights",
  "rawTitle",
];

const APARTMENT_VERIFY_FORBIDDEN = [
  ...ROOT_PII_FORBIDDEN_FIELDS,
  "actualLandlordPhone",
  "ownerPhone",
];

const SHORT_TERM_VERIFY_FORBIDDEN = [
  ...SHORT_TERM_ROOT_PII_FORBIDDEN_FIELDS,
  "actualLandlordPhone",
  "ownerPhone",
];

function getArgValue(args, name) {
  const eq = args.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  const idx = args.indexOf(name);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return "";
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

function initAdminFirestore(projectArg, apply) {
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

  if (credential) {
    initializeApp({ credential: cert(credential), projectId });
  } else if (isEmulator) {
    initializeApp({ projectId });
  } else {
    initializeApp({ credential: applicationDefault(), projectId });
  }

  return { db: getFirestore(), projectId, isEmulator };
}

function pickPreferExisting(existingVal, rootVal) {
  if (typeof existingVal === "string" && existingVal.length > 0) {
    return existingVal;
  }
  if (typeof rootVal === "string" && rootVal.length > 0) {
    return rootVal;
  }
  if (existingVal !== undefined) return existingVal;
  return rootVal;
}

function samePrimitiveOrArray(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function aiNeedsUpdate(existingAi, nextAi) {
  if (nextAi === undefined) return false;
  if (nextAi === null) return existingAi !== null && existingAi !== undefined;
  if (!existingAi || typeof existingAi !== "object") return true;
  return (
    (existingAi.seoTitle ?? "") !== (nextAi.seoTitle ?? "") ||
    (existingAi.seoDescription ?? "") !== (nextAi.seoDescription ?? "") ||
    (existingAi.description ?? "") !== (nextAi.description ?? "") ||
    !samePrimitiveOrArray(existingAi.highlights ?? [], nextAi.highlights ?? [])
  );
}

function privateDocNeedsWrite(existingSnap, targetDoc) {
  const keys = Object.keys(targetDoc).filter((k) => k !== "updatedAt");
  if (keys.length === 0) return false;
  if (!existingSnap.exists) return true;
  const existingData = existingSnap.data() || {};
  return keys.some((k) => !samePrimitiveOrArray(existingData[k], targetDoc[k]));
}

async function batchGetPrivateDocs(db, collectionName, docIds) {
  const contactMap = new Map();
  const staffMap = new Map();
  const CHUNK = 100;

  for (let i = 0; i < docIds.length; i += CHUNK) {
    const chunk = docIds.slice(i, i + CHUNK);
    const refs = chunk.flatMap((id) => [
      db.doc(`${collectionName}/${id}/private/contact`),
      db.doc(`${collectionName}/${id}/private/staff`),
    ]);
    const snaps = await db.getAll(...refs);
    for (let j = 0; j < chunk.length; j += 1) {
      contactMap.set(chunk[j], snaps[j * 2]);
      staffMap.set(chunk[j], snaps[j * 2 + 1]);
    }
  }
  return { contactMap, staffMap };
}

async function batchGetDocs(db, collectionName, docIds) {
  const map = new Map();
  const CHUNK = 200;
  for (let i = 0; i < docIds.length; i += CHUNK) {
    const chunk = docIds.slice(i, i + CHUNK);
    const refs = chunk.map((id) => db.doc(`${collectionName}/${id}`));
    const snaps = await db.getAll(...refs);
    chunk.forEach((id, idx) => map.set(id, snaps[idx]));
  }
  return map;
}

const DEFAULT_BATCH_SIZE = 25;
const MAX_BATCH_BYTES = Math.floor(1.5 * 1024 * 1024); // 1.5 MB
const MAX_BATCH_OPS = 450; // Giới hạn an toàn dưới ngưỡng 500 ops/WriteBatch của Firestore

function estimateOpsBytes(ops) {
  let bytes = 0;
  for (const op of ops) {
    bytes += Buffer.byteLength(
      JSON.stringify({ path: op.ref.path, data: op.data }),
      "utf8",
    );
  }
  return bytes;
}

function createBatchWriter(db, maxDocsPerBatch = DEFAULT_BATCH_SIZE) {
  let batch = db.batch();
  let docCount = 0;
  let opCount = 0;
  let byteCount = 0;
  let committedBatches = 0;

  return {
    async addDocumentOps(ops) {
      if (!ops || ops.length === 0) return;
      const opsBytes = estimateOpsBytes(ops);

      if (
        docCount > 0 &&
        (docCount >= maxDocsPerBatch ||
          byteCount + opsBytes > MAX_BATCH_BYTES ||
          opCount + ops.length > MAX_BATCH_OPS)
      ) {
        await this.flush();
      }

      for (const op of ops) {
        if (op.type === "set") {
          batch.set(op.ref, op.data, op.options);
        } else {
          batch.update(op.ref, op.data);
        }
      }

      docCount += 1;
      opCount += ops.length;
      byteCount += opsBytes;
    },
    async flush() {
      if (opCount === 0) return;
      await batch.commit();
      committedBatches += 1;
      batch = db.batch();
      docCount = 0;
      opCount = 0;
      byteCount = 0;
    },
    getCommittedBatches: () => committedBatches,
  };
}

async function migrateApartments(db, apply, writer) {
  const snap = await db.collection("apartments").get();
  const ids = snap.docs.map((d) => d.id);
  const { contactMap, staffMap } = await batchGetPrivateDocs(
    db,
    "apartments",
    ids,
  );

  const stats = {
    total: snap.size,
    contactWrites: 0,
    staffWrites: 0,
    rootSanitizedUpdates: 0,
    rootKeysDeleted: 0,
  };

  const serverNow = FieldValue.serverTimestamp();
  const deleteKeys = [
    ...ROOT_PII_FORBIDDEN_FIELDS,
    ...LEGACY_CLEANUP_EXTRA_KEYS,
  ];

  for (const docSnap of snap.docs) {
    const rootData = docSnap.data() || {};
    const contactSnap = contactMap.get(docSnap.id);
    const staffSnap = staffMap.get(docSnap.id);
    const existingContact = contactSnap?.exists ? contactSnap.data() : {};
    const existingStaff = staffSnap?.exists ? staffSnap.data() : {};

    const mergedInput = {
      ...rootData,
      title: pickPreferExisting(existingStaff.rawTitle, rootData.title ?? ""),
      details: pickPreferExisting(existingStaff.details, rootData.details ?? ""),
      sourceCode: pickPreferExisting(
        existingStaff.sourceCode,
        rootData.sourceCode,
      ),
      commission:
        existingStaff.commission !== undefined
          ? existingStaff.commission
          : rootData.commission,
      address: pickPreferExisting(existingContact.address, rootData.address),
      landlordPhoneNumber: pickPreferExisting(
        existingContact.landlordPhoneNumber,
        rootData.landlordPhoneNumber,
      ),
      contactPhone: pickPreferExisting(
        existingContact.contactPhone,
        rootData.contactPhone,
      ),
      adminNotes: pickPreferExisting(
        existingContact.adminNotes,
        rootData.adminNotes,
      ),
      landlordId: pickPreferExisting(
        existingContact.landlordId,
        rootData.landlordId,
      ),
      geo:
        extractApartmentGeo(existingContact.geo) ??
        extractApartmentGeo(rootData.geo),
    };

    const { publicDoc, contactDoc, staffDoc } = splitApartmentWritePayload(
      mergedInput,
      {
        publicNumber: rootData.publicNumber ?? null,
        updatedAt: serverNow,
      },
    );

    const pendingOps = [];

    if (privateDocNeedsWrite(contactSnap, contactDoc)) {
      stats.contactWrites += 1;
      if (apply) {
        pendingOps.push({
          type: "set",
          ref: db.doc(`apartments/${docSnap.id}/private/contact`),
          data: contactDoc,
          options: { merge: true },
        });
      }
    }

    if (privateDocNeedsWrite(staffSnap, staffDoc)) {
      stats.staffWrites += 1;
      if (apply) {
        pendingOps.push({
          type: "set",
          ref: db.doc(`apartments/${docSnap.id}/private/staff`),
          data: staffDoc,
          options: { merge: true },
        });
      }
    }

    const rootUpdate = {};
    let needsRootUpdate = false;

    if ((rootData.title ?? "") !== (publicDoc.title ?? "")) {
      rootUpdate.title = publicDoc.title;
      needsRootUpdate = true;
    }
    if ((rootData.details ?? "") !== (publicDoc.details ?? "")) {
      rootUpdate.details = publicDoc.details;
      needsRootUpdate = true;
    }
    if (
      !samePrimitiveOrArray(
        rootData.searchKeywords ?? [],
        publicDoc.searchKeywords ?? [],
      )
    ) {
      rootUpdate.searchKeywords = publicDoc.searchKeywords;
      needsRootUpdate = true;
    }
    if (aiNeedsUpdate(rootData.aiContent, publicDoc.aiContent)) {
      rootUpdate.aiContent = publicDoc.aiContent;
      needsRootUpdate = true;
    }

    let deletedOnDoc = 0;
    for (const key of deleteKeys) {
      if (Object.prototype.hasOwnProperty.call(rootData, key)) {
        rootUpdate[key] = FieldValue.delete();
        needsRootUpdate = true;
        deletedOnDoc += 1;
      }
    }

    if (needsRootUpdate) {
      stats.rootSanitizedUpdates += 1;
      stats.rootKeysDeleted += deletedOnDoc;
      if (apply) {
        pendingOps.push({
          type: "update",
          ref: db.doc(`apartments/${docSnap.id}`),
          data: rootUpdate,
        });
      }
    }

    if (apply && pendingOps.length > 0) {
      await writer.addDocumentOps(pendingOps);
    }
  }

  return stats;
}

async function migrateShortTermApartments(db, apply, writer) {
  const snap = await db.collection("short_term_apartments").get();
  const ids = snap.docs.map((d) => d.id);
  const [{ contactMap, staffMap }, commissionMap] = await Promise.all([
    batchGetPrivateDocs(db, "short_term_apartments", ids),
    batchGetDocs(db, "short_term_commissions", ids),
  ]);

  const stats = {
    total: snap.size,
    contactWrites: 0,
    staffWrites: 0,
    commissionWrites: 0,
    rootSanitizedUpdates: 0,
    rootKeysDeleted: 0,
  };

  const serverNow = FieldValue.serverTimestamp();
  const deleteKeys = [
    ...SHORT_TERM_ROOT_PII_FORBIDDEN_FIELDS,
    ...LEGACY_CLEANUP_EXTRA_KEYS,
  ];

  for (const docSnap of snap.docs) {
    const rootData = docSnap.data() || {};
    const contactSnap = contactMap.get(docSnap.id);
    const staffSnap = staffMap.get(docSnap.id);
    const commissionSnap = commissionMap.get(docSnap.id);
    const existingContact = contactSnap?.exists ? contactSnap.data() : {};
    const existingStaff = staffSnap?.exists ? staffSnap.data() : {};

    const mergedInput = {
      ...rootData,
      title: pickPreferExisting(existingStaff.rawTitle, rootData.title ?? ""),
      details: pickPreferExisting(existingStaff.details, rootData.details ?? ""),
      sourceCode: pickPreferExisting(
        existingStaff.sourceCode,
        rootData.sourceCode,
      ),
      address: pickPreferExisting(existingContact.address, rootData.address),
      unitCode: pickPreferExisting(existingContact.unitCode, rootData.unitCode),
      landlordPhoneNumber: pickPreferExisting(
        existingContact.landlordPhoneNumber,
        rootData.landlordPhoneNumber,
      ),
      contactPhone: pickPreferExisting(
        existingContact.contactPhone,
        rootData.contactPhone,
      ),
      adminNotes: pickPreferExisting(
        existingContact.adminNotes,
        rootData.adminNotes,
      ),
      landlordId: pickPreferExisting(
        existingContact.landlordId,
        rootData.landlordId,
      ),
      geo:
        extractApartmentGeo(existingContact.geo) ??
        extractApartmentGeo(rootData.geo),
    };

    const { publicDoc, contactDoc, staffDoc } = splitShortTermWritePayload(
      mergedInput,
      { updatedAt: serverNow },
    );

    const preservedGeo =
      extractApartmentGeo(existingContact.geo) ??
      extractApartmentGeo(rootData.geo);
    if (preservedGeo !== undefined) {
      contactDoc.geo = preservedGeo;
    }

    const pendingOps = [];

    if (privateDocNeedsWrite(contactSnap, contactDoc)) {
      stats.contactWrites += 1;
      if (apply) {
        pendingOps.push({
          type: "set",
          ref: db.doc(`short_term_apartments/${docSnap.id}/private/contact`),
          data: contactDoc,
          options: { merge: true },
        });
      }
    }

    if (privateDocNeedsWrite(staffSnap, staffDoc)) {
      stats.staffWrites += 1;
      if (apply) {
        pendingOps.push({
          type: "set",
          ref: db.doc(`short_term_apartments/${docSnap.id}/private/staff`),
          data: staffDoc,
          options: { merge: true },
        });
      }
    }

    if (
      rootData.commission !== undefined &&
      rootData.commission !== "" &&
      !commissionSnap?.exists
    ) {
      stats.commissionWrites += 1;
      if (apply) {
        pendingOps.push({
          type: "set",
          ref: db.doc(`short_term_commissions/${docSnap.id}`),
          data: { commission: rootData.commission, updatedAt: serverNow },
          options: { merge: true },
        });
      }
    }

    const rootUpdate = {};
    let needsRootUpdate = false;

    if ((rootData.title ?? "") !== (publicDoc.title ?? "")) {
      rootUpdate.title = publicDoc.title;
      needsRootUpdate = true;
    }
    if ((rootData.details ?? "") !== (publicDoc.details ?? "")) {
      rootUpdate.details = publicDoc.details;
      needsRootUpdate = true;
    }
    if (
      !samePrimitiveOrArray(
        rootData.searchKeywords ?? [],
        publicDoc.searchKeywords ?? [],
      )
    ) {
      rootUpdate.searchKeywords = publicDoc.searchKeywords;
      needsRootUpdate = true;
    }
    if (aiNeedsUpdate(rootData.aiContent, publicDoc.aiContent)) {
      rootUpdate.aiContent = publicDoc.aiContent;
      needsRootUpdate = true;
    }

    let deletedOnDoc = 0;
    for (const key of deleteKeys) {
      if (Object.prototype.hasOwnProperty.call(rootData, key)) {
        rootUpdate[key] = FieldValue.delete();
        needsRootUpdate = true;
        deletedOnDoc += 1;
      }
    }

    if (needsRootUpdate) {
      stats.rootSanitizedUpdates += 1;
      stats.rootKeysDeleted += deletedOnDoc;
      if (apply) {
        pendingOps.push({
          type: "update",
          ref: db.doc(`short_term_apartments/${docSnap.id}`),
          data: rootUpdate,
        });
      }
    }

    if (apply && pendingOps.length > 0) {
      await writer.addDocumentOps(pendingOps);
    }
  }

  return stats;
}

async function verifyZeroLegacyPii(db) {
  const [aptSnap, shortTermSnap] = await Promise.all([
    db.collection("apartments").get(),
    db.collection("short_term_apartments").get(),
  ]);

  const violations = [];

  for (const docSnap of aptSnap.docs) {
    const data = docSnap.data() || {};
    const badKeys = APARTMENT_VERIFY_FORBIDDEN.filter((k) =>
      Object.prototype.hasOwnProperty.call(data, k),
    );
    if (badKeys.length > 0) {
      violations.push({ collection: "apartments", id: docSnap.id, keys: badKeys });
    }
  }

  for (const docSnap of shortTermSnap.docs) {
    const data = docSnap.data() || {};
    const badKeys = SHORT_TERM_VERIFY_FORBIDDEN.filter((k) =>
      Object.prototype.hasOwnProperty.call(data, k),
    );
    if (badKeys.length > 0) {
      violations.push({
        collection: "short_term_apartments",
        id: docSnap.id,
        keys: badKeys,
      });
    }
  }

  return {
    scannedApartments: aptSnap.size,
    scannedShortTerm: shortTermSnap.size,
    violationCount: violations.length,
    violations: violations.slice(0, 50),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const verifyOnly = args.includes("--verify-only");
  const projectArg = getArgValue(args, "--project");
  const batchSizeArg = getArgValue(args, "--batch-size");
  let batchSize = DEFAULT_BATCH_SIZE;
  if (batchSizeArg) {
    const parsed = Number(batchSizeArg);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new Error("--batch-size must be a positive integer.");
    }
    batchSize = parsed;
  }

  if (apply && verifyOnly) {
    throw new Error("Cannot combine --apply and --verify-only.");
  }

  const { db, projectId, isEmulator } = initAdminFirestore(projectArg, apply);

  if (verifyOnly) {
    const verification = await verifyZeroLegacyPii(db);
    console.log(
      JSON.stringify(
        { projectId, isEmulator, mode: "verify-only", verification },
        null,
        2,
      ),
    );
    if (verification.violationCount > 0) {
      process.exitCode = 1;
    }
    return;
  }

  const writer = createBatchWriter(db, batchSize);
  const apartmentsStats = await migrateApartments(db, apply, writer);
  const shortTermStats = await migrateShortTermApartments(db, apply, writer);
  if (apply) {
    await writer.flush();
  }

  const summary = {
    projectId,
    isEmulator,
    mode: apply ? "apply" : "dry-run",
    batchSize,
    apartments: apartmentsStats,
    short_term_apartments: shortTermStats,
    committedBatches: apply ? writer.getCommittedBatches() : 0,
  };

  if (apply) {
    const verification = await verifyZeroLegacyPii(db);
    summary.verification = verification;
    console.log(JSON.stringify(summary, null, 2));
    if (verification.violationCount > 0) {
      console.error(
        `Zero-legacy verification FAILED: ${verification.violationCount} root document(s) still retain forbidden PII fields.`,
      );
      process.exitCode = 1;
    }
  } else {
    console.log(JSON.stringify(summary, null, 2));
  }
}

main().catch((error) => {
  console.error(error?.message || "Migration script failed.");
  process.exitCode = 1;
});
