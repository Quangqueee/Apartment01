// src/app/api/download-image/route.ts
import { NextResponse } from "next/server";

const ALLOWED_IMAGE_HOSTS = new Set([
  "firebasestorage.googleapis.com",
  "storage.googleapis.com",
]);

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const FETCH_HEADERS_TIMEOUT_MS = 10_000;
const STREAM_TOTAL_TIMEOUT_MS = 30_000;
const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
};

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const imageUrl = searchParams.get("url");
  const rawFilename = (searchParams.get("filename") || "").trim();
  const safeFilename =
    rawFilename
      .replace(/[^A-Za-z0-9._-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 120) || "image.jpg";

  if (!imageUrl) {
    return new NextResponse("Missing image URL", {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
  } catch {
    return new NextResponse("Invalid image URL", {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  if (parsed.protocol !== "https:") {
    return new NextResponse("Only HTTPS URLs are allowed", {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  if (
    parsed.username ||
    parsed.password ||
    (parsed.port !== "" && parsed.port !== "443")
  ) {
    return new NextResponse("Invalid URL credentials or port", {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_IMAGE_HOSTS.has(host)) {
    return new NextResponse("Forbidden image host", {
      status: 403,
      headers: NO_STORE_HEADERS,
    });
  }

  const upstreamAbort = new AbortController();
  let headersTimer: ReturnType<typeof setTimeout> | null = null;
  let streamTimer: ReturnType<typeof setTimeout> | null = null;
  let activeReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let cleanedUp = false;

  const abortUpstream = (reason?: unknown) => {
    if (!upstreamAbort.signal.aborted) {
      upstreamAbort.abort(reason);
    }
    if (activeReader) {
      activeReader.cancel().catch(() => {});
    }
  };

  const onRequestAbort = () => {
    abortUpstream(request.signal?.reason ?? new Error("Client disconnected"));
  };

  const cleanupLifecycle = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (headersTimer !== null) {
      clearTimeout(headersTimer);
      headersTimer = null;
    }
    if (streamTimer !== null) {
      clearTimeout(streamTimer);
      streamTimer = null;
    }
    if (request.signal) {
      request.signal.removeEventListener("abort", onRequestAbort);
    }
  };

  if (request.signal) {
    if (request.signal.aborted) {
      onRequestAbort();
    } else {
      request.signal.addEventListener("abort", onRequestAbort, { once: true });
    }
  }

  try {
    headersTimer = setTimeout(() => {
      abortUpstream(new Error("Image fetch headers timeout"));
    }, FETCH_HEADERS_TIMEOUT_MS);
    headersTimer.unref?.();

    // Fetch the image from the allowlisted Firebase/GCS URL without following redirects
    const imageResponse = await fetch(parsed.toString(), {
      redirect: "error",
      signal: upstreamAbort.signal,
    });

    if (headersTimer !== null) {
      clearTimeout(headersTimer);
      headersTimer = null;
    }

    if (!imageResponse.ok) {
      await imageResponse.body?.cancel().catch(() => {});
      throw new Error(`Failed to fetch image: ${imageResponse.statusText}`);
    }

    const rawContentType = imageResponse.headers.get("content-type") || "";
    const contentType = rawContentType.split(";")[0]?.trim().toLowerCase() || "";
    if (!contentType.startsWith("image/")) {
      await imageResponse.body?.cancel().catch(() => {});
      cleanupLifecycle();
      return new NextResponse("Response is not an image", {
        status: 400,
        headers: NO_STORE_HEADERS,
      });
    }

    const rawLength = imageResponse.headers.get("content-length");
    if (rawLength) {
      const declaredBytes = Number(rawLength);
      if (Number.isFinite(declaredBytes) && declaredBytes > MAX_IMAGE_BYTES) {
        await imageResponse.body?.cancel().catch(() => {});
        cleanupLifecycle();
        return new NextResponse("Image exceeds 15MB limit", {
          status: 413,
          headers: NO_STORE_HEADERS,
        });
      }
    }

    if (!imageResponse.body) {
      cleanupLifecycle();
      return new NextResponse("Empty image body", {
        status: 502,
        headers: NO_STORE_HEADERS,
      });
    }

    streamTimer = setTimeout(() => {
      abortUpstream(new Error("Image stream timeout"));
    }, STREAM_TOTAL_TIMEOUT_MS);
    streamTimer.unref?.();

    const reader = imageResponse.body.getReader();
    activeReader = reader;

    // Peek only the first chunk so oversized single-chunk responses without Content-Length
    // still return HTTP 413 cleanly without buffering the full image in RAM.
    const first = await reader.read();

    if (upstreamAbort.signal.aborted) {
      cleanupLifecycle();
      await reader.cancel().catch(() => {});
      activeReader = null;
      throw upstreamAbort.signal.reason instanceof Error
        ? upstreamAbort.signal.reason
        : new Error("Image download aborted");
    }

    const successHeaders = {
      "Content-Type": rawContentType || contentType,
      "Content-Disposition": `attachment; filename="${safeFilename}"`,
      "Cache-Control": "public, max-age=86400, s-maxage=86400",
      "X-Content-Type-Options": "nosniff",
    };

    if (first.done) {
      cleanupLifecycle();
      activeReader = null;
      try {
        reader.releaseLock();
      } catch {
        // ignore if lock already released
      }
      return new NextResponse(new Uint8Array(0), {
        status: 200,
        headers: successHeaders,
      });
    }

    let pendingFirstChunk: Uint8Array | null =
      first.value && first.value.byteLength > 0 ? first.value : null;
    let totalBytes = pendingFirstChunk ? pendingFirstChunk.byteLength : 0;

    if (totalBytes > MAX_IMAGE_BYTES) {
      cleanupLifecycle();
      activeReader = null;
      await reader.cancel().catch((err) => {
        console.warn("download-image reader.cancel failed:", err);
      });
      if (!upstreamAbort.signal.aborted) {
        upstreamAbort.abort(new Error("Image exceeds 15MB limit"));
      }
      return new NextResponse("Image exceeds 15MB limit", {
        status: 413,
        headers: NO_STORE_HEADERS,
      });
    }

    let streamFinalized = false;
    const finalizeStream = async (
      shouldCancelReader: boolean,
      shouldAbortUpstream: boolean,
    ) => {
      if (streamFinalized) return;
      streamFinalized = true;
      cleanupLifecycle();
      activeReader = null;
      if (shouldCancelReader) {
        await reader.cancel().catch((err) => {
          console.warn("download-image reader.cancel failed:", err);
        });
      } else {
        try {
          reader.releaseLock();
        } catch {
          // ignore if lock already released
        }
      }
      if (shouldAbortUpstream && !upstreamAbort.signal.aborted) {
        upstreamAbort.abort();
      }
    };

    const bodyStream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          if (pendingFirstChunk) {
            const chunk = pendingFirstChunk;
            pendingFirstChunk = null;
            controller.enqueue(chunk);
            return;
          }

          while (true) {
            if (upstreamAbort.signal.aborted) {
              await finalizeStream(true, false);
              controller.error(
                upstreamAbort.signal.reason instanceof Error
                  ? upstreamAbort.signal.reason
                  : new Error("Image download aborted"),
              );
              return;
            }

            const { done, value } = await reader.read();

            if (upstreamAbort.signal.aborted) {
              await finalizeStream(true, false);
              controller.error(
                upstreamAbort.signal.reason instanceof Error
                  ? upstreamAbort.signal.reason
                  : new Error("Image download aborted"),
              );
              return;
            }

            if (done) {
              await finalizeStream(false, false);
              controller.close();
              return;
            }

            if (!value || value.byteLength === 0) {
              continue;
            }

            totalBytes += value.byteLength;
            if (totalBytes > MAX_IMAGE_BYTES) {
              await finalizeStream(true, true);
              controller.error(new Error("Image exceeds 15MB limit"));
              return;
            }

            controller.enqueue(value);
            return;
          }
        } catch (err) {
          await finalizeStream(true, true);
          controller.error(err);
        }
      },
      async cancel() {
        pendingFirstChunk = null;
        await finalizeStream(true, true);
      },
    });

    return new NextResponse(bodyStream, {
      status: 200,
      headers: successHeaders,
    });
  } catch (error) {
    cleanupLifecycle();
    if (activeReader) {
      await activeReader.cancel().catch(() => {});
      activeReader = null;
    }
    console.error("Image download proxy error:", error);
    return new NextResponse("Failed to download image", {
      status: 500,
      headers: NO_STORE_HEADERS,
    });
  }
}
