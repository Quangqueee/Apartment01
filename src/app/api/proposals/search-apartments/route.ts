import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { getPublicListingCode } from "@/lib/source-code";
import { normalizeVietnameseText } from "@/lib/apartment-duplicate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_STAFF_ROLES = new Set([
  "collaborator",
  "agent",
  "admin",
  "director",
]);

const PICKER_FIELDS = [
  "title",
  "district",
  "price",
  "area",
  "roomType",
  "category",
  "sourceCode",
  "publicNumber",
  "status",
  "submissionStatus",
  "imageUrls",
  "updatedAt",
];

export async function GET(request: NextRequest) {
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

    const userSnap = await adminDb.doc(`users/${uid}`).get();
    const role = String(userSnap.data()?.role || "").toLowerCase();
    if (!ALLOWED_STAFF_ROLES.has(role)) {
      return NextResponse.json(
        { error: "Không có quyền truy cập." },
        { status: 403 },
      );
    }

    const { searchParams } = new URL(request.url);
    const q = (searchParams.get("q") || "").trim();
    const district = (searchParams.get("district") || "").trim();
    const normQ = normalizeVietnameseText(q);

    const baseQuery = district
      ? adminDb
          .collection("apartments")
          .where("district", "==", district)
          .select(...PICKER_FIELDS)
          .limit(350)
      : adminDb
          .collection("apartments")
          .select(...PICKER_FIELDS)
          .limit(400);

    const snap = await baseQuery.get();

    const mapped = snap.docs
      .map((doc) => {
        const d = doc.data() || {};
        if (d.submissionStatus === "rejected" || d.submissionStatus === "pending") {
          return null;
        }
        const rawCode = getPublicListingCode(doc.id, d.publicNumber);
        const publicCode =
          rawCode && rawCode !== "Chưa cấp mã"
            ? rawCode
            : `HR-${doc.id.slice(0, 6).toUpperCase()}`;

        return {
          id: doc.id,
          title: String(d.title || "Căn hộ"),
          district: String(d.district || ""),
          price: Number(d.price) || 0,
          area: Number(d.area) || 0,
          roomType: String(d.roomType || ""),
          category: String(d.category || "serviced_apartment"),
          sourceCode: String(d.sourceCode || ""),
          publicCode,
          status: String(d.status || "available"),
          imageUrl: Array.isArray(d.imageUrls) ? d.imageUrls[0] : undefined,
          updatedSeconds: d.updatedAt?.seconds || 0,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    const filtered = normQ
      ? mapped.filter((item) => {
          const haystack = normalizeVietnameseText(
            `${item.title} ${item.district} ${item.sourceCode} ${item.publicCode} ${item.price}`,
          );
          return normQ.split(/\s+/).every((part) => haystack.includes(part));
        })
      : mapped;

    // Ưu tiên căn đang trống và cập nhật gần nhất
    filtered.sort((a, b) => {
      const aAvail = a.status === "rented" ? 0 : 1;
      const bAvail = b.status === "rented" ? 0 : 1;
      if (aAvail !== bAvail) return bAvail - aAvail;
      return b.updatedSeconds - a.updatedSeconds;
    });

    return NextResponse.json({
      apartments: filtered.slice(0, 24).map(({ updatedSeconds: _, ...rest }) => rest),
    });
  } catch (error) {
    console.error("GET /api/proposals/search-apartments error:", error);
    return NextResponse.json(
      { error: "Không thể tìm kiếm căn hộ.", apartments: [] },
      { status: 500 },
    );
  }
}
