"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getStorage, ref, deleteObject } from "firebase/storage";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/firebase/admin-init";
import {
  maskPublicAddressInMultilineText,
  splitApartmentWritePayload,
} from "@/lib/apartment-pii";
import {
  getFullApartmentServer,
  hydrateApartmentsWithPrivateServer,
} from "@/lib/apartment-pii-server";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";
import { generateSearchKeywords } from "@/lib/utils";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import {
  getApartments,
  getCachedHomeApartmentsPage,
  getCachedLoadMoreApartments,
  addFavorite,
  removeFavorite,
  isApartmentFavorited,
  updateUserProfile as updateUserProfileInDb,
} from "@/lib/data";
import { toApartmentCardPayload } from "@/lib/apartment-mapper";
import {
  generateListingSummary,
  generateListingSummariesBatch,
  type AiSummaryResponse,
} from "@/ai/flows/generate-listing-summary";
import { firebaseApp } from "@/firebase/server-init";
import { Apartment } from "@/lib/types";
import { Timestamp, doc, setDoc, collection, getDocs, updateDoc, writeBatch } from "firebase/firestore";
import { ADMIN_PATH, MAX_APARTMENT_IMAGES } from "@/lib/constants";
import { firestore } from "@/firebase/server-init";

// Initialize Firebase Storage
const storage = getStorage(firebaseApp);

const imageUrlsSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1)
      .refine(
        (url) => !url.startsWith("blob:") && !url.startsWith("data:"),
        "Ảnh chưa được tải lên máy chủ.",
      ),
  )
  .min(1, "At least one image is required.")
  .max(
    MAX_APARTMENT_IMAGES,
    `You can upload a maximum of ${MAX_APARTMENT_IMAGES} images.`,
  );

const highlightsSchema = z.preprocess((value) => {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (typeof value === "string") {
    return value
      .split("\n")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}, z.array(z.string()));

const apartmentBaseSchema = z.object({
  title: z.string().min(5),
  sourceCode: z.string().min(1),
  roomType: z.enum([
    "studio",
    "1n1k",
    "2n1k",
    "3n1k",
    "4n1k",
    "duplex",
    "penthouse",
    "other",
  ]),
  district: z.string().min(1),
  area: z.coerce.number().min(1, "Area must be greater than 0."),
  price: z.coerce.number().min(0),
  commission: z.string().optional(),
  details: z.string().min(20),
  address: z.string().min(1),
  landlordPhoneNumber: z.string().min(1, "Landlord phone number is required."),
  status: z.enum(["available", "rented"]).optional().default("available"),
  tags: z.array(z.enum(["pet_friendly", "lake_view"])).optional().default([]),
  
  aiContent: z.object({
    seoTitle: z.string().optional(),
    seoDescription: z.string().optional(),
    description: z.string().optional(),
    highlights: highlightsSchema,
  }).nullable().optional(),
});

const apartmentActionSchema = apartmentBaseSchema.extend({
  imageUrlsJson: z.string().min(2, "Image payload is required."),
});

function flattenImageUrls(value: unknown): string[] {
  const flatImageUrls: string[] = [];
  const visitValue = (currentValue: unknown) => {
    if (Array.isArray(currentValue)) {
      currentValue.forEach(visitValue);
      return;
    }
    if (typeof currentValue !== "string") return;
    const normalizedValue = currentValue.trim();
    if (normalizedValue.length > 0) flatImageUrls.push(normalizedValue);
  };
  visitValue(value);
  return flatImageUrls;
}

function parseImageUrlsJson(
  imageUrlsJson: string,
): z.SafeParseReturnType<unknown, string[]> {
  try {
    const parsedValue: unknown = JSON.parse(imageUrlsJson);
    return imageUrlsSchema.safeParse(flattenImageUrls(parsedValue));
  } catch (error) {
    console.error("Dữ liệu JSON của ảnh không hợp lệ:", error);
    return {
      success: false,
      error: new z.ZodError([
        {
          code: "custom",
          path: ["imageUrlsJson"],
          message: "Dữ liệu ảnh không hợp lệ.",
        },
      ]),
    };
  }
}

async function uploadAndCleanupImages(currentImageUrls: string[], existingImageUrls: string[] | undefined): Promise<string[]> {
  const newImageUrls: string[] = [];

  for (const url of currentImageUrls) {
    if (url.startsWith('data:')) {
      // P0 storage: path phải là apartments/{request.auth.uid}/...
      // Server Action này không có request.auth.uid — không đoán uid.
      throw new Error(
        "Server Action không có request.auth.uid nên không upload được ảnh theo P0. Hãy upload từ form client (apartments/{uid}/{ts}-{id}.jpg).",
      );
    } else {
      newImageUrls.push(url);
    }
  }

  if (existingImageUrls) {
    const urlsToDelete = existingImageUrls.filter((url) => !newImageUrls.includes(url));
    await Promise.all(
      urlsToDelete.map(async (url) => {
        try {
          const imageRef = ref(storage, url);
          await deleteObject(imageRef);
        } catch (error: any) {
          if (error.code !== 'storage/object-not-found') {
            console.error(`Failed to delete old image: ${url}`, error);
          }
        }
      })
    );
  }
  return newImageUrls;
}

export async function createOrUpdateApartmentAction(
  id: string | undefined,
  values: z.infer<typeof apartmentActionSchema>
) {
  const validatedFields = apartmentActionSchema.safeParse(values);

  if (!validatedFields.success) {
    const errorIssues = validatedFields.error.issues;
    const errorMessage = errorIssues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    return { error: `Invalid fields! ${errorMessage}` };
  }

  const parsedImageUrls = parseImageUrlsJson(validatedFields.data.imageUrlsJson);
  if (!parsedImageUrls.success) {
    const errorMessage = parsedImageUrls.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    return { error: `Invalid fields! ${errorMessage}` };
  }

  const { imageUrlsJson: _imageUrlsJson, aiContent, ...data } = validatedFields.data;
  let apartmentId = id;

  try {
    let existingApartment: Apartment | null = null;
    let existingImageUrls: string[] | undefined = undefined;

    if (apartmentId) {
      existingApartment = await getFullApartmentServer(apartmentId);
      existingImageUrls = existingApartment?.imageUrls;
    }

    const finalImageUrls = await uploadAndCleanupImages(parsedImageUrls.data, existingImageUrls);
    const nowTs = FieldValue.serverTimestamp();
    const batch = adminDb.batch();

    if (apartmentId) {
      const { publicDoc, contactDoc, staffDoc } = splitApartmentWritePayload(
        {
          ...data,
          aiContent: aiContent || null,
          imageUrls: finalImageUrls,
        },
        {
          publicNumber: existingApartment?.publicNumber ?? null,
          updatedAt: nowTs,
        },
      );
      const aptRef = adminDb.doc(`apartments/${apartmentId}`);
      batch.set(
        aptRef,
        {
          ...publicDoc,
          address: FieldValue.delete(),
          landlordPhoneNumber: FieldValue.delete(),
          contactPhone: FieldValue.delete(),
          sourceCode: FieldValue.delete(),
          commission: FieldValue.delete(),
          adminNotes: FieldValue.delete(),
          listingSummary: FieldValue.delete(),
          actualLandlordPhone: FieldValue.delete(),
          ownerPhone: FieldValue.delete(),
        },
        { merge: true },
      );
      batch.set(adminDb.doc(`apartments/${apartmentId}/private/contact`), contactDoc, { merge: true });
      batch.set(adminDb.doc(`apartments/${apartmentId}/private/staff`), staffDoc, { merge: true });
      await batch.commit();
    } else {
      const newRef = adminDb.collection("apartments").doc();
      apartmentId = newRef.id;
      const { publicDoc, contactDoc, staffDoc } = splitApartmentWritePayload(
        {
          ...data,
          aiContent: aiContent || null,
          imageUrls: finalImageUrls,
          submissionStatus: "published",
          createdAt: nowTs,
        },
        { updatedAt: nowTs },
      );
      batch.create(newRef, publicDoc);
      batch.set(adminDb.doc(`apartments/${apartmentId}/private/contact`), contactDoc);
      batch.set(adminDb.doc(`apartments/${apartmentId}/private/staff`), staffDoc);
      await batch.commit();
    }
  } catch (error) {
    console.error("Database error:", error);
    return { error: "Database error. Failed to save apartment." };
  }

  await revalidateApartmentListings(apartmentId);
  return { success: true };
}

export async function deleteApartmentAction(id: string) {
  if (!id) return { error: "ID is required" };
  try {
    const apartment = await getFullApartmentServer(id);
    if (apartment && apartment.imageUrls.length > 0) {
      await Promise.all(apartment.imageUrls.map(async (url) => {
        try {
          const imageRef = ref(storage, url);
          await deleteObject(imageRef);
        } catch (error: any) {
          if (error.code !== 'storage/object-not-found') {
            console.error(`Failed to delete image: ${url}`, error);
          }
        }
      }));
    }
    await Promise.all([
      adminDb.doc(`apartments/${id}/private/contact`).delete().catch(() => {}),
      adminDb.doc(`apartments/${id}/private/staff`).delete().catch(() => {}),
    ]);
    await adminDb.doc(`apartments/${id}`).delete();
    await revalidateApartmentListings(id);
    return { success: true };
  } catch (error) {
    console.error("Database error on delete:", error);
    return { error: "Database error. Failed to delete apartment." };
  }
}

/** Chỉ revalidate cache Next (local + production khi có REVALIDATE_SECRET). Ghi Firestore phải làm trên client đã login. */
export async function revalidateApartmentCacheAction(
  apartmentIds?: string | string[],
) {
  await revalidateApartmentListings(apartmentIds);
  return { success: true };
}

const generateSummarySchema = z.object({
  title: z.string(),
  roomType: z.string(),
  district: z.string(),
  address: z.string().optional(),
  price: z.number(),
  area: z.number().optional(),
  detailedInformation: z.string().optional(),
  customPrompt: z.string().max(1000).optional(),
  category: z.string().optional(),
  tags: z.array(z.string()).optional(),
  electricityFee: z.string().optional(),
  waterFee: z.string().optional(),
  internetFee: z.string().optional(),
  serviceFees: z.string().optional(),
  deposit: z.string().optional(),
  minimumLease: z.string().optional(),
});

export async function generateSummaryAction(
  input: z.infer<typeof generateSummarySchema>
) {
  const validatedInput = generateSummarySchema.safeParse(input);
  if (!validatedInput.success) return { error: "Invalid input for summary generation." };

  try {
    const result = await generateListingSummary({
      title: validatedInput.data.title,
      roomType: validatedInput.data.roomType,
      district: validatedInput.data.district,
      address: validatedInput.data.address || "",
      price: validatedInput.data.price,
      area: validatedInput.data.area || 0,
      detailedInformation: validatedInput.data.detailedInformation || "",
      customPrompt: validatedInput.data.customPrompt || "",
      category: validatedInput.data.category,
      tags: validatedInput.data.tags,
      electricityFee: validatedInput.data.electricityFee,
      waterFee: validatedInput.data.waterFee,
      internetFee: validatedInput.data.internetFee,
      serviceFees: validatedInput.data.serviceFees,
      deposit: validatedInput.data.deposit,
      minimumLease: validatedInput.data.minimumLease,
    });
    
    return {
      description: result.description, 
      seoTitle: result.seoTitle,
      seoDescription: result.seoDescription,
      highlights: result.highlights
    };
  } catch (error) {
    console.error("AI summary generation failed:", error);
    return { error: "Failed to generate summary from AI." };
  }
}

const generateSummariesBatchSchema = z
  .array(generateSummarySchema.extend({ id: z.string().min(1) }))
  .min(1)
  .max(15);

export async function generateSummariesBatchAction(
  items: z.infer<typeof generateSummariesBatchSchema>
): Promise<{
  results: Record<string, AiSummaryResponse>;
  errors: Record<string, string>;
  error?: string;
}> {
  const validated = generateSummariesBatchSchema.safeParse(items);
  if (!validated.success) {
    return { results: {}, errors: {}, error: "Invalid batch input for AI summary generation." };
  }

  try {
    const batchItems = validated.data.map((item) => ({
      id: item.id,
      title: item.title,
      roomType: item.roomType,
      district: item.district,
      address: item.address || "",
      price: item.price,
      area: item.area || 0,
      detailedInformation: item.detailedInformation || "",
      customPrompt: item.customPrompt || "",
      category: item.category,
      tags: item.tags,
      electricityFee: item.electricityFee,
      waterFee: item.waterFee,
      internetFee: item.internetFee,
      serviceFees: item.serviceFees,
      deposit: item.deposit,
      minimumLease: item.minimumLease,
    }));

    return await generateListingSummariesBatch(batchItems, { useCache: true });
  } catch (error) {
    console.error("AI batch summary generation failed:", error);
    return {
      results: {},
      errors: {},
      error: "Failed to generate batch summaries from AI.",
    };
  }
}

export async function fetchApartmentsAction(options: {
  query?: string;
  district?: string;
  category?: string;
  priceRange?: string;
  roomType?: string;
  availability?: string;
  tags?: string;
  page?: number;
  limit?: number;
  sortBy?: string;
  cursor?: string;
  skipCount?: boolean;
  totalHint?: number;
}) {
  try {
    const page = options.page ?? 1;
    const pageSize = options.limit ?? 12;
    const isHomeDefault =
      !options.query &&
      !options.district &&
      !options.category &&
      !options.priceRange &&
      !options.roomType &&
      !options.availability &&
      !options.tags &&
      (!options.sortBy || options.sortBy === "newest");

    let result;
    if (options.cursor && options.skipCount !== false) {
      // Đường nhanh O(1) có cache server + rút gọn payload cho nút "Xem thêm căn hộ" (kể cả trang chủ & lọc)
      result = await getCachedLoadMoreApartments(
        (options.query || "").trim(),
        (options.district || "").trim(),
        (options.priceRange || "").trim(),
        (options.roomType || "").trim(),
        page,
        pageSize,
        options.sortBy || "newest",
        options.cursor.trim(),
        (options.category || "").trim(),
        (options.availability || "").trim(),
        (options.tags || "").trim(),
      );
    } else if (isHomeDefault && !options.cursor && page > 1) {
      const homePage = await getCachedHomeApartmentsPage(page, pageSize);
      result = {
        ...homePage,
        apartments: homePage.apartments.map(toApartmentCardPayload),
      };
    } else {
      const raw = await getApartments({
        query: options.query,
        district: options.district,
        category: options.category,
        priceRange: options.priceRange,
        roomType: options.roomType,
        availability: options.availability,
        tags: options.tags,
        page,
        limit: pageSize,
        sortBy: options.sortBy,
        cursor: options.cursor,
        skipCount: options.skipCount,
        totalHint: options.totalHint,
      });
      result = {
        ...raw,
        apartments: raw.apartments.map(toApartmentCardPayload),
      };
    }

    const totalResults =
      result.totalResults > 0
        ? result.totalResults
        : (options.totalHint ?? result.totalResults);
    const { apartments, nextCursor } = result;

    return JSON.parse(
      JSON.stringify({ apartments, totalResults, nextCursor }),
    ) as {
      apartments: Apartment[];
      totalResults: number;
      nextCursor: string | null;
    };
  } catch (error) {
    console.error("Lỗi khi tải danh sách căn hộ:", error);
    return {
      apartments: [] as Apartment[],
      totalResults: 0,
      nextCursor: null,
      error: "Không tải được danh sách căn hộ. Vui lòng thử lại.",
    };
  }
}

export async function toggleFavoriteAction({
  userId,
  apartmentId,
  isFavorited
}: {
  userId: string;
  apartmentId: string;
  isFavorited?: boolean;
}) {
  if (!userId) return { error: "User not authenticated." };
  if (!apartmentId) return { error: "Apartment ID missing." };

  try {
    await createUserDocument(userId, "");
    const isCurrentlyFavorited = await isApartmentFavorited(userId, apartmentId);

    if (isCurrentlyFavorited) {
      try {
        await removeFavorite(userId, apartmentId);
      } catch (removeError: any) {
        if (removeError.code === 'not-found' || removeError.code === 5 || removeError.message?.includes('NOT_FOUND')) {
          console.warn(`[Favorite] Document already missing, ignoring error.`);
        } else {
          throw removeError;
        }
      }
    } else {
      try {
        await addFavorite(userId, apartmentId);
      } catch (addError: any) {
        console.error("Add favorite error:", addError);
        throw addError;
      }
    }
    return { success: true, isFavorited: !isCurrentlyFavorited };
  } catch (error) {
    console.error("Toggle favorite CRITICAL error:", error);
    return { error: "Failed to update favorite status." };
  }
}

export async function checkFavoriteStatusAction(userId: string, apartmentId: string) {
  if (!userId) return { isFavorited: false };
  try {
    const isFavorited = await isApartmentFavorited(userId, apartmentId);
    return { isFavorited };
  } catch (error) {
    console.error("Check favorite status error:", error);
    return { isFavorited: false };
  }
}

export async function createUserDocument(userId: string, email: string) {
  if (!userId) return;
  try {
    const userRef = doc(firestore, "users", userId);
    await setDoc(userRef, { email: email, createdAt: Timestamp.now() }, { merge: true });
  } catch (error) {
    console.error("Failed to create user document:", error);
  }
}

const profileFormSchema = z.object({
  displayName: z.string().optional(),
  phoneNumber: z.string().optional(),
  address: z.string().optional(),
});

export async function updateUserProfileAction(userId: string, values: z.infer<typeof profileFormSchema>) {
  if (!userId) return { error: "User not authenticated." };
  const validatedFields = profileFormSchema.safeParse(values);
  if (!validatedFields.success) return { error: "Invalid data provided." };

  try {
    await updateUserProfileInDb(userId, validatedFields.data);
    revalidatePath('/profile');
    return { success: true };
  } catch (error) {
    console.error("Failed to update user profile:", error);
    return { error: "An error occurred while updating the profile." };
  }
}

export async function getUnmigratedApartmentsAction() {
  try {
    const querySnapshot = await adminDb.collection("apartments").get();
    const unmigrated: { id: string; textToSearch: string }[] = [];

    for (const docSnap of querySnapshot.docs) {
      const data = docSnap.data();
      if (!data.searchKeywords || data.searchKeywords.length === 0) {
        const district = typeof data.district === "string" ? data.district.trim() : "";
        const publicTitle = maskPublicAddressInText(
          typeof data.title === "string" ? data.title : "",
          district,
          typeof data.address === "string" ? data.address : "",
        );
        const pubNum = data.publicNumber;
        const publicCodeTokens =
          typeof pubNum === "number" && Number.isSafeInteger(pubNum) && pubNum > 0
            ? `HR-${String(pubNum).padStart(6, "0")} HR${String(pubNum).padStart(6, "0")} ${pubNum}`
            : "";
        unmigrated.push({
          id: docSnap.id,
          textToSearch: [
            publicTitle,
            district,
            typeof data.roomType === "string" ? data.roomType.trim() : "",
            typeof data.category === "string" ? data.category.trim() : "",
            publicCodeTokens,
          ]
            .filter(Boolean)
            .join(" ")
            .trim(),
        });
      }
    }
    return JSON.parse(JSON.stringify({ success: true, data: unmigrated }));
  } catch (error) {
    console.error("Lỗi khi kiểm tra dữ liệu:", error);
    return { error: "Không thể lấy danh sách đồng bộ." };
  }
}

export async function migrateApartmentsBatchAction(batch: { id: string; textToSearch: string }[]) {
  try {
    const adminBatch = adminDb.batch();
    for (const item of batch) {
      const searchKeywords = generateSearchKeywords(item.textToSearch);
      adminBatch.update(adminDb.doc(`apartments/${item.id}`), { searchKeywords });
    }
    if (batch.length > 0) {
      await adminBatch.commit();
    }
    return { success: true };
  } catch (error) {
    console.error("Lỗi khi đồng bộ Batch:", error);
    return { error: "Lỗi đồng bộ lô dữ liệu." };
  }
}

// =========================================================================
// 🚀 LOGIC KIỂM TRA MIGRATION & GỌI AI
// =========================================================================

export async function getUnmigratedAiApartmentsAction() {
  try {
    const querySnapshot = await adminDb.collection("apartments").get();
    const needsAiSnaps = querySnapshot.docs.filter((docSnap) => {
      const data = docSnap.data();
      const hasAiContent = data.aiContent && data.aiContent.description;
      const hasLegacyRootData = !!data.listingSummary || !!data.seoTitle || !!data.seoDescription;
      return !hasAiContent || hasLegacyRootData;
    });
    const rawById = new Map(needsAiSnaps.map((d) => [d.id, d.data()]));
    const hydrated = await hydrateApartmentsWithPrivateServer(needsAiSnaps);
    const unmigrated: { id: string; aptData: any }[] = hydrated.map((apt) => {
      const raw = rawById.get(apt.id) || {};
      return {
        id: apt.id,
        aptData: {
          ...raw,
          ...apt,
          title: apt.title || "Căn hộ cho thuê",
          roomType: apt.roomType || "studio",
          district: apt.district || "Hà Nội",
          address: apt.address || "",
          price: apt.price || 0,
          area: apt.area || 0,
          detailedInformation: apt.details || "",
        },
      };
    });

    return JSON.parse(JSON.stringify({ success: true, data: unmigrated }));
  } catch (error) {
    console.error("Lỗi khi quét danh sách căn hộ cho AI:", error);
    return { error: "Không thể lấy danh sách căn hộ chưa tối ưu AI." };
  }
}

export async function migrateAiApartmentsBatchAction(
  batch: { id: string; aptData: any }[]
): Promise<{ success: boolean; error?: string }> {
  const failedIds: string[] = [];
  const legacyEntries: Array<{ id: string; data: any }> = [];
  const aiTargets: Array<{
    id: string;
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
  }> = [];
  const metaById = new Map<string, { district: string; address: string; tags: string[] }>();

  for (const item of batch) {
    const data = item.aptData;
    const district = typeof data.district === "string" ? data.district : "Hà Nội";
    const address = typeof data.address === "string" ? data.address : "";
    const tags = Array.isArray(data.tags) ? data.tags : [];
    metaById.set(item.id, { district, address, tags });

    if (data.listingSummary || data.seoTitle || data.seoDescription) {
      legacyEntries.push({ id: item.id, data });
    } else {
      aiTargets.push({
        id: item.id,
        title: data.title || "Căn hộ cho thuê",
        roomType: data.roomType || "studio",
        district,
        address: data.title ? "" : address,
        price: Number(data.price) || 0,
        area: Number(data.area) || 0,
        detailedInformation: data.detailedInformation || data.details || "",
        category: data.category,
        tags,
        electricityFee: data.electricityFee,
        waterFee: data.waterFee,
        internetFee: data.internetFee,
        serviceFees: data.serviceFees,
        deposit: data.deposit,
        minimumLease: data.minimumLease,
      });
    }
  }

  const aiResultMap = aiTargets.length
    ? await generateListingSummariesBatch(aiTargets, { useCache: true })
    : { results: {}, errors: {} };

  for (const [id] of Object.entries(aiResultMap.errors)) {
    failedIds.push(id);
  }

  try {
    const adminBatch = adminDb.batch();
    const nowTs = FieldValue.serverTimestamp();
    let writeCount = 0;

    for (const { id, data } of legacyEntries) {
      const meta = metaById.get(id) || { district: "", address: "", tags: [] };
      const parsedHighlights: string[] = Array.isArray(data.highlights)
        ? data.highlights
        : typeof data.highlights === "string"
          ? data.highlights.split("\n").filter((h: string) => h.trim() !== "")
          : [];
      adminBatch.update(adminDb.doc(`apartments/${id}`), {
        aiContent: {
          seoTitle: cleanSeoTitle(
            maskPublicAddressInText(data.seoTitle || data.title || "", meta.district, meta.address),
            meta.district,
          ),
          seoDescription: stripSensitiveSeoText(
            maskPublicAddressInText(data.seoDescription || "", meta.district, meta.address),
          ),
          description: stripSensitiveSeoText(
            maskPublicAddressInMultilineText(data.listingSummary || "", meta.district, meta.address),
          ),
          highlights: dedupeApartmentHighlights(parsedHighlights, {
            tags: meta.tags,
            includeTagLabels: false,
          }),
          updatedAt: nowTs,
        },
        listingSummary: FieldValue.delete(),
        seoTitle: FieldValue.delete(),
        seoDescription: FieldValue.delete(),
        highlights: FieldValue.delete(),
      });
      writeCount += 1;
    }

    for (const target of aiTargets) {
      const aiResult = aiResultMap.results[target.id];
      if (!aiResult) continue;
      const meta = metaById.get(target.id) || { district: target.district, address: "", tags: [] };
      adminBatch.update(adminDb.doc(`apartments/${target.id}`), {
        aiContent: {
          seoTitle: cleanSeoTitle(
            maskPublicAddressInText(aiResult.seoTitle || "", meta.district, meta.address),
            meta.district,
          ),
          seoDescription: stripSensitiveSeoText(
            maskPublicAddressInText(aiResult.seoDescription || "", meta.district, meta.address),
          ),
          description: stripSensitiveSeoText(
            maskPublicAddressInMultilineText(aiResult.description || "", meta.district, meta.address),
          ),
          highlights: dedupeApartmentHighlights(aiResult.highlights || [], {
            tags: meta.tags,
            includeTagLabels: false,
          }),
          updatedAt: nowTs,
        },
      });
      writeCount += 1;
    }

    if (writeCount > 0) {
      await adminBatch.commit();
    }
  } catch (error) {
    console.error("Lỗi khi ghi batch AI migration:", error);
    return {
      success: false,
      error: "Không thể lưu dữ liệu AI hàng loạt.",
    };
  }

  if (failedIds.length > 0) {
    return {
      success: false,
      error: `Có ${failedIds.length} căn hộ xử lý thất bại: ${failedIds.join(", ")}`,
    };
  }
  return { success: true };
}

// =========================================================================

export async function pushApartmentAction(id: string) {
  if (!id) return { error: "ID is required" };
  try {
    const docRef = doc(firestore, "apartments", id);
    await updateDoc(docRef, { updatedAt: Timestamp.now(), createdAt: Timestamp.now() });
    await revalidateApartmentListings(id);
    return { success: true };
  } catch (error) {
    console.error("Database error on push:", error);
    return { error: "Database error. Failed to push apartment." };
  }
}

export async function pushApartmentsBatchAction(ids: string[]) {
  if (!ids?.length) return { error: "Chưa chọn căn hộ nào." };
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  if (uniqueIds.length === 0) return { error: "Chưa chọn căn hộ nào." };
  if (uniqueIds.length > 500) return { error: "Tối đa 500 căn hộ mỗi lần đẩy." };

  try {
    const now = Date.now();
    const CHUNK = 450;
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const chunk = uniqueIds.slice(i, i + CHUNK);
      const batch = writeBatch(firestore);
      chunk.forEach((id, chunkIndex) => {
        const globalIndex = i + chunkIndex;
        const ts = Timestamp.fromMillis(now + (uniqueIds.length - globalIndex));
        batch.update(doc(firestore, "apartments", id), {
          updatedAt: ts,
          createdAt: ts,
        });
      });
      await batch.commit();
    }
    await revalidateApartmentListings();
    return { success: true, pushedCount: uniqueIds.length };
  } catch (error) {
    console.error("Database error on batch push:", error);
    return { error: "Không thể đẩy hàng loạt căn hộ." };
  }
}

export async function backfillSubmissionStatusAction() {
  try {
    const apartmentsCol = collection(firestore, "apartments");
    const querySnapshot = await getDocs(apartmentsCol);
    const toBackfill = querySnapshot.docs.filter((docSnap) => !docSnap.data().submissionStatus);

    await Promise.all(
      toBackfill.map((docSnap) =>
        updateDoc(doc(firestore, "apartments", docSnap.id), { submissionStatus: "published" })
      )
    );
    if (toBackfill.length > 0) await revalidateApartmentListings();
    return { success: true, updatedCount: toBackfill.length };
  } catch (error) {
    console.error("Lỗi khi backfill submissionStatus:", error);
    return { error: "Không thể backfill trạng thái tin đăng." };
  }
}
