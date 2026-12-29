"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  BellRing,
  Building2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  Inbox,
  Loader2,
  MapPin,
  Pencil,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import DuplicateWarningPanel from "@/components/duplicate-warning-panel";
import {
  ADMIN_PATH,
  APARTMENT_CATEGORIES,
  ROOM_TYPES,
  getApartmentCategoryMeta,
} from "@/lib/constants";
import { getPublicListingCode } from "@/lib/source-code";
import type {
  PartnerApartmentInboxItem,
  PartnerInboxReviewStatus,
  PartnerStatusReminderItem,
  PartnerStatusReminderStatus,
  PartnerSyncOutboxItem,
} from "@/lib/partner-sync";
import type { ApartmentCategory, ApartmentStatus } from "@/lib/types";
import { copyTextNow } from "@/lib/web-share";
import { cn } from "@/lib/utils";

interface SyncConfigStatus {
  enabled: boolean;
  siteId: string;
  targetUrl: string;
  targetUrls?: string[];
  targetConfigured: boolean;
  secretConfigured: boolean;
  allowedOriginSites: string[];
}

const INBOX_PAGE_SIZE = 12;
const REMINDER_PAGE_SIZE = 12;
const OUTBOX_PAGE_SIZE = 20;

function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs text-stone-600">
      <span>
        Hiển thị{" "}
        <strong className="text-stone-900">
          {start}–{end}
        </strong>{" "}
        / <strong className="text-stone-900">{totalItems}</strong> mục (Trang{" "}
        <strong className="text-stone-900">{page}</strong>/{totalPages})
      </span>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="h-8 rounded-lg px-2.5 text-xs gap-1"
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Trước
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="h-8 rounded-lg px-2.5 text-xs gap-1"
        >
          Sau <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

function AdminPartnerSyncPageInner() {
  const { user, userData, loading } = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const [configStatus, setConfigStatus] = useState<SyncConfigStatus | null>(
    null,
  );
  const [inboxItems, setInboxItems] = useState<PartnerApartmentInboxItem[]>([]);
  const [outboxItems, setOutboxItems] = useState<PartnerSyncOutboxItem[]>([]);
  const [reminders, setReminders] = useState<PartnerStatusReminderItem[]>([]);
  const [fetching, setFetching] = useState(true);

  const initialTabParam = searchParams.get("tab");
  const [mainTab, setMainTab] = useState<"inbox" | "reminders" | "outbox">(
    initialTabParam === "reminders"
      ? "reminders"
      : initialTabParam === "outbox"
        ? "outbox"
        : "inbox",
  );
  const [inboxStatusFilter, setInboxStatusFilter] = useState<
    "all" | PartnerInboxReviewStatus
  >("pending");
  const [reminderStatusFilter, setReminderStatusFilter] = useState<
    "all" | PartnerStatusReminderStatus
  >("pending");
  const [selectedReminderIds, setSelectedReminderIds] = useState<Set<string>>(
    new Set(),
  );
  const [selectedInboxIds, setSelectedInboxIds] = useState<Set<string>>(
    new Set(),
  );
  const [selectedOutboxIds, setSelectedOutboxIds] = useState<Set<string>>(
    new Set(),
  );
  const [inboxPage, setInboxPage] = useState(1);
  const [reminderPage, setReminderPage] = useState(1);
  const [outboxPage, setOutboxPage] = useState(1);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [bulkDeleteBusy, setBulkDeleteBusy] = useState(false);
  const [resolvingReminderId, setResolvingReminderId] = useState<string | null>(
    null,
  );
  const [bulkReminderBusy, setBulkReminderBusy] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);

  useEffect(() => {
    const tab = searchParams.get("tab");
    if (tab === "reminders" || tab === "outbox" || tab === "inbox") {
      setMainTab(tab);
    }
  }, [searchParams]);

  // Modal xem trước & duyệt căn hộ từ đối tác
  const [selectedItem, setSelectedItem] =
    useState<PartnerApartmentInboxItem | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSourceCode, setEditSourceCode] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editCommission, setEditCommission] = useState("");
  const [editCategory, setEditCategory] =
    useState<ApartmentCategory>("serviced_apartment");
  const [editStatus, setEditStatus] = useState<ApartmentStatus>("available");
  const [reviewNotes, setReviewNotes] = useState("");
  const [isReviewing, setIsReviewing] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const isAdmin =
    userData?.role === "admin" || userData?.role === "director";

  const loadData = useCallback(async () => {
    if (!user || !isAdmin) {
      setFetching(false);
      return;
    }
    setFetching(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/partner-sync/inbox", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể tải dữ liệu đồng bộ.");
      setConfigStatus(data.configStatus || null);
      setInboxItems(Array.isArray(data.inboxItems) ? data.inboxItems : []);
      setOutboxItems(Array.isArray(data.outboxItems) ? data.outboxItems : []);
      setReminders(
        Array.isArray(data.statusReminders) ? data.statusReminders : [],
      );
      setSelectedReminderIds(new Set());
      setSelectedInboxIds(new Set());
      setSelectedOutboxIds(new Set());
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi tải dữ liệu đồng bộ",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setFetching(false);
    }
  }, [user, isAdmin, toast]);

  useEffect(() => {
    if (!loading) void loadData();
  }, [loading, loadData]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    inboxItems.forEach((i) => {
      if (i.reviewStatus === "pending") pending += 1;
      else if (i.reviewStatus === "approved") approved += 1;
      else if (i.reviewStatus === "rejected") rejected += 1;
    });
    let pendingReminders = 0;
    let appliedReminders = 0;
    let dismissedReminders = 0;
    reminders.forEach((r) => {
      if (r.reminderStatus === "pending") pendingReminders += 1;
      else if (r.reminderStatus === "applied") appliedReminders += 1;
      else if (r.reminderStatus === "dismissed") dismissedReminders += 1;
    });
    const failedOutbox = outboxItems.filter((o) => o.status === "failed").length;
    return {
      pending,
      approved,
      rejected,
      pendingReminders,
      appliedReminders,
      dismissedReminders,
      failedOutbox,
    };
  }, [inboxItems, outboxItems, reminders]);

  const filteredReminders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return reminders.filter((item) => {
      if (
        reminderStatusFilter !== "all" &&
        item.reminderStatus !== reminderStatusFilter
      ) {
        return false;
      }
      if (!q) return true;
      const blob = [
        item.originSiteId,
        item.originApartmentId,
        item.title,
        item.sourceCode,
        item.address,
        item.district,
        item.matchedSourceCode,
        item.matchedTitle,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [reminders, reminderStatusFilter, searchTerm]);

  const filteredInbox = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return inboxItems.filter((item) => {
      if (
        inboxStatusFilter !== "all" &&
        item.reviewStatus !== inboxStatusFilter
      ) {
        return false;
      }
      if (!q) return true;
      const a = item.apartment;
      const blob = [
        item.originSiteId,
        item.originApartmentId,
        a.title,
        a.sourceCode,
        a.district,
        a.address,
        a.landlordPhoneNumber,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [inboxItems, inboxStatusFilter, searchTerm]);

  const filteredOutbox = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return outboxItems;
    return outboxItems.filter((row) => {
      const blob = [
        row.apartmentId,
        row.title,
        row.sourceCode,
        row.district,
        row.lastError,
        row.partnerInboxId,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [outboxItems, searchTerm]);

  const inboxTotalPages = Math.max(
    1,
    Math.ceil(filteredInbox.length / INBOX_PAGE_SIZE),
  );
  const safeInboxPage = Math.min(inboxPage, inboxTotalPages);
  const pagedInbox = useMemo(
    () =>
      filteredInbox.slice(
        (safeInboxPage - 1) * INBOX_PAGE_SIZE,
        safeInboxPage * INBOX_PAGE_SIZE,
      ),
    [filteredInbox, safeInboxPage],
  );

  const reminderTotalPages = Math.max(
    1,
    Math.ceil(filteredReminders.length / REMINDER_PAGE_SIZE),
  );
  const safeReminderPage = Math.min(reminderPage, reminderTotalPages);
  const pagedReminders = useMemo(
    () =>
      filteredReminders.slice(
        (safeReminderPage - 1) * REMINDER_PAGE_SIZE,
        safeReminderPage * REMINDER_PAGE_SIZE,
      ),
    [filteredReminders, safeReminderPage],
  );

  const outboxTotalPages = Math.max(
    1,
    Math.ceil(filteredOutbox.length / OUTBOX_PAGE_SIZE),
  );
  const safeOutboxPage = Math.min(outboxPage, outboxTotalPages);
  const pagedOutbox = useMemo(
    () =>
      filteredOutbox.slice(
        (safeOutboxPage - 1) * OUTBOX_PAGE_SIZE,
        safeOutboxPage * OUTBOX_PAGE_SIZE,
      ),
    [filteredOutbox, safeOutboxPage],
  );

  useEffect(() => {
    setInboxPage(1);
    setReminderPage(1);
    setOutboxPage(1);
  }, [searchTerm, inboxStatusFilter, reminderStatusFilter, mainTab]);

  const openReviewModal = (item: PartnerApartmentInboxItem) => {
    setSelectedItem(item);
    setPreviewImage(null);
    setEditTitle(item.apartment.title || "");
    setEditSourceCode(item.apartment.sourceCode || "");
    setEditAddress(item.apartment.address || item.apartment.district || "");
    setEditPhone(item.apartment.landlordPhoneNumber || "");
    setEditCommission(
      item.apartment.commission !== undefined &&
        item.apartment.commission !== null
        ? String(item.apartment.commission)
        : "",
    );
    setEditCategory(
      (item.apartment.category as ApartmentCategory) || "serviced_apartment",
    );
    setEditStatus(
      item.apartment.status === "rented" ? "rented" : "available",
    );
    setReviewNotes(item.reviewNotes || "");
  };

  const handleReviewDecision = async (decision: "approve" | "reject") => {
    if (!user || !selectedItem || isReviewing) return;

    setIsReviewing(true);
    try {
      const token = await user.getIdToken();
      const body =
        decision === "reject"
          ? { decision: "reject", reviewNotes: reviewNotes.trim() }
          : {
              decision: "approve",
              title: editTitle.trim(),
              sourceCode: editSourceCode.trim(),
              address: editAddress.trim(),
              landlordPhoneNumber: editPhone.trim(),
              commission: editCommission.trim(),
              category: editCategory,
              status: editStatus,
              reviewNotes: reviewNotes.trim(),
            };

      const res = await fetch(
        `/api/partner-sync/inbox/${encodeURIComponent(selectedItem.id)}/review`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Thao tác duyệt thất bại.");
      }

      if (decision === "approve") {
        const publicCode = getPublicListingCode(
          data.importedApartmentId || "",
          data.importedPublicNumber,
        );
        toast({
          title: `Đã duyệt & nhập kho căn ${publicCode}!`,
          description: `Đã sao chép độc lập ${data.mirroredImageCount || 0} ảnh vào Firebase Storage nội bộ${
            data.failedImageCount ? ` (${data.failedImageCount} ảnh lỗi)` : ""
          }.`,
          className: "bg-emerald-50 text-emerald-900 border-emerald-200",
        });
      } else {
        toast({
          title: "Đã từ chối căn hộ từ đối tác.",
        });
      }

      setSelectedItem(null);
      await loadData();
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Không thể hoàn tất thao tác",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setIsReviewing(false);
    }
  };

  const handleRetryOutbox = async (apartmentId: string) => {
    if (!user || retryingId) return;
    setRetryingId(apartmentId);
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/partner-sync/outbox/${encodeURIComponent(apartmentId)}/retry`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gửi lại thất bại.");
      }
      toast({
        title: "Đã gửi lại đồng bộ sang đối tác thành công!",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
      await loadData();
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Gửi lại thất bại",
        description: err instanceof Error ? err.message : "Vui lòng kiểm tra cấu hình.",
      });
    } finally {
      setRetryingId(null);
    }
  };

  const toggleReminderSelect = (id: string) => {
    setSelectedReminderIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFilteredReminders = () => {
    const ids = filteredReminders.map((r) => r.id);
    const allSelected =
      ids.length > 0 && ids.every((id) => selectedReminderIds.has(id));
    setSelectedReminderIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        ids.forEach((id) => next.delete(id));
      } else {
        ids.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleResolveReminder = async (
    item: PartnerStatusReminderItem,
    decision: "apply_push" | "apply_status" | "dismiss",
  ) => {
    if (!user || resolvingReminderId) return;
    setResolvingReminderId(item.id);
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/partner-sync/status-reminders/${encodeURIComponent(item.id)}/resolve`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ decision }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Không thể xử lý nhắc nhở.");
      }
      toast({
        title:
          decision === "dismiss"
            ? "Đã bỏ qua nhắc nhở."
            : decision === "apply_push"
              ? "Đã đồng bộ & Push căn hộ lên đầu!"
              : "Đã đồng bộ trạng thái căn hộ!",
        className:
          decision === "dismiss"
            ? undefined
            : "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
      await loadData();
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Không thể đồng bộ nhắc nhở",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setResolvingReminderId(null);
    }
  };

  const handleBulkResolveReminders = async (
    decision: "apply_auto" | "apply_push" | "dismiss",
  ) => {
    const ids = Array.from(selectedReminderIds);
    if (!user || ids.length === 0 || bulkReminderBusy) return;
    setBulkReminderBusy(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/partner-sync/status-reminders/bulk-resolve", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ids, decision }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Không thể xử lý hàng loạt.");
      }
      toast({
        title:
          decision === "dismiss"
            ? `Đã bỏ qua ${data.appliedCount || 0} nhắc nhở.`
            : `Đã đồng bộ ${data.appliedCount || 0} căn hộ!`,
        description:
          data.skippedCount > 0
            ? `${data.skippedCount} mục chưa khớp căn nội bộ được giữ nguyên.`
            : undefined,
        className:
          decision === "dismiss"
            ? undefined
            : "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
      await loadData();
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi xử lý hàng loạt",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBulkReminderBusy(false);
    }
  };

  const toggleInboxSelect = (id: string) => {
    setSelectedInboxIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPageInbox = () => {
    const ids = pagedInbox.map((i) => i.id);
    const allSelected =
      ids.length > 0 && ids.every((id) => selectedInboxIds.has(id));
    setSelectedInboxIds((prev) => {
      const next = new Set(prev);
      if (allSelected) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  };

  const toggleOutboxSelect = (id: string) => {
    setSelectedOutboxIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPageOutbox = () => {
    const ids = pagedOutbox.map((i) => i.id);
    const allSelected =
      ids.length > 0 && ids.every((id) => selectedOutboxIds.has(id));
    setSelectedOutboxIds((prev) => {
      const next = new Set(prev);
      if (allSelected) ids.forEach((id) => next.delete(id));
      else ids.forEach((id) => next.add(id));
      return next;
    });
  };

  const handleDeleteSyncItems = async (
    kind: "inbox" | "reminder" | "outbox",
    ids: string[],
  ) => {
    const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
    if (!user || uniqueIds.length === 0 || bulkDeleteBusy || deletingKey) return;
    if (uniqueIds.length === 1) {
      setDeletingKey(`${kind}:${uniqueIds[0]}`);
    } else {
      setBulkDeleteBusy(true);
    }
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/partner-sync/items", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ kind, ids: uniqueIds }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Không thể xóa bản ghi.");
      }
      const deletedSet = new Set(uniqueIds);
      if (kind === "inbox") {
        setInboxItems((prev) => prev.filter((item) => !deletedSet.has(item.id)));
        setSelectedInboxIds((prev) => {
          const next = new Set(prev);
          uniqueIds.forEach((id) => next.delete(id));
          return next;
        });
      } else if (kind === "reminder") {
        setReminders((prev) => prev.filter((item) => !deletedSet.has(item.id)));
        setSelectedReminderIds((prev) => {
          const next = new Set(prev);
          uniqueIds.forEach((id) => next.delete(id));
          return next;
        });
      } else {
        setOutboxItems((prev) => prev.filter((item) => !deletedSet.has(item.id)));
        setSelectedOutboxIds((prev) => {
          const next = new Set(prev);
          uniqueIds.forEach((id) => next.delete(id));
          return next;
        });
      }
      toast({
        title:
          uniqueIds.length === 1
            ? "Đã xóa nhanh bản ghi đồng bộ."
            : `Đã xóa ${data.deletedCount || uniqueIds.length} bản ghi đồng bộ.`,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Xóa thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDeletingKey(null);
      setBulkDeleteBusy(false);
    }
  };

  const inboundEndpoint =
    typeof window !== "undefined"
      ? `${window.location.origin}/api/partner-sync/apartments`
      : "/api/partner-sync/apartments";

  if (loading || fetching) {
    return (
      <div className="flex items-center justify-center py-24 text-stone-500 gap-2">
        <Loader2 className="h-6 w-6 animate-spin text-emerald-700" />
        <span>Đang tải khu vực Đồng bộ đối tác...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 flex items-center gap-2.5">
            <ArrowLeftRight className="h-7 w-7 text-emerald-700" />
            Đồng bộ căn hộ đối tác (2 chiều)
          </h1>
          <p className="text-sm text-stone-500 mt-1">
            Duyệt căn hộ đối tác gửi đến (tự tải &amp; lưu ảnh độc lập về
            Firebase Storage nội bộ) và theo dõi chiều gửi đi.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={loadData}
          className="h-10 rounded-xl gap-1.5 text-xs font-semibold"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Tải lại
        </Button>
      </div>

      {/* Trạng thái cấu hình kết nối 2 chiều */}
      {configStatus && (
        <div
          className={cn(
            "rounded-2xl border p-4 text-xs space-y-2.5",
            configStatus.enabled &&
              configStatus.targetConfigured &&
              configStatus.secretConfigured
              ? "border-emerald-200 bg-emerald-50/50 text-emerald-950"
              : "border-amber-200 bg-amber-50/60 text-amber-950",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span className="font-bold">
                Mã hệ thống (SITE_ID):{" "}
                <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono">
                  {configStatus.siteId}
                </code>
              </span>
              <span>·</span>
              <span>
                Chiều gửi đi:{" "}
                <strong>
                  {configStatus.enabled && configStatus.targetConfigured
                    ? "Đang bật"
                    : "Chưa bật / Thiếu URL"}
                </strong>
              </span>
              <span>·</span>
              <span>
                Khóa bí mật HMAC:{" "}
                <strong>
                  {configStatus.secretConfigured ? "Đã cấu hình ✓" : "Chưa cấu hình"}
                </strong>
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                if (copyTextNow(inboundEndpoint)) {
                  setCopiedEndpoint(true);
                  toast({ title: "Đã sao chép API đầu nhận của website này!" });
                  window.setTimeout(() => setCopiedEndpoint(false), 1800);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-black/10 bg-white px-2.5 py-1 font-semibold text-stone-700 hover:bg-stone-50"
            >
              {copiedEndpoint ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" /> Đã copy API nhận
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" /> Copy URL đầu nhận
                </>
              )}
            </button>
          </div>

          {configStatus.targetUrls && configStatus.targetUrls.length > 0 && (
            <div className="text-[11px] opacity-90 flex flex-wrap items-center gap-1.5">
              <span className="font-semibold">Đầu đích gửi sang đối tác (ưu tiên theo thứ tự):</span>
              {configStatus.targetUrls.map((url, idx) => (
                <code
                  key={url}
                  className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10px] break-all"
                >
                  {idx === 0 ? "Chính: " : `Dự phòng ${idx}: `}
                  {url.replace(/^https?:\/\//i, "").replace(/\/api\/partner-sync\/apartments$/i, "")}
                </code>
              ))}
            </div>
          )}

          {(!configStatus.enabled ||
            !configStatus.targetConfigured ||
            !configStatus.secretConfigured) && (
            <p className="text-[11px] leading-relaxed opacity-90">
              Để kích hoạt đồng bộ 2 chiều, khai báo các biến môi trường trong{" "}
              <code>.env</code> / App Hosting:{" "}
              <code>PARTNER_SYNC_ENABLED=true</code>,{" "}
              <code>PARTNER_SYNC_SITE_ID</code>,{" "}
              <code>PARTNER_SYNC_TARGET_URL</code> (trỏ tới{" "}
              <code>/api/partner-sync/apartments</code> của bên đối tác) và{" "}
              <code>PARTNER_SYNC_SECRET</code> (trùng nhau giữa 2 website).
            </p>
          )}
        </div>
      )}

      {/* 3 Tab chính: Hộp thư nhận vs Nhắc cập nhật & Push vs Nhật ký gửi đi */}
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 pb-3">
        <button
          type="button"
          onClick={() => setMainTab("inbox")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors",
            mainTab === "inbox"
              ? "bg-[#0b3b2c] text-emerald-100"
              : "bg-white border border-stone-200 text-stone-700 hover:bg-stone-50",
          )}
        >
          <Inbox className="h-4 w-4" />
          Hộp thư nhận từ đối tác ({counts.pending} chờ duyệt)
        </button>

        <button
          type="button"
          onClick={() => setMainTab("reminders")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors",
            mainTab === "reminders"
              ? "bg-[#0b3b2c] text-emerald-100"
              : "bg-white border border-stone-200 text-stone-700 hover:bg-stone-50",
          )}
        >
          <BellRing className="h-4 w-4" />
          Nhắc cập nhật &amp; Push
          {counts.pendingReminders > 0 && (
            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
              {counts.pendingReminders}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setMainTab("outbox")}
          className={cn(
            "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-colors",
            mainTab === "outbox"
              ? "bg-[#0b3b2c] text-emerald-100"
              : "bg-white border border-stone-200 text-stone-700 hover:bg-stone-50",
          )}
        >
          <Send className="h-4 w-4" />
          Nhật ký gửi sang đối tác ({outboxItems.length})
          {counts.failedOutbox > 0 && (
            <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] text-white">
              {counts.failedOutbox} lỗi
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: HỘP THƯ CHỜ DUYỆT TỪ ĐỐI TÁC */}
      {mainTab === "inbox" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: "pending", label: `Chờ duyệt (${counts.pending})` },
                  { key: "approved", label: `Đã duyệt (${counts.approved})` },
                  { key: "rejected", label: `Từ chối (${counts.rejected})` },
                  { key: "all", label: `Tất cả (${inboxItems.length})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => {
                    setInboxStatusFilter(pill.key);
                    setSelectedInboxIds(new Set());
                  }}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors",
                    inboxStatusFilter === pill.key
                      ? "border-stone-900 bg-stone-900 text-white"
                      : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50",
                  )}
                >
                  {pill.label}
                </button>
              ))}

              {pagedInbox.length > 0 && (
                <label className="ml-1 inline-flex cursor-pointer select-none items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100">
                  <Checkbox
                    checked={
                      pagedInbox.length > 0 &&
                      pagedInbox.every((i) => selectedInboxIds.has(i.id))
                    }
                    onCheckedChange={toggleSelectPageInbox}
                    aria-label="Chọn trang hiện tại"
                  />
                  <span>Chọn trang này ({pagedInbox.length})</span>
                </label>
              )}
            </div>

            <div className="relative sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm tiêu đề, mã nguồn, quận..."
                className="w-full h-9 rounded-xl border border-stone-200 bg-white pl-9 pr-3 text-xs sm:text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          {selectedInboxIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800">
                <span>
                  Đã chọn <strong>{selectedInboxIds.size}</strong> căn trong hộp thư
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedInboxIds(new Set())}
                  disabled={bulkDeleteBusy}
                  className="rounded px-2 py-0.5 text-stone-500 hover:bg-white hover:text-stone-900"
                >
                  Bỏ chọn
                </button>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={bulkDeleteBusy}
                onClick={() =>
                  void handleDeleteSyncItems(
                    "inbox",
                    Array.from(selectedInboxIds),
                  )
                }
                className="h-8 rounded-lg border-rose-300 bg-white text-rose-700 hover:bg-rose-100 text-xs font-bold gap-1.5"
              >
                {bulkDeleteBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                Xóa nhanh đã chọn ({selectedInboxIds.size})
              </Button>
            </div>
          )}

          {filteredInbox.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-12 text-center space-y-2">
              <Inbox className="mx-auto h-10 w-10 text-stone-300" />
              <p className="font-semibold text-stone-700">
                Chưa có căn hộ nào trong mục này.
              </p>
              <p className="text-xs text-stone-500">
                Khi website đối tác tạo căn hộ gốc mới và gửi qua API đồng bộ,
                căn hộ sẽ xuất hiện tại đây để bạn xem trước và duyệt nhập kho.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {pagedInbox.map((item) => {
                const a = item.apartment;
                const catLabel = getApartmentCategoryMeta(a.category).label;
                const roomLabel =
                  ROOM_TYPES.find((r) => r.value === a.roomType)?.label ||
                  a.roomType;
                const importedCode = item.importedApartmentId
                  ? getPublicListingCode(
                      item.importedApartmentId,
                      item.importedPublicNumber,
                    )
                  : "";
                const isSelected = selectedInboxIds.has(item.id);
                const isDeletingThis = deletingKey === `inbox:${item.id}`;

                return (
                  <div
                    key={item.id}
                    className={cn(
                      "flex flex-col sm:flex-row gap-3.5 rounded-2xl border bg-white p-3.5 shadow-xs transition-colors",
                      isSelected
                        ? "border-rose-300 bg-rose-50/20"
                        : "border-stone-200",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => openReviewModal(item)}
                      className="relative aspect-[4/3] sm:w-40 shrink-0 overflow-hidden rounded-xl bg-stone-100 text-left group"
                    >
                      {a.imageUrls?.[0] ? (
                        <img
                          src={a.imageUrls[0]}
                          alt={a.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-stone-400">
                          <Building2 className="h-8 w-8" />
                        </div>
                      )}
                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/75 px-2 py-0.5 text-[10px] font-bold text-white">
                        <ImageIcon className="h-3 w-3" /> {a.imageUrls?.length || 0}
                      </span>
                    </button>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Checkbox
                              checked={isSelected}
                              onCheckedChange={() => toggleInboxSelect(item.id)}
                              aria-label={`Chọn căn ${a.title}`}
                            />
                            <span className="rounded bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                              Nguồn: {item.originSiteId}
                            </span>
                            {a.sourceCode && (
                              <span className="rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                {a.sourceCode}
                              </span>
                            )}
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 text-[10px] font-bold",
                                item.reviewStatus === "approved"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : item.reviewStatus === "rejected"
                                    ? "bg-rose-100 text-rose-800"
                                    : "bg-amber-100 text-amber-900",
                              )}
                            >
                              {item.reviewStatus === "approved"
                                ? `Đã duyệt (${importedCode})`
                                : item.reviewStatus === "rejected"
                                  ? "Đã từ chối"
                                  : "Chờ duyệt"}
                            </span>
                          </div>
                        </div>

                        <h3 className="line-clamp-1 text-sm sm:text-base font-bold text-stone-900">
                          {a.title}
                        </h3>

                        <p className="text-xs text-stone-600">
                          <strong className="text-emerald-700 text-sm">
                            {a.price} tr
                          </strong>{" "}
                          · {a.area}m² · {catLabel} · {roomLabel} · {a.district}
                        </p>

                        <p className="text-[11px] text-stone-500">
                          Nhận lúc:{" "}
                          {item.receivedAt
                            ? new Date(item.receivedAt).toLocaleString("vi-VN")
                            : "--"}
                          {a.commission ? ` · HH: ${a.commission}` : ""}
                        </p>

                        {item.reviewStatus === "approved" && (
                          <p className="text-[11px] font-medium text-emerald-700">
                            Đã lưu độc lập {item.mirroredImageCount || 0} ảnh vào
                            Storage nội bộ
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100">
                        {item.reviewStatus === "pending" ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => openReviewModal(item)}
                            className="h-8 rounded-lg bg-[#0b3b2c] hover:bg-[#114e3a] text-emerald-100 text-xs font-bold gap-1.5"
                          >
                            <Eye className="h-3.5 w-3.5" /> Xem trước &amp; Duyệt
                          </Button>
                        ) : item.reviewStatus === "approved" &&
                          item.importedApartmentId ? (
                          <>
                            <Link
                              href={`/${ADMIN_PATH}/apartments/${item.importedApartmentId}/edit`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-stone-900 px-3 text-xs font-semibold text-white hover:bg-stone-800"
                            >
                              <Pencil className="h-3.5 w-3.5" /> Chỉnh sửa căn hộ
                            </Link>
                            <Link
                              href={`/apartments/${item.importedApartmentId}`}
                              target="_blank"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                            >
                              Xem web <ExternalLink className="h-3 w-3" />
                            </Link>
                          </>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openReviewModal(item)}
                            className="h-8 rounded-lg text-xs gap-1"
                          >
                            <Eye className="h-3.5 w-3.5" /> Xem lại
                          </Button>
                        )}

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isDeletingThis || bulkDeleteBusy}
                          onClick={() =>
                            void handleDeleteSyncItems("inbox", [item.id])
                          }
                          title="Xóa nhanh khỏi hộp thư đồng bộ (không ảnh hưởng căn đã nhập kho)"
                          className="ml-auto h-8 rounded-lg border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 text-xs gap-1"
                        >
                          {isDeletingThis ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          Xóa
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <PaginationBar
              page={safeInboxPage}
              totalPages={inboxTotalPages}
              totalItems={filteredInbox.length}
              pageSize={INBOX_PAGE_SIZE}
              onPageChange={setInboxPage}
            />
            </div>
          )}
        </div>
      )}

      {/* TAB 2: NHẮC CẬP NHẬT TRẠNG THÁI & PUSH TỪ ĐỐI TÁC (KHÔNG GIỚI HẠN) */}
      {mainTab === "reminders" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    key: "pending",
                    label: `Chờ xử lý (${counts.pendingReminders})`,
                  },
                  {
                    key: "applied",
                    label: `Đã đồng bộ (${counts.appliedReminders})`,
                  },
                  {
                    key: "dismissed",
                    label: `Đã bỏ qua (${counts.dismissedReminders})`,
                  },
                  { key: "all", label: `Tất cả (${reminders.length})` },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => {
                    setReminderStatusFilter(pill.key);
                    setSelectedReminderIds(new Set());
                  }}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold border transition-colors",
                    reminderStatusFilter === pill.key
                      ? "border-stone-900 bg-stone-900 text-white"
                      : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50",
                  )}
                >
                  {pill.label}
                </button>
              ))}

              {filteredReminders.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAllFilteredReminders}
                  className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  <Checkbox
                    checked={
                      filteredReminders.length > 0 &&
                      filteredReminders.every((r) =>
                        selectedReminderIds.has(r.id),
                      )
                    }
                    onCheckedChange={toggleSelectAllFilteredReminders}
                    aria-label="Chọn tất cả nhắc nhở"
                  />
                  <span>Chọn tất cả ({filteredReminders.length})</span>
                </button>
              )}
            </div>

            <div className="relative sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm mã nguồn, địa chỉ, quận..."
                className="w-full h-9 rounded-xl border border-stone-200 bg-white pl-9 pr-3 text-xs sm:text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          {selectedReminderIds.size > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-amber-50/70 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800">
                <span>
                  Đã chọn <strong>{selectedReminderIds.size}</strong> nhắc nhở
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedReminderIds(new Set())}
                  disabled={bulkReminderBusy}
                  className="rounded px-2 py-0.5 text-stone-500 hover:bg-white hover:text-stone-900"
                >
                  Bỏ chọn
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={bulkReminderBusy}
                  onClick={() => void handleBulkResolveReminders("apply_auto")}
                  className="h-8 rounded-lg bg-[#0b3b2c] hover:bg-[#114e3a] text-emerald-100 text-xs font-bold gap-1.5"
                >
                  {bulkReminderBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                  )}
                  Đồng bộ &amp; Push đã chọn
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={bulkReminderBusy || bulkDeleteBusy}
                  onClick={() => void handleBulkResolveReminders("dismiss")}
                  className="h-8 rounded-lg border-stone-300 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Bỏ qua đã chọn
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={bulkReminderBusy || bulkDeleteBusy}
                  onClick={() =>
                    void handleDeleteSyncItems(
                      "reminder",
                      Array.from(selectedReminderIds),
                    )
                  }
                  className="h-8 rounded-lg border-rose-300 bg-white text-rose-700 hover:bg-rose-50 text-xs font-bold gap-1"
                >
                  {bulkDeleteBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Xóa đã chọn
                </Button>
              </div>
            </div>
          )}

          {filteredReminders.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-12 text-center space-y-2">
              <BellRing className="mx-auto h-10 w-10 text-stone-300" />
              <p className="font-semibold text-stone-700">
                Chưa có nhắc nhở đồng bộ trạng thái nào.
              </p>
              <p className="text-xs text-stone-500 max-w-lg mx-auto">
                Khi website đối tác chỉnh sửa trạng thái căn hộ (Còn trống / Cần xác nhận / Tạm hết) hoặc Push căn hộ lên đầu, toàn bộ thông báo nhắc đồng bộ sẽ hiển thị đầy đủ tại đây (không giới hạn số lượng).
              </p>
            </div>
          ) : (
            <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {pagedReminders.map((rem) => {
                const isSelected = selectedReminderIds.has(rem.id);
                const isBusy = resolvingReminderId === rem.id;
                const isDeletingThis = deletingKey === `reminder:${rem.id}`;
                const actionLabel =
                  rem.action === "push"
                    ? "Push lên đầu & Còn trống"
                    : rem.action === "price_change"
                      ? `Đổi giá → ${rem.suggestedPrice || rem.price || 0} tr`
                      : rem.nextState === "available"
                        ? "Đổi sang Còn trống"
                        : rem.nextState === "unconfirmed"
                          ? "Đổi sang Cần xác nhận"
                          : "Đổi sang Tạm hết";
                const actionBadgeClass =
                  rem.action === "push" || rem.nextState === "available"
                    ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                    : rem.action === "price_change"
                      ? "bg-sky-100 text-sky-900 border-sky-200"
                      : rem.nextState === "unconfirmed"
                        ? "bg-amber-100 text-amber-900 border-amber-200"
                        : "bg-stone-200 text-stone-700 border-stone-300";
                const matchedPublic = rem.matchedApartmentId
                  ? getPublicListingCode(
                      rem.matchedApartmentId,
                      rem.matchedPublicNumber,
                    )
                  : "";

                return (
                  <div
                    key={rem.id}
                    className={cn(
                      "rounded-2xl border bg-white p-4 shadow-xs space-y-3 transition-colors",
                      isSelected
                        ? "border-amber-400 bg-amber-50/20"
                        : "border-stone-200",
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="pt-0.5">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleReminderSelect(rem.id)}
                            aria-label={`Chọn nhắc nhở ${rem.title}`}
                          />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                              Từ: {rem.originSiteId}
                            </span>
                            {rem.sourceCode && (
                              <span className="rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                {rem.sourceCode}
                              </span>
                            )}
                            <span
                              className={cn(
                                "rounded-full border px-2 py-0.5 text-[10px] font-bold",
                                actionBadgeClass,
                              )}
                            >
                              {actionLabel}
                            </span>
                            {rem.reminderStatus !== "pending" && (
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[10px] font-bold",
                                  rem.reminderStatus === "applied"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-stone-100 text-stone-500",
                                )}
                              >
                                {rem.reminderStatus === "applied"
                                  ? "Đã đồng bộ"
                                  : "Đã bỏ qua"}
                              </span>
                            )}
                          </div>

                          <h3 className="text-sm font-bold text-stone-900 line-clamp-1">
                            {rem.title}
                          </h3>
                          {rem.address && (
                            <p className="flex items-center gap-1 text-xs text-stone-600 line-clamp-1">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                              {rem.address}
                            </p>
                          )}
                          <p className="text-[11px] text-stone-500">
                            {rem.district || "Hà Nội"}
                            {rem.price ? ` · ${rem.price} tr/tháng` : ""}
                            {rem.updatedAt
                              ? ` · ${new Date(rem.updatedAt).toLocaleString("vi-VN")}`
                              : ""}
                            {rem.actorName ? ` · Bởi ${rem.actorName}` : ""}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-stone-200/80 bg-stone-50/70 px-3 py-2 text-xs">
                      {rem.matchedApartmentId ? (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-stone-700">
                            Khớp kho nội bộ:{" "}
                            <strong className="font-mono text-stone-900">
                              {matchedPublic}
                            </strong>
                            {rem.matchedSourceCode
                              ? ` (${rem.matchedSourceCode})`
                              : ""}
                          </span>
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/${ADMIN_PATH}/apartments/${rem.matchedApartmentId}/edit`}
                              target="_blank"
                              className="inline-flex items-center gap-1 font-semibold text-stone-700 hover:text-stone-950 hover:underline"
                            >
                              <Pencil className="h-3 w-3" /> Sửa
                            </Link>
                            <Link
                              href={`/apartments/${rem.matchedApartmentId}`}
                              target="_blank"
                              className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                            >
                              Xem web <ExternalLink className="h-3 w-3" />
                            </Link>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-amber-900">
                          <span>
                            Chưa khớp tự động căn hộ tương ứng trong kho nội bộ.
                          </span>
                          <Link
                            href={`/${ADMIN_PATH}/apartments?q=${encodeURIComponent(rem.sourceCode || rem.title)}`}
                            className="font-bold underline hover:text-amber-700"
                          >
                            Tìm trong danh sách căn hộ →
                          </Link>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {rem.matchedApartmentId && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isBusy || bulkReminderBusy}
                            onClick={() =>
                              void handleResolveReminder(
                                rem,
                                rem.action === "push" ||
                                  rem.nextState === "available"
                                  ? "apply_push"
                                  : "apply_status",
                              )
                            }
                            className="h-8 rounded-lg bg-[#0b3b2c] hover:bg-[#114e3a] text-emerald-100 text-xs font-bold gap-1.5"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ArrowUpCircle className="h-3.5 w-3.5" />
                            )}
                            {rem.action === "push" ||
                            (rem.action !== "price_change" &&
                              rem.nextState === "available")
                              ? "Đồng bộ & Push ngay"
                              : rem.action === "price_change"
                                ? `Đồng bộ giá: ${rem.suggestedPrice || rem.price || 0} tr`
                                : `Đồng bộ: ${
                                    rem.nextState === "unconfirmed"
                                      ? "Cần xác nhận"
                                      : "Tạm hết"
                                  }`}
                          </Button>
                          {rem.action !== "push" &&
                            rem.nextState !== "available" && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={isBusy || bulkReminderBusy}
                                onClick={() =>
                                  void handleResolveReminder(rem, "apply_push")
                                }
                                className="h-8 rounded-lg border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-xs font-semibold gap-1"
                              >
                                <ArrowUpCircle className="h-3.5 w-3.5" /> Push
                                lại Còn trống
                              </Button>
                            )}
                        </>
                      )}

                      {rem.reminderStatus !== "dismissed" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy || bulkReminderBusy}
                          onClick={() =>
                            void handleResolveReminder(rem, "dismiss")
                          }
                          className="h-8 rounded-lg border-stone-200 text-stone-600 hover:bg-stone-100 text-xs"
                        >
                          Bỏ qua
                        </Button>
                      )}

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isDeletingThis || bulkDeleteBusy || isBusy}
                        onClick={() =>
                          void handleDeleteSyncItems("reminder", [rem.id])
                        }
                        title="Xóa nhanh nhắc nhở này khỏi danh sách"
                        className="ml-auto h-8 rounded-lg border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 text-xs gap-1"
                      >
                        {isDeletingThis ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Xóa
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
            <PaginationBar
              page={safeReminderPage}
              totalPages={reminderTotalPages}
              totalItems={filteredReminders.length}
              pageSize={REMINDER_PAGE_SIZE}
              onPageChange={setReminderPage}
            />
            </div>
          )}
        </div>
      )}

      {/* TAB 3: NHẬT KÝ GỬI ĐI (OUTBOX) */}
      {mainTab === "outbox" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {pagedOutbox.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectPageOutbox}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  <Checkbox
                    checked={
                      pagedOutbox.length > 0 &&
                      pagedOutbox.every((r) => selectedOutboxIds.has(r.id))
                    }
                    onCheckedChange={toggleSelectPageOutbox}
                    aria-label="Chọn trang hiện tại"
                  />
                  <span>Chọn trang này ({pagedOutbox.length})</span>
                </button>
              )}
              {selectedOutboxIds.size > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={bulkDeleteBusy}
                  onClick={() =>
                    void handleDeleteSyncItems(
                      "outbox",
                      Array.from(selectedOutboxIds),
                    )
                  }
                  className="h-8 rounded-lg border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold gap-1"
                >
                  {bulkDeleteBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Xóa đã chọn ({selectedOutboxIds.size})
                </Button>
              )}
            </div>
            <div className="relative sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm tiêu đề, mã nguồn, quận..."
                className="w-full h-9 rounded-xl border border-stone-200 bg-white pl-9 pr-3 text-xs sm:text-sm outline-none focus:border-emerald-600"
              />
            </div>
          </div>

        <div className="rounded-2xl border border-stone-200 bg-white overflow-hidden">
          {filteredOutbox.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Send className="mx-auto h-10 w-10 text-stone-300" />
              <p className="font-semibold text-stone-700">
                Chưa có lượt gửi đồng bộ nào được ghi nhận.
              </p>
              <p className="text-xs text-stone-500">
                Khi bật đồng bộ và Admin/Giám đốc tạo căn hộ gốc mới ở trang Quản
                trị hoặc duyệt tin chủ nhà, hệ thống sẽ tự động gửi sang website đối tác và ghi log tại
                đây.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="bg-stone-50 text-stone-500 border-b border-stone-200">
                  <tr>
                    <th className="w-10 px-3 py-3"></th>
                    <th className="px-4 py-3 font-bold">Căn hộ gốc</th>
                    <th className="px-4 py-3 font-bold">Trạng thái</th>
                    <th className="px-4 py-3 font-bold">Lần thử</th>
                    <th className="px-4 py-3 font-bold">Ghi chú / Lỗi</th>
                    <th className="px-4 py-3 font-bold">Cập nhật</th>
                    <th className="px-4 py-3 font-bold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {pagedOutbox.map((row) => {
                    const isDeletingThis = deletingKey === `outbox:${row.id}`;
                    return (
                    <tr key={row.id} className="hover:bg-stone-50/70">
                      <td className="px-3 py-3">
                        <Checkbox
                          checked={selectedOutboxIds.has(row.id)}
                          onCheckedChange={() => toggleOutboxSelect(row.id)}
                          aria-label={`Chọn log ${row.title}`}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-stone-900">{row.title}</p>
                        <p className="text-[11px] text-stone-500">
                          {row.sourceCode ? `${row.sourceCode} · ` : ""}
                          {row.district}
                          {row.price ? ` · ${row.price} tr` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {row.status === "sent" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" /> Đã gửi
                            {row.duplicateOnPartner ? " (đã có)" : ""}
                          </span>
                        ) : row.status === "queued" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 font-bold text-sky-800">
                            <Loader2 className="h-3 w-3 animate-spin" /> Đang gửi nền
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 font-bold text-rose-800">
                            <AlertCircle className="h-3 w-3" /> Lỗi gửi
                            {row.httpStatus ? ` (${row.httpStatus})` : ""}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold text-stone-700">
                        {row.attempts}
                      </td>
                      <td className="px-4 py-3 max-w-xs truncate text-stone-600">
                        {row.lastError ||
                          (row.status === "queued"
                            ? "Đang gửi ngầm sang đối tác..."
                            : row.partnerInboxId
                              ? `Inbox đối tác: ${row.partnerInboxId}`
                              : "Thành công")}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-stone-500">
                        {row.updatedAt
                          ? new Date(row.updatedAt).toLocaleString("vi-VN")
                          : "--"}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={retryingId === row.apartmentId}
                            onClick={() => handleRetryOutbox(row.apartmentId)}
                            className="h-8 rounded-lg text-xs gap-1"
                          >
                            {retryingId === row.apartmentId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3 w-3" />
                            )}
                            Gửi lại
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isDeletingThis || bulkDeleteBusy}
                            onClick={() =>
                              void handleDeleteSyncItems("outbox", [row.id])
                            }
                            title="Xóa bản ghi nhật ký này"
                            className="h-8 w-8 p-0 rounded-lg border-rose-200 text-rose-600 hover:bg-rose-50"
                          >
                            {isDeletingThis ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <PaginationBar
          page={safeOutboxPage}
          totalPages={outboxTotalPages}
          totalItems={filteredOutbox.length}
          pageSize={OUTBOX_PAGE_SIZE}
          onPageChange={setOutboxPage}
        />
        </div>
      )}

      {/* MODAL XEM TRƯỚC & DUYỆT CĂN HỘ TỪ ĐỐI TÁC */}
      <Dialog
        open={Boolean(selectedItem)}
        onOpenChange={(open) => {
          if (!open && !isReviewing) {
            setSelectedItem(null);
            setPreviewImage(null);
          }
        }}
      >
        <DialogContent className="bg-white max-w-3xl max-h-[92dvh] overflow-hidden flex flex-col p-0 gap-0 rounded-2xl border border-stone-200">
          <DialogHeader className="border-b border-stone-200 bg-[#faf8f4] px-6 py-4 text-left shrink-0">
            <DialogTitle className="text-lg font-bold text-stone-900 pr-7">
              Xem trước &amp; Duyệt căn hộ đối tác gửi đến
            </DialogTitle>
            {selectedItem && (
              <p className="text-xs text-stone-500 mt-0.5">
                Nguồn: <strong>{selectedItem.originSiteId}</strong> · ID gốc:{" "}
                <code>{selectedItem.originApartmentId}</code> · Khi duyệt, hệ
                thống tự tải toàn bộ ảnh lưu độc lập vào Firebase Storage của bạn.
              </p>
            )}
          </DialogHeader>

          {selectedItem && (
            <div className="overflow-y-auto px-6 py-4 space-y-4">
              {/* Cảnh báo trùng căn tự động trong kho hiện tại */}
              <DuplicateWarningPanel
                title={editTitle || selectedItem.apartment.title}
                address={editAddress || selectedItem.apartment.address}
                district={selectedItem.apartment.district}
                sourceCode={editSourceCode || selectedItem.apartment.sourceCode}
                roomType={selectedItem.apartment.roomType}
                category={editCategory || selectedItem.apartment.category}
                price={selectedItem.apartment.price}
                area={selectedItem.apartment.area}
                candidateImages={selectedItem.apartment.imageUrls}
                candidateDetails={selectedItem.apartment.details}
                candidateLabel="Tin đối tác gửi"
              />

              {/* Gallery xem trước ảnh */}
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-stone-600">
                  Hình ảnh đối tác gửi ({selectedItem.apartment.imageUrls?.length || 0} ảnh)
                </p>
                {previewImage && (
                  <div className="relative rounded-xl overflow-hidden bg-stone-900 max-h-72 flex items-center justify-center">
                    <img
                      src={previewImage}
                      alt="Xem ảnh lớn"
                      className="max-h-72 w-auto object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setPreviewImage(null)}
                      className="absolute right-2 top-2 rounded-full bg-black/70 p-1.5 text-white hover:bg-black"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {(selectedItem.apartment.imageUrls || []).map((url, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setPreviewImage(url)}
                      className={cn(
                        "aspect-square overflow-hidden rounded-lg border transition-all",
                        previewImage === url
                          ? "border-emerald-600 ring-2 ring-emerald-500/40"
                          : "border-stone-200 hover:border-stone-400",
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

              {/* Tóm tắt thông số & chi phí */}
              <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-4 text-xs space-y-2">
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-stone-700">
                  <span>
                    Quận: <strong>{selectedItem.apartment.district}</strong>
                  </span>
                  <span>
                    Giá: <strong className="text-emerald-700">{selectedItem.apartment.price} tr/tháng</strong>
                  </span>
                  <span>
                    Diện tích: <strong>{selectedItem.apartment.area} m²</strong>
                  </span>
                  <span>
                    Loại phòng:{" "}
                    <strong>
                      {ROOM_TYPES.find(
                        (r) => r.value === selectedItem.apartment.roomType,
                      )?.label || selectedItem.apartment.roomType}
                    </strong>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-stone-200/70 text-stone-600">
                  <span>Cọc: <strong>{selectedItem.apartment.deposit || "--"}</strong></span>
                  <span>HĐ tối thiểu: <strong>{selectedItem.apartment.minimumLease || "--"}</strong></span>
                </div>
                {selectedItem.apartment.details && (
                  <div className="pt-2 border-t border-stone-200/70">
                    <p className="font-semibold text-stone-700 mb-1">Mô tả chi tiết:</p>
                    <p className="whitespace-pre-line text-stone-600 max-h-40 overflow-y-auto">
                      {selectedItem.apartment.details}
                    </p>
                  </div>
                )}
              </div>

              {/* Chỉnh nhanh trước khi đưa vào kho chính thức */}
              {selectedItem.reviewStatus !== "approved" && (
                <div className="border-t border-stone-200 pt-4 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-stone-700">
                    Chỉnh nhanh trước khi nhập kho (sau khi duyệt vẫn sửa tự do)
                  </h4>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-600">
                      Tiêu đề hiển thị
                    </label>
                    <Input
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-stone-600">
                        Mã nguồn
                      </label>
                      <Input
                        value={editSourceCode}
                        onChange={(e) => setEditSourceCode(e.target.value)}
                        placeholder="VD: TH0123"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-stone-600">
                        SĐT hiển thị
                      </label>
                      <Input
                        value={editPhone}
                        onChange={(e) => setEditPhone(e.target.value)}
                        placeholder="09xx..."
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-stone-600">
                        Hoa hồng
                      </label>
                      <Input
                        value={editCommission}
                        onChange={(e) => setEditCommission(e.target.value)}
                        placeholder="VD: 50% hoặc 1 tháng"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-1 space-y-1">
                      <label className="text-xs font-semibold text-stone-600">
                        Hạng mục
                      </label>
                      <select
                        value={editCategory}
                        onChange={(e) =>
                          setEditCategory(e.target.value as ApartmentCategory)
                        }
                        className="w-full h-10 rounded-md border border-input bg-white px-3 text-sm"
                      >
                        {APARTMENT_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-1 space-y-1">
                      <label className="text-xs font-semibold text-stone-600">
                        Tình trạng phòng
                      </label>
                      <select
                        value={editStatus}
                        onChange={(e) =>
                          setEditStatus(e.target.value as ApartmentStatus)
                        }
                        className="w-full h-10 rounded-md border border-input bg-white px-3 text-sm"
                      >
                        <option value="available">Đang trống</option>
                        <option value="rented">Đã cho thuê</option>
                      </select>
                    </div>
                    <div className="sm:col-span-1 space-y-1">
                      <label className="text-xs font-semibold text-stone-600">
                        Địa chỉ chi tiết
                      </label>
                      <Input
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-600">
                      Ghi chú duyệt / Lý do từ chối
                    </label>
                    <Textarea
                      value={reviewNotes}
                      onChange={(e) => setReviewNotes(e.target.value)}
                      placeholder="Nhập ghi chú nội bộ..."
                      className="min-h-[64px]"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {selectedItem && selectedItem.reviewStatus !== "approved" && (
            <DialogFooter className="border-t border-stone-200 bg-stone-50 px-6 py-3.5 gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                disabled={isReviewing}
                onClick={() => handleReviewDecision("reject")}
                className="border-rose-300 text-rose-700 hover:bg-rose-50 gap-1.5"
              >
                <XCircle className="h-4 w-4" /> Từ chối
              </Button>
              <Button
                type="button"
                disabled={isReviewing}
                onClick={() => handleReviewDecision("approve")}
                className="bg-[#0b3b2c] hover:bg-[#114e3a] text-emerald-100 font-bold gap-2"
              >
                {isReviewing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Đang tải ảnh về kho &amp; xuất bản...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    Duyệt, tải ảnh về kho &amp; Xuất bản
                  </>
                )}
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function AdminPartnerSyncPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-24 text-stone-500 gap-2">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-700" />
          <span>Đang tải khu vực Đồng bộ đối tác...</span>
        </div>
      }
    >
      <AdminPartnerSyncPageInner />
    </Suspense>
  );
}
