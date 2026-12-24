import { NextRequest, NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { todayVietnamIso } from "@/lib/apartment-availability";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { patchCachedApartments } from "@/lib/apartment-snapshot";
import {
  DRAFT_INBOX_COLLECTION,
  type DraftInboxItem,
} from "@/lib/draft-inbox";
import { patchDraftInboxCacheItem } from "@/lib/draft-inbox-cache";
import { requireDraftAdmin } from "@/lib/draft-inbox-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{3,128}$/;
const BATCH_LIMIT = 400;

const batchPushSchema = z.object({
  items: z
    .array(
      z.object({
        draftId: z.string().trim().regex(DOC_ID_PATTERN, "Mã bản nháp không hợp lệ."),
        apartmentId: z.string().trim().regex(DOC_ID_PATTERN, "Mã căn hộ không hợp lệ."),
        publicNumber: z.number().int().positive().nullable().optional(),
        reviewNotes: z.string().trim().max(500).optional(),
      }),
    )
    .min(1)
    .max(200),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const { items } = batchPushSchema.parse(await request.json());

    // 1. Kiểm tra tồn tại của các căn live trước để 1 căn bị xóa không làm sập cả lô writeBatch
    const uniqueAptIds = Array.from(new Set(items.map((it) => it.apartmentId)));
    const aptRefs = uniqueAptIds.map((id) => adminDb.doc(`apartments/${id}`));
    const aptSnaps = await adminDb.getAll(...aptRefs, { fieldMask: ["publicNumber"] });

    const existingAptIds: string[] = [];
    const aptPublicNumbers = new Map<string, number | null>();
    const missingApartmentIds: string[] = [];
    for (const snap of aptSnaps) {
      if (!snap.exists) {
        missingApartmentIds.push(snap.id);
        continue;
      }
      existingAptIds.push(snap.id);
      const pn = snap.data()?.publicNumber;
      aptPublicNumbers.set(
        snap.id,
        typeof pn === "number" && Number.isSafeInteger(pn) && pn > 0 ? pn : null,
      );
    }

    const existingAptSet = new Set(existingAptIds);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const today = todayVietnamIso(new Date(nowMs));

    // 2. Push tất cả căn live tồn tại với timestamp giảm dần để giữ thứ tự
    for (let i = 0; i < existingAptIds.length; i += BATCH_LIMIT) {
      const chunk = existingAptIds.slice(i, i + BATCH_LIMIT);
      const batch = adminDb.batch();
      chunk.forEach((aptId, offset) => {
        const ts = Timestamp.fromMillis(nowMs + (existingAptIds.length - (i + offset)));
        batch.update(adminDb.doc(`apartments/${aptId}`), {
          status: "available",
          manualUnconfirmed: false,
          availabilityCheckedAt: today,
          expectedAvailableDate: "",
          updatedAt: ts,
          createdAt: ts,
        });
      });
      await batch.commit();
    }

    // 3. Chốt trạng thái các bản nháp gợi ý push tương ứng trong cùng 1 lượt writeBatch
    const uniqueDraftItems = Array.from(
      new Map(items.map((it) => [it.draftId, it])).values(),
    );
    const draftRefs = uniqueDraftItems.map((it) =>
      adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${it.draftId}`),
    );
    const draftSnaps = await adminDb.getAll(...draftRefs, {
      fieldMask: ["reviewStatus", "publishedApartmentId"],
    });
    const draftById = new Map(uniqueDraftItems.map((it) => [it.draftId, it]));

    const resolvedDrafts: Array<{
      draftId: string;
      apartmentId: string;
      publicNumber: number | null;
      patch: Partial<DraftInboxItem>;
    }> = [];
    const failedDrafts: Array<{ draftId: string; apartmentId: string; reason: string }> = [];

    for (const snap of draftSnaps) {
      const req = draftById.get(snap.id);
      if (!req) continue;
      if (!existingAptSet.has(req.apartmentId)) {
        failedDrafts.push({
          draftId: snap.id,
          apartmentId: req.apartmentId,
          reason: "Căn hộ trên web không còn tồn tại.",
        });
        continue;
      }
      if (!snap.exists) {
        failedDrafts.push({
          draftId: snap.id,
          apartmentId: req.apartmentId,
          reason: "Không tìm thấy bản nháp.",
        });
        continue;
      }
      const data = snap.data() || {};
      if (
        data.reviewStatus === "published" &&
        data.publishedApartmentId &&
        data.publishedApartmentId !== req.apartmentId
      ) {
        failedDrafts.push({
          draftId: snap.id,
          apartmentId: req.apartmentId,
          reason: "Bản nháp đã gắn với một căn hộ khác.",
        });
        continue;
      }
      const publicNumber = req.publicNumber ?? aptPublicNumbers.get(req.apartmentId) ?? null;
      const patch: Partial<DraftInboxItem> = {
        reviewStatus: "published",
        publishedApartmentId: req.apartmentId,
        publishedPublicNumber: publicNumber,
        matchedLiveApartmentId: req.apartmentId,
        feedbackDecision: "confirmed_dup_push",
        feedbackAt: nowIso,
        reviewNotes: req.reviewNotes || "Push nhanh (khớp sạch · làm mới 20 ngày)",
        reviewedByUid: auth.actor.uid,
        reviewedByName: auth.actor.displayName,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      };
      resolvedDrafts.push({
        draftId: snap.id,
        apartmentId: req.apartmentId,
        publicNumber,
        patch,
      });
    }

    for (let i = 0; i < resolvedDrafts.length; i += BATCH_LIMIT) {
      const chunk = resolvedDrafts.slice(i, i + BATCH_LIMIT);
      const batch = adminDb.batch();
      for (const entry of chunk) {
        batch.update(
          adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${entry.draftId}`),
          entry.patch,
        );
      }
      await batch.commit();
    }

    for (const entry of resolvedDrafts) {
      patchDraftInboxCacheItem(entry.draftId, entry.patch);
    }

    if (existingAptIds.length > 0) {
      patchCachedApartments(
        existingAptIds.map((aptId, offset) => {
          const tsSec = Math.floor((nowMs + (existingAptIds.length - offset)) / 1000);
          return {
            id: aptId,
            aptPatch: {
              status: "available",
              manualUnconfirmed: false,
              availabilityCheckedAt: today,
              expectedAvailableDate: "",
              updatedAt: { seconds: tsSec, nanoseconds: 0 },
              createdAt: { seconds: tsSec, nanoseconds: 0 },
            },
          };
        }),
        { reason: "api_draft_batch_push" },
      );
      await revalidateApartmentListings(
        existingAptIds.length <= 50 ? existingAptIds : undefined,
        { scope: "public_listing", ramPatched: true },
      ).catch((err) => {
        console.warn("POST /api/draft-inbox/batch-push: revalidateApartmentListings failed:", err);
      });
    }

    return NextResponse.json(
      {
        ok: true,
        pushedApartmentIds: existingAptIds,
        missingApartmentIds,
        resolvedDrafts: resolvedDrafts.map(({ draftId, apartmentId, publicNumber }) => ({
          draftId,
          apartmentId,
          publicNumber,
        })),
        failedDrafts,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Yêu cầu push nhanh không hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("POST /api/draft-inbox/batch-push error:", error);
    return NextResponse.json(
      { error: "Không thể push nhanh hàng loạt." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
