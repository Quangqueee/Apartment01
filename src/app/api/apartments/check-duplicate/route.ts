import { NextRequest, NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { APARTMENTS_CACHE_TAG } from "@/lib/apartment-cache-tag";
import {
  findDuplicateApartments,
  normalizeSourceCode,
  type ExistingApartmentLite,
} from "@/lib/apartment-duplicate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DUPLICATE_DISTRICT_CACHE_REVALIDATE = 300; // 5 phút, tự làm mới qua tag apartments khi thêm/sửa/xóa

const checkSchema = z.object({
  title: z.string().trim().max(300).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
  district: z.string().trim().max(150).optional().default(""),
  sourceCode: z.string().trim().max(100).optional().default(""),
  roomType: z.string().trim().max(50).optional().default(""),
  category: z.string().trim().max(50).optional().default(""),
  price: z.union([z.number(), z.string()]).optional(),
  area: z.union([z.number(), z.string()]).optional(),
  excludeId: z.string().trim().max(120).optional().default(""),
});

const LITE_FIELDS = [
  "title",
  "address",
  "district",
  "sourceCode",
  "publicNumber",
  "price",
  "area",
  "roomType",
  "category",
  "status",
  "submissionStatus",
  "imageUrls",
];

function toLiteCandidate(
  id: string,
  data: Record<string, unknown>,
): ExistingApartmentLite {
  const firstImage =
    Array.isArray(data.imageUrls) && typeof data.imageUrls[0] === "string"
      ? data.imageUrls[0]
      : undefined;

  return {
    id,
    title: typeof data.title === "string" ? data.title : undefined,
    address: typeof data.address === "string" ? data.address : undefined,
    district: typeof data.district === "string" ? data.district : undefined,
    sourceCode: typeof data.sourceCode === "string" ? data.sourceCode : undefined,
    publicNumber:
      typeof data.publicNumber === "number" ? data.publicNumber : undefined,
    price: typeof data.price === "number" ? data.price : Number(data.price) || 0,
    area: typeof data.area === "number" ? data.area : Number(data.area) || 0,
    roomType: typeof data.roomType === "string" ? data.roomType : undefined,
    category: typeof data.category === "string" ? data.category : undefined,
    status: typeof data.status === "string" ? data.status : undefined,
    submissionStatus:
      typeof data.submissionStatus === "string" ? data.submissionStatus : undefined,
    imageUrls: firstImage ? [firstImage] : [],
  };
}

/**
 * Cache danh sách căn hộ rút gọn theo quận để tránh đọc hàng trăm document
 * Firestore lặp lại khi đăng/duyệt nhiều căn cùng quận.
 */
const getCachedDistrictCandidates = unstable_cache(
  async (district: string): Promise<ExistingApartmentLite[]> => {
    const snap = await adminDb
      .collection("apartments")
      .where("district", "==", district)
      .select(...LITE_FIELDS)
      .limit(800)
      .get();

    return snap.docs.map((doc) =>
      toLiteCandidate(doc.id, doc.data() as Record<string, unknown>),
    );
  },
  ["duplicate-district-candidates-v1"],
  {
    revalidate: DUPLICATE_DISTRICT_CACHE_REVALIDATE,
    tags: [APARTMENTS_CACHE_TAG],
  },
);

export async function POST(request: NextRequest) {
  try {
    const bearer = request.headers.get("authorization");
    if (!bearer?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 });
    }
    let uid: string;
    try {
      uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
    } catch {
      return NextResponse.json(
        { error: "Phiên đăng nhập không hợp lệ." },
        { status: 401 },
      );
    }

    const body = checkSchema.parse(await request.json());
    const numericPrice = Number(body.price);
    const numericArea = Number(body.area);
    const hasUnitSpecs =
      (Number.isFinite(numericPrice) && numericPrice > 0) ||
      (Number.isFinite(numericArea) && numericArea > 0);
    const hasEnoughInput =
      hasUnitSpecs &&
      (body.sourceCode.length >= 3 ||
        (body.district.length >= 2 &&
          (body.title.length >= 4 || body.address.length >= 4)));

    if (!hasEnoughInput) {
      return NextResponse.json({ matches: [] });
    }

    const userSnap = await adminDb.doc(`users/${uid}`).get();
    const role = String(userSnap.data()?.role || "").toLowerCase();
    const canSeeInternal = role === "admin" || role === "director";

    const candidateMap = new Map<string, ExistingApartmentLite>();

    const queries: Promise<void>[] = [];

    // 1. Tra cứu trực tiếp theo sourceCode nếu có (tối đa vài doc, đề phòng mã trùng ở quận khác)
    const cleanCode = body.sourceCode.trim();
    const upperCode = normalizeSourceCode(cleanCode);
    if (canSeeInternal && cleanCode.length >= 3) {
      const codeVariants = Array.from(new Set([cleanCode, upperCode]));
      for (const variant of codeVariants) {
        queries.push(
          adminDb
            .collection("apartments")
            .where("sourceCode", "==", variant)
            .select(...LITE_FIELDS)
            .limit(20)
            .get()
            .then((snap) => {
              snap.docs.forEach((doc) => {
                candidateMap.set(
                  doc.id,
                  toLiteCandidate(doc.id, doc.data() as Record<string, unknown>),
                );
              });
            })
            .catch(() => {}),
        );
      }
    }

    // 2. Tra cứu các căn cùng quận từ cache (tự động xóa cache khi thêm/sửa/xóa căn hộ)
    if (body.district) {
      queries.push(
        getCachedDistrictCandidates(body.district)
          .then((items) => {
            items.forEach((item) => {
              if (!candidateMap.has(item.id)) {
                candidateMap.set(item.id, item);
              }
            });
          })
          .catch(() => {}),
      );
    }

    await Promise.all(queries);

    const rawMatches = findDuplicateApartments(
      {
        title: body.title,
        address: body.address,
        district: body.district,
        sourceCode: canSeeInternal ? body.sourceCode : "",
        roomType: body.roomType,
        category: body.category,
        price: body.price,
        area: body.area,
        excludeId: body.excludeId,
      },
      Array.from(candidateMap.values()),
      5,
    );

    const safeMatches = rawMatches.map((item) => ({
      ...item,
      sourceCode: canSeeInternal ? item.sourceCode : undefined,
      address: canSeeInternal ? item.address : undefined,
    }));

    return NextResponse.json({ matches: safeMatches });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ matches: [] });
    }
    console.error("POST /api/apartments/check-duplicate error:", error);
    return NextResponse.json(
      { error: "Không thể kiểm tra trùng căn hộ.", matches: [] },
      { status: 500 },
    );
  }
}
