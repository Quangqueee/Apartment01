"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Eye,
  Loader2,
  MapPin,
  Play,
  ReceiptText,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/context/auth-context";
import { cn } from "@/lib/utils";

async function fetchJsonWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const rawText = await res.text();
    let data: Record<string, unknown> = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        data = {
          error: `Server trả về phản hồi không hợp lệ (HTTP ${res.status}).`,
        };
      }
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    if ((err as Error)?.name === "AbortError") {
      throw new Error(
        `Hết thời gian chờ (${Math.round(timeoutMs / 1000)}s). Vui lòng thử lại.`,
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export type AdminDataToolTab = "fees" | "geocode";

type FeeDiffOrigin = "seo_ai" | "condo_default" | "unchanged" | "manual";

interface FeeDiffItem {
  field: string;
  label: string;
  before: string;
  after: string;
  origin?: FeeDiffOrigin;
}

interface FeePreviewRow {
  id: string;
  publicNumber: number | null;
  district: string;
  category?: string;
  needsReview: boolean;
  reviewReasons: string[];
  primaryOrigin?: "seo_ai" | "condo_default" | "mixed" | "unchanged";
  diffs: FeeDiffItem[];
}

interface FeeBatchStats {
  totalApartments: number;
  scannedCount: number;
  updatedFromSeoCount: number;
  filledCondoDefaultCount: number;
  skippedCount: number;
  needsReviewCount: number;
  errorCount: number;
}

const FEE_ORIGIN_BADGE: Record<
  FeeDiffOrigin,
  { label: string; className: string }
> = {
  seo_ai: {
    label: "SEO AI",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  condo_default: {
    label: "Mặc định Chung cư",
    className: "border-sky-200 bg-sky-50 text-sky-700",
  },
  unchanged: {
    label: "Giữ nguyên",
    className: "border-stone-200 bg-stone-50 text-stone-500",
  },
  manual: {
    label: "Sửa tay",
    className: "border-stone-200 bg-stone-50 text-stone-500",
  },
};

interface GeocodeStats {
  totalApartments: number;
  geocodedCount: number;
  missingGeoCount: number;
  dateKey: string;
  usedCreditsToday: number;
  dailyLimit: number;
  remainingCredits: number;
  hasApiKey?: boolean;
}

interface GeocodeResultItem {
  id: string;
  publicNumber: number | null;
  district: string;
  status: "preview" | "geocoded" | "not_found" | "stopped_limit" | "error";
  hasRawAddress?: boolean;
  primaryQuery?: string;
  fallbackCount?: number;
  precision?: string;
  creditsSpent?: number;
  error?: string;
}

function formatHrCode(publicNumber: number | null, id: string): string {
  if (typeof publicNumber === "number" && publicNumber > 0) {
    return `HR-${String(publicNumber).padStart(6, "0")}`;
  }
  return id.slice(0, 8);
}

const PRECISION_LABEL: Record<string, string> = {
  exact: "Số nhà",
  sub_alley: "Ngách",
  alley: "Ngõ",
  street: "Đường/Phố",
  district: "Quận",
};

interface AdminDataToolsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab: AdminDataToolTab;
  onDataChanged?: () => void | Promise<void>;
}

export function AdminDataToolsModal({
  open,
  onOpenChange,
  initialTab,
  onDataChanged,
}: AdminDataToolsModalProps) {
  const { toast } = useToast();
  const { user, loading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminDataToolTab>(initialTab);

  // Fee normalizer state
  const [feeBatchSize, setFeeBatchSize] = useState<25 | 50>(25);
  const [includeNeedsReview, setIncludeNeedsReview] = useState(false);
  const [feeLoading, setFeeLoading] = useState(false);
  const [feeApplying, setFeeApplying] = useState(false);
  const [feeError, setFeeError] = useState<string | null>(null);
  const [feeStats, setFeeStats] = useState<FeeBatchStats | null>(null);
  const [feeNextCursor, setFeeNextCursor] = useState<string | null>(null);
  const [feeHasMore, setFeeHasMore] = useState(false);
  const [feeLastAppliedNote, setFeeLastAppliedNote] = useState<string | null>(null);
  const [feePreviewItems, setFeePreviewItems] = useState<FeePreviewRow[]>([]);

  // Geocode state
  const [geoStats, setGeoStats] = useState<GeocodeStats | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoRunning, setGeoRunning] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoItems, setGeoItems] = useState<GeocodeResultItem[]>([]);
  const [geoLastMode, setGeoLastMode] = useState<"preview" | "apply" | null>(null);
  const [geoLastSpent, setGeoLastSpent] = useState(0);
  const [geoLastUpdated, setGeoLastUpdated] = useState(0);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setGeoError(null);
      setFeeError(null);
    }
  }, [open, initialTab]);

  const getToken = useCallback(async () => {
    if (!user) throw new Error("Vui lòng đăng nhập lại bằng tài khoản Admin/Giám đốc.");
    const token = await user.getIdToken();
    if (!token) throw new Error("Không lấy được phiên đăng nhập. Vui lòng đăng nhập lại.");
    return token;
  }, [user]);

  const loadGeoStats = useCallback(async () => {
    setGeoLoading(true);
    setGeoError(null);
    try {
      const token = await getToken();
      const { ok, data } = await fetchJsonWithTimeout(
        "/api/apartments/geocode",
        { headers: { Authorization: `Bearer ${token}` } },
        30_000,
      );
      if (!ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Không thể tải trạng thái tọa độ.",
        );
      }
      setGeoStats(data as unknown as GeocodeStats);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Thử lại sau.";
      setGeoError(msg);
      toast({
        variant: "destructive",
        title: "Lỗi tải trạng thái Geocode",
        description: msg,
      });
    } finally {
      setGeoLoading(false);
    }
  }, [getToken, toast]);

  useEffect(() => {
    if (open && activeTab === "geocode" && !authLoading) {
      void loadGeoStats();
    }
  }, [open, activeTab, authLoading, loadGeoStats]);

  const handleFeePreview = async (cursor?: string | null) => {
    setFeeLoading(true);
    setFeeError(null);
    if (!cursor) {
      setFeeLastAppliedNote(null);
    }
    try {
      const token = await getToken();
      const params = new URLSearchParams({
        limit: String(feeBatchSize),
        includeNeedsReview: includeNeedsReview ? "true" : "false",
        overwriteAll: "true",
      });
      if (cursor) {
        params.set("cursor", cursor);
      }
      const { ok, status, data } = await fetchJsonWithTimeout(
        `/api/apartments/normalize-fees?${params.toString()}`,
        { headers: { Authorization: `Bearer ${token}` } },
        45_000,
      );
      if (!ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : `Không thể xem trước chuẩn hóa chi phí (HTTP ${status}).`,
        );
      }
      setFeeStats({
        totalApartments: Number(data.totalApartments ?? 0),
        scannedCount: Number(data.scannedCount ?? 0),
        updatedFromSeoCount: Number(data.updatedFromSeoCount ?? 0),
        filledCondoDefaultCount: Number(data.filledCondoDefaultCount ?? 0),
        skippedCount: Number(data.skippedCount ?? 0),
        needsReviewCount: Number(data.needsReviewCount ?? 0),
        errorCount: Number(data.errorCount ?? 0),
      });
      setFeeNextCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
      setFeeHasMore(Boolean(data.hasMore));
      setFeePreviewItems(Array.isArray(data.items) ? (data.items as FeePreviewRow[]) : []);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Thử lại sau.";
      setFeeError(msg);
      toast({
        variant: "destructive",
        title: "Lỗi xem trước chi phí SEO",
        description: msg,
      });
    } finally {
      setFeeLoading(false);
    }
  };

  const handleFeeApply = async () => {
    if (feePreviewItems.length === 0) return;
    setFeeApplying(true);
    setFeeError(null);
    try {
      const token = await getToken();
      const { ok, status, data } = await fetchJsonWithTimeout(
        "/api/apartments/normalize-fees",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            dryRun: false,
            limit: feeBatchSize,
            includeNeedsReview,
            overwriteAll: true,
            ids: feePreviewItems.map((item) => item.id),
          }),
        },
        120_000,
      );
      if (!ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : `Không thể áp dụng chuẩn hóa chi phí (HTTP ${status}).`,
        );
      }
      const updatedCount = Number(data.updatedCount ?? 0);
      const fromSeo = Number(data.updatedFromSeoCount ?? 0);
      const fromCondo = Number(data.filledCondoDefaultCount ?? 0);
      const note = `Đã cập nhật ${updatedCount} căn (${fromSeo} từ SEO AI, ${fromCondo} điền mặc định Chung cư).`;
      setFeeLastAppliedNote(note);
      toast({
        title: `Đã chuẩn hóa chi phí cho ${updatedCount} căn`,
        description: `${fromSeo} căn từ SEO AI · ${fromCondo} căn mặc định Chung cư.`,
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
      setFeePreviewItems([]);
      await onDataChanged?.();
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Thử lại sau.";
      setFeeError(msg);
      toast({
        variant: "destructive",
        title: "Lỗi áp dụng chuẩn hóa",
        description: msg,
      });
    } finally {
      setFeeApplying(false);
    }
  };

  const handleGeoRun = async (dryRun: boolean) => {
    setGeoRunning(true);
    setGeoError(null);
    try {
      const token = await getToken();
      const { ok, data } = await fetchJsonWithTimeout(
        "/api/apartments/geocode",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ dryRun, batchSize: 50 }),
        },
        120_000,
      );
      if (!ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Không thể chạy geocode.",
        );
      }

      setGeoStats((prev) => ({
        totalApartments: Number(data.totalApartments ?? prev?.totalApartments ?? 0),
        geocodedCount: Number(data.geocodedCount ?? prev?.geocodedCount ?? 0),
        missingGeoCount: Number(data.missingGeoCount ?? prev?.missingGeoCount ?? 0),
        dateKey: String(data.dateKey ?? prev?.dateKey ?? ""),
        usedCreditsToday: Number(data.usedCreditsToday ?? prev?.usedCreditsToday ?? 0),
        dailyLimit: Number(data.dailyLimit ?? prev?.dailyLimit ?? 2000),
        remainingCredits: Number(data.remainingCredits ?? prev?.remainingCredits ?? 0),
        hasApiKey: prev?.hasApiKey,
      }));
      setGeoItems(Array.isArray(data.items) ? (data.items as GeocodeResultItem[]) : []);
      setGeoLastMode(dryRun ? "preview" : "apply");
      setGeoLastSpent(Number(data.creditsSpentThisRun ?? 0));
      setGeoLastUpdated(Number(data.updatedCount ?? 0));

      if (!dryRun) {
        toast({
          title: `Đã gắn tọa độ cho ${Number(data.updatedCount ?? 0)} căn`,
          description: `Dùng ${Number(data.creditsSpentThisRun ?? 0)} credits trong lô này${data.stoppedByLimit ? " (đã chạm giới hạn ngày)." : "."}`,
          className: "bg-emerald-50 text-emerald-900 border-emerald-200",
        });
        await onDataChanged?.();
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Thử lại sau.";
      setGeoError(msg);
      toast({
        variant: "destructive",
        title: dryRun ? "Lỗi xem trước Geocode" : "Lỗi chạy Geocode",
        description: msg,
      });
    } finally {
      setGeoRunning(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="z-[100] max-h-[88dvh] overflow-y-auto rounded-2xl bg-white shadow-2xl sm:max-w-[700px]">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-[#1E332A]">
            Công cụ chuẩn hóa &amp; dữ liệu bản đồ (Admin)
          </DialogTitle>
          <DialogDescription className="text-xs text-stone-500">
            Mọi công cụ đều hỗ trợ xem trước (<code>--dry-run</code>) trước khi
            ghi vào Firestore. Chỉ tài khoản <strong>Admin / Giám đốc</strong> mới
            có quyền thực thi.
          </DialogDescription>
        </DialogHeader>

        {/* Tabs */}
        <div className="flex gap-1 rounded-xl bg-stone-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("fees")}
            className={cn(
              "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm",
              activeTab === "fees"
                ? "bg-[#2D4A3E] text-white shadow-xs"
                : "text-stone-600 hover:text-[#1E332A]",
            )}
          >
            <ReceiptText className="h-4 w-4" />
            <span>Chuẩn hóa chi phí từ SEO AI</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("geocode")}
            className={cn(
              "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm",
              activeTab === "geocode"
                ? "bg-[#2D4A3E] text-white shadow-xs"
                : "text-stone-600 hover:text-[#1E332A]",
            )}
          >
            <MapPin className="h-4 w-4" />
            <span>Gắn tọa độ bản đồ (Geocode)</span>
          </button>
        </div>

        {/* TAB 1: FEE NORMALIZER */}
        {activeTab === "fees" && (
          <div className="space-y-4 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-[#F7F8F5] p-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-700">
                  <span>Cỡ lô:</span>
                  {([25, 50] as const).map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setFeeBatchSize(size)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-xs font-bold transition-colors",
                        feeBatchSize === size
                          ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                          : "border-stone-300 bg-white text-stone-700 hover:border-stone-400",
                      )}
                    >
                      {size} căn
                    </button>
                  ))}
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-700">
                  <Checkbox
                    checked={includeNeedsReview}
                    onCheckedChange={(checked) =>
                      setIncludeNeedsReview(checked === true)
                    }
                  />
                  <span>Bao gồm căn cần rà soát (needsReview)</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={feeLoading || feeApplying}
                  onClick={() => void handleFeePreview(null)}
                  className="border-[#2D4A3E]/30 text-[#2D4A3E]"
                >
                  {feeLoading ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Xem trước (--dry-run)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    feeLoading || feeApplying || feePreviewItems.length === 0
                  }
                  onClick={() => void handleFeeApply()}
                  className="bg-[#2D4A3E] text-white hover:bg-[#233B31]"
                >
                  {feeApplying ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="mr-1.5 h-3.5 w-3.5 text-[#CDA533]" />
                  )}
                  Áp dụng lô ({feePreviewItems.length})
                </Button>
                {feeHasMore && feeNextCursor && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={feeLoading || feeApplying}
                    onClick={() => void handleFeePreview(feeNextCursor)}
                    className="border-[#CDA533]/60 bg-[#FAF7F0] text-[#7A5E14] hover:bg-[#F5EEDB]"
                  >
                    Lô tiếp theo
                    <ChevronRight className="ml-1 h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            {feeError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <div className="flex min-w-0 items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span className="break-words">{feeError}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={feeLoading || feeApplying}
                  onClick={() => void handleFeePreview(feeNextCursor)}
                  className="h-7 shrink-0 border-rose-300 bg-white px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Thử lại
                </Button>
              </div>
            )}

            {feeLastAppliedNote && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  {feeLastAppliedNote}{" "}
                  {feeHasMore && feeNextCursor
                    ? "Bấm 'Lô tiếp theo' để xử lý tiếp."
                    : ""}
                </span>
              </div>
            )}

            {feeStats && (
              <div className="grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
                <div className="rounded-xl border border-stone-200 bg-white p-2">
                  <p className="text-[10px] font-medium text-stone-500">Đã quét</p>
                  <p className="text-base font-bold tabular-nums text-stone-900">
                    {feeStats.scannedCount.toLocaleString("vi-VN")}
                  </p>
                  <p className="text-[9px] text-stone-400">
                    / {feeStats.totalApartments.toLocaleString("vi-VN")}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2">
                  <p className="text-[10px] font-medium text-emerald-700">Từ SEO AI</p>
                  <p className="text-base font-bold tabular-nums text-emerald-900">
                    {feeStats.updatedFromSeoCount.toLocaleString("vi-VN")}
                  </p>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-2">
                  <p className="text-[10px] font-medium text-sky-700">Mặc định CC</p>
                  <p className="text-base font-bold tabular-nums text-sky-900">
                    {feeStats.filledCondoDefaultCount.toLocaleString("vi-VN")}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-stone-50 p-2">
                  <p className="text-[10px] font-medium text-stone-500">Bỏ qua</p>
                  <p className="text-base font-bold tabular-nums text-stone-700">
                    {feeStats.skippedCount.toLocaleString("vi-VN")}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2">
                  <p className="text-[10px] font-medium text-amber-700">Cần rà soát</p>
                  <p className="text-base font-bold tabular-nums text-amber-900">
                    {feeStats.needsReviewCount.toLocaleString("vi-VN")}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-2">
                  <p className="text-[10px] font-medium text-rose-700">Lỗi</p>
                  <p className="text-base font-bold tabular-nums text-rose-900">
                    {feeStats.errorCount.toLocaleString("vi-VN")}
                  </p>
                </div>
              </div>
            )}

            {feePreviewItems.length > 0 ? (
              <div className="max-h-[300px] space-y-2 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50/50 p-2.5">
                {feePreviewItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-stone-200 bg-white p-2.5 text-xs"
                  >
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-[#1E332A]">
                        {formatHrCode(item.publicNumber, item.id)}
                        {item.district ? ` · ${item.district}` : ""}
                        {item.category === "condo" ? (
                          <span className="ml-1.5 rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">
                            Chung cư
                          </span>
                        ) : null}
                      </span>
                      {item.needsReview && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          <AlertTriangle className="h-3 w-3" />
                          needsReview
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      {item.diffs.map((d) => {
                        const badge = d.origin ? FEE_ORIGIN_BADGE[d.origin] : null;
                        return (
                          <div
                            key={d.field}
                            className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px]"
                          >
                            <span className="font-semibold text-stone-600">
                              {d.label}:
                            </span>
                            <span className="line-through text-rose-600/80">
                              {d.before || "(trống)"}
                            </span>
                            <span className="text-stone-400">→</span>
                            <span className="font-semibold text-emerald-700">
                              {d.after || "(trống)"}
                            </span>
                            {badge && (
                              <span
                                className={cn(
                                  "rounded-full border px-1.5 py-0 text-[9px] font-semibold",
                                  badge.className,
                                )}
                              >
                                {badge.label}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : feeStats ? (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs font-medium text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  {feeHasMore
                    ? "Chưa có căn nào cần cập nhật trong phần vừa quét. Bấm 'Lô tiếp theo' để quét tiếp."
                    : "Không có căn nào cần cập nhật trong bộ lọc hiện tại."}
                </span>
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-stone-200 p-4 text-center text-xs text-stone-500">
                Bấm <strong>Xem trước (--dry-run)</strong> để kiểm tra thay đổi{" "}
                <code>Cũ → Mới</code> trước khi áp dụng từng lô.
              </p>
            )}
          </div>
        )}

        {/* TAB 2: GEOCODE */}
        {activeTab === "geocode" && (
          <div className="space-y-4 pt-1">
            {geoStats && geoStats.hasApiKey === false && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div>
                  <p className="font-bold">Chưa cấu hình API Key Geoapify</p>
                  <p className="mt-0.5 text-amber-900/80">
                    Thêm biến môi trường <code>GEOAPIFY_API_KEY</code> (hoặc{" "}
                    <code>NEXT_PUBLIC_GEOAPIFY_API_KEY</code>) trước khi bấm chạy
                    thật. Chế độ xem trước vẫn hoạt động với 0 credit.
                  </p>
                </div>
              </div>
            )}

            {geoError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                <div className="flex min-w-0 items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span className="break-words">{geoError}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={geoLoading || geoRunning}
                  onClick={() => void loadGeoStats()}
                  className="h-7 shrink-0 border-rose-300 bg-white px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Thử lại
                </Button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div className="rounded-xl border border-stone-200 bg-[#F7F8F5] p-3">
                <p className="text-[11px] font-medium text-stone-500">
                  Đã gắn tọa độ
                </p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-[#1E332A]">
                  {geoLoading && !geoStats ? (
                    "..."
                  ) : !geoStats ? (
                    "—"
                  ) : (
                    <>
                      {geoStats.geocodedCount.toLocaleString("vi-VN")} /{" "}
                      {geoStats.totalApartments.toLocaleString("vi-VN")}
                    </>
                  )}
                </p>
              </div>
              <div className="rounded-xl border border-[#CDA533]/40 bg-[#FAF7EE] p-3">
                <p className="text-[11px] font-medium text-amber-800">
                  Credits dùng hôm nay
                </p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-[#1E332A]">
                  {geoLoading && !geoStats ? (
                    "..."
                  ) : !geoStats ? (
                    "—"
                  ) : (
                    <>
                      {geoStats.usedCreditsToday.toLocaleString("vi-VN")} /{" "}
                      {geoStats.dailyLimit.toLocaleString("vi-VN")}
                    </>
                  )}
                </p>
              </div>
              <div className="col-span-2 rounded-xl border border-stone-200 bg-white p-3 sm:col-span-1">
                <p className="text-[11px] font-medium text-stone-500">
                  Còn lại chưa gắn
                </p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-stone-900">
                  {geoLoading && !geoStats
                    ? "..."
                    : !geoStats
                      ? "—"
                      : geoStats.missingGeoCount.toLocaleString("vi-VN")}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white p-3">
              <p className="text-xs text-stone-600">
                Mặc định giữ <strong>2.000 credits/ngày</strong> (chừa ~1.000 cho
                lượt xem bản đồ). Pin công khai tự lệch ổn định để giấu số nhà.
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={geoRunning || geoLoading}
                  onClick={() => handleGeoRun(true)}
                  className="border-[#2D4A3E]/30 text-[#2D4A3E]"
                >
                  {geoRunning ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Xem trước (--dry-run)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    geoRunning ||
                    geoLoading ||
                    (geoStats !== null &&
                      (geoStats.remainingCredits <= 0 ||
                        geoStats.missingGeoCount <= 0 ||
                        geoStats.hasApiKey === false))
                  }
                  onClick={() => handleGeoRun(false)}
                  className="bg-[#2D4A3E] text-white hover:bg-[#233B31]"
                >
                  {geoRunning ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="mr-1.5 h-3.5 w-3.5 text-[#CDA533]" />
                  )}
                  Chạy lô tiếp theo (50 căn)
                </Button>
              </div>
            </div>

            {geoLastMode === "apply" && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Lô vừa chạy: gắn thành công <strong>{geoLastUpdated}</strong>{" "}
                  căn, tiêu tốn <strong>{geoLastSpent}</strong> credits.
                </span>
              </div>
            )}

            {geoItems.length > 0 && (
              <div className="max-h-[260px] space-y-1.5 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50/50 p-2.5">
                {geoItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-[#1E332A]">
                        {formatHrCode(item.publicNumber, item.id)}
                      </span>
                      {item.district ? (
                        <span className="text-stone-500"> · {item.district}</span>
                      ) : null}
                      {item.primaryQuery ? (
                        <p className="truncate text-[11px] text-stone-500">
                          {item.primaryQuery}
                        </p>
                      ) : null}
                      {item.error ? (
                        <p className="text-[11px] text-rose-600">{item.error}</p>
                      ) : null}
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        item.status === "geocoded"
                          ? "bg-emerald-100 text-emerald-800"
                          : item.status === "preview"
                            ? "bg-stone-100 text-stone-700"
                            : item.status === "stopped_limit"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-rose-100 text-rose-700",
                      )}
                    >
                      {item.status === "geocoded"
                        ? `OK · ${PRECISION_LABEL[item.precision || ""] || item.precision || ""}`
                        : item.status === "preview"
                          ? `${item.fallbackCount ? `+${item.fallbackCount} fallback` : "1 query"}`
                          : item.status === "stopped_limit"
                            ? "Dừng hạn mức"
                            : item.status === "not_found"
                              ? "Không tìm thấy"
                              : "Lỗi"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
