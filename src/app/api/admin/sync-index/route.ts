import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { syncApartmentsIndexNow } from "@/lib/apartment-snapshot";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

const bodySchema = z
  .object({
    rebuildFromFirestore: z.boolean().optional().default(false),
  })
  .optional()
  .default({ rebuildFromFirestore: false });

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền đồng bộ chỉ mục căn hộ.",
    );

    let rawBody: unknown = undefined;
    const text = await request.text().catch(() => "");
    if (text.trim()) {
      try {
        rawBody = JSON.parse(text);
      } catch {
        return NextResponse.json(
          { error: "Payload JSON không hợp lệ." },
          { status: 400, headers: NO_STORE_HEADERS },
        );
      }
    }

    const { rebuildFromFirestore } = bodySchema.parse(rawBody);
    const result = await syncApartmentsIndexNow({
      rebuildFromFirestore,
      reason: rebuildFromFirestore
        ? "admin_sync_index_rebuild"
        : "admin_sync_index_ram",
    });

    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) {
      authErr.headers.set("Cache-Control", "private, no-store");
      return authErr;
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Tham số đồng bộ không hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("POST /api/admin/sync-index error:", error);
    return NextResponse.json(
      { error: "Không thể đồng bộ chỉ mục căn hộ." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
