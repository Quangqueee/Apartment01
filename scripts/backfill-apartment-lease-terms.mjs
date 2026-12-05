// Dry-run by default. Fill only missing, explicitly labelled lease terms.
// Apply requires --apply --project=<project_id>. AI-written text requires --include-ai.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { canEnrichServiceFees, extractLeaseTerms, fillMissingLeaseTerms, LEASE_TERM_FIELDS } from "../src/lib/lease-terms-extractor.ts";

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const includeAi = args.has("--include-ai");
const project = [...args].find((arg) => arg.startsWith("--project="))?.slice("--project=".length);
const credentialPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || path.resolve("serviceAccountKey.json");
const credential = JSON.parse(fs.readFileSync(credentialPath, "utf8"));
if (apply && project !== credential.project_id) throw new Error("Apply requires --project=<credential project_id>");
initializeApp({ credential: cert(credential), projectId: credential.project_id });
const db = getFirestore();

function plainFields(data) {
  return Object.fromEntries(LEASE_TERM_FIELDS.map((field) => [field, typeof data[field] === "string" ? data[field] : ""]));
}

function contentFingerprint(data) {
  return createHash("sha256").update(JSON.stringify([
    data.details || "",
    data.aiContent?.description || "",
    data.listingSummary || "",
  ])).digest("hex");
}

async function main() {
  const snapshot = await db.collection("apartments").get();
  const candidates = [];
  const counts = { byField: {}, bySource: {}, conflicts: {}, disagreements: {}, missingBefore: {}, enrichedServiceFees: 0 };
  for (const field of LEASE_TERM_FIELDS) {
    counts.byField[field] = 0;
    counts.missingBefore[field] = 0;
  }

  for (const doc of snapshot.docs) {
    const data = doc.data();
    const original = plainFields(data);
    for (const field of LEASE_TERM_FIELDS) if (!original[field].trim()) counts.missingBefore[field]++;
    const extraction = extractLeaseTerms({
      details: data.details,
      aiDescription: data.aiContent?.description,
      legacyDescription: data.listingSummary,
    });
    const proposal = fillMissingLeaseTerms(original, extraction);
    const enrichServiceFees = extraction.sources.serviceFees === "details"
      && canEnrichServiceFees(original.serviceFees, extraction.values.serviceFees || "");
    if (enrichServiceFees) {
      proposal.values.serviceFees = extraction.values.serviceFees;
      proposal.filled.push("serviceFees");
      counts.enrichedServiceFees++;
    }
    for (const field of extraction.conflicts) counts.conflicts[field] = (counts.conflicts[field] || 0) + 1;
    for (const field of extraction.disagreements) counts.disagreements[field] = (counts.disagreements[field] || 0) + 1;
    if (!proposal.filled.length) continue;

    for (const field of proposal.filled) {
      counts.byField[field]++;
      const source = extraction.sources[field];
      counts.bySource[source] = (counts.bySource[source] || 0) + 1;
    }
    candidates.push({
      id: doc.id,
      publicNumber: data.publicNumber || null,
      fingerprint: contentFingerprint(data),
      original,
      suggested: Object.fromEntries(proposal.filled.map((field) => [field, proposal.values[field]])),
      sources: Object.fromEntries(proposal.filled.map((field) => [field, extraction.sources[field]])),
      enrichServiceFees,
      conflicts: extraction.conflicts,
      disagreements: extraction.disagreements,
    });
  }

  const reportDir = path.resolve("migration-backups");
  fs.mkdirSync(reportDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const reportPath = path.join(reportDir, `lease-terms-${timestamp}-migration-report.json`);
  fs.writeFileSync(reportPath, JSON.stringify({ projectId: credential.project_id, scanned: snapshot.size, counts, candidates }, null, 2));
  const eligible = candidates.reduce((sum, row) => sum + Object.keys(row.suggested).filter((field) => row.sources[field] === "details" || includeAi).length, 0);
  console.log(JSON.stringify({ projectId: credential.project_id, mode: apply ? "apply" : "dry-run", includeAi,
    apartments: snapshot.size, candidateApartments: candidates.length, candidateFields: Object.values(counts.byField).reduce((a, b) => a + b, 0),
    eligibleFields: eligible, counts, report: reportPath }, null, 2));
  if (!apply || !eligible) return;

  let updatedApartments = 0;
  let updatedFields = 0;
  let skippedChanged = 0;
  for (let offset = 0; offset < candidates.length; offset += 10) {
    const batch = candidates.slice(offset, offset + 10);
    await Promise.all(batch.map(async (row) => {
      const allowedFields = Object.keys(row.suggested).filter((field) => row.sources[field] === "details" || includeAi);
      if (!allowedFields.length) return;
      const ref = db.doc(`apartments/${row.id}`);
      const result = await db.runTransaction(async (tx) => {
        const current = await tx.get(ref);
        if (!current.exists || contentFingerprint(current.data()) !== row.fingerprint) return -1;
        const update = {};
        for (const field of allowedFields) {
          const existing = String(current.data()[field] || "");
          if (!existing.trim() || (field === "serviceFees" && row.enrichServiceFees && existing === row.original.serviceFees)) {
            update[field] = row.suggested[field];
          }
        }
        if (Object.keys(update).length) tx.update(ref, update);
        return Object.keys(update).length;
      });
      if (result < 0) skippedChanged++;
      else if (result) { updatedApartments++; updatedFields += result; }
    }));
  }
  console.log(JSON.stringify({ updatedApartments, updatedFields, skippedChanged, report: reportPath }, null, 2));
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
