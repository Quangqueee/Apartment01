/**
 * Bulk apartment image download & sharing utilities for CTVs.
 *
 * Key invariants:
 * - Reads apartment images DIRECTLY from Cloud Storage (never proxies bulk traffic through `/api/download-image`).
 * - Retries at most once with `cache: "reload"` per image when a pre-cached non-CORS <img> entry triggers a false CORS error.
 * - Converts non-JPEG images (WebP/PNG/AVIF/GIF) to JPEG client-side with bounded concurrency and prompt RAM cleanup.
 * - Lazy-loads `jszip` only when ZIP generation is actually requested.
 * - Distinguishes standalone iOS/Android PWAs from in-app WebViews (Zalo/Facebook/Messenger/etc.).
 */

export type DownloadPlatform = "ios" | "android" | "webview" | "desktop";

export type WebViewApp =
  | "zalo"
  | "facebook"
  | "messenger"
  | "instagram"
  | "tiktok"
  | "line"
  | "wechat"
  | "generic"
  | null;

export interface DownloadEnvironment {
  platform: DownloadPlatform;
  os: "ios" | "android" | "desktop";
  isStandalonePwa: boolean;
  isWebView: boolean;
  webViewApp: WebViewApp;
  canShareFiles: boolean;
  canSaveToDirectory: boolean;
}

export interface EnvironmentProbeInput {
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  navigatorStandalone?: boolean;
  displayModeStandalone?: boolean;
  hasShare?: boolean;
  canShareFiles?: boolean;
  hasShowDirectoryPicker?: boolean;
}

export type ImageFailureReason =
  | "cors_blocked"
  | "http_error"
  | "network_error"
  | "invalid_url"
  | "not_image"
  | "conversion_error"
  | "aborted";

export interface PreparedImageFile {
  index: number; // 0-based index in original apartment.imageUrls
  url: string;
  fileName: string;
  file: File;
  sizeBytes: number;
  convertedToJpeg: boolean;
  retriedWithoutCache: boolean;
}

export interface FailedImageItem {
  index: number;
  url: string;
  reason: ImageFailureReason;
  status?: number;
  retriedWithoutCache: boolean;
}

export interface PreparedImageBatch {
  batchIndex: number; // 0-based
  totalBatches: number;
  files: PreparedImageFile[];
  totalBytes: number;
  startOrder: number; // 1-based display number of first item in batch
  endOrder: number; // 1-based display number of last item in batch
}

export interface PrepareImagesProgress {
  completed: number;
  total: number;
  succeeded: number;
  failed: number;
  percent: number;
}

export type BatchSplitReason =
  | "size_limit"
  | "browser_rejected"
  | "android_share_limit"
  | null;

export interface PlatformPartitionResult {
  batches: PreparedImageBatch[];
  splitReason: BatchSplitReason;
}

export interface PrepareImagesResult {
  files: PreparedImageFile[];
  failed: FailedImageItem[];
  batches: PreparedImageBatch[];
  splitReason?: BatchSplitReason;
  aborted: boolean;
  allCorsBlocked: boolean;
  hasCorsError: boolean;
}

export type FileShareOutcome = "shared" | "cancelled" | "unavailable" | "failed";

export interface DirectSaveResult {
  savedCount: number;
  failedCount: number;
  aborted: boolean;
}

export interface DirectorySaveResult {
  savedCount: number;
  failedCount: number;
  cancelled: boolean;
  aborted: boolean;
}

export interface ZipDeliveryResult {
  status: "downloaded" | "shared" | "cancelled" | "needs_share_tap" | "blocked" | "failed";
  zipFile?: File;
}

export const DEFAULT_MAX_FILES_PER_SHARE_BATCH = 10;
export const DEFAULT_MAX_BYTES_PER_SHARE_BATCH = 25 * 1024 * 1024; // 25 MiB legacy/default ceiling
export const IOS_SINGLE_BATCH_MAX_BYTES = 120 * 1024 * 1024; // 120 MiB safety ceiling for single-tap iOS save
export const IOS_FALLBACK_MAX_FILES_PER_BATCH = 10;
export const IOS_FALLBACK_MAX_BYTES_PER_BATCH = 35 * 1024 * 1024; // 35 MiB fallback batch ceiling on iOS
export const ANDROID_SHARE_MAX_FILES_PER_BATCH = 10;
export const ANDROID_SHARE_MAX_BYTES_PER_BATCH = 50 * 1024 * 1024; // Android Web Share API limit: 10 files / 50 MiB
export const DEFAULT_MOBILE_CONCURRENCY = 2;
export const DEFAULT_DESKTOP_CONCURRENCY = 3;
export const DEFAULT_ANDROID_DIRECT_SAVE_DELAY_MS = 400;
export const MAX_CANVAS_EDGE_PX = 4096;
export const JPEG_EXPORT_QUALITY = 0.92;

const PROXY_ENDPOINT_RE = /\/api\/download-image\b/i;

/**
 * Sanitize apartment listing code into a safe filename prefix (never leaks internal source codes).
 */
export function sanitizeDownloadPrefix(apartmentCode?: string | null): string {
  const cleaned = (apartmentCode || "")
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 64);
  return cleaned || "can-ho";
}

/**
 * Build consistent 2-digit zero-padded JPG filename for an apartment photo.
 */
export function buildApartmentImageFilename(
  apartmentCode: string | null | undefined,
  zeroBasedIndex: number,
  totalCount = 99,
): string {
  const prefix = sanitizeDownloadPrefix(apartmentCode);
  const digits = Math.max(2, String(Math.max(1, totalCount)).length);
  const order = String(Math.max(1, zeroBasedIndex + 1)).padStart(digits, "0");
  return `${prefix}-${order}.jpg`;
}

/**
 * Build quick-selection ranges (e.g. 1-10, 11-20, 21-26) for apartments with many photos.
 */
export function buildSelectionRanges(
  totalImages: number,
  chunkSize = DEFAULT_MAX_FILES_PER_SHARE_BATCH,
): Array<{ start: number; end: number; indices: number[] }> {
  if (totalImages <= 0 || chunkSize <= 0) return [];
  const ranges: Array<{ start: number; end: number; indices: number[] }> = [];
  for (let start = 0; start < totalImages; start += chunkSize) {
    const end = Math.min(totalImages, start + chunkSize);
    const indices: number[] = [];
    for (let i = start; i < end; i += 1) indices.push(i);
    ranges.push({ start: start + 1, end, indices });
  }
  return ranges;
}

/**
 * Detect standalone PWA, OS, in-app WebView, and browser capabilities.
 * Standalone PWAs on iOS/Android are checked FIRST so iOS PWA (whose UA lacks "Safari/")
 * is NEVER misclassified as an in-app WebView.
 */
export function detectDownloadEnvironment(
  probe?: EnvironmentProbeInput,
): DownloadEnvironment {
  const hasWindow = typeof window !== "undefined";
  const hasNavigator = typeof navigator !== "undefined";

  const ua =
    probe?.userAgent ??
    (hasNavigator ? navigator.userAgent || "" : "");
  const navPlatform =
    probe?.platform ??
    (hasNavigator ? navigator.platform || "" : "");
  const maxTouchPoints =
    probe?.maxTouchPoints ??
    (hasNavigator ? navigator.maxTouchPoints || 0 : 0);

  const navigatorStandalone =
    probe?.navigatorStandalone ??
    Boolean(
      hasNavigator &&
        (navigator as Navigator & { standalone?: boolean }).standalone === true,
    );

  const displayModeStandalone =
    probe?.displayModeStandalone ??
    Boolean(
      hasWindow &&
        typeof window.matchMedia === "function" &&
        (window.matchMedia("(display-mode: standalone)").matches ||
          window.matchMedia("(display-mode: fullscreen)").matches ||
          window.matchMedia("(display-mode: minimal-ui)").matches),
    );

  const isStandalonePwa = Boolean(navigatorStandalone || displayModeStandalone);

  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navPlatform === "MacIntel" && maxTouchPoints > 1);
  const isAndroid = !isIos && /Android/i.test(ua);
  const os: "ios" | "android" | "desktop" = isIos
    ? "ios"
    : isAndroid
      ? "android"
      : "desktop";

  let webViewApp: WebViewApp = null;
  if (!isStandalonePwa) {
    if (/Zalo|ZaloTheme/i.test(ua)) {
      webViewApp = "zalo";
    } else if (/Messenger|FB_IAB\/MESSENGER|Orca-Android/i.test(ua)) {
      webViewApp = "messenger";
    } else if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i.test(ua)) {
      webViewApp = "facebook";
    } else if (/Instagram/i.test(ua)) {
      webViewApp = "instagram";
    } else if (/TikTok|musical_ly|BytedanceWebview|ByteLocale/i.test(ua)) {
      webViewApp = "tiktok";
    } else if (/\bLine\//i.test(ua)) {
      webViewApp = "line";
    } else if (/MicroMessenger/i.test(ua)) {
      webViewApp = "wechat";
    } else if (isAndroid && /; wv\)|\bVersion\/\d+\.\d+ Chrome\//i.test(ua)) {
      webViewApp = "generic";
    } else if (
      isIos &&
      /AppleWebKit/i.test(ua) &&
      !/Safari\//i.test(ua) &&
      !/CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua)
    ) {
      webViewApp = "generic";
    }
  }

  const isWebView = !isStandalonePwa && webViewApp !== null;

  const hasShare =
    probe?.hasShare ??
    Boolean(hasNavigator && typeof navigator.share === "function");

  let canShareFiles = false;
  if (typeof probe?.canShareFiles === "boolean") {
    canShareFiles = hasShare && probe.canShareFiles && !isWebView;
  } else if (hasShare && !isWebView && hasNavigator) {
    try {
      if (typeof navigator.canShare === "function" && typeof File !== "undefined") {
        const sampleFile = new File(["x"], "probe.jpg", { type: "image/jpeg" });
        canShareFiles = Boolean(navigator.canShare({ files: [sampleFile] }));
      } else {
        // Older iOS Safari exposes navigator.share on iOS 15+ without always supporting canShare cleanly
        canShareFiles = isIos;
      }
    } catch {
      canShareFiles = false;
    }
  }

  const canSaveToDirectory =
    probe?.hasShowDirectoryPicker ??
    Boolean(
      os === "desktop" &&
        !isWebView &&
        hasWindow &&
        typeof (window as Window & { showDirectoryPicker?: unknown })
          .showDirectoryPicker === "function",
    );

  const platform: DownloadPlatform = isWebView ? "webview" : os;

  return {
    platform,
    os,
    isStandalonePwa,
    isWebView,
    webViewApp,
    canShareFiles,
    canSaveToDirectory,
  };
}

/**
 * Split prepared images into safe batches bounded by both file count and total bytes.
 */
export function partitionPreparedImages(
  files: PreparedImageFile[],
  options?: {
    maxFilesPerBatch?: number;
    maxBytesPerBatch?: number;
  },
): PreparedImageBatch[] {
  if (!files || files.length === 0) return [];
  const maxFiles = Math.max(
    1,
    options?.maxFilesPerBatch ?? DEFAULT_MAX_FILES_PER_SHARE_BATCH,
  );
  const maxBytes = Math.max(
    1024 * 1024,
    options?.maxBytesPerBatch ?? DEFAULT_MAX_BYTES_PER_SHARE_BATCH,
  );

  const rawGroups: PreparedImageFile[][] = [];
  let currentGroup: PreparedImageFile[] = [];
  let currentBytes = 0;

  for (const item of files) {
    const itemBytes = Math.max(0, item.sizeBytes || item.file.size || 0);
    const exceedsCount = currentGroup.length >= maxFiles;
    const exceedsBytes =
      currentGroup.length > 0 && currentBytes + itemBytes > maxBytes;

    if (exceedsCount || exceedsBytes) {
      rawGroups.push(currentGroup);
      currentGroup = [item];
      currentBytes = itemBytes;
    } else {
      currentGroup.push(item);
      currentBytes += itemBytes;
    }
  }

  if (currentGroup.length > 0) {
    rawGroups.push(currentGroup);
  }

  const totalBatches = rawGroups.length;
  let cursor = 1;
  return rawGroups.map((group, batchIndex) => {
    const startOrder = cursor;
    const endOrder = cursor + group.length - 1;
    cursor = endOrder + 1;
    const totalBytes = group.reduce(
      (sum, f) => sum + Math.max(0, f.sizeBytes || f.file.size || 0),
      0,
    );
    return {
      batchIndex,
      totalBatches,
      files: group,
      totalBytes,
      startOrder,
      endOrder,
    };
  });
}

/**
 * Partition prepared images according to the active platform's actual capabilities:
 * - iOS (Safari, Chrome iOS, Standalone PWA): keep ALL selected photos in ONE single batch
 *   so CTVs tap once to save everything. Only fall back to smaller batches if total bytes
 *   exceed the high device safety ceiling (`IOS_SINGLE_BATCH_MAX_BYTES`) or `navigator.canShare`
 *   explicitly rejects the full bundle.
 * - Android (secondary "Send to Zalo / other apps" share flow): respect Android Web Share API
 *   limits (10 files / 50 MiB per share call).
 * - Desktop / WebView: keep all files together in one batch.
 */
export function partitionPreparedImagesForPlatform(
  files: PreparedImageFile[],
  platform: DownloadPlatform,
  options?: {
    maxIosSingleBatchBytes?: number;
    fallbackMaxFilesPerBatch?: number;
    fallbackMaxBytesPerBatch?: number;
    canShareImpl?: (data: ShareData) => boolean;
    checkCanShare?: boolean;
  },
): PlatformPartitionResult {
  if (!files || files.length === 0) {
    return { batches: [], splitReason: null };
  }

  const totalBytes = files.reduce(
    (sum, item) => sum + Math.max(0, item.sizeBytes || item.file.size || 0),
    0,
  );

  const singleBatch: PreparedImageBatch[] = [
    {
      batchIndex: 0,
      totalBatches: 1,
      files,
      totalBytes,
      startOrder: 1,
      endOrder: files.length,
    },
  ];

  if (platform === "ios") {
    const maxIosBytes = Math.max(
      1024 * 1024,
      options?.maxIosSingleBatchBytes ?? IOS_SINGLE_BATCH_MAX_BYTES,
    );
    const fallbackMaxFiles = Math.max(
      1,
      options?.fallbackMaxFilesPerBatch ?? IOS_FALLBACK_MAX_FILES_PER_BATCH,
    );
    const fallbackMaxBytes = Math.max(
      1024 * 1024,
      options?.fallbackMaxBytesPerBatch ?? IOS_FALLBACK_MAX_BYTES_PER_BATCH,
    );

    if (files.length > 1 && totalBytes > maxIosBytes) {
      return {
        batches: partitionPreparedImages(files, {
          maxFilesPerBatch: fallbackMaxFiles,
          maxBytesPerBatch: fallbackMaxBytes,
        }),
        splitReason: "size_limit",
      };
    }

    if (files.length > 1 && options?.checkCanShare !== false) {
      const canShareFn =
        options?.canShareImpl ??
        (typeof navigator !== "undefined" && typeof navigator.canShare === "function"
          ? (data: ShareData) => navigator.canShare(data)
          : null);

      if (canShareFn) {
        let supported = true;
        try {
          supported = Boolean(canShareFn({ files: files.map((item) => item.file) }));
        } catch {
          supported = false;
        }
        if (!supported) {
          return {
            batches: partitionPreparedImages(files, {
              maxFilesPerBatch: fallbackMaxFiles,
              maxBytesPerBatch: fallbackMaxBytes,
            }),
            splitReason: "browser_rejected",
          };
        }
      }
    }

    return { batches: singleBatch, splitReason: null };
  }

  if (platform === "android") {
    const batches = partitionPreparedImages(files, {
      maxFilesPerBatch: ANDROID_SHARE_MAX_FILES_PER_BATCH,
      maxBytesPerBatch: ANDROID_SHARE_MAX_BYTES_PER_BATCH,
    });
    return {
      batches,
      splitReason: batches.length > 1 ? "android_share_limit" : null,
    };
  }

  return { batches: singleBatch, splitReason: null };
}

/**
 * Validate that an image URL is suitable for direct browser fetch and NEVER routes through `/api/download-image`.
 */
export function isDirectFetchableImageUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return false;
  if (PROXY_ENDPOINT_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (PROXY_ENDPOINT_RE.test(parsed.pathname)) return false;
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Check JPEG SOI magic bytes (`0xFF 0xD8 0xFF`) so valid JPEGs pass through without lossy re-encoding.
 */
export function hasJpegMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  );
}

async function readLeadingBytes(blob: Blob, count = 4): Promise<Uint8Array> {
  const slice = blob.slice(0, count);
  if (typeof slice.arrayBuffer === "function") {
    return new Uint8Array(await slice.arrayBuffer());
  }
  return new Uint8Array(0);
}

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String((error as { name?: unknown }).name) : "";
  if (name === "AbortError") return true;
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return /\babort(ed)?\b/i.test(message);
}

function isShareCancelError(error: unknown): boolean {
  if (isAbortError(error)) return true;
  if (!error || typeof error !== "object") return false;
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return /cancel|dismiss|abort/i.test(message);
}

function isLikelyCorsOrOpaqueError(error: unknown): boolean {
  if (isAbortError(error)) return false;
  if (error instanceof TypeError) return true;
  if (error && typeof error === "object" && "name" in error) {
    const name = String((error as { name?: unknown }).name);
    if (name === "TypeError") return true;
  }
  return false;
}

export interface DirectFetchDeps {
  fetchImpl?: typeof fetch;
}

export type DirectFetchResult =
  | {
      ok: true;
      blob: Blob;
      contentType: string;
      retriedWithoutCache: boolean;
    }
  | {
      ok: false;
      reason: ImageFailureReason;
      status?: number;
      retriedWithoutCache: boolean;
    };

/**
 * Fetch an image directly from Cloud Storage / remote host in CORS mode.
 *
 * Handles false CORS blocks caused by pre-cached no-CORS `<img>` responses by retrying
 * AT MOST ONCE with `cache: "reload"` for that image only. Never routes through `/api/download-image`.
 */
export async function fetchDirectImageBlob(
  rawUrl: string,
  options?: {
    signal?: AbortSignal;
    deps?: DirectFetchDeps;
  },
): Promise<DirectFetchResult> {
  if (!isDirectFetchableImageUrl(rawUrl)) {
    return { ok: false, reason: "invalid_url", retriedWithoutCache: false };
  }

  if (options?.signal?.aborted) {
    return { ok: false, reason: "aborted", retriedWithoutCache: false };
  }

  const fetchFn = options?.deps?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return { ok: false, reason: "network_error", retriedWithoutCache: false };
  }

  const attemptFetch = async (cacheMode: RequestCache) => {
    return fetchFn(rawUrl, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      cache: cacheMode,
      signal: options?.signal,
    });
  };

  let response: Response | null = null;
  let retriedWithoutCache = false;
  let firstAttemptError: unknown = null;

  try {
    response = await attemptFetch("default");
  } catch (error) {
    if (options?.signal?.aborted || isAbortError(error)) {
      return { ok: false, reason: "aborted", retriedWithoutCache: false };
    }
    firstAttemptError = error;
  }

  const needsCacheBypassRetry =
    firstAttemptError !== null
      ? isLikelyCorsOrOpaqueError(firstAttemptError)
      : Boolean(response && (response.type === "opaque" || response.status === 0));

  if (needsCacheBypassRetry) {
    if (options?.signal?.aborted) {
      return { ok: false, reason: "aborted", retriedWithoutCache: false };
    }
    retriedWithoutCache = true;
    try {
      response = await attemptFetch("reload");
    } catch (retryError) {
      if (options?.signal?.aborted || isAbortError(retryError)) {
        return { ok: false, reason: "aborted", retriedWithoutCache: true };
      }
      return {
        ok: false,
        reason: isLikelyCorsOrOpaqueError(retryError)
          ? "cors_blocked"
          : "network_error",
        retriedWithoutCache: true,
      };
    }
  } else if (firstAttemptError !== null) {
    return { ok: false, reason: "network_error", retriedWithoutCache: false };
  }

  if (!response) {
    return { ok: false, reason: "network_error", retriedWithoutCache };
  }

  if (response.type === "opaque" || response.status === 0) {
    return { ok: false, reason: "cors_blocked", retriedWithoutCache };
  }

  if (!response.ok) {
    return {
      ok: false,
      reason: "http_error",
      status: response.status,
      retriedWithoutCache,
    };
  }

  const rawContentType = (response.headers?.get("content-type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (
    rawContentType &&
    !rawContentType.startsWith("image/") &&
    rawContentType !== "application/octet-stream"
  ) {
    return { ok: false, reason: "not_image", retriedWithoutCache };
  }

  try {
    const blob = await response.blob();
    if (options?.signal?.aborted) {
      return { ok: false, reason: "aborted", retriedWithoutCache };
    }
    if (!blob || blob.size === 0) {
      return { ok: false, reason: "not_image", retriedWithoutCache };
    }
    return {
      ok: true,
      blob,
      contentType: rawContentType || blob.type || "",
      retriedWithoutCache,
    };
  } catch (error) {
    if (options?.signal?.aborted || isAbortError(error)) {
      return { ok: false, reason: "aborted", retriedWithoutCache };
    }
    return { ok: false, reason: "network_error", retriedWithoutCache };
  }
}

export interface JpegConverterDeps {
  createImageBitmapImpl?: (blob: Blob) => Promise<{
    width: number;
    height: number;
    close?: () => void;
  }>;
  decodeImageElementImpl?: (blob: Blob) => Promise<{
    source: CanvasImageSource;
    width: number;
    height: number;
    cleanup?: () => void;
  }>;
  createCanvasImpl?: () => HTMLCanvasElement;
}

function computeTargetDimensions(width: number, height: number): {
  width: number;
  height: number;
} {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const longest = Math.max(safeW, safeH);
  if (longest <= MAX_CANVAS_EDGE_PX) {
    return { width: safeW, height: safeH };
  }
  const scale = MAX_CANVAS_EDGE_PX / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

function dataUrlToJpegBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Invalid JPEG data URL");
  }
  const base64 = dataUrl.slice(commaIdx + 1);
  const binary =
    typeof atob === "function"
      ? atob(base64)
      : Buffer.from(base64, "base64").toString("binary");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: "image/jpeg" });
}

async function decodeViaImageElement(blob: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (
    typeof Image === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    throw new Error("HTMLImageElement fallback is unavailable");
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.decoding = "async";
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Failed to decode image via HTMLImageElement"));
      element.src = objectUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error("Decoded image has zero dimensions");
    }
    return {
      source: img,
      width,
      height,
      cleanup: () => {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // ignored
        }
      },
    };
  } catch (error) {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // ignored
    }
    throw error;
  }
}

/**
 * Ensure the image blob is a clean JPEG `File`.
 * - Valid JPEG binaries (verified via magic bytes `FF D8 FF`) pass through without re-encoding.
 * - Other image formats (WebP/PNG/AVIF/GIF) are decoded via `createImageBitmap` with automatic
 *   fallback to `HTMLImageElement` + `URL.createObjectURL`, rendered onto a white-backed canvas
 *   capped at 4096px, exported to `image/jpeg`, and cleaned up immediately in `finally`.
 */
export async function convertBlobToJpegFile(
  blob: Blob,
  fileName: string,
  deps?: JpegConverterDeps,
): Promise<{ file: File; convertedToJpeg: boolean }> {
  const head = await readLeadingBytes(blob, 4);
  if (hasJpegMagicBytes(head)) {
    const file = new File([blob], fileName, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
    return { file, convertedToJpeg: false };
  }

  let decodedSource: CanvasImageSource | null = null;
  let decodedWidth = 0;
  let decodedHeight = 0;
  let cleanupSource: (() => void) | null = null;

  const createBitmapFn =
    deps?.createImageBitmapImpl ??
    (typeof createImageBitmap === "function" ? createImageBitmap : undefined);

  if (createBitmapFn) {
    try {
      const bitmap = await createBitmapFn(blob);
      decodedSource = bitmap as unknown as CanvasImageSource;
      decodedWidth = bitmap.width;
      decodedHeight = bitmap.height;
      cleanupSource = () => {
        try {
          bitmap.close?.();
        } catch {
          // ignored
        }
      };
    } catch {
      decodedSource = null;
    }
  }

  if (!decodedSource) {
    const fallbackDecoder = deps?.decodeImageElementImpl ?? decodeViaImageElement;
    const decoded = await fallbackDecoder(blob);
    decodedSource = decoded.source;
    decodedWidth = decoded.width;
    decodedHeight = decoded.height;
    cleanupSource = decoded.cleanup ?? null;
  }

  const canvas =
    deps?.createCanvasImpl?.() ??
    (typeof document !== "undefined" ? document.createElement("canvas") : null);

  try {
    if (!canvas || !decodedSource || decodedWidth <= 0 || decodedHeight <= 0) {
      throw new Error("Canvas JPEG conversion unavailable");
    }

    const { width, height } = computeTargetDimensions(decodedWidth, decodedHeight);
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      throw new Error("2D canvas context unavailable");
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(decodedSource, 0, 0, width, height);

    const jpegBlob = await new Promise<Blob>((resolve, reject) => {
      if (typeof canvas.toBlob === "function") {
        canvas.toBlob(
          (result) => {
            if (result && result.size > 0) {
              resolve(result);
              return;
            }
            try {
              resolve(dataUrlToJpegBlob(canvas.toDataURL("image/jpeg", JPEG_EXPORT_QUALITY)));
            } catch (err) {
              reject(err);
            }
          },
          "image/jpeg",
          JPEG_EXPORT_QUALITY,
        );
      } else {
        try {
          resolve(dataUrlToJpegBlob(canvas.toDataURL("image/jpeg", JPEG_EXPORT_QUALITY)));
        } catch (err) {
          reject(err);
        }
      }
    });

    const file = new File([jpegBlob], fileName, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
    return { file, convertedToJpeg: true };
  } finally {
    try {
      cleanupSource?.();
    } catch {
      // ignored
    }
    if (canvas) {
      try {
        canvas.width = 0;
        canvas.height = 0;
      } catch {
        // ignored
      }
    }
  }
}

export interface PrepareImagesOptions {
  urls: string[];
  selectedIndices?: number[];
  apartmentCode?: string | null;
  platform?: DownloadPlatform;
  concurrency?: number;
  maxFilesPerBatch?: number;
  maxBytesPerBatch?: number;
  canShareImpl?: (data: ShareData) => boolean;
  signal?: AbortSignal;
  onProgress?: (progress: PrepareImagesProgress) => void;
  deps?: DirectFetchDeps & JpegConverterDeps;
}

/**
 * Fetch and convert selected apartment images directly in browser with bounded concurrency
 * and AbortSignal support. Preserves original gallery order in output files & batches.
 */
export async function prepareApartmentImages(
  options: PrepareImagesOptions,
): Promise<PrepareImagesResult> {
  const allUrls = Array.isArray(options.urls) ? options.urls : [];
  const rawSelected = options.selectedIndices
    ? options.selectedIndices
    : allUrls.map((_, idx) => idx);

  const selectedUnique = Array.from(
    new Set(
      rawSelected.filter(
        (idx) => Number.isInteger(idx) && idx >= 0 && idx < allUrls.length,
      ),
    ),
  ).sort((a, b) => a - b);

  const total = selectedUnique.length;
  if (total === 0) {
    return {
      files: [],
      failed: [],
      batches: [],
      aborted: false,
      allCorsBlocked: false,
      hasCorsError: false,
    };
  }

  const concurrency = Math.max(
    1,
    Math.min(options.concurrency ?? DEFAULT_MOBILE_CONCURRENCY, total),
  );

  const preparedBySlot = new Array<PreparedImageFile | null>(total).fill(null);
  const failedList: FailedImageItem[] = [];

  let nextCursor = 0;
  let completed = 0;
  let succeeded = 0;
  let failed = 0;

  const emitProgress = () => {
    options.onProgress?.({
      completed,
      total,
      succeeded,
      failed,
      percent: Math.round((completed / total) * 100),
    });
  };

  emitProgress();

  const runWorker = async () => {
    while (true) {
      if (options.signal?.aborted) return;
      const slot = nextCursor;
      if (slot >= total) return;
      nextCursor += 1;

      const originalIndex = selectedUnique[slot];
      const url = allUrls[originalIndex];
      const fileName = buildApartmentImageFilename(
        options.apartmentCode,
        originalIndex,
        allUrls.length,
      );

      const fetchResult = await fetchDirectImageBlob(url, {
        signal: options.signal,
        deps: options.deps,
      });

      if (!fetchResult.ok) {
        if (fetchResult.reason === "aborted" || options.signal?.aborted) {
          return;
        }
        failed += 1;
        completed += 1;
        failedList.push({
          index: originalIndex,
          url,
          reason: fetchResult.reason,
          status: fetchResult.status,
          retriedWithoutCache: fetchResult.retriedWithoutCache,
        });
        emitProgress();
        continue;
      }

      try {
        const { file, convertedToJpeg } = await convertBlobToJpegFile(
          fetchResult.blob,
          fileName,
          options.deps,
        );
        if (options.signal?.aborted) return;
        preparedBySlot[slot] = {
          index: originalIndex,
          url,
          fileName,
          file,
          sizeBytes: file.size,
          convertedToJpeg,
          retriedWithoutCache: fetchResult.retriedWithoutCache,
        };
        succeeded += 1;
      } catch {
        if (options.signal?.aborted) return;
        failed += 1;
        failedList.push({
          index: originalIndex,
          url,
          reason: "conversion_error",
          retriedWithoutCache: fetchResult.retriedWithoutCache,
        });
      }

      completed += 1;
      emitProgress();
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

  const aborted = Boolean(options.signal?.aborted);
  const files = preparedBySlot.filter(
    (item): item is PreparedImageFile => item !== null,
  );
  failedList.sort((a, b) => a.index - b.index);

  const hasCorsError = failedList.some((item) => item.reason === "cors_blocked");
  const allCorsBlocked =
    !aborted &&
    files.length === 0 &&
    failedList.length > 0 &&
    failedList.every((item) => item.reason === "cors_blocked");

  const hasExplicitBatchOverride =
    options.maxFilesPerBatch !== undefined ||
    options.maxBytesPerBatch !== undefined;

  const partitioned =
    options.platform && !hasExplicitBatchOverride
      ? partitionPreparedImagesForPlatform(files, options.platform, {
          canShareImpl: options.canShareImpl,
        })
      : {
          batches: partitionPreparedImages(files, {
            maxFilesPerBatch: options.maxFilesPerBatch,
            maxBytesPerBatch: options.maxBytesPerBatch,
          }),
          splitReason: null as BatchSplitReason,
        };

  return {
    files,
    failed: failedList,
    batches: partitioned.batches,
    splitReason: partitioned.splitReason,
    aborted,
    allCorsBlocked,
    hasCorsError,
  };
}

/**
 * Invoke the OS native Share Sheet for a prepared batch of JPEG files.
 * Must be called synchronously inside a user tap/click handler (Step 2 of the 2-step flow).
 * User dismissal / cancellation returns `"cancelled"` without error.
 */
export async function sharePreparedImageFiles(
  files: File[],
  options?: {
    title?: string;
    shareImpl?: (data: ShareData) => Promise<void>;
    canShareImpl?: (data: ShareData) => boolean;
  },
): Promise<FileShareOutcome> {
  if (!files || files.length === 0) return "unavailable";

  const shareFn =
    options?.shareImpl ??
    (typeof navigator !== "undefined" && typeof navigator.share === "function"
      ? (data: ShareData) => navigator.share(data)
      : null);

  if (!shareFn) return "unavailable";

  const canShareFn =
    options?.canShareImpl ??
    (typeof navigator !== "undefined" && typeof navigator.canShare === "function"
      ? (data: ShareData) => navigator.canShare(data)
      : null);

  // Prefer `{ files }` first: iOS Photos "Save N Images" and Zalo/Facebook multi-photo albums
  // work most cleanly when only files are passed (without mixing URL/text fields).
  const candidates: ShareData[] = [
    { files },
    ...(options?.title ? [{ files, title: options.title }] : []),
  ];

  let sawFailure = false;
  for (const data of candidates) {
    try {
      if (canShareFn && !canShareFn(data)) continue;
      await shareFn(data);
      return "shared";
    } catch (error) {
      if (isShareCancelError(error)) {
        return "cancelled";
      }
      sawFailure = true;
    }
  }

  return sawFailure ? "failed" : "unavailable";
}

/**
 * Trigger a browser file download via an ephemeral object URL and `<a download>`.
 * Cleans up object URL after a safe grace period.
 */
export function triggerBlobDownload(blob: Blob, fileName: string): boolean {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return false;
  }

  let objectUrl = "";
  let anchor: HTMLAnchorElement | null = null;
  try {
    objectUrl = URL.createObjectURL(blob);
    anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = fileName;
    anchor.rel = "noopener noreferrer";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    return true;
  } catch {
    return false;
  } finally {
    if (anchor && anchor.parentNode) {
      try {
        anchor.parentNode.removeChild(anchor);
      } catch {
        // ignored
      }
    }
    if (objectUrl) {
      setTimeout(() => {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {
          // ignored
        }
      }, 4000);
    }
  }
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Save individual JPG files directly to device storage (primarily Android Chrome/Edge/Samsung Internet),
 * spacing clicks gently so Chrome's multi-download throttle does not silently drop files.
 */
export async function savePreparedImagesIndividually(
  files: PreparedImageFile[],
  options?: {
    delayMs?: number;
    signal?: AbortSignal;
    onProgress?: (saved: number, total: number) => void;
    triggerDownloadImpl?: (blob: Blob, fileName: string) => boolean;
  },
): Promise<DirectSaveResult> {
  const trigger = options?.triggerDownloadImpl ?? triggerBlobDownload;
  const delayMs = options?.delayMs ?? DEFAULT_ANDROID_DIRECT_SAVE_DELAY_MS;
  let savedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < files.length; i += 1) {
    if (options?.signal?.aborted) {
      return { savedCount, failedCount, aborted: true };
    }
    const item = files[i];
    const ok = trigger(item.file, item.fileName);
    if (ok) {
      savedCount += 1;
    } else {
      failedCount += 1;
    }
    options?.onProgress?.(savedCount, files.length);
    if (i < files.length - 1) {
      await waitMs(delayMs, options?.signal);
    }
  }

  return {
    savedCount,
    failedCount,
    aborted: Boolean(options?.signal?.aborted),
  };
}

/**
 * Lazy-load `jszip` and create a ZIP `File` from already-prepared JPG files.
 */
export async function buildPreparedImagesZipFile(
  files: PreparedImageFile[],
  apartmentCode: string | null | undefined,
  options?: {
    onProgress?: (percent: number) => void;
  },
): Promise<File> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();

  for (const item of files) {
    const data =
      typeof item.file.arrayBuffer === "function"
        ? new Uint8Array(await item.file.arrayBuffer())
        : item.file;
    zip.file(item.fileName, data);
  }

  const zipBytes = await zip.generateAsync(
    { type: "uint8array" },
    (metadata) => {
      options?.onProgress?.(Math.round(metadata.percent));
    },
  );

  const prefix = sanitizeDownloadPrefix(apartmentCode);
  return new File([zipBytes as unknown as BlobPart], `${prefix}.zip`, {
    type: "application/zip",
    lastModified: Date.now(),
  });
}

/**
 * Deliver a generated ZIP file safely across platforms.
 * - On iOS Standalone PWA: NEVER navigates via `<a href="blob:...">` (which traps the user on a
 *   dead-end viewer screen without a Back button). Instead uses native Share Sheet or requests a
 *   fresh tap (`needs_share_tap`) if the gesture expired during ZIP creation.
 * - On WebView: attempts download and flags `"blocked"` if triggering fails so UI guides user cleanly.
 */
export async function deliverZipFileSafely(
  zipFile: File,
  env: Pick<DownloadEnvironment, "platform" | "os" | "isStandalonePwa" | "isWebView">,
  options?: {
    fromDirectUserTap?: boolean;
    shareImpl?: (data: ShareData) => Promise<void>;
    canShareImpl?: (data: ShareData) => boolean;
    triggerDownloadImpl?: (blob: Blob, fileName: string) => boolean;
  },
): Promise<ZipDeliveryResult> {
  if (env.os === "ios" && env.isStandalonePwa) {
    if (!options?.fromDirectUserTap) {
      return { status: "needs_share_tap", zipFile };
    }
    const outcome = await sharePreparedImageFiles([zipFile], {
      title: zipFile.name,
      shareImpl: options?.shareImpl,
      canShareImpl: options?.canShareImpl,
    });
    if (outcome === "shared") return { status: "shared", zipFile };
    if (outcome === "cancelled") return { status: "cancelled", zipFile };
    return { status: "blocked", zipFile };
  }

  const trigger = options?.triggerDownloadImpl ?? triggerBlobDownload;
  const ok = trigger(zipFile, zipFile.name);
  if (!ok) {
    return { status: env.isWebView ? "blocked" : "failed", zipFile };
  }
  return { status: "downloaded", zipFile };
}

type DirectoryPickerHandle = {
  getFileHandle: (
    name: string,
    opts?: { create?: boolean },
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
};

/**
 * Desktop Chrome/Edge enhancement: save prepared JPG files directly into a user-picked folder
 * without creating or extracting a ZIP archive.
 */
export async function savePreparedImagesToDirectory(
  files: PreparedImageFile[],
  options?: {
    signal?: AbortSignal;
    onProgress?: (saved: number, total: number) => void;
    showDirectoryPickerImpl?: () => Promise<DirectoryPickerHandle>;
  },
): Promise<DirectorySaveResult> {
  const picker =
    options?.showDirectoryPickerImpl ??
    (typeof window !== "undefined"
      ? (
          window as Window & {
            showDirectoryPicker?: (opts?: {
              mode?: string;
            }) => Promise<DirectoryPickerHandle>;
          }
        ).showDirectoryPicker
      : undefined);

  if (typeof picker !== "function") {
    return {
      savedCount: 0,
      failedCount: files.length,
      cancelled: false,
      aborted: false,
    };
  }

  let dirHandle: DirectoryPickerHandle;
  try {
    dirHandle = await picker({ mode: "readwrite" });
  } catch (error) {
    if (isAbortError(error)) {
      return {
        savedCount: 0,
        failedCount: 0,
        cancelled: true,
        aborted: false,
      };
    }
    return {
      savedCount: 0,
      failedCount: files.length,
      cancelled: false,
      aborted: false,
    };
  }

  let savedCount = 0;
  let failedCount = 0;

  for (const item of files) {
    if (options?.signal?.aborted) {
      return { savedCount, failedCount, cancelled: false, aborted: true };
    }
    try {
      const fileHandle = await dirHandle.getFileHandle(item.fileName, {
        create: true,
      });
      const writable = await fileHandle.createWritable();
      await writable.write(item.file);
      await writable.close();
      savedCount += 1;
    } catch {
      failedCount += 1;
    }
    options?.onProgress?.(savedCount, files.length);
  }

  return {
    savedCount,
    failedCount,
    cancelled: false,
    aborted: Boolean(options?.signal?.aborted),
  };
}

export function formatFileSizeShort(bytes: number): string {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
