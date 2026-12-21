// Dry-run by default: previews Geoapify geocoding queries without calling the API or writing to Firestore.
// Usage:
//   node scripts/geocode-apartments.cjs --limit=50
//   node scripts/geocode-apartments.cjs --apply --project=<project_id> --limit=50 --daily-limit=2000
const fs = require("node:fs");
const path = require("node:path");
const { cert, initializeApp } = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const loadTs = require("../tests/load-typescript.cjs");

const { buildGeocodeQueries } = loadTs(
  path.resolve(__dirname, "../src/lib/vietnamese-address-parser.ts"),
);
const {
  geocodeAddressWithFallback,
  getGeoapifyApiKey,
  getGeocodeDailyLimit,
  getVietnamDateKey,
  hasValidApartmentGeo,
} = loadTs(path.resolve(__dirname, "../src/lib/geoapify-geocoder.ts"));

function parseArgValue(prefix) {
  const match = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : undefined;
}

function readLocalQuota(stateFile, dateKey) {
  try {
    if (!fs.existsSync(stateFile)) return 0;
    const json = JSON.parse(fs.readFileSync(stateFile, "utf8"));
    const val = json && typeof json[dateKey] === "number" ? json[dateKey] : 0;
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  } catch {
    return 0;
  }
}

function writeLocalQuota(stateFile, dateKey, usedCredits) {
  let state = {};
  try {
    if (fs.existsSync(stateFile)) {
      state = JSON.parse(fs.readFileSync(stateFile, "utf8")) || {};
    }
  } catch {
    state = {};
  }
  state[dateKey] = usedCredits;
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), "utf8");
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const apply = args.has("--apply");
  const projectArg = parseArgValue("--project=");
  const batchLimit = Math.max(1, Number(parseArgValue("--limit=")) || 50);
  const dailyLimit =
    Math.max(1, Number(parseArgValue("--daily-limit=")) || 0) ||
    getGeocodeDailyLimit();
  const stateFile = path.resolve(
    parseArgValue("--state-file=") || path.join(__dirname, ".geocode-quota-state.json"),
  );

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

  const apiKey = getGeoapifyApiKey();
  if (apply && !apiKey) {
    throw new Error(
      "Missing GEOAPIFY_API_KEY (or NEXT_PUBLIC_GEOAPIFY_API_KEY) in environment.",
    );
  }

  initializeApp({ credential: cert(credential), projectId: credential.project_id });
  const db = getFirestore();
  const dateKey = getVietnamDateKey();

  const quotaRef = db.doc(`system_meta/geocode_quota_${dateKey}`);
  const [apartmentsSnap, quotaSnap] = await Promise.all([
    db.collection("apartments").get(),
    quotaRef.get(),
  ]);

  const remoteUsed =
    quotaSnap.exists && typeof quotaSnap.data()?.usedCredits === "number"
      ? Math.max(0, Math.floor(quotaSnap.data().usedCredits))
      : 0;
  const localUsed = readLocalQuota(stateFile, dateKey);
  const usedBefore = Math.max(remoteUsed, localUsed);
  let remaining = Math.max(0, dailyLimit - usedBefore);

  const missingDocs = [];
  let alreadyGeocoded = 0;
  for (const docSnap of apartmentsSnap.docs) {
    if (hasValidApartmentGeo(docSnap.data()?.geo)) {
      alreadyGeocoded += 1;
    } else {
      missingDocs.push(docSnap);
    }
  }

  const targetDocs = missingDocs.slice(0, batchLimit);
  const contactRefs = targetDocs.map((d) =>
    db.doc(`apartments/${d.id}/private/contact`),
  );
  const contactSnaps = contactRefs.length > 0 ? await db.getAll(...contactRefs) : [];
  const contactById = new Map();
  for (let i = 0; i < targetDocs.length; i += 1) {
    const snap = contactSnaps[i];
    if (snap && snap.exists) {
      contactById.set(targetDocs[i].id, snap.data() || {});
    }
  }

  let creditsSpent = 0;
  let updatedCount = 0;
  let notFoundCount = 0;
  let stoppedByLimit = false;
  const samples = [];

  for (const docSnap of targetDocs) {
    const data = docSnap.data() || {};
    const contact = contactById.get(docSnap.id) || {};
    const rawAddress =
      (typeof contact.address === "string" && contact.address.trim()) ||
      (typeof data.address === "string" && data.address.trim()) ||
      "";
    const district = typeof data.district === "string" ? data.district : "";
    const queries = buildGeocodeQueries(rawAddress, district);

    if (!apply) {
      if (samples.length < 10) {
        samples.push({
          id: docSnap.id,
          publicNumber: data.publicNumber ?? null,
          district,
          hasRawAddress: Boolean(rawAddress),
          queryCount: queries.length,
          primaryQuery: queries[0]?.query || "",
        });
      }
      continue;
    }

    if (remaining <= 0) {
      stoppedByLimit = true;
      break;
    }

    const result = await geocodeAddressWithFallback({
      rawAddress,
      district,
      apiKey,
      maxCredits: remaining,
    });

    creditsSpent += result.creditsSpent;
    remaining = Math.max(0, remaining - result.creditsSpent);

    if (result.found && result.geo) {
      await docSnap.ref.update({ geo: result.geo });
      updatedCount += 1;
      if (samples.length < 10) {
        samples.push({
          id: docSnap.id,
          publicNumber: data.publicNumber ?? null,
          district,
          precision: result.geo.precision,
          creditsSpent: result.creditsSpent,
        });
      }
    } else if (result.stoppedByLimit) {
      stoppedByLimit = true;
      break;
    } else {
      notFoundCount += 1;
    }
  }

  if (apply && creditsSpent > 0) {
    const nextUsed = usedBefore + creditsSpent;
    writeLocalQuota(stateFile, dateKey, nextUsed);
    await quotaRef.set(
      {
        dateKey,
        usedCredits: FieldValue.increment(creditsSpent),
        dailyLimit,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        projectId: credential.project_id,
        dateKey,
        totalApartments: apartmentsSnap.size,
        alreadyGeocoded,
        missingGeoBefore: missingDocs.length,
        batchSize: targetDocs.length,
        dailyLimit,
        usedCreditsBefore: usedBefore,
        creditsSpentThisRun: creditsSpent,
        remainingCreditsAfter: remaining,
        updatedCount,
        notFoundCount,
        stoppedByLimit,
        samples,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
});
