"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Pencil,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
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
  excludeId?: string;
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

function DuplicateMatchCard({
  match,
  isAdmin,
}: {
  match: DuplicateMatchItem;
  isAdmin: boolean;
}) {
  const rawCode = getPublicListingCode(match.id, match.publicNumber);
  const publicCode =
    rawCode && rawCode !== "Chưa cấp mã"
      ? rawCode
      : `HR-${match.id.slice(0, 6).toUpperCase()}`;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-3 shadow-xs">
      <div className="flex items-start gap-3 min-w-0">
        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-stone-100 border border-stone-200">
          {match.imageUrl ? (
            <img
              src={match.imageUrl}
              alt={match.title}
              className="h-full w-full object-cover"
            />
          ) : null}
        </div>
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
                {match.sourceCode}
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
            {match.title}
          </p>
          <p className="text-[11px] text-stone-600">
            {match.district}
            {match.roomType
              ? ` · ${ROOM_TYPE_LABEL_MAP.get(match.roomType) || match.roomType}`
              : ""}{" "}
            · <strong className="text-stone-900">{match.price} tr</strong> ·{" "}
            {match.area}m²
            {match.address && match.address !== match.title
              ? ` · ĐC: ${match.address}`
              : ""}
          </p>
          <p className="text-[11px] font-medium text-rose-700">
            Lý do: {match.reasons.join(" · ")}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Link
          href={`/apartments/${match.id}`}
          target="_blank"
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
        >
          Xem <ExternalLink className="h-3 w-3" />
        </Link>
        {isAdmin && (
          <Link
            href={`/${ADMIN_PATH}/apartments/${match.id}/edit`}
            target="_blank"
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-stone-900 px-2.5 text-xs font-semibold text-white hover:bg-[#cda533] hover:text-stone-950"
          >
            <Pencil className="h-3 w-3" /> Sửa căn cũ
          </Link>
        )}
      </div>
    </div>
  );
}

interface DuplicateConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  matches: DuplicateMatchItem[];
  candidateSummary?: {
    title?: string;
    district?: string;
    roomType?: string;
    price?: number | string;
    area?: number | string;
    sourceCode?: string;
  };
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

  useEffect(() => {
    if (open) setActiveTab("all");
  }, [open, matches]);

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
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (isSaving) return;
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
                Đối chiếu nhanh bên dưới trước khi lưu để tránh đăng trùng tin. Bạn có thể mở sửa căn cũ hoặc tiếp tục lưu căn mới.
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
              <DuplicateMatchCard key={match.id} match={match} isAdmin={isAdmin} />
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
  excludeId = "",
  className,
}: DuplicateWarningPanelProps) {
  const { user, userData } = useAuth();
  const [matches, setMatches] = useState<DuplicateMatchItem[]>([]);
  const [checking, setChecking] = useState(false);
  const lastSignatureRef = useRef("");
  const abortRef = useRef<AbortController | null>(null);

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

  const runCheck = useCallback(
    async (force = false) => {
      if (!user || !hasEnoughInput) {
        setMatches([]);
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
          setMatches(found);
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setMatches([]);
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
    ],
  );

  useEffect(() => {
    if (!hasEnoughInput) {
      setMatches([]);
      lastSignatureRef.current = "";
      return;
    }
    const timer = window.setTimeout(() => {
      void runCheck(false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [hasEnoughInput, runCheck]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  // Quét ẩn: chỉ render khi thực sự có căn nghi trùng (không hiện khung loading gây giật trang).
  if (!user || matches.length === 0) {
    return null;
  }

  const hasHigh = matches.some((m) => m.confidence === "high");

  return (
    <div
      className={cn(
        "rounded-2xl border p-4 space-y-3 transition-all",
        hasHigh
          ? "border-rose-300 bg-rose-50/80"
          : "border-amber-300 bg-amber-50/80",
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
              ? `Cảnh báo: Phát hiện ${matches.length} căn có khả năng trùng rất cao!`
              : `Lưu ý: Có ${matches.length} căn tương đồng trong kho, hãy đối chiếu trước khi lưu`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => runCheck(true)}
          disabled={checking}
          className="inline-flex items-center gap-1 rounded-lg border border-black/10 bg-white/80 px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-white"
        >
          <RefreshCw className={cn("h-3 w-3", checking && "animate-spin")} />
          Kiểm tra lại
        </button>
      </div>

      <div className="space-y-2">
        {matches.map((match) => (
          <DuplicateMatchCard key={match.id} match={match} isAdmin={isAdmin} />
        ))}
      </div>
    </div>
  );
}
