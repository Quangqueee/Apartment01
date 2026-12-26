import { createHash } from "crypto";
import OpenAI from "openai";
import { ROOM_TYPES, getApartmentCategoryMeta } from "@/lib/constants";
import {
  SEO_BATCH_CALL_TIMEOUT_MS,
  SEO_BATCH_SERVER_BUDGET_MS,
  formatSeoPauseMessage,
  normalizeRetryAfterSec,
  type SeoBatchPauseReason,
} from "@/lib/seo-batch-guard";
import {
  buildPublicLocationForSeo,
  cleanSeoTitle,
  dedupeApartmentHighlights,
  sanitizeInputForSeoAi,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";

// ==========================================
// 1. CLIENT POOL & PROACTIVE RATE LIMITER
// ==========================================
const TPM_LIMIT = 12000;
const SAFETY_MARGIN = 0.85;
const EFFECTIVE_LIMIT = TPM_LIMIT * SAFETY_MARGIN; // 10,200 tokens / phút / key
const WINDOW_MS = 60_000;
const DEFAULT_SINGLE_DEADLINE_MS = 45_000;
const MIN_REMAINING_CALL_MS = 1_500;

export class AiProviderPausedError extends Error {
  readonly reason: SeoBatchPauseReason;
  readonly retryAfterSec: number;
  readonly provider?: string;
  readonly httpStatus: 429 | 503;

  constructor(
    reason: SeoBatchPauseReason,
    retryAfterSec: number,
    provider?: string,
    customMessage?: string,
  ) {
    const normalizedWait = normalizeRetryAfterSec(
      retryAfterSec,
      reason === "timeout" ? 20 : 30,
    );
    super(customMessage || formatSeoPauseMessage(reason, normalizedWait));
    this.name = "AiProviderPausedError";
    this.reason = reason;
    this.retryAfterSec = normalizedWait;
    this.provider = provider;
    this.httpStatus = reason === "timeout" ? 503 : 429;
  }
}

export function isAiProviderPausedError(
  error: unknown,
): error is AiProviderPausedError {
  return (
    error instanceof AiProviderPausedError ||
    (typeof error === "object" &&
      error !== null &&
      (error as { name?: unknown }).name === "AiProviderPausedError" &&
      typeof (error as { reason?: unknown }).reason === "string")
  );
}

interface TokenEntry {
  tokens: number;
  timestamp: number;
}

interface GroqKeySlot {
  index: number;
  client: OpenAI;
  window: TokenEntry[];
  cooldownUntil: number;
  cooldownReason?: "rate_limited" | "quota_exceeded";
}

let groqSlots: GroqKeySlot[] | null = null;
let rrCursor = 0;

function getGroqSlots(): GroqKeySlot[] {
  if (!groqSlots) {
    const keys = [
      process.env.GROQ_API_KEY,
      process.env.GROQ_API_KEY_2,
      process.env.GROQ_API_KEY_3,
    ].filter((k): k is string => Boolean(k && k.trim()));

    groqSlots = keys.map((apiKey, index) => ({
      index,
      client: new OpenAI({
        apiKey: apiKey.trim(),
        baseURL: "https://api.groq.com/openai/v1",
        timeout: SEO_BATCH_CALL_TIMEOUT_MS,
        maxRetries: 0,
      }),
      window: [],
      cooldownUntil: 0,
    }));
  }
  return groqSlots;
}

let geminiClient: OpenAI | null | undefined;
let geminiCooldownUntil = 0;
let geminiCooldownReason: "rate_limited" | "quota_exceeded" | undefined;
const GEMINI_BATCH_MODEL = "gemini-2.5-flash-lite";

function getGeminiClient(): OpenAI | null {
  if (geminiClient === undefined) {
    const key = process.env.GEMINI_API_KEY?.trim();
    geminiClient = key
      ? new OpenAI({
          apiKey: key,
          baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
          timeout: SEO_BATCH_CALL_TIMEOUT_MS,
          maxRetries: 0,
        })
      : null;
  }
  return geminiClient;
}

function isGeminiAvailable(): boolean {
  return Boolean(getGeminiClient()) && Date.now() >= geminiCooldownUntil;
}

function getGeminiCooldownPauseError(): AiProviderPausedError | null {
  if (!getGeminiClient() || Date.now() >= geminiCooldownUntil) return null;
  const waitSec = Math.ceil((geminiCooldownUntil - Date.now()) / 1000);
  return new AiProviderPausedError(
    geminiCooldownReason || "rate_limited",
    waitSec,
    "gemini",
  );
}

type SeoModelConfig = {
  id: string;
  reasoningEffort: "none" | "low";
  maxCompletionTokens: number;
};

// Qwen 3.8: model Groq còn host, viết tiếng Việt tốt hơn gpt-oss.
// Free/on_demand giới hạn ~1000 OTPM cho Qwen — giữ maxCompletionTokens 850.
// gpt-oss-120b là production fallback & batch model.
const SEO_MODELS: SeoModelConfig[] = [
  { id: "qwen/qwen3.8-27b", reasoningEffort: "none", maxCompletionTokens: 850 },
  { id: "openai/gpt-oss-120b", reasoningEffort: "low", maxCompletionTokens: 1600 },
];

type ProviderErrorShape = {
  status?: number;
  code?: string;
  message?: string;
  failed_generation?: string;
  error?: {
    code?: string;
    message?: string;
    failed_generation?: string;
  };
  headers?: {
    "retry-after"?: string;
    get?: (name: string) => string | null;
  };
};

function asProviderError(error: unknown): ProviderErrorShape {
  if (typeof error === "object" && error !== null) {
    return error as ProviderErrorShape;
  }
  return {};
}

type RawSummaryPayload = {
  id?: unknown;
  seoTitle?: unknown;
  seoDescription?: unknown;
  description?: unknown;
  highlights?: unknown;
  vi?: unknown;
  en?: unknown;
  items?: unknown;
};

function providerErrorMessage(error: unknown): string {
  const err = asProviderError(error);
  return String(err.error?.message || err.message || "");
}

function isRequestTooLargeError(error: unknown): boolean {
  const msg = providerErrorMessage(error).toLowerCase();
  return msg.includes("request too large") || msg.includes("otpm");
}

function isRateLimitError(error: unknown): boolean {
  return asProviderError(error).status === 429 && !isRequestTooLargeError(error);
}

function isQuotaExceededError(error: unknown): boolean {
  const err = asProviderError(error);
  const msg = providerErrorMessage(error).toLowerCase();
  return (
    err.status === 402 ||
    err.error?.code === "insufficient_quota" ||
    msg.includes("insufficient_quota") ||
    msg.includes("quota exceeded") ||
    msg.includes("resource_exhausted")
  );
}

function isProviderTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: unknown; code?: unknown; message?: unknown };
  const name = String(err.name || "").toLowerCase();
  const code = String(err.code || "").toLowerCase();
  const msg = String(err.message || "").toLowerCase();
  return (
    name.includes("abort") ||
    name.includes("timeout") ||
    code === "etimedout" ||
    code === "econnaborted" ||
    code === "abort_err" ||
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("aborted")
  );
}

function computeCallTimeoutMs(
  deadlineMs: number | undefined,
  perCallTimeoutMs: number,
  provider?: string,
  minRemainingMs = MIN_REMAINING_CALL_MS,
): number {
  if (!deadlineMs) return perCallTimeoutMs;
  const remainingMs = deadlineMs - Date.now();
  if (remainingMs < minRemainingMs) {
    throw new AiProviderPausedError("timeout", 20, provider);
  }
  return Math.max(50, Math.min(perCallTimeoutMs, remainingMs));
}

async function runWithAbortTimeout<T>(
  timeoutMs: number,
  provider: string,
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  if (typeof timer.unref === "function") timer.unref();

  try {
    return await fn(controller.signal);
  } catch (error: unknown) {
    if (timedOut || isProviderTimeoutError(error)) {
      throw new AiProviderPausedError("timeout", 20, provider);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function isModelUnavailableError(error: unknown): boolean {
  const err = asProviderError(error);
  const status = err.status;
  const code = String(err.error?.code || err.code || "").toLowerCase();
  const msg = providerErrorMessage(error).toLowerCase();
  if (status === 404) return true;
  if (
    code.includes("model_decommissioned") ||
    code.includes("model_not_found") ||
    code === "json_validate_failed"
  ) {
    return true;
  }
  return (
    msg.includes("decommissioned") ||
    msg.includes("does not exist") ||
    msg.includes("is not available") ||
    msg.includes("failed to generate json")
  );
}

function extractOtpmLimit(error: unknown): number | null {
  const match = providerErrorMessage(error).match(/Limit (\d+), Requested (\d+)/i);
  return match ? Number(match[1]) : null;
}

function parseRetryDelayMs(error: unknown, fallbackMs: number): number {
  const err = asProviderError(error);
  const retryAfterHeader =
    err.headers?.["retry-after"] ||
    (typeof err.headers?.get === "function" ? err.headers.get("retry-after") : null);
  if (retryAfterHeader) {
    const sec = Number(retryAfterHeader);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(Math.ceil(sec * 1000) + 200, 60_000);
    }
  }
  const match = providerErrorMessage(error).match(/try again in\s+(\d+(?:\.\d+)?)\s*(ms|s)/i);
  if (match) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val > 0) {
      const ms = match[2].toLowerCase() === "s" ? val * 1000 : val;
      return Math.min(Math.ceil(ms) + 200, 60_000);
    }
  }
  return fallbackMs;
}

async function acquireGroqSlot(
  estimatedTokens: number,
  options?: {
    deadlineMs?: number;
    failFast?: boolean;
    maxWaitMs?: number;
  },
): Promise<{ slot: GroqKeySlot; entry: TokenEntry }> {
  const slots = getGroqSlots();
  if (slots.length === 0) {
    throw new Error("Hệ thống chưa cấu hình GROQ_API_KEY.");
  }

  const deadlineMs = options?.deadlineMs ?? Date.now() + DEFAULT_SINGLE_DEADLINE_MS;
  const failFast = options?.failFast === true;
  const maxWaitMs = options?.maxWaitMs ?? (failFast ? 0 : 2_000);
  const minRemainingMs = Math.min(
    MIN_REMAINING_CALL_MS,
    Math.max(20, Math.floor((deadlineMs - Date.now()) * 0.2)),
  );

  while (true) {
    const now = Date.now();
    if (now + minRemainingMs >= deadlineMs) {
      throw new AiProviderPausedError("timeout", 20, "groq");
    }

    let bestSlot: GroqKeySlot | null = null;
    let bestUsed = Infinity;
    let shortestWaitMs = Infinity;
    let shortestReason: "rate_limited" | "quota_exceeded" = "rate_limited";

    for (let offset = 0; offset < slots.length; offset++) {
      const idx = (rrCursor + offset) % slots.length;
      const slot = slots[idx];
      slot.window = slot.window.filter((e) => now - e.timestamp < WINDOW_MS);
      const used = slot.window.reduce((sum, e) => sum + e.tokens, 0);

      if (slot.cooldownUntil <= now && used + estimatedTokens <= EFFECTIVE_LIMIT) {
        if (used < bestUsed) {
          bestUsed = used;
          bestSlot = slot;
        }
      } else {
        const cooldownWait = slot.cooldownUntil > now ? slot.cooldownUntil - now : 0;
        const windowWait =
          used + estimatedTokens > EFFECTIVE_LIMIT && slot.window.length > 0
            ? Math.max(WINDOW_MS - (now - slot.window[0].timestamp) + 150, 200)
            : 0;
        const slotWait = Math.max(cooldownWait, windowWait, 200);
        if (slotWait < shortestWaitMs) {
          shortestWaitMs = slotWait;
          shortestReason =
            cooldownWait > 0 && slot.cooldownReason === "quota_exceeded"
              ? "quota_exceeded"
              : "rate_limited";
        }
      }
    }

    if (bestSlot) {
      rrCursor = (bestSlot.index + 1) % slots.length;
      const entry: TokenEntry = { tokens: estimatedTokens, timestamp: now };
      bestSlot.window.push(entry);
      return { slot: bestSlot, entry };
    }

    const effectiveWaitMs = Number.isFinite(shortestWaitMs) ? shortestWaitMs : 15_000;
    const remainingBudgetMs = deadlineMs - now - MIN_REMAINING_CALL_MS;
    // Tuyệt đối không nằm ngủ giữ container khi chạm 429/quota hoặc sắp hết budget
    if (failFast || effectiveWaitMs > maxWaitMs || effectiveWaitMs >= remainingBudgetMs) {
      throw new AiProviderPausedError(
        shortestReason,
        Math.ceil(effectiveWaitMs / 1000),
        "groq",
      );
    }

    const waitMs = Math.min(Math.max(effectiveWaitMs, 100), maxWaitMs, remainingBudgetMs);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

// ==========================================
// 2. CONTENT-HASH CACHE (BOUNDED LRU + TTL)
// ==========================================
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;

interface CacheEntry {
  value: AiSummaryResponse;
  expiresAt: number;
}

const summaryCache = new Map<string, CacheEntry>();

function cloneSummary(value: AiSummaryResponse): AiSummaryResponse {
  return {
    ...value,
    highlights: [...value.highlights],
    ...(value.en
      ? {
          en: {
            ...value.en,
            highlights: [...value.en.highlights],
          },
        }
      : {}),
  };
}

function getCachedSummary(fingerprint: string): AiSummaryResponse | null {
  const hit = summaryCache.get(fingerprint);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    summaryCache.delete(fingerprint);
    return null;
  }
  // Refresh LRU recency
  summaryCache.delete(fingerprint);
  summaryCache.set(fingerprint, hit);
  return cloneSummary(hit.value);
}

function setCachedSummary(fingerprint: string, value: AiSummaryResponse) {
  if (summaryCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = summaryCache.keys().next().value;
    if (oldestKey !== undefined) summaryCache.delete(oldestKey);
  }
  summaryCache.set(fingerprint, {
    value: cloneSummary(value),
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

// ==========================================
// 3. UTILS, PROMPTS & NORMALIZATION
// ==========================================
export function generateSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function clipDetails(text: string, maxLen = 1600): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const lastBreak = Math.max(slice.lastIndexOf("\n"), slice.lastIndexOf(" "));
  return (lastBreak > maxLen * 0.7 ? slice.slice(0, lastBreak) : slice).trim();
}

export type SeoLanguageMode = "vi_only" | "en_only" | "both";

export interface ExistingViSeoInput {
  seoTitle?: string;
  seoDescription?: string;
  description?: string;
  highlights?: string[];
}

export interface GenerateListingSummaryInput {
  title: string;
  roomType: string;
  district: string;
  address: string;
  price: number;
  area: number;
  detailedInformation: string;
  customPrompt?: string;
  category?: string;
  tags?: string[];
  electricityFee?: string;
  waterFee?: string;
  internetFee?: string;
  serviceFees?: string;
  deposit?: string;
  minimumLease?: string;
  mode?: SeoLanguageMode;
  existingVi?: ExistingViSeoInput;
}

export interface AiSummaryLocaleContent {
  seoTitle: string;
  seoDescription: string;
  description: string;
  highlights: string[];
  slug?: string;
}

export interface AiSummaryResponse extends AiSummaryLocaleContent {
  en?: AiSummaryLocaleContent;
}

export type BatchSummaryItemInput = GenerateListingSummaryInput & { id: string };

export interface BatchSummaryResult {
  results: Record<string, AiSummaryResponse>;
  errors: Record<string, string>;
  paused?: boolean;
  pauseReason?: SeoBatchPauseReason;
  retryAfterSec?: number;
  pauseMessage?: string;
}

export interface BatchSummaryOptions {
  useCache?: boolean;
  mode?: SeoLanguageMode;
  /** Hard server-side budget in ms (default 50s — safely below Cloud Run 300s ceiling). */
  budgetMs?: number;
  /** Per-request upstream AI timeout in ms (default 20s, clamped to remaining budget). */
  perCallTimeoutMs?: number;
  /** Fail fast on 429/quota/timeout instead of sleeping in-process. Defaults to true for batch. */
  failFast?: boolean;
}

function normalizeEnglishSummary(
  parsedData: RawSummaryPayload | null | undefined,
  fallbackTitle: string,
  options?: { tags?: string[] },
): AiSummaryLocaleContent {
  const seoTitle = stripSensitiveSeoText(
    typeof parsedData?.seoTitle === "string" ? parsedData.seoTitle : "",
  )
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const seoDescription = stripSensitiveSeoText(
    typeof parsedData?.seoDescription === "string" ? parsedData.seoDescription : "",
  )
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const description = stripSensitiveSeoText(
    typeof parsedData?.description === "string" ? parsedData.description : "",
  );
  const highlights = dedupeApartmentHighlights(
    Array.isArray(parsedData?.highlights)
      ? parsedData.highlights
      : typeof parsedData?.highlights === "string"
        ? parsedData.highlights.split("\n").map((s) => s.trim()).filter(Boolean)
        : undefined,
    {
      tags: options?.tags,
      includeTagLabels: false,
      maxItems: 5,
    },
  );

  return {
    seoTitle,
    seoDescription,
    description,
    highlights,
    slug: generateSlug(seoTitle || fallbackTitle),
  };
}

function asRawPayload(val: unknown): RawSummaryPayload | null {
  return val && typeof val === "object" && !Array.isArray(val)
    ? (val as RawSummaryPayload)
    : null;
}

function normalizeByMode(
  parsedData: RawSummaryPayload | null | undefined,
  mode: SeoLanguageMode,
  fallbackTitle: string,
  options?: { district?: string; tags?: string[] },
): AiSummaryResponse {
  if (mode === "en_only") {
    const enSource = asRawPayload(parsedData?.en) || parsedData;
    const en = normalizeEnglishSummary(enSource, fallbackTitle, {
      tags: options?.tags,
    });
    return {
      seoTitle: "",
      seoDescription: "",
      description: "",
      highlights: [],
      en,
    };
  }

  if (mode === "both") {
    const viSource = asRawPayload(parsedData?.vi) || parsedData;
    const enSource = asRawPayload(parsedData?.en);
    const vi = normalizeSummary(viSource, fallbackTitle, options);
    const en = enSource
      ? normalizeEnglishSummary(enSource, fallbackTitle, { tags: options?.tags })
      : undefined;
    return {
      ...vi,
      ...(en && (en.seoTitle || en.description || en.seoDescription) ? { en } : {}),
    };
  }

  return normalizeSummary(parsedData, fallbackTitle, options);
}

function normalizeSummary(
  parsedData: RawSummaryPayload | null | undefined,
  fallbackTitle: string,
  options?: { district?: string; tags?: string[] },
): AiSummaryResponse {
  const seoTitle = cleanSeoTitle(
    typeof parsedData?.seoTitle === "string" ? parsedData.seoTitle : "",
    options?.district,
  );
  const seoDescription = stripSensitiveSeoText(
    typeof parsedData?.seoDescription === "string" ? parsedData.seoDescription : "",
  )
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const description = stripSensitiveSeoText(
    typeof parsedData?.description === "string" ? parsedData.description : "",
  );
  const highlights = dedupeApartmentHighlights(
    Array.isArray(parsedData?.highlights)
      ? parsedData.highlights
      : typeof parsedData?.highlights === "string"
        ? parsedData.highlights.split("\n").map((s) => s.trim()).filter(Boolean)
        : undefined,
    {
      tags: options?.tags,
      includeTagLabels: false,
      maxItems: 5,
    },
  );

  return {
    seoTitle,
    seoDescription,
    description,
    highlights,
    slug: generateSlug(seoTitle || fallbackTitle),
  };
}

/** Groq JSON mode đôi khi trả description bị tách thành string mồ côi — ghép lại rồi parse. */
function salvageFailedGeneration(raw: unknown): RawSummaryPayload | null {
  if (typeof raw !== "string" || !raw.trim()) return null;

  const candidates = [
    raw,
    raw.replace(
      /("description"\s*:\s*")((?:\\.|[^"\\])*)(")\s*,\s*"((?:\\.|[^"\\])*)"\s*,/,
      (_m, prefix: string, desc: string, suffix: string, orphan: string) =>
        `${prefix}${desc}${orphan}${suffix},`,
    ),
  ];

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object") {
        return parsed as RawSummaryPayload;
      }
    } catch {
      // thử candidate tiếp theo
    }
  }
  return null;
}

const COMPACT_SCHEMA_RULES = `QUY TẮC BẢO MẬT (CẤM TUYỆT ĐỐI ở mọi trường):
- CẤM hoa hồng/HH/% môi giới/CTV (50%/12th, TĐ, cắt phí, back khách, chiết khấu).
- CẤM mã nguồn nội bộ, SĐT/Zalo/hotline, tên chủ nhà, pass cửa, số nhà/số phòng cụ thể.

QUY TẮC HIGHLIGHTS (4–5 mục ngắn, 4–12 từ/mục):
- Mỗi mục 1 giá trị riêng biệt, KHÔNG lặp ý, KHÔNG lặp lại tag đã bật sẵn (trừ khi có chi tiết thêm), hạn chế lặp khô khan giá/diện tích.
- Ưu tiên điểm thực tế: ban công/cửa sổ, thang máy, máy giặt/sấy, chỗ để xe/xe điện, khóa vân tay, không chung chủ, giờ tự do, gần trục đường/trường/hồ.

SCHEMA MỖI CĂN (4 key duy nhất, KHÔNG tự bịa thông tin):
{
  "seoTitle": "Cho thuê [Hạng mục] [Loại phòng] [Diện tích] tại [Khu vực], [Quận] (50–68 ký tự, KHÔNG lặp tên quận)",
  "seoDescription": "Meta SEO 2 câu gọn (~135–160 ký tự), sạch thông tin nội bộ.",
  "description": "Mở đầu 2–3 câu.\\n\\n## Thông tin căn hộ\\n- Khu vực / Loại phòng / Diện tích / Nội thất...\\n\\n## Chi phí & dịch vụ\\n- Giá thuê & đúng các phí có trong nguồn (miễn phí ghi 'Miễn phí', không bịa).\\n\\n## Vị trí & kết nối\\n- 2–3 điểm mạnh di chuyển, tiện ích quanh khu vực.\\n\\n## Vì sao nên thuê?\\n- 3–4 gạch đầu dòng tách biệt.",
  "highlights": ["Điểm nhấn 1", "Điểm nhấn 2", "Điểm nhấn 3", "Điểm nhấn 4"]
}`;

const SYSTEM_PROMPT = `Bạn là chuyên gia Content SEO Bất động sản Hà Nội (Hanoi Residences). Viết mô tả chuẩn SEO cho KHÁCH THUÊ NHÀ: tự nhiên, súc tích, không sáo rỗng, không bịa thông tin.

${COMPACT_SCHEMA_RULES}
Trả đúng JSON 4 key trên ("description" là 1 chuỗi Markdown duy nhất).`;

const BATCH_SYSTEM_PROMPT = `Bạn là chuyên gia Content SEO Bất động sản Hà Nội (Hanoi Residences). Viết mô tả chuẩn SEO cho KHÁCH THUÊ NHÀ theo lô nhiều căn: tự nhiên, súc tích, không sáo rỗng, không bịa thông tin.

${COMPACT_SCHEMA_RULES}
Trả về đúng JSON dạng {"items": [{"id": "<đúng id đầu vào>", "seoTitle": "...", "seoDescription": "...", "description": "...", "highlights": [...]}]} chứa ĐẦY ĐỦ các id đã nhận.`;

const EN_SCHEMA_RULES = `PRIVACY & SAFETY RULES (STRICTLY FORBIDDEN in every field):
- NO commission / brokerage percentages / agent notes / rebates / discounts.
- NO internal source codes, phone numbers, Zalo, landlord names, door passcodes, exact house/room numbers.

HIGHLIGHTS RULES (4–5 concise bullets, 4–12 words each):
- Each bullet must add distinct value; no duplicates or filler.
- Prioritize real practical features: balcony/natural light, elevator, washer/dryer, motorbike/car/EV parking, fingerprint lock, no live-in landlord, flexible hours, proximity to main roads/lakes/schools.

OUTPUT SCHEMA (4 keys only, natural English for expats in Hanoi, DO NOT fabricate facts):
{
  "seoTitle": "[Room Type] for Rent in [Area], [District] — [Size] (50–68 chars, natural English, no repeated district)",
  "seoDescription": "Concise 2-sentence SEO meta description (~135–160 chars), clean of private info.",
  "description": "2–3 sentence intro.\\n\\n## Apartment Overview\\n- Area / Layout / Size / Furnishing...\\n\\n## Rent & Utility Fees\\n- Monthly rent & exact fees from source (write 'Free' / 'Included' / 'EVN gov. rate' accurately, never invent).\\n\\n## Location & Connectivity\\n- 2–3 real location strengths.\\n\\n## Why Rent Here?\\n- 3–4 concise bullet points.",
  "highlights": ["Highlight 1", "Highlight 2", "Highlight 3", "Highlight 4"]
}`;

const EN_SYSTEM_PROMPT = `You are a Hanoi real estate SEO copywriter (Hanoi Residences). Write crisp, natural, accurate English apartment listings for expats and international tenants.

${EN_SCHEMA_RULES}
Return ONLY valid JSON with the 4 keys above ("description" must be one single Markdown string).`;

const EN_BATCH_SYSTEM_PROMPT = `You are a Hanoi real estate SEO copywriter (Hanoi Residences). Write crisp, natural, accurate English apartment listings for multiple units in one batch.

${EN_SCHEMA_RULES}
Return ONLY valid JSON in this format: {"items": [{"id": "<exact input id>", "seoTitle": "...", "seoDescription": "...", "description": "...", "highlights": [...]}]} including EVERY input id.`;

const BOTH_SYSTEM_PROMPT = `Bạn là chuyên gia Content SEO song ngữ Bất động sản Hà Nội (Hanoi Residences). Trong 1 lần trả lời duy nhất, hãy viết cả bản TIẾNG VIỆT (key "vi") và bản TIẾNG ANH tự nhiên cho khách nước ngoài (key "en") từ cùng dữ liệu đầu vào.

BẢO MẬT TUYỆT ĐỐI (CẤM ở cả vi & en): hoa hồng/HH/% môi giới, mã nguồn nội bộ, SĐT/Zalo, tên chủ nhà, pass cửa, số nhà/số phòng cụ thể. KHÔNG bịa thông tin.

${COMPACT_SCHEMA_RULES}

Với "en": viết tiếng Anh tự nhiên cho expat tại Hà Nội, giữ nguyên 4 key (seoTitle, seoDescription, description dùng heading tiếng Anh "## Apartment Overview", "## Rent & Utility Fees", "## Location & Connectivity", "## Why Rent Here?", highlights 4–5 ý ngắn).

Trả về đúng JSON:
{
  "vi": {"seoTitle": "...", "seoDescription": "...", "description": "...", "highlights": [...]},
  "en": {"seoTitle": "...", "seoDescription": "...", "description": "...", "highlights": [...]}
}`;

const BOTH_BATCH_SYSTEM_PROMPT = `Bạn là chuyên gia Content SEO song ngữ Bất động sản Hà Nội (Hanoi Residences). Viết đồng thời bản TIẾNG VIỆT ("vi") và TIẾNG ANH ("en") cho lô nhiều căn trong 1 request.

BẢO MẬT TUYỆT ĐỐI (CẤM ở cả vi & en): hoa hồng/HH/% môi giới, mã nguồn nội bộ, SĐT/Zalo, tên chủ nhà, pass cửa, số nhà/số phòng cụ thể. KHÔNG bịa thông tin.
Mỗi căn trong "items" phải giữ đúng "id" đầu vào và gồm cả "vi" lẫn "en", mỗi ngôn ngữ có đúng 4 key (seoTitle, seoDescription, description dạng 1 chuỗi Markdown, highlights 4–5 ý ngắn).
Trả về đúng JSON: {"items": [{"id": "<exact input id>", "vi": {"seoTitle": "...", "seoDescription": "...", "description": "...", "highlights": [...]}, "en": {"seoTitle": "...", "seoDescription": "...", "description": "...", "highlights": [...]}}]}.`;

function getPromptsForMode(mode: SeoLanguageMode, isBatch: boolean) {
  if (mode === "en_only") {
    return {
      systemPrompt: isBatch ? EN_BATCH_SYSTEM_PROMPT : EN_SYSTEM_PROMPT,
      singleGeminiMaxTokens: 950,
      singleGroqMaxTokens: 950,
      batchGeminiMaxTokens: 2800,
      batchGroqMaxTokens: 2800,
    };
  }
  if (mode === "both") {
    return {
      systemPrompt: isBatch ? BOTH_BATCH_SYSTEM_PROMPT : BOTH_SYSTEM_PROMPT,
      singleGeminiMaxTokens: 2000,
      singleGroqMaxTokens: 2000,
      batchGeminiMaxTokens: 3800,
      batchGroqMaxTokens: 3600,
    };
  }
  return {
    systemPrompt: isBatch ? BATCH_SYSTEM_PROMPT : SYSTEM_PROMPT,
    singleGeminiMaxTokens: 950,
    singleGroqMaxTokens: 850,
    batchGeminiMaxTokens: 2600,
    batchGroqMaxTokens: 2600,
  };
}

interface PreparedListing {
  mode: SeoLanguageMode;
  safeLocation: string;
  activeTags: string[];
  fingerprint: string;
  itemBlock: string;
}

function prepareListingInput(
  input: GenerateListingSummaryInput,
  modeOverride?: SeoLanguageMode,
): PreparedListing {
  const mode: SeoLanguageMode = modeOverride || input.mode || "vi_only";
  const formattedPrice =
    input.price > 0
      ? `${(input.price * 1000000).toLocaleString("de-DE")} VNĐ/tháng`
      : "Thỏa thuận";
  const formattedArea = input.area > 0 ? `${input.area} m²` : "Không cung cấp";
  const roomTypeLabel =
    ROOM_TYPES.find((r) => r.value === input.roomType)?.label ||
    input.roomType ||
    "Căn hộ";
  const categoryLabel = input.category
    ? getApartmentCategoryMeta(input.category).label
    : "Căn hộ dịch vụ";

  // Pre-sanitize: TUYỆT ĐỐI không gửi hoa hồng, mã nguồn nội bộ, SĐT, pass cửa hay số nhà chính xác sang AI
  const safeLocation = buildPublicLocationForSeo(
    input.title,
    input.address,
    input.district,
  );
  const safeDetails = clipDetails(sanitizeInputForSeoAi(input.detailedInformation), 1600);

  // Khi tạo en_only, ưu tiên dịch từ aiContent tiếng Việt đã làm sạch (tiết kiệm token & tránh lộ PII)
  const existingViDesc =
    mode === "en_only" && input.existingVi?.description
      ? clipDetails(sanitizeInputForSeoAi(input.existingVi.description), 1600)
      : "";
  const existingViTitle =
    mode === "en_only" && input.existingVi?.seoTitle
      ? stripSensitiveSeoText(input.existingVi.seoTitle)
      : "";
  const existingViSeoDesc =
    mode === "en_only" && input.existingVi?.seoDescription
      ? stripSensitiveSeoText(input.existingVi.seoDescription)
      : "";
  const existingViHighlights =
    mode === "en_only" && Array.isArray(input.existingVi?.highlights)
      ? input.existingVi.highlights
          .map((h) => stripSensitiveSeoText(String(h || "")).trim())
          .filter(Boolean)
          .slice(0, 6)
      : [];
  const useExistingVi = Boolean(
    mode === "en_only" && (existingViDesc.length >= 20 || existingViTitle.length >= 10),
  );

  const activeTags = Array.isArray(input.tags) ? [...input.tags].sort() : [];
  const activeTagLabels: string[] = [];
  if (activeTags.includes("pet_friendly")) activeTagLabels.push("Cho phép thú cưng");
  if (activeTags.includes("lake_view")) activeTagLabels.push("Tầm nhìn hồ");

  const structuredFeeLines = [
    input.electricityFee?.trim() ? `Điện: ${input.electricityFee.trim()}` : "",
    input.waterFee?.trim() ? `Nước: ${input.waterFee.trim()}` : "",
    input.internetFee?.trim() ? `Mạng: ${input.internetFee.trim()}` : "",
    input.serviceFees?.trim()
      ? `DV khác: ${input.serviceFees.trim().replace(/\n+/g, "; ")}`
      : "",
    input.deposit?.trim() ? `Cọc: ${input.deposit.trim()}` : "",
    input.minimumLease?.trim() ? `HĐ tối thiểu: ${input.minimumLease.trim()}` : "",
  ].filter(Boolean);

  const customNote = (input.customPrompt || "").trim();

  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        mode,
        categoryLabel,
        roomTypeLabel,
        district: input.district,
        safeLocation,
        price: input.price,
        area: input.area,
        activeTags,
        structuredFeeLines,
        source: useExistingVi
          ? { existingViTitle, existingViSeoDesc, existingViDesc, existingViHighlights }
          : safeDetails,
        customNote,
      }),
    )
    .digest("hex");

  const lines = [
    `Hạng mục: ${categoryLabel} | Loại phòng: ${roomTypeLabel} | Quận: ${input.district}`,
    `Khu vực: ${safeLocation} | Giá: ${formattedPrice} | Diện tích: ${formattedArea}`,
    activeTagLabels.length
      ? `Tag đã hiển thị sẵn (không lặp chung chung): ${activeTagLabels.join(", ")}`
      : "",
    structuredFeeLines.length ? `Chi phí chuẩn: ${structuredFeeLines.join(" | ")}` : "",
    useExistingVi
      ? `Bản SEO tiếng Việt đã làm sạch (hãy dịch/biên tập sang tiếng Anh tự nhiên, giữ nguyên mọi số liệu chính xác):\nTitle: ${existingViTitle}\nMeta: ${existingViSeoDesc}\nHighlights: ${existingViHighlights.join(" | ")}\nDescription:\n"""\n${existingViDesc}\n"""`
      : `Mô tả gốc:\n"""\n${safeDetails || "Căn hộ cho thuê đầy đủ tiện nghi cơ bản."}\n"""`,
    customNote ? `Định hướng thêm: """${customNote}"""` : "",
  ].filter(Boolean);

  return {
    mode,
    safeLocation,
    activeTags,
    fingerprint,
    itemBlock: lines.join("\n"),
  };
}

async function callGeminiJson(
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  callOpts?: { deadlineMs?: number; perCallTimeoutMs?: number; minRemainingMs?: number },
): Promise<RawSummaryPayload> {
  const client = getGeminiClient();
  if (!client) {
    throw new Error("GEMINI_API_KEY chưa được cấu hình.");
  }

  const timeoutMs = computeCallTimeoutMs(
    callOpts?.deadlineMs,
    callOpts?.perCallTimeoutMs ?? SEO_BATCH_CALL_TIMEOUT_MS,
    "gemini",
    callOpts?.minRemainingMs,
  );

  try {
    const response = await runWithAbortTimeout(timeoutMs, "gemini", (signal) =>
      client.chat.completions.create(
        {
          model: GEMINI_BATCH_MODEL,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          response_format: { type: "json_object" },
          temperature: 0.5,
          max_tokens: maxTokens,
        },
        { signal, timeout: timeoutMs },
      ),
    );
    const content = response.choices[0]?.message?.content || "{}";
    return JSON.parse(content) as RawSummaryPayload;
  } catch (error: unknown) {
    if (isAiProviderPausedError(error)) {
      throw error;
    }
    const status = asProviderError(error).status;
    if (isQuotaExceededError(error)) {
      geminiCooldownUntil = Date.now() + 300_000;
      geminiCooldownReason = "quota_exceeded";
      throw new AiProviderPausedError("quota_exceeded", 60, "gemini");
    }
    if (status === 429) {
      const delayMs = parseRetryDelayMs(error, 30_000);
      geminiCooldownUntil = Date.now() + delayMs;
      geminiCooldownReason = "rate_limited";
      throw new AiProviderPausedError(
        "rate_limited",
        Math.ceil(delayMs / 1000),
        "gemini",
      );
    }
    if (status === 401 || status === 403 || status === 404) {
      geminiCooldownUntil = Date.now() + 10 * 60_000;
      geminiCooldownReason = "rate_limited";
    }
    throw error;
  }
}

export async function generateListingSummary(
  input: GenerateListingSummaryInput,
  options?: {
    useCache?: boolean;
    deadlineMs?: number;
    perCallTimeoutMs?: number;
    failFast?: boolean;
  },
): Promise<AiSummaryResponse> {
  const mode: SeoLanguageMode = input.mode || "vi_only";
  const prepared = prepareListingInput(input, mode);
  if (options?.useCache) {
    const cached = getCachedSummary(prepared.fingerprint);
    if (cached) return cached;
  }

  const deadlineMs = options?.deadlineMs ?? Date.now() + DEFAULT_SINGLE_DEADLINE_MS;
  const perCallTimeoutMs = options?.perCallTimeoutMs ?? SEO_BATCH_CALL_TIMEOUT_MS;
  const failFast = options?.failFast === true;
  const minRemainingMs =
    perCallTimeoutMs >= 10_000 ? MIN_REMAINING_CALL_MS : 20;

  const promptCfg = getPromptsForMode(mode, false);
  const userPrompt =
    mode === "en_only"
      ? `Convert the following apartment listing into clean SEO English JSON:\n${prepared.itemBlock}`
      : mode === "both"
        ? `Chuyển thông tin căn hộ sau thành JSON SEO song ngữ {"vi": ..., "en": ...} trong 1 lần trả lời:\n${prepared.itemBlock}`
        : `Chuyển thông tin căn hộ sau thành JSON chuẩn SEO:\n${prepared.itemBlock}`;
  const slots = getGroqSlots();
  let lastError: unknown;
  let lastPauseError: AiProviderPausedError | null = null;
  let geminiTried = false;

  // For bilingual "both", Gemini Flash Lite handles larger JSON output cleanly without OTPM truncation
  if (mode === "both" && isGeminiAvailable()) {
    geminiTried = true;
    try {
      const parsed = await callGeminiJson(
        promptCfg.systemPrompt,
        userPrompt,
        promptCfg.singleGeminiMaxTokens,
        { deadlineMs, perCallTimeoutMs, minRemainingMs },
      );
      const result = normalizeByMode(parsed, mode, prepared.safeLocation, {
        district: input.district,
        tags: prepared.activeTags,
      });
      if (result.description || result.en?.description) {
        if (options?.useCache) setCachedSummary(prepared.fingerprint, result);
        return result;
      }
    } catch (geminiErr) {
      lastError = geminiErr;
      if (isAiProviderPausedError(geminiErr)) {
        lastPauseError = geminiErr;
      }
    }
  } else if (mode === "both") {
    lastPauseError = getGeminiCooldownPauseError();
  }

  if (slots.length > 0 && Date.now() + minRemainingMs < deadlineMs) {
    const MAX_RETRIES = failFast
      ? Math.max(0, slots.length - 1)
      : Math.max(2, slots.length);
    const candidateModels =
      mode === "both"
        ? SEO_MODELS.filter((m) => m.id !== "qwen/qwen3.8-27b")
        : SEO_MODELS;

    modelLoop: for (const model of candidateModels) {
      let maxCompletionTokens =
        mode === "both"
          ? Math.max(model.maxCompletionTokens, promptCfg.singleGroqMaxTokens)
          : model.maxCompletionTokens;

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        if (Date.now() + minRemainingMs >= deadlineMs) {
          lastPauseError = new AiProviderPausedError("timeout", 20, "groq");
          lastError = lastPauseError;
          break modelLoop;
        }

        const estimatedTokens =
          Math.ceil((promptCfg.systemPrompt.length + userPrompt.length) / 3) +
          Math.min(maxCompletionTokens, mode === "both" ? 1600 : 750);

        let slot: GroqKeySlot;
        let entry: TokenEntry;
        try {
          const acquired = await acquireGroqSlot(estimatedTokens, {
            deadlineMs,
            failFast,
          });
          slot = acquired.slot;
          entry = acquired.entry;
        } catch (acquireErr) {
          lastError = acquireErr;
          if (isAiProviderPausedError(acquireErr)) {
            lastPauseError = acquireErr;
          }
          break modelLoop;
        }

        try {
          const timeoutMs = computeCallTimeoutMs(
            deadlineMs,
            perCallTimeoutMs,
            "groq",
            minRemainingMs,
          );
          const response = await runWithAbortTimeout(timeoutMs, "groq", (signal) =>
            slot.client.chat.completions.create(
              {
                model: model.id,
                messages: [
                  { role: "system", content: promptCfg.systemPrompt },
                  { role: "user", content: userPrompt },
                ],
                response_format: { type: "json_object" },
                temperature: 0.5,
                top_p: 0.85,
                max_completion_tokens: maxCompletionTokens,
                reasoning_effort: model.reasoningEffort,
              },
              { signal, timeout: timeoutMs },
            ),
          );

          if (response.usage?.total_tokens) {
            entry.tokens = response.usage.total_tokens;
          }

          const content = response.choices[0]?.message?.content || "{}";
          const result = normalizeByMode(
            JSON.parse(content) as RawSummaryPayload,
            mode,
            prepared.safeLocation,
            {
              district: input.district,
              tags: prepared.activeTags,
            },
          );
          if (options?.useCache) {
            setCachedSummary(prepared.fingerprint, result);
          }
          return result;
        } catch (error: unknown) {
          lastError = error;
          entry.tokens = 0;

          if (isAiProviderPausedError(error)) {
            lastPauseError = error;
            break modelLoop;
          }

          if (error instanceof SyntaxError) {
            console.warn(`⚠️ [Groq] JSON không hợp lệ từ ${model.id}. Thử model tiếp theo...`);
            break;
          }

          const errObj = asProviderError(error);
          const failedGeneration =
            errObj.error?.failed_generation || errObj.failed_generation;
          if (failedGeneration) {
            const salvaged = salvageFailedGeneration(failedGeneration);
            if (salvaged?.seoTitle || salvaged?.description || salvaged?.vi || salvaged?.en) {
              const result = normalizeByMode(salvaged, mode, prepared.safeLocation, {
                district: input.district,
                tags: prepared.activeTags,
              });
              if (options?.useCache) {
                setCachedSummary(prepared.fingerprint, result);
              }
              return result;
            }
          }

          if (isRequestTooLargeError(error)) {
            const otpmLimit = extractOtpmLimit(error) ?? 1000;
            if (maxCompletionTokens > otpmLimit) {
              maxCompletionTokens = Math.max(256, otpmLimit - 100);
              continue;
            }
            break;
          }

          if (isRateLimitError(error) || isQuotaExceededError(error)) {
            const quota = isQuotaExceededError(error);
            const delayMs = quota
              ? 300_000
              : parseRetryDelayMs(error, 30_000);
            slot.cooldownUntil = Date.now() + delayMs;
            slot.cooldownReason = quota ? "quota_exceeded" : "rate_limited";
            lastPauseError = new AiProviderPausedError(
              quota ? "quota_exceeded" : "rate_limited",
              Math.ceil(delayMs / 1000),
              "groq",
            );
            lastError = lastPauseError;

            const hasImmediateFallbackSlot = slots.some(
              (s) => s.index !== slot.index && s.cooldownUntil <= Date.now(),
            );
            if (attempt < MAX_RETRIES && hasImmediateFallbackSlot) {
              continue;
            }
            // Không nằm ngủ chờ cooldown — thoát sang Gemini fallback hoặc trả tạm dừng ngay
            break modelLoop;
          }

          if (isModelUnavailableError(error)) {
            console.warn(
              `⚠️ [Groq] Model ${model.id} không dùng được (${providerErrorMessage(error)}). Thử model tiếp theo...`,
            );
            break;
          }

          throw error;
        }
      }
    }
  }

  // Fallback sang Gemini Flash Lite nếu Groq hết quota/lỗi hoặc chưa cấu hình GROQ_API_KEY
  if (!geminiTried && isGeminiAvailable() && Date.now() + minRemainingMs < deadlineMs) {
    try {
      const parsed = await callGeminiJson(
        promptCfg.systemPrompt,
        userPrompt,
        promptCfg.singleGeminiMaxTokens,
        { deadlineMs, perCallTimeoutMs, minRemainingMs },
      );
      const result = normalizeByMode(parsed, mode, prepared.safeLocation, {
        district: input.district,
        tags: prepared.activeTags,
      });
      if (options?.useCache) {
        setCachedSummary(prepared.fingerprint, result);
      }
      return result;
    } catch (geminiErr) {
      lastError = geminiErr;
      if (isAiProviderPausedError(geminiErr)) {
        lastPauseError = geminiErr;
      }
    }
  } else if (!geminiTried && !lastPauseError) {
    lastPauseError = getGeminiCooldownPauseError();
  }

  if (lastPauseError) {
    throw lastPauseError;
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Đã vượt quá số lần thử lại hoặc hết hạn mức API AI.");
}

// ==========================================
// 4. MULTI-ITEM BATCH GENERATION
// ==========================================
const BATCH_PROMPT_SIZE = 3;

async function generateMultiItemChunk(
  chunk: Array<{ item: BatchSummaryItemInput; prepared: PreparedListing }>,
  mode: SeoLanguageMode,
  callOpts: {
    deadlineMs: number;
    perCallTimeoutMs: number;
    failFast: boolean;
    minRemainingMs: number;
  },
): Promise<{
  items: Record<string, AiSummaryResponse>;
  pauseError: AiProviderPausedError | null;
}> {
  const promptCfg = getPromptsForMode(mode, true);
  const userPrompt = chunk
    .map(
      ({ item, prepared }, idx) =>
        `=== CĂN HỘ #${idx + 1} (id: "${item.id}") ===\n${prepared.itemBlock}`,
    )
    .join("\n\n");

  let parsed: RawSummaryPayload | null = null;
  let pauseError: AiProviderPausedError | null = null;

  // 1. Ưu tiên Gemini Flash Lite (nhanh, rẻ, output lớn) nếu có GEMINI_API_KEY
  if (isGeminiAvailable() && Date.now() + callOpts.minRemainingMs < callOpts.deadlineMs) {
    try {
      parsed = await callGeminiJson(
        promptCfg.systemPrompt,
        userPrompt,
        promptCfg.batchGeminiMaxTokens,
        {
          deadlineMs: callOpts.deadlineMs,
          perCallTimeoutMs: callOpts.perCallTimeoutMs,
          minRemainingMs: callOpts.minRemainingMs,
        },
      );
    } catch (err) {
      if (isAiProviderPausedError(err)) {
        pauseError = err;
      }
      parsed = null;
    }
  } else {
    pauseError = getGeminiCooldownPauseError();
  }

  // 2. Fallback sang Groq gpt-oss-120b (không gửi batch lên Qwen vì OTPM ~1000)
  if (!parsed && getGroqSlots().length > 0 && Date.now() + callOpts.minRemainingMs < callOpts.deadlineMs) {
    const estimatedTokens =
      Math.ceil((promptCfg.systemPrompt.length + userPrompt.length) / 3) +
      (mode === "both" ? 2400 : 1800);
    let slot: GroqKeySlot | null = null;
    let entry: TokenEntry | null = null;
    try {
      const acquired = await acquireGroqSlot(estimatedTokens, {
        deadlineMs: callOpts.deadlineMs,
        failFast: callOpts.failFast,
      });
      slot = acquired.slot;
      entry = acquired.entry;
    } catch (acquireErr) {
      if (isAiProviderPausedError(acquireErr)) {
        pauseError = acquireErr;
      }
    }

    if (slot && entry) {
      try {
        const timeoutMs = computeCallTimeoutMs(
          callOpts.deadlineMs,
          callOpts.perCallTimeoutMs,
          "groq",
          callOpts.minRemainingMs,
        );
        const response = await runWithAbortTimeout(timeoutMs, "groq", (signal) =>
          slot.client.chat.completions.create(
            {
              model: "openai/gpt-oss-120b",
              messages: [
                { role: "system", content: promptCfg.systemPrompt },
                { role: "user", content: userPrompt },
              ],
              response_format: { type: "json_object" },
              temperature: 0.5,
              top_p: 0.85,
              max_completion_tokens: promptCfg.batchGroqMaxTokens,
              reasoning_effort: "low",
            },
            { signal, timeout: timeoutMs },
          ),
        );
        if (response.usage?.total_tokens) {
          entry.tokens = response.usage.total_tokens;
        }
        parsed = JSON.parse(response.choices[0]?.message?.content || "{}") as RawSummaryPayload;
        pauseError = null;
      } catch (error: unknown) {
        entry.tokens = 0;
        if (isAiProviderPausedError(error)) {
          pauseError = error;
        } else if (isRateLimitError(error) || isQuotaExceededError(error)) {
          const quota = isQuotaExceededError(error);
          const delayMs = quota
            ? 300_000
            : parseRetryDelayMs(error, 30_000);
          slot.cooldownUntil = Date.now() + delayMs;
          slot.cooldownReason = quota ? "quota_exceeded" : "rate_limited";
          pauseError = new AiProviderPausedError(
            quota ? "quota_exceeded" : "rate_limited",
            Math.ceil(delayMs / 1000),
            "groq",
          );
        }
        parsed = null;
      }
    }
  } else if (!parsed && Date.now() + callOpts.minRemainingMs >= callOpts.deadlineMs) {
    pauseError = new AiProviderPausedError("timeout", 20, "batch");
  }

  const out: Record<string, AiSummaryResponse> = {};
  const itemsArray = Array.isArray(parsed?.items) ? parsed.items : [];
  const byId = new Map(chunk.map((c) => [c.item.id, c]));

  for (const rawItem of itemsArray) {
    const id = typeof rawItem?.id === "string" ? rawItem.id : "";
    const entry = byId.get(id);
    if (!entry) continue;

    const normalized = normalizeByMode(rawItem, mode, entry.prepared.safeLocation, {
      district: entry.item.district,
      tags: entry.prepared.activeTags,
    });
    const hasUsefulOutput =
      mode === "en_only"
        ? Boolean(normalized.en?.seoTitle || normalized.en?.description)
        : mode === "both"
          ? Boolean(
              (normalized.seoTitle || normalized.description) &&
                (normalized.en?.seoTitle || normalized.en?.description),
            )
          : Boolean(normalized.seoTitle || normalized.description);
    if (!hasUsefulOutput) continue;

    setCachedSummary(entry.prepared.fingerprint, normalized);
    out[id] = normalized;
  }

  return { items: out, pauseError };
}

export async function generateListingSummariesBatch(
  items: BatchSummaryItemInput[],
  options?: BatchSummaryOptions,
): Promise<BatchSummaryResult> {
  const useCache = options?.useCache !== false;
  const mode: SeoLanguageMode = options?.mode || items[0]?.mode || "vi_only";
  const budgetMs =
    typeof options?.budgetMs === "number" && options.budgetMs > 0
      ? options.budgetMs
      : SEO_BATCH_SERVER_BUDGET_MS;
  const perCallTimeoutMs = Math.min(
    typeof options?.perCallTimeoutMs === "number" && options.perCallTimeoutMs > 0
      ? options.perCallTimeoutMs
      : SEO_BATCH_CALL_TIMEOUT_MS,
    budgetMs,
  );
  const failFast = options?.failFast !== false;
  const deadlineMs = Date.now() + budgetMs;
  const minRemainingMs = budgetMs >= 10_000 ? MIN_REMAINING_CALL_MS : 20;

  const results: Record<string, AiSummaryResponse> = {};
  const errors: Record<string, string> = {};

  if (!items.length) return { results, errors };

  // Bước 1: Kiểm tra cache & gộp các căn có nội dung công khai giống hệt nhau
  const fingerprintGroups = new Map<
    string,
    { representative: BatchSummaryItemInput; prepared: PreparedListing; ids: string[] }
  >();

  for (const item of items) {
    const itemWithMode: BatchSummaryItemInput = { ...item, mode };
    const prepared = prepareListingInput(itemWithMode, mode);
    if (useCache) {
      const cached = getCachedSummary(prepared.fingerprint);
      if (cached) {
        results[item.id] = cached;
        continue;
      }
    }
    const existingGroup = fingerprintGroups.get(prepared.fingerprint);
    if (existingGroup) {
      existingGroup.ids.push(item.id);
    } else {
      fingerprintGroups.set(prepared.fingerprint, {
        representative: itemWithMode,
        prepared,
        ids: [item.id],
      });
    }
  }

  const uniqueEntries = Array.from(fingerprintGroups.values());
  if (uniqueEntries.length === 0) {
    return { results, errors };
  }

  // Tách riêng nhóm không có customPrompt để gộp batch (2 căn cho song ngữ, 3 căn cho đơn ngữ)
  const batchChunkSize = mode === "both" ? 2 : BATCH_PROMPT_SIZE;
  const batchable: typeof uniqueEntries = [];
  const singleOnly: typeof uniqueEntries = [];
  for (const group of uniqueEntries) {
    if (group.representative.customPrompt?.trim()) {
      singleOnly.push(group);
    } else {
      batchable.push(group);
    }
  }

  const chunks: Array<typeof uniqueEntries> = [];
  for (let i = 0; i < batchable.length; i += batchChunkSize) {
    chunks.push(batchable.slice(i, i + batchChunkSize));
  }
  for (const group of singleOnly) {
    chunks.push([group]);
  }

  const concurrency = Math.min(3, Math.max(1, getGroqSlots().length || (isGeminiAvailable() ? 2 : 1)));

  let batchPauseError: AiProviderPausedError | null = null;
  const recordPause = (err: AiProviderPausedError) => {
    if (!batchPauseError) {
      batchPauseError = err;
    }
  };

  const assignGroupResult = (group: (typeof uniqueEntries)[number], res: AiSummaryResponse) => {
    for (const targetId of group.ids) {
      results[targetId] = cloneSummary(res);
    }
  };

  const assignGroupError = (group: (typeof uniqueEntries)[number], errMsg: string) => {
    for (const targetId of group.ids) {
      errors[targetId] = errMsg;
    }
  };

  const processChunk = async (chunk: typeof uniqueEntries) => {
    if (batchPauseError) {
      for (const group of chunk) {
        assignGroupError(group, batchPauseError.message);
      }
      return;
    }
    if (Date.now() + minRemainingMs >= deadlineMs) {
      const timeoutErr = new AiProviderPausedError("timeout", 20, "batch");
      recordPause(timeoutErr);
      for (const group of chunk) {
        assignGroupError(group, timeoutErr.message);
      }
      return;
    }

    let missing = chunk;
    if (chunk.length >= 2) {
      try {
        const batchOut = await generateMultiItemChunk(
          chunk.map((g) => ({ item: g.representative, prepared: g.prepared })),
          mode,
          { deadlineMs, perCallTimeoutMs, failFast, minRemainingMs },
        );
        const stillMissing: typeof uniqueEntries = [];
        for (const group of chunk) {
          const res = batchOut.items[group.representative.id];
          if (res) {
            assignGroupResult(group, res);
          } else {
            stillMissing.push(group);
          }
        }
        missing = stillMissing;

        // Nếu nhà cung cấp đã báo 429/quota/timeout thì dừng ngay, KHÔNG rơi xuống gọi lẻ từng căn
        if (batchOut.pauseError && missing.length > 0) {
          recordPause(batchOut.pauseError);
          for (const group of missing) {
            assignGroupError(group, batchOut.pauseError.message);
          }
          return;
        }
      } catch (err) {
        if (isAiProviderPausedError(err)) {
          recordPause(err);
          for (const group of chunk) {
            assignGroupError(group, err.message);
          }
          return;
        }
        missing = chunk;
      }
    }

    if (missing.length > 0) {
      await Promise.all(
        missing.map(async (group) => {
          if (batchPauseError) {
            assignGroupError(group, batchPauseError.message);
            return;
          }
          if (Date.now() + minRemainingMs >= deadlineMs) {
            const timeoutErr = new AiProviderPausedError("timeout", 20, "batch");
            recordPause(timeoutErr);
            assignGroupError(group, timeoutErr.message);
            return;
          }
          try {
            const res = await generateListingSummary(group.representative, {
              useCache,
              deadlineMs,
              perCallTimeoutMs,
              failFast,
            });
            assignGroupResult(group, res);
          } catch (err) {
            if (isAiProviderPausedError(err)) {
              recordPause(err);
            }
            assignGroupError(
              group,
              err instanceof Error ? err.message : "Không thể tạo nội dung AI.",
            );
          }
        }),
      );
    }
  };

  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, chunks.length) }, async () => {
    while (cursor < chunks.length) {
      const nextIdx = cursor++;
      await processChunk(chunks[nextIdx]);
    }
  });
  await Promise.all(workers);

  const finalPause = batchPauseError as AiProviderPausedError | null;
  return {
    results,
    errors,
    ...(finalPause
      ? {
          paused: true,
          pauseReason: finalPause.reason,
          retryAfterSec: finalPause.retryAfterSec,
          pauseMessage: finalPause.message,
        }
      : {}),
  };
}
