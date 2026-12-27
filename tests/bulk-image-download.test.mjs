import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const loadTs = require("./load-typescript.cjs");

const bulkMod = loadTs("src/lib/bulk-image-download.ts");
const rbacMod = loadTs("src/lib/rbac.ts");

const {
  ANDROID_SHARE_MAX_BYTES_PER_BATCH,
  ANDROID_SHARE_MAX_FILES_PER_BATCH,
  IOS_SINGLE_BATCH_MAX_BYTES,
  buildApartmentImageFilename,
  buildPreparedImagesZipFile,
  buildSelectionRanges,
  convertBlobToJpegFile,
  deliverZipFileSafely,
  detectDownloadEnvironment,
  fetchDirectImageBlob,
  hasJpegMagicBytes,
  isDirectFetchableImageUrl,
  partitionPreparedImages,
  partitionPreparedImagesForPlatform,
  prepareApartmentImages,
  sanitizeDownloadPrefix,
  savePreparedImagesIndividually,
  savePreparedImagesToDirectory,
  sharePreparedImageFiles,
} = bulkMod;

function makeJpegBytes(extraLen = 32) {
  const bytes = new Uint8Array(3 + extraLen);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  for (let i = 3; i < bytes.length; i += 1) bytes[i] = i % 251;
  return bytes;
}

function makeWebpBytes(extraLen = 32) {
  const bytes = new Uint8Array(12 + extraLen);
  bytes.set([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0);
  return bytes;
}

function makeMockResponse({
  ok = true,
  status = 200,
  type = "cors",
  contentType = "image/jpeg",
  bytes = makeJpegBytes(),
} = {}) {
  return {
    ok,
    status,
    type,
    headers: {
      get(key) {
        if (String(key).toLowerCase() === "content-type") return contentType;
        return null;
      },
    },
    async blob() {
      return new Blob([bytes], { type: contentType });
    },
  };
}

function makeMockCanvas({ failToBlob = false } = {}) {
  const ops = [];
  const jpegBytes = makeJpegBytes(48);
  const canvas = {
    width: 0,
    height: 0,
    getContext(kind) {
      ops.push(`getContext:${kind}`);
      return {
        fillStyle: "",
        fillRect(x, y, w, h) {
          ops.push(`fillRect:${x},${y},${w},${h}`);
        },
        drawImage(_src, x, y, w, h) {
          ops.push(`drawImage:${x},${y},${w},${h}`);
        },
      };
    },
    toBlob(cb, mime, quality) {
      ops.push(`toBlob:${mime}:${quality}`);
      if (failToBlob) {
        cb(null);
        return;
      }
      cb(new Blob([jpegBytes], { type: "image/jpeg" }));
    },
    toDataURL(mime, quality) {
      ops.push(`toDataURL:${mime}:${quality}`);
      return `data:image/jpeg;base64,${Buffer.from(jpegBytes).toString("base64")}`;
    },
  };
  return { canvas, ops };
}

test("1. Environment detection: prioritizes standalone iOS & Android PWA over WebView heuristics", () => {
  // iOS Standalone PWA omits "Safari/" in UA — MUST NOT be misclassified as WebView!
  const iosPwaNavigator = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    platform: "iPhone",
    maxTouchPoints: 5,
    navigatorStandalone: true,
    displayModeStandalone: false,
    hasShare: true,
    canShareFiles: true,
  });
  assert.equal(iosPwaNavigator.platform, "ios");
  assert.equal(iosPwaNavigator.os, "ios");
  assert.equal(iosPwaNavigator.isStandalonePwa, true);
  assert.equal(iosPwaNavigator.isWebView, false);
  assert.equal(iosPwaNavigator.webViewApp, null);
  assert.equal(iosPwaNavigator.canShareFiles, true);

  // iOS Standalone PWA detected via display-mode media query
  const iosPwaMedia = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
    platform: "iPhone",
    maxTouchPoints: 5,
    navigatorStandalone: false,
    displayModeStandalone: true,
    hasShare: true,
    canShareFiles: true,
  });
  assert.equal(iosPwaMedia.platform, "ios");
  assert.equal(iosPwaMedia.isStandalonePwa, true);
  assert.equal(iosPwaMedia.isWebView, false);

  // Android Standalone PWA (WebAPK)
  const androidPwa = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
    platform: "Linux armv8l",
    maxTouchPoints: 5,
    navigatorStandalone: false,
    displayModeStandalone: true,
    hasShare: true,
    canShareFiles: true,
  });
  assert.equal(androidPwa.platform, "android");
  assert.equal(androidPwa.os, "android");
  assert.equal(androidPwa.isStandalonePwa, true);
  assert.equal(androidPwa.isWebView, false);
  assert.equal(androidPwa.canShareFiles, true);
});

test("2. Environment detection: accurately detects iOS Safari/Chrome, iPadOS, Android, WebViews, and Desktop", () => {
  const iosSafari = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    hasShare: true,
    canShareFiles: true,
  });
  assert.equal(iosSafari.platform, "ios");
  assert.equal(iosSafari.isWebView, false);

  const iosChrome = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1",
    hasShare: true,
    canShareFiles: true,
  });
  assert.equal(iosChrome.platform, "ios");
  assert.equal(iosChrome.isWebView, false);

  const ipadOs = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    platform: "MacIntel",
    maxTouchPoints: 5,
    hasShare: true,
    canShareFiles: true,
  });
  assert.equal(ipadOs.platform, "ios");
  assert.equal(ipadOs.isWebView, false);

  const zaloIos = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ZaloTheme/light Zalo/240501",
    hasShare: true,
    canShareFiles: true,
  });
  assert.equal(zaloIos.platform, "webview");
  assert.equal(zaloIos.isWebView, true);
  assert.equal(zaloIos.webViewApp, "zalo");
  assert.equal(zaloIos.canShareFiles, false);

  const fbAndroid = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.0.0 Mobile Safari/537.36 [FBAN/EMA;FBAV/410.0.0.0;]",
    hasShare: true,
    canShareFiles: true,
  });
  assert.equal(fbAndroid.platform, "webview");
  assert.equal(fbAndroid.webViewApp, "facebook");
  assert.equal(fbAndroid.canShareFiles, false);

  const messengerIos = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219 [FBAN/MessengerForiOS;FBAV/450.0.0]",
    hasShare: true,
    canShareFiles: true,
  });
  assert.equal(messengerIos.platform, "webview");
  assert.equal(messengerIos.webViewApp, "messenger");

  const desktopChrome = detectDownloadEnvironment({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    platform: "Win32",
    maxTouchPoints: 0,
    hasShowDirectoryPicker: true,
  });
  assert.equal(desktopChrome.platform, "desktop");
  assert.equal(desktopChrome.canSaveToDirectory, true);
});

test("3. Filenames, quick ranges, and safe batch partitioning (count & byte ceiling)", () => {
  assert.equal(sanitizeDownloadPrefix("  HR-000123 / test  "), "HR-000123-test");
  assert.equal(sanitizeDownloadPrefix(""), "can-ho");
  assert.equal(buildApartmentImageFilename("HR-000123", 0, 15), "HR-000123-01.jpg");
  assert.equal(buildApartmentImageFilename("HR-000123", 14, 15), "HR-000123-15.jpg");
  assert.equal(buildApartmentImageFilename("HR-000123", 9, 120), "HR-000123-010.jpg");

  const ranges = buildSelectionRanges(25, 10);
  assert.equal(ranges.length, 3);
  assert.deepEqual(
    ranges.map((r) => [r.start, r.end, r.indices.length]),
    [
      [1, 10, 10],
      [11, 20, 10],
      [21, 25, 5],
    ],
  );

  // Count-based partitioning: 25 x 1MB -> 10 + 10 + 5
  const twentyFive = Array.from({ length: 25 }, (_, i) => ({
    index: i,
    url: `https://firebasestorage.googleapis.com/v0/b/demo/o/${i}.jpg?alt=media`,
    fileName: `HR-000001-${String(i + 1).padStart(2, "0")}.jpg`,
    file: new File([new Uint8Array(1024 * 1024)], `f-${i}.jpg`, { type: "image/jpeg" }),
    sizeBytes: 1024 * 1024,
    convertedToJpeg: false,
    retriedWithoutCache: false,
  }));
  const byCount = partitionPreparedImages(twentyFive, {
    maxFilesPerBatch: 10,
    maxBytesPerBatch: 25 * 1024 * 1024,
  });
  assert.equal(byCount.length, 3);
  assert.deepEqual(
    byCount.map((b) => [b.files.length, b.startOrder, b.endOrder]),
    [
      [10, 1, 10],
      [10, 11, 20],
      [5, 21, 25],
    ],
  );

  // Byte-ceiling partitioning: 6 x 9MB under 25MB -> 2 + 2 + 2
  const heavySix = Array.from({ length: 6 }, (_, i) => ({
    index: i,
    url: `https://firebasestorage.googleapis.com/v0/b/demo/o/heavy-${i}.jpg?alt=media`,
    fileName: `HR-000002-0${i + 1}.jpg`,
    file: new File(["x"], `h-${i}.jpg`, { type: "image/jpeg" }),
    sizeBytes: 9 * 1024 * 1024,
    convertedToJpeg: false,
    retriedWithoutCache: false,
  }));
  const byBytes = partitionPreparedImages(heavySix, {
    maxFilesPerBatch: 10,
    maxBytesPerBatch: 25 * 1024 * 1024,
  });
  assert.equal(byBytes.length, 3);
  assert.deepEqual(
    byBytes.map((b) => b.files.length),
    [2, 2, 2],
  );
});

test("4. Direct CORS fetch retries AT MOST ONCE with cache:'reload' on stale non-CORS cache and NEVER calls /api/download-image", async () => {
  const storageUrl =
    "https://firebasestorage.googleapis.com/v0/b/quang-apartment.firebasestorage.app/o/apartments%2F1.jpg?alt=media&token=abc";

  // Hard guard against proxy URLs
  assert.equal(isDirectFetchableImageUrl("/api/download-image?url=https://a.com/1.jpg"), false);
  assert.equal(isDirectFetchableImageUrl("https://hanoiresidences.site/api/download-image?url=x"), false);
  assert.equal(isDirectFetchableImageUrl(storageUrl), true);

  // Case A: First attempt throws TypeError (stale non-CORS cached <img>), second with cache:'reload' succeeds
  const callsA = [];
  const resA = await fetchDirectImageBlob(storageUrl, {
    deps: {
      fetchImpl: async (url, init) => {
        callsA.push({ url, mode: init?.mode, cache: init?.cache, credentials: init?.credentials });
        if (callsA.length === 1) {
          throw new TypeError("Failed to fetch");
        }
        return makeMockResponse({ bytes: makeJpegBytes(64) });
      },
    },
  });
  assert.equal(resA.ok, true);
  assert.equal(resA.retriedWithoutCache, true);
  assert.equal(callsA.length, 2);
  assert.equal(callsA[0].cache, "default");
  assert.equal(callsA[1].cache, "reload");
  assert.equal(callsA.every((c) => !String(c.url).includes("/api/download-image")), true);

  // Case B: First attempt returns opaque response (type: "opaque", status: 0), second succeeds
  const callsB = [];
  const resB = await fetchDirectImageBlob(storageUrl, {
    deps: {
      fetchImpl: async (url, init) => {
        callsB.push({ url, cache: init?.cache });
        if (callsB.length === 1) {
          return makeMockResponse({ ok: false, status: 0, type: "opaque" });
        }
        return makeMockResponse({ bytes: makeJpegBytes(32) });
      },
    },
  });
  assert.equal(resB.ok, true);
  assert.equal(resB.retriedWithoutCache, true);
  assert.equal(callsB.length, 2);
  assert.equal(callsB[1].cache, "reload");

  // Case C: Real CORS block (bucket CORS not enabled yet) — retries once, stops, classifies cors_blocked, ZERO proxy calls
  const callsC = [];
  const resC = await fetchDirectImageBlob(storageUrl, {
    deps: {
      fetchImpl: async (url, init) => {
        callsC.push({ url, cache: init?.cache });
        throw new TypeError("Failed to fetch");
      },
    },
  });
  assert.equal(resC.ok, false);
  assert.equal(resC.reason, "cors_blocked");
  assert.equal(resC.retriedWithoutCache, true);
  assert.equal(callsC.length, 2);
  assert.equal(callsC.some((c) => String(c.url).includes("/api/download-image")), false);
});

test("5. JPEG conversion: pass-through valid JPEG, convert WebP via createImageBitmap, and fallback to HTMLImageElement with RAM cleanup", async () => {
  // Valid JPEG passes through untouched without invoking decoders
  assert.equal(hasJpegMagicBytes(makeJpegBytes()), true);
  assert.equal(hasJpegMagicBytes(makeWebpBytes()), false);

  let decoderCalled = false;
  const passthrough = await convertBlobToJpegFile(
    new Blob([makeJpegBytes(40)], { type: "image/jpeg" }),
    "HR-000100-01.jpg",
    {
      createImageBitmapImpl: async () => {
        decoderCalled = true;
        throw new Error("should not be called");
      },
    },
  );
  assert.equal(decoderCalled, false);
  assert.equal(passthrough.convertedToJpeg, false);
  assert.equal(passthrough.file.type, "image/jpeg");
  assert.equal(passthrough.file.name, "HR-000100-01.jpg");

  // WebP decoded via createImageBitmap -> capped <= 4096px, bitmap.close() called, canvas reset to 0x0
  let bitmapClosed = false;
  const mockCanvas1 = makeMockCanvas();
  const convertedPrimary = await convertBlobToJpegFile(
    new Blob([makeWebpBytes(40)], { type: "image/webp" }),
    "HR-000100-02.jpg",
    {
      createImageBitmapImpl: async () => ({
        width: 8192,
        height: 4096,
        close() {
          bitmapClosed = true;
        },
      }),
      createCanvasImpl: () => mockCanvas1.canvas,
    },
  );
  assert.equal(convertedPrimary.convertedToJpeg, true);
  assert.equal(convertedPrimary.file.type, "image/jpeg");
  assert.equal(bitmapClosed, true);
  assert.equal(mockCanvas1.canvas.width, 0);
  assert.equal(mockCanvas1.canvas.height, 0);
  assert.ok(mockCanvas1.ops.includes("drawImage:0,0,4096,2048"));

  // Fallback decoder when createImageBitmap fails + toBlob returns null (falls back to toDataURL)
  let fallbackCleaned = false;
  const mockCanvas2 = makeMockCanvas({ failToBlob: true });
  const convertedFallback = await convertBlobToJpegFile(
    new Blob([makeWebpBytes(40)], { type: "image/webp" }),
    "HR-000100-03.jpg",
    {
      createImageBitmapImpl: async () => {
        throw new Error("createImageBitmap unsupported");
      },
      decodeImageElementImpl: async () => ({
        source: {},
        width: 1600,
        height: 1200,
        cleanup() {
          fallbackCleaned = true;
        },
      }),
      createCanvasImpl: () => mockCanvas2.canvas,
    },
  );
  assert.equal(convertedFallback.convertedToJpeg, true);
  assert.equal(convertedFallback.file.type, "image/jpeg");
  assert.equal(fallbackCleaned, true);
  assert.equal(mockCanvas2.canvas.width, 0);
  assert.equal(mockCanvas2.canvas.height, 0);
  assert.ok(mockCanvas2.ops.some((op) => op.startsWith("toDataURL:image/jpeg")));
});

test("6. prepareApartmentImages: respects concurrency limit, handles partial 404/errors, all-CORS block, and AbortController", async () => {
  const urls = Array.from(
    { length: 6 },
    (_, i) =>
      `https://firebasestorage.googleapis.com/v0/b/quang-apartment.firebasestorage.app/o/apartments%2Fp${i}.jpg?alt=media`,
  );

  // Concurrency & partial error handling (index 1 -> 404, index 4 -> CORS block)
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchedUrls = [];

  const partialResult = await prepareApartmentImages({
    urls,
    apartmentCode: "HR-000555",
    concurrency: 2,
    deps: {
      fetchImpl: async (url) => {
        fetchedUrls.push(String(url));
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 8));
        inFlight -= 1;
        if (String(url).includes("p1.jpg")) {
          return makeMockResponse({ ok: false, status: 404 });
        }
        if (String(url).includes("p4.jpg")) {
          throw new TypeError("Failed to fetch");
        }
        return makeMockResponse({ bytes: makeJpegBytes(24) });
      },
    },
  });

  assert.ok(maxInFlight <= 2, `Expected maxInFlight <= 2, got ${maxInFlight}`);
  assert.equal(partialResult.aborted, false);
  assert.equal(partialResult.allCorsBlocked, false);
  assert.equal(partialResult.hasCorsError, true);
  assert.equal(partialResult.files.length, 4);
  assert.equal(partialResult.failed.length, 2);
  assert.deepEqual(
    partialResult.files.map((f) => f.fileName),
    ["HR-000555-01.jpg", "HR-000555-03.jpg", "HR-000555-04.jpg", "HR-000555-06.jpg"],
  );
  assert.equal(
    fetchedUrls.some((u) => u.includes("/api/download-image")),
    false,
  );

  // All-CORS blocked scenario (simulating bucket before CORS is enabled)
  const corsAttemptUrls = [];
  const allBlocked = await prepareApartmentImages({
    urls: urls.slice(0, 3),
    apartmentCode: "HR-000555",
    concurrency: 2,
    deps: {
      fetchImpl: async (url) => {
        corsAttemptUrls.push(String(url));
        throw new TypeError("Failed to fetch");
      },
    },
  });
  assert.equal(allBlocked.files.length, 0);
  assert.equal(allBlocked.failed.length, 3);
  assert.equal(allBlocked.allCorsBlocked, true);
  assert.equal(
    corsAttemptUrls.some((u) => u.includes("/api/download-image")),
    false,
  );

  // AbortController mid-flight cancellation
  const controller = new AbortController();
  let startedCount = 0;
  const abortedResult = await prepareApartmentImages({
    urls,
    apartmentCode: "HR-000555",
    concurrency: 1,
    signal: controller.signal,
    deps: {
      fetchImpl: async () => {
        startedCount += 1;
        if (startedCount === 2) {
          controller.abort();
        }
        return makeMockResponse({ bytes: makeJpegBytes(16) });
      },
    },
  });
  assert.equal(abortedResult.aborted, true);
  assert.ok(abortedResult.files.length < urls.length);
});

test("7. Share cancellation is non-error, and iOS PWA / WebView / Android / Desktop delivery paths behave safely", async () => {
  const sampleFile = new File([makeJpegBytes(32)], "HR-000777-01.jpg", {
    type: "image/jpeg",
  });

  // Requirement A.3: Closing OS share sheet returns "cancelled" (not "failed")
  const cancelOutcome = await sharePreparedImageFiles([sampleFile], {
    canShareImpl: () => true,
    shareImpl: async () => {
      const err = new Error("Share canceled");
      err.name = "AbortError";
      throw err;
    },
  });
  assert.equal(cancelOutcome, "cancelled");

  // Successful share passes files-only ShareData first (best for iOS Photos & Zalo/FB albums)
  const sharedPayloads = [];
  const okOutcome = await sharePreparedImageFiles([sampleFile], {
    title: "HR-000777",
    canShareImpl: () => true,
    shareImpl: async (data) => {
      sharedPayloads.push(data);
    },
  });
  assert.equal(okOutcome, "shared");
  assert.equal(sharedPayloads.length, 1);
  assert.equal(sharedPayloads[0].files?.length, 1);
  assert.equal("url" in sharedPayloads[0], false);

  // Build ZIP lazily using existing jszip package
  const preparedItem = {
    index: 0,
    url: "https://firebasestorage.googleapis.com/v0/b/demo/o/1.jpg?alt=media",
    fileName: "HR-000777-01.jpg",
    file: sampleFile,
    sizeBytes: sampleFile.size,
    convertedToJpeg: false,
    retriedWithoutCache: false,
  };
  const zipFile = await buildPreparedImagesZipFile([preparedItem], "HR-000777");
  assert.equal(zipFile.name, "HR-000777.zip");
  assert.ok(zipFile.size > 0);

  // Requirement B.7: iOS Standalone PWA MUST NEVER call blob <a download> (prevents trapped viewer)
  let anchorTriggered = false;
  const iosPwaEnv = {
    platform: "ios",
    os: "ios",
    isStandalonePwa: true,
    isWebView: false,
  };
  const step1Zip = await deliverZipFileSafely(zipFile, iosPwaEnv, {
    fromDirectUserTap: false,
    triggerDownloadImpl: () => {
      anchorTriggered = true;
      return true;
    },
  });
  assert.equal(step1Zip.status, "needs_share_tap");
  assert.equal(anchorTriggered, false);

  const step2Zip = await deliverZipFileSafely(zipFile, iosPwaEnv, {
    fromDirectUserTap: true,
    canShareImpl: () => true,
    shareImpl: async () => {},
    triggerDownloadImpl: () => {
      anchorTriggered = true;
      return true;
    },
  });
  assert.equal(step2Zip.status, "shared");
  assert.equal(anchorTriggered, false);

  // Requirement A.4: WebView reports "blocked" explicitly when download cannot execute
  const webViewBlocked = await deliverZipFileSafely(
    zipFile,
    { platform: "webview", os: "ios", isStandalonePwa: false, isWebView: true },
    { triggerDownloadImpl: () => false },
  );
  assert.equal(webViewBlocked.status, "blocked");

  // Android direct save writes each JPG in order
  const savedNames = [];
  const directRes = await savePreparedImagesIndividually(
    [preparedItem, { ...preparedItem, index: 1, fileName: "HR-000777-02.jpg" }],
    {
      delayMs: 0,
      triggerDownloadImpl: (_blob, name) => {
        savedNames.push(name);
        return true;
      },
    },
  );
  assert.equal(directRes.savedCount, 2);
  assert.deepEqual(savedNames, ["HR-000777-01.jpg", "HR-000777-02.jpg"]);

  // Desktop directory save writes files & handles picker cancellation cleanly
  const writtenFiles = [];
  const dirRes = await savePreparedImagesToDirectory([preparedItem], {
    showDirectoryPickerImpl: async () => ({
      async getFileHandle(name) {
        return {
          async createWritable() {
            return {
              async write(blob) {
                writtenFiles.push({ name, size: blob.size });
              },
              async close() {},
            };
          },
        };
      },
    }),
  });
  assert.equal(dirRes.savedCount, 1);
  assert.equal(dirRes.cancelled, false);
  assert.deepEqual(writtenFiles, [{ name: "HR-000777-01.jpg", size: sampleFile.size }]);

  const dirCancel = await savePreparedImagesToDirectory([preparedItem], {
    showDirectoryPickerImpl: async () => {
      const err = new Error("User aborted");
      err.name = "AbortError";
      throw err;
    },
  });
  assert.equal(dirCancel.cancelled, true);
  assert.equal(dirCancel.savedCount, 0);
});

test("8. Architecture, RBAC, lazy-loading, Lightbox non-nesting, PWA safe-area & zero Cloud Run proxy invariants", () => {
  // Exact RBAC preservation: only collaborator, agent, admin, director can download
  assert.equal(rbacMod.hasCtvAccess("collaborator"), true);
  assert.equal(rbacMod.hasCtvAccess("agent"), true);
  assert.equal(rbacMod.hasCtvAccess("admin"), true);
  assert.equal(rbacMod.hasCtvAccess("director"), true);
  assert.equal(rbacMod.hasCtvAccess("user"), false);
  assert.equal(rbacMod.hasCtvAccess("landlord"), false);
  assert.equal(rbacMod.hasCtvAccess(null), false);
  assert.equal(rbacMod.hasCtvAccess(undefined), false);

  const longTermSrc = fs.readFileSync(
    path.resolve("src/components/apartment-details-page-client.tsx"),
    "utf8",
  );
  const shortTermSrc = fs.readFileSync(
    path.resolve("src/components/short-term-detail-client.tsx"),
    "utf8",
  );
  const lightboxSrc = fs.readFileSync(
    path.resolve("src/components/image-lightbox.tsx"),
    "utf8",
  );
  const dialogSrc = fs.readFileSync(
    path.resolve("src/components/bulk-image-download-dialog.tsx"),
    "utf8",
  );
  const libSrc = fs.readFileSync(
    path.resolve("src/lib/bulk-image-download.ts"),
    "utf8",
  );

  // Zero Cloud Run proxy usage in any bulk download file/component
  for (const [label, src] of [
    ["apartment-details-page-client.tsx", longTermSrc],
    ["short-term-detail-client.tsx", shortTermSrc],
    ["image-lightbox.tsx", lightboxSrc],
    ["bulk-image-download-dialog.tsx", dialogSrc],
  ]) {
    assert.equal(
      src.includes("/api/download-image"),
      false,
      `${label} must NOT call /api/download-image`,
    );
    assert.equal(
      /import\s+JSZip\s+from\s+["']jszip["']/.test(src),
      false,
      `${label} must NOT statically import jszip`,
    );
  }

  // Library only references /api/download-image in its blocklist regex, never in fetch()
  assert.equal(libSrc.includes('fetch("/api/download-image'), false);
  assert.equal(libSrc.includes("fetch(`/api/download-image"), false);
  assert.equal(libSrc.includes('import("jszip")'), true);

  // All 3 UI entry points gate downloads with hasCtvAccess and lazy-load BulkImageDownloadDialog
  for (const [label, src] of [
    ["apartment-details-page-client.tsx", longTermSrc],
    ["short-term-detail-client.tsx", shortTermSrc],
    ["image-lightbox.tsx", lightboxSrc],
  ]) {
    assert.equal(src.includes("hasCtvAccess"), true, `${label} must use hasCtvAccess`);
    assert.equal(
      src.includes('import("@/components/bulk-image-download-dialog")'),
      true,
      `${label} must lazy-load BulkImageDownloadDialog`,
    );
  }

  // Requirement A.2: Lightbox closes itself BEFORE opening BulkImageDownloadDialog and preserves long-press single save
  assert.ok(lightboxSrc.includes("onClose();"));
  assert.ok(lightboxSrc.includes('WebkitTouchCallout: "default"'));

  // Requirement B.7: Dialog sticky footer protects iPhone/Android PWA bottom safe-area inset
  assert.ok(dialogSrc.includes("pwa-safe-footer"));
  assert.ok(dialogSrc.includes("--safe-bottom"));

  // Requirement B.6 & C: Existing /api/download-image route & PWA manifest remain intact
  assert.equal(fs.existsSync(path.resolve("src/app/api/download-image/route.ts")), true);
  assert.equal(fs.existsSync(path.resolve("public/manifest.json")), true);
  assert.equal(fs.existsSync(path.resolve("src/app/manifest.ts")), true);
});

test("9. Single-tap iOS save (>10 photos) with safety fallback & Android direct vs share limits", async () => {
  const makePreparedList = (count, bytesPerFile) =>
    Array.from({ length: count }, (_, i) => ({
      index: i,
      url: `https://firebasestorage.googleapis.com/v0/b/demo/o/apt-${i}.jpg?alt=media`,
      fileName: `HR-001025-${String(i + 1).padStart(2, "0")}.jpg`,
      file: new File([new Uint8Array(64)], `HR-001025-${String(i + 1).padStart(2, "0")}.jpg`, {
        type: "image/jpeg",
      }),
      sizeBytes: bytesPerFile,
      convertedToJpeg: false,
      retriedWithoutCache: false,
    }));

  // 1) iOS (Safari, Chrome iOS, Standalone PWA): 25 photos (1.5 MiB each = 37.5 MiB) -> 1 single batch!
  const ios25 = makePreparedList(25, Math.round(1.5 * 1024 * 1024));
  const iosSingle = partitionPreparedImagesForPlatform(ios25, "ios", {
    canShareImpl: ({ files }) => Array.isArray(files) && files.length === 25,
  });
  assert.equal(iosSingle.batches.length, 1);
  assert.equal(iosSingle.batches[0].files.length, 25);
  assert.equal(iosSingle.batches[0].startOrder, 1);
  assert.equal(iosSingle.batches[0].endOrder, 25);
  assert.equal(iosSingle.splitReason, null);

  // Full 16-photo end-to-end prepareApartmentImages on iOS -> 1 batch, bounded concurrency, 0 proxy requests
  const urls16 = Array.from(
    { length: 16 },
    (_, i) => `https://firebasestorage.googleapis.com/v0/b/demo/o/photo-${i}.jpg?alt=media`,
  );
  const fetchedUrls = [];
  const iosPrep16 = await prepareApartmentImages({
    urls: urls16,
    apartmentCode: "HR-000999",
    platform: "ios",
    concurrency: 2,
    canShareImpl: () => true,
    deps: {
      fetchImpl: async (url) => {
        fetchedUrls.push(String(url));
        return makeMockResponse({ bytes: makeJpegBytes(128) });
      },
    },
  });
  assert.equal(iosPrep16.files.length, 16);
  assert.equal(iosPrep16.batches.length, 1);
  assert.equal(iosPrep16.batches[0].files.length, 16);
  assert.equal(iosPrep16.splitReason, null);
  assert.equal(
    fetchedUrls.some((u) => u.includes("/api/download-image")),
    false,
    "Must never route bulk downloads through /api/download-image",
  );

  // Sharing all 16 files on iOS invokes navigator.share ONCE with all 16 files
  let sharedCount = 0;
  let shareCalls = 0;
  const shareAllRes = await sharePreparedImageFiles(
    iosPrep16.batches[0].files.map((item) => item.file),
    {
      canShareImpl: () => true,
      shareImpl: async (data) => {
        shareCalls += 1;
        sharedCount = data.files?.length ?? 0;
      },
    },
  );
  assert.equal(shareAllRes, "shared");
  assert.equal(shareCalls, 1);
  assert.equal(sharedCount, 16);

  // 2) iOS safety fallback: triggers ONLY when browser explicitly rejects full bundle
  const ios20 = makePreparedList(20, 2 * 1024 * 1024);
  const iosRejected = partitionPreparedImagesForPlatform(ios20, "ios", {
    canShareImpl: ({ files }) => Array.isArray(files) && files.length <= 10,
  });
  assert.equal(iosRejected.splitReason, "browser_rejected");
  assert.equal(iosRejected.batches.length, 2);
  assert.deepEqual(
    iosRejected.batches.map((b) => b.files.length),
    [10, 10],
  );

  // 3) iOS extreme size fallback: triggers ONLY when exceeding IOS_SINGLE_BATCH_MAX_BYTES (120 MiB)
  const iosHuge = makePreparedList(15, 10 * 1024 * 1024); // 150 MiB > 120 MiB
  assert.ok(15 * 10 * 1024 * 1024 > IOS_SINGLE_BATCH_MAX_BYTES);
  const iosSizeSplit = partitionPreparedImagesForPlatform(iosHuge, "ios", {
    canShareImpl: () => true,
  });
  assert.equal(iosSizeSplit.splitReason, "size_limit");
  assert.ok(iosSizeSplit.batches.length > 1);

  // 4) Android primary direct save saves ALL 18 photos in 1 flow
  const android18 = makePreparedList(18, 1 * 1024 * 1024);
  const savedNames = [];
  const directRes = await savePreparedImagesIndividually(android18, {
    delayMs: 0,
    triggerDownloadImpl: (_blob, name) => {
      savedNames.push(name);
      return true;
    },
  });
  assert.equal(directRes.savedCount, 18);
  assert.equal(directRes.failedCount, 0);
  assert.equal(savedNames.length, 18);

  // 5) Android secondary share respects 10-file / 50 MiB browser limit
  assert.equal(ANDROID_SHARE_MAX_FILES_PER_BATCH, 10);
  assert.equal(ANDROID_SHARE_MAX_BYTES_PER_BATCH, 50 * 1024 * 1024);

  const androidShareByCount = partitionPreparedImagesForPlatform(android18, "android");
  assert.equal(androidShareByCount.splitReason, "android_share_limit");
  assert.equal(androidShareByCount.batches.length, 2);
  assert.deepEqual(
    androidShareByCount.batches.map((b) => b.files.length),
    [10, 8],
  );

  const androidHeavy8 = makePreparedList(8, 15 * 1024 * 1024); // 120 MiB > 50 MiB ceiling
  const androidShareByBytes = partitionPreparedImagesForPlatform(androidHeavy8, "android");
  assert.equal(androidShareByBytes.splitReason, "android_share_limit");
  assert.equal(androidShareByBytes.batches.length, 3);
  assert.deepEqual(
    androidShareByBytes.batches.map((b) => b.files.length),
    [3, 3, 2],
  );

  // 6) Dialog UI: removes unnecessary 10-photo quick-batch chips, passes platform, includes runtime iOS fallback
  const dialogSrc = fs.readFileSync(
    path.resolve("src/components/bulk-image-download-dialog.tsx"),
    "utf8",
  );
  assert.equal(dialogSrc.includes("Quick batch:"), false);
  assert.equal(dialogSrc.includes("Chọn nhanh:"), false);
  assert.equal(dialogSrc.includes("buildSelectionRanges"), false);
  assert.ok(dialogSrc.includes("platform: env.platform"));
  assert.ok(dialogSrc.includes("IOS_FALLBACK_MAX_FILES_PER_BATCH"));
  assert.ok(dialogSrc.includes('splitReason: "browser_rejected"'));
});

