import OpenAI from "openai";
import { ROOM_TYPES, getApartmentCategoryMeta } from "@/lib/constants";
import {
  buildPublicLocationForSeo,
  cleanSeoTitle,
  dedupeApartmentHighlights,
  sanitizeInputForSeoAi,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";

// ==========================================
// 1. CƠ CHẾ XOAY VÒNG API KEY (ROUND-ROBIN)
// ==========================================
// Lấy tất cả các key từ biến môi trường (bạn có thể cấu hình GROQ_API_KEY_2, GROQ_API_KEY_3... trong .env)
const API_KEYS = [
  process.env.GROQ_API_KEY,
  process.env.GROQ_API_KEY_2,
  process.env.GROQ_API_KEY_3,
].filter(Boolean) as string[]; // Lọc bỏ các giá trị undefined/null

let currentKeyIndex = 0;

type SeoModelConfig = {
  id: string;
  reasoningEffort: "none" | "low";
  maxCompletionTokens: number;
};

// Qwen 3.8: model Groq còn host, viết tiếng Việt tốt hơn gpt-oss.
// Free/on_demand giới hạn ~1000 OTPM cho Qwen — max_completion_tokens 4096 bị 429 "Request too large".
// gpt-oss-120b là production fallback khi Qwen lỗi JSON / bị gỡ / hết quota output.
const SEO_MODELS: SeoModelConfig[] = [
  { id: "qwen/qwen3.8-27b", reasoningEffort: "none", maxCompletionTokens: 900 },
  { id: "openai/gpt-oss-120b", reasoningEffort: "low", maxCompletionTokens: 4096 },
];

function getGroqClient() {
  if (API_KEYS.length === 0) {
    throw new Error("Hệ thống chưa cấu hình GROQ_API_KEY.");
  }
  return new OpenAI({
    apiKey: API_KEYS[currentKeyIndex],
    baseURL: "https://api.groq.com/openai/v1",
  });
}

function groqErrorMessage(error: any): string {
  return String(error?.error?.message || error?.message || "");
}

function isRequestTooLargeError(error: any): boolean {
  const msg = groqErrorMessage(error).toLowerCase();
  return msg.includes("request too large") || msg.includes("otpm");
}

function isRateLimitError(error: any): boolean {
  return error?.status === 429 && !isRequestTooLargeError(error);
}

function isQuotaExceededError(error: any): boolean {
  return error?.status === 402 || error?.error?.code === "insufficient_quota";
}

function isModelUnavailableError(error: any): boolean {
  const status = error?.status;
  const code = String(error?.error?.code || error?.code || "").toLowerCase();
  const msg = groqErrorMessage(error).toLowerCase();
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

function extractOtpmLimit(error: any): number | null {
  const match = groqErrorMessage(error).match(/Limit (\d+), Requested (\d+)/i);
  if (!match) return null;
  return Number(match[1]);
}

// ==========================================
// 2. UTILS & RATE LIMITER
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

const TPM_LIMIT = 12000;
const SAFETY_MARGIN = 0.85;
const EFFECTIVE_LIMIT = TPM_LIMIT * SAFETY_MARGIN;
let tokenWindow: { tokens: number; timestamp: number }[] = [];

async function waitForTokenBudget(estimatedTokens: number) {
  while (true) {
    const now = Date.now();
    tokenWindow = tokenWindow.filter((entry) => now - entry.timestamp < 60000);
    const usedTokens = tokenWindow.reduce((sum, entry) => sum + entry.tokens, 0);

    if (usedTokens + estimatedTokens <= EFFECTIVE_LIMIT) {
      const newEntry = { tokens: estimatedTokens, timestamp: now };
      tokenWindow.push(newEntry);
      return newEntry;
    }

    const oldestEntry = tokenWindow[0];
    const waitMs = Math.max(60000 - (now - oldestEntry.timestamp) + 200, 300);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

// ==========================================
// 3. ĐỒNG BỘ LUỒNG DỮ LIỆU (DATA FLOW)
// ==========================================
export interface AiSummaryResponse {
  seoTitle: string;
  seoDescription: string;
  description: string; // Trả đúng key description để nạp vào aiContent object
  highlights: string[];
  slug?: string;
}

function normalizeSummary(
  parsedData: any,
  fallbackTitle: string,
  options?: { district?: string; tags?: string[] },
): AiSummaryResponse {
  const seoTitle = cleanSeoTitle(parsedData?.seoTitle || "", options?.district);
  const seoDescription = stripSensitiveSeoText(parsedData?.seoDescription || "")
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const description = stripSensitiveSeoText(parsedData?.description || "");
  const highlights = dedupeApartmentHighlights(parsedData?.highlights, {
    tags: options?.tags,
    includeTagLabels: false,
    maxItems: 5,
  });

  return {
    seoTitle,
    seoDescription,
    description,
    highlights,
    slug: generateSlug(seoTitle || fallbackTitle),
  };
}

/** Groq JSON mode đôi khi trả description bị tách thành string mồ côi — ghép lại rồi parse. */
function salvageFailedGeneration(raw: unknown): any | null {
  if (typeof raw !== "string" || !raw.trim()) return null;

  const candidates = [
    raw,
    raw.replace(
      /("description"\s*:\s*")((?:\\.|[^"\\])*)(")\s*,\s*"((?:\\.|[^"\\])*)"\s*,/,
      (_m, prefix: string, desc: string, suffix: string, orphan: string) =>
        `${prefix}${desc}${orphan}${suffix},`
    ),
  ];

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      // thử candidate tiếp theo
    }
  }
  return null;
}

export async function generateListingSummary(input: {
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
}): Promise<AiSummaryResponse> {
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
  const safeDetails = sanitizeInputForSeoAi(input.detailedInformation);

  const activeTags = Array.isArray(input.tags) ? input.tags : [];
  const activeTagLabels: string[] = [];
  if (activeTags.includes("pet_friendly")) activeTagLabels.push("Cho phép thú cưng");
  if (activeTags.includes("lake_view")) activeTagLabels.push("Tầm nhìn hồ");

  const structuredFeeLines = [
    input.electricityFee?.trim() ? `  + Điện: ${input.electricityFee.trim()}` : "",
    input.waterFee?.trim() ? `  + Nước: ${input.waterFee.trim()}` : "",
    input.internetFee?.trim() ? `  + Mạng / Wifi: ${input.internetFee.trim()}` : "",
    input.serviceFees?.trim()
      ? `  + Dịch vụ khác: ${input.serviceFees.trim().replace(/\n+/g, "; ")}`
      : "",
    input.deposit?.trim() ? `  + Đặt cọc: ${input.deposit.trim()}` : "",
    input.minimumLease?.trim() ? `  + Hợp đồng tối thiểu: ${input.minimumLease.trim()}` : "",
  ].filter(Boolean);

  const systemPrompt = `Bạn là chuyên gia Content SEO Bất động sản cao cấp tại Hà Nội (Hanoi Residences).
MỤC TIÊU: Viết bài mô tả chuẩn SEO dành cho KHÁCH THUÊ NHÀ, văn phong tự nhiên như chuyên viên tư vấn giàu kinh nghiệm — cụ thể, súc tích, không sáo rỗng, không lặp ý, KHÔNG bịa thông tin.

QUY TẮC BẢO MẬT (TUYỆT ĐỐI CẤM VIẾT VÀO MỌI TRƯỜNG):
- CẤM nhắc đến hoa hồng, HH, % thưởng môi giới/CTV (VD: 50%/12th, 40%/6th, 100% TĐ, tiến độ, cắt phí, back khách, chiết khấu).
- CẤM ghi mã nguồn nội bộ (VD: ĐĐ0124, BĐ0042, tên nhân sự - số).
- CẤM ghi số điện thoại, Zalo, hotline, tên chủ nhà, mật khẩu/pass cửa.
- CẤM ghi số nhà chính xác hoặc số phòng cụ thể (chỉ dùng khu vực/ngõ/tên phố công khai đã cung cấp).

QUY TẮC CHỐNG TRÙNG LẶP CHO "highlights" (4–5 mục ngắn, mỗi mục 4–12 từ):
- MỖI mục phải nêu MỘT giá trị KHÁC NHAU hoàn toàn — KHÔNG lặp ý dưới 2 cách diễn đạt (VD: cấm viết cả "Cho phép thú cưng" lẫn "Cho phép nuôi pet"; cấm viết 2 dòng cùng nói "full nội thất").
- Website đã TỰ ĐỘNG hiển thị nhãn đặc trưng có sẵn (${activeTagLabels.length ? activeTagLabels.join(", ") : "nếu được gắn tag"}). KHÔNG lặp lại câu chung chung "Cho phép nuôi pet" / "Cho phép thú cưng" hay "View hồ" — CHỈ nhắc nếu có thông tin bổ sung cụ thể (VD: "Nhận nuôi pet nhỏ & xe điện (xác nhận trước)", "View trực diện hồ Tây").
- HẠN CHẾ lặp lại khô khan giá thuê hoặc diện tích trần (VD: "Giá thuê hợp lý 8.5 triệu/tháng", "Diện tích 55m2 rộng rãi") vì bảng so sánh đã có dòng Giá & Diện tích riêng.
- Ưu tiên điểm nhấn thực tế từ tin gốc: ban công/cửa sổ sáng, thang máy, máy giặt/sấy riêng, chỗ để xe/xe điện, khóa vân tay, không chung chủ, giờ giấc tự do, tiện ích nội thất nổi bật, gần trường/công viên/trục đường cụ thể.

CẤU TRÚC JSON PHẢI TRẢ VỀ (GIỮ ĐÚNG FORM):
{
  "seoTitle": "Cho thuê [Hạng mục/căn hộ] [Loại phòng] [Diện tích] tại [Khu vực/Phố], [Quận] (50–68 ký tự, KHÔNG lặp tên quận 2 lần)",
  "seoDescription": "Mô tả meta chuẩn SEO 2 câu ngắn gọn, hấp dẫn (~135–160 ký tự), không có hoa hồng/SĐT.",
  "description": "Đoạn mở đầu 2–3 câu hấp dẫn.\\n\\n## Thông tin căn hộ\\n- Khu vực: ...\\n- Loại phòng: ...\\n- Diện tích: ...\\n- Nội thất: ...\\n\\n## Chi phí & dịch vụ\\n- Giá thuê: ...\\n- (Liệt kê đúng phí điện, nước, mạng, dịch vụ, cọc, HĐ. KHÔNG tự bịa phí, KHÔNG nhắc hoa hồng. Nếu miễn phí ghi 'Miễn phí'.)\\n\\n## Vị trí & kết nối\\n- Phân tích 2–3 điểm mạnh di chuyển, tiện ích quanh khu vực...\\n\\n## Vì sao nên thuê?\\n- (3–4 bullet points tách biệt, không trùng lặp)",
  "highlights": ["Điểm nhấn 1", "Điểm nhấn 2", "Điểm nhấn 3", "Điểm nhấn 4"]
}
CHỈ được trả đúng 4 key trên. Trường "description" là MỘT chuỗi JSON duy nhất chứa toàn bộ 4 mục Markdown — không tách heading thành key JSON khác.`;

  const customNote = (input.customPrompt || "").trim();
  const userPrompt = `Hãy xử lý thông tin đã làm sạch sau thành bài viết chuẩn JSON cho khách thuê:
- Hạng mục: ${categoryLabel}
- Khu vực hiển thị công khai: ${safeLocation}
- Loại phòng: ${roomTypeLabel}
- Quận: ${input.district}
- Giá thuê: ${formattedPrice}
- Diện tích: ${formattedArea}${activeTagLabels.length ? `\n- Tag đặc trưng web ĐÃ hiển thị sẵn (không lặp lại chung chung trong highlights): ${activeTagLabels.join(", ")}` : ""}${structuredFeeLines.length ? `\n- Chi phí & điều kiện đã chuẩn hóa (ưu tiên dùng đúng số này):\n${structuredFeeLines.join("\n")}` : ""}
- Thông tin mô tả gốc:
"""
${safeDetails || "Căn hộ cho thuê đầy đủ tiện nghi cơ bản."}
"""${customNote ? `\n- Yêu cầu / định hướng thêm từ quản trị viên (KHÔNG bịa thông tin & KHÔNG ghi hoa hồng/SĐT):\n"""\n${customNote}\n"""` : ""}`;

  const estimatedTokens = Math.ceil((systemPrompt.length + userPrompt.length) / 2.5) + 1000;
  const MAX_RETRIES = 5;
  let lastError: unknown;

  for (const model of SEO_MODELS) {
    let maxCompletionTokens = model.maxCompletionTokens;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      const tokenEntry = await waitForTokenBudget(estimatedTokens);

      try {
        const groq = getGroqClient();
        console.log(
          `[Groq] Đang gọi AI (model: ${model.id}, Key Index: ${currentKeyIndex}, max_tokens: ${maxCompletionTokens})...`
        );

        const response = await groq.chat.completions.create({
          model: model.id,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          response_format: { type: "json_object" },
          temperature: 0.5,
          top_p: 0.85,
          max_completion_tokens: maxCompletionTokens,
          reasoning_effort: model.reasoningEffort,
        });

        if (response.usage?.total_tokens) {
          tokenEntry.tokens = response.usage.total_tokens;
        }

        const content = response.choices[0].message.content || "{}";
        return normalizeSummary(JSON.parse(content), safeLocation, {
          district: input.district,
          tags: activeTags,
        });
      } catch (error: any) {
        lastError = error;

        if (error instanceof SyntaxError) {
          console.warn(`⚠️ [Groq] JSON không hợp lệ từ ${model.id}. Thử model tiếp theo...`);
          break;
        }

        const failedGeneration =
          error?.error?.failed_generation || error?.failed_generation;
        if (failedGeneration) {
          const salvaged = salvageFailedGeneration(failedGeneration);
          if (salvaged?.seoTitle || salvaged?.description) {
            console.warn(
              `⚠️ [Groq] JSON lỗi từ ${model.id}, đã ghép lại failed_generation.`
            );
            return normalizeSummary(salvaged, safeLocation, {
              district: input.district,
              tags: activeTags,
            });
          }
        }

        if (isRequestTooLargeError(error)) {
          const otpmLimit = extractOtpmLimit(error) ?? 1000;
          if (maxCompletionTokens > otpmLimit) {
            maxCompletionTokens = Math.max(256, otpmLimit - 100);
            console.warn(
              `⚠️ [Groq] OTPM quá lớn. Giảm max_completion_tokens xuống ${maxCompletionTokens}...`
            );
            continue;
          }
          console.warn(
            `⚠️ [Groq] ${model.id} vượt OTPM free tier. Chuyển model tiếp theo...`
          );
          break;
        }

        if (
          (isRateLimitError(error) || isQuotaExceededError(error)) &&
          attempt < MAX_RETRIES
        ) {
          currentKeyIndex = (currentKeyIndex + 1) % API_KEYS.length;
          console.warn(
            `⚠️ [Groq] Lỗi 429/402. Đang tự động chuyển sang API Key thứ ${currentKeyIndex + 1}...`
          );
          tokenWindow = [];
          await new Promise((resolve) => setTimeout(resolve, 1500));
          continue;
        }

        if (isModelUnavailableError(error)) {
          console.warn(
            `⚠️ [Groq] Model ${model.id} không dùng được (${groqErrorMessage(error)}). Thử model tiếp theo...`
          );
          break;
        }

        throw error;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Đã vượt quá số lần thử lại do rate limit hoặc các Key đều cạn kiệt.");
}