import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";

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

async function requireAdmin(request: NextRequest) {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) {
    return {
      error: NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 }),
    };
  }
  let uid: string;
  try {
    uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
  } catch {
    return {
      error: NextResponse.json(
        { error: "Phiên đăng nhập không hợp lệ." },
        { status: 401 },
      ),
    };
  }
  const snap = await adminDb.doc(`users/${uid}`).get();
  const role = String(snap.data()?.role || "").toLowerCase();
  if (role !== "admin" && role !== "director") {
    return {
      error: NextResponse.json(
        { error: "Chỉ Admin hoặc Giám đốc mới có quyền xóa bản ghi đồng bộ." },
        { status: 403 },
      ),
    };
  }
  return { uid, role };
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if ("error" in auth && auth.error) return auth.error;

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
