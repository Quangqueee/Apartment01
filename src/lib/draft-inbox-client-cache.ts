import {
  computeDraftInboxGlobalStats,
  isFullDraftInboxItem,
  toLiteDraftInboxItem,
  type DraftBatchSummary,
  type DraftCleanPushSummary,
  type DraftInboxCounts,
  type DraftInboxItem,
  type DraftInboxQueryFilter,
  type DraftStatusTabFilter,
} from "@/lib/draft-inbox";

const LEGACY_DRAFT_LIST_CACHE_KEY = "hr_draft_inbox_cache_v1";
export const DRAFT_QUERY_CACHE_KEY = "hr_draft_inbox_cache_v2";
export const DRAFT_DETAIL_CACHE_KEY = "hr_draft_detail_cache_v1";
const PENDING_QUEUE_KEY = "tpsync_pending_draft_queue";
const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 phút; cập nhật in-place khi duyệt/bỏ qua/xóa
const MAX_CACHED_QUERIES = 6;
const MAX_CACHED_ITEMS_PER_QUERY = 50;
const MAX_CACHED_DETAILS = 8;

export interface DraftInboxClientSnapshot {
  fetchedAt: number;
  items: DraftInboxItem[];
  counts: DraftInboxCounts;
  batches: DraftBatchSummary[];
  totalUploadedBytes: number;
}

export interface DraftInboxCachedQueryPage {
  queryKey: string;
  status: DraftStatusTabFilter;
  items: DraftInboxItem[];
  totalFiltered: number;
  hasMore: boolean;
  filteredIds: string[];
  quickApprovableIds: string[];
  cleanPushSummary: DraftCleanPushSummary;
  savedAt: number;
}

export interface DraftInboxQueryStore {
  fetchedAt: number;
  counts: DraftInboxCounts;
  batches: DraftBatchSummary[];
  totalUploadedBytes: number;
  pendingQueueIds: string[];
  queries: Record<string, DraftInboxCachedQueryPage>;
}

interface DraftDetailCacheStore {
  entries: Array<{ id: string; savedAt: number; item: DraftInboxItem }>;
}

export const recomputeDraftInboxStats = computeDraftInboxGlobalStats;

function getStorageSafe(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function purgeLegacyOverflowKey(storage: Storage) {
  try {
    storage.removeItem(LEGACY_DRAFT_LIST_CACHE_KEY);
  } catch {
    // ignore
  }
}

export function buildDraftInboxQueryKey(filter: DraftInboxQueryFilter): string {
  return JSON.stringify({
    s: filter.status || "pending",
    d: (filter.district || "all").trim(),
    b: (filter.batchId || "all").trim(),
    dup: Boolean(filter.onlyDuplicates) ? 1 : 0,
    f: (filter.dateFrom || "").trim(),
    t: (filter.dateTo || "").trim(),
    q: (filter.q || "").trim().toLowerCase(),
  });
}

function readQueryStoreRaw(): DraftInboxQueryStore | null {
  const storage = getStorageSafe();
  if (!storage) return null;
  purgeLegacyOverflowKey(storage);
  try {
    const raw = storage.getItem(DRAFT_QUERY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraftInboxQueryStore;
    if (
      !parsed ||
      typeof parsed.fetchedAt !== "number" ||
      !parsed.counts ||
      typeof parsed.queries !== "object" ||
      parsed.queries === null
    ) {
      return null;
    }
    if (Date.now() - parsed.fetchedAt >= CLIENT_CACHE_TTL_MS) {
      storage.removeItem(DRAFT_QUERY_CACHE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeQueryStoreRaw(store: DraftInboxQueryStore): boolean {
  const storage = getStorageSafe();
  if (!storage) return false;
  purgeLegacyOverflowKey(storage);

  // Giới hạn tối đa MAX_CACHED_QUERIES truy vấn gần nhất (LRU) để luôn gọn nhẹ (< 200 KB)
  const sortedEntries = Object.entries(store.queries).sort(
    (a, b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0),
  );
  const trimmedQueries: Record<string, DraftInboxCachedQueryPage> = {};
  for (const [key, page] of sortedEntries.slice(0, MAX_CACHED_QUERIES)) {
    const cappedItems = (page.items || [])
      .slice(0, MAX_CACHED_ITEMS_PER_QUERY)
      .map(toLiteDraftInboxItem);
    trimmedQueries[key] = {
      ...page,
      items: cappedItems,
      hasMore: cappedItems.length < page.totalFiltered,
    };
  }

  const nextStore: DraftInboxQueryStore = {
    ...store,
    queries: trimmedQueries,
  };

  try {
    storage.setItem(DRAFT_QUERY_CACHE_KEY, JSON.stringify(nextStore));
    return true;
  } catch {
    // Nếu sessionStorage còn dữ liệu khác chiếm chỗ, giữ đúng 1 tab mới nhất
    try {
      const singleQueries: Record<string, DraftInboxCachedQueryPage> = {};
      if (sortedEntries[0]) {
        const [k, p] = sortedEntries[0];
        const capped = (p.items || [])
          .slice(0, MAX_CACHED_ITEMS_PER_QUERY)
          .map(toLiteDraftInboxItem);
        singleQueries[k] = {
          ...p,
          items: capped,
          hasMore: capped.length < p.totalFiltered,
        };
      }
      storage.setItem(
        DRAFT_QUERY_CACHE_KEY,
        JSON.stringify({ ...store, queries: singleQueries }),
      );
      return true;
    } catch {
      return false;
    }
  }
}

export function readDraftInboxQueryCache(queryKey: string): {
  page: DraftInboxCachedQueryPage;
  counts: DraftInboxCounts;
  batches: DraftBatchSummary[];
  totalUploadedBytes: number;
  pendingQueueIds: string[];
} | null {
  const store = readQueryStoreRaw();
  if (!store) return null;
  const page = store.queries[queryKey];
  if (!page || !Array.isArray(page.items)) return null;
  return {
    page,
    counts: store.counts,
    batches: store.batches || [],
    totalUploadedBytes: store.totalUploadedBytes || 0,
    pendingQueueIds: store.pendingQueueIds || [],
  };
}

export function writeDraftInboxQueryCache(params: {
  queryKey: string;
  status: DraftStatusTabFilter;
  items: DraftInboxItem[];
  totalFiltered: number;
  hasMore: boolean;
  filteredIds: string[];
  quickApprovableIds: string[];
  cleanPushSummary: DraftCleanPushSummary;
  counts: DraftInboxCounts;
  batches: DraftBatchSummary[];
  totalUploadedBytes: number;
  pendingQueueIds: string[];
}): boolean {
  const now = Date.now();
  const prev = readQueryStoreRaw();
  const nextQueries: Record<string, DraftInboxCachedQueryPage> = {
    ...(prev?.queries || {}),
    [params.queryKey]: {
      queryKey: params.queryKey,
      status: params.status,
      items: params.items.slice(0, MAX_CACHED_ITEMS_PER_QUERY).map(toLiteDraftInboxItem),
      totalFiltered: params.totalFiltered,
      hasMore: params.hasMore,
      filteredIds: params.filteredIds,
      quickApprovableIds: params.quickApprovableIds,
      cleanPushSummary: params.cleanPushSummary,
      savedAt: now,
    },
  };
  return writeQueryStoreRaw({
    fetchedAt: now,
    counts: params.counts,
    batches: params.batches,
    totalUploadedBytes: params.totalUploadedBytes,
    pendingQueueIds: params.pendingQueueIds,
    queries: nextQueries,
  });
}

export function clearDraftInboxClientCache(): void {
  const storage = getStorageSafe();
  if (!storage) return;
  try {
    storage.removeItem(LEGACY_DRAFT_LIST_CACHE_KEY);
    storage.removeItem(DRAFT_QUERY_CACHE_KEY);
    storage.removeItem(DRAFT_DETAIL_CACHE_KEY);
  } catch {
    // ignore
  }
}

/** Bộ nhớ đệm chi tiết đầy đủ (LRU 8 bản nháp gần nhất) cho Xem nhanh & Form duyệt đăng. */
export function readCachedDraftDetail(id: string): DraftInboxItem | null {
  const storage = getStorageSafe();
  if (!storage || !id) return null;
  try {
    const raw = storage.getItem(DRAFT_DETAIL_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DraftDetailCacheStore;
    if (!parsed || !Array.isArray(parsed.entries)) return null;
    const now = Date.now();
    const hit = parsed.entries.find(
      (e) => e.id === id && now - e.savedAt < CLIENT_CACHE_TTL_MS,
    );
    if (!hit || !isFullDraftInboxItem(hit.item)) return null;
    return hit.item;
  } catch {
    return null;
  }
}

export function writeCachedDraftDetail(item: DraftInboxItem): void {
  const storage = getStorageSafe();
  if (!storage || !isFullDraftInboxItem(item)) return;
  try {
    const now = Date.now();
    const raw = storage.getItem(DRAFT_DETAIL_CACHE_KEY);
    const prev: DraftDetailCacheStore = raw ? JSON.parse(raw) : { entries: [] };
    const filtered = Array.isArray(prev.entries)
      ? prev.entries.filter(
          (e) => e.id !== item.id && now - e.savedAt < CLIENT_CACHE_TTL_MS,
        )
      : [];
    const nextEntries = [{ id: item.id, savedAt: now, item }, ...filtered].slice(
      0,
      MAX_CACHED_DETAILS,
    );
    storage.setItem(
      DRAFT_DETAIL_CACHE_KEY,
      JSON.stringify({ entries: nextEntries } satisfies DraftDetailCacheStore),
    );
  } catch {
    // ignore
  }
}

function itemBelongsInStatusTab(
  item: DraftInboxItem,
  tab: DraftStatusTabFilter,
): boolean {
  const isPush = item.entryType === "push_suggestion";
  if (tab === "all") return true;
  if (tab === "push_suggestions") {
    return item.reviewStatus === "pending" && isPush;
  }
  if (tab === "pending") {
    return item.reviewStatus === "pending" && !isPush;
  }
  return item.reviewStatus === tab;
}

function adjustGlobalCountsOnStatusChange(
  counts: DraftInboxCounts,
  before: DraftInboxItem,
  after: DraftInboxItem,
): DraftInboxCounts {
  if (before.reviewStatus === after.reviewStatus) return counts;
  const next = { ...counts };
  const isPush = before.entryType === "push_suggestion";
  const hadDup =
    !isPush &&
    Array.isArray(before.duplicateWarnings) &&
    before.duplicateWarnings.length > 0;

  if (before.reviewStatus === "pending") {
    if (isPush) next.pushSuggestions = Math.max(0, next.pushSuggestions - 1);
    else {
      next.pending = Math.max(0, next.pending - 1);
      if (hadDup) next.withDuplicates = Math.max(0, next.withDuplicates - 1);
    }
  } else if (before.reviewStatus === "published") {
    next.published = Math.max(0, next.published - 1);
  } else if (before.reviewStatus === "dismissed") {
    next.dismissed = Math.max(0, next.dismissed - 1);
  }

  if (after.reviewStatus === "pending") {
    if (isPush) next.pushSuggestions += 1;
    else {
      next.pending += 1;
      if (hadDup) next.withDuplicates += 1;
    }
  } else if (after.reviewStatus === "published") {
    next.published += 1;
  } else if (after.reviewStatus === "dismissed") {
    next.dismissed += 1;
  }
  return next;
}

export function patchDraftInboxClientCacheItem(
  id: string,
  patch: Partial<DraftInboxItem>,
) {
  if (!id) return;
  const cachedDetail = readCachedDraftDetail(id);
  if (cachedDetail) {
    writeCachedDraftDetail({ ...cachedDetail, ...patch });
  }

  const store = readQueryStoreRaw();
  if (!store) return;

  let foundOriginal: DraftInboxItem | null = cachedDetail;
  for (const page of Object.values(store.queries)) {
    const hit = page.items.find((it) => it.id === id);
    if (hit) {
      foundOriginal = hit;
      break;
    }
  }

  let nextCounts = store.counts;
  if (foundOriginal) {
    const merged = { ...foundOriginal, ...patch };
    nextCounts = adjustGlobalCountsOnStatusChange(
      store.counts,
      foundOriginal,
      merged,
    );
  }

  const nextQueries: Record<string, DraftInboxCachedQueryPage> = {};
  for (const [key, page] of Object.entries(store.queries)) {
    // Nếu trạng thái mới chuyển sang tab đích này mà item chưa nằm trong trang, xóa cache tab đích để nạp mới chuẩn xác
    if (
      patch.reviewStatus &&
      page.status === patch.reviewStatus &&
      !page.filteredIds.includes(id)
    ) {
      continue;
    }

    const idx = page.items.findIndex((it) => it.id === id);
    if (idx === -1 && !page.filteredIds.includes(id)) {
      nextQueries[key] = page;
      continue;
    }

    const baseItem = idx >= 0 ? page.items[idx] : foundOriginal;
    const updatedItem = baseItem ? { ...baseItem, ...patch } : null;
    const keepInTab = updatedItem
      ? itemBelongsInStatusTab(updatedItem, page.status)
      : false;

    if (keepInTab && updatedItem) {
      const nextItems =
        idx >= 0
          ? page.items.map((it) =>
              it.id === id ? toLiteDraftInboxItem(updatedItem) : it,
            )
          : page.items;
      nextQueries[key] = {
        ...page,
        items: nextItems,
      };
    } else {
      const nextItems = page.items.filter((it) => it.id !== id);
      const nextFilteredIds = page.filteredIds.filter((fid) => fid !== id);
      const nextTotal = Math.max(0, page.totalFiltered - 1);
      nextQueries[key] = {
        ...page,
        items: nextItems,
        filteredIds: nextFilteredIds,
        quickApprovableIds: page.quickApprovableIds.filter((qid) => qid !== id),
        cleanPushSummary: {
          ...page.cleanPushSummary,
          cleanMatches: page.cleanPushSummary.cleanMatches.filter(
            (m) => m.draftId !== id,
          ),
          substantiveDiffMatches: (
            page.cleanPushSummary.substantiveDiffMatches || []
          ).filter((m) => m.draftId !== id),
        },
        totalFiltered: nextTotal,
        hasMore: nextItems.length < nextTotal,
      };
    }
  }

  const nextPendingQueue =
    patch.reviewStatus && patch.reviewStatus !== "pending"
      ? store.pendingQueueIds.filter((qid) => qid !== id)
      : store.pendingQueueIds;

  writeQueryStoreRaw({
    ...store,
    counts: nextCounts,
    pendingQueueIds: nextPendingQueue,
    queries: nextQueries,
  });
}

export function removeDraftInboxClientCacheItems(ids: Iterable<string>) {
  const idSet = new Set(ids);
  if (idSet.size === 0) return;

  const storage = getStorageSafe();
  if (storage) {
    try {
      const rawDetail = storage.getItem(DRAFT_DETAIL_CACHE_KEY);
      if (rawDetail) {
        const parsed = JSON.parse(rawDetail) as DraftDetailCacheStore;
        if (Array.isArray(parsed.entries)) {
          storage.setItem(
            DRAFT_DETAIL_CACHE_KEY,
            JSON.stringify({
              entries: parsed.entries.filter((e) => !idSet.has(e.id)),
            }),
          );
        }
      }
    } catch {
      // ignore
    }
  }

  const store = readQueryStoreRaw();
  if (!store) return;

  const seenRemoved = new Map<string, DraftInboxItem>();
  for (const page of Object.values(store.queries)) {
    for (const it of page.items) {
      if (idSet.has(it.id) && !seenRemoved.has(it.id)) {
        seenRemoved.set(it.id, it);
      }
    }
  }

  const nextCounts = { ...store.counts };
  for (const removed of seenRemoved.values()) {
    nextCounts.total = Math.max(0, nextCounts.total - 1);
    const isPush = removed.entryType === "push_suggestion";
    if (removed.reviewStatus === "pending") {
      if (isPush) nextCounts.pushSuggestions = Math.max(0, nextCounts.pushSuggestions - 1);
      else {
        nextCounts.pending = Math.max(0, nextCounts.pending - 1);
        if (
          Array.isArray(removed.duplicateWarnings) &&
          removed.duplicateWarnings.length > 0
        ) {
          nextCounts.withDuplicates = Math.max(0, nextCounts.withDuplicates - 1);
        }
      }
    } else if (removed.reviewStatus === "published") {
      nextCounts.published = Math.max(0, nextCounts.published - 1);
    } else if (removed.reviewStatus === "dismissed") {
      nextCounts.dismissed = Math.max(0, nextCounts.dismissed - 1);
    }
  }

  const nextQueries: Record<string, DraftInboxCachedQueryPage> = {};
  for (const [key, page] of Object.entries(store.queries)) {
    const removedInQuery = page.filteredIds.filter((fid) => idSet.has(fid)).length;
    const nextItems = page.items.filter((it) => !idSet.has(it.id));
    const nextFilteredIds = page.filteredIds.filter((fid) => !idSet.has(fid));
    const nextTotal = Math.max(0, page.totalFiltered - removedInQuery);
    nextQueries[key] = {
      ...page,
      items: nextItems,
      filteredIds: nextFilteredIds,
      quickApprovableIds: page.quickApprovableIds.filter(
        (qid) => !idSet.has(qid),
      ),
      cleanPushSummary: {
        ...page.cleanPushSummary,
        cleanMatches: page.cleanPushSummary.cleanMatches.filter(
          (m) => !idSet.has(m.draftId),
        ),
        substantiveDiffMatches: (
          page.cleanPushSummary.substantiveDiffMatches || []
        ).filter((m) => !idSet.has(m.draftId)),
      },
      totalFiltered: nextTotal,
      hasMore: nextItems.length < nextTotal,
    };
  }

  writeQueryStoreRaw({
    ...store,
    counts: nextCounts,
    pendingQueueIds: store.pendingQueueIds.filter((qid) => !idSet.has(qid)),
    queries: nextQueries,
  });
}

// Tương thích ngược cho các caller đọc snapshot cơ bản
export function readDraftInboxClientCache(): DraftInboxClientSnapshot | null {
  const store = readQueryStoreRaw();
  if (!store) return null;
  const firstPage = Object.values(store.queries)[0];
  return {
    fetchedAt: store.fetchedAt,
    items: firstPage ? firstPage.items : [],
    counts: store.counts,
    batches: store.batches,
    totalUploadedBytes: store.totalUploadedBytes,
  };
}

export function writeDraftInboxClientCache(
  items: DraftInboxItem[],
  stats?: {
    counts: DraftInboxCounts;
    batches: DraftBatchSummary[];
    totalUploadedBytes: number;
  },
) {
  const computed = stats ?? computeDraftInboxGlobalStats(items);
  const queryKey = buildDraftInboxQueryKey({ status: "all" });
  writeDraftInboxQueryCache({
    queryKey,
    status: "all",
    items,
    totalFiltered: items.length,
    hasMore: items.length > MAX_CACHED_ITEMS_PER_QUERY,
    filteredIds: items.map((i) => i.id),
    quickApprovableIds: [],
    cleanPushSummary: {
      cleanMatches: [],
      substantiveDiffMatches: [],
      substantiveDiffCount: 0,
      manualSeoDiffCount: 0,
      skippedCount: 0,
      partialImageCount: 0,
    },
    counts: computed.counts,
    batches: computed.batches,
    totalUploadedBytes: computed.totalUploadedBytes,
    pendingQueueIds: items
      .filter(
        (it) =>
          it.reviewStatus === "pending" && it.entryType !== "push_suggestion",
      )
      .map((it) => it.id),
  });
}

export function writePendingDraftQueue(ids: string[]) {
  const storage = getStorageSafe();
  if (!storage) return;
  try {
    storage.setItem(PENDING_QUEUE_KEY, JSON.stringify(ids));
  } catch {
    // ignore
  }
}

export function readPendingDraftQueue(): string[] {
  const storage = getStorageSafe();
  if (!storage) return [];
  try {
    const raw = storage.getItem(PENDING_QUEUE_KEY);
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
