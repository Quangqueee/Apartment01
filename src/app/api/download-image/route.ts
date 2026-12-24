// src/app/api/download-image/route.ts
import { NextResponse } from "next/server";

const ALLOWED_IMAGE_HOSTS = new Set([
  "firebasestorage.googleapis.com",
  "storage.googleapis.com",
]);

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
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

  try {
    // Fetch the image from the allowlisted Firebase/GCS URL without following redirects
    const imageResponse = await fetch(parsed.toString(), {
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });

    if (!imageResponse.ok) {
      throw new Error(`Failed to fetch image: ${imageResponse.statusText}`);
    }

    const rawContentType = imageResponse.headers.get("content-type") || "";
    const contentType = rawContentType.split(";")[0]?.trim().toLowerCase() || "";
    if (!contentType.startsWith("image/")) {
      return new NextResponse("Response is not an image", {
        status: 400,
        headers: NO_STORE_HEADERS,
      });
    }

    const rawLength = imageResponse.headers.get("content-length");
    if (rawLength) {
      const declaredBytes = Number(rawLength);
      if (Number.isFinite(declaredBytes) && declaredBytes > MAX_IMAGE_BYTES) {
        return new NextResponse("Image exceeds 15MB limit", {
          status: 413,
          headers: NO_STORE_HEADERS,
        });
      }
    }

    if (!imageResponse.body) {
      return new NextResponse("Empty image body", {
        status: 502,
        headers: NO_STORE_HEADERS,
      });
    }

    const reader = imageResponse.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_IMAGE_BYTES) {
        await reader.cancel().catch((err) => {
          console.warn("download-image reader.cancel failed:", err);
        });
        return new NextResponse("Image exceeds 15MB limit", {
          status: 413,
          headers: NO_STORE_HEADERS,
        });
      }
      chunks.push(value);
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return new NextResponse(combined, {
      status: 200,
      headers: {
        "Content-Type": rawContentType || contentType,
        "Content-Disposition": `attachment; filename="${safeFilename}"`,
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    console.error("Image download proxy error:", error);
    return new NextResponse("Failed to download image", {
      status: 500,
      headers: NO_STORE_HEADERS,
    });
  }
}
