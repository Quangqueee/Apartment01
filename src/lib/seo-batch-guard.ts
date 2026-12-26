export type SeoBatchPauseReason =
  | "rate_limited"
  | "quota_exceeded"
  | "timeout";

export type SeoBatchStopReason =
  | SeoBatchPauseReason
  | "auth"
  | "consecutive_failures";

/** Hard server-side time budget per SEO batch request (50s, safely under Cloud Run 300s ceiling). */
export const SEO_BATCH_SERVER_BUDGET_MS = 50_000;
/** Hard upper cap for server-side SEO batch budget (60s). */
export const SEO_BATCH_MAX_BUDGET_MS = 60_000;
/** Per-request timeout for each upstream AI API call (20s). */
export const SEO_BATCH_CALL_TIMEOUT_MS = 20_000;
/** Client fetch abort timeout slightly above server budget so browser never hangs on dropped sockets. */
export const SEO_BATCH_CLIENT_FETCH_TIMEOUT_MS = 65_000;
/** Auto-stop entire batch run after this many consecutive failed / 0-success batches. */
export const SEO_BATCH_MAX_CONSECUTIVE_FAILURES = 3;
export const SEO_BATCH_DEFAULT_RETRY_AFTER_SEC = 30;

export function resolveSeoBatchBudgetMs(rawEnvValue?: string): number {
  const parsed = Number(rawEnvValue);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return SEO_BATCH_SERVER_BUDGET_MS;
  }
  const minMs = process.env.NODE_ENV === "test" ? 50 : 15_000;
  return Math.min(SEO_BATCH_MAX_BUDGET_MS, Math.max(minMs, Math.floor(parsed)));
}

export function normalizeRetryAfterSec(
  rawValue: unknown,
  fallbackSec = SEO_BATCH_DEFAULT_RETRY_AFTER_SEC,
): number {
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num <= 0) return fallbackSec;
  return Math.min(300, Math.max(5, Math.ceil(num)));
}

export function formatSeoPauseMessage(
  reason: SeoBatchPauseReason,
  retryAfterSec: number,
): string {
  const wait = normalizeRetryAfterSec(retryAfterSec);
  if (reason === "quota_exceeded") {
    return `Nhà cung cấp AI đã hết hạn mức tạm thời. Đã dừng sớm để tránh treo máy chủ — vui lòng thử lại sau khoảng ${wait} giây.`;
  }
  if (reason === "timeout") {
    return `AI phản hồi quá chậm hoặc vượt giới hạn thời gian lô an toàn. Đã dừng sớm — vui lòng thử lại sau khoảng ${wait} giây.`;
  }
  return `AI đang chạm giới hạn tốc độ (429). Đã tạm dừng sớm thay vì chờ treo — vui lòng thử lại sau khoảng ${wait} giây.`;
}

export interface SeoBatchStepEvaluationInput {
  httpStatus: number;
  ok: boolean;
  abortedByClientTimeout?: boolean;
  networkError?: boolean;
  retryAfterHeader?: string | null;
  paused?: boolean;
  pauseReason?: string | null;
  retryAfterSec?: number | null;
  serverMessage?: string | null;
  succeededCount: number;
  failedCount: number;
  consecutiveFailures: number;
  maxConsecutiveFailures?: number;
}

export interface SeoBatchStepDecision {
  shouldStop: boolean;
  stopReason: SeoBatchStopReason | null;
  retryAfterSec: number | null;
  nextConsecutiveFailures: number;
  message: string | null;
}

export function evaluateSeoBatchStep(
  input: SeoBatchStepEvaluationInput,
): SeoBatchStepDecision {
  const maxFailures =
    input.maxConsecutiveFailures ?? SEO_BATCH_MAX_CONSECUTIVE_FAILURES;

  if (input.httpStatus === 401 || input.httpStatus === 403) {
    return {
      shouldStop: true,
      stopReason: "auth",
      retryAfterSec: null,
      nextConsecutiveFailures: input.consecutiveFailures + 1,
      message:
        input.serverMessage ||
        "Không có quyền hoặc phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
    };
  }

  const parsedRetry =
    input.retryAfterSec != null && Number(input.retryAfterSec) > 0
      ? normalizeRetryAfterSec(input.retryAfterSec)
      : input.retryAfterHeader
        ? normalizeRetryAfterSec(input.retryAfterHeader)
        : null;

  const isRateOrQuota =
    input.httpStatus === 429 ||
    input.pauseReason === "rate_limited" ||
    input.pauseReason === "quota_exceeded";

  if (isRateOrQuota) {
    const reason: SeoBatchPauseReason =
      input.pauseReason === "quota_exceeded"
        ? "quota_exceeded"
        : "rate_limited";
    const waitSec = parsedRetry ?? SEO_BATCH_DEFAULT_RETRY_AFTER_SEC;
    return {
      shouldStop: true,
      stopReason: reason,
      retryAfterSec: waitSec,
      nextConsecutiveFailures: input.consecutiveFailures + 1,
      message: input.serverMessage || formatSeoPauseMessage(reason, waitSec),
    };
  }

  const isTimeoutPause =
    input.abortedByClientTimeout ||
    input.pauseReason === "timeout" ||
    input.httpStatus === 504 ||
    (input.httpStatus === 503 && Boolean(input.paused));

  if (isTimeoutPause || input.paused) {
    const waitSec = parsedRetry ?? 20;
    return {
      shouldStop: true,
      stopReason: "timeout",
      retryAfterSec: waitSec,
      nextConsecutiveFailures: input.consecutiveFailures + 1,
      message:
        input.serverMessage || formatSeoPauseMessage("timeout", waitSec),
    };
  }

  const batchFailed =
    !input.ok ||
    Boolean(input.networkError) ||
    (input.succeededCount === 0 && input.failedCount > 0);

  if (batchFailed) {
    const nextConsecutiveFailures = input.consecutiveFailures + 1;
    if (nextConsecutiveFailures >= maxFailures) {
      return {
        shouldStop: true,
        stopReason: "consecutive_failures",
        retryAfterSec: parsedRetry ?? 30,
        nextConsecutiveFailures,
        message: `Đã tự động dừng đợt chạy sau ${nextConsecutiveFailures} lô lỗi liên tiếp để tránh lặp kéo dài và phát sinh chi phí.`,
      };
    }
    return {
      shouldStop: false,
      stopReason: null,
      retryAfterSec: parsedRetry,
      nextConsecutiveFailures,
      message: null,
    };
  }

  return {
    shouldStop: false,
    stopReason: null,
    retryAfterSec: null,
    nextConsecutiveFailures: 0,
    message: null,
  };
}
