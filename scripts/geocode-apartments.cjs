// Dry-run by default: previews Geoapify geocoding queries without calling the API or writing to Firestore.
// Usage:
//   node --env-file=.env scripts/geocode-apartments.cjs --audit-bad
//   node --env-file=.env scripts/geocode-apartments.cjs --reset-bad --project=<project_id>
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
const {
  detectSuspectCoordClusters,
  diagnoseInternalGeo,
  isPreciseInternalGeo,
  normalizeDistrictKey,
} = loadTs(path.resolve(__dirname, "../src/lib/hanoi-geo.ts"));

const isManualGeo = (geo) =>
  Boolean(geo && typeof geo === "object" && geo.source === "manual");

function loadServiceAccount() {
  const jsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (jsonEnv) {
    return JSON.parse(jsonEnv);
  }
  const candidates = [
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH,
    process.env.GOOGLE_APPLICATION_CREDENTIALS,
    path.resolve("serviceAccountKey.json"),
    path.resolve("firebase-service-account.json"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (fs.existsSync(resolved)) {
      return JSON.parse(fs.readFileSync(resolved, "utf8"));
    }
  }
  throw new Error(
    "Service account not found. Set FIREBASE_SERVICE_ACCOUNT_JSON, FIREBASE_SERVICE_ACCOUNT_PATH, or provide serviceAccountKey.json.",
  );
}

function parseFlagValue(...names) {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    for (const name of names) {
      const prefix = `${name}=`;
      if (arg.startsWith(prefix)) {
        return arg.slice(prefix.length);
      }
      if (arg === name && i + 1 < argv.length) {
        return argv[i + 1];
      }
    }
  }
  return undefined;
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
  const auditBad = args.has("--audit-bad");
  const resetBad = !auditBad && args.has("--reset-bad");
  const apply = !auditBad && !resetBad && args.has("--apply");
  const projectArg = parseFlagValue("--project");
  const districtFilter = (parseFlagValue("--district") || "").trim();
  const matchesDistrictFilter = (rawDistrict) =>
    !districtFilter ||
    normalizeDistrictKey(rawDistrict) === normalizeDistrictKey(districtFilter);
  const rawLimit = Number(parseFlagValue("--limit", "--batch-size"));
  const batchLimit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 50;
  const rawDailyLimit = Number(parseFlagValue("--daily-limit"));
  const dailyLimit =
    Number.isFinite(rawDailyLimit) && rawDailyLimit > 0
      ? Math.floor(rawDailyLimit)
      : getGeocodeDailyLimit();
  const stateFile = path.resolve(
    parseFlagValue("--state-file") || path.join(__dirname, ".geocode-quota-state.json"),
  );

  const credential = loadServiceAccount();
  if ((apply || resetBad) && projectArg !== credential.project_id) {
    throw new Error(
      "--apply / --reset-bad requires --project=<credential project_id>",
    );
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

  if (resetBad) {
    const apartmentsSnap = await db.collection("apartments").get();
    const badByReason = {};
    const toReset = [];
    let remainingValidGeoCount = 0;
    let manualProtectedCount = 0;

    for (const docSnap of apartmentsSnap.docs) {
      const data = docSnap.data() || {};
      const geo = data.geo;
      if (geo === undefined || geo === null) continue;
      if (isManualGeo(geo)) {
        manualProtectedCount += 1;
        remainingValidGeoCount += 1;
        continue;
      }
      const district = typeof data.district === "string" ? data.district.trim() : "";
      const diag = diagnoseInternalGeo(geo, district);
      if (diag.valid) {
        remainingValidGeoCount += 1;
      } else {
        const reason = diag.reason || "unknown";
        badByReason[reason] = (badByReason[reason] || 0) + 1;
        toReset.push(docSnap.ref);
      }
    }

    const CHUNK_SIZE = 400;
    for (let i = 0; i < toReset.length; i += CHUNK_SIZE) {
      const batch = db.batch();
      const chunk = toReset.slice(i, i + CHUNK_SIZE);
      for (const ref of chunk) {
        batch.update(ref, { geo: FieldValue.delete() });
      }
      await batch.commit();
    }

    console.log(
      JSON.stringify(
        {
          mode: "reset-bad",
          projectId: credential.project_id,
          totalApartments: apartmentsSnap.size,
          resetCount: toReset.length,
          manualProtectedCount,
          badByReason,
          remainingValidGeoCount,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (auditBad) {
    const apartmentsSnap = await db.collection("apartments").get();
    const badByReason = {};
    const badByDistrict = {};
    const coordGroups = new Map();
    const samples = [];
    let publishedApartments = 0;
    let withGeoCount = 0;
    let missingGeoCount = 0;
    let validPreciseGeoCount = 0;
    let manualProtectedCount = 0;
    let badGeoCount = 0;
    let publishedBadGeoCount = 0;

    for (const docSnap of apartmentsSnap.docs) {
      const data = docSnap.data() || {};
      const district = typeof data.district === "string" ? data.district.trim() : "";
      if (!matchesDistrictFilter(district)) continue;
      const isPublished = data.submissionStatus === "published";
      if (isPublished) publishedApartments += 1;
      const geo = data.geo;
      if (!geo || typeof geo !== "object") {
        missingGeoCount += 1;
        continue;
      }
      withGeoCount += 1;
      if (isManualGeo(geo)) {
        manualProtectedCount += 1;
        validPreciseGeoCount += 1;
        continue;
      }
      const diag = diagnoseInternalGeo(geo, district);

      if (typeof geo.lat === "number" && typeof geo.lng === "number") {
        const key = `${geo.lat.toFixed(5)},${geo.lng.toFixed(5)}`;
        let group = coordGroups.get(key);
        if (!group) {
          group = {
            coord: key,
            lat: Number(geo.lat.toFixed(5)),
            lng: Number(geo.lng.toFixed(5)),
            count: 0,
            districts: new Set(),
            flaggedBadCount: 0,
            docIds: [],
            rootAddresses: new Map(),
          };
          coordGroups.set(key, group);
        }
        group.count += 1;
        if (district) group.districts.add(district);
        if (!diag.valid) group.flaggedBadCount += 1;
        group.docIds.push(docSnap.id);
        if (typeof data.address === "string" && data.address.trim()) {
          group.rootAddresses.set(docSnap.id, data.address.trim());
        }
      }

      if (diag.valid) {
        validPreciseGeoCount += 1;
      } else {
        badGeoCount += 1;
        if (isPublished) publishedBadGeoCount += 1;
        const reason = diag.reason || "unknown";
        badByReason[reason] = (badByReason[reason] || 0) + 1;
        const dKey = district || "(trống)";
        badByDistrict[dKey] = (badByDistrict[dKey] || 0) + 1;
        if (samples.length < 15) {
          samples.push({
            id: docSnap.id,
            publicNumber: data.publicNumber ?? null,
            district,
            lat: geo.lat ?? null,
            lng: geo.lng ?? null,
            precision: geo.precision ?? null,
            reason,
          });
        }
      }
    }

    const sortedBadByDistrict = Object.fromEntries(
      Object.entries(badByDistrict).sort((a, b) => b[1] - a[1]),
    );
    const topRepeatedCoords = Array.from(coordGroups.values())
      .filter((g) => g.count >= 5)
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)
      .map((g) => ({
        coord: g.coord,
        count: g.count,
        districts: Array.from(g.districts),
        flaggedBadCount: g.flaggedBadCount,
      }));

    // Batch-read private/contact for coordinates with >= 10 apartments (0 Geoapify credits).
    const suspectCandidates = Array.from(coordGroups.values())
      .filter((g) => g.count >= 10)
      .sort((a, b) => b.count - a.count);
    const candidateIds = Array.from(
      new Set(suspectCandidates.flatMap((g) => g.docIds)),
    );
    const contactAddrById = new Map();
    const GET_ALL_CHUNK = 200;
    for (let i = 0; i < candidateIds.length; i += GET_ALL_CHUNK) {
      const chunk = candidateIds.slice(i, i + GET_ALL_CHUNK);
      const refs = chunk.map((id) => db.doc(`apartments/${id}/private/contact`));
      const snaps = await db.getAll(...refs);
      for (let j = 0; j < chunk.length; j += 1) {
        const s = snaps[j];
        const raw = s && s.exists ? s.data()?.address : "";
        if (typeof raw === "string" && raw.trim()) {
          contactAddrById.set(chunk[j], raw.trim());
        }
      }
    }

      const suspectStreetCentroids = [];
    for (const g of suspectCandidates) {
      const normalizedSet = new Map();
      for (const id of g.docIds) {
        const rawAddr = contactAddrById.get(id) || g.rootAddresses.get(id) || "";
        const norm = rawAddr.toLowerCase().replace(/\s+/g, " ").trim();
        if (!norm) continue;
        if (!normalizedSet.has(norm)) {
          normalizedSet.set(norm, rawAddr);
        }
      }
      if (normalizedSet.size >= 2) {
        suspectStreetCentroids.push({
          lat: g.lat,
          lng: g.lng,
          count: g.count,
          distinctAddressCount: normalizedSet.size,
          districts: Array.from(g.districts),
          sampleAddresses: Array.from(normalizedSet.values()).slice(0, 5),
        });
      }
    }

    const dynamicClusterEntries = [];
    for (const docSnap of apartmentsSnap.docs) {
      const data = docSnap.data() || {};
      const dist = typeof data.district === "string" ? data.district.trim() : "";
      if (!matchesDistrictFilter(dist)) continue;
      const geo = data.geo;
      if (!geo || typeof geo.lat !== "number" || typeof geo.lng !== "number") continue;
      if (isManualGeo(geo)) continue;
      dynamicClusterEntries.push({
        id: docSnap.id,
        lat: geo.lat,
        lng: geo.lng,
        address: contactAddrById.get(docSnap.id) || data.address || "",
      });
    }
    const dynamicClusters = detectSuspectCoordClusters(dynamicClusterEntries, {
      minCount: 5,
      minDistinctAddresses: 3,
      gridDigits: 4,
    });

    console.log(
      JSON.stringify(
        {
          mode: "audit-bad",
          districtFilter: districtFilter || null,
          projectId: credential.project_id,
          totalApartments: apartmentsSnap.size,
          publishedApartments,
          withGeoCount,
          missingGeoCount,
          validPreciseGeoCount,
          manualProtectedCount,
          badGeoCount,
          publishedBadGeoCount,
          badByReason,
          badByDistrict: sortedBadByDistrict,
          topRepeatedCoords,
          dynamicClusterCount: dynamicClusters.size,
          suspectStreetCentroids,
          samples,
        },
        null,
        2,
      ),
    );
    return;
  }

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
    const data = docSnap.data() || {};
    const dist = typeof data.district === "string" ? data.district.trim() : "";
    if (!matchesDistrictFilter(dist)) continue;
    const geo = data.geo;
    if (isManualGeo(geo) || hasValidApartmentGeo(geo)) {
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
  let rejectedBadGeoCount = 0;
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
      if (!isPreciseInternalGeo(result.geo, district)) {
        rejectedBadGeoCount += 1;
        notFoundCount += 1;
        continue;
      }
      if (isManualGeo(data.geo)) {
        continue;
      }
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
        rejectedBadGeoCount,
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
