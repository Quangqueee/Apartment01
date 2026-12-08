"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
  XCircle,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { revalidateApartmentCacheAction } from "@/app/actions";
import {
  syncDuplicateApartmentQuickClient,
} from "@/lib/apartments-write-client";
import { removeAdminBroadCacheItem } from "@/lib/admin-apartments-client";
import {
  readDraftInboxClientCache,
  recomputeDraftInboxStats,
  writeDraftInboxClientCache,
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
  type DraftBatchSummary,
  type DraftFeedbackDecision,
  type DraftInboxCounts,
  type DraftInboxItem,
  type DraftInboxStatus,
} from "@/lib/draft-inbox";
import { getPublicListingCode } from "@/lib/source-code";
import { copyTextNow } from "@/lib/web-share";
import { cn, normalizeSearchText, tokenizeSearchKeywords } from "@/lib/utils";

function normalizePhoneDigitsSet(raw?: string): string {
  if (!raw) return "";
  const list = raw
    .split(/[,;\n/|]+/)
    .map((part) => {
      let d = part.replace(/\D/g, "");
      if (d.startsWith("84") && d.length >= 10 && d.length <= 12) {
        d = `0${d.slice(2)}`;
      }
      return d;
    })
    .filter((d) => d.length >= 8);
  return Array.from(new Set(list)).sort().join(",");
}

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

function extractItemIsoDate(item: DraftInboxItem): string {
  // Ưu tiên ngày đăng trên app TP Source ("10:51 05/12/2026"), fallback ngày kéo về
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(item.sourcePostedAt || "");
  if (m) {
    return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  if (item.createdAt && item.createdAt.length >= 10) {
    return item.createdAt.slice(0, 10);
  }
  return "";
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
  const [statusFilter, setStatusFilter] = useState<
    "all" | "push_suggestions" | DraftInboxStatus
  >("pending");
  const [districtFilter, setDistrictFilter] = useState<string>("all");
  const [batchFilter, setBatchFilter] = useState<string>("all");
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [visibleCount, setVisibleCount] = useState(DRAFT_PAGE_SIZE);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [pushingAptId, setPushingAptId] = useState<string | null>(null);
  const [pushedAptIds, setPushedAptIds] = useState<Set<string>>(new Set());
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
  const [bulkDeleteLive, setBulkDeleteLive] = useState(false);
  const [bulkConfirmText, setBulkConfirmText] = useState("");

  const isAdmin =
    userData?.role === "admin" || userData?.role === "director";

  const applyItemsAndSyncCache = useCallback((nextItems: DraftInboxItem[]) => {
    const computed = recomputeDraftInboxStats(nextItems);
    setItems(nextItems);
    setCounts(computed.counts);
    setBatches(computed.batches);
    setTotalUploadedBytes(computed.totalUploadedBytes);
    writeDraftInboxClientCache(nextItems, computed);
  }, []);

  const loadDrafts = useCallback(
    async (options?: { forceFresh?: boolean; bypassClientCache?: boolean }) => {
      if (!user || !isAdmin) {
        setFetching(false);
        return;
      }
      const forceFresh = Boolean(options?.forceFresh);
      const bypassClientCache = forceFresh || Boolean(options?.bypassClientCache);

      if (!bypassClientCache) {
        const cached = readDraftInboxClientCache();
        if (cached) {
          setItems(cached.items);
          setCounts(cached.counts);
          setBatches(cached.batches);
          setTotalUploadedBytes(cached.totalUploadedBytes);
          setFetching(false);
          return;
        }
      }

      setFetching(true);
      try {
        const token = await user.getIdToken();
        const qs = forceFresh
          ? "?status=all&limit=1200&fresh=1"
          : "?status=all&limit=1200";
        const res = await fetch(`/api/draft-inbox${qs}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể tải hộp thư nháp.");
        const nextItems: DraftInboxItem[] = Array.isArray(data.items)
          ? data.items
          : [];
        const stats = data.counts
          ? {
              counts: data.counts as DraftInboxCounts,
              batches: Array.isArray(data.batches)
                ? (data.batches as DraftBatchSummary[])
                : [],
              totalUploadedBytes: Number(data.totalUploadedBytes) || 0,
            }
          : recomputeDraftInboxStats(nextItems);
        setItems(nextItems);
        setCounts(stats.counts);
        setBatches(stats.batches);
        setTotalUploadedBytes(stats.totalUploadedBytes);
        writeDraftInboxClientCache(nextItems, stats);
        setSelectedIds(new Set());
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Lỗi tải hộp thư nháp",
          description: err instanceof Error ? err.message : "Vui lòng thử lại.",
        });
      } finally {
        setFetching(false);
      }
    },
    [user, isAdmin, toast],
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

  const filteredItems = useMemo(() => {
    const qRaw = searchTerm.trim();
    const qTokens = qRaw ? tokenizeSearchKeywords(qRaw) : [];
    const qDigits = qRaw.replace(/\D/g, "");
    return items.filter((item) => {
      const isPushSuggestion = item.entryType === "push_suggestion";
      if (statusFilter === "push_suggestions") {
        if (!(item.reviewStatus === "pending" && isPushSuggestion)) return false;
      } else if (statusFilter === "pending") {
        if (!(item.reviewStatus === "pending" && !isPushSuggestion)) return false;
      } else if (statusFilter !== "all" && item.reviewStatus !== statusFilter) {
        return false;
      }
      if (
        districtFilter !== "all" &&
        item.apartment.district !== districtFilter
      ) {
        return false;
      }
      if (batchFilter !== "all" && (item.syncBatchId || "") !== batchFilter) {
        return false;
      }
      if (
        onlyDuplicates &&
        (!Array.isArray(item.duplicateWarnings) ||
          item.duplicateWarnings.length === 0)
      ) {
        return false;
      }
      if (dateFrom || dateTo) {
        const d = extractItemIsoDate(item);
        if (!d) return false;
        if (dateFrom && d < dateFrom) return false;
        if (dateTo && d > dateTo) return false;
      }
      if (qTokens.length === 0) return true;
      const a = item.apartment;
      const rawHaystack = [
        a.title,
        a.address,
        a.sourceCode,
        a.roomName,
        a.district,
        a.landlordPhoneNumber,
        a.commission,
        item.syncBatchId,
        item.sourcePostedAt,
        ...(item.duplicateWarnings || []).flatMap((w) => [
          w.sourceCode,
          w.title,
          w.landlordPhoneNumber,
          w.publicNumber ? `HR-${String(w.publicNumber).padStart(6, "0")}` : "",
        ]),
        item.rawText,
      ]
        .filter(Boolean)
        .join(" ");
      if (qDigits.length >= 6 && rawHaystack.replace(/\D/g, "").includes(qDigits)) {
        return true;
      }
      // Khớp token đã tách dấu "/", "\\", chữ dính số -> gõ "12 đào tấn" ra cả "12/34/5 Đào Tấn"
      const normHay = normalizeSearchText(rawHaystack);
      const hayWords = normHay.split(" ");
      const hasAlpha = qTokens.some((t) => /[a-z]/.test(t));
      return qTokens.every((tok) => {
        if (hayWords.includes(tok)) return true;
        if (/^\d{1,3}$/.test(tok) && hasAlpha) {
          const letterHouse = new RegExp(`^${tok}[a-z]$`);
          return hayWords.some((w) => letterHouse.test(w));
        }
        return hayWords.some((w) => w.includes(tok));
      });
    });
  }, [
    items,
    statusFilter,
    districtFilter,
    batchFilter,
    onlyDuplicates,
    dateFrom,
    dateTo,
    searchTerm,
  ]);

  useEffect(() => {
    setVisibleCount(DRAFT_PAGE_SIZE);
  }, [statusFilter, districtFilter, batchFilter, onlyDuplicates, dateFrom, dateTo, searchTerm]);

  useEffect(() => {
    const queueIds =
      statusFilter === "pending"
        ? filteredItems.map((it) => it.id)
        : items
            .filter(
              (it) =>
                it.reviewStatus === "pending" &&
                it.entryType !== "push_suggestion",
            )
            .map((it) => it.id);
    if (items.length > 0) {
      writePendingDraftQueue(queueIds);
    }
  }, [items, filteredItems, statusFilter]);

  const displayedItems = useMemo(
    () => filteredItems.slice(0, visibleCount),
    [filteredItems, visibleCount],
  );
  const remainingCount = Math.max(0, filteredItems.length - displayedItems.length);

  const allVisibleSelected =
    filteredItems.length > 0 &&
    filteredItems.every((item) => selectedIds.has(item.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map((i) => i.id)));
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
    ) => {
      if (!user) return;
      try {
        const token = await user.getIdToken();
        await fetch(`/api/draft-inbox/${encodeURIComponent(draftItem.id)}`, {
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
        });
      } catch {
        // Không làm gián đoạn thao tác chính của admin nếu ghi feedback lỗi mạng nhẹ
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
        await revalidateApartmentCacheAction(aptId).catch(() => {});

        const doneParts: string[] = [];
        if (pushToTop) {
          setPushedAptIds((prev) => new Set(prev).add(aptId));
          doneParts.push("Push lên đầu (Còn trống + làm mới 30 ngày)");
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

        await recordDraftFeedback(draftItem, decision, {
          targetApartmentId: aptId,
          targetPublicNumber: publicNumber ?? null,
          resolveAs: shouldResolve ? "published" : undefined,
          reviewNotes: doneParts.join(" · "),
        });

        if (shouldResolve) {
          const nextItems = items.map((it) =>
            it.id === draftItem.id
              ? {
                  ...it,
                  reviewStatus: "published" as const,
                  publishedApartmentId: aptId,
                  publishedPublicNumber: publicNumber ?? null,
                  feedbackDecision: decision,
                }
              : it,
          );
          applyItemsAndSyncCache(nextItems);
        }

        toast({
          title: `Đã cập nhật ${label}`,
          description: doneParts.join(" · "),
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
    [pushingAptId, recordDraftFeedback, toast, items, applyItemsAndSyncCache],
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
        applyItemsAndSyncCache(
          items.map((it) =>
            it.id === item.id ? { ...it, reviewStatus: nextStatus } : it,
          ),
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
    [user, toast, items, applyItemsAndSyncCache, previewItem?.id],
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
      applyItemsAndSyncCache(items.filter((it) => it.id !== removedId));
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
    items,
    applyItemsAndSyncCache,
    previewItem?.id,
  ]);

  const handleConfirmBulkDelete = useCallback(async () => {
    if (!user || !bulkDialog) return;
    if (bulkDeleteLive && bulkConfirmText.trim().toUpperCase() !== "XOA") {
      return;
    }
    setBulkBusy(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/draft-inbox/bulk-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: bulkDialog.mode,
          ids:
            bulkDialog.mode === "ids" ? Array.from(selectedIds) : undefined,
          batchId: bulkDialog.batchId,
          deletePublishedApartments: bulkDeleteLive,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể xóa hàng loạt.");
      toast({
        title: `Đã xóa ${data.deletedDrafts} bản nháp`,
        description: [
          data.deletedImages > 0
            ? `Dọn ${data.deletedImages} ảnh Storage`
            : "",
          data.deletedApartments > 0
            ? `Xóa ${data.deletedApartments} căn đã đăng`
            : "",
        ]
          .filter(Boolean)
          .join(" · ") || undefined,
        duration: 3000,
      });
      setBulkDialog(null);
      setBulkDeleteLive(false);
      setBulkConfirmText("");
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
    }
  }, [
    user,
    bulkDialog,
    bulkDeleteLive,
    bulkConfirmText,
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
  const selectedBatchMeta = useMemo(
    () => batches.find((b) => b.batchId === batchFilter) || null,
    [batches, batchFilter],
  );

  if (!loading && !isAdmin) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        Chỉ Admin hoặc Giám đốc mới có quyền truy cập Hộp thư nháp.
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Inbox className="h-6 w-6 text-[#cda533]" />
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">
              Hộp thư nháp (TP Source)
            </h1>
            {counts.pending > 0 && (
              <Badge className="bg-[#cda533] text-white hover:bg-[#b89228]">
                {counts.pending} chờ duyệt
              </Badge>
            )}
            {counts.withDuplicates > 0 && (
              <Badge
                variant="outline"
                className="border-orange-300 bg-orange-50 text-orange-800"
              >
                <AlertTriangle className="mr-1 h-3 w-3" />
                {counts.withDuplicates} nghi trùng
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Căn hộ đồng bộ từ app Windows{" "}
            <span className="font-medium text-gray-800">TPSourceSync</span>. Bấm{" "}
            <span className="font-medium text-gray-800">Mở form duyệt đăng</span>{" "}
            để rà soát/chạy AI SEO — khi xác nhận đăng sẽ tự động bắn sang website đối tác.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadDrafts({ forceFresh: true })}
            disabled={fetching}
          >
            <RefreshCw
              className={cn("mr-1.5 h-4 w-4", fetching && "animate-spin")}
            />
            Làm mới
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href={`/${ADMIN_PATH}/apartments/new`}>
              <Building2 className="mr-1.5 h-4 w-4 text-[#cda533]" />
              Tạo thủ công
            </Link>
          </Button>
        </div>
      </div>

      {/* Storage & cleanup bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-gray-700">
          <span className="inline-flex items-center gap-1.5 font-semibold text-gray-900">
            <HardDrive className="h-4 w-4 text-[#cda533]" />
            Dung lượng ảnh nháp:
          </span>
          {storageStats ? (
            <>
              <span className="rounded-md bg-gray-100 px-2 py-0.5 font-mono font-semibold text-gray-900">
                {formatBytesReadable(storageStats.totalBytes)} ({storageStats.totalFiles} file)
              </span>
              {storageStats.orphanFiles > 0 ? (
                <span className="rounded-md bg-orange-50 px-2 py-0.5 font-medium text-orange-800">
                  {storageStats.orphanFiles} ảnh mồ côi ({formatBytesReadable(storageStats.orphanBytes)})
                </span>
              ) : (
                <span className="text-emerald-700">Không có ảnh mồ côi</span>
              )}
            </>
          ) : (
            <span className="text-gray-600">
              Ước tính từ các bản nháp:{" "}
              <strong className="font-mono text-gray-900">
                {formatBytesReadable(totalUploadedBytes)}
              </strong>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 text-xs"
            disabled={checkingStorage}
            onClick={() => void checkStorageStats()}
          >
            {checkingStorage && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
            Quét Storage thực tế
          </Button>
          {storageStats && storageStats.orphanFiles > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 border-orange-300 bg-orange-50 text-xs text-orange-800 hover:bg-orange-100"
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
              variant="outline"
              size="sm"
              className="h-7 border-orange-200 text-xs text-orange-700 hover:bg-orange-50"
              onClick={() => {
                setBulkDeleteLive(false);
                setBulkConfirmText("");
                setBulkDialog({
                  mode: "pending_duplicates",
                  title: `Xóa ${counts.withDuplicates} nháp nghi trùng?`,
                  description:
                    "Xóa sạch tất cả bản nháp CHỜ DUYỆT có cảnh báo trùng với căn đã đăng trên web, kèm toàn bộ ảnh của chúng trên Firebase Storage.",
                  count: counts.withDuplicates,
                });
              }}
            >
              <Trash2 className="mr-1 h-3 w-3" />
              Xóa nháp nghi trùng ({counts.withDuplicates})
            </Button>
          )}
          {counts.dismissed > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 border-red-200 text-xs text-red-700 hover:bg-red-50"
              onClick={() => {
                setBulkDeleteLive(false);
                setBulkConfirmText("");
                setBulkDialog({
                  mode: "dismissed",
                  title: `Xóa ${counts.dismissed} nháp đã bỏ qua?`,
                  description:
                    "Xóa vĩnh viễn toàn bộ bản nháp ở mục Đã bỏ qua và giải phóng ảnh trên Firebase Storage.",
                  count: counts.dismissed,
                });
              }}
            >
              <Trash2 className="mr-1 h-3 w-3" />
              Dọn mục bỏ qua ({counts.dismissed})
            </Button>
          )}
        </div>
      </div>

      {/* Status tabs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(
          [
            {
              key: "pending",
              label: "Chờ duyệt",
              count: counts.pending,
              ring: "border-amber-300 bg-amber-50/70 text-amber-900",
            },
            {
              key: "push_suggestions",
              label: "Gợi ý Push",
              count: counts.pushSuggestions || 0,
              ring: "border-indigo-300 bg-indigo-50/80 text-indigo-900",
            },
            {
              key: "published",
              label: "Đã đăng / Đã xử lý",
              count: counts.published,
              ring: "border-emerald-300 bg-emerald-50/70 text-emerald-900",
            },
            {
              key: "dismissed",
              label: "Đã bỏ qua",
              count: counts.dismissed,
              ring: "border-gray-300 bg-gray-100 text-gray-800",
            },
            {
              key: "all",
              label: "Tất cả",
              count: counts.total,
              ring: "border-[#cda533] bg-[#cda533]/10 text-gray-900",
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
                "flex items-center justify-between rounded-xl border bg-white px-4 py-3 text-left transition-all hover:border-gray-300",
                active ? tab.ring : "border-gray-200 text-gray-700",
              )}
            >
              <span className="text-sm font-medium">{tab.label}</span>
              <span className="text-xl font-bold tabular-nums">{tab.count}</span>
            </button>
          );
        })}
      </div>

      {/* Filter bar */}
      <div className="space-y-2.5 rounded-xl border border-gray-200 bg-white p-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Tìm theo mã nguồn, địa chỉ, tên phòng, SĐT, mã đợt chạy..."
              className="pl-9"
            />
          </div>
          <Select value={districtFilter} onValueChange={setDistrictFilter}>
            <SelectTrigger className="w-full lg:w-44">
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
          <Select value={batchFilter} onValueChange={setBatchFilter}>
            <SelectTrigger className="w-full lg:w-56">
              <SelectValue placeholder="Tất cả đợt chạy" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tất cả đợt chạy ({batches.length})</SelectItem>
              {batches.map((b) => (
                <SelectItem key={b.batchId} value={b.batchId}>
                  {b.batchId} ({b.total} căn · {formatBytesReadable(b.uploadedBytes)})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-gray-100 pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-gray-500">
              <Calendar className="h-3.5 w-3.5" />
              Khoảng ngày:
            </span>
            <Input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-8 w-36 text-xs"
            />
            <span className="text-gray-400">→</span>
            <Input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-8 w-36 text-xs"
            />
            {(dateFrom || dateTo) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs"
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
              >
                Xóa ngày
              </Button>
            )}
            <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1 text-gray-700 hover:bg-gray-50">
              <Checkbox
                checked={onlyDuplicates}
                onCheckedChange={(v) => setOnlyDuplicates(Boolean(v))}
              />
              <span>Chỉ hiện nghi trùng</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedBatchMeta && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 border-red-300 bg-red-50 text-xs text-red-700 hover:bg-red-100"
                onClick={() => {
                  setBulkDeleteLive(false);
                  setBulkConfirmText("");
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
            {filteredItems.length > 0 && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-gray-200 px-2.5 py-1 text-gray-700 hover:bg-gray-50">
                <Checkbox
                  checked={allVisibleSelected}
                  onCheckedChange={toggleSelectAllVisible}
                />
                <span>Chọn tất cả ({filteredItems.length})</span>
              </label>
            )}
            {selectedIds.size > 0 && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="h-8 text-xs"
                onClick={() => {
                  setBulkDeleteLive(false);
                  setBulkConfirmText("");
                  setBulkDialog({
                    mode: "ids",
                    title: `Xóa ${selectedIds.size} bản nháp đã chọn?`,
                    description:
                      "Xóa khỏi Hộp thư nháp và giải phóng toàn bộ ảnh Storage của các bản nháp chưa đăng.",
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
            const cover = a.imageUrls?.[0];
            const roomLabel = ROOM_TYPE_LABELS.get(a.roomType) || a.roomType;
            const isBusy = busyId === item.id;
            const checked = selectedIds.has(item.id);
            const dupList = item.duplicateWarnings || [];

            return (
              <div
                key={item.id}
                className={cn(
                  "flex flex-col gap-4 rounded-xl border bg-white p-4 shadow-sm transition-shadow hover:shadow-md md:flex-row",
                  checked
                    ? "border-[#cda533] ring-1 ring-[#cda533]/40"
                    : dupList.length > 0 && item.reviewStatus === "pending"
                      ? "border-orange-300"
                      : "border-gray-200",
                )}
              >
                {/* Checkbox + Cover image */}
                <div className="flex shrink-0 items-start gap-2.5">
                  <Checkbox
                    checked={checked}
                    onCheckedChange={() => toggleSelectOne(item.id)}
                    className="mt-1"
                    aria-label={`Chọn ${a.title}`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewItem(item);
                      setActivePhoto(cover || null);
                    }}
                    className="group relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-gray-200 bg-gray-100 md:w-56"
                  >
                    {cover ? (
                      <img
                        src={cover}
                        alt={a.title}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-gray-400">
                        <ImageIcon className="h-6 w-6" />
                        <span>Không có ảnh</span>
                      </div>
                    )}
                    <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                        <ImageIcon className="h-3 w-3" />
                        {a.imageUrls?.length || 0}
                        {item.expectedMediaCount > 0
                          ? `/${item.expectedMediaCount}`
                          : ""}
                      </span>
                      {item.skippedVideoCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-600/90 px-1.5 py-0.5 text-[10px] font-medium text-white">
                          <Film className="h-2.5 w-2.5" />+{item.skippedVideoCount} video
                        </span>
                      )}
                    </div>
                    {typeof item.uploadedBytes === "number" &&
                      item.uploadedBytes > 0 && (
                        <span className="absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[10px] text-white">
                          {formatBytesReadable(item.uploadedBytes)}
                        </span>
                      )}
                  </button>
                </div>

                {/* Info */}
                <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={item.reviewStatus} />
                      {a.sourceCode && (
                        <Badge
                          variant="outline"
                          className="border-gray-300 bg-gray-50 font-mono text-xs font-semibold text-gray-800"
                        >
                          {a.sourceCode}
                        </Badge>
                      )}
                      {a.roomName && (
                        <Badge
                          variant="outline"
                          className="border-blue-200 bg-blue-50 text-xs text-blue-800"
                        >
                          P. {a.roomName}
                        </Badge>
                      )}
                      {a.district && (
                        <Badge variant="secondary" className="text-xs">
                          {a.district}
                        </Badge>
                      )}
                      {item.entryType === "push_suggestion" && (
                        <Badge
                          variant="outline"
                          className="border-indigo-300 bg-indigo-50 text-xs font-semibold text-indigo-800"
                        >
                          <BellRing className="mr-1 h-3 w-3" />
                          Gợi ý Push
                          {item.imageMatchCount
                            ? ` (trùng ${item.imageMatchCount} ảnh · 0 MB)`
                            : " (0 MB)"}
                        </Badge>
                      )}
                      {item.autoPhoneBackfilled?.newPhone && (
                        <Badge
                          variant="outline"
                          className="border-emerald-300 bg-emerald-50 text-xs font-medium text-emerald-800"
                        >
                          <Phone className="mr-1 h-3 w-3" />
                          Đã tự điền SĐT cũ
                        </Badge>
                      )}
                      {dupList.length > 0 && item.reviewStatus === "pending" && (
                        <Badge
                          variant="outline"
                          className="border-orange-300 bg-orange-50 text-xs font-semibold text-orange-800"
                        >
                          <AlertTriangle className="mr-1 h-3 w-3" />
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
                        </Badge>
                      )}
                      {item.reviewStatus === "published" &&
                        item.partnerSyncStatus === "sent" && (
                          <Badge
                            variant="outline"
                            className="border-emerald-200 bg-emerald-50 text-[11px] text-emerald-700"
                          >
                            <Send className="mr-1 h-2.5 w-2.5" />
                            Đã bắn đối tác
                          </Badge>
                        )}
                    </div>

                    <div>
                      <h2 className="truncate text-base font-bold text-gray-900">
                        {a.title || "Căn hộ chưa có địa chỉ hiển thị"}
                      </h2>
                      {a.address && (
                        <p className="truncate text-xs text-gray-500">
                          Địa chỉ chính xác: {a.address}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                      <span className="font-bold text-[#b88f1d]">
                        {a.price > 0 ? `${a.price} tr/tháng` : "Chưa rõ giá"}
                      </span>
                      <span className="text-gray-700">{roomLabel}</span>
                      <span className="text-gray-700">
                        {a.area > 0 ? `${a.area} m²` : "— m²"}
                      </span>
                      {a.commission && (
                        <span className="text-xs font-medium text-emerald-700">
                          HH: {a.commission}
                        </span>
                      )}
                      {a.landlordPhoneNumber && (
                        <span className="inline-flex items-center gap-1 text-xs text-gray-600">
                          <Phone className="h-3 w-3" />
                          {a.landlordPhoneNumber}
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
                                        setCompareTarget({
                                          draftItem: item,
                                          initialMatchId: d.id,
                                        })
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
                              onClick={() => {
                                setPreviewItem(item);
                                setActivePhoto(cover || null);
                              }}
                            >
                              Xem nhanh
                            </button>{" "}
                            để đối chiếu đầy đủ.
                          </p>
                        )}
                      </div>
                    )}

                    {(a.electricityFee ||
                      a.waterFee ||
                      a.internetFee ||
                      a.notes) && (
                      <p className="line-clamp-2 text-xs text-gray-600">
                        {[
                          a.electricityFee ? `Điện: ${a.electricityFee}` : "",
                          a.waterFee ? `Nước: ${a.waterFee}` : "",
                          a.internetFee ? `Mạng: ${a.internetFee}` : "",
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
                            Lược {item.truncatedImageCount} ảnh vượt giới hạn 15 ảnh
                          </span>
                        )}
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
                        onClick={() => {
                          setPreviewItem(item);
                          setActivePhoto(cover || null);
                        }}
                      >
                        <Eye className="mr-1 h-3.5 w-3.5" />
                        Xem nhanh
                      </Button>

                      {item.reviewStatus === "pending" && (
                        <>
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
          {filteredItems.length > DRAFT_PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3 text-xs text-gray-600">
              <span>
                Đang hiển thị{" "}
                <strong className="text-gray-900">{displayedItems.length}</strong> /{" "}
                <strong className="text-gray-900">{filteredItems.length}</strong> bản nháp
                (50 căn/trang để mượt &amp; tiết kiệm reads).
              </span>
              {remainingCount > 0 && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() =>
                      setVisibleCount((prev) => prev + DRAFT_PAGE_SIZE)
                    }
                  >
                    Xem thêm {Math.min(DRAFT_PAGE_SIZE, remainingCount)} căn
                  </Button>
                  {remainingCount > DRAFT_PAGE_SIZE && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 text-xs text-gray-600"
                      onClick={() => setVisibleCount(filteredItems.length)}
                    >
                      Hiện tất cả ({filteredItems.length})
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

                {previewItem.apartment.imageUrls.length > 0 && (
                  <div className="space-y-2">
                    <div className="aspect-video w-full overflow-hidden rounded-lg border border-gray-200 bg-black/90">
                      <img
                        src={activePhoto || previewItem.apartment.imageUrls[0]}
                        alt={previewItem.apartment.title}
                        className="h-full w-full object-contain"
                      />
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {previewItem.apartment.imageUrls.map((url, idx) => (
                        <button
                          key={url}
                          type="button"
                          onClick={() => setActivePhoto(url)}
                          className={cn(
                            "h-16 w-20 shrink-0 overflow-hidden rounded-md border-2 transition-all",
                            (activePhoto ||
                              previewItem.apartment.imageUrls[0]) === url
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
                )}

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Mô tả thô sẽ điền vào form (đã ẩn địa chỉ &amp; SĐT)
                    </span>
                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-amber-200 bg-amber-50/40 p-3 font-sans text-xs leading-relaxed text-gray-800">
                      {previewItem.apartment.details || "(Trống)"}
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
                        onClick={() => void handleCopyRaw(previewItem.rawText)}
                      >
                        <Copy className="mr-1 h-3 w-3" />
                        Copy
                      </Button>
                    </div>
                    <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-gray-200 bg-gray-50 p-3 font-sans text-xs leading-relaxed text-gray-700">
                      {previewItem.rawText || "(Trống)"}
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
                : `Xóa vĩnh viễn "${deleteTarget?.apartment.title || ""}" và dọn sạch ${deleteTarget?.storagePaths?.length || 0} ảnh trên Firebase Storage.`}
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
          if (!open) {
            setBulkDialog(null);
            setBulkDeleteLive(false);
            setBulkConfirmText("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{bulkDialog?.title}</DialogTitle>
            <DialogDescription>{bulkDialog?.description}</DialogDescription>
          </DialogHeader>

          {bulkDialog?.hasPublished && (
            <div className="space-y-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
              <label className="flex cursor-pointer items-start gap-2 font-medium">
                <Checkbox
                  checked={bulkDeleteLive}
                  onCheckedChange={(v) => setBulkDeleteLive(Boolean(v))}
                  className="mt-0.5"
                />
                <span>
                  Xóa luôn CẢ các căn hộ đã lỡ đăng live thuộc nhóm này khỏi Database &amp; Storage
                </span>
              </label>
              {bulkDeleteLive && (
                <Input
                  value={bulkConfirmText}
                  onChange={(e) => setBulkConfirmText(e.target.value)}
                  placeholder="Nhập XOA để xác nhận"
                  className="h-8 bg-white text-xs"
                />
              )}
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
              disabled={
                bulkBusy ||
                (bulkDeleteLive &&
                  bulkConfirmText.trim().toUpperCase() !== "XOA")
              }
            >
              {bulkBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Xác nhận xóa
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
          onApartmentPushed={(aptId) =>
            setPushedAptIds((prev) => new Set(prev).add(aptId))
          }
          onApartmentPhoneUpdated={(aptId) =>
            setSyncedPhoneAptIds((prev) => new Set(prev).add(aptId))
          }
        />
      )}
    </div>
  );
}
