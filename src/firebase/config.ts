// For Firebase JS SDK v7.20.0 and later, measurementId is optional
// src/firebase/config.ts
// Ưu tiên đọc từ biến môi trường NEXT_PUBLIC_FIREBASE_* để tách hoàn toàn Firebase project
// cho từng website/server độc lập; chỉ fallback về cấu hình gốc khi chưa đặt biến môi trường.

const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyAp99Jd23i86FM2adUEKAa4c5PVWP8X5QM",
  authDomain: "quang-apartment.firebaseapp.com",
  projectId: "quang-apartment",
  storageBucket: "quang-apartment.firebasestorage.app",
  messagingSenderId: "305244701927",
  appId: "1:305244701927:web:3f49a89d1726f7d4680e42",
  measurementId: "G-4LKV4KFZW9",
} as const;

const envProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || "";
const hasCustomFirebaseProject = Boolean(envProjectId);

const projectId = hasCustomFirebaseProject
  ? envProjectId
  : DEFAULT_FIREBASE_CONFIG.projectId;

const envMeasurementId =
  process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID?.trim() ||
  process.env.NEXT_PUBLIC_GA_ID?.trim();

export const firebaseConfig = {
  apiKey:
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ||
    (hasCustomFirebaseProject ? "" : DEFAULT_FIREBASE_CONFIG.apiKey),
  authDomain:
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ||
    (hasCustomFirebaseProject
      ? `${projectId}.firebaseapp.com`
      : DEFAULT_FIREBASE_CONFIG.authDomain),
  projectId,
  storageBucket:
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET?.trim() ||
    (hasCustomFirebaseProject
      ? `${projectId}.firebasestorage.app`
      : DEFAULT_FIREBASE_CONFIG.storageBucket),
  messagingSenderId:
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim() ||
    (hasCustomFirebaseProject ? "" : DEFAULT_FIREBASE_CONFIG.messagingSenderId),
  appId:
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim() ||
    (hasCustomFirebaseProject ? "" : DEFAULT_FIREBASE_CONFIG.appId),
  ...(envMeasurementId
    ? { measurementId: envMeasurementId }
    : hasCustomFirebaseProject
      ? {}
      : { measurementId: DEFAULT_FIREBASE_CONFIG.measurementId }),
};
