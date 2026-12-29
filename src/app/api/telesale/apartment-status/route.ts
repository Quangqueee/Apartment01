import { NextRequest, NextResponse, after } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { hydrateApartmentsWithPrivateServer } from "@/lib/apartment-pii-server";
import {
  getApartmentAvailabilityStatus,
  todayVietnamIso,
} from "@/lib/apartment-availability";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import {
  patchCachedApartments,
  type CachedApartmentPatchItem,
} from "@/lib/apartment-snapshot";
import type {
  PartnerStatusReminderAction,
  PartnerStatusReminderState,
  PartnerSyncStatusEventPayload,
} from "@/lib/partner-sync";
import { dispatchStatusReminderToPartner } from "@/lib/partner-sync-server";
import {
  patchCachedTelesaleApartments,
  requireTelesaleAdmin,
} from "@/lib/telesale-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

const statusSchema = z.object({
  apartmentIds: z.array(z.string().trim().min(1).max(128)).min(1).max(200),
  action: z.enum([
    "push_available",
    "available",
    "unconfirmed",
    "rented",
    "update_price",
    "update_expected_date",
  ]),
  price: z.number().finite().positive().max(10000).optional(),
  expectedAvailableDate: z.string().trim().max(20).optional(),
  groupKey: z.string().trim().max(200).optional().default(""),
  displayPhone: z.string().trim().max(150).optional().default(""),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireTelesaleAdmin(request);
    if ("error" in auth) return auth.error;
    const { uid: actorUid, displayName: actorDisplayName } = auth;

    const body = statusSchema.parse(await request.json());
    if (body.action === "update_price" && typeof body.price !== "number") {
      return NextResponse.json(
        { error: "Vui lòng nhập mức giá hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    const cleanedExpectedDate = (body.expectedAvailableDate || "").trim();
    if (
      body.action === "update_expected_date" &&
      cleanedExpectedDate &&
      !/^\d{4}-\d{2}-\d{2}$/.test(cleanedExpectedDate)
    ) {
      return NextResponse.json(
        { error: "Ngày dự kiến trống không hợp lệ (YYYY-MM-DD)." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const uniqueIds = Array.from(new Set(body.apartmentIds));
    const today = todayVietnamIso();
    const nowIso = new Date().toISOString();

    const fetchedSnaps = [];
    for (let i = 0; i < uniqueIds.length; i += 100) {
      const refs = uniqueIds
        .slice(i, i + 100)
        .map((id) => adminDb.doc(`apartments/${id}`));
      const chunk = await adminDb.getAll(...refs);
      fetchedSnaps.push(...chunk);
    }

    const existingSnaps = fetchedSnaps.filter((snap) => snap.exists);
    if (existingSnaps.length === 0) {
      return NextResponse.json(
        { error: "Không tìm thấy căn hộ nào để cập nhật." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const hydratedApartments =
      await hydrateApartmentsWithPrivateServer(existingSnaps);

    const patchData: Record<string, unknown> =
      body.action === "push_available"
        ? {
            status: "available",
            manualUnconfirmed: false,
            availabilityCheckedAt: today,
            expectedAvailableDate: "",
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          }
        : body.action === "available"
          ? {
              status: "available",
              manualUnconfirmed: false,
              availabilityCheckedAt: today,
              expectedAvailableDate: "",
              updatedAt: FieldValue.serverTimestamp(),
            }
          : body.action === "unconfirmed"
            ? {
                status: "available",
                manualUnconfirmed: true,
                updatedAt: FieldValue.serverTimestamp(),
              }
            : body.action === "rented"
              ? {
                  status: "rented",
                  manualUnconfirmed: false,
                  availabilityCheckedAt: today,
                  expectedAvailableDate: "",
                  updatedAt: FieldValue.serverTimestamp(),
                }
              : body.action === "update_expected_date"
                ? {
                    expectedAvailableDate: cleanedExpectedDate,
                    manualUnconfirmed: false,
                    ...(cleanedExpectedDate
                      ? cleanedExpectedDate > today
                        ? { status: "rented", availabilityCheckedAt: today }
                        : { status: "available" }
                      : {}),
                    updatedAt: FieldValue.serverTimestamp(),
                  }
                : {
                    price: body.price,
                    updatedAt: FieldValue.serverTimestamp(),
                  };

    for (let i = 0; i < existingSnaps.length; i += 400) {
      const batch = adminDb.batch();
      for (const snap of existingSnaps.slice(i, i + 400)) {
        batch.update(snap.ref, patchData);
      }
      await batch.commit();
    }

    const updatedIds = existingSnaps.map((s) => s.id);

    // Patch in-memory cache immediately (<1ms) instead of re-reading 5,200+ docs
    patchCachedTelesaleApartments(updatedIds, (apt) => {
      if (body.action === "update_price" && typeof body.price === "number") {
        return { ...apt, price: body.price };
      }
      if (body.action === "update_expected_date") {
        const nextStatus: "available" | "rented" = cleanedExpectedDate
          ? cleanedExpectedDate > today
            ? "rented"
            : "available"
          : apt.status;
        const nextCheckedAt =
          cleanedExpectedDate && cleanedExpectedDate > today
            ? today
            : apt.availabilityCheckedAt;
        const availability = getApartmentAvailabilityStatus({
          status: nextStatus,
          availabilityCheckedAt: nextCheckedAt,
          expectedAvailableDate: cleanedExpectedDate,
          manualUnconfirmed: false,
          createdAt: apt.createdAtMs ? { seconds: Math.floor(apt.createdAtMs / 1000) } : null,
          updatedAt: apt.updatedAtMs ? { seconds: Math.floor(apt.updatedAtMs / 1000) } : null,
        } as Parameters<typeof getApartmentAvailabilityStatus>[0]);
        return {
          ...apt,
          status: nextStatus,
          manualUnconfirmed: false,
          availabilityCheckedAt: nextCheckedAt,
          expectedAvailableDate: cleanedExpectedDate,
          availabilityState: availability.state,
        };
      }
      const nextAvailabilityState =
        body.action === "rented"
          ? "rented"
          : body.action === "unconfirmed"
            ? "unconfirmed"
            : "available";
      return {
        ...apt,
        status: body.action === "rented" ? "rented" : "available",
        manualUnconfirmed: body.action === "unconfirmed",
        availabilityCheckedAt:
          body.action === "push_available" ||
          body.action === "available" ||
          body.action === "rented"
            ? today
            : apt.availabilityCheckedAt,
        expectedAvailableDate:
          body.action === "push_available" ||
          body.action === "available" ||
          body.action === "rented"
            ? ""
            : apt.expectedAvailableDate,
        availabilityState: nextAvailabilityState,
        daysSinceCheck:
          body.action === "push_available" ||
          body.action === "available" ||
          body.action === "rented"
            ? 0
            : apt.daysSinceCheck,
      };
    });

    const reminderAction: PartnerStatusReminderAction =
      body.action === "push_available"
        ? "push"
        : body.action === "update_price"
          ? "price_change"
          : "status_change";

    const firstSnapData = hydratedApartments[0];
    const fallbackState: PartnerStatusReminderState =
      firstSnapData?.status === "rented"
        ? "rented"
        : firstSnapData?.manualUnconfirmed
          ? "unconfirmed"
          : "available";

    const nextState: PartnerStatusReminderState =
      body.action === "update_price"
        ? fallbackState
        : body.action === "update_expected_date"
          ? cleanedExpectedDate
            ? cleanedExpectedDate > today
              ? "rented"
              : "available"
            : fallbackState
          : body.action === "rented"
            ? "rented"
            : body.action === "unconfirmed"
              ? "unconfirmed"
              : "available";

    const partnerItems: PartnerSyncStatusEventPayload["items"] =
      hydratedApartments.map((apt) => {
        const syncMeta = (apt.syncMeta || {}) as {
          originSiteId?: string;
          originApartmentId?: string;
        };
        const pubNum = Number(apt.publicNumber);
        const itemPrice =
          body.action === "update_price" && typeof body.price === "number"
            ? body.price
            : Math.max(0, Number(apt.price) || 0);
        return {
          apartmentId: apt.id,
          publicNumber:
            Number.isSafeInteger(pubNum) && pubNum > 0 ? pubNum : null,
          title: String(apt.title || "").slice(0, 300),
          sourceCode: String(apt.sourceCode || "").slice(0, 100),
          address: String(apt.address || "").slice(0, 500),
          district: String(apt.district || "").slice(0, 150),
          price: itemPrice,
          availabilityCheckedAt:
            body.action === "push_available" || body.action === "available"
              ? today
              : String(apt.availabilityCheckedAt || "").slice(0, 20),
          linkedOriginSiteId: String(syncMeta.originSiteId || "").slice(0, 80),
          linkedOriginApartmentId: String(syncMeta.originApartmentId || "").slice(
            0,
            128,
          ),
        };
      });

    const affectedDistricts = Array.from(
      new Set(
        hydratedApartments
          .map((apt) => String(apt.district || "").trim())
          .filter(Boolean),
      ),
    );
    const nowSeconds = Math.floor(Date.now() / 1000);
    const cachePatches: CachedApartmentPatchItem[] = hydratedApartments.map(
      (apt) => {
        const overlayStatus =
          body.action === "update_price"
            ? apt.status
            : body.action === "rented"
              ? "rented"
              : body.action === "push_available" || body.action === "available"
                ? "available"
                : body.action === "update_expected_date"
                  ? cleanedExpectedDate && cleanedExpectedDate > today
                    ? "rented"
                    : cleanedExpectedDate
                      ? "available"
                      : apt.status
                  : apt.status;
        return {
          id: apt.id,
          aptPatch: {
            status: overlayStatus === "rented" ? "rented" : "available",
            ...(body.action === "update_price" && typeof body.price === "number"
              ? { price: body.price }
              : {}),
            ...(body.action === "unconfirmed"
              ? { manualUnconfirmed: true }
              : body.action === "push_available" ||
                  body.action === "available" ||
                  body.action === "rented"
                ? {
                    manualUnconfirmed: false,
                    availabilityCheckedAt: today,
                    expectedAvailableDate: "",
                  }
                : body.action === "update_expected_date"
                  ? { expectedAvailableDate: cleanedExpectedDate }
                  : {}),
            ...(body.action === "push_available"
              ? { createdAt: { seconds: nowSeconds, nanoseconds: 0 } }
              : {}),
            updatedAt: { seconds: nowSeconds, nanoseconds: 0 },
          },
        };
      },
    );
    patchCachedApartments(cachePatches, {
      reason: `api_telesale_${body.action}`,
    });

    // Run webhook dispatch, listing revalidation, telemetry log, and local reminder resolution AFTER returning HTTP 200
    after(async () => {
      await Promise.allSettled([
        adminDb.collection("telesale_call_logs").add({
          type: "status_update",
          action: body.action,
          groupKey: body.groupKey,
          displayPhone: body.displayPhone,
          disposition: "uncalled",
          note: "",
          nextCallbackAt: null,
          calledAt: nowIso,
          calledDate: today,
          actorUid,
          actorName: actorDisplayName,
          apartmentCount: updatedIds.length,
          statusChangesCount: updatedIds.length,
        }),
        revalidateApartmentListings(updatedIds, {
          scope: "public_listing",
          districts: affectedDistricts.length > 0 ? affectedDistricts : undefined,
          ramPatched: true,
        }).catch((err) => {
          console.error("[telesale/apartment-status] Revalidate error:", err);
        }),
        dispatchStatusReminderToPartner({
          action: reminderAction,
          nextState,
          actorName: actorDisplayName,
          triggerSource: "telesale",
          suggestedPush: body.action === "push_available",
          syncHop: 0,
          items: partnerItems,
        }).catch((err) => {
          console.error("[telesale/apartment-status] Partner notify error:", err);
        }),
        (async () => {
          for (let i = 0; i < updatedIds.length; i += 30) {
            const chunk = updatedIds.slice(i, i + 30);
            const pendingSnap = await adminDb
              .collection("partner_status_reminders")
              .where("matchedApartmentId", "in", chunk)
              .get();
            const pendingDocs = pendingSnap.docs.filter(
              (d) => d.data()?.reminderStatus === "pending",
            );
            if (pendingDocs.length > 0) {
              const remBatch = adminDb.batch();
              for (const docSnap of pendingDocs) {
                remBatch.update(docSnap.ref, {
                  reminderStatus: "applied",
                  resolvedAt: nowIso,
                  resolvedByUid: actorUid,
                  resolvedByName: actorDisplayName,
                  updatedAt: nowIso,
                });
              }
              await remBatch.commit();
            }
          }
        })().catch((err) => {
          console.warn("[telesale/apartment-status] Auto-resolve warning:", err);
        }),
      ]);
    });

    return NextResponse.json(
      {
        ok: true,
        updatedIds,
        action: body.action,
        today,
        ...(typeof body.price === "number" ? { price: body.price } : {}),
        partnerReminderStatus: "queued",
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu không hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("[POST /api/telesale/apartment-status] Error:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật trạng thái căn hộ." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
