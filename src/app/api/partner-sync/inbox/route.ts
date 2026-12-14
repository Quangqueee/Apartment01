import { NextRequest, NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import {
  getPartnerSyncConfig,
  type PartnerApartmentInboxItem,
  type PartnerStatusReminderItem,
  type PartnerSyncOutboxItem,
} from "@/lib/partner-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin(request: NextRequest) {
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
  const snap = await adminDb.doc(`users/${uid}`).get();
  const data = snap.data() || {};
  const role = String(data.role || "").toLowerCase();
  if (role !== "admin" && role !== "director") {
    return {
      error: NextResponse.json(
        { error: "Chỉ Admin hoặc Giám đốc mới có quyền xem đồng bộ đối tác." },
        { status: 403 },
      ),
    };
  }
  return { uid, role, displayName: String(data.displayName || "Admin") };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if ("error" in auth && auth.error) return auth.error;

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
    console.error("GET /api/partner-sync/inbox error:", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu đồng bộ đối tác." },
      { status: 500 },
    );
  }
}
