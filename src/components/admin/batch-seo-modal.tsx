"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  RefreshCcw,
  Sparkles,
  Square,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { auth } from "@/firebase";
import type { SeoLanguageMode } from "@/ai/flows/generate-listing-summary";
import {
  SEO_BATCH_CLIENT_FETCH_TIMEOUT_MS,
  SEO_BATCH_MAX_CONSECUTIVE_FAILURES,
  evaluateSeoBatchStep,
} from "@/lib/seo-batch-guard";
import { cn } from "@/lib/utils";

interface BatchSeoModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted?: () => Promise<void> | void;
}

interface SeoAuditItem {
  id: string;
  publicNumber: number | null;
  missingVi: boolean;
  missingEn: boolean;
  missingBoth: boolean;
  hasLegacyRoot: boolean;
}

interface SeoAuditResponse {
  total?: number;
  counts?: {
    missingVi: number;
    missingEn: number;
    missingBoth: number;
    legacy: number;
  };
  items?: SeoAuditItem[];
  error?: string;
}

interface SeoBatchResponse {
  ok?: boolean;
  paused?: boolean;
  pauseReason?: string;
  retryAfterSec?: number;
  succeededIds?: string[];
  failedIds?: string[];
  errors?: Record<string, string>;
  resultsSummary?: Array<{
    id: string;
    hasSeoVi: boolean;
    hasSeoEn: boolean;
    hasLegacyRoot: boolean;
    migratedLegacyZeroToken?: boolean;
  }>;
  error?: string;
}

const LIMIT_OPTIONS = [10, 30, 50, 0] as const; // 0 = all
const INTER_BATCH_DELAY_MS = 1500;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function BatchSeoModal({
  open,
  onOpenChange,
  onCompleted: _onCompleted,
}: BatchSeoModalProps) {
  const { toast } = useToast();
  const stopRef = useRef(false);

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<SeoAuditItem[]>([]);
  const [counts, setCounts] = useState({
    missingVi: 0,
    missingEn: 0,
    missingBoth: 0,
    legacy: 0,
  });

  const [mode, setMode] = useState<SeoLanguageMode>("en_only");
  const [limit, setLimit] = useState<number>(10);

  const [running, setRunning] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [targetTotal, setTargetTotal] = useState(0);
  const [succeeded, setSucceeded] = useState(0);
  const [failed, setFailed] = useState(0);
  const [stopped, setStopped] = useState(false);
  const [finished, setFinished] = useState(false);
  const [statusLabel, setStatusLabel] = useState("");

  const runScan = useCallback(async () => {
    setScanning(true);
    setScanError("");
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        setScanError("Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.");
        setItems([]);
        setTotal(0);
        setCounts({ missingVi: 0, missingEn: 0, missingBoth: 0, legacy: 0 });
        return;
      }

      const res = await fetch("/api/admin/seo-audit", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as SeoAuditResponse;
      if (!res.ok) {
        setScanError(data.error || "Không thể quét danh sách căn hộ thiếu SEO.");
        setItems([]);
        setTotal(0);
        setCounts({ missingVi: 0, missingEn: 0, missingBoth: 0, legacy: 0 });
        return;
      }

      setTotal(typeof data.total === "number" ? data.total : 0);
      setItems(Array.isArray(data.items) ? data.items : []);
      setCounts(
        data.counts ?? {
          missingVi: 0,
          missingEn: 0,
          missingBoth: 0,
          legacy: 0,
        },
      );
    } catch {
      setScanError("Không thể kết nối máy chủ để quét SEO.");
      setItems([]);
      setTotal(0);
      setCounts({ missingVi: 0, missingEn: 0, missingBoth: 0, legacy: 0 });
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      stopRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    stopRef.current = false;
    setFinished(false);
    setStopped(false);
    setProcessed(0);
    setSucceeded(0);
    setFailed(0);
    setStatusLabel("");
    void runScan();
  }, [open, runScan]);

  const candidates = useMemo(() => {
    if (mode === "en_only") return items.filter((item) => item.missingEn);
    if (mode === "both") return items.filter((item) => item.missingBoth);
    return items.filter((item) => item.missingVi);
  }, [items, mode]);

  const plannedTargets = useMemo(
    () => (limit > 0 ? candidates.slice(0, limit) : candidates),
    [candidates, limit],
  );

  const handleStop = () => {
    stopRef.current = true;
    setStatusLabel("Đang dừng sau lô hiện tại...");
  };

  const handleStart = async () => {
    if (running || plannedTargets.length === 0) return;

    const targetIds = plannedTargets.map((item) => item.id);

    stopRef.current = false;
    setRunning(true);
    setFinished(false);
    setStopped(false);
    setProcessed(0);
    setSucceeded(0);
    setFailed(0);
    setTargetTotal(targetIds.length);

    let localProcessed = 0;
    let localSucceeded = 0;
    let localFailed = 0;
    let consecutiveFailures = 0;
    let autoStopMessage: string | null = null;

    try {
      const batchSize = mode === "both" ? 2 : 4;
      const totalBatches = Math.ceil(targetIds.length / batchSize);

      for (let i = 0; i < targetIds.length; i += batchSize) {
        if (stopRef.current) {
          setStopped(true);
          break;
        }

        const batchIds = targetIds.slice(i, i + batchSize);
        setStatusLabel(
          `Đang xử lý lô ${Math.floor(i / batchSize) + 1}/${totalBatches} (${batchIds.length} căn)...`,
        );

        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) {
          localFailed += batchIds.length;
          localProcessed += batchIds.length;
          setProcessed(localProcessed);
          setFailed(localFailed);
          autoStopMessage = "Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.";
          toast({
            variant: "destructive",
            title: "Phiên đăng nhập hết hạn",
            description: "Vui lòng đăng nhập lại trước khi tiếp tục.",
          });
          stopRef.current = true;
          setStopped(true);
          break;
        }

        let batchOk = false;
        let batchData: SeoBatchResponse = {};
        let batchStatus = 0;
        let retryAfterHeader: string | null = null;
        let abortedByClientTimeout = false;
        let networkError = false;

        const controller = new AbortController();
        const fetchTimer = setTimeout(() => {
          abortedByClientTimeout = true;
          controller.abort();
        }, SEO_BATCH_CLIENT_FETCH_TIMEOUT_MS);

        try {
          const res = await fetch("/api/admin/seo-batch", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${idToken}`,
              "Content-Type": "application/json",
            },
            cache: "no-store",
            signal: controller.signal,
            body: JSON.stringify({ ids: batchIds, mode }),
          });
          batchStatus = res.status;
          retryAfterHeader = res.headers.get("retry-after");
          batchData = (await res.json().catch(() => ({}))) as SeoBatchResponse;
          batchOk = res.ok;
        } catch {
          batchOk = false;
          networkError = !abortedByClientTimeout;
        } finally {
          clearTimeout(fetchTimer);
        }

        const summaryList = Array.isArray(batchData.resultsSummary)
          ? batchData.resultsSummary
          : [];
        const batchSucceeded = Array.isArray(batchData.succeededIds)
          ? batchData.succeededIds
          : [];
        const batchFailed = Array.isArray(batchData.failedIds)
          ? batchData.failedIds
          : [];

        if (summaryList.length > 0) {
          const summaryById = new Map(summaryList.map((s) => [s.id, s]));
          setItems((prevItems) => {
            const nextItems = prevItems.map((item) => {
              const s = summaryById.get(item.id);
              if (!s) return item;
              const hasVi = Boolean(s.hasSeoVi);
              const hasEn = Boolean(s.hasSeoEn);
              const hasLegacyRoot = Boolean(s.hasLegacyRoot);
              return {
                ...item,
                hasLegacyRoot,
                missingVi: !hasVi || hasLegacyRoot,
                missingEn: !hasEn,
                missingBoth: !hasVi && !hasEn,
              };
            });

            let missingVi = 0;
            let missingEn = 0;
            let missingBoth = 0;
            let legacy = 0;
            for (const it of nextItems) {
              if (it.missingVi) missingVi += 1;
              if (it.missingEn) missingEn += 1;
              if (it.missingBoth) missingBoth += 1;
              if (it.hasLegacyRoot) legacy += 1;
            }
            setCounts({ missingVi, missingEn, missingBoth, legacy });
            return nextItems;
          });
        }

        const stepSucceededCount = batchSucceeded.length;
        const stepFailedCount =
          batchSucceeded.length > 0 || batchFailed.length > 0
            ? batchFailed.length
            : batchOk
              ? 0
              : batchIds.length;

        localSucceeded += stepSucceededCount;
        localFailed += stepFailedCount;
        localProcessed += batchIds.length;
        setProcessed(localProcessed);
        setSucceeded(localSucceeded);
        setFailed(localFailed);

        const decision = evaluateSeoBatchStep({
          httpStatus: batchStatus,
          ok: batchOk,
          abortedByClientTimeout,
          networkError,
          retryAfterHeader,
          paused: Boolean(batchData.paused),
          pauseReason: batchData.pauseReason ?? null,
          retryAfterSec: batchData.retryAfterSec ?? null,
          serverMessage: batchData.error ?? null,
          succeededCount: stepSucceededCount,
          failedCount: stepFailedCount,
          consecutiveFailures,
          maxConsecutiveFailures: SEO_BATCH_MAX_CONSECUTIVE_FAILURES,
        });
        consecutiveFailures = decision.nextConsecutiveFailures;

        if (decision.shouldStop) {
          autoStopMessage =
            decision.message || "Đã tự động tạm dừng đợt chạy SEO AI.";
          stopRef.current = true;
          setStopped(true);
          toast({
            variant: "destructive",
            title:
              decision.stopReason === "auth"
                ? "Không có quyền hoặc phiên hết hạn"
                : "Đã tự động tạm dừng đợt chạy SEO AI",
            description: autoStopMessage,
          });
          break;
        }

        if (i + batchSize < targetIds.length && !stopRef.current) {
          await sleep(INTER_BATCH_DELAY_MS);
        }
      }

      if (localSucceeded > 0) {
        try {
          const syncToken = await auth.currentUser?.getIdToken();
          if (syncToken) {
            await fetch("/api/admin/sync-index", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${syncToken}`,
                "Content-Type": "application/json",
              },
              cache: "no-store",
              body: JSON.stringify({ rebuildFromFirestore: false }),
            });
          }
        } catch {
          // Non-fatal: RAM changes are already live and pending flush handles persistence
        }
      }

      setFinished(true);
      setStatusLabel(
        autoStopMessage
          ? autoStopMessage
          : stopRef.current
            ? "Đã dừng theo yêu cầu."
            : "Hoàn tất lượt xử lý SEO AI.",
      );
      if (!autoStopMessage) {
        toast({
          variant:
            localFailed > 0 && localSucceeded === 0 ? "destructive" : "default",
          title: stopRef.current ? "Đã dừng lô SEO AI" : "Hoàn tất tạo SEO AI",
          description: `Thành công: ${localSucceeded} căn · Lỗi: ${localFailed} căn.`,
        });
      }
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi xử lý đồng loạt",
        description:
          err instanceof Error ? err.message : "Vui lòng thử lại sau.",
      });
    } finally {
      setRunning(false);
    }
  };

  const progressPct =
    targetTotal > 0 ? Math.min(100, Math.round((processed / targetTotal) * 100)) : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (running && !next) return;
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-xl bg-white p-0 overflow-hidden">
        <DialogHeader className="border-b border-stone-200 bg-gradient-to-r from-[#2D4A3E]/5 via-white to-purple-50/60 px-6 py-4">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-stone-900">
            <Sparkles className="h-5 w-5 text-purple-600" />
            Tạo SEO AI đồng loạt (VI / EN · 0đ)
          </DialogTitle>
          <DialogDescription className="text-xs text-stone-600">
            Tự động phát hiện căn thiếu nội dung SEO và chạy theo lô nhỏ an toàn với rate limit miễn phí (Groq / Gemini).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 px-6 py-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Tổng quan hiện trạng ({total} căn)
            </p>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={scanning || running}
              onClick={runScan}
              className="h-7 gap-1 px-2 text-xs text-stone-600"
            >
              <RefreshCcw className={cn("h-3 w-3", scanning && "animate-spin")} />
              Quét lại
            </Button>
          </div>

          {scanError ? (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {scanError}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                <p className="text-[11px] font-semibold text-amber-900">
                  Thiếu SEO EN
                </p>
                <p className="mt-0.5 text-xl font-bold text-amber-950">
                  {scanning ? "…" : counts.missingEn}
                </p>
              </div>
              <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-3">
                <p className="text-[11px] font-semibold text-purple-900">
                  Thiếu SEO VI
                </p>
                <p className="mt-0.5 text-xl font-bold text-purple-950">
                  {scanning ? "…" : counts.missingVi}
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                <p className="text-[11px] font-semibold text-stone-700">
                  Thiếu cả hai
                </p>
                <p className="mt-0.5 text-xl font-bold text-stone-900">
                  {scanning ? "…" : counts.missingBoth}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-bold text-stone-800">Chọn chế độ chạy</p>
            <div className="grid grid-cols-1 gap-2">
              {(
                [
                  {
                    value: "en_only",
                    title: "Bổ sung SEO Tiếng Anh (khuyến nghị)",
                    desc: "Chỉ chạy các căn thiếu EN. Ghi riêng field aiContent.en, tuyệt đối không ghi đè tiếng Việt đang có.",
                    count: counts.missingEn,
                  },
                  {
                    value: "vi_only",
                    title: "Tạo / chuẩn hóa SEO Tiếng Việt",
                    desc: "Chỉ chạy các căn thiếu bài VI hoặc còn dữ liệu legacy cũ ở root.",
                    count: counts.missingVi,
                  },
                  {
                    value: "both",
                    title: "Tạo song ngữ VI + EN (1 request/lượt)",
                    desc: "Chỉ chạy các căn đang thiếu cả VI và EN (lô 2 căn để giữ JSON ổn định).",
                    count: counts.missingBoth,
                  },
                ] as const
              ).map((opt) => {
                const active = mode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={running}
                    onClick={() => setMode(opt.value)}
                    className={cn(
                      "flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors",
                      active
                        ? "border-[#2D4A3E] bg-[#2D4A3E]/[0.04] ring-1 ring-[#2D4A3E]/20"
                        : "border-stone-200 bg-white hover:border-stone-300",
                    )}
                  >
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-stone-900">
                        {opt.title}
                      </p>
                      <p className="text-[11px] leading-relaxed text-stone-500">
                        {opt.desc}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-xs font-bold text-stone-700">
                      {scanning ? "…" : opt.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5">
            <span className="text-xs font-semibold text-stone-700">
              Giới hạn mỗi đợt:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {LIMIT_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={running}
                  onClick={() => setLimit(opt)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors",
                    limit === opt
                      ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                      : "border-stone-200 bg-white text-stone-700 hover:border-stone-300",
                  )}
                >
                  {opt === 0 ? "Tất cả" : `${opt} căn`}
                </button>
              ))}
            </div>
          </div>

          {(running || finished || statusLabel) && (
            <div className="space-y-2 rounded-xl border border-stone-200 bg-white p-3.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-stone-800">
                  {running ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-purple-600" />
                  ) : stopped ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  )}
                  {statusLabel || "Đang xử lý..."}
                </span>
                <span className="font-semibold text-stone-600">
                  {processed}/{targetTotal} ({progressPct}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100">
                <div
                  className="h-full rounded-full bg-[#2D4A3E] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[11px] text-stone-500">
                Thành công: <strong className="text-emerald-700">{succeeded}</strong> · Lỗi:{" "}
                <strong className="text-rose-600">{failed}</strong>
              </p>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-stone-500">
              Sẽ chạy: <strong>{plannedTargets.length}</strong> / {candidates.length} căn thiếu
            </span>
            <div className="flex items-center gap-2">
              {running ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={handleStop}
                  className="h-9 gap-1.5"
                >
                  <Square className="h-3.5 w-3.5" />
                  Dừng lại
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                    className="h-9"
                  >
                    Đóng
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={scanning || plannedTargets.length === 0}
                    onClick={handleStart}
                    className="h-9 gap-1.5 bg-[#2D4A3E] text-white hover:bg-[#233B31]"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Bắt đầu ({plannedTargets.length} căn)
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
