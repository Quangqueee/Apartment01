import { NextRequest, NextResponse } from "next/server";
import { getFullApartmentServer } from "@/lib/apartment-pii-server";
import { dispatchApartmentToPartner } from "@/lib/partner-sync-server";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const response = await handlePOST(request, context);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handlePOST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền gửi lại đồng bộ.",
    );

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
      apartmentData: { ...apartment },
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
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("POST /api/partner-sync/outbox/[id]/retry error:", error);
    return NextResponse.json(
      { error: "Không thể gửi lại đồng bộ." },
      { status: 500 },
    );
  }
}
