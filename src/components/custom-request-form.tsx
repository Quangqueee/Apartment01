"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Send, Sparkles } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import TurnstileWidget from "@/components/turnstile-widget";
import { HANOI_DISTRICTS } from "@/lib/constants";
import { validViewingPhone } from "@/lib/viewing-booking";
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
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileResetSignal, setTurnstileResetSignal] = useState(0);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanDistrict = district.trim();
    const cleanName = name.trim();
    const cleanPhone = phone.trim();

    if (!cleanDistrict) {
      setErrorMessage("Vui lòng chọn quận/khu vực bạn muốn tìm.");
      return;
    }
    if (cleanName.length < 2) {
      setErrorMessage("Vui lòng nhập họ tên (ít nhất 2 ký tự).");
      return;
    }
    if (!validViewingPhone(cleanPhone)) {
      setErrorMessage("Số điện thoại chưa hợp lệ. Vui lòng nhập SĐT Việt Nam (VD: 0912345678).");
      return;
    }

    setErrorMessage("");
    setIsSubmitting(true);

    if (!requestIdRef.current) {
      requestIdRef.current = generateRequestId();
      attributionRef.current = getAttributionPayload();
    }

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
          requestId: requestIdRef.current,
          district: cleanDistrict,
          budgetRange,
          moveInTimeframe,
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
      setSubmitted(true);

      toast({
        title: "Đã nhận yêu cầu tìm căn!",
        description:
          "Tư vấn viên sẽ chọn lọc và gửi 5 căn phù hợp nhất qua Zalo cho bạn.",
        className: "bg-emerald-50 text-emerald-950 border-emerald-200",
      });

      onSuccess?.();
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

  if (submitted) {
    return (
      <section className={wrapperClass} aria-live="polite">
        <div className="flex flex-col items-center text-center py-4 sm:py-6 gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div className="space-y-1 max-w-md">
            <h3 className="text-lg font-bold text-stone-900">
              Đã nhận yêu cầu tìm căn theo nhu cầu!
            </h3>
            <p className="text-sm text-stone-600 leading-relaxed">
              Chuyên viên khu vực <strong className="text-stone-900">{district}</strong>{" "}
              đang lọc 5 căn trống tầm giá{" "}
              <strong className="text-stone-900">{budgetRange}</strong> để gửi qua Zalo{" "}
              <strong className="text-stone-900">{phone}</strong> trong ít phút.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSubmitted(false);
              setErrorMessage("");
            }}
            className="min-h-[44px] rounded-xl border-stone-300 text-stone-800 hover:bg-stone-100"
          >
            Gửi thêm yêu cầu khác
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section
      className={wrapperClass}
      aria-label="Gửi yêu cầu tìm căn hộ theo nhu cầu"
    >
      {!isModal && (
        <div className={cn("mb-4", isCompact ? "space-y-1" : "space-y-1.5")}>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#cda533]/15 px-3 py-1 text-xs font-bold text-[#7c5d22]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Miễn phí lọc căn · Nhận qua Zalo trong 5 phút</span>
          </div>
          <h3
            className={cn(
              "font-headline font-bold text-stone-900",
              isCompact ? "text-lg sm:text-xl" : "text-xl sm:text-2xl",
            )}
          >
            {isCompact
              ? "Chưa ưng căn nào? Nhận 5 căn đúng gu qua Zalo"
              : "Để lại nhu cầu — Nhận 5 căn phù hợp nhất qua Zalo"}
          </h3>
          <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
            Chọn nhanh khu vực, tầm giá và thời gian dọn vào. Chúng tôi gửi ảnh thực tế, video &amp; giá chốt trực tiếp.
          </p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div
          className={cn(
            "grid gap-3.5",
            isCompact ? "grid-cols-1 md:grid-cols-3" : "grid-cols-1 sm:grid-cols-2",
          )}
        >
          <div className={cn("space-y-1.5", isCompact ? "md:col-span-1" : "sm:col-span-2")}>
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

          <div className={cn("space-y-1.5", isCompact ? "md:col-span-1" : "sm:col-span-1")}>
            <label
              htmlFor={nameInputId}
              className="block text-xs font-bold uppercase tracking-wide text-stone-700"
            >
              Họ và tên
            </label>
            <Input
              id={nameInputId}
              type="text"
              required
              autoComplete="name"
              placeholder="Ví dụ: Minh Anh"
              value={name}
              onChange={(e) => {
                hasEditedContactRef.current = true;
                setName(e.target.value);
              }}
              className="min-h-[44px] rounded-xl border-stone-300 bg-white text-base text-stone-900 placeholder:text-stone-400"
            />
          </div>

          <div className={cn("space-y-1.5", isCompact ? "md:col-span-1" : "sm:col-span-1")}>
            <label
              htmlFor={phoneInputId}
              className="block text-xs font-bold uppercase tracking-wide text-stone-700"
            >
              Số điện thoại / Zalo
            </label>
            <Input
              id={phoneInputId}
              type="tel"
              inputMode="tel"
              required
              autoComplete="tel"
              placeholder="09xx xxx xxx"
              value={phone}
              onChange={(e) => {
                hasEditedContactRef.current = true;
                setPhone(e.target.value);
              }}
              className="min-h-[44px] rounded-xl border-stone-300 bg-white text-base text-stone-900 placeholder:text-stone-400"
            />
          </div>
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
                    "min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap border transition-colors motion-reduce:transition-none cursor-pointer",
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
                    "min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-semibold whitespace-nowrap border transition-colors motion-reduce:transition-none cursor-pointer",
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

        <div className="overflow-hidden">
          <TurnstileWidget
            onToken={setTurnstileToken}
            onExpire={() => setTurnstileToken("")}
            resetSignal={turnstileResetSignal}
          />
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        <Button
          type="submit"
          disabled={isSubmitting}
          className="w-full min-h-[48px] rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm sm:text-base font-bold shadow-sm transition-colors motion-reduce:transition-none gap-2"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Đang gửi yêu cầu...
            </>
          ) : (
            <>
              <Send className="h-4 w-4" aria-hidden="true" />
              Nhận 5 căn tương tự qua Zalo
            </>
          )}
        </Button>
      </form>
    </section>
  );
}
