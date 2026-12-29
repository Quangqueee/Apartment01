import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  ids: z.array(z.string().trim().min(1).max(160)).min(1).max(60),
});

export async function POST(request: NextRequest) {
  const response = await handlePOST(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handlePOST(request: NextRequest) {
  try {
    await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền xem ảnh xem trước.",
    );

    const parsed = requestSchema.parse(await request.json());
    const uniqueIds = Array.from(new Set(parsed.ids));
    const refs = uniqueIds.map((id) => adminDb.doc(`apartments/${id}`));

    const snaps = await adminDb.getAll(...refs, { fieldMask: ["imageUrls"] });
    const imagesById: Record<string, string[]> = {};
    for (const snap of snaps) {
      if (!snap.exists) {
        imagesById[snap.id] = [];
        continue;
      }
      const raw = snap.data()?.imageUrls;
      imagesById[snap.id] = Array.isArray(raw)
        ? raw.filter((u): u is string => typeof u === "string" && u.trim().length > 0)
        : [];
    }

    return NextResponse.json({ ok: true, imagesById });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Danh sách ID không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/apartments/preview-images error:", error);
    return NextResponse.json(
      { error: "Không thể tải ảnh căn hộ trên web." },
      { status: 500 },
    );
  }
}
