import type {
  DraftBatchSummary,
  DraftInboxCounts,
  DraftInboxItem,
} from "@/lib/draft-inbox";

const DRAFT_LIST_CACHE_KEY = "hr_draft_inbox_cache_v1";
const PENDING_QUEUE_KEY = "tpsync_pending_draft_queue";
const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 phút; cập nhật in-place khi duyệt/bỏ qua/xóa

export interface DraftInboxClientSnapshot {
  fetchedAt: number;
  items: DraftInboxItem[];
  counts: DraftInboxCounts;
  batches: DraftBatchSummary[];
  totalUploadedBytes: number;
}

export function recomputeDraftInboxStats(items: DraftInboxItem[]): {
  counts: DraftInboxCounts;
  batches: DraftBatchSummary[];
  totalUploadedBytes: number;
} {
  const counts: DraftInboxCounts = {
    pending: 0,
    pushSuggestions: 0,
    published: 0,
    dismissed: 0,
    total: items.length,
    withDuplicates: 0,
  };
  const batchMap = new Map<string, DraftBatchSummary>();
  let totalUploadedBytes = 0;

  for (const item of items) {
    const bytes = Math.max(0, Number(item.uploadedBytes) || 0);
    totalUploadedBytes += bytes;
    const isPushSuggestion = item.entryType === "push_suggestion";

    if (item.reviewStatus === "pending") {
      if (isPushSuggestion) counts.pushSuggestions += 1;
      else counts.pending += 1;
    } else if (item.reviewStatus === "published") {
      counts.published += 1;
    } else if (item.reviewStatus === "dismissed") {
      counts.dismissed += 1;
    }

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
  return { counts, batches, totalUploadedBytes };
}

export function readDraftInboxClientCache(): DraftInboxClientSnapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(DRAFT_LIST_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraftInboxClientSnapshot;
    if (
      !parsed ||
      typeof parsed.fetchedAt !== "number" ||
      !Array.isArray(parsed.items)
    ) {
      return null;
    }
    if (Date.now() - parsed.fetchedAt >= CLIENT_CACHE_TTL_MS) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeDraftInboxClientCache(
  items: DraftInboxItem[],
  stats?: {
    counts: DraftInboxCounts;
    batches: DraftBatchSummary[];
    totalUploadedBytes: number;
  },
) {
  if (typeof window === "undefined") return;
  try {
    const computed = stats ?? recomputeDraftInboxStats(items);
    const snapshot: DraftInboxClientSnapshot = {
      fetchedAt: Date.now(),
      items,
      counts: computed.counts,
      batches: computed.batches,
      totalUploadedBytes: computed.totalUploadedBytes,
    };
    window.sessionStorage.setItem(
      DRAFT_LIST_CACHE_KEY,
      JSON.stringify(snapshot),
    );
  } catch {
    // Vượt quota sessionStorage (rất nhiều nháp) -> bỏ qua an toàn, server RAM cache vẫn phục vụ 0 reads
  }
}

export function patchDraftInboxClientCacheItem(
  id: string,
  patch: Partial<DraftInboxItem>,
) {
  const existing = readDraftInboxClientCache();
  if (!existing) return;
  const nextItems = existing.items.map((item) =>
    item.id === id ? { ...item, ...patch } : item,
  );
  writeDraftInboxClientCache(nextItems);
}

export function removeDraftInboxClientCacheItems(ids: Iterable<string>) {
  const existing = readDraftInboxClientCache();
  if (!existing) return;
  const idSet = new Set(ids);
  if (idSet.size === 0) return;
  const nextItems = existing.items.filter((item) => !idSet.has(item.id));
  writeDraftInboxClientCache(nextItems);
}

export function writePendingDraftQueue(ids: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(PENDING_QUEUE_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

export function readPendingDraftQueue(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(PENDING_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string" && x.length > 0)
      : [];
  } catch {
    return [];
  }
}

/** Xóa draftId vừa xử lý khỏi hàng đợi và trả về draftId chờ duyệt kế tiếp (0 Firestore reads). */
export function advancePendingDraftQueue(completedId: string): string | null {
  const queue = readPendingDraftQueue();
  const idx = queue.indexOf(completedId);
  const remaining = queue.filter((id) => id !== completedId);
  writePendingDraftQueue(remaining);
  if (remaining.length === 0) return null;
  if (idx >= 0 && idx < remaining.length) return remaining[idx];
  return remaining[0];
}
