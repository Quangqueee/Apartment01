import { NextRequest, NextResponse, after } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { todayVietnamIso } from "@/lib/apartment-availability";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { patchCachedTelesaleApartments } from "@/lib/telesale-server";
import type { PartnerStatusReminderItem } from "@/lib/partner-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resolveSchema = z.object({
  decision: z.enum(["apply_push", "apply_status", "dismiss"]),
  targetApartmentId: z.string().trim().max(128).optional(),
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
        { error: "Chỉ Admin hoặc Giám đốc mới có quyền xử lý nhắc nhở." },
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

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAdmin(request);
    if ("error" in auth && auth.error) return auth.error;

    const { id } = await context.params;
    const reminderRef = adminDb.doc(`partner_status_reminders/${id}`);
    const reminderSnap = await reminderRef.get();
    if (!reminderSnap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy nhắc nhở này." },
        { status: 404 },
      );
    }

    const reminder = {
      id: reminderSnap.id,
      ...reminderSnap.data(),
    } as PartnerStatusReminderItem;

    const parsed = resolveSchema.parse(await request.json());
    const nowIso = new Date().toISOString();

    if (parsed.decision === "dismiss") {
      await reminderRef.update({
        reminderStatus: "dismissed",
        resolvedAt: nowIso,
        resolvedByUid: auth.uid,
        resolvedByName: auth.displayName,
        updatedAt: nowIso,
      });
      return NextResponse.json({ ok: true, reminderStatus: "dismissed" });
    }

    const targetId = (
      parsed.targetApartmentId ||
      reminder.matchedApartmentId ||
      ""
    ).trim();

    if (!targetId) {
      return NextResponse.json(
        {
          error:
            "Chưa khớp được căn hộ tương ứng trong kho nội bộ. Hãy tìm và chỉnh trực tiếp rồi bấm Bỏ qua.",
        },
        { status: 404 },
      );
    }

    const aptRef = adminDb.doc(`apartments/${targetId}`);
    const aptSnap = await aptRef.get();
    if (!aptSnap.exists) {
      return NextResponse.json(
        { error: "Căn hộ tương ứng trong kho nội bộ không còn tồn tại." },
        { status: 404 },
      );
    }

    const today = todayVietnamIso();
    const isPriceChange =
      reminder.action === "price_change" && parsed.decision !== "apply_push";
    const nextPrice = Number(reminder.suggestedPrice || reminder.price || 0);
    const shouldPush =
      parsed.decision === "apply_push" || reminder.action === "push";

    const aptUpdate: Record<string, unknown> = isPriceChange
      ? {
          ...(nextPrice > 0 ? { price: nextPrice } : {}),
          lastPartnerSyncEventId: reminder.eventId || reminder.id,
          updatedAt: FieldValue.serverTimestamp(),
        }
      : shouldPush
        ? {
            status: "available",
            manualUnconfirmed: false,
            availabilityCheckedAt: today,
            expectedAvailableDate: "",
            lastPartnerSyncEventId: reminder.eventId || reminder.id,
            updatedAt: FieldValue.serverTimestamp(),
            createdAt: FieldValue.serverTimestamp(),
          }
        : reminder.nextState === "unconfirmed"
          ? {
              status: "available",
              manualUnconfirmed: true,
              lastPartnerSyncEventId: reminder.eventId || reminder.id,
              updatedAt: FieldValue.serverTimestamp(),
            }
          : reminder.nextState === "available"
            ? {
                status: "available",
                manualUnconfirmed: false,
                availabilityCheckedAt: today,
                expectedAvailableDate: "",
                lastPartnerSyncEventId: reminder.eventId || reminder.id,
                updatedAt: FieldValue.serverTimestamp(),
              }
            : {
                status: "rented",
                manualUnconfirmed: false,
                availabilityCheckedAt: today,
                expectedAvailableDate: "",
                lastPartnerSyncEventId: reminder.eventId || reminder.id,
                updatedAt: FieldValue.serverTimestamp(),
              };

    await aptRef.update(aptUpdate);
    await reminderRef.update({
      reminderStatus: "applied",
      matchedApartmentId: targetId,
      resolvedAt: nowIso,
      resolvedByUid: auth.uid,
      resolvedByName: auth.displayName,
      updatedAt: nowIso,
    });

    patchCachedTelesaleApartments([targetId], (apt) => {
      if (isPriceChange) {
        return {
          ...apt,
          ...(nextPrice > 0 ? { price: nextPrice } : {}),
        };
      }
      const nextState = shouldPush ? "available" : reminder.nextState;
      return {
        ...apt,
        status: nextState === "rented" ? "rented" : "available",
        manualUnconfirmed: nextState === "unconfirmed",
        availabilityCheckedAt:
          nextState === "available" || nextState === "rented"
            ? today
            : apt.availabilityCheckedAt,
        expectedAvailableDate:
          nextState === "available" || nextState === "rented"
            ? ""
            : apt.expectedAvailableDate,
        availabilityState: nextState,
        daysSinceCheck:
          nextState === "available" || nextState === "rented"
            ? 0
            : apt.daysSinceCheck,
      };
    });

    after(async () => {
      await revalidateApartmentListings(targetId).catch(() => {});
    });

    return NextResponse.json({
      ok: true,
      reminderStatus: "applied",
      apartmentId: targetId,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/partner-sync/status-reminders/[id]/resolve error:", error);
    return NextResponse.json(
      { error: "Không thể xử lý nhắc nhở đồng bộ." },
      { status: 500 },
    );
  }
}
