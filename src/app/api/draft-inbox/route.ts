import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/firebase/admin-init";
import {
  DRAFT_INBOX_COLLECTION,
  computeDraftCleanPushSummary,
  computeDraftInboxGlobalStats,
  filterDraftInboxItems,
  isDraftQuickApprovable,
  toLiteDraftInboxItem,
  type DraftInboxItem,
  type DraftStatusTabFilter,
} from "@/lib/draft-inbox";
import { getCachedDraftInboxItems } from "@/lib/draft-inbox-cache";
import { requireDraftAdmin } from "@/lib/draft-inbox-server";
import { analyzePushSuggestionItem } from "@/lib/push-suggestion-diff";
import { loadPushLiveComparisonMap } from "@/lib/push-suggestion-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_FILTERS = new Set<DraftStatusTabFilter>([
  "all",
  "pending",
  "push_suggestions",
  "published",
  "dismissed",
]);

const DOC_ID_RE = /^[a-zA-Z0-9_-]{3,128}$/;

export async function GET(request: NextRequest) {
  const response = await handleGET(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleGET(request: NextRequest) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const sp = request.nextUrl.searchParams;
    const forceFresh = sp.get("fresh") === "1";

    // Chế độ nạp chi tiết đầy đủ theo danh sách ID (phục vụ Duyệt nhanh hàng loạt từ RAM cache 0 reads)
    const idsParam = (sp.get("ids") || "").trim();
    if (idsParam) {
      const requestedIds = Array.from(
        new Set(
          idsParam
            .split(",")
            .map((id) => id.trim())
            .filter((id) => DOC_ID_RE.test(id)),
        ),
      ).slice(0, 60);

      if (requestedIds.length === 0) {
        return NextResponse.json({ items: [], fromCache: true });
      }

      const { items: allItems, fromCache } = await getCachedDraftInboxItems({
        forceFresh,
      });
      const byId = new Map(allItems.map((it) => [it.id, it]));
      const missingIds = requestedIds.filter((id) => !byId.has(id));
      if (missingIds.length > 0) {
        const refs = missingIds.map((id) =>
          adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${id}`),
        );
        const snaps = await adminDb.getAll(...refs);
        for (const snap of snaps) {
          if (snap.exists) {
            byId.set(snap.id, {
              ...(snap.data() as Omit<DraftInboxItem, "id">),
              id: snap.id,
            });
          }
        }
      }

      const hydrated = requestedIds
        .map((id) => byId.get(id))
        .filter((it): it is DraftInboxItem => Boolean(it));

      const pushSubset = hydrated.filter(
        (it) =>
          it.entryType === "push_suggestion" && it.reviewStatus === "pending",
      );
      if (pushSubset.length > 0) {
        const liveMap = await loadPushLiveComparisonMap(pushSubset, {
          forceFresh,
        });
        const enriched = hydrated.map((it) =>
          it.entryType === "push_suggestion" && it.reviewStatus === "pending"
            ? {
                ...it,
                pushAnalysis: analyzePushSuggestionItem(it, liveMap),
              }
            : it,
        );
        return NextResponse.json({ items: enriched, fromCache });
      }

      return NextResponse.json({ items: hydrated, fromCache });
    }

    const statusParam = (sp.get("status") || "all").toLowerCase();
    const statusFilter: DraftStatusTabFilter = VALID_FILTERS.has(
      statusParam as DraftStatusTabFilter,
    )
      ? (statusParam as DraftStatusTabFilter)
      : "all";

    const isLite = sp.get("lite") === "1";
    const defaultLimit = isLite ? "50" : "2000";
    const rawLimit = Number(sp.get("limit") || defaultLimit);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(2000, Math.floor(rawLimit)))
      : isLite
        ? 50
        : 2000;
    const rawOffset = Number(sp.get("offset") || "0");
    const offset = Number.isFinite(rawOffset)
      ? Math.max(0, Math.floor(rawOffset))
      : 0;
    const excludeId = (sp.get("excludeId") || "").trim();
    const district = (sp.get("district") || "all").trim();
    const batchId = (sp.get("batchId") || "all").trim();
    const onlyDuplicates =
      sp.get("onlyDuplicates") === "1" || sp.get("onlyDuplicates") === "true";
    const dateFrom = (sp.get("dateFrom") || "").trim();
    const dateTo = (sp.get("dateTo") || "").trim();
    const q = (sp.get("q") || "").trim();

    const { items: allItems, fromCache } = await getCachedDraftInboxItems({
      forceFresh,
    });

    const { counts, batches, totalUploadedBytes } =
      computeDraftInboxGlobalStats(allItems);

    const filtered = filterDraftInboxItems(allItems, {
      status: statusFilter,
      district,
      batchId,
      onlyDuplicates,
      dateFrom,
      dateTo,
      q,
      excludeId,
    });

    const filteredIds = filtered.map((item) => item.id);
    const pendingQueueIds =
      statusFilter === "pending"
        ? filteredIds
        : allItems
            .filter(
              (it) =>
                it.reviewStatus === "pending" &&
                it.entryType !== "push_suggestion",
            )
            .map((it) => it.id);
    const quickApprovableIds = filtered
      .filter(isDraftQuickApprovable)
      .map((item) => item.id);

    let enrichedFiltered = filtered;
    let cleanPushSummary = {
      cleanMatches: [] as ReturnType<typeof computeDraftCleanPushSummary>["cleanMatches"],
      substantiveDiffMatches: [] as ReturnType<typeof computeDraftCleanPushSummary>["substantiveDiffMatches"],
      substantiveDiffCount: 0,
      manualSeoDiffCount: 0,
      skippedCount: 0,
      partialImageCount: 0,
    };

    if (statusFilter === "push_suggestions" || statusFilter === "all") {
      const pendingPushItems = filtered.filter(
        (it) =>
          it.reviewStatus === "pending" && it.entryType === "push_suggestion",
      );
      if (pendingPushItems.length > 0) {
        const liveMap = await loadPushLiveComparisonMap(pendingPushItems, {
          forceFresh,
        });
        enrichedFiltered = filtered.map((it) =>
          it.reviewStatus === "pending" && it.entryType === "push_suggestion"
            ? { ...it, pushAnalysis: analyzePushSuggestionItem(it, liveMap) }
            : it,
        );
        cleanPushSummary = computeDraftCleanPushSummary(
          enrichedFiltered,
          liveMap,
        );
      }
    }

    const sliced = enrichedFiltered.slice(offset, offset + limit);
    const items = isLite ? sliced.map(toLiteDraftInboxItem) : sliced;
    const hasMore = offset + items.length < filtered.length;

    return NextResponse.json({
      items,
      counts,
      batches,
      totalUploadedBytes,
      totalFiltered: filtered.length,
      hasMore,
      filteredIds,
      pendingQueueIds,
      quickApprovableIds,
      cleanPushSummary,
      fromCache,
    });
  } catch (error) {
    console.error("GET /api/draft-inbox error:", error);
    return NextResponse.json(
      { error: "Không thể tải hộp thư nháp." },
      { status: 500 },
    );
  }
}
