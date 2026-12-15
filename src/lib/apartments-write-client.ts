"use client";

import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { deleteObject, ref as storageRef } from "firebase/storage";
import { auth, db, storage } from "@/firebase";
import { generateSearchKeywords } from "@/lib/utils";
import { notifyAdmins } from "@/lib/notifications";
import { ADMIN_PATH } from "@/lib/constants";
import { todayVietnamIso } from "@/lib/apartment-availability";
import type { AiContent, ApartmentCategory, ApartmentStatus, FeatureTag, RoomType } from "@/lib/types";

export type AdminApartmentWriteInput = {
  title: string;
  sourceCode: string;
  category?: ApartmentCategory;
  roomType: RoomType;
  district: string;
  area: number;
  price: number;
  commission?: string | number;
  details: string;
  aiContent?: AiContent | null;
  address: string;
  landlordPhoneNumber: string;
  status?: ApartmentStatus;
  tags?: FeatureTag[];
  imageUrls: string[];
  serviceFees?: string;
  electricityFee?: string;
  waterFee?: string;
  internetFee?: string;
  deposit?: string;
  minimumLease?: string;
  availabilityCheckedAt?: string;
  expectedAvailableDate?: string;
  actualLandlordPhone?: string;
};

export type LandlordApartmentWriteInput = {
  title: string;
  category?: ApartmentCategory;
  roomType: RoomType;
  district: string;
  area: number;
  price: number;
  details: string;
  commission?: string | number;
  contactPhone: string;
  status?: ApartmentStatus;
  imageUrls: string[];
  aiContent?: AiContent | null;
};

export type PartnerSyncCreateResult = {
  status?: "sent" | "failed" | "skipped";
  targetUrl?: string;
  httpStatus?: number;
  partnerInboxId?: string;
  duplicateOnPartner?: boolean;
  error?: string;
};

async function createApartmentWithNumber(
  kind: "admin" | "landlord",
  data: AdminApartmentWriteInput | LandlordApartmentWriteInput,
  requestId: string,
): Promise<{
  id: string;
  publicNumber: number;
  partnerSync?: PartnerSyncCreateResult | null;
}> {
  const user = auth.currentUser;
  if (!user) throw new Error("Vui lòng đăng nhập trước khi tạo căn hộ.");
  const response = await fetch("/api/apartments/create", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ kind, requestId, data }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Không thể tạo căn hộ.");
  return {
    id: result.id,
    publicNumber: result.publicNumber,
    partnerSync: result.partnerSync ?? null,
  };
}

function searchText(parts: Array<string | undefined>) {
  return generateSearchKeywords(parts.filter(Boolean).join(" ").trim());
}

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

/** Ghi apartments bằng Auth hiện tại trên browser — Server Action không có request.auth. */
export async function saveAdminApartmentClient(
  input: AdminApartmentWriteInput,
  apartmentId?: string,
  requestId = crypto.randomUUID(),
): Promise<{
  id: string;
  publicNumber?: number;
  partnerSync?: PartnerSyncCreateResult | null;
}> {
  try {
    const payload = {
      title: input.title,
      sourceCode: input.sourceCode,
      category: input.category || "serviced_apartment",
      roomType: input.roomType,
      district: input.district,
      area: input.area,
      price: input.price,
      commission: input.commission ?? "",
      details: input.details,
      aiContent: input.aiContent ?? null,
      address: input.address,
      landlordPhoneNumber: input.landlordPhoneNumber,
      status: input.status || "available",
      tags: input.tags || [],
      imageUrls: input.imageUrls,
      serviceFees: input.serviceFees || "",
      electricityFee: input.electricityFee || "",
      waterFee: input.waterFee || "",
      internetFee: input.internetFee || "",
      deposit: input.deposit || "",
      minimumLease: input.minimumLease || "",
      availabilityCheckedAt: input.availabilityCheckedAt || "",
      expectedAvailableDate: input.expectedAvailableDate || "",
      manualUnconfirmed: false,
      searchKeywords: searchText([
        input.title,
        input.address,
        input.district,
        input.sourceCode,
        input.landlordPhoneNumber,
      ]),
      updatedAt: serverTimestamp(),
    };

    if (apartmentId) {
      await updateDoc(doc(db, "apartments", apartmentId), payload);
      return { id: apartmentId };
    }

    const createData: AdminApartmentWriteInput = { ...input };
    if (!createData.actualLandlordPhone?.trim()) {
      delete createData.actualLandlordPhone;
    } else {
      createData.actualLandlordPhone = createData.actualLandlordPhone.trim();
    }
    return createApartmentWithNumber("admin", createData, requestId);
  } catch (error) {
    console.error("saveAdminApartmentClient:", error);
    throw error;
  }
}

export async function saveLandlordApartmentClient(
  uid: string,
  input: LandlordApartmentWriteInput,
  apartmentId?: string,
  requestId = crypto.randomUUID(),
): Promise<{ id: string }> {
  try {
    const payload = {
      title: input.title,
      category: input.category || "serviced_apartment",
      roomType: input.roomType,
      district: input.district,
      area: input.area,
      price: input.price,
      details: input.details,
      commission: input.commission ?? "",
      contactPhone: input.contactPhone,
      status: input.status || "available",
      imageUrls: input.imageUrls,
      aiContent: input.aiContent ?? null,
      address: input.district,
      landlordPhoneNumber: input.contactPhone,
      searchKeywords: searchText([input.title, input.district]),
      updatedAt: serverTimestamp(),
    };

    if (apartmentId) {
      await updateDoc(doc(db, "apartments", apartmentId), payload);
      return { id: apartmentId };
    }

    if (auth.currentUser?.uid !== uid) throw new Error("Phiên đăng nhập không hợp lệ.");
    return createApartmentWithNumber("landlord", input, requestId);
  } catch (error) {
    console.error("saveLandlordApartmentClient:", error);
    throw error;
  }
}

export async function deleteApartmentClient(
  apartmentId: string,
  imageUrls?: string[],
) {
  try {
    await tryDeleteImages(imageUrls);
    await deleteDoc(doc(db, "apartments", apartmentId));
  } catch (error) {
    console.error("deleteApartmentClient:", error);
    throw error;
  }
}

const BATCH_LIMIT = 400;

async function commitChunkedUpdates(
  ids: string[],
  build: (id: string, index: number) => Record<string, unknown>,
) {
  for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
    const chunk = ids.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);
    chunk.forEach((id, offset) => {
      batch.update(doc(db, "apartments", id), build(id, i + offset));
    });
    await batch.commit();
  }
}

/** Admin cập nhật nhanh 3 trạng thái: Còn trống / Cần xác nhận / Tạm hết ngay trên danh sách căn hộ. */
export async function updateAdminApartmentStatusClient(
  apartmentId: string,
  newStatus: "available" | "unconfirmed" | "rented",
) {
  try {
    const now = Timestamp.now();
    const today = todayVietnamIso();
    const updatePayload =
      newStatus === "unconfirmed"
        ? {
            status: "available" as const,
            manualUnconfirmed: true,
            updatedAt: now,
          }
        : newStatus === "available"
          ? {
              status: "available" as const,
              manualUnconfirmed: false,
              availabilityCheckedAt: today,
              expectedAvailableDate: "",
              updatedAt: now,
            }
          : {
              status: "rented" as const,
              manualUnconfirmed: false,
              availabilityCheckedAt: today,
              expectedAvailableDate: "",
              updatedAt: now,
            };
    await updateDoc(doc(db, "apartments", apartmentId), updatePayload);
    return {
      success: true as const,
      availabilityCheckedAt:
        newStatus === "available" || newStatus === "rented" ? today : undefined,
    };
  } catch (error) {
    console.error("updateAdminApartmentStatusClient:", error);
    return { error: "Không thể cập nhật trạng thái căn hộ." };
  }
}

/** Admin cập nhật nhanh "Dự kiến ngày trống" (YYYY-MM-DD hoặc rỗng để xoá) ngay trên bảng danh sách căn hộ. */
export async function updateAdminExpectedAvailableDateClient(
  apartmentId: string,
  rawDate: string,
) {
  try {
    const cleaned = rawDate.trim();
    if (cleaned && !/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
      return { error: "Định dạng ngày dự kiến trống không hợp lệ (YYYY-MM-DD)." };
    }
    const now = Timestamp.now();
    const today = todayVietnamIso();
    const updatePayload: Record<string, unknown> = {
      expectedAvailableDate: cleaned,
      manualUnconfirmed: false,
      updatedAt: now,
    };
    if (cleaned) {
      if (cleaned > today) {
        updatePayload.status = "rented";
        updatePayload.availabilityCheckedAt = today;
      } else {
        updatePayload.status = "available";
      }
    }
    await updateDoc(doc(db, "apartments", apartmentId), updatePayload);
    return {
      success: true as const,
      expectedAvailableDate: cleaned,
      status: updatePayload.status as "available" | "rented" | undefined,
      availabilityCheckedAt: updatePayload.availabilityCheckedAt as string | undefined,
    };
  } catch (error) {
    console.error("updateAdminExpectedAvailableDateClient:", error);
    return { error: "Không thể cập nhật ngày dự kiến trống." };
  }
}

/** Admin cập nhật trạng thái hàng loạt (Còn trống / Cần xác nhận / Tạm hết) cho nhiều căn hộ đã chọn. */
export async function updateApartmentsStatusBatchClient(
  apartmentIds: string[],
  newStatus: "available" | "unconfirmed" | "rented",
) {
  try {
    const uniqueIds = Array.from(new Set(apartmentIds.filter(Boolean)));
    if (uniqueIds.length === 0) return { error: "Chưa chọn căn hộ nào." };
    const now = Timestamp.now();
    const today = todayVietnamIso();
    await commitChunkedUpdates(uniqueIds, () =>
      newStatus === "unconfirmed"
        ? {
            status: "available" as const,
            manualUnconfirmed: true,
            updatedAt: now,
          }
        : newStatus === "available"
          ? {
              status: "available" as const,
              manualUnconfirmed: false,
              availabilityCheckedAt: today,
              expectedAvailableDate: "",
              updatedAt: now,
            }
          : {
              status: "rented" as const,
              manualUnconfirmed: false,
              availabilityCheckedAt: today,
              expectedAvailableDate: "",
              updatedAt: now,
            },
    );
    return {
      success: true as const,
      updatedCount: uniqueIds.length,
      availabilityCheckedAt:
        newStatus === "available" || newStatus === "rented" ? today : undefined,
    };
  } catch (error) {
    console.error("updateApartmentsStatusBatchClient:", error);
    return { error: "Không thể cập nhật trạng thái hàng loạt." };
  }
}

/** Gửi thông báo nhắc đối tác đồng bộ trạng thái / Push lên đầu (best-effort, không chặn thao tác lưu chính). */
export async function notifyPartnerStatusChangeClient(params: {
  apartmentIds: string[];
  action: "push" | "status_change";
  nextState: "available" | "unconfirmed" | "rented";
}) {
  try {
    const user = auth.currentUser;
    const uniqueIds = Array.from(new Set(params.apartmentIds.filter(Boolean)));
    if (!user || uniqueIds.length === 0) return { skipped: true as const };

    const token = await user.getIdToken();
    const res = await fetch("/api/partner-sync/status-notify", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        apartmentIds: uniqueIds,
        action: params.action,
        nextState: params.nextState,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.warn("notifyPartnerStatusChangeClient:", data?.error || res.status);
      return { error: data?.error || "Không gửi được nhắc đồng bộ đối tác." };
    }
    return data;
  } catch (error) {
    console.warn("notifyPartnerStatusChangeClient warning:", error);
    return { error: "Không gửi được nhắc đồng bộ đối tác." };
  }
}

/** Admin gán nhanh hạng mục (CHDV / Chung cư / Nhà nguyên căn / Sàn văn phòng) cho 1 căn. */
export async function updateAdminApartmentCategoryClient(
  apartmentId: string,
  category: ApartmentCategory,
) {
  try {
    await updateDoc(doc(db, "apartments", apartmentId), {
      category,
      updatedAt: Timestamp.now(),
    });
    return { success: true as const };
  } catch (error) {
    console.error("updateAdminApartmentCategoryClient:", error);
    return { error: "Không thể cập nhật hạng mục căn hộ." };
  }
}

/** Admin gán nhanh hạng mục hàng loạt cho nhiều căn hộ đã chọn. */
export async function updateApartmentsCategoryBatchClient(
  apartmentIds: string[],
  category: ApartmentCategory,
) {
  try {
    const uniqueIds = Array.from(new Set(apartmentIds.filter(Boolean)));
    if (uniqueIds.length === 0) return { error: "Chưa chọn căn hộ nào." };
    const now = Timestamp.now();
    await commitChunkedUpdates(uniqueIds, () => ({
      category,
      updatedAt: now,
    }));
    return { success: true as const, updatedCount: uniqueIds.length };
  } catch (error) {
    console.error("updateApartmentsCategoryBatchClient:", error);
    return { error: "Không thể gán hạng mục hàng loạt." };
  }
}

/** Admin đẩy tin lên đầu: tự động chuyển sang Còn trống (available), cập nhật ngày xác minh + createdAt/updatedAt = now. */
export async function pushApartmentClient(apartmentId: string) {
  try {
    const now = Timestamp.now();
    await updateDoc(doc(db, "apartments", apartmentId), {
      status: "available",
      manualUnconfirmed: false,
      availabilityCheckedAt: todayVietnamIso(),
      expectedAvailableDate: "",
      updatedAt: now,
      createdAt: now,
    });
    return { success: true as const };
  } catch (error) {
    console.error("pushApartmentClient:", error);
    return { error: "Không thể đẩy căn hộ lên đầu." };
  }
}

/** Cập nhật nhanh SĐT hiển thị (landlordPhoneNumber), địa chỉ (title/address), giá thuê và/hoặc đẩy căn hộ lên đầu (1-click từ cảnh báo trùng). */
export async function syncDuplicateApartmentQuickClient(
  apartmentId: string,
  options: {
    landlordPhoneNumber?: string;
    price?: number;
    title?: string;
    address?: string;
    searchContext?: {
      title?: string;
      address?: string;
      district?: string;
      sourceCode?: string;
      landlordPhoneNumber?: string;
    };
    pushToTop?: boolean;
  },
) {
  try {
    const now = Timestamp.now();
    const payload: Record<string, unknown> = { updatedAt: now };
    if (typeof options.landlordPhoneNumber === "string") {
      const cleaned = options.landlordPhoneNumber.trim();
      if (!cleaned) return { error: "Số liên hệ mới đang trống." };
      payload.landlordPhoneNumber = cleaned;
    }
    if (typeof options.title === "string") {
      const cleanedTitle = options.title.trim();
      if (!cleanedTitle) return { error: "Địa chỉ hiển thị (tiêu đề) đang trống." };
      payload.title = cleanedTitle;
    }
    if (typeof options.address === "string") {
      const cleanedAddress = options.address.trim();
      if (!cleanedAddress) return { error: "Địa chỉ chính xác đang trống." };
      payload.address = cleanedAddress;
    }
    if (
      (typeof payload.title === "string" ||
        typeof payload.address === "string" ||
        typeof payload.landlordPhoneNumber === "string") &&
      options.searchContext
    ) {
      payload.searchKeywords = searchText([
        (payload.title as string | undefined) ?? options.searchContext.title,
        (payload.address as string | undefined) ?? options.searchContext.address,
        options.searchContext.district,
        options.searchContext.sourceCode,
        (payload.landlordPhoneNumber as string | undefined) ??
          options.searchContext.landlordPhoneNumber,
      ]);
    }
    if (
      typeof options.price === "number" &&
      Number.isFinite(options.price) &&
      options.price > 0
    ) {
      payload.price = Math.round(options.price * 100) / 100;
    }
    if (options.pushToTop) {
      payload.status = "available";
      payload.manualUnconfirmed = false;
      payload.availabilityCheckedAt = todayVietnamIso();
      payload.expectedAvailableDate = "";
      payload.createdAt = now;
    }
    if (Object.keys(payload).length <= 1) {
      return { error: "Không có thay đổi nào để cập nhật." };
    }
    await updateDoc(doc(db, "apartments", apartmentId), payload);
    return { success: true as const };
  } catch (error) {
    console.error("syncDuplicateApartmentQuickClient:", error);
    return { error: "Không thể cập nhật căn hộ cũ." };
  }
}

export async function pushApartmentsBatchClient(apartmentIds: string[]) {
  try {
    const uniqueIds = Array.from(new Set(apartmentIds.filter(Boolean)));
    if (uniqueIds.length === 0) return { error: "Chưa chọn căn hộ nào." };
    const now = Date.now();
    const today = todayVietnamIso();
    await commitChunkedUpdates(uniqueIds, (_id, index) => {
      const ts = Timestamp.fromMillis(now + (uniqueIds.length - index));
      return {
        status: "available",
        manualUnconfirmed: false,
        availabilityCheckedAt: today,
        expectedAvailableDate: "",
        updatedAt: ts,
        createdAt: ts,
      };
    });
    return { success: true as const, pushedCount: uniqueIds.length };
  } catch (error) {
    console.error("pushApartmentsBatchClient:", error);
    return { error: "Không thể đẩy hàng loạt căn hộ." };
  }
}

export async function requestPushApartmentClient(apartmentId: string) {
  try {
    const now = Timestamp.now();
    await updateDoc(doc(db, "apartments", apartmentId), {
      isPushRequested: true,
      pushRequestedAt: now,
      updatedAt: now,
      createdAt: now,
    });
    const snap = await getDoc(doc(db, "apartments", apartmentId));
    const title = snap.data()?.title || apartmentId;
    await notifyAdmins({
      title: "Yêu cầu đẩy tin",
      message: `Chủ nhà yêu cầu đẩy tin "${title}" lên đầu trang.`,
      type: "system",
      link: `/${ADMIN_PATH}/apartments`,
    });
    return { success: true as const };
  } catch (error) {
    console.error("requestPushApartmentClient:", error);
    return { error: "Không thể gửi yêu cầu đẩy tin." };
  }
}

export async function approveAndResolvePushClient(apartmentId: string) {
  try {
    const now = Timestamp.now();
    await updateDoc(doc(db, "apartments", apartmentId), {
      status: "available",
      manualUnconfirmed: false,
      availabilityCheckedAt: todayVietnamIso(),
      expectedAvailableDate: "",
      isPushRequested: false,
      pushRequestedAt: deleteField(),
      updatedAt: now,
      createdAt: now,
    });
    return { success: true as const };
  } catch (error) {
    console.error("approveAndResolvePushClient:", error);
    return { error: "Lỗi khi phê duyệt đẩy tin." };
  }
}

export async function approveAndResolvePushBatchClient(apartmentIds: string[]) {
  try {
    const uniqueIds = Array.from(new Set(apartmentIds.filter(Boolean)));
    if (uniqueIds.length === 0) return { error: "Chưa chọn căn hộ nào." };
    const now = Date.now();
    const today = todayVietnamIso();
    await commitChunkedUpdates(uniqueIds, (_id, index) => {
      const ts = Timestamp.fromMillis(now + (uniqueIds.length - index));
      return {
        status: "available",
        manualUnconfirmed: false,
        availabilityCheckedAt: today,
        expectedAvailableDate: "",
        isPushRequested: false,
        pushRequestedAt: deleteField(),
        updatedAt: ts,
        createdAt: ts,
      };
    });
    return { success: true as const, pushedCount: uniqueIds.length };
  } catch (error) {
    console.error("approveAndResolvePushBatchClient:", error);
    return { error: "Lỗi khi phê duyệt đẩy tin hàng loạt." };
  }
}

export async function updateLandlordApartmentStatusClient(
  landlordId: string,
  apartmentId: string,
  newStatus: "available" | "rented",
) {
  try {
    const snap = await getDoc(doc(db, "apartments", apartmentId));
    const apartmentData = snap.data();
    if (apartmentData?.landlordId && apartmentData.landlordId !== landlordId) {
      return { error: "Bạn không có quyền chỉnh sửa căn hộ này." };
    }
    await updateDoc(doc(db, "apartments", apartmentId), {
      status: newStatus,
      manualUnconfirmed: false,
      availabilityCheckedAt: todayVietnamIso(),
      expectedAvailableDate: "",
      updatedAt: Timestamp.now(),
    });
    const statusText = newStatus === "available" ? "Còn trống" : "Tạm hết";
    await notifyAdmins({
      title: "Chủ nhà cập nhật trạng thái phòng",
      message: `Căn hộ "${apartmentData?.address || apartmentData?.title || apartmentId}" vừa đổi trạng thái thành: ${statusText}.`,
      type: "system",
      link: `/${ADMIN_PATH}/apartments`,
    });
    return { success: true as const };
  } catch (error: any) {
    console.error("updateLandlordApartmentStatusClient:", error);
    return { error: error.message || "Không thể cập nhật trạng thái phòng." };
  }
}

export async function backfillSubmissionStatusClient() {
  try {
    const snapshot = await getDocs(collection(db, "apartments"));
    const missing = snapshot.docs.filter((d) => !d.data().submissionStatus);
    await commitChunkedUpdates(
      missing.map((d) => d.id),
      () => ({ submissionStatus: "published" }),
    );
    return { success: true as const, updatedCount: missing.length };
  } catch (error) {
    console.error("backfillSubmissionStatusClient:", error);
    return { error: "Không thể backfill trạng thái tin đăng." };
  }
}

export async function listUnmigratedAiApartmentsClient() {
  try {
    const snapshot = await getDocs(collection(db, "apartments"));
    const unmigrated: { id: string; aptData: any }[] = [];
    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      const hasAiContent = data.aiContent && data.aiContent.description;
      const hasLegacyRootData =
        !!data.listingSummary || !!data.seoTitle || !!data.seoDescription;
      if (!hasAiContent || hasLegacyRootData) {
        unmigrated.push({
          id: docSnap.id,
          aptData: {
            ...data,
            title: data.title || "Căn hộ cho thuê",
            roomType: data.roomType || "studio",
            district: data.district || "Hà Nội",
            address: data.address || "",
            price: data.price || 0,
            area: data.area || 0,
            detailedInformation: data.details || "",
          },
        });
      }
    }
    return { success: true as const, data: unmigrated };
  } catch (error) {
    console.error("listUnmigratedAiApartmentsClient:", error);
    return { error: "Không thể lấy danh sách căn hộ chưa tối ưu AI." };
  }
}

export async function applyAiMigrationClient(
  apartmentId: string,
  aiContent: AiContent,
  clearLegacyRoot = false,
) {
  try {
    const payload: Record<string, unknown> = {
      aiContent: {
        ...aiContent,
        updatedAt: Timestamp.now(),
      },
    };
    if (clearLegacyRoot) {
      payload.listingSummary = deleteField();
      payload.seoTitle = deleteField();
      payload.seoDescription = deleteField();
      payload.highlights = deleteField();
    }
    await updateDoc(doc(db, "apartments", apartmentId), payload);
    return { success: true as const };
  } catch (error) {
    console.error("applyAiMigrationClient:", error);
    return { error: "Không ghi được nội dung AI." };
  }
}

export async function applyAiMigrationBatchClient(
  entries: Array<{
    apartmentId: string;
    aiContent: AiContent;
    clearLegacyRoot?: boolean;
  }>,
) {
  if (!entries.length) return { success: true as const, updatedCount: 0 };
  try {
    const CHUNK = 400;
    const now = Timestamp.now();
    for (let i = 0; i < entries.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const item of entries.slice(i, i + CHUNK)) {
        const payload: Record<string, unknown> = {
          aiContent: {
            ...item.aiContent,
            updatedAt: now,
          },
        };
        if (item.clearLegacyRoot) {
          payload.listingSummary = deleteField();
          payload.seoTitle = deleteField();
          payload.seoDescription = deleteField();
          payload.highlights = deleteField();
        }
        batch.update(doc(db, "apartments", item.apartmentId), payload);
      }
      await batch.commit();
    }
    return { success: true as const, updatedCount: entries.length };
  } catch (error) {
    console.error("applyAiMigrationBatchClient:", error);
    return { error: "Không ghi được lô nội dung AI." };
  }
}

export async function migrateSearchKeywordsBatchClient(
  batch: { id: string; textToSearch: string }[],
) {
  try {
    await Promise.all(
      batch.map((item) =>
        updateDoc(doc(db, "apartments", item.id), {
          searchKeywords: generateSearchKeywords(item.textToSearch),
        }),
      ),
    );
    return { success: true as const };
  } catch (error) {
    console.error("migrateSearchKeywordsBatchClient:", error);
    return { error: "Lỗi đồng bộ lô dữ liệu." };
  }
}

