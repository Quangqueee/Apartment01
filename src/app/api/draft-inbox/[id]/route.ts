import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import {
  DRAFT_INBOX_COLLECTION,
  draftInboxPatchSchema,
  type DraftInboxItem,
} from "@/lib/draft-inbox";
import {
  findCachedDraftInboxItem,
  patchDraftInboxCacheItem,
  removeDraftInboxCacheItems,
} from "@/lib/draft-inbox-cache";
import {
  deleteDraftStorageObjects,
  purgeDraftRecord,
  requireDraftAdmin,
} from "@/lib/draft-inbox-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{3,128}$/;

function parseValidId(rawId: string): string | null {
  const id = (rawId || "").trim();
  return DOC_ID_PATTERN.test(id) ? id : null;
}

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
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const { id: rawId } = await context.params;
    const id = parseValidId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "Mã bản nháp không hợp lệ." },
        { status: 400 },
      );
    }

    const forceFresh = request.nextUrl.searchParams.get("fresh") === "1";
    if (!forceFresh) {
      const cached = findCachedDraftInboxItem(id);
      if (cached) {
        return NextResponse.json({ item: cached, fromCache: true });
      }
    }

    const snap = await adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${id}`).get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy bản nháp này." },
        { status: 404 },
      );
    }

    const item: DraftInboxItem = {
      ...(snap.data() as Omit<DraftInboxItem, "id">),
      id: snap.id,
    };
    return NextResponse.json({ item });
  } catch (error) {
    console.error("GET /api/draft-inbox/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể tải chi tiết bản nháp." },
      { status: 500 },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const response = await handlePATCH(request, context);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handlePATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const { id: rawId } = await context.params;
    const id = parseValidId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "Mã bản nháp không hợp lệ." },
        { status: 400 },
      );
    }

    const parsed = draftInboxPatchSchema.parse(await request.json());
    const ref = adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${id}`);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy bản nháp này." },
        { status: 404 },
      );
    }

    const current = {
      ...(snap.data() as Omit<DraftInboxItem, "id">),
      id: snap.id,
    };
    const nowIso = new Date().toISOString();

    if (parsed.action === "mark_published") {
      if (
        current.reviewStatus === "published" &&
        current.publishedApartmentId &&
        current.publishedApartmentId !== parsed.publishedApartmentId
      ) {
        return NextResponse.json(
          { error: "Bản nháp này đã được đăng thành một căn hộ khác." },
          { status: 409 },
        );
      }

      const autoFeedback =
        parsed.feedbackDecision ??
        (current.entryType !== "push_suggestion" &&
        Array.isArray(current.duplicateWarnings) &&
        current.duplicateWarnings.length > 0
          ? "false_positive_published"
          : undefined);

      const publishPatch = {
        reviewStatus: "published" as const,
        publishedApartmentId: parsed.publishedApartmentId,
        publishedPublicNumber: parsed.publishedPublicNumber ?? null,
        partnerSyncStatus: parsed.partnerSyncStatus || "",
        ...(autoFeedback
          ? { feedbackDecision: autoFeedback, feedbackAt: nowIso }
          : {}),
        reviewedByUid: auth.actor.uid,
        reviewedByName: auth.actor.displayName,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      };
      await ref.update(publishPatch);
      patchDraftInboxCacheItem(id, publishPatch);

      let cleanup = { deleted: 0, failed: 0 };
      if (Array.isArray(parsed.keptImageUrls) && current.storagePaths?.length) {
        cleanup = await deleteDraftStorageObjects(
          current.storagePaths,
          parsed.keptImageUrls,
        );
      }

      return NextResponse.json({
        ok: true,
        reviewStatus: "published",
        publishedApartmentId: parsed.publishedApartmentId,
        cleanup,
      });
    }

    if (parsed.action === "dismiss") {
      if (current.reviewStatus === "published") {
        return NextResponse.json(
          { error: "Bản nháp đã đăng không thể chuyển sang bỏ qua." },
          { status: 409 },
        );
      }
      const dismissFeedback =
        parsed.feedbackDecision ??
        (Array.isArray(current.duplicateWarnings) &&
        current.duplicateWarnings.length > 0
          ? "confirmed_dup_dismiss"
          : undefined);
      const dismissPatch = {
        reviewStatus: "dismissed" as const,
        reviewNotes: parsed.reviewNotes || "",
        ...(dismissFeedback
          ? { feedbackDecision: dismissFeedback, feedbackAt: nowIso }
          : {}),
        reviewedByUid: auth.actor.uid,
        reviewedByName: auth.actor.displayName,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      };
      await ref.update(dismissPatch);
      patchDraftInboxCacheItem(id, dismissPatch);
      return NextResponse.json({ ok: true, reviewStatus: "dismissed" });
    }

    if (parsed.action === "record_feedback") {
      const patchPayload: Record<string, unknown> = {
        feedbackDecision: parsed.feedbackDecision,
        feedbackAt: nowIso,
        updatedAt: nowIso,
      };
      if (parsed.targetApartmentId) {
        patchPayload.matchedLiveApartmentId = parsed.targetApartmentId;
      }
      if (parsed.reviewNotes) {
        patchPayload.reviewNotes = parsed.reviewNotes;
      }
      if (parsed.resolveAs && current.reviewStatus === "pending") {
        patchPayload.reviewStatus = parsed.resolveAs;
        patchPayload.reviewedByUid = auth.actor.uid;
        patchPayload.reviewedByName = auth.actor.displayName;
        patchPayload.reviewedAt = nowIso;
        if (parsed.resolveAs === "published" && parsed.targetApartmentId) {
          patchPayload.publishedApartmentId = parsed.targetApartmentId;
          patchPayload.publishedPublicNumber = parsed.targetPublicNumber ?? null;
        }
      }
      await ref.update(patchPayload);
      patchDraftInboxCacheItem(id, patchPayload as Partial<DraftInboxItem>);
      return NextResponse.json({
        ok: true,
        feedbackDecision: parsed.feedbackDecision,
        reviewStatus: (patchPayload.reviewStatus as string) || current.reviewStatus,
      });
    }

    if (current.reviewStatus === "published") {
      return NextResponse.json(
        { error: "Bản nháp đã đăng không thể khôi phục về chờ duyệt." },
        { status: 409 },
      );
    }
    const restorePatch = {
      reviewStatus: "pending" as const,
      reviewNotes: "",
      updatedAt: nowIso,
    };
    await ref.update(restorePatch);
    patchDraftInboxCacheItem(id, restorePatch);
    return NextResponse.json({ ok: true, reviewStatus: "pending" });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu cập nhật không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("PATCH /api/draft-inbox/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật bản nháp." },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const response = await handleDELETE(request, context);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleDELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const { id: rawId } = await context.params;
    const id = parseValidId(rawId);
    if (!id) {
      return NextResponse.json(
        { error: "Mã bản nháp không hợp lệ." },
        { status: 400 },
      );
    }

    const deleteApartment =
      request.nextUrl.searchParams.get("deleteApartment") === "1";

    const ref = adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${id}`);
    const snap = await ref.get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy bản nháp này." },
        { status: 404 },
      );
    }

    const current: DraftInboxItem = {
      ...(snap.data() as Omit<DraftInboxItem, "id">),
      id: snap.id,
    };

    const result = await purgeDraftRecord(current, {
      deletePublishedApartment: deleteApartment,
    });
    removeDraftInboxCacheItems([id]);

    return NextResponse.json({
      ok: true,
      id,
      cleanup: { deleted: result.deletedImages, failed: result.failedImages },
      deletedApartmentId: result.deletedApartmentId || null,
    });
  } catch (error) {
    console.error("DELETE /api/draft-inbox/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể xóa bản nháp." },
      { status: 500 },
    );
  }
}
