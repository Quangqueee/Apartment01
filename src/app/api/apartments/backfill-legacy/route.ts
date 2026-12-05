import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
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

class AuthError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function verifyAdminActor(request: NextRequest) {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) {
    throw new AuthError(401, "Vui lòng đăng nhập.");
  }
  let uid: string;
  try {
    uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
  } catch {
    throw new AuthError(401, "Phiên đăng nhập không hợp lệ.");
  }
  const actor = (await adminDb.doc(`users/${uid}`).get()).data();
  if (!actor || !["admin", "director"].includes(actor.role)) {
    throw new AuthError(403, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
  }
  return { uid, role: actor.role as string };
}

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
    await verifyAdminActor(request);
    const [apartmentsSnap, counterSnap] = await Promise.all([
      adminDb.collection("apartments").get(),
      adminDb.doc("listingCounters/apartments").get(),
    ]);

    let missingPublicNumber = 0;
    let missingCategory = 0;
    let missingLeaseTerms = 0;
    let maxExistingNumber = 0;

    for (const docSnap of apartmentsSnap.docs) {
      const data = docSnap.data();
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

    return NextResponse.json({
      totalApartments: apartmentsSnap.size,
      missingPublicNumber,
      missingCategory,
      missingLeaseTerms,
      lastPublicNumber: Math.max(counterLast, maxExistingNumber),
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("GET backfill-legacy:", error);
    return NextResponse.json(
      { error: "Không thể quét dữ liệu căn hộ." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await verifyAdminActor(request);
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
    for (const docSnap of docsNeedingLeaseTerms) {
      const data = docSnap.data();
      const currentTerms = Object.fromEntries(
        LEASE_TERM_FIELDS.map((field) => [
          field,
          typeof data[field] === "string" ? data[field] : "",
        ]),
      ) as Record<LeaseTermField, string>;

      const extraction = extractLeaseTerms({
        details: typeof data.details === "string" ? data.details : "",
        aiDescription:
          typeof data.aiContent?.description === "string"
            ? data.aiContent.description
            : "",
        legacyDescription:
          typeof data.listingSummary === "string" ? data.listingSummary : "",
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
      if (typeof data.details === "string" && data.details.trim()) {
        const specs = extractApartmentSpecs(
          data.details,
          `${data.title || ""} ${data.address || ""}`,
        );
        if (
          specs.commission &&
          (data.commission === undefined ||
            data.commission === null ||
            String(data.commission).trim() === "")
        ) {
          patch.commission = specs.commission;
        }
        if (specs.area && (!data.area || Number(data.area) <= 0)) {
          patch.area = specs.area;
        }
        if (
          specs.price !== undefined &&
          (data.price === undefined || Number(data.price) <= 0)
        ) {
          patch.price = specs.price;
        }
      }

      if (Object.keys(patch).length > 0) {
        leaseTermsCount += 1;
        updates.set(docSnap.id, {
          ...(updates.get(docSnap.id) || {}),
          ...patch,
        });
      }
    }

    const rangeEnd = docsNeedingNumber.length > 0 ? nextNumber : null;

    if (updates.size > 0) {
      const entries = Array.from(updates.entries());
      const CHUNK_SIZE = 400;
      for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
        const chunk = entries.slice(i, i + CHUNK_SIZE);
        const batch = adminDb.batch();
        for (const [docId, payload] of chunk) {
          batch.update(adminDb.doc(`apartments/${docId}`), payload);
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

    if (updates.size > 0) {
      const updatedIds = Array.from(updates.keys());
      await revalidateApartmentListings(
        updatedIds.length <= 50 ? updatedIds : undefined,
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
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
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
