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
import { toApartment } from "@/lib/apartment-doc-mapper";
import {
  extractApartmentGeo,
  maskPublicAddressInMultilineText,
  mergeApartmentPrivateDocs,
  splitApartmentWritePayload,
} from "@/lib/apartment-pii";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  sanitizeDisplayAddressFromExact,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";
import { normalizeInventorySheetUrl } from "@/lib/inventory-sheet";
import { generateSearchKeywords } from "@/lib/utils";
import { notifyAdmins } from "@/lib/notifications";
import { ADMIN_PATH } from "@/lib/constants";
import { todayVietnamIso } from "@/lib/apartment-availability";
import type {
  AiContent,
  ApartmentCategory,
  ApartmentGeo,
  ApartmentPricingBreakdown,
  ApartmentStatus,
  FeatureTag,
  PricingSource,
  RoomType,
} from "@/lib/types";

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
  inventorySheetUrl?: string;
  status?: ApartmentStatus;
  tags?: FeatureTag[];
  imageUrls: string[];
  serviceFees?: string;
  electricityFee?: string;
  waterFee?: string;
  internetFee?: string;
  pricingSource?: PricingSource;
  needsReview?: boolean;
  pricingBreakdown?: ApartmentPricingBreakdown | null;
  deposit?: string;
  minimumLease?: string;
  availabilityCheckedAt?: string;
  expectedAvailableDate?: string;
  actualLandlordPhone?: string;
  geo?: ApartmentGeo | null;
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
  status?: "queued" | "sent" | "failed" | "skipped";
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
    if (apartmentId) {
      const aptRef = doc(db, "apartments", apartmentId);
      const contactRef = doc(db, "apartments", apartmentId, "private", "contact");
      const existingSnap = await getDoc(aptRef);
      const existingData = existingSnap.exists() ? existingSnap.data() : null;
      const existingLandlordId =
        typeof existingData?.landlordId === "string" && existingData.landlordId.trim()
          ? existingData.landlordId.trim()
          : "";
      const checkedSheetUrl = normalizeInventorySheetUrl(input.inventorySheetUrl);
      if (!checkedSheetUrl.ok) {
        throw new Error(checkedSheetUrl.error);
      }
      if (existingLandlordId && checkedSheetUrl.value) {
        throw new Error(
          "Không thể gắn link Bảng hàng cho tin do chủ nhà tự nộp.",
        );
      }
      let geoForSplit: ApartmentGeo | undefined =
        input.geo !== undefined && input.geo !== null ? input.geo : undefined;
      if (input.geo === undefined && existingData?.geo != null) {
        // Căn legacy vẫn còn root.geo và admin không sửa ô tọa độ:
        // bảo toàn root.geo sang private/contact nếu private/contact chưa có geo trước khi xóa root.geo.
        const existingContactSnap = await getDoc(contactRef).catch(() => null);
        const existingContactGeo = existingContactSnap?.exists()
          ? existingContactSnap.data()?.geo
          : undefined;
        if (existingContactGeo == null) {
          geoForSplit = existingData.geo as ApartmentGeo;
        }
      }
      const nowTs = serverTimestamp();
      const { publicDoc, contactDoc, staffDoc } = splitApartmentWritePayload(
        {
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
          ...(existingLandlordId
            ? { landlordId: existingLandlordId }
            : input.inventorySheetUrl !== undefined
              ? { inventorySheetUrl: checkedSheetUrl.value }
              : {}),
          status: input.status || "available",
          tags: input.tags || [],
          imageUrls: input.imageUrls,
          serviceFees: input.serviceFees || "",
          electricityFee: input.electricityFee || "",
          waterFee: input.waterFee || "",
          internetFee: input.internetFee || "",
          ...(input.pricingSource ? { pricingSource: input.pricingSource } : {}),
          ...(typeof input.needsReview === "boolean"
            ? { needsReview: input.needsReview }
            : {}),
          ...(input.pricingBreakdown !== undefined
            ? { pricingBreakdown: input.pricingBreakdown }
            : {}),
          deposit: input.deposit || "",
          minimumLease: input.minimumLease || "",
          availabilityCheckedAt: input.availabilityCheckedAt || "",
          expectedAvailableDate: input.expectedAvailableDate || "",
          ...(geoForSplit !== undefined ? { geo: geoForSplit } : {}),
          manualUnconfirmed: false,
        },
        {
          publicNumber: existingSnap.exists()
            ? (existingData?.publicNumber ?? null)
            : null,
          updatedAt: nowTs,
        },
      );
      const contactWritePayload: Record<string, unknown> = {
        ...contactDoc,
        ...(existingLandlordId ? { inventorySheetUrl: deleteField() } : {}),
        ...(input.geo === null ? { geo: deleteField() } : {}),
      };
      const batch = writeBatch(db);
      batch.update(aptRef, {
        ...publicDoc,
        address: deleteField(),
        landlordPhoneNumber: deleteField(),
        contactPhone: deleteField(),
        sourceCode: deleteField(),
        commission: deleteField(),
        adminNotes: deleteField(),
        inventorySheetUrl: deleteField(),
        geo: deleteField(),
      });
      batch.set(contactRef, contactWritePayload, { merge: true });
      batch.set(doc(db, "apartments", apartmentId, "private", "staff"), staffDoc, { merge: true });
      await batch.commit();
      return { id: apartmentId };
    }

    const createData: AdminApartmentWriteInput = { ...input };
    if (createData.inventorySheetUrl !== undefined) {
      const checkedSheetUrl = normalizeInventorySheetUrl(
        createData.inventorySheetUrl,
      );
      if (!checkedSheetUrl.ok) {
        throw new Error(checkedSheetUrl.error);
      }
      if (checkedSheetUrl.value) {
        createData.inventorySheetUrl = checkedSheetUrl.value;
      } else {
        delete createData.inventorySheetUrl;
      }
    }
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
    if (apartmentId) {
      const aptRef = doc(db, "apartments", apartmentId);
      const contactRef = doc(db, "apartments", apartmentId, "private", "contact");
      const [existingSnap, existingContactSnap] = await Promise.all([
        getDoc(aptRef),
        getDoc(contactRef).catch(() => null),
      ]);
      const existingContact = existingContactSnap?.exists()
        ? existingContactSnap.data()
        : null;
      const existingGeo = extractApartmentGeo(
        existingSnap.exists() ? existingSnap.data()?.geo : undefined,
      );
      const existingContactGeo = extractApartmentGeo(existingContact?.geo);
      const nowTs = serverTimestamp();
      const { publicDoc, contactDoc } = splitApartmentWritePayload(
        {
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
          address:
            typeof existingContact?.address === "string" && existingContact.address.trim()
              ? existingContact.address
              : input.district,
          landlordPhoneNumber:
            typeof existingContact?.landlordPhoneNumber === "string" &&
            existingContact.landlordPhoneNumber.trim()
              ? existingContact.landlordPhoneNumber
              : input.contactPhone,
          ...(existingContactGeo === undefined && existingGeo !== undefined
            ? { geo: existingGeo }
            : {}),
          landlordId: uid,
        },
        {
          publicNumber: existingSnap.exists()
            ? (existingSnap.data()?.publicNumber ?? null)
            : null,
          updatedAt: nowTs,
        },
      );

      // Chủ nhà chỉ có quyền ghi /private/contact (không ghi /private/staff)
      const batch = writeBatch(db);
      batch.update(aptRef, {
        ...publicDoc,
        address: deleteField(),
        landlordPhoneNumber: deleteField(),
        contactPhone: deleteField(),
        sourceCode: deleteField(),
        commission: deleteField(),
        adminNotes: deleteField(),
        inventorySheetUrl: deleteField(),
        geo: deleteField(),
      });
      batch.set(contactRef, contactDoc, { merge: true });
      await batch.commit();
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
    await Promise.all([
      deleteDoc(doc(db, "apartments", apartmentId, "private", "contact")).catch((err) => {
        console.warn("Không xóa được private/contact:", err);
      }),
      deleteDoc(doc(db, "apartments", apartmentId, "private", "staff")).catch((err) => {
        console.warn("Không xóa được private/staff:", err);
      }),
    ]);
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

/** Admin bật/tắt trạng thái "Nổi bật trên trang chủ" cho 1 căn hộ. */
export async function updateAdminApartmentFeaturedClient(
  apartmentId: string,
  isFeatured: boolean,
) {
  try {
    await updateDoc(doc(db, "apartments", apartmentId), {
      isFeatured,
      updatedAt: Timestamp.now(),
    });
    return { success: true as const, isFeatured };
  } catch (error) {
    console.error("updateAdminApartmentFeaturedClient:", error);
    return { error: "Không thể cập nhật trạng thái nổi bật." };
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
    const rootPayload: Record<string, unknown> = { updatedAt: now };
    const contactPayload: Record<string, unknown> = {};
    const staffPayload: Record<string, unknown> = {};

    if (typeof options.landlordPhoneNumber === "string") {
      const cleaned = options.landlordPhoneNumber.trim();
      if (!cleaned) return { error: "Số liên hệ mới đang trống." };
      contactPayload.landlordPhoneNumber = cleaned;
    }
    if (typeof options.title === "string") {
      const cleanedTitle = options.title.trim();
      if (!cleanedTitle) return { error: "Địa chỉ hiển thị (tiêu đề) đang trống." };
      staffPayload.rawTitle = cleanedTitle;
    }
    if (typeof options.address === "string") {
      const cleanedAddress = options.address.trim();
      if (!cleanedAddress) return { error: "Địa chỉ chính xác đang trống." };
      contactPayload.address = cleanedAddress;
    }

    const hasTextChange =
      typeof staffPayload.rawTitle === "string" ||
      typeof contactPayload.address === "string" ||
      typeof contactPayload.landlordPhoneNumber === "string";

    if (
      typeof options.price === "number" &&
      Number.isFinite(options.price) &&
      options.price > 0
    ) {
      rootPayload.price = Math.round(options.price * 100) / 100;
    }
    if (options.pushToTop) {
      rootPayload.status = "available";
      rootPayload.manualUnconfirmed = false;
      rootPayload.availabilityCheckedAt = todayVietnamIso();
      rootPayload.expectedAvailableDate = "";
      rootPayload.createdAt = now;
    }
    if (
      Object.keys(rootPayload).length <= 1 &&
      Object.keys(contactPayload).length === 0 &&
      Object.keys(staffPayload).length === 0
    ) {
      return { error: "Không có thay đổi nào để cập nhật." };
    }

    const aptRef = doc(db, "apartments", apartmentId);
    const aptSnap = await getDoc(aptRef);
    const rootData = aptSnap.exists() ? aptSnap.data() : {};

    if (hasTextChange) {
      const district = String(rootData.district || options.searchContext?.district || "").trim();
      const nextRawTitle = String(
        staffPayload.rawTitle ?? options.searchContext?.title ?? rootData.title ?? "",
      ).trim();
      const nextRawAddress = String(
        contactPayload.address ?? options.searchContext?.address ?? rootData.address ?? "",
      ).trim();

      const publicTitle =
        maskPublicAddressInText(nextRawTitle, district, nextRawAddress) ||
        (district ? `Căn hộ tại ${district}` : "Căn hộ cho thuê");

      if (typeof staffPayload.rawTitle === "string" || typeof contactPayload.address === "string") {
        rootPayload.title = publicTitle;
      }

      const pubNum = rootData.publicNumber;
      const publicCodeTokens =
        typeof pubNum === "number" && Number.isSafeInteger(pubNum) && pubNum > 0
          ? `HR-${String(pubNum).padStart(6, "0")} HR${String(pubNum).padStart(6, "0")} ${pubNum}`
          : "";

      rootPayload.searchKeywords = generateSearchKeywords(
        [
          publicTitle,
          sanitizeDisplayAddressFromExact(nextRawAddress),
          district,
          String(rootData.roomType || ""),
          String(rootData.category || ""),
          publicCodeTokens,
        ]
          .filter(Boolean)
          .join(" "),
      );
    }

    const legacyRootGeo = extractApartmentGeo(rootData.geo);
    if (legacyRootGeo !== undefined) {
      const contactSnap = await getDoc(
        doc(db, "apartments", apartmentId, "private", "contact"),
      ).catch(() => null);
      const existingContactGeo = extractApartmentGeo(
        contactSnap?.exists() ? contactSnap.data()?.geo : undefined,
      );
      if (existingContactGeo === undefined) {
        contactPayload.geo = legacyRootGeo;
      }
    }

    const batch = writeBatch(db);
    batch.update(aptRef, {
      ...rootPayload,
      address: deleteField(),
      landlordPhoneNumber: deleteField(),
      contactPhone: deleteField(),
      sourceCode: deleteField(),
      commission: deleteField(),
      adminNotes: deleteField(),
      inventorySheetUrl: deleteField(),
      geo: deleteField(),
    });
    if (Object.keys(contactPayload).length > 0) {
      batch.set(
        doc(db, "apartments", apartmentId, "private", "contact"),
        { ...contactPayload, updatedAt: now },
        { merge: true },
      );
    }
    if (Object.keys(staffPayload).length > 0) {
      batch.set(
        doc(db, "apartments", apartmentId, "private", "staff"),
        { ...staffPayload, updatedAt: now },
        { merge: true },
      );
    }
    await batch.commit();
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
    const [snap, contactSnap] = await Promise.all([
      getDoc(doc(db, "apartments", apartmentId)),
      getDoc(doc(db, "apartments", apartmentId, "private", "contact")).catch(() => null),
    ]);
    const apartmentData = snap.data();
    const contactData = contactSnap?.exists() ? contactSnap.data() : null;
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
      message: `Căn hộ "${contactData?.address || apartmentData?.address || apartmentData?.title || apartmentId}" vừa đổi trạng thái thành: ${statusText}.`,
      type: "system",
      link: `/${ADMIN_PATH}/apartments`,
    });
    return { success: true as const };
  } catch (error: unknown) {
    console.error("updateLandlordApartmentStatusClient:", error);
    return {
      error:
        error instanceof Error && error.message
          ? error.message
          : "Không thể cập nhật trạng thái phòng.",
    };
  }
}

export async function listUnmigratedAiApartmentsClient() {
  try {
    const snapshot = await getDocs(collection(db, "apartments"));
    const targetDocs = snapshot.docs.filter((docSnap) => {
      const data = docSnap.data();
      const hasAiContent = data.aiContent && data.aiContent.description;
      const hasLegacyRootData =
        !!data.listingSummary || !!data.seoTitle || !!data.seoDescription;
      return !hasAiContent || hasLegacyRootData;
    });

    const unmigrated = await Promise.all(
      targetDocs.map(async (docSnap) => {
        const rawData = docSnap.data();
        const [contactSnap, staffSnap] = await Promise.all([
          getDoc(doc(db, "apartments", docSnap.id, "private", "contact")).catch(() => null),
          getDoc(doc(db, "apartments", docSnap.id, "private", "staff")).catch(() => null),
        ]);
        const merged = mergeApartmentPrivateDocs(
          toApartment(docSnap),
          contactSnap?.exists() ? contactSnap.data() : null,
          staffSnap?.exists() ? staffSnap.data() : null,
        );
        return {
          id: docSnap.id,
          aptData: {
            ...rawData,
            ...merged,
            title: merged.title || "Căn hộ cho thuê",
            roomType: merged.roomType || "studio",
            district: merged.district || "Hà Nội",
            address: merged.address || "",
            price: merged.price || 0,
            area: merged.area || 0,
            detailedInformation: merged.details || "",
          },
        };
      }),
    );

    return { success: true as const, data: unmigrated };
  } catch (error) {
    console.error("listUnmigratedAiApartmentsClient:", error);
    return { error: "Không thể lấy danh sách căn hộ chưa tối ưu AI." };
  }
}

function sanitizeClientAiEnContent(
  en: NonNullable<AiContent["en"]>,
  now: Timestamp,
) {
  const seoTitle = stripSensitiveSeoText(
    maskPublicAddressInText(en.seoTitle || ""),
  );
  const seoDescription = stripSensitiveSeoText(
    maskPublicAddressInText(en.seoDescription || ""),
  );
  const description = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(en.description || ""),
  );
  const highlights = dedupeApartmentHighlights(en.highlights || [], {
    includeTagLabels: false,
  });
  return {
    seoTitle,
    seoDescription,
    description,
    highlights,
    updatedAt: now,
  };
}

function sanitizeClientAiContent(aiContent: AiContent, now: Timestamp) {
  const base: Record<string, unknown> = {
    seoTitle: cleanSeoTitle(maskPublicAddressInText(aiContent.seoTitle || "")),
    seoDescription: stripSensitiveSeoText(
      maskPublicAddressInText(aiContent.seoDescription || ""),
    ),
    description: stripSensitiveSeoText(
      maskPublicAddressInMultilineText(aiContent.description || ""),
    ),
    highlights: dedupeApartmentHighlights(aiContent.highlights || [], {
      includeTagLabels: false,
    }),
    updatedAt: now,
  };
  if (aiContent.en) {
    const cleanEn = sanitizeClientAiEnContent(aiContent.en, now);
    if (
      cleanEn.seoTitle ||
      cleanEn.seoDescription ||
      cleanEn.description ||
      cleanEn.highlights.length > 0
    ) {
      base.en = cleanEn;
    }
  }
  return base;
}

export interface SeoAuditApartmentEntry {
  id: string;
  publicNumber: number | null;
  hasVi: boolean;
  hasEn: boolean;
  hasLegacyRoot: boolean;
  missingVi: boolean;
  missingEn: boolean;
  missingBoth: boolean;
  aptData: Record<string, unknown> & {
    title: string;
    roomType: string;
    district: string;
    address: string;
    price: number;
    area: number;
    detailedInformation: string;
    category?: string;
    tags?: string[];
    electricityFee?: string;
    waterFee?: string;
    internetFee?: string;
    serviceFees?: string;
    deposit?: string;
    minimumLease?: string;
    existingVi?: {
      seoTitle?: string;
      seoDescription?: string;
      description?: string;
      highlights?: string[];
    };
  };
}

export async function listSeoAuditApartmentsClient(): Promise<
  | {
      success: true;
      total: number;
      items: SeoAuditApartmentEntry[];
      counts: { missingVi: number; missingEn: number; missingBoth: number; legacy: number };
    }
  | { error: string }
> {
  try {
    const snapshot = await getDocs(collection(db, "apartments"));
    const items: SeoAuditApartmentEntry[] = [];
    let missingViCount = 0;
    let missingEnCount = 0;
    let missingBothCount = 0;
    let legacyCount = 0;

    for (const docSnap of snapshot.docs) {
      const rawData = docSnap.data();
      const ai = (rawData.aiContent || {}) as AiContent;
      const hasVi = Boolean(ai.description && ai.description.trim().length > 0);
      const hasEn = Boolean(
        ai.en &&
          ((ai.en.description && ai.en.description.trim().length > 0) ||
            (ai.en.seoTitle && ai.en.seoTitle.trim().length > 0)),
      );
      const hasLegacyRoot = Boolean(
        rawData.listingSummary || rawData.seoTitle || rawData.seoDescription,
      );
      const missingVi = !hasVi || hasLegacyRoot;
      const missingEn = !hasEn;
      const missingBoth = !hasVi && !hasEn;

      if (missingVi) missingViCount += 1;
      if (missingEn) missingEnCount += 1;
      if (missingBoth) missingBothCount += 1;
      if (hasLegacyRoot) legacyCount += 1;

      const merged = toApartment(docSnap);
      const existingVi = hasVi
        ? {
            seoTitle: ai.seoTitle || "",
            seoDescription: ai.seoDescription || "",
            description: ai.description || "",
            highlights: Array.isArray(ai.highlights) ? ai.highlights : [],
          }
        : undefined;

      items.push({
        id: docSnap.id,
        publicNumber: typeof merged.publicNumber === "number" ? merged.publicNumber : null,
        hasVi,
        hasEn,
        hasLegacyRoot,
        missingVi,
        missingEn,
        missingBoth,
        aptData: {
          ...rawData,
          title: merged.title || "Căn hộ cho thuê",
          roomType: merged.roomType || "studio",
          district: merged.district || "Hà Nội",
          address: merged.address || "",
          price: Number(merged.price) || 0,
          area: Number(merged.area) || 0,
          detailedInformation: merged.details || "",
          category: merged.category,
          tags: Array.isArray(merged.tags) ? merged.tags : [],
          electricityFee: merged.electricityFee,
          waterFee: merged.waterFee,
          internetFee: merged.internetFee,
          serviceFees: merged.serviceFees,
          deposit: merged.deposit,
          minimumLease: merged.minimumLease,
          ...(existingVi ? { existingVi } : {}),
        },
      });
    }

    return {
      success: true,
      total: snapshot.docs.length,
      items,
      counts: {
        missingVi: missingViCount,
        missingEn: missingEnCount,
        missingBoth: missingBothCount,
        legacy: legacyCount,
      },
    };
  } catch (error) {
    console.error("listSeoAuditApartmentsClient:", error);
    return { error: "Không thể quét danh sách căn hộ thiếu SEO." };
  }
}

export async function applyAiMigrationBatchClient(
  entries: Array<{
    apartmentId: string;
    aiContent: AiContent;
    clearLegacyRoot?: boolean;
    patchEnOnly?: boolean;
  }>,
) {
  if (!entries.length) return { success: true as const, updatedCount: 0 };
  try {
    const CHUNK = 400;
    const now = Timestamp.now();
    for (let i = 0; i < entries.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const item of entries.slice(i, i + CHUNK)) {
        const ref = doc(db, "apartments", item.apartmentId);
        if (item.patchEnOnly && item.aiContent.en) {
          // Dot-field update guarantees existing Vietnamese aiContent fields are never overwritten
          batch.update(ref, {
            "aiContent.en": sanitizeClientAiEnContent(item.aiContent.en, now),
          });
          continue;
        }
        const payload: Record<string, unknown> = {
          aiContent: sanitizeClientAiContent(item.aiContent, now),
        };
        if (item.clearLegacyRoot) {
          payload.listingSummary = deleteField();
          payload.seoTitle = deleteField();
          payload.seoDescription = deleteField();
          payload.highlights = deleteField();
        }
        batch.update(ref, payload);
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

