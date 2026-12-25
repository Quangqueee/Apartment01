import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const OPS_SYNC_API_KEY_HEADER = "x-ops-api-key";

export const OPS_SYNC_BASE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: OPS_SYNC_API_KEY_HEADER,
  "X-Robots-Tag": "noindex, nofollow",
} as const;

/**
 * So sánh khóa bí mật theo thời gian hằng (constant-time) bằng SHA-256 + timingSafeEqual.
 * An toàn với mọi độ dài chuỗi đầu vào (không bao giờ ném RangeError).
 */
export function safeOpsApiKeyEqual(
  candidate: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  const provided = typeof candidate === "string" ? candidate.trim() : "";
  const secret = typeof expected === "string" ? expected.trim() : "";
  if (!provided || !secret) return false;
  const a = createHash("sha256").update(provided, "utf8").digest();
  const b = createHash("sha256").update(secret, "utf8").digest();
  return timingSafeEqual(a, b);
}

/**
 * Xác thực header `x-ops-api-key` đối chiếu biến môi trường `OPS_INTERNAL_API_KEY`.
 * - Chưa cấu hình khóa trên server -> 503 Service Unavailable (fail-closed, không fallback).
 * - Thiếu hoặc sai khóa -> 401 Unauthorized.
 * - Hợp lệ -> trả về `null`.
 */
export function verifyOpsSyncAuth(request: Request): NextResponse | null {
  const configuredKey = process.env.OPS_INTERNAL_API_KEY?.trim() || "";
  if (!configuredKey) {
    return NextResponse.json(
      { error: "OPS_INTERNAL_API_KEY chưa được cấu hình trên máy chủ." },
      { status: 503, headers: OPS_SYNC_BASE_HEADERS },
    );
  }

  const providedKey = request.headers.get(OPS_SYNC_API_KEY_HEADER);
  if (!safeOpsApiKeyEqual(providedKey, configuredKey)) {
    return NextResponse.json(
      { error: "Unauthorized: thiếu hoặc sai x-ops-api-key." },
      { status: 401, headers: OPS_SYNC_BASE_HEADERS },
    );
  }

  return null;
}

/**
 * Tính ETag ổn định chỉ từ dữ liệu nghiệp vụ đã chuẩn hóa
 * (đã loại bỏ các trường biến động theo thời điểm gọi như generatedAt, cache.hit).
 */
export function computeStableOpsEtag(businessPayload: unknown): string {
  const digest = createHash("sha256")
    .update(JSON.stringify(businessPayload), "utf8")
    .digest("hex")
    .slice(0, 32);
  return `"ops-v1-${digest}"`;
}

function normalizeEtagToken(token: string): string {
  return token
    .trim()
    .replace(/^W\//i, "")
    .replace(/^"|"$/g, "");
}

export function matchesIfNoneMatch(
  headerValue: string | null,
  currentEtag: string,
): boolean {
  if (!headerValue) return false;
  const expected = normalizeEtagToken(currentEtag);
  if (!expected) return false;

  return headerValue.split(",").some((part) => {
    const trimmed = part.trim();
    if (trimmed === "*") return true;
    return normalizeEtagToken(trimmed) === expected;
  });
}

/**
 * Trả phản hồi JSON kèm ETag ổn định & `Cache-Control: private, no-store`.
 * Nếu `If-None-Match` khớp với dữ liệu nghiệp vụ hiện tại -> `304 Not Modified`.
 */
export function respondWithOpsEtag<T extends Record<string, unknown>>(
  request: Request,
  options: {
    businessData: T;
    volatileMeta?: Record<string, unknown>;
  },
): NextResponse {
  const etag = computeStableOpsEtag(options.businessData);
  const headers = {
    ...OPS_SYNC_BASE_HEADERS,
    ETag: etag,
  };

  if (matchesIfNoneMatch(request.headers.get("if-none-match"), etag)) {
    return new NextResponse(null, { status: 304, headers });
  }

  return NextResponse.json(
    {
      ...options.businessData,
      ...(options.volatileMeta || {}),
    },
    { status: 200, headers },
  );
}

export function opsSyncErrorResponse(
  message: string,
  status = 500,
): NextResponse {
  return NextResponse.json(
    { error: message },
    { status, headers: OPS_SYNC_BASE_HEADERS },
  );
}
