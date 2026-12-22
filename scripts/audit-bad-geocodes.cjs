// Audit (and optionally reset) bad / duplicate / district-level geocodes in Firestore.
// Usage:
//   node scripts/audit-bad-geocodes.cjs --dry-run
//   node scripts/audit-bad-geocodes.cjs --dry-run --min-dup=5
//   node scripts/audit-bad-geocodes.cjs --reset --project=quang-apartment
const fs = require("node:fs");
const path = require("node:path");
const { cert, initializeApp } = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");

const COARSE_LEVELS = new Set(["district", "city", "province", "fallback"]);
const BATCH_SIZE = 400;
const GET_ALL_CHUNK = 100;

function parseFlagValue(...names) {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    for (const name of names) {
      const prefix = `${name}=`;
      if (arg.startsWith(prefix)) return arg.slice(prefix.length);
      if (arg === name && i + 1 < argv.length) return argv[i + 1];
    }
  }
  return undefined;
}

function getCoarseReasons(data) {
  const geo = data && typeof data.geo === "object" && data.geo ? data.geo : {};
  const checks = [
    ["geo.precision", geo.precision],
    ["geo.geocodeAccuracy", geo.geocodeAccuracy],
    ["geo.matchType", geo.matchType],
    ["geocodeAccuracy", data?.geocodeAccuracy],
    ["matchType", data?.matchType],
  ];
  const reasons = [];
  for (const [field, val] of checks) {
    if (typeof val === "string" && COARSE_LEVELS.has(val.trim().toLowerCase())) {
      reasons.push(`${field}=${val.trim()}`);
    }
  }
  return reasons;
}

async function fetchContactAddresses(db, ids) {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  const addressMap = new Map();
  for (let i = 0; i < uniqueIds.length; i += GET_ALL_CHUNK) {
    const chunk = uniqueIds.slice(i, i + GET_ALL_CHUNK);
    const refs = chunk.map((id) => db.doc(`apartments/${id}/private/contact`));
    const snaps = await db.getAll(...refs);
    for (let j = 0; j < chunk.length; j += 1) {
      const snap = snaps[j];
      if (snap && snap.exists) {
        const addr = snap.data()?.address;
        if (typeof addr === "string" && addr.trim()) {
          addressMap.set(chunk[j], addr.trim());
        }
      }
    }
  }
  return addressMap;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const doReset = args.has("--reset");
  const projectArg = parseFlagValue("--project");
  const rawMinDup = Number(parseFlagValue("--min-dup"));
  const minDup =
    Number.isFinite(rawMinDup) && rawMinDup >= 2 ? Math.floor(rawMinDup) : 5;

  const credentialPath =
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
    path.resolve("serviceAccountKey.json");
  if (!fs.existsSync(credentialPath)) {
    throw new Error(
      `Service account file not found at ${credentialPath}. Set FIREBASE_SERVICE_ACCOUNT_PATH to run against Firestore.`,
    );
  }
  const credential = JSON.parse(fs.readFileSync(credentialPath, "utf8"));
  if (doReset && projectArg !== credential.project_id) {
    throw new Error(
      `Reset mode requires --project=${credential.project_id}`,
    );
  }

  initializeApp({
    credential: cert(credential),
    projectId: credential.project_id,
  });
  const db = getFirestore();

  const snap = await db.collection("apartments").get();
  const totalDocs = snap.size;

  let withGeoCount = 0;
  const byCoord = new Map();
  const coarseItems = [];
  const resetIds = new Set();

  for (const docSnap of snap.docs) {
    const data = docSnap.data() || {};
    const geo = data.geo;
    if (
      !geo ||
      typeof geo !== "object" ||
      typeof geo.lat !== "number" ||
      typeof geo.lng !== "number" ||
      !Number.isFinite(geo.lat) ||
      !Number.isFinite(geo.lng)
    ) {
      continue;
    }

    withGeoCount += 1;
    const coordKey = `${geo.lat.toFixed(6)},${geo.lng.toFixed(6)}`;
    const entry = {
      id: docSnap.id,
      lat: geo.lat,
      lng: geo.lng,
      precision: typeof geo.precision === "string" ? geo.precision : "(none)",
      queryUsed: typeof geo.queryUsed === "string" ? geo.queryUsed : "",
      district: typeof data.district === "string" ? data.district : "",
      fallbackAddress:
        typeof data.address === "string" && data.address.trim()
          ? data.address.trim()
          : typeof data.title === "string"
            ? data.title.trim()
            : "",
      coarseReasons: getCoarseReasons(data),
    };

    const list = byCoord.get(coordKey);
    if (list) {
      list.push(entry);
    } else {
      byCoord.set(coordKey, [entry]);
    }

    if (entry.coarseReasons.length > 0) {
      coarseItems.push(entry);
      resetIds.add(docSnap.id);
    }
  }

  const dupGroups = [];
  let dupDocCount = 0;
  for (const [coordKey, items] of byCoord.entries()) {
    if (items.length >= minDup) {
      dupGroups.push({ coordKey, items });
      dupDocCount += items.length;
      for (const item of items) {
        resetIds.add(item.id);
      }
    }
  }
  dupGroups.sort((a, b) => b.items.length - a.items.length);

  // Batch-load private/contact addresses only for sample rows to minimize Firestore reads
  const sampleIds = [];
  for (const group of dupGroups) {
    for (const item of group.items.slice(0, 5)) {
      sampleIds.push(item.id);
    }
  }
  for (const item of coarseItems.slice(0, 5)) {
    sampleIds.push(item.id);
  }
  const addressMap = sampleIds.length
    ? await fetchContactAddresses(db, sampleIds)
    : new Map();

  console.log("=== AUDIT BAD GEOCODES ===");
  console.log(`Project: ${credential.project_id}`);
  console.log(`Mode: ${doReset ? "RESET (WRITE)" : "DRY-RUN (READ-ONLY)"}`);
  console.log(`Total apartments: ${totalDocs}`);
  console.log(`Apartments with numeric geo: ${withGeoCount}`);
  console.log(
    `Duplicate coord groups (>= ${minDup}): ${dupGroups.length} groups (${dupDocCount} docs)`,
  );
  console.log(
    `Coarse geo docs (district/city/province/fallback): ${coarseItems.length}`,
  );
  console.log(`Unique docs flagged for reset: ${resetIds.size}`);

  if (dupGroups.length > 0) {
    console.log(`\n--- Duplicate coordinate groups (>= ${minDup}) ---`);
    for (const group of dupGroups) {
      const precisionCounts = {};
      for (const item of group.items) {
        precisionCounts[item.precision] =
          (precisionCounts[item.precision] || 0) + 1;
      }
      console.log(
        `\n[${group.coordKey}] count=${group.items.length} precisions=${JSON.stringify(precisionCounts)}`,
      );
      for (const sample of group.items.slice(0, 5)) {
        const addr = addressMap.get(sample.id) || sample.fallbackAddress || "(no address)";
        console.log(
          `  - ${sample.id} | ${sample.district || "?"} | ${addr} | precision=${sample.precision}${sample.queryUsed ? ` | queryUsed="${sample.queryUsed}"` : ""}`,
        );
      }
    }
  }

  if (coarseItems.length > 0) {
    console.log("\n--- Sample coarse geo docs (up to 5) ---");
    for (const sample of coarseItems.slice(0, 5)) {
      const addr = addressMap.get(sample.id) || sample.fallbackAddress || "(no address)";
      console.log(
        `  - ${sample.id} | [${sample.lat.toFixed(6)},${sample.lng.toFixed(6)}] | ${sample.district || "?"} | ${addr} | reasons=${sample.coarseReasons.join(",")}${sample.queryUsed ? ` | queryUsed="${sample.queryUsed}"` : ""}`,
      );
    }
  }

  if (!doReset) {
    console.log("\nDry-run complete. No documents were modified.");
    return;
  }

  const idsToReset = Array.from(resetIds);
  if (idsToReset.length === 0) {
    console.log("\nNothing to reset.");
    return;
  }

  let deletedCount = 0;
  for (let i = 0; i < idsToReset.length; i += BATCH_SIZE) {
    const chunk = idsToReset.slice(i, i + BATCH_SIZE);
    const batch = db.batch();
    for (const id of chunk) {
      batch.update(db.doc(`apartments/${id}`), { geo: FieldValue.delete() });
    }
    await batch.commit();
    deletedCount += chunk.length;
    console.log(`Reset progress: ${deletedCount}/${idsToReset.length}`);
  }
  console.log(`\nReset complete. Removed geo from ${deletedCount} documents.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
