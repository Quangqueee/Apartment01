"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  Eye,
  FolderPlus,
  Loader2,
  Pencil,
  Phone,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import CreateProposalDialog, {
  type EditableProposalData,
} from "@/components/create-proposal-dialog";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import {
  PROPOSAL_WORKFLOW_STATUSES,
  getProposalStatusMeta,
  resolveProposalWorkflowStatus,
  type ProposalWorkflowStatus,
} from "@/lib/proposal-status";
import { copyTextNow } from "@/lib/web-share";
import { buildApartmentPath } from "@/lib/apartment-url";
import { cn } from "@/lib/utils";

interface ProposalListItem {
  id: string;
  title: string;
  customerName: string;
  note?: string;
  internalNote?: string;
  advisorUid?: string;
  advisorName: string;
  advisorPhone?: string;
  advisorZalo?: string;
  hideDetailedAddress?: boolean;
  apartmentIds: string[];
  clientSelectedIds?: string[];
  clientFeedback?: string;
  clientPhone?: string;
  clientRespondedAt?: string | null;
  viewCount?: number;
  status?: string;
  workflowStatus?: string;
  createdAt?: string;
  updatedAt?: string;
  apartmentsPreview?: {
    id: string;
    title: string;
    district: string;
    price: number;
    publicCode: string;
    imageUrl?: string;
  }[];
}

export default function ProposalsManager({
  mode = "profile",
}: {
  mode?: "profile" | "admin";
}) {
  const { user, userData, loading } = useAuth();
  const { toast } = useToast();
  const searchParams = useSearchParams();
  const highlightId = searchParams.get("highlight") || "";

  const role = (userData?.role || "").toLowerCase();
  const isAdmin = role === "admin" || role === "director";
  const isStaff = isAdmin || role === "collaborator" || role === "agent";

  const [proposals, setProposals] = useState<ProposalListItem[]>([]);
  const [fetching, setFetching] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProposal, setEditingProposal] =
    useState<EditableProposalData | null>(null);

  const loadProposals = useCallback(async () => {
    if (!user || !isStaff) {
      setFetching(false);
      return;
    }
    setFetching(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/proposals", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể tải danh sách.");
      setProposals(data.proposals || []);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi tải danh sách",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setFetching(false);
    }
  }, [user, isStaff, toast]);

  useEffect(() => {
    if (!loading) {
      void loadProposals();
    }
  }, [loading, loadProposals]);

  useEffect(() => {
    if (!highlightId || fetching) return;
    const el = document.getElementById(`proposal-${highlightId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightId, fetching, proposals.length]);

  const counts = useMemo(() => {
    const summary = {
      all: proposals.length,
      client_confirmed: 0,
      scheduled: 0,
      closed: 0,
    };
    proposals.forEach((p) => {
      const st = resolveProposalWorkflowStatus(p);
      if (st === "client_confirmed") summary.client_confirmed += 1;
      if (st === "scheduled") summary.scheduled += 1;
      if (st === "closed") summary.closed += 1;
    });
    return summary;
  }, [proposals]);

  const filteredProposals = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return proposals.filter((item) => {
      const resolvedStatus = resolveProposalWorkflowStatus(item);
      if (statusFilter !== "all" && resolvedStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const blob = [
        item.id,
        item.title,
        item.customerName,
        item.clientPhone,
        item.advisorName,
        item.clientFeedback,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [proposals, statusFilter, searchTerm]);

  const handleOpenCreate = () => {
    setEditingProposal(null);
    setDialogOpen(true);
  };

  const handleOpenEdit = (item: ProposalListItem) => {
    setEditingProposal({
      id: item.id,
      title: item.title,
      customerName: item.customerName,
      note: item.note,
      internalNote: item.internalNote,
      advisorName: item.advisorName,
      advisorPhone: item.advisorPhone,
      advisorZalo: item.advisorZalo,
      hideDetailedAddress: item.hideDetailedAddress,
      workflowStatus: item.workflowStatus,
      status: item.status,
      clientSelectedIds: item.clientSelectedIds,
      clientRespondedAt: item.clientRespondedAt,
      apartments:
        item.apartmentsPreview?.map((a) => ({
          id: a.id,
          title: a.title,
          district: a.district,
          price: a.price,
          publicCode: a.publicCode,
          imageUrl: a.imageUrl,
        })) ||
        item.apartmentIds.map((id) => ({
          id,
          title: `Căn hộ ${id.slice(0, 6)}`,
        })),
    });
    setDialogOpen(true);
  };

  const handleStatusChange = async (
    id: string,
    nextStatus: ProposalWorkflowStatus,
  ) => {
    if (!user) return;
    setUpdatingStatusId(id);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/proposals/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "update",
          workflowStatus: nextStatus,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Không thể đổi trạng thái.");
      }
      setProposals((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                workflowStatus: nextStatus,
                status: nextStatus === "archived" ? "archived" : "active",
              }
            : p,
        ),
      );
      toast({
        title: "Đã cập nhật trạng thái",
        description: `Bộ đề xuất ${id} → ${getProposalStatusMeta(nextStatus).label}`,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Cập nhật thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleCopy = async (item: ProposalListItem, modeCopy: "link" | "zalo") => {
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/de-xuat/${item.id}`
        : `/de-xuat/${item.id}`;
    const text =
      modeCopy === "link"
        ? url
        : [
            `Chào ${item.customerName}, em ${item.advisorName} gửi anh/chị bộ đề xuất ${item.apartmentIds?.length || 0} căn hộ chọn lọc ạ:`,
            item.note?.trim() ? `\n📝 ${item.note.trim()}` : "",
            `\n👉 Xem ảnh, giá & bảng chi phí chi tiết:\n${url}`,
            "\nAnh/chị tick trực tiếp các căn ưng ý trên link để em xếp lịch đi xem miễn phí nhé!",
          ]
            .filter(Boolean)
            .join("\n");

    const ok =
      copyTextNow(text) ||
      (await navigator.clipboard
        ?.writeText(text)
        .then(() => true)
        .catch(() => false));
    if (ok) {
      setCopiedId(`${item.id}-${modeCopy}`);
      toast({
        title:
          modeCopy === "link"
            ? "Đã sao chép link đề xuất!"
            : "Đã sao chép tin nhắn Zalo kèm link!",
      });
      window.setTimeout(() => setCopiedId(null), 1800);
    }
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    setDeletingId(id);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/proposals/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Không thể xóa link.");
      }
      setProposals((prev) => prev.filter((p) => p.id !== id));
      toast({ title: "Đã xóa bộ đề xuất." });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Xóa thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDeletingId(null);
    }
  };

  if (loading || fetching) {
    return (
      <div className="flex items-center justify-center py-20 text-stone-500 gap-2">
        <Loader2 className="h-6 w-6 animate-spin text-[#b8922a]" />
        <span>Đang tải danh sách giỏ đề xuất...</span>
      </div>
    );
  }

  if (!user || !isStaff) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center space-y-3">
        <p className="font-semibold text-stone-800">
          Tính năng này dành cho tài khoản CTV, Sale hoặc Quản trị viên.
        </p>
        <Link
          href="/login"
          className="inline-flex rounded-full bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white"
        >
          Đăng nhập ngay
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & nút tạo mới */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 flex items-center gap-2.5">
            <ClipboardList className="h-7 w-7 text-[#9b8052] shrink-0" />
            Giỏ đề xuất gửi khách của tôi
          </h1>
          <p className="text-sm text-stone-500 mt-1">
            Tạo nhanh bộ 1–8 căn gửi khách. Khi khách xác nhận xem, hệ thống tự
            tạo lịch dẫn gửi về Lịch dẫn khách của bạn và Admin/Giám đốc.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            onClick={handleOpenCreate}
            className="h-10 rounded-xl bg-stone-900 px-4 text-xs sm:text-sm font-semibold text-[#f3d684] hover:bg-stone-800 gap-2"
          >
            <FolderPlus className="h-4 w-4" /> Tạo giỏ đề xuất mới
          </Button>
        </div>
      </div>

      {/* Thống kê nhanh */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter("all")}
          className={cn(
            "rounded-2xl border bg-white p-4 text-left transition-all",
            statusFilter === "all"
              ? "border-stone-900 ring-1 ring-stone-900"
              : "border-stone-200 hover:border-stone-300",
          )}
        >
          <p className="text-xs font-semibold text-stone-500">Tổng bộ đề xuất</p>
          <p className="mt-1 text-2xl font-bold text-stone-900">{counts.all}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter("client_confirmed")}
          className={cn(
            "rounded-2xl border bg-white p-4 text-left transition-all",
            statusFilter === "client_confirmed"
              ? "border-emerald-600 ring-1 ring-emerald-600"
              : "border-emerald-200/80 hover:border-emerald-300",
          )}
        >
          <p className="text-xs font-semibold text-emerald-700">
            Khách vừa chọn xem
          </p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">
            {counts.client_confirmed}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter("scheduled")}
          className={cn(
            "rounded-2xl border bg-white p-4 text-left transition-all",
            statusFilter === "scheduled"
              ? "border-blue-600 ring-1 ring-blue-600"
              : "border-stone-200 hover:border-stone-300",
          )}
        >
          <p className="text-xs font-semibold text-blue-700">Đã xếp lịch xem</p>
          <p className="mt-1 text-2xl font-bold text-blue-700">
            {counts.scheduled}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter("closed")}
          className={cn(
            "rounded-2xl border bg-white p-4 text-left transition-all",
            statusFilter === "closed"
              ? "border-purple-600 ring-1 ring-purple-600"
              : "border-stone-200 hover:border-stone-300",
          )}
        >
          <p className="text-xs font-semibold text-purple-700">
            Đã chốt / Hoàn tất
          </p>
          <p className="mt-1 text-2xl font-bold text-purple-700">
            {counts.closed}
          </p>
        </button>
      </div>

      {/* Bộ lọc tìm kiếm + trạng thái */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm theo mã DX-, tên khách, SĐT khách, tên CTV..."
            className="w-full h-10 rounded-xl border border-stone-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-[#b8922a]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-xl border border-stone-200 bg-white px-3 text-sm outline-none focus:border-[#b8922a] sm:w-52"
        >
          <option value="all">Tất cả trạng thái</option>
          {PROPOSAL_WORKFLOW_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {/* Danh sách bộ đề xuất */}
      {filteredProposals.length === 0 ? (
        <div className="rounded-3xl border border-stone-200 bg-white p-10 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#faf7f0] text-[#9b8052]">
            <FolderPlus className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold text-stone-900">
            {proposals.length === 0
              ? "Chưa có giỏ đề xuất nào"
              : "Không có bộ đề xuất nào khớp bộ lọc"}
          </h2>
          <p className="text-sm text-stone-500 max-w-md mx-auto">
            Bấm <strong>Tạo giỏ đề xuất mới</strong> để tìm và chọn nhiều căn hộ
            cùng lúc gửi khách qua 1 link gọn đẹp, tự ẩn thông tin chủ nhà.
          </p>
          <Button
            type="button"
            onClick={handleOpenCreate}
            className="rounded-full bg-stone-900 px-6 py-3 text-sm font-semibold text-[#f3d684] hover:bg-stone-800 gap-2"
          >
            <FolderPlus className="h-4 w-4" /> Tạo giỏ đề xuất ngay
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredProposals.map((item) => {
            const selectedSet = new Set(item.clientSelectedIds || []);
            const currentStatus = resolveProposalWorkflowStatus(item);
            const statusMeta = getProposalStatusMeta(currentStatus);
            const isHighlighted = highlightId === item.id;

            return (
              <div
                id={`proposal-${item.id}`}
                key={item.id}
                className={cn(
                  "rounded-2xl border bg-white p-5 shadow-xs space-y-4 transition-all",
                  isHighlighted
                    ? "border-[#cda533] ring-2 ring-[#cda533]/35 bg-[#fffdf7]"
                    : currentStatus === "client_confirmed"
                      ? "border-emerald-300/90"
                      : "border-stone-200",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-stone-900 px-2 py-0.5 font-mono text-[11px] font-bold text-[#f3d684]">
                        {item.id}
                      </span>
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
                          statusMeta.badgeClass,
                        )}
                      >
                        {statusMeta.label}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
                        <Eye className="h-3 w-3" /> {item.viewCount || 0} lượt xem
                      </span>
                      {selectedSet.size > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3 w-3" /> Khách chọn{" "}
                          {selectedSet.size} căn
                        </span>
                      )}
                    </div>

                    <h2 className="text-base sm:text-lg font-bold text-stone-900">
                      {item.title}
                    </h2>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-600">
                      <span>
                        Khách:{" "}
                        <strong className="text-stone-900">
                          {item.customerName}
                        </strong>
                      </span>
                      <span>·</span>
                      <span>
                        CTV phụ trách:{" "}
                        <strong className="text-stone-900">
                          {item.advisorName}
                        </strong>
                        {item.advisorPhone ? ` (${item.advisorPhone})` : ""}
                      </span>
                      {item.createdAt && (
                        <>
                          <span>·</span>
                          <span className="text-stone-400">
                            {new Date(item.createdAt).toLocaleString("vi-VN")}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Điều khiển trạng thái & hành động */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Đổi trạng thái ${item.id}`}
                      value={currentStatus}
                      disabled={updatingStatusId === item.id}
                      onChange={(e) =>
                        handleStatusChange(
                          item.id,
                          e.target.value as ProposalWorkflowStatus,
                        )
                      }
                      className="h-9 rounded-xl border border-stone-300 bg-stone-50 px-2.5 text-xs font-semibold text-stone-800 outline-none focus:border-[#b8922a]"
                    >
                      {PROPOSAL_WORKFLOW_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenEdit(item)}
                      className="h-9 rounded-xl text-xs gap-1.5 border-stone-300"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Sửa
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleCopy(item, "zalo")}
                      className="h-9 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs gap-1.5"
                    >
                      {copiedId === `${item.id}-zalo` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Copy Zalo
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleCopy(item, "link")}
                      className="h-9 rounded-xl text-xs gap-1.5"
                    >
                      {copiedId === `${item.id}-link` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Link
                    </Button>

                    <Link
                      href={`/de-xuat/${item.id}?preview=1`}
                      target="_blank"
                      className="inline-flex h-9 items-center gap-1 rounded-xl border border-stone-200 px-3 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                    >
                      Mở <ExternalLink className="h-3.5 w-3.5" />
                    </Link>

                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      disabled={deletingId === item.id}
                      onClick={() => handleDelete(item.id)}
                      className="h-9 w-9 rounded-xl text-stone-400 hover:text-rose-600 hover:bg-rose-50"
                      aria-label="Xóa bộ đề xuất"
                    >
                      {deletingId === item.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Trash2 className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>

                {/* Phản hồi xác nhận từ khách hàng */}
                {(item.clientRespondedAt ||
                  item.clientFeedback ||
                  item.clientPhone ||
                  selectedSet.size > 0) && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-950 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold flex items-center gap-1.5 text-emerald-800">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        Khách hàng đã xác nhận trên link đề xuất
                      </p>
                      {item.clientRespondedAt && (
                        <span className="text-[11px] text-emerald-700/80">
                          {new Date(item.clientRespondedAt).toLocaleString("vi-VN")}
                        </span>
                      )}
                    </div>
                    {item.clientPhone && (
                      <p className="inline-flex items-center gap-1.5 font-semibold">
                        <Phone className="h-3.5 w-3.5" />
                        SĐT / Zalo khách:{" "}
                        <a
                          href={`tel:${item.clientPhone.replace(/[^\d]/g, "")}`}
                          className="underline text-emerald-900"
                        >
                          {item.clientPhone}
                        </a>
                      </p>
                    )}
                    {item.clientFeedback && (
                      <p>
                        <strong>Khung giờ / Ghi chú:</strong> {item.clientFeedback}
                      </p>
                    )}
                  </div>
                )}

                {/* Ghi chú nội bộ */}
                {item.internalNote && (
                  <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 px-3.5 py-2 text-xs text-amber-950">
                    <strong>Ghi chú nội bộ:</strong> {item.internalNote}
                  </div>
                )}

                {/* Danh sách căn hộ trong giỏ */}
                {item.apartmentsPreview && item.apartmentsPreview.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {item.apartmentsPreview.map((apt) => {
                      const isPicked = selectedSet.has(apt.id);
                      return (
                        <Link
                          key={apt.id}
                          href={buildApartmentPath(apt)}
                          className={cn(
                            "flex items-center gap-2.5 rounded-xl border p-2 transition-colors",
                            isPicked
                              ? "border-emerald-400 bg-emerald-50/80"
                              : "border-stone-200/80 bg-stone-50/60 hover:bg-stone-100/70",
                          )}
                        >
                          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-stone-200">
                            {apt.imageUrl ? (
                              <img
                                src={apt.imageUrl}
                                alt={apt.title}
                                className="h-full w-full object-cover"
                              />
                            ) : null}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-bold text-stone-600">
                                {apt.publicCode}
                              </span>
                              {isPicked && (
                                <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  Khách chọn
                                </span>
                              )}
                            </div>
                            <p className="truncate text-xs font-semibold text-stone-900">
                              {apt.title}
                            </p>
                            <p className="text-[11px] text-stone-500">
                              {apt.district} ·{" "}
                              <strong className="text-[#9b8052]">
                                {apt.price} tr
                              </strong>
                            </p>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <CreateProposalDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingProposal={editingProposal}
        onSaved={loadProposals}
      />
    </div>
  );
}
