"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderArchive,
  FolderDown,
  Images,
  Loader2,
  RotateCcw,
  Share2,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { copyToClipboard, getPageShareUrl } from "@/lib/web-share";
import {
  DEFAULT_DESKTOP_CONCURRENCY,
  DEFAULT_MOBILE_CONCURRENCY,
  IOS_FALLBACK_MAX_BYTES_PER_BATCH,
  IOS_FALLBACK_MAX_FILES_PER_BATCH,
  buildPreparedImagesZipFile,
  deliverZipFileSafely,
  detectDownloadEnvironment,
  formatFileSizeShort,
  partitionPreparedImages,
  prepareApartmentImages,
  sanitizeDownloadPrefix,
  savePreparedImagesIndividually,
  savePreparedImagesToDirectory,
  sharePreparedImageFiles,
  type DownloadEnvironment,
  type PrepareImagesProgress,
  type PrepareImagesResult,
  type PreparedImageBatch,
} from "@/lib/bulk-image-download";

type DeliveryIntent = "share" | "direct_files" | "zip" | "directory";
type DialogPhase = "select" | "preparing" | "ready" | "error";

export interface BulkImageDownloadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  images: string[];
  apartmentCode?: string;
  canDownload?: boolean;
}

function getWebViewDisplayName(app: DownloadEnvironment["webViewApp"], isEn: boolean): string {
  switch (app) {
    case "zalo":
      return "Zalo";
    case "facebook":
      return "Facebook";
    case "messenger":
      return "Messenger";
    case "instagram":
      return "Instagram";
    case "tiktok":
      return "TikTok";
    case "line":
      return "LINE";
    case "wechat":
      return "WeChat";
    default:
      return isEn ? "in-app browser" : "trình duyệt trong ứng dụng";
  }
}

export default function BulkImageDownloadDialog({
  open,
  onOpenChange,
  images,
  apartmentCode,
  canDownload = true,
}: BulkImageDownloadDialogProps) {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";

  const safeImages = useMemo(
    () => (Array.isArray(images) ? images.filter(Boolean) : []),
    [images],
  );
  const listingPrefix = useMemo(
    () => sanitizeDownloadPrefix(apartmentCode),
    [apartmentCode],
  );

  const [env, setEnv] = useState<DownloadEnvironment>(() =>
    detectDownloadEnvironment(),
  );
  const [phase, setPhase] = useState<DialogPhase>("select");
  const [selectedSet, setSelectedSet] = useState<Set<number>>(
    () => new Set(safeImages.map((_, idx) => idx)),
  );
  const [activeIntent, setActiveIntent] = useState<DeliveryIntent>("share");
  const [progress, setProgress] = useState<PrepareImagesProgress>({
    completed: 0,
    total: 0,
    succeeded: 0,
    failed: 0,
    percent: 0,
  });
  const [zipProgress, setZipProgress] = useState<number | null>(null);
  const [prepared, setPrepared] = useState<PrepareImagesResult | null>(null);
  const [preparedZipFile, setPreparedZipFile] = useState<File | null>(null);
  const [completedBatches, setCompletedBatches] = useState<Set<number>>(
    () => new Set(),
  );
  const [sharingBatchIndex, setSharingBatchIndex] = useState<number | null>(null);
  const [directSaveStatus, setDirectSaveStatus] = useState<{
    running: boolean;
    saved: number;
    total: number;
    done: boolean;
  } | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    tone: "neutral" | "success" | "warning" | "error";
    text: string;
  } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  const resetWorkingMemory = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPrepared(null);
    setPreparedZipFile(null);
    setCompletedBatches(new Set());
    setSharingBatchIndex(null);
    setDirectSaveStatus(null);
    setZipProgress(null);
    setStatusNotice(null);
  }, []);

  // Re-probe environment & initialize selection whenever dialog opens; release memory on close.
  useEffect(() => {
    if (open) {
      setEnv(detectDownloadEnvironment());
      setSelectedSet(new Set(safeImages.map((_, idx) => idx)));
      setPhase("select");
      setLinkCopied(false);
      resetWorkingMemory();
    } else {
      resetWorkingMemory();
      setPhase("select");
    }
  }, [open, safeImages, resetWorkingMemory]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  if (!canDownload || safeImages.length === 0) return null;

  const selectedCount = selectedSet.size;
  const allSelected = selectedCount === safeImages.length && safeImages.length > 0;
  const externalBrowserName = env.os === "ios" ? "Safari" : "Chrome";
  const webViewName = getWebViewDisplayName(env.webViewApp, isEn);

  const toggleIndex = (idx: number) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedSet(new Set(safeImages.map((_, idx) => idx)));
  };

  const clearSelection = () => {
    setSelectedSet(new Set());
  };

  const handleCopyPageLink = async () => {
    const url = getPageShareUrl();
    if (!url) return;
    const ok = await copyToClipboard(url);
    if (ok) {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2500);
    }
  };

  const handleCancelOperation = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setZipProgress(null);
    setDirectSaveStatus(null);
    setPhase("select");
    setStatusNotice({
      tone: "neutral",
      text: isEn
        ? "Cancelled. You can adjust your selection and try again."
        : "Đã hủy tải. Bạn có thể chọn lại ảnh và thử bất cứ lúc nào.",
    });
  };

  const handleBackToSelect = () => {
    resetWorkingMemory();
    setPhase("select");
  };

  const runZipAfterPrepare = async (
    result: PrepareImagesResult,
    signal: AbortSignal,
  ) => {
    setZipProgress(0);
    try {
      const zipFile = await buildPreparedImagesZipFile(
        result.files,
        listingPrefix,
        {
          onProgress: (percent) => {
            if (!signal.aborted) setZipProgress(percent);
          },
        },
      );
      if (signal.aborted) return;

      setPreparedZipFile(zipFile);
      setZipProgress(100);

      const delivery = await deliverZipFileSafely(zipFile, env, {
        fromDirectUserTap: false,
      });

      setPhase("ready");

      if (delivery.status === "needs_share_tap") {
        // iOS Standalone PWA: never navigate to blob URL; show dedicated tap button for native Share Sheet
        setStatusNotice({
          tone: "success",
          text: isEn
            ? "ZIP archive is ready. Tap the button below to save it cleanly without leaving the app."
            : "Tệp ZIP đã sẵn sàng. Chạm nút bên dưới để lưu vào Tệp mà không bị thoát khỏi ứng dụng.",
        });
        return;
      }

      if (delivery.status === "blocked") {
        setStatusNotice({
          tone: "warning",
          text: isEn
            ? `${webViewName} blocked the ZIP download. Copy the link and open it in ${externalBrowserName} to save photos directly.`
            : `${webViewName} không hỗ trợ tải tệp ZIP trực tiếp. Hãy bấm "Sao chép link trang" rồi mở bằng ${externalBrowserName} để lưu ảnh về Thư viện.`,
        });
        return;
      }

      if (delivery.status === "failed") {
        setStatusNotice({
          tone: "error",
          text: isEn
            ? "Could not start the ZIP download on this browser. Please try again or open in Safari/Chrome."
            : "Không thể khởi chạy tải tệp ZIP trên trình duyệt này. Vui lòng thử lại hoặc mở bằng Safari/Chrome.",
        });
        return;
      }

      if (env.isWebView) {
        setStatusNotice({
          tone: "warning",
          text: isEn
            ? `ZIP download requested (${zipFile.name}). If ${webViewName} does not save it automatically, copy the link above and open in ${externalBrowserName}.`
            : `Đã gửi lệnh tải tệp ${zipFile.name}. Nếu ${webViewName} không tự tải về máy, hãy sao chép link bên trên và mở bằng ${externalBrowserName} để lưu ảnh trực tiếp.`,
        });
      } else {
        setStatusNotice({
          tone: "success",
          text: isEn
            ? `Saved ${zipFile.name} (${result.files.length} photos).`
            : `Đã tải tệp ${zipFile.name} (${result.files.length} ảnh).`,
        });
      }
    } catch {
      if (signal.aborted) return;
      setPhase("ready");
      setStatusNotice({
        tone: "warning",
        text: env.isWebView
          ? isEn
            ? `Could not create or download the ZIP file inside ${webViewName}. Please copy the link and open it in ${externalBrowserName}.`
            : `Không thể tải tệp ZIP trong ${webViewName}. Hãy bấm "Sao chép link trang" và mở bằng ${externalBrowserName} để lưu ảnh trực tiếp.`
          : isEn
            ? "Could not package the ZIP archive. Please try again."
            : "Không thể nén tệp ZIP lúc này. Vui lòng thử lại.",
      });
    } finally {
      setZipProgress(null);
    }
  };

  const startPreparation = async (intent: DeliveryIntent) => {
    const selectedIndices = Array.from(selectedSet).sort((a, b) => a - b);
    if (selectedIndices.length === 0) return;

    // Desktop Folder Save: open native folder picker synchronously while user gesture is active!
    let prePickedDirHandle: unknown = null;
    if (intent === "directory") {
      const picker = (
        window as Window & {
          showDirectoryPicker?: (opts?: { mode?: string }) => Promise<unknown>;
        }
      ).showDirectoryPicker;
      if (typeof picker !== "function") {
        setStatusNotice({
          tone: "warning",
          text: isEn
            ? "Your browser does not support direct folder saving. Please use ZIP download instead."
            : "Trình duyệt hiện tại chưa hỗ trợ chọn thư mục trực tiếp. Bạn hãy dùng nút Tải tệp ZIP nhé.",
        });
        return;
      }
      try {
        prePickedDirHandle = await picker({ mode: "readwrite" });
      } catch (err) {
        const name =
          err && typeof err === "object" && "name" in err
            ? String((err as { name?: unknown }).name)
            : "";
        if (name === "AbortError") {
          // User cancelled folder picker — stay cleanly on selection view
          return;
        }
        setStatusNotice({
          tone: "warning",
          text: isEn
            ? "Could not open the folder picker. You can still download the ZIP archive."
            : "Không mở được hộp thoại chọn thư mục. Bạn vẫn có thể tải tệp ZIP bình thường.",
        });
        return;
      }
    }

    resetWorkingMemory();
    setActiveIntent(intent);
    setPhase("preparing");
    setProgress({
      completed: 0,
      total: selectedIndices.length,
      succeeded: 0,
      failed: 0,
      percent: 0,
    });

    const controller = new AbortController();
    abortRef.current = controller;

    const concurrency =
      env.os === "desktop"
        ? DEFAULT_DESKTOP_CONCURRENCY
        : DEFAULT_MOBILE_CONCURRENCY;

    const result = await prepareApartmentImages({
      urls: safeImages,
      selectedIndices,
      apartmentCode: listingPrefix,
      platform: env.platform,
      concurrency,
      signal: controller.signal,
      onProgress: (nextProgress) => {
        if (!controller.signal.aborted) {
          setProgress(nextProgress);
        }
      },
    });

    if (controller.signal.aborted || result.aborted) {
      return;
    }

    setPrepared(result);

    if (result.files.length === 0) {
      setPhase("error");
      if (result.allCorsBlocked) {
        setStatusNotice({
          tone: "warning",
          text: isEn
            ? "Direct bulk saving is temporarily unavailable from the photo host. Please tap any photo to open it full-screen and long-press to save, or try again later."
            : "Tính năng tải hàng loạt trực tiếp hiện đang bị tạm chặn từ kho ảnh. Bạn hãy chạm vào từng ảnh để phóng to rồi nhấn giữ lưu về máy, hoặc thử lại sau nhé.",
        });
      } else {
        setStatusNotice({
          tone: "error",
          text: isEn
            ? "Could not load the selected photos right now. Please check your connection and try again."
            : "Không tải được các ảnh đã chọn lúc này. Vui lòng kiểm tra kết nối mạng và thử lại.",
        });
      }
      return;
    }

    if (intent === "zip") {
      await runZipAfterPrepare(result, controller.signal);
      return;
    }

    if (intent === "directory" && prePickedDirHandle) {
      setDirectSaveStatus({
        running: true,
        saved: 0,
        total: result.files.length,
        done: false,
      });
      const dirResult = await savePreparedImagesToDirectory(result.files, {
        signal: controller.signal,
        onProgress: (saved, total) => {
          if (!controller.signal.aborted) {
            setDirectSaveStatus({ running: true, saved, total, done: false });
          }
        },
        showDirectoryPickerImpl: async () =>
          prePickedDirHandle as Parameters<
            typeof savePreparedImagesToDirectory
          >[1] extends { showDirectoryPickerImpl?: () => Promise<infer H> }
            ? H
            : never,
      });
      if (controller.signal.aborted) return;

      setDirectSaveStatus({
        running: false,
        saved: dirResult.savedCount,
        total: result.files.length,
        done: true,
      });
      setPhase("ready");
      setStatusNotice({
        tone: dirResult.failedCount > 0 ? "warning" : "success",
        text:
          dirResult.failedCount > 0
            ? isEn
              ? `Saved ${dirResult.savedCount}/${result.files.length} photos into the selected folder.`
              : `Đã lưu ${dirResult.savedCount}/${result.files.length} ảnh vào thư mục đã chọn.`
            : isEn
              ? `Saved all ${dirResult.savedCount} JPG photos straight into your folder!`
              : `Đã lưu trực tiếp ${dirResult.savedCount} ảnh vào thư mục đã chọn!`,
      });
      return;
    }

    if (intent === "direct_files") {
      setPhase("ready");
      setDirectSaveStatus({
        running: true,
        saved: 0,
        total: result.files.length,
        done: false,
      });
      const saveResult = await savePreparedImagesIndividually(result.files, {
        signal: controller.signal,
        onProgress: (saved, total) => {
          if (!controller.signal.aborted) {
            setDirectSaveStatus({ running: true, saved, total, done: false });
          }
        },
      });
      if (controller.signal.aborted) return;

      setDirectSaveStatus({
        running: false,
        saved: saveResult.savedCount,
        total: result.files.length,
        done: true,
      });
      setStatusNotice({
        tone: saveResult.failedCount > 0 ? "warning" : "success",
        text: isEn
          ? `Sent ${saveResult.savedCount} photos to your device downloads. Check your Gallery or Downloads folder.`
          : `Đã lưu ${saveResult.savedCount} ảnh rời về máy. Bạn kiểm tra trong Thư viện ảnh hoặc mục Tải xuống nhé.`,
      });
      return;
    }

    // intent === "share" (iOS Safari/Chrome/PWA & Android Share):
    // Transition cleanly to Step 2 so CTV taps once with a fresh user gesture.
    setPhase("ready");
    setStatusNotice(null);
  };

  const handleShareBatch = async (batch: PreparedImageBatch) => {
    setSharingBatchIndex(batch.batchIndex);
    const isIosFlow = env.platform === "ios";
    try {
      const outcome = await sharePreparedImageFiles(
        batch.files.map((item) => item.file),
        {
          title:
            batch.totalBatches > 1
              ? `${listingPrefix} (${batch.startOrder}-${batch.endOrder})`
              : listingPrefix,
        },
      );

      if (outcome === "shared") {
        setCompletedBatches((prev) => {
          const next = new Set(prev);
          next.add(batch.batchIndex);
          return next;
        });
        setStatusNotice({
          tone: "success",
          text:
            batch.totalBatches > 1
              ? isEn
                ? `Completed batch ${batch.batchIndex + 1}/${batch.totalBatches} (photos ${batch.startOrder}–${batch.endOrder}).`
                : isIosFlow
                  ? `Đã hoàn tất lưu đợt ${batch.batchIndex + 1}/${batch.totalBatches} (${batch.startOrder}–${batch.endOrder}).`
                  : `Đã gửi đợt ${batch.batchIndex + 1}/${batch.totalBatches} (${batch.startOrder}–${batch.endOrder}).`
              : isEn
                ? isIosFlow
                  ? `Saved ${batch.files.length} photo${batch.files.length === 1 ? "" : "s"}.`
                  : `Sent ${batch.files.length} photo${batch.files.length === 1 ? "" : "s"}.`
                : isIosFlow
                  ? `Đã lưu ${batch.files.length} ảnh.`
                  : `Đã gửi ${batch.files.length} ảnh thành công.`,
        });
      } else if (outcome === "cancelled") {
        // Requirement A.3: Closing the OS sheet is normal — keep prepared files intact with no error.
        setStatusNotice({
          tone: "neutral",
          text: isEn
            ? isIosFlow
              ? "Options closed. Your photos are still ready — tap again anytime."
              : "Share sheet closed. Your photos are still ready — tap again whenever you want."
            : isIosFlow
              ? "Đã đóng bảng tùy chọn. Bộ ảnh vẫn sẵn sàng — bấm lại ngay mà không cần tải lại."
              : "Đã đóng bảng gửi ảnh. Bộ ảnh vẫn sẵn sàng — bạn có thể bấm lại ngay.",
        });
      } else {
        if (
          isIosFlow &&
          prepared &&
          prepared.batches.length === 1 &&
          batch.files.length > 1
        ) {
          const fallbackBatches = partitionPreparedImages(prepared.files, {
            maxFilesPerBatch: IOS_FALLBACK_MAX_FILES_PER_BATCH,
            maxBytesPerBatch: IOS_FALLBACK_MAX_BYTES_PER_BATCH,
          });
          if (fallbackBatches.length > 1) {
            setPrepared((prev) =>
              prev
                ? {
                    ...prev,
                    batches: fallbackBatches,
                    splitReason: "browser_rejected",
                  }
                : prev,
            );
            setCompletedBatches(new Set());
            setStatusNotice({
              tone: "warning",
              text: isEn
                ? `Your browser couldn't save all photos at once, so they've been split into ${fallbackBatches.length} smaller batches below.`
                : `Trình duyệt không hỗ trợ lưu trọn bộ cùng lúc nên đã tự động chia thành ${fallbackBatches.length} đợt gọn hơn bên dưới.`,
            });
            return;
          }
        }
        setStatusNotice({
          tone: "warning",
          text: isEn
            ? isIosFlow
              ? "Could not open save options for this batch. Try downloading the .ZIP archive below."
              : "Your browser could not open the share sheet for this batch. Try saving individual photos or downloading the .ZIP below."
            : isIosFlow
              ? "Chưa mở được bảng lưu ảnh cho đợt này. Bạn có thể tải tệp .ZIP bên dưới."
              : "Trình duyệt chưa mở được bảng gửi ảnh cho đợt này. Bạn có thể lưu ảnh rời hoặc tải tệp .ZIP bên dưới.",
        });
      }
    } finally {
      setSharingBatchIndex(null);
    }
  };

  const handleSharePreparedZipOnIosPwa = async () => {
    if (!preparedZipFile) return;
    const delivery = await deliverZipFileSafely(preparedZipFile, env, {
      fromDirectUserTap: true,
    });
    if (delivery.status === "shared") {
      setStatusNotice({
        tone: "success",
        text: isEn
          ? `Saved ${preparedZipFile.name}.`
          : `Đã mở lưu tệp ${preparedZipFile.name}.`,
      });
    } else if (delivery.status === "cancelled") {
      setStatusNotice({
        tone: "neutral",
        text: isEn
          ? "Options closed. Your ZIP archive is still ready below."
          : "Đã đóng bảng tùy chọn. Tệp ZIP vẫn sẵn sàng bên dưới.",
      });
    } else {
      setStatusNotice({
        tone: "warning",
        text: isEn
          ? "Could not save the ZIP archive in standalone app mode. Please use the direct Save photos option instead."
          : "Không mở được tệp ZIP trong chế độ ứng dụng. Bạn hãy dùng nút lưu ảnh trực tiếp ở trên nhé.",
      });
    }
  };

  const handleFallbackZipFromReady = async () => {
    if (!prepared || prepared.files.length === 0) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setActiveIntent("zip");
    await runZipAfterPrepare(prepared, controller.signal);
  };

  const handleDirectSaveFromReady = async () => {
    if (!prepared || prepared.files.length === 0) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setActiveIntent("direct_files");
    setDirectSaveStatus({
      running: true,
      saved: 0,
      total: prepared.files.length,
      done: false,
    });
    const saveResult = await savePreparedImagesIndividually(prepared.files, {
      signal: controller.signal,
      onProgress: (saved, total) => {
        if (!controller.signal.aborted) {
          setDirectSaveStatus({ running: true, saved, total, done: false });
        }
      },
    });
    if (controller.signal.aborted) return;
    setDirectSaveStatus({
      running: false,
      saved: saveResult.savedCount,
      total: prepared.files.length,
      done: true,
    });
    setStatusNotice({
      tone: saveResult.failedCount > 0 ? "warning" : "success",
      text: isEn
        ? `Sent ${saveResult.savedCount} photos to your device downloads.`
        : `Đã lưu ${saveResult.savedCount} ảnh rời về máy.`,
    });
  };

  const totalPreparedBytes = prepared
    ? prepared.files.reduce((sum, item) => sum + item.sizeBytes, 0)
    : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="z-[85] bg-black/70 backdrop-blur-[2px]"
        className={cn(
          "dialog-sheet-mobile z-[85] flex flex-col gap-0 overflow-hidden border-stone-200 bg-white p-0 shadow-2xl [&>button]:hidden",
          "sm:max-w-xl sm:rounded-2xl sm:max-h-[88dvh]",
          "max-sm:rounded-t-[1.75rem] max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0",
        )}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-stone-200/80 px-5 pt-4 pb-3.5 shrink-0">
          <div className="min-w-0 space-y-0.5">
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-stone-900">
              <Images className="h-4 w-4 shrink-0 text-[#9b8052]" />
              {isEn ? "Save apartment photos" : "Tải ảnh căn hộ"}
            </DialogTitle>
            <DialogDescription className="text-xs text-stone-500">
              {isEn
                ? `Code ${listingPrefix} · ${selectedCount}/${safeImages.length} selected`
                : `Mã căn ${listingPrefix} · Đã chọn ${selectedCount}/${safeImages.length} ảnh`}
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={isEn ? "Close" : "Đóng"}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y px-5 py-4 space-y-4">
          {/* WebView Notice (only for in-app browsers like Zalo/Facebook/Messenger; never standalone PWA) */}
          {env.isWebView && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 space-y-2.5 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <ExternalLink className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                <div className="space-y-1 leading-relaxed">
                  <p className="font-semibold">
                    {isEn
                      ? `You are viewing inside ${webViewName}`
                      : `Bạn đang mở link trong ${webViewName}`}
                  </p>
                  <p className="text-amber-900/90">
                    {isEn
                      ? `To save multiple photos straight to your Photos gallery, tap the menu icon (⋯) and choose "Open in ${externalBrowserName}", or copy the link below.`
                      : `Để lưu thẳng nhiều ảnh vào Thư viện ảnh, hãy bấm dấu ba chấm (⋯) góc màn hình → chọn "Mở bằng ${externalBrowserName}", hoặc sao chép link bên dưới.`}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyPageLink}
                className="h-8 w-full border-amber-300 bg-white text-xs font-semibold text-amber-950 hover:bg-amber-100"
              >
                {linkCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    {isEn ? "Link copied!" : "Đã sao chép link trang"}
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    {isEn
                      ? `Copy link to open in ${externalBrowserName}`
                      : `Sao chép link để mở bằng ${externalBrowserName}`}
                  </>
                )}
              </Button>
            </div>
          )}

          {/* Status Banner (if any) */}
          {statusNotice && (
            <div
              role="status"
              className={cn(
                "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed",
                statusNotice.tone === "success" &&
                  "border-emerald-200 bg-emerald-50 text-emerald-900",
                statusNotice.tone === "warning" &&
                  "border-amber-200 bg-amber-50 text-amber-950",
                statusNotice.tone === "error" &&
                  "border-red-200 bg-red-50 text-red-800",
                statusNotice.tone === "neutral" &&
                  "border-stone-200 bg-stone-50 text-stone-700",
              )}
            >
              {statusNotice.tone === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              ) : (
                <AlertCircle
                  className={cn(
                    "h-4 w-4 shrink-0 mt-0.5",
                    statusNotice.tone === "error"
                      ? "text-red-600"
                      : statusNotice.tone === "warning"
                        ? "text-amber-700"
                        : "text-stone-500",
                  )}
                />
              )}
              <span>{statusNotice.text}</span>
            </div>
          )}

          {/* PHASE 1: SELECT PHOTOS */}
          {phase === "select" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={allSelected ? clearSelection : selectAll}
                    className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 transition-colors hover:border-[#cda533] hover:bg-[#faf7f0]"
                  >
                    {allSelected
                      ? isEn
                        ? "Deselect all"
                        : "Bỏ chọn tất cả"
                      : isEn
                        ? "Select all"
                        : "Chọn tất cả"}
                  </button>
                  {selectedCount > 0 && !allSelected && (
                    <button
                      type="button"
                      onClick={clearSelection}
                      className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-600 transition-colors hover:bg-stone-50"
                    >
                      {isEn ? "Clear" : "Bỏ chọn"}
                    </button>
                  )}
                </div>
                <span className="text-[11px] text-stone-500">
                  {isEn
                    ? `Filenames: ${listingPrefix}-01.jpg ...`
                    : `Tên tệp: ${listingPrefix}-01.jpg ...`}
                </span>
              </div>

              {/* Thumbnail Grid */}
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {safeImages.map((url, idx) => {
                  const selected = selectedSet.has(idx);
                  const orderLabel = String(idx + 1).padStart(2, "0");
                  return (
                    <button
                      key={`${url}-${idx}`}
                      type="button"
                      role="checkbox"
                      aria-checked={selected}
                      aria-label={
                        isEn ? `Photo ${idx + 1}` : `Ảnh ${idx + 1}`
                      }
                      onClick={() => toggleIndex(idx)}
                      className={cn(
                        "group relative aspect-square overflow-hidden rounded-xl border-2 bg-stone-100 text-left transition-all active:scale-[0.98]",
                        selected
                          ? "border-[#2D4A3E] ring-2 ring-[#2D4A3E]/20"
                          : "border-transparent opacity-70 hover:opacity-100",
                      )}
                    >
                      <img
                        src={url}
                        alt={isEn ? `Photo ${idx + 1}` : `Ảnh ${idx + 1}`}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                      <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
                        {orderLabel}
                      </span>
                      <span
                        className={cn(
                          "absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full border text-white shadow-xs transition-colors",
                          selected
                            ? "border-[#2D4A3E] bg-[#2D4A3E]"
                            : "border-white/90 bg-black/35",
                        )}
                      >
                        {selected && <Check className="h-3 w-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {env.platform === "ios" && (
                <p className="text-[11px] leading-relaxed text-stone-500">
                  {isEn
                    ? 'Photos are prepared as JPG on your device. Once ready, tap once and choose "Save Images" to save them all to Photos.'
                    : 'Ảnh được chuẩn hóa sang JPG ngay trên máy. Chuẩn bị xong chỉ cần bấm một lần rồi chọn "Lưu hình ảnh" vào Thư viện.'}
                </p>
              )}

              {env.platform === "android" && (
                <p className="text-[11px] leading-relaxed text-stone-500">
                  {isEn
                    ? 'Tip: The first time you save multiple photos, tap "Allow" if your browser asks permission for multiple downloads.'
                    : 'Mẹo: Lần đầu lưu nhiều ảnh, nếu trình duyệt hỏi quyền tải nhiều tệp thì chọn "Cho phép" để lưu đủ bộ ảnh.'}
                </p>
              )}
            </div>
          )}

          {/* PHASE 2: PREPARING / PROGRESS */}
          {phase === "preparing" && (
            <div className="space-y-4 py-4">
              <div className="flex flex-col items-center text-center space-y-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#faf7f0] border border-[#cda533]/40">
                  <Loader2 className="h-6 w-6 animate-spin text-[#9b8052]" />
                </div>
                <p className="text-sm font-bold text-stone-900">
                  {zipProgress !== null
                    ? isEn
                      ? "Packaging ZIP archive..."
                      : "Đang đóng gói tệp ZIP..."
                    : isEn
                      ? `Preparing photos (${progress.completed}/${progress.total})...`
                      : `Đang chuẩn bị ảnh (${progress.completed}/${progress.total})...`}
                </p>
                <p className="text-xs text-stone-500 max-w-xs">
                  {isEn
                    ? "Preparing crisp JPG photos right on your device for smooth gallery saving."
                    : "Đang nạp trực tiếp và chuẩn hóa sang ảnh JPG ngay trên thiết bị để lưu mượt vào Thư viện."}
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium text-stone-600">
                  <span>
                    {zipProgress !== null
                      ? isEn
                        ? "Creating ZIP"
                        : "Nén tệp ZIP"
                      : isEn
                        ? `Loaded ${progress.succeeded} photos`
                        : `Đã chuẩn bị ${progress.succeeded}/${progress.total} ảnh`}
                  </span>
                  <span className="font-bold text-[#9b8052]">
                    {zipProgress !== null ? zipProgress : progress.percent}%
                  </span>
                </div>
                <Progress
                  value={zipProgress !== null ? zipProgress : progress.percent}
                  className="h-2 w-full bg-stone-100 [&>div]:bg-[#cda533]"
                />
                {progress.failed > 0 && (
                  <p className="text-[11px] text-amber-700">
                    {isEn
                      ? `Skipped ${progress.failed} unavailable photo(s).`
                      : `Đã bỏ qua ${progress.failed} ảnh bị lỗi, vẫn tiếp tục giữ các ảnh hợp lệ.`}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* PHASE 3: READY (STEP 2 INSTANT TAP) */}
          {phase === "ready" && prepared && (
            <div className="space-y-4">
              <div className="rounded-xl border border-stone-200 bg-stone-50/80 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-stone-900">
                    {isEn
                      ? `${prepared.files.length} JPG photo(s) ready`
                      : `Đã sẵn sàng ${prepared.files.length} ảnh JPG`}
                  </span>
                  <span className="rounded-full bg-white border border-stone-200 px-2.5 py-0.5 text-[11px] font-semibold text-stone-600">
                    {formatFileSizeShort(totalPreparedBytes)}
                  </span>
                </div>
                {prepared.failed.length > 0 && (
                  <p className="text-xs text-amber-800">
                    {isEn
                      ? `Skipped ${prepared.failed.length} photo(s) that could not be loaded. All ${prepared.files.length} valid photos are ready below.`
                      : `Đã bỏ qua ${prepared.failed.length} ảnh bị lỗi kết nối hoặc không tồn tại. ${prepared.files.length} ảnh hợp lệ còn lại đã sẵn sàng bên dưới.`}
                  </p>
                )}
              </div>

              {/* Direct save progress indicator (Android individual files or Desktop folder) */}
              {directSaveStatus && (
                <div className="space-y-1.5 rounded-xl border border-stone-200 bg-white p-3.5">
                  <div className="flex items-center justify-between text-xs font-medium text-stone-700">
                    <span>
                      {directSaveStatus.running
                        ? isEn
                          ? `Saving photo ${directSaveStatus.saved}/${directSaveStatus.total}...`
                          : `Đang lưu ảnh ${directSaveStatus.saved}/${directSaveStatus.total}...`
                        : isEn
                          ? `Saved ${directSaveStatus.saved}/${directSaveStatus.total} photos`
                          : `Đã lưu ${directSaveStatus.saved}/${directSaveStatus.total} ảnh`}
                    </span>
                    <span className="font-bold text-emerald-700">
                      {directSaveStatus.total > 0
                        ? Math.round(
                            (directSaveStatus.saved / directSaveStatus.total) *
                              100,
                          )
                        : 100}
                      %
                    </span>
                  </div>
                  <Progress
                    value={
                      directSaveStatus.total > 0
                        ? Math.round(
                            (directSaveStatus.saved / directSaveStatus.total) *
                              100,
                          )
                        : 100
                    }
                    className="h-2 w-full bg-stone-100 [&>div]:bg-emerald-600"
                  />
                </div>
              )}

              {/* Step 2 Native Save / Share Buttons (iOS Single-Tap Save & Android Quick Send) */}
              {activeIntent === "share" && prepared.batches.length > 0 && (
                <div className="space-y-2.5">
                  {prepared.batches.length > 1 && (
                    <p className="text-xs text-stone-600 leading-relaxed">
                      {env.platform === "ios"
                        ? prepared.splitReason === "size_limit"
                          ? isEn
                            ? `This photo set is very large, so it was split into ${prepared.batches.length} batches for reliable saving:`
                            : `Bộ ảnh có dung lượng rất lớn nên đã tự động chia thành ${prepared.batches.length} đợt để lưu ổn định:`
                          : isEn
                            ? `Your browser works best with smaller batches — tap each of the ${prepared.batches.length} batches below:`
                            : `Trình duyệt chỉ hỗ trợ lưu theo từng đợt gọn — chạm lần lượt ${prepared.batches.length} đợt bên dưới:`
                        : isEn
                          ? `Split into ${prepared.batches.length} batches to match your browser's sharing limit:`
                          : `Do giới hạn gửi cùng lúc của trình duyệt, ảnh được chia thành ${prepared.batches.length} đợt:`}
                    </p>
                  )}

                  {prepared.batches.map((batch) => {
                    const isDone = completedBatches.has(batch.batchIndex);
                    const isBusy = sharingBatchIndex === batch.batchIndex;
                    const isIosFlow = env.platform === "ios";
                    const batchLabel =
                      prepared.batches.length === 1
                        ? isIosFlow
                          ? isEn
                            ? `Save ${batch.files.length} photo${batch.files.length === 1 ? "" : "s"} to device`
                            : `Lưu ${batch.files.length} ảnh về máy`
                          : isEn
                            ? `Send ${batch.files.length} photo${batch.files.length === 1 ? "" : "s"} now`
                            : `Gửi ngay (${batch.files.length} ảnh)`
                        : isIosFlow
                          ? isEn
                            ? `Save batch ${batch.batchIndex + 1} (${batch.startOrder}–${batch.endOrder})`
                            : `Lưu đợt ${batch.batchIndex + 1} (${batch.startOrder}–${batch.endOrder})`
                          : isEn
                            ? `Send batch ${batch.batchIndex + 1}/${batch.totalBatches} (${batch.startOrder}–${batch.endOrder})`
                            : `Gửi đợt ${batch.batchIndex + 1}/${batch.totalBatches} (${batch.startOrder}–${batch.endOrder})`;

                    return (
                      <Button
                        key={batch.batchIndex}
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleShareBatch(batch)}
                        className={cn(
                          "h-11 w-full justify-center gap-2 rounded-xl text-sm font-bold shadow-xs",
                          isDone
                            ? "border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            : "bg-[#2D4A3E] text-white hover:bg-[#233b31]",
                        )}
                      >
                        {isBusy ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : isDone ? (
                          <Check className="h-4 w-4" />
                        ) : isIosFlow ? (
                          <Download className="h-4 w-4" />
                        ) : (
                          <Share2 className="h-4 w-4" />
                        )}
                        <span className="truncate">{batchLabel}</span>
                      </Button>
                    );
                  })}

                  {env.platform === "ios" && (
                    <p className="text-[11px] text-center text-stone-500">
                      {isEn
                        ? 'Choose "Save Images" to save them all to Photos, or send to another app if needed.'
                        : 'Chọn "Lưu hình ảnh" để lưu toàn bộ vào Thư viện, hoặc gửi qua ứng dụng khác nếu muốn.'}
                    </p>
                  )}
                </div>
              )}

              {/* iOS Standalone PWA Safe ZIP Save Step */}
              {activeIntent === "zip" &&
                preparedZipFile &&
                env.os === "ios" &&
                env.isStandalonePwa && (
                  <Button
                    type="button"
                    onClick={handleSharePreparedZipOnIosPwa}
                    className="h-11 w-full justify-center gap-2 rounded-xl bg-[#2D4A3E] text-sm font-bold text-white hover:bg-[#233b31]"
                  >
                    <FolderArchive className="h-4 w-4" />
                    {isEn
                      ? `Save ZIP (${preparedZipFile.name})`
                      : `Lưu tệp ZIP (${preparedZipFile.name})`}
                  </Button>
                )}

              {/* Extra secondary options from Ready state without re-downloading */}
              {activeIntent === "share" && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {env.platform === "android" && (
                    <button
                      type="button"
                      onClick={handleDirectSaveFromReady}
                      className="text-xs font-semibold text-[#2D4A3E] underline underline-offset-2 hover:opacity-80"
                    >
                      {isEn
                        ? "Or save individual photos to device"
                        : "Hoặc lưu ảnh rời về máy"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleFallbackZipFromReady}
                    className="text-xs font-medium text-stone-500 underline underline-offset-2 hover:text-stone-800"
                  >
                    {isEn ? "Download as .ZIP instead" : "Hoặc tải tệp .ZIP"}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* PHASE 4: ERROR / BLOCKED */}
          {phase === "error" && (
            <div className="space-y-3 py-2 text-center">
              <p className="text-xs text-stone-500 leading-relaxed">
                {isEn
                  ? "Tip: You can always close this window, tap any photo to enlarge it, and press & hold to save individual photos."
                  : "Mẹo nhanh: Bạn vẫn luôn có thể chạm vào ảnh trên trang căn hộ để phóng to và nhấn giữ lưu từng ảnh về điện thoại."}
              </p>
            </div>
          )}
        </div>

        {/* Sticky Footer with PWA safe-area bottom inset */}
        <div className="shrink-0 border-t border-stone-200/80 bg-white px-5 pt-3 pb-[max(0.875rem,calc(var(--safe-bottom)+0.5rem))] pwa-safe-footer">
          {phase === "select" && (
            <div className="space-y-2">
              {/* iOS (Safari, Chrome iOS, iOS Standalone PWA) */}
              {env.platform === "ios" && (
                <>
                  <Button
                    type="button"
                    disabled={selectedCount === 0}
                    onClick={() => startPreparation("share")}
                    className="h-11 w-full gap-2 rounded-xl bg-[#2D4A3E] text-sm font-bold text-white hover:bg-[#233b31]"
                  >
                    <Download className="h-4 w-4" />
                    {isEn
                      ? `Prepare ${selectedCount} photo${selectedCount === 1 ? "" : "s"} to save`
                      : `Chuẩn bị ${selectedCount} ảnh để lưu`}
                  </Button>
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={selectedCount === 0}
                      onClick={() => startPreparation("zip")}
                      className="inline-flex items-center gap-1.5 py-1 text-xs font-medium text-stone-500 hover:text-stone-800 disabled:opacity-40"
                    >
                      <FolderArchive className="h-3.5 w-3.5" />
                      {isEn ? "Or download .ZIP archive" : "Hoặc tải tệp .ZIP"}
                    </button>
                  </div>
                </>
              )}

              {/* Android (Chrome, Edge, Samsung Internet, Android Standalone PWA) */}
              {env.platform === "android" && (
                <>
                  <div
                    className={cn(
                      "grid gap-2",
                      env.canShareFiles ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1",
                    )}
                  >
                    <Button
                      type="button"
                      disabled={selectedCount === 0}
                      onClick={() => startPreparation("direct_files")}
                      className="h-11 w-full gap-2 rounded-xl bg-[#2D4A3E] text-sm font-bold text-white hover:bg-[#233b31]"
                    >
                      <Download className="h-4 w-4" />
                      {isEn
                        ? `Save ${selectedCount} photo${selectedCount === 1 ? "" : "s"} to device`
                        : `Lưu ${selectedCount} ảnh về máy`}
                    </Button>
                    {env.canShareFiles && (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={selectedCount === 0}
                        onClick={() => startPreparation("share")}
                        className="h-11 w-full gap-2 rounded-xl border-[#2D4A3E]/30 text-sm font-bold text-[#2D4A3E] hover:bg-[#faf7f0]"
                      >
                        <Share2 className="h-4 w-4" />
                        {isEn
                          ? "Send to Zalo / other apps"
                          : "Gửi sang Zalo / ứng dụng khác"}
                      </Button>
                    )}
                  </div>
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={selectedCount === 0}
                      onClick={() => startPreparation("zip")}
                      className="inline-flex items-center gap-1.5 py-1 text-xs font-medium text-stone-500 hover:text-stone-800 disabled:opacity-40"
                    >
                      <FolderArchive className="h-3.5 w-3.5" />
                      {isEn ? "Or download .ZIP archive" : "Hoặc tải tệp .ZIP"}
                    </button>
                  </div>
                </>
              )}

              {/* In-app WebView (Zalo, Facebook, Messenger, etc.) */}
              {env.platform === "webview" && (
                <Button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={() => startPreparation("zip")}
                  className="h-11 w-full gap-2 rounded-xl bg-stone-900 text-sm font-bold text-white hover:bg-stone-800"
                >
                  <FolderArchive className="h-4 w-4" />
                  {isEn
                    ? `Download fallback .ZIP (${selectedCount})`
                    : `Tải tệp ZIP dự phòng (${selectedCount} ảnh)`}
                </Button>
              )}

              {/* Desktop */}
              {env.platform === "desktop" && (
                <div
                  className={cn(
                    "grid gap-2",
                    env.canSaveToDirectory ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1",
                  )}
                >
                  <Button
                    type="button"
                    disabled={selectedCount === 0}
                    onClick={() => startPreparation("zip")}
                    className="h-11 w-full gap-2 rounded-xl bg-[#2D4A3E] text-sm font-bold text-white hover:bg-[#233b31]"
                  >
                    <FolderArchive className="h-4 w-4" />
                    {isEn
                      ? `Download .ZIP (${selectedCount})`
                      : `Tải tệp ZIP (${selectedCount} ảnh)`}
                  </Button>
                  {env.canSaveToDirectory && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={selectedCount === 0}
                      onClick={() => startPreparation("directory")}
                      className="h-11 w-full gap-2 rounded-xl border-stone-300 text-sm font-semibold text-stone-800 hover:border-[#cda533] hover:bg-[#faf7f0]"
                    >
                      <FolderDown className="h-4 w-4" />
                      {isEn ? "Save straight to folder" : "Lưu thẳng vào thư mục"}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {phase === "preparing" && (
            <Button
              type="button"
              variant="outline"
              onClick={handleCancelOperation}
              className="h-10 w-full rounded-xl border-stone-300 text-sm font-semibold text-stone-700 hover:bg-stone-100"
            >
              {isEn ? "Cancel" : "Hủy tải"}
            </Button>
          )}

          {(phase === "ready" || phase === "error") && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleBackToSelect}
                className="h-10 flex-1 gap-1.5 rounded-xl border-stone-300 text-xs sm:text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {isEn ? "Select again" : "Chọn lại ảnh"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => onOpenChange(false)}
                className="h-10 px-5 rounded-xl text-xs sm:text-sm font-semibold"
              >
                {isEn ? "Done" : "Đóng"}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
