import { sanitizePublicDetails } from "./ctv-share-kit";
import { getSafeInventorySheetUrl } from "./inventory-sheet";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  sanitizeDisplayAddressFromExact,
  stripSensitiveSeoText,
} from "./seo-content-cleaner";
import type { AiContent, Apartment, ShortTermApartment } from "./types";
import { generateSearchKeywords } from "./utils";

export const ROOT_PII_FORBIDDEN_FIELDS = [
  "address",
  "landlordPhoneNumber",
  "contactPhone",
  "sourceCode",
  "commission",
  "adminNotes",
  "inventorySheetUrl",
  "geo",
] as const;

export const SHORT_TERM_ROOT_PII_FORBIDDEN_FIELDS = [
  ...ROOT_PII_FORBIDDEN_FIELDS,
  "unitCode",
] as const;

const EXTRA_PUBLIC_OMITTED_FIELDS = [
  "actualLandlordPhone",
  "ownerPhone",
  "listingSummary",
  "seoTitle",
  "seoDescription",
  "highlights",
  "rawTitle",
] as const;

const APARTMENT_ROOT_OMIT_SET = new Set<string>([
  ...ROOT_PII_FORBIDDEN_FIELDS,
  ...EXTRA_PUBLIC_OMITTED_FIELDS,
]);

const SHORT_TERM_ROOT_OMIT_SET = new Set<string>([
  ...SHORT_TERM_ROOT_PII_FORBIDDEN_FIELDS,
  ...EXTRA_PUBLIC_OMITTED_FIELDS,
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Loại bỏ đệ quy mọi giá trị `undefined` khỏi plain object/array trước khi ghi Firestore,
 * đồng thời giữ nguyên các sentinel đặc biệt như `serverTimestamp()`, `deleteField()`, `Timestamp`, `Date`.
 */
export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      if (val === undefined) continue;
      out[key] = stripUndefinedDeep(val);
    }
    return out as T;
  }
  return value;
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function extractApartmentGeo(value: unknown): Apartment["geo"] | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.lat !== "number" ||
    !Number.isFinite(raw.lat) ||
    typeof raw.lng !== "number" ||
    !Number.isFinite(raw.lng)
  ) {
    return undefined;
  }
  return value as Apartment["geo"];
}

/**
 * Che địa chỉ chính xác trên văn bản nhiều dòng (Markdown heading/bullet)
 * mà không làm gãy cấu trúc xuống dòng `\n` hoặc dấu `- ` đầu dòng.
 */
export function maskPublicAddressInMultilineText(
  text?: string | null,
  district?: string | null,
  exactAddress?: string | null,
): string {
  const raw = String(text || "").replace(/\r\n/g, "\n");
  if (!raw.trim()) return "";

  return raw
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";

      const headingMatch = /^(#{1,4}\s+)(.+)$/.exec(trimmed);
      if (headingMatch) {
        const maskedHeading = maskPublicAddressInText(
          headingMatch[2],
          district,
          exactAddress,
        );
        return maskedHeading ? `${headingMatch[1]}${maskedHeading}` : "";
      }

      const bulletMatch = /^([-*•✓])\s+(.+)$/.exec(trimmed);
      if (bulletMatch) {
        const maskedBullet = maskPublicAddressInText(
          bulletMatch[2],
          district,
          exactAddress,
        );
        return maskedBullet ? `${bulletMatch[1]} ${maskedBullet}` : "";
      }

      return maskPublicAddressInText(trimmed, district, exactAddress);
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function toAiUpdatedAt(value: unknown): AiContent["updatedAt"] {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" || typeof value === "number") return value;
  if (
    typeof value === "object" &&
    "seconds" in value &&
    typeof (value as { seconds?: unknown }).seconds === "number" &&
    "nanoseconds" in value &&
    typeof (value as { nanoseconds?: unknown }).nanoseconds === "number"
  ) {
    return {
      seconds: (value as { seconds: number }).seconds,
      nanoseconds: (value as { nanoseconds: number }).nanoseconds,
    };
  }
  return null;
}

function sanitizeAiContentForPublic(
  rawAiContent: unknown,
  district: string,
  rawAddress: string,
  tags: string[],
): AiContent | null | undefined {
  if (rawAiContent === undefined) return undefined;
  if (rawAiContent === null || typeof rawAiContent !== "object") return null;

  const ai = rawAiContent as Record<string, unknown>;
  const seoTitle = cleanSeoTitle(
    maskPublicAddressInText(asString(ai.seoTitle), district, rawAddress),
    district,
  );
  const seoDescription = stripSensitiveSeoText(
    maskPublicAddressInText(asString(ai.seoDescription), district, rawAddress),
  );
  const description = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(asString(ai.description), district, rawAddress),
  );
  const highlights = dedupeApartmentHighlights(
    Array.isArray(ai.highlights)
      ? ai.highlights.map((h) =>
          typeof h === "string"
            ? maskPublicAddressInText(h, district, rawAddress)
            : h,
        )
      : [],
    { tags, includeTagLabels: false },
  );

  // Preserve & sanitize optional English SEO block so manual/AI EN content is not wiped on save.
  let sanitizedEn: AiContent["en"] | undefined;
  if (ai.en && typeof ai.en === "object" && !Array.isArray(ai.en)) {
    const en = ai.en as Record<string, unknown>;
    const enSeoTitle = stripSensitiveSeoText(
      maskPublicAddressInText(asString(en.seoTitle), district, rawAddress),
    );
    const enSeoDescription = stripSensitiveSeoText(
      maskPublicAddressInText(asString(en.seoDescription), district, rawAddress),
    );
    const enDescription = stripSensitiveSeoText(
      maskPublicAddressInMultilineText(asString(en.description), district, rawAddress),
    );
    const enHighlights = dedupeApartmentHighlights(
      Array.isArray(en.highlights)
        ? en.highlights.map((h) =>
            typeof h === "string"
              ? maskPublicAddressInText(h, district, rawAddress)
              : h,
          )
        : [],
      { tags, includeTagLabels: false },
    );
    if (enSeoTitle || enSeoDescription || enDescription || enHighlights.length > 0) {
      sanitizedEn = {
        seoTitle: enSeoTitle,
        seoDescription: enSeoDescription,
        description: enDescription,
        highlights: enHighlights,
        updatedAt: toAiUpdatedAt(en.updatedAt),
      };
    }
  }

  const seoSource =
    ai.seoSource === "ai" || ai.seoSource === "manual" || ai.seoSource === "mixed"
      ? ai.seoSource
      : undefined;
  const manuallyEdited =
    typeof ai.manuallyEdited === "boolean" ? ai.manuallyEdited : undefined;
  const manuallyEditedAt =
    ai.manuallyEditedAt !== undefined
      ? toAiUpdatedAt(ai.manuallyEditedAt)
      : undefined;

  return stripUndefinedDeep({
    seoTitle,
    seoDescription,
    description,
    highlights,
    updatedAt: toAiUpdatedAt(ai.updatedAt),
    ...(seoSource !== undefined ? { seoSource } : {}),
    ...(manuallyEdited !== undefined ? { manuallyEdited } : {}),
    ...(manuallyEditedAt !== undefined && manuallyEditedAt !== null
      ? { manuallyEditedAt }
      : {}),
    ...(sanitizedEn ? { en: sanitizedEn } : {}),
  });
}

export interface SplitApartmentWriteOptions {
  publicNumber?: number | null;
  updatedAt?: unknown;
}

export interface SplitApartmentWriteResult {
  publicDoc: Record<string, unknown>;
  contactDoc: Record<string, unknown>;
  staffDoc: Record<string, unknown>;
}

/**
 * Tách payload ghi căn hộ dài hạn thành:
 * - `publicDoc`: document gốc tại `apartments/{id}` (đã bỏ PII, làm sạch title/details/aiContent/searchKeywords)
 * - `contactDoc`: `apartments/{id}/private/contact` (address, SĐT, adminNotes, landlordId)
 * - `staffDoc`: `apartments/{id}/private/staff` (sourceCode, commission, details thô, rawTitle)
 */
export function splitApartmentWritePayload(
  input: Record<string, unknown>,
  options: SplitApartmentWriteOptions = {},
): SplitApartmentWriteResult {
  const district = asTrimmedString(input.district);
  const rawAddress = asTrimmedString(input.address);
  const rawTitle = asTrimmedString(input.title);
  const rawDetails = asString(input.details);
  const tags = Array.isArray(input.tags)
    ? input.tags.filter((t): t is string => typeof t === "string")
    : [];

  const publicTitle =
    maskPublicAddressInText(rawTitle, district, rawAddress) ||
    (district ? `Căn hộ tại ${district}` : "Căn hộ cho thuê");

  const sanitizedAiContent = sanitizeAiContentForPublic(
    input.aiContent,
    district,
    rawAddress,
    tags,
  );
  const sanitizedAiDescription =
    sanitizedAiContent && typeof sanitizedAiContent.description === "string"
      ? sanitizedAiContent.description
      : "";

  const publicDetails = sanitizedAiDescription
    ? ""
    : stripSensitiveSeoText(
        maskPublicAddressInMultilineText(
          sanitizePublicDetails(rawDetails),
          district,
          rawAddress,
        ),
      );

  const effectivePublicNumber =
    options.publicNumber !== undefined
      ? options.publicNumber
      : typeof input.publicNumber === "number"
        ? input.publicNumber
        : undefined;

  const paddedPublicNumber =
    typeof effectivePublicNumber === "number" &&
    Number.isSafeInteger(effectivePublicNumber) &&
    effectivePublicNumber > 0
      ? String(effectivePublicNumber).padStart(6, "0")
      : "";
  const publicCodeTokens = paddedPublicNumber
    ? `HR-${paddedPublicNumber} HR${paddedPublicNumber} ${effectivePublicNumber}`
    : "";

  const safeAddressForKeywords = sanitizeDisplayAddressFromExact(rawAddress);
  const publicSearchKeywords = Array.from(
    new Set([
      ...generateSearchKeywords(
        [
          publicTitle,
          safeAddressForKeywords,
          district,
          asTrimmedString(input.roomType),
          asTrimmedString(input.category),
          publicCodeTokens,
        ]
          .filter(Boolean)
          .join(" "),
      ),
      ...(paddedPublicNumber ? [`hr-${paddedPublicNumber}`] : []),
    ]),
  );

  const effectiveUpdatedAt =
    options.updatedAt !== undefined ? options.updatedAt : input.updatedAt;

  const publicDocRaw: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input)) {
    if (APARTMENT_ROOT_OMIT_SET.has(key) || val === undefined) continue;
    publicDocRaw[key] = val;
  }

  publicDocRaw.title = publicTitle;
  publicDocRaw.details = publicDetails;
  if (sanitizedAiContent !== undefined) {
    publicDocRaw.aiContent = sanitizedAiContent;
  }
  publicDocRaw.searchKeywords = publicSearchKeywords;
  if (effectiveUpdatedAt !== undefined) {
    publicDocRaw.updatedAt = effectiveUpdatedAt;
  }

  const contactDocRaw: Record<string, unknown> = {};
  const hasLandlordOwner =
    typeof input.landlordId === "string" && input.landlordId.trim().length > 0;
  if (input.address !== undefined) contactDocRaw.address = rawAddress;
  if (input.landlordPhoneNumber !== undefined) {
    contactDocRaw.landlordPhoneNumber = asTrimmedString(input.landlordPhoneNumber);
  }
  if (input.contactPhone !== undefined) {
    contactDocRaw.contactPhone = asTrimmedString(input.contactPhone);
  }
  if (input.adminNotes !== undefined) {
    contactDocRaw.adminNotes = asString(input.adminNotes);
  }
  if (!hasLandlordOwner && input.inventorySheetUrl !== undefined) {
    contactDocRaw.inventorySheetUrl =
      getSafeInventorySheetUrl(input.inventorySheetUrl) ?? "";
  }
  if (hasLandlordOwner) {
    contactDocRaw.landlordId = (input.landlordId as string).trim();
  }
  const normalizedGeo = extractApartmentGeo(input.geo);
  if (normalizedGeo !== undefined) {
    contactDocRaw.geo = normalizedGeo;
  }
  if (effectiveUpdatedAt !== undefined) {
    contactDocRaw.updatedAt = effectiveUpdatedAt;
  }

  const staffDocRaw: Record<string, unknown> = {};
  if (input.sourceCode !== undefined) {
    staffDocRaw.sourceCode = asTrimmedString(input.sourceCode);
  }
  if (input.commission !== undefined) {
    staffDocRaw.commission = input.commission ?? "";
  }
  if (input.details !== undefined) {
    staffDocRaw.details = rawDetails;
  }
  const sourceRawTitle =
    typeof input.rawTitle === "string"
      ? input.rawTitle.trim()
      : typeof input.title === "string"
        ? rawTitle
        : undefined;
  if (sourceRawTitle !== undefined) {
    staffDocRaw.rawTitle = sourceRawTitle;
  }
  if (effectiveUpdatedAt !== undefined) {
    staffDocRaw.updatedAt = effectiveUpdatedAt;
  }

  return {
    publicDoc: stripUndefinedDeep(publicDocRaw),
    contactDoc: stripUndefinedDeep(contactDocRaw),
    staffDoc: stripUndefinedDeep(staffDocRaw),
  };
}

/**
 * Hợp nhất dữ liệu công khai `apartments/{id}` với `/private/contact` và `/private/staff`.
 * Hỗ trợ fallback an toàn về các field legacy trên root trong giai đoạn chuyển tiếp trước backfill.
 */
export function mergeApartmentPrivateDocs<T extends Partial<Apartment>>(
  publicApt: T,
  contactData?: Record<string, unknown> | null,
  staffData?: Record<string, unknown> | null,
): T {
  const address =
    typeof contactData?.address === "string"
      ? contactData.address
      : typeof publicApt.address === "string"
        ? publicApt.address
        : "";

  const landlordPhoneNumber =
    typeof contactData?.landlordPhoneNumber === "string"
      ? contactData.landlordPhoneNumber
      : typeof publicApt.landlordPhoneNumber === "string"
        ? publicApt.landlordPhoneNumber
        : "";

  const contactPhone =
    typeof contactData?.contactPhone === "string"
      ? contactData.contactPhone
      : publicApt.contactPhone;

  const adminNotes =
    typeof contactData?.adminNotes === "string"
      ? contactData.adminNotes
      : publicApt.adminNotes;

  const hasLandlordOwner = Boolean(
    (typeof contactData?.landlordId === "string" && contactData.landlordId.trim()) ||
      (typeof publicApt.landlordId === "string" && publicApt.landlordId.trim()),
  );
  const inventorySheetUrl = hasLandlordOwner
    ? undefined
    : typeof contactData?.inventorySheetUrl === "string"
      ? (getSafeInventorySheetUrl(contactData.inventorySheetUrl) ?? "")
      : undefined;

  const sourceCode =
    typeof staffData?.sourceCode === "string"
      ? staffData.sourceCode
      : typeof publicApt.sourceCode === "string"
        ? publicApt.sourceCode
        : "";

  const commission =
    staffData?.commission !== undefined && staffData.commission !== null
      ? (staffData.commission as string | number)
      : publicApt.commission;

  const details =
    typeof staffData?.details === "string" && staffData.details.length > 0
      ? staffData.details
      : typeof publicApt.details === "string"
        ? publicApt.details
        : "";

  const title =
    typeof staffData?.rawTitle === "string" && staffData.rawTitle.trim()
      ? staffData.rawTitle.trim()
      : publicApt.title ?? "";

  const geo =
    extractApartmentGeo(contactData?.geo) ?? extractApartmentGeo(publicApt.geo);

  const merged: Record<string, unknown> = {
    ...publicApt,
    title,
    address,
    landlordPhoneNumber,
    sourceCode,
    details,
  };

  if (contactPhone !== undefined) merged.contactPhone = contactPhone;
  if (adminNotes !== undefined) merged.adminNotes = adminNotes;
  if (commission !== undefined) merged.commission = commission;
  if (inventorySheetUrl !== undefined) {
    merged.inventorySheetUrl = inventorySheetUrl;
  } else if ("inventorySheetUrl" in merged) {
    delete merged.inventorySheetUrl;
  }
  if (geo !== undefined) {
    merged.geo = geo;
  } else if ("geo" in merged) {
    delete merged.geo;
  }

  return merged as T;
}

/**
 * Tách payload ghi căn hộ ngắn hạn (`short_term_apartments/{id}`):
 * chuyển `unitCode` vào `/private/contact`, giữ `commission` ở `short_term_commissions/{id}`,
 * và làm sạch địa chỉ/PII khỏi document công khai.
 */
export function splitShortTermWritePayload(
  input: Record<string, unknown>,
  options: { updatedAt?: unknown } = {},
): SplitApartmentWriteResult {
  const district = asTrimmedString(input.district);
  const rawAddress = asTrimmedString(input.address);
  const rawTitle = asTrimmedString(input.title);
  const rawDetails = asString(input.details);
  const buildingName = asTrimmedString(input.buildingName);

  const publicTitle =
    maskPublicAddressInText(rawTitle, district, rawAddress) ||
    (district ? `Căn hộ ngắn hạn tại ${district}` : "Căn hộ ngắn hạn");

  const sanitizedAiContent = sanitizeAiContentForPublic(
    input.aiContent,
    district,
    rawAddress,
    [],
  );

  // Trang chi tiết ngắn hạn đọc trực tiếp `apartment.details`, nên luôn giữ bản đã làm sạch.
  const publicDetails = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(
      sanitizePublicDetails(rawDetails),
      district,
      rawAddress,
    ),
  );

  const publicSearchKeywords = generateSearchKeywords(
    [
      publicTitle,
      district,
      buildingName,
      asTrimmedString(input.roomType),
    ]
      .filter(Boolean)
      .join(" "),
  );

  const effectiveUpdatedAt =
    options.updatedAt !== undefined ? options.updatedAt : input.updatedAt;

  const publicDocRaw: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input)) {
    if (SHORT_TERM_ROOT_OMIT_SET.has(key) || val === undefined) continue;
    publicDocRaw[key] = val;
  }

  publicDocRaw.title = publicTitle;
  publicDocRaw.details = publicDetails;
  if (sanitizedAiContent !== undefined) {
    publicDocRaw.aiContent = sanitizedAiContent;
  }
  publicDocRaw.searchKeywords = publicSearchKeywords;
  if (effectiveUpdatedAt !== undefined) {
    publicDocRaw.updatedAt = effectiveUpdatedAt;
  }

  const contactDocRaw: Record<string, unknown> = {};
  if (input.address !== undefined) contactDocRaw.address = rawAddress;
  if (input.unitCode !== undefined) {
    contactDocRaw.unitCode = asTrimmedString(input.unitCode);
  }
  if (input.landlordPhoneNumber !== undefined) {
    contactDocRaw.landlordPhoneNumber = asTrimmedString(input.landlordPhoneNumber);
  }
  if (input.contactPhone !== undefined) {
    contactDocRaw.contactPhone = asTrimmedString(input.contactPhone);
  }
  if (input.adminNotes !== undefined) {
    contactDocRaw.adminNotes = asString(input.adminNotes);
  }
  if (typeof input.landlordId === "string" && input.landlordId.trim()) {
    contactDocRaw.landlordId = input.landlordId.trim();
  }
  if (effectiveUpdatedAt !== undefined) {
    contactDocRaw.updatedAt = effectiveUpdatedAt;
  }

  const staffDocRaw: Record<string, unknown> = {};
  if (input.sourceCode !== undefined) {
    staffDocRaw.sourceCode = asTrimmedString(input.sourceCode);
  }
  if (input.details !== undefined) {
    staffDocRaw.details = rawDetails;
  }
  const sourceRawTitle =
    typeof input.rawTitle === "string"
      ? input.rawTitle.trim()
      : typeof input.title === "string"
        ? rawTitle
        : undefined;
  if (sourceRawTitle !== undefined) {
    staffDocRaw.rawTitle = sourceRawTitle;
  }
  if (effectiveUpdatedAt !== undefined) {
    staffDocRaw.updatedAt = effectiveUpdatedAt;
  }

  return {
    publicDoc: stripUndefinedDeep(publicDocRaw),
    contactDoc: stripUndefinedDeep(contactDocRaw),
    staffDoc: stripUndefinedDeep(staffDocRaw),
  };
}

/**
 * Hợp nhất dữ liệu công khai `short_term_apartments/{id}` với `/private/contact` và `/private/staff`.
 */
export function mergeShortTermPrivateDocs<T extends Partial<ShortTermApartment>>(
  publicApt: T,
  contactData?: Record<string, unknown> | null,
  staffData?: Record<string, unknown> | null,
): T {
  const address =
    typeof contactData?.address === "string"
      ? contactData.address
      : typeof publicApt.address === "string"
        ? publicApt.address
        : "";

  const unitCode =
    typeof contactData?.unitCode === "string"
      ? contactData.unitCode
      : publicApt.unitCode;

  const landlordPhoneNumber =
    typeof contactData?.landlordPhoneNumber === "string"
      ? contactData.landlordPhoneNumber
      : publicApt.landlordPhoneNumber;

  const contactPhone =
    typeof contactData?.contactPhone === "string"
      ? contactData.contactPhone
      : publicApt.contactPhone;

  const adminNotes =
    typeof contactData?.adminNotes === "string"
      ? contactData.adminNotes
      : publicApt.adminNotes;

  const sourceCode =
    typeof staffData?.sourceCode === "string"
      ? staffData.sourceCode
      : typeof publicApt.sourceCode === "string"
        ? publicApt.sourceCode
        : "";

  const details =
    typeof staffData?.details === "string" && staffData.details.length > 0
      ? staffData.details
      : typeof publicApt.details === "string"
        ? publicApt.details
        : "";

  const title =
    typeof staffData?.rawTitle === "string" && staffData.rawTitle.trim()
      ? staffData.rawTitle.trim()
      : publicApt.title ?? "";

  const merged: Record<string, unknown> = {
    ...publicApt,
    title,
    address,
    sourceCode,
    details,
  };

  if (unitCode !== undefined) merged.unitCode = unitCode;
  if (landlordPhoneNumber !== undefined) merged.landlordPhoneNumber = landlordPhoneNumber;
  if (contactPhone !== undefined) merged.contactPhone = contactPhone;
  if (adminNotes !== undefined) merged.adminNotes = adminNotes;

  return merged as T;
}

export type PrivateDocSnapshotLike = {
  ref?: {
    parent?: {
      parent?: {
        id?: string;
        parent?: {
          id?: string;
        } | null;
      } | null;
    } | null;
  } | null;
};

/**
 * Trả về `apartmentId` cha nếu document từ `collectionGroup("private")` thuộc đúng collection gốc mong muốn
 * (`"apartments"` hoặc `"short_term_apartments"`), tránh đụng độ chéo giữa 2 collection.
 */
export function getPrivateParentApartmentId(
  docSnap: PrivateDocSnapshotLike,
  expectedCollection: "apartments" | "short_term_apartments" = "apartments",
): string | null {
  const parentDoc = docSnap?.ref?.parent?.parent;
  if (!parentDoc?.id) return null;
  if (parentDoc.parent?.id !== expectedCollection) return null;
  return parentDoc.id;
}

export function isRootApartmentParent(
  docSnap: PrivateDocSnapshotLike,
  expectedCollection: "apartments" | "short_term_apartments" = "apartments",
): boolean {
  return getPrivateParentApartmentId(docSnap, expectedCollection) !== null;
}
