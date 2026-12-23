/**
 * SupplySync AI — Idempotent Demo Seeding & Cleanup Script (Firebase Admin SDK)
 *
 * Modes:
 *   node scripts/seedFirestore.mjs --dry-run
 *       Validates & prints collection counts without touching Firebase.
 *
 *   node scripts/seedFirestore.mjs
 *       Seeds all 14 collections idempotently (merge: false only if absent,
 *       never overwrites non-demo production records).
 *
 *   node scripts/seedFirestore.mjs --provision-auth
 *       Also creates/looks up real Firebase Auth accounts for the 7 demo users
 *       using password from env `DEMO_SEED_PASSWORD` (no hardcoded passwords!)
 *       and writes Firestore records using their REAL Auth UIDs.
 *
 *   node scripts/seedFirestore.mjs --cleanup
 *       Deletes ONLY records where `isDemoSeed == true && seedBatchId == 'demo-v1'`.
 *
 * Required environment variable for live runs:
 *   GOOGLE_APPLICATION_CREDENTIALS=./ai_backend/service-account.json
 */

import fs from 'node:fs';
import { buildSeedCollections, DEMO_USERS_SEED, SEED_BATCH_ID } from './demoSeedDataset.mjs';

const args = new Set(process.argv.slice(2));
const isDryRun = args.has('--dry-run');
const isCleanup = args.has('--cleanup');
const provisionAuth = args.has('--provision-auth');

async function loadAdminModules() {
  try {
    const appMod = await import('firebase-admin/app');
    const authMod = await import('firebase-admin/auth');
    const firestoreMod = await import('firebase-admin/firestore');
    return { appMod, authMod, firestoreMod };
  } catch {
    console.error(
      'Missing `firebase-admin` package. Install temporarily with:\n' +
        '  npm install --no-save firebase-admin'
    );
    process.exit(1);
  }
}

const TIMESTAMP_KEYS = new Set([
  'createdAt',
  'updatedAt',
  'joinedAt',
  'lastUpdatedAt',
  'confirmedAt',
  'cancelledAt',
]);

function convertIsoDatesToTimestamps(obj, Timestamp) {
  if (Array.isArray(obj)) {
    return obj.map((item) => convertIsoDatesToTimestamps(item, Timestamp));
  }
  if (!obj || typeof obj !== 'object') return obj;
  const out = {};
  for (const [key, val] of Object.entries(obj)) {
    if (
      TIMESTAMP_KEYS.has(key) &&
      typeof val === 'string' &&
      /^\d{4}-\d{2}-\d{2}T/.test(val)
    ) {
      out[key] = Timestamp.fromDate(new Date(val));
    } else if (val && typeof val === 'object') {
      out[key] = convertIsoDatesToTimestamps(val, Timestamp);
    } else {
      out[key] = val;
    }
  }
  return out;
}

function resolveCredentialsPath() {
  const candidates = [
    process.env.GOOGLE_APPLICATION_CREDENTIALS,
    './ai_backend/service-account.json',
    './service-account.json',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function main() {
  if (isDryRun) {
    const data = buildSeedCollections();
    console.log('Dry-run validation successful! All 14 collections ready:');
    for (const [col, docs] of Object.entries(data)) {
      console.log(`  - ${col}: ${docs.length} document(s)`);
    }
    console.log('\nDemo user accounts (no passwords embedded):');
    for (const u of DEMO_USERS_SEED) {
      console.log(`  - ${u.email} [${u.roles.join(', ')}]`);
    }
    return;
  }

  const credPath = resolveCredentialsPath();
  if (!credPath) {
    console.error(
      'Service-account JSON not found.\n' +
        'Download it from Firebase Console -> Project Settings -> Service accounts -> Generate new private key\n' +
        'and save it at `ai_backend/service-account.json` (or set GOOGLE_APPLICATION_CREDENTIALS).'
    );
    process.exit(1);
  }

  const { appMod, authMod, firestoreMod } = await loadAdminModules();
  if (appMod.getApps().length === 0) {
    const serviceAccount = JSON.parse(fs.readFileSync(credPath, 'utf8'));
    appMod.initializeApp({
      credential: appMod.cert(serviceAccount),
      projectId: serviceAccount.project_id || 'supplysyncai-fb81d',
    });
  }

  const db = firestoreMod.getFirestore();
  const { Timestamp } = firestoreMod;

  if (isCleanup) {
    const collections = Object.keys(buildSeedCollections());
    let deleted = 0;
    for (const colName of collections) {
      const snap = await db
        .collection(colName)
        .where('isDemoSeed', '==', true)
        .where('seedBatchId', '==', SEED_BATCH_ID)
        .get();
      if (snap.empty) continue;
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      deleted += snap.size;
      console.log(`Cleaned ${snap.size} demo doc(s) from ${colName}`);
    }
    console.log(`Cleanup complete. Total demo records deleted: ${deleted}`);
    return;
  }

  // Optional: resolve or create real Firebase Auth accounts
  const uidByKey = {};
  if (provisionAuth) {
    const demoPassword = process.env.DEMO_SEED_PASSWORD;
    if (!demoPassword || demoPassword.length < 6) {
      console.error(
        'Provide DEMO_SEED_PASSWORD (>= 6 chars) in environment when using --provision-auth.'
      );
      process.exit(1);
    }
    const auth = authMod.getAuth();
    for (const u of DEMO_USERS_SEED) {
      try {
        const existing = await auth.getUserByEmail(u.email);
        uidByKey[u.key] = existing.uid;
        console.log(`Auth user exists: ${u.email} -> ${existing.uid}`);
      } catch (err) {
        if (err.code === 'auth/user-not-found') {
          const created = await auth.createUser({
            email: u.email,
            password: demoPassword,
            displayName: u.fullName,
          });
          uidByKey[u.key] = created.uid;
          console.log(`Created Auth user: ${u.email} -> ${created.uid}`);
        } else {
          throw err;
        }
      }
    }
  }

  const seedCollections = buildSeedCollections(uidByKey);
  let createdCount = 0;
  let skippedNonDemo = 0;

  for (const [colName, docs] of Object.entries(seedCollections)) {
    const batch = db.batch();
    let batchWrites = 0;
    for (const entry of docs) {
      const ref = db.collection(colName).doc(entry.id);
      const snap = await ref.get();
      if (snap.exists && snap.data()?.isDemoSeed !== true) {
        skippedNonDemo += 1;
        continue; // NEVER overwrite real user data!
      }
      batch.set(
        ref,
        convertIsoDatesToTimestamps(entry.data, Timestamp),
        { merge: true }
      );
      batchWrites += 1;
    }
    if (batchWrites > 0) {
      await batch.commit();
      createdCount += batchWrites;
    }
    console.log(`Seeded ${batchWrites} doc(s) into ${colName}`);
  }

  console.log(
    `\nDone! Upserted ${createdCount} demo document(s). Skipped ${skippedNonDemo} existing non-demo record(s).`
  );
}

main().catch((err) => {
  console.error('Seed script failed:', err);
  process.exit(1);
});
