import type { DocumentData } from "firebase/firestore";
import { normalizeApartmentCategory } from "./constants";
import type { Apartment } from "./types";

/** Shared by public server listings and authenticated client lists. */
export const toApartment = (docSnap: DocumentData): Apartment => {
  const { actualLandlordPhone: _privatePhone, ownerPhone: _ownerPhone, ...data } = docSnap.data();

  const toPlainTimestamp = (ts: any) => {
    if (!ts) return { seconds: 0, nanoseconds: 0 };
    if (typeof ts.toMillis === "function") {
      const ms = ts.toMillis();
      return { seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6 };
    }
    if (typeof ts.toDate === "function") {
      return { seconds: ts.seconds, nanoseconds: ts.nanoseconds };
    }
    const seconds = ts.seconds ?? ts._seconds;
    if (typeof seconds === "number") {
      return { seconds, nanoseconds: ts.nanoseconds ?? ts._nanoseconds ?? 0 };
    }
    return { seconds: 0, nanoseconds: 0 };
  };

  const createdAt = toPlainTimestamp(data.createdAt);
  const updatedAt = toPlainTimestamp(data.updatedAt);
  const aiContent = data.aiContent
    ? {
      ...data.aiContent,
      updatedAt: data.aiContent.updatedAt?.toDate
        ? data.aiContent.updatedAt.toDate().toISOString()
        : data.aiContent.updatedAt?.seconds
          ? new Date(data.aiContent.updatedAt.seconds * 1000).toISOString()
          : data.aiContent.updatedAt ?? null,
    }
    : null;

  return { ...data, id: docSnap.id, category: normalizeApartmentCategory(data.category),
    createdAt, updatedAt, aiContent,
    imageUrls: Array.isArray(data.imageUrls) ? data.imageUrls : [] } as Apartment;
};
