import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const deleteSchema = z.object({
  kind: z.enum(["inbox", "reminder", "outbox"]),
  ids: z.array(z.string().trim().min(1).max(160)).min(1).max(200),
});

const COLLECTION_BY_KIND = {
  inbox: "partner_apartment_inbox",
  reminder: "partner_status_reminders",
  outbox: "partner_sync_outbox",
} as const;

export async function DELETE(request: NextRequest) {
  const response = await handleDELETE(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleDELETE(request: NextRequest) {
  try {
    await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền xóa bản ghi đồng bộ đối tác.",
    );

    const parsed = deleteSchema.parse(await request.json());
    const collectionName = COLLECTION_BY_KIND[parsed.kind];
    const uniqueIds = Array.from(new Set(parsed.ids));

    const CHUNK = 400;
    for (let i = 0; i < uniqueIds.length; i += CHUNK) {
      const batch = adminDb.batch();
      for (const id of uniqueIds.slice(i, i + CHUNK)) {
        batch.delete(adminDb.doc(`${collectionName}/${id}`));
      }
      await batch.commit();
    }

    return NextResponse.json({
      ok: true,
      kind: parsed.kind,
      deletedCount: uniqueIds.length,
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu xóa không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("DELETE /api/partner-sync/items error:", error);
    return NextResponse.json(
      { error: "Không thể xóa bản ghi đồng bộ đối tác." },
      { status: 500 },
    );
  }
}
