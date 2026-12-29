import { NextRequest, NextResponse } from "next/server";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import {
  generateListingSummariesBatch,
  isAiProviderPausedError,
  type BatchSummaryItemInput,
  type BatchSummaryResult,
  type SeoLanguageMode,
} from "@/ai/flows/generate-listing-summary";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { maskPublicAddressInMultilineText } from "@/lib/apartment-pii";
import {
  patchCachedApartments,
  type CachedApartmentPatchItem,
} from "@/lib/apartment-snapshot";
import {
  SEO_BATCH_CALL_TIMEOUT_MS,
  formatSeoPauseMessage,
  normalizeRetryAfterSec,
  resolveSeoBatchBudgetMs,
  type SeoBatchPauseReason,
} from "@/lib/seo-batch-guard";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import type { AiContent, AiContentLocaleFields } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
};

const DOC_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

const seoBatchRequestSchema = z.object({
  ids: z.array(z.string().trim().regex(DOC_ID_RE)).min(1).max(10),
  mode: z.enum(["en_only", "vi_only", "both"]),
});

function noStoreJson(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: extraHeaders
      ? { ...NO_STORE_HEADERS, ...extraHeaders }
      : NO_STORE_HEADERS,
  });
}

async function runBatchAiWithDeadline(
  aiInputs: BatchSummaryItemInput[],
  mode: SeoLanguageMode,
  budgetMs: number,
): Promise<{
  batchResult: BatchSummaryResult;
  pauseInfo: {
    reason: SeoBatchPauseReason;
    retryAfterSec: number;
    message: string;
  } | null;
}> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutSentinel = Symbol("seo_batch_deadline");

  try {
    const raced = await Promise.race([
      generateListingSummariesBatch(aiInputs, {
        useCache: true,
        mode,
        budgetMs,
        perCallTimeoutMs: Math.min(SEO_BATCH_CALL_TIMEOUT_MS, budgetMs),
        failFast: true,
      }),
      new Promise<typeof timeoutSentinel>((resolve) => {
        timer = setTimeout(() => resolve(timeoutSentinel), budgetMs);
        if (typeof timer.unref === "function") timer.unref();
      }),
    ]);

    if (raced === timeoutSentinel) {
      const retryAfterSec = 20;
      const message = formatSeoPauseMessage("timeout", retryAfterSec);
      return {
        batchResult: { results: {}, errors: {} },
        pauseInfo: { reason: "timeout", retryAfterSec, message },
      };
    }

    if (raced.paused) {
      const reason: SeoBatchPauseReason = raced.pauseReason || "rate_limited";
      const retryAfterSec = normalizeRetryAfterSec(
        raced.retryAfterSec,
        reason === "timeout" ? 20 : 30,
      );
      const message =
        raced.pauseMessage || formatSeoPauseMessage(reason, retryAfterSec);
      return {
        batchResult: raced,
        pauseInfo: { reason, retryAfterSec, message },
      };
    }

    return { batchResult: raced, pauseInfo: null };
  } catch (err) {
    if (isAiProviderPausedError(err)) {
      return {
        batchResult: { results: {}, errors: {} },
        pauseInfo: {
          reason: err.reason,
          retryAfterSec: err.retryAfterSec,
          message: err.message,
        },
      };
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asNonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseHighlightsInput(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (typeof value === "string") {
    return value
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }
  return [];
}

function hasLegacyRootFields(data: Record<string, unknown>): boolean {
  if (
    asNonEmptyString(data.listingSummary) ||
    asNonEmptyString(data.seoTitle) ||
    asNonEmptyString(data.seoDescription)
  ) {
    return true;
  }
  return parseHighlightsInput(data.highlights).length > 0;
}

function computeSeoFlags(
  aiContent: Record<string, unknown> | null | undefined,
  legacyRoot: boolean,
) {
  const ai = asRecord(aiContent);
  const en = asRecord(ai.en);
  const hasSeoVi = asNonEmptyString(ai.description).length > 0;
  const hasSeoEn =
    asNonEmptyString(en.description).length > 0 ||
    asNonEmptyString(en.seoTitle).length > 0;
  return {
    hasSeoVi,
    hasSeoEn,
    hasLegacyRoot: legacyRoot,
    missingVi: !hasSeoVi || legacyRoot,
    missingEn: !hasSeoEn,
    missingBoth: !hasSeoVi && !hasSeoEn,
  };
}

function sanitizeViLocale(
  input: {
    seoTitle?: string;
    seoDescription?: string;
    description?: string;
    highlights?: unknown[];
  },
  district: string,
  tags: string[],
) {
  const seoTitle = cleanSeoTitle(
    maskPublicAddressInText(input.seoTitle || "", district),
    district,
  );
  const seoDescription = stripSensitiveSeoText(
    maskPublicAddressInText(input.seoDescription || "", district),
  )
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const description = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(input.description || "", district),
  );
  const highlights = dedupeApartmentHighlights(input.highlights || [], {
    tags,
    includeTagLabels: false,
    maxItems: 5,
  });

  return { seoTitle, seoDescription, description, highlights };
}

function sanitizeEnLocale(
  input: {
    seoTitle?: string;
    seoDescription?: string;
    description?: string;
    highlights?: unknown[];
  },
  district: string,
  tags: string[],
) {
  const seoTitle = stripSensitiveSeoText(
    maskPublicAddressInText(input.seoTitle || "", district),
  )
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const seoDescription = stripSensitiveSeoText(
    maskPublicAddressInText(input.seoDescription || "", district),
  )
    .replace(/\n+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  const description = stripSensitiveSeoText(
    maskPublicAddressInMultilineText(input.description || "", district),
  );
  const highlights = dedupeApartmentHighlights(input.highlights || [], {
    tags,
    includeTagLabels: false,
    maxItems: 5,
  });

  return { seoTitle, seoDescription, description, highlights };
}

interface PreparedUnit {
  id: string;
  ref: FirebaseFirestore.DocumentReference;
  data: Record<string, unknown>;
  district: string;
  safeTitle: string;
  tags: string[];
  existingAi: Record<string, unknown>;
  beforeFlags: ReturnType<typeof computeSeoFlags>;
}

interface StagedWrite {
  id: string;
  ref: FirebaseFirestore.DocumentReference;
  firestoreUpdate: Record<string, unknown>;
  nextAiContent: AiContent;
  beforeFlags: ReturnType<typeof computeSeoFlags>;
  afterFlags: ReturnType<typeof computeSeoFlags>;
  migratedLegacyZeroToken: boolean;
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới được chạy SEO AI hàng loạt.",
    );

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return noStoreJson({ error: "Dữ liệu JSON không hợp lệ." }, 400);
    }

    const parsed = seoBatchRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return noStoreJson(
        { error: "Tham số ids (1–10) hoặc mode không hợp lệ." },
        400,
      );
    }

    const mode: SeoLanguageMode = parsed.data.mode;
    const uniqueIds = Array.from(new Set(parsed.data.ids));
    const refs = uniqueIds.map((id) => adminDb.doc(`apartments/${id}`));
    const snaps = await adminDb.getAll(...refs);

    const failedIds: string[] = [];
    const errors: Record<string, string> = {};
    const stagedWrites: StagedWrite[] = [];
    const aiUnits: PreparedUnit[] = [];
    const aiInputs: BatchSummaryItemInput[] = [];

    const nowTs = Timestamp.now();
    const nowIso = new Date().toISOString();

    for (let i = 0; i < uniqueIds.length; i += 1) {
      const id = uniqueIds[i];
      const snap = snaps[i];
      if (!snap || !snap.exists) {
        failedIds.push(id);
        errors[id] = "Không tìm thấy căn hộ.";
        continue;
      }

      const data = asRecord(snap.data());
      const district = asNonEmptyString(data.district) || "Hà Nội";
      const rawTitle = asNonEmptyString(data.title) || "Căn hộ cho thuê";
      const safeTitle =
        maskPublicAddressInText(rawTitle, district) || rawTitle;
      const tags = Array.isArray(data.tags)
        ? data.tags.filter((t): t is string => typeof t === "string")
        : [];
      const existingAi = asRecord(data.aiContent);
      const legacyRoot = hasLegacyRootFields(data);
      const beforeFlags = computeSeoFlags(existingAi, legacyRoot);

      const unit: PreparedUnit = {
        id,
        ref: snap.ref,
        data,
        district,
        safeTitle,
        tags,
        existingAi,
        beforeFlags,
      };

      // vi_only 0-token legacy root migration
      if (mode === "vi_only" && legacyRoot) {
        if (beforeFlags.hasSeoVi) {
          // Existing VI is already populated; only remove legacy root fields (0 AI tokens)
          const nextAiContent = {
            ...existingAi,
          } as AiContent;
          const afterFlags = computeSeoFlags(existingAi, false);
          stagedWrites.push({
            id,
            ref: snap.ref,
            firestoreUpdate: {
              listingSummary: FieldValue.delete(),
              seoTitle: FieldValue.delete(),
              seoDescription: FieldValue.delete(),
              highlights: FieldValue.delete(),
            },
            nextAiContent,
            beforeFlags,
            afterFlags,
            migratedLegacyZeroToken: true,
          });
          continue;
        }

        const cleanVi = sanitizeViLocale(
          {
            seoTitle: asNonEmptyString(data.seoTitle) || safeTitle,
            seoDescription: asNonEmptyString(data.seoDescription),
            description: asNonEmptyString(data.listingSummary),
            highlights: parseHighlightsInput(data.highlights),
          },
          district,
          tags,
        );

        if (cleanVi.description.length > 0) {
          const existingEn = asRecord(existingAi.en);
          const hasExistingEn = Object.keys(existingEn).length > 0;
          const nextAiContent: AiContent = {
            ...(hasExistingEn ? { en: existingEn as AiContentLocaleFields } : {}),
            seoTitle: cleanVi.seoTitle,
            seoDescription: cleanVi.seoDescription,
            description: cleanVi.description,
            highlights: cleanVi.highlights,
            updatedAt: nowIso,
          };
          const afterFlags = computeSeoFlags(
            nextAiContent as Record<string, unknown>,
            false,
          );
          stagedWrites.push({
            id,
            ref: snap.ref,
            firestoreUpdate: {
              "aiContent.seoTitle": cleanVi.seoTitle,
              "aiContent.seoDescription": cleanVi.seoDescription,
              "aiContent.description": cleanVi.description,
              "aiContent.highlights": cleanVi.highlights,
              "aiContent.updatedAt": nowTs,
              listingSummary: FieldValue.delete(),
              seoTitle: FieldValue.delete(),
              seoDescription: FieldValue.delete(),
              highlights: FieldValue.delete(),
            },
            nextAiContent,
            beforeFlags,
            afterFlags,
            migratedLegacyZeroToken: true,
          });
          continue;
        }
      }

      const existingViDescription = asNonEmptyString(existingAi.description);
      const existingViTitle = asNonEmptyString(existingAi.seoTitle);
      const hasExistingViContext =
        mode === "en_only" &&
        (existingViDescription.length > 0 || existingViTitle.length > 0);

      const sanitizedExistingVi = hasExistingViContext
        ? sanitizeViLocale(
            {
              seoTitle: existingViTitle,
              seoDescription: asNonEmptyString(existingAi.seoDescription),
              description: existingViDescription,
              highlights: parseHighlightsInput(existingAi.highlights),
            },
            district,
            tags,
          )
        : undefined;

      aiUnits.push(unit);
      aiInputs.push({
        id,
        title: safeTitle,
        roomType: asNonEmptyString(data.roomType) || "studio",
        district,
        address: "",
        price: Number(data.price) || 0,
        area: Number(data.area) || 0,
        detailedInformation:
          asNonEmptyString(data.details) ||
          asNonEmptyString(data.detailedInformation),
        category: asNonEmptyString(data.category) || undefined,
        tags,
        electricityFee: asNonEmptyString(data.electricityFee) || undefined,
        waterFee: asNonEmptyString(data.waterFee) || undefined,
        internetFee: asNonEmptyString(data.internetFee) || undefined,
        serviceFees: asNonEmptyString(data.serviceFees) || undefined,
        deposit: asNonEmptyString(data.deposit) || undefined,
        minimumLease: asNonEmptyString(data.minimumLease) || undefined,
        mode,
        ...(sanitizedExistingVi ? { existingVi: sanitizedExistingVi } : {}),
      });
    }

    let pauseInfo: {
      reason: SeoBatchPauseReason;
      retryAfterSec: number;
      message: string;
    } | null = null;

    if (aiInputs.length > 0) {
      const budgetMs = resolveSeoBatchBudgetMs(process.env.SEO_BATCH_BUDGET_MS);
      let batchResult: BatchSummaryResult;
      try {
        const aiRun = await runBatchAiWithDeadline(aiInputs, mode, budgetMs);
        batchResult = aiRun.batchResult;
        pauseInfo = aiRun.pauseInfo;
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : "Lỗi gọi AI tạo nội dung SEO.";
        for (const unit of aiUnits) {
          failedIds.push(unit.id);
          errors[unit.id] = msg;
        }
        batchResult = { results: {}, errors: {} };
      }

      for (const unit of aiUnits) {
        if (errors[unit.id]) continue;
        try {
          const ai = batchResult.results[unit.id];
          if (!ai) {
            failedIds.push(unit.id);
            errors[unit.id] =
              batchResult.errors[unit.id] ||
              pauseInfo?.message ||
              "AI không trả về nội dung hợp lệ.";
            continue;
          }

          if (mode === "en_only") {
            if (!ai.en) {
              failedIds.push(unit.id);
              errors[unit.id] = "AI không trả về bản tiếng Anh.";
              continue;
            }
            const cleanEn = sanitizeEnLocale(
              {
                seoTitle: ai.en.seoTitle,
                seoDescription: ai.en.seoDescription,
                description: ai.en.description,
                highlights: ai.en.highlights,
              },
              unit.district,
              unit.tags,
            );
            if (!cleanEn.seoTitle && !cleanEn.description) {
              failedIds.push(unit.id);
              errors[unit.id] = "Nội dung tiếng Anh sau làm sạch bị rỗng.";
              continue;
            }

            const firestoreEn = {
              seoTitle: cleanEn.seoTitle,
              seoDescription: cleanEn.seoDescription,
              description: cleanEn.description,
              highlights: cleanEn.highlights,
              updatedAt: nowTs,
            };
            const nextAiContent: AiContent = {
              ...(unit.existingAi as AiContent),
              en: {
                seoTitle: cleanEn.seoTitle,
                seoDescription: cleanEn.seoDescription,
                description: cleanEn.description,
                highlights: cleanEn.highlights,
                updatedAt: nowIso,
              },
            };
            const afterFlags = computeSeoFlags(
              nextAiContent as Record<string, unknown>,
              unit.beforeFlags.hasLegacyRoot,
            );

            stagedWrites.push({
              id: unit.id,
              ref: unit.ref,
              firestoreUpdate: {
                "aiContent.en": firestoreEn,
              },
              nextAiContent,
              beforeFlags: unit.beforeFlags,
              afterFlags,
              migratedLegacyZeroToken: false,
            });
            continue;
          }

          if (mode === "vi_only") {
            const cleanVi = sanitizeViLocale(
              {
                seoTitle: ai.seoTitle,
                seoDescription: ai.seoDescription,
                description: ai.description,
                highlights: ai.highlights,
              },
              unit.district,
              unit.tags,
            );
            if (!cleanVi.description && !cleanVi.seoTitle) {
              failedIds.push(unit.id);
              errors[unit.id] = "Nội dung tiếng Việt sau làm sạch bị rỗng.";
              continue;
            }

            const nextSeoSource =
              (unit.existingAi as AiContent)?.manuallyEdited &&
              Boolean((unit.existingAi as AiContent)?.en)
                ? ("mixed" as const)
                : ("ai" as const);
            const nextAiContent: AiContent = {
              ...(unit.existingAi as AiContent),
              seoTitle: cleanVi.seoTitle,
              seoDescription: cleanVi.seoDescription,
              description: cleanVi.description,
              highlights: cleanVi.highlights,
              updatedAt: nowIso,
              seoSource: nextSeoSource,
              manuallyEdited: false,
            };
            const afterFlags = computeSeoFlags(
              nextAiContent as Record<string, unknown>,
              false,
            );

            stagedWrites.push({
              id: unit.id,
              ref: unit.ref,
              firestoreUpdate: {
                "aiContent.seoTitle": cleanVi.seoTitle,
                "aiContent.seoDescription": cleanVi.seoDescription,
                "aiContent.description": cleanVi.description,
                "aiContent.highlights": cleanVi.highlights,
                "aiContent.updatedAt": nowTs,
                "aiContent.seoSource": nextSeoSource,
                "aiContent.manuallyEdited": false,
                ...(unit.beforeFlags.hasLegacyRoot
                  ? {
                      listingSummary: FieldValue.delete(),
                      seoTitle: FieldValue.delete(),
                      seoDescription: FieldValue.delete(),
                      highlights: FieldValue.delete(),
                    }
                  : {}),
              },
              nextAiContent,
              beforeFlags: unit.beforeFlags,
              afterFlags,
              migratedLegacyZeroToken: false,
            });
            continue;
          }

          // mode === "both"
          const cleanVi = sanitizeViLocale(
            {
              seoTitle: ai.seoTitle,
              seoDescription: ai.seoDescription,
              description: ai.description,
              highlights: ai.highlights,
            },
            unit.district,
            unit.tags,
          );
          const cleanEn = ai.en
            ? sanitizeEnLocale(
                {
                  seoTitle: ai.en.seoTitle,
                  seoDescription: ai.en.seoDescription,
                  description: ai.en.description,
                  highlights: ai.en.highlights,
                },
                unit.district,
                unit.tags,
              )
            : null;

          if (
            (!cleanVi.description && !cleanVi.seoTitle) ||
            !cleanEn ||
            (!cleanEn.description && !cleanEn.seoTitle)
          ) {
            failedIds.push(unit.id);
            errors[unit.id] = "Nội dung song ngữ VI/EN chưa đầy đủ.";
            continue;
          }

          const firestoreEn = {
            seoTitle: cleanEn.seoTitle,
            seoDescription: cleanEn.seoDescription,
            description: cleanEn.description,
            highlights: cleanEn.highlights,
            updatedAt: nowTs,
          };
          const nextAiContent: AiContent = {
            seoTitle: cleanVi.seoTitle,
            seoDescription: cleanVi.seoDescription,
            description: cleanVi.description,
            highlights: cleanVi.highlights,
            updatedAt: nowIso,
            seoSource: "ai",
            manuallyEdited: false,
            en: {
              seoTitle: cleanEn.seoTitle,
              seoDescription: cleanEn.seoDescription,
              description: cleanEn.description,
              highlights: cleanEn.highlights,
              updatedAt: nowIso,
            },
          };
          const afterFlags = computeSeoFlags(
            nextAiContent as Record<string, unknown>,
            false,
          );

          stagedWrites.push({
            id: unit.id,
            ref: unit.ref,
            firestoreUpdate: {
              "aiContent.seoTitle": cleanVi.seoTitle,
              "aiContent.seoDescription": cleanVi.seoDescription,
              "aiContent.description": cleanVi.description,
              "aiContent.highlights": cleanVi.highlights,
              "aiContent.updatedAt": nowTs,
              "aiContent.seoSource": "ai",
              "aiContent.manuallyEdited": false,
              "aiContent.en": firestoreEn,
              ...(unit.beforeFlags.hasLegacyRoot
                ? {
                    listingSummary: FieldValue.delete(),
                    seoTitle: FieldValue.delete(),
                    seoDescription: FieldValue.delete(),
                    highlights: FieldValue.delete(),
                  }
                : {}),
            },
            nextAiContent,
            beforeFlags: unit.beforeFlags,
            afterFlags,
            migratedLegacyZeroToken: false,
          });
        } catch (err) {
          failedIds.push(unit.id);
          errors[unit.id] =
            err instanceof Error && err.message
              ? err.message
              : "Lỗi xử lý nội dung SEO.";
        }
      }
    }

    const succeededIds: string[] = [];
    const resultsSummary: Array<{
      id: string;
      hasSeoVi: boolean;
      hasSeoEn: boolean;
      hasLegacyRoot: boolean;
      migratedLegacyZeroToken: boolean;
    }> = [];
    const countsDelta = {
      missingVi: 0,
      missingEn: 0,
      missingBoth: 0,
      legacy: 0,
    };

    if (stagedWrites.length > 0) {
      const batch = adminDb.batch();
      for (const write of stagedWrites) {
        batch.update(write.ref, write.firestoreUpdate);
      }
      await batch.commit();

      const patchItems: CachedApartmentPatchItem[] = stagedWrites.map(
        (write) => ({
          id: write.id,
          aptPatch: {
            aiContent: write.nextAiContent,
          },
          seoFlags: {
            hasSeoVi: write.afterFlags.hasSeoVi,
            hasSeoEn: write.afterFlags.hasSeoEn,
            hasLegacyRoot: write.afterFlags.hasLegacyRoot,
          },
        }),
      );

      patchCachedApartments(patchItems, { reason: "seo_batch" });

      for (const write of stagedWrites) {
        succeededIds.push(write.id);
        resultsSummary.push({
          id: write.id,
          hasSeoVi: write.afterFlags.hasSeoVi,
          hasSeoEn: write.afterFlags.hasSeoEn,
          hasLegacyRoot: write.afterFlags.hasLegacyRoot,
          migratedLegacyZeroToken: write.migratedLegacyZeroToken,
        });
        countsDelta.missingVi +=
          (write.afterFlags.missingVi ? 1 : 0) -
          (write.beforeFlags.missingVi ? 1 : 0);
        countsDelta.missingEn +=
          (write.afterFlags.missingEn ? 1 : 0) -
          (write.beforeFlags.missingEn ? 1 : 0);
        countsDelta.missingBoth +=
          (write.afterFlags.missingBoth ? 1 : 0) -
          (write.beforeFlags.missingBoth ? 1 : 0);
        countsDelta.legacy +=
          (write.afterFlags.hasLegacyRoot ? 1 : 0) -
          (write.beforeFlags.hasLegacyRoot ? 1 : 0);
      }

      await revalidateApartmentListings(succeededIds, {
        scope: "public_listing",
        ramPatched: true,
      });
    }

    if (pauseInfo) {
      const status = pauseInfo.reason === "timeout" ? 503 : 429;
      return noStoreJson(
        {
          ok: false,
          paused: true,
          pauseReason: pauseInfo.reason,
          retryAfterSec: pauseInfo.retryAfterSec,
          error: pauseInfo.message,
          mode,
          succeededIds,
          failedIds,
          errors,
          resultsSummary,
          countsDelta,
        },
        status,
        { "Retry-After": String(pauseInfo.retryAfterSec) },
      );
    }

    return noStoreJson({
      ok: true,
      mode,
      succeededIds,
      failedIds,
      errors,
      resultsSummary,
      countsDelta,
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) {
      authErr.headers.set("Cache-Control", "private, no-store");
      return authErr;
    }
    console.error("POST /api/admin/seo-batch:", error);
    return noStoreJson(
      { error: "Lỗi xử lý lô SEO AI." },
      500,
    );
  }
}
