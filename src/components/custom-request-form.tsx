"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Send, Sparkles } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import TurnstileWidget from "@/components/turnstile-widget";
import { HANOI_DISTRICTS } from "@/lib/constants";
import {
  getDefaultOneTapSelection,
  ONE_TAP_DAY_OPTIONS,
  ONE_TAP_PERIOD_OPTIONS,
  resolveOneTapViewingSlot,
  validViewingPhone,
  type OneTapDayPreset,
  type OneTapPeriodPreset,
} from "@/lib/viewing-booking";
import {
  getAttributionPayload,
  type AttributionPayload,
} from "@/lib/attribution";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

export const CUSTOM_REQUEST_BUDGET_CHIPS = [
  "< 7tr",
  "7–10tr",
  "10–15tr",
  "> 15tr",
] as const;

export const CUSTOM_REQUEST_TIMEFRAMES = [
  "Ở ngay",
  "Trong 2 tuần",
  "Tháng sau",
] as const;

export function getBudgetChipForPrice(price?: number | null): string {
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    return "7–10tr";
  }
  if (price < 7) return "< 7tr";
  if (price <= 10) return "7–10tr";
  if (price <= 15) return "10–15tr";
  return "> 15tr";
}

function generateRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface CustomRequestFormProps {
  variant?: "prominent" | "compact" | "modal";
  defaultDistrict?: string;
  defaultBudget?: string;
  sourceApartmentCode?: string;
  onSuccess?: () => void;
  className?: string;
}

export default function CustomRequestForm({
  variant = "prominent",
  defaultDistrict = "",
  defaultBudget = "",
  sourceApartmentCode,
  onSuccess,
  className,
}: CustomRequestFormProps) {
  const { user, userData } = useAuth();
  const { toast } = useToast();
  const districtSelectId = useId();
  const nameInputId = useId();
  const phoneInputId = useId();

  const normalizedDefaultDistrict = defaultDistrict.trim();
  const initialDistrict = normalizedDefaultDistrict || HANOI_DISTRICTS[0];
  const initialBudget = CUSTOM_REQUEST_BUDGET_CHIPS.includes(
    defaultBudget as (typeof CUSTOM_REQUEST_BUDGET_CHIPS)[number],
  )
    ? defaultBudget
    : "7–10tr";

  const [district, setDistrict] = useState(initialDistrict);
  const [budgetRange, setBudgetRange] = useState(initialBudget);
  const [moveInTimeframe, setMoveInTimeframe] = useState<string>(
    CUSTOM_REQUEST_TIMEFRAMES[0],
  );
  const [note, setNote] = useState("");
  const defaultOneTap = getDefaultOneTapSelection();
  const [selectedDay, setSelectedDay] = useState<OneTapDayPreset>(defaultOneTap.day);
  const [selectedPeriod, setSelectedPeriod] = useState<OneTapPeriodPreset>(
    defaultOneTap.period,
  );
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [step2Error, setStep2Error] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingStep2, setIsSavingStep2] = useState(false);
  const [submittedRequestId, setSubmittedRequestId] = useState<string | null>(null);
  const [submittedSlotLabel, setSubmittedSlotLabel] = useState("");
  const [step2Done, setStep2Done] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);

  const selectedSlot = resolveOneTapViewingSlot(selectedDay, selectedPeriod);
  const noteInputId = useId();

  const hasEditedContactRef = useRef(false);
  const requestIdRef = useRef<string | null>(null);
  const attributionRef = useRef<AttributionPayload | null>(null);

  useEffect(() => {
    if (normalizedDefaultDistrict) {
      setDistrict(normalizedDefaultDistrict);
    }
  }, [normalizedDefaultDistrict]);

  useEffect(() => {
    if (
      defaultBudget &&
      CUSTOM_REQUEST_BUDGET_CHIPS.includes(
        defaultBudget as (typeof CUSTOM_REQUEST_BUDGET_CHIPS)[number],
      )
    ) {
      setBudgetRange(defaultBudget);
    }
  }, [defaultBudget]);

  useEffect(() => {
    if (hasEditedContactRef.current || !userData) return;
    setName((prev) => prev || userData.displayName || "");
    setPhone((prev) => prev || userData.phoneNumber || "");
  }, [userData]);

  const districtOptions = HANOI_DISTRICTS.includes(
    district as (typeof HANOI_DISTRICTS)[number],
  )
    ? [...HANOI_DISTRICTS]
    : district
      ? [district, ...HANOI_DISTRICTS]
      : [...HANOI_DISTRICTS];

  const handleSubmitStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanDistrict = district.trim() || HANOI_DISTRICTS[0];
    const cleanName = name.trim();
    const cleanPhone = phone.trim();

    if (cleanName.length < 2) {
      setErrorMessage("Vui lòng nhập họ tên (ít nhất 2 ký tự).");
      return;
    }
    if (!validViewingPhone(cleanPhone)) {
      setErrorMessage(
        "Số điện thoại chưa hợp lệ. Vui lòng nhập SĐT Việt Nam (VD: 0912345678).",
      );
      return;
    }
    if (selectedSlot.disabled) {
      setErrorMessage("Khung giờ vừa chọn đã sát giờ. Vui lòng chọn khung giờ khác.");
      return;
    }

    setErrorMessage("");
    setIsSubmitting(true);

    if (!requestIdRef.current) {
      requestIdRef.current = generateRequestId();
      attributionRef.current = getAttributionPayload();
    }
    const activeRequestId = requestIdRef.current;

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (user) {
        const idToken = await user.getIdToken().catch((tokenErr) => {
          console.warn("CustomRequestForm getIdToken:", tokenErr);
          return "";
        });
        if (idToken) {
          headers.Authorization = `Bearer ${idToken}`;
        }
      }

      const response = await fetch("/api/viewing-bookings", {
        method: "POST",
        headers,
        body: JSON.stringify({
          type: "custom_request",
          requestId: activeRequestId,
          district: cleanDistrict,
          budgetRange,
          moveInTimeframe: selectedSlot.label,
          name: cleanName,
          phone: cleanPhone,
          note: sourceApartmentCode
            ? `Khách xem căn #${sourceApartmentCode} đã thuê và yêu cầu 5 căn tương tự.`
            : "",
          ...(turnstileToken ? { turnstileToken } : {}),
          ...(attributionRef.current
            ? { attribution: attributionRef.current }
            : {}),
        }),
      });

      const data = (await response.json().catch((parseErr) => {
        console.warn("CustomRequestForm response parse:", parseErr);
        return {};
      })) as {
        error?: string;
        id?: string;
        created?: boolean;
      };

      if (!response.ok) {
        if (response.status === 429) {
          setErrorMessage(
            "Bạn vừa gửi nhiều yêu cầu liên tiếp. Vui lòng chờ 1–2 phút rồi thử lại hoặc nhắn Zalo 081.2442.111.",
          );
        } else {
          setErrorMessage(
            data.error || "Không thể gửi yêu cầu lúc này. Vui lòng thử lại.",
          );
        }
        return;
      }

      if (data.created !== false) {
        trackEvent("generate_lead", {
          lead_type: "custom_request",
          district: cleanDistrict,
        });
      }

      requestIdRef.current = null;
      attributionRef.current = null;
      setSubmittedRequestId(data.id || activeRequestId);
      setSubmittedSlotLabel(selectedSlot.label);
      setStep2Done(false);
      setStep2Error("");

      toast({
        title: "Đã nhận yêu cầu!",
        description:
          "Bạn có thể bổ sung thêm tiêu chí bên dưới (không bắt buộc) để lọc căn chính xác hơn.",
        className: "bg-emerald-50 text-emerald-950 border-emerald-200",
      });
    } catch {
      setErrorMessage(
        "Kết nối mạng bị gián đoạn. Vui lòng bấm gửi lại để hoàn tất.",
      );
    } finally {
      setIsSubmitting(false);
      setTurnstileToken("");
      setTurnstileResetSignal((prev) => prev + 1);
    }
  };

  const handleSubmitStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submittedRequestId || isSavingStep2) return;

    setStep2Error("");
    setIsSavingStep2(true);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (user) {
        const idToken = await user.getIdToken().catch(() => "");
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      }

      const composedNote = [
        sourceApartmentCode
          ? `Khách xem căn #${sourceApartmentCode} đã thuê và yêu cầu 5 căn tương tự.`
          : "",
        note.trim(),
      ]
        .filter(Boolean)
        .join(" · ");

      const response = await fetch("/api/viewing-bookings", {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          type: "custom_request",
          requestId: submittedRequestId,
          phone: phone.trim(),
          district: district.trim(),
          budgetRange,
          moveInTimeframe,
          note: composedNote,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setStep2Error(
          data.error || "Không thể lưu tiêu chí bổ sung. Bạn có thể bỏ qua bước này.",
        );
        return;
      }

      setStep2Done(true);
      toast({
        title: "Đã cập nhật tiêu chí tìm căn!",
        description: `Chuyên viên khu vực ${district} sẽ gửi danh sách qua Zalo ${phone}.`,
        className: "bg-emerald-50 text-emerald-950 border-emerald-200",
      });
      onSuccess?.();
    } catch {
      setStep2Error("Kết nối mạng bị gián đoạn. Bạn vẫn đã được ghi nhận yêu cầu ở Bước 1.");
    } finally {
      setIsSavingStep2(false);
    }
  };

  const isCompact = variant === "compact";
  const isModal = variant === "modal";

  const wrapperClass = isModal
    ? cn("w-full", className)
    : cn(
        "w-full rounded-2xl border transition-shadow motion-reduce:transition-none overflow-hidden",
        isCompact
          ? "border-stone-200 bg-white/95 p-4 sm:p-5 shadow-sm"
          : "border-[#cda533]/40 bg-gradient-to-br from-[#faf8f4] via-white to-[#f6efe2] p-5 sm:p-7 shadow-[0_10px_30px_rgba(155,128,82,0.08)]",
        className,
      );

  if (submittedRequestId && step2Done) {
    return (
      <section className={wrapperClass} aria-live="polite">
        <div className="flex flex-col items-center text-center py-4 sm:py-6 gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div className="space-y-1 max-w-md">
            <h3 className="text-lg font-bold text-stone-900">
              Đã ghi nhận yêu cầu của bạn!
            </h3>
            <p className="text-sm text-stone-600 leading-relaxed">
              Chuyên viên khu vực <strong className="text-stone-900">{district}</strong>{" "}
              đang lọc 5 căn trống tầm giá{" "}
              <strong className="text-stone-900">{budgetRange}</strong> và liên hệ Zalo{" "}
              <strong className="text-stone-900">{phone}</strong> ({submittedSlotLabel}).
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSubmittedRequestId(null);
              setStep2Done(false);
              setErrorMessage("");
              setStep2Error("");
            }}
            className="min-h-[44px] rounded-xl border-stone-300 text-stone-800 hover:bg-stone-100"
          >
            Gửi thêm yêu cầu khác
          </Button>
        </div>
      </section>
    );
  }

  if (submittedRequestId) {
    return (
      <section className={wrapperClass} aria-live="polite">
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-emerald-950">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
          <div className="space-y-0.5 text-sm">
            <p className="font-bold">Đã nhận yêu cầu — {submittedSlotLabel}</p>
            <p className="text-xs text-emerald-900/80">
              Chuyên viên sẽ nhắn Zalo <strong>{phone}</strong> sớm nhất. Bước 2 (tùy chọn): bổ sung thêm tiêu chí để lọc căn chuẩn hơn.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmitStep2} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor={districtSelectId}
              className="block text-xs font-bold uppercase tracking-wide text-stone-700"
            >
              Quận / Khu vực ưu tiên
            </label>
            <select
              id={districtSelectId}
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-base text-stone-900 focus:border-[#9b8052] focus:outline-none focus:ring-2 focus:ring-[#9b8052]/20"
            >
              {districtOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-stone-700">
              Ngân sách dự kiến / tháng
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Ngân sách dự kiến">
              {CUSTOM_REQUEST_BUDGET_CHIPS.map((chip) => {
                const active = budgetRange === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setBudgetRange(chip)}
                    className={cn(
                      "min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap border transition-colors cursor-pointer",
                      active
                        ? "bg-stone-900 text-white border-stone-900 shadow-sm"
                        : "bg-white text-stone-800 border-stone-300 hover:border-stone-400 hover:bg-stone-50",
                    )}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-stone-700">
              Thời gian dự kiến vào ở
            </p>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Thời gian dự kiến vào ở"
            >
              {CUSTOM_REQUEST_TIMEFRAMES.map((time) => {
                const active = moveInTimeframe === time;
                return (
                  <button
                    key={time}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMoveInTimeframe(time)}
                    className={cn(
                      "min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap border transition-colors cursor-pointer",
                      active
                        ? "bg-[#9b8052] text-white border-[#9b8052] shadow-sm"
                        : "bg-white text-stone-800 border-stone-300 hover:border-stone-400 hover:bg-stone-50",
                    )}
                  >
                    {time}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={noteInputId}
              className="block text-xs font-bold uppercase tracking-wide text-stone-700"
            >
              Ghi chú thêm (tùy chọn)
            </label>
            <Input
              id={noteInputId}
              type="text"
              maxLength={350}
              placeholder="VD: cần ban công, nuôi mèo, chỗ đỗ ô tô..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="min-h-[44px] rounded-xl border-stone-300 bg-white text-base text-stone-900 placeholder:text-stone-400"
            />
          </div>

          {step2Error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{step2Error}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setStep2Done(true);
                onSuccess?.();
              }}
              className="min-h-[46px] rounded-xl border-stone-300 text-stone-700"
            >
              Bỏ qua
            </Button>
            <Button
              type="submit"
              disabled={isSavingStep2}
              className="min-h-[46px] rounded-xl bg-stone-900 hover:bg-stone-800 text-white font-bold gap-2"
            >
              {isSavingStep2 ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Đang lưu...
                </>
              ) : (
                "Lưu bổ sung"
              )}
            </Button>
          </div>
        </form>
      </section>
    );
  }

  // return (
  //   <section
  //     className={wrapperClass}
  //     aria-label="Gửi yêu cầu tìm căn hộ theo nhu cầu"
  //   >
  //     {!isModal && (
  //       <div className={cn("mb-4", isCompact ? "space-y-1" : "space-y-1.5")}>
  //         <div className="inline-flex items-center gap-1.5 rounded-full bg-[#cda533]/15 px-3 py-1 text-xs font-bold text-[#7c5d22]">
  //           <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
  //           <span>Bước 1/2 · Chỉ mất 10 giây qua Zalo</span>
  //         </div>
  //         <h3
  //           className={cn(
  //             "font-headline font-bold text-stone-900",
  //             isCompact ? "text-lg sm:text-xl" : "text-xl sm:text-2xl",
  //           )}
  //         >
  //           {isCompact
  //             ? "Chưa ưng căn nào? Nhận 5 căn đúng gu qua Zalo"
  //             : "Để lại SĐT & giờ xem — Nhận 5 căn phù hợp qua Zalo"}
  //         </h3>
  //         <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
  //           Chỉ cần nhập tên, SĐT/Zalo và chọn khung giờ 1 chạm. Tiêu chí chi tiết có thể bổ sung sau.
  //         </p>
  //       </div>
  //     )}

  //     <form onSubmit={handleSubmitStep1} className="space-y-4">
  //       <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
  //         <div className="space-y-1.5">
  //           <label
  //             htmlFor={nameInputId}
  //             className="block text-xs font-bold uppercase tracking-wide text-stone-700"
  //           >
  //             Họ và tên
  //           </label>
  //           <Input
  //             id={nameInputId}
  //             type="text"
  //             required
  //             autoComplete="name"
  //             placeholder="Ví dụ: Minh Anh"
  //             value={name}
  //             onChange={(e) => {
  //               hasEditedContactRef.current = true;
  //               setName(e.target.value);
  //             }}
  //             className="min-h-[44px] rounded-xl border-stone-300 bg-white text-base text-stone-900 placeholder:text-stone-400"
  //           />
  //         </div>

  //         <div className="space-y-1.5">
  //           <label
  //             htmlFor={phoneInputId}
  //             className="block text-xs font-bold uppercase tracking-wide text-stone-700"
  //           >
  //             Số điện thoại / Zalo
  //           </label>
  //           <Input
  //             id={phoneInputId}
  //             type="tel"
  //             inputMode="tel"
  //             required
  //             autoComplete="tel"
  //             placeholder="09xx xxx xxx"
  //             value={phone}
  //             onChange={(e) => {
  //               hasEditedContactRef.current = true;
  //               setPhone(e.target.value);
  //             }}
  //             className="min-h-[44px] rounded-xl border-stone-300 bg-white text-base text-stone-900 placeholder:text-stone-400"
  //           />
  //         </div>
  //       </div>

  //       <div className="space-y-2">
  //         <p className="text-xs font-bold uppercase tracking-wide text-stone-700">
  //           Khung giờ xem 1 chạm
  //         </p>
  //         <div className="grid grid-cols-3 gap-2" role="group" aria-label="Chọn ngày xem">
  //           {ONE_TAP_DAY_OPTIONS.map((opt) => {
  //             const active = selectedDay === opt.id;
  //             return (
  //               <button
  //                 key={opt.id}
  //                 type="button"
  //                 aria-pressed={active}
  //                 onClick={() => {
  //                   setSelectedDay(opt.id);
  //                   const nextSlot = resolveOneTapViewingSlot(opt.id, selectedPeriod);
  //                   if (nextSlot.disabled) {
  //                     const fallback = ONE_TAP_PERIOD_OPTIONS.find(
  //                       (p) => !resolveOneTapViewingSlot(opt.id, p.id).disabled,
  //                     );
  //                     if (fallback) setSelectedPeriod(fallback.id);
  //                   }
  //                 }}
  //                 className={cn(
  //                   "min-h-[42px] px-2 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap border transition-colors cursor-pointer",
  //                   active
  //                     ? "bg-stone-900 text-white border-stone-900 shadow-sm"
  //                     : "bg-white text-stone-800 border-stone-300 hover:border-stone-400 hover:bg-stone-50",
  //                 )}
  //               >
  //                 {opt.label}
  //               </button>
  //             );
  //           })}
  //         </div>
  //         <div className="grid grid-cols-3 gap-2" role="group" aria-label="Chọn buổi xem">
  //           {ONE_TAP_PERIOD_OPTIONS.map((opt) => {
  //             const slotInfo = resolveOneTapViewingSlot(selectedDay, opt.id);
  //             const active = selectedPeriod === opt.id && !slotInfo.disabled;
  //             return (
  //               <button
  //                 key={opt.id}
  //                 type="button"
  //                 disabled={slotInfo.disabled}
  //                 aria-pressed={active}
  //                 onClick={() => setSelectedPeriod(opt.id)}
  //                 className={cn(
  //                   "min-h-[42px] px-2 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
  //                   active
  //                     ? "bg-[#9b8052] text-white border-[#9b8052] shadow-sm"
  //                     : "bg-white text-stone-800 border-stone-300 hover:border-stone-400 hover:bg-stone-50",
  //                 )}
  //               >
  //                 {opt.label}
  //               </button>
  //             );
  //           })}
  //         </div>
  //       </div>

  //       <div className="overflow-hidden">
  //         <TurnstileWidget
  //           onToken={setTurnstileToken}
  //           onExpire={() => setTurnstileToken("")}
  //           resetSignal={turnstileResetSignal}
  //         />
  //       </div>

  //       {errorMessage && (
  //         <div
  //           role="alert"
  //           className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
  //         >
  //           <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
  //           <span>{errorMessage}</span>
  //         </div>
  //       )}

  //       <Button
  //         type="submit"
  //         disabled={isSubmitting}
  //         className="w-full min-h-[48px] rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm sm:text-base font-bold shadow-sm transition-colors motion-reduce:transition-none gap-2"
  //       >
  //         {isSubmitting ? (
  //           <>
  //             <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
  //             Đang gửi yêu cầu...
  //           </>
  //         ) : (
  //           <>
  //             <Send className="h-4 w-4" aria-hidden="true" />
  //             Nhận 5 căn tương tự qua Zalo
  //           </>
  //         )}
  //       </Button>
  //     </form>
  //   </section>
  // );
}
