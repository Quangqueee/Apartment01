"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Building2,
  CalendarCheck,
  CalendarDays,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Droplets,
  ExternalLink,
  Globe,
  Home,
  Loader2,
  MapPin,
  Maximize2,
  Phone,
  ReceiptText,
  Scale,
  ShieldCheck,
  Video,
  Wifi,
  Zap,
} from "lucide-react";
import { ZaloSvgIcon } from "@/components/icons/zalo-icon";
import Header from "@/components/header";
import Footer from "@/components/footer";
import TurnstileWidget from "@/components/turnstile-widget";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { ROOM_TYPES, getApartmentCategoryMeta } from "@/lib/constants";
import { getApartmentAvailabilityStatus } from "@/lib/apartment-availability";
import { buildApartmentPath } from "@/lib/apartment-url";
import { localViewingNow, validViewingPhone } from "@/lib/viewing-booking";
import { cn, formatCardTitleUppercase } from "@/lib/utils";
import { trackEvent } from "@/lib/analytics";
import { getAttributionPayload } from "@/lib/attribution";
import {
  COMPARISON_COPY,
  formatRentPrice,
  formatVndAmount,
  localizeAvailabilityText,
  localizeCategoryLabel,
  localizeRoomTypeLabel,
  type Currency,
  type Locale,
} from "@/lib/i18n";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  buildPublicFeeSummary,
  formatLeaseTermText,
  type PublicPricingBreakdown,
} from "@/lib/public-fee-display";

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
  pricingBreakdown?: PublicPricingBreakdown | null;
  deposit: string;
  minimumLease: string;
  status: string;
  availabilityCheckedAt: string;
  tags: string[];
  highlights: string[];
  cleanDescription: string;
  en?: {
    title: string;
    highlights: string[];
    cleanDescription: string;
  };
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

function cleanPhoneDigits(phone: string) {
  return (phone || "").replace(/[^\d]/g, "");
}

const FEE_ICONS = {
  electricity: Zap,
  water: Droplets,
  wifi: Wifi,
  serviceFee: ReceiptText,
} as const;

function ProposalApartmentCard({
  apt,
  selected,
  onToggle,
  locale,
  currency,
}: {
  apt: PublicProposalApartment;
  selected: boolean;
  onToggle: () => void;
  locale: Locale;
  currency: Currency;
}) {
  const [imgIdx, setImgIdx] = useState(0);
  const [feesExpanded, setFeesExpanded] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const copy = COMPARISON_COPY[locale];
  const displayTitle = formatCardTitleUppercase(
    locale === "en" && apt.en?.title ? apt.en.title : apt.title,
  );
  const feeSummary = buildPublicFeeSummary(apt, locale, currency);
  const images = apt.imageUrls?.length ? apt.imageUrls : [];
  const availability = getApartmentAvailabilityStatus({
    status:
      apt.status === "available" || apt.status === "rented"
        ? apt.status
        : undefined,
    availabilityCheckedAt: apt.availabilityCheckedAt,
    expectedAvailableDate: undefined,
    manualUnconfirmed: undefined,
    updatedAt: { seconds: 0, nanoseconds: 0 },
    createdAt: { seconds: 0, nanoseconds: 0 },
  });
  const categoryLabel = localizeCategoryLabel(
    apt.category,
    getApartmentCategoryMeta(apt.category).label,
    locale,
  );
  const roomTypeLabel = localizeRoomTypeLabel(
    apt.roomType,
    ROOM_TYPES.find((r) => r.value === apt.roomType)?.label || apt.roomType,
    locale,
  );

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
            {localizeAvailabilityText(
              availability.state,
              availability.label,
              locale,
            )}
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
                {categoryLabel}
              </span>
              <span>·</span>
              <span>{roomTypeLabel}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-0.5">
                <Maximize2 className="h-3 w-3" /> {apt.area}m²
              </span>
            </div>
            <h2
              title={displayTitle}
              className="line-clamp-1 text-[15px] font-bold uppercase leading-[1.4] tracking-[0.005em] text-stone-900"
            >
              {displayTitle}
            </h2>
            <p className="inline-flex items-center gap-1 text-xs text-stone-500 line-clamp-1">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              {apt.district
                ? locale === "en"
                  ? `${apt.district}, Hanoi`
                  : `${apt.district}, Hà Nội`
                : locale === "en"
                  ? "Hanoi"
                  : "Hà Nội"}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-lg sm:text-xl font-extrabold tracking-tight text-[#2D4A3E] whitespace-nowrap">
              {formatRentPrice(apt.price, currency, locale)}
            </p>
            <p className="text-[11px] text-stone-500">{copy.perMonth}</p>
          </div>
        </div>

        {/* Điều kiện hợp đồng gọn */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200/80 bg-[#faf8f4]/80 px-3 py-2 text-xs text-stone-600">
          <span className="inline-flex items-center gap-1.5 truncate">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#9b8052]" />
            {locale === "en" ? "Deposit:" : "Cọc:"}{" "}
            <strong className="text-stone-900">
              {formatLeaseTermText(
                apt.deposit,
                locale,
                locale === "en" ? "1 month" : "1 tháng",
              )}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5 truncate">
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#9b8052]" />
            {locale === "en" ? "Min lease:" : "HĐ tối thiểu:"}{" "}
            <strong className="text-stone-900">
              {formatLeaseTermText(
                apt.minimumLease,
                locale,
                locale === "en" ? "1 year" : "1 năm",
              )}
            </strong>
          </span>
        </div>

        {/* Khối Phí dịch vụ chuẩn hóa 2x2 + Chi tiết phụ phí thu gọn mặc định */}
        <div className="rounded-xl border border-[#2D4A3E]/15 bg-[#F7F8F5]/80 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#2D4A3E]">
              {copy.feesHeading}
            </span>
            {feeSummary.hasAnyExtra && (
              <button
                type="button"
                onClick={() => setFeesExpanded((prev) => !prev)}
                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#8c6e23] hover:text-[#2D4A3E]"
              >
                {copy.feeDetails} ({feeSummary.extraItems.length})
                <ChevronDown
                  className={cn(
                    "h-3 w-3 transition-transform",
                    feesExpanded && "rotate-180",
                  )}
                />
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
            {feeSummary.coreRows.map((row) => {
              const Icon = FEE_ICONS[row.key];
              return (
                <div key={row.key} className="min-w-0">
                  <p className="flex items-center gap-1 text-stone-500">
                    <Icon className="h-3 w-3 shrink-0 text-[#9b8052]" />
                    <span className="truncate">{row.label}</span>
                  </p>
                  <p
                    className={cn(
                      "truncate pl-4 font-semibold",
                      row.hasValue ? "text-stone-900" : "text-stone-400 font-normal",
                    )}
                    title={row.value}
                  >
                    {row.value}
                  </p>
                </div>
              );
            })}
          </div>
          {feesExpanded && feeSummary.extraItems.length > 0 && (
            <ul className="space-y-1 border-t border-[#2D4A3E]/10 pt-2 text-[11px] text-stone-700">
              {feeSummary.extraItems.map((item, idx) => (
                <li
                  key={`${item.label}-${idx}`}
                  className="flex items-start justify-between gap-2"
                >
                  <span className="text-stone-500">
                    {item.label || (item.isParking ? copy.parking : copy.extraFees)}
                  </span>
                  <span className="text-right font-semibold text-stone-900">
                    {item.display}
                  </span>
                </li>
              ))}
            </ul>
          )}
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
            {selected ? copy.selectedForViewing : copy.selectForViewing}
          </button>

          <Link
            href={buildApartmentPath(apt)}
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-stone-200 px-3 text-xs font-semibold text-stone-700 hover:border-stone-300 hover:bg-stone-50"
          >
            {copy.detailsShort} <ExternalLink className="h-3.5 w-3.5" />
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
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const { locale, currency, setLocale: changeLocale, setCurrency: changeCurrency } =
    useLocaleCurrency();

  const copy = COMPARISON_COPY[locale];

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
      const attribution = getAttributionPayload();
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
            ...(attribution ? { attribution } : {}),
            ...(turnstileToken ? { turnstileToken } : {}),
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể gửi yêu cầu xem nhà.");

      if (data?.created !== false) {
        trackEvent("generate_lead", {
          lead_type: "proposal_select",
          cart_size: selectedIds.length,
        });
      }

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
      setTurnstileToken("");
      setTurnstileResetSignal((prev) => prev + 1);
    }
  };

  const phoneDigits = cleanPhoneDigits(proposal?.advisorPhone || "0812442111");
  const zaloDigits = cleanPhoneDigits(
    proposal?.advisorZalo || proposal?.advisorPhone || "0812442111",
  );
  const selectedCodes = apartments
    .filter((a) => selectedIds.includes(a.id))
    .map((a) => a.publicCode);

  const feeSummaries = new Map(
    apartments.map((apt) => [apt.id, buildPublicFeeSummary(apt, locale, currency)]),
  );
  const validPrices = apartments
    .map((a) => (Number.isFinite(a.price) && a.price > 0 ? a.price : Infinity))
    .filter((v) => Number.isFinite(v));
  const minPrice = validPrices.length > 1 ? Math.min(...validPrices) : null;
  const validAreas = apartments
    .map((a) => (Number.isFinite(a.area) && a.area > 0 ? a.area : 0))
    .filter((v) => v > 0);
  const maxArea = validAreas.length > 1 ? Math.max(...validAreas) : null;
  const hasAnyParking = apartments.some((apt) =>
    Boolean(feeSummaries.get(apt.id)?.parkingHighlight),
  );
  const hasAnyOtherExtras = apartments.some(
    (apt) => (feeSummaries.get(apt.id)?.otherExtraItems.length || 0) > 0,
  );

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
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-[#cda533]/40 bg-[#cda533]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#f3d684]">
                      <ClipboardList className="h-3.5 w-3.5" />
                      {copy.proposalBadge(proposal.customerName)}
                    </div>
                    <div className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-white/10 p-0.5 text-[10px] font-bold">
                      <Globe className="ml-1.5 h-3 w-3 text-stone-300" />
                      {(["vi", "en"] as const).map((lng) => (
                        <button
                          key={lng}
                          type="button"
                          onClick={() => changeLocale(lng)}
                          className={cn(
                            "rounded-full px-2 py-0.5 uppercase transition-colors",
                            locale === lng
                              ? "bg-white text-stone-950"
                              : "text-stone-300 hover:text-white",
                          )}
                        >
                          {lng}
                        </button>
                      ))}
                      <span className="h-3 w-px bg-white/25" />
                      {(["VND", "USD"] as const).map((cur) => (
                        <button
                          key={cur}
                          type="button"
                          onClick={() => changeCurrency(cur)}
                          className={cn(
                            "rounded-full px-2 py-0.5 transition-colors",
                            currency === cur
                              ? "bg-[#CDA533] text-stone-950"
                              : "text-stone-300 hover:text-white",
                          )}
                        >
                          {cur}
                        </button>
                      ))}
                    </div>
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
                      {copy.defaultProposalIntro(apartments.length)}
                    </p>
                  )}
                  {currency === "USD" && (
                    <p className="text-[11px] text-[#f3d684]/90">
                      {copy.usdEstimateNote}
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-white/15 bg-white/[0.06] p-4 sm:p-5 space-y-3 lg:w-80 shrink-0">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                      {copy.advisorTitle}
                    </p>
                    <p className="text-base font-bold text-white mt-0.5">
                      {proposal.advisorName}
                    </p>
                    <p className="text-xs text-[#f3d684] font-medium mt-0.5">
                      {copy.zeroBrokerPitch}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={`tel:${phoneDigits}`}
                      onClick={() =>
                        trackEvent("click_call", { placement: "proposal_header" })
                      }
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#cda533] px-3 text-xs font-bold text-stone-950 hover:bg-[#dfb94b] transition-colors"
                    >
                      <Phone className="h-3.5 w-3.5" /> {copy.callNow}
                    </a>
                    <a
                      href={`https://zalo.me/${zaloDigits}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        trackEvent("click_zalo", { placement: "proposal_header" })
                      }
                      className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20 transition-colors"
                    >
                      <ZaloSvgIcon size={16} className="shrink-0" /> {copy.chatZalo}
                    </a>
                  </div>
                </div>
              </div>
            </section>

            {/* Thanh chọn nhanh tất cả căn trong link đề xuất CTV */}
            {apartments.length > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white px-4 py-3">
                <p className="text-xs sm:text-sm font-medium text-stone-700">
                  {copy.selectedSummary(selectedIds.length, apartments.length)}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(apartments.map((item) => item.id))
                    }
                    className="rounded-lg border border-[#cda533]/70 bg-[#faf7f0] px-3 py-1 text-xs font-semibold text-stone-900 hover:bg-[#cda533]/20"
                  >
                    {copy.selectAll(apartments.length)}
                  </button>
                  {selectedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:text-stone-900"
                    >
                      {copy.clearSelection}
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
                  locale={locale}
                  currency={currency}
                />
              ))}
            </section>

            {/* Bảng so sánh nhanh giá & phí dịch vụ (hiển thị khi có >= 2 căn) */}
            {apartments.length >= 2 && (
              <section className="overflow-hidden rounded-3xl border border-stone-200 bg-white shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-[#faf8f4] px-5 py-4">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-bold text-stone-900 sm:text-lg">
                      <Scale className="h-4 w-4 text-[#cda533]" />
                      {copy.quickCompareTitle}
                    </h2>
                    <p className="mt-0.5 text-xs text-stone-500">
                      {copy.quickCompareSubtitle}
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-stone-200 bg-white">
                        <th className="w-40 p-3.5 text-[11px] font-bold uppercase tracking-wider text-stone-500">
                          {copy.criteria}
                        </th>
                        {apartments.map((apt) => {
                          const selected = selectedIds.includes(apt.id);
                          const displayTitle =
                            locale === "en" && apt.en?.title
                              ? apt.en.title
                              : apt.title;
                          return (
                            <th
                              key={apt.id}
                              className="min-w-[170px] border-l border-stone-100 p-3.5 align-top font-normal"
                            >
                              <p className="text-[10px] font-bold text-[#9b8052]">
                                {apt.publicCode}
                              </p>
                              <p className="line-clamp-1 font-bold text-stone-900">
                                {displayTitle}
                              </p>
                              <button
                                type="button"
                                onClick={() => toggleSelect(apt.id)}
                                className={cn(
                                  "mt-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors",
                                  selected
                                    ? "bg-[#cda533] text-stone-950"
                                    : "bg-stone-100 text-stone-700 hover:bg-stone-200",
                                )}
                              >
                                {selected && <Check className="h-3 w-3" />}
                                {selected
                                  ? copy.selectedForViewing
                                  : copy.selectForViewing}
                              </button>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      <tr>
                        <td className="p-3.5 font-semibold text-stone-600">
                          {copy.rentPrice}
                        </td>
                        {apartments.map((apt) => {
                          const isBest =
                            minPrice !== null && apt.price === minPrice;
                          return (
                            <td
                              key={`price-${apt.id}`}
                              className="border-l border-stone-100 p-3.5"
                            >
                              <span className="font-bold text-[#2D4A3E]">
                                {formatRentPrice(apt.price, currency, locale)}
                              </span>
                              <span className="text-[11px] text-stone-500">
                                {copy.perMonth}
                              </span>
                              {isBest && (
                                <span className="ml-1.5 inline-flex rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                  {copy.bestPrice}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                      <tr>
                        <td className="p-3.5 font-semibold text-stone-600">
                          {copy.pricePerSqm}
                        </td>
                        {apartments.map((apt) => (
                          <td
                            key={`sqm-${apt.id}`}
                            className="border-l border-stone-100 p-3.5 text-stone-700"
                          >
                            {apt.area > 0 && apt.price > 0
                              ? `${formatVndAmount(Math.round((apt.price * 1_000_000) / apt.area), currency, locale)}/m²`
                              : copy.notUpdated}
                          </td>
                        ))}
                      </tr>
                      <tr>
                        <td className="p-3.5 font-semibold text-stone-600">
                          {copy.area} · {copy.roomType}
                        </td>
                        {apartments.map((apt) => {
                          const isBest = maxArea !== null && apt.area === maxArea;
                          const rt = localizeRoomTypeLabel(
                            apt.roomType,
                            ROOM_TYPES.find((r) => r.value === apt.roomType)
                              ?.label || apt.roomType,
                            locale,
                          );
                          return (
                            <td
                              key={`area-${apt.id}`}
                              className="border-l border-stone-100 p-3.5 text-stone-800"
                            >
                              <strong>{apt.area}m²</strong> · {rt}
                              {isBest && (
                                <span className="ml-1.5 inline-flex rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                  {copy.largest}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                      {(
                        [
                          { key: "electricity", label: copy.electricity, idx: 0, icon: Zap },
                          { key: "water", label: copy.water, idx: 1, icon: Droplets },
                          { key: "internet", label: copy.internet, idx: 2, icon: Wifi },
                          { key: "serviceFee", label: copy.serviceFee, idx: 3, icon: ReceiptText },
                        ] as const
                      ).map(({ key, label, idx, icon: Icon }) => (
                        <tr key={key}>
                          <td className="p-3.5 font-semibold text-stone-600">
                            <span className="inline-flex items-center gap-1.5">
                              <Icon className="h-3.5 w-3.5 shrink-0 text-[#9b8052]" />
                              {label}
                            </span>
                          </td>
                          {apartments.map((apt) => {
                            const row = feeSummaries.get(apt.id)?.coreRows[idx];
                            return (
                              <td
                                key={`${key}-${apt.id}`}
                                className={cn(
                                  "border-l border-stone-100 p-3.5 text-xs",
                                  row?.hasValue
                                    ? "font-medium text-stone-900"
                                    : "text-stone-400",
                                )}
                              >
                                {row?.value || copy.notUpdated}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      {hasAnyParking && (
                        <tr>
                          <td className="p-3.5 font-semibold text-stone-600">
                            <span className="inline-flex items-center gap-1.5">
                              <Car className="h-3.5 w-3.5 shrink-0 text-[#9b8052]" />
                              {copy.parking}
                            </span>
                          </td>
                          {apartments.map((apt) => {
                            const parking = feeSummaries.get(apt.id)?.parkingHighlight;
                            return (
                              <td
                                key={`parking-${apt.id}`}
                                className={cn(
                                  "border-l border-stone-100 p-3.5 text-xs",
                                  parking
                                    ? "font-medium text-stone-900"
                                    : "text-stone-400",
                                )}
                              >
                                {parking || copy.notUpdated}
                              </td>
                            );
                          })}
                        </tr>
                      )}
                      {hasAnyOtherExtras && (
                        <tr>
                          <td className="p-3.5 font-semibold text-stone-600">
                            {copy.extraFees}
                          </td>
                          {apartments.map((apt) => {
                            const extras =
                              feeSummaries.get(apt.id)?.otherExtraItems || [];
                            return (
                              <td
                                key={`extra-${apt.id}`}
                                className="border-l border-stone-100 p-3.5 text-xs text-stone-700"
                              >
                                {extras.length === 0 ? (
                                  <span className="text-stone-400">—</span>
                                ) : (
                                  <ul className="space-y-0.5">
                                    {extras.map((item, idx) => (
                                      <li key={`${item.label}-${idx}`}>
                                        {item.label ? `${item.label}: ` : ""}
                                        <span className="font-medium text-stone-900">
                                          {item.display}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      )}
                      <tr>
                        <td className="p-3.5 font-semibold text-stone-600">
                          {copy.deposit} · {copy.minLease}
                        </td>
                        {apartments.map((apt) => (
                          <td
                            key={`terms-${apt.id}`}
                            className="border-l border-stone-100 p-3.5 text-xs text-stone-800"
                          >
                            {formatLeaseTermText(
                              apt.deposit,
                              locale,
                              locale === "en" ? "1 month" : "1 tháng",
                            )}{" "}
                            ·{" "}
                            {formatLeaseTermText(
                              apt.minimumLease,
                              locale,
                              locale === "en" ? "1 year" : "1 năm",
                            )}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Form chốt lịch xem nhà (tự động tạo lịch dẫn vào hệ thống CTV & Admin/Giám đốc) */}
            <section className="rounded-3xl border border-stone-200 bg-white p-5 sm:p-8 shadow-sm">
              <form
                onSubmit={handleSubmitSelection}
                className="space-y-4 overflow-x-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg sm:text-xl font-bold text-stone-900">
                      {copy.bookingTitle}
                    </h2>
                    <p className="text-xs text-stone-500 mt-0.5">
                      {selectedIds.length > 0
                        ? copy.bookingSubtitleSelected(
                            selectedIds.length,
                            selectedCodes.join(", "),
                          )
                        : copy.bookingSubtitleEmpty}
                    </p>
                  </div>
                  {savedSuccess && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> {copy.bookingSent}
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
                    <Home className="h-3.5 w-3.5" /> {copy.inPerson}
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
                    <Video className="h-3.5 w-3.5" /> {copy.videoTour}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="min-w-0 space-y-1.5">
                    <label className="text-xs font-semibold text-stone-700">
                      {copy.fullName} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      required
                      type="text"
                      maxLength={80}
                      placeholder={
                        locale === "en" ? "Enter your full name" : "Nhập họ tên của bạn"
                      }
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div className="min-w-0 space-y-1.5">
                    <label className="text-xs font-semibold text-stone-700">
                      {copy.phoneZalo} <span className="text-rose-500">*</span>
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
                      {copy.preferredDate} <span className="text-rose-500">*</span>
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
                      {copy.preferredTime}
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
                    {copy.notesOptional}
                  </label>
                  <input
                    type="text"
                    maxLength={1000}
                    placeholder={
                      locale === "en"
                        ? "e.g. Available after 5:30 PM, need EV parking, have a cat..."
                        : "VD: Xem từ 17h30, cần chỗ gửi xe điện, nuôi thú cưng..."
                    }
                    value={feedback}
                    onChange={(e) => setFeedback(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <TurnstileWidget
                  onToken={setTurnstileToken}
                  onExpire={() => setTurnstileToken("")}
                  resetSignal={turnstileResetSignal}
                />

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
                    {copy.confirmBooking(selectedIds.length)}
                  </Button>

                  <a
                    href={`https://zalo.me/${zaloDigits}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      trackEvent("click_zalo", { placement: "proposal_form" })
                    }
                    className="inline-flex h-11 items-center gap-2 rounded-xl border border-stone-300 bg-white px-5 text-sm font-semibold text-stone-800 hover:bg-stone-50"
                  >
                    <ZaloSvgIcon size={16} className="shrink-0" />
                    {copy.chatZalo}
                  </a>
                </div>

                <p className="flex items-center gap-1.5 text-xs text-stone-500">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                  {copy.transparencyNote}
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
