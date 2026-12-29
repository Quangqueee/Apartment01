"use client";

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { customerAccessApi, accessApi } from "@/lib/access-client";
import { auth, db } from "@/firebase";
import { toApartment } from "@/lib/apartment-doc-mapper";
import {
  mergeApartmentPrivateDocs,
  splitApartmentWritePayload,
} from "@/lib/apartment-pii";
import { createNotification, notifyAdmins } from "@/lib/notifications";
import { revalidateApartmentCacheAction } from "@/app/actions";
import { triggerTelegramEvent } from "@/lib/telegram-client";
import { todayVietnamIso } from "@/lib/apartment-availability";
import { buildApartmentPath } from "@/lib/apartment-url";
import { ADMIN_PATH } from "@/lib/constants";
import type { Apartment, SubmissionStatus, UserProfile } from "@/lib/types";

function stampOf(value: unknown): { seconds: number; nanoseconds: number } | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as { seconds?: unknown; nanoseconds?: unknown; toMillis?: () => number };
  if (typeof candidate.seconds === "number") {
    return {
      seconds: candidate.seconds,
      nanoseconds: typeof candidate.nanoseconds === "number" ? candidate.nanoseconds : 0,
    };
  }
  if (typeof candidate.toMillis === "function") {
    const ms = candidate.toMillis();
    return {
      seconds: Math.floor(ms / 1000),
      nanoseconds: (ms % 1000) * 1e6,
    };
  }
  return null;
}

export async function createLandlordRequestClient(
  uid: string,
  values: {
    displayName: string;
    phoneNumber: string;
    district: string;
    message?: string;
  },
) {
  try {
    await updateDoc(doc(db, "users", uid), {
      landlordApprovalStatus: "pending",
      landlordRequestData: values,
      landlordRequestSubmittedAt: Timestamp.now(),
    });
    await notifyAdmins({
      title: "Yêu cầu đăng ký chủ nhà mới",
      message: `${values.displayName} vừa gửi yêu cầu trở thành chủ nhà (khu vực ${values.district}).`,
      type: "landlord_request",
      link: `/${ADMIN_PATH}/partners`,
    });
    void triggerTelegramEvent({ event: "partner_register" });
    return { success: true as const };
  } catch (error) {
    console.error("createLandlordRequestClient:", error);
    return { error: "Không thể gửi yêu cầu. Vui lòng thử lại." };
  }
}

export async function approveLandlordClient(targetUid: string) {
  try {
    await accessApi("role", { uid: targetUid, role: "landlord", approveLandlord: true });
    await createNotification({
      recipientId: targetUid,
      title: "Yêu cầu chủ nhà đã được duyệt",
      message:
        "Bạn đã được duyệt làm chủ nhà và có thể đăng tin căn hộ để admin xét duyệt.",
      type: "landlord_approved",
      link: "/submit-apartment",
    });
    return { success: true as const };
  } catch (error) {
    console.error("approveLandlordClient:", error);
    return { error: "Không thể cập nhật trạng thái. Vui lòng thử lại." };
  }
}

export async function rejectLandlordClient(targetUid: string, reason?: string) {
  try {
    await updateDoc(doc(db, "users", targetUid), {
      landlordApprovalStatus: "rejected",
      landlordRejectionReason: reason ?? deleteField(),
    });
    await createNotification({
      recipientId: targetUid,
      title: "Yêu cầu chủ nhà bị từ chối",
      message: reason || "Yêu cầu đăng ký chủ nhà của bạn đã bị từ chối.",
      type: "landlord_rejected",
      link: "/submit-apartment",
    });
    return { success: true as const };
  } catch (error) {
    console.error("rejectLandlordClient:", error);
    return { error: "Không thể cập nhật trạng thái. Vui lòng thử lại." };
  }
}

export async function reviewApartmentSubmissionClient(
  apartmentId: string,
  decision: Extract<SubmissionStatus, "published" | "rejected">,
  updates: {
    sourceCode?: string;
    address?: string;
    landlordPhoneNumber?: string;
    adminNotes?: string;
  },
) {
  try {
    const aptRef = doc(db, "apartments", apartmentId);
    const contactRef = doc(db, "apartments", apartmentId, "private", "contact");
    const staffRef = doc(db, "apartments", apartmentId, "private", "staff");
    const [snap, contactSnap, staffSnap] = await Promise.all([
      getDoc(aptRef),
      getDoc(contactRef).catch(() => null),
      getDoc(staffRef).catch(() => null),
    ]);
    if (!snap.exists()) return { error: "Apartment not found." };
    const apartment = mergeApartmentPrivateDocs(
      toApartment(snap),
      contactSnap?.exists() ? contactSnap.data() : null,
      staffSnap?.exists() ? staffSnap.data() : null,
    );

    const nowTs = Timestamp.now();
    const { publicDoc, contactDoc, staffDoc } = splitApartmentWritePayload(
      {
        ...apartment,
        ...(updates.sourceCode !== undefined ? { sourceCode: updates.sourceCode } : {}),
        ...(updates.address !== undefined ? { address: updates.address } : {}),
        ...(updates.landlordPhoneNumber !== undefined
          ? { landlordPhoneNumber: updates.landlordPhoneNumber }
          : {}),
        ...(updates.adminNotes !== undefined ? { adminNotes: updates.adminNotes } : {}),
        submissionStatus: decision,
      },
      {
        publicNumber: apartment.publicNumber ?? null,
        updatedAt: nowTs,
      },
    );

    const rootUpdate: Record<string, unknown> = {
      title: publicDoc.title,
      details: publicDoc.details,
      searchKeywords: publicDoc.searchKeywords,
      ...(decision === "published" && apartment.status !== "rented"
        ? { status: "available", availabilityCheckedAt: todayVietnamIso() }
        : {}),
      submissionStatus: decision,
      updatedAt: nowTs,
      address: deleteField(),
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
    batch.set(contactRef, contactDoc, { merge: true });
    batch.set(staffRef, staffDoc, { merge: true });
    await batch.commit();
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      await revalidateApartmentCacheAction(token, apartmentId).catch((err) => {
        console.warn("revalidateApartmentCacheAction:", err);
      });
    } else {
      console.warn("revalidateApartmentCacheAction skipped: missing auth token");
    }

    if (apartment.landlordId) {
      await createNotification({
        recipientId: apartment.landlordId,
        title:
          decision === "published"
            ? "Tin đăng của bạn đã được duyệt"
            : "Tin đăng của bạn bị từ chối",
        message:
          updates.adminNotes ||
          (decision === "published"
            ? `Tin đăng "${apartment.title}" đã được đăng công khai.`
            : `Tin đăng "${apartment.title}" đã bị từ chối.`),
        type: "submission_reviewed",
        link:
          decision === "published"
            ? buildApartmentPath({
                id: apartmentId,
                title: apartment.title,
                district: apartment.district,
                publicNumber: apartment.publicNumber,
              })
            : "/submit-apartment",
      });
    }
    return { success: true as const };
  } catch (error) {
    console.error("reviewApartmentSubmissionClient:", error);
    return { error: "Không thể cập nhật tin đăng. Vui lòng thử lại." };
  }
}

export async function fetchPendingSubmissionsClient() {
  try {
    const q = query(
      collection(db, "apartments"),
      where("submissionStatus", "==", "pending"),
      orderBy("createdAt", "desc"),
    );
    const snapshot = await getDocs(q);
    const apartments = await Promise.all(
      snapshot.docs.map(async (d) => {
        const [contactSnap, staffSnap] = await Promise.all([
          getDoc(doc(db, "apartments", d.id, "private", "contact")).catch(() => null),
          getDoc(doc(db, "apartments", d.id, "private", "staff")).catch(() => null),
        ]);
        const merged = mergeApartmentPrivateDocs(
          toApartment(d),
          contactSnap?.exists() ? contactSnap.data() : null,
          staffSnap?.exists() ? staffSnap.data() : null,
        );
        return {
          ...merged,
          createdAt: stampOf(d.data().createdAt),
          updatedAt: stampOf(d.data().updatedAt),
        };
      }),
    ) as unknown as Apartment[];
    return { apartments };
  } catch (error) {
    console.error("fetchPendingSubmissionsClient:", error);
    return { error: "Không thể tải danh sách chờ duyệt.", apartments: [] as Apartment[] };
  }
}

export async function fetchPartnersClient() {
  try { return await customerAccessApi('partners'); }
  catch (err) {
    console.warn("fetchPartnersClient:", err);
    return { error: 'Không thể tải danh sách đối tác.', partners: [] as UserProfile[] };
  }
}

export async function fetchLandlordApartmentStatsClient(landlordId: string) {
  try {
    const q = query(
      collection(db, "apartments"),
      where("landlordId", "==", landlordId),
    );
    const snapshot = await getDocs(q);
    let pending = 0;
    let published = 0;
    let rejected = 0;
    snapshot.forEach((d) => {
      const status = d.data().submissionStatus;
      if (status === "pending") pending += 1;
      else if (status === "published") published += 1;
      else if (status === "rejected") rejected += 1;
    });
    return { stats: { pending, published, rejected, total: snapshot.size } };
  } catch (error) {
    console.error("fetchLandlordApartmentStatsClient:", error);
    return { error: "Lỗi lấy thống kê căn hộ." };
  }
}

export async function fetchPartnerByIdClient(partnerId: string) {
  try { const result = await customerAccessApi('partners', { id: partnerId }); return { partner: result.partners[0] || null }; }
  catch (err) {
    console.warn("fetchPartnerByIdClient:", err);
    return { error: 'Lỗi tải thông tin đối tác.', partner: null };
  }
}

export async function fetchLandlordApartmentsClient(landlordId: string) {
  try {
    const q = query(
      collection(db, "apartments"),
      where("landlordId", "==", landlordId),
    );
    const snapshot = await getDocs(q);
    const apartments = await Promise.all(
      snapshot.docs.map(async (d) => {
        const data = d.data();
        const [contactSnap, staffSnap] = await Promise.all([
          getDoc(doc(db, "apartments", d.id, "private", "contact")).catch(() => null),
          getDoc(doc(db, "apartments", d.id, "private", "staff")).catch(() => null),
        ]);
        const merged = mergeApartmentPrivateDocs(
          toApartment(d),
          contactSnap?.exists() ? contactSnap.data() : null,
          staffSnap?.exists() ? staffSnap.data() : null,
        );
        return {
          ...merged,
          createdAt: stampOf(data.createdAt),
          updatedAt: stampOf(data.updatedAt),
          aiContent: merged.aiContent
            ? {
                ...merged.aiContent,
                updatedAt: stampOf(data.aiContent?.updatedAt ?? merged.aiContent.updatedAt),
              }
            : null,
        };
      }),
    );
    apartments.sort(
      (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0),
    );
    return { apartments };
  } catch (error) {
    console.error("fetchLandlordApartmentsClient:", error);
    return { error: "Không thể tải danh sách căn hộ.", apartments: [] as Apartment[] };
  }
}

export async function terminatePartnershipClient(targetUid: string) {
  try {
    const q = query(
      collection(db, "apartments"),
      where("landlordId", "==", targetUid),
    );
    const snapshot = await getDocs(q);
    await Promise.all(
      snapshot.docs.map(async (apt) => {
        await Promise.all([
          deleteDoc(doc(db, "apartments", apt.id, "private", "contact")).catch((err) => {
            console.warn("terminatePartnershipClient private/contact:", err);
          }),
          deleteDoc(doc(db, "apartments", apt.id, "private", "staff")).catch((err) => {
            console.warn("terminatePartnershipClient private/staff:", err);
          }),
        ]);
        await deleteDoc(doc(db, "apartments", apt.id));
      }),
    );
    await accessApi("role", {
      uid: targetUid,
      role: "user",
      approveLandlord: false,
    });
    const deletedIds = snapshot.docs.map((apt) => apt.id).filter(Boolean);
    const token = await auth.currentUser?.getIdToken();
    if (token && deletedIds.length > 0) {
      await revalidateApartmentCacheAction(token, deletedIds).catch((err) => {
        console.warn("revalidateApartmentCacheAction:", err);
      });
    } else if (!token) {
      console.warn("revalidateApartmentCacheAction skipped: missing auth token");
    }
    await createNotification({
      recipientId: targetUid,
      title: "Hợp tác đã bị chấm dứt",
      message:
        "Tư cách chủ nhà của bạn đã bị thu hồi và toàn bộ tin đăng căn hộ đã được gỡ bỏ bởi quản trị viên.",
      type: "landlord_rejected",
      link: "/",
    });
    return { success: true as const, deletedApartmentsCount: snapshot.size };
  } catch (error) {
    console.error("terminatePartnershipClient:", error);
    return {
      error:
        "Không thể ngưng hợp tác và xóa dữ liệu đối tác. Vui lòng thử lại.",
    };
  }
}
