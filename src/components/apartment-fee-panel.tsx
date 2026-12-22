"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  RefreshCw,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  FEE_FIELD_KEYS,
  FEE_FIELD_LABELS,
  FEE_FIELD_TO_FLAT_KEY,
  FEE_UNIT_OPTIONS,
  type FeeFormDiffItem,
  normalizeFeeValueString,
} from "@/lib/seo-fee-extractor";
import type {
  ApartmentPricingBreakdown,
  FeeFieldKey,
  PricingSource,
} from "@/lib/types";

export interface FeeValuesState {
  electricityFee: string;
  waterFee: string;
  serviceFees: string;
  internetFee: string;
}

interface ApartmentFeePanelProps {
  values: FeeValuesState;
  pricingBreakdown: ApartmentPricingBreakdown | null;
  pricingSource?: PricingSource;
  needsReview: boolean;
  manualFields: ReadonlySet<FeeFieldKey>;
  sourceExcerpts: string[];
  canUndo: boolean;
  pendingNormalizeDiffs: FeeFormDiffItem[] | null;
  onFieldChange: (key: FeeFieldKey, nextValue: string) => void;
  onAutoFillEmpty: () => void;
  onPreviewNormalizeAll: () => void;
  onConfirmNormalizeAll: () => void;
  onCancelNormalizeAll: () => void;
  onUndo: () => void;
}

function splitInputAndUnit(
  rawValue: string,
  field: FeeFieldKey,
): { textPart: string; unitPart: string } {
  const trimmed = (rawValue || "").trim();
  if (!trimmed) return { textPart: "", unitPart: "" };

  // For multiline serviceFees, edit only the primary line in the compact input
  const firstLine = trimmed.split(/\r?\n/)[0].trim();
  const unitOptions = FEE_UNIT_OPTIONS[field].filter(Boolean);
  for (const unit of unitOptions) {
    if (firstLine.endsWith(unit)) {
      return {
        textPart: firstLine.slice(0, -unit.length).trim(),
        unitPart: unit,
      };
    }
  }

  const parsed = normalizeFeeValueString(firstLine, field);
  if (parsed.unit && firstLine.endsWith(parsed.unit)) {
    return {
      textPart: firstLine.slice(0, -parsed.unit.length).trim(),
      unitPart: parsed.unit,
    };
  }
  return { textPart: firstLine, unitPart: "" };
}

function joinTextAndUnit(textPart: string, unitPart: string): string {
  const trimmedText = textPart.trim();
  if (!trimmedText) return "";
  if (!unitPart) return trimmedText;
  // Don't append unit to non-numeric labels like "Miễn phí" or "Giá dân"
  if (!/\d/.test(trimmedText)) return trimmedText;
  return `${trimmedText}${unitPart}`;
}

export function ApartmentFeePanel({
  values,
  pricingBreakdown,
  pricingSource,
  needsReview,
  manualFields,
  sourceExcerpts,
  canUndo,
  pendingNormalizeDiffs,
  onFieldChange,
  onAutoFillEmpty,
  onPreviewNormalizeAll,
  onConfirmNormalizeAll,
  onCancelNormalizeAll,
  onUndo,
}: ApartmentFeePanelProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);

  const serviceBreakdown = pricingBreakdown?.serviceFee?.breakdown || [];
  const otherUnitCount = pricingBreakdown?.serviceFee?.otherUnitCount || 0;
  const reviewReasons = pricingBreakdown?.reviewReasons || [];
  const totalDetailCount =
    serviceBreakdown.length + sourceExcerpts.length + reviewReasons.length;

  const extraLinesFromLegacy = (() => {
    const raw = (values.serviceFees || "").trim();
    if (!raw.includes("\n")) return "";
    return raw.split(/\r?\n/).slice(1).join("\n").trim();
  })();

  const handleTextChange = (key: FeeFieldKey, nextText: string) => {
    const flatKey = FEE_FIELD_TO_FLAT_KEY[key];
    const { unitPart } = splitInputAndUnit(values[flatKey], key);
    const updatedPrimary = joinTextAndUnit(nextText, unitPart);
    const combined =
      key === "serviceFee" && extraLinesFromLegacy && updatedPrimary
        ? `${updatedPrimary}\n${extraLinesFromLegacy}`
        : updatedPrimary;
    onFieldChange(key, combined);
  };

  const handleUnitChange = (key: FeeFieldKey, nextUnit: string) => {
    const flatKey = FEE_FIELD_TO_FLAT_KEY[key];
    const { textPart } = splitInputAndUnit(values[flatKey], key);
    const updatedPrimary = joinTextAndUnit(textPart, nextUnit);
    const combined =
      key === "serviceFee" && extraLinesFromLegacy && updatedPrimary
        ? `${updatedPrimary}\n${extraLinesFromLegacy}`
        : updatedPrimary;
    onFieldChange(key, combined);
  };

  return (
    <Card className="overflow-hidden border-[#D4E2DC] bg-white shadow-sm">
      <CardHeader className="border-b border-[#D4E2DC]/80 bg-[#F3F7F5]/75 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base font-bold text-[#1F352C]">
              Chi phí sinh hoạt (4 khoản chính)
            </CardTitle>
            {pricingSource === "auto_seo" && (
              <span className="inline-flex items-center rounded-full border border-[#D4E2DC] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#2D4A3E]">
                Tự điền
              </span>
            )}
            {pricingSource === "mixed" && (
              <span className="inline-flex items-center rounded-full border border-[#D4E2DC] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#2D4A3E]">
                Kết hợp
              </span>
            )}
            {needsReview && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#CDA533]/60 bg-[#FAF7F0] px-2 py-0.5 text-[10px] font-semibold text-[#8A6D1B]">
                <AlertTriangle className="h-3 w-3" />
                Cần kiểm tra
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canUndo && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onUndo}
                className="h-8 border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                <Undo2 className="mr-1 h-3.5 w-3.5" />
                Hoàn tác
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onPreviewNormalizeAll}
              className="h-8 border-[#CDA533]/60 bg-[#FAF7F0] px-2.5 text-xs font-semibold text-[#7A5E14] hover:bg-[#F5EEDB]"
            >
              <RefreshCw className="mr-1 h-3.5 w-3.5" />
              Chuẩn hoá lại tất cả từ SEO
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={onAutoFillEmpty}
              className="h-8 bg-[#2D4A3E] px-3 text-xs font-semibold text-white hover:bg-[#233B31]"
            >
              <Sparkles className="mr-1.5 h-3.5 w-3.5 text-[#E5C46A]" />
              Tự điền chi phí từ SEO
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3.5 p-4 sm:p-5">
        {pendingNormalizeDiffs && (
          <div className="space-y-2.5 rounded-xl border border-[#CDA533]/60 bg-[#FAF7F0] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#6E5312]">
                Xem trước chuẩn hoá (Cũ → Mới) trước khi áp dụng
              </p>
              <button
                type="button"
                onClick={onCancelNormalizeAll}
                className="text-stone-400 hover:text-stone-700"
                aria-label="Đóng xem trước"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-[#CDA533]/20 rounded-lg border border-[#CDA533]/30 bg-white">
              {pendingNormalizeDiffs
                .filter((d) => d.changed || d.skippedManual)
                .map((diff) => (
                  <div
                    key={diff.key}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-stone-700">
                      {diff.label}
                    </span>
                    {diff.skippedManual ? (
                      <span className="rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-500">
                        Giữ nguyên (đã sửa tay)
                      </span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                        <span className="max-w-[180px] truncate text-stone-400 line-through">
                          {diff.before.replace(/\n/g, " · ") || "(trống)"}
                        </span>
                        <ArrowRight className="h-3 w-3 shrink-0 text-[#CDA533]" />
                        <span className="max-w-[240px] truncate font-semibold text-[#2D4A3E]">
                          {diff.after.replace(/\n/g, " · ")}
                        </span>
                        {diff.origin === "condo_default" && (
                          <span className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0 text-[10px] font-semibold text-sky-700">
                            Mặc định Chung cư
                          </span>
                        )}
                        {diff.origin === "seo_ai" && (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0 text-[10px] font-semibold text-emerald-700">
                            SEO AI
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
            </div>
            <div className="flex items-center justify-end gap-2 pt-0.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onCancelNormalizeAll}
                className="h-8 border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700"
              >
                Hủy
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={onConfirmNormalizeAll}
                className="h-8 bg-[#2D4A3E] px-3 text-xs font-semibold text-white hover:bg-[#233B31]"
              >
                Áp dụng chuẩn hoá
              </Button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {FEE_FIELD_KEYS.map((key) => {
            const flatKey = FEE_FIELD_TO_FLAT_KEY[key];
            const meta = pricingBreakdown?.[key];
            const isAuto =
              !manualFields.has(key) && meta?.source === "auto_seo";
            const isNeedsReview = Boolean(meta?.needsReview);
            const { textPart, unitPart } = splitInputAndUnit(
              values[flatKey],
              key,
            );
            const unitOptions = FEE_UNIT_OPTIONS[key];
            const placeholder =
              key === "electricity"
                ? "VD: 4.000đ"
                : key === "water"
                  ? "VD: 100.000đ"
                  : key === "serviceFee"
                    ? "VD: 150.000đ"
                    : "VD: Miễn phí";

            return (
              <div key={key} className="space-y-1">
                <div
                  className={cn(
                    "flex items-center gap-2 rounded-xl border bg-white px-3 py-2 transition-colors focus-within:border-[#2D4A3E] focus-within:ring-1 focus-within:ring-[#2D4A3E]/25",
                    isNeedsReview
                      ? "border-[#CDA533]/70 bg-[#FAF7F0]/35"
                      : "border-stone-200 hover:border-[#B7CCC3]",
                  )}
                >
                  <div className="flex min-w-0 shrink-0 flex-col gap-0.5">
                    <label
                      htmlFor={`fee-input-${key}`}
                      className="text-xs font-semibold text-stone-700 whitespace-nowrap"
                    >
                      {FEE_FIELD_LABELS[key]}
                    </label>
                    <div className="flex items-center gap-1">
                      {isNeedsReview && (
                        <span className="inline-flex items-center rounded border border-[#CDA533]/60 bg-[#FAF7F0] px-1.5 py-0 text-[9px] font-semibold leading-4 text-[#8A6D1B]">
                          Cần kiểm tra
                        </span>
                      )}
                      {isAuto && !isNeedsReview && (
                        <span
                          className={cn(
                            "inline-flex items-center rounded border px-1.5 py-0 text-[9px] font-semibold leading-4",
                            meta?.origin === "condo_default"
                              ? "border-sky-200 bg-sky-50 text-sky-700"
                              : "border-[#D4E2DC] bg-[#F3F7F5] text-[#2D4A3E]",
                          )}
                        >
                          {meta?.origin === "condo_default"
                            ? "Mặc định Chung cư"
                            : "Tự điền"}
                        </span>
                      )}
                    </div>
                  </div>

                  <input
                    id={`fee-input-${key}`}
                    type="text"
                    value={textPart}
                    onChange={(e) => handleTextChange(key, e.target.value)}
                    placeholder={placeholder}
                    className="min-w-0 flex-1 bg-transparent text-right text-sm font-semibold tabular-nums text-stone-900 placeholder:font-normal placeholder:text-stone-300 focus:outline-none"
                  />

                  <select
                    aria-label={`Đơn vị ${FEE_FIELD_LABELS[key]}`}
                    value={unitOptions.includes(unitPart) ? unitPart : ""}
                    onChange={(e) => handleUnitChange(key, e.target.value)}
                    className="shrink-0 border-l border-stone-200 bg-transparent pl-2 text-xs font-medium text-stone-500 focus:outline-none cursor-pointer"
                  >
                    {unitOptions.map((u) => (
                      <option key={u || "none"} value={u}>
                        {u || "—"}
                      </option>
                    ))}
                  </select>
                </div>

                {key === "serviceFee" && otherUnitCount > 0 && (
                  <p className="px-1 text-[11px] font-medium text-[#8A6D1B]">
                    + {otherUnitCount} phụ phí khác (khác đơn vị, không cộng lẫn)
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {totalDetailCount > 0 && (
          <div className="border-t border-stone-100 pt-2">
            <button
              type="button"
              onClick={() => setDetailsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2D4A3E] hover:underline"
            >
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 transition-transform duration-200",
                  detailsOpen && "rotate-180",
                )}
              />
              Chi tiết phụ phí &amp; câu gốc ({totalDetailCount})
            </button>

            {detailsOpen && (
              <div className="mt-2.5 space-y-2.5 rounded-xl border border-[#D4E2DC]/80 bg-[#F9FBFA] p-3 text-xs">
                {reviewReasons.length > 0 && (
                  <div className="space-y-1 rounded-lg border border-[#CDA533]/50 bg-[#FAF7F0] p-2.5 text-[#7A5E14]">
                    {reviewReasons.map((reason) => (
                      <p key={reason} className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{reason}</span>
                      </p>
                    ))}
                  </div>
                )}

                {serviceBreakdown.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-stone-500">
                      Cơ cấu phụ phí đã gom
                    </p>
                    <ul className="divide-y divide-stone-200/60">
                      {serviceBreakdown.map((item, idx) => (
                        <li
                          key={`${item.label}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                        >
                          <span className="flex items-center gap-1.5 text-stone-700">
                            {item.label}
                            {item.ambiguous ? (
                              <span className="rounded border border-[#CDA533]/60 bg-[#FAF7F0] px-1.5 py-0 text-[10px] font-semibold text-[#8A6D1B]">
                                Cần kiểm tra
                              </span>
                            ) : item.sameUnitAsPrimary ? (
                              <span className="rounded border border-[#D4E2DC] bg-[#F3F7F5] px-1.5 py-0 text-[10px] font-semibold text-[#2D4A3E]">
                                Đã cộng dồn
                              </span>
                            ) : (
                              <span className="rounded border border-stone-200 bg-white px-1.5 py-0 text-[10px] font-medium text-stone-500">
                                Tách riêng
                              </span>
                            )}
                          </span>
                          <span className="font-semibold tabular-nums text-stone-900">
                            {item.display}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {sourceExcerpts.length > 0 && (
                  <div className="space-y-1 border-t border-stone-200/70 pt-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-stone-500">
                      Câu gốc từ SEO / tin gốc
                    </p>
                    <ul className="space-y-0.5 text-stone-600">
                      {sourceExcerpts.map((line, idx) => (
                        <li key={`${line}-${idx}`} className="truncate">
                          • {line}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
