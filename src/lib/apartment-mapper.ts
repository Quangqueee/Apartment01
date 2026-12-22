import type { DocumentData } from "firebase/firestore";
import { maskPublicAddressInMultilineText } from "./apartment-pii";
import { normalizeApartmentCategory } from "./constants";
import { sanitizePublicDetails } from "./ctv-share-kit";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  stripSensitiveSeoText,
} from "./seo-content-cleaner";
import { toPublicApproximateGeo } from "./hanoi-geo";
import type { Apartment } from "./types";

/** Shared by public server listings and authenticated client lists. */
export const toApartment = (docSnap: DocumentData): Apartment => {
  const { actualLandlordPhone: _privatePhone, ownerPhone: _ownerPhone, ...data } = docSnap.data();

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

/**
 * Tạo bản ghi công khai an toàn cho SSR/RSC/JSON-LD:
 * loại bỏ toàn bộ SĐT, địa chỉ chính xác, ghi chú nội bộ, mã nguồn, hoa hồng và mô tả thô.
 */
export const toPublicApartment = (apt: Apartment): Apartment => {
  const {
    address: _address,
    landlordPhoneNumber: _landlordPhoneNumber,
    contactPhone: _contactPhone,
    adminNotes: _adminNotes,
    sourceCode: _sourceCode,
    commission: _commission,
    searchKeywords: _searchKeywords,
    ownerAdminId: _ownerAdminId,
    landlordId: _landlordId,
    syncMeta: _syncMeta,
    listingSummary: _listingSummary,
    actualLandlordPhone: _actualLandlordPhone,
    ownerPhone: _ownerPhone,
    geo: _rawGeo,
    ...rest
  } = apt as Apartment & { actualLandlordPhone?: unknown; ownerPhone?: unknown };

  const publicTitle =
    maskPublicAddressInText(apt.title, apt.district, apt.address) ||
    (apt.district ? `Căn hộ tại ${apt.district}` : "Căn hộ cho thuê");

  const sanitizedAiDescription = apt.aiContent
    ? stripSensitiveSeoText(
        maskPublicAddressInMultilineText(
          apt.aiContent.description,
          apt.district,
          apt.address,
        ),
      )
    : "";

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
        description: sanitizedAiDescription,
        highlights: dedupeApartmentHighlights(
          Array.isArray(apt.aiContent.highlights)
            ? apt.aiContent.highlights.map((h) =>
                typeof h === "string"
                  ? maskPublicAddressInText(h, apt.district, apt.address)
                  : h,
              )
            : [],
          {
            tags: apt.tags,
            includeTagLabels: false,
          },
        ),
        updatedAt: apt.aiContent.updatedAt ?? null,
      }
    : null;

  return {
    ...rest,
    title: publicTitle,
    category: normalizeApartmentCategory(apt.category),
    geo: toPublicApproximateGeo(apt),
    imageUrls: Array.isArray(apt.imageUrls) ? apt.imageUrls : [],
    aiContent: publicAiContent,
    details: sanitizedAiDescription
      ? ""
      : stripSensitiveSeoText(
          maskPublicAddressInMultilineText(
            sanitizePublicDetails(apt.details),
            apt.district,
            apt.address,
          ),
        ),
  } as Apartment;
};

/**
 * Rút gọn payload cho thẻ danh sách / "Xem thêm căn hộ" trên mobile:
 * loại bỏ `details`, `aiContent.description` Markdown dài, `searchKeywords`, `address`, `sourceCode`, `commission`, SĐT nội bộ
 * -> giảm ~75-85% dung lượng JSON truyền qua mạng di động và không lộ thông tin nội bộ ra HTML công khai.
 */
export const toApartmentCardPayload = (apt: Apartment): Apartment =>
  ({
    id: apt.id,
    publicNumber: apt.publicNumber,
    title:
      maskPublicAddressInText(apt.title, apt.district, apt.address) ||
      (apt.district ? `Căn hộ tại ${apt.district}` : "Căn hộ cho thuê"),
    category: normalizeApartmentCategory(apt.category),
    roomType: apt.roomType,
    district: apt.district,
    area: apt.area,
    price: apt.price,
    status: apt.status,
    submissionStatus: apt.submissionStatus,
    tags: Array.isArray(apt.tags) ? apt.tags : [],
    imageUrls: Array.isArray(apt.imageUrls) ? apt.imageUrls : [],
    deposit: apt.deposit,
    minimumLease: apt.minimumLease,
    availabilityCheckedAt: apt.availabilityCheckedAt,
    expectedAvailableDate: apt.expectedAvailableDate,
    manualUnconfirmed: apt.manualUnconfirmed,
    isFeatured: Boolean(apt.isFeatured),
    geo: toPublicApproximateGeo(apt),
    aiContent: apt.aiContent
      ? {
          seoTitle: cleanSeoTitle(
            maskPublicAddressInText(
              apt.aiContent.seoTitle,
              apt.district,
              apt.address,
            ),
            apt.district,
          ),
          highlights: Array.isArray(apt.aiContent.highlights)
            ? dedupeApartmentHighlights(
                apt.aiContent.highlights.map((h) =>
                  typeof h === "string"
                    ? maskPublicAddressInText(h, apt.district, apt.address)
                    : h,
                ),
                {
                  tags: apt.tags,
                  includeTagLabels: false,
                  maxItems: 6,
                },
              )
            : undefined,
        }
      : null,
    createdAt: apt.createdAt,
    updatedAt: apt.updatedAt,
  }) as Apartment;
