import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { loadApartmentBaseSnapshotSingleflight } from "@/lib/apartment-snapshot";

const BACKFILL_STATS_TTL_MS = 5 * 60 * 1000;
const globalBackfillStore = globalThis as typeof globalThis & {
  __hrBackfillLegacyStatsCache?: {
    fetchedAt: number;
    payload: {
      totalApartments: number;
      missingPublicNumber: number;
      missingCategory: number;
      missingLeaseTerms: number;
      lastPublicNumber: number;
    };
  } | null;
};
import {
  hydrateAllApartmentsWithPrivateServer,
  hydrateApartmentsWithPrivateServer,
} from "@/lib/apartment-pii-server";
import {
  APARTMENT_CATEGORIES,
  DEFAULT_APARTMENT_CATEGORY,
} from "@/lib/constants";
import {
  LEASE_TERM_FIELDS,
  extractApartmentSpecs,
  extractLeaseTerms,
  fillMissingLeaseTerms,
  isMissingLeaseTerms,
  type LeaseTermField,
} from "@/lib/lease-terms-extractor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_CATEGORIES = new Set<string>(
  APARTMENT_CATEGORIES.map((item) => item.value),
);

const postSchema = z.object({
  mode: z.enum(["publicNumber", "category", "leaseTerms", "all"]).default("all"),
});

function getDocCreatedMs(data: FirebaseFirestore.DocumentData): number {
  const ts = data.createdAt;
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  const sec = ts.seconds ?? ts._seconds;
  return typeof sec === "number" ? sec * 1000 : 0;
}

function hasValidPublicNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const cached = globalBackfillStore.__hrBackfillLegacyStatsCache;
    if (cached && Date.now() - cached.fetchedAt < BACKFILL_STATS_TTL_MS) {
      return NextResponse.json(cached.payload);
    }
    const [baseSnapshot, counterSnap] = await Promise.all([
      loadApartmentBaseSnapshotSingleflight({ reason: "admin_backfill_get" }),
      adminDb.doc("listingCounters/apartments").get(),
    ]);

    let missingPublicNumber = 0;
    let missingCategory = 0;
    let missingLeaseTerms = 0;
    let maxExistingNumber = 0;

    for (const record of baseSnapshot.items) {
      const data = record.rawData;
      if (hasValidPublicNumber(data.publicNumber)) {
        if (data.publicNumber > maxExistingNumber) {
          maxExistingNumber = data.publicNumber;
        }
      } else {
        missingPublicNumber += 1;
      }
      if (!data.category || !VALID_CATEGORIES.has(String(data.category))) {
        missingCategory += 1;
      }
      if (isMissingLeaseTerms(data)) {
        missingLeaseTerms += 1;
      }
    }

    const counterLast = hasValidPublicNumber(counterSnap.data()?.last)
      ? (counterSnap.data()?.last as number)
      : 0;

    const payload = {
      totalApartments: baseSnapshot.items.length,
      missingPublicNumber,
      missingCategory,
      missingLeaseTerms,
      lastPublicNumber: Math.max(counterLast, maxExistingNumber),
    };
    globalBackfillStore.__hrBackfillLegacyStatsCache = {
      fetchedAt: Date.now(),
      payload,
    };
    return NextResponse.json(payload);
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET backfill-legacy:", error);
    return NextResponse.json(
      { error: "Không thể quét dữ liệu căn hộ." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const body = await request.json().catch(() => ({}));
    const { mode } = postSchema.parse(body);

    const shouldNumber = mode === "publicNumber" || mode === "all";
    const shouldCategorize = mode === "category" || mode === "all";
    const shouldFillLeaseTerms = mode === "leaseTerms" || mode === "all";

    const [apartmentsSnap, counterSnap] = await Promise.all([
      adminDb.collection("apartments").get(),
      adminDb.doc("listingCounters/apartments").get(),
    ]);

    let maxExistingNumber = 0;
    const docsNeedingNumber: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    const docsNeedingCategory: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    const docsNeedingLeaseTerms: FirebaseFirestore.QueryDocumentSnapshot[] = [];

    for (const docSnap of apartmentsSnap.docs) {
      const data = docSnap.data();
      if (hasValidPublicNumber(data.publicNumber)) {
        if (data.publicNumber > maxExistingNumber) {
          maxExistingNumber = data.publicNumber;
        }
      } else if (shouldNumber) {
        docsNeedingNumber.push(docSnap);
      }

      if (
        shouldCategorize &&
        (!data.category || !VALID_CATEGORIES.has(String(data.category)))
      ) {
        docsNeedingCategory.push(docSnap);
      }

      if (shouldFillLeaseTerms && isMissingLeaseTerms(data)) {
        docsNeedingLeaseTerms.push(docSnap);
      }
    }

    // Sắp xếp căn hộ cũ theo thời gian đăng tăng dần để cấp mã HR-XXXXXX tuần tự tự nhiên
    docsNeedingNumber.sort((a, b) => {
      const diff = getDocCreatedMs(a.data()) - getDocCreatedMs(b.data());
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

    const counterLast = hasValidPublicNumber(counterSnap.data()?.last)
      ? (counterSnap.data()?.last as number)
      : 0;
    let nextNumber = Math.max(counterLast, maxExistingNumber);
    const rangeStart = docsNeedingNumber.length > 0 ? nextNumber + 1 : null;

    const updates = new Map<string, Record<string, unknown>>();
    const staffUpdates = new Map<string, Record<string, unknown>>();

    for (const docSnap of docsNeedingNumber) {
      nextNumber += 1;
      updates.set(docSnap.id, {
        ...(updates.get(docSnap.id) || {}),
        publicNumber: nextNumber,
      });
    }

    for (const docSnap of docsNeedingCategory) {
      updates.set(docSnap.id, {
        ...(updates.get(docSnap.id) || {}),
        category: DEFAULT_APARTMENT_CATEGORY,
      });
    }

    let leaseTermsCount = 0;
    const hydratedLeaseTermDocs =
      docsNeedingLeaseTerms.length > 0
        ? docsNeedingLeaseTerms.length > 200
          ? await hydrateAllApartmentsWithPrivateServer(docsNeedingLeaseTerms)
          : await hydrateApartmentsWithPrivateServer(docsNeedingLeaseTerms)
        : [];
    const rawDocById = new Map(docsNeedingLeaseTerms.map((d) => [d.id, d.data()]));

    for (const apt of hydratedLeaseTermDocs) {
      const rawData = rawDocById.get(apt.id) || {};
      const currentTerms = Object.fromEntries(
        LEASE_TERM_FIELDS.map((field) => [
          field,
          typeof rawData[field] === "string" ? rawData[field] : "",
        ]),
      ) as Record<LeaseTermField, string>;

      const extraction = extractLeaseTerms({
        details: typeof apt.details === "string" ? apt.details : "",
        aiDescription:
          typeof apt.aiContent?.description === "string"
            ? apt.aiContent.description
            : "",
        legacyDescription:
          typeof rawData.listingSummary === "string" ? rawData.listingSummary : "",
      });

      const { values: filledValues, filled } = fillMissingLeaseTerms(
        currentTerms,
        extraction,
        { applyDefaults: true, splitLegacyWifi: true },
      );

      const patch: Record<string, unknown> = {};
      for (const field of filled) {
        if (filledValues[field] !== undefined && filledValues[field] !== currentTerms[field]) {
          patch[field] = filledValues[field];
        }
      }

      // Bổ sung thông số cơ bản (hoa hồng, diện tích, giá) nếu đang trống và tìm thấy trong tin gốc
      let hasStaffPatch = false;
      if (typeof apt.details === "string" && apt.details.trim()) {
        const specs = extractApartmentSpecs(
          apt.details,
          `${apt.title || ""} ${apt.address || ""}`,
        );
        if (
          specs.commission &&
          (apt.commission === undefined ||
            apt.commission === null ||
            String(apt.commission).trim() === "")
        ) {
          hasStaffPatch = true;
          staffUpdates.set(apt.id, {
            ...(staffUpdates.get(apt.id) || {}),
            commission: specs.commission,
          });
        }
        if (specs.area && (!apt.area || Number(apt.area) <= 0)) {
          patch.area = specs.area;
        }
        if (
          specs.price !== undefined &&
          (apt.price === undefined || Number(apt.price) <= 0)
        ) {
          patch.price = specs.price;
        }
      }

      if (Object.keys(patch).length > 0 || hasStaffPatch) {
        leaseTermsCount += 1;
      }
      if (Object.keys(patch).length > 0) {
        updates.set(apt.id, {
          ...(updates.get(apt.id) || {}),
          ...patch,
        });
      }
    }

    const rangeEnd = docsNeedingNumber.length > 0 ? nextNumber : null;

    const allUpdatedIds = Array.from(
      new Set([...updates.keys(), ...staffUpdates.keys()]),
    );

    if (allUpdatedIds.length > 0) {
      const CHUNK_SIZE = 200;
      const nowTs = FieldValue.serverTimestamp();
      for (let i = 0; i < allUpdatedIds.length; i += CHUNK_SIZE) {
        const chunkIds = allUpdatedIds.slice(i, i + CHUNK_SIZE);
        const batch = adminDb.batch();
        for (const docId of chunkIds) {
          const rootPayload = updates.get(docId);
          if (rootPayload && Object.keys(rootPayload).length > 0) {
            batch.update(adminDb.doc(`apartments/${docId}`), rootPayload);
          }
          const staffPayload = staffUpdates.get(docId);
          if (staffPayload && Object.keys(staffPayload).length > 0) {
            batch.set(
              adminDb.doc(`apartments/${docId}/private/staff`),
              { ...staffPayload, updatedAt: nowTs },
              { merge: true },
            );
          }
        }
        await batch.commit();
      }
    }

    if (
      shouldNumber &&
      (docsNeedingNumber.length > 0 ||
        !counterSnap.exists ||
        counterLast < nextNumber)
    ) {
      await adminDb.doc("listingCounters/apartments").set(
        {
          last: nextNumber,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    }

    if (allUpdatedIds.length > 0) {
      globalBackfillStore.__hrBackfillLegacyStatsCache = null;
      await revalidateApartmentListings(
        allUpdatedIds.length <= 50 ? allUpdatedIds : undefined,
        { scope: "public_listing" },
      );
    }

    return NextResponse.json({
      success: true,
      numberedCount: docsNeedingNumber.length,
      categorizedCount: docsNeedingCategory.length,
      leaseTermsCount,
      lastPublicNumber: nextNumber,
      rangeStart,
      rangeEnd,
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Tham số không hợp lệ." }, { status: 400 });
    }
    console.error("POST backfill-legacy:", error);
    return NextResponse.json(
      { error: "Không thể đồng bộ dữ liệu căn hộ." },
      { status: 500 },
    );
  }
}
