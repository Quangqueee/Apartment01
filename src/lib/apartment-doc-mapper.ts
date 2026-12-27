import type { DocumentData } from "firebase/firestore";
import { normalizeApartmentCategory } from "./constants";
import type { Apartment } from "./types";

/**
 * Pure, client-safe Firestore DocumentData -> Apartment mapper.
 * Kept separate from `apartment-mapper.ts` so client components never pull
 * server-only Node built-ins (`node:crypto`) into browser bundles.
 */
export const toApartment = (docSnap: DocumentData): Apartment => {
  const {
    actualLandlordPhone: _privatePhone,
    ownerPhone: _ownerPhone,
    inventorySheetUrl: _inventorySheetUrl,
    ...data
  } = docSnap.data();

  const toPlainTimestamp = (ts: unknown) => {
    if (!ts || typeof ts !== "object") return { seconds: 0, nanoseconds: 0 };
    const obj = ts as {
      toMillis?: () => number;
      toDate?: () => Date;
      seconds?: number;
      _seconds?: number;
      nanoseconds?: number;
      _nanoseconds?: number;
    };
    if (typeof obj.toMillis === "function") {
      const ms = obj.toMillis();
      return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6 };
    }
    if (typeof obj.toDate === "function" && typeof obj.seconds === "number") {
      return { seconds: obj.seconds, nanoseconds: obj.nanoseconds ?? 0 };
    }
    const seconds = obj.seconds ?? obj._seconds;
    if (typeof seconds === "number") {
      return { seconds, nanoseconds: obj.nanoseconds ?? obj._nanoseconds ?? 0 };
    }
    return { seconds: 0, nanoseconds: 0 };
  };

  const createdAt = toPlainTimestamp(data.createdAt);
  const updatedAt = toPlainTimestamp(data.updatedAt);
  const normalizeTimestampIso = (ts: unknown) => {
    const obj = ts as { toDate?: () => Date; seconds?: number; _seconds?: number } | null | undefined;
    if (obj?.toDate) return obj.toDate().toISOString();
    const sec = obj?.seconds ?? obj?._seconds;
    if (typeof sec === "number") return new Date(sec * 1000).toISOString();
    return ts ?? null;
  };
  const aiContent = data.aiContent
    ? {
        ...data.aiContent,
        updatedAt: normalizeTimestampIso(data.aiContent.updatedAt),
        ...(data.aiContent.en
          ? {
              en: {
                ...data.aiContent.en,
                updatedAt: normalizeTimestampIso(data.aiContent.en.updatedAt),
              },
            }
          : {}),
      }
    : null;

  return {
    ...data,
    id: docSnap.id,
    category: normalizeApartmentCategory(data.category),
    createdAt,
    updatedAt,
    aiContent,
    imageUrls: Array.isArray(data.imageUrls) ? data.imageUrls : [],
  } as Apartment;
};
