import type { DocumentSnapshot } from "firebase-admin/firestore";
import { adminDb } from "@/firebase/admin-init";
import { toApartment } from "./apartment-mapper";
import {
  getPrivateParentApartmentId,
  mergeApartmentPrivateDocs,
  mergeShortTermPrivateDocs,
} from "./apartment-pii";
import { toShortTermApartment } from "./short-term-mapper";
import type { Apartment, ShortTermApartment } from "./types";

export interface PrivateDocMaps {
  contactMap: Map<string, Record<string, unknown>>;
  staffMap: Map<string, Record<string, unknown>>;
}

const GET_ALL_APARTMENT_CHUNK_SIZE = 100;

/**
 * Đọc 1 căn hộ dài hạn đầy đủ (`apartments/{id}` + `private/contact` + `private/staff`)
 * bằng một lần `adminDb.getAll(...)`.
 */
export async function getFullApartmentServer(
  id: string,
): Promise<Apartment | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;

  const aptRef = adminDb.doc(`apartments/${cleanId}`);
  const contactRef = adminDb.doc(`apartments/${cleanId}/private/contact`);
  const staffRef = adminDb.doc(`apartments/${cleanId}/private/staff`);

  const [aptSnap, contactSnap, staffSnap] = await adminDb.getAll(
    aptRef,
    contactRef,
    staffRef,
  );
  if (!aptSnap.exists) return null;

  const baseApt = toApartment(aptSnap as unknown as Record<string, unknown>);
  return mergeApartmentPrivateDocs(
    baseApt,
    contactSnap.exists ? (contactSnap.data() as Record<string, unknown>) : null,
    staffSnap.exists ? (staffSnap.data() as Record<string, unknown>) : null,
  );
}

/**
 * Đọc 1 căn hộ ngắn hạn đầy đủ (`short_term_apartments/{id}` + `private/contact` + `private/staff`)
 * bằng một lần `adminDb.getAll(...)`.
 */
export async function getFullShortTermApartmentServer(
  id: string,
): Promise<ShortTermApartment | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;

  const aptRef = adminDb.doc(`short_term_apartments/${cleanId}`);
  const contactRef = adminDb.doc(`short_term_apartments/${cleanId}/private/contact`);
  const staffRef = adminDb.doc(`short_term_apartments/${cleanId}/private/staff`);

  const [aptSnap, contactSnap, staffSnap] = await adminDb.getAll(
    aptRef,
    contactRef,
    staffRef,
  );
  if (!aptSnap.exists) return null;

  const baseApt = toShortTermApartment(
    aptSnap as unknown as Record<string, unknown>,
  );
  return mergeShortTermPrivateDocs(
    baseApt,
    contactSnap.exists ? (contactSnap.data() as Record<string, unknown>) : null,
    staffSnap.exists ? (staffSnap.data() as Record<string, unknown>) : null,
  );
}

/**
 * Batch-load `/private/contact` và `/private/staff` cho danh sách ID căn hộ theo lô 100 căn (200 refs/lần).
 */
export async function fetchApartmentPrivateMapsByIdsServer(
  ids: string[],
  collectionName: "apartments" | "short_term_apartments" = "apartments",
): Promise<PrivateDocMaps> {
  const uniqueIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter(Boolean)),
  );
  const contactMap = new Map<string, Record<string, unknown>>();
  const staffMap = new Map<string, Record<string, unknown>>();

  for (let i = 0; i < uniqueIds.length; i += GET_ALL_APARTMENT_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + GET_ALL_APARTMENT_CHUNK_SIZE);
    const refs = chunk.flatMap((id) => [
      adminDb.doc(`${collectionName}/${id}/private/contact`),
      adminDb.doc(`${collectionName}/${id}/private/staff`),
    ]);
    const snaps = await adminDb.getAll(...refs);
    for (let j = 0; j < chunk.length; j += 1) {
      const id = chunk[j];
      const contactSnap = snaps[j * 2];
      const staffSnap = snaps[j * 2 + 1];
      if (contactSnap?.exists) {
        contactMap.set(id, contactSnap.data() as Record<string, unknown>);
      }
      if (staffSnap?.exists) {
        staffMap.set(id, staffSnap.data() as Record<string, unknown>);
      }
    }
  }

  return { contactMap, staffMap };
}

/**
 * Hydrate một tập snapshot `apartments` với `/private/contact` + `/private/staff` qua `adminDb.getAll` theo lô.
 */
export async function hydrateApartmentsWithPrivateServer(
  docs: DocumentSnapshot[],
): Promise<Apartment[]> {
  const existingDocs = docs.filter((docSnap) => docSnap.exists);
  if (existingDocs.length === 0) return [];

  const { contactMap, staffMap } = await fetchApartmentPrivateMapsByIdsServer(
    existingDocs.map((docSnap) => docSnap.id),
    "apartments",
  );

  return existingDocs.map((docSnap) => {
    const baseApt = toApartment(docSnap as unknown as Record<string, unknown>);
    return mergeApartmentPrivateDocs(
      baseApt,
      contactMap.get(docSnap.id) ?? null,
      staffMap.get(docSnap.id) ?? null,
    );
  });
}

/**
 * Hydrate một tập snapshot `short_term_apartments` với `/private/contact` + `/private/staff` qua `adminDb.getAll` theo lô.
 */
export async function hydrateShortTermApartmentsWithPrivateServer(
  docs: DocumentSnapshot[],
): Promise<ShortTermApartment[]> {
  const existingDocs = docs.filter((docSnap) => docSnap.exists);
  if (existingDocs.length === 0) return [];

  const { contactMap, staffMap } = await fetchApartmentPrivateMapsByIdsServer(
    existingDocs.map((docSnap) => docSnap.id),
    "short_term_apartments",
  );

  return existingDocs.map((docSnap) => {
    const baseApt = toShortTermApartment(
      docSnap as unknown as Record<string, unknown>,
    );
    return mergeShortTermPrivateDocs(
      baseApt,
      contactMap.get(docSnap.id) ?? null,
      staffMap.get(docSnap.id) ?? null,
    );
  });
}

/**
 * Quét toàn bộ `collectionGroup("private")` trên server (dùng cho inventory/telesale),
 * chỉ giữ document thuộc đúng collection gốc (`apartments` hoặc `short_term_apartments`).
 */
export async function fetchApartmentPrivateMapsServer(
  expectedCollection: "apartments" | "short_term_apartments" = "apartments",
): Promise<PrivateDocMaps> {
  const snap = await adminDb.collectionGroup("private").get();
  const contactMap = new Map<string, Record<string, unknown>>();
  const staffMap = new Map<string, Record<string, unknown>>();

  for (const docSnap of snap.docs) {
    const parentId = getPrivateParentApartmentId(docSnap, expectedCollection);
    if (!parentId) continue;
    if (docSnap.id === "contact") {
      contactMap.set(parentId, docSnap.data() as Record<string, unknown>);
    } else if (docSnap.id === "staff") {
      staffMap.set(parentId, docSnap.data() as Record<string, unknown>);
    }
  }

  return { contactMap, staffMap };
}

/**
 * Hydrate toàn bộ danh sách snapshot `apartments` bằng `collectionGroup("private")`.
 * Tự động bỏ qua mọi document `/private/*` mồ côi không có document gốc tương ứng trong `docs`.
 */
export async function hydrateAllApartmentsWithPrivateServer(
  docs: DocumentSnapshot[],
): Promise<Apartment[]> {
  const existingDocs = docs.filter((docSnap) => docSnap.exists);
  if (existingDocs.length === 0) return [];

  const { contactMap, staffMap } =
    await fetchApartmentPrivateMapsServer("apartments");

  return existingDocs.map((docSnap) => {
    const baseApt = toApartment(docSnap as unknown as Record<string, unknown>);
    return mergeApartmentPrivateDocs(
      baseApt,
      contactMap.get(docSnap.id) ?? null,
      staffMap.get(docSnap.id) ?? null,
    );
  });
}
