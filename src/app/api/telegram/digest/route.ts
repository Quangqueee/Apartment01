import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import {
  buildAndSendTelegramDailyDigest,
  getTelegramConfig,
  runTelegramSlaCheck,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function safeSecretEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

async function authorizeDigestRequest(request: NextRequest): Promise<{
  ok: boolean;
  triggerLabel?: string;
}> {
  const cfg = getTelegramConfig();
  const headerSecret = (request.headers.get("x-cron-secret") || "").trim();
  const querySecret = (
    new URL(request.url).searchParams.get("secret") || ""
  ).trim();
  const providedSecret = headerSecret || querySecret;

  if (cfg.cronSecret && providedSecret && safeSecretEqual(providedSecret, cfg.cronSecret)) {
    return { ok: true, triggerLabel: "Tự động theo lịch sáng" };
  }

  const bearer = request.headers.get("authorization");
  if (bearer?.startsWith("Bearer ")) {
    try {
      const uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
      const userData = (await adminDb.doc(`users/${uid}`).get()).data() || {};
      const role = String(userData.role || "").toLowerCase();
      if (userData.disabled !== true && (role === "admin" || role === "director")) {
        return {
          ok: true,
          triggerLabel: `Gửi bởi ${String(userData.displayName || "Admin")}`,
        };
      }
    } catch {
      return { ok: false };
    }
  }

  return { ok: false };
}

async function resolveDigestMode(request: NextRequest): Promise<string> {
  const queryMode = (new URL(request.url).searchParams.get("mode") || "")
    .trim()
    .toLowerCase();
  if (queryMode) return queryMode;

  if (request.method === "POST") {
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      try {
        const body = (await request.json()) as { mode?: unknown };
        if (typeof body?.mode === "string") {
          return body.mode.trim().toLowerCase();
        }
      } catch {
        // Ignore empty or malformed optional body
      }
    }
  }
  return "digest";
}

async function handleDigest(request: NextRequest) {
  const auth = await authorizeDigestRequest(request);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: "Không có quyền gọi bản tin tổng hợp Telegram." },
      { status: 401 },
    );
  }

  const mode = await resolveDigestMode(request);
  if (mode === "sla_check") {
    const slaResult = await runTelegramSlaCheck(adminDb);
    if (!slaResult.ok) {
      return NextResponse.json(
        {
          ok: false,
          mode: "sla_check",
          error: slaResult.error || "Không thể gửi cảnh báo SLA Telegram.",
          checkedCount: slaResult.checkedCount,
          overdueCount: slaResult.overdueCount,
          alertedCount: slaResult.alertedCount,
        },
        { status: slaResult.skipped ? 400 : 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      mode: "sla_check",
      messageId: slaResult.messageId,
      checkedCount: slaResult.checkedCount,
      overdueCount: slaResult.overdueCount,
      alertedCount: slaResult.alertedCount,
      items: slaResult.items,
    });
  }

  const result = await buildAndSendTelegramDailyDigest(adminDb, {
    triggerLabel: auth.triggerLabel,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: result.error || "Không thể gửi bản tin tổng hợp.",
        stats: result.stats,
      },
      { status: result.skipped ? 400 : 502 },
    );
  }

  return NextResponse.json({
    ok: true,
    messageId: result.messageId,
    stats: result.stats,
  });
}

export async function GET(request: NextRequest) {
  const response = await handleDigest(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization, x-cron-secret");
  }
  return response;
}

export async function POST(request: NextRequest) {
  const response = await handleDigest(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization, x-cron-secret");
  }
  return response;
}
