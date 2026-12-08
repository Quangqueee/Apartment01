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

/**
 * Rút gọn payload cho thẻ danh sách / "Xem thêm căn hộ" trên mobile:
 * loại bỏ `details`, `aiContent.description` Markdown dài, `searchKeywords`, `address`, SĐT nội bộ
 * -> giảm ~75-85% dung lượng JSON truyền qua mạng di động.
 */
export const toApartmentCardPayload = (apt: Apartment): Apartment =>
  ({
    id: apt.id,
    publicNumber: apt.publicNumber,
    title: apt.title,
    sourceCode: apt.sourceCode,
    category: normalizeApartmentCategory(apt.category),
    roomType: apt.roomType,
    district: apt.district,
    area: apt.area,
    price: apt.price,
    commission: apt.commission,
    status: apt.status,
    submissionStatus: apt.submissionStatus,
    tags: Array.isArray(apt.tags) ? apt.tags : [],
    imageUrls: Array.isArray(apt.imageUrls) ? apt.imageUrls : [],
    deposit: apt.deposit,
    minimumLease: apt.minimumLease,
    availabilityCheckedAt: apt.availabilityCheckedAt,
    manualUnconfirmed: apt.manualUnconfirmed,
    aiContent: apt.aiContent
      ? {
          seoTitle: apt.aiContent.seoTitle,
          highlights: Array.isArray(apt.aiContent.highlights)
            ? apt.aiContent.highlights.slice(0, 6)
            : undefined,
        }
      : null,
    createdAt: apt.createdAt,
    updatedAt: apt.updatedAt,
  }) as Apartment;
