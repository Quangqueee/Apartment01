import { NextRequest, NextResponse } from "next/server";
import {
  type DraftBatchSummary,
  type DraftInboxCounts,
  type DraftInboxStatus,
} from "@/lib/draft-inbox";
import { getCachedDraftInboxItems } from "@/lib/draft-inbox-cache";
import { requireDraftAdmin } from "@/lib/draft-inbox-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_FILTERS = new Set([
  "all",
  "pending",
  "push_suggestions",
  "published",
  "dismissed",
]);

export async function GET(request: NextRequest) {
  const response = await handleGET(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

async function handleGET(request: NextRequest) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const sp = request.nextUrl.searchParams;
    const statusParam = (sp.get("status") || "all").toLowerCase();
    const statusFilter = VALID_FILTERS.has(statusParam)
      ? (statusParam as "all" | "push_suggestions" | DraftInboxStatus)
      : "all";

    const forceFresh = sp.get("fresh") === "1";
    const rawLimit = Number(sp.get("limit") || "2000");
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(2000, Math.floor(rawLimit)))
      : 2000;
    const rawOffset = Number(sp.get("offset") || "0");
    const offset = Number.isFinite(rawOffset)
      ? Math.max(0, Math.floor(rawOffset))
      : 0;
    const excludeId = (sp.get("excludeId") || "").trim();

    const { items: allItems, fromCache } = await getCachedDraftInboxItems({
      forceFresh,
    });

    const counts: DraftInboxCounts = {
      pending: 0,
      pushSuggestions: 0,
      published: 0,
      dismissed: 0,
      total: allItems.length,
      withDuplicates: 0,
    };

    const batchMap = new Map<string, DraftBatchSummary>();
    let totalUploadedBytes = 0;

    for (const item of allItems) {
      const bytes = Math.max(0, Number(item.uploadedBytes) || 0);
      totalUploadedBytes += bytes;
      const isPushSuggestion = item.entryType === "push_suggestion";

      if (item.reviewStatus === "pending") {
        if (isPushSuggestion) counts.pushSuggestions += 1;
        else counts.pending += 1;
      } else if (item.reviewStatus === "published") counts.published += 1;
      else if (item.reviewStatus === "dismissed") counts.dismissed += 1;

      if (
        item.reviewStatus === "pending" &&
        !isPushSuggestion &&
        Array.isArray(item.duplicateWarnings) &&
        item.duplicateWarnings.length > 0
      ) {
        counts.withDuplicates += 1;
      }

      if (item.syncBatchId) {
        const prev = batchMap.get(item.syncBatchId) || {
          batchId: item.syncBatchId,
          total: 0,
          pending: 0,
          published: 0,
          dismissed: 0,
          uploadedBytes: 0,
          latestAt: item.createdAt || "",
        };
        prev.total += 1;
        prev.uploadedBytes += bytes;
        if (item.reviewStatus === "pending") prev.pending += 1;
        else if (item.reviewStatus === "published") prev.published += 1;
        else if (item.reviewStatus === "dismissed") prev.dismissed += 1;
        if ((item.createdAt || "") > prev.latestAt) {
          prev.latestAt = item.createdAt || "";
        }
        batchMap.set(item.syncBatchId, prev);
      }
    }

    const batches = Array.from(batchMap.values()).sort((a, b) =>
      b.latestAt.localeCompare(a.latestAt),
    );

    const filtered = allItems.filter((item) => {
      if (excludeId && item.id === excludeId) return false;
      const isPush = item.entryType === "push_suggestion";
      if (statusFilter === "all") return true;
      if (statusFilter === "push_suggestions") {
        return item.reviewStatus === "pending" && isPush;
      }
      if (statusFilter === "pending") {
        return item.reviewStatus === "pending" && !isPush;
      }
      return item.reviewStatus === statusFilter;
    });

    const items = filtered.slice(offset, offset + limit);
    const hasMore = offset + items.length < filtered.length;

    return NextResponse.json({
      items,
      counts,
      batches,
      totalUploadedBytes,
      totalFiltered: filtered.length,
      hasMore,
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
