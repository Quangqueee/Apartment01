import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  applyOverlayToRecord,
  BASE_SNAPSHOT_TTL_MS,
  type BaseSnapshotData,
  getPublicApartmentIndexByIdMap,
  getRuntimeOverlaySnapshot,
  loadApartmentBaseSnapshotSingleflight,
  loadPublicApartmentsIndex,
} from "@/lib/apartment-snapshot";
import { canAccessInternalMap } from "@/lib/rbac";
import {
  authErrorResponse,
  requireActor,
  ServerAuthError,
} from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

const requestSchema = z.object({
  ids: z.array(z.string().trim().min(1).max(160)).min(1).max(30),
});

/**
 * Trả danh sách URL ảnh cho tối đa 30 căn hộ đang hiển thị trong Split View.
 * Đọc hoàn toàn từ RAM (Public Index Snapshot + Runtime Overlay, và dùng thêm
 * `__hrBaseSnapshot` nếu đã warm sẵn trong RAM để lấy đủ > 8 ảnh),
 * tuyệt đối không gọi Firestore reads khi pan/zoom.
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

    const index = await loadPublicApartmentsIndex({
      reason: "internal_map_pin_images",
    });
    const cachedMap = getPublicApartmentIndexByIdMap();
    const byId =
      cachedMap ?? new Map(index.items.map((item) => [item.id, item]));
    const overlayMap = getRuntimeOverlaySnapshot();

    const warmBase = (
      globalThis as typeof globalThis & {
        __hrBaseSnapshot?: BaseSnapshotData | null;
      }
    ).__hrBaseSnapshot;
    const baseSnapshot =
      warmBase && Date.now() - warmBase.fetchedAt < BASE_SNAPSHOT_TTL_MS
        ? await loadApartmentBaseSnapshotSingleflight({
            reason: "internal_map_pin_images",
          })
        : null;

    const imagesById: Record<string, string[]> = {};

    for (const id of uniqueIds) {
      const ov = overlayMap.get(id);
      if (baseSnapshot) {
        const baseRec = baseSnapshot.byId.get(id);
        if (baseRec) {
          const resolved = applyOverlayToRecord(baseRec, ov, {
            forPublic: true,
          });
          imagesById[id] = resolved
            ? resolved.apt.imageUrls.filter(
                (u): u is string => typeof u === "string" && u.trim().length > 0,
              )
            : [];
          continue;
        }
      }

      if (ov?.deleted) {
        imagesById[id] = [];
        continue;
      }
      const subStatus = ov?.aptPatch?.submissionStatus;
      const status = ov?.aptPatch?.status;
      if (
        (subStatus !== undefined && String(subStatus) !== "published") ||
        String(status ?? "") === "hidden"
      ) {
        imagesById[id] = [];
        continue;
      }
      if (Array.isArray(ov?.aptPatch?.imageUrls)) {
        imagesById[id] = ov.aptPatch.imageUrls.filter(
          (u): u is string => typeof u === "string" && u.trim().length > 0,
        );
        continue;
      }

      const item = byId.get(id);
      imagesById[id] = item ? item.imageUrls : [];
    }

    return NextResponse.json(
      { ok: true, imagesById },
      {
        status: 200,
        headers: NO_STORE_HEADERS,
      },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Danh sách ID không hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("POST /api/internal/map-pins/images error:", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách ảnh căn hộ." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
