"use client";

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import { deleteObject, ref as storageRef } from "firebase/storage";
import { auth, db, storage } from "@/firebase";
import {
  extractApartmentGeo,
  mergeShortTermPrivateDocs,
  splitShortTermWritePayload,
} from "@/lib/apartment-pii";
import { toShortTermApartment } from "@/lib/short-term-mapper";
import { createNotification, notifyAdmins } from "@/lib/notifications";
import { revalidateApartmentCacheAction } from "@/app/actions";
import { ADMIN_PATH } from "@/lib/constants";
import type { AiContent, ApartmentStatus, RoomType } from "@/lib/types";

export const SHORT_TERM_COLLECTION = "short_term_apartments";

export type AdminShortTermWriteInput = {
  title: string;
  sourceCode: string;
  roomType: RoomType;
  district: string;
  area: number;
  nightlyPrice: number; // VND / đêm
  hourlyPrice?: number;
  weeklyPrice?: number;
  minHours?: number;
  buildingName?: string;
  unitCode?: string;
  operationModel?: "self" | "partner";
  distributionChannels?: string[];
  commission?: string;
  minNights: number;
  maxGuests: number;
  checkInTime: string;
  checkOutTime: string;
  amenities: string[];
  blockedDates: string[];
  details: string;
  address: string;
  landlordPhoneNumber: string;
  status?: ApartmentStatus;
  imageUrls: string[];
  aiContent?: AiContent | null;
};

export type LandlordShortTermWriteInput = {
  title: string;
  roomType: RoomType;
  district: string;
  area: number;
  nightlyPrice: number;
  hourlyPrice?: number;
  weeklyPrice?: number;
  minHours?: number;
  buildingName?: string;
  unitCode?: string;
  operationModel?: "self" | "partner";
  distributionChannels?: string[];
  minNights: number;
  maxGuests: number;
  checkInTime: string;
  checkOutTime: string;
  amenities: string[];
  blockedDates: string[];
  details: string;
  contactPhone: string;
  status?: ApartmentStatus;
  imageUrls: string[];
  aiContent?: AiContent | null;
};

async function tryDeleteImages(imageUrls: string[] | undefined) {
  if (!imageUrls?.length) return;
  await Promise.all(
    imageUrls.map(async (url) => {
      try {
        await deleteObject(storageRef(storage, url));
      } catch (error) {
        console.error("Không xóa được ảnh Storage:", error);
      }
    }),
  );
}

async function revalidateShortTermCacheWithAuth(apartmentId?: string) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    console.warn("revalidateApartmentCacheAction skipped: missing auth token");
    return;
  }
  await revalidateApartmentCacheAction(token, apartmentId, {
    scope: "short_term",
  }).catch((err) => {
    console.warn("revalidateApartmentCacheAction:", err);
  });
}

/** Admin tạo/sửa căn ngắn hạn — publish ngay. */
export async function saveAdminShortTermClient(
  input: AdminShortTermWriteInput,
  apartmentId?: string,
): Promise<{ id: string }> {
  try {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error("Vui lòng đăng nhập.");
    const nowTs = serverTimestamp();
    const { publicDoc, contactDoc, staffDoc } = splitShortTermWritePayload(
      {
        title: input.title,
        sourceCode: input.sourceCode,
        roomType: input.roomType,
        district: input.district,
        area: input.area,
        nightlyPrice: input.nightlyPrice,
        hourlyPrice: input.hourlyPrice || 0,
        weeklyPrice: input.weeklyPrice || 0,
        minHours: input.minHours || 2,
        buildingName: input.buildingName || "",
        unitCode: input.unitCode || "",
        operationModel: input.operationModel || "self",
        distributionChannels: input.distributionChannels || ["website", "ctv"],
        minNights: input.minNights,
        maxGuests: input.maxGuests,
        checkInTime: input.checkInTime,
        checkOutTime: input.checkOutTime,
        amenities: input.amenities,
        blockedDates: input.blockedDates,
        details: input.details,
        address: input.address,
        landlordPhoneNumber: input.landlordPhoneNumber,
        status: input.status || "available",
        imageUrls: input.imageUrls,
        aiContent: input.aiContent ?? null,
      },
      { updatedAt: nowTs },
    );

    if (apartmentId) {
      const aptRef = doc(db, SHORT_TERM_COLLECTION, apartmentId);
      const contactRef = doc(
        db,
        SHORT_TERM_COLLECTION,
        apartmentId,
        "private",
        "contact",
      );
      const [existingSnap, existingContactSnap] = await Promise.all([
        getDoc(aptRef),
        getDoc(contactRef).catch((err) => {
          console.warn("saveAdminShortTermClient contact read:", err);
          return null;
        }),
      ]);
      const existingGeo = extractApartmentGeo(
        existingSnap.exists() ? existingSnap.data()?.geo : undefined,
      );
      const existingContactGeo = extractApartmentGeo(
        existingContactSnap?.exists() ? existingContactSnap.data()?.geo : undefined,
      );
      const contactWritePayload: Record<string, unknown> = {
        ...contactDoc,
        ...(existingContactGeo === undefined && existingGeo !== undefined
          ? { geo: existingGeo }
          : {}),
      };

      const batch = writeBatch(db);
      batch.update(aptRef, {
        ...publicDoc,
        address: deleteField(),
        unitCode: deleteField(),
        landlordPhoneNumber: deleteField(),
        contactPhone: deleteField(),
        sourceCode: deleteField(),
        commission: deleteField(),
        adminNotes: deleteField(),
        inventorySheetUrl: deleteField(),
        geo: deleteField(),
      });
      batch.set(contactRef, contactWritePayload, { merge: true });
      batch.set(
        doc(db, SHORT_TERM_COLLECTION, apartmentId, "private", "staff"),
        staffDoc,
        { merge: true },
      );
      batch.set(
        doc(db, "short_term_commissions", apartmentId),
        { commission: input.commission || "", updatedAt: nowTs },
        { merge: true },
      );
      await batch.commit();
      await revalidateShortTermCacheWithAuth(apartmentId);
      return { id: apartmentId };
    }

    const created = doc(collection(db, SHORT_TERM_COLLECTION));
    const batch = writeBatch(db);
    batch.set(created, {
      ...publicDoc,
      submissionStatus: "published",
      ownerAdminId: uid,
      createdAt: nowTs,
    });
    batch.set(
      doc(db, SHORT_TERM_COLLECTION, created.id, "private", "contact"),
      contactDoc,
    );
    batch.set(
      doc(db, SHORT_TERM_COLLECTION, created.id, "private", "staff"),
      staffDoc,
    );
    batch.set(doc(db, "short_term_commissions", created.id), {
      commission: input.commission || "",
      updatedAt: nowTs,
    });
    await batch.commit();
    await revalidateShortTermCacheWithAuth(created.id);
    return { id: created.id };
  } catch (error) {
    console.error("saveAdminShortTermClient:", error);
    throw error;
  }
}

/** Chủ nhà gửi/sửa căn ngắn hạn — luôn ở trạng thái pending chờ admin duyệt. */
export async function saveLandlordShortTermClient(
  uid: string,
  input: LandlordShortTermWriteInput,
  apartmentId?: string,
): Promise<{ id: string }> {
  try {
    const nowTs = serverTimestamp();

    if (apartmentId) {
      const aptRef = doc(db, SHORT_TERM_COLLECTION, apartmentId);
      const contactRef = doc(
        db,
        SHORT_TERM_COLLECTION,
        apartmentId,
        "private",
        "contact",
      );
      const [existingSnap, existingContactSnap] = await Promise.all([
        getDoc(aptRef),
        getDoc(contactRef).catch((err) => {
          console.warn("saveLandlordShortTermClient contact read:", err);
          return null;
        }),
      ]);
      const existingContact = existingContactSnap?.exists()
        ? existingContactSnap.data()
        : null;
      const existingGeo = extractApartmentGeo(
        existingSnap.exists() ? existingSnap.data()?.geo : undefined,
      );
      const existingContactGeo = extractApartmentGeo(existingContact?.geo);

      const { publicDoc, contactDoc } = splitShortTermWritePayload(
        {
          title: input.title,
          roomType: input.roomType,
          district: input.district,
          area: input.area,
          nightlyPrice: input.nightlyPrice,
          hourlyPrice: input.hourlyPrice || 0,
          weeklyPrice: input.weeklyPrice || 0,
          minHours: input.minHours || 2,
          buildingName: input.buildingName || "",
          unitCode: input.unitCode || "",
          operationModel: "partner",
          distributionChannels: input.distributionChannels || ["website", "ctv"],
          minNights: input.minNights,
          maxGuests: input.maxGuests,
          checkInTime: input.checkInTime,
          checkOutTime: input.checkOutTime,
          amenities: input.amenities,
          blockedDates: input.blockedDates,
          details: input.details,
          contactPhone: input.contactPhone,
          status: input.status || "available",
          imageUrls: input.imageUrls,
          aiContent: input.aiContent ?? null,
          address:
            typeof existingContact?.address === "string" && existingContact.address.trim()
              ? existingContact.address
              : input.district,
          landlordPhoneNumber:
            typeof existingContact?.landlordPhoneNumber === "string" &&
            existingContact.landlordPhoneNumber.trim()
              ? existingContact.landlordPhoneNumber
              : input.contactPhone,
          landlordId: uid,
          submissionStatus: "pending",
        },
        { updatedAt: nowTs },
      );

      const contactWritePayload: Record<string, unknown> = {
        ...contactDoc,
        ...(existingContactGeo === undefined && existingGeo !== undefined
          ? { geo: existingGeo }
          : {}),
      };

      // Chủ nhà chỉ được tạo/sửa /private/contact (không ghi /private/staff)
      const batch = writeBatch(db);
      batch.update(aptRef, {
        ...publicDoc,
        address: deleteField(),
        unitCode: deleteField(),
        landlordPhoneNumber: deleteField(),
        contactPhone: deleteField(),
        sourceCode: deleteField(),
        commission: deleteField(),
        adminNotes: deleteField(),
        inventorySheetUrl: deleteField(),
        geo: deleteField(),
      });
      batch.set(contactRef, contactWritePayload, { merge: true });
      await batch.commit();
      return { id: apartmentId };
    }

    const { publicDoc, contactDoc } = splitShortTermWritePayload(
      {
        title: input.title,
        roomType: input.roomType,
        district: input.district,
        area: input.area,
        nightlyPrice: input.nightlyPrice,
        hourlyPrice: input.hourlyPrice || 0,
        weeklyPrice: input.weeklyPrice || 0,
        minHours: input.minHours || 2,
        buildingName: input.buildingName || "",
        unitCode: input.unitCode || "",
        operationModel: "partner",
        distributionChannels: input.distributionChannels || ["website", "ctv"],
        minNights: input.minNights,
        maxGuests: input.maxGuests,
        checkInTime: input.checkInTime,
        checkOutTime: input.checkOutTime,
        amenities: input.amenities,
        blockedDates: input.blockedDates,
        details: input.details,
        contactPhone: input.contactPhone,
        status: input.status || "available",
        imageUrls: input.imageUrls,
        aiContent: input.aiContent ?? null,
        address: input.district,
        landlordPhoneNumber: input.contactPhone,
        submissionStatus: "pending",
        landlordId: uid,
        createdAt: nowTs,
      },
      { updatedAt: nowTs },
    );

    const createdRef = doc(collection(db, SHORT_TERM_COLLECTION));
    const batch = writeBatch(db);
    batch.set(createdRef, publicDoc);
    batch.set(
      doc(db, SHORT_TERM_COLLECTION, createdRef.id, "private", "contact"),
      contactDoc,
    );
    await batch.commit();

    await notifyAdmins({
      title: "Tin căn hộ ngắn hạn mới",
      message: `Chủ nhà vừa gửi tin căn hộ ngắn hạn "${input.title}" chờ duyệt.`,
      type: "new_submission",
      link: `/${ADMIN_PATH}/submissions`,
    });

    return { id: createdRef.id };
  } catch (error) {
    console.error("saveLandlordShortTermClient:", error);
    throw error;
  }
}

export async function deleteShortTermApartmentClient(
  apartmentId: string,
  imageUrls?: string[],
) {
  try {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error("Vui lòng đăng nhập.");
    await tryDeleteImages(imageUrls);
    await Promise.all([
      deleteDoc(doc(db, SHORT_TERM_COLLECTION, apartmentId, "private", "contact")).catch((err) => {
        console.warn("Không xóa được short_term private/contact:", err);
      }),
      deleteDoc(doc(db, SHORT_TERM_COLLECTION, apartmentId, "private", "staff")).catch((err) => {
        console.warn("Không xóa được short_term private/staff:", err);
      }),
    ]);
    await deleteDoc(doc(db, SHORT_TERM_COLLECTION, apartmentId));
    try {
      await deleteDoc(doc(db, "short_term_commissions", apartmentId));
    } catch (err) {
      console.warn("deleteShortTermApartmentClient commission cleanup:", err);
    }
    await revalidateShortTermCacheWithAuth(apartmentId);
  } catch (error) {
    console.error("deleteShortTermApartmentClient:", error);
    throw error;
  }
}

/** Admin duyệt/từ chối tin căn ngắn hạn do chủ nhà gửi. */
export async function reviewShortTermSubmissionClient(
  apartmentId: string,
  action: "publish" | "reject",
  adminNotes?: string,
  adminFields?: {
    sourceCode?: string;
    address?: string;
    landlordPhoneNumber?: string;
  },
) {
  try {
    const aptRef = doc(db, SHORT_TERM_COLLECTION, apartmentId);
    const contactRef = doc(db, SHORT_TERM_COLLECTION, apartmentId, "private", "contact");
    const staffRef = doc(db, SHORT_TERM_COLLECTION, apartmentId, "private", "staff");
    const [snap, contactSnap, staffSnap] = await Promise.all([
      getDoc(aptRef),
      getDoc(contactRef).catch((err) => {
        console.warn("reviewShortTermSubmissionClient contact read:", err);
        return null;
      }),
      getDoc(staffRef).catch((err) => {
        console.warn("reviewShortTermSubmissionClient staff read:", err);
        return null;
      }),
    ]);
    if (!snap.exists()) {
      return { error: "Không tìm thấy căn hộ ngắn hạn." };
    }
    const merged = mergeShortTermPrivateDocs(
      toShortTermApartment(snap),
      contactSnap?.exists() ? contactSnap.data() : null,
      staffSnap?.exists() ? staffSnap.data() : null,
    );

    const nextSubmissionStatus = action === "publish" ? "published" : "rejected";
    const nowTs = serverTimestamp();
    const { publicDoc, contactDoc, staffDoc } = splitShortTermWritePayload(
      {
        ...merged,
        adminNotes: adminNotes || "",
        ...(adminFields?.sourceCode !== undefined && {
          sourceCode: adminFields.sourceCode,
        }),
        ...(adminFields?.address !== undefined && {
          address: adminFields.address,
        }),
        ...(adminFields?.landlordPhoneNumber !== undefined && {
          landlordPhoneNumber: adminFields.landlordPhoneNumber,
        }),
        submissionStatus: nextSubmissionStatus,
      },
      { updatedAt: nowTs },
    );

    const existingGeo = extractApartmentGeo(snap.data()?.geo);
    const existingContactGeo = extractApartmentGeo(
      contactSnap?.exists() ? contactSnap.data()?.geo : undefined,
    );
    const contactWritePayload: Record<string, unknown> = {
      ...contactDoc,
      ...(existingContactGeo === undefined && existingGeo !== undefined
        ? { geo: existingGeo }
        : {}),
    };

    const rootUpdate: Record<string, unknown> = {
      title: publicDoc.title,
      details: publicDoc.details,
      searchKeywords: publicDoc.searchKeywords,
      submissionStatus: nextSubmissionStatus,
      updatedAt: nowTs,
      address: deleteField(),
      unitCode: deleteField(),
      landlordPhoneNumber: deleteField(),
      contactPhone: deleteField(),
      sourceCode: deleteField(),
      commission: deleteField(),
      adminNotes: deleteField(),
      inventorySheetUrl: deleteField(),
      geo: deleteField(),
    };
    if (publicDoc.aiContent !== undefined) {
      rootUpdate.aiContent = publicDoc.aiContent;
    }

    const batch = writeBatch(db);
    batch.update(aptRef, rootUpdate);
    batch.set(contactRef, contactWritePayload, { merge: true });
    batch.set(staffRef, staffDoc, { merge: true });
    await batch.commit();
    await revalidateShortTermCacheWithAuth(apartmentId);

    if (merged.landlordId) {
      await createNotification({
        recipientId: merged.landlordId,
        title:
          action === "publish"
            ? "Tin căn hộ ngắn hạn được duyệt"
            : "Tin căn hộ ngắn hạn bị từ chối",
        message:
          action === "publish"
            ? `Tin "${merged.title}" đã được đăng công khai.`
            : `Tin "${merged.title}" chưa được duyệt.${adminNotes ? ` Lý do: ${adminNotes}` : ""}`,
        type: "submission_reviewed",
        link: "/profile/apartments",
      });
    }
    return { success: true as const };
  } catch (error) {
    console.error("reviewShortTermSubmissionClient:", error);
    return { error: "Không thể cập nhật trạng thái tin đăng." };
  }
}
