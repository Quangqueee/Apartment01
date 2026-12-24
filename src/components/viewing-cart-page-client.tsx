"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Home,
  Loader2,
  MapPin,
  Maximize2,
  Phone,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Video,
  X,
} from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";
import TurnstileWidget from "@/components/turnstile-widget";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { useCompare } from "@/context/compare-context";
import { useToast } from "@/hooks/use-toast";
import { ROOM_TYPES, getApartmentCategoryMeta } from "@/lib/constants";
import { getPublicListingCode } from "@/lib/source-code";
import { buildApartmentPath } from "@/lib/apartment-url";
import {
  localViewingNow,
  validViewingPhone,
  validateViewingSlots,
} from "@/lib/viewing-booking";
import { cn, formatCardTitleUppercase } from "@/lib/utils";
import { trackEvent } from "@/lib/analytics";
import {
  getAttributionPayload,
  type AttributionPayload,
} from "@/lib/attribution";

const PENDING_RECEIPT_KEY = "hr_viewing_cart_pending_v1";

interface PendingReceipt {
  groupBookingId: string;
  codes: string[];
  count: number;
  dateTime: string;
  submittedAt: string;
}

function formatMonthlyVnd(price: number | string) {
  const num = typeof price === "number" ? price : Number(price);
  if (Number.isFinite(num) && num > 0) {
    return `₫${(num * 1_000_000).toLocaleString("vi-VN")}`;
  }
  return "Liên hệ";
}

export default function ViewingCartPageClient() {
  const { user, userData } = useAuth();
  const {
    viewingCartItems,
    maxViewingCartItems,
    maxViewingBookingSelect,
    removeFromViewingCart,
    removeManyFromViewingCart,
    clearViewingCart,
  } = useCompare();
  const { toast } = useToast();

  const formOpenedAtRef = useRef<number>(0);
  const requestIdRef = useRef<string | null>(null);
  const attributionRef = useRef<AttributionPayload | null>(null);
  const initializedSelectionRef = useRef(false);

  // Danh sách căn được tick chọn cho lượt xem này (tối đa 4 căn)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [todayMinDate, setTodayMinDate] = useState("");

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [viewingMode, setViewingMode] = useState<"in_person" | "video">(
    "in_person",
  );
  const [contactChannel, setContactChannel] = useState<
    "zalo" | "phone" | "whatsapp" | "email"
  >("zalo");
  const [contactEmail, setContactEmail] = useState("");
  const [bookingDate, setBookingDate] = useState("");
  const [bookingTime, setBookingTime] = useState("");
  const [moveInDate, setMoveInDate] = useState("");
  const [notes, setNotes] = useState("");
  const [websiteTrap, setWebsiteTrap] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const [pendingReceipt, setPendingReceipt] = useState<PendingReceipt | null>(
    null,
  );
  const role = String(userData?.role || "guest").toLowerCase();
  const isStaff = ["admin", "director", "collaborator", "agent"].includes(role);

  // Khởi tạo ngày & thời điểm mở form ở client (tránh Hydration Mismatch theo múi giờ)
  useEffect(() => {
    formOpenedAtRef.current = Date.now();
    const today = localViewingNow().slice(0, 10);
    setTodayMinDate(today);
    setBookingDate((prev) => prev || today);

    try {
      const raw = window.localStorage.getItem(PENDING_RECEIPT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PendingReceipt;
        if (parsed?.groupBookingId) {
          setPendingReceipt(parsed);
        }
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (userData?.displayName)
      setName((prev) => prev || userData.displayName || "");
    if (userData?.phoneNumber)
      setPhone((prev) => prev || userData.phoneNumber || "");
  }, [userData]);

  // Đồng bộ danh sách tick chọn với các căn hiện có trong giỏ
  useEffect(() => {
    const validIdSet = new Set(viewingCartItems.map((item) => item.id));
    setSelectedIds((prev) => {
      const cleaned = prev.filter((id) => validIdSet.has(id));
      if (!initializedSelectionRef.current && viewingCartItems.length > 0) {
        initializedSelectionRef.current = true;
        return viewingCartItems
          .slice(0, maxViewingBookingSelect)
          .map((item) => item.id);
      }
      return cleaned;
    });
  }, [viewingCartItems, maxViewingBookingSelect]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return viewingCartItems;
    return viewingCartItems.filter((apt) => {
      const blob = [apt.title, apt.aiContent?.seoTitle, apt.district, apt.price]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [viewingCartItems, searchTerm]);

  const toggleSelectForViewing = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds((prev) => prev.filter((item) => item !== id));
      return;
    }
    if (selectedIds.length >= maxViewingBookingSelect) {
      toast({
        title: `Chọn tối đa ${maxViewingBookingSelect} căn mỗi lượt xem`,
        description:
          "Bạn vẫn có thể lưu thoải mái trong giỏ, nhưng mỗi lượt đặt lịch chỉ chọn tối đa 4 căn.",
      });
      return;
    }
    setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const selectFirstFour = () => {
    setSelectedIds(
      filteredItems
        .slice(0, maxViewingBookingSelect)
        .map((item) => item.id),
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (selectedIds.length === 0) {
      toast({
        variant: "destructive",
        title: "Chưa chọn căn hộ để đi xem",
        description: `Hãy tick chọn từ 1 đến ${maxViewingBookingSelect} căn trong giỏ trước khi đặt lịch.`,
      });
      return;
    }

    const slots = [{ date: bookingDate, time: bookingTime }];
    const slotError = validateViewingSlots(slots);
    if (slotError) {
      toast({ variant: "destructive", title: slotError });
      return;
    }
    if (!validViewingPhone(phone)) {
      toast({
        variant: "destructive",
        title: "Số điện thoại chưa hợp lệ",
        description: "Vui lòng nhập đúng số điện thoại / Zalo để xác nhận lịch.",
      });
      return;
    }
    if (contactChannel === "email" && !contactEmail.trim()) {
      toast({
        variant: "destructive",
        title: "Vui lòng nhập email liên hệ.",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const isNewAttempt = !requestIdRef.current;
      const requestId = requestIdRef.current || crypto.randomUUID();
      requestIdRef.current = requestId;
      if (isNewAttempt) {
        attributionRef.current = getAttributionPayload();
      }

      const res = await fetch("/api/viewing-cart-bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(user
            ? { Authorization: `Bearer ${await user.getIdToken()}` }
            : {}),
        },
        body: JSON.stringify({
          requestId,
          apartmentIds: selectedIds.slice(0, maxViewingBookingSelect),
          name: name.trim(),
          phone: phone.trim(),
          viewingMode,
          contactChannel,
          contactEmail: contactEmail.trim(),
          moveInDate,
          slots,
          notes: notes.trim(),
          website: websiteTrap,
          formOpenedAt: formOpenedAtRef.current,
          ...(attributionRef.current ? { attribution: attributionRef.current } : {}),
          ...(!isStaff && turnstileToken ? { turnstileToken } : {}),
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.error || "Không thể gửi yêu cầu đặt lịch.");
      }

      const bookedIds = selectedIds.slice(0, maxViewingBookingSelect);
      if (result?.created !== false) {
        trackEvent("generate_lead", {
          lead_type: "viewing_cart",
          cart_size: bookedIds.length,
        });
      }
      const receipt: PendingReceipt = {
        groupBookingId: result.groupBookingId || requestId,
        codes: Array.isArray(result.codes) ? result.codes : [],
        count: Number(result.count) || bookedIds.length,
        dateTime: bookingTime ? `${bookingTime} · ${bookingDate}` : bookingDate,
        submittedAt: new Date().toISOString(),
      };

      setPendingReceipt(receipt);
      try {
        window.localStorage.setItem(
          PENDING_RECEIPT_KEY,
          JSON.stringify(receipt),
        );
      } catch {
        /* ignore */
      }

      // Chỉ xóa các căn vừa đặt lịch khỏi giỏ; các căn chưa chọn vẫn giữ nguyên trong giỏ!
      removeManyFromViewingCart(bookedIds);
      setSelectedIds([]);
      requestIdRef.current = null;
      attributionRef.current = null;
      toast({
        title: `Đã gửi lịch xem ${receipt.count} căn hộ!`,
        description:
          "Nhân viên sẽ liên hệ xác nhận sớm nhất. Các căn còn lại trong giỏ vẫn được giữ nguyên.",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Chưa gửi được yêu cầu",
        description:
          err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setIsSubmitting(false);
      setTurnstileToken("");
      setTurnstileResetSignal((prev) => prev + 1);
    }
  };

  const inputClass =
    "w-full min-w-0 max-w-full h-11 rounded-xl border border-stone-200 bg-stone-50/70 px-3 text-sm text-stone-900 placeholder:text-stone-400 outline-none transition-all focus:border-[#b8922a] focus:bg-white focus:ring-2 focus:ring-[#cda533]/20";

  return (
    <div className="min-h-screen flex flex-col bg-[#fbf8f3]">
      <Header />

      <main className="flex-1 container mx-auto px-4 py-8 md:px-6 md:py-10 max-w-6xl">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link
              href="/tim-kiem"
              className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 transition-colors hover:text-stone-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Tiếp tục khám phá căn hộ
            </Link>
            <h1 className="flex items-center gap-2.5 text-2xl sm:text-3xl font-bold tracking-tight text-stone-900">
              <ShoppingBag className="h-7 w-7 text-[#9b8052]" />
              Giỏ xem nhà ({viewingCartItems.length}/{maxViewingCartItems})
            </h1>
            <p className="mt-1.5 text-sm text-stone-600">
              Lưu thoải mái tới {maxViewingCartItems} căn quan tâm, sau đó tick
              chọn tối đa <strong>{maxViewingBookingSelect} căn/lượt</strong> để
              đặt lịch đi xem miễn phí.
            </p>
          </div>

          {viewingCartItems.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearViewingCart();
                setSelectedIds([]);
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white px-4 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Xóa hết giỏ
            </button>
          )}
        </div>

        {/* Banner xác nhận đơn vừa gửi */}
        {pendingReceipt && (
          <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50/75 p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-sm sm:text-base font-bold text-emerald-950">
                    Đã gửi lịch xem {pendingReceipt.count} căn hộ (Đang chờ xác nhận)
                  </h2>
                  <p className="text-xs sm:text-sm text-emerald-900/85">
                    Mã căn:{" "}
                    <strong>
                      {pendingReceipt.codes.join(", ") || "Đang xử lý"}
                    </strong>{" "}
                    · Dự kiến: <strong>{pendingReceipt.dateTime}</strong>.
                  </p>
                  <p className="text-xs text-emerald-800/80">
                    Nhân viên sẽ xác nhận lịch này trước khi bạn tạo thêm lượt đặt
                    mới. Cần bổ sung gấp vui lòng gọi{" "}
                    <a href="tel:0812442111" className="font-bold underline">
                      081.2442.111
                    </a>
                    .
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Đóng thông báo"
                onClick={() => {
                  setPendingReceipt(null);
                  try {
                    window.localStorage.removeItem(PENDING_RECEIPT_KEY);
                  } catch {
                    /* ignore */
                  }
                }}
                className="rounded-lg p-1 text-emerald-700/70 hover:bg-emerald-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {user && (
              <Link
                href="/profile/bookings"
                className="inline-flex h-9 items-center rounded-xl bg-stone-900 px-4 text-xs font-semibold text-white hover:bg-stone-800"
              >
                Theo dõi lịch xem của tôi
              </Link>
            )}
          </div>
        )}

        {viewingCartItems.length === 0 ? (
          <div className="mx-auto max-w-xl rounded-3xl border border-stone-200 bg-white p-10 text-center shadow-xs space-y-4">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#faf7f0] text-[#9b8052]">
              <ShoppingBag className="h-8 w-8" />
            </div>
            <h2 className="text-xl font-bold text-stone-900">
              Giỏ xem nhà của bạn đang trống
            </h2>
            <p className="text-sm leading-relaxed text-stone-500">
              Mở chi tiết căn hộ bất kỳ (hoặc từ trang <strong>So sánh</strong>),
              bấm <strong>Thêm vào giỏ xem</strong> để lưu tới{" "}
              {maxViewingCartItems} căn quan tâm, rồi tick tối đa{" "}
              {maxViewingBookingSelect} căn/lượt để đi xem cùng một buổi.
            </p>
            <Link
              href="/tim-kiem"
              className="inline-flex items-center gap-2 rounded-full bg-stone-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#cda533] hover:text-stone-950"
            >
              Tìm căn hộ ngay
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Cột trái: Danh sách căn trong giỏ có checkbox chọn tối đa 4 căn */}
            <div className="lg:col-span-7 space-y-3.5">
              {/* Thanh công cụ chọn nhanh */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white px-4 py-3">
                <span className="text-xs sm:text-sm font-semibold text-stone-800">
                  Đã chọn{" "}
                  <strong className="text-[#9b8052]">
                    {selectedIds.length}/{maxViewingBookingSelect}
                  </strong>{" "}
                  căn cho lượt xem này
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={selectFirstFour}
                    className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                  >
                    Chọn nhanh {Math.min(maxViewingBookingSelect, filteredItems.length)} căn
                  </button>
                  {selectedIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="rounded-lg px-2 py-1 text-xs font-semibold text-stone-500 hover:text-stone-900"
                    >
                      Bỏ chọn hết
                    </button>
                  )}
                </div>
              </div>

              {/* Ô tìm nhanh trong giỏ khi có nhiều căn (chạy 100% client, 0 lượt đọc server) */}
              {viewingCartItems.length > 4 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Lọc nhanh căn trong giỏ theo tên phố, quận, giá..."
                    className="w-full h-10 rounded-xl border border-stone-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-[#b8922a]"
                  />
                </div>
              )}

              {filteredItems.map((apt) => {
                const isSelected = selectedIds.includes(apt.id);
                const rawCode = getPublicListingCode(apt.id, apt.publicNumber);
                const publicCode =
                  rawCode && rawCode !== "Chưa cấp mã"
                    ? rawCode
                    : `HR-${apt.id.slice(0, 6).toUpperCase()}`;
                const categoryLabel = getApartmentCategoryMeta(apt.category).label;
                const roomLabel =
                  ROOM_TYPES.find((r) => r.value === apt.roomType)?.label ||
                  apt.roomType;

                return (
                  <div
                    key={apt.id}
                    onClick={() => toggleSelectForViewing(apt.id)}
                    className={cn(
                      "cursor-pointer flex flex-col sm:flex-row gap-3.5 rounded-2xl border bg-white p-3.5 shadow-xs transition-all",
                      isSelected
                        ? "border-[#cda533] ring-2 ring-[#cda533]/25 bg-[#fffdf7]"
                        : "border-stone-200 hover:border-stone-300",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      {/* Checkbox chọn đi xem giống sàn TMĐT */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        aria-label={`Chọn ${apt.title} để đi xem`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSelectForViewing(apt.id);
                        }}
                        className={cn(
                          "mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors",
                          isSelected
                            ? "border-[#cda533] bg-[#cda533] text-stone-950"
                            : "border-stone-300 bg-white",
                        )}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                      </button>

                      <Link
                        href={buildApartmentPath(apt)}
                        onClick={(e) => e.stopPropagation()}
                        className="relative aspect-[16/10] sm:aspect-[4/3] w-32 sm:w-36 shrink-0 overflow-hidden rounded-xl bg-stone-100"
                      >
                        {apt.imageUrls?.[0] ? (
                          <img
                            src={apt.imageUrls[0]}
                            alt={apt.title}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center text-stone-400">
                            <Building2 className="h-7 w-7" />
                          </div>
                        )}
                        <span className="absolute left-1.5 top-1.5 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-bold text-white">
                          {publicCode}
                        </span>
                      </Link>
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-stone-500">
                            <span className="rounded bg-[#faf7f0] border border-[#e7dcc1] px-1.5 py-0.5 font-semibold text-[#8c6e23]">
                              {categoryLabel}
                            </span>
                            <span>·</span>
                            <span>{roomLabel}</span>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <Maximize2 className="h-3 w-3" /> {apt.area}m²
                            </span>
                          </div>
                          <Link
                            href={buildApartmentPath(apt)}
                            onClick={(e) => e.stopPropagation()}
                            title={formatCardTitleUppercase(
                              apt.aiContent?.seoTitle || apt.title,
                            )}
                            className="block line-clamp-1 text-sm sm:text-[15px] font-bold uppercase leading-[1.4] tracking-[0.005em] text-stone-900 hover:text-[#9b8052]"
                          >
                            {formatCardTitleUppercase(
                              apt.aiContent?.seoTitle || apt.title,
                            )}
                          </Link>
                          <p className="inline-flex items-center gap-1 text-xs text-stone-500">
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            {apt.district ? `${apt.district}, Hà Nội` : "Hà Nội"}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFromViewingCart(apt.id);
                          }}
                          aria-label={`Bỏ ${apt.title} khỏi giỏ xem`}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-stone-100">
                        <p className="text-base font-extrabold text-stone-900">
                          {formatMonthlyVnd(apt.price)}
                          <span className="text-xs font-normal text-stone-500">
                            /tháng
                          </span>
                        </p>
                        <Link
                          href={buildApartmentPath(apt)}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-stone-600 hover:text-stone-900"
                        >
                          Chi tiết <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Cột phải: Form đặt lịch cho các căn đã tick (tối đa 4 căn) */}
            <div className="lg:col-span-5 lg:sticky lg:top-[calc(var(--site-header-height)+1rem)]">
              <div className="rounded-3xl border border-stone-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
                <div className="border-b border-stone-100 pb-3.5">
                  <h2 className="text-lg font-bold text-stone-900">
                    Đặt lịch xem ({selectedIds.length}/{maxViewingBookingSelect} căn
                    đã chọn)
                  </h2>
                  <p className="text-xs text-stone-500 mt-1">
                    Chuyên viên sẽ kiểm tra tình trạng phòng và liên hệ xác nhận
                    lộ trình xem nhà hợp lý nhất cho bạn.
                  </p>
                </div>

                <form
                  onSubmit={handleSubmit}
                  className="space-y-3.5 overflow-x-hidden"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none fixed -left-[9999px] top-0 h-0 w-0 overflow-hidden opacity-0"
                  >
                    <label htmlFor="website-field">Website</label>
                    <input
                      id="website-field"
                      name="website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={websiteTrap}
                      onChange={(e) => setWebsiteTrap(e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-stone-200/80 bg-stone-100/80 p-1">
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

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-stone-700">
                      Họ và tên <span className="text-rose-500">*</span>
                    </label>
                    <input
                      required
                      type="text"
                      maxLength={80}
                      placeholder="Nhập họ tên của bạn"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-stone-700">
                      Số điện thoại / Zalo <span className="text-rose-500">*</span>
                    </label>
                    <input
                      required
                      type="tel"
                      maxLength={24}
                      placeholder="09xx xxx xxx"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className={inputClass}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-700">
                        <CalendarDays className="h-3.5 w-3.5 text-[#9b8052]" />
                        Ngày xem <span className="text-rose-500">*</span>
                      </span>
                      <input
                        required
                        type="date"
                        min={todayMinDate || undefined}
                        value={bookingDate}
                        onChange={(e) => setBookingDate(e.target.value)}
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
                        value={bookingTime}
                        onChange={(e) => setBookingTime(e.target.value)}
                        className={`${inputClass} bg-white appearance-none`}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-xs font-semibold text-stone-700">
                        Liên hệ qua
                      </span>
                      <div className="relative min-w-0">
                        <select
                          value={contactChannel}
                          onChange={(e) =>
                            setContactChannel(
                              e.target.value as
                                | "zalo"
                                | "phone"
                                | "whatsapp"
                                | "email",
                            )
                          }
                          className={`${inputClass} appearance-none bg-white pr-9`}
                        >
                          <option value="zalo">Zalo</option>
                          <option value="phone">Điện thoại</option>
                          <option value="whatsapp">WhatsApp</option>
                          <option value="email">Email</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                      </div>
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-xs font-semibold text-stone-700">
                        Dự kiến chuyển vào
                      </span>
                      <input
                        type="date"
                        min={bookingDate || todayMinDate || undefined}
                        value={moveInDate}
                        onChange={(e) => setMoveInDate(e.target.value)}
                        className={`${inputClass} bg-white appearance-none`}
                      />
                    </label>
                  </div>

                  {contactChannel === "email" && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-stone-700">
                        Email liên hệ <span className="text-rose-500">*</span>
                      </label>
                      <input
                        required
                        type="email"
                        maxLength={120}
                        placeholder="name@example.com"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-stone-700">
                      Ghi chú thêm
                    </label>
                    <textarea
                      maxLength={1500}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="VD: Rảnh sau 17h30, cần chỗ để xe điện, nuôi mèo..."
                      className="w-full min-w-0 max-w-full rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-sm outline-none focus:border-[#b8922a] focus:bg-white resize-none h-20"
                    />
                  </div>

                  <div className="rounded-xl border border-amber-200/70 bg-[#faf7f0] px-3 py-2.5 text-[11px] leading-relaxed text-stone-600">
                    Mỗi khách được giữ tối đa{" "}
                    <strong>{maxViewingBookingSelect} căn đang chờ xác nhận</strong>{" "}
                    (nếu mới đặt 1–2 căn vẫn có thể đặt thêm cho đến khi đủ 4 căn).
                    Các căn chưa chọn vẫn giữ nguyên trong giỏ.
                  </div>

                  {!isStaff && (
                    <TurnstileWidget
                      onToken={setTurnstileToken}
                      onExpire={() => setTurnstileToken("")}
                      resetSignal={turnstileResetSignal}
                    />
                  )}

                  <Button
                    type="submit"
                    disabled={isSubmitting || selectedIds.length === 0}
                    className="w-full h-11 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-semibold gap-2"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CalendarCheck className="h-4 w-4" />
                    )}
                    Đặt lịch xem {selectedIds.length} căn đã chọn
                  </Button>

                  <a
                    href="tel:0812442111"
                    className="flex items-center justify-center gap-2 w-full h-10 rounded-xl border border-stone-200 bg-white text-xs sm:text-sm font-semibold text-stone-800 hover:bg-stone-50"
                  >
                    <Phone className="h-4 w-4 text-[#9b8052]" />
                    Gọi hỗ trợ nhanh 081.2442.111
                  </a>

                  <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-stone-500">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>0đ phí môi giới · Miễn phí dẫn xem nhà</span>
                  </p>
                </form>
              </div>
            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
