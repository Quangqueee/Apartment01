// Dry-run by default: previews fee normalization from aiContent (fallback details).
// Never prints PII. Does NOT write to Firestore unless --apply --project=<project_id> is explicitly passed.
const fs = require("node:fs");
const path = require("node:path");
const { cert, initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const loadTs = require("../tests/load-typescript.cjs");

const {
  extractFeesFromSeoContent,
  mergeExtractedFeesIntoForm,
} = loadTs(path.resolve(__dirname, "../src/lib/seo-fee-extractor.ts"));

function parseArgValue(prefix) {
  const match = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const apply = args.has("--apply");
  const projectArg = parseArgValue("--project=");
  const limitNum = Number(parseArgValue("--limit=")) || 0;
  const samplesMax = Number(parseArgValue("--samples=")) || 10;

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

  let query = db.collection("apartments");
  if (limitNum > 0) {
    query = query.limit(limitNum);
  }
  const snapshot = await query.get();

  let totalScanned = 0;
  let normalizableCount = 0;
  let unchangedCount = 0;
  let needsReviewCount = 0;
  let noFeeFoundCount = 0;
  const changedByField = {
    electricityFee: 0,
    waterFee: 0,
    serviceFees: 0,
    internetFee: 0,
  };
  const samples = [];

  for (const docSnap of snapshot.docs) {
    totalScanned += 1;
    const data = docSnap.data() || {};
    const current = {
      electricityFee: typeof data.electricityFee === "string" ? data.electricityFee : "",
      waterFee: typeof data.waterFee === "string" ? data.waterFee : "",
      serviceFees: typeof data.serviceFees === "string" ? data.serviceFees : "",
      internetFee: typeof data.internetFee === "string" ? data.internetFee : "",
    };

    const extracted = extractFeesFromSeoContent({
      aiContent: data.aiContent || null,
      details: typeof data.details === "string" ? data.details : "",
    });

    if (extracted.foundCount === 0) {
      noFeeFoundCount += 1;
      continue;
    }

    const merged = mergeExtractedFeesIntoForm({
      current,
      currentBreakdown: data.pricingBreakdown || null,
      manualFields: new Set(),
      extracted,
      mode: "normalize_all",
    });

    if (merged.needsReview) {
      needsReviewCount += 1;
    }

    if (merged.filledFields.length === 0) {
      unchangedCount += 1;
      continue;
    }

    normalizableCount += 1;
    const fieldDiffs = [];
    for (const diff of merged.diffs) {
      if (!diff.changed) continue;
      const flatKey =
        diff.key === "electricity"
          ? "electricityFee"
          : diff.key === "water"
            ? "waterFee"
            : diff.key === "serviceFee"
              ? "serviceFees"
              : "internetFee";
      changedByField[flatKey] += 1;
      fieldDiffs.push({
        field: flatKey,
        before: diff.before,
        after: diff.after,
      });
    }

    if (samples.length < samplesMax) {
      samples.push({
        id: docSnap.id,
        publicNumber: data.publicNumber ?? null,
        district: typeof data.district === "string" ? data.district : "",
        needsReview: merged.needsReview,
        reviewReasons: extracted.reviewReasons,
        diffs: fieldDiffs,
      });
    }

    if (apply) {
      await docSnap.ref.update({
        electricityFee: merged.values.electricityFee,
        waterFee: merged.values.waterFee,
        serviceFees: merged.values.serviceFees,
        internetFee: merged.values.internetFee,
        pricingSource: merged.pricingSource,
        needsReview: merged.needsReview,
        pricingBreakdown: merged.pricingBreakdown,
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        projectId: credential.project_id,
        totalScanned,
        normalizableCount,
        unchangedCount,
        needsReviewCount,
        noFeeFoundCount,
        changedByField,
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
