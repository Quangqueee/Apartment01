import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/firebase/admin-init";
import { peekWarmApartmentInventorySheet } from "@/lib/apartment-snapshot";
import { getSafeInventorySheetUrl } from "@/lib/inventory-sheet";
import { authErrorResponse, requireRole } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{3,128}$/;
const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const response = await handleGET(request, context);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleGET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole(
      request,
      ["director", "admin", "agent"],
      "Chỉ Admin, Giám đốc hoặc CTV dẫn khách mới có quyền xem Bảng hàng.",
    );

    const { id: rawId } = await context.params;
    const id = (rawId || "").trim();
    if (!DOC_ID_PATTERN.test(id)) {
      return NextResponse.json(
        { error: "Mã căn hộ không hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    // 1. Ưu tiên đọc non-blocking từ RAM (RuntimeOverlay + BaseSnapshot nếu đang warm) -> 0 Firestore reads.
    // Tuyệt đối không kích hoạt nạp lại toàn bộ BaseSnapshot khi RAM đang lạnh.
    const warm = peekWarmApartmentInventorySheet(id);
    if (warm.hit) {
      return NextResponse.json(
        { inventorySheetUrl: warm.exists ? warm.inventorySheetUrl : null },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    // 2. Fallback khi RAM lạnh: đọc trực tiếp duy nhất 1 doc `apartments/{id}/private/contact`
    // và CHỈ trích xuất `inventorySheetUrl` (không đọc `landlordContacts`, không trả SĐT hay ghi chú nội bộ).
    const contactSnap = await adminDb
      .doc(`apartments/${id}/private/contact`)
      .get();

    if (!contactSnap.exists) {
      return NextResponse.json(
        { inventorySheetUrl: null },
        { status: 200, headers: NO_STORE_HEADERS },
      );
    }

    const contactData = (contactSnap.data() || {}) as Record<string, unknown>;
    const hasLandlordOwner =
      typeof contactData.landlordId === "string" &&
      contactData.landlordId.trim().length > 0;
    const inventorySheetUrl = hasLandlordOwner
      ? null
      : getSafeInventorySheetUrl(contactData.inventorySheetUrl);

    return NextResponse.json(
      { inventorySheetUrl },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error(
      "GET /api/internal/apartments/[id]/inventory-sheet error:",
      error,
    );
    return NextResponse.json(
      { error: "Không thể tải đường dẫn Bảng hàng." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
