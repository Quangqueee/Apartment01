"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Eye,
  Loader2,
  MapPin,
  Play,
  ReceiptText,
  RotateCcw,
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
import { patchAdminBroadCacheItem } from "@/lib/admin-apartments-client";
import { touchMapPinsCacheSyncedAt } from "@/lib/map-pins-cache";
import { cn } from "@/lib/utils";
import {
  GEOCODE_BATCH_SIZE_OPTIONS,
  GEOCODE_CHUNK_MAX_DISTINCT_KEYS,
  GEOCODE_CHUNK_MAX_ITEMS,
  planGeocodeDryRunChunks,
  type GeocodeBatchSizeOption,
} from "@/lib/geocode-batch";
import {
  GEOCODE_SKIP_REASON_LABEL,
  applyConfirmedUpdatesToGeoStats,
  applyDryRunUpdatesToGeoStats,
  applyRequeueUpdatesToGeoStats,
  type AppliedGeocodeResultItem,
  type GeocodeDryRunMode,
  type GeocodeSkipReason,
  type GeocodeSkippedItemView,
  type GeocodeStatsView,
} from "@/lib/geocode-queue";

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

const GEO_CHUNK_TIMEOUT_MS = 75_000;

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

type GeocodeStats = GeocodeStatsView;

type GeocodeProviderBadgeKey = "internal_inherit" | "goong" | "geoapify";

const GEO_PROVIDER_META: Record<
  GeocodeProviderBadgeKey,
  { label: string; className: string }
> = {
  internal_inherit: {
    label: "Kế thừa nội bộ",
    className: "border-teal-200 bg-teal-50 text-teal-800",
  },
  goong: {
    label: "Goong",
    className: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
  geoapify: {
    label: "Geoapify",
    className: "border-stone-200 bg-stone-100 text-stone-700",
  },
};

const GEO_SKIP_REASON_BADGE: Record<GeocodeSkipReason, string> = {
  low_confidence: "border-amber-200 bg-amber-50 text-amber-800",
  not_found: "border-rose-200 bg-rose-50 text-rose-700",
  empty_address: "border-stone-300 bg-stone-100 text-stone-700",
};

interface GeocodeGeoPayload {
  lat: number;
  lng: number;
  precision: "exact" | "sub_alley" | "alley" | "street" | "district";
  source?: string;
  queryUsed?: string;
  geocodedAt?: string;
  confidence?: number;
  matchedDistrict?: string;
}

interface GeocodeDryRunItem {
  id: string;
  publicNumber: number | null;
  district: string;
  addressPreview: string;
  status: "ready" | "not_found" | "stopped_limit" | "error";
  provider?: GeocodeProviderBadgeKey | null;
  oldGeo: { lat: number; lng: number; precision: string } | null;
  newGeo: GeocodeGeoPayload | null;
  distanceMeters: number | null;
  lowConfidence: boolean;
  transientError?: boolean;
  skipReason?: GeocodeSkipReason | null;
  apiCalls?: number;
  creditsSpent: number;
  error?: string;
}

const GEO_REASON_LABEL: Record<string, string> = {
  city_or_district_centroid: "Trùng tâm TP/Quận",
  out_of_district_bounds: "Sai quận cũ",
  coarse_precision: "Mức thô (quận)",
  missing_precision: "Thiếu độ chính xác",
  invalid_coords: "Tọa độ lỗi",
  low_confidence: "Tin cậy thấp",
  suspect_cluster: "Dồn cụm",
};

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

  // Geocode state (quy trình 2 bước theo quận cũ, tách rõ Chưa quét mới & Tạm bỏ qua)
  const [geoStats, setGeoStats] = useState<GeocodeStats | null>(null);
  const [geoDistrict, setGeoDistrict] = useState<string>("");
  const [geoListTab, setGeoListTab] = useState<"missing" | "skipped" | "existing">("missing");
  const [geoMode, setGeoMode] = useState<GeocodeDryRunMode>("missing_only");
  const [geoBatchSize, setGeoBatchSize] = useState<GeocodeBatchSizeOption>(25);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoRunning, setGeoRunning] = useState(false);
  const [geoProgress, setGeoProgress] = useState<{ done: number; total: number } | null>(null);
  const [geoApplying, setGeoApplying] = useState(false);
  const [geoRequeuing, setGeoRequeuing] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoDryRunItems, setGeoDryRunItems] = useState<GeocodeDryRunItem[]>([]);
  const [geoSelectedIds, setGeoSelectedIds] = useState<Set<string>>(new Set());
  const [geoLastSpent, setGeoLastSpent] = useState(0);
  const [geoLastAppliedNote, setGeoLastAppliedNote] = useState<string | null>(null);
  const geoDirtyOnCloseRef = useRef(false);

  const handleDialogOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && geoDirtyOnCloseRef.current) {
        geoDirtyOnCloseRef.current = false;
        // Đồng bộ nhẹ cache bản đồ nội bộ trên trình duyệt khi đóng công cụ (0 lượt đọc Firestore)
        void touchMapPinsCacheSyncedAt(0);
      }
      onOpenChange(nextOpen);
    },
    [onOpenChange],
  );

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
      setGeoError(null);
      setFeeError(null);
      geoDirtyOnCloseRef.current = false;
    }
  }, [open, initialTab]);

  const getToken = useCallback(async () => {
    if (!user) throw new Error("Vui lòng đăng nhập lại bằng tài khoản Admin/Giám đốc.");
    const token = await user.getIdToken();
    if (!token) throw new Error("Không lấy được phiên đăng nhập. Vui lòng đăng nhập lại.");
    return token;
  }, [user]);

  const loadGeoStats = useCallback(
    async (districtOverride?: string) => {
      const targetDistrict =
        districtOverride !== undefined ? districtOverride : geoDistrict;
      setGeoLoading(true);
      setGeoError(null);
      try {
        const token = await getToken();
        const qs = targetDistrict
          ? `?district=${encodeURIComponent(targetDistrict)}`
          : "";
        const { ok, data } = await fetchJsonWithTimeout(
          `/api/apartments/geocode${qs}`,
          { headers: { Authorization: `Bearer ${token}` } },
          45_000,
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
    },
    [getToken, geoDistrict, toast],
  );

  useEffect(() => {
    if (open && activeTab === "geocode" && !authLoading) {
      void loadGeoStats(geoDistrict);
    }
  }, [open, activeTab, authLoading, geoDistrict, loadGeoStats]);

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

  const handleGeoDryRun = async (modeOverride?: GeocodeDryRunMode) => {
    if (!geoDistrict) {
      toast({
        variant: "destructive",
        title: "Vui lòng chọn quận cũ Hà Nội",
        description: "Hãy chọn 1 quận cụ thể trước khi chạy thử dry-run.",
      });
      return;
    }
    const effectiveMode = modeOverride ?? geoMode;
    if (modeOverride && modeOverride !== geoMode) {
      setGeoMode(modeOverride);
    }
    setGeoRunning(true);
    setGeoError(null);
    setGeoLastAppliedNote(null);
    setGeoDryRunItems([]);
    setGeoSelectedIds(new Set());
    setGeoLastSpent(0);
    try {
      const token = await getToken();
      const headers = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      };

      // Danh sách căn ứng viên lấy từ Bước 1 (0 credit) → ưu tiên tuyệt đối Chưa quét mới,
      // gom nhóm theo địa chỉ chuẩn hóa rồi chia lô nhỏ giới hạn số địa chỉ duy nhất/lô.
      const missingList = geoStats?.missingItems ?? [];
      const skippedList = geoStats?.skippedItems ?? [];
      const existingList = geoStats?.existingItems ?? [];
      const candidatePool =
        effectiveMode === "missing_only"
          ? missingList.map((i) => ({
              id: i.id,
              address: i.addressPreview,
              primaryQuery: i.primaryQuery,
            }))
          : effectiveMode === "skipped_only"
            ? skippedList.map((i) => ({
                id: i.id,
                address: i.addressPreview,
              }))
            : effectiveMode === "bad_only"
              ? existingList
                  .filter((i) => i.status === "bad")
                  .map((i) => ({
                    id: i.id,
                    address: i.addressPreview,
                  }))
              : [
                  ...missingList.map((i) => ({
                    id: i.id,
                    address: i.addressPreview,
                    primaryQuery: i.primaryQuery,
                  })),
                  ...existingList
                    .filter((i) => i.status === "bad")
                    .map((i) => ({
                      id: i.id,
                      address: i.addressPreview,
                    })),
                  ...skippedList.map((i) => ({
                    id: i.id,
                    address: i.addressPreview,
                  })),
                  ...existingList
                    .filter((i) => i.status === "valid")
                    .map((i) => ({
                      id: i.id,
                      address: i.addressPreview,
                    })),
                ];

      const planned = planGeocodeDryRunChunks(candidatePool, geoBatchSize, {
        maxDistinctKeysPerChunk: GEOCODE_CHUNK_MAX_DISTINCT_KEYS,
        maxItemsPerChunk: GEOCODE_CHUNK_MAX_ITEMS,
      });

      if (geoStats && planned.targetIds.length === 0) {
        toast({
          title: "Không có căn nào cần xử lý",
          description:
            effectiveMode === "missing_only" && skippedList.length > 0
              ? `Đã quét hết căn mới ở ${geoDistrict} (còn ${skippedList.length} căn ở nhóm Tạm bỏ qua).`
              : "Không có căn phù hợp với chế độ đã chọn trong quận này.",
        });
        return;
      }

      const chunks: Array<string[] | undefined> =
        planned.chunks.length > 0 ? planned.chunks : [undefined];
      const total = planned.targetIds.length || geoBatchSize;
      setGeoProgress({ done: 0, total });

      const allItems: GeocodeDryRunItem[] = [];
      let totalSpent = 0;
      let totalNewlySkipped = 0;
      let lastData: Record<string, unknown> = {};
      let stopReason: string | null = null;

      for (const chunk of chunks) {
        let result: { ok: boolean; data: Record<string, unknown> } | null = null;
        let chunkError: string | null = null;
        try {
          result = await fetchJsonWithTimeout(
            "/api/apartments/geocode",
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                action: "dry_run",
                district: geoDistrict,
                mode: effectiveMode,
                batchSize: chunk ? chunk.length : geoBatchSize,
                ...(chunk ? { ids: chunk } : {}),
              }),
            },
            GEO_CHUNK_TIMEOUT_MS,
          );
          if (!result.ok) {
            chunkError =
              typeof result.data.error === "string"
                ? result.data.error
                : "Không thể chạy thử dry-run.";
          }
        } catch (err) {
          chunkError = err instanceof Error ? err.message : "Lỗi mạng khi chạy thử.";
        }

        if (result && result.ok) {
          lastData = result.data;
          const items = Array.isArray(result.data.items)
            ? (result.data.items as GeocodeDryRunItem[])
            : [];
          const newlySkippedItems = Array.isArray(result.data.newlySkippedItems)
            ? (result.data.newlySkippedItems as GeocodeSkippedItemView[])
            : [];
          const clearedSkipIds = Array.isArray(result.data.clearedSkipIds)
            ? (result.data.clearedSkipIds as string[])
            : [];
          allItems.push(...items);
          totalNewlySkipped += newlySkippedItems.length;
          totalSpent += Number(
            result.data.apiCallsThisRun ?? result.data.creditsSpentThisRun ?? 0,
          );

          // Cập nhật tức thì số lượng & nhóm Chưa quét mới / Tạm bỏ qua tại chỗ (0 refetch)
          setGeoStats((prev) =>
            applyDryRunUpdatesToGeoStats(prev, {
              newlySkippedItems,
              clearedSkipIds,
              quota: {
                dateKey:
                  typeof result.data.dateKey === "string"
                    ? result.data.dateKey
                    : undefined,
                usedCreditsToday:
                  typeof result.data.usedCreditsToday === "number"
                    ? result.data.usedCreditsToday
                    : undefined,
                dailyLimit:
                  typeof result.data.dailyLimit === "number"
                    ? result.data.dailyLimit
                    : undefined,
                remainingCredits:
                  typeof result.data.remainingCredits === "number"
                    ? result.data.remainingCredits
                    : undefined,
              },
            }),
          );
          if (result.data.stoppedByLimit === true) {
            stopReason =
              "Đã chạm hạn mức / giới hạn tốc độ Goong — dừng an toàn (các căn chưa xong vẫn giữ trong hàng đợi, không đưa vào Tạm bỏ qua).";
          } else if (result.data.stoppedByTransientError === true) {
            stopReason =
              "Tạm dừng an toàn do lỗi mạng / máy chủ tra cứu tạm thời (không đưa vào nhóm Tạm bỏ qua).";
          }
        } else {
          // Luôn hiển thị lý do cụ thể cho từng căn của lô lỗi thay vì thất bại trắng trơn
          for (const id of chunk ?? []) {
            const known =
              missingList.find((i) => i.id === id) ??
              skippedList.find((i) => i.id === id) ??
              existingList.find((i) => i.id === id);
            allItems.push({
              id,
              publicNumber: known?.publicNumber ?? null,
              district: known?.district ?? geoDistrict,
              addressPreview: known?.addressPreview ?? "",
              status: "error",
              transientError: true,
              oldGeo: null,
              newGeo: null,
              distanceMeters: null,
              lowConfidence: false,
              creditsSpent: 0,
              error: chunkError ?? "Lô tra cứu thất bại tạm thời.",
            } as GeocodeDryRunItem);
          }
          stopReason = chunkError;
        }

        setGeoDryRunItems([...allItems]);
        setGeoProgress({ done: Math.min(total, allItems.length), total });
        setGeoLastSpent(totalSpent);
        if (stopReason) break;
      }

      // Mặc định CHỈ tích chọn các căn có độ tin cậy tốt; bỏ chọn (untick) sẵn các căn tin cậy thấp / tâm đường.
      setGeoSelectedIds(
        new Set(
          allItems
            .filter(
              (i) =>
                i.status === "ready" &&
                Boolean(i.newGeo) &&
                !i.lowConfidence &&
                i.newGeo?.precision !== "street" &&
                i.newGeo?.precision !== "district",
            )
            .map((i) => i.id),
        ),
      );
      setGeoStats((prev) =>
        prev
          ? {
              ...prev,
              dateKey: String(lastData.dateKey ?? prev.dateKey),
              usedCreditsToday: Number(lastData.usedCreditsToday ?? prev.usedCreditsToday),
              dailyLimit: Number(lastData.dailyLimit ?? prev.dailyLimit),
              remainingCredits: Number(lastData.remainingCredits ?? prev.remainingCredits),
            }
          : prev,
      );

      const readyCount = allItems.filter((i) => i.status === "ready").length;
      const inheritedCount = allItems.filter(
        (i) => i.status === "ready" && i.provider === "internal_inherit",
      ).length;
      const goongCount = allItems.filter(
        (i) => i.status === "ready" && i.provider === "goong",
      ).length;
      const geoapifyCount = allItems.filter(
        (i) => i.status === "ready" && i.provider === "geoapify",
      ).length;
      const lowConfCount = allItems.filter(
        (i) =>
          i.status === "ready" &&
          (i.lowConfidence ||
            i.newGeo?.precision === "street" ||
            i.newGeo?.precision === "district"),
      ).length;
      const errorCount = allItems.filter((i) => i.status === "error").length;
      const notFoundCount = allItems.filter((i) => i.status === "not_found").length;
      if (stopReason) setGeoError(stopReason);
      toast({
        variant: errorCount > 0 && readyCount === 0 ? "destructive" : undefined,
        title: `Dry-run xong (${geoDistrict})`,
        description: `${readyCount} hợp lệ (Kế thừa ${inheritedCount} · Goong ${goongCount} · Geoapify ${geoapifyCount}${lowConfCount > 0 ? ` · ${lowConfCount} tin cậy thấp bỏ chọn sẵn` : ""}) · ${notFoundCount} không thấy${totalNewlySkipped > 0 ? ` · ${totalNewlySkipped} đưa vào Tạm bỏ qua` : ""} · ${totalSpent} lượt gọi API. Chưa ghi tọa độ thật.`,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Thử lại sau.";
      setGeoError(msg);
      toast({
        variant: "destructive",
        title: "Lỗi chạy thử Dry-run",
        description: msg,
      });
    } finally {
      setGeoRunning(false);
      setGeoProgress(null);
    }
  };

  const handleGeoApplyConfirmed = async () => {
    const confirmedRows = geoDryRunItems.filter(
      (i) => i.status === "ready" && i.newGeo && geoSelectedIds.has(i.id),
    );
    const confirmed = confirmedRows.map((i) => ({ id: i.id, geo: i.newGeo! }));
    if (confirmed.length === 0) return;

    setGeoApplying(true);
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
          body: JSON.stringify({
            action: "apply_confirmed",
            district: geoDistrict || undefined,
            items: confirmed,
          }),
        },
        120_000,
      );
      if (!ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Không thể ghi đè tọa độ lên Firebase.",
        );
      }

      const appliedCount = Number(data.appliedCount ?? 0);
      const skippedManualCount = Number(data.skippedManualCount ?? 0);
      const rejectedCount = Number(data.rejectedCount ?? 0);
      const rawResults = Array.isArray(data.results)
        ? (data.results as Array<{
            id: string;
            status: "applied" | "skipped_manual" | "rejected" | "not_found";
            error?: string;
          }>)
        : [];
      const rowById = new Map(confirmedRows.map((row) => [row.id, row]));
      const appliedItemsFromServer: AppliedGeocodeResultItem[] = Array.isArray(
        data.appliedItems,
      )
        ? (data.appliedItems as AppliedGeocodeResultItem[]).map((item) => {
            const localRow = rowById.get(item.id);
            return {
              ...item,
              publicNumber: item.publicNumber ?? localRow?.publicNumber ?? null,
              addressPreview: item.addressPreview ?? localRow?.addressPreview ?? "",
            };
          })
        : confirmedRows.map((row) => ({
            id: row.id,
            publicNumber: row.publicNumber,
            district: row.district || geoDistrict,
            addressPreview: row.addressPreview,
            geo: row.newGeo!,
          }));

      const handledIds = new Set(
        rawResults.length > 0
          ? rawResults
              .filter(
                (r) =>
                  r.status === "applied" ||
                  r.status === "skipped_manual" ||
                  r.status === "not_found",
              )
              .map((r) => r.id)
          : appliedItemsFromServer.map((item) => item.id),
      );
      const rejectedErrorById = new Map(
        rawResults
          .filter((r) => r.status === "rejected" && r.error)
          .map((r) => [r.id, r.error!]),
      );

      // 1. Gỡ ngay các dòng vừa xử lý xong khỏi danh sách kết quả đang chờ (0 refetch)
      setGeoDryRunItems((prev) =>
        prev
          .filter((item) => !handledIds.has(item.id))
          .map((item) =>
            rejectedErrorById.has(item.id)
              ? { ...item, error: rejectedErrorById.get(item.id) }
              : item,
          ),
      );
      setGeoSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of handledIds) next.delete(id);
        return next;
      });

      // 2. Cập nhật tức thì số lượng & các tab danh sách tại chỗ + vá RAM cache admin
      if (appliedItemsFromServer.length > 0) {
        setGeoStats((prev) =>
          applyConfirmedUpdatesToGeoStats(prev, appliedItemsFromServer),
        );
        for (const applied of appliedItemsFromServer) {
          patchAdminBroadCacheItem(applied.id, { geo: applied.geo });
        }
        geoDirtyOnCloseRef.current = true;
      }

      setGeoLastAppliedNote(
        `Đã ghi đè ${appliedCount} căn lên Firebase (0 credit thêm)${skippedManualCount ? ` · bỏ qua ${skippedManualCount} căn ghim tay` : ""}${rejectedCount ? ` · từ chối ${rejectedCount} căn không đạt chuẩn` : ""}.`,
      );
      toast({
        title: `Đã cập nhật tọa độ ${appliedCount} căn`,
        description: `Quận ${geoDistrict} · cập nhật tức thì tại chỗ (không tải lại toàn kho).`,
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Thử lại sau.";
      setGeoError(msg);
      toast({
        variant: "destructive",
        title: "Lỗi ghi đè Firebase",
        description: msg,
      });
    } finally {
      setGeoApplying(false);
    }
  };

  const handleRequeueSkipped = async (ids?: string[]) => {
    if (!geoDistrict && (!ids || ids.length === 0)) return;
    setGeoRequeuing(true);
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
          body: JSON.stringify({
            action: "requeue_skipped",
            district: geoDistrict || undefined,
            ...(ids && ids.length > 0 ? { ids } : {}),
          }),
        },
        45_000,
      );
      if (!ok) {
        throw new Error(
          typeof data.error === "string"
            ? data.error
            : "Không thể đưa căn về lại hàng đợi mới.",
        );
      }
      const requeuedIds = Array.isArray(data.requeuedIds)
        ? (data.requeuedIds as string[])
        : [];
      if (requeuedIds.length > 0) {
        setGeoStats((prev) => applyRequeueUpdatesToGeoStats(prev, requeuedIds));
      }
      toast({
        title: `Đã đưa ${requeuedIds.length} căn về hàng đợi Chưa quét mới`,
        description: "0 credit sử dụng — có thể chạy thử lại ngay.",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Thử lại sau.";
      setGeoError(msg);
      toast({
        variant: "destructive",
        title: "Lỗi đưa lại hàng đợi",
        description: msg,
      });
    } finally {
      setGeoRequeuing(false);
    }
  };

  const toggleGeoSelectedId = (id: string) => {
    setGeoSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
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

        {/* TAB 2: GEOCODE (Quy trình 2 bước theo quận cũ Hà Nội) */}
        {activeTab === "geocode" && (
          <div className="space-y-4 pt-1">
            {geoStats && (
              <div
                className={cn(
                  "flex items-start gap-2 rounded-xl border p-3 text-xs",
                  geoStats.hasGoongApiKey
                    ? "border-indigo-200 bg-indigo-50/70 text-indigo-950"
                    : geoStats.hasGeoapifyApiKey
                      ? "border-sky-200 bg-sky-50/70 text-sky-950"
                      : "border-amber-300 bg-amber-50 text-amber-950",
                )}
              >
                {geoStats.hasApiKey === false ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                ) : (
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#2D4A3E]" />
                )}
                <div className="space-y-0.5">
                  <p className="font-bold">
                    {geoStats.hasGoongApiKey
                      ? "Đang bật kiến trúc 3 tầng: Kế thừa nội bộ (0đ) → Goong Maps (chính) → Geoapify (dự phòng)"
                      : geoStats.hasGeoapifyApiKey
                        ? "Đang chạy ở chế độ dự phòng: Kế thừa nội bộ (0đ) → Geoapify (chưa cấu hình GOONG_API_KEY)"
                        : "Chưa cấu hình GOONG_API_KEY hay GEOAPIFY_API_KEY — chỉ chạy Tầng 0 (Kế thừa nội bộ 0đ)"}
                  </p>
                  <p className="text-[11px] opacity-85">
                    {geoStats.hasGoongApiKey
                      ? "Chỉ gọi Forward Geocoding (<=5 req/s), tự gom trùng địa chỉ và dự phòng mượt sang Geoapify nếu Goong lỗi hoặc chạm hạn mức."
                      : "Khai báo biến môi trường server-only GOONG_API_KEY để kích hoạt định vị số nhà/ngõ Hà Nội độ chính xác cao từ Goong Maps."}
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
                  disabled={geoLoading || geoRunning || geoApplying}
                  onClick={() => void loadGeoStats(geoDistrict)}
                  className="h-7 shrink-0 border-rose-300 bg-white px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  Thử lại
                </Button>
              </div>
            )}

            {/* Thống kê tổng quan & quota */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div className="rounded-xl border border-stone-200 bg-[#F7F8F5] p-2.5">
                <p className="text-[10px] font-medium text-stone-500">Chưa quét mới</p>
                <p className="text-base font-bold tabular-nums text-stone-900">
                  {geoStats
                    ? (
                        geoStats.missingUnscannedCount ?? geoStats.missingGeoCount
                      ).toLocaleString("vi-VN")
                    : "..."}
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
                <p className="text-[10px] font-medium text-amber-800">Tạm bỏ qua</p>
                <p className="text-base font-bold tabular-nums text-amber-950">
                  {geoStats
                    ? (geoStats.skippedGeoCount ?? 0).toLocaleString("vi-VN")
                    : "..."}
                </p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5">
                <p className="text-[10px] font-medium text-rose-700">Nghi lỗi / Dồn tâm</p>
                <p className="text-base font-bold tabular-nums text-rose-900">
                  {geoStats ? (geoStats.badGeoCount ?? 0).toLocaleString("vi-VN") : "..."}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
                <p className="text-[10px] font-medium text-emerald-700">Ghim tay (khóa)</p>
                <p className="text-base font-bold tabular-nums text-emerald-900">
                  {geoStats ? (geoStats.manualCount ?? 0).toLocaleString("vi-VN") : "..."}
                </p>
              </div>
              <div className="col-span-2 rounded-xl border border-[#CDA533]/40 bg-[#FAF7EE] p-2.5 sm:col-span-1">
                <p className="text-[10px] font-medium text-amber-800">Credits hôm nay</p>
                <p className="text-base font-bold tabular-nums text-[#1E332A]">
                  {geoStats
                    ? `${geoStats.usedCreditsToday.toLocaleString("vi-VN")}/${geoStats.dailyLimit.toLocaleString("vi-VN")}`
                    : "..."}
                </p>
              </div>
            </div>

            {/* Bước 1: Bộ lọc quận cũ của Hà Nội */}
            <div className="space-y-2.5 rounded-xl border border-stone-200 bg-[#F7F8F5] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#1E332A]" htmlFor="geo-district-select">
                  Bước 1 — Chọn quận cũ Hà Nội (0 credit):
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="geo-district-select"
                    value={geoDistrict}
                    onChange={(e) => {
                      setGeoDistrict(e.target.value);
                      setGeoDryRunItems([]);
                      setGeoSelectedIds(new Set());
                      setGeoLastAppliedNote(null);
                    }}
                    className="h-8 rounded-lg border border-stone-300 bg-white px-2.5 text-xs font-semibold text-stone-800 outline-none focus:border-[#2D4A3E]"
                  >
                    <option value="">-- Chọn quận để quét --</option>
                    {(geoStats?.districts ?? []).map((d) => (
                      <option key={d.district} value={d.district}>
                        {d.district} (mới {d.missingUnscanned ?? d.missing} · bỏ qua {d.skipped ?? 0} · lỗi {d.bad} · chuẩn {d.valid + d.manual})
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={geoLoading || geoRunning || geoApplying || geoRequeuing}
                    onClick={() => void loadGeoStats(geoDistrict)}
                    className="h-8 border-[#2D4A3E]/30 px-2.5 text-xs text-[#2D4A3E]"
                  >
                    {geoLoading ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Eye className="mr-1 h-3.5 w-3.5" />
                    )}
                    Quét
                  </Button>
                </div>
              </div>

              {geoStats?.selectedSummary && (
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-semibold text-stone-700">
                    {geoStats.selectedSummary.district} ({geoStats.selectedSummary.total} căn):
                  </span>
                  <span className="rounded-full bg-stone-200 px-2 py-0.5 font-semibold text-stone-800">
                    Chưa quét mới: {geoStats.selectedSummary.missingUnscanned ?? geoStats.selectedSummary.missing}
                  </span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                    Tạm bỏ qua: {geoStats.selectedSummary.skipped ?? 0}
                  </span>
                  <span className="rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">
                    Nghi lỗi/dồn tâm: {geoStats.selectedSummary.bad}
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                    Hợp lệ: {geoStats.selectedSummary.valid}
                  </span>
                  <span className="rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-800">
                    Ghim tay (bảo vệ): {geoStats.selectedSummary.manual}
                  </span>
                </div>
              )}
            </div>

            {/* 3 nhóm tách bạch: (a) Chưa quét mới, (b) Tạm bỏ qua & (c) Đã cắm map */}
            {geoDistrict && geoStats && (
              <div className="space-y-2 rounded-xl border border-stone-200 bg-white p-2.5">
                <div className="flex gap-1 rounded-lg bg-stone-100 p-0.5 text-[11px] font-semibold sm:text-xs">
                  <button
                    type="button"
                    onClick={() => setGeoListTab("missing")}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1.5 transition-colors",
                      geoListTab === "missing"
                        ? "bg-white text-[#1E332A] shadow-xs"
                        : "text-stone-600 hover:text-stone-900",
                    )}
                  >
                    (a) Chưa quét mới ({(geoStats.missingItems ?? []).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeoListTab("skipped")}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1.5 transition-colors",
                      geoListTab === "skipped"
                        ? "bg-white text-amber-900 shadow-xs"
                        : "text-stone-600 hover:text-stone-900",
                    )}
                  >
                    (b) Tạm bỏ qua ({(geoStats.skippedItems ?? []).length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeoListTab("existing")}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1.5 transition-colors",
                      geoListTab === "existing"
                        ? "bg-white text-[#1E332A] shadow-xs"
                        : "text-stone-600 hover:text-stone-900",
                    )}
                  >
                    (c) Đã cắm map ({(geoStats.existingItems ?? []).length})
                  </button>
                </div>

                {geoListTab === "missing" ? (
                  <div className="max-h-[160px] space-y-1 overflow-y-auto pr-1">
                    {(geoStats.missingItems ?? []).length === 0 ? (
                      <p className="py-3 text-center text-xs text-stone-500">
                        {(geoStats.skippedItems ?? []).length > 0
                          ? `Đã quét hết căn mới ở ${geoDistrict} (còn ${(geoStats.skippedItems ?? []).length} căn ở tab Tạm bỏ qua).`
                          : `Không còn căn chưa cắm map ở quận ${geoDistrict}.`}
                      </p>
                    ) : (
                      (geoStats.missingItems ?? []).slice(0, 100).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-stone-100 bg-stone-50 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-[#1E332A]">
                              {formatHrCode(item.publicNumber, item.id)}
                            </span>
                            <span className="ml-1.5 text-stone-600">
                              {item.addressPreview || "(Chưa có địa chỉ)"}
                            </span>
                          </div>
                          <span className="shrink-0 rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-semibold text-stone-700">
                            Chưa quét
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                ) : geoListTab === "skipped" ? (
                  <div className="space-y-2">
                    {(geoStats.skippedItems ?? []).length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-1.5 text-[11px]">
                        <span className="text-amber-900">
                          Tự động quay lại hàng đợi <strong>Chưa quét mới</strong> khi sửa địa chỉ/quận.
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={geoRunning || geoApplying || geoRequeuing}
                            onClick={() => void handleGeoDryRun("skipped_only")}
                            className="h-7 border-amber-300 bg-white px-2 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            <Eye className="mr-1 h-3 w-3" />
                            Quét lại nhóm tạm bỏ qua
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={geoRunning || geoApplying || geoRequeuing}
                            onClick={() => void handleRequeueSkipped()}
                            className="h-7 border-stone-300 bg-white px-2 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                          >
                            {geoRequeuing ? (
                              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                            ) : (
                              <RotateCcw className="mr-1 h-3 w-3" />
                            )}
                            Đưa lại hàng đợi mới
                          </Button>
                        </div>
                      </div>
                    )}
                    <div className="max-h-[160px] space-y-1 overflow-y-auto pr-1">
                      {(geoStats.skippedItems ?? []).length === 0 ? (
                        <p className="py-3 text-center text-xs text-stone-500">
                          Không có căn nào đang tạm bỏ qua ở quận {geoDistrict}.
                        </p>
                      ) : (
                        (geoStats.skippedItems ?? []).slice(0, 100).map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-amber-100 bg-amber-50/30 px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-bold text-[#1E332A]">
                                {formatHrCode(item.publicNumber, item.id)}
                              </span>
                              <span className="ml-1.5 text-stone-600">
                                {item.addressPreview || "(Chưa có địa chỉ)"}
                              </span>
                              <p className="text-[10px] text-stone-400">
                                Đã thử {item.attemptCount} lần
                                {item.lastPrecision
                                  ? ` · mức ${PRECISION_LABEL[item.lastPrecision] || item.lastPrecision}`
                                  : ""}
                                {typeof item.lastConfidence === "number"
                                  ? ` · tin cậy ${Math.round(item.lastConfidence * 100)}%`
                                  : ""}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span
                                className={cn(
                                  "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                                  GEO_SKIP_REASON_BADGE[item.reason],
                                )}
                              >
                                {GEOCODE_SKIP_REASON_LABEL[item.reason]}
                              </span>
                              <button
                                type="button"
                                disabled={geoRunning || geoApplying || geoRequeuing}
                                onClick={() => void handleRequeueSkipped([item.id])}
                                title="Đưa căn này quay lại hàng đợi Chưa quét mới"
                                className="rounded-md border border-stone-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-stone-600 hover:border-stone-400 hover:text-stone-900 disabled:opacity-50"
                              >
                                Đưa lại
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="max-h-[160px] space-y-1 overflow-y-auto pr-1">
                    {(geoStats.existingItems ?? []).length === 0 ? (
                      <p className="py-3 text-center text-xs text-stone-500">
                        Chưa có căn nào đã cắm map ở quận {geoDistrict}.
                      </p>
                    ) : (
                      (geoStats.existingItems ?? []).slice(0, 100).map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-stone-100 bg-stone-50 px-2.5 py-1.5 text-[11px]"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-[#1E332A]">
                              {formatHrCode(item.publicNumber, item.id)}
                            </span>
                            <span className="ml-1.5 text-stone-600">
                              {item.addressPreview || "(Không rõ địa chỉ)"}
                            </span>
                            <p className="font-mono text-[10px] text-stone-400">
                              {item.lat.toFixed(5)}, {item.lng.toFixed(5)} · {PRECISION_LABEL[item.precision] || item.precision || "?"}
                              {item.confidence !== null ? ` · tin cậy ${(item.confidence * 100).toFixed(0)}%` : ""}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {item.status === "manual" ? (
                              <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800">
                                Ghim tay (bảo vệ)
                              </span>
                            ) : item.status === "valid" ? (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                Hợp lệ
                              </span>
                            ) : (
                              item.reasons.map((r) => (
                                <span
                                  key={r}
                                  className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-800"
                                >
                                  {GEO_REASON_LABEL[r] || r}
                                  {r === "suspect_cluster" && item.clusterCount
                                    ? ` (${item.clusterCount} căn)`
                                    : ""}
                                </span>
                              ))
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Bước 2: Dry-run gọi Goong / Geoapify (chưa ghi tọa độ thật lên Firebase) */}
            <div className="space-y-2.5 rounded-xl border border-stone-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-bold text-[#1E332A]">Bước 2 — Dry-run:</span>
                  <select
                    value={geoMode}
                    onChange={(e) => setGeoMode(e.target.value as GeocodeDryRunMode)}
                    className="h-8 rounded-lg border border-stone-300 bg-white px-2 text-xs font-medium text-stone-800"
                  >
                    <option value="missing_only">Chưa quét mới (ưu tiên)</option>
                    <option value="skipped_only">Quét lại nhóm Tạm bỏ qua</option>
                    <option value="bad_only">Chỉ căn nghi lỗi / dồn tâm</option>
                    <option value="regeocode_all">Cắm lại cả quận (trừ ghim tay)</option>
                  </select>
                  <div className="flex items-center gap-1">
                    {GEOCODE_BATCH_SIZE_OPTIONS.map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setGeoBatchSize(sz)}
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[11px] font-bold",
                          geoBatchSize === sz
                            ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                            : "border-stone-300 bg-white text-stone-700",
                        )}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    !geoDistrict ||
                    geoRunning ||
                    geoApplying ||
                    geoLoading ||
                    geoRequeuing
                  }
                  onClick={() => void handleGeoDryRun()}
                  className="border-[#2D4A3E]/40 text-[#2D4A3E]"
                >
                  {geoRunning ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  {geoRunning && geoProgress
                    ? `Đang tra cứu ${geoProgress.done}/${geoProgress.total} căn...`
                    : `Chạy thử Dry-run (${geoBatchSize} căn)`}
                </Button>
              </div>
              {geoRunning && geoProgress && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#1E332A]">
                    <span>
                      Tiến độ: {geoProgress.done}/{geoProgress.total} căn (
                      {Math.round(
                        (geoProgress.done / Math.max(1, geoProgress.total)) * 100,
                      )}
                      %)
                    </span>
                    <span className="tabular-nums text-stone-600">
                      Đã dùng {geoLastSpent} lượt gọi API
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                    <div
                      className="h-full rounded-full bg-[#2D4A3E] transition-all duration-300"
                      style={{
                        width: `${Math.max(
                          6,
                          Math.min(
                            100,
                            Math.round(
                              (geoProgress.done / Math.max(1, geoProgress.total)) * 100,
                            ),
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}
              <p className="text-[11px] text-stone-500">
                Dry-run tra cứu ưu tiên 3 tầng (Kế thừa nội bộ 0đ → Goong Forward Geocoding → Geoapify dự phòng), hiện rõ nguồn, độ tin cậy &amp; số lượt gọi thực tế nhưng{" "}
                <strong>KHÔNG ghi đè Firebase</strong> cho tới khi bạn bấm xác nhận ở Bước 3.
              </p>
            </div>

            {geoLastAppliedNote && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-medium text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{geoLastAppliedNote}</span>
              </div>
            )}

            {/* Kết quả dry-run + Bước 3: Xác nhận ghi đè */}
            {geoDryRunItems.length > 0 && (() => {
              const inheritedCount = geoDryRunItems.filter(
                (i) => i.status === "ready" && i.provider === "internal_inherit",
              ).length;
              const goongCount = geoDryRunItems.filter(
                (i) => i.status === "ready" && i.provider === "goong",
              ).length;
              const geoapifyCount = geoDryRunItems.filter(
                (i) => i.status === "ready" && i.provider === "geoapify",
              ).length;
              const lowConfidenceReadyCount = geoDryRunItems.filter(
                (i) =>
                  i.status === "ready" &&
                  (i.lowConfidence ||
                    i.newGeo?.precision === "street" ||
                    i.newGeo?.precision === "district"),
              ).length;
              return (
              <div className="space-y-2 rounded-xl border border-[#CDA533]/40 bg-[#FAF9F5] p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-[#1E332A]">
                      Xem trước Dry-run ({geoDryRunItems.length} căn · {geoLastSpent} lượt gọi API)
                    </p>
                    <p className="text-[10.5px] text-stone-600">
                      Nguồn: Kế thừa nội bộ <strong>{inheritedCount}</strong> · Goong{" "}
                      <strong>{goongCount}</strong> · Geoapify <strong>{geoapifyCount}</strong>
                      {lowConfidenceReadyCount > 0
                        ? ` · ${lowConfidenceReadyCount} căn mức đường/tin cậy thấp mặc định bỏ chọn`
                        : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={geoApplying || geoRunning || geoSelectedIds.size === 0}
                    onClick={() => void handleGeoApplyConfirmed()}
                    className="bg-[#2D4A3E] text-white hover:bg-[#233B31]"
                  >
                    {geoApplying ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="mr-1.5 h-3.5 w-3.5 text-[#CDA533]" />
                    )}
                    Bước 3: Xác nhận ghi đè Firebase ({geoSelectedIds.size})
                  </Button>
                </div>

                <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
                  {geoDryRunItems.map((item) => {
                    const isReady = item.status === "ready" && Boolean(item.newGeo);
                    const checked = geoSelectedIds.has(item.id);
                    const isLowConf =
                      item.lowConfidence ||
                      item.newGeo?.precision === "street" ||
                      item.newGeo?.precision === "district";
                    const providerKey = (item.provider ||
                      item.newGeo?.source) as GeocodeProviderBadgeKey | undefined;
                    const providerBadge = providerKey
                      ? GEO_PROVIDER_META[providerKey]
                      : undefined;
                    const callsCount =
                      typeof item.apiCalls === "number"
                        ? item.apiCalls
                        : item.creditsSpent;
                    const confidencePct =
                      typeof item.newGeo?.confidence === "number"
                        ? `${Math.round(item.newGeo.confidence * 100)}%`
                        : null;
                    return (
                      <div
                        key={item.id}
                        className={cn(
                          "flex items-start gap-2 rounded-lg border bg-white px-2.5 py-2 text-[11px]",
                          isReady && isLowConf
                            ? "border-amber-200 bg-amber-50/30"
                            : "border-stone-200",
                        )}
                      >
                        {isReady ? (
                          <Checkbox
                            className="mt-0.5"
                            checked={checked}
                            onCheckedChange={() => toggleGeoSelectedId(item.id)}
                          />
                        ) : (
                          <span className="mt-1 h-3.5 w-3.5 shrink-0" />
                        )}
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-[#1E332A]">
                              {formatHrCode(item.publicNumber, item.id)}
                            </span>
                            {providerBadge && (
                              <span
                                className={cn(
                                  "rounded-full border px-1.5 py-0 text-[9.5px] font-semibold",
                                  providerBadge.className,
                                )}
                              >
                                {providerBadge.label}
                              </span>
                            )}
                            <span className="truncate text-stone-600">
                              {item.addressPreview || "(Trống)"}
                            </span>
                          </div>
                          {isReady && item.newGeo && (
                            <p className="font-mono text-[10px] text-stone-600">
                              {item.oldGeo
                                ? `${item.oldGeo.lat.toFixed(5)},${item.oldGeo.lng.toFixed(5)} → `
                                : "Mới: "}
                              <strong className="text-emerald-700">
                                {item.newGeo.lat.toFixed(5)},{item.newGeo.lng.toFixed(5)}
                              </strong>
                              {item.distanceMeters !== null
                                ? ` (lệch ${item.distanceMeters.toLocaleString("vi-VN")}m)`
                                : ""}
                              {item.newGeo.matchedDistrict
                                ? ` · ${item.newGeo.matchedDistrict}`
                                : ""}
                            </p>
                          )}
                          {item.error && (
                            <p className="text-[10px] text-rose-600">{item.error}</p>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                              isReady
                                ? isLowConf
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-700",
                            )}
                          >
                            {isReady
                              ? `${PRECISION_LABEL[item.newGeo?.precision || ""] || item.newGeo?.precision}${confidencePct ? ` · ${confidencePct}` : ""}${isLowConf ? " (tin cậy thấp)" : ""}`
                              : item.status === "stopped_limit"
                                ? "Hết quota"
                                : item.status === "not_found"
                                  ? "Không tìm thấy"
                                  : "Lỗi"}
                          </span>
                          <span className="text-[9.5px] text-stone-500 tabular-nums">
                            {callsCount === 0 ? "0 lượt gọi" : `${callsCount} lượt gọi`}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })()}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
