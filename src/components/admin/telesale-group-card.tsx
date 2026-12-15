"use client";

import { memo, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpCircle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Hash,
  Loader2,
  Lock,
  LockOpen,
  MessageCircle,
  Pencil,
  Phone,
  Save,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  ADMIN_PATH,
  ROOM_TYPES,
  getApartmentCategoryMeta,
} from "@/lib/constants";
import { getPublicListingCode } from "@/lib/source-code";
import {
  TELESALE_DISPOSITIONS,
  buildZaloCheckMessage,
  getDispositionMeta,
  type TelesaleApartmentItem,
  type TelesaleDisposition,
  type TelesaleGroup,
  type TelesalePartnerSuggestion,
} from "@/lib/telesale";
import { cn } from "@/lib/utils";
import type { ApartmentAvailabilityState } from "@/lib/apartment-availability";

export type ApartmentQuickAction =
  | "push_available"
  | "available"
  | "unconfirmed"
  | "rented";

interface TelesaleGroupCardProps {
  group: TelesaleGroup;
  siteName: string;
  currentUid: string;
  todayIso: string;
  busyKey: string | null;
  suggestionsByApartmentId: Record<string, TelesalePartnerSuggestion>;
  onLogCall: (params: {
    group: TelesaleGroup;
    disposition: TelesaleDisposition;
    note?: string;
    nextCallbackAt?: string | null;
  }) => Promise<void>;
  onSaveNote: (group: TelesaleGroup, note: string) => Promise<void>;
  onToggleClaim: (group: TelesaleGroup, claim: boolean) => Promise<void>;
  onUpdateApartments: (params: {
    apartmentIds: string[];
    action: ApartmentQuickAction;
    group: TelesaleGroup;
  }) => Promise<void>;
  onUpdatePrice: (params: {
    apartmentId: string;
    price: number;
    group: TelesaleGroup;
  }) => Promise<void>;
  onUpdateExpectedDate?: (params: {
    apartmentId: string;
    expectedAvailableDate: string;
    group: TelesaleGroup;
  }) => Promise<void>;
  onResolveSuggestion: (params: {
    suggestion: TelesalePartnerSuggestion;
    decision: "apply_push" | "apply_status" | "dismiss";
  }) => Promise<void>;
  onCopyText: (text: string, label: string) => void;
}

const AVAILABILITY_META: Record<
  ApartmentAvailabilityState,
  { label: string; dotClass: string; textClass: string }
> = {
  available: {
    label: "Trống",
    dotClass: "bg-emerald-500",
    textClass: "text-emerald-700",
  },
  unconfirmed: {
    label: "Cần XN",
    dotClass: "bg-amber-500",
    textClass: "text-amber-700",
  },
  rented: {
    label: "Tạm hết",
    dotClass: "bg-slate-400",
    textClass: "text-slate-500",
  },
};

function getRoomLabel(roomType: string): string {
  return ROOM_TYPES.find((r) => r.value === roomType)?.label || roomType || "Khác";
}

function formatDateTimeShort(iso?: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ms));
}

function presetCallbackIso(preset: "2h" | "afternoon" | "tomorrow_morning"): string {
  const now = new Date();
  if (preset === "2h") {
    return new Date(now.getTime() + 2 * 3600_000).toISOString();
  }
  const vnToday = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  if (preset === "afternoon") {
    const dt = new Date(`${vnToday}T15:00:00+07:00`);
    return dt.getTime() > now.getTime()
      ? dt.toISOString()
      : new Date(dt.getTime() + 86_400_000).toISOString();
  }
  const tomorrow = new Date(
    new Date(`${vnToday}T09:00:00+07:00`).getTime() + 86_400_000,
  );
  return tomorrow.toISOString();
}

function describePartnerSuggestion(s: TelesalePartnerSuggestion): string {
  if (s.action === "price_change") {
    return `Đối tác gợi ý đổi giá: ${s.price} tr`;
  }
  if (s.suggestedPush || s.action === "push") {
    return "Đối tác gợi ý Push & Còn trống";
  }
  if (s.nextState === "rented") return "Đối tác báo Tạm hết";
  if (s.nextState === "unconfirmed") return "Đối tác báo Cần xác nhận";
  return "Đối tác báo Còn trống";
}

function TelesaleGroupCardInner({
  group,
  siteName,
  currentUid,
  todayIso,
  busyKey,
  suggestionsByApartmentId,
  onLogCall,
  onSaveNote,
  onToggleClaim,
  onUpdateApartments,
  onUpdatePrice,
  onUpdateExpectedDate,
  onResolveSuggestion,
  onCopyText,
}: TelesaleGroupCardProps) {
  const [noteDraft, setNoteDraft] = useState(group.contact?.note || "");
  const [showAllUnits, setShowAllUnits] = useState(false);
  const [showCallbackPicker, setShowCallbackPicker] = useState(false);
  const [customCallbackLocal, setCustomCallbackLocal] = useState("");
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [priceDraft, setPriceDraft] = useState("");

  useEffect(() => {
    setNoteDraft(group.contact?.note || "");
  }, [group.contact?.note, group.groupKey]);

  const contact = group.contact;
  const dispMeta = getDispositionMeta(contact?.lastDisposition);
  const isClaimedToday = Boolean(
    contact?.claimedByUid && contact?.claimedDate === todayIso,
  );
  const claimedByOther = Boolean(
    isClaimedToday && contact?.claimedByUid !== currentUid,
  );
  const primaryCallablePhone =
    group.groupType === "phone"
      ? group.displayLabel.startsWith("(")
        ? ""
        : group.displayLabel
      : group.secondaryPhones[0] || "";

  const isGroupBusy =
    busyKey === `call:${group.groupKey}` ||
    busyKey === `bulk:${group.groupKey}` ||
    busyKey === `claim:${group.groupKey}`;

  const groupSuggestionCount = group.apartments.reduce(
    (sum, apt) => sum + (suggestionsByApartmentId[apt.id] ? 1 : 0),
    0,
  );

  const UNIT_PREVIEW_LIMIT = 8;
  const shouldTruncate =
    !showAllUnits && group.apartments.length > UNIT_PREVIEW_LIMIT;

  let remainingPreview = shouldTruncate
    ? UNIT_PREVIEW_LIMIT
    : group.apartments.length;

  const visibleBuckets = group.sourceCodeBuckets
    .map((bucket) => {
      if (remainingPreview <= 0) return null;
      const sliced = bucket.apartments.slice(0, remainingPreview);
      remainingPreview -= sliced.length;
      return {
        ...bucket,
        apartments: sliced,
        totalInBucket: bucket.apartments.length,
        allIdsInBucket: bucket.apartments.map((a) => a.id),
      };
    })
    .filter((b): b is NonNullable<typeof b> => Boolean(b));

  const handleZaloClick = () => {
    if (!primaryCallablePhone) return;
    const msg = buildZaloCheckMessage(group, siteName);
    onCopyText(
      msg,
      `Đã copy tin nhắn check ${group.stats.total} căn cho ${primaryCallablePhone}`,
    );
    window.open(
      `https://zalo.me/${primaryCallablePhone}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const handleSaveInlinePrice = async (apt: TelesaleApartmentItem) => {
    const parsed = Number(priceDraft.replace(",", "."));
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000) return;
    await onUpdatePrice({
      apartmentId: apt.id,
      price: parsed,
      group,
    });
    setEditingPriceId(null);
  };

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border bg-white shadow-sm",
        group.isCallbackDue
          ? "border-sky-400 ring-1 ring-sky-200"
          : groupSuggestionCount > 0
            ? "border-sky-200"
            : "border-slate-200",
      )}
    >
      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {primaryCallablePhone ? (
            <a
              href={`tel:${primaryCallablePhone}`}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1 text-sm font-bold text-white hover:bg-slate-800"
              title="Bấm để gọi trực tiếp"
            >
              <Phone className="h-3.5 w-3.5 text-emerald-400" />
              {group.displayLabel}
            </a>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1 text-sm font-bold text-white">
              <Hash className="h-3.5 w-3.5" />
              {group.displayLabel}
            </span>
          )}

          {primaryCallablePhone && (
            <>
              <button
                type="button"
                onClick={() =>
                  onCopyText(
                    primaryCallablePhone,
                    `Đã copy SĐT ${primaryCallablePhone}`,
                  )
                }
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
                title="Copy SĐT"
              >
                <Copy className="h-3 w-3" />
                Copy
              </button>
              <button
                type="button"
                onClick={handleZaloClick}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                title="Copy danh sách phòng & mở Zalo"
              >
                <MessageCircle className="h-3.5 w-3.5 text-blue-600" />
                Zalo
              </button>
            </>
          )}

          {group.secondaryPhones.length > 0 && (
            <span className="text-xs text-slate-500">
              +{group.secondaryPhones.join(", ")}
            </span>
          )}

          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold",
              dispMeta.badgeClass,
            )}
          >
            {dispMeta.shortLabel}
          </span>

          {group.isCallbackDue && (
            <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800">
              <CalendarClock className="h-3 w-3" />
              Đến giờ gọi lại
            </span>
          )}

          {(contact?.noAnswerStreak || 0) >= 3 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
              <AlertTriangle className="h-3 w-3" />
              {contact?.noAnswerStreak}x không nghe
            </span>
          )}

          {groupSuggestionCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
              <ArrowLeftRight className="h-3 w-3" />
              {groupSuggestionCount} gợi ý đối tác
            </span>
          )}

          <span className="text-xs text-slate-500">
            • <strong className="text-slate-800">{group.stats.total}</strong> căn (
            <span className="text-emerald-700">{group.stats.available} trống</span>
            {group.stats.unconfirmed > 0 && (
              <>, <span className="text-amber-700">{group.stats.unconfirmed} cần XN</span></>
            )}
            {group.stats.rented > 0 && <>, {group.stats.rented} hết</>})
            {group.districts.length > 0 && <> · {group.districts.join(", ")}</>}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {contact?.lastCalledAt && (
            <span className="hidden text-[11px] text-slate-500 xl:inline">
              {formatDateTimeShort(contact.lastCalledAt)} ·{" "}
              {contact.lastCalledByName || "Admin"} ({contact.totalCalls})
            </span>
          )}

          {isClaimedToday ? (
            <button
              type="button"
              disabled={isGroupBusy || claimedByOther}
              onClick={() => onToggleClaim(group, false)}
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium",
                claimedByOther
                  ? "cursor-not-allowed border-rose-200 bg-rose-50 text-rose-700"
                  : "border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50",
              )}
            >
              <Lock className="h-3 w-3" />
              {claimedByOther ? contact?.claimedByName : "Đang giữ"}
            </button>
          ) : (
            <button
              type="button"
              disabled={isGroupBusy}
              onClick={() => onToggleClaim(group, true)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              <LockOpen className="h-3 w-3" />
              Nhận gọi
            </button>
          )}
        </div>
      </div>

      {/* Compact Call Dispositions + Note + Bulk Bar */}
      <div className="space-y-2 border-b border-slate-100 bg-white px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-slate-400">
            Gọi xong:
          </span>
          {TELESALE_DISPOSITIONS.filter((d) => d.value !== "uncalled").map(
            (disp) => {
              const isActive =
                group.calledToday && contact?.lastDisposition === disp.value;
              return (
                <button
                  key={disp.value}
                  type="button"
                  disabled={isGroupBusy}
                  onClick={() => {
                    if (disp.value === "callback_scheduled") {
                      setShowCallbackPicker((prev) => !prev);
                      return;
                    }
                    setShowCallbackPicker(false);
                    void onLogCall({
                      group,
                      disposition: disp.value,
                      note: noteDraft,
                    });
                  }}
                  className={cn(
                    "inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors disabled:opacity-50",
                    isActive
                      ? disp.activeClass
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950",
                  )}
                >
                  {isActive && <Check className="h-3 w-3" />}
                  {disp.shortLabel}
                </button>
              );
            },
          )}

          <div className="ml-auto flex flex-wrap items-center gap-1">
            <span className="text-[11px] text-slate-400">Cả nhóm:</span>
            <button
              type="button"
              disabled={isGroupBusy}
              onClick={() =>
                onUpdateApartments({
                  apartmentIds: group.apartments.map((a) => a.id),
                  action: "available",
                  group,
                })
              }
              className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-emerald-700 hover:border-emerald-300 hover:bg-emerald-50"
            >
              Trống
            </button>
            <button
              type="button"
              disabled={isGroupBusy}
              onClick={() =>
                onUpdateApartments({
                  apartmentIds: group.apartments.map((a) => a.id),
                  action: "unconfirmed",
                  group,
                })
              }
              className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-amber-700 hover:border-amber-300 hover:bg-amber-50"
            >
              Xác nhận
            </button>
            <button
              type="button"
              disabled={isGroupBusy}
              onClick={() =>
                onUpdateApartments({
                  apartmentIds: group.apartments.map((a) => a.id),
                  action: "rented",
                  group,
                })
              }
              className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
            >
              Hết
            </button>
          </div>
        </div>

        {showCallbackPicker && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs">
            <span className="font-semibold text-sky-900">Hẹn gọi lại:</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-6 bg-white px-2 text-xs"
              onClick={() => {
                setShowCallbackPicker(false);
                void onLogCall({
                  group,
                  disposition: "callback_scheduled",
                  note: noteDraft,
                  nextCallbackAt: presetCallbackIso("2h"),
                });
              }}
            >
              +2 giờ
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-6 bg-white px-2 text-xs"
              onClick={() => {
                setShowCallbackPicker(false);
                void onLogCall({
                  group,
                  disposition: "callback_scheduled",
                  note: noteDraft,
                  nextCallbackAt: presetCallbackIso("afternoon"),
                });
              }}
            >
              Chiều 15:00
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-6 bg-white px-2 text-xs"
              onClick={() => {
                setShowCallbackPicker(false);
                void onLogCall({
                  group,
                  disposition: "callback_scheduled",
                  note: noteDraft,
                  nextCallbackAt: presetCallbackIso("tomorrow_morning"),
                });
              }}
            >
              Sáng mai 09:00
            </Button>
            <div className="flex items-center gap-1">
              <input
                type="datetime-local"
                value={customCallbackLocal}
                onChange={(e) => setCustomCallbackLocal(e.target.value)}
                className="h-6 rounded border border-sky-200 bg-white px-2 text-xs"
              />
              <Button
                type="button"
                size="sm"
                className="h-6 bg-sky-600 px-2 text-xs text-white hover:bg-sky-700"
                disabled={!customCallbackLocal}
                onClick={() => {
                  const iso = new Date(customCallbackLocal).toISOString();
                  setShowCallbackPicker(false);
                  void onLogCall({
                    group,
                    disposition: "callback_scheduled",
                    note: noteDraft,
                    nextCallbackAt: iso,
                  });
                }}
              >
                Lưu
              </Button>
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                void onSaveNote(group, noteDraft);
              }
            }}
            placeholder="Ghi chú chủ nhà..."
            className="h-7 flex-1 rounded-md border border-slate-200 bg-slate-50/70 px-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-slate-400 focus:bg-white focus:outline-none"
          />
          <button
            type="button"
            disabled={
              busyKey === `note:${group.groupKey}` ||
              noteDraft.trim() === (contact?.note || "").trim()
            }
            onClick={() => onSaveNote(group, noteDraft)}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            {busyKey === `note:${group.groupKey}` ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Save className="h-3 w-3" />
            )}
            Lưu
          </button>
        </div>
      </div>

      {/* Apartments Table Sub-grouped by Identical sourceCode */}
      <div className="divide-y divide-slate-100">
        {visibleBuckets.map((bucket) => (
          <div key={`${group.groupKey}-${bucket.sourceCode}`}>
            {/* Compact SourceCode Divider */}
            <div className="flex items-center justify-between gap-2 bg-slate-50/70 px-4 py-1 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-bold text-slate-800">
                  {bucket.sourceCode}
                </span>
                <span className="text-[11px] text-slate-500">
                  ({bucket.totalInBucket} căn)
                </span>
              </div>

              {bucket.totalInBucket > 1 && (
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    disabled={isGroupBusy}
                    onClick={() =>
                      onUpdateApartments({
                        apartmentIds: bucket.allIdsInBucket,
                        action: "push_available",
                        group,
                      })
                    }
                    className="font-medium text-emerald-700 hover:underline"
                  >
                    Push cả mã
                  </button>
                  <span className="text-slate-300">|</span>
                  <button
                    type="button"
                    disabled={isGroupBusy}
                    onClick={() =>
                      onUpdateApartments({
                        apartmentIds: bucket.allIdsInBucket,
                        action: "rented",
                        group,
                      })
                    }
                    className="font-medium text-slate-500 hover:text-slate-800 hover:underline"
                  >
                    Hết cả mã
                  </button>
                </div>
              )}
            </div>

            <div className="divide-y divide-slate-100">
              {bucket.apartments.map((apt) => {
                const avail = AVAILABILITY_META[apt.availabilityState];
                const catMeta = getApartmentCategoryMeta(apt.category);
                const publicCode = getPublicListingCode(apt.id, apt.publicNumber);
                const isRowBusy = busyKey === `apt:${apt.id}`;
                const isEditingPrice = editingPriceId === apt.id;
                const suggestion = suggestionsByApartmentId[apt.id];
                const isSuggestionBusy =
                  suggestion && busyKey === `rem:${suggestion.id}`;

                return (
                  <div key={apt.id} className="transition-colors hover:bg-slate-50/60">
                    <div className="flex flex-col gap-2 px-4 py-2 lg:flex-row lg:items-center lg:justify-between">
                      {/* Left: Scannable Single/Two-line Summary */}
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                        <span className="font-mono text-[11px] font-semibold text-slate-500">
                          {publicCode}
                        </span>
                        <span className="truncate font-semibold text-slate-900">
                          {apt.address || apt.title}
                        </span>
                        <span className="text-slate-500">
                          {catMeta.shortLabel} · {getRoomLabel(apt.roomType)} ·{" "}
                          {apt.area}m² · {apt.district}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 font-medium",
                            avail.textClass,
                          )}
                        >
                          <span
                            className={cn(
                              "h-1.5 w-1.5 rounded-full",
                              avail.dotClass,
                            )}
                          />
                          {avail.label}
                          {apt.daysSinceCheck !== null
                            ? ` (${apt.daysSinceCheck}ng)`
                            : ""}
                        </span>
                      </div>

                      {/* Right: Price + Quick Actions */}
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {isEditingPrice ? (
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="0.1"
                              min="0.1"
                              value={priceDraft}
                              onChange={(e) => setPriceDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  void handleSaveInlinePrice(apt);
                                } else if (e.key === "Escape") {
                                  setEditingPriceId(null);
                                }
                              }}
                              className="h-7 w-16 rounded border border-slate-300 bg-white px-1.5 text-xs font-semibold"
                              autoFocus
                            />
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => handleSaveInlinePrice(apt)}
                              className="inline-flex h-7 items-center rounded bg-slate-900 px-1.5 text-xs text-white"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPriceId(null)}
                              className="inline-flex h-7 items-center rounded border border-slate-200 bg-white px-1.5 text-xs text-slate-500"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPriceId(apt.id);
                              setPriceDraft(String(apt.price || ""));
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-xs font-bold text-slate-900 hover:bg-slate-50"
                            title="Bấm sửa giá"
                          >
                            {apt.price} tr
                            <Pencil className="h-2.5 w-2.5 text-slate-400" />
                          </button>
                        )}

                        {onUpdateExpectedDate && (
                          <label
                            title="Dự kiến ngày trống (mốc 20 ngày còn trống sẽ tự tính từ ngày này)"
                            className={cn(
                              "inline-flex h-7 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium",
                              apt.expectedAvailableDate
                                ? "border-sky-300 bg-sky-50 text-sky-900"
                                : "border-slate-200 bg-white text-slate-500",
                            )}
                          >
                            <span className="hidden sm:inline text-[10px] font-semibold">
                              DK:
                            </span>
                            <input
                              type="date"
                              value={apt.expectedAvailableDate || ""}
                              disabled={isRowBusy}
                              onChange={(e) =>
                                void onUpdateExpectedDate({
                                  apartmentId: apt.id,
                                  expectedAvailableDate: e.target.value,
                                  group,
                                })
                              }
                              className="h-5 w-[108px] bg-transparent text-[11px] font-medium outline-none cursor-pointer"
                            />
                            {apt.expectedAvailableDate && (
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() =>
                                  void onUpdateExpectedDate({
                                    apartmentId: apt.id,
                                    expectedAvailableDate: "",
                                    group,
                                  })
                                }
                                title="Xoá ngày dự kiến trống"
                                className="text-sky-600 hover:text-rose-600"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </label>
                        )}

                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() =>
                            onUpdateApartments({
                              apartmentIds: [apt.id],
                              action: "push_available",
                              group,
                            })
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                          title="Push lên đầu & Còn trống + Gửi gợi ý đối tác"
                        >
                          <ArrowUpCircle className="h-3 w-3" />
                          Push
                        </button>

                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() =>
                            onUpdateApartments({
                              apartmentIds: [apt.id],
                              action: "available",
                              group,
                            })
                          }
                          className={cn(
                            "inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium disabled:opacity-50",
                            apt.availabilityState === "available"
                              ? "border-emerald-500 bg-emerald-50 font-semibold text-emerald-700"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                          )}
                        >
                          Trống
                        </button>

                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() =>
                            onUpdateApartments({
                              apartmentIds: [apt.id],
                              action: "unconfirmed",
                              group,
                            })
                          }
                          className={cn(
                            "inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium disabled:opacity-50",
                            apt.availabilityState === "unconfirmed"
                              ? "border-amber-500 bg-amber-50 font-semibold text-amber-800"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                          )}
                        >
                          Xác nhận
                        </button>

                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() =>
                            onUpdateApartments({
                              apartmentIds: [apt.id],
                              action: "rented",
                              group,
                            })
                          }
                          className={cn(
                            "inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium disabled:opacity-50",
                            apt.availabilityState === "rented"
                              ? "border-slate-500 bg-slate-200 font-semibold text-slate-800"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                          )}
                        >
                          Hết
                        </button>

                        <Link
                          href={`/${ADMIN_PATH}/apartments/${apt.id}/edit`}
                          target="_blank"
                          className="inline-flex h-7 items-center rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                          title="Mở trang sửa chi tiết"
                        >
                          <Pencil className="h-3 w-3" />
                        </Link>
                        <Link
                          href={`/apartments/${apt.id}`}
                          target="_blank"
                          className="inline-flex h-7 items-center rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                          title="Xem trên website"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>

                    {/* Inline Partner Suggestion Strip */}
                    {suggestion && (
                      <div className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs">
                        <div className="flex items-center gap-1.5 text-sky-900">
                          <ArrowLeftRight className="h-3.5 w-3.5 text-sky-600" />
                          <span className="font-semibold">
                            {describePartnerSuggestion(suggestion)}
                          </span>
                          <span className="text-sky-700">
                            ({suggestion.originSiteId})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(isSuggestionBusy)}
                            onClick={() =>
                              onResolveSuggestion({
                                suggestion,
                                decision:
                                  suggestion.suggestedPush ||
                                  suggestion.action === "push"
                                    ? "apply_push"
                                    : "apply_status",
                              })
                            }
                            className="inline-flex h-6 items-center gap-1 rounded bg-sky-600 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                          >
                            {isSuggestionBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                            {suggestion.action === "price_change"
                              ? "Áp dụng giá"
                              : suggestion.suggestedPush ||
                                  suggestion.action === "push"
                                ? "Push theo"
                                : "Áp dụng"}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(isSuggestionBusy)}
                            onClick={() =>
                              onResolveSuggestion({
                                suggestion,
                                decision: "dismiss",
                              })
                            }
                            className="inline-flex h-6 items-center rounded border border-sky-200 bg-white px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            Bỏ qua
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Expand/Collapse toggle for large portfolios */}
      {group.apartments.length > UNIT_PREVIEW_LIMIT && (
        <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-1.5 text-center">
          <button
            type="button"
            onClick={() => setShowAllUnits((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            {showAllUnits ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                Thu gọn ({group.apartments.length} căn)
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                Xem thêm {group.apartments.length - UNIT_PREVIEW_LIMIT} căn
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}

const TelesaleGroupCard = memo(TelesaleGroupCardInner);
export default TelesaleGroupCard;
