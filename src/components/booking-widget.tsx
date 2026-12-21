"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useAuth } from "@/context/auth-context";
import { db } from "@/firebase";
import {
  collection,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Heart,
  Phone,
  Loader2,
  UserPlus,
  Users,
  Search,
  Home,
  Video,
  CalendarCheck,
  CalendarDays,
  Clock,
  ChevronDown,
  ChevronUp,
  Plus,
  X,
  ShieldCheck,
  MessageCircle,
  ArrowRight,
  Sparkles,
  CheckCircle2,
} from "lucide-react";
import { cn, formatPrice } from "@/lib/utils";
import { Apartment } from "@/lib/types";
import { trackEvent } from "@/lib/analytics";
import {
  getAttributionPayload,
  type AttributionPayload,
} from "@/lib/attribution";
import type { ApartmentAvailabilityInfo } from "@/lib/apartment-availability";
import { buildSearchHref } from "@/lib/districts";
import {
  canViewInternalSourceCode,
  getDisplaySourceCode,
  getDownloadListingCode,
  getReadableListingCode,
} from "@/lib/source-code";
import {
  copyTextNow,
  getPageShareUrl,
  openExternalUrl,
} from "@/lib/web-share";
import {
  getDefaultOneTapSelection,
  localViewingNow,
  ONE_TAP_DAY_OPTIONS,
  ONE_TAP_PERIOD_OPTIONS,
  resolveOneTapViewingSlot,
  validViewingPhone,
  validateViewingSlots,
  type OneTapDayPreset,
  type OneTapPeriodPreset,
  type ViewingSlot,
} from "@/lib/viewing-booking";
import {
  buildApartmentZaloMessage,
  buildApartmentZaloUrl,
  HOTLINE_TEL_HREF,
} from "@/lib/zalo-contact";
import { ZaloSvgIcon } from "@/components/multi-contact";
import TurnstileWidget from "@/components/turnstile-widget";
import CustomRequestForm, {
  getBudgetChipForPrice,
} from "@/components/custom-request-form";

// Helper function to remove Vietnamese tone marks
const removeVietnameseTones = (str: string = "") => {
  if (!str) return "";
  return str
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d") // Bổ sung xử lý chữ đ
    .replace(/Đ/g, "D") // Bổ sung xử lý chữ Đ
    .toLowerCase()
    .trim();
};

interface BookingWidgetProps {
  apartment: Apartment;
  isFavorited: boolean;
  onFavoriteToggle: (e?: React.MouseEvent) => void;
  isFavLoading: boolean;
  availability?: ApartmentAvailabilityInfo;
  statusHeader: string;
  statusLabel: string;
  statusTextColor: string;
  statusDotColor: string;
  hideMobileBar?: boolean;
  hasSimilarApartments?: boolean;
  adminControls?: React.ReactNode;
}

interface CtvOption {
  uid: string;
  displayName?: string;
  phoneNumber?: string;
}

export default function BookingWidget({
  apartment,
  isFavorited,
  onFavoriteToggle,
  isFavLoading,
  availability,
  statusHeader,
  statusLabel,
  statusTextColor,
  statusDotColor,
  hideMobileBar = false,
  hasSimilarApartments = false,
  adminControls,
}: BookingWidgetProps) {
  const { user, userData } = useAuth();
  const { toast } = useToast();
  const isMobile = useIsMobile();

  const [isOpen, setIsOpen] = useState(false);
  const [customRequestOpen, setCustomRequestOpen] = useState(false);
  const [showStep2, setShowStep2] = useState(false);
  const [completedStep1, setCompletedStep1] = useState<{
    requestId: string;
    phone: string;
    slotLabel: string;
  } | null>(null);
  const [isSavingStep2, setIsSavingStep2] = useState(false);
  const defaultOneTap = getDefaultOneTapSelection();
  const [oneTapDay, setOneTapDay] = useState<OneTapDayPreset>(defaultOneTap.day);
  const [oneTapPeriod, setOneTapPeriod] = useState<OneTapPeriodPreset>(
    defaultOneTap.period,
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);
  const requestIdRef = useRef<string | null>(null);
  const attributionRef = useRef<AttributionPayload | null>(null);
  const hasEditedContactRef = useRef(false);

  const [ctvList, setCtvList] = useState<CtvOption[]>([]);
  const [ctvSearchTerm, setCtvSearchTerm] = useState("");
  const [isCtvDropdownOpen, setIsCtvDropdownOpen] = useState(false);

  const [formData, setFormData] = useState({
    name: userData?.displayName || "",
    phone: userData?.phoneNumber || "",
    clientName: "",
    clientPhone: "",
    bookingDate: "",
    bookingTime: "",
    budget: "",
    notes: "",
    consultationPrice: "",
    adminBookingType: "external",
    ctvId: "",
    ctvName: "",
    ctvPhone: "",
    viewingMode: "in_person" as "in_person" | "video",
    contactChannel: "zalo" as "zalo" | "phone" | "whatsapp" | "email",
    contactEmail: "",
    moveInDate: "",
    extraSlots: [] as ViewingSlot[],
    clientConsent: false,
  });

  const role = userData?.role;
  const isCtvRole = role === "collaborator" || role === "agent";
  const isCollaborator = isCtvRole || role === "admin" || role === "director";

  const isCtvSelectedFromList = !!(
    formData.ctvId && formData.ctvId !== "manual_entry"
  );

  useEffect(() => {
    if (hasEditedContactRef.current || !userData) return;
    setFormData((prev) => ({
      ...prev,
      name: prev.name || userData.displayName || "",
      phone: prev.phone || userData.phoneNumber || "",
    }));
  }, [userData]);

  useEffect(() => {
    let cancelled = false;
    setCtvList([]);
    if (role === "admin" || role === "director") {
      const fetchCTVs = async () => {
        try {
          const q = query(
            collection(db, "users"),
            where("role", "in", ["collaborator", "agent"]),
          );
          const snap = await getDocs(q);
          const ctvs: CtvOption[] = snap.docs.map((docSnap) => {
            const data = docSnap.data();
            return {
              uid: docSnap.id,
              displayName:
                typeof data.displayName === "string" ? data.displayName : "",
              phoneNumber:
                typeof data.phoneNumber === "string" ? data.phoneNumber : "",
            };
          });
          if (!cancelled) setCtvList(ctvs);
        } catch {
          if (!cancelled) {
            setCtvList([]);
            toast({
              variant: "destructive",
              title: "Không thể tải danh sách CTV trong phạm vi của bạn",
            });
          }
        }
      };
      fetchCTVs();
    }
    return () => {
      cancelled = true;
    };
  }, [role, user?.uid, toast]);

  const normalizedCtvSearchTerm = removeVietnameseTones(ctvSearchTerm);
  const filteredCtvs = ctvList.filter(
    (c) =>
      removeVietnameseTones(c.displayName || "").includes(
        normalizedCtvSearchTerm,
      ) || (c.phoneNumber || "").includes(ctvSearchTerm),
  );

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >,
  ) => {
    const { name, value } = e.target;
    if (name === "name" || name === "phone") {
      hasEditedContactRef.current = true;
    }
    setFormData((prev) => {
      let newCtvId = prev.ctvId;
      if (
        (name === "ctvName" || name === "ctvPhone") &&
        prev.ctvId &&
        prev.ctvId !== "manual_entry"
      ) {
        newCtvId = "manual_entry";
      }
      return { ...prev, [name]: value, ctvId: newCtvId };
    });
  };

  const handleSelectCtv = (ctv: CtvOption) => {
    setFormData((prev) => ({
      ...prev,
      ctvId: ctv.uid,
      ctvName: ctv.displayName || "",
      ctvPhone: ctv.phoneNumber || "",
    }));
    setCtvSearchTerm(`${ctv.displayName} - ${ctv.phoneNumber}`);
    setIsCtvDropdownOpen(false);
  };

  const handleClearSelectedCtv = () => {
    setFormData((prev) => ({ ...prev, ctvId: "", ctvName: "", ctvPhone: "" }));
    setCtvSearchTerm("");
  };

  const selectedOneTapSlot = resolveOneTapViewingSlot(oneTapDay, oneTapPeriod);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const nonEmptyExtraSlots = useCtvFields
      ? formData.extraSlots.filter(
          (s) => s.date.trim() !== "" || s.time.trim() !== "",
        )
      : [];
    const primarySlot = useCtvFields
      ? { date: formData.bookingDate, time: formData.bookingTime }
      : { date: selectedOneTapSlot.date, time: selectedOneTapSlot.time };
    const slots = [primarySlot, ...nonEmptyExtraSlots];
    const slotError = validateViewingSlots(slots);
    const phone = useCtvFields ? formData.clientPhone : formData.phone;
    const name = useCtvFields ? formData.clientName : formData.name;
    if (!useCtvFields && name.trim().length < 2) {
      toast({
        variant: "destructive",
        title: "Vui lòng nhập họ và tên (ít nhất 2 ký tự).",
      });
      return;
    }
    if (
      slotError ||
      !validViewingPhone(phone) ||
      (useCtvFields && formData.contactChannel === "email" && !formData.contactEmail) ||
      (isCtvRole && !formData.clientConsent)
    ) {
      toast({
        variant: "destructive",
        title:
          slotError || "Kiểm tra lại thông tin liên hệ và xác nhận của khách.",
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
      const response = await fetch("/api/viewing-bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(user
            ? { Authorization: `Bearer ${await user.getIdToken()}` }
            : {}),
        },
        body: JSON.stringify({
          requestId,
          apartmentId: apartment.id,
          name: name.trim(),
          phone: phone.trim(),
          budget: useCtvFields ? formData.budget : "",
          notes: useCtvFields ? formData.notes : "",
          quotedPrice: formData.consultationPrice,
          viewingMode: useCtvFields ? formData.viewingMode : "in_person",
          contactChannel: useCtvFields ? formData.contactChannel : "zalo",
          contactEmail: useCtvFields ? formData.contactEmail : "",
          moveInDate: useCtvFields ? formData.moveInDate : "",
          slots,
          adminBookingType: formData.adminBookingType,
          ctvId: formData.ctvId,
          ctvName: formData.ctvName,
          ctvPhone: formData.ctvPhone,
          clientConsent: formData.clientConsent,
          ...(attributionRef.current ? { attribution: attributionRef.current } : {}),
          ...(!isCollaborator && turnstileToken ? { turnstileToken } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Không thể gửi yêu cầu.");

      if (result?.created !== false) {
        trackEvent("generate_lead", {
          lead_type: "viewing",
          apartment_id: apartment.id,
          public_number: apartment.publicNumber,
          district: apartment.district,
          price: apartment.price,
        });
      }

      requestIdRef.current = null;
      attributionRef.current = null;

      if (!useCtvFields) {
        setCompletedStep1({
          requestId: result?.id || requestId,
          phone: phone.trim(),
          slotLabel: selectedOneTapSlot.label,
        });
        setShowStep2(true);
        toast({
          title: "Đã nhận lịch xem nhà!",
          description:
            "Bạn có thể bổ sung thông tin tùy chọn bên dưới hoặc bấm Xong.",
          className: "bg-green-50 text-green-900 border-green-200",
        });
      } else {
        toast({
          title: isAdminRole
            ? "Đã tạo lịch trong hệ thống"
            : "Đã nhận yêu cầu xem nhà",
          description: isAdminRole
            ? "Yêu cầu đã được lưu. Bạn có thể xem và chốt lịch trong mục Lịch hẹn."
            : "Yêu cầu đã được ghi nhận. Nhân viên sẽ liên hệ xác nhận ngày giờ.",
          className: "bg-green-50 text-green-900 border-green-200",
        });
        setIsOpen(false);
        setShowStep2(false);
        setCtvSearchTerm("");
        setFormData({
          ...formData,
          clientName: "",
          clientPhone: "",
          bookingDate: "",
          bookingTime: "",
          notes: "",
          budget: "",
          consultationPrice: "",
          ctvId: "",
          ctvName: "",
          ctvPhone: "",
          contactEmail: "",
          moveInDate: "",
          extraSlots: [],
          clientConsent: false,
        });
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Chưa xác nhận được yêu cầu",
        description:
          error instanceof Error
            ? error.message
            : "Vui lòng thử lại. Hệ thống sẽ tránh tạo yêu cầu trùng.",
      });
    } finally {
      setIsSubmitting(false);
      setTurnstileToken("");
      setTurnstileResetSignal((prev) => prev + 1);
    }
  };

  const handleSaveStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completedStep1 || isSavingStep2) return;
    setIsSavingStep2(true);
    try {
      const response = await fetch("/api/viewing-bookings", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(user
            ? { Authorization: `Bearer ${await user.getIdToken()}` }
            : {}),
        },
        body: JSON.stringify({
          type: "viewing",
          requestId: completedStep1.requestId,
          phone: completedStep1.phone,
          viewingMode: formData.viewingMode,
          budget: formData.budget,
          moveInDate: formData.moveInDate,
          notes: formData.notes,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result?.error || "Không thể lưu thông tin bổ sung.");
      }
      toast({
        title: "Đã lưu thông tin bổ sung!",
        description: "Chuyên viên sẽ liên hệ xác nhận lịch xem nhà qua Zalo.",
        className: "bg-green-50 text-green-900 border-green-200",
      });
      setCompletedStep1(null);
      setShowStep2(false);
      setIsOpen(false);
      setFormData((prev) => ({
        ...prev,
        budget: "",
        moveInDate: "",
        notes: "",
      }));
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Chưa lưu được thông tin bổ sung",
        description:
          error instanceof Error
            ? error.message
            : "Lịch xem nhà của bạn vẫn đã được ghi nhận ở Bước 1.",
      });
    } finally {
      setIsSavingStep2(false);
    }
  };

  const getButtonText = () => {
    if (role === "admin" || role === "director") return "Thêm lịch cho căn này";
    if (isCollaborator) return "Gửi yêu cầu dẫn khách";
    return "Đặt lịch xem nhà";
  };

  const getMobileButtonText = () => {
    if (role === "admin" || role === "director") return "Thêm lịch";
    if (isCollaborator) return "Dẫn khách";
    return "Đặt lịch xem";
  };

  const formattedPrice =
    typeof apartment.price === "number"
      ? `₫${(apartment.price * 1000000).toLocaleString("vi-VN")}`
      : formatPrice(apartment.price);

  const isAdminRole = role === "admin" || role === "director";
  const useCtvFields = isCtvRole || isAdminRole;
  const showCommission =
    isCtvRole || (isAdminRole && formData.adminBookingType === "ctv");
  const isRented =
    apartment.status === "rented" || availability?.state === "rented";
  const showRentedAlternative = isRented && !isCollaborator && !isAdminRole;
  const similarSearchHref = buildSearchHref({
    districts: apartment.district ? [apartment.district] : [],
    available: true,
  });

  const listingCodeLabel =
    Number.isSafeInteger(apartment.publicNumber) &&
    (apartment.publicNumber as number) > 0
      ? String(apartment.publicNumber)
      : getDownloadListingCode(apartment.id, apartment.publicNumber).replace(
          /^#/,
          "",
        );

  const buildChatContextMessage = () =>
    buildApartmentZaloMessage(apartment, getPageShareUrl());

  const zaloDeepLink = buildApartmentZaloUrl(apartment, getPageShareUrl());

  const handleZaloTap = (placement = "booking_widget") => {
    trackEvent("click_zalo", {
      apartment_id: apartment.id,
      public_number: apartment.publicNumber,
      district: apartment.district,
      price: apartment.price,
      placement,
    });
    const copied = copyTextNow(buildChatContextMessage());
    openExternalUrl(zaloDeepLink);
    toast({
      title: copied
        ? "Đã sao chép mã căn — sẵn sàng gửi qua Zalo"
        : "Đang mở Zalo tư vấn",
      description: `Mã căn #${listingCodeLabel} · ${formattedPrice}/tháng`,
      className: "bg-blue-50 text-blue-900 border-blue-200",
    });
  };

  const handleZaloDockTap = () => {
    trackEvent("click_zalo", {
      apartment_id: apartment.id,
      public_number: apartment.publicNumber,
      district: apartment.district,
      price: apartment.price,
      placement: "pdp_mobile_dock",
    });
    copyTextNow(buildChatContextMessage());
  };

  const handleMessengerTap = () => {
    trackEvent("click_messenger", {
      apartment_id: apartment.id,
      public_number: apartment.publicNumber,
      district: apartment.district,
      price: apartment.price,
      placement: "booking_widget",
    });
    const copied = copyTextNow(buildChatContextMessage());
    openExternalUrl("https://m.me/hanoiiresidence");
    toast({
      title: copied
        ? "Đã sao chép mã căn — chỉ cần dán vào khung chat Messenger"
        : "Đang mở Messenger tư vấn",
      description: `Mã căn #${listingCodeLabel} · Dán trực tiếp vào khung chat Messenger`,
      className: "bg-blue-50 text-blue-900 border-blue-200",
    });
  };

  const nowBangkok = localViewingNow();
  const todayIso = nowBangkok.slice(0, 10);
  const nowHm = nowBangkok.slice(11, 16);
  const isTodayDisabled = nowHm >= "19:45";
  const tomorrowIso = localViewingNow(new Date(Date.now() + 86_400_000)).slice(
    0,
    10,
  );

  const handleTodayPreset = () => {
    if (isTodayDisabled) return;
    const targetStr = localViewingNow(new Date(Date.now() + 130 * 60_000));
    const [hh, mm] = targetStr.slice(11, 16).split(":").map(Number);
    const totalMins = Math.min(
      22 * 60,
      Math.max(8 * 60, Math.ceil((hh * 60 + mm) / 15) * 15),
    );
    const timeStr = `${String(Math.floor(totalMins / 60)).padStart(2, "0")}:${String(totalMins % 60).padStart(2, "0")}`;
    setFormData((prev) => ({
      ...prev,
      bookingDate: todayIso,
      bookingTime: timeStr,
    }));
  };

  const handleTomorrowPreset = () => {
    setFormData((prev) => ({
      ...prev,
      bookingDate: tomorrowIso,
      bookingTime: prev.bookingTime || "10:00",
    }));
  };

  const statusPillClass =
    availability?.state === "rented"
      ? "border-stone-200 bg-stone-100 text-stone-600"
      : availability?.state === "available"
        ? "border-emerald-200/80 bg-emerald-50 text-emerald-700"
        : "border-amber-200/80 bg-amber-50 text-amber-800";

  const inputClass =
    "w-full min-w-0 max-w-full h-11 rounded-xl border border-stone-200/90 bg-stone-50/60 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 outline-none transition-all focus:border-[#b8922a] focus:bg-white focus:ring-2 focus:ring-[#cda533]/20";
  const dateTimeInputClass =
    "w-full min-w-0 max-w-full h-11 rounded-xl border border-stone-200/90 bg-white px-2.5 py-2 text-xs sm:text-[13px] text-stone-900 outline-none transition-all appearance-none focus:border-[#b8922a] focus:ring-2 focus:ring-[#cda533]/20";
  const labelClass = "text-xs font-semibold text-stone-700";

  const renderSlotInputs = (
    slotsToRender: ViewingSlot[],
    showPresets: boolean,
  ) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className={labelClass}>
          Thời gian đề xuất <span className="text-rose-500">*</span>
        </p>
        <span className="text-[11px] text-stone-400">08:00 – 22:00</span>
      </div>
      <p className="text-[11px] leading-4 text-stone-500">
        {showPresets
          ? "Chọn nhanh Hôm nay / Ngày mai hoặc tự chọn ngày giờ (hẹn trước ≥ 2 giờ)."
          : "Tối đa 3 phương án. Có thể để trống giờ nếu linh hoạt (trừ hôm nay), hẹn trước ít nhất 2 giờ."}
      </p>

      {showPresets && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isTodayDisabled}
            onClick={handleTodayPreset}
            className={cn(
              "rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
              formData.bookingDate === todayIso && !isTodayDisabled
                ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                : "border-stone-200 bg-white text-stone-700 hover:border-stone-300 disabled:opacity-40 disabled:cursor-not-allowed",
            )}
          >
            Hôm nay
          </button>
          <button
            type="button"
            onClick={handleTomorrowPreset}
            className={cn(
              "rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
              formData.bookingDate === tomorrowIso
                ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                : "border-stone-200 bg-white text-stone-700 hover:border-stone-300",
            )}
          >
            Ngày mai
          </button>
        </div>
      )}

      <div className="space-y-2">
        {slotsToRender.map((slot, index) => (
          <div
            key={index}
            className="rounded-xl border border-stone-200/80 bg-stone-50/50 p-2 space-y-1.5"
          >
            {index > 0 && (
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold text-stone-500">
                  Phương án {index + 1}
                </span>
                <button
                  type="button"
                  aria-label={`Xóa phương án ${index + 1}`}
                  onClick={() =>
                    setFormData((prev) => ({
                      ...prev,
                      extraSlots: prev.extraSlots.filter(
                        (_, i) => i !== index - 1,
                      ),
                    }))
                  }
                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-rose-600 hover:text-rose-700"
                >
                  <X className="h-3 w-3" /> Xóa
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 items-end gap-2">
              <label className="flex min-w-0 flex-col gap-1">
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-stone-600">
                  <CalendarDays className="h-3.5 w-3.5 text-[#9b8052] shrink-0" />
                  Ngày xem <span className="text-rose-500">*</span>
                </span>
                <input
                  aria-label={`Ngày xem phương án ${index + 1}`}
                  required={index === 0 || Boolean(slot.time)}
                  type="date"
                  min={todayIso}
                  value={slot.date}
                  onChange={(e) =>
                    index === 0
                      ? setFormData((prev) => ({
                          ...prev,
                          bookingDate: e.target.value,
                        }))
                      : setFormData((prev) => ({
                          ...prev,
                          extraSlots: prev.extraSlots.map((s, i) =>
                            i === index - 1
                              ? { ...s, date: e.target.value }
                              : s,
                          ),
                        }))
                  }
                  className={dateTimeInputClass}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-semibold text-stone-600">
                  <Clock className="h-3.5 w-3.5 text-[#9b8052] shrink-0" />
                  Giờ xem
                </span>
                <input
                  aria-label={`Giờ xem phương án ${index + 1}`}
                  type="time"
                  min="08:00"
                  max="22:00"
                  value={slot.time}
                  onChange={(e) =>
                    index === 0
                      ? setFormData((prev) => ({
                          ...prev,
                          bookingTime: e.target.value,
                        }))
                      : setFormData((prev) => ({
                          ...prev,
                          extraSlots: prev.extraSlots.map((s, i) =>
                            i === index - 1
                              ? { ...s, time: e.target.value }
                              : s,
                          ),
                        }))
                  }
                  className={dateTimeInputClass}
                />
              </label>
            </div>
          </div>
        ))}
      </div>

      {useCtvFields && formData.extraSlots.length < 2 && (
        <button
          type="button"
          onClick={() =>
            setFormData((prev) => ({
              ...prev,
              extraSlots: [...prev.extraSlots, { date: "", time: "" }],
            }))
          }
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-stone-300 bg-white px-3 py-1 text-xs font-semibold text-stone-700 transition-colors hover:border-[#cda533] hover:text-[#9b8052]"
        >
          <Plus className="h-3.5 w-3.5" /> Thêm khung giờ dự phòng
        </button>
      )}
    </div>
  );

  const renderLeadFields = () => {
    if (!useCtvFields) {
      return (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
            <div className="flex flex-col gap-1.5">
              <label className={labelClass}>
                Họ và tên <span className="text-rose-500">*</span>
              </label>
              <input
                required
                type="text"
                maxLength={80}
                name="name"
                autoComplete="name"
                placeholder="Nhập họ và tên của bạn"
                value={formData.name}
                onChange={handleChange}
                className={inputClass}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className={labelClass}>
                Số điện thoại / Zalo <span className="text-rose-500">*</span>
              </label>
              <input
                required
                type="tel"
                inputMode="tel"
                maxLength={24}
                name="phone"
                autoComplete="tel"
                placeholder="09xx xxx xxx"
                value={formData.phone}
                onChange={handleChange}
                className={inputClass}
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className={labelClass}>
              Khung giờ xem 1 chạm <span className="text-rose-500">*</span>
            </p>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Chọn ngày xem">
              {ONE_TAP_DAY_OPTIONS.map((opt) => {
                const active = oneTapDay === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setOneTapDay(opt.id);
                      const nextSlot = resolveOneTapViewingSlot(opt.id, oneTapPeriod);
                      if (nextSlot.disabled) {
                        const fallback = ONE_TAP_PERIOD_OPTIONS.find(
                          (p) => !resolveOneTapViewingSlot(opt.id, p.id).disabled,
                        );
                        if (fallback) setOneTapPeriod(fallback.id);
                      }
                    }}
                    className={cn(
                      "min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer",
                      active
                        ? "border-stone-900 bg-stone-900 text-white shadow-xs"
                        : "border-stone-200 bg-white text-stone-700 hover:border-stone-300",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Chọn buổi xem">
              {ONE_TAP_PERIOD_OPTIONS.map((opt) => {
                const slotInfo = resolveOneTapViewingSlot(oneTapDay, opt.id);
                const active = oneTapPeriod === opt.id && !slotInfo.disabled;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={slotInfo.disabled}
                    aria-pressed={active}
                    onClick={() => setOneTapPeriod(opt.id)}
                    className={cn(
                      "min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                      active
                        ? "border-[#9b8052] bg-[#9b8052] text-white shadow-xs"
                        : "border-stone-200 bg-white text-stone-700 hover:border-stone-300",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-stone-500">
              Đã chọn: <strong className="text-stone-800">{selectedOneTapSlot.label}</strong>
            </p>
          </div>
        </>
      );
    }

    return (
      <>
        {/* Hình thức xem nhà dạng segmented pill hiện đại */}
        <div className="space-y-1.5">
          <p className={labelClass}>Hình thức xem nhà</p>
          <div
            role="radiogroup"
            aria-label="Hình thức xem nhà"
            className="grid grid-cols-2 gap-1.5 rounded-xl border border-stone-200/80 bg-stone-100/80 p-1"
          >
            <button
              type="button"
              role="radio"
              aria-checked={formData.viewingMode === "in_person"}
              onClick={() =>
                setFormData((prev) => ({ ...prev, viewingMode: "in_person" }))
              }
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all",
                formData.viewingMode === "in_person"
                  ? "bg-white text-stone-900 shadow-xs"
                  : "text-stone-500 hover:text-stone-800",
              )}
            >
              <Home className="h-3.5 w-3.5 shrink-0" />
              Xem trực tiếp
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={formData.viewingMode === "video"}
              onClick={() =>
                setFormData((prev) => ({ ...prev, viewingMode: "video" }))
              }
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all",
                formData.viewingMode === "video"
                  ? "bg-white text-stone-900 shadow-xs"
                  : "text-stone-500 hover:text-stone-800",
              )}
            >
              <Video className="h-3.5 w-3.5 shrink-0" />
              Xem qua video
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className={labelClass}>
              Tên khách <span className="text-rose-500">*</span>
            </label>
            <input
              required
              type="text"
              maxLength={80}
              name="clientName"
              placeholder="Nguyễn Văn A"
              value={formData.clientName}
              onChange={handleChange}
              className={inputClass}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className={labelClass}>
              SĐT khách <span className="text-rose-500">*</span>
            </label>
            <input
              required
              type="tel"
              maxLength={24}
              name="clientPhone"
              placeholder="09xx xxx xxx"
              value={formData.clientPhone}
              onChange={handleChange}
              className={inputClass}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className={labelClass}>Mã nguồn</label>
            <input
              type="text"
              value={
                canViewInternalSourceCode(role)
                  ? getDisplaySourceCode(
                      apartment.sourceCode,
                      role,
                      apartment.id,
                      apartment.publicNumber,
                    )
                  : getReadableListingCode(
                      getDisplaySourceCode(
                        apartment.sourceCode,
                        role,
                        apartment.id,
                        apartment.publicNumber,
                      ),
                    )
              }
              readOnly
              className={`${inputClass} bg-stone-100/80 text-stone-500`}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <label className={labelClass}>Ngân sách</label>
            <input
              type="text"
              name="budget"
              maxLength={200}
              value={formData.budget}
              onChange={handleChange}
              placeholder="VD: 7-9tr"
              className={inputClass}
            />
          </div>
        </div>

        {showCommission && (
          <div className="rounded-xl border border-amber-200/80 bg-[#faf7f0] p-3 text-xs space-y-1 text-stone-700">
            <div className="flex items-center justify-between gap-2">
              <span className="text-stone-500">Giá thuê đăng</span>
              <strong className="text-stone-900">{formattedPrice}/tháng</strong>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-stone-500">Hoa hồng CTV dự kiến</span>
              <strong className="text-[#9b8052]">
                {apartment.commission
                  ? String(apartment.commission)
                  : "Liên hệ Admin"}
              </strong>
            </div>
            <p className="pt-0.5 text-[11px] text-stone-500">
              Hoa hồng chỉ được chốt khi hoàn tất giao dịch và đối soát.
            </p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label className={labelClass}>Giá báo khách (nếu khác giá đăng)</label>
          <input
            type="text"
            name="consultationPrice"
            maxLength={100}
            value={formData.consultationPrice}
            onChange={handleChange}
            placeholder="VD: 8.5 triệu/tháng"
            className={inputClass}
          />
        </div>

        {isCtvRole && (
          <label className="flex items-start gap-2.5 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3 text-xs leading-5 text-stone-700 cursor-pointer">
            <input
              type="checkbox"
              checked={formData.clientConsent}
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  clientConsent: e.target.checked,
                }))
              }
              required
              className="mt-0.5 h-4 w-4 rounded border-stone-300 accent-stone-900"
            />
            <span>
              Khách đã đồng ý để tôi gửi thông tin liên hệ cho Hanoi Residences.
            </span>
          </label>
        )}

        {renderSlotInputs(
          [
            { date: formData.bookingDate, time: formData.bookingTime },
            ...formData.extraSlots,
          ],
          false,
        )}

        {/* Kênh liên hệ & ngày dự kiến chuyển vào */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="flex min-w-0 flex-col gap-1.5">
            <span className={labelClass}>Liên hệ khách qua</span>
            <div className="relative min-w-0">
              <select
                name="contactChannel"
                value={formData.contactChannel}
                onChange={handleChange}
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
            <span className={labelClass}>Dự kiến chuyển vào</span>
            <input
              type="date"
              name="moveInDate"
              min={formData.bookingDate || todayIso}
              value={formData.moveInDate}
              onChange={handleChange}
              className={dateTimeInputClass}
            />
          </label>
        </div>

        {formData.contactChannel === "email" && (
          <label className="flex flex-col gap-1.5">
            <span className={labelClass}>
              Email liên hệ <span className="text-rose-500">*</span>
            </span>
            <input
              type="email"
              required
              maxLength={120}
              name="contactEmail"
              placeholder="name@example.com"
              value={formData.contactEmail}
              onChange={handleChange}
              className={inputClass}
            />
          </label>
        )}

        <div className="flex flex-col gap-1.5">
          <label className={labelClass}>Lưu ý thêm</label>
          <textarea
            name="notes"
            maxLength={2000}
            value={formData.notes}
            onChange={handleChange}
            placeholder="Nhu cầu thêm: nuôi thú cưng, gửi xe điện, thời hạn thuê..."
            className="w-full min-w-0 max-w-full rounded-xl border border-stone-200/90 bg-stone-50/60 px-3 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 outline-none transition-all focus:border-[#b8922a] focus:bg-white focus:ring-2 focus:ring-[#cda533]/20 resize-none h-20"
          />
        </div>
      </>
    );
  };

  return (
    <>
      <div className="mt-6 lg:mt-0 block lg:sticky lg:top-[calc(var(--site-header-height)+0.75rem)]">
        {isAdminRole ? (
          <div className="overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-[0_12px_36px_rgba(28,25,23,0.08)]">
            <div className="border-b border-stone-200/80 bg-[#faf8f4] px-5 py-4 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-1">
                  <span className="text-[22px] font-bold tracking-tight text-stone-900">
                    {formattedPrice}
                  </span>
                  <span className="text-xs font-medium text-stone-500">
                    /tháng
                  </span>
                </div>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold",
                    statusPillClass,
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn("h-1.5 w-1.5 rounded-full", statusDotColor)}
                  />
                  {statusLabel}
                </span>
              </div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9b8052]">
                {role === "director"
                  ? "Điều hành · Giám đốc"
                  : "Điều hành · Quản trị viên"}
              </p>
            </div>

            <div className="space-y-4 p-5">
              {adminControls}

              <div className={adminControls ? "border-t border-stone-100 pt-3.5" : ""}>
                <button
                  type="button"
                  onClick={() => setIsOpen(true)}
                  className="flex items-center justify-center gap-2 w-full h-11 rounded-xl bg-stone-900 text-white text-sm font-semibold shadow-sm hover:bg-stone-800 active:scale-[0.99] transition-all"
                >
                  <CalendarCheck className="h-4 w-4" />
                  {getButtonText()}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-[0_12px_36px_rgba(28,25,23,0.08)]">
            {/* Header báo giá & trạng thái kiểu Nestliving */}
            <div className="shrink-0 border-b border-stone-200/80 bg-[#faf8f4] px-5 py-4 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-1">
                  <span className="text-[22px] font-bold tracking-tight text-stone-900">
                    {formattedPrice}
                  </span>
                  <span className="text-xs font-medium text-stone-500">
                    /tháng
                  </span>
                </div>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold",
                    statusPillClass,
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn("h-1.5 w-1.5 rounded-full", statusDotColor)}
                  />
                  {statusLabel}
                </span>
              </div>
              <p className="text-xs text-stone-600">
                {isCollaborator
                  ? "Gửi yêu cầu dẫn khách · Xác nhận lịch nhanh"
                  : "Đặt lịch xem nhà trực tiếp hoặc online · Phản hồi trong ngày"}
              </p>
            </div>

            <div className="px-5 py-4">
              {showRentedAlternative ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-amber-200/90 bg-amber-50/80 p-3.5 text-xs text-stone-700 space-y-1">
                    <p className="font-bold text-stone-900">
                      Căn hộ này vừa được cho thuê
                    </p>
                    <p className="leading-5 text-stone-600">
                      {availability?.expectedAvailableShort
                        ? `Dự kiến trống từ ${availability.expectedAvailableShort}. Bạn có thể xem các căn hộ tương tự hoặc nhắn Zalo để được gợi ý căn trống ngay.`
                        : "Vui lòng chọn căn hộ tương tự cùng khu vực hoặc nhắn Zalo để nhận danh sách căn trống mới nhất."}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCustomRequestOpen(true)}
                    className="flex items-center justify-center gap-2 w-full min-h-[44px] px-3 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold shadow-sm transition-colors motion-reduce:transition-none cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Nhận 5 căn tương tự qua Zalo
                  </button>

                  {hasSimilarApartments ? (
                    <a
                      href="#similar-apartments"
                      className="flex items-center justify-center gap-2 w-full min-h-[44px] rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-900 text-sm font-semibold transition-colors motion-reduce:transition-none"
                    >
                      Xem căn đang trống bên dưới
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </a>
                  ) : (
                    <Link
                      href={similarSearchHref}
                      className="flex items-center justify-center gap-2 w-full min-h-[44px] rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-stone-900 text-sm font-semibold transition-colors motion-reduce:transition-none"
                    >
                      Xem căn hộ tương tự
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleZaloTap("booking_widget_rented")}
                      className="flex items-center justify-center min-h-[44px] rounded-xl border border-[#0068FF]/30 bg-[#0068FF]/5 text-[#0068FF] font-semibold text-xs sm:text-sm hover:bg-[#0068FF]/10 transition-colors motion-reduce:transition-none gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Nhắn Zalo
                    </button>
                    <button
                      type="button"
                      onClick={handleMessengerTap}
                      className="flex items-center justify-center min-h-[44px] rounded-xl border border-indigo-200 bg-indigo-50/70 text-indigo-700 font-semibold text-xs sm:text-sm hover:bg-indigo-100/70 transition-colors motion-reduce:transition-none gap-1.5 cursor-pointer"
                    >
                      <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Messenger
                    </button>
                  </div>

                  <a
                    href="tel:0812442111"
                    onClick={() =>
                      trackEvent("click_call", {
                        apartment_id: apartment.id,
                        public_number: apartment.publicNumber,
                        district: apartment.district,
                        price: apartment.price,
                        placement: "booking_widget_rented",
                      })
                    }
                    className="flex items-center justify-center w-full min-h-[44px] rounded-xl border border-stone-200 bg-white text-stone-800 font-semibold text-sm hover:border-stone-300 hover:bg-stone-50 transition-colors motion-reduce:transition-none gap-2"
                  >
                    <Phone className="h-4 w-4 text-[#9b8052]" aria-hidden="true" />
                    Gọi 081.2442.111
                  </a>
                </div>
              ) : completedStep1 && !useCtvFields ? (
                <form onSubmit={handleSaveStep2} className="space-y-3.5">
                  <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-3 text-emerald-950">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                    <div className="space-y-0.5 text-xs">
                      <p className="font-bold">
                        Đã đặt lịch xem — {completedStep1.slotLabel}
                      </p>
                      <p className="text-emerald-900/80">
                        Chuyên viên sẽ liên hệ Zalo <strong>{completedStep1.phone}</strong>. Bước 2 (tùy chọn): bổ sung nhu cầu bên dưới.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className={labelClass}>Hình thức xem nhà</p>
                    <div
                      role="radiogroup"
                      aria-label="Hình thức xem nhà"
                      className="grid grid-cols-2 gap-1.5 rounded-xl border border-stone-200/80 bg-stone-100/80 p-1"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={formData.viewingMode === "in_person"}
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            viewingMode: "in_person",
                          }))
                        }
                        className={cn(
                          "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all",
                          formData.viewingMode === "in_person"
                            ? "bg-white text-stone-900 shadow-xs"
                            : "text-stone-500 hover:text-stone-800",
                        )}
                      >
                        <Home className="h-3.5 w-3.5 shrink-0" />
                        Xem trực tiếp
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={formData.viewingMode === "video"}
                        onClick={() =>
                          setFormData((prev) => ({ ...prev, viewingMode: "video" }))
                        }
                        className={cn(
                          "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all",
                          formData.viewingMode === "video"
                            ? "bg-white text-stone-900 shadow-xs"
                            : "text-stone-500 hover:text-stone-800",
                        )}
                      >
                        <Video className="h-3.5 w-3.5 shrink-0" />
                        Xem qua video
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className={labelClass}>Ngân sách dự kiến (tùy chọn)</label>
                    <input
                      type="text"
                      name="budget"
                      maxLength={200}
                      value={formData.budget}
                      onChange={handleChange}
                      placeholder="VD: 7 – 9 triệu/tháng"
                      className={inputClass}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className={labelClass}>Ngày dự kiến vào ở (tùy chọn)</label>
                    <input
                      type="date"
                      name="moveInDate"
                      min={todayIso}
                      value={formData.moveInDate}
                      onChange={handleChange}
                      className={inputClass}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className={labelClass}>Ghi chú thêm (tùy chọn)</label>
                    <textarea
                      name="notes"
                      rows={2}
                      maxLength={1000}
                      value={formData.notes}
                      onChange={handleChange}
                      placeholder="VD: cần ban công, chỗ để ô tô, nuôi thú cưng..."
                      className="w-full rounded-xl border border-stone-200/90 bg-stone-50/60 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 outline-none focus:border-[#b8922a] focus:bg-white focus:ring-2 focus:ring-[#cda533]/20"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setCompletedStep1(null);
                        setShowStep2(false);
                      }}
                      className="h-11 rounded-xl border-stone-300 text-stone-700"
                    >
                      Xong / Bỏ qua
                    </Button>
                    <Button
                      type="submit"
                      disabled={isSavingStep2}
                      className="h-11 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-semibold"
                    >
                      {isSavingStep2 ? (
                        <Loader2 className="animate-spin h-4 w-4" />
                      ) : (
                        "Lưu bổ sung"
                      )}
                    </Button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
                  {renderLeadFields()}

                  {!isCollaborator && !isOpen && (
                    <TurnstileWidget
                      onToken={setTurnstileToken}
                      onExpire={() => setTurnstileToken("")}
                      resetSignal={turnstileResetSignal}
                    />
                  )}

                  <div className="space-y-2 pt-1">
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="w-full h-11 rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-semibold shadow-sm transition-all gap-2"
                    >
                      {isSubmitting ? (
                        <Loader2 className="animate-spin h-4 w-4" />
                      ) : (
                        <>
                          <CalendarCheck className="h-4 w-4" />
                          {getButtonText()}
                        </>
                      )}
                    </Button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleZaloTap("booking_widget")}
                        className="flex items-center justify-center min-h-[44px] rounded-xl border border-[#0068FF]/30 bg-[#0068FF]/5 text-[#0068FF] font-semibold text-xs sm:text-sm hover:bg-[#0068FF]/10 transition-colors motion-reduce:transition-none gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Nhắn Zalo
                      </button>
                      <button
                        type="button"
                        onClick={handleMessengerTap}
                        className="flex items-center justify-center min-h-[44px] rounded-xl border border-indigo-200 bg-indigo-50/70 text-indigo-700 font-semibold text-xs sm:text-sm hover:bg-indigo-100/70 transition-colors motion-reduce:transition-none gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Messenger
                      </button>
                    </div>

                    <a
                      href={HOTLINE_TEL_HREF}
                      onClick={() =>
                        trackEvent("click_call", {
                          apartment_id: apartment.id,
                          public_number: apartment.publicNumber,
                          district: apartment.district,
                          price: apartment.price,
                          placement: "booking_widget",
                        })
                      }
                      className="flex items-center justify-center w-full min-h-[44px] rounded-xl border border-stone-200 bg-white text-stone-800 font-semibold text-sm hover:border-stone-300 hover:bg-stone-50 transition-colors motion-reduce:transition-none gap-2"
                    >
                      <Phone className="h-4 w-4 text-[#9b8052]" aria-hidden="true" />
                      Gọi 081.2442.111
                    </a>
                  </div>

                  {!isCollaborator && (
                    <div className="flex items-center justify-center gap-1.5 pt-1 text-[11px] font-medium text-stone-500">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      <span>0đ phí môi giới · Miễn phí dẫn xem căn hộ</span>
                    </div>
                  )}
                </form>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Sticky Bottom Dock 50/50 (Gọi Ngay | Chat Zalo) */}
      <div
        className={cn(
          "listing-sticky-cta md:hidden fixed left-0 right-0 bottom-[calc(4rem+var(--safe-bottom))] z-[60] bg-white/95 backdrop-blur-md border-t border-stone-200 px-3 py-2.5 shadow-[0_-6px_20px_rgba(0,0,0,0.06)]",
          (hideMobileBar || customRequestOpen) && "hidden",
        )}
      >
        <div className="mx-auto grid max-w-lg grid-cols-2 gap-2.5">
          <a
            href={HOTLINE_TEL_HREF}
            onClick={() =>
              trackEvent("click_call", {
                apartment_id: apartment.id,
                public_number: apartment.publicNumber,
                district: apartment.district,
                price: apartment.price,
                placement: "pdp_mobile_dock",
              })
            }
            aria-label="Gọi ngay tư vấn căn hộ"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-bold text-stone-900 hover:bg-stone-50 active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <Phone className="h-4 w-4 text-[#9b8052] shrink-0" aria-hidden="true" />
            Gọi Ngay
          </a>

          <a
            href={zaloDeepLink}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleZaloDockTap}
            aria-label="Chat Zalo tư vấn căn hộ"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0068FF] px-3 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#0057d6] active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <ZaloSvgIcon size={20} />
            Chat Zalo
          </a>
        </div>
      </div>

      {/* Modal đặt lịch cho Mobile & Admin/Director */}
      <Dialog
        open={isOpen}
        onOpenChange={(open) => {
          setIsOpen(open);
          setTurnstileToken("");
          if (!open) {
            setCtvSearchTerm("");
            setIsCtvDropdownOpen(false);
          }
        }}
      >
        <DialogContent className="dialog-sheet-mobile rounded-t-3xl sm:rounded-2xl sm:max-w-[460px] bg-white p-0 overflow-hidden max-h-[90dvh] flex flex-col gap-0 border border-stone-200">
          <DialogHeader className="border-b border-stone-200/80 bg-[#faf8f4] px-4 sm:px-6 pt-3 pb-3.5 sm:py-4 text-left shrink-0">
            <div
              aria-hidden="true"
              className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-stone-300/80 sm:hidden"
            />
            <DialogTitle className="text-lg font-bold text-stone-900 pr-7">
              {getButtonText()}
            </DialogTitle>
            <p className="text-xs text-stone-600 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-stone-900">
                {formattedPrice}/tháng
              </span>
              <span>·</span>
              <span className={cn("font-semibold", statusTextColor)}>
                {statusLabel}
              </span>
            </p>
          </DialogHeader>

          <form
            onSubmit={handleSubmit}
            className="flex min-w-0 max-w-full flex-col gap-3.5 px-4 sm:px-6 pt-4 pb-[max(1.5rem,calc(var(--safe-bottom)+1rem))] overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y"
          >
            {(role === "admin" || role === "director") && (
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-stone-200/80 bg-stone-100/80 p-1">
                <button
                  type="button"
                  onClick={() =>
                    setFormData({ ...formData, adminBookingType: "external" })
                  }
                  className={cn(
                    "py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all",
                    formData.adminBookingType === "external"
                      ? "bg-white text-stone-900 shadow-xs"
                      : "text-stone-500 hover:text-stone-800",
                  )}
                >
                  <UserPlus className="h-3.5 w-3.5" /> Khách cá nhân
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFormData({ ...formData, adminBookingType: "ctv" })
                  }
                  className={cn(
                    "py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all",
                    formData.adminBookingType === "ctv"
                      ? "bg-white text-stone-900 shadow-xs"
                      : "text-stone-500 hover:text-stone-800",
                  )}
                >
                  <Users className="h-3.5 w-3.5" /> Khách CTV
                </button>
              </div>
            )}

            {(role === "admin" || role === "director") &&
              formData.adminBookingType === "ctv" && (
                <div className="bg-stone-50 p-4 rounded-xl border border-stone-200/80 space-y-3 animate-in slide-in-from-top-2">
                  <div className="space-y-1.5 relative">
                    <label className="text-xs font-semibold text-stone-700">
                      Tìm &amp; chọn CTV trong hệ thống
                    </label>
                    <div className="relative">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
                      <input
                        type="text"
                        placeholder="Gõ tên hoặc SĐT để tìm..."
                        value={ctvSearchTerm}
                        onChange={(e) => {
                          setCtvSearchTerm(e.target.value);
                          setIsCtvDropdownOpen(true);
                        }}
                        onFocus={() => setIsCtvDropdownOpen(true)}
                        className="w-full pl-9 pr-3 py-2.5 border border-stone-200 rounded-xl text-sm outline-none bg-white focus:border-[#b8922a] focus:ring-2 focus:ring-[#cda533]/20 transition-all"
                      />

                      {isCtvDropdownOpen && (
                        <>
                          <div
                            className="fixed inset-0 z-40"
                            onClick={() => setIsCtvDropdownOpen(false)}
                          ></div>
                          <div className="absolute z-50 w-full mt-1.5 bg-white border border-stone-200 rounded-xl shadow-[0_10px_40px_rgba(0,0,0,0.08)] max-h-48 overflow-y-auto divide-y divide-stone-100">
                            {filteredCtvs.length > 0 ? (
                              filteredCtvs.map((c) => (
                                <div
                                  key={c.uid}
                                  onClick={() => handleSelectCtv(c)}
                                  className="px-4 py-2.5 hover:bg-stone-50 cursor-pointer flex flex-col transition-colors"
                                >
                                  <span className="font-semibold text-stone-900 text-sm">
                                    {c.displayName}
                                  </span>
                                  <span className="text-stone-500 text-xs">
                                    {c.phoneNumber}
                                  </span>
                                </div>
                              ))
                            ) : (
                              <div className="px-4 py-4 text-sm text-stone-400 text-center italic">
                                Không tìm thấy CTV nào.
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-stone-200/70 relative">
                    <div className="min-w-0 space-y-1">
                      <label className="text-xs font-semibold text-stone-600">
                        Tên CTV <span className="text-rose-500">*</span>
                      </label>
                      <input
                        required={formData.adminBookingType === "ctv"}
                        type="text"
                        name="ctvName"
                        value={formData.ctvName}
                        onChange={handleChange}
                        readOnly={isCtvSelectedFromList}
                        className={`w-full border rounded-lg px-2.5 py-2 text-sm outline-none ${isCtvSelectedFromList ? "bg-stone-100 text-stone-500 border-stone-200" : "bg-white border-stone-200 focus:border-[#b8922a]"}`}
                        placeholder="Tên CTV..."
                      />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <label className="text-xs font-semibold text-stone-600">
                        SĐT CTV
                      </label>
                      <input
                        type="text"
                        name="ctvPhone"
                        value={formData.ctvPhone}
                        onChange={handleChange}
                        readOnly={isCtvSelectedFromList}
                        className={`w-full border rounded-lg px-2.5 py-2 text-sm outline-none ${isCtvSelectedFromList ? "bg-stone-100 text-stone-500 border-stone-200" : "bg-white border-stone-200 focus:border-[#b8922a]"}`}
                        placeholder="SĐT CTV..."
                      />
                    </div>
                    {isCtvSelectedFromList && (
                      <div className="sm:col-span-2 text-right">
                        <button
                          type="button"
                          onClick={handleClearSelectedCtv}
                          className="text-xs font-semibold text-rose-600 hover:text-rose-700 underline"
                        >
                          Huỷ chọn CTV này (Nhập tay)
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

            {renderLeadFields()}

            {!isCollaborator && isOpen && (
              <TurnstileWidget
                onToken={setTurnstileToken}
                onExpire={() => setTurnstileToken("")}
                resetSignal={turnstileResetSignal}
              />
            )}

            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-stone-900 hover:bg-stone-800 text-white font-semibold h-11 mt-1 rounded-xl transition-colors gap-2"
            >
              {isSubmitting ? (
                <Loader2 className="animate-spin h-4 w-4" />
              ) : (
                <>
                  <CalendarCheck className="h-4 w-4" />
                  {isAdminRole
                    ? "Tạo yêu cầu trong hệ thống"
                    : "Gửi yêu cầu xem nhà"}
                </>
              )}
            </Button>

            {!isCollaborator && (
              <p className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-stone-500">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>0đ phí môi giới · Miễn phí dẫn xem căn hộ</span>
              </p>
            )}
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={customRequestOpen} onOpenChange={setCustomRequestOpen}>
        <DialogContent className="sm:max-w-[500px] max-h-[90dvh] overflow-y-auto rounded-2xl p-5 sm:p-6">
          <DialogHeader className="text-left pb-1">
            <DialogTitle className="font-headline text-lg sm:text-xl font-bold text-stone-900">
              Nhận 5 căn tương tự đang trống qua Zalo
            </DialogTitle>
            <p className="text-xs sm:text-sm text-stone-600">
              Căn #{listingCodeLabel} vừa có khách thuê. Chọn nhanh nhu cầu để chuyên viên lọc ngay 5 căn trống cùng khu vực {apartment.district || "Hà Nội"}.
            </p>
          </DialogHeader>
          <CustomRequestForm
            variant="modal"
            defaultDistrict={apartment.district}
            defaultBudget={getBudgetChipForPrice(apartment.price)}
            sourceApartmentCode={listingCodeLabel}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
