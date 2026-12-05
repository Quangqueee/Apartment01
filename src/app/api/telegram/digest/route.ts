import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import {
  buildAndSendTelegramDailyDigest,
  getTelegramConfig,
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
      if (role === "admin" || role === "director") {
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

async function handleDigest(request: NextRequest) {
  const auth = await authorizeDigestRequest(request);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, error: "Không có quyền gọi bản tin tổng hợp Telegram." },
      { status: 401 },
    );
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
  return handleDigest(request);
}

export async function POST(request: NextRequest) {
  return handleDigest(request);
}
