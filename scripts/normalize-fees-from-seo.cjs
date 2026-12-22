// Dry-run by default: previews fee normalization from aiContent (fallback details/description)
// + condo defaults for category === "condo".
// Never prints PII. Does NOT write to Firestore unless --apply --project=<project_id> is explicitly passed.
const fs = require("node:fs");
const path = require("node:path");
const { cert, initializeApp } = require("firebase-admin/app");
const { FieldPath, getFirestore } = require("firebase-admin/firestore");
const loadTs = require("../tests/load-typescript.cjs");

const {
  normalizeApartmentFeesFromDoc,
  stripUndefinedDeep,
} = loadTs(path.resolve(__dirname, "../src/lib/seo-fee-extractor.ts"));

const MAX_BATCH_OPS = 450;
const SELECT_FIELDS = [
  "category",
  "electricityFee",
  "waterFee",
  "serviceFees",
  "internetFee",
  "aiContent",
  "details",
  "description",
  "pricingBreakdown",
  "publicNumber",
  "district",
];

function parseArgValue(prefix) {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg.startsWith(`${prefix}=`)) {
      return arg.slice(prefix.length + 1);
    }
    if (arg === prefix && i + 1 < args.length) {
      return args[i + 1];
    }
  }
  return undefined;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const apply = args.has("--apply");
  const includeNeedsReview = args.has("--include-needs-review");
  const overwriteAll = args.has("--overwrite-all");
  const projectArg = parseArgValue("--project");
  const limitNum = Math.max(0, Number(parseArgValue("--limit")) || 0);
  const rawBatchSize = Number(parseArgValue("--batch-size")) || 300;
  const batchSize = Math.max(1, Math.min(MAX_BATCH_OPS, rawBatchSize));
  const samplesMax = Math.max(0, Number(parseArgValue("--samples")) || 10);

  const credentialPath =
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH || path.resolve("serviceAccountKey.json");
  if (!fs.existsSync(credentialPath)) {
    throw new Error(
      `Service account file not found at ${credentialPath}. Set FIREBASE_SERVICE_ACCOUNT_PATH to run against Firestore.`,
    );
  }
  const credential = JSON.parse(fs.readFileSync(credentialPath, "utf8"));
  if (apply && projectArg !== credential.project_id) {
    throw new Error("Apply mode requires --project=<credential project_id>");
  }

  initializeApp({ credential: cert(credential), projectId: credential.project_id });
  const db = getFirestore();

  let total = 0;
  let updatedFromSeo = 0;
  let filledChungCuDefaults = 0;
  let unchanged = 0;
  let skipped = 0;
  let skippedNeedsReview = 0;
  let needsReviewCount = 0;
  let errors = 0;
  let appliedCount = 0;

  const changedByField = {
    electricityFee: 0,
    waterFee: 0,
    serviceFees: 0,
    internetFee: 0,
  };
  const unitAudit = {
    waterWithKwh: 0,
    electricityWithM3: 0,
    wifiWithKwhOrM3: 0,
    totalCondo: 0,
    condoAllFilledBefore: 0,
    condoFilledBySeoOnly: 0,
    condoFilledWithDefault: 0,
    condoSkippedNeedsReview: 0,
  };
  const samples = [];
  const condoSamples = [];

  let lastDocId = null;
  let chunkIndex = 0;

  while (true) {
    const remaining = limitNum > 0 ? limitNum - total : batchSize;
    if (limitNum > 0 && remaining <= 0) break;
    const take = Math.min(batchSize, remaining);

    let query = db
      .collection("apartments")
      .orderBy(FieldPath.documentId())
      .select(...SELECT_FIELDS)
      .limit(take);
    if (lastDocId) {
      query = query.startAfter(lastDocId);
    }

    const snapshot = await query.get();
    if (snapshot.empty) break;

    chunkIndex += 1;
    let pendingBatch = apply ? db.batch() : null;
    let pendingOps = 0;

    for (const docSnap of snapshot.docs) {
      total += 1;
      lastDocId = docSnap.id;
      const data = docSnap.data() || {};

      try {
        const res = normalizeApartmentFeesFromDoc(
          {
            category: typeof data.category === "string" ? data.category : null,
            electricityFee: typeof data.electricityFee === "string" ? data.electricityFee : "",
            waterFee: typeof data.waterFee === "string" ? data.waterFee : "",
            serviceFees: typeof data.serviceFees === "string" ? data.serviceFees : "",
            internetFee: typeof data.internetFee === "string" ? data.internetFee : "",
            aiContent: data.aiContent || null,
            details: typeof data.details === "string" ? data.details : "",
            description: typeof data.description === "string" ? data.description : "",
            pricingBreakdown: data.pricingBreakdown || null,
          },
          { mode: overwriteAll ? "normalize_all" : "fill_empty", overwriteAll },
        );

        if (res.needsReview) {
          needsReviewCount += 1;
        }

        const isCondo = data.category === "condo";
        if (isCondo) {
          unitAudit.totalCondo += 1;
          const allFilledBefore = Boolean(
            (data.electricityFee || "").trim() &&
              (data.waterFee || "").trim() &&
              (data.serviceFees || "").trim() &&
              (data.internetFee || "").trim(),
          );
          if (allFilledBefore) unitAudit.condoAllFilledBefore += 1;
        }

        // Cross-field unit audit on output values (must all be 0)
        if (/kWh/i.test(res.values.waterFee)) unitAudit.waterWithKwh += 1;
        if (/m³|m3/i.test(res.values.electricityFee)) unitAudit.electricityWithM3 += 1;
        if (/kWh|m³|m3/i.test(res.values.internetFee)) unitAudit.wifiWithKwhOrM3 += 1;

        if (!res.changed) {
          unchanged += 1;
          continue;
        }

        if (res.needsReview && !includeNeedsReview) {
          skipped += 1;
          skippedNeedsReview += 1;
          if (isCondo) unitAudit.condoSkippedNeedsReview += 1;
          continue;
        }

        if (isCondo) {
          if (res.filledCondoDefaultCount > 0) {
            unitAudit.condoFilledWithDefault += 1;
          } else {
            unitAudit.condoFilledBySeoOnly += 1;
          }
          if (condoSamples.length < 5 && res.filledCondoDefaultCount > 0) {
            condoSamples.push({
              id: docSnap.id,
              publicNumber: data.publicNumber ?? null,
              district: typeof data.district === "string" ? data.district : "",
              primaryOrigin: res.primaryOrigin,
              diffs: res.diffs,
            });
          }
        }

        if (res.updatedFromSeoCount > 0) updatedFromSeo += 1;
        if (res.filledCondoDefaultCount > 0) filledChungCuDefaults += 1;

        for (const diff of res.diffs) {
          changedByField[diff.field] += 1;
        }

        if (samples.length < samplesMax) {
          samples.push({
            id: docSnap.id,
            publicNumber: data.publicNumber ?? null,
            district: typeof data.district === "string" ? data.district : "",
            category: typeof data.category === "string" ? data.category : "",
            primaryOrigin: res.primaryOrigin,
            needsReview: res.needsReview,
            reviewReasons: res.reviewReasons,
            diffs: res.diffs,
          });
        }

        if (apply && pendingBatch) {
          pendingBatch.update(docSnap.ref, {
            electricityFee: res.values.electricityFee,
            waterFee: res.values.waterFee,
            serviceFees: res.values.serviceFees,
            internetFee: res.values.internetFee,
            pricingSource: res.pricingSource,
            needsReview: res.needsReview,
            pricingBreakdown: stripUndefinedDeep(res.pricingBreakdown),
          });
          pendingOps += 1;
          appliedCount += 1;

          if (pendingOps >= MAX_BATCH_OPS) {
            await pendingBatch.commit();
            pendingBatch = db.batch();
            pendingOps = 0;
          }
        }
      } catch (err) {
        errors += 1;
        console.error(`[error] doc ${docSnap.id}:`, err.message);
      }
    }

    if (apply && pendingBatch && pendingOps > 0) {
      await pendingBatch.commit();
    }

    console.error(
      `[lô ${chunkIndex}] scanned=${total} seo=${updatedFromSeo} chungCuDefault=${filledChungCuDefaults} unchanged=${unchanged} skipped=${skipped} errors=${errors}${apply ? ` applied=${appliedCount}` : ""}`,
    );

    if (snapshot.docs.length < take) break;
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        projectId: credential.project_id,
        overwriteAll,
        includeNeedsReview,
        total,
        updatedFromSeo,
        filledChungCuDefaults,
        unchanged,
        skipped,
        skippedNeedsReview,
        needsReviewCount,
        appliedCount,
        errors,
        changedByField,
        unitAudit,
        condoSamples,
        samples,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error("normalize-fees-from-seo failed:", error.message);
  process.exitCode = 1;
});
