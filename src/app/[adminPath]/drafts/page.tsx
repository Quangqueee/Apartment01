"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpToLine,
  BellRing,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Columns2,
  Copy,
  ExternalLink,
  Eye,
  FileEdit,
  FileSpreadsheet,
  Film,
  HardDrive,
  Image as ImageIcon,
  Inbox,
  Layers,
  Loader2,
  Monitor,
  Pencil,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useDebounce } from "@/hooks/use-debounce";
import { useToast } from "@/hooks/use-toast";
import { auth } from "@/firebase";
import {
  generateSummaryAction,
  generateSummariesBatchAction,
  revalidateApartmentCacheAction,
} from "@/app/actions";

async function revalidateCacheWithAuth(apartmentId?: string) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    console.warn("revalidateApartmentCacheAction skipped: missing auth token");
    return;
  }
  await revalidateApartmentCacheAction(token, apartmentId).catch((err) => {
    console.warn("revalidateApartmentCacheAction:", err);
  });
}
import {
  notifyPartnerStatusChangeClient,
  saveAdminApartmentClient,
  syncDuplicateApartmentQuickClient,
} from "@/lib/apartments-write-client";
import {
  DEFAULT_DEPOSIT,
  DEFAULT_MINIMUM_LEASE,
} from "@/lib/lease-terms-extractor";
import { normalizePhoneListString } from "@/lib/phone-list";
import {
  SEO_BATCH_CLIENT_FETCH_TIMEOUT_MS,
  SEO_BATCH_MAX_CONSECUTIVE_FAILURES,
  evaluateSeoBatchStep,
} from "@/lib/seo-batch-guard";
import { sanitizeDisplayAddressFromExact } from "@/lib/seo-content-cleaner";
import type {
  AiContent,
  ApartmentCategory,
  FeatureTag,
  RoomType,
} from "@/lib/types";
import {
  patchAdminBroadCacheItem,
  removeAdminBroadCacheItem,
} from "@/lib/admin-apartments-client";
import {
  buildDraftInboxQueryKey,
  clearDraftInboxClientCache,
  patchDraftInboxClientCacheItem,
  readCachedDraftDetail,
  readDraftInboxQueryCache,
  removeDraftInboxClientCacheItems,
  writeCachedDraftDetail,
  writeDraftInboxQueryCache,
  writePendingDraftQueue,
} from "@/lib/draft-inbox-client-cache";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import DuplicateWarningPanel from "@/components/duplicate-warning-panel";
import DuplicateQuickCompareModal from "@/components/duplicate-quick-compare-modal";
import type { DuplicateMatchItem } from "@/lib/apartment-duplicate";
import { ADMIN_PATH, HANOI_DISTRICTS, ROOM_TYPES } from "@/lib/constants";
import {
  formatBytesReadable,
  getDraftPrefillLeaseAndAvailability,
  isDraftQuickApprovable,
  isFullDraftInboxItem,
  normalizeDraftPhoneDigitsSet,
  type DraftBatchSummary,
  type DraftCleanPushCandidate,
  type DraftCleanPushSummary,
  type DraftFeedbackDecision,
  type DraftInboxCounts,
  type DraftInboxItem,
  type DraftInboxStatus,
  type DraftStatusTabFilter,
} from "@/lib/draft-inbox";
import type {
  LiveSeoEditStatus,
  PushInventorySheetSuggestion,
  PushSuggestionFieldDiff,
} from "@/lib/push-suggestion-diff";
import {
  getInventorySheetDisplayLabel,
  getSafeInventorySheetUrl,
} from "@/lib/inventory-sheet";
import { getPublicListingCode } from "@/lib/source-code";
import { copyTextNow } from "@/lib/web-share";
import { cn } from "@/lib/utils";

const normalizePhoneDigitsSet = normalizeDraftPhoneDigitsSet;

const ROOM_TYPE_LABELS = new Map<string, string>(
  ROOM_TYPES.map((item) => [item.value, item.label]),
);

interface StorageStatsResponse {
  bucketName: string;
  totalFiles: number;
  totalBytes: number;
  referencedFiles: number;
  referencedBytes: number;
  orphanFiles: number;
  orphanBytes: number;
}

function formatDateTimeVi(iso?: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function StatusBadge({ status }: { status: DraftInboxStatus }) {
  if (status === "published") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-200 bg-emerald-50 text-emerald-700"
      >
        <CheckCircle2 className="mr-1 h-3 w-3" />
        Đã đăng
      </Badge>
    );
  }
  if (status === "dismissed") {
    return (
      <Badge
        variant="outline"
        className="border-gray-200 bg-gray-100 text-gray-600"
      >
        <XCircle className="mr-1 h-3 w-3" />
        Đã bỏ qua
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="border-amber-300 bg-amber-50 text-amber-800"
    >
      <Clock className="mr-1 h-3 w-3" />
      Chờ duyệt
    </Badge>
  );
}

const DRAFT_PAGE_SIZE = 50;
const MAX_BATCH_QUICK_APPROVE = 50;
const VALID_QUICK_ROOM_TYPES = new Set<RoomType>([
  "studio",
  "1n1k",
  "2n1k",
  "3n1k",
  "4n1k",
  "duplex",
  "penthouse",
  "other",
]);
const VALID_QUICK_CATEGORIES = new Set<ApartmentCategory>([
  "serviced_apartment",
  "condo",
  "whole_house",
  "office",
]);

const isQuickApprovable = isDraftQuickApprovable;

type QuickApproveSkipInfo = {
  reason: string;
  matchedLabel?: string;
  duplicateDetected?: boolean;
};

type BatchQuickApproveState = {
  open: boolean;
  running: boolean;
  finished: boolean;
  stopped: boolean;
  targets: DraftInboxItem[];
  done: number;
  succeeded: number;
  failed: Array<{
    draftId: string;
    code: string;
    roomName?: string;
    title: string;
    reason: string;
    matchedLabel?: string;
  }>;
  currentLabel: string;
} | null;

type DeleteDuplicateTarget = {
  aptId: string;
  codeLabel: string;
  title: string;
  price: number;
  area: number;
} | null;

type BulkDialogState = {
  mode: "ids" | "batch" | "dismissed" | "pending_duplicates";
  title: string;
  description: string;
  count: number;
  batchId?: string;
  hasPublished?: boolean;
} | null;

type PushUpdateActionMode =
  | "update_seo_push"
  | "update_keep_seo"
  | "push_only";

type PushUpdateTargetView = {
  draftId: string;
  apartmentId: string;
  publicNumber: number | null;
  codeLabel: string;
  title: string;
  diffs: PushSuggestionFieldDiff[];
  inventorySheetSuggestion?: PushInventorySheetSuggestion | null;
  seoEditStatus: LiveSeoEditStatus;
  hasSeoVi: boolean;
  hasSeoEn: boolean;
  liveSeoTitleVi?: string;
  draftIsAvailable: boolean;
};

type PushUpdateDialogState = {
  open: boolean;
  running: boolean;
  finished: boolean;
  stopped: boolean;
  hydrating: boolean;
  actionMode: PushUpdateActionMode;
  pushWhenKeepSeo: boolean;
  confirmOverwriteManualSeo: boolean;
  applySheetDraftIds: Record<string, boolean>;
  targets: PushUpdateTargetView[];
  done: number;
  succeeded: number;
  pushedCount: number;
  seoRegeneratedCount: number;
  failed: Array<{
    draftId: string;
    apartmentId: string;
    label: string;
    reason: string;
  }>;
  currentLabel: string;
} | null;

export default function AdminDraftInboxPage() {
  const { user, userData, loading } = useAuth();
  const { toast } = useToast();

  const [items, setItems] = useState<DraftInboxItem[]>([]);
  const [counts, setCounts] = useState<DraftInboxCounts>({
    pending: 0,
    pushSuggestions: 0,
    published: 0,
    dismissed: 0,
    total: 0,
    withDuplicates: 0,
  });
  const [batches, setBatches] = useState<DraftBatchSummary[]>([]);
  const [totalUploadedBytes, setTotalUploadedBytes] = useState(0);
  const [storageStats, setStorageStats] = useState<StorageStatsResponse | null>(
    null,
  );
  const [checkingStorage, setCheckingStorage] = useState(false);
  const [cleaningOrphans, setCleaningOrphans] = useState(false);

  const [fetching, setFetching] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [statusFilter, setStatusFilter] = useState<DraftStatusTabFilter>("pending");
  const [districtFilter, setDistrictFilter] = useState<string>("all");
  const [batchFilter, setBatchFilter] = useState<string>("all");
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearchTerm = useDebounce(searchTerm, 220);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [filteredIds, setFilteredIds] = useState<string[]>([]);
  const [quickApprovableIds, setQuickApprovableIds] = useState<string[]>([]);
  const [serverCleanPushSummary, setServerCleanPushSummary] =
    useState<DraftCleanPushSummary>({
      cleanMatches: [],
      substantiveDiffMatches: [],
      substantiveDiffCount: 0,
      manualSeoDiffCount: 0,
      skippedCount: 0,
      partialImageCount: 0,
    });
  const [hydratingDetailId, setHydratingDetailId] = useState<string | null>(null);
  const [hydratingBatchQuick, setHydratingBatchQuick] = useState(false);
  const fullDetailsMapRef = useRef<Map<string, DraftInboxItem>>(new Map());
  const loadSeqRef = useRef(0);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [pushingAptId, setPushingAptId] = useState<string | null>(null);
  const [pushedAptIds, setPushedAptIds] = useState<Set<string>>(new Set());
  const [applySheetDraftIds, setApplySheetDraftIds] = useState<Set<string>>(
    new Set(),
  );
  const [applyingSheetDraftId, setApplyingSheetDraftId] = useState<
    string | null
  >(null);
  const [syncedPhoneAptIds, setSyncedPhoneAptIds] = useState<Set<string>>(
    new Set(),
  );
  const [syncedPriceAptIds, setSyncedPriceAptIds] = useState<Set<string>>(
    new Set(),
  );
  const [deletedAptIds, setDeletedAptIds] = useState<Set<string>>(new Set());
  const [deleteDupTarget, setDeleteDupTarget] =
    useState<DeleteDuplicateTarget>(null);
  const [deletingDupApt, setDeletingDupApt] = useState(false);

  const [previewItem, setPreviewItem] = useState<DraftInboxItem | null>(null);
  const [activePhoto, setActivePhoto] = useState<string | null>(null);
  const [compareTarget, setCompareTarget] = useState<{
    draftItem: DraftInboxItem;
    initialMatchId: string;
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<DraftInboxItem | null>(null);
  const [alsoDeleteApartment, setAlsoDeleteApartment] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  const [bulkDialog, setBulkDialog] = useState<BulkDialogState>(null);
  const [bulkProgress, setBulkProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const [quickApproveWithAi, setQuickApproveWithAi] = useState(true);
  const [quickApproveCheckLiveDup, setQuickApproveCheckLiveDup] = useState(true);
  const [quickApproveSkippedMap, setQuickApproveSkippedMap] = useState<
    Record<string, QuickApproveSkipInfo>
  >({});
  const [quickApprovingId, setQuickApprovingId] = useState<string | null>(null);
  const [batchQuickApproveState, setBatchQuickApproveState] =
    useState<BatchQuickApproveState>(null);
  const batchQuickApproveStopRef = useRef(false);
  const [batchQuickPushing, setBatchQuickPushing] = useState(false);
  const [pushUpdateDialog, setPushUpdateDialog] =
    useState<PushUpdateDialogState>(null);
  const pushUpdateStopRef = useRef(false);
  const [webPreviewImages, setWebPreviewImages] = useState<
    Record<string, string[]>
  >({});
  const fetchedWebIdsRef = useRef<Set<string>>(new Set());

  const isAdmin =
    userData?.role === "admin" || userData?.role === "director";

  const activeQueryFilter = useMemo(
    () => ({
      status: statusFilter,
      district: districtFilter,
      batchId: batchFilter,
      onlyDuplicates,
      dateFrom,
      dateTo,
      q: debouncedSearchTerm,
    }),
    [
      statusFilter,
      districtFilter,
      batchFilter,
      onlyDuplicates,
      dateFrom,
      dateTo,
      debouncedSearchTerm,
    ],
  );

  const activeQueryKey = useMemo(
    () => buildDraftInboxQueryKey(activeQueryFilter),
    [activeQueryFilter],
  );

  const hydrateFullDraftItem = useCallback(
    async (itemOrId: DraftInboxItem | string): Promise<DraftInboxItem | null> => {
      const id = typeof itemOrId === "string" ? itemOrId : itemOrId.id;
      if (!id) return null;
      if (typeof itemOrId !== "string" && isFullDraftInboxItem(itemOrId)) {
        fullDetailsMapRef.current.set(id, itemOrId);
        return itemOrId;
      }
      const memHit = fullDetailsMapRef.current.get(id);
      if (memHit && isFullDraftInboxItem(memHit)) return memHit;
      const sessionHit = readCachedDraftDetail(id);
      if (sessionHit && isFullDraftInboxItem(sessionHit)) {
        fullDetailsMapRef.current.set(id, sessionHit);
        return sessionHit;
      }
      if (!user) return typeof itemOrId === "string" ? null : itemOrId;
      const token = await user.getIdToken();
      const res = await fetch(`/api/draft-inbox/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return typeof itemOrId === "string" ? null : itemOrId;
      const data = await res.json().catch(() => ({}));
      const full = data?.item as DraftInboxItem | undefined;
      if (full && isFullDraftInboxItem(full)) {
        fullDetailsMapRef.current.set(id, full);
        writeCachedDraftDetail(full);
        return full;
      }
      return typeof itemOrId === "string" ? null : itemOrId;
    },
    [user],
  );

  const hydrateFullDraftItemsBatch = useCallback(
    async (ids: string[]): Promise<DraftInboxItem[]> => {
      const cleanIds = Array.from(new Set(ids.filter(Boolean)));
      if (cleanIds.length === 0 || !user) return [];
      const missingIds: string[] = [];
      for (const id of cleanIds) {
        const memHit = fullDetailsMapRef.current.get(id);
        if (memHit && isFullDraftInboxItem(memHit)) continue;
        const sessionHit = readCachedDraftDetail(id);
        if (sessionHit && isFullDraftInboxItem(sessionHit)) {
          fullDetailsMapRef.current.set(id, sessionHit);
          continue;
        }
        missingIds.push(id);
      }
      if (missingIds.length > 0) {
        const token = await user.getIdToken();
        for (let i = 0; i < missingIds.length; i += 50) {
          const chunk = missingIds.slice(i, i + 50);
          const res = await fetch(
            `/api/draft-inbox?ids=${encodeURIComponent(chunk.join(","))}`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            const fetched: DraftInboxItem[] = Array.isArray(data?.items)
              ? data.items
              : [];
            for (const f of fetched) {
              if (f?.id) fullDetailsMapRef.current.set(f.id, f);
            }
          }
        }
      }
      return cleanIds
        .map(
          (id) =>
            fullDetailsMapRef.current.get(id) ||
            items.find((it) => it.id === id) ||
            null,
        )
        .filter((it): it is DraftInboxItem => Boolean(it));
    },
    [user, items],
  );

  const openPreviewModal = useCallback(
    (item: DraftInboxItem, initialCover?: string | null) => {
      const existingFull = fullDetailsMapRef.current.get(item.id);
      const seed = existingFull || item;
      setPreviewItem(seed);
      setActivePhoto(initialCover ?? seed.apartment.imageUrls?.[0] ?? null);
      if (!isFullDraftInboxItem(seed)) {
        setHydratingDetailId(item.id);
        void hydrateFullDraftItem(seed)
          .then((full) => {
            if (!full) return;
            setPreviewItem((cur) => (cur?.id === item.id ? full : cur));
            setActivePhoto((cur) => cur || full.apartment.imageUrls?.[0] || null);
          })
          .finally(() => {
            setHydratingDetailId((cur) => (cur === item.id ? null : cur));
          });
      }
    },
    [hydrateFullDraftItem],
  );

  const openCompareModal = useCallback(
    (item: DraftInboxItem, initialMatchId: string) => {
      const existingFull = fullDetailsMapRef.current.get(item.id);
      const seed = existingFull || item;
      setCompareTarget({ draftItem: seed, initialMatchId });
      if (!isFullDraftInboxItem(seed)) {
        void hydrateFullDraftItem(seed).then((full) => {
          if (!full) return;
          setCompareTarget((cur) =>
            cur?.draftItem.id === item.id ? { ...cur, draftItem: full } : cur,
          );
        });
      }
    },
    [hydrateFullDraftItem],
  );

  const applyLocalDraftPatches = useCallback(
    (patchesById: Map<string, Partial<DraftInboxItem>>) => {
      if (patchesById.size === 0) return;
      patchesById.forEach((patch, id) => {
        patchDraftInboxClientCacheItem(id, patch);
        const mem = fullDetailsMapRef.current.get(id);
        if (mem) fullDetailsMapRef.current.set(id, { ...mem, ...patch });
      });

      const cachedAfter = readDraftInboxQueryCache(activeQueryKey);
      if (cachedAfter) {
        setCounts(cachedAfter.counts);
      }

      const removedFromActiveTab = new Set<string>();
      setItems((prev) => {
        const out: DraftInboxItem[] = [];
        for (const it of prev) {
          const patch = patchesById.get(it.id);
          if (!patch) {
            out.push(it);
            continue;
          }
          const merged = { ...it, ...patch };
          const isPush = merged.entryType === "push_suggestion";
          const belongs =
            statusFilter === "all" ||
            (statusFilter === "push_suggestions" &&
              merged.reviewStatus === "pending" &&
              isPush) ||
            (statusFilter === "pending" &&
              merged.reviewStatus === "pending" &&
              !isPush) ||
            merged.reviewStatus === statusFilter;
          if (belongs) out.push(merged);
          else removedFromActiveTab.add(it.id);
        }
        return out;
      });

      patchesById.forEach((patch, id) => {
        if (patch.reviewStatus && statusFilter !== "all" && patch.reviewStatus !== statusFilter) {
          removedFromActiveTab.add(id);
        }
      });

      if (removedFromActiveTab.size > 0) {
        setFilteredIds((prev) => {
          const next = prev.filter((id) => !removedFromActiveTab.has(id));
          setTotalFiltered(next.length);
          return next;
        });
        setQuickApprovableIds((prev) =>
          prev.filter((id) => !removedFromActiveTab.has(id)),
        );
        setServerCleanPushSummary((prev) => {
          const nextSubstantive = (prev.substantiveDiffMatches || []).filter(
            (m) => !removedFromActiveTab.has(m.draftId),
          );
          return {
            ...prev,
            cleanMatches: prev.cleanMatches.filter(
              (m) => !removedFromActiveTab.has(m.draftId),
            ),
            substantiveDiffMatches: nextSubstantive,
            substantiveDiffCount: nextSubstantive.length,
          };
        });
      }
    },
    [activeQueryKey, statusFilter],
  );

  const applyLocalDraftRemovals = useCallback(
    (removedIds: string[]) => {
      if (removedIds.length === 0) return;
      const rmSet = new Set(removedIds);
      removeDraftInboxClientCacheItems(rmSet);
      removedIds.forEach((id) => fullDetailsMapRef.current.delete(id));
      const cachedAfter = readDraftInboxQueryCache(activeQueryKey);
      if (cachedAfter) {
        setCounts(cachedAfter.counts);
      }
      setItems((prev) => prev.filter((it) => !rmSet.has(it.id)));
      setFilteredIds((prev) => {
        const next = prev.filter((id) => !rmSet.has(id));
        setTotalFiltered(next.length);
        return next;
      });
      setQuickApprovableIds((prev) => prev.filter((id) => !rmSet.has(id)));
      setServerCleanPushSummary((prev) => {
        const nextSubstantive = (prev.substantiveDiffMatches || []).filter(
          (m) => !rmSet.has(m.draftId),
        );
        return {
          ...prev,
          cleanMatches: prev.cleanMatches.filter((m) => !rmSet.has(m.draftId)),
          substantiveDiffMatches: nextSubstantive,
          substantiveDiffCount: nextSubstantive.length,
        };
      });
    },
    [activeQueryKey],
  );

  const loadDrafts = useCallback(
    async (options?: {
      forceFresh?: boolean;
      bypassClientCache?: boolean;
      appendOffset?: number;
      appendLimit?: number;
    }) => {
      if (!user || !isAdmin) {
        setFetching(false);
        return;
      }
      const forceFresh = Boolean(options?.forceFresh);
      const isAppend = typeof options?.appendOffset === "number" && options.appendOffset > 0;
      const bypassClientCache =
        forceFresh || isAppend || Boolean(options?.bypassClientCache);

      if (forceFresh) {
        clearDraftInboxClientCache();
        fullDetailsMapRef.current.clear();
      }

      if (!bypassClientCache) {
        const cached = readDraftInboxQueryCache(activeQueryKey);
        if (cached) {
          setItems(cached.page.items);
          setCounts(cached.counts);
          setBatches(cached.batches);
          setTotalUploadedBytes(cached.totalUploadedBytes);
          setTotalFiltered(cached.page.totalFiltered);
          setHasMore(cached.page.hasMore);
          setFilteredIds(cached.page.filteredIds);
          setQuickApprovableIds(cached.page.quickApprovableIds);
          setServerCleanPushSummary(cached.page.cleanPushSummary);
          if (cached.pendingQueueIds.length > 0) {
            writePendingDraftQueue(cached.pendingQueueIds);
          }
          setFetching(false);
          return;
        }
      }

      const seq = ++loadSeqRef.current;
      if (isAppend) setLoadingMore(true);
      else setFetching(true);

      try {
        const token = await user.getIdToken();
        const offset = isAppend ? options!.appendOffset! : 0;
        const limit = options?.appendLimit ?? DRAFT_PAGE_SIZE;
        const params = new URLSearchParams({
          status: activeQueryFilter.status,
          limit: String(limit),
          offset: String(offset),
          lite: "1",
        });
        if (activeQueryFilter.district !== "all") {
          params.set("district", activeQueryFilter.district);
        }
        if (activeQueryFilter.batchId !== "all") {
          params.set("batchId", activeQueryFilter.batchId);
        }
        if (activeQueryFilter.onlyDuplicates) {
          params.set("onlyDuplicates", "1");
        }
        if (activeQueryFilter.dateFrom) {
          params.set("dateFrom", activeQueryFilter.dateFrom);
        }
        if (activeQueryFilter.dateTo) {
          params.set("dateTo", activeQueryFilter.dateTo);
        }
        if (activeQueryFilter.q.trim()) {
          params.set("q", activeQueryFilter.q.trim());
        }
        if (forceFresh) {
          params.set("fresh", "1");
        }

        const res = await fetch(`/api/draft-inbox?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể tải hộp thư nháp.");
        if (seq !== loadSeqRef.current) return;

        const nextPageItems: DraftInboxItem[] = Array.isArray(data.items)
          ? data.items
          : [];
        const nextCounts: DraftInboxCounts = data.counts || {
          pending: 0,
          pushSuggestions: 0,
          published: 0,
          dismissed: 0,
          total: 0,
          withDuplicates: 0,
        };
        const nextBatches: DraftBatchSummary[] = Array.isArray(data.batches)
          ? data.batches
          : [];
        const nextBytes = Number(data.totalUploadedBytes) || 0;
        const nextTotalFiltered = Number.isFinite(Number(data.totalFiltered))
          ? Number(data.totalFiltered)
          : nextPageItems.length;
        const nextHasMore = Boolean(data.hasMore);
        const nextFilteredIds: string[] = Array.isArray(data.filteredIds)
          ? data.filteredIds
          : nextPageItems.map((i) => i.id);
        const nextPendingQueue: string[] = Array.isArray(data.pendingQueueIds)
          ? data.pendingQueueIds
          : [];
        const nextQuickIds: string[] = Array.isArray(data.quickApprovableIds)
          ? data.quickApprovableIds
          : [];
        const nextCleanPush: DraftCleanPushSummary = data.cleanPushSummary || {
          cleanMatches: [],
          substantiveDiffMatches: [],
          substantiveDiffCount: 0,
          manualSeoDiffCount: 0,
          skippedCount: 0,
          partialImageCount: 0,
        };

        setCounts(nextCounts);
        setBatches(nextBatches);
        setTotalUploadedBytes(nextBytes);
        setTotalFiltered(nextTotalFiltered);
        setHasMore(nextHasMore);
        setFilteredIds(nextFilteredIds);
        setQuickApprovableIds(nextQuickIds);
        setServerCleanPushSummary(nextCleanPush);
        writePendingDraftQueue(nextPendingQueue);

        if (isAppend) {
          setItems((prev) => {
            const seen = new Set(prev.map((p) => p.id));
            const merged = [...prev];
            for (const it of nextPageItems) {
              if (!seen.has(it.id)) {
                seen.add(it.id);
                merged.push(it);
              }
            }
            return merged;
          });
        } else {
          setItems(nextPageItems);
          setSelectedIds(new Set());
          writeDraftInboxQueryCache({
            queryKey: activeQueryKey,
            status: activeQueryFilter.status,
            items: nextPageItems,
            totalFiltered: nextTotalFiltered,
            hasMore: nextHasMore,
            filteredIds: nextFilteredIds,
            quickApprovableIds: nextQuickIds,
            cleanPushSummary: nextCleanPush,
            counts: nextCounts,
            batches: nextBatches,
            totalUploadedBytes: nextBytes,
            pendingQueueIds: nextPendingQueue,
          });
        }
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        toast({
          variant: "destructive",
          title: "Lỗi tải hộp thư nháp",
          description: err instanceof Error ? err.message : "Vui lòng thử lại.",
        });
      } finally {
        if (seq === loadSeqRef.current) {
          setFetching(false);
          setLoadingMore(false);
        }
      }
    },
    [user, isAdmin, activeQueryKey, activeQueryFilter, toast],
  );

  const checkStorageStats = useCallback(async () => {
    if (!user || !isAdmin) return;
    setCheckingStorage(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/draft-inbox/storage-stats", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể đo dung lượng.");
      setStorageStats(data as StorageStatsResponse);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi kiểm tra dung lượng",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setCheckingStorage(false);
    }
  }, [user, isAdmin, toast]);

  const handleCleanOrphans = useCallback(async () => {
    if (!user || !isAdmin) return;
    setCleaningOrphans(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/draft-inbox/storage-stats", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể dọn ảnh mồ côi.");
      toast({
        title:
          data.deletedFiles > 0
            ? `Đã dọn ${data.deletedFiles} ảnh mồ côi (${formatBytesReadable(data.freedBytes)})`
            : "Storage đã sạch, không có ảnh mồ côi",
        duration: 2800,
      });
      await checkStorageStats();
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Dọn Storage thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setCleaningOrphans(false);
    }
  }, [user, isAdmin, toast, checkStorageStats]);

  useEffect(() => {
    if (!loading) void loadDrafts();
  }, [loading, loadDrafts]);

  const filteredItems = items;
  const displayedItems = items;
  const remainingCount = Math.max(0, totalFiltered - displayedItems.length);

  // Tự tải ảnh hiện có trên web cho các căn "Gợi ý Push" (vốn không upload lại ảnh trùng)
  useEffect(() => {
    if (!user || !isAdmin) return;
    const neededIds: string[] = [];
    for (const item of displayedItems) {
      const hasDraftImgs = (item.apartment.imageUrls?.length || 0) > 0;
      if (hasDraftImgs && item.entryType !== "push_suggestion") continue;
      for (const d of item.duplicateWarnings || []) {
        if (d.id && !d.id.startsWith("tp_") && !fetchedWebIdsRef.current.has(d.id)) {
          neededIds.push(d.id);
        }
      }
    }
    const uniqueBatch = Array.from(new Set(neededIds)).slice(0, 60);
    if (uniqueBatch.length === 0) return;
    uniqueBatch.forEach((id) => fetchedWebIdsRef.current.add(id));

    let cancelled = false;
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/apartments/preview-images", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ ids: uniqueBatch }),
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (!cancelled && data?.imagesById && typeof data.imagesById === "object") {
          setWebPreviewImages((prev) => ({ ...prev, ...data.imagesById }));
        }
      } catch {
        // Bỏ qua lỗi mạng nhẹ khi tải ảnh xem trước
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [displayedItems, user, isAdmin]);

  // Tính danh sách "Gợi ý Push" khớp sạch & có thay đổi thực chất trên toàn tập dữ liệu đã lọc
  const quickPushSummary = useMemo(() => {
    const cleanMatches = serverCleanPushSummary.cleanMatches.filter(
      (m) =>
        !deletedAptIds.has(m.apartmentId) && !pushedAptIds.has(m.apartmentId),
    );
    const selectedCleanMatches = cleanMatches.filter((m) =>
      selectedIds.has(m.draftId),
    );
    const substantiveDiffMatches = (
      serverCleanPushSummary.substantiveDiffMatches || []
    ).filter(
      (m) =>
        !deletedAptIds.has(m.apartmentId) && !pushedAptIds.has(m.apartmentId),
    );
    const selectedSubstantiveMatches = substantiveDiffMatches.filter((m) =>
      selectedIds.has(m.draftId),
    );
    return {
      cleanMatches,
      selectedCleanMatches,
      substantiveDiffMatches,
      selectedSubstantiveMatches,
      substantiveDiffCount: substantiveDiffMatches.length,
      manualSeoDiffCount: serverCleanPushSummary.manualSeoDiffCount || 0,
      skippedCount: serverCleanPushSummary.skippedCount,
      partialImageCount: serverCleanPushSummary.partialImageCount,
    };
  }, [serverCleanPushSummary, deletedAptIds, pushedAptIds, selectedIds]);

  const buildPushUpdateTargetView = useCallback(
    (
      candidate: DraftCleanPushCandidate,
      itemMap: Map<string, DraftInboxItem>,
    ): PushUpdateTargetView => {
      const draft =
        itemMap.get(candidate.draftId) ||
        fullDetailsMapRef.current.get(candidate.draftId);
      const pa = draft?.pushAnalysis;
      const dup = (draft?.duplicateWarnings || []).find(
        (w) => w.id === candidate.apartmentId,
      );
      const pubNum =
        pa?.targetPublicNumber ??
        candidate.publicNumber ??
        dup?.publicNumber ??
        null;
      const hrCode = pubNum
        ? getPublicListingCode(candidate.apartmentId, pubNum)
        : "";
      const srcCode = dup?.sourceCode || draft?.apartment?.sourceCode || "";
      const codeLabel = srcCode
        ? hrCode
          ? `${srcCode} (${hrCode})`
          : srcCode
        : hrCode || candidate.apartmentId;
      return {
        draftId: candidate.draftId,
        apartmentId: candidate.apartmentId,
        publicNumber: pubNum,
        codeLabel,
        title:
          dup?.title ||
          draft?.apartment?.title ||
          `Căn hộ ${hrCode || candidate.apartmentId}`,
        diffs: pa?.diffs || [],
        inventorySheetSuggestion: pa?.inventorySheetSuggestion ?? null,
        seoEditStatus: pa?.seoEditStatus || "legacy_untracked",
        hasSeoVi: Boolean(pa?.hasSeoVi),
        hasSeoEn: Boolean(pa?.hasSeoEn),
        liveSeoTitleVi: pa?.liveSeoTitleVi,
        draftIsAvailable: pa?.draftIsAvailable ?? true,
      };
    },
    [],
  );

  const openPushUpdateReview = useCallback(
    async (
      candidates: DraftCleanPushCandidate[],
      initialMode: PushUpdateActionMode = "update_seo_push",
    ) => {
      if (candidates.length === 0) return;
      const safeCandidates = candidates.slice(0, 40);
      const itemMap = new Map<string, DraftInboxItem>(
        items.map((it) => [it.id, it]),
      );
      const missingIds = safeCandidates
        .map((c) => c.draftId)
        .filter((id) => !itemMap.has(id) || !itemMap.get(id)?.pushAnalysis);

      const initialSheetSelection: Record<string, boolean> = {};
      safeCandidates.forEach((c) => {
        if (applySheetDraftIds.has(c.draftId)) {
          initialSheetSelection[c.draftId] = true;
        }
      });

      setPushUpdateDialog({
        open: true,
        running: false,
        finished: false,
        stopped: false,
        hydrating: missingIds.length > 0,
        actionMode: initialMode,
        pushWhenKeepSeo: false,
        confirmOverwriteManualSeo: false,
        applySheetDraftIds: initialSheetSelection,
        targets: safeCandidates.map((c) =>
          buildPushUpdateTargetView(c, itemMap),
        ),
        done: 0,
        succeeded: 0,
        pushedCount: 0,
        seoRegeneratedCount: 0,
        failed: [],
        currentLabel: "",
      });

      if (missingIds.length > 0) {
        const hydrated = await hydrateFullDraftItemsBatch(missingIds);
        hydrated.forEach((it) => itemMap.set(it.id, it));
        setPushUpdateDialog((prev) =>
          prev
            ? {
                ...prev,
                hydrating: false,
                targets: safeCandidates.map((c) =>
                  buildPushUpdateTargetView(c, itemMap),
                ),
              }
            : prev,
        );
      }
    },
    [
      items,
      applySheetDraftIds,
      buildPushUpdateTargetView,
      hydrateFullDraftItemsBatch,
    ],
  );

  const runPushUpdateReview = useCallback(async () => {
    if (!user || !pushUpdateDialog || pushUpdateDialog.running) return;
    const {
      targets,
      actionMode,
      pushWhenKeepSeo,
      confirmOverwriteManualSeo,
      applySheetDraftIds: dialogApplySheetMap,
    } = pushUpdateDialog;
    if (targets.length === 0) return;

    const hasManualSeo = targets.some(
      (t) => t.seoEditStatus === "manual_edited",
    );
    if (
      actionMode === "update_seo_push" &&
      hasManualSeo &&
      !confirmOverwriteManualSeo
    ) {
      toast({
        variant: "destructive",
        title: "Cần xác nhận ghi đè SEO đã sửa tay",
        description:
          "Vui lòng tích xác nhận ghi đè bài SEO đã chỉnh tay, hoặc chọn chế độ giữ nguyên SEO cũ.",
      });
      return;
    }

    pushUpdateStopRef.current = false;
    setPushUpdateDialog((prev) =>
      prev
        ? {
            ...prev,
            running: true,
            finished: false,
            stopped: false,
            done: 0,
            succeeded: 0,
            pushedCount: 0,
            seoRegeneratedCount: 0,
            failed: [],
            currentLabel:
              actionMode === "update_seo_push"
                ? "Đang chuẩn bị cập nhật & tạo lại SEO VI + EN..."
                : "Đang áp dụng cập nhật...",
          }
        : prev,
    );

    const WAVE_SIZE = 4;
    const pushedAptIdsAcc: string[] = [];
    const resolvedPatches = new Map<string, Partial<DraftInboxItem>>();
    const failedAcc: Array<{
      draftId: string;
      apartmentId: string;
      label: string;
      reason: string;
    }> = [];
    let doneCount = 0;
    let succeededCount = 0;
    let pushedTotal = 0;
    let seoTotal = 0;
    let consecutiveWaveFailures = 0;
    let autoPauseMessage: string | null = null;

    try {
      const token = await user.getIdToken();
      const targetByDraftId = new Map(targets.map((t) => [t.draftId, t]));

      for (let i = 0; i < targets.length; i += WAVE_SIZE) {
        if (pushUpdateStopRef.current) break;
        const wave = targets.slice(i, i + WAVE_SIZE);
        setPushUpdateDialog((prev) =>
          prev
            ? {
                ...prev,
                currentLabel:
                  actionMode === "update_seo_push"
                    ? `Đang cập nhật & tạo SEO VI/EN (${i + 1}–${Math.min(i + wave.length, targets.length)}/${targets.length})...`
                    : `Đang cập nhật (${i + 1}–${Math.min(i + wave.length, targets.length)}/${targets.length})...`,
              }
            : prev,
        );

        const pushIfAvailable =
          actionMode === "update_keep_seo" ? pushWhenKeepSeo : true;
        const controller = new AbortController();
        let abortedByClientTimeout = false;
        let networkError = false;
        const waveTimer = setTimeout(() => {
          abortedByClientTimeout = true;
          controller.abort();
        }, SEO_BATCH_CLIENT_FETCH_TIMEOUT_MS);

        let waveOk = false;
        let waveStatus = 0;
        let retryAfterHeader: string | null = null;
        let data: Record<string, unknown> = {};

        try {
          const res = await fetch("/api/draft-inbox/apply-push-updates", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
            body: JSON.stringify({
              actionMode,
              pushIfAvailable,
              allowOverwriteManualSeo: confirmOverwriteManualSeo,
              items: wave.map((w) => ({
                draftId: w.draftId,
                apartmentId: w.apartmentId,
                publicNumber: w.publicNumber,
                applyInventorySheetUrl: Boolean(
                  w.inventorySheetSuggestion && dialogApplySheetMap[w.draftId],
                ),
              })),
            }),
          });
          waveOk = res.ok;
          waveStatus = res.status;
          retryAfterHeader = res.headers.get("retry-after");
          data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        } catch {
          waveOk = false;
          networkError = !abortedByClientTimeout;
        } finally {
          clearTimeout(waveTimer);
        }

        let waveSucceededCount = 0;
        let waveFailedCount = 0;

        if (!waveOk) {
          const msg =
            (typeof data?.error === "string" && data.error) ||
            (abortedByClientTimeout
              ? "Lô xử lý quá thời gian chờ an toàn. Đã tự động dừng."
              : "Không thể áp dụng cập nhật Gợi ý Push ở lô này.");
          const failedList = Array.isArray(data.failedItems)
            ? (data.failedItems as Array<{
                draftId: string;
                apartmentId: string;
                reason: string;
              }>)
            : [];
          if (failedList.length > 0) {
            for (const f of failedList) {
              const meta = targetByDraftId.get(f.draftId);
              failedAcc.push({
                draftId: f.draftId,
                apartmentId: f.apartmentId,
                label: meta
                  ? `${meta.codeLabel} — ${meta.title}`
                  : f.apartmentId,
                reason: f.reason || msg,
              });
            }
            waveFailedCount = failedList.length;
          } else {
            for (const w of wave) {
              failedAcc.push({
                draftId: w.draftId,
                apartmentId: w.apartmentId,
                label: `${w.codeLabel} — ${w.title}`,
                reason: msg,
              });
            }
            waveFailedCount = wave.length;
          }
          doneCount += wave.length;
        } else {
          const resolvedList: Array<{
            draftId: string;
            apartmentId: string;
            publicNumber: number | null;
            pushed: boolean;
            seoRegenerated: boolean;
          }> = Array.isArray(data.resolvedDrafts)
            ? (data.resolvedDrafts as Array<{
                draftId: string;
                apartmentId: string;
                publicNumber: number | null;
                pushed: boolean;
                seoRegenerated: boolean;
              }>)
            : [];
          const failedList: Array<{
            draftId: string;
            apartmentId: string;
            reason: string;
          }> = Array.isArray(data.failedItems)
            ? (data.failedItems as Array<{
                draftId: string;
                apartmentId: string;
                reason: string;
              }>)
            : [];

          for (const r of resolvedList) {
            succeededCount += 1;
            waveSucceededCount += 1;
            if (r.pushed) {
              pushedTotal += 1;
              pushedAptIdsAcc.push(r.apartmentId);
              patchAdminBroadCacheItem(r.apartmentId, {
                status: "available",
                manualUnconfirmed: false,
              });
            }
            if (r.seoRegenerated) seoTotal += 1;
            resolvedPatches.set(r.draftId, {
              reviewStatus: "published",
              publishedApartmentId: r.apartmentId,
              publishedPublicNumber: r.publicNumber,
              feedbackDecision: r.pushed
                ? "confirmed_dup_push"
                : "confirmed_dup_price",
            });
          }
          for (const f of failedList) {
            waveFailedCount += 1;
            const meta = targetByDraftId.get(f.draftId);
            failedAcc.push({
              draftId: f.draftId,
              apartmentId: f.apartmentId,
              label: meta
                ? `${meta.codeLabel} — ${meta.title}`
                : f.apartmentId,
              reason: f.reason || "Không thể cập nhật căn này.",
            });
          }
          doneCount += wave.length;
        }

        setPushUpdateDialog((prev) =>
          prev
            ? {
                ...prev,
                done: doneCount,
                succeeded: succeededCount,
                pushedCount: pushedTotal,
                seoRegeneratedCount: seoTotal,
                failed: [...failedAcc],
              }
            : prev,
        );

        const decision = evaluateSeoBatchStep({
          httpStatus: waveStatus,
          ok: waveOk,
          abortedByClientTimeout,
          networkError,
          retryAfterHeader,
          paused: Boolean(data.paused),
          pauseReason:
            typeof data.pauseReason === "string" ? data.pauseReason : null,
          retryAfterSec:
            typeof data.retryAfterSec === "number" ? data.retryAfterSec : null,
          serverMessage: typeof data.error === "string" ? data.error : null,
          succeededCount: waveSucceededCount,
          failedCount: waveFailedCount,
          consecutiveFailures: consecutiveWaveFailures,
          maxConsecutiveFailures: SEO_BATCH_MAX_CONSECUTIVE_FAILURES,
        });
        consecutiveWaveFailures = decision.nextConsecutiveFailures;

        if (decision.shouldStop) {
          autoPauseMessage =
            decision.message || "Đã tự động tạm dừng đợt xử lý Gợi ý Push.";
          pushUpdateStopRef.current = true;
          toast({
            variant: "destructive",
            title: "Đã tự động tạm dừng Gợi ý Push",
            description: autoPauseMessage,
          });
          break;
        }
      }

      if (pushedAptIdsAcc.length > 0) {
        const uniquePushed = Array.from(new Set(pushedAptIdsAcc));
        void notifyPartnerStatusChangeClient({
          apartmentIds: uniquePushed,
          action: "push",
          nextState: "available",
        });
        setPushedAptIds((prev) => {
          const next = new Set(prev);
          uniquePushed.forEach((id) => next.add(id));
          return next;
        });
      }

      if (resolvedPatches.size > 0) {
        applyLocalDraftPatches(resolvedPatches);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          resolvedPatches.forEach((_v, draftId) => next.delete(draftId));
          return next;
        });
      }

      setPushUpdateDialog((prev) =>
        prev
          ? {
              ...prev,
              running: false,
              finished: true,
              stopped: pushUpdateStopRef.current,
              currentLabel: autoPauseMessage
                ? autoPauseMessage
                : pushUpdateStopRef.current
                  ? "Đã dừng theo yêu cầu"
                  : "Hoàn tất xử lý",
            }
          : prev,
      );

      if (succeededCount > 0) {
        toast({
          title: `Đã xử lý ${succeededCount}/${targets.length} thẻ Gợi ý Push`,
          description: [
            seoTotal > 0 ? `Tạo mới SEO VI+EN: ${seoTotal} căn` : "",
            pushedTotal > 0 ? `Push lên đầu: ${pushedTotal} căn` : "",
            failedAcc.length > 0 ? `Bỏ qua/lỗi: ${failedAcc.length} căn` : "",
          ]
            .filter(Boolean)
            .join(" · "),
          className: "bg-emerald-50 text-emerald-900 border-emerald-200",
        });
      }
    } catch (err) {
      setPushUpdateDialog((prev) =>
        prev
          ? {
              ...prev,
              running: false,
              finished: true,
              currentLabel: "Dừng do lỗi kết nối",
            }
          : prev,
      );
      toast({
        variant: "destructive",
        title: "Lỗi cập nhật Gợi ý Push",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    }
  }, [user, pushUpdateDialog, applyLocalDraftPatches, toast]);

  const handleBatchQuickPushClean = useCallback(
    async (overrideTargets?: DraftCleanPushCandidate[]) => {
      const targets = overrideTargets ?? quickPushSummary.cleanMatches;
      if (!user || batchQuickPushing || targets.length === 0) {
        return;
      }
      setBatchQuickPushing(true);
      try {
        const token = await user.getIdToken();
        const CHUNK_SIZE = 200;
        const pushedAptSet = new Set<string>();
        const missingAptSet = new Set<string>();
        const resolvedMap = new Map<
          string,
          { apartmentId: string; publicNumber: number | null }
        >();
        let failedCount = 0;

        for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
          const chunk = targets.slice(i, i + CHUNK_SIZE);
          const res = await fetch("/api/draft-inbox/batch-push", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              items: chunk.map((candidate) => ({
                draftId: candidate.draftId,
                apartmentId: candidate.apartmentId,
                publicNumber: candidate.publicNumber ?? null,
                reviewNotes: "Push nhanh (khớp sạch · làm mới 20 ngày)",
              })),
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data?.error || "Push nhanh hàng loạt thất bại.");
          }
          for (const id of data.pushedApartmentIds || []) pushedAptSet.add(id);
          for (const id of data.missingApartmentIds || []) missingAptSet.add(id);
          for (const r of data.resolvedDrafts || []) {
            resolvedMap.set(r.draftId, {
              apartmentId: r.apartmentId,
              publicNumber: r.publicNumber ?? null,
            });
          }
          failedCount += Array.isArray(data.failedDrafts) ? data.failedDrafts.length : 0;
        }

        const pushedAptIdsArr = Array.from(pushedAptSet);
        if (pushedAptIdsArr.length > 0) {
          void notifyPartnerStatusChangeClient({
            apartmentIds: pushedAptIdsArr,
            action: "push",
            nextState: "available",
          });
          setPushedAptIds((prev) => {
            const next = new Set(prev);
            pushedAptIdsArr.forEach((id) => next.add(id));
            return next;
          });
          pushedAptIdsArr.forEach((id) =>
            patchAdminBroadCacheItem(id, {
              status: "available",
              manualUnconfirmed: false,
            }),
          );
        }
        if (missingAptSet.size > 0) {
          setDeletedAptIds((prev) => {
            const next = new Set(prev);
            missingAptSet.forEach((id) => next.add(id));
            return next;
          });
        }
        if (resolvedMap.size > 0) {
          const patches = new Map<string, Partial<DraftInboxItem>>();
          resolvedMap.forEach((resolved, draftId) => {
            patches.set(draftId, {
              reviewStatus: "published" as const,
              publishedApartmentId: resolved.apartmentId,
              publishedPublicNumber: resolved.publicNumber,
              feedbackDecision: "confirmed_dup_push" as DraftFeedbackDecision,
            });
          });
          applyLocalDraftPatches(patches);
          setSelectedIds((prev) => {
            const next = new Set(prev);
            resolvedMap.forEach((_v, draftId) => next.delete(draftId));
            return next;
          });
        }

        const skipped = overrideTargets ? 0 : quickPushSummary.skippedCount;
        const notes: string[] = [];
        if (missingAptSet.size > 0) {
          notes.push(`${missingAptSet.size} căn cũ không còn trên web`);
        } else if (failedCount > 0) {
          notes.push(`${failedCount} nháp chưa chốt được`);
        }
        if (skipped > 0) {
          notes.push(`bỏ qua ${skipped} căn cần kiểm tra tay`);
        }
        toast({
          title: `Đã push nhanh ${pushedAptIdsArr.length} căn khớp sạch!`,
          description:
            notes.length > 0
              ? `Lưu ý: ${notes.join(" · ")}.`
              : "Trạng thái đã chuyển sang Còn trống (làm mới 20 ngày) & gửi đề xuất push sang đối tác.",
          className:
            pushedAptIdsArr.length > 0
              ? "bg-emerald-50 text-emerald-900 border-emerald-200"
              : undefined,
        });
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Lỗi khi push nhanh hàng loạt",
          description: err instanceof Error ? err.message : "Vui lòng thử lại.",
        });
      } finally {
        setBatchQuickPushing(false);
      }
    },
    [
      user,
      batchQuickPushing,
      quickPushSummary,
      applyLocalDraftPatches,
      toast,
    ],
  );

  const toggleApplySheetDraft = useCallback(
    (draftId: string, checked: boolean) => {
      setApplySheetDraftIds((prev) => {
        const next = new Set(prev);
        if (checked) next.add(draftId);
        else next.delete(draftId);
        return next;
      });
    },
    [],
  );

  /** Push đơn lẻ + áp dụng link Bảng hàng mới (0 gọi AI SEO, chỉ chạy khi người duyệt tích chọn). */
  const handlePushWithOptionalSheet = useCallback(
    async (params: {
      draftId: string;
      apartmentId: string;
      publicNumber: number | null;
      applySheet: boolean;
      suggestedUrl: string;
    }) => {
      if (!user || applyingSheetDraftId) return;
      setApplyingSheetDraftId(params.draftId);
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/draft-inbox/batch-push", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            items: [
              {
                draftId: params.draftId,
                apartmentId: params.apartmentId,
                publicNumber: params.publicNumber,
                applyInventorySheetUrl: params.applySheet,
                reviewNotes: params.applySheet
                  ? "Push lên đầu + Cập nhật link Bảng hàng"
                  : "Push nhanh (giữ nguyên link Bảng hàng cũ)",
              },
            ],
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Không thể áp dụng cập nhật Push.");
        }
        const failed = Array.isArray(data.failedDrafts) ? data.failedDrafts[0] : null;
        if (failed) {
          throw new Error(failed.reason || "Không thể áp dụng cập nhật Bảng hàng.");
        }
        void notifyPartnerStatusChangeClient({
          apartmentIds: [params.apartmentId],
          action: "push",
          nextState: "available",
        });
        setPushedAptIds((prev) => new Set(prev).add(params.apartmentId));
        patchAdminBroadCacheItem(params.apartmentId, {
          status: "available",
          manualUnconfirmed: false,
          ...(params.applySheet
            ? { inventorySheetUrl: params.suggestedUrl }
            : {}),
        });
        const patches = new Map<string, Partial<DraftInboxItem>>();
        patches.set(params.draftId, {
          reviewStatus: "published" as const,
          publishedApartmentId: params.apartmentId,
          publishedPublicNumber: params.publicNumber,
          feedbackDecision: "confirmed_dup_push" as DraftFeedbackDecision,
        });
        applyLocalDraftPatches(patches);
        setApplySheetDraftIds((prev) => {
          const next = new Set(prev);
          next.delete(params.draftId);
          return next;
        });
        toast({
          title: params.applySheet
            ? "Đã Push lên đầu & cập nhật link Bảng hàng!"
            : "Đã Push lên đầu (giữ nguyên link Bảng hàng cũ)!",
          className: "bg-emerald-50 text-emerald-900 border-emerald-200",
        });
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Không thể cập nhật Gợi ý Push",
          description: err instanceof Error ? err.message : "Vui lòng thử lại.",
        });
      } finally {
        setApplyingSheetDraftId(null);
      }
    },
    [user, applyingSheetDraftId, applyLocalDraftPatches, toast],
  );

  const allVisibleSelected =
    filteredIds.length > 0 &&
    filteredIds.every((id) => selectedIds.has(id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredIds));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const recordDraftFeedback = useCallback(
    async (
      draftItem: DraftInboxItem,
      feedbackDecision: DraftFeedbackDecision,
      opts?: {
        targetApartmentId?: string;
        targetPublicNumber?: number | null;
        resolveAs?: "published" | "dismissed";
        reviewNotes?: string;
      },
    ): Promise<boolean> => {
      if (!user) return false;
      try {
        const token = await user.getIdToken();
        const res = await fetch(
          `/api/draft-inbox/${encodeURIComponent(draftItem.id)}`,
          {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: "record_feedback",
              feedbackDecision,
              ...opts,
            }),
          },
        );
        return res.ok;
      } catch {
        // Không làm gián đoạn thao tác chính của admin nếu ghi feedback lỗi mạng nhẹ
        return false;
      }
    },
    [user],
  );

  const handleQuickSyncDuplicate = useCallback(
    async (params: {
      draftItem: DraftInboxItem;
      aptId: string;
      publicNumber?: number | null;
      label: string;
      pushToTop?: boolean;
      newPhone?: string;
      newPrice?: number;
    }) => {
      const { draftItem, aptId, publicNumber, label, pushToTop, newPhone, newPrice } =
        params;
      if (!aptId || pushingAptId) return;
      const opKey = `${aptId}:${pushToTop ? "p" : ""}${newPhone ? "t" : ""}${newPrice ? "g" : ""}`;
      setPushingAptId(opKey);
      try {
        const res = await syncDuplicateApartmentQuickClient(aptId, {
          pushToTop,
          landlordPhoneNumber: newPhone,
          price: newPrice,
        });
        if ("error" in res && res.error) {
          toast({
            variant: "destructive",
            title: "Không thể cập nhật căn hộ cũ",
            description: res.error,
          });
          return;
        }
        void revalidateCacheWithAuth(aptId);

        const doneParts: string[] = [];
        if (pushToTop) {
          patchAdminBroadCacheItem(aptId, {
            status: "available",
            manualUnconfirmed: false,
          });
          void notifyPartnerStatusChangeClient({
            apartmentIds: [aptId],
            action: "push",
            nextState: "available",
          });
          setPushedAptIds((prev) => new Set(prev).add(aptId));
          doneParts.push("Push lên đầu (Còn trống + làm mới 20 ngày)");
        }
        if (newPhone) {
          setSyncedPhoneAptIds((prev) => new Set(prev).add(aptId));
          doneParts.push(`Cập nhật SĐT hiển thị → ${newPhone}`);
        }
        if (newPrice) {
          setSyncedPriceAptIds((prev) => new Set(prev).add(aptId));
          doneParts.push(`Cập nhật giá → ${newPrice} tr`);
        }

        const decision: DraftFeedbackDecision = pushToTop
          ? "confirmed_dup_push"
          : newPhone
            ? "confirmed_dup_phone"
            : "confirmed_dup_price";
        const shouldResolve =
          Boolean(pushToTop) && draftItem.entryType === "push_suggestion";

        const feedbackOk = await recordDraftFeedback(draftItem, decision, {
          targetApartmentId: aptId,
          targetPublicNumber: publicNumber ?? null,
          resolveAs: shouldResolve ? "published" : undefined,
          reviewNotes: doneParts.join(" · "),
        });

        if (shouldResolve && feedbackOk) {
          applyLocalDraftPatches(
            new Map([
              [
                draftItem.id,
                {
                  reviewStatus: "published" as const,
                  publishedApartmentId: aptId,
                  publishedPublicNumber: publicNumber ?? null,
                  feedbackDecision: decision,
                },
              ],
            ]),
          );
        }

        toast({
          title: `Đã cập nhật ${label}`,
          description:
            shouldResolve && !feedbackOk
              ? `${doneParts.join(" · ")} (chưa chốt được thẻ nháp, vui lòng tải lại).`
              : doneParts.join(" · "),
        });
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Lỗi cập nhật căn hộ",
          description: err instanceof Error ? err.message : "Vui lòng thử lại.",
        });
      } finally {
        setPushingAptId((cur) => (cur === opKey ? null : cur));
      }
    },
    [pushingAptId, recordDraftFeedback, toast, applyLocalDraftPatches],
  );

  const handleConfirmDeleteDuplicate = useCallback(async () => {
    if (!user || !deleteDupTarget || deletingDupApt) return;
    setDeletingDupApt(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/apartments/${encodeURIComponent(deleteDupTarget.aptId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Không thể xóa căn hộ cũ.");
      }
      removeAdminBroadCacheItem(deleteDupTarget.aptId);
      setDeletedAptIds((prev) => new Set(prev).add(deleteDupTarget.aptId));
      const deletedImgs = Number(data.deletedImages || 0);
      const remainPart =
        typeof data.remainingQuota === "number"
          ? ` · Còn ${data.remainingQuota} lượt xóa/giờ`
          : "";
      toast({
        title: `Đã xóa vĩnh viễn ${deleteDupTarget.codeLabel}`,
        description: `${deletedImgs > 0 ? `Đã dọn ${deletedImgs} ảnh Storage` : "Đã gỡ khỏi Database & landlordContacts"}${remainPart}.`,
      });
      setDeleteDupTarget(null);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Xóa căn cũ thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDeletingDupApt(false);
    }
  }, [user, deleteDupTarget, deletingDupApt, toast]);

  const handlePatchStatus = useCallback(
    async (item: DraftInboxItem, action: "dismiss" | "restore") => {
      if (!user) return;
      setBusyId(item.id);
      try {
        const token = await user.getIdToken();
        const res = await fetch(
          `/api/draft-inbox/${encodeURIComponent(item.id)}`,
          {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(
              action === "dismiss"
                ? { action: "dismiss", reviewNotes: "" }
                : { action: "restore" },
            ),
          },
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể cập nhật.");
        toast({
          title:
            action === "dismiss"
              ? "Đã chuyển sang mục Bỏ qua"
              : "Đã khôi phục về Chờ duyệt",
          duration: 1500,
        });
        const nextStatus: DraftInboxStatus =
          action === "dismiss" ? "dismissed" : "pending";
        applyLocalDraftPatches(
          new Map([[item.id, { reviewStatus: nextStatus }]]),
        );
        if (previewItem?.id === item.id) setPreviewItem(null);
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Cập nhật thất bại",
          description: err instanceof Error ? err.message : "Vui lòng thử lại.",
        });
      } finally {
        setBusyId(null);
      }
    },
    [user, toast, applyLocalDraftPatches, previewItem?.id],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!user || !deleteTarget) return;
    const purgeLive =
      deleteTarget.reviewStatus === "published" && alsoDeleteApartment;
    if (purgeLive && deleteConfirmText.trim().toUpperCase() !== "XOA") {
      return;
    }
    setBusyId(deleteTarget.id);
    try {
      const token = await user.getIdToken();
      const qs = purgeLive ? "?deleteApartment=1" : "";
      const res = await fetch(
        `/api/draft-inbox/${encodeURIComponent(deleteTarget.id)}${qs}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể xóa bản nháp.");
      const deletedImgs = Number(data?.cleanup?.deleted || 0);
      toast({
        title: purgeLive
          ? "Đã xóa hoàn toàn căn hộ & bản nháp"
          : "Đã xóa bản nháp",
        description:
          deletedImgs > 0
            ? `Đã xóa sạch ${deletedImgs} ảnh trên Firebase Storage.`
            : undefined,
        duration: 2400,
      });
      const removedId = deleteTarget.id;
      if (previewItem?.id === removedId) setPreviewItem(null);
      setDeleteTarget(null);
      setAlsoDeleteApartment(false);
      setDeleteConfirmText("");
      setSelectedIds((prev) => {
        if (!prev.has(removedId)) return prev;
        const next = new Set(prev);
        next.delete(removedId);
        return next;
      });
      applyLocalDraftRemovals([removedId]);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Xóa thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusyId(null);
    }
  }, [
    user,
    deleteTarget,
    alsoDeleteApartment,
    deleteConfirmText,
    toast,
    applyLocalDraftRemovals,
    previewItem?.id,
  ]);

  const handleConfirmBulkDelete = useCallback(async () => {
    if (!user || !bulkDialog) return;
    setBulkBusy(true);
    try {
      const token = await user.getIdToken();
      let totalDeletedDrafts = 0;
      let totalDeletedImages = 0;

      if (bulkDialog.mode === "ids") {
        const allIds = Array.from(selectedIds);
        const CHUNK_SIZE = 200;
        setBulkProgress({ done: 0, total: allIds.length });
        for (let i = 0; i < allIds.length; i += CHUNK_SIZE) {
          const chunk = allIds.slice(i, i + CHUNK_SIZE);
          const res = await fetch("/api/draft-inbox/bulk-delete", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              mode: "ids",
              ids: chunk,
              deletePublishedApartments: false,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Không thể xóa hàng loạt.");
          totalDeletedDrafts += Number(data.deletedDrafts || 0);
          totalDeletedImages += Number(data.deletedImages || 0);
          setBulkProgress({
            done: Math.min(i + chunk.length, allIds.length),
            total: allIds.length,
          });
        }
      } else {
        const res = await fetch("/api/draft-inbox/bulk-delete", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: bulkDialog.mode,
            batchId: bulkDialog.batchId,
            deletePublishedApartments: false,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể xóa hàng loạt.");
        totalDeletedDrafts = Number(data.deletedDrafts || 0);
        totalDeletedImages = Number(data.deletedImages || 0);
      }

      toast({
        title: `Đã xóa ${totalDeletedDrafts} bản nháp`,
        description:
          totalDeletedImages > 0
            ? `Dọn ${totalDeletedImages} ảnh nháp không dùng cho căn live`
            : "Giữ nguyên toàn bộ căn hộ đã đăng trên web",
        duration: 3000,
      });
      setBulkDialog(null);
      if (bulkDialog.mode === "batch") setBatchFilter("all");
      await loadDrafts({ bypassClientCache: true });
      if (storageStats) void checkStorageStats();
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Xóa hàng loạt thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBulkBusy(false);
      setBulkProgress(null);
    }
  }, [
    user,
    bulkDialog,
    selectedIds,
    toast,
    loadDrafts,
    storageStats,
    checkStorageStats,
  ]);

  const handleCopyRaw = useCallback(
    async (text: string) => {
      const ok = await copyTextNow(text);
      toast({
        title: ok ? "Đã copy tin thô gốc" : "Không thể copy",
        variant: ok ? "default" : "destructive",
        duration: 1400,
      });
    },
    [toast],
  );

  const selectedItems = useMemo(
    () => items.filter((i) => selectedIds.has(i.id)),
    [items, selectedIds],
  );
  const quickApprovableSet = useMemo(
    () => new Set(quickApprovableIds),
    [quickApprovableIds],
  );
  const quickApprovableSelectedIds = useMemo(
    () => Array.from(selectedIds).filter((id) => quickApprovableSet.has(id)),
    [selectedIds, quickApprovableSet],
  );
  const quickApprovableVisibleIds = useMemo(
    () => quickApprovableIds.filter((id) => !quickApproveSkippedMap[id]),
    [quickApprovableIds, quickApproveSkippedMap],
  );
  const skippedQuickApproveCount = useMemo(
    () => Object.keys(quickApproveSkippedMap).length,
    [quickApproveSkippedMap],
  );
  const selectedBatchMeta = useMemo(
    () => batches.find((b) => b.batchId === batchFilter) || null,
    [batches, batchFilter],
  );

  const publishDraftQuick = useCallback(
    async (
      item: DraftInboxItem,
      options: {
        withAi: boolean;
        token: string;
        checkLiveDuplicate?: boolean;
        skipLiveDuplicateCheck?: boolean;
        excludeApartmentIds?: Set<string>;
        precomputedAi?: AiContent | null;
        precomputedAiSkipped?: boolean;
      },
    ): Promise<{
      ok: boolean;
      id?: string;
      publicNumber?: number;
      partnerSyncStatus?: string;
      aiSkipped?: boolean;
      duplicateDetected?: boolean;
      matchedLabel?: string;
      reason?: string;
    }> => {
      const a = item.apartment;
      const rawTitle = (a.title || "").trim();
      const cleanedSlashTitle =
        rawTitle &&
        /^\s*(?:(?:s[oố]\s*nh[aà]|s[oố]|sn)\s*\.?\s*)?\d+[a-zA-Z]?\s*\//i.test(
          rawTitle,
        )
          ? sanitizeDisplayAddressFromExact(rawTitle)
          : rawTitle;
      const title = (
        cleanedSlashTitle || sanitizeDisplayAddressFromExact(a.address || "")
      ).trim();
      const sourceCode = (a.sourceCode || "").trim();
      const district = (a.district || "").trim();
      const address = (a.address || "").trim();
      const imageUrls = Array.isArray(a.imageUrls)
        ? a.imageUrls.map((u) => String(u || "").trim()).filter(Boolean)
        : [];

      const missingParts: string[] = [];
      if (!title) missingParts.push("Địa chỉ hiển thị");
      if (!sourceCode) missingParts.push("Mã nguồn");
      if (!district) missingParts.push("Quận");
      if (!address) missingParts.push("Địa chỉ chính xác");
      if (imageUrls.length === 0) missingParts.push("Ảnh căn hộ");
      if (missingParts.length > 0) {
        return {
          ok: false,
          reason: `Thiếu thông tin bắt buộc (${missingParts.join(", ")})`,
        };
      }

      const roomType: RoomType = VALID_QUICK_ROOM_TYPES.has(a.roomType)
        ? a.roomType
        : "studio";
      const category: ApartmentCategory = VALID_QUICK_CATEGORIES.has(a.category)
        ? a.category
        : "serviced_apartment";
      const area = Number.isFinite(Number(a.area)) && Number(a.area) >= 0 ? Number(a.area) : 0;
      const price = Number.isFinite(Number(a.price)) && Number(a.price) >= 0 ? Number(a.price) : 0;

      // 1. Kiểm tra chéo nghi trùng live trên kho (nếu bật)
      //    - Bỏ qua các căn vừa tạo trong cùng 1 lượt duyệt (excludeApartmentIds) để nhiều phòng cùng tòa không tự chặn nhau.
      //    - Chỉ chặn khi TRÙNG CAO và khớp sát cả giá (<= 0.1tr) & diện tích (<= 1m²);
      //      các phòng khác giá/diện tích trong cùng tòa hoặc chỉ trùng tuyến phố (medium) sẽ không bị chặn oan.
      if (!options.skipLiveDuplicateCheck && options.checkLiveDuplicate !== false) {
        try {
          const dupRes = await fetch("/api/apartments/check-duplicate", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${options.token}`,
            },
            body: JSON.stringify({
              title,
              address,
              district,
              sourceCode,
              roomType,
              category,
              price,
              area,
            }),
          });
          if (dupRes.ok) {
            const dupData = await dupRes.json();
            const rawMatches: DuplicateMatchItem[] = Array.isArray(dupData.matches)
              ? dupData.matches
              : [];
            const strictDup = rawMatches.find((m) => {
              if (!m?.id) return false;
              if (options.excludeApartmentIds?.has(m.id)) return false;
              if (m.confidence !== "high") return false;
              const mPrice = Number(m.price) || 0;
              const mArea = Number(m.area) || 0;
              const exactPrice =
                price > 0 && mPrice > 0 && Math.abs(price - mPrice) <= 0.1;
              const exactArea =
                area > 0 && mArea > 0 && Math.abs(area - mArea) <= 1;
              return exactPrice && exactArea;
            });
            if (strictDup) {
              const hrCode = strictDup.publicNumber
                ? getPublicListingCode(strictDup.id, strictDup.publicNumber)
                : strictDup.sourceCode || strictDup.id;
              const matchedLabel = `${hrCode} · ${strictDup.price}tr · ${strictDup.area}m²`;
              return {
                ok: false,
                duplicateDetected: true,
                matchedLabel,
                reason: `Trùng khít căn đã có trên kho (${matchedLabel}) — tạm bỏ qua để kiểm tra sau`,
              };
            }
          }
        } catch {
          // Nếu check-duplicate lỗi mạng nhẹ, vẫn tiếp tục tạo để không kẹt quy trình
        }
      }

      // 2. Tạo AI SEO nếu bật (nhận sẵn từ batch hoặc gọi 1 lần vì engine đã tự xoay key & retry)
      let aiContent: AiContent | null = null;
      let aiSkipped = false;
      const cleanDetails = (a.details || "").trim();
      if (options.precomputedAi !== undefined) {
        aiContent = options.precomputedAi;
        aiSkipped = Boolean(options.precomputedAiSkipped);
      } else if (options.withAi && cleanDetails.length >= 10) {
        const tagsList = Array.isArray(a.tags)
          ? a.tags.filter(
              (t): t is FeatureTag => t === "pet_friendly" || t === "lake_view",
            )
          : [];
        try {
          const token = await auth.currentUser?.getIdToken();
          if (!token) {
            throw new Error("Missing auth token");
          }
          const aiRes = await generateSummaryAction(
            {
              title,
              roomType,
              district,
              address: "",
              area,
              price,
              detailedInformation: cleanDetails,
              category,
              tags: tagsList,
              deposit: DEFAULT_DEPOSIT,
              minimumLease: DEFAULT_MINIMUM_LEASE,
            },
            token,
          );
          if (!("error" in aiRes) || !aiRes.error) {
            const hlRaw = aiRes.highlights as unknown;
            const highlights = Array.isArray(hlRaw)
              ? hlRaw.map((h) => String(h || "").trim()).filter(Boolean)
              : typeof hlRaw === "string"
                ? hlRaw
                    .split(/\r?\n/)
                    .map((h) => h.trim())
                    .filter(Boolean)
                : [];
            aiContent = {
              seoTitle: String(aiRes.seoTitle || ""),
              seoDescription: String(aiRes.seoDescription || ""),
              description: String(aiRes.description || ""),
              highlights,
            };
          }
        } catch {
          // Thất bại AI vẫn cho phép đăng căn hộ
        }
        if (!aiContent) {
          aiSkipped = true;
        }
      }

      // 3. Tạo căn hộ live trên Firestore (cấp mã HR + đồng bộ đối tác tự động)
      const tags = Array.isArray(a.tags)
        ? a.tags
            .filter(
              (t): t is FeatureTag => t === "pet_friendly" || t === "lake_view",
            )
            .slice(0, 2)
        : [];
      const safeDraftSheetUrl = getSafeInventorySheetUrl(a.inventorySheetUrl);
      const draftPrefill = getDraftPrefillLeaseAndAvailability(a);
      const created = await saveAdminApartmentClient({
        title,
        sourceCode,
        category,
        roomType,
        district,
        area,
        price,
        commission: a.commission ?? "",
        details: a.details || "",
        aiContent,
        address,
        landlordPhoneNumber:
          normalizePhoneListString(a.landlordPhoneNumber) ||
          (a.landlordPhoneNumber || "").trim(),
        ...(safeDraftSheetUrl ? { inventorySheetUrl: safeDraftSheetUrl } : {}),
        status: draftPrefill.status,
        tags,
        imageUrls,
        serviceFees: draftPrefill.serviceFees,
        electricityFee: draftPrefill.electricityFee,
        waterFee: draftPrefill.waterFee,
        internetFee: draftPrefill.internetFee,
        deposit: DEFAULT_DEPOSIT,
        minimumLease: DEFAULT_MINIMUM_LEASE,
        availabilityCheckedAt: draftPrefill.availabilityCheckedAt,
        expectedAvailableDate: draftPrefill.expectedAvailableDate,
      });

      const partnerSyncStatus = created.partnerSync?.status || "";

      // 4. Đánh dấu bản nháp đã đăng
      const patchRes = await fetch(
        `/api/draft-inbox/${encodeURIComponent(item.id)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${options.token}`,
          },
          body: JSON.stringify({
            action: "mark_published",
            publishedApartmentId: created.id,
            publishedPublicNumber: created.publicNumber ?? null,
            partnerSyncStatus,
            keptImageUrls: imageUrls,
          }),
        },
      );
      if (!patchRes.ok) {
        const patchErr = await patchRes.json().catch(() => ({}));
        throw new Error(
          patchErr.error || "Căn hộ đã tạo nhưng chưa đánh dấu được bản nháp.",
        );
      }

      return {
        ok: true,
        id: created.id,
        publicNumber: created.publicNumber,
        partnerSyncStatus,
        aiSkipped,
      };
    },
    [],
  );

  const handleSingleQuickApprove = useCallback(
    async (item: DraftInboxItem) => {
      if (!user || quickApprovingId || batchQuickApproveState?.running) return;
      setQuickApprovingId(item.id);
      try {
        const token = await user.getIdToken();
        const fullItem = (await hydrateFullDraftItem(item)) || item;
        const res = await publishDraftQuick(fullItem, {
          withAi: quickApproveWithAi,
          token,
          checkLiveDuplicate: quickApproveCheckLiveDup,
        });
        if (!res.ok) {
          const reason = res.reason || "Vui lòng mở form duyệt đăng để kiểm tra.";
          setQuickApproveSkippedMap((prev) => ({
            ...prev,
            [item.id]: {
              reason,
              matchedLabel: res.matchedLabel,
              duplicateDetected: res.duplicateDetected,
            },
          }));
          toast({
            variant: "destructive",
            title: res.duplicateDetected
              ? "Trùng khít căn trên kho (đã tạm bỏ qua)"
              : "Không thể duyệt nhanh (đã tạm bỏ qua)",
            description: reason,
            duration: 3800,
          });
          return;
        }
        setQuickApproveSkippedMap((prev) => {
          if (!prev[item.id]) return prev;
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
        applyLocalDraftPatches(
          new Map([
            [
              item.id,
              {
                reviewStatus: "published" as const,
                publishedApartmentId: res.id,
                publishedPublicNumber: res.publicNumber ?? null,
                partnerSyncStatus: res.partnerSyncStatus || "",
              },
            ],
          ]),
        );
        setSelectedIds((prev) => {
          if (!prev.has(item.id)) return prev;
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
        // POST /api/apartments/create đã cập nhật in-place RAM cache & revalidate đúng căn vừa tạo -> không quét lại kho
        const hrLabel = res.publicNumber
          ? getPublicListingCode(res.id || "", res.publicNumber)
          : res.id || "";
        const syncNote =
          res.partnerSyncStatus === "sent"
            ? " · Đã bắn đối tác"
            : res.partnerSyncStatus === "queued"
              ? " · Đang gửi đối tác nền"
              : res.partnerSyncStatus === "failed"
                ? " · Gửi đối tác thất bại"
                : "";
        const aiNote = res.aiSkipped ? " (Bỏ qua AI do quá tải)" : "";
        toast({
          title: `⚡ Đã duyệt nhanh ${item.apartment.sourceCode || ""} (${hrLabel})`,
          description: `${item.apartment.title}${syncNote}${aiNote}`,
          duration: 3000,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Vui lòng thử lại.";
        setQuickApproveSkippedMap((prev) => ({
          ...prev,
          [item.id]: { reason: msg },
        }));
        toast({
          variant: "destructive",
          title: "Duyệt nhanh thất bại (đã tạm bỏ qua)",
          description: msg,
        });
      } finally {
        setQuickApprovingId(null);
      }
    },
    [
      user,
      quickApprovingId,
      batchQuickApproveState?.running,
      quickApproveWithAi,
      quickApproveCheckLiveDup,
      hydrateFullDraftItem,
      publishDraftQuick,
      applyLocalDraftPatches,
      toast,
    ],
  );

  const openBatchQuickApproveByIds = useCallback(
    async (candidateIds: string[]) => {
      const targetIds = candidateIds.slice(0, MAX_BATCH_QUICK_APPROVE);
      if (targetIds.length === 0 || hydratingBatchQuick) return;
      setHydratingBatchQuick(true);
      try {
        const hydrated = await hydrateFullDraftItemsBatch(targetIds);
        const clean = hydrated
          .filter(isQuickApprovable)
          .slice(0, MAX_BATCH_QUICK_APPROVE);
        if (clean.length === 0) return;
        batchQuickApproveStopRef.current = false;
        setBatchQuickApproveState({
          open: true,
          running: false,
          finished: false,
          stopped: false,
          targets: clean,
          done: 0,
          succeeded: 0,
          failed: [],
          currentLabel: "",
        });
      } finally {
        setHydratingBatchQuick(false);
      }
    },
    [hydrateFullDraftItemsBatch, hydratingBatchQuick],
  );

  const runBatchQuickApprove = useCallback(async () => {
    if (!user || !batchQuickApproveState || batchQuickApproveState.running) return;
    const targets = batchQuickApproveState.targets;
    if (targets.length === 0) return;

    batchQuickApproveStopRef.current = false;
    setBatchQuickApproveState((prev) =>
      prev
        ? {
            ...prev,
            running: true,
            finished: false,
            stopped: false,
            done: 0,
            succeeded: 0,
            failed: [],
            currentLabel: `${targets[0].apartment.sourceCode || ""} — ${targets[0].apartment.title || ""}`,
          }
        : prev,
    );

    const publishedIdsSet = new Set<string>();
    const skippedDraftIdsSet = new Set<string>();
    const createdLiveIdsThisRun = new Set<string>();
    const failures: Array<{
      draftId: string;
      code: string;
      roomName?: string;
      title: string;
      reason: string;
      matchedLabel?: string;
    }> = [];
    let succeededCount = 0;

    try {
      const token = await user.getIdToken();
      const WAVE_SIZE = 6;

      for (let waveStart = 0; waveStart < targets.length; waveStart += WAVE_SIZE) {
        if (batchQuickApproveStopRef.current) {
          setBatchQuickApproveState((prev) =>
            prev
              ? {
                  ...prev,
                  running: false,
                  finished: true,
                  stopped: true,
                  currentLabel: "Đã dừng theo yêu cầu",
                }
              : prev,
          );
          break;
        }

        const wave = targets.slice(waveStart, waveStart + WAVE_SIZE);

        // Chuẩn hóa trước để kiểm tra trùng & gom batch AI song song theo đợt 6 căn
        const preparedWave = wave.map((cur) => {
          const a = cur.apartment;
          const rawTitle = (a.title || "").trim();
          const cleanedSlashTitle =
            rawTitle &&
            /^\s*(?:(?:s[oố]\s*nh[aà]|s[oố]|sn)\s*\.?\s*)?\d+[a-zA-Z]?\s*\//i.test(
              rawTitle,
            )
              ? sanitizeDisplayAddressFromExact(rawTitle)
              : rawTitle;
          const title = (
            cleanedSlashTitle || sanitizeDisplayAddressFromExact(a.address || "")
          ).trim();
          const sourceCode = (a.sourceCode || "").trim();
          const district = (a.district || "").trim();
          const address = (a.address || "").trim();
          const imageUrls = Array.isArray(a.imageUrls)
            ? a.imageUrls.map((u) => String(u || "").trim()).filter(Boolean)
            : [];
          const hasRequired =
            Boolean(title) &&
            Boolean(sourceCode) &&
            Boolean(district) &&
            Boolean(address) &&
            imageUrls.length > 0;
          const roomType: RoomType = VALID_QUICK_ROOM_TYPES.has(a.roomType)
            ? a.roomType
            : "studio";
          const category: ApartmentCategory = VALID_QUICK_CATEGORIES.has(a.category)
            ? a.category
            : "serviced_apartment";
          const area =
            Number.isFinite(Number(a.area)) && Number(a.area) >= 0 ? Number(a.area) : 0;
          const price =
            Number.isFinite(Number(a.price)) && Number(a.price) >= 0 ? Number(a.price) : 0;
          const cleanDetails = (a.details || "").trim();
          const tags = Array.isArray(a.tags)
            ? a.tags.filter(
                (t): t is FeatureTag => t === "pet_friendly" || t === "lake_view",
              )
            : [];
          return {
            cur,
            hasRequired,
            title,
            sourceCode,
            district,
            address,
            roomType,
            category,
            area,
            price,
            cleanDetails,
            tags,
          };
        });

        // 1. Check trùng live song song cho cả đợt (tránh tốn token AI cho căn trùng)
        const waveDupResults = new Map<
          string,
          { duplicateDetected: boolean; matchedLabel: string; reason: string }
        >();
        const waveDupCheckedIds = new Set<string>();

        if (quickApproveCheckLiveDup) {
          await Promise.all(
            preparedWave
              .filter((p) => p.hasRequired)
              .map(async (p) => {
                try {
                  const dupRes = await fetch("/api/apartments/check-duplicate", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      title: p.title,
                      address: p.address,
                      district: p.district,
                      sourceCode: p.sourceCode,
                      roomType: p.roomType,
                      category: p.category,
                      price: p.price,
                      area: p.area,
                    }),
                  });
                  waveDupCheckedIds.add(p.cur.id);
                  if (!dupRes.ok) return;
                  const dupData = await dupRes.json();
                  const rawMatches: DuplicateMatchItem[] = Array.isArray(dupData.matches)
                    ? dupData.matches
                    : [];
                  const strictDup = rawMatches.find((m) => {
                    if (!m?.id) return false;
                    if (createdLiveIdsThisRun.has(m.id)) return false;
                    if (m.confidence !== "high") return false;
                    const mPrice = Number(m.price) || 0;
                    const mArea = Number(m.area) || 0;
                    const exactPrice =
                      p.price > 0 && mPrice > 0 && Math.abs(p.price - mPrice) <= 0.1;
                    const exactArea =
                      p.area > 0 && mArea > 0 && Math.abs(p.area - mArea) <= 1;
                    return exactPrice && exactArea;
                  });
                  if (strictDup) {
                    const hrCode = strictDup.publicNumber
                      ? getPublicListingCode(strictDup.id, strictDup.publicNumber)
                      : strictDup.sourceCode || strictDup.id;
                    const matchedLabel = `${hrCode} · ${strictDup.price}tr · ${strictDup.area}m²`;
                    waveDupResults.set(p.cur.id, {
                      duplicateDetected: true,
                      matchedLabel,
                      reason: `Trùng khít căn đã có trên kho (${matchedLabel}) — tạm bỏ qua để kiểm tra sau`,
                    });
                  }
                } catch {
                  // Bỏ qua lỗi mạng nhẹ
                }
              }),
          );
        }

        if (batchQuickApproveStopRef.current) {
          setBatchQuickApproveState((prev) =>
            prev
              ? {
                  ...prev,
                  running: false,
                  finished: true,
                  stopped: true,
                  currentLabel: "Đã dừng theo yêu cầu",
                }
              : prev,
          );
          break;
        }

        // 2. Tạo AI SEO 1 lần cho toàn bộ các căn hợp lệ & không trùng trong đợt
        const precomputedAiMap = new Map<string, AiContent | null>();
        const precomputedSkippedIds = new Set<string>();
        if (quickApproveWithAi) {
          const aiTargets = preparedWave.filter(
            (p) =>
              p.hasRequired &&
              !waveDupResults.has(p.cur.id) &&
              p.cleanDetails.length >= 10,
          );
          if (aiTargets.length > 0) {
            setBatchQuickApproveState((prev) =>
              prev
                ? {
                    ...prev,
                    currentLabel: `Đang tạo AI SEO hàng loạt (${aiTargets.length} căn)...`,
                  }
                : prev,
            );
            try {
              const token = await auth.currentUser?.getIdToken();
              if (!token) {
                throw new Error("Missing auth token");
              }
              const batchAiRes = await generateSummariesBatchAction(
                aiTargets.map((p) => ({
                  id: p.cur.id,
                  title: p.title,
                  roomType: p.roomType,
                  district: p.district,
                  address: "",
                  area: p.area,
                  price: p.price,
                  detailedInformation: p.cleanDetails,
                  category: p.category,
                  tags: p.tags,
                  deposit: DEFAULT_DEPOSIT,
                  minimumLease: DEFAULT_MINIMUM_LEASE,
                })),
                token,
              );
              for (const p of aiTargets) {
                const ai = batchAiRes.results[p.cur.id];
                if (ai) {
                  precomputedAiMap.set(p.cur.id, {
                    seoTitle: ai.seoTitle,
                    seoDescription: ai.seoDescription,
                    description: ai.description,
                    highlights: ai.highlights,
                  });
                } else {
                  precomputedAiMap.set(p.cur.id, null);
                  precomputedSkippedIds.add(p.cur.id);
                }
              }
            } catch {
              for (const p of aiTargets) {
                precomputedAiMap.set(p.cur.id, null);
                precomputedSkippedIds.add(p.cur.id);
              }
            }
          }
        }

        // 3. Đăng từng căn tuần tự để giữ nguyên cấp số HR & chống trùng trong cùng đợt
        for (let offset = 0; offset < wave.length; offset++) {
          const idx = waveStart + offset;
          if (batchQuickApproveStopRef.current) {
            setBatchQuickApproveState((prev) =>
              prev
                ? {
                    ...prev,
                    running: false,
                    finished: true,
                    stopped: true,
                    currentLabel: "Đã dừng theo yêu cầu",
                  }
                : prev,
            );
            break;
          }
          const cur = wave[offset];
          const label = `${cur.apartment.sourceCode || "(Không mã)"} — ${cur.apartment.title || ""}`;
          setBatchQuickApproveState((prev) =>
            prev ? { ...prev, currentLabel: label } : prev,
          );

          const preDup = waveDupResults.get(cur.id);
          if (preDup) {
            skippedDraftIdsSet.add(cur.id);
            setQuickApproveSkippedMap((prev) => ({
              ...prev,
              [cur.id]: {
                reason: preDup.reason,
                matchedLabel: preDup.matchedLabel,
                duplicateDetected: preDup.duplicateDetected,
              },
            }));
            failures.push({
              draftId: cur.id,
              code: cur.apartment.sourceCode || cur.id,
              roomName: cur.apartment.roomName || "",
              title: cur.apartment.title || "",
              reason: preDup.reason,
              matchedLabel: preDup.matchedLabel,
            });
            setBatchQuickApproveState((prev) =>
              prev
                ? {
                    ...prev,
                    done: idx + 1,
                    succeeded: succeededCount,
                    failed: [...failures],
                  }
                : prev,
            );
            continue;
          }

          try {
            const hasPreAi = precomputedAiMap.has(cur.id);
            const res = await publishDraftQuick(cur, {
              withAi: quickApproveWithAi,
              token,
              checkLiveDuplicate: quickApproveCheckLiveDup,
              skipLiveDuplicateCheck: waveDupCheckedIds.has(cur.id),
              excludeApartmentIds: createdLiveIdsThisRun,
              ...(hasPreAi
                ? {
                    precomputedAi: precomputedAiMap.get(cur.id) ?? null,
                    precomputedAiSkipped: precomputedSkippedIds.has(cur.id),
                  }
                : {}),
            });
            if (res.ok) {
              succeededCount += 1;
              publishedIdsSet.add(cur.id);
              if (res.id) createdLiveIdsThisRun.add(res.id);
              setQuickApproveSkippedMap((prev) => {
                if (!prev[cur.id]) return prev;
                const next = { ...prev };
                delete next[cur.id];
                return next;
              });
              applyLocalDraftPatches(
                new Map([
                  [
                    cur.id,
                    {
                      reviewStatus: "published" as const,
                      publishedApartmentId: res.id,
                      publishedPublicNumber: res.publicNumber ?? null,
                      partnerSyncStatus: res.partnerSyncStatus || "",
                    },
                  ],
                ]),
              );
            } else {
              const reason = res.reason || "Không đủ điều kiện duyệt nhanh";
              skippedDraftIdsSet.add(cur.id);
              setQuickApproveSkippedMap((prev) => ({
                ...prev,
                [cur.id]: {
                  reason,
                  matchedLabel: res.matchedLabel,
                  duplicateDetected: res.duplicateDetected,
                },
              }));
              failures.push({
                draftId: cur.id,
                code: cur.apartment.sourceCode || cur.id,
                roomName: cur.apartment.roomName || "",
                title: cur.apartment.title || "",
                reason,
                matchedLabel: res.matchedLabel,
              });
            }
          } catch (err) {
            const reason = err instanceof Error ? err.message : "Lỗi khi đăng căn";
            skippedDraftIdsSet.add(cur.id);
            setQuickApproveSkippedMap((prev) => ({
              ...prev,
              [cur.id]: { reason },
            }));
            failures.push({
              draftId: cur.id,
              code: cur.apartment.sourceCode || cur.id,
              roomName: cur.apartment.roomName || "",
              title: cur.apartment.title || "",
              reason,
            });
          }

          setBatchQuickApproveState((prev) =>
            prev
              ? {
                  ...prev,
                  done: idx + 1,
                  succeeded: succeededCount,
                  failed: [...failures],
                }
              : prev,
          );
        }
      }

      if (publishedIdsSet.size > 0 || skippedDraftIdsSet.size > 0) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          publishedIdsSet.forEach((id) => next.delete(id));
          skippedDraftIdsSet.forEach((id) => next.delete(id));
          return next;
        });
      }
      // Không gọi revalidateCacheWithAuth() tổng ở cuối đợt để tuyệt đối không kích hoạt quét lại toàn kho
      // (mỗi căn vừa tạo qua /api/apartments/create đã tự vá RAM & revalidate đúng căn/quận tương ứng).

      setBatchQuickApproveState((prev) =>
        prev
          ? {
              ...prev,
              running: false,
              finished: true,
              currentLabel: prev.stopped ? "Đã dừng theo yêu cầu" : "Hoàn tất",
            }
          : prev,
      );
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Duyệt nhanh hàng loạt gặp lỗi",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
      setBatchQuickApproveState((prev) =>
        prev ? { ...prev, running: false, finished: true } : prev,
      );
    }
  }, [
    user,
    batchQuickApproveState,
    quickApproveWithAi,
    quickApproveCheckLiveDup,
    publishDraftQuick,
    applyLocalDraftPatches,
    toast,
  ]);

  if (!loading && !isAdmin) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        Chỉ Admin hoặc Giám đốc mới có quyền truy cập Hộp thư nháp.
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#cda533]/12 text-[#b08615] ring-1 ring-[#cda533]/25">
              <Inbox className="h-5 w-5" />
            </span>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Hộp thư nháp
            </h1>
            {counts.pending > 0 && (
              <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                {counts.pending} chờ duyệt
              </span>
            )}
            {counts.withDuplicates > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2.5 py-0.5 text-xs font-semibold text-orange-800">
                <AlertTriangle className="h-3 w-3" />
                {counts.withDuplicates} nghi trùng
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 sm:text-sm">
            Đồng bộ từ <span className="font-medium text-slate-700">TPSourceSync</span> — duyệt nhanh hoặc mở form rà soát AI SEO, tự động gửi sang đối tác khi đăng.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-lg border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            onClick={() => void loadDrafts({ forceFresh: true })}
            disabled={fetching}
          >
            <RefreshCw
              className={cn("mr-1.5 h-3.5 w-3.5", fetching && "animate-spin")}
            />
            Làm mới
          </Button>
          <Button
            size="sm"
            className="h-9 rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800"
            asChild
          >
            <Link href={`/${ADMIN_PATH}/apartments/new`}>
              <Building2 className="mr-1.5 h-3.5 w-3.5 text-[#e6c25b]" />
              Tạo thủ công
            </Link>
          </Button>
        </div>
      </div>

      {/* Segmented Status Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-slate-100/80 p-1.5">
        {(
          [
            {
              key: "pending",
              label: "Chờ duyệt",
              count: counts.pending,
              badgeClass: "bg-amber-100 text-amber-900",
              activeClass: "bg-white text-slate-950 shadow-sm ring-1 ring-amber-300/80",
            },
            {
              key: "push_suggestions",
              label: "Gợi ý Push",
              count: counts.pushSuggestions || 0,
              badgeClass: "bg-indigo-100 text-indigo-800",
              activeClass: "bg-white text-indigo-950 shadow-sm ring-1 ring-indigo-300/80",
            },
            {
              key: "published",
              label: "Đã xử lý",
              count: counts.published,
              badgeClass: "bg-emerald-100 text-emerald-800",
              activeClass: "bg-white text-emerald-950 shadow-sm ring-1 ring-emerald-300/80",
            },
            {
              key: "dismissed",
              label: "Đã bỏ qua",
              count: counts.dismissed,
              badgeClass: "bg-slate-200/80 text-slate-700",
              activeClass: "bg-white text-slate-900 shadow-sm ring-1 ring-slate-300",
            },
            {
              key: "all",
              label: "Tất cả",
              count: counts.total,
              badgeClass: "bg-[#cda533]/15 text-[#8a6a12]",
              activeClass: "bg-white text-slate-950 shadow-sm ring-1 ring-[#cda533]/70",
            },
          ] as const
        ).map((tab) => {
          const active = statusFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={cn(
                "flex flex-1 min-w-[120px] items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-left text-xs font-semibold transition-all sm:text-sm",
                active
                  ? tab.activeClass
                  : "text-slate-600 hover:bg-white/60 hover:text-slate-900",
              )}
            >
              <span className="truncate">{tab.label}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-bold tabular-nums",
                  active ? tab.badgeClass : "bg-slate-200/70 text-slate-600",
                )}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Unified Filter, Storage & Batch Actions Panel */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        {/* Row 1: Search & Filters */}
        <div className="grid grid-cols-1 gap-2.5 p-3.5 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm mã nguồn, địa chỉ, tên phòng, SĐT, mã đợt..."
              className="h-9 rounded-lg border-slate-200 bg-slate-50/60 pl-9 text-xs focus:bg-white sm:text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <Select value={districtFilter} onValueChange={setDistrictFilter}>
              <SelectTrigger className="h-9 w-full rounded-lg border-slate-200 bg-slate-50/60 text-xs">
                <SelectValue placeholder="Tất cả quận" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả quận</SelectItem>
                {HANOI_DISTRICTS.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="md:col-span-2">
            <Select value={batchFilter} onValueChange={setBatchFilter}>
              <SelectTrigger className="h-9 w-full rounded-lg border-slate-200 bg-slate-50/60 text-xs">
                <SelectValue placeholder="Tất cả đợt chạy" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả đợt ({batches.length})</SelectItem>
                {batches.map((b) => (
                  <SelectItem key={b.batchId} value={b.batchId}>
                    {b.batchId} ({b.total} căn · {formatBytesReadable(b.uploadedBytes)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 md:col-span-3">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Từ ngày"
              className="h-8 min-w-0 flex-1 bg-transparent text-xs text-slate-700 outline-none"
            />
            <span className="text-slate-300">→</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              aria-label="Đến ngày"
              className="h-8 min-w-0 flex-1 bg-transparent text-xs text-slate-700 outline-none"
            />
            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
                title="Xóa lọc ngày"
                className="rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Toggles & Contextual Batch Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/40 px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {totalFiltered > 0 && (
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50">
                <Checkbox
                  checked={allVisibleSelected}
                  onCheckedChange={toggleSelectAllVisible}
                />
                <span>Chọn tất cả ({totalFiltered})</span>
              </label>
            )}
            <label
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 font-medium transition-colors",
                onlyDuplicates
                  ? "border-orange-300 bg-orange-50 text-orange-900"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
              )}
            >
              <Checkbox
                checked={onlyDuplicates}
                onCheckedChange={(v) => setOnlyDuplicates(Boolean(v))}
              />
              <span>Chỉ hiện nghi trùng</span>
            </label>
            <label
              className={cn(
                "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 font-medium transition-colors",
                quickApproveWithAi
                  ? "border-emerald-200 bg-emerald-50/80 text-emerald-900"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
              )}
              title="Khi bấm Duyệt nhanh, tự động gọi AI viết tiêu đề & mô tả SEO chuẩn trước khi đăng."
            >
              <Checkbox
                checked={quickApproveWithAi}
                onCheckedChange={(v) => setQuickApproveWithAi(Boolean(v))}
              />
              <Zap className="h-3.5 w-3.5 text-emerald-600" />
              <span>AI SEO khi duyệt nhanh</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {statusFilter === "push_suggestions" &&
              quickPushSummary.selectedCleanMatches.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 rounded-lg bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700"
                  disabled={batchQuickPushing || Boolean(pushingAptId)}
                  onClick={() =>
                    void handleBatchQuickPushClean(
                      quickPushSummary.selectedCleanMatches,
                    )
                  }
                >
                  {batchQuickPushing ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowUpToLine className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Push đã chọn ({quickPushSummary.selectedCleanMatches.length})
                </Button>
              )}
            {statusFilter === "push_suggestions" &&
              quickPushSummary.selectedCleanMatches.length === 0 &&
              quickPushSummary.cleanMatches.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 rounded-lg bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-700"
                  disabled={batchQuickPushing || Boolean(pushingAptId)}
                  onClick={() => void handleBatchQuickPushClean()}
                >
                  {batchQuickPushing ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowUpToLine className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Push khớp sạch ({quickPushSummary.cleanMatches.length})
                </Button>
              )}
            {statusFilter === "push_suggestions" &&
              quickPushSummary.selectedSubstantiveMatches.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8 rounded-lg bg-violet-600 text-xs font-semibold text-white hover:bg-violet-700"
                  disabled={
                    batchQuickPushing ||
                    Boolean(pushingAptId) ||
                    Boolean(pushUpdateDialog?.running)
                  }
                  onClick={() =>
                    void openPushUpdateReview(
                      quickPushSummary.selectedSubstantiveMatches,
                      "update_seo_push",
                    )
                  }
                >
                  <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                  Duyệt đổi nội dung & SEO đã chọn (
                  {quickPushSummary.selectedSubstantiveMatches.length})
                </Button>
              )}
            {statusFilter === "push_suggestions" &&
              quickPushSummary.selectedSubstantiveMatches.length === 0 &&
              quickPushSummary.substantiveDiffMatches.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg border-violet-300 bg-violet-50 text-xs font-semibold text-violet-900 hover:bg-violet-100"
                  disabled={
                    batchQuickPushing ||
                    Boolean(pushingAptId) ||
                    Boolean(pushUpdateDialog?.running)
                  }
                  onClick={() =>
                    void openPushUpdateReview(
                      quickPushSummary.substantiveDiffMatches,
                      "update_seo_push",
                    )
                  }
                >
                  <Sparkles className="mr-1.5 h-3.5 w-3.5 text-violet-600" />
                  Duyệt đổi giá/nội dung (
                  {Math.min(quickPushSummary.substantiveDiffMatches.length, 40)}
                  {quickPushSummary.substantiveDiffMatches.length > 40
                    ? `/${quickPushSummary.substantiveDiffMatches.length}`
                    : ""}
                  )
                </Button>
              )}
            {statusFilter === "push_suggestions" &&
              quickPushSummary.skippedCount > 0 && (
                <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
                  Cần duyệt tay {quickPushSummary.skippedCount} căn
                  {quickPushSummary.substantiveDiffCount > 0
                    ? ` (${quickPushSummary.substantiveDiffCount} đổi giá/nội dung)`
                    : quickPushSummary.partialImageCount > 0
                      ? ` (${quickPushSummary.partialImageCount} trùng 1 phần ảnh)`
                      : " lệch SĐT/ảnh"}
                </span>
              )}
            {quickApprovableSelectedIds.length > 0 && (
              <Button
                type="button"
                size="sm"
                className="h-8 rounded-lg bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
                disabled={
                  Boolean(batchQuickApproveState?.running) || hydratingBatchQuick
                }
                onClick={() =>
                  void openBatchQuickApproveByIds(quickApprovableSelectedIds)
                }
              >
                {hydratingBatchQuick ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Zap className="mr-1 h-3.5 w-3.5" />
                )}
                Duyệt nhanh đã chọn ({quickApprovableSelectedIds.length})
              </Button>
            )}
            {selectedIds.size === 0 &&
              statusFilter === "pending" &&
              quickApprovableVisibleIds.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  disabled={
                    Boolean(batchQuickApproveState?.running) || hydratingBatchQuick
                  }
                  onClick={() =>
                    void openBatchQuickApproveByIds(quickApprovableVisibleIds)
                  }
                >
                  {hydratingBatchQuick ? (
                    <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin text-emerald-600" />
                  ) : (
                    <Zap className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                  )}
                  Duyệt nhanh không trùng (
                  {Math.min(
                    quickApprovableVisibleIds.length,
                    MAX_BATCH_QUICK_APPROVE,
                  )}
                  {quickApprovableVisibleIds.length > MAX_BATCH_QUICK_APPROVE
                    ? `/${quickApprovableVisibleIds.length}`
                    : ""}
                  )
                </Button>
              )}
            {skippedQuickApproveCount > 0 && statusFilter === "pending" && (
              <div className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs text-amber-900">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>Tạm bỏ qua {skippedQuickApproveCount} căn</span>
                <button
                  type="button"
                  onClick={() => setQuickApproveSkippedMap({})}
                  className="rounded bg-amber-200/80 px-1.5 py-0.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-300"
                >
                  Đặt lại
                </button>
              </div>
            )}
            {selectedBatchMeta && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-lg border-rose-200 bg-rose-50 text-xs font-medium text-rose-700 hover:bg-rose-100"
                onClick={() => {
                  setBulkDialog({
                    mode: "batch",
                    batchId: selectedBatchMeta.batchId,
                    title: `Xóa trọn đợt ${selectedBatchMeta.batchId}?`,
                    description: `Đợt này có ${selectedBatchMeta.total} bản nháp (${selectedBatchMeta.pending} chờ duyệt, ${selectedBatchMeta.published} đã đăng, ${selectedBatchMeta.dismissed} bỏ qua · ${formatBytesReadable(selectedBatchMeta.uploadedBytes)}).`,
                    count: selectedBatchMeta.total,
                    hasPublished: selectedBatchMeta.published > 0,
                  });
                }}
              >
                <Layers className="mr-1 h-3.5 w-3.5" />
                Xóa trọn đợt ({selectedBatchMeta.total})
              </Button>
            )}
            {selectedIds.size > 0 && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-8 rounded-lg text-xs font-semibold"
                onClick={() => {
                  setBulkDialog({
                    mode: "ids",
                    title: `Xóa ${selectedIds.size} bản nháp đã chọn?`,
                    description:
                      "Xóa khỏi Hộp thư nháp và giải phóng ảnh nháp không còn dùng cho căn live.",
                    count: selectedIds.size,
                    hasPublished: selectedItems.some(
                      (i) => i.reviewStatus === "published",
                    ),
                  });
                }}
              >
                <Trash2 className="mr-1 h-3.5 w-3.5" />
                Xóa đã chọn ({selectedIds.size})
              </Button>
            )}
          </div>
        </div>

        {/* Row 3: Slim Storage & Maintenance Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/80 px-3.5 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
              <HardDrive className="h-3.5 w-3.5 text-[#cda533]" />
              Storage nháp:
            </span>
            {storageStats ? (
              <>
                <span className="rounded-md bg-white px-2 py-0.5 font-mono font-semibold text-slate-800 ring-1 ring-slate-200/80">
                  {formatBytesReadable(storageStats.totalBytes)} ({storageStats.totalFiles} file)
                </span>
                {storageStats.orphanFiles > 0 ? (
                  <span className="rounded-md bg-orange-100/80 px-2 py-0.5 font-medium text-orange-800">
                    {storageStats.orphanFiles} ảnh mồ côi ({formatBytesReadable(storageStats.orphanBytes)})
                  </span>
                ) : (
                  <span className="font-medium text-emerald-700">Sạch ảnh mồ côi</span>
                )}
              </>
            ) : (
              <span>
                Ước tính{" "}
                <strong className="font-mono text-slate-800">
                  {formatBytesReadable(totalUploadedBytes)}
                </strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 rounded-md px-2 text-[11px] font-medium text-slate-600 hover:bg-white hover:text-slate-900"
              disabled={checkingStorage}
              onClick={() => void checkStorageStats()}
            >
              {checkingStorage && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              Quét Storage
            </Button>
            {storageStats && storageStats.orphanFiles > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 rounded-md border-orange-300 bg-orange-50 px-2 text-[11px] text-orange-800 hover:bg-orange-100"
                disabled={cleaningOrphans}
                onClick={() => void handleCleanOrphans()}
              >
                {cleaningOrphans ? (
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="mr-1 h-3 w-3" />
                )}
                Dọn {storageStats.orphanFiles} ảnh mồ côi
              </Button>
            )}
            {counts.withDuplicates > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 rounded-md px-2 text-[11px] font-medium text-orange-700 hover:bg-orange-50"
                onClick={() => {
                  setBulkDialog({
                    mode: "pending_duplicates",
                    title: `Xóa ${counts.withDuplicates} nháp nghi trùng?`,
                    description:
                      "Xóa tất cả bản nháp CHỜ DUYỆT có cảnh báo trùng (giữ nguyên toàn bộ căn đã đăng trên web).",
                    count: counts.withDuplicates,
                  });
                }}
              >
                <Trash2 className="mr-1 h-3 w-3" />
                Xóa nghi trùng ({counts.withDuplicates})
              </Button>
            )}
            {counts.dismissed > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 rounded-md px-2 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                onClick={() => {
                  setBulkDialog({
                    mode: "dismissed",
                    title: `Xóa ${counts.dismissed} nháp đã bỏ qua?`,
                    description:
                      "Xóa vĩnh viễn toàn bộ bản nháp ở mục Đã bỏ qua và giải phóng ảnh nháp không còn dùng.",
                    count: counts.dismissed,
                  });
                }}
              >
                <Trash2 className="mr-1 h-3 w-3" />
                Dọn bỏ qua ({counts.dismissed})
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      {fetching ? (
        <div className="flex items-center justify-center rounded-xl border border-gray-200 bg-white py-16 text-sm text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#cda533]" />
          Đang tải danh sách tin nháp...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="space-y-4 rounded-xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center">
          <Inbox className="mx-auto h-10 w-10 text-gray-300" />
          <div className="space-y-1">
            <p className="text-base font-semibold text-gray-800">
              {counts.total === 0
                ? "Chưa có tin nháp nào từ TPSourceSync"
                : "Không có tin nháp phù hợp bộ lọc"}
            </p>
            <p className="mx-auto max-w-lg text-sm text-muted-foreground">
              Mở app <span className="font-medium">TP Source</span> trên LDPlayer 9 ở màn hình danh sách căn hộ, sau đó mở ứng dụng Windows{" "}
              <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">
                TPSourceSync.exe
              </code>{" "}
              để chọn khoảng ngày, lọc quận và kéo tin kèm ảnh về đây.
            </p>
          </div>
          {counts.total === 0 && (
            <div className="mx-auto inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <Monitor className="h-3.5 w-3.5 text-[#cda533]" />
              <span>
                Thư mục tool độc lập: <code>D:\Workspace\Apartment\TPSourceSync</code>
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {displayedItems.map((item) => {
            const a = item.apartment;
            const dupList = item.duplicateWarnings || [];
            const firstLiveDup = dupList.find(
              (d) => Boolean(d.id && !d.id.startsWith("tp_")),
            );
            const matchedWebPhotos = firstLiveDup
              ? webPreviewImages[firstLiveDup.id] || []
              : [];
            const isUsingWebPreview =
              (a.imageUrls?.length || 0) === 0 && matchedWebPhotos.length > 0;
            const cover = a.imageUrls?.[0] || matchedWebPhotos[0];
            const roomLabel = ROOM_TYPE_LABELS.get(a.roomType) || a.roomType;
            const isBusy = busyId === item.id;
            const checked = selectedIds.has(item.id);

            return (
              <div
                key={item.id}
                className={cn(
                  "flex flex-col gap-4 rounded-2xl border bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all hover:shadow-md md:flex-row",
                  checked
                    ? "border-[#cda533] bg-[#cda533]/[0.02] ring-1 ring-[#cda533]/40"
                    : dupList.length > 0 && item.reviewStatus === "pending"
                      ? "border-orange-200/90"
                      : "border-slate-200/90",
                )}
              >
                {/* Cover image with floating top-left checkbox */}
                <div className="relative shrink-0 md:w-60">
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-2.5 top-2.5 z-10 flex h-7 w-7 items-center justify-center rounded-lg bg-white/90 shadow-sm ring-1 ring-black/10 backdrop-blur-sm"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggleSelectOne(item.id)}
                      aria-label={`Chọn ${a.title}`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => openPreviewModal(item, cover || null)}
                    className="group relative block aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-200/80 bg-slate-100"
                  >
                    {cover ? (
                      <img
                        src={cover}
                        alt={a.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-slate-400">
                        <ImageIcon className="h-6 w-6" />
                        <span>Không có ảnh</span>
                      </div>
                    )}
                    {isUsingWebPreview && (
                      <span className="absolute right-2 top-2 rounded-md bg-indigo-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-xs">
                        Ảnh web
                      </span>
                    )}
                    <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                        <ImageIcon className="h-3 w-3" />
                        {isUsingWebPreview
                          ? matchedWebPhotos.length
                          : (item.totalImageCount ?? a.imageUrls?.length ?? 0)}
                        {!isUsingWebPreview && item.expectedMediaCount > 0
                          ? `/${item.expectedMediaCount}`
                          : ""}
                      </span>
                      {item.skippedVideoCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-600/90 px-1.5 py-0.5 text-[10px] font-medium text-white">
                          <Film className="h-2.5 w-2.5" />+{item.skippedVideoCount} video
                        </span>
                      )}
                    </div>
                    {!isUsingWebPreview &&
                      typeof item.uploadedBytes === "number" &&
                      item.uploadedBytes > 0 && (
                        <span className="absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-white backdrop-blur-xs">
                          {formatBytesReadable(item.uploadedBytes)}
                        </span>
                      )}
                  </button>
                </div>

                {/* Info */}
                <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                  <div className="space-y-2.5">
                    {/* Top row: Title + Address left, Price right */}
                    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <h2 className="truncate text-base font-bold leading-snug text-slate-900">
                          {a.title || "Căn hộ chưa có địa chỉ hiển thị"}
                        </h2>
                        {a.address && (
                          <p className="truncate text-xs text-slate-500">
                            ĐC chính xác: <span className="text-slate-700">{a.address}</span>
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-left sm:text-right">
                        <div className="text-base font-extrabold tabular-nums text-[#b08615] sm:text-lg">
                          {a.price > 0 ? `${a.price} tr` : "Chưa rõ giá"}
                          {a.price > 0 && (
                            <span className="text-xs font-medium text-slate-400">/tháng</span>
                          )}
                        </div>
                        <div className="text-[11px] font-medium text-slate-500">
                          {roomLabel} · {a.area > 0 ? `${a.area} m²` : "— m²"}
                        </div>
                      </div>
                    </div>

                    {/* Harmonized metadata chips */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={item.reviewStatus} />
                      {a.sourceCode && (
                        <span className="inline-flex h-6 items-center rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-[11px] font-semibold text-slate-800">
                          {a.sourceCode}
                        </span>
                      )}
                      {a.roomName && (
                        <span className="inline-flex h-6 items-center rounded-md border border-sky-200 bg-sky-50/80 px-2 text-[11px] font-medium text-sky-800">
                          P. {a.roomName}
                        </span>
                      )}
                      {a.district && (
                        <span className="inline-flex h-6 items-center rounded-md bg-slate-100 px-2 text-[11px] font-medium text-slate-700">
                          {a.district}
                        </span>
                      )}
                      {a.commission && (
                        <span className="inline-flex h-6 items-center rounded-md border border-emerald-200 bg-emerald-50/70 px-2 text-[11px] font-semibold text-emerald-800">
                          HH {a.commission}
                        </span>
                      )}
                      {a.landlordPhoneNumber && (
                        <span className="inline-flex h-6 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] font-medium text-slate-700">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {a.landlordPhoneNumber}
                        </span>
                      )}
                      {(() => {
                        const safeSheetUrl = getSafeInventorySheetUrl(
                          a.inventorySheetUrl,
                        );
                        if (!safeSheetUrl) return null;
                        return (
                          <a
                            href={safeSheetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Mở Bảng hàng (${getInventorySheetDisplayLabel(safeSheetUrl)})`}
                            className="inline-flex h-6 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
                          >
                            <FileSpreadsheet className="h-3 w-3 text-emerald-700" />
                            Bảng hàng
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        );
                      })()}
                      {item.entryType === "push_suggestion" && (
                        <span className="inline-flex h-6 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-semibold text-indigo-800">
                          <BellRing className="h-3 w-3" />
                          Gợi ý Push
                          {item.imageMatchCount ? ` (${item.imageMatchCount} ảnh)` : ""}
                        </span>
                      )}
                      {item.entryType === "push_suggestion" &&
                        item.reviewStatus === "pending" &&
                        item.pushAnalysis?.isCleanForQuickPush && (
                          <span className="inline-flex h-6 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            Khớp sạch
                          </span>
                        )}
                      {item.entryType === "push_suggestion" &&
                        item.reviewStatus === "pending" &&
                        item.pushAnalysis?.hasSubstantiveDiff && (
                          <span className="inline-flex h-6 items-center gap-1 rounded-md border border-violet-300 bg-violet-50 px-2 text-[11px] font-semibold text-violet-900">
                            <Sparkles className="h-3 w-3 text-violet-600" />
                            Đổi {item.pushAnalysis.diffs.length} mục thực chất
                          </span>
                        )}
                      {item.entryType === "push_suggestion" &&
                        item.reviewStatus === "pending" &&
                        item.pushAnalysis?.hasSubstantiveDiff &&
                        item.pushAnalysis.seoEditStatus === "manual_edited" && (
                          <span
                            title="Bài SEO hiện tại có dấu vết chỉnh sửa thủ công — hệ thống sẽ hỏi xác nhận trước khi tạo lại"
                            className="inline-flex h-6 items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 text-[11px] font-semibold text-rose-800"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            SEO đã sửa tay
                          </span>
                        )}
                      {item.entryType === "push_suggestion" &&
                        item.reviewStatus === "pending" &&
                        item.pushAnalysis?.hasSubstantiveDiff &&
                        item.pushAnalysis.seoEditStatus === "legacy_untracked" && (
                          <span
                            title="Căn cũ chưa có dấu vết chỉnh sửa SEO — bạn có thể chọn giữ nguyên hoặc tạo lại SEO VI & EN"
                            className="inline-flex h-6 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 text-[11px] font-medium text-amber-900"
                          >
                            SEO cũ (chưa rõ sửa tay)
                          </span>
                        )}
                      {item.autoPhoneBackfilled?.newPhone && (
                        <span className="inline-flex h-6 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-medium text-emerald-800">
                          <Phone className="h-3 w-3" />
                          Đã điền SĐT cũ
                        </span>
                      )}
                      {dupList.length > 0 && item.reviewStatus === "pending" && (
                        <span className="inline-flex h-6 items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-2 text-[11px] font-semibold text-orange-800">
                          <AlertTriangle className="h-3 w-3" />
                          Nghi trùng{" "}
                          {dupList[0].sourceCode
                            ? dupList[0].sourceCode
                            : dupList[0].publicNumber
                              ? getPublicListingCode(
                                  dupList[0].id,
                                  dupList[0].publicNumber,
                                )
                              : `${dupList.length} căn`}
                          {dupList.length > 1 ? ` (+${dupList.length - 1})` : ""}
                        </span>
                      )}
                      {item.reviewStatus === "published" &&
                        (item.partnerSyncStatus === "sent" ||
                          item.partnerSyncStatus === "queued") && (
                          <span className="inline-flex h-6 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-medium text-emerald-700">
                            <Send className="h-2.5 w-2.5" />
                            {item.partnerSyncStatus === "queued"
                              ? "Đang gửi đối tác"
                              : "Đã bắn đối tác"}
                          </span>
                        )}
                    </div>

                    {item.entryType === "push_suggestion" &&
                      item.imageMatchReasons &&
                      item.imageMatchReasons.length > 0 && (
                        <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs text-indigo-900">
                          <strong>Nhận diện ảnh tự động:</strong>{" "}
                          {item.imageMatchReasons.join(" · ")} — không upload lại ảnh trùng để tiết kiệm Storage.
                        </div>
                      )}

                    {item.entryType === "push_suggestion" &&
                      item.reviewStatus === "pending" &&
                      item.pushAnalysis?.hasSubstantiveDiff &&
                      item.pushAnalysis.targetApartmentId &&
                      !deletedAptIds.has(item.pushAnalysis.targetApartmentId) && (
                        <div className="space-y-2 rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-2.5 text-xs text-violet-950">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 font-semibold text-violet-900">
                              <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                              <span>
                                Phát hiện {item.pushAnalysis.diffs.length} thay đổi thực chất từ tin nguồn mới
                              </span>
                            </div>
                            <span className="text-[11px] text-violet-700/90">
                              Bảo vệ ghim bản đồ tay, SĐT chủ nhà, địa chỉ gốc, mã căn &amp; ảnh web
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {item.pushAnalysis.diffs.map((diff) => (
                              <div
                                key={diff.key}
                                className="flex flex-wrap items-baseline gap-1.5 rounded-lg border border-violet-200/80 bg-white/90 px-2.5 py-1.5 text-[11px]"
                              >
                                <span className="font-semibold text-slate-700">
                                  {diff.label}:
                                </span>
                                <span className="text-slate-500 line-through">
                                  {diff.before}
                                </span>
                                <span className="text-slate-400">→</span>
                                <span className="font-semibold text-violet-900">
                                  {diff.after}
                                </span>
                              </div>
                            ))}
                          </div>

                          {item.pushAnalysis.seoEditStatus === "manual_edited" && (
                            <div className="flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50/90 px-2.5 py-1.5 text-[11px] text-rose-900">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                              <span>
                                <strong>Cảnh báo SEO sửa tay:</strong> Bài SEO của căn này từng được chỉnh sửa thủ công. Hệ thống sẽ yêu cầu xác nhận rõ trước khi tạo lại SEO mới.
                              </span>
                            </div>
                          )}
                          {item.pushAnalysis.seoEditStatus === "legacy_untracked" && (
                            <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1 text-[11px] text-amber-900">
                              <strong>Bài SEO cũ chưa có dấu vết chỉnh sửa tay:</strong> Hãy chọn <em>Tạo lại SEO VI &amp; EN</em> để đồng bộ giá/thông tin mới nhất hoặc <em>Giữ nguyên SEO cũ</em> nếu muốn bảo toàn lời văn hiện tại.
                            </div>
                          )}

                          {!item.pushAnalysis.multipleLiveTargets && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <button
                                type="button"
                                disabled={Boolean(pushUpdateDialog?.running)}
                                onClick={() =>
                                  void openPushUpdateReview(
                                    [
                                      {
                                        draftId: item.id,
                                        apartmentId:
                                          item.pushAnalysis!.targetApartmentId,
                                        publicNumber:
                                          item.pushAnalysis!.targetPublicNumber,
                                      },
                                    ],
                                    "update_seo_push",
                                  )
                                }
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-violet-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-60"
                              >
                                <Sparkles className="h-3 w-3" />
                                Cập nhật + Tạo lại SEO VI &amp; EN + Push
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(pushUpdateDialog?.running)}
                                onClick={() =>
                                  void openPushUpdateReview(
                                    [
                                      {
                                        draftId: item.id,
                                        apartmentId:
                                          item.pushAnalysis!.targetApartmentId,
                                        publicNumber:
                                          item.pushAnalysis!.targetPublicNumber,
                                      },
                                    ],
                                    "update_keep_seo",
                                  )
                                }
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-violet-300 bg-white px-2.5 text-[11px] font-semibold text-violet-900 transition-colors hover:bg-violet-100 disabled:opacity-60"
                              >
                                Chỉ cập nhật giá/nội dung (giữ SEO cũ)
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(pushUpdateDialog?.running)}
                                onClick={() =>
                                  void openPushUpdateReview(
                                    [
                                      {
                                        draftId: item.id,
                                        apartmentId:
                                          item.pushAnalysis!.targetApartmentId,
                                        publicNumber:
                                          item.pushAnalysis!.targetPublicNumber,
                                      },
                                    ],
                                    "push_only",
                                  )
                                }
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60"
                              >
                                <ArrowUpToLine className="h-3 w-3" />
                                Chỉ Push (giữ nội dung &amp; SEO cũ)
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                    {item.entryType === "push_suggestion" &&
                      item.reviewStatus === "pending" &&
                      item.pushAnalysis?.inventorySheetSuggestion &&
                      item.pushAnalysis.targetApartmentId &&
                      !deletedAptIds.has(item.pushAnalysis.targetApartmentId) &&
                      (() => {
                        const sheetSug =
                          item.pushAnalysis!.inventorySheetSuggestion!;
                        const isChecked = applySheetDraftIds.has(item.id);
                        const isApplyingThis =
                          applyingSheetDraftId === item.id;
                        return (
                          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs text-emerald-950">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                                <span>
                                  Gợi ý cập nhật Bảng hàng (tùy chọn ·{" "}
                                  {sheetSug.mode === "fill_empty"
                                    ? "bổ sung cho căn đang trống"
                                    : "khác link hiện tại"}
                                  )
                                </span>
                              </div>
                              <span className="text-[11px] text-emerald-800/80">
                                Không tự ghi đè nếu bỏ chọn
                              </span>
                            </div>

                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-white/90 px-2.5 py-1.5 text-[11px]">
                                <span className="font-semibold text-slate-600">
                                  Hiện tại trên web:
                                </span>
                                {sheetSug.currentUrl ? (
                                  <a
                                    href={sheetSug.currentUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 font-semibold text-slate-700 underline-offset-2 hover:underline"
                                  >
                                    {getInventorySheetDisplayLabel(
                                      sheetSug.currentUrl,
                                    )}
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <span className="italic text-slate-400">
                                    Chưa có link
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px]">
                                <span className="font-semibold text-emerald-900">
                                  Đề xuất mới:
                                </span>
                                <a
                                  href={sheetSug.suggestedUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline-offset-2 hover:underline"
                                >
                                  Mở{" "}
                                  {getInventorySheetDisplayLabel(
                                    sheetSug.suggestedUrl,
                                  )}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              <label className="flex cursor-pointer items-center gap-2 text-[11px] font-medium text-emerald-950">
                                <Checkbox
                                  checked={isChecked}
                                  onCheckedChange={(v) =>
                                    toggleApplySheetDraft(item.id, Boolean(v))
                                  }
                                />
                                <span>
                                  Áp dụng cập nhật link Bảng hàng mới khi duyệt Push
                                </span>
                              </label>
                              {!item.pushAnalysis!.hasSubstantiveDiff &&
                                !item.pushAnalysis!.multipleLiveTargets && (
                                  <button
                                    type="button"
                                    disabled={
                                      !isChecked ||
                                      isApplyingThis ||
                                      Boolean(pushUpdateDialog?.running)
                                    }
                                    onClick={() =>
                                      void handlePushWithOptionalSheet({
                                        draftId: item.id,
                                        apartmentId:
                                          item.pushAnalysis!.targetApartmentId,
                                        publicNumber:
                                          item.pushAnalysis!.targetPublicNumber,
                                        applySheet: true,
                                        suggestedUrl: sheetSug.suggestedUrl,
                                      })
                                    }
                                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    {isApplyingThis ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <ArrowUpToLine className="h-3 w-3" />
                                    )}
                                    Push + Áp dụng Bảng hàng
                                  </button>
                                )}
                            </div>
                          </div>
                        );
                      })()}

                    {dupList.length > 0 && item.reviewStatus === "pending" && (
                      <div className="space-y-2 rounded-lg border border-orange-200 bg-orange-50/70 px-3 py-2 text-xs text-orange-900">
                        {dupList.slice(0, 3).map((d) => {
                          const hrCode = d.publicNumber
                            ? getPublicListingCode(d.id, d.publicNumber)
                            : "";
                          const codeLabel = d.sourceCode
                            ? hrCode
                              ? `Mã ${d.sourceCode} (${hrCode})`
                              : `Mã ${d.sourceCode}`
                            : hrCode || d.id;
                          const isLiveTarget = Boolean(d.id && !d.id.startsWith("tp_"));
                          const isDeletedApt = deletedAptIds.has(d.id);
                          const isPushed = pushedAptIds.has(d.id);
                          const isPhoneSynced = syncedPhoneAptIds.has(d.id);
                          const isPriceSynced = syncedPriceAptIds.has(d.id);
                          const isBusyAny = Boolean(
                            pushingAptId && pushingAptId.startsWith(`${d.id}:`),
                          );

                          const oldPhone = (d.landlordPhoneNumber || "").trim();
                          const newPhone = (a.landlordPhoneNumber || "").trim();
                          const wasAutoFilled =
                            item.autoPhoneBackfilled?.apartmentId === d.id;
                          const hasPhoneDiff =
                            isLiveTarget &&
                            Boolean(newPhone) &&
                            !wasAutoFilled &&
                            normalizePhoneDigitsSet(oldPhone) !==
                              normalizePhoneDigitsSet(newPhone);

                          const oldPrice = Number(d.price) || 0;
                          const newPrice = Number(a.price) || 0;
                          const hasPriceDiff =
                            isLiveTarget &&
                            oldPrice > 0 &&
                            newPrice > 0 &&
                            Math.abs(oldPrice - newPrice) > 0.05;

                          return (
                            <div
                              key={d.id}
                              className="flex flex-col gap-2 border-b border-orange-200/70 pb-2 last:border-b-0 last:pb-0"
                            >
                              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between">
                                <div className="min-w-0 space-y-0.5 leading-snug">
                                  <div>
                                    <span
                                      className={cn(
                                        "mr-1.5 inline-block rounded px-1 py-0.5 text-[10px] font-bold uppercase text-white",
                                        d.source === "tool_image"
                                          ? "bg-indigo-600"
                                          : d.confidence === "high"
                                            ? "bg-rose-600"
                                            : "bg-amber-500",
                                      )}
                                    >
                                      {d.imageMatchCount && d.imageMatchCount >= 3
                                        ? `Trùng ${d.imageMatchCount} ảnh`
                                        : d.confidence === "high"
                                          ? "Trùng cao"
                                          : "Nghi trùng"}
                                    </span>
                                    <span className="font-mono font-semibold text-gray-900">
                                      {d.sourceCode || hrCode || d.id}
                                    </span>
                                    {d.sourceCode && hrCode && (
                                      <span className="ml-1 text-[11px] text-orange-800/80">
                                        ({hrCode})
                                      </span>
                                    )}
                                    {" — "}
                                    <span className="font-medium">{d.title}</span>{" "}
                                    <span className="text-orange-800/90">
                                      ({oldPrice}tr · {d.area}m²)
                                    </span>
                                    {d.webFreshnessStr && (
                                      <span className="ml-1 text-[11px] text-gray-600">
                                        · Web: {d.webFreshnessStr}
                                      </span>
                                    )}
                                    {d.reason ? ` · ${d.reason}` : ""}
                                  </div>

                                  {wasAutoFilled && (
                                    <div className="text-[11px] font-medium text-emerald-700">
                                      ✓ Tool đã tự điền SĐT hiển thị cho căn cũ bị trống:{" "}
                                      <span className="font-mono">
                                        {item.autoPhoneBackfilled?.newPhone}
                                      </span>
                                    </div>
                                  )}

                                  {hasPhoneDiff && (
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                      <span className="font-semibold text-rose-800">
                                        Lệch SĐT:
                                      </span>
                                      <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-gray-600 line-through">
                                        {oldPhone || "(Trống)"}
                                      </span>
                                      <span>→</span>
                                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono font-semibold text-emerald-800">
                                        {newPhone}
                                      </span>
                                    </div>
                                  )}

                                  {hasPriceDiff && (
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                      <span className="font-semibold text-amber-900">
                                        Đổi giá:
                                      </span>
                                      <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-gray-600 line-through">
                                        {oldPrice} tr
                                      </span>
                                      <span>→</span>
                                      <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono font-semibold text-amber-950">
                                        {newPrice} tr
                                      </span>
                                    </div>
                                  )}

                                  {isLiveTarget &&
                                    item.entryType === "push_suggestion" &&
                                    (webPreviewImages[d.id]?.length || 0) > 0 && (
                                      <div className="flex items-center gap-1.5 pt-1">
                                        {(webPreviewImages[d.id] || [])
                                          .slice(0, 5)
                                          .map((thumbUrl, tIdx) => (
                                            <button
                                              key={`${d.id}-thumb-${tIdx}`}
                                              type="button"
                                              onClick={() =>
                                                openPreviewModal(item, thumbUrl)
                                              }
                                              title="Bấm xem ảnh lớn của căn hộ trên web"
                                              className="h-11 w-14 shrink-0 overflow-hidden rounded border border-orange-300/80 bg-white hover:ring-2 hover:ring-indigo-400"
                                            >
                                              <img
                                                src={thumbUrl}
                                                alt={`Ảnh web ${tIdx + 1}`}
                                                className="h-full w-full object-cover"
                                              />
                                            </button>
                                          ))}
                                        {(webPreviewImages[d.id]?.length || 0) >
                                          5 && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              openPreviewModal(
                                                item,
                                                webPreviewImages[d.id]?.[5] ||
                                                  null,
                                              )
                                            }
                                            className="inline-flex h-11 items-center rounded border border-orange-300/80 bg-white/90 px-2 text-[11px] font-bold text-indigo-800 hover:bg-indigo-50"
                                          >
                                            +
                                            {(webPreviewImages[d.id]?.length ||
                                              0) - 5}{" "}
                                            ảnh
                                          </button>
                                        )}
                                      </div>
                                    )}
                                </div>

                                {isLiveTarget ? (
                                  isDeletedApt ? (
                                    <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700">
                                      <CheckCircle2 className="h-3 w-3" />
                                      Đã xóa căn cũ
                                    </span>
                                  ) : (
                                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openCompareModal(item, d.id)
                                      }
                                      title="So sánh nhanh toàn bộ ảnh nháp và căn cũ cạnh nhau"
                                      className="inline-flex h-6 items-center gap-1 rounded border border-indigo-300 bg-indigo-50 px-2 text-[11px] font-semibold text-indigo-800 transition-colors hover:bg-indigo-600 hover:text-white"
                                    >
                                      <Columns2 className="h-2.5 w-2.5" />
                                      So sánh ảnh
                                    </button>
                                    <Link
                                      href={`/apartments/${d.id}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex h-6 items-center gap-1 rounded border border-orange-300 bg-white px-2 text-[11px] font-semibold text-gray-700 hover:bg-gray-50"
                                    >
                                      Xem web
                                      <ExternalLink className="h-2.5 w-2.5" />
                                    </Link>
                                    <Link
                                      href={`/${ADMIN_PATH}/apartments/${d.id}/edit`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex h-6 items-center gap-1 rounded bg-gray-900 px-2 text-[11px] font-semibold text-white hover:bg-[#cda533] hover:text-gray-950"
                                    >
                                      <Pencil className="h-2.5 w-2.5" />
                                      Sửa
                                    </Link>
                                    {hasPhoneDiff && (
                                      <button
                                        type="button"
                                        disabled={isBusyAny || isPhoneSynced}
                                        onClick={() =>
                                          void handleQuickSyncDuplicate({
                                            draftItem: item,
                                            aptId: d.id,
                                            publicNumber: d.publicNumber,
                                            label: codeLabel,
                                            newPhone,
                                          })
                                        }
                                        className={cn(
                                          "inline-flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-semibold transition-colors",
                                          isPhoneSynced
                                            ? "cursor-default border-emerald-300 bg-emerald-50 text-emerald-700"
                                            : "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-600 hover:text-white disabled:opacity-60",
                                        )}
                                      >
                                        <Phone className="h-2.5 w-2.5" />
                                        {isPhoneSynced ? "Đã sửa SĐT" : "Cập nhật SĐT"}
                                      </button>
                                    )}
                                    {hasPriceDiff && (
                                      <button
                                        type="button"
                                        disabled={isBusyAny || isPriceSynced}
                                        onClick={() =>
                                          void handleQuickSyncDuplicate({
                                            draftItem: item,
                                            aptId: d.id,
                                            publicNumber: d.publicNumber,
                                            label: codeLabel,
                                            newPrice,
                                          })
                                        }
                                        className={cn(
                                          "inline-flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-semibold transition-colors",
                                          isPriceSynced
                                            ? "cursor-default border-emerald-300 bg-emerald-50 text-emerald-700"
                                            : "border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-500 hover:text-white disabled:opacity-60",
                                        )}
                                      >
                                        {isPriceSynced
                                          ? "Đã sửa giá"
                                          : `Sửa giá ${newPrice}tr`}
                                      </button>
                                    )}
                                    {hasPhoneDiff && !isPushed && !isPhoneSynced && (
                                      <button
                                        type="button"
                                        disabled={isBusyAny}
                                        onClick={() =>
                                          void handleQuickSyncDuplicate({
                                            draftItem: item,
                                            aptId: d.id,
                                            publicNumber: d.publicNumber,
                                            label: codeLabel,
                                            pushToTop: true,
                                            newPhone,
                                          })
                                        }
                                        className="inline-flex h-6 items-center gap-1 rounded bg-emerald-600 px-2 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                      >
                                        <ArrowUpToLine className="h-2.5 w-2.5" />
                                        Push + Sửa SĐT
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={isBusyAny || isPushed}
                                      onClick={() =>
                                        void handleQuickSyncDuplicate({
                                          draftItem: item,
                                          aptId: d.id,
                                          publicNumber: d.publicNumber,
                                          label: codeLabel,
                                          pushToTop: true,
                                        })
                                      }
                                      className={cn(
                                        "inline-flex h-6 items-center gap-1 rounded border px-2 text-[11px] font-semibold transition-colors",
                                        isPushed
                                          ? "cursor-default border-emerald-300 bg-emerald-50 text-emerald-700"
                                          : "border-[#cda533] bg-[#fdf8e8] text-[#8a6a12] hover:bg-[#cda533] hover:text-white disabled:opacity-60",
                                      )}
                                    >
                                      {isBusyAny ? (
                                        <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                      ) : isPushed ? (
                                        <CheckCircle2 className="h-2.5 w-2.5" />
                                      ) : (
                                        <ArrowUpToLine className="h-2.5 w-2.5" />
                                      )}
                                      {isBusyAny
                                        ? "Đang xử lý..."
                                        : isPushed
                                          ? "Đã push"
                                          : "Push lên đầu"}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusyAny || deletingDupApt}
                                      onClick={() =>
                                        setDeleteDupTarget({
                                          aptId: d.id,
                                          codeLabel,
                                          title: d.title || "Căn hộ cũ",
                                          price: oldPrice,
                                          area: Number(d.area) || 0,
                                        })
                                      }
                                      title="Xóa vĩnh viễn căn hộ cũ này (kèm ảnh Storage & landlordContacts)"
                                      className="inline-flex h-6 items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2 text-[11px] font-semibold text-rose-700 transition-colors hover:border-rose-600 hover:bg-rose-600 hover:text-white disabled:opacity-60"
                                    >
                                      <Trash2 className="h-2.5 w-2.5" />
                                      Xóa
                                    </button>
                                  </div>
                                  )
                                ) : (
                                  <span className="rounded bg-indigo-100 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                                    Trùng bản nháp {d.id.slice(0, 12)}…
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                        {dupList.length > 3 && (
                          <p className="text-[11px] text-orange-800/80">
                            +{dupList.length - 3} căn nghi trùng khác — bấm{" "}
                            <button
                              type="button"
                              className="font-semibold underline hover:text-orange-950"
                              onClick={() =>
                                openPreviewModal(item, cover || null)
                              }
                            >
                              Xem nhanh
                            </button>{" "}
                            để đối chiếu đầy đủ.
                          </p>
                        )}
                      </div>
                    )}

                    {(a.deposit || a.minimumLease || a.notes) && (
                      <p className="line-clamp-2 text-xs text-gray-600">
                        {[
                          a.deposit ? `Cọc: ${a.deposit}` : "",
                          a.minimumLease ? `HĐ: ${a.minimumLease}` : "",
                          a.notes ? `Lưu ý: ${a.notes}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}

                    {((item.uploadedImageCount === 0 &&
                      item.entryType !== "push_suggestion") ||
                      item.truncatedImageCount > 0) && (
                      <div className="flex flex-wrap gap-3 text-xs">
                        {item.uploadedImageCount === 0 &&
                          item.entryType !== "push_suggestion" && (
                            <span className="inline-flex items-center gap-1 text-red-600">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Chưa tải được ảnh
                            </span>
                          )}
                        {item.truncatedImageCount > 0 && (
                          <span className="text-amber-700">
                            Lược {item.truncatedImageCount} ảnh vượt giới hạn 20 ảnh
                          </span>
                        )}
                      </div>
                    )}

                    {item.reviewStatus === "pending" &&
                      quickApproveSkippedMap[item.id] && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
                          <span className="flex items-center gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                            <span>
                              <strong>Tạm bỏ qua duyệt nhanh:</strong>{" "}
                              {quickApproveSkippedMap[item.id].reason}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setQuickApproveSkippedMap((prev) => {
                                const next = { ...prev };
                                delete next[item.id];
                                return next;
                              })
                            }
                            className="shrink-0 rounded bg-amber-200/80 px-2 py-0.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-300"
                          >
                            Thử lại sau (bỏ đánh dấu)
                          </button>
                        </div>
                      )}
                  </div>

                  {/* Footer meta & actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-2.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-500">
                      {item.sourcePostedAt && (
                        <span>App đăng: {item.sourcePostedAt}</span>
                      )}
                      <span>Kéo về: {formatDateTimeVi(item.createdAt)}</span>
                      {item.syncBatchId && (
                        <span className="font-mono text-gray-400">
                          {item.syncBatchId}
                        </span>
                      )}
                      {item.reviewStatus === "published" &&
                        item.publishedPublicNumber && (
                          <span className="font-mono font-semibold text-emerald-700">
                            {getPublicListingCode(
                              item.publishedApartmentId || "",
                              item.publishedPublicNumber,
                            )}
                          </span>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => openPreviewModal(item, cover || null)}
                      >
                        <Eye className="mr-1 h-3.5 w-3.5" />
                        Xem nhanh
                      </Button>

                      {item.reviewStatus === "pending" && (
                        <>
                          {isQuickApprovable(item) && (
                            <Button
                              type="button"
                              size="sm"
                              className="h-8 bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
                              disabled={
                                isBusy ||
                                Boolean(quickApprovingId) ||
                                Boolean(batchQuickApproveState?.running)
                              }
                              onClick={() => void handleSingleQuickApprove(item)}
                            >
                              {quickApprovingId === item.id ? (
                                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Zap className="mr-1 h-3.5 w-3.5" />
                              )}
                              Duyệt nhanh
                            </Button>
                          )}
                          <Button
                            size="sm"
                            className="h-8 bg-[#cda533] text-xs font-semibold text-white hover:bg-[#b89228]"
                            asChild
                          >
                            <Link
                              href={`/${ADMIN_PATH}/apartments/new?draftId=${encodeURIComponent(item.id)}`}
                            >
                              <FileEdit className="mr-1 h-3.5 w-3.5" />
                              Mở form duyệt đăng
                            </Link>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs text-gray-600"
                            disabled={isBusy}
                            onClick={() => void handlePatchStatus(item, "dismiss")}
                          >
                            Bỏ qua
                          </Button>
                        </>
                      )}

                      {item.reviewStatus === "dismissed" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs"
                          disabled={isBusy}
                          onClick={() => void handlePatchStatus(item, "restore")}
                        >
                          <RotateCcw className="mr-1 h-3.5 w-3.5" />
                          Khôi phục
                        </Button>
                      )}

                      {item.reviewStatus === "published" &&
                        item.publishedApartmentId && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs text-emerald-700"
                            asChild
                          >
                            <Link
                              href={`/${ADMIN_PATH}/apartments/${item.publishedApartmentId}/edit`}
                            >
                              Xem căn đã đăng
                              <ExternalLink className="ml-1 h-3 w-3" />
                            </Link>
                          </Button>
                        )}

                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-gray-400 hover:bg-red-50 hover:text-red-600"
                        disabled={isBusy}
                        onClick={() => {
                          setAlsoDeleteApartment(false);
                          setDeleteConfirmText("");
                          setDeleteTarget(item);
                        }}
                        title="Xóa bản nháp"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {(totalFiltered > DRAFT_PAGE_SIZE || hasMore) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-xs text-gray-600">
              <span>
                Đang hiển thị{" "}
                <strong className="text-gray-900">{displayedItems.length}</strong> /{" "}
                <strong className="text-gray-900">{totalFiltered}</strong> bản nháp
                (tải gọn 50 căn/lượt theo tab).
              </span>
              {(hasMore || remainingCount > 0) && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={loadingMore}
                    onClick={() =>
                      void loadDrafts({
                        appendOffset: displayedItems.length,
                        appendLimit: DRAFT_PAGE_SIZE,
                      })
                    }
                  >
                    {loadingMore && (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    )}
                    Xem thêm {Math.min(DRAFT_PAGE_SIZE, Math.max(1, remainingCount))} căn
                  </Button>
                  {remainingCount > DRAFT_PAGE_SIZE && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 text-xs text-gray-600"
                      disabled={loadingMore}
                      onClick={() =>
                        void loadDrafts({
                          appendOffset: displayedItems.length,
                          appendLimit: remainingCount,
                        })
                      }
                    >
                      Hiện tất cả ({totalFiltered})
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Preview Dialog */}
      <Dialog
        open={Boolean(previewItem)}
        onOpenChange={(open) => {
          if (!open) {
            setPreviewItem(null);
            setActivePhoto(null);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          {previewItem && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={previewItem.reviewStatus} />
                  {previewItem.apartment.sourceCode && (
                    <Badge variant="outline" className="font-mono text-xs">
                      {previewItem.apartment.sourceCode}
                    </Badge>
                  )}
                  {previewItem.apartment.roomName && (
                    <Badge variant="outline" className="text-xs">
                      P. {previewItem.apartment.roomName}
                    </Badge>
                  )}
                </div>
                <DialogTitle className="pt-1 text-lg">
                  {previewItem.apartment.title}
                </DialogTitle>
                <DialogDescription>
                  Địa chỉ chính xác: {previewItem.apartment.address} ·{" "}
                  {previewItem.apartment.district} ·{" "}
                  {ROOM_TYPE_LABELS.get(previewItem.apartment.roomType) ||
                    previewItem.apartment.roomType}{" "}
                  · {previewItem.apartment.area} m² ·{" "}
                  {previewItem.apartment.price} tr/tháng
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <DuplicateWarningPanel
                  title={previewItem.apartment.title}
                  address={previewItem.apartment.address}
                  district={previewItem.apartment.district}
                  sourceCode={previewItem.apartment.sourceCode}
                  roomType={previewItem.apartment.roomType}
                  category={previewItem.apartment.category}
                  price={previewItem.apartment.price}
                  area={previewItem.apartment.area}
                  landlordPhoneNumber={previewItem.apartment.landlordPhoneNumber}
                  candidateImages={previewItem.apartment.imageUrls}
                  candidateDetails={
                    previewItem.apartment.details || previewItem.rawText
                  }
                  candidateRoomName={previewItem.apartment.roomName}
                  candidatePostedAt={previewItem.sourcePostedAt}
                  candidateLabel="Tin nháp TP Source"
                  candidateMeta={{
                    commission: previewItem.apartment.commission,
                    electricityFee: previewItem.apartment.electricityFee,
                    waterFee: previewItem.apartment.waterFee,
                    internetFee: previewItem.apartment.internetFee,
                    serviceFees: previewItem.apartment.serviceFees,
                    deposit: previewItem.apartment.deposit,
                    minimumLease: previewItem.apartment.minimumLease,
                  }}
                />

                {(() => {
                  const matchedLiveDup = (previewItem.duplicateWarnings || []).find(
                    (d) => Boolean(d.id && !d.id.startsWith("tp_") && (webPreviewImages[d.id]?.length || 0) > 0),
                  );
                  const fallbackWebPhotos = matchedLiveDup
                    ? webPreviewImages[matchedLiveDup.id] || []
                    : [];
                  const showingWebPhotos =
                    previewItem.apartment.imageUrls.length === 0 &&
                    fallbackWebPhotos.length > 0;
                  const galleryPhotos = showingWebPhotos
                    ? fallbackWebPhotos
                    : previewItem.apartment.imageUrls;
                  if (galleryPhotos.length === 0) return null;
                  const currentPhoto =
                    activePhoto && galleryPhotos.includes(activePhoto)
                      ? activePhoto
                      : galleryPhotos[0];
                  return (
                    <div className="space-y-2">
                      {showingWebPhotos && (
                        <div className="flex items-center justify-between text-xs font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-3 py-1.5">
                          <span>
                            Ảnh căn hộ hiện có trên website ({galleryPhotos.length} ảnh)
                          </span>
                          {matchedLiveDup?.sourceCode && (
                            <span className="font-mono">
                              Mã: {matchedLiveDup.sourceCode}
                            </span>
                          )}
                        </div>
                      )}
                      <div className="aspect-video w-full overflow-hidden rounded-lg border border-gray-200 bg-black/90">
                        <img
                          src={currentPhoto}
                          alt={previewItem.apartment.title}
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {galleryPhotos.map((url, idx) => (
                          <button
                            key={url}
                            type="button"
                            onClick={() => setActivePhoto(url)}
                            className={cn(
                              "h-16 w-20 shrink-0 overflow-hidden rounded-md border-2 transition-all",
                              currentPhoto === url
                                ? "border-[#cda533]"
                                : "border-transparent opacity-70 hover:opacity-100",
                            )}
                          >
                            <img
                              src={url}
                              alt={`Ảnh ${idx + 1}`}
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {(() => {
                  const previewSheetUrl = getSafeInventorySheetUrl(
                    previewItem.apartment?.inventorySheetUrl,
                  );
                  if (!previewSheetUrl) return null;
                  return (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                        Bảng hàng nguồn (
                        {getInventorySheetDisplayLabel(previewSheetUrl)})
                      </span>
                      <a
                        href={previewSheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                      >
                        Mở Bảng hàng
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Mô tả thô sẽ điền vào form (đã ẩn địa chỉ &amp; SĐT)
                    </span>
                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-amber-200 bg-amber-50/40 p-3 font-sans text-xs leading-relaxed text-gray-800">
                      {hydratingDetailId === previewItem.id &&
                      !isFullDraftInboxItem(previewItem)
                        ? "Đang tải nội dung đầy đủ..."
                        : previewItem.apartment.details || "(Trống)"}
                    </pre>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Tin gốc copy từ TP Source
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 text-[11px]"
                        disabled={
                          hydratingDetailId === previewItem.id &&
                          !isFullDraftInboxItem(previewItem)
                        }
                        onClick={() => void handleCopyRaw(previewItem.rawText)}
                      >
                        <Copy className="mr-1 h-3 w-3" />
                        Copy
                      </Button>
                    </div>
                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-gray-200 bg-gray-50 p-3 font-sans text-xs leading-relaxed text-gray-700">
                      {hydratingDetailId === previewItem.id &&
                      !isFullDraftInboxItem(previewItem)
                        ? "Đang tải tin gốc..."
                        : previewItem.rawText || "(Trống)"}
                    </pre>
                  </div>
                </div>
              </div>

              <DialogFooter className="flex-wrap gap-2 pt-2">
                {previewItem.reviewStatus === "pending" && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busyId === previewItem.id}
                      onClick={() =>
                        void handlePatchStatus(previewItem, "dismiss")
                      }
                    >
                      Bỏ qua
                    </Button>
                    <Button
                      className="bg-[#cda533] text-white hover:bg-[#b89228]"
                      asChild
                    >
                      <Link
                        href={`/${ADMIN_PATH}/apartments/new?draftId=${encodeURIComponent(previewItem.id)}`}
                      >
                        <FileEdit className="mr-1.5 h-4 w-4" />
                        Mở form duyệt đăng
                      </Link>
                    </Button>
                  </>
                )}
                {previewItem.reviewStatus === "dismissed" && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busyId === previewItem.id}
                    onClick={() =>
                      void handlePatchStatus(previewItem, "restore")
                    }
                  >
                    <RotateCcw className="mr-1.5 h-4 w-4" />
                    Khôi phục chờ duyệt
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Single Delete Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setAlsoDeleteApartment(false);
            setDeleteConfirmText("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Xóa bản nháp?</DialogTitle>
            <DialogDescription>
              {deleteTarget?.reviewStatus === "published"
                ? "Mặc định chỉ xóa bản ghi trong Hộp thư nháp và giữ nguyên căn hộ đã đăng live."
                : `Xóa vĩnh viễn "${deleteTarget?.apartment.title || ""}" và dọn sạch ${deleteTarget?.storagePaths?.length || deleteTarget?.uploadedImageCount || deleteTarget?.totalImageCount || 0} ảnh trên Firebase Storage.`}
            </DialogDescription>
          </DialogHeader>

          {deleteTarget?.reviewStatus === "published" &&
            deleteTarget.publishedApartmentId && (
              <div className="space-y-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                <label className="flex cursor-pointer items-start gap-2 font-medium">
                  <Checkbox
                    checked={alsoDeleteApartment}
                    onCheckedChange={(v) => setAlsoDeleteApartment(Boolean(v))}
                    className="mt-0.5"
                  />
                  <span>
                    Xóa hoàn toàn CẢ căn hộ đã đăng nhầm (
                    {deleteTarget.publishedPublicNumber
                      ? getPublicListingCode(
                          deleteTarget.publishedApartmentId,
                          deleteTarget.publishedPublicNumber,
                        )
                      : deleteTarget.publishedApartmentId}
                    ) và toàn bộ ảnh khỏi Database &amp; Storage
                  </span>
                </label>
                {alsoDeleteApartment && (
                  <Input
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="Nhập XOA để xác nhận xóa căn live"
                    className="h-8 bg-white text-xs"
                  />
                )}
              </div>
            )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={Boolean(busyId)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
              disabled={
                Boolean(busyId) ||
                (deleteTarget?.reviewStatus === "published" &&
                  alsoDeleteApartment &&
                  deleteConfirmText.trim().toUpperCase() !== "XOA")
              }
            >
              {busyId && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {alsoDeleteApartment ? "Xóa sạch cả căn live" : "Xóa"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Delete Dialog */}
      <Dialog
        open={Boolean(bulkDialog)}
        onOpenChange={(open) => {
          if (!open && !bulkBusy) {
            setBulkDialog(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{bulkDialog?.title}</DialogTitle>
            <DialogDescription>{bulkDialog?.description}</DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            An toàn tuyệt đối: Xóa hàng loạt chỉ dọn bản ghi nháp và ảnh không còn dùng. Toàn bộ căn hộ đã đăng trên web cùng ảnh của chúng được giữ nguyên 100%.
          </div>

          {bulkProgress && (
            <div className="text-xs font-medium text-gray-700">
              Đang xóa {bulkProgress.done}/{bulkProgress.total} bản nháp...
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkDialog(null)}
              disabled={bulkBusy}
            >
              Hủy
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmBulkDelete()}
              disabled={bulkBusy}
            >
              {bulkBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {bulkProgress
                ? `Đang xóa (${bulkProgress.done}/${bulkProgress.total})`
                : "Xác nhận xóa"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Xác nhận 1 bước xóa vĩnh viễn căn hộ cũ nghi trùng */}
      <AlertDialog
        open={Boolean(deleteDupTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingDupApt) setDeleteDupTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa vĩnh viễn căn hộ cũ trên web?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-gray-600">
                <p>
                  Xóa sạch <code className="rounded bg-gray-100 px-1 py-0.5 text-xs">apartments/{deleteDupTarget?.aptId}</code>,{" "}
                  <strong className="text-gray-900">toàn bộ ảnh trên Firebase Storage</strong>{" "}
                  và <code className="rounded bg-gray-100 px-1 py-0.5 text-xs">landlordContacts</code>. Bản nháp mới vẫn giữ nguyên để bạn sửa &amp; đăng lại.
                </p>
                {deleteDupTarget && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-950">
                    <div className="font-mono font-bold">
                      {deleteDupTarget.codeLabel}
                    </div>
                    <div className="mt-0.5 font-semibold">
                      {deleteDupTarget.title}
                    </div>
                    <div className="mt-0.5 text-rose-800">
                      {deleteDupTarget.price} tr · {deleteDupTarget.area}m²
                    </div>
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingDupApt}>Hủy</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletingDupApt}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDeleteDuplicate();
              }}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {deletingDupApt && (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              )}
              Xác nhận xóa vĩnh viễn
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {compareTarget && (
        <DuplicateQuickCompareModal
          open={Boolean(compareTarget)}
          onOpenChange={(next) => {
            if (!next) setCompareTarget(null);
          }}
          candidate={{
            label: "Tin nháp TP Source",
            title: compareTarget.draftItem.apartment.title,
            address: compareTarget.draftItem.apartment.address,
            district: compareTarget.draftItem.apartment.district,
            sourceCode: compareTarget.draftItem.apartment.sourceCode,
            roomType: compareTarget.draftItem.apartment.roomType,
            roomName: compareTarget.draftItem.apartment.roomName,
            price: compareTarget.draftItem.apartment.price,
            area: compareTarget.draftItem.apartment.area,
            landlordPhoneNumber:
              compareTarget.draftItem.apartment.landlordPhoneNumber,
            imageUrls: compareTarget.draftItem.apartment.imageUrls,
            details:
              compareTarget.draftItem.apartment.details ||
              compareTarget.draftItem.rawText,
            postedAt: compareTarget.draftItem.sourcePostedAt,
            commission: compareTarget.draftItem.apartment.commission,
            electricityFee: compareTarget.draftItem.apartment.electricityFee,
            waterFee: compareTarget.draftItem.apartment.waterFee,
            internetFee: compareTarget.draftItem.apartment.internetFee,
            serviceFees: compareTarget.draftItem.apartment.serviceFees,
            deposit: compareTarget.draftItem.apartment.deposit,
            minimumLease: compareTarget.draftItem.apartment.minimumLease,
          }}
          matches={(compareTarget.draftItem.duplicateWarnings || [])
            .filter((w) => w.id && !w.id.startsWith("tp_"))
            .map<DuplicateMatchItem>((w) => ({
              id: w.id,
              title: w.title || "Căn hộ đã đăng",
              district: compareTarget.draftItem.apartment.district || "",
              sourceCode: w.sourceCode || undefined,
              publicNumber:
                typeof w.publicNumber === "number" ? w.publicNumber : undefined,
              price: Number(w.price) || 0,
              area: Number(w.area) || 0,
              roomType: w.roomType || undefined,
              landlordPhoneNumber: w.landlordPhoneNumber || undefined,
              confidence: w.confidence === "high" ? "high" : "medium",
              score: w.confidence === "high" ? 95 : 70,
              reasons: w.reason
                ? [w.reason]
                : ["Phát hiện nghi trùng khi đồng bộ"],
            }))}
          initialMatchId={compareTarget.initialMatchId}
          isAdmin={isAdmin}
          deletedIds={deletedAptIds}
          pushedIds={pushedAptIds}
          onApartmentDeleted={(aptId) =>
            setDeletedAptIds((prev) => new Set(prev).add(aptId))
          }
          onApartmentPushed={(aptId) => {
            setPushedAptIds((prev) => new Set(prev).add(aptId));
            const currentDraft = compareTarget.draftItem;
            if (
              currentDraft.entryType === "push_suggestion" &&
              currentDraft.reviewStatus === "pending"
            ) {
              const matched = (currentDraft.duplicateWarnings || []).find(
                (w) => w.id === aptId,
              );
              void recordDraftFeedback(currentDraft, "confirmed_dup_push", {
                targetApartmentId: aptId,
                targetPublicNumber: matched?.publicNumber ?? null,
                resolveAs: "published",
                reviewNotes: "Push lên đầu từ So sánh ảnh (làm mới 20 ngày)",
              }).then((ok) => {
                if (!ok) return;
                applyLocalDraftPatches(
                  new Map([
                    [
                      currentDraft.id,
                      {
                        reviewStatus: "published" as const,
                        publishedApartmentId: aptId,
                        publishedPublicNumber: matched?.publicNumber ?? null,
                        feedbackDecision: "confirmed_dup_push" as DraftFeedbackDecision,
                      },
                    ],
                  ]),
                );
              });
            }
          }}
          onApartmentPhoneUpdated={(aptId) =>
            setSyncedPhoneAptIds((prev) => new Set(prev).add(aptId))
          }
        />
      )}

      {/* Dialog Duyệt nhanh hàng loạt */}
      {batchQuickApproveState && (
        <Dialog
          open={batchQuickApproveState.open}
          onOpenChange={(next) => {
            if (!next && !batchQuickApproveState.running) {
              setBatchQuickApproveState(null);
            }
          }}
        >
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5 text-emerald-600" />
                {batchQuickApproveState.running
                  ? "Đang duyệt nhanh căn hộ..."
                  : batchQuickApproveState.finished
                    ? "Kết quả duyệt nhanh hàng loạt"
                    : `Duyệt nhanh ${batchQuickApproveState.targets.length} căn không nghi trùng`}
              </DialogTitle>
              <DialogDescription>
                Các căn khác phòng/giá/diện tích trong cùng 1 lượt duyệt sẽ{" "}
                <strong>không tự chặn lẫn nhau</strong>. Căn bị lỗi hoặc trùng sẽ tự động{" "}
                <strong>tạm bỏ qua</strong> để lượt sau duyệt tiếp không bị lặp lại, gán sẵn{" "}
                <strong>Cọc: {DEFAULT_DEPOSIT}</strong> &{" "}
                <strong>HĐ tối thiểu: {DEFAULT_MINIMUM_LEASE}</strong>.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 text-sm">
              {!batchQuickApproveState.running && !batchQuickApproveState.finished && (
                <div className="space-y-2">
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900">
                    <Checkbox
                      checked={quickApproveWithAi}
                      onCheckedChange={(v) => setQuickApproveWithAi(Boolean(v))}
                    />
                    <span>
                      Tự động gọi <strong>AI SEO</strong> viết tiêu đề & mô tả cho từng căn (chậm hơn ~1–2s/căn; nếu tắt có thể bổ sung AI sau).
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-950">
                    <Checkbox
                      checked={quickApproveCheckLiveDup}
                      onCheckedChange={(v) => setQuickApproveCheckLiveDup(Boolean(v))}
                    />
                    <span>
                      Chặn nếu <strong>trùng khít</strong> căn đã có trên kho (cùng tòa, cùng dạng phòng, trùng giá & diện tích; các căn trong cùng 1 lượt duyệt không tự chặn nhau).
                    </span>
                  </label>
                </div>
              )}

              {(batchQuickApproveState.running || batchQuickApproveState.finished) && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-gray-600">
                    <span className="truncate font-medium">
                      {batchQuickApproveState.currentLabel}
                    </span>
                    <span className="shrink-0 font-mono font-semibold">
                      {batchQuickApproveState.done} / {batchQuickApproveState.targets.length}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-300"
                      style={{
                        width: `${Math.round(
                          (batchQuickApproveState.done /
                            Math.max(1, batchQuickApproveState.targets.length)) *
                            100,
                        )}%`,
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs">
                    <span className="font-semibold text-emerald-700">
                      ✅ Thành công: {batchQuickApproveState.succeeded}
                    </span>
                    {batchQuickApproveState.failed.length > 0 && (
                      <span className="font-semibold text-amber-700">
                        ⚠ Bỏ qua / Lỗi: {batchQuickApproveState.failed.length}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {batchQuickApproveState.failed.length > 0 && (
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-950">
                  {batchQuickApproveState.failed.map((f, idx) => (
                    <div
                      key={`${f.draftId}-${idx}`}
                      className="flex items-start justify-between gap-2 border-b border-amber-200/70 pb-1 last:border-b-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold">{f.code}</span>
                        {f.roomName ? (
                          <span className="ml-1 rounded bg-amber-200/60 px-1 py-0.2 font-mono text-[10px]">
                            P.{f.roomName}
                          </span>
                        ) : null}
                        {f.title ? ` — ${f.title}` : ""}:{" "}
                        <span className="text-amber-800">{f.reason}</span>
                      </div>
                      <a
                        href={`/${ADMIN_PATH}/apartments/new?draftId=${encodeURIComponent(f.draftId)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="shrink-0 rounded border border-amber-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        Mở form ↗
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <DialogFooter className="gap-2 sm:gap-2">
              {batchQuickApproveState.running ? (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    batchQuickApproveStopRef.current = true;
                  }}
                >
                  Dừng lại
                </Button>
              ) : batchQuickApproveState.finished ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setBatchQuickApproveState(null)}
                  >
                    Đóng
                  </Button>
                  {quickApprovableVisibleIds.length > 0 && (
                    <Button
                      type="button"
                      className="bg-emerald-600 text-white hover:bg-emerald-700"
                      disabled={hydratingBatchQuick}
                      onClick={() =>
                        void openBatchQuickApproveByIds(quickApprovableVisibleIds)
                      }
                    >
                      <Zap className="mr-1.5 h-4 w-4" />
                      Duyệt tiếp{" "}
                      {Math.min(
                        quickApprovableVisibleIds.length,
                        MAX_BATCH_QUICK_APPROVE,
                      )}{" "}
                      căn kế tiếp
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setBatchQuickApproveState(null)}
                  >
                    Hủy
                  </Button>
                  <Button
                    type="button"
                    className="bg-emerald-600 text-white hover:bg-emerald-700"
                    onClick={() => void runBatchQuickApprove()}
                  >
                    <Zap className="mr-1.5 h-4 w-4" />
                    Bắt đầu duyệt {batchQuickApproveState.targets.length} căn
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Dialog Duyệt Gợi ý Push có thay đổi thực chất & Tạo lại SEO VI + EN (B2) */}
      {pushUpdateDialog && (
        <Dialog
          open={pushUpdateDialog.open}
          onOpenChange={(next) => {
            if (!next && !pushUpdateDialog.running) {
              setPushUpdateDialog(null);
            }
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-violet-600" />
                {pushUpdateDialog.running
                  ? "Đang cập nhật căn hộ & SEO song ngữ..."
                  : pushUpdateDialog.finished
                    ? "Kết quả cập nhật Gợi ý Push"
                    : pushUpdateDialog.targets.length === 1
                      ? `Cập nhật ${pushUpdateDialog.targets[0].codeLabel}`
                      : `Duyệt cập nhật ${pushUpdateDialog.targets.length} thẻ Gợi ý Push`}
              </DialogTitle>
              <DialogDescription>
                Bảo toàn tuyệt đối <strong>tọa độ ghim bản đồ tay</strong>,{" "}
                <strong>SĐT/liên hệ chủ nhà thật</strong>, <strong>địa chỉ gốc</strong>,{" "}
                <strong>mã căn hộ</strong>, danh mục, nổi bật và ảnh gốc trên website.
              </DialogDescription>
            </DialogHeader>

            {(() => {
              const manualTargets = pushUpdateDialog.targets.filter(
                (t) => t.seoEditStatus === "manual_edited",
              );
              const legacyTargets = pushUpdateDialog.targets.filter(
                (t) => t.seoEditStatus === "legacy_untracked",
              );
              const mustConfirmManual =
                pushUpdateDialog.actionMode === "update_seo_push" &&
                manualTargets.length > 0;

              return (
                <div className="space-y-3 text-sm">
                  {/* Tóm tắt khác biệt của căn hoặc lô đang chọn */}
                  <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs">
                    {pushUpdateDialog.hydrating ? (
                      <div className="flex items-center gap-2 py-2 text-slate-600">
                        <Loader2 className="h-4 w-4 animate-spin text-violet-600" />
                        <span>Đang đối chiếu thay đổi thực chất với căn live...</span>
                      </div>
                    ) : (
                      pushUpdateDialog.targets.map((t) => (
                        <div
                          key={t.draftId}
                          className="space-y-1 border-b border-slate-200/80 pb-2 last:border-b-0 last:pb-0"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-semibold text-slate-900">
                              <span className="font-mono text-violet-800">
                                {t.codeLabel}
                              </span>{" "}
                              — {t.title}
                            </span>
                            {t.seoEditStatus === "manual_edited" ? (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-800">
                                ⚠ SEO đã sửa tay
                              </span>
                            ) : t.seoEditStatus === "legacy_untracked" ? (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                SEO cũ (chưa rõ sửa tay)
                              </span>
                            ) : t.seoEditStatus === "ai_only" ? (
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                SEO AI ({t.hasSeoVi && t.hasSeoEn ? "VI+EN" : "VI"})
                              </span>
                            ) : (
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                                Chưa có SEO
                              </span>
                            )}
                          </div>
                          {t.diffs.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {t.diffs.map((d) => (
                                <span
                                  key={d.key}
                                  className="inline-flex items-center gap-1 rounded border border-violet-200 bg-white px-2 py-0.5 text-[11px]"
                                >
                                  <strong className="text-slate-700">
                                    {d.label}:
                                  </strong>
                                  <span className="text-slate-400 line-through">
                                    {d.before}
                                  </span>
                                  <span>→</span>
                                  <span className="font-semibold text-violet-900">
                                    {d.after}
                                  </span>
                                </span>
                              ))}
                            </div>
                          )}
                          {t.inventorySheetSuggestion && (
                            <div className="mt-1 space-y-1 rounded-lg border border-emerald-200 bg-emerald-50/70 p-2 text-[11px] text-emerald-950">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-900">
                                  <FileSpreadsheet className="h-3 w-3 text-emerald-700" />
                                  Gợi ý Bảng hàng (tùy chọn):
                                </span>
                                <div className="flex items-center gap-2">
                                  {t.inventorySheetSuggestion.currentUrl ? (
                                    <a
                                      href={t.inventorySheetSuggestion.currentUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-0.5 text-slate-600 underline-offset-2 hover:underline"
                                    >
                                      Link cũ
                                      <ExternalLink className="h-2.5 w-2.5" />
                                    </a>
                                  ) : (
                                    <span className="italic text-slate-500">
                                      Hiện tại: Trống
                                    </span>
                                  )}
                                  <span>→</span>
                                  <a
                                    href={t.inventorySheetSuggestion.suggestedUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-0.5 font-semibold text-emerald-800 underline-offset-2 hover:underline"
                                  >
                                    Link mới
                                    <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                </div>
                              </div>
                              <label className="flex cursor-pointer items-center gap-1.5 font-medium">
                                <Checkbox
                                  disabled={
                                    pushUpdateDialog.running ||
                                    pushUpdateDialog.finished
                                  }
                                  checked={Boolean(
                                    pushUpdateDialog.applySheetDraftIds[
                                      t.draftId
                                    ],
                                  )}
                                  onCheckedChange={(v) =>
                                    setPushUpdateDialog((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            applySheetDraftIds: {
                                              ...prev.applySheetDraftIds,
                                              [t.draftId]: Boolean(v),
                                            },
                                          }
                                        : prev,
                                    )
                                  }
                                />
                                <span>
                                  Áp dụng link Bảng hàng mới (bỏ chọn để giữ nguyên link cũ)
                                </span>
                              </label>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  {!pushUpdateDialog.running && !pushUpdateDialog.finished && (
                    <div className="space-y-2">
                      {(
                        [
                          {
                            mode: "update_seo_push" as const,
                            title:
                              "1. Cập nhật giá/nội dung + Tạo lại SEO VI & EN + Push",
                            desc: "Đồng bộ dữ liệu thực chất mới, gọi AI viết lại bài SEO Tiếng Việt & Tiếng Anh bám đúng giá/thông tin mới nhất (lọc sạch SĐT/địa chỉ gốc, không lặp tên quận) và đẩy căn lên đầu nếu còn trống.",
                          },
                          {
                            mode: "update_keep_seo" as const,
                            title:
                              "2. Chỉ cập nhật giá/nội dung (giữ nguyên SEO cũ)",
                            desc: "Cập nhật giá thuê, phí dịch vụ, diện tích, thẻ tiện ích & chi tiết nội bộ mới; giữ nguyên 100% tiêu đề và bài viết SEO VI/EN hiện tại.",
                          },
                          {
                            mode: "push_only" as const,
                            title:
                              "3. Chỉ Push lên đầu (giữ nguyên nội dung & SEO cũ)",
                            desc: "Chỉ làm mới hạn kiểm tra 20 ngày & đẩy căn lên đầu danh sách Còn trống, không sửa giá/nội dung hay bài SEO.",
                          },
                        ] as const
                      ).map((opt) => {
                        const selected =
                          pushUpdateDialog.actionMode === opt.mode;
                        return (
                          <button
                            key={opt.mode}
                            type="button"
                            onClick={() =>
                              setPushUpdateDialog((prev) =>
                                prev
                                  ? { ...prev, actionMode: opt.mode }
                                  : prev,
                              )
                            }
                            className={cn(
                              "block w-full rounded-xl border p-3 text-left text-xs transition-all",
                              selected
                                ? "border-violet-500 bg-violet-50/80 ring-1 ring-violet-500/40"
                                : "border-slate-200 bg-white hover:bg-slate-50",
                            )}
                          >
                            <div className="font-bold text-slate-900">
                              {opt.title}
                            </div>
                            <div className="mt-0.5 leading-relaxed text-slate-600">
                              {opt.desc}
                            </div>
                          </button>
                        );
                      })}

                      {pushUpdateDialog.actionMode === "update_keep_seo" && (
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5 text-xs text-indigo-950">
                          <Checkbox
                            checked={pushUpdateDialog.pushWhenKeepSeo}
                            onCheckedChange={(v) =>
                              setPushUpdateDialog((prev) =>
                                prev
                                  ? { ...prev, pushWhenKeepSeo: Boolean(v) }
                                  : prev,
                              )
                            }
                          />
                          <span>
                            Đồng thời <strong>Push căn lên đầu</strong> (chuyển sang Còn trống &amp; làm mới 20 ngày nếu tin nguồn báo trống)
                          </span>
                        </label>
                      )}

                      {pushUpdateDialog.actionMode === "update_seo_push" &&
                        legacyTargets.length > 0 && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-2.5 text-xs text-amber-950">
                            Có <strong>{legacyTargets.length} căn cũ</strong> chưa có dấu vết phân biệt SEO AI hay chỉnh tay. Nếu bạn từng sửa lời văn thủ công cho các căn này và muốn giữ lại, hãy chọn mục <strong>2. Chỉ cập nhật giá/nội dung (giữ nguyên SEO cũ)</strong>.
                          </div>
                        )}

                      {mustConfirmManual && (
                        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-950">
                          <Checkbox
                            checked={pushUpdateDialog.confirmOverwriteManualSeo}
                            onCheckedChange={(v) =>
                              setPushUpdateDialog((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      confirmOverwriteManualSeo: Boolean(v),
                                    }
                                  : prev,
                              )
                            }
                            className="mt-0.5"
                          />
                          <span>
                            <strong>Xác nhận ghi đè SEO đã sửa tay ({manualTargets.length} căn):</strong>{" "}
                            Tôi đồng ý cho AI tạo mới lại bài SEO VI &amp; EN theo giá/thông tin mới nhất thay cho bản chỉnh sửa thủ công trước đó.
                          </span>
                        </label>
                      )}
                    </div>
                  )}

                  {(pushUpdateDialog.running || pushUpdateDialog.finished) && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span className="truncate font-medium">
                          {pushUpdateDialog.currentLabel}
                        </span>
                        <span className="shrink-0 font-mono font-semibold">
                          {pushUpdateDialog.done} /{" "}
                          {pushUpdateDialog.targets.length}
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full bg-violet-600 transition-all duration-300"
                          style={{
                            width: `${Math.round(
                              (pushUpdateDialog.done /
                                Math.max(1, pushUpdateDialog.targets.length)) *
                                100,
                            )}%`,
                          }}
                        />
                      </div>
                      <div className="flex flex-wrap gap-3 text-xs">
                        <span className="font-semibold text-emerald-700">
                          ✅ Thành công: {pushUpdateDialog.succeeded}
                        </span>
                        {pushUpdateDialog.seoRegeneratedCount > 0 && (
                          <span className="font-semibold text-violet-700">
                            ✨ SEO VI+EN mới: {pushUpdateDialog.seoRegeneratedCount}
                          </span>
                        )}
                        {pushUpdateDialog.pushedCount > 0 && (
                          <span className="font-semibold text-indigo-700">
                            ⬆ Đã Push: {pushUpdateDialog.pushedCount}
                          </span>
                        )}
                        {pushUpdateDialog.failed.length > 0 && (
                          <span className="font-semibold text-rose-700">
                            ⚠ Bỏ qua / Lỗi: {pushUpdateDialog.failed.length}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {pushUpdateDialog.failed.length > 0 && (
                    <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50/70 p-2.5 text-xs text-rose-950">
                      {pushUpdateDialog.failed.map((f, idx) => (
                        <div
                          key={`${f.draftId}-${idx}`}
                          className="border-b border-rose-200/70 pb-1 last:border-b-0 last:pb-0"
                        >
                          <span className="font-semibold">{f.label}:</span>{" "}
                          <span className="text-rose-800">{f.reason}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <DialogFooter className="gap-2 sm:gap-2">
              {pushUpdateDialog.running ? (
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    pushUpdateStopRef.current = true;
                  }}
                >
                  Dừng lại
                </Button>
              ) : pushUpdateDialog.finished ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setPushUpdateDialog(null)}
                >
                  Đóng
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPushUpdateDialog(null)}
                  >
                    Hủy
                  </Button>
                  <Button
                    type="button"
                    disabled={
                      pushUpdateDialog.hydrating ||
                      (pushUpdateDialog.actionMode === "update_seo_push" &&
                        pushUpdateDialog.targets.some(
                          (t) => t.seoEditStatus === "manual_edited",
                        ) &&
                        !pushUpdateDialog.confirmOverwriteManualSeo)
                    }
                    className="bg-violet-600 text-white hover:bg-violet-700"
                    onClick={() => void runPushUpdateReview()}
                  >
                    <Sparkles className="mr-1.5 h-4 w-4" />
                    Xác nhận áp dụng ({pushUpdateDialog.targets.length} căn)
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
