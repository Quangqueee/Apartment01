import { adminDb } from "@/firebase/admin-init";
import {
  DRAFT_INBOX_COLLECTION,
  type DraftInboxItem,
} from "@/lib/draft-inbox";

const DRAFT_CACHE_TTL_MS = 5 * 60 * 1000; // 5 phút; cập nhật in-place trên PATCH/DELETE -> 0 reads khi duyệt liên tiếp
export const DRAFT_CACHE_FETCH_LIMIT = 2000;

type DraftCacheEntry = {
  fetchedAt: number;
  items: DraftInboxItem[];
};

const globalDraftStore = globalThis as typeof globalThis & {
  __hrDraftInboxCache?: DraftCacheEntry | null;
};

export async function getCachedDraftInboxItems(options?: {
  forceFresh?: boolean;
}): Promise<{ items: DraftInboxItem[]; fromCache: boolean }> {
  const now = Date.now();
  const existing = globalDraftStore.__hrDraftInboxCache;
  if (
    !options?.forceFresh &&
    existing &&
    now - existing.fetchedAt < DRAFT_CACHE_TTL_MS
  ) {
    return { items: existing.items, fromCache: true };
  }

  const snap = await adminDb
    .collection(DRAFT_INBOX_COLLECTION)
    .orderBy("createdAt", "desc")
    .limit(DRAFT_CACHE_FETCH_LIMIT)
    .get();

  const items: DraftInboxItem[] = snap.docs.map((doc) => ({
    ...(doc.data() as Omit<DraftInboxItem, "id">),
    id: doc.id,
  }));
  globalDraftStore.__hrDraftInboxCache = { fetchedAt: now, items };
  return { items, fromCache: false };
}

export function findCachedDraftInboxItem(id: string): DraftInboxItem | null {
  const existing = globalDraftStore.__hrDraftInboxCache;
  if (!existing) return null;
  if (Date.now() - existing.fetchedAt >= DRAFT_CACHE_TTL_MS) return null;
  return existing.items.find((item) => item.id === id) || null;
}

export function peekWarmDraftInboxItems(): {
  items: DraftInboxItem[];
  isComplete: boolean;
} | null {
  const existing = globalDraftStore.__hrDraftInboxCache;
  if (!existing) return null;
  if (Date.now() - existing.fetchedAt >= DRAFT_CACHE_TTL_MS) return null;
  return {
    items: existing.items,
    isComplete: existing.items.length < DRAFT_CACHE_FETCH_LIMIT,
  };
}

export function patchDraftInboxCacheItem(
  id: string,
  patch: Partial<DraftInboxItem>,
) {
  const existing = globalDraftStore.__hrDraftInboxCache;
  if (!existing) return;
  existing.items = existing.items.map((item) =>
    item.id === id ? { ...item, ...patch } : item,
  );
}

export function removeDraftInboxCacheItems(ids: Iterable<string>) {
  const existing = globalDraftStore.__hrDraftInboxCache;
  if (!existing) return;
  const idSet = new Set(ids);
  if (idSet.size === 0) return;
  existing.items = existing.items.filter((item) => !idSet.has(item.id));
}

export function invalidateDraftInboxServerCache() {
  globalDraftStore.__hrDraftInboxCache = null;
}
