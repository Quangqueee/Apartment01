"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Building2,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Droplets,
  ExternalLink,
  Home,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  Phone,
  ShieldCheck,
  Video,
  Wifi,
  Zap,
} from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { ROOM_TYPES, getApartmentCategoryMeta } from "@/lib/constants";
import { getApartmentAvailabilityStatus } from "@/lib/apartment-availability";
import { localViewingNow, validViewingPhone } from "@/lib/viewing-booking";
import { cn } from "@/lib/utils";

interface PublicProposalApartment {
  id: string;
  publicCode: string;
  title: string;
  district: string;
  category: string;
  roomType: string;
  area: number;
  price: number;
  imageUrls: string[];
  electricityFee: string;
  waterFee: string;
  internetFee: string;
  serviceFees: string;
  deposit: string;
  minimumLease: string;
  status: string;
  availabilityCheckedAt: string;
  tags: string[];
  highlights: string[];
  cleanDescription: string;
}

interface PublicProposal {
  id: string;
  title: string;
  customerName: string;
  note: string;
  advisorName: string;
  advisorPhone: string;
  advisorZalo: string;
  clientSelectedIds: string[];
  clientFeedback: string;
  clientRespondedAt: string | null;
  viewCount: number;
  createdAt: string | null;
}

function formatVndMonthly(price: number) {
  if (!Number.isFinite(price) || price <= 0) return "Liên hệ";
  return `₫${(price * 1_000_000).toLocaleString("vi-VN")}`;
}

function cleanPhoneDigits(phone: string) {
  return (phone || "").replace(/[^\d]/g, "");
}

function ProposalApartmentCard({
  apt,
  selected,
  onToggle,
}: {
  apt: PublicProposalApartment;
  selected: boolean;
  onToggle: () => void;
}) {
  const [imgIdx, setImgIdx] = useState(0);
  const touchStartXRef = useRef<number | null>(null);
  const images = apt.imageUrls?.length ? apt.imageUrls : [];
  const availability = getApartmentAvailabilityStatus(apt as any);
  const categoryMeta = getApartmentCategoryMeta(apt.category);
  const roomTypeLabel =
    ROOM_TYPES.find((r) => r.value === apt.roomType)?.label || apt.roomType;

  const hasService = Boolean(apt.serviceFees?.trim());
  const electricity = apt.electricityFee?.trim() || "Theo quy định tòa nhà";
  const water = apt.waterFee?.trim() || "Đã bao gồm";
  const internet =
    apt.internetFee?.trim() ||
    (hasService ? "Gồm trong phí DV" : "Đã bao gồm");
  const service = apt.serviceFees?.trim() || "Đã bao gồm";

  const goPrev = () => {
    if (images.length <= 1) return;
    setImgIdx((prev) => (prev - 1 + images.length) % images.length);
  };

  const goNext = () => {
    if (images.length <= 1) return;
    setImgIdx((prev) => (prev + 1) % images.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || images.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(delta) < 35) return;
    if (delta < 0) goNext();
    else goPrev();
  };

  return (
    <article
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-2xl border bg-white transition-all shadow-[0_6px_24px_rgba(20,20,19,0.05)]",
        selected
          ? "border-[#cda533] ring-2 ring-[#cda533]/30"
          : "border-stone-200/90 hover:border-stone-300",
      )}
    >
      {/* Khung ảnh gọn cố định tỉ lệ 16/10 + slider trượt mượt 60fps */}
      <div
        className="group relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-stone-100 select-none"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {images.length > 0 ? (
          <div
            className="flex h-full w-full transition-transform duration-300 ease-out will-change-transform"
            style={{ transform: `translate3d(-${imgIdx * 100}%, 0, 0)` }}
          >
            {images.map((url, idx) => (
              <div key={`${apt.id}-img-${idx}`} className="h-full w-full shrink-0">
                <img
                  src={url}
                  alt={`${apt.title} - ảnh ${idx + 1}`}
                  loading={idx <= 1 ? "eager" : "lazy"}
                  decoding="async"
                  draggable={false}
                  className="h-full w-full object-cover"
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-stone-400">
            <Building2 className="h-9 w-9" />
          </div>
        )}

        <div className="pointer-events-none absolute left-2.5 top-2.5 flex items-center gap-1.5">
          <span className="rounded-full bg-black/75 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white backdrop-blur-xs">
            {apt.publicCode}
          </span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-semibold backdrop-blur-xs",
              availability.state === "rented"
                ? "bg-stone-800/80 text-stone-200"
                : "bg-emerald-600/90 text-white",
            )}
          >
            {availability.label}
          </span>
        </div>

        {images.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Ảnh trước"
              onClick={goPrev}
              className="absolute left-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-xs transition-all hover:bg-black/80 active:scale-95"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Ảnh tiếp theo"
              onClick={goNext}
              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-xs transition-all hover:bg-black/80 active:scale-95"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <span className="pointer-events-none absolute right-2.5 top-2.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
              {imgIdx + 1}/{images.length}
            </span>

            <div className="absolute bottom-2.5 inset-x-0 flex items-center justify-center gap-1.5">
              {images.slice(0, 8).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Xem ảnh ${idx + 1}`}
                  onClick={() => setImgIdx(idx)}
                  className={cn(
                    "h-1.5 rounded-full transition-all duration-300",
                    imgIdx === idx
                      ? "w-4 bg-white shadow-xs"
                      : "w-1.5 bg-white/60 hover:bg-white/90",
                  )}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Form nội dung đồng đều 1 cấu trúc duy nhất */}
      <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-stone-500">
              <span className="rounded bg-[#faf7f0] border border-[#e7dcc1] px-1.5 py-0.5 font-semibold text-[#8c6e23]">
                {categoryMeta.label}
              </span>
              <span>·</span>
              <span>{roomTypeLabel}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-0.5">
                <Maximize2 className="h-3 w-3" /> {apt.area}m²
              </span>
            </div>
            <h2 className="line-clamp-1 text-base font-bold text-stone-900">
              {apt.title}
            </h2>
            <p className="inline-flex items-center gap-1 text-xs text-stone-500 line-clamp-1">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              {apt.district ? `${apt.district}, Hà Nội` : "Hà Nội"}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-lg sm:text-xl font-extrabold tracking-tight text-stone-900 whitespace-nowrap">
              {formatVndMonthly(apt.price)}
            </p>
            <p className="text-[11px] text-stone-500">/tháng</p>
          </div>
        </div>

        {/* Bảng chi phí cố định 3 hàng đồng đều trên mọi thẻ */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl border border-stone-200/80 bg-[#faf8f4]/80 p-3 text-xs">
          <div className="flex items-start gap-1.5 min-w-0">
            <Zap className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[#9b8052]" />
            <div className="min-w-0">
              <p className="text-[10px] text-stone-500 leading-none">Điện</p>
              <p className="mt-0.5 truncate font-semibold text-stone-800" title={electricity}>
                {electricity}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-1.5 min-w-0">
            <Droplets className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[#9b8052]" />
            <div className="min-w-0">
              <p className="text-[10px] text-stone-500 leading-none">Nước</p>
              <p className="mt-0.5 truncate font-semibold text-stone-800" title={water}>
                {water}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-1.5 min-w-0">
            <Wifi className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[#9b8052]" />
            <div className="min-w-0">
              <p className="text-[10px] text-stone-500 leading-none">Mạng / Wifi</p>
              <p className="mt-0.5 truncate font-semibold text-stone-800" title={internet}>
                {internet}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-1.5 min-w-0">
            <Building2 className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[#9b8052]" />
            <div className="min-w-0">
              <p className="text-[10px] text-stone-500 leading-none">Phí dịch vụ</p>
              <p className="mt-0.5 truncate font-semibold text-stone-800" title={service}>
                {service}
              </p>
            </div>
          </div>
          <div className="col-span-2 pt-2 border-t border-stone-200/70 flex items-center justify-between gap-2 text-[11px] text-stone-600">
            <span className="truncate">
              Cọc: <strong className="text-stone-900">{apt.deposit?.trim() || "1 tháng"}</strong>
            </span>
            <span className="truncate">
              HĐ: <strong className="text-stone-900">{apt.minimumLease?.trim() || "1 năm"}</strong>
            </span>
          </div>
        </div>

        {/* Footer cố định đáy */}
        <div className="mt-auto flex items-center gap-2 pt-2 border-t border-stone-100">
          <button
            type="button"
            onClick={onToggle}
            aria-pressed={selected}
            className={cn(
              "inline-flex flex-1 h-10 items-center justify-center gap-2 rounded-xl px-3 text-xs sm:text-sm font-semibold transition-all active:scale-[0.98]",
              selected
                ? "bg-[#cda533] text-stone-950 shadow-xs"
                : "bg-stone-900 text-white hover:bg-stone-800",
            )}
          >
            <span
              className={cn(
                "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                selected
                  ? "border-stone-900 bg-stone-900 text-white"
                  : "border-white/50",
              )}
            >
              {selected && <Check className="h-3 w-3 stroke-[3]" />}
            </span>
            {selected ? "Đã chọn đi xem" : "Chọn căn này đi xem"}
          </button>

          <Link
            href={`/apartments/${apt.id}`}
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-stone-200 px-3 text-xs font-semibold text-stone-700 hover:border-stone-300 hover:bg-stone-50"
          >
            Chi tiết <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </article>
  );
}

export default function ProposalViewClient({
  proposalId,
}: {
  proposalId: string;
}) {
  const searchParams = useSearchParams();
  const isPreview = searchParams.get("preview") === "1";
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState<PublicProposal | null>(null);
  const [apartments, setApartments] = useState<PublicProposalApartment[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [todayMinDate, setTodayMinDate] = useState("");
  const [viewingDate, setViewingDate] = useState("");
  const [viewingTime, setViewingTime] = useState("");
  const [viewingMode, setViewingMode] = useState<"in_person" | "video">(
    "in_person",
  );
  const [feedback, setFeedback] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    const today = localViewingNow().slice(0, 10);
    setTodayMinDate(today);
    setViewingDate((prev) => prev || today);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(
      `/api/proposals/${encodeURIComponent(proposalId)}${isPreview ? "?preview=1" : ""}`,
    )
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể mở link đề xuất.");
        if (!cancelled) {
          setProposal(data.proposal);
          setApartments(data.apartments || []);
          setSelectedIds(data.proposal?.clientSelectedIds || []);
          setClientName(data.proposal?.customerName || "");
          setFeedback(data.proposal?.clientFeedback || "");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Đã có lỗi xảy ra.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [proposalId, isPreview]);

  const toggleSelect = (id: string) => {
    setSavedSuccess(false);
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSubmitSelection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proposal) return;
    if (selectedIds.length === 0) {
      toast({
        variant: "destructive",
        title: "Bạn chưa chọn căn nào",
        description:
          "Hãy tick vào ít nhất 1 căn bạn muốn xem ở danh sách phía trên.",
      });
      return;
    }
    if (!validViewingPhone(clientPhone)) {
      toast({
        variant: "destructive",
        title: "Số điện thoại chưa hợp lệ",
        description:
          "Vui lòng nhập số điện thoại / Zalo để chuyên viên xác nhận lịch xem nhà.",
      });
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch(
        `/api/proposals/${encodeURIComponent(proposal.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "select",
            clientSelectedIds: selectedIds,
            clientName: clientName.trim(),
            clientPhone: clientPhone.trim(),
            viewingDate,
            viewingTime,
            viewingMode,
            clientFeedback: feedback.trim(),
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể gửi yêu cầu xem nhà.");

      setSavedSuccess(true);
      toast({
        title: "Đã đặt lịch xem nhà thành công!",
        description: `Hệ thống đã tạo lịch xem ${selectedIds.length} căn gửi tới ${proposal.advisorName} và bộ phận điều phối.`,
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Gửi chưa thành công",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const phoneDigits = cleanPhoneDigits(proposal?.advisorPhone || "0812442111");
  const zaloDigits = cleanPhoneDigits(
    proposal?.advisorZalo || proposal?.advisorPhone || "0812442111",
  );
  const selectedCodes = apartments
    .filter((a) => selectedIds.includes(a.id))
    .map((a) => a.publicCode);

  const inputClass =
    "w-full min-w-0 max-w-full h-11 rounded-xl border border-stone-200 bg-stone-50/70 px-3 text-sm text-stone-900 placeholder:text-stone-400 outline-none transition-all focus:border-[#b8922a] focus:bg-white focus:ring-2 focus:ring-[#cda533]/20";

  return (
    <div className="min-h-screen flex flex-col bg-[#fbf8f3]">
      <Header />

      <main className="flex-1 container mx-auto px-4 py-8 md:px-6 md:py-10 max-w-6xl">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3 text-stone-500">
            <Loader2 className="h-8 w-8 animate-spin text-[#b8922a]" />
            <p className="text-sm font-medium">Đang tải bộ căn hộ đề xuất...</p>
          </div>
        ) : error || !proposal ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-stone-200 bg-white p-8 text-center space-y-4">
            <h1 className="text-xl font-bold text-stone-900">
              Không thể mở link đề xuất
            </h1>
            <p className="text-sm text-stone-500">
              {error || "Bộ đề xuất không tồn tại hoặc đã hết hiệu lực."}
            </p>
            <Link
              href="/tim-kiem"
              className="inline-flex items-center justify-center rounded-full bg-stone-900 px-6 py-3 text-sm font-semibold text-white hover:bg-[#cda533] hover:text-stone-950"
            >
              Khám phá căn hộ tại Hanoi Residences
            </Link>
          </div>
        ) : (
          <div className="space-y-8">
            {/* Banner giới thiệu bộ đề xuất */}
            <section className="rounded-3xl border border-stone-200/90 bg-[#141413] p-6 sm:p-8 text-white shadow-xl">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-3 max-w-2xl">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-[#cda533]/40 bg-[#cda533]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#f3d684]">
                    <ClipboardList className="h-3.5 w-3.5" />
                    Bộ đề xuất riêng · Dành cho {proposal.customerName}
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                    {proposal.title}
                  </h1>
                  {proposal.note ? (
                    <p className="text-sm leading-relaxed text-stone-300 whitespace-pre-line">
                      {proposal.note}
                    </p>
                  ) : (
                    <p className="text-sm text-stone-300">
                      Dưới đây là {apartments.length} căn hộ phù hợp nhất được chọn lọc
                      sẵn. Anh/chị có thể lướt ảnh, so sánh chi phí và tick trực tiếp
                      những căn muốn đi xem thực tế.
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-white/15 bg-white/[0.06] p-4 sm:p-5 space-y-3 lg:w-80 shrink-0">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                      Chuyên viên phụ trách
                    </p>
                    <p className="text-base font-bold text-white mt-0.5">
                      {proposal.advisorName}
                    </p>
                    <p className="text-xs text-[#f3d684] font-medium mt-0.5">
                      0đ phí môi giới · Dẫn xem nhà miễn phí
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={`tel:${phoneDigits}`}
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#cda533] px-3 text-xs font-bold text-stone-950 hover:bg-[#dfb94b] transition-colors"
                    >
                      <Phone className="h-3.5 w-3.5" /> Gọi ngay
                    </a>
                    <a
                      href={`https://zalo.me/${zaloDigits}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20 transition-colors"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> Nhắn Zalo
                    </a>
                  </div>
                </div>
              </div>
            </section>

            {/* Thanh chọn nhanh tất cả căn trong link đề xuất CTV */}
            {apartments.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white px-4 py-3">
                <p className="text-xs sm:text-sm font-medium text-stone-700">
                  Đã chọn{" "}
                  <strong className="text-[#9b8052]">
                    {selectedIds.length}/{apartments.length}
                  </strong>{" "}
                  căn trong bộ đề xuất để đi xem
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(apartments.map((item) => item.id))
                    }
                    className="rounded-lg border border-[#cda533]/70 bg-[#faf7f0] px-3 py-1 text-xs font-semibold text-stone-900 hover:bg-[#cda533]/20"
                  >
                    Chọn tất cả ({apartments.length} căn)
                  </button>
                  {selectedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:text-stone-900"
                    >
                      Bỏ chọn
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Lưới thẻ căn hộ đồng đều 1 form duy nhất */}
            <section className="grid grid-cols-1 md:grid-cols-2 gap-5 items-stretch">
              {apartments.map((apt) => (
                <ProposalApartmentCard
                  key={apt.id}
                  apt={apt}
                  selected={selectedIds.includes(apt.id)}
                  onToggle={() => toggleSelect(apt.id)}
                />
              ))}
            </section>

            {/* Form chốt lịch xem nhà (tự động tạo lịch dẫn vào hệ thống CTV & Admin/Giám đốc) */}
            <section className="rounded-3xl border border-stone-200 bg-white p-5 sm:p-8 shadow-sm">
              <form
                onSubmit={handleSubmitSelection}
                className="space-y-4 overflow-x-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold text-stone-900">
                      Xác nhận đặt lịch xem nhà
                    </h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {selectedIds.length > 0
                        ? `Đang chọn ${selectedIds.length} căn: ${selectedCodes.join(", ")}`
                        : "Tick chọn các căn ưng ý ở trên rồi điền SĐT & ngày xem để xếp lịch ngay."}
                    </p>
                  </div>
                  {savedSuccess && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> Đã gửi lịch xem thành công
                    </span>
                  )}
                </div>

                {/* Hình thức xem */}
                <div className="grid grid-cols-2 gap-1.5 max-w-sm rounded-xl border border-stone-200/80 bg-stone-100/80 p-1">
                  <button
                    type="button"
                    onClick={() => setViewingMode("in_person")}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all",
                      viewingMode === "in_person"
                        ? "bg-white text-stone-900 shadow-xs"
                        : "text-stone-500 hover:text-stone-800",
                    )}
                  >
                    <Home className="h-3.5 w-3.5" /> Xem trực tiếp
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewingMode("video")}
                    className={cn(
                      "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all",
                      viewingMode === "video"
                        ? "bg-white text-stone-900 shadow-xs"
                        : "text-stone-500 hover:text-stone-800",
                    )}
                  >
                    <Video className="h-3.5 w-3.5" /> Xem qua video
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <label className="text-xs font-semibold text-stone-700">
                      Họ và tên <span className="text-rose-500">*</span>
                    </label>
                    <input
                      required
                      type="text"
                      maxLength={80}
                      placeholder="Nhập họ tên của bạn"
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <label className="text-xs font-semibold text-stone-700">
                      Số điện thoại / Zalo <span className="text-rose-500">*</span>
                    </label>
                    <input
                      required
                      type="tel"
                      maxLength={24}
                      placeholder="09xx xxx xxx"
                      value={clientPhone}
                      onChange={(e) => setClientPhone(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex min-w-0 flex-col gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-700">
                      <CalendarDays className="h-3.5 w-3.5 text-[#9b8052]" />
                      Ngày dự kiến xem <span className="text-rose-500">*</span>
                    </span>
                    <input
                      required
                      type="date"
                      min={todayMinDate || undefined}
                      value={viewingDate}
                      onChange={(e) => setViewingDate(e.target.value)}
                      className={`${inputClass} bg-white appearance-none`}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1.5">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-700">
                      <Clock className="h-3.5 w-3.5 text-[#9b8052]" />
                      Giờ xem (tùy chọn)
                    </span>
                    <input
                      type="time"
                      min="08:00"
                      max="22:00"
                      value={viewingTime}
                      onChange={(e) => setViewingTime(e.target.value)}
                      className={`${inputClass} bg-white appearance-none`}
                    />
                  </label>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-stone-700">
                    Ghi chú thêm (nếu có)
                  </label>
                  <input
                    type="text"
                    maxLength={1000}
                    placeholder="VD: Xem từ 17h30, cần chỗ gửi xe điện, nuôi thú cưng..."
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    type="submit"
                    disabled={isSaving}
                    className="h-11 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-semibold px-6 gap-2"
                  >
                    {isSaving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CalendarCheck className="h-4 w-4" />
                    )}
                    Xác nhận đặt lịch xem ({selectedIds.length} căn)
                  </Button>

                  <a
                    href={`https://zalo.me/${zaloDigits}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-5 text-sm font-semibold text-stone-800 hover:bg-stone-50"
                  >
                    <MessageCircle className="h-4 w-4 text-blue-600" />
                    Nhắn trực tiếp qua Zalo
                  </a>
                </div>

                <p className="flex items-center gap-1.5 text-xs text-stone-500">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                  Cam kết thông tin minh bạch, xem nhà trực tiếp miễn phí 100%.
                </p>
              </form>
            </section>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
