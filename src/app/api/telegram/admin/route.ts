import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import {
  buildAndSendTelegramDailyDigest,
  getTelegramConfig,
  maskTelegramChatId,
  sendTelegramTestMessage,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const actionSchema = z.object({
  action: z.enum(["test", "digest"]),
});

async function requireAdminActor(request: NextRequest) {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) {
    return {
      error: NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 }),
    };
  }
  let uid: string;
  try {
    uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
  } catch {
    return {
      error: NextResponse.json(
        { error: "Phiên đăng nhập không hợp lệ." },
        { status: 401 },
      ),
    };
  }
  const userData = (await adminDb.doc(`users/${uid}`).get()).data() || {};
  const role = String(userData.role || "").toLowerCase();
  if (role !== "admin" && role !== "director") {
    return {
      error: NextResponse.json(
        { error: "Chỉ Admin hoặc Giám đốc mới được thao tác Telegram Bot." },
        { status: 403 },
      ),
    };
  }
  return {
    uid,
    role,
    displayName: String(userData.displayName || userData.email || "Admin"),
  };
}

export async function GET(request: NextRequest) {
  const actor = await requireAdminActor(request);
  if ("error" in actor && actor.error) return actor.error;

  const cfg = getTelegramConfig();
  return NextResponse.json({
    configured: cfg.configured,
    enabled: cfg.enabled,
    chatIdMasked: maskTelegramChatId(cfg.chatId),
    hasCronSecret: Boolean(cfg.cronSecret),
  });
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdminActor(request);
    if ("error" in actor && actor.error) return actor.error;

    const body = actionSchema.parse(await request.json());

    if (body.action === "test") {
      const result = await sendTelegramTestMessage(actor.displayName);
      if (!result.ok) {
        return NextResponse.json(
          {
            ok: false,
            error:
              result.error ||
              "Không thể gửi tin test Telegram. Kiểm tra lại BOT_TOKEN và CHAT_ID.",
          },
          { status: result.skipped ? 400 : 502 },
        );
      }
      return NextResponse.json({ ok: true, messageId: result.messageId });
    }

    const digest = await buildAndSendTelegramDailyDigest(adminDb, {
      triggerLabel: `Gửi thủ công bởi ${actor.displayName}`,
    });
    if (!digest.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            digest.error ||
            "Không thể gửi bản tin tổng hợp Telegram. Kiểm tra lại cấu hình bot.",
          stats: digest.stats,
        },
        { status: digest.skipped ? 400 : 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      messageId: digest.messageId,
      stats: digest.stats,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { ok: false, error: "Yêu cầu không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/telegram/admin error:", error);
    return NextResponse.json(
      { ok: false, error: "Lỗi xử lý yêu cầu Telegram Bot." },
      { status: 500 },
    );
  }
}
