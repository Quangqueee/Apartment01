import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import {
  extractFeesFromSeoContent,
  mergeExtractedFeesIntoForm,
} from "@/lib/seo-fee-extractor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BATCH_SIZE = 50;
const NORMALIZE_SELECT_FIELDS = [
  "electricityFee",
  "waterFee",
  "serviceFees",
  "internetFee",
  "aiContent",
  "details",
  "pricingBreakdown",
  "publicNumber",
  "district",
] as const;

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        out[key] = stripUndefinedDeep(val);
      }
    }
    return out as T;
  }
  return value;
}

const postSchema = z.object({
  dryRun: z.boolean().default(true),
  limit: z.number().int().min(1).max(MAX_BATCH_SIZE).default(25),
  includeNeedsReview: z.boolean().default(false),
  ids: z.array(z.string().min(1)).max(MAX_BATCH_SIZE).optional(),
});

interface NormalizePreviewItem {
  id: string;
  publicNumber: number | null;
  district: string;
  needsReview: boolean;
  reviewReasons: string[];
  diffs: Array<{
    field: "electricityFee" | "waterFee" | "serviceFees" | "internetFee";
    label: string;
    before: string;
    after: string;
  }>;
  values: {
    electricityFee: string;
    waterFee: string;
    serviceFees: string;
    internetFee: string;
  };
  pricingSource: string;
  pricingBreakdown: unknown;
}

function buildItemResult(
  id: string,
  data: FirebaseFirestore.DocumentData,
): {
  extractedFound: boolean;
  needsReview: boolean;
  item: NormalizePreviewItem | null;
} {
  const current = {
    electricityFee: typeof data.electricityFee === "string" ? data.electricityFee : "",
    waterFee: typeof data.waterFee === "string" ? data.waterFee : "",
    serviceFees: typeof data.serviceFees === "string" ? data.serviceFees : "",
    internetFee: typeof data.internetFee === "string" ? data.internetFee : "",
  };

  const extracted = extractFeesFromSeoContent({
    aiContent: data.aiContent || null,
    details: typeof data.details === "string" ? data.details : "",
  });

  if (extracted.foundCount === 0) {
    return { extractedFound: false, needsReview: false, item: null };
  }

  const merged = mergeExtractedFeesIntoForm({
    current,
    currentBreakdown: data.pricingBreakdown || null,
    manualFields: new Set(),
    extracted,
    mode: "normalize_all",
  });

  if (merged.filledFields.length === 0) {
    return {
      extractedFound: true,
      needsReview: merged.needsReview,
      item: null,
    };
  }

  const diffs = merged.diffs
    .filter((d) => d.changed)
    .map((d) => ({
      field: (d.key === "electricity"
        ? "electricityFee"
        : d.key === "water"
          ? "waterFee"
          : d.key === "serviceFee"
            ? "serviceFees"
            : "internetFee") as
        | "electricityFee"
        | "waterFee"
        | "serviceFees"
        | "internetFee",
      label: d.label,
      before: d.before,
      after: d.after,
    }));

  if (diffs.length === 0) {
    return {
      extractedFound: true,
      needsReview: merged.needsReview,
      item: null,
    };
  }

  return {
    extractedFound: true,
    needsReview: merged.needsReview,
    item: {
      id,
      publicNumber: typeof data.publicNumber === "number" ? data.publicNumber : null,
      district: typeof data.district === "string" ? data.district : "",
      needsReview: merged.needsReview,
      reviewReasons: extracted.reviewReasons,
      diffs,
      values: merged.values,
      pricingSource: merged.pricingSource,
      pricingBreakdown: merged.pricingBreakdown,
    },
  };
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const searchParams = request.nextUrl.searchParams;
    const rawLimit = Number(searchParams.get("limit") || 25);
    const limit = Math.max(1, Math.min(MAX_BATCH_SIZE, Number.isFinite(rawLimit) ? rawLimit : 25));
    const includeNeedsReview = searchParams.get("includeNeedsReview") === "true";

    const snapshot = await adminDb
      .collection("apartments")
      .select(...NORMALIZE_SELECT_FIELDS)
      .get();

    let normalizableTotal = 0;
    let needsReviewTotal = 0;
    const items: Array<Omit<NormalizePreviewItem, "values" | "pricingSource" | "pricingBreakdown">> = [];

    for (const docSnap of snapshot.docs) {
      const res = buildItemResult(docSnap.id, docSnap.data() || {});
      if (!res.item) continue;
      if (res.needsReview) {
        needsReviewTotal += 1;
        if (!includeNeedsReview) continue;
      }
      normalizableTotal += 1;
      if (items.length < limit) {
        items.push({
          id: res.item.id,
          publicNumber: res.item.publicNumber,
          district: res.item.district,
          needsReview: res.item.needsReview,
          reviewReasons: res.item.reviewReasons,
          diffs: res.item.diffs,
        });
      }
    }

    return NextResponse.json({
      totalApartments: snapshot.size,
      normalizableTotal,
      needsReviewTotal,
      includeNeedsReview,
      items,
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET normalize-fees:", error);
    return NextResponse.json(
      { error: "Không thể quét chi phí SEO của căn hộ." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const body = await request.json().catch(() => ({}));
    const { dryRun, limit, includeNeedsReview, ids } = postSchema.parse(body);

    const docs: FirebaseFirestore.DocumentSnapshot[] = [];
    if (ids && ids.length > 0) {
      const refs = Array.from(new Set(ids)).map((id) => adminDb.doc(`apartments/${id}`));
      const snaps = await adminDb.getAll(...refs);
      for (const snap of snaps) {
        if (snap.exists) docs.push(snap);
      }
    } else {
      const snapshot = await adminDb
        .collection("apartments")
        .select(...NORMALIZE_SELECT_FIELDS)
        .get();
      docs.push(...snapshot.docs);
    }

    const candidates: NormalizePreviewItem[] = [];
    let skippedNeedsReview = 0;

    for (const docSnap of docs) {
      if (candidates.length >= limit) break;
      const res = buildItemResult(docSnap.id, docSnap.data() || {});
      if (!res.item) continue;
      if (res.needsReview && !includeNeedsReview) {
        skippedNeedsReview += 1;
        continue;
      }
      candidates.push(res.item);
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
      await revalidateApartmentListings(candidates.map((c) => c.id));
    }

    return NextResponse.json({
      success: true,
      dryRun,
      updatedCount: dryRun ? 0 : candidates.length,
      previewCount: candidates.length,
      skippedNeedsReview,
      items: candidates.map((c) => ({
        id: c.id,
        publicNumber: c.publicNumber,
        district: c.district,
        needsReview: c.needsReview,
        reviewReasons: c.reviewReasons,
        diffs: c.diffs,
      })),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Tham số không hợp lệ." }, { status: 400 });
    }
    console.error("POST normalize-fees:", error);
    return NextResponse.json(
      { error: "Không thể chuẩn hóa chi phí căn hộ." },
      { status: 500 },
    );
  }
}
