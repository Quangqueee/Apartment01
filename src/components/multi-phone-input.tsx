"use client";

import { useEffect, useRef, useState } from "react";
import { Phone, Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  MAX_CONTACT_PHONES,
  parsePhoneList,
  serializePhoneList,
} from "@/lib/phone-list";
import { cn } from "@/lib/utils";

interface MultiPhoneInputProps {
  value?: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  addButtonLabel?: string;
  maxPhones?: number;
  tone?: "default" | "amber";
  ariaLabelPrefix?: string;
  disabled?: boolean;
  id?: string;
}

function toInitialRows(value?: string): string[] {
  const parsed = parsePhoneList(value);
  return parsed.length > 0 ? parsed : [""];
}

/**
 * Ô nhập nhiều số điện thoại liên lạc cho 1 căn hộ.
 * - Hỗ trợ thêm/xóa từng số bằng nút "+ Thêm số liên lạc" (tối đa 5 số).
 * - Tự động tách thành nhiều ô khi dán chuỗi gồm nhiều số (ngăn cách bởi dấu phẩy, chấm phẩy, gạch chéo hoặc xuống dòng).
 * - Lưu ra ngoài dưới dạng chuỗi chuẩn hóa phân tách bởi ", ".
 */
export function MultiPhoneInput({
  value = "",
  onChange,
  placeholder = "VD: 0812442111",
  addButtonLabel = "Thêm số liên lạc",
  maxPhones = MAX_CONTACT_PHONES,
  tone = "default",
  ariaLabelPrefix = "Số liên lạc",
  disabled = false,
  id,
}: MultiPhoneInputProps) {
  const [rows, setRows] = useState<string[]>(() => toInitialRows(value));
  const lastEmittedRef = useRef<string>(serializePhoneList(toInitialRows(value), maxPhones));
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Đồng bộ khi prop `value` thay đổi từ bên ngoài (vd: reset form, load dữ liệu sửa căn hộ)
  useEffect(() => {
    const incomingNormalized = serializePhoneList(parsePhoneList(value), maxPhones);
    if (incomingNormalized === lastEmittedRef.current) return;
    lastEmittedRef.current = incomingNormalized;
    setRows(toInitialRows(value));
  }, [value, maxPhones]);

  const emitRows = (nextRows: string[]) => {
    const serialized = serializePhoneList(nextRows, maxPhones);
    lastEmittedRef.current = serialized;
    onChange(serialized);
  };

  const handleRowChange = (index: number, rawInput: string) => {
    // Nếu người dùng dán nhiều số ngăn cách bằng , ; / | hoặc xuống dòng -> tách thành nhiều ô
    if (/[,;/|\n]/.test(rawInput)) {
      const splitValues = parsePhoneList(rawInput);
      if (splitValues.length > 1) {
        const nextRows = [...rows];
        nextRows.splice(index, 1, ...splitValues);
        const capped = nextRows.slice(0, maxPhones);
        setRows(capped.length > 0 ? capped : [""]);
        emitRows(capped);
        return;
      }
    }

    const nextRows = rows.map((row, idx) => (idx === index ? rawInput : row));
    setRows(nextRows);
    emitRows(nextRows);
  };

  const handleAddRow = () => {
    if (disabled || rows.length >= maxPhones) return;
    const nextIndex = rows.length;
    setRows((prev) => [...prev, ""]);
    requestAnimationFrame(() => {
      inputRefs.current[nextIndex]?.focus();
    });
  };

  const handleRemoveRow = (index: number) => {
    if (disabled) return;
    if (rows.length <= 1) {
      setRows([""]);
      emitRows([""]);
      return;
    }
    const nextRows = rows.filter((_, idx) => idx !== index);
    setRows(nextRows);
    emitRows(nextRows);
  };

  const isAmber = tone === "amber";
  const nonEmptyCount = rows.filter((r) => r.trim().length > 0).length;

  return (
    <div className="space-y-2">
      <div className="space-y-2">
        {rows.map((phone, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Phone
                className={cn(
                  "pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2",
                  isAmber ? "text-amber-700/70" : "text-gray-400",
                )}
              />
              <Input
                ref={(el) => {
                  inputRefs.current[index] = el;
                }}
                id={index === 0 ? id : undefined}
                type="tel"
                disabled={disabled}
                aria-label={`${ariaLabelPrefix} ${index + 1}`}
                placeholder={
                  index === 0 ? placeholder : `Số liên lạc phụ ${index + 1}...`
                }
                value={phone}
                onChange={(e) => handleRowChange(index, e.target.value)}
                maxLength={80}
                className={cn(
                  "h-9 bg-white pl-9 text-sm",
                  rows.length > 1 && "pr-16",
                  isAmber && "border-amber-200 focus-visible:ring-amber-400",
                )}
              />
              {rows.length > 1 && (
                <span
                  className={cn(
                    "pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                    index === 0
                      ? isAmber
                        ? "bg-amber-100 text-amber-800"
                        : "bg-stone-100 text-stone-700"
                      : "bg-gray-100 text-gray-500",
                  )}
                >
                  {index === 0 ? "Chính" : `Phụ ${index}`}
                </span>
              )}
            </div>

            {rows.length > 1 && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleRemoveRow(index)}
                aria-label={`Xóa ${ariaLabelPrefix.toLowerCase()} ${index + 1}`}
                title="Xóa số này"
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors disabled:opacity-50",
                  isAmber
                    ? "border-amber-200 bg-white text-amber-800 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
                    : "border-gray-200 bg-white text-gray-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600",
                )}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {rows.length < maxPhones ? (
          <button
            type="button"
            disabled={disabled}
            onClick={handleAddRow}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border border-dashed px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50",
              isAmber
                ? "border-amber-300 bg-white/80 text-amber-900 hover:border-amber-500 hover:bg-white"
                : "border-gray-300 bg-gray-50/70 text-gray-700 hover:border-[#cda533] hover:bg-amber-50/40 hover:text-gray-900",
            )}
          >
            <Plus className="h-3.5 w-3.5" />
            {addButtonLabel}
          </button>
        ) : (
          <span className="text-[11px] text-gray-500">
            Đã đạt tối đa {maxPhones} số liên lạc
          </span>
        )}

        {nonEmptyCount > 1 && (
          <span className="text-[11px] font-medium text-gray-500">
            {nonEmptyCount}/{maxPhones} số
          </span>
        )}
      </div>
    </div>
  );
}
