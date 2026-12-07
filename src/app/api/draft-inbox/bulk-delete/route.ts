import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import {
  DRAFT_INBOX_COLLECTION,
  draftBulkDeleteSchema,
  type DraftInboxItem,
} from "@/lib/draft-inbox";
import { removeDraftInboxCacheItems } from "@/lib/draft-inbox-cache";
import { purgeDraftRecord, requireDraftAdmin } from "@/lib/draft-inbox-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const input = draftBulkDeleteSchema.parse(await request.json());
    const targets: DraftInboxItem[] = [];

    if (input.mode === "ids") {
      const ids = Array.from(new Set(input.ids || []));
      if (ids.length === 0) {
        return NextResponse.json(
          { error: "Chưa chọn bản nháp nào để xóa." },
          { status: 400 },
        );
      }
      const refs = ids.map((id) => adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${id}`));
      const snaps = await adminDb.getAll(...refs);
      for (const snap of snaps) {
        if (snap.exists) {
          targets.push({
            ...(snap.data() as Omit<DraftInboxItem, "id">),
            id: snap.id,
          });
        }
      }
    } else if (input.mode === "batch") {
      if (!input.batchId) {
        return NextResponse.json(
          { error: "Thiếu mã đợt chạy (batchId)." },
          { status: 400 },
        );
      }
      const snap = await adminDb
        .collection(DRAFT_INBOX_COLLECTION)
        .where("syncBatchId", "==", input.batchId)
        .limit(500)
        .get();
      for (const doc of snap.docs) {
        targets.push({
          ...(doc.data() as Omit<DraftInboxItem, "id">),
          id: doc.id,
        });
      }
    } else if (input.mode === "dismissed") {
      const snap = await adminDb
        .collection(DRAFT_INBOX_COLLECTION)
        .where("reviewStatus", "==", "dismissed")
        .limit(500)
        .get();
      for (const doc of snap.docs) {
        targets.push({
          ...(doc.data() as Omit<DraftInboxItem, "id">),
          id: doc.id,
        });
      }
    } else if (input.mode === "pending_duplicates") {
      const snap = await adminDb
        .collection(DRAFT_INBOX_COLLECTION)
        .where("reviewStatus", "==", "pending")
        .limit(500)
        .get();
      for (const doc of snap.docs) {
        const item = {
          ...(doc.data() as Omit<DraftInboxItem, "id">),
          id: doc.id,
        };
        if (
          Array.isArray(item.duplicateWarnings) &&
          item.duplicateWarnings.length > 0
        ) {
          targets.push(item);
        }
      }
    }

    let deletedDrafts = 0;
    let deletedImages = 0;
    let failedImages = 0;
    let deletedApartments = 0;

    for (const item of targets) {
      const res = await purgeDraftRecord(item, {
        deletePublishedApartment: Boolean(input.deletePublishedApartments),
      });
      deletedDrafts += 1;
      deletedImages += res.deletedImages;
      failedImages += res.failedImages;
      if (res.deletedApartmentId) deletedApartments += 1;
    }

    removeDraftInboxCacheItems(targets.map((item) => item.id));

    return NextResponse.json({
      ok: true,
      deletedDrafts,
      deletedImages,
      failedImages,
      deletedApartments,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Yêu cầu xóa hàng loạt không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/draft-inbox/bulk-delete error:", error);
    return NextResponse.json(
      { error: "Không thể xóa hàng loạt bản nháp." },
      { status: 500 },
    );
  }
}
