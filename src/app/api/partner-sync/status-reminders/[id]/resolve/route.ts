import { NextRequest, NextResponse, after } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { todayVietnamIso } from "@/lib/apartment-availability";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { patchApartmentRuntimeOverlay } from "@/lib/apartment-snapshot";
import { patchCachedTelesaleApartments } from "@/lib/telesale-server";
import type { PartnerStatusReminderItem } from "@/lib/partner-sync";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const resolveSchema = z.object({
  decision: z.enum(["apply_push", "apply_status", "dismiss"]),
  targetApartmentId: z.string().trim().max(128).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const response = await handlePOST(request, context);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handlePOST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền xử lý nhắc nhở.",
    );
    const actorName = auth.displayName || "Admin";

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
        resolvedByName: actorName,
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
      resolvedByName: actorName,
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

    if (isPriceChange) {
      if (nextPrice > 0) {
        patchApartmentRuntimeOverlay(targetId, {
          aptPatch: { price: nextPrice },
        });
      }
    } else {
      const nextState = shouldPush ? "available" : reminder.nextState;
      patchApartmentRuntimeOverlay(targetId, {
        aptPatch: {
          status: nextState === "rented" ? "rented" : "available",
          ...(nextState === "unconfirmed"
            ? { manualUnconfirmed: true }
            : {
                manualUnconfirmed: false,
                availabilityCheckedAt: today,
                expectedAvailableDate: "",
              }),
        },
      });
    }

    after(async () => {
      await revalidateApartmentListings(targetId, {
        scope: "public_listing",
        ramPatched: true,
      }).catch((err) => {
        console.warn("partner-sync resolve revalidate failed:", err);
      });
    });

    return NextResponse.json({
      ok: true,
      reminderStatus: "applied",
      apartmentId: targetId,
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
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
