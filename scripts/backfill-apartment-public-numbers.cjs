// Dry run by default. Assign stable public numbers to every existing apartment.
const fs = require('node:fs');
const path = require('node:path');
const { cert, initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const apply = process.argv.includes('--apply');
const project = process.argv.find(arg => arg.startsWith('--project='))?.slice('--project='.length);
const credentialPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || path.resolve('serviceAccountKey.json');
const credential = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
initializeApp({ credential: cert(credential), projectId: credential.project_id });
const db = getFirestore();
const counterRef = db.doc('listingCounters/apartments');

function createdMillis(row) {
  const value = row.data().createdAt;
  return typeof value?.toMillis === 'function' ? value.toMillis()
    : typeof value?.seconds === 'number' ? value.seconds * 1000 : 0;
}

async function main() {
  const [snapshot, counterSnapshot] = await Promise.all([
    db.collection('apartments').get(), counterRef.get(),
  ]);
  const existing = new Map();
  const missing = [];
  let invalid = 0;
  for (const row of snapshot.docs) {
    const value = row.data().publicNumber;
    if (value === undefined) missing.push(row);
    else if (!Number.isSafeInteger(value) || value < 1) invalid++;
    else if (existing.has(value)) throw new Error(`Duplicate publicNumber ${value}`);
    else existing.set(value, row.id);
  }
  if (invalid) throw new Error(`${invalid} apartments have invalid publicNumber values`);
  const last = counterSnapshot.exists ? counterSnapshot.data().last : 0;
  if (!Number.isSafeInteger(last) || last < 0) throw new Error('Invalid counter');
  const base = Math.max(last, ...existing.keys(), 0);
  missing.sort((a, b) => createdMillis(a) - createdMillis(b) || a.id.localeCompare(b.id));
  const assignments = missing.map((row, index) => ({ id: row.id, publicNumber: base + index + 1 }));
  console.log(JSON.stringify({ projectId: credential.project_id, mode: apply ? 'apply' : 'dry-run',
    apartments: snapshot.size, numbered: existing.size, missing: missing.length,
    counterLast: last, nextRange: assignments.length ? [assignments[0].publicNumber, assignments.at(-1).publicNumber] : [] }, null, 2));
  if (!apply) return;
  if (!project || project !== credential.project_id) throw new Error('Apply requires --project=<credential project_id>');

  const backupDir = path.resolve('migration-backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `apartment-public-numbers-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(backupPath, JSON.stringify({ projectId: project, counterBefore: last,
    existing: [...existing].map(([publicNumber, id]) => ({ id, publicNumber })), assignments }, null, 2));
  console.log(`Backup: ${backupPath}`);

  const reservedLast = base + assignments.length;
  await db.runTransaction(async tx => {
    const latest = await tx.get(counterRef);
    if (latest.exists !== counterSnapshot.exists || (latest.exists && latest.data().last !== last)) {
      throw new Error('Counter changed during audit; rerun the migration');
    }
    tx.set(counterRef, { last: reservedLast, updatedAt: FieldValue.serverTimestamp() });
  });

  let completed = 0;
  for (let offset = 0; offset < assignments.length; offset += 20) {
    const chunk = assignments.slice(offset, offset + 20);
    await Promise.all(chunk.map(async ({ id, publicNumber }) => {
      const ref = db.doc(`apartments/${id}`);
      await db.runTransaction(async tx => {
        const current = await tx.get(ref);
        if (!current.exists) throw new Error(`Apartment disappeared during migration: ${id}`);
        if (current.data().publicNumber === publicNumber) return;
        if (current.data().publicNumber !== undefined) throw new Error(`Apartment was numbered concurrently: ${id}`);
        tx.update(ref, { publicNumber });
      });
      completed++;
    }));
    console.log(`Assigned ${completed}/${assignments.length}`);
  }
  const verify = await db.collection('apartments').get();
  const numbers = verify.docs.map(row => row.data().publicNumber);
  if (numbers.some(value => !Number.isSafeInteger(value) || value < 1) || new Set(numbers).size !== numbers.length) {
    throw new Error('Post-migration verification failed; inspect backup and rerun');
  }
  console.log(`Verified ${verify.size} unique public numbers; counter=${reservedLast}`);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
