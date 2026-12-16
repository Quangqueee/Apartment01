import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { hydrateApartmentsWithPrivateServer } from "@/lib/apartment-pii-server";
import { dispatchStatusReminderToPartner } from "@/lib/partner-sync-server";
import type { PartnerSyncStatusEventPayload } from "@/lib/partner-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const notifySchema = z.object({
  apartmentIds: z.array(z.string().trim().min(1).max(128)).min(1),
  action: z.enum(["push", "status_change"]),
  nextState: z.enum(["available", "unconfirmed", "rented"]),
});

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
        { error: "Chỉ Admin hoặc Giám đốc mới có quyền gửi nhắc đồng bộ đối tác." },
        { status: 403 },
      ),
    };
  }
  return {
    uid,
    role,
    displayName: String(data.displayName || data.email || "Admin"),
  };
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if ("error" in auth && auth.error) return auth.error;

    const parsed = notifySchema.parse(await request.json());
    const uniqueIds = Array.from(new Set(parsed.apartmentIds));

    const items: PartnerSyncStatusEventPayload["items"] = [];
    const GET_ALL_CHUNK = 200;

    for (let i = 0; i < uniqueIds.length; i += GET_ALL_CHUNK) {
      const chunkIds = uniqueIds.slice(i, i + GET_ALL_CHUNK);
      const refs = chunkIds.map((id) => adminDb.doc(`apartments/${id}`));
      const snaps = await adminDb.getAll(...refs);
      const apartments = await hydrateApartmentsWithPrivateServer(snaps);

      for (const apt of apartments) {
        const syncMeta = (apt.syncMeta || {}) as {
          originSiteId?: string;
          originApartmentId?: string;
        };
        items.push({
          apartmentId: apt.id,
          publicNumber:
            typeof apt.publicNumber === "number" &&
            Number.isSafeInteger(apt.publicNumber) &&
            apt.publicNumber > 0
              ? apt.publicNumber
              : null,
          title: String(apt.title || "").slice(0, 300),
          sourceCode: String(apt.sourceCode || "").slice(0, 100),
          address: String(apt.address || "").slice(0, 500),
          district: String(apt.district || "").slice(0, 150),
          price: Math.max(0, Number(apt.price) || 0),
          availabilityCheckedAt: String(apt.availabilityCheckedAt || "").slice(
            0,
            20,
          ),
          linkedOriginSiteId: String(syncMeta.originSiteId || "").slice(0, 80),
          linkedOriginApartmentId: String(
            syncMeta.originApartmentId || "",
          ).slice(0, 128),
        });
      }
    }

    if (items.length === 0) {
      return NextResponse.json({
        ok: true,
        status: "skipped",
        sentCount: 0,
        failedCount: 0,
      });
    }

    const result = await dispatchStatusReminderToPartner({
      action: parsed.action,
      nextState: parsed.nextState,
      actorName: auth.displayName,
      items,
    });

    return NextResponse.json({
      ok: result.status !== "failed",
      ...result,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/partner-sync/status-notify error:", error);
    return NextResponse.json(
      { error: "Không thể gửi nhắc đồng bộ sang đối tác." },
      { status: 500 },
    );
  }
}
