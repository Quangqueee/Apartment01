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

const bulkResolveSchema = z.object({
  ids: z.array(z.string().trim().min(1).max(128)).min(1),
  decision: z.enum(["apply_auto", "apply_push", "dismiss"]),
});

export async function POST(request: NextRequest) {
  const response = await handlePOST(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handlePOST(request: NextRequest) {
  try {
    const auth = await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền xử lý nhắc nhở.",
    );
    const actorName = auth.displayName || "Admin";

    const parsed = bulkResolveSchema.parse(await request.json());
    const uniqueIds = Array.from(new Set(parsed.ids));
    const nowIso = new Date().toISOString();
    const today = todayVietnamIso();

    const reminders: PartnerStatusReminderItem[] = [];
    const GET_CHUNK = 200;
    for (let i = 0; i < uniqueIds.length; i += GET_CHUNK) {
      const refs = uniqueIds
        .slice(i, i + GET_CHUNK)
        .map((id) => adminDb.doc(`partner_status_reminders/${id}`));
      const snaps = await adminDb.getAll(...refs);
      for (const s of snaps) {
        if (s.exists) {
          reminders.push({
            id: s.id,
            ...s.data(),
          } as PartnerStatusReminderItem);
        }
      }
    }

    if (reminders.length === 0) {
      return NextResponse.json({ ok: true, appliedCount: 0, skippedCount: 0 });
    }

    const WRITE_CHUNK = 200;
    let appliedCount = 0;
    let skippedCount = 0;
    const touchedApartmentIds: string[] = [];

    if (parsed.decision === "dismiss") {
      for (let i = 0; i < reminders.length; i += 400) {
        const batch = adminDb.batch();
        for (const rem of reminders.slice(i, i + 400)) {
          batch.update(adminDb.doc(`partner_status_reminders/${rem.id}`), {
            reminderStatus: "dismissed",
            resolvedAt: nowIso,
            resolvedByUid: auth.uid,
            resolvedByName: actorName,
            updatedAt: nowIso,
          });
          appliedCount += 1;
        }
        await batch.commit();
      }
      return NextResponse.json({ ok: true, appliedCount, skippedCount: 0 });
    }

    // Kiểm tra các căn hộ tồn tại trước khi ghi batch
    const matchedIds = Array.from(
      new Set(
        reminders
          .map((r) => (r.matchedApartmentId || "").trim())
          .filter(Boolean),
      ),
    );
    const existingAptSet = new Set<string>();
    for (let i = 0; i < matchedIds.length; i += GET_CHUNK) {
      const aptRefs = matchedIds
        .slice(i, i + GET_CHUNK)
        .map((id) => adminDb.doc(`apartments/${id}`));
      const aptSnaps = await adminDb.getAll(...aptRefs);
      for (const s of aptSnaps) {
        if (s.exists) existingAptSet.add(s.id);
      }
    }

    for (let i = 0; i < reminders.length; i += WRITE_CHUNK) {
      const batch = adminDb.batch();
      let ops = 0;
      for (const rem of reminders.slice(i, i + WRITE_CHUNK)) {
        const targetId = (rem.matchedApartmentId || "").trim();
        if (!targetId || !existingAptSet.has(targetId)) {
          skippedCount += 1;
          continue;
        }

        const isPriceChange =
          rem.action === "price_change" && parsed.decision !== "apply_push";
        const nextPrice = Number(rem.suggestedPrice || rem.price || 0);
        const shouldPush =
          parsed.decision === "apply_push" ||
          rem.action === "push" ||
          Boolean(rem.suggestedPush);

        const aptUpdate: Record<string, unknown> = isPriceChange
          ? {
              ...(nextPrice > 0 ? { price: nextPrice } : {}),
              lastPartnerSyncEventId: rem.eventId || rem.id,
              updatedAt: FieldValue.serverTimestamp(),
            }
          : shouldPush
            ? {
                status: "available",
                manualUnconfirmed: false,
                availabilityCheckedAt: today,
                expectedAvailableDate: "",
                lastPartnerSyncEventId: rem.eventId || rem.id,
                updatedAt: FieldValue.serverTimestamp(),
                createdAt: FieldValue.serverTimestamp(),
              }
            : rem.nextState === "unconfirmed"
              ? {
                  status: "available",
                  manualUnconfirmed: true,
                  lastPartnerSyncEventId: rem.eventId || rem.id,
                  updatedAt: FieldValue.serverTimestamp(),
                }
              : rem.nextState === "available"
                ? {
                    status: "available",
                    manualUnconfirmed: false,
                    availabilityCheckedAt: today,
                    expectedAvailableDate: "",
                    lastPartnerSyncEventId: rem.eventId || rem.id,
                    updatedAt: FieldValue.serverTimestamp(),
                  }
                : {
                    status: "rented",
                    manualUnconfirmed: false,
                    availabilityCheckedAt: today,
                    expectedAvailableDate: "",
                    lastPartnerSyncEventId: rem.eventId || rem.id,
                    updatedAt: FieldValue.serverTimestamp(),
                  };

        batch.update(adminDb.doc(`apartments/${targetId}`), aptUpdate);
        batch.update(adminDb.doc(`partner_status_reminders/${rem.id}`), {
          reminderStatus: "applied",
          resolvedAt: nowIso,
          resolvedByUid: auth.uid,
          resolvedByName: actorName,
          updatedAt: nowIso,
        });
        patchCachedTelesaleApartments([targetId], (apt) => {
          if (isPriceChange) {
            return { ...apt, ...(nextPrice > 0 ? { price: nextPrice } : {}) };
          }
          const nextState = shouldPush ? "available" : rem.nextState;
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
        touchedApartmentIds.push(targetId);
        appliedCount += 1;
        ops += 2;
      }
      if (ops > 0) await batch.commit();
    }

    if (touchedApartmentIds.length > 0) {
      const canPatchInPlace = touchedApartmentIds.length <= 200;
      if (canPatchInPlace) {
        for (const id of touchedApartmentIds) {
          patchApartmentRuntimeOverlay(id, {
            aptPatch: { updatedAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } },
          });
        }
      }
      after(async () => {
        await revalidateApartmentListings(
          touchedApartmentIds.length <= 50 ? touchedApartmentIds : undefined,
          { scope: "public_listing", ramPatched: canPatchInPlace },
        ).catch((err) => {
          console.warn("partner-sync bulk-resolve revalidate failed:", err);
        });
      });
    }

    return NextResponse.json({
      ok: true,
      appliedCount,
      skippedCount,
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
    console.error("POST /api/partner-sync/status-reminders/bulk-resolve error:", error);
    return NextResponse.json(
      { error: "Không thể xử lý hàng loạt nhắc nhở đồng bộ." },
      { status: 500 },
    );
  }
}
