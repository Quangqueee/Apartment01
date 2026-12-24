import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  applyOverlayToRecord,
  getRuntimeOverlaySnapshot,
  loadApartmentBaseSnapshotSingleflight,
} from "@/lib/apartment-snapshot";
import { canAccessInternalMap } from "@/lib/rbac";
import {
  authErrorResponse,
  requireActor,
  ServerAuthError,
} from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.object({
  ids: z.array(z.string().trim().min(1).max(160)).min(1).max(30),
});

/**
 * Trả danh sách URL ảnh cho tối đa 30 căn hộ đang hiển thị trong Split View.
 * Đọc hoàn toàn từ Base Snapshot + Runtime Overlay trong RAM server (0 lượt đọc Firestore)
 * và không trả bất kỳ trường PII nào.
 */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireActor(request);
    if (!canAccessInternalMap(actor)) {
      throw new ServerAuthError(
        403,
        "Chỉ Admin, Giám đốc hoặc CTV dẫn khách mới có quyền xem ảnh bản đồ nội bộ.",
      );
    }

    const parsed = requestSchema.parse(await request.json());
    const uniqueIds = Array.from(new Set(parsed.ids));

    const snapshot = await loadApartmentBaseSnapshotSingleflight({
      reason: "internal_map_pin_images",
    });
    const overlayMap = getRuntimeOverlaySnapshot();

    const imagesById: Record<string, string[]> = {};
    for (const id of uniqueIds) {
      const record = snapshot.byId.get(id);
      if (!record) {
        imagesById[id] = [];
        continue;
      }
      const resolved = applyOverlayToRecord(record, overlayMap.get(id), {
        forPublic: false,
      });
      if (
        !resolved ||
        !resolved.isPublished ||
        String(resolved.apt.status ?? "") === "hidden"
      ) {
        imagesById[id] = [];
        continue;
      }
      const raw = resolved.apt.imageUrls;
      imagesById[id] = Array.isArray(raw)
        ? raw.filter(
            (u): u is string => typeof u === "string" && u.trim().length > 0,
          )
        : [];
    }

    return NextResponse.json(
      { ok: true, imagesById },
      {
        status: 200,
        headers: {
          "Cache-Control": "private, max-age=300",
          Vary: "Authorization",
        },
      },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Danh sách ID không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/internal/map-pins/images error:", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách ảnh căn hộ." },
      { status: 500 },
    );
  }
}
