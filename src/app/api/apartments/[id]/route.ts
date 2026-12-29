import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/firebase/admin-init";
import {
  APARTMENT_DELETE_LIMIT_PER_HOUR,
  APARTMENT_DELETE_WINDOW_MS,
} from "@/lib/constants";
import {
  extractStorageObjectPathFromUrl,
  isApartmentStoragePath,
} from "@/lib/draft-inbox";
import {
  deleteDraftStorageObjects,
  requireDraftAdmin,
} from "@/lib/draft-inbox-server";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { patchCachedApartments } from "@/lib/apartment-snapshot";
import { removeDuplicateCandidateFromCache } from "@/lib/duplicate-candidates-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{3,128}$/;

async function consumeDeleteQuotaServer(uid: string): Promise<
  | { ok: true; remaining: number }
  | { ok: false; error: string }
> {
  const userRef = adminDb.doc(`users/${uid}`);
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(userRef);
    const now = Date.now();
    const windowStart = now - APARTMENT_DELETE_WINDOW_MS;
    const raw = snap.exists ? snap.data()?.apartmentDeleteTimestamps : [];
    const timestamps: number[] = (Array.isArray(raw) ? raw : [])
      .map((item: unknown) => {
        if (typeof item === "number") return item;
        if (
          item &&
          typeof item === "object" &&
          "toMillis" in item &&
          typeof (item as { toMillis?: unknown }).toMillis === "function"
        ) {
          return (item as { toMillis: () => number }).toMillis();
        }
        return 0;
      })
      .filter((ts: number) => ts > windowStart)
      .sort((a: number, b: number) => a - b);

    if (timestamps.length >= APARTMENT_DELETE_LIMIT_PER_HOUR) {
      const retryMs = timestamps[0] + APARTMENT_DELETE_WINDOW_MS - now;
      const retryMinutes = Math.max(1, Math.ceil(retryMs / 60000));
      return {
        ok: false as const,
        error: `Đã đạt giới hạn xóa (${APARTMENT_DELETE_LIMIT_PER_HOUR} căn/giờ). Vui lòng thử lại sau ${retryMinutes} phút.`,
      };
    }

    timestamps.push(now);
    tx.set(userRef, { apartmentDeleteTimestamps: timestamps }, { merge: true });
    return {
      ok: true as const,
      remaining: APARTMENT_DELETE_LIMIT_PER_HOUR - timestamps.length,
    };
  });
}

/**
 * Xóa vĩnh viễn 1 căn hộ live (apartments/{id} + toàn bộ ảnh trên Storage + landlordContacts/apartments~{id}).
 * Dùng cho nút Xóa nhanh trên thanh cảnh báo trùng (Admin/Giám đốc).
 */
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const { id: rawId } = await context.params;
    const id = (rawId || "").trim();
    if (!DOC_ID_PATTERN.test(id)) {
      return NextResponse.json(
        { error: "Mã căn hộ không hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const aptRef = adminDb.doc(`apartments/${id}`);
    const aptSnap = await aptRef.get();
    if (!aptSnap.exists) {
      removeDuplicateCandidateFromCache(id);
      return NextResponse.json(
        { error: "Căn hộ không tồn tại hoặc đã bị xóa trước đó." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const quota = await consumeDeleteQuotaServer(auth.actor.uid);
    if (!quota.ok) {
      return NextResponse.json(
        { error: quota.error },
        { status: 429, headers: NO_STORE_HEADERS },
      );
    }

    const aptData = aptSnap.data() || {};
    const imagePaths: string[] = [];
    if (Array.isArray(aptData.imageUrls)) {
      for (const url of aptData.imageUrls) {
        const objPath = extractStorageObjectPathFromUrl(String(url || ""));
        if (objPath && isApartmentStoragePath(objPath)) {
          imagePaths.push(objPath);
        }
      }
    }

    await Promise.all([
      adminDb.doc(`apartments/${id}/private/contact`).delete().catch((err) => {
        console.warn(`DELETE /api/apartments/${id}: failed to delete private/contact:`, err);
      }),
      adminDb.doc(`apartments/${id}/private/staff`).delete().catch((err) => {
        console.warn(`DELETE /api/apartments/${id}: failed to delete private/staff:`, err);
      }),
    ]);
    await aptRef.delete();
    await adminDb
      .doc(`landlordContacts/apartments~${id}`)
      .delete()
      .catch((err) => {
        console.warn(`DELETE /api/apartments/${id}: failed to delete landlordContacts:`, err);
      });

    const imgCleanup = await deleteDraftStorageObjects(imagePaths, [], true);

    removeDuplicateCandidateFromCache(id);
    patchCachedApartments([{ id, deleted: true }], {
      reason: "api_delete_apartment",
    });
    const deletedDistrict =
      typeof aptData.district === "string" && aptData.district.trim()
        ? [aptData.district.trim()]
        : undefined;
    await revalidateApartmentListings(id, {
      scope: "public_listing",
      districts: deletedDistrict,
      ramPatched: true,
    }).catch((err) => {
      console.warn(`DELETE /api/apartments/${id}: revalidateApartmentListings failed:`, err);
    });

    return NextResponse.json(
      {
        ok: true,
        id,
        deletedImages: imgCleanup.deleted,
        failedImages: imgCleanup.failed,
        remainingQuota: quota.remaining,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("DELETE /api/apartments/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể xóa căn hộ. Vui lòng thử lại." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
