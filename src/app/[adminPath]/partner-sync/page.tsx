"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeftRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  Inbox,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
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

export default function AdminPartnerSyncPage() {
  const { user, userData, loading } = useAuth();
  const { toast } = useToast();

  const [configStatus, setConfigStatus] = useState<SyncConfigStatus | null>(
    null,
  );
  const [inboxItems, setInboxItems] = useState<PartnerApartmentInboxItem[]>([]);
  const [outboxItems, setOutboxItems] = useState<PartnerSyncOutboxItem[]>([]);
  const [fetching, setFetching] = useState(true);

  const [mainTab, setMainTab] = useState<"inbox" | "outbox">("inbox");
  const [inboxStatusFilter, setInboxStatusFilter] = useState<
    "all" | PartnerInboxReviewStatus
  >("pending");
  const [searchTerm, setSearchTerm] = useState("");
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);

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
    const failedOutbox = outboxItems.filter((o) => o.status === "failed").length;
    return { pending, approved, rejected, failedOutbox };
  }, [inboxItems, outboxItems]);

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

      {/* 2 Tab chính: Hộp thư nhận từ đối tác vs Nhật ký gửi đi */}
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
            <div className="flex flex-wrap gap-1.5">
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
                  onClick={() => setInboxStatusFilter(pill.key)}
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
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredInbox.map((item) => {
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

                return (
                  <div
                    key={item.id}
                    className="flex flex-col sm:flex-row gap-3.5 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-xs"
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
                        <div className="flex flex-wrap items-center gap-1.5">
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
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: NHẬT KÝ GỬI ĐI (OUTBOX) */}
      {mainTab === "outbox" && (
        <div className="rounded-2xl border border-stone-200 bg-white overflow-hidden">
          {outboxItems.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Send className="mx-auto h-10 w-10 text-stone-300" />
              <p className="font-semibold text-stone-700">
                Chưa có lượt gửi đồng bộ nào được ghi nhận.
              </p>
              <p className="text-xs text-stone-500">
                Khi bật đồng bộ và Admin/Giám đốc tạo căn hộ gốc mới ở trang Quản
                trị, hệ thống sẽ tự động gửi sang website đối tác và ghi log tại
                đây.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="bg-stone-50 text-stone-500 border-b border-stone-200">
                  <tr>
                    <th className="px-4 py-3 font-bold">Căn hộ gốc</th>
                    <th className="px-4 py-3 font-bold">Trạng thái</th>
                    <th className="px-4 py-3 font-bold">Lần thử</th>
                    <th className="px-4 py-3 font-bold">Ghi chú / Lỗi</th>
                    <th className="px-4 py-3 font-bold">Cập nhật</th>
                    <th className="px-4 py-3 font-bold text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {outboxItems.map((row) => (
                    <tr key={row.id} className="hover:bg-stone-50/70">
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
                          (row.partnerInboxId
                            ? `Inbox đối tác: ${row.partnerInboxId}`
                            : "Thành công")}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-stone-500">
                        {row.updatedAt
                          ? new Date(row.updatedAt).toLocaleString("vi-VN")
                          : "--"}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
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
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-stone-200/70 text-stone-600">
                  <span>Điện: <strong>{selectedItem.apartment.electricityFee || "--"}</strong></span>
                  <span>Nước: <strong>{selectedItem.apartment.waterFee || "--"}</strong></span>
                  <span>Mạng: <strong>{selectedItem.apartment.internetFee || "--"}</strong></span>
                  <span>Dịch vụ: <strong>{selectedItem.apartment.serviceFees || "--"}</strong></span>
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
