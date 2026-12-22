import fs from "fs";
import path from "path";
import { cert, getApps, initializeApp, type App, type ServiceAccount } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { firebaseConfig } from "./config";

const LOCAL_SERVICE_ACCOUNT_FILES = [
  "serviceAccountKey.json",
  "firebase-service-account.json",
];

function parseServiceAccount(raw: string, source: string): ServiceAccount {
  try {
    return JSON.parse(raw) as ServiceAccount;
  } catch {
    throw new Error(
      `File/credentials Admin SDK không phải JSON hợp lệ (${source}).`,
    );
  }
}

function readServiceAccount(): ServiceAccount | null {
  const jsonEnv = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (jsonEnv) {
    return parseServiceAccount(jsonEnv, "FIREBASE_SERVICE_ACCOUNT_JSON");
  }

  const envPath =
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const candidates = [
    envPath,
    ...LOCAL_SERVICE_ACCOUNT_FILES.map((file) =>
      path.join(process.cwd(), file),
    ),
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (!fs.existsSync(resolved)) continue;
    return parseServiceAccount(
      fs.readFileSync(resolved, "utf8"),
      resolved,
    );
  }

  return null;
}

function resolveAdminProjectId(serviceAccount: ServiceAccount | null): string {
  const fromServiceAccount =
    (serviceAccount as { projectId?: string; project_id?: string } | null)
      ?.projectId ||
    (serviceAccount as { projectId?: string; project_id?: string } | null)
      ?.project_id ||
    "";

  return (
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    fromServiceAccount.trim() ||
    process.env.GOOGLE_CLOUD_PROJECT?.trim() ||
    firebaseConfig.projectId
  );
}

function resolveAdminStorageBucket(projectId: string): string {
  const explicitBucket =
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim();
  if (explicitBucket) return explicitBucket;

  if (projectId && projectId !== firebaseConfig.projectId) {
    return `${projectId}.firebasestorage.app`;
  }
  return firebaseConfig.storageBucket;
}

const resolvedServiceAccount = readServiceAccount();
export const adminProjectId = resolveAdminProjectId(resolvedServiceAccount);
export const adminStorageBucketName = resolveAdminStorageBucket(adminProjectId);

/**
 * Firebase Admin SDK — CHỈ dùng trong server actions / API routes.
 * - Local: serviceAccountKey.json hoặc FIREBASE_SERVICE_ACCOUNT_PATH
 * - Vercel / VPS: FIREBASE_SERVICE_ACCOUNT_JSON
 * - Firebase App Hosting / Cloud Run: Application Default Credentials (ADC)
 */
function createAdminApp(): App {
  const existing = getApps();
  if (existing.length) return existing[0];

  if (resolvedServiceAccount) {
    return initializeApp({
      credential: cert(resolvedServiceAccount),
      projectId: adminProjectId,
      storageBucket: adminStorageBucketName,
    });
  }

  // ADC (Firebase App Hosting / Cloud Run)
  return initializeApp({
    projectId: adminProjectId,
    storageBucket: adminStorageBucketName,
  });
}

const adminApp = createAdminApp();

function createAdminDb(app: App): Firestore {
  const db = getFirestore(app);
  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      !message.includes("already been initialized") &&
      !message.includes("already been called") &&
      !message.includes("Settings have already been set")
    ) {
      throw error;
    }
  }
  return db;
}

export const adminAuth = getAuth(adminApp);
export const adminDb = createAdminDb(adminApp);
export const adminStorage = getStorage(adminApp);
