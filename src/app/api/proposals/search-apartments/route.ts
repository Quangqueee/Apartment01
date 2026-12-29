import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/firebase/admin-init";
import { hydrateApartmentsWithPrivateServer } from "@/lib/apartment-pii-server";
import { getPublicListingCode } from "@/lib/source-code";
import { normalizeVietnameseText } from "@/lib/apartment-duplicate";
import { authErrorResponse, requireStaff } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
  const response = await handleGET(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleGET(request: NextRequest) {
  try {
    await requireStaff(request, "Không có quyền truy cập.");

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
    const publishedDocs = snap.docs.filter((doc) => {
      const sub = doc.data()?.submissionStatus;
      return sub !== "rejected" && sub !== "pending";
    });
    const hydrated = await hydrateApartmentsWithPrivateServer(publishedDocs);

    const mapped = hydrated.map((apt) => {
      const rawCode = getPublicListingCode(apt.id, apt.publicNumber);
      const publicCode =
        rawCode && rawCode !== "Chưa cấp mã"
          ? rawCode
          : `HR-${apt.id.slice(0, 6).toUpperCase()}`;

      return {
        id: apt.id,
        title: String(apt.title || "Căn hộ"),
        district: String(apt.district || ""),
        price: Number(apt.price) || 0,
        area: Number(apt.area) || 0,
        roomType: String(apt.roomType || ""),
        category: String(apt.category || "serviced_apartment"),
        sourceCode: String(apt.sourceCode || ""),
        publicCode,
        status: String(apt.status || "available"),
        imageUrl: Array.isArray(apt.imageUrls) ? apt.imageUrls[0] : undefined,
        updatedSeconds: apt.updatedAt?.seconds || 0,
      };
    });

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
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET /api/proposals/search-apartments error:", error);
    return NextResponse.json(
      { error: "Không thể tìm kiếm căn hộ.", apartments: [] },
      { status: 500 },
    );
  }
}
