import type { DocumentData } from "firebase/firestore";
import { maskPublicAddressInMultilineText } from "./apartment-pii";
import { sanitizePublicDetails } from "./ctv-share-kit";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  stripSensitiveSeoText,
} from "./seo-content-cleaner";
import type { ShortTermApartment } from "./types";

const toPlainTimestamp = (ts: unknown) => {
  if (!ts || typeof ts !== "object") return { seconds: 0, nanoseconds: 0 };
  const obj = ts as {
    toMillis?: () => number;
    seconds?: number;
    _seconds?: number;
    nanoseconds?: number;
    _nanoseconds?: number;
  };
  if (typeof obj.toMillis === "function") {
    const ms = obj.toMillis();
    return {
      seconds: Math.floor(ms / 1000),
      nanoseconds: (ms % 1000) * 1e6,
    };
  }
  const seconds = obj.seconds ?? obj._seconds;
  if (typeof seconds === "number") {
    return {
      seconds,
      nanoseconds: obj.nanoseconds ?? obj._nanoseconds ?? 0,
    };
  }
  return { seconds: 0, nanoseconds: 0 };
};

export const toShortTermApartment = (
  docSnap: DocumentData,
): ShortTermApartment => {
  const { actualLandlordPhone: _privatePhone, ownerPhone: _ownerPhone, ...data } = docSnap.data();
  const aiContent = data.aiContent
    ? {
        ...data.aiContent,
        updatedAt: data.aiContent.updatedAt?.toDate
          ? data.aiContent.updatedAt.toDate().toISOString()
          : data.aiContent.updatedAt?.seconds
            ? new Date(data.aiContent.updatedAt.seconds * 1000).toISOString()
            : (data.aiContent.updatedAt ?? null),
      }
    : null;

  return {
    id: docSnap.id,
    ...data,
    amenities: data.amenities || [],
    blockedDates: data.blockedDates || [],
    imageUrls: data.imageUrls || [],
    createdAt: toPlainTimestamp(data.createdAt),
    updatedAt: toPlainTimestamp(data.updatedAt),
    aiContent,
  } as ShortTermApartment;
};

/**
 * Tạo bản ghi căn hộ ngắn hạn công khai an toàn cho SSR/RSC/Metadata:
 * loại bỏ SĐT, địa chỉ chính xác, unitCode, mã nguồn, hoa hồng, ghi chú nội bộ và làm sạch title/details/aiContent.
 */
export const toPublicShortTermApartment = (
  apt: ShortTermApartment,
): ShortTermApartment => {
  const {
    address: _address,
    landlordPhoneNumber: _landlordPhoneNumber,
    contactPhone: _contactPhone,
    sourceCode: _sourceCode,
    adminNotes: _adminNotes,
    unitCode: _unitCode,
    searchKeywords: _searchKeywords,
    ownerAdminId: _ownerAdminId,
    landlordId: _landlordId,
    commission: _commission,
    listingSummary: _listingSummary,
    actualLandlordPhone: _actualLandlordPhone,
    ownerPhone: _ownerPhone,
    ...rest
  } = apt as ShortTermApartment & {
    commission?: unknown;
    listingSummary?: unknown;
    actualLandlordPhone?: unknown;
    ownerPhone?: unknown;
  };

  const publicTitle =
    maskPublicAddressInText(apt.title, apt.district, apt.address) ||
    (apt.district ? `Căn hộ ngắn hạn tại ${apt.district}` : "Căn hộ ngắn hạn");

  const publicAiContent = apt.aiContent
    ? {
        seoTitle: cleanSeoTitle(
          maskPublicAddressInText(
            apt.aiContent.seoTitle,
            apt.district,
            apt.address,
          ),
          apt.district,
        ),
        seoDescription: stripSensitiveSeoText(
          maskPublicAddressInText(
            apt.aiContent.seoDescription,
            apt.district,
            apt.address,
          ),
        ),
        description: stripSensitiveSeoText(
          maskPublicAddressInMultilineText(
            apt.aiContent.description,
            apt.district,
            apt.address,
          ),
        ),
        highlights: dedupeApartmentHighlights(
          Array.isArray(apt.aiContent.highlights)
            ? apt.aiContent.highlights.map((h) =>
                typeof h === "string"
                  ? maskPublicAddressInText(h, apt.district, apt.address)
                  : h,
              )
            : apt.aiContent.highlights,
          {
            includeTagLabels: false,
          },
        ),
        updatedAt: apt.aiContent.updatedAt ?? null,
      }
    : null;

  // Trang chi tiết ngắn hạn đọc trực tiếp `apartment.details`, nên giữ bản đã làm sạch.
  const publicDetails = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(
      sanitizePublicDetails(apt.details),
      apt.district,
      apt.address,
    ),
  );

  return {
    ...rest,
    title: publicTitle,
    details: publicDetails,
    amenities: Array.isArray(apt.amenities) ? apt.amenities : [],
    blockedDates: Array.isArray(apt.blockedDates) ? apt.blockedDates : [],
    imageUrls: Array.isArray(apt.imageUrls) ? apt.imageUrls : [],
    aiContent: publicAiContent,
  } as ShortTermApartment;
};
