import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { getFullApartmentServer } from "@/lib/apartment-pii-server";
import { dispatchApartmentToPartner } from "@/lib/partner-sync-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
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
    if (role !== "admin" && role !== "director") {
      return NextResponse.json(
        { error: "Chỉ Admin hoặc Giám đốc mới có quyền gửi lại đồng bộ." },
        { status: 403 },
      );
    }

    const { id } = await context.params;
    const apartment = await getFullApartmentServer(id);
    if (!apartment) {
      return NextResponse.json(
        { error: "Không tìm thấy căn hộ gốc để gửi lại." },
        { status: 404 },
      );
    }

    const result = await dispatchApartmentToPartner({
      apartmentId: apartment.id,
      publicNumber:
        typeof apartment.publicNumber === "number"
          ? apartment.publicNumber
          : null,
      apartmentData: apartment as unknown as Record<string, unknown>,
      forceRecordOnDisabled: true,
    });

    if (result.status !== "sent") {
      return NextResponse.json(
        {
          ok: false,
          ...result,
          error: result.error || "Gửi đồng bộ sang đối tác thất bại.",
        },
        { status: result.status === "skipped" ? 400 : 502 },
      );
    }

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error("POST /api/partner-sync/outbox/[id]/retry error:", error);
    return NextResponse.json(
      { error: "Không thể gửi lại đồng bộ." },
      { status: 500 },
    );
  }
}
