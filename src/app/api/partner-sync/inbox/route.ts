import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import {
  getPartnerSyncConfig,
  type PartnerApartmentInboxItem,
  type PartnerStatusReminderItem,
  type PartnerSyncOutboxItem,
} from "@/lib/partner-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const response = await handleGET(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleGET(request: NextRequest) {
  try {
    await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền xem đồng bộ đối tác.",
    );

    const config = getPartnerSyncConfig();

    const [inboxSnap, outboxSnap, remindersSnap] = await Promise.all([
      adminDb.collection("partner_apartment_inbox").get(),
      adminDb.collection("partner_sync_outbox").get(),
      adminDb.collection("partner_status_reminders").get(),
    ]);

    const inboxItems = inboxSnap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }) as PartnerApartmentInboxItem)
      .sort((a, b) =>
        String(b.receivedAt || b.updatedAt || "").localeCompare(
          String(a.receivedAt || a.updatedAt || ""),
        ),
      );

    const outboxItems = outboxSnap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }) as PartnerSyncOutboxItem)
      .sort((a, b) =>
        String(b.updatedAt || b.createdAt || "").localeCompare(
          String(a.updatedAt || a.createdAt || ""),
        ),
      );

    const statusReminders = remindersSnap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }) as PartnerStatusReminderItem)
      .sort((a, b) =>
        String(b.updatedAt || b.receivedAt || "").localeCompare(
          String(a.updatedAt || a.receivedAt || ""),
        ),
      );

    return NextResponse.json({
      configStatus: {
        enabled: config.enabled,
        siteId: config.siteId,
        targetUrl: config.targetUrl,
        targetUrls: config.targetUrls,
        targetConfigured: config.targetUrls.length > 0,
        secretConfigured: Boolean(config.secret),
        allowedOriginSites: config.allowedOriginSites,
      },
      inboxItems,
      outboxItems,
      statusReminders,
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET /api/partner-sync/inbox error:", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu đồng bộ đối tác." },
      { status: 500 },
    );
  }
}
