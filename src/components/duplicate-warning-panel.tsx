"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  Pencil,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { ADMIN_PATH, ROOM_TYPES } from "@/lib/constants";
import { getPublicListingCode } from "@/lib/source-code";
import type { DuplicateMatchItem } from "@/lib/apartment-duplicate";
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

  const numericPrice = Number(price);
  const numericArea = Number(area);
  const hasUnitSpecs =
    (Number.isFinite(numericPrice) && numericPrice > 0) ||
    (Number.isFinite(numericArea) && numericArea > 0);

  const hasEnoughInput =
    hasUnitSpecs &&
    (sourceCode.trim().length >= 3 ||
      (district.trim().length >= 2 &&
        (title.trim().length >= 4 || address.trim().length >= 4)));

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
        const res = await fetch("/api/apartments/check-duplicate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: signature,
          signal: controller.signal,
        });
        const data = await res.json();
        if (!controller.signal.aborted) {
          setMatches(Array.isArray(data.matches) ? data.matches : []);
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
    }, 700);
    return () => window.clearTimeout(timer);
  }, [hasEnoughInput, runCheck]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  if (!user || (!checking && matches.length === 0)) {
    return null;
  }

  const hasHigh = matches.some((m) => m.confidence === "high");

  return (
    <div
      className={cn(
        "rounded-2xl border p-4 space-y-3 transition-all",
        checking && matches.length === 0
          ? "border-stone-200 bg-stone-50/70"
          : hasHigh
            ? "border-rose-300 bg-rose-50/80"
            : "border-amber-300 bg-amber-50/80",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {checking ? (
            <Loader2 className="h-4 w-4 animate-spin text-stone-500 shrink-0" />
          ) : hasHigh ? (
            <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
          )}
          <p
            className={cn(
              "text-xs sm:text-sm font-bold",
              checking && matches.length === 0
                ? "text-stone-600"
                : hasHigh
                  ? "text-rose-900"
                  : "text-amber-900",
            )}
          >
            {checking && matches.length === 0
              ? "Đang kiểm tra căn hộ nghi trùng trong kho..."
              : hasHigh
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

      {matches.length > 0 && (
        <div className="space-y-2">
          {matches.map((match) => {
            const rawCode = getPublicListingCode(match.id, match.publicNumber);
            const publicCode =
              rawCode && rawCode !== "Chưa cấp mã"
                ? rawCode
                : `HR-${match.id.slice(0, 6).toUpperCase()}`;
            return (
              <div
                key={match.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-black/10 bg-white p-3"
              >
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
          })}
        </div>
      )}
    </div>
  );
}
