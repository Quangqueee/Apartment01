import { maskPublicAddressInMultilineText } from "./apartment-pii";
import { normalizeApartmentCategory } from "./constants";
import { sanitizePublicDetails } from "./ctv-share-kit";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  stripSensitiveSeoText,
} from "./seo-content-cleaner";
import { toServerPublicApproximateGeo } from "./public-geo-server";
import type { Apartment } from "./types";

export { toApartment } from "./apartment-doc-mapper";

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
    inventorySheetUrl: _inventorySheetUrl,
    sourceCode: _sourceCode,
    commission: _commission,
    searchKeywords: _searchKeywords,
    ownerAdminId: _ownerAdminId,
    landlordId: _landlordId,
    syncMeta: _syncMeta,
    listingSummary: _listingSummary,
    actualLandlordPhone: _actualLandlordPhone,
    ownerPhone: _ownerPhone,
    rawTitle: _rawTitle,
    seoTitle: _seoTitle,
    seoDescription: _seoDescription,
    highlights: _highlights,
    unitCode: _unitCode,
    geo: _rawGeo,
    ...rest
  } = apt as Apartment & {
    actualLandlordPhone?: unknown;
    ownerPhone?: unknown;
    rawTitle?: unknown;
    seoTitle?: unknown;
    seoDescription?: unknown;
    highlights?: unknown;
    unitCode?: unknown;
  };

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

  const sanitizeEnContent = (
    en: NonNullable<Apartment["aiContent"]>["en"],
  ) => {
    if (!en) return null;
    const seoTitle = stripSensitiveSeoText(
      maskPublicAddressInText(en.seoTitle || "", apt.district, apt.address),
    );
    const seoDescription = stripSensitiveSeoText(
      maskPublicAddressInText(en.seoDescription || "", apt.district, apt.address),
    );
    const description = stripSensitiveSeoText(
      maskPublicAddressInMultilineText(
        en.description || "",
        apt.district,
        apt.address,
      ),
    );
    const highlights = dedupeApartmentHighlights(
      Array.isArray(en.highlights)
        ? en.highlights.map((h) =>
            typeof h === "string"
              ? maskPublicAddressInText(h, apt.district, apt.address)
              : h,
          )
        : [],
      { tags: apt.tags, includeTagLabels: false },
    );
    if (!seoTitle && !seoDescription && !description && highlights.length === 0) {
      return null;
    }
    return {
      seoTitle,
      seoDescription,
      description,
      highlights,
      updatedAt: en.updatedAt ?? null,
    };
  };

  const sanitizedEn = apt.aiContent?.en
    ? sanitizeEnContent(apt.aiContent.en)
    : null;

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
        ...(sanitizedEn ? { en: sanitizedEn } : {}),
      }
    : null;

  return {
    ...rest,
    title: publicTitle,
    category: normalizeApartmentCategory(apt.category),
    geo: toServerPublicApproximateGeo(apt),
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
 * loại bỏ `details`, `aiContent.description` Markdown dài, `searchKeywords`, `address`, `sourceCode`, `commission`, `geo`, SĐT nội bộ
 * -> giảm ~75-85% dung lượng JSON truyền qua mạng di động và không lộ thông tin nội bộ hay tọa độ ra HTML công khai.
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
          ...(apt.aiContent.en?.seoTitle || apt.aiContent.en?.highlights?.length
            ? {
                en: {
                  seoTitle: stripSensitiveSeoText(
                    maskPublicAddressInText(
                      apt.aiContent.en.seoTitle || "",
                      apt.district,
                      apt.address,
                    ),
                  ),
                  highlights: Array.isArray(apt.aiContent.en.highlights)
                    ? dedupeApartmentHighlights(
                        apt.aiContent.en.highlights.map((h) =>
                          typeof h === "string"
                            ? maskPublicAddressInText(
                                h,
                                apt.district,
                                apt.address,
                              )
                            : h,
                        ),
                        {
                          tags: apt.tags,
                          includeTagLabels: false,
                          maxItems: 6,
                        },
                      )
                    : undefined,
                },
              }
            : {}),
        }
      : null,
    createdAt: apt.createdAt,
    updatedAt: apt.updatedAt,
  }) as Apartment;
