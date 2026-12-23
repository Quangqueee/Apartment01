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
import { generateSummariesBatchAction } from "@/app/actions";
import type { SeoLanguageMode } from "@/ai/flows/generate-listing-summary";
import {
  applyAiMigrationBatchClient,
  listSeoAuditApartmentsClient,
  type SeoAuditApartmentEntry,
} from "@/lib/apartments-write-client";
import { cn } from "@/lib/utils";

interface BatchSeoModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCompleted: () => Promise<void> | void;
}

const LIMIT_OPTIONS = [10, 30, 50, 0] as const; // 0 = all
const INTER_BATCH_DELAY_MS = 1500;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function BatchSeoModal({
  open,
  onOpenChange,
  onCompleted,
}: BatchSeoModalProps) {
  const { toast } = useToast();
  const stopRef = useRef(false);

  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<SeoAuditApartmentEntry[]>([]);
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
    const res = await listSeoAuditApartmentsClient();
    if ("error" in res) {
      setScanError(res.error);
      setItems([]);
      setTotal(0);
      setCounts({ missingVi: 0, missingEn: 0, missingBoth: 0, legacy: 0 });
    } else {
      setTotal(res.total);
      setItems(res.items);
      setCounts(res.counts);
    }
    setScanning(false);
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

    stopRef.current = false;
    setRunning(true);
    setFinished(false);
    setStopped(false);
    setProcessed(0);
    setSucceeded(0);
    setFailed(0);
    setTargetTotal(plannedTargets.length);

    let localProcessed = 0;
    let localSucceeded = 0;
    let localFailed = 0;

    try {
      // 1. If vi_only, migrate legacy root fields first (0 AI tokens)
      const legacyItems =
        mode === "vi_only"
          ? plannedTargets.filter(
              (item) =>
                item.hasLegacyRoot &&
                Boolean(
                  item.aptData.listingSummary ||
                    item.aptData.seoTitle ||
                    item.aptData.seoDescription,
                ),
            )
          : [];
      const legacyIds = new Set(legacyItems.map((i) => i.id));
      const aiItems =
        mode === "vi_only"
          ? plannedTargets.filter((item) => !legacyIds.has(item.id))
          : plannedTargets;

      if (legacyItems.length > 0 && !stopRef.current) {
        setStatusLabel(
          `Đang chuyển ${legacyItems.length} căn dữ liệu cũ (0 token)...`,
        );
        const writeRes = await applyAiMigrationBatchClient(
          legacyItems.map((item) => {
            const d = item.aptData;
            const parsedHighlights: string[] = Array.isArray(d.highlights)
              ? d.highlights.filter((h): h is string => typeof h === "string")
              : typeof d.highlights === "string"
                ? d.highlights.split("\n").filter((h) => h.trim())
                : [];
            return {
              apartmentId: item.id,
              aiContent: {
                seoTitle:
                  (typeof d.seoTitle === "string" ? d.seoTitle : "") ||
                  d.title,
                seoDescription:
                  typeof d.seoDescription === "string" ? d.seoDescription : "",
                description:
                  typeof d.listingSummary === "string" ? d.listingSummary : "",
                highlights: parsedHighlights,
              },
              clearLegacyRoot: true,
            };
          }),
        );
        if ("error" in writeRes) {
          localFailed += legacyItems.length;
        } else {
          localSucceeded += legacyItems.length;
        }
        localProcessed += legacyItems.length;
        setProcessed(localProcessed);
        setSucceeded(localSucceeded);
        setFailed(localFailed);
      }

      // 2. Run small batches safely for free-tier rate limits
      const batchSize = mode === "both" ? 2 : 4;
      for (let i = 0; i < aiItems.length; i += batchSize) {
        if (stopRef.current) {
          setStopped(true);
          break;
        }

        const batch = aiItems.slice(i, i + batchSize);
        setStatusLabel(
          `Đang xử lý lô ${Math.floor(i / batchSize) + 1}/${Math.ceil(aiItems.length / batchSize)} (${batch.length} căn)...`,
        );

        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) {
          localFailed += batch.length;
          localProcessed += batch.length;
          setProcessed(localProcessed);
          setFailed(localFailed);
          toast({
            variant: "destructive",
            title: "Phiên đăng nhập hết hạn",
            description: "Vui lòng đăng nhập lại trước khi tiếp tục.",
          });
          setStopped(true);
          break;
        }

        const aiRes = await generateSummariesBatchAction(
          batch.map((item) => ({
            id: item.id,
            title: item.aptData.title,
            roomType: item.aptData.roomType,
            district: item.aptData.district,
            address: item.aptData.title ? "" : item.aptData.address,
            price: Number(item.aptData.price) || 0,
            area: Number(item.aptData.area) || 0,
            detailedInformation: item.aptData.detailedInformation,
            category: item.aptData.category,
            tags: Array.isArray(item.aptData.tags) ? item.aptData.tags : [],
            electricityFee: item.aptData.electricityFee,
            waterFee: item.aptData.waterFee,
            internetFee: item.aptData.internetFee,
            serviceFees: item.aptData.serviceFees,
            deposit: item.aptData.deposit,
            minimumLease: item.aptData.minimumLease,
            mode,
            ...(mode === "en_only" && item.aptData.existingVi
              ? { existingVi: item.aptData.existingVi }
              : {}),
          })),
          idToken,
          { mode },
        );

        const writeEntries: Parameters<typeof applyAiMigrationBatchClient>[0] = [];
        for (const item of batch) {
          const ai = aiRes.results[item.id];
          if (!ai) {
            localFailed += 1;
            continue;
          }
          if (mode === "en_only") {
            if (!ai.en || (!ai.en.seoTitle && !ai.en.description)) {
              localFailed += 1;
              continue;
            }
            writeEntries.push({
              apartmentId: item.id,
              aiContent: {
                en: {
                  seoTitle: ai.en.seoTitle,
                  seoDescription: ai.en.seoDescription,
                  description: ai.en.description,
                  highlights: ai.en.highlights,
                },
              },
              patchEnOnly: true,
            });
          } else if (mode === "both") {
            writeEntries.push({
              apartmentId: item.id,
              aiContent: {
                seoTitle: ai.seoTitle,
                seoDescription: ai.seoDescription,
                description: ai.description,
                highlights: ai.highlights,
                ...(ai.en
                  ? {
                      en: {
                        seoTitle: ai.en.seoTitle,
                        seoDescription: ai.en.seoDescription,
                        description: ai.en.description,
                        highlights: ai.en.highlights,
                      },
                    }
                  : {}),
              },
            });
          } else {
            writeEntries.push({
              apartmentId: item.id,
              aiContent: {
                seoTitle: ai.seoTitle,
                seoDescription: ai.seoDescription,
                description: ai.description,
                highlights: ai.highlights,
              },
            });
          }
        }

        if (writeEntries.length > 0) {
          const writeRes = await applyAiMigrationBatchClient(writeEntries);
          if ("error" in writeRes) {
            localFailed += writeEntries.length;
          } else {
            localSucceeded += writeEntries.length;
          }
        }

        localProcessed += batch.length;
        setProcessed(localProcessed);
        setSucceeded(localSucceeded);
        setFailed(localFailed);

        if (i + batchSize < aiItems.length && !stopRef.current) {
          await sleep(INTER_BATCH_DELAY_MS);
        }
      }

      if (localSucceeded > 0) {
        await onCompleted();
        await runScan();
      }
      setFinished(true);
      setStatusLabel(
        stopRef.current
          ? "Đã dừng theo yêu cầu."
          : "Hoàn tất lượt xử lý SEO AI.",
      );
      toast({
        variant:
          localFailed > 0 && localSucceeded === 0 ? "destructive" : "default",
        title: stopRef.current ? "Đã dừng lô SEO AI" : "Hoàn tất tạo SEO AI",
        description: `Thành công: ${localSucceeded} căn · Lỗi: ${localFailed} căn.`,
      });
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
