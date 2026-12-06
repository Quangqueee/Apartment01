"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  ClipboardList,
  Copy,
  ExternalLink,
  FolderPlus,
  Link2,
  Loader2,
  Plus,
  Save,
  Search,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HANOI_DISTRICTS } from "@/lib/constants";
import {
  PROPOSAL_WORKFLOW_STATUSES,
  resolveProposalWorkflowStatus,
  type ProposalWorkflowStatus,
} from "@/lib/proposal-status";
import { copyTextNow } from "@/lib/web-share";

export interface ProposalApartmentLite {
  id: string;
  title: string;
  district?: string;
  price?: number | string;
  area?: number;
  publicCode?: string;
  sourceCode?: string;
  status?: string;
  imageUrl?: string;
}

export interface EditableProposalData {
  id: string;
  title: string;
  customerName: string;
  note?: string;
  internalNote?: string;
  advisorName: string;
  advisorPhone?: string;
  advisorZalo?: string;
  hideDetailedAddress?: boolean;
  workflowStatus?: string;
  status?: string;
  clientSelectedIds?: string[];
  clientRespondedAt?: string | null;
  apartments: ProposalApartmentLite[];
}

interface CreateProposalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  apartments?: ProposalApartmentLite[];
  editingProposal?: EditableProposalData | null;
  onSaved?: () => void;
}

const MAX_PROPOSAL_APARTMENTS = 8;

export default function CreateProposalDialog({
  open,
  onOpenChange,
  apartments = [],
  editingProposal = null,
  onSaved,
}: CreateProposalDialogProps) {
  const { user, userData } = useAuth();
  const { toast } = useToast();

  const isEditMode = Boolean(editingProposal?.id);

  const [selectedApartments, setSelectedApartments] = useState<
    ProposalApartmentLite[]
  >([]);
  const [customerName, setCustomerName] = useState("");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [advisorName, setAdvisorName] = useState("");
  const [advisorPhone, setAdvisorPhone] = useState("");
  const [hideDetailedAddress, setHideDetailedAddress] = useState(true);
  const [workflowStatus, setWorkflowStatus] =
    useState<ProposalWorkflowStatus>("sent");

  // Multi-apartment live picker state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchDistrict, setSearchDistrict] = useState("");
  const [searchResults, setSearchResults] = useState<ProposalApartmentLite[]>(
    [],
  );
  const [searching, setSearching] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdLink, setCreatedLink] = useState("");
  const [createdId, setCreatedId] = useState("");
  const [createdMeta, setCreatedMeta] = useState<{
    count: number;
    customerName: string;
    advisorName: string;
    note: string;
  } | null>(null);
  const [copiedMode, setCopiedMode] = useState<"link" | "zalo" | null>(null);
  const [autoCopied, setAutoCopied] = useState(false);
  const wasOpenRef = useRef(false);

  // Chỉ hydrate/reset state khi chuyển trạng thái từ đóng -> mở (tránh reset mất link vừa tạo khi parent re-render)
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setCopiedMode(null);
      setAutoCopied(false);
      return;
    }

    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setCreatedLink("");
    setCreatedId("");
    setCreatedMeta(null);
    setAutoCopied(false);
    setSearchQuery("");
    setSearchDistrict("");

    if (editingProposal) {
      setSelectedApartments(editingProposal.apartments.slice(0, MAX_PROPOSAL_APARTMENTS));
      setCustomerName(editingProposal.customerName || "");
      setTitle(editingProposal.title || "");
      setNote(editingProposal.note || "");
      setInternalNote(editingProposal.internalNote || "");
      setAdvisorName(
        editingProposal.advisorName ||
          userData?.displayName ||
          user?.displayName ||
          "Chuyên viên Hanoi Residences",
      );
      setAdvisorPhone(
        editingProposal.advisorPhone ||
          userData?.phoneNumber ||
          "0812442111",
      );
      setHideDetailedAddress(editingProposal.hideDetailedAddress !== false);
      setWorkflowStatus(resolveProposalWorkflowStatus(editingProposal));
      setPickerOpen(false);
    } else {
      const uniqueInitial = apartments
        .filter((item, idx, arr) => arr.findIndex((x) => x.id === item.id) === idx)
        .slice(0, MAX_PROPOSAL_APARTMENTS);
      setSelectedApartments(uniqueInitial);
      setCustomerName("");
      setTitle("");
      setNote("");
      setInternalNote("");
      setAdvisorName(
        userData?.displayName ||
          user?.displayName ||
          "Chuyên viên Hanoi Residences",
      );
      setAdvisorPhone(userData?.phoneNumber || "0812442111");
      setHideDetailedAddress(true);
      setWorkflowStatus("sent");
      // Nếu mở mà có 0 hoặc 1 căn thì mở sẵn khay tìm căn để CTV chọn thêm ngay!
      setPickerOpen(uniqueInitial.length <= 1);
    }
  }, [open, editingProposal, apartments, user, userData]);

  const fetchPickerApartments = useCallback(async () => {
    if (!user || !open || !pickerOpen) return;
    setSearching(true);
    try {
      const token = await user.getIdToken();
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set("q", searchQuery.trim());
      if (searchDistrict) params.set("district", searchDistrict);

      const res = await fetch(
        `/api/proposals/search-apartments?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.apartments)) {
        setSearchResults(data.apartments);
      }
    } catch {
      /* ignore transient search errors */
    } finally {
      setSearching(false);
    }
  }, [user, open, pickerOpen, searchQuery, searchDistrict]);

  useEffect(() => {
    if (!open || !pickerOpen) return;
    const timer = window.setTimeout(() => {
      void fetchPickerApartments();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [open, pickerOpen, fetchPickerApartments]);

  const toggleApartment = (apt: ProposalApartmentLite) => {
    setSelectedApartments((prev) => {
      const exists = prev.some((item) => item.id === apt.id);
      if (exists) {
        return prev.filter((item) => item.id !== apt.id);
      }
      if (prev.length >= MAX_PROPOSAL_APARTMENTS) {
        toast({
          title: `Tối đa ${MAX_PROPOSAL_APARTMENTS} căn hộ`,
          description: "Hãy gỡ bớt 1 căn nếu muốn thêm căn khác vào giỏ đề xuất.",
        });
        return prev;
      }
      return [...prev, apt];
    });
  };

  const handleResetAndClose = (nextOpen: boolean) => {
    onOpenChange(nextOpen);
    if (!nextOpen) {
      setCreatedLink("");
      setCreatedId("");
      setCopiedMode(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      toast({
        variant: "destructive",
        title: "Vui lòng đăng nhập",
        description: "Bạn cần đăng nhập tài khoản CTV/Admin để thực hiện.",
      });
      return;
    }
    if (selectedApartments.length === 0) {
      toast({
        variant: "destructive",
        title: "Chưa có căn hộ nào",
        description:
          "Vui lòng tìm và chọn ít nhất 1 căn hộ vào giỏ đề xuất trước khi lưu.",
      });
      setPickerOpen(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const token = await user.getIdToken();

      if (isEditMode && editingProposal) {
        const res = await fetch(
          `/api/proposals/${encodeURIComponent(editingProposal.id)}`,
          {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: "update",
              customerName: customerName.trim(),
              title:
                title.trim() ||
                `Đề xuất ${selectedApartments.length} căn hộ cho ${customerName.trim()}`,
              note: note.trim(),
              internalNote: internalNote.trim(),
              advisorName: advisorName.trim(),
              advisorPhone: advisorPhone.trim(),
              advisorZalo: advisorPhone.trim(),
              hideDetailedAddress,
              apartmentIds: selectedApartments.map((a) => a.id),
              workflowStatus,
            }),
          },
        );
        const result = await res.json();
        if (!res.ok) {
          throw new Error(result.error || "Không thể cập nhật bộ đề xuất.");
        }
        toast({
          title: "Đã cập nhật bộ đề xuất!",
          description: `Bộ đề xuất ${editingProposal.id} đã được lưu thay đổi.`,
          className: "bg-emerald-50 text-emerald-900 border-emerald-200",
        });
        onSaved?.();
        handleResetAndClose(false);
        return;
      }

      const response = await fetch("/api/proposals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          customerName: customerName.trim(),
          title: title.trim() || undefined,
          note: note.trim(),
          apartmentIds: selectedApartments.map((a) => a.id),
          advisorName: advisorName.trim(),
          advisorPhone: advisorPhone.trim(),
          advisorZalo: advisorPhone.trim(),
          hideDetailedAddress,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.error || "Không thể tạo link đề xuất.");
      }

      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${result.path}`
          : result.path;

      const snapshotCount = selectedApartments.length;
      const snapshotCustomer = customerName.trim();
      const snapshotAdvisor = advisorName.trim();
      const snapshotNote = note.trim();

      setCreatedId(result.id);
      setCreatedLink(fullUrl);
      setCreatedMeta({
        count: snapshotCount,
        customerName: snapshotCustomer,
        advisorName: snapshotAdvisor,
        note: snapshotNote,
      });

      // Tự động copy link sẵn vào clipboard để gửi ngay cho khách
      const copied =
        copyTextNow(fullUrl) ||
        (await navigator.clipboard
          ?.writeText(fullUrl)
          .then(() => true)
          .catch(() => false));
      setAutoCopied(Boolean(copied));

      onSaved?.();
      toast({
        title: copied
          ? "Đã tạo & tự động sao chép link khách!"
          : "Đã tạo link gửi khách!",
        description: "Link đã tự động ẩn SĐT chủ nhà và mã nguồn nội bộ.",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: isEditMode ? "Cập nhật thất bại" : "Tạo link thất bại",
        description:
          error instanceof Error ? error.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopy = async (mode: "link" | "zalo") => {
    if (!createdLink) return;
    const snapCustomer = createdMeta?.customerName || customerName;
    const snapAdvisor = createdMeta?.advisorName || advisorName;
    const snapCount = createdMeta?.count ?? selectedApartments.length;
    const snapNote = createdMeta?.note ?? note.trim();

    const text =
      mode === "link"
        ? createdLink
        : [
            `Chào ${snapCustomer || "anh/chị"}, em ${snapAdvisor} gửi anh/chị bộ đề xuất ${snapCount} căn hộ phù hợp nhất hiện đang trống ạ:`,
            snapNote ? `\n📝 ${snapNote}` : "",
            `\n👉 Xem đầy đủ ảnh, giá & chi phí chi tiết tại đây:\n${createdLink}`,
            "\nAnh/chị có thể tick trực tiếp các căn ưng ý trên link để em sắp xếp lịch xem nhà miễn phí nhé!",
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
      setCopiedMode(mode);
      toast({
        title:
          mode === "link"
            ? "Đã sao chép link đề xuất!"
            : "Đã sao chép mẫu tin nhắn Zalo kèm link!",
      });
      window.setTimeout(() => setCopiedMode(null), 2000);
    }
  };

  const inputClass =
    "w-full min-w-0 max-w-full h-11 rounded-xl border border-stone-200 bg-stone-50/70 px-3 text-sm text-stone-900 placeholder:text-stone-400 outline-none transition-all focus:border-[#b8922a] focus:bg-white focus:ring-2 focus:ring-[#cda533]/20";

  return (
    <Dialog open={open} onOpenChange={handleResetAndClose}>
      <DialogContent className="dialog-sheet-mobile rounded-t-3xl sm:rounded-2xl sm:max-w-[580px] bg-white p-0 overflow-hidden max-h-[92dvh] flex flex-col gap-0 border border-stone-200">
        <DialogHeader className="border-b border-stone-200/80 bg-[#faf8f4] px-5 py-4 text-left shrink-0">
          <div
            aria-hidden="true"
            className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-stone-300/80 sm:hidden"
          />
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-stone-900 pr-7">
            {createdLink ? (
              <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0" />
            ) : isEditMode ? (
              <ClipboardList className="h-5 w-5 text-[#9b8052] shrink-0" />
            ) : (
              <FolderPlus className="h-5 w-5 text-[#9b8052] shrink-0" />
            )}
            {createdLink
              ? "Tạo link gửi khách thành công!"
              : isEditMode
                ? `Sửa bộ đề xuất (${editingProposal?.id})`
                : "Tạo link gửi khách"}
          </DialogTitle>
          <p className="mt-1 text-xs text-stone-600">
            {createdLink
              ? "Sao chép link hoặc mẫu tin Zalo bên dưới để gửi ngay cho khách."
              : `Chọn 1–${MAX_PROPOSAL_APARTMENTS} căn hộ thành 1 link riêng gửi khách · Tự động ẩn SĐT chủ nhà & mã nội bộ.`}
          </p>
        </DialogHeader>

        <div className="overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y px-5 pt-4 pb-[max(1.5rem,calc(var(--safe-bottom)+1rem))]">
          {createdLink ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-900">
                    <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>
                      Link đề xuất ({createdMeta?.count ?? 0} căn · {createdId})
                    </span>
                  </div>
                  {autoCopied && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                      <Check className="h-3 w-3" /> Đã tự động copy
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 rounded-xl border border-emerald-200/90 bg-white p-1.5 pl-3">
                  <input
                    type="text"
                    readOnly
                    value={createdLink}
                    onFocus={(e) => e.currentTarget.select()}
                    aria-label="Link đề xuất gửi khách"
                    className="min-w-0 flex-1 bg-transparent font-mono text-xs text-stone-800 outline-none select-all"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy("link")}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-stone-900 px-3 text-xs font-semibold text-white transition-colors hover:bg-stone-800"
                  >
                    {copiedMode === "link" ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Đã copy
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  onClick={() => handleCopy("link")}
                  className="h-11 rounded-xl bg-[#cda533] hover:bg-[#b88e22] text-stone-950 font-bold gap-2"
                >
                  {copiedMode === "link" ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  {copiedMode === "link" ? "Đã sao chép link!" : "Copy link gửi khách"}
                </Button>
                <Button
                  type="button"
                  onClick={() => handleCopy("zalo")}
                  className="h-11 rounded-xl bg-stone-900 text-white hover:bg-stone-800 font-semibold gap-2"
                >
                  {copiedMode === "zalo" ? (
                    <Check className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {copiedMode === "zalo" ? "Đã copy mẫu Zalo!" : "Copy kèm tin Zalo"}
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-stone-100">
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href={`/de-xuat/${createdId}?preview=1`}
                    target="_blank"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9b8052] hover:underline"
                  >
                    Xem thử link
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href="/profile/proposals"
                    onClick={() => handleResetAndClose(false)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-stone-900"
                  >
                    Quản lý đề xuất →
                  </Link>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleResetAndClose(false)}
                  className="h-8 text-xs font-semibold text-stone-600 hover:text-stone-900"
                >
                  Đóng
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Khu vực chọn nhiều căn hộ trực tiếp */}
              <div className="rounded-2xl border border-stone-200/90 bg-stone-50/70 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-stone-800">
                    Căn hộ trong giỏ đề xuất ({selectedApartments.length}/
                    {MAX_PROPOSAL_APARTMENTS})
                  </p>
                  <button
                    type="button"
                    onClick={() => setPickerOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#cda533]/70 bg-white px-3 py-1 text-xs font-semibold text-stone-900 hover:bg-[#faf7f0] transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5 text-[#9b8052]" />
                    {pickerOpen ? "Thu gọn kho tìm" : "Thêm nhiều căn hộ"}
                  </button>
                </div>

                {selectedApartments.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-stone-300 bg-white px-3 py-3 text-center text-xs text-stone-500">
                    Chưa có căn nào. Tìm và bấm <strong>+ Thêm</strong> ở danh
                    sách bên dưới để chọn nhiều căn hộ cùng lúc.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {selectedApartments.map((apt) => (
                      <div
                        key={apt.id}
                        className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white p-2 pr-1.5"
                      >
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-stone-100">
                          {apt.imageUrl ? (
                            <img
                              src={apt.imageUrl}
                              alt={apt.title}
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-stone-900">
                            {apt.title}
                          </p>
                          <p className="truncate text-[11px] text-stone-500">
                            {apt.district ? `${apt.district} · ` : ""}
                            {apt.price ? (
                              <strong className="text-[#9b8052]">
                                {apt.price}tr
                              </strong>
                            ) : (
                              "Liên hệ"
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleApartment(apt)}
                          aria-label={`Gỡ ${apt.title}`}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Khay tìm & chọn nhiều căn trực tiếp */}
                {pickerOpen && (
                  <div className="space-y-2.5 pt-2 border-t border-stone-200/80">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="relative sm:col-span-7">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Tìm tên phố, mã HR-, mã nguồn, giá..."
                          className="w-full h-10 rounded-xl border border-stone-200 bg-white pl-8 pr-3 text-xs sm:text-sm outline-none focus:border-[#b8922a]"
                        />
                      </div>
                      <select
                        value={searchDistrict}
                        onChange={(e) => setSearchDistrict(e.target.value)}
                        className="sm:col-span-5 h-10 rounded-xl border border-stone-200 bg-white px-2.5 text-xs sm:text-sm outline-none focus:border-[#b8922a]"
                      >
                        <option value="">Tất cả quận</option>
                        {HANOI_DISTRICTS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="max-h-56 overflow-y-auto overscroll-contain space-y-1.5 pr-0.5">
                      {searching ? (
                        <div className="flex items-center justify-center py-6 text-xs text-stone-500 gap-2">
                          <Loader2 className="h-4 w-4 animate-spin text-[#9b8052]" />
                          Đang tìm căn hộ trong kho...
                        </div>
                      ) : searchResults.length === 0 ? (
                        <p className="py-5 text-center text-xs text-stone-400">
                          Không tìm thấy căn hộ khớp từ khóa.
                        </p>
                      ) : (
                        searchResults.map((apt) => {
                          const picked = selectedApartments.some(
                            (s) => s.id === apt.id,
                          );
                          return (
                            <div
                              key={apt.id}
                              className={`flex items-center gap-2.5 rounded-xl border p-2 transition-colors ${
                                picked
                                  ? "border-[#cda533] bg-[#faf7f0]"
                                  : "border-stone-200/80 bg-white hover:border-stone-300"
                              }`}
                            >
                              <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-stone-100">
                                {apt.imageUrl ? (
                                  <img
                                    src={apt.imageUrl}
                                    alt={apt.title}
                                    className="h-full w-full object-cover"
                                  />
                                ) : null}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {apt.sourceCode && (
                                    <span className="rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                      {apt.sourceCode}
                                    </span>
                                  )}
                                  {apt.publicCode && (
                                    <span className="text-[10px] font-semibold text-stone-500">
                                      {apt.publicCode}
                                    </span>
                                  )}
                                  {apt.status === "rented" && (
                                    <span className="rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600">
                                      Đã thuê
                                    </span>
                                  )}
                                </div>
                                <p className="truncate text-xs font-semibold text-stone-900">
                                  {apt.title}
                                </p>
                                <p className="text-[11px] text-stone-500">
                                  {apt.district} ·{" "}
                                  <strong className="text-[#9b8052]">
                                    {apt.price}tr
                                  </strong>
                                  {apt.area ? ` · ${apt.area}m²` : ""}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => toggleApartment(apt)}
                                className={`shrink-0 inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                                  picked
                                    ? "bg-[#cda533] text-stone-950"
                                    : "bg-stone-900 text-white hover:bg-stone-800"
                                }`}
                              >
                                {picked ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" /> Đã chọn
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3.5 w-3.5" /> Thêm
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="min-w-0 space-y-1.5">
                  <label className="text-xs font-semibold text-stone-700">
                    Tên khách hàng <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    maxLength={100}
                    placeholder="VD: Anh Minh (1PN Tây Hồ)..."
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <label className="text-xs font-semibold text-stone-700">
                    Tiêu đề bộ đề xuất (tùy chọn)
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    placeholder={`Đề xuất ${selectedApartments.length || 3} căn hộ chọn lọc`}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="min-w-0 space-y-1.5">
                  <label className="text-xs font-semibold text-stone-700">
                    Tên CTV / Tư vấn viên <span className="text-rose-500">*</span>
                  </label>
                  <input
                    required
                    type="text"
                    maxLength={80}
                    value={advisorName}
                    onChange={(e) => setAdvisorName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div className="min-w-0 space-y-1.5">
                  <label className="text-xs font-semibold text-stone-700">
                    SĐT / Zalo nhận liên hệ
                  </label>
                  <input
                    type="tel"
                    maxLength={30}
                    placeholder="09xx xxx xxx"
                    value={advisorPhone}
                    onChange={(e) => setAdvisorPhone(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              {isEditMode && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="min-w-0 space-y-1.5">
                    <label className="text-xs font-semibold text-stone-700">
                      Trạng thái xử lý
                    </label>
                    <select
                      value={workflowStatus}
                      onChange={(e) =>
                        setWorkflowStatus(e.target.value as ProposalWorkflowStatus)
                      }
                      className={inputClass}
                    >
                      {PROPOSAL_WORKFLOW_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <label className="text-xs font-semibold text-stone-700">
                      Ghi chú nội bộ (chỉ CTV &amp; Admin thấy)
                    </label>
                    <input
                      type="text"
                      maxLength={1500}
                      placeholder="VD: Khách hẹn 17h thứ 6, cần gửi xe điện..."
                      value={internalNote}
                      onChange={(e) => setInternalNote(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-stone-700">
                  Lời nhắn gửi kèm cho khách (hiện trên link đề xuất)
                </label>
                <textarea
                  maxLength={1500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="VD: Các căn này đều có ban công thoáng, vào ở được ngay đầu tháng..."
                  className="w-full min-w-0 max-w-full rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 outline-none transition-all focus:border-[#b8922a] focus:bg-white focus:ring-2 focus:ring-[#cda533]/20 resize-none h-20"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-stone-200/80 bg-[#faf8f4] p-3 text-xs leading-5 text-stone-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hideDetailedAddress}
                  onChange={(e) => setHideDetailedAddress(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-stone-300 accent-stone-900"
                />
                <span>
                  <strong>Ẩn số nhà / ngõ ngách chi tiết</strong> (chỉ hiển thị
                  tuyến phố &amp; quận để chống cắt cầu). SĐT chủ nhà và mã nguồn
                  nội bộ luôn được ẩn tuyệt đối.
                </span>
              </label>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-semibold gap-2"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : isEditMode ? (
                  <Save className="h-4 w-4" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
                {isEditMode
                  ? "Lưu thay đổi bộ đề xuất"
                  : `Tạo link đề xuất (${selectedApartments.length} căn)`}
              </Button>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
