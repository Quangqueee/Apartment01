"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarCheck2, CalendarPlus, X } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface ExpectedDatePillProps {
  value?: string | null;
  disabled?: boolean;
  onChange: (nextIsoDate: string) => void | Promise<void>;
  compact?: boolean;
}

function getVietnamTodayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function firstOfNextMonthIso(baseIso: string): string {
  const [y, m] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m || 1, 1));
  return dt.toISOString().slice(0, 10);
}

function formatViDate(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function ExpectedDatePill({
  value,
  disabled,
  onChange,
  compact = false,
}: ExpectedDatePillProps) {
  const cleanValue = (value || "").trim();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(cleanValue);

  useEffect(() => {
    setDraft(cleanValue);
  }, [cleanValue, open]);

  const presets = useMemo(() => {
    const today = getVietnamTodayIso();
    return [
      { label: "Hôm nay", iso: today },
      { label: "+3 ngày", iso: addDaysIso(today, 3) },
      { label: "+7 ngày", iso: addDaysIso(today, 7) },
      { label: "+15 ngày", iso: addDaysIso(today, 15) },
      { label: "Đầu tháng sau", iso: firstOfNextMonthIso(today) },
    ];
  }, []);

  const handleSelect = (iso: string) => {
    setOpen(false);
    if (iso !== cleanValue) {
      void onChange(iso);
    }
  };

  const formatted = formatViDate(cleanValue);

  return (
    <div
      className={cn(
        "inline-flex items-center rounded-full border transition-colors",
        cleanValue
          ? "border-sky-200 bg-sky-50/90 text-sky-900 shadow-[0_1px_2px_rgba(14,165,233,0.08)]"
          : "border-dashed border-stone-300 bg-white/80 text-stone-600 hover:border-sky-300 hover:bg-sky-50/50 hover:text-sky-800",
        disabled && "opacity-60 pointer-events-none",
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            title="Dự kiến ngày trống (mốc 20 ngày còn trống sẽ tự tính từ ngày này)"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full font-medium outline-none active:scale-[0.98] transition-transform",
              compact
                ? "min-h-[28px] px-2.5 text-[11px]"
                : "min-h-[30px] sm:min-h-[26px] px-2.5 text-[11px]",
            )}
          >
            {cleanValue ? (
              <>
                <CalendarCheck2 className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                <span className="whitespace-nowrap">
                  <span className="font-normal text-sky-700/90">Dự kiến </span>
                  <span className="font-semibold tabular-nums text-sky-950">
                    {formatted}
                  </span>
                </span>
              </>
            ) : (
              <>
                <CalendarPlus className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                <span className="whitespace-nowrap">Dự kiến trống</span>
              </>
            )}
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="start"
          sideOffset={6}
          className="w-[276px] rounded-2xl border border-stone-200/90 bg-white p-3.5 shadow-xl"
        >
          <div className="space-y-3">
            <div>
              <p className="text-xs font-semibold text-stone-900">
                Ngày dự kiến trống
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-stone-500">
                Mốc 20 ngày còn trống sẽ tự tính lại từ ngày này.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {presets.map((p) => {
                const isActive = cleanValue === p.iso;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => handleSelect(p.iso)}
                    className={cn(
                      "min-h-[32px] sm:min-h-[28px] rounded-full border px-2.5 text-xs font-medium transition-colors active:scale-[0.97]",
                      isActive
                        ? "border-sky-600 bg-sky-600 text-white"
                        : "border-stone-200 bg-stone-50 text-stone-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-900",
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5 border-t border-stone-100 pt-2.5">
              <label className="block text-[11px] font-medium text-stone-600">
                Hoặc chọn ngày cụ thể
              </label>
              <div className="flex items-center gap-1.5">
                {/* font-size 16px trên mobile tránh Safari iOS tự zoom khi chạm vào ô ngày */}
                <input
                  type="date"
                  value={draft}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDraft(next);
                    if (/^\d{4}-\d{2}-\d{2}$/.test(next)) {
                      handleSelect(next);
                    }
                  }}
                  className="h-10 sm:h-9 w-full min-w-0 flex-1 appearance-none rounded-xl border border-stone-200 bg-stone-50/70 px-3 text-[16px] sm:text-xs font-medium text-stone-900 outline-none focus:border-sky-400 focus:bg-white focus:ring-2 focus:ring-sky-100"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-stone-100 pt-2">
              {cleanValue ? (
                <button
                  type="button"
                  onClick={() => handleSelect("")}
                  className="inline-flex min-h-[32px] sm:min-h-[28px] items-center gap-1 rounded-lg px-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                >
                  <X className="h-3.5 w-3.5" />
                  Xóa ngày
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="min-h-[32px] sm:min-h-[28px] rounded-lg border border-stone-200 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-50"
              >
                Đóng
              </button>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {cleanValue && (
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            void onChange("");
          }}
          title="Xóa ngày dự kiến trống"
          aria-label="Xóa ngày dự kiến trống"
          className="mr-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-sky-600 transition-colors hover:bg-sky-200/60 hover:text-rose-600"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
