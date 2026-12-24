import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import {
  ServerAuthError,
  authErrorResponse,
  requireAdmin,
} from "@/lib/server-auth";
import {
  buildAndSendTelegramDailyDigest,
  getTelegramConfig,
  maskTelegramChatId,
  runTelegramSlaCheck,
  sendTelegramTestMessage,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const actionSchema = z.object({
  action: z.enum(["test", "digest", "sla_check"]),
});

export async function GET(request: NextRequest) {
  const response = await handleGET(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

async function handleGET(request: NextRequest) {
  try {
    await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới được thao tác Telegram Bot.",
    );

    const cfg = getTelegramConfig();
    return NextResponse.json({
      configured: cfg.configured,
      enabled: cfg.enabled,
      chatIdMasked: maskTelegramChatId(cfg.chatId),
      hasCronSecret: Boolean(cfg.cronSecret),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET /api/telegram/admin error:", error);
    return NextResponse.json(
      { error: "Lỗi tải cấu hình Telegram Bot." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const response = await handlePOST(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

async function handlePOST(request: NextRequest) {
  try {
    const actor = await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới được thao tác Telegram Bot.",
    );
    const actorName = actor.displayName || "Admin";

    const body = actionSchema.parse(await request.json());

    if (body.action === "test") {
      const result = await sendTelegramTestMessage(actorName);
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

    if (body.action === "sla_check") {
      const sla = await runTelegramSlaCheck(adminDb);
      if (!sla.ok) {
        return NextResponse.json(
          {
            ok: false,
            error:
              sla.error ||
              "Không thể chạy kiểm tra SLA Telegram. Kiểm tra lại cấu hình bot.",
            checkedCount: sla.checkedCount,
            overdueCount: sla.overdueCount,
            alertedCount: sla.alertedCount,
          },
          { status: sla.skipped ? 400 : 502 },
        );
      }

      return NextResponse.json({
        ok: true,
        messageId: sla.messageId,
        checkedCount: sla.checkedCount,
        overdueCount: sla.overdueCount,
        alertedCount: sla.alertedCount,
        items: sla.items,
      });
    }

    const digest = await buildAndSendTelegramDailyDigest(adminDb, {
      triggerLabel: `Gửi thủ công bởi ${actorName}`,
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
    if (error instanceof ServerAuthError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status },
      );
    }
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
