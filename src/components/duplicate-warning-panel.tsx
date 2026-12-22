"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpToLine,
  CheckCircle2,
  Columns2,
  ExternalLink,
  Loader2,
  Pencil,
  Phone,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import DuplicateQuickCompareModal, {
  type AddressOverride,
  type DuplicateCompareCandidate,
  type DuplicateCompareExtraMeta,
} from "@/components/duplicate-quick-compare-modal";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { auth } from "@/firebase";
import { revalidateApartmentCacheAction } from "@/app/actions";
import { buildApartmentPath } from "@/lib/apartment-url";

async function revalidateCacheWithAuth(
  apartmentId: string,
  context: string,
  scope: "public_listing" | "pii_only" = "public_listing",
) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    console.warn(`revalidateApartmentCacheAction (${context}) skipped: missing auth token`);
    return;
  }
  await revalidateApartmentCacheAction(token, apartmentId, { scope }).catch(
    (err) => {
      console.warn(`revalidateApartmentCacheAction (${context}):`, err);
    },
  );
}
import {
  notifyPartnerStatusChangeClient,
  pushApartmentClient,
  syncDuplicateApartmentQuickClient,
} from "@/lib/apartments-write-client";
import {
  patchAdminBroadCacheItem,
  removeAdminBroadCacheItem,
} from "@/lib/admin-apartments-client";
import {
  normalizePhoneListString,
  validatePhoneListString,
} from "@/lib/phone-list";
import { ADMIN_PATH, ROOM_TYPES } from "@/lib/constants";
import { getPublicListingCode } from "@/lib/source-code";
import type {
  DuplicateCandidateInput,
  DuplicateMatchItem,
} from "@/lib/apartment-duplicate";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface DuplicateWarningPanelProps {
  title?: string;
  address?: string;
  district?: string;
  sourceCode?: string;
  roomType?: string;
  category?: string;
  price?: number | string;
  area?: number | string;
  landlordPhoneNumber?: string;
  candidateImages?: string[];
  candidateDetails?: string;
  candidateRoomName?: string;
  candidatePostedAt?: string;
  candidateLabel?: string;
  candidateMeta?: DuplicateCompareExtraMeta;
  onDismissDraftAndNext?: () => void;
  excludeId?: string;
  initialMatches?: DuplicateMatchItem[];
  debounceMs?: number;
  showStatusBar?: boolean;
  headerExtra?: ReactNode;
  className?: string;
}

const ROOM_TYPE_LABEL_MAP = new Map<string, string>(
  ROOM_TYPES.map((item) => [item.value, item.label]),
);

export function hasEnoughDuplicateInput(input: DuplicateCandidateInput): boolean {
  const numericPrice = Number(input.price);
  const numericArea = Number(input.area);
  const hasUnitSpecs =
    (Number.isFinite(numericPrice) && numericPrice > 0) ||
    (Number.isFinite(numericArea) && numericArea > 0);

  return (
    hasUnitSpecs &&
    ((input.sourceCode || "").trim().length >= 3 ||
      ((input.district || "").trim().length >= 2 &&
        ((input.title || "").trim().length >= 4 ||
          (input.address || "").trim().length >= 4)))
  );
}

/** Gọi API kiểm tra trùng căn hộ 1 lần (dùng chung cho nút Lưu và modal duyệt tin). */
export async function checkApartmentDuplicates(
  token: string,
  input: DuplicateCandidateInput,
  signal?: AbortSignal,
): Promise<DuplicateMatchItem[]> {
  if (!hasEnoughDuplicateInput(input)) return [];

  const res = await fetch("/api/apartments/check-duplicate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      title: (input.title || "").trim(),
      address: (input.address || "").trim(),
      district: (input.district || "").trim(),
      sourceCode: (input.sourceCode || "").trim(),
      roomType: (input.roomType || "").trim(),
      category: (input.category || "").trim(),
      price: input.price ?? "",
      area: input.area ?? "",
      excludeId: (input.excludeId || "").trim(),
    }),
    signal,
  });

  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.matches) ? data.matches : [];
}

function normalizePhoneDigitsSet(raw?: string): string {
  if (!raw) return "";
  const list = raw
    .split(/[,;\n/|]+/)
    .map((part) => {
      let d = part.replace(/\D/g, "");
      if (d.startsWith("84") && d.length >= 10 && d.length <= 12) {
        d = `0${d.slice(2)}`;
      }
      return d;
    })
    .filter((d) => d.length >= 8);
  return Array.from(new Set(list)).sort().join(",");
}

function DuplicateMatchCard({
  match,
  isAdmin,
  candidatePhone = "",
  externalDeleted = false,
  externalPushed = false,
  externalPhone,
  externalAddress,
  onCompare,
  onDeleted,
  onPushed,
  onPhoneUpdated,
}: {
  match: DuplicateMatchItem;
  isAdmin: boolean;
  candidatePhone?: string;
  externalDeleted?: boolean;
  externalPushed?: boolean;
  externalPhone?: string;
  externalAddress?: AddressOverride;
  onCompare?: (matchId: string) => void;
  onDeleted?: (id: string) => void;
  onPushed?: (id: string) => void;
  onPhoneUpdated?: (id: string, phone: string) => void;
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [pushing, setPushing] = useState(false);
  const [pushed, setPushed] = useState(false);
  const [currentPhone, setCurrentPhone] = useState(
    (match.landlordPhoneNumber || "").trim(),
  );
  const [savingPhone, setSavingPhone] = useState(false);
  const [phoneSynced, setPhoneSynced] = useState(false);
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState("");
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);

  useEffect(() => {
    setPushing(false);
    setPushed(false);
    setCurrentPhone((match.landlordPhoneNumber || "").trim());
    setSavingPhone(false);
    setPhoneSynced(false);
    setEditingPhone(false);
    setPhoneDraft("");
    setConfirmDeleteOpen(false);
    setDeleting(false);
    setDeleted(false);
  }, [match.id, match.landlordPhoneNumber]);

  useEffect(() => {
    if (externalDeleted) setDeleted(true);
  }, [externalDeleted]);

  useEffect(() => {
    if (externalPushed) setPushed(true);
  }, [externalPushed]);

  useEffect(() => {
    if (typeof externalPhone === "string" && externalPhone.trim()) {
      setCurrentPhone(externalPhone.trim());
      setPhoneSynced(true);
    }
  }, [externalPhone]);

  const cleanCandidatePhone = (
    normalizePhoneListString(candidatePhone) || candidatePhone
  ).trim();
  const hasPhoneDiff =
    isAdmin &&
    Boolean(cleanCandidatePhone) &&
    normalizePhoneDigitsSet(currentPhone) !==
      normalizePhoneDigitsSet(cleanCandidatePhone);

  const rawCode = getPublicListingCode(match.id, match.publicNumber);
  const publicCode =
    rawCode && rawCode !== "Chưa cấp mã"
      ? rawCode
      : `HR-${match.id.slice(0, 6).toUpperCase()}`;

  const codeLabel = match.sourceCode
    ? `${match.sourceCode} (${publicCode})`
    : publicCode;

  const canQuickPush = isAdmin && match.submissionStatus !== "pending";

  const handleQuickPush = async () => {
    if (!canQuickPush || pushing || pushed || savingPhone || deleting || deleted)
      return;
    setPushing(true);
    try {
      const res = await pushApartmentClient(match.id);
      if ("error" in res && res.error) {
        toast({
          variant: "destructive",
          title: "Không thể push căn lên đầu",
          description: res.error,
        });
        return;
      }
      await revalidateCacheWithAuth(match.id, "push");
      void notifyPartnerStatusChangeClient({
        apartmentIds: [match.id],
        action: "push",
        nextState: "available",
      });
      setPushed(true);
      onPushed?.(match.id);
      toast({
        title: `Đã push ${codeLabel} lên đầu`,
        description:
          "Trạng thái đã chuyển sang Còn trống (làm mới hạn 20 ngày).",
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi khi push căn lên đầu",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setPushing(false);
    }
  };

  const handleQuickUpdatePhone = async (
    nextRawPhone: string,
    options?: { alsoPush?: boolean },
  ) => {
    if (!isAdmin || savingPhone || pushing || deleting || deleted) return;
    const checked = validatePhoneListString(nextRawPhone, {
      allowEmpty: false,
    });
    if (!checked.valid || !checked.normalized) {
      toast({
        variant: "destructive",
        title: "Số điện thoại chưa hợp lệ",
        description:
          checked.error || "Vui lòng nhập SĐT hợp lệ (8-15 chữ số, ngăn cách bởi dấu phẩy).",
      });
      return;
    }
    const normalized = checked.normalized;
    const alsoPush = Boolean(options?.alsoPush && canQuickPush);
    setSavingPhone(true);
    if (alsoPush) setPushing(true);
    try {
      const res = await syncDuplicateApartmentQuickClient(match.id, {
        landlordPhoneNumber: normalized,
        pushToTop: alsoPush,
      });
      if ("error" in res && res.error) {
        toast({
          variant: "destructive",
          title: "Không thể cập nhật SĐT",
          description: res.error,
        });
        return;
      }
      patchAdminBroadCacheItem(match.id, {
        landlordPhoneNumber: normalized,
        ...(alsoPush ? { status: "available", manualUnconfirmed: false } : {}),
      });
      await revalidateCacheWithAuth(
        match.id,
        "phone",
        alsoPush ? "public_listing" : "pii_only",
      );
      setCurrentPhone(normalized);
      setPhoneSynced(true);
      onPhoneUpdated?.(match.id, normalized);
      setEditingPhone(false);
      if (alsoPush) {
        void notifyPartnerStatusChangeClient({
          apartmentIds: [match.id],
          action: "push",
          nextState: "available",
        });
        setPushed(true);
        onPushed?.(match.id);
      }
      toast({
        title: alsoPush
          ? `Đã push & cập nhật SĐT ${codeLabel}`
          : `Đã cập nhật SĐT ${codeLabel}`,
        description: `Số liên hệ hiển thị → ${normalized}${alsoPush ? " · Làm mới hạn 20 ngày" : ""}.`,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi khi cập nhật SĐT",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSavingPhone(false);
      if (alsoPush) setPushing(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!isAdmin || !user || deleting || deleted) return;
    setDeleting(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/apartments/${encodeURIComponent(match.id)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Không thể xóa căn hộ cũ.");
      }
      removeAdminBroadCacheItem(match.id);
      setDeleted(true);
      setConfirmDeleteOpen(false);
      onDeleted?.(match.id);
      const deletedImgs = Number(data.deletedImages || 0);
      const remainPart =
        typeof data.remainingQuota === "number"
          ? ` · Còn ${data.remainingQuota} lượt xóa/giờ`
          : "";
      toast({
        title: `Đã xóa vĩnh viễn ${codeLabel}`,
        description: `${deletedImgs > 0 ? `Đã dọn ${deletedImgs} ảnh Storage` : "Đã gỡ khỏi Database & landlordContacts"}${remainPart}.`,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Xóa căn cũ thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <div
        className={cn(
          "flex flex-col gap-2.5 rounded-xl border bg-white p-3 shadow-xs transition-opacity",
          deleted ? "border-stone-200 bg-stone-50 opacity-70" : "border-stone-200",
        )}
      >
      <div className="flex items-start gap-3 min-w-0">
        {onCompare && !deleted ? (
          <button
            type="button"
            onClick={() => onCompare(match.id)}
            title="Bấm để so sánh nhanh ảnh 2 căn"
            className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-100 transition-all hover:border-indigo-500 hover:ring-2 hover:ring-indigo-400/40"
          >
            {match.imageUrl ? (
              <img
                src={match.imageUrl}
                alt={match.title}
                className="h-full w-full object-cover transition-transform group-hover:scale-105"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-stone-400">
                <Columns2 className="h-4 w-4" />
              </span>
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100">
              <Columns2 className="h-4 w-4" />
            </span>
          </button>
        ) : (
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-stone-100 border border-stone-200">
            {match.imageUrl ? (
              <img
                src={match.imageUrl}
                alt={match.title}
                className="h-full w-full object-cover"
              />
            ) : null}
          </div>
        )}
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                match.confidence === "high"
                  ? "bg-rose-600 text-white"
                  : "bg-amber-500 text-white",
              )}
            >
              {match.confidence === "high" ? "Trùng cao" : "Nghi trùng"}
            </span>
            {match.sourceCode && (
              <span className="rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                Mã: {match.sourceCode}
              </span>
            )}
            <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-700">
              {publicCode}
            </span>
            {match.submissionStatus === "pending" && (
              <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                Đang chờ duyệt
              </span>
            )}
          </div>
          <p className="truncate text-xs sm:text-sm font-bold text-stone-900">
            {externalAddress?.title || match.title}
          </p>
          <p className="text-[11px] text-stone-600">
            {match.district}
            {match.roomType
              ? ` · ${ROOM_TYPE_LABEL_MAP.get(match.roomType) || match.roomType}`
              : ""}{" "}
            · <strong className="text-stone-900">{match.price} tr</strong> ·{" "}
            {match.area}m²
            {(() => {
              const shownTitle = externalAddress?.title || match.title;
              const shownAddr = externalAddress?.address || match.address;
              return shownAddr && shownAddr !== shownTitle
                ? ` · ĐC: ${shownAddr}`
                : "";
            })()}
          </p>
          <p className="text-[11px] font-medium text-rose-700">
            Lý do: {match.reasons.join(" · ")}
          </p>
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
              <span className="inline-flex items-center gap-1 font-medium text-stone-500">
                <Phone className="h-3 w-3" />
                SĐT căn cũ:
              </span>
              {hasPhoneDiff ? (
                <>
                  <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-stone-500 line-through">
                    {currentPhone || "(Trống)"}
                  </span>
                  <span className="text-stone-400">→</span>
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono font-semibold text-emerald-800">
                    {cleanCandidatePhone}
                  </span>
                </>
              ) : (
                <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono font-medium text-stone-800">
                  {currentPhone || "(Trống)"}
                </span>
              )}
              {phoneSynced && !hasPhoneDiff && (
                <span className="font-semibold text-emerald-700">✓ Đã lưu</span>
              )}
            </div>
          )}
        </div>
      </div>

      {isAdmin && !deleted && editingPhone && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 p-2">
          <input
            type="text"
            value={phoneDraft}
            onChange={(e) => setPhoneDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleQuickUpdatePhone(phoneDraft);
              } else if (e.key === "Escape") {
                setEditingPhone(false);
              }
            }}
            placeholder="Nhập SĐT mới (nhiều số cách dấu phẩy)"
            className="h-8 min-w-[210px] flex-1 rounded-md border border-blue-300 bg-white px-2.5 font-mono text-xs text-stone-900 focus:border-blue-500 focus:outline-none"
            autoFocus
            disabled={savingPhone}
          />
          <button
            type="button"
            disabled={savingPhone || !phoneDraft.trim()}
            onClick={() => void handleQuickUpdatePhone(phoneDraft)}
            className="inline-flex h-8 items-center gap-1 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {savingPhone ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3 w-3" />
            )}
            Lưu SĐT
          </button>
          <button
            type="button"
            disabled={savingPhone}
            onClick={() => setEditingPhone(false)}
            className="inline-flex h-8 items-center rounded-md border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
          >
            Hủy
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-100 pt-2">
        {deleted ? (
          <span className="inline-flex h-7 items-center gap-1 rounded-lg border border-stone-300 bg-stone-100 px-2.5 text-xs font-semibold text-stone-600">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            Đã xóa vĩnh viễn
          </span>
        ) : (
          <>
            {onCompare && (
              <button
                type="button"
                onClick={() => onCompare(match.id)}
                title="Mở bảng so sánh nhanh toàn bộ ảnh 2 căn cạnh nhau"
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 text-xs font-semibold text-indigo-800 transition-colors hover:bg-indigo-600 hover:text-white"
              >
                <Columns2 className="h-3 w-3" /> So sánh ảnh
              </button>
            )}
            <Link
              href={buildApartmentPath({
                id: match.id,
                title: match.title,
                district: match.district,
                publicNumber: match.publicNumber,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              Xem web <ExternalLink className="h-3 w-3" />
            </Link>
            {isAdmin && (
              <Link
                href={`/${ADMIN_PATH}/apartments/${match.id}/edit`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-stone-900 px-2.5 text-xs font-semibold text-white hover:bg-[#cda533] hover:text-stone-950"
              >
                <Pencil className="h-3 w-3" /> Sửa
              </Link>
            )}
            {isAdmin && hasPhoneDiff && (
              <button
                type="button"
                disabled={savingPhone || pushing || deleting}
                onClick={() => void handleQuickUpdatePhone(cleanCandidatePhone)}
                title={`Đổi SĐT hiển thị căn cũ thành ${cleanCandidatePhone}`}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-600 hover:text-white disabled:opacity-60"
              >
                {savingPhone && !pushing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Phone className="h-3 w-3" />
                )}
                Cập nhật SĐT
              </button>
            )}
            {isAdmin && hasPhoneDiff && canQuickPush && !pushed && (
              <button
                type="button"
                disabled={savingPhone || pushing || deleting}
                onClick={() =>
                  void handleQuickUpdatePhone(cleanCandidatePhone, {
                    alsoPush: true,
                  })
                }
                title={`Đẩy căn cũ lên đầu + cập nhật SĐT thành ${cleanCandidatePhone}`}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
              >
                {savingPhone && pushing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <ArrowUpToLine className="h-3 w-3" />
                )}
                Push + Sửa SĐT
              </button>
            )}
            {isAdmin && !editingPhone && (
              <button
                type="button"
                disabled={savingPhone || pushing || deleting}
                onClick={() => {
                  setConfirmDeleteOpen(false);
                  setPhoneDraft(cleanCandidatePhone || currentPhone);
                  setEditingPhone(true);
                }}
                title="Tự nhập / chỉnh nhanh SĐT hiển thị cho căn cũ"
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-600 hover:text-white disabled:opacity-60"
              >
                <Phone className="h-3 w-3" />
                {hasPhoneDiff ? "Nhập số khác" : "Sửa SĐT"}
              </button>
            )}
            {canQuickPush && (
              <button
                type="button"
                disabled={pushing || pushed || savingPhone || deleting}
                onClick={() => void handleQuickPush()}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                  pushed
                    ? "border-emerald-300 bg-emerald-50 text-emerald-700 cursor-default"
                    : "border-[#cda533] bg-[#fdf8e8] text-[#8a6a12] hover:bg-[#cda533] hover:text-white disabled:opacity-60",
                )}
              >
                {pushing && !savingPhone ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : pushed ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <ArrowUpToLine className="h-3 w-3" />
                )}
                {pushing && !savingPhone
                  ? "Đang push..."
                  : pushed
                    ? "Đã push"
                    : "Push lên đầu"}
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                disabled={deleting || pushing || savingPhone}
                onClick={() => {
                  setEditingPhone(false);
                  setConfirmDeleteOpen((v) => !v);
                }}
                className={cn(
                  "ml-auto inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-60",
                  confirmDeleteOpen
                    ? "border-rose-600 bg-rose-600 text-white"
                    : "border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-600 hover:bg-rose-600 hover:text-white",
                )}
                title="Xóa vĩnh viễn căn hộ cũ này (kèm ảnh Storage & landlordContacts)"
              >
                {deleting ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Trash2 className="h-3 w-3" />
                )}
                Xóa
              </button>
            )}
          </>
        )}
      </div>

      {isAdmin && !deleted && confirmDeleteOpen && (
        <div
          role="alertdialog"
          aria-label={`Xác nhận xóa ${codeLabel}`}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-950"
        >
          <div className="min-w-0 space-y-0.5">
            <p className="font-bold text-rose-900">
              Xóa vĩnh viễn <span className="font-mono">{codeLabel}</span>?
            </p>
            <p className="text-[11px] text-rose-800">
              Xóa sạch tin đăng, <strong>toàn bộ ảnh Storage</strong> &amp;{" "}
              <code className="rounded bg-white/80 px-1 py-0.5 text-[10px]">
                landlordContacts
              </code>
              . Không thể hoàn tác.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setConfirmDeleteOpen(false)}
              className="inline-flex h-7 items-center rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {deleting ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Trash2 className="h-3 w-3" />
              )}
              {deleting ? "Đang xóa..." : "Xác nhận xóa"}
            </button>
          </div>
        </div>
      )}
    </div>
    </>
  );
}

interface DuplicateConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  matches: DuplicateMatchItem[];
  candidateSummary?: {
    title?: string;
    address?: string;
    district?: string;
    roomType?: string;
    price?: number | string;
    area?: number | string;
    sourceCode?: string;
    landlordPhoneNumber?: string;
    imageUrls?: string[];
    details?: string;
  } & DuplicateCompareExtraMeta;
  isAdmin: boolean;
  isSaving?: boolean;
  confirmLabel?: string;
  onConfirmSave: () => void;
}

/** Tab/Hộp thoại hiển thị các căn hộ nghi trùng khi bấm Lưu (chỉ hiện khi phát hiện trùng). */
export function DuplicateConfirmDialog({
  open,
  onOpenChange,
  matches,
  candidateSummary,
  isAdmin,
  isSaving = false,
  confirmLabel = "Vẫn tiếp tục lưu",
  onConfirmSave,
}: DuplicateConfirmDialogProps) {
  const [activeTab, setActiveTab] = useState<"all" | "high" | "medium">("all");
  const [compareMatchId, setCompareMatchId] = useState<string | null>(null);
  const [syncedDeleted, setSyncedDeleted] = useState<Set<string>>(new Set());
  const [syncedPushed, setSyncedPushed] = useState<Set<string>>(new Set());
  const [syncedPhones, setSyncedPhones] = useState<Record<string, string>>({});
  const [syncedAddresses, setSyncedAddresses] = useState<
    Record<string, AddressOverride>
  >({});

  useEffect(() => {
    if (open) {
      setActiveTab("all");
      setCompareMatchId(null);
      setSyncedDeleted(new Set());
      setSyncedPushed(new Set());
      setSyncedPhones({});
      setSyncedAddresses({});
    }
  }, [open, matches]);

  const compareCandidate = useMemo<DuplicateCompareCandidate>(
    () => ({
      label: "Căn chuẩn bị lưu",
      title: candidateSummary?.title,
      address: candidateSummary?.address,
      district: candidateSummary?.district,
      roomType: candidateSummary?.roomType,
      price: candidateSummary?.price,
      area: candidateSummary?.area,
      sourceCode: candidateSummary?.sourceCode,
      landlordPhoneNumber: candidateSummary?.landlordPhoneNumber,
      imageUrls: candidateSummary?.imageUrls,
      details: candidateSummary?.details,
      commission: candidateSummary?.commission,
      electricityFee: candidateSummary?.electricityFee,
      waterFee: candidateSummary?.waterFee,
      internetFee: candidateSummary?.internetFee,
      serviceFees: candidateSummary?.serviceFees,
      deposit: candidateSummary?.deposit,
      minimumLease: candidateSummary?.minimumLease,
    }),
    [candidateSummary],
  );

  const highMatches = useMemo(
    () => matches.filter((m) => m.confidence === "high"),
    [matches],
  );
  const mediumMatches = useMemo(
    () => matches.filter((m) => m.confidence === "medium"),
    [matches],
  );

  const visibleMatches = useMemo(() => {
    if (activeTab === "high") return highMatches;
    if (activeTab === "medium") return mediumMatches;
    return matches;
  }, [activeTab, highMatches, mediumMatches, matches]);

  const hasHigh = highMatches.length > 0;
  const showFilterTabs = highMatches.length > 0 && mediumMatches.length > 0;

  return (
    <>
    <Dialog
      open={open && !compareMatchId}
      onOpenChange={(nextOpen) => {
        if (isSaving || compareMatchId) return;
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col gap-0 overflow-hidden bg-white p-0">
        <DialogHeader
          className={cn(
            "border-b px-5 py-4 text-left",
            hasHigh ? "border-rose-200 bg-rose-50/70" : "border-amber-200 bg-amber-50/70",
          )}
        >
          <div className="flex items-start gap-2.5 pr-6">
            {hasHigh ? (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            ) : (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            )}
            <div className="min-w-0 space-y-1">
              <DialogTitle
                className={cn(
                  "text-base font-bold leading-snug",
                  hasHigh ? "text-rose-950" : "text-amber-950",
                )}
              >
                {hasHigh
                  ? `Phát hiện ${matches.length} căn hộ nghi trùng trong kho`
                  : `Có ${matches.length} căn hộ tương đồng trong kho`}
              </DialogTitle>
              <DialogDescription className="text-xs text-stone-600">
                Đối chiếu nhanh bên dưới trước khi lưu để tránh đăng trùng tin. Bạn có thể mở xem web, sửa căn cũ, push nhanh lên đầu, xóa vĩnh viễn căn cũ hoặc tiếp tục lưu căn mới.
              </DialogDescription>
            </div>
          </div>

          {candidateSummary?.title && (
            <div className="mt-3 rounded-xl border border-black/10 bg-white/90 px-3 py-2 text-xs text-stone-700">
              <span className="font-semibold text-stone-500">Căn chuẩn bị lưu: </span>
              <strong className="text-stone-900">{candidateSummary.title}</strong>
              {candidateSummary.district ? ` · ${candidateSummary.district}` : ""}
              {candidateSummary.roomType
                ? ` · ${ROOM_TYPE_LABEL_MAP.get(candidateSummary.roomType) || candidateSummary.roomType}`
                : ""}
              {candidateSummary.price ? ` · ${candidateSummary.price} tr` : ""}
              {candidateSummary.area ? ` · ${candidateSummary.area}m²` : ""}
              {isAdmin && candidateSummary.sourceCode
                ? ` · Mã: ${candidateSummary.sourceCode}`
                : ""}
              {isAdmin && candidateSummary.landlordPhoneNumber
                ? ` · SĐT: ${candidateSummary.landlordPhoneNumber}`
                : ""}
            </div>
          )}
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-stone-50/50">
          {showFilterTabs && (
            <div
              role="tablist"
              aria-label="Phân loại căn hộ nghi trùng"
              className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "all"}
                onClick={() => setActiveTab("all")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  activeTab === "all"
                    ? "bg-stone-900 text-white"
                    : "text-stone-600 hover:bg-stone-100",
                )}
              >
                Tất cả ({matches.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "high"}
                onClick={() => setActiveTab("high")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  activeTab === "high"
                    ? "bg-rose-600 text-white"
                    : "text-rose-700 hover:bg-rose-50",
                )}
              >
                Trùng cao ({highMatches.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "medium"}
                onClick={() => setActiveTab("medium")}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                  activeTab === "medium"
                    ? "bg-amber-500 text-white"
                    : "text-amber-700 hover:bg-amber-50",
                )}
              >
                Nghi trùng ({mediumMatches.length})
              </button>
            </div>
          )}

          <div className="space-y-2.5">
            {visibleMatches.map((match) => (
              <DuplicateMatchCard
                key={match.id}
                match={match}
                isAdmin={isAdmin}
                candidatePhone={candidateSummary?.landlordPhoneNumber}
                externalDeleted={syncedDeleted.has(match.id)}
                externalPushed={syncedPushed.has(match.id)}
                externalPhone={syncedPhones[match.id]}
                externalAddress={syncedAddresses[match.id]}
                onCompare={(id) => setCompareMatchId(id)}
                onDeleted={(id) =>
                  setSyncedDeleted((prev) => new Set(prev).add(id))
                }
                onPushed={(id) =>
                  setSyncedPushed((prev) => new Set(prev).add(id))
                }
                onPhoneUpdated={(id, phone) =>
                  setSyncedPhones((prev) => ({ ...prev, [id]: phone }))
                }
              />
            ))}
          </div>
        </div>

        <DialogFooter className="border-t border-stone-200 bg-white px-5 py-3.5 gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isSaving}
            onClick={() => onOpenChange(false)}
          >
            Quay lại chỉnh sửa
          </Button>
          <Button
            type="button"
            disabled={isSaving}
            onClick={onConfirmSave}
            className="bg-[#cda533] hover:bg-[#b88e22] text-white font-bold"
          >
            {isSaving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="mr-2 h-4 w-4" />
            )}
            {isSaving ? "Đang lưu dữ liệu..." : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <DuplicateQuickCompareModal
      open={Boolean(compareMatchId)}
      onOpenChange={(next) => {
        if (!next) setCompareMatchId(null);
      }}
      candidate={compareCandidate}
      matches={matches}
      initialMatchId={compareMatchId || undefined}
      isAdmin={isAdmin}
      deletedIds={syncedDeleted}
      pushedIds={syncedPushed}
      phoneOverrides={syncedPhones}
      addressOverrides={syncedAddresses}
      onApartmentDeleted={(id) =>
        setSyncedDeleted((prev) => new Set(prev).add(id))
      }
      onApartmentPushed={(id) =>
        setSyncedPushed((prev) => new Set(prev).add(id))
      }
      onApartmentPhoneUpdated={(id, phone) =>
        setSyncedPhones((prev) => ({ ...prev, [id]: phone }))
      }
      onApartmentAddressUpdated={(id, next) =>
        setSyncedAddresses((prev) => ({
          ...prev,
          [id]: { ...prev[id], ...next },
        }))
      }
    />
    </>
  );
}

/**
 * Panel cảnh báo trùng ẩn trong nền (dùng ở modal duyệt tin đối tác / chủ nhà).
 * Không hiển thị khung loading để tránh giật layout — chỉ hiện khi thực sự có căn nghi trùng.
 */
export default function DuplicateWarningPanel({
  title = "",
  address = "",
  district = "",
  sourceCode = "",
  roomType = "",
  category = "",
  price,
  area,
  landlordPhoneNumber = "",
  candidateImages,
  candidateDetails = "",
  candidateRoomName = "",
  candidatePostedAt = "",
  candidateLabel,
  candidateMeta,
  onDismissDraftAndNext,
  excludeId = "",
  initialMatches,
  debounceMs = 1200,
  showStatusBar = false,
  headerExtra,
  className,
}: DuplicateWarningPanelProps) {
  const { user, userData } = useAuth();
  const [matches, setMatches] = useState<DuplicateMatchItem[]>(
    () => initialMatches ?? [],
  );
  const [checking, setChecking] = useState(false);
  const [hasChecked, setHasChecked] = useState(false);
  const [compareMatchId, setCompareMatchId] = useState<string | null>(null);
  const [syncedDeleted, setSyncedDeleted] = useState<Set<string>>(new Set());
  const [syncedPushed, setSyncedPushed] = useState<Set<string>>(new Set());
  const [syncedPhones, setSyncedPhones] = useState<Record<string, string>>({});
  const [syncedAddresses, setSyncedAddresses] = useState<
    Record<string, AddressOverride>
  >({});
  const lastSignatureRef = useRef("");
  const abortRef = useRef<AbortController | null>(null);

  const compareCandidate = useMemo<DuplicateCompareCandidate>(
    () => ({
      label: candidateLabel || "Tin đang duyệt",
      title,
      address,
      district,
      sourceCode,
      roomType,
      roomName: candidateRoomName,
      price,
      area,
      landlordPhoneNumber,
      imageUrls: candidateImages,
      details: candidateDetails,
      postedAt: candidatePostedAt,
      commission: candidateMeta?.commission,
      electricityFee: candidateMeta?.electricityFee,
      waterFee: candidateMeta?.waterFee,
      internetFee: candidateMeta?.internetFee,
      serviceFees: candidateMeta?.serviceFees,
      deposit: candidateMeta?.deposit,
      minimumLease: candidateMeta?.minimumLease,
    }),
    [
      candidateLabel,
      title,
      address,
      district,
      sourceCode,
      roomType,
      candidateRoomName,
      price,
      area,
      landlordPhoneNumber,
      candidateImages,
      candidateDetails,
      candidatePostedAt,
      candidateMeta?.commission,
      candidateMeta?.electricityFee,
      candidateMeta?.waterFee,
      candidateMeta?.internetFee,
      candidateMeta?.serviceFees,
      candidateMeta?.deposit,
      candidateMeta?.minimumLease,
    ],
  );

  const role = (userData?.role || "").toLowerCase();
  const isAdmin = role === "admin" || role === "director";

  const hasEnoughInput = hasEnoughDuplicateInput({
    title,
    address,
    district,
    sourceCode,
    price,
    area,
  });

  const mergeWithInitial = useCallback(
    (liveFound: DuplicateMatchItem[]): DuplicateMatchItem[] => {
      if (!initialMatches || initialMatches.length === 0) return liveFound;
      const byId = new Map<string, DuplicateMatchItem>();
      for (const item of liveFound) {
        byId.set(item.id, item);
      }
      // Giữ lại các cảnh báo trùng ảnh do tool phát hiện nếu check text không trả về
      for (const seed of initialMatches) {
        if (!seed.id || seed.id.startsWith("tp_")) continue;
        const existing = byId.get(seed.id);
        if (existing) {
          const extraReasons = seed.reasons.filter(
            (r) => r && !existing.reasons.includes(r),
          );
          if (extraReasons.length > 0) {
            byId.set(seed.id, {
              ...existing,
              confidence:
                seed.confidence === "high" ? "high" : existing.confidence,
              reasons: [...extraReasons, ...existing.reasons],
            });
          }
        } else if (seed.reasons.some((r) => r.toLowerCase().includes("ảnh"))) {
          byId.set(seed.id, seed);
        }
      }
      return Array.from(byId.values()).sort((a, b) => {
        if (a.confidence !== b.confidence) {
          return a.confidence === "high" ? -1 : 1;
        }
        return (b.score || 0) - (a.score || 0);
      });
    },
    [initialMatches],
  );

  const runCheck = useCallback(
    async (force = false) => {
      if (!user || !hasEnoughInput) {
        setMatches(initialMatches ?? []);
        setHasChecked(false);
        return;
      }

      const signature = JSON.stringify({
        title: title.trim(),
        address: address.trim(),
        district: district.trim(),
        sourceCode: sourceCode.trim(),
        roomType: roomType.trim(),
        category: category.trim(),
        price: price ?? "",
        area: area ?? "",
        excludeId,
      });

      if (!force && signature === lastSignatureRef.current) return;
      lastSignatureRef.current = signature;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setChecking(true);
      try {
        const token = await user.getIdToken();
        const found = await checkApartmentDuplicates(
          token,
          {
            title,
            address,
            district,
            sourceCode,
            roomType,
            category,
            price,
            area,
            excludeId,
          },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setMatches(mergeWithInitial(found));
          setHasChecked(true);
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setMatches(initialMatches ?? []);
          setHasChecked(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setChecking(false);
        }
      }
    },
    [
      user,
      hasEnoughInput,
      title,
      address,
      district,
      sourceCode,
      roomType,
      category,
      price,
      area,
      excludeId,
      initialMatches,
      mergeWithInitial,
    ],
  );

  useEffect(() => {
    if (!hasEnoughInput) {
      setMatches(initialMatches ?? []);
      lastSignatureRef.current = "";
      return;
    }
    const timer = window.setTimeout(() => {
      void runCheck(false);
    }, Math.max(0, debounceMs));
    return () => window.clearTimeout(timer);
  }, [hasEnoughInput, runCheck, debounceMs, initialMatches]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  if (!user) {
    return null;
  }

  if (matches.length === 0) {
    if (!showStatusBar || !hasEnoughInput) {
      return null;
    }
    return (
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs",
          checking
            ? "border-stone-200 bg-stone-50 text-stone-600"
            : hasChecked
              ? "border-emerald-200 bg-emerald-50/70 text-emerald-800"
              : "border-stone-200 bg-stone-50 text-stone-500",
          className,
        )}
      >
        <div className="flex items-center gap-2 font-medium">
          {checking ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#cda533]" />
              <span>Đang quét tự động kiểm tra trùng căn hộ trong kho...</span>
            </>
          ) : hasChecked ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              <span>Đã quét kho: chưa phát hiện căn hộ nghi trùng.</span>
            </>
          ) : (
            <span>Chuẩn bị quét kiểm tra trùng...</span>
          )}
        </div>
        {hasChecked && !checking && (
          <button
            type="button"
            onClick={() => void runCheck(true)}
            className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
          >
            <RefreshCw className="h-3 w-3" />
            Quét lại
          </button>
        )}
      </div>
    );
  }

  const hasHigh = matches.some((m) => m.confidence === "high");

  return (
    <div
      className={cn(
        "rounded-2xl border p-4 space-y-3 transition-all shadow-xs",
        hasHigh
          ? "border-rose-300 bg-rose-50/90"
          : "border-amber-300 bg-amber-50/90",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {hasHigh ? (
            <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          )}
          <p
            className={cn(
              "text-xs sm:text-sm font-bold",
              hasHigh ? "text-rose-900" : "text-amber-900",
            )}
          >
            {hasHigh
              ? `Cảnh báo: Phát hiện ${matches.length} căn nghi trùng cao trong kho!`
              : `Lưu ý: Có ${matches.length} căn tương đồng trong kho — đối chiếu trước khi duyệt`}
          </p>
          {checking && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-medium text-stone-600">
              <Loader2 className="h-2.5 w-2.5 animate-spin" />
              Đang đối chiếu mới nhất...
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {headerExtra}
          <button
            type="button"
            onClick={() => runCheck(true)}
            disabled={checking}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-black/10 bg-white/90 px-2.5 text-[11px] font-semibold text-stone-700 hover:bg-white"
          >
            <RefreshCw className={cn("h-3 w-3", checking && "animate-spin")} />
            Kiểm tra lại
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {matches.map((match) => (
          <DuplicateMatchCard
            key={match.id}
            match={match}
            isAdmin={isAdmin}
            candidatePhone={landlordPhoneNumber}
            externalDeleted={syncedDeleted.has(match.id)}
            externalPushed={syncedPushed.has(match.id)}
            externalPhone={syncedPhones[match.id]}
            externalAddress={syncedAddresses[match.id]}
            onCompare={(id) => setCompareMatchId(id)}
            onDeleted={(id) =>
              setSyncedDeleted((prev) => new Set(prev).add(id))
            }
            onPushed={(id) =>
              setSyncedPushed((prev) => new Set(prev).add(id))
            }
            onPhoneUpdated={(id, phone) =>
              setSyncedPhones((prev) => ({ ...prev, [id]: phone }))
            }
          />
        ))}
      </div>

      <DuplicateQuickCompareModal
        open={Boolean(compareMatchId)}
        onOpenChange={(next) => {
          if (!next) setCompareMatchId(null);
        }}
        candidate={compareCandidate}
        matches={matches}
        initialMatchId={compareMatchId || undefined}
        isAdmin={isAdmin}
        deletedIds={syncedDeleted}
        pushedIds={syncedPushed}
        phoneOverrides={syncedPhones}
        addressOverrides={syncedAddresses}
        onApartmentDeleted={(id) =>
          setSyncedDeleted((prev) => new Set(prev).add(id))
        }
        onApartmentPushed={(id) =>
          setSyncedPushed((prev) => new Set(prev).add(id))
        }
        onApartmentPhoneUpdated={(id, phone) =>
          setSyncedPhones((prev) => ({ ...prev, [id]: phone }))
        }
        onApartmentAddressUpdated={(id, next) =>
          setSyncedAddresses((prev) => ({
            ...prev,
            [id]: { ...prev[id], ...next },
          }))
        }
        onDismissDraftAndNext={onDismissDraftAndNext}
      />
    </div>
  );
}
