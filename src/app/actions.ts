"use server";

import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import {
  loadPublicApartmentsIndex,
  patchCachedApartmentsByIdsFromFirestore,
  syncApartmentsIndexNow,
} from "@/lib/apartment-snapshot";
import {
  VALID_REVALIDATE_SCOPES,
  type RevalidateScope,
} from "@/lib/apartment-cache-tag";
import {
  getApartments,
  getCachedHomeApartmentsPage,
  getCachedLoadMoreApartments,
} from "@/lib/data";
import { toApartmentCardPayload } from "@/lib/apartment-mapper";
import { ServerAuthError, verifyIdTokenActor } from "@/lib/server-auth";
import {
  generateListingSummary,
  generateListingSummariesBatch,
  type AiSummaryResponse,
  type SeoLanguageMode,
} from "@/ai/flows/generate-listing-summary";
import type { Apartment } from "@/lib/types";

const DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

function normalizeApartmentIdsInput(apartmentIds?: string | string[]): string[] {
  if (!apartmentIds) return [];
  const list = Array.isArray(apartmentIds) ? apartmentIds : [apartmentIds];
  return Array.from(
    new Set(
      list
        .map((id) => (typeof id === "string" ? id.trim() : ""))
        .filter((id) => DOC_ID_RE.test(id)),
    ),
  );
}

/** Chỉ revalidate cache Next sau khi xác thực người gọi (Admin/Giám đốc hoặc Chủ nhà sở hữu căn). */
export async function revalidateApartmentCacheAction(
  idToken: string,
  apartmentIds?: string | string[],
  options?: { scope?: RevalidateScope; force?: boolean; districts?: string[] },
): Promise<{ success: boolean; error?: string }> {
  try {
    const actor = await verifyIdTokenActor(idToken);
    const ids = normalizeApartmentIdsInput(apartmentIds);
    const requestedScope =
      options?.scope && VALID_REVALIDATE_SCOPES.includes(options.scope)
        ? options.scope
        : undefined;
    const cleanDistricts = Array.isArray(options?.districts)
      ? options.districts
          .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
          .slice(0, 20)
      : undefined;

    if (actor.role === "admin" || actor.role === "director") {
      const effectiveScope: RevalidateScope = requestedScope ?? "public_listing";
      let ramPatched = false;
      if (
        ids.length > 0 &&
        effectiveScope !== "short_term" &&
        effectiveScope !== "pii_only"
      ) {
        await patchCachedApartmentsByIdsFromFirestore(
          ids,
          "revalidate_action",
        );
        ramPatched = true;
      }

      if (
        ids.length === 0 &&
        effectiveScope === "full_manual"
      ) {
        await revalidateApartmentListings(apartmentIds, {
          scope: requestedScope,
          force: Boolean(options?.force),
          districts: cleanDistricts,
        });
        await loadPublicApartmentsIndex({
          forceRebuild: true,
          reason: "revalidate_action_full_manual",
        });
        await syncApartmentsIndexNow({ rebuildFromFirestore: false });
        return { success: true };
      }

      if (
        ids.length === 0 &&
        effectiveScope === "public_listing"
      ) {
        if (options?.force) {
          await loadPublicApartmentsIndex({
            forceRebuild: true,
            reason: "revalidate_action_public_listing_forced",
          });
          await syncApartmentsIndexNow({ rebuildFromFirestore: false });
        }
        ramPatched = true;
      }

      await revalidateApartmentListings(ids.length > 0 ? ids : apartmentIds, {
        scope: requestedScope,
        force: Boolean(options?.force),
        districts: cleanDistricts,
        ramPatched,
      });
      return { success: true };
    }

    if (actor.role !== "landlord") {
      throw new ServerAuthError(403, "Không có quyền làm mới cache tin đăng.");
    }

    if (ids.length === 0 || ids.length > 20) {
      throw new ServerAuthError(
        403,
        "Chủ nhà chỉ được làm mới cache cho danh sách căn hộ thuộc sở hữu của mình.",
      );
    }

    const refs = ids.flatMap((id) => [
      adminDb.doc(`apartments/${id}`),
      adminDb.doc(`short_term_apartments/${id}`),
    ]);
    const snaps = await adminDb.getAll(...refs);

    for (let i = 0; i < ids.length; i += 1) {
      const longSnap = snaps[i * 2];
      const shortSnap = snaps[i * 2 + 1];
      const existing = [longSnap, shortSnap].filter((s) => s?.exists);
      if (
        existing.length === 0 ||
        existing.some((s) => s.data()?.landlordId !== actor.uid)
      ) {
        throw new ServerAuthError(
          403,
          "Bạn chỉ được làm mới cache cho căn hộ thuộc sở hữu của mình.",
        );
      }
    }

    const landlordScope: RevalidateScope =
      requestedScope === "short_term" ? "short_term" : "public_listing";
    let ramPatched = false;
    if (landlordScope === "public_listing" && ids.length > 0) {
      await patchCachedApartmentsByIdsFromFirestore(
        ids,
        "revalidate_action_landlord",
      );
      ramPatched = true;
    }
    await revalidateApartmentListings(ids, {
      scope: landlordScope,
      force: false,
      districts: cleanDistricts,
      ramPatched,
    });
    return { success: true };
  } catch (error) {
    if (error instanceof ServerAuthError) {
      return { success: false, error: error.message };
    }
    console.error("revalidateApartmentCacheAction failed:", error);
    return { success: false, error: "Không thể làm mới cache." };
  }
}

const seoModeSchema = z.enum(["vi_only", "en_only", "both"]);

const existingViSchema = z.object({
  seoTitle: z.string().max(300).optional(),
  seoDescription: z.string().max(1000).optional(),
  description: z.string().max(12000).optional(),
  highlights: z.array(z.string().max(300)).max(10).optional(),
});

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
  mode: seoModeSchema.optional().default("vi_only"),
  existingVi: existingViSchema.optional(),
});

export async function generateSummaryAction(
  input: z.input<typeof generateSummarySchema>,
  idToken: string,
): Promise<Partial<AiSummaryResponse> & { error?: string }> {
  try {
    const actor = await verifyIdTokenActor(idToken);
    if (actor.role !== "admin" && actor.role !== "director") {
      return { error: "Chỉ Admin hoặc Giám đốc mới được tạo nội dung AI." };
    }
  } catch (error) {
    if (error instanceof ServerAuthError) {
      return { error: error.message };
    }
    return { error: "Không thể xác thực tài khoản." };
  }

  const validatedInput = generateSummarySchema.safeParse(input);
  if (!validatedInput.success) {
    return { error: "Invalid input for summary generation." };
  }

  const mode: SeoLanguageMode = validatedInput.data.mode || "vi_only";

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
      mode,
      existingVi: validatedInput.data.existingVi,
    });

    if (mode === "en_only") {
      return { en: result.en };
    }

    return {
      description: result.description,
      seoTitle: result.seoTitle,
      seoDescription: result.seoDescription,
      highlights: result.highlights,
      ...(result.en ? { en: result.en } : {}),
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
  items: z.input<typeof generateSummariesBatchSchema>,
  idToken: string,
  options?: { mode?: SeoLanguageMode },
): Promise<{
  results: Record<string, AiSummaryResponse>;
  errors: Record<string, string>;
  error?: string;
}> {
  try {
    const actor = await verifyIdTokenActor(idToken);
    if (actor.role !== "admin" && actor.role !== "director") {
      return {
        results: {},
        errors: {},
        error: "Chỉ Admin hoặc Giám đốc mới được tạo nội dung AI hàng loạt.",
      };
    }
  } catch (error) {
    if (error instanceof ServerAuthError) {
      return { results: {}, errors: {}, error: error.message };
    }
    return { results: {}, errors: {}, error: "Không thể xác thực tài khoản." };
  }

  const validated = generateSummariesBatchSchema.safeParse(items);
  if (!validated.success) {
    return {
      results: {},
      errors: {},
      error: "Invalid batch input for AI summary generation.",
    };
  }

  const batchMode: SeoLanguageMode =
    options?.mode || validated.data[0]?.mode || "vi_only";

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
      mode: batchMode,
      existingVi: item.existingVi,
    }));

    return await generateListingSummariesBatch(batchItems, {
      useCache: true,
      mode: batchMode,
    });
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
