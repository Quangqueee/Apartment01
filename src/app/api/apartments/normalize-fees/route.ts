import { NextRequest, NextResponse } from "next/server";
import { FieldPath } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { patchCachedApartments } from "@/lib/apartment-snapshot";
import {
  normalizeApartmentFeesFromDoc,
  stripUndefinedDeep,
  type NormalizeApartmentFeesDocResult,
} from "@/lib/seo-fee-extractor";
import type { FeeOrigin } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

const MAX_BATCH_SIZE = 50;
const CHUNK_SIZE = 150;
const MAX_SCAN_PER_REQUEST = 450;

const NORMALIZE_SELECT_FIELDS = [
  "category",
  "electricityFee",
  "waterFee",
  "serviceFees",
  "internetFee",
  "aiContent",
  "details",
  "description",
  "pricingBreakdown",
  "deposit",
  "minimumLease",
  "publicNumber",
  "district",
] as const;

const postSchema = z.object({
  dryRun: z.boolean().default(true),
  limit: z.number().int().min(1).max(MAX_BATCH_SIZE).default(25),
  includeNeedsReview: z.boolean().default(false),
  overwriteAll: z.boolean().default(true),
  cursor: z.string().min(1).optional(),
  ids: z.array(z.string().min(1)).max(MAX_BATCH_SIZE).optional(),
});

interface NormalizePreviewItem {
  id: string;
  publicNumber: number | null;
  district: string;
  category: string;
  needsReview: boolean;
  reviewReasons: string[];
  primaryOrigin: NormalizeApartmentFeesDocResult["primaryOrigin"];
  diffs: Array<{
    field: "electricityFee" | "waterFee" | "serviceFees" | "internetFee";
    label: string;
    before: string;
    after: string;
    origin: FeeOrigin;
  }>;
  values: NormalizeApartmentFeesDocResult["values"];
  pricingSource: NormalizeApartmentFeesDocResult["pricingSource"];
  pricingBreakdown: NormalizeApartmentFeesDocResult["pricingBreakdown"];
  deposit: string;
  minimumLease: string;
}

function toPublicItem(item: NormalizePreviewItem) {
  return {
    id: item.id,
    publicNumber: item.publicNumber,
    district: item.district,
    category: item.category,
    needsReview: item.needsReview,
    reviewReasons: item.reviewReasons,
    primaryOrigin: item.primaryOrigin,
    diffs: item.diffs,
  };
}

function evaluateDoc(
  docSnap: FirebaseFirestore.DocumentSnapshot,
  overwriteAll: boolean,
): { result: NormalizeApartmentFeesDocResult; item: NormalizePreviewItem } {
  const data = docSnap.data() || {};
  const result = normalizeApartmentFeesFromDoc(
    {
      category: typeof data.category === "string" ? data.category : null,
      electricityFee: typeof data.electricityFee === "string" ? data.electricityFee : "",
      waterFee: typeof data.waterFee === "string" ? data.waterFee : "",
      serviceFees: typeof data.serviceFees === "string" ? data.serviceFees : "",
      internetFee: typeof data.internetFee === "string" ? data.internetFee : "",
      aiContent: data.aiContent || null,
      details: typeof data.details === "string" ? data.details : "",
      description: typeof data.description === "string" ? data.description : "",
      pricingBreakdown: data.pricingBreakdown || null,
    },
    { mode: overwriteAll ? "normalize_all" : "fill_empty", overwriteAll },
  );

  return {
    result,
    item: {
      id: docSnap.id,
      publicNumber: typeof data.publicNumber === "number" ? data.publicNumber : null,
      district: typeof data.district === "string" ? data.district : "",
      category: typeof data.category === "string" ? data.category : "",
      needsReview: result.needsReview,
      reviewReasons: result.reviewReasons,
      primaryOrigin: result.primaryOrigin,
      diffs: result.diffs,
      values: result.values,
      pricingSource: result.pricingSource,
      pricingBreakdown: result.pricingBreakdown,
      deposit: typeof data.deposit === "string" ? data.deposit : "",
      minimumLease: typeof data.minimumLease === "string" ? data.minimumLease : "",
    },
  };
}

async function scanBatchWithCursor(params: {
  limit: number;
  includeNeedsReview: boolean;
  overwriteAll: boolean;
  cursor?: string;
}) {
  const { limit, includeNeedsReview, overwriteAll, cursor } = params;
  const items: NormalizePreviewItem[] = [];
  let scannedCount = 0;
  let updatedFromSeoCount = 0;
  let filledCondoDefaultCount = 0;
  let skippedCount = 0;
  let needsReviewCount = 0;
  let errorCount = 0;
  let lastDocId: string | undefined = cursor;
  let hasMore = false;

  while (items.length < limit && scannedCount < MAX_SCAN_PER_REQUEST) {
    const remainingBudget = MAX_SCAN_PER_REQUEST - scannedCount;
    const take = Math.min(CHUNK_SIZE, remainingBudget);
    let query = adminDb
      .collection("apartments")
      .orderBy(FieldPath.documentId())
      .select(...NORMALIZE_SELECT_FIELDS)
      .limit(take);

    if (lastDocId) {
      query = query.startAfter(lastDocId);
    }

    const snap = await query.get();
    if (snap.empty) {
      hasMore = false;
      break;
    }

    let consumed = 0;
    for (const docSnap of snap.docs) {
      if (items.length >= limit) {
        hasMore = true;
        break;
      }
      consumed += 1;
      scannedCount += 1;
      lastDocId = docSnap.id;

      try {
        const { result, item } = evaluateDoc(docSnap, overwriteAll);
        if (!result.changed) {
          skippedCount += 1;
          continue;
        }
        if (result.needsReview) {
          needsReviewCount += 1;
          if (!includeNeedsReview) {
            skippedCount += 1;
            continue;
          }
        }
        if (result.updatedFromSeoCount > 0) updatedFromSeoCount += 1;
        if (result.filledCondoDefaultCount > 0) filledCondoDefaultCount += 1;
        items.push(item);
      } catch (err) {
        errorCount += 1;
        console.error("normalize-fees evaluate doc error:", docSnap.id, err);
      }
    }

    if (items.length >= limit && consumed < snap.docs.length) {
      hasMore = true;
      break;
    }

    if (snap.docs.length < take) {
      hasMore = false;
      break;
    }

    hasMore = true;
  }

  return {
    items,
    scannedCount,
    updatedFromSeoCount,
    filledCondoDefaultCount,
    skippedCount,
    needsReviewCount,
    errorCount,
    nextCursor: hasMore && lastDocId ? lastDocId : null,
    hasMore: Boolean(hasMore && lastDocId),
  };
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const searchParams = request.nextUrl.searchParams;
    const rawLimit = Number(searchParams.get("limit") || 25);
    const limit = Math.max(1, Math.min(MAX_BATCH_SIZE, Number.isFinite(rawLimit) ? rawLimit : 25));
    const includeNeedsReview = searchParams.get("includeNeedsReview") === "true";
    const overwriteAll = searchParams.get("overwriteAll") !== "false";
    const cursor = searchParams.get("cursor")?.trim() || undefined;

    const [countSnap, scan] = await Promise.all([
      adminDb.collection("apartments").count().get(),
      scanBatchWithCursor({ limit, includeNeedsReview, overwriteAll, cursor }),
    ]);

    return NextResponse.json(
      {
        totalApartments: countSnap.data().count,
        includeNeedsReview,
        overwriteAll,
        scannedCount: scan.scannedCount,
        updatedFromSeoCount: scan.updatedFromSeoCount,
        filledCondoDefaultCount: scan.filledCondoDefaultCount,
        skippedCount: scan.skippedCount,
        needsReviewCount: scan.needsReviewCount,
        errorCount: scan.errorCount,
        nextCursor: scan.nextCursor,
        hasMore: scan.hasMore,
        items: scan.items.map(toPublicItem),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    const detail = error instanceof Error ? error.message : String(error);
    console.error("GET normalize-fees:", error);
    return NextResponse.json(
      { error: `Không thể quét chi phí SEO của căn hộ: ${detail}` },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const body = await request.json().catch(() => ({}));
    const { dryRun, limit, includeNeedsReview, overwriteAll, cursor, ids } =
      postSchema.parse(body);

    let candidates: NormalizePreviewItem[] = [];
    let scannedCount = 0;
    let updatedFromSeoCount = 0;
    let filledCondoDefaultCount = 0;
    let skippedCount = 0;
    let needsReviewCount = 0;
    let errorCount = 0;
    let nextCursor: string | null = null;
    let hasMore = false;

    if (ids && ids.length > 0) {
      const refs = Array.from(new Set(ids)).map((id) => adminDb.doc(`apartments/${id}`));
      const snaps = await adminDb.getAll(...refs);
      for (const docSnap of snaps) {
        if (!docSnap.exists) {
          skippedCount += 1;
          continue;
        }
        scannedCount += 1;
        try {
          const { result, item } = evaluateDoc(docSnap, overwriteAll);
          if (!result.changed) {
            skippedCount += 1;
            continue;
          }
          if (result.needsReview) {
            needsReviewCount += 1;
            if (!includeNeedsReview) {
              skippedCount += 1;
              continue;
            }
          }
          if (result.updatedFromSeoCount > 0) updatedFromSeoCount += 1;
          if (result.filledCondoDefaultCount > 0) filledCondoDefaultCount += 1;
          candidates.push(item);
        } catch (err) {
          errorCount += 1;
          console.error("POST normalize-fees evaluate doc error:", docSnap.id, err);
        }
      }
    } else {
      const scan = await scanBatchWithCursor({
        limit,
        includeNeedsReview,
        overwriteAll,
        cursor,
      });
      candidates = scan.items;
      scannedCount = scan.scannedCount;
      updatedFromSeoCount = scan.updatedFromSeoCount;
      filledCondoDefaultCount = scan.filledCondoDefaultCount;
      skippedCount = scan.skippedCount;
      needsReviewCount = scan.needsReviewCount;
      errorCount = scan.errorCount;
      nextCursor = scan.nextCursor;
      hasMore = scan.hasMore;
    }

    if (!dryRun && candidates.length > 0) {
      const batch = adminDb.batch();
      for (const item of candidates) {
        batch.update(adminDb.doc(`apartments/${item.id}`), {
          electricityFee: item.values.electricityFee,
          waterFee: item.values.waterFee,
          serviceFees: item.values.serviceFees,
          internetFee: item.values.internetFee,
          pricingSource: item.pricingSource,
          needsReview: item.needsReview,
          pricingBreakdown: stripUndefinedDeep(item.pricingBreakdown),
        });
      }
      await batch.commit();
      patchCachedApartments(
        candidates.map((item) => ({
          id: item.id,
          aptPatch: {
            electricityFee: item.values.electricityFee,
            waterFee: item.values.waterFee,
            serviceFees: item.values.serviceFees,
            internetFee: item.values.internetFee,
            pricingSource: item.pricingSource,
            needsReview: item.needsReview,
            pricingBreakdown: stripUndefinedDeep(item.pricingBreakdown),
            deposit: item.deposit,
            minimumLease: item.minimumLease,
          },
        })),
        { reason: "api_normalize_fees" },
      );
      await revalidateApartmentListings(
        candidates.map((c) => c.id),
        { scope: "public_listing", ramPatched: true },
      );
    }

    return NextResponse.json(
      {
        success: true,
        dryRun,
        updatedCount: dryRun ? 0 : candidates.length,
        previewCount: candidates.length,
        scannedCount,
        updatedFromSeoCount,
        filledCondoDefaultCount,
        skippedCount,
        needsReviewCount,
        errorCount,
        nextCursor,
        hasMore,
        items: candidates.map(toPublicItem),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Tham số không hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    const detail = error instanceof Error ? error.message : String(error);
    console.error("POST normalize-fees:", error);
    return NextResponse.json(
      { error: `Không thể chuẩn hóa chi phí căn hộ: ${detail}` },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
