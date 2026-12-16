"use client";

import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { addDays, format, parseISO } from "date-fns";
import { db } from "@/firebase";
import { getUnavailableStayDatesAction } from "@/app/stay-actions";
import { mergeShortTermPrivateDocs } from "./apartment-pii";
import { getCurrentClientUserRole } from "./data-client";
import {
  toPublicShortTermApartment,
  toShortTermApartment,
} from "./short-term-mapper";
import type { ShortTermApartment } from "./types";

async function hydrateSingleShortTermWithPrivate(
  apt: ShortTermApartment,
  access: { uid: string | null; role: string | null },
): Promise<ShortTermApartment> {
  if (!access.uid) return toPublicShortTermApartment(apt);
  const isAdmin = access.role === "admin" || access.role === "director";
  const isCtvOrAgent =
    access.role === "collaborator" || access.role === "agent";
  const isOwnerLandlord = Boolean(
    apt.landlordId && apt.landlordId === access.uid,
  );
  const canReadContact = isAdmin || isOwnerLandlord;
  const canReadStaff =
    isAdmin || (isCtvOrAgent && apt.submissionStatus === "published");

  if (!canReadContact && !canReadStaff) {
    return toPublicShortTermApartment(apt);
  }

  const [contactSnap, staffSnap] = await Promise.all([
    canReadContact
      ? getDoc(
          doc(db, "short_term_apartments", apt.id, "private", "contact"),
        ).catch(() => null)
      : Promise.resolve(null),
    canReadStaff
      ? getDoc(
          doc(db, "short_term_apartments", apt.id, "private", "staff"),
        ).catch(() => null)
      : Promise.resolve(null),
  ]);

  return mergeShortTermPrivateDocs(
    apt,
    contactSnap?.exists()
      ? (contactSnap.data() as Record<string, unknown>)
      : null,
    staffSnap?.exists()
      ? (staffSnap.data() as Record<string, unknown>)
      : null,
  );
}

export async function hydrateShortTermApartmentsWithPrivateClient(
  apartments: ShortTermApartment[],
  options?: { role?: string | null },
): Promise<ShortTermApartment[]> {
  if (apartments.length === 0) return [];
  const access = await getCurrentClientUserRole(options?.role);
  const hydrated: ShortTermApartment[] = [];
  const CHUNK_SIZE = 20;
  for (let i = 0; i < apartments.length; i += CHUNK_SIZE) {
    const chunk = apartments.slice(i, i + CHUNK_SIZE);
    const results = await Promise.all(
      chunk.map((apt) => hydrateSingleShortTermWithPrivate(apt, access)),
    );
    hydrated.push(...results);
  }
  return hydrated;
}

/** Admin: danh sách tin ngắn hạn đang chờ duyệt. */
export async function fetchPendingShortTermSubmissionsClient(): Promise<{
  apartments: ShortTermApartment[];
  error?: string;
}> {
  try {
    const q = query(
      collection(db, "short_term_apartments"),
      where("submissionStatus", "==", "pending"),
    );
    const snap = await getDocs(q);
    const baseApartments = snap.docs
      .map(toShortTermApartment)
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    const apartments =
      await hydrateShortTermApartmentsWithPrivateClient(baseApartments);
    return { apartments };
  } catch (error) {
    console.error(
      "fetchPendingShortTermSubmissionsClient:",
      error instanceof Error ? error.message : error,
    );
    return { apartments: [], error: "Không thể tải danh sách tin chờ duyệt." };
  }
}

export async function getShortTermApartmentByIdClient(
  id: string,
  options?: { role?: string | null },
): Promise<ShortTermApartment | null> {
  if (!id) return null;
  try {
    const snap = await getDoc(doc(db, "short_term_apartments", id));
    if (!snap.exists()) return null;
    const baseApt = toShortTermApartment(snap);
    const access = await getCurrentClientUserRole(options?.role);
    return await hydrateSingleShortTermWithPrivate(baseApt, access);
  } catch (error) {
    console.error(
      "getShortTermApartmentByIdClient:",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Trả về tập ngày (YYYY-MM-DD) KHÔNG thể nhận phòng của một căn:
 * các đêm thuộc booking confirmed/awaiting_payment + blockedDates chặn tay.
 * Ngày checkOut của booking không bị chặn (khách trả phòng buổi sáng).
 */
export async function getUnavailableDatesClient(
  apartmentId: string,
  blockedDates: string[] = [],
): Promise<Set<string>> {
  try {
    const dates = await getUnavailableStayDatesAction(apartmentId, blockedDates);
    return new Set(dates);
  } catch (error) {
    console.error(
      "getUnavailableDatesClient:",
      error instanceof Error ? error.message : error,
    );
    return new Set(blockedDates);
  }
}

/** Kiểm tra khoảng [checkIn, checkOut) có đụng ngày không trống nào không. */
export function rangeHasConflict(
  checkIn: string,
  checkOut: string,
  unavailable: Set<string>,
): boolean {
  try {
    let day = parseISO(checkIn);
    const end = parseISO(checkOut);
    while (day < end) {
      if (unavailable.has(format(day, "yyyy-MM-dd"))) return true;
      day = addDays(day, 1);
    }
    return false;
  } catch {
    return true;
  }
}
