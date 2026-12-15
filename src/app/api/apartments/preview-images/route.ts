import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  ids: z.array(z.string().trim().min(1).max(160)).min(1).max(60),
});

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
        { error: "Chỉ Admin hoặc Giám đốc mới có quyền xem ảnh xem trước." },
        { status: 403 },
      ),
    };
  }
  return { uid, role };
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if ("error" in auth && auth.error) return auth.error;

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
