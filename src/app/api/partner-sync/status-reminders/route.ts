import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import {
  getApartmentAvailabilityStatus,
  type ApartmentAvailabilityState,
} from "@/lib/apartment-availability";
import { ADMIN_PATH } from "@/lib/constants";
import {
  PARTNER_SYNC_HEADERS,
  buildPartnerStatusReminderId,
  getPartnerSyncConfig,
  normalizePartnerSiteId,
  partnerSyncStatusEventSchema,
  verifyPartnerSyncRequest,
  type PartnerStatusReminderItem,
  type PartnerSyncStatusEventPayload,
} from "@/lib/partner-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type MatchedLocalApartment = {
  id: string;
  publicNumber: number | null;
  title: string;
  sourceCode: string;
  price: number;
  availabilityState: ApartmentAvailabilityState;
  availabilityCheckedAt: string;
};

function toMatchedLocal(
  docSnap: FirebaseFirestore.DocumentSnapshot,
): MatchedLocalApartment {
  const d = docSnap.data() || {};
  const availability = getApartmentAvailabilityStatus({
    status: d.status === "rented" ? "rented" : "available",
    availabilityCheckedAt: String(d.availabilityCheckedAt || ""),
    manualUnconfirmed: Boolean(d.manualUnconfirmed),
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
  } as Parameters<typeof getApartmentAvailabilityStatus>[0]);

  return {
    id: docSnap.id,
    publicNumber:
      typeof d.publicNumber === "number" && Number.isSafeInteger(d.publicNumber)
        ? d.publicNumber
        : null,
    title: String(d.title || ""),
    sourceCode: String(d.sourceCode || ""),
    price: Math.max(0, Number(d.price) || 0),
    availabilityState: availability.state,
    availabilityCheckedAt: String(d.availabilityCheckedAt || ""),
  };
}

async function findLocalMatchedApartment(
  item: PartnerSyncStatusEventPayload["items"][number],
  originSiteId: string,
  localSiteId: string,
): Promise<MatchedLocalApartment | null> {
  try {
    const normOriginSite = normalizePartnerSiteId(originSiteId);
    const normLocalSite = normalizePartnerSiteId(localSiteId);

    // 1. Khớp trực tiếp ID gốc nếu căn bên đối tác được đồng bộ từ site hiện tại
    if (
      item.linkedOriginApartmentId &&
      (!item.linkedOriginSiteId ||
        normalizePartnerSiteId(item.linkedOriginSiteId) === normLocalSite)
    ) {
      const directSnap = await adminDb
        .doc(`apartments/${item.linkedOriginApartmentId}`)
        .get();
      if (directSnap.exists) {
        return toMatchedLocal(directSnap);
      }
    }

    // 2. Khớp theo syncMeta.originApartmentId (căn hiện tại được đồng bộ từ đối tác)
    const byOriginSnap = await adminDb
      .collection("apartments")
      .where("syncMeta.originApartmentId", "==", item.apartmentId)
      .limit(5)
      .get();
    if (!byOriginSnap.empty) {
      const exactSite = byOriginSnap.docs.find(
        (d) =>
          normalizePartnerSiteId(d.data()?.syncMeta?.originSiteId) ===
          normOriginSite,
      );
      return toMatchedLocal(exactSite || byOriginSnap.docs[0]);
    }

    // 3. Khớp theo publicNumber (chỉ nhận nếu không phải condo lệch nguồn và khớp mã nguồn/quận)
    if (
      typeof item.publicNumber === "number" &&
      Number.isSafeInteger(item.publicNumber) &&
      item.publicNumber > 0
    ) {
      const byPubSnap = await adminDb
        .collection("apartments")
        .where("publicNumber", "==", item.publicNumber)
        .limit(3)
        .get();
      if (!byPubSnap.empty) {
        const matchedPub = byPubSnap.docs.find((d) => {
          const data = d.data() || {};
          if (data.category === "condo") return false;
          const localCode = String(data.sourceCode || "").trim().toUpperCase();
          const remoteCode = String(item.sourceCode || "").trim().toUpperCase();
          if (localCode && remoteCode && localCode === remoteCode) return true;
          return !item.district || data.district === item.district;
        });
        if (matchedPub) {
          return toMatchedLocal(matchedPub);
        }
      }
    }

    // 4. Fallback theo mã nguồn nội bộ + quận/tiêu đề
    if (item.sourceCode) {
      const byCodeSnap = await adminDb
        .collection("apartments")
        .where("sourceCode", "==", item.sourceCode)
        .limit(5)
        .get();
      if (!byCodeSnap.empty) {
        const normTitle = item.title.trim().toLowerCase();
        const best =
          byCodeSnap.docs.find((d) => {
            const data = d.data() || {};
            return (
              (!item.district || data.district === item.district) &&
              (!normTitle ||
                String(data.title || "").trim().toLowerCase() === normTitle)
            );
          }) ||
          byCodeSnap.docs.find(
            (d) => !item.district || d.data()?.district === item.district,
          ) ||
          byCodeSnap.docs[0];
        return toMatchedLocal(best);
      }
    }
  } catch (err) {
    console.warn("findLocalMatchedApartment warning:", err);
  }
  return null;
}

function describeActionForBell(
  action: PartnerSyncStatusEventPayload["action"],
  nextState: PartnerSyncStatusEventPayload["nextState"],
): string {
  if (action === "push") return "Gợi ý Push lên đầu & Còn trống";
  if (action === "price_change") return "Gợi ý cập nhật giá thuê mới";
  if (nextState === "available") return "Gợi ý cập nhật Còn trống";
  if (nextState === "unconfirmed") return "Gợi ý chuyển Cần xác nhận";
  return "Gợi ý báo Tạm hết";
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const config = getPartnerSyncConfig();

    const verification = verifyPartnerSyncRequest({
      rawBody,
      siteIdHeader: request.headers.get(PARTNER_SYNC_HEADERS.siteId),
      timestampHeader: request.headers.get(PARTNER_SYNC_HEADERS.timestamp),
      signatureHeader: request.headers.get(PARTNER_SYNC_HEADERS.signature),
      secret: config.secret,
      localSiteId: config.siteId,
      allowedOriginSites: config.allowedOriginSites,
    });

    if (!verification.ok) {
      return NextResponse.json(
        { error: verification.reason || "Xác thực đồng bộ thất bại." },
        { status: 401 },
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Payload nhắc trạng thái không phải JSON hợp lệ." },
        { status: 400 },
      );
    }

    const payload = partnerSyncStatusEventSchema.parse(parsedJson);
    const headerSiteId = (
      request.headers.get(PARTNER_SYNC_HEADERS.siteId) || ""
    ).trim();

    if (
      normalizePartnerSiteId(payload.originSiteId) !==
      normalizePartnerSiteId(headerSiteId)
    ) {
      return NextResponse.json(
        { error: "originSiteId trong payload không khớp header xác thực." },
        { status: 400 },
      );
    }

    // Loop Guard #2A: Chống self-origin & hop vòng lặp (> 0)
    if (
      normalizePartnerSiteId(payload.originSiteId) ===
      normalizePartnerSiteId(config.siteId)
    ) {
      return NextResponse.json(
        { error: "Từ chối nhắc trạng thái vòng lặp về chính hệ thống nguồn." },
        { status: 400 },
      );
    }

    if ((payload.syncHop ?? 0) > 0) {
      return NextResponse.json({
        ok: true,
        skippedLoop: true,
        receivedCount: 0,
      });
    }

    const nowIso = new Date().toISOString();

    // Loop Guard #2B: Chống trùng lặp eventId (idempotency ledger)
    if (payload.eventId) {
      const safeEvtId = payload.eventId.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 128);
      const evtRef = adminDb.doc(`partner_sync_events/evt_${safeEvtId}`);
      const evtSnap = await evtRef.get();
      if (evtSnap.exists) {
        return NextResponse.json({
          ok: true,
          deduplicated: true,
          receivedCount: 0,
        });
      }
      await evtRef.set({
        originSiteId: payload.originSiteId,
        processedAt: nowIso,
        itemCount: payload.items.length,
      });
    }

    const matchedResults = await Promise.all(
      payload.items.map((item) =>
        findLocalMatchedApartment(item, payload.originSiteId, config.siteId),
      ),
    );

    let pendingCount = 0;
    const WRITE_CHUNK = 400;
    for (let i = 0; i < payload.items.length; i += WRITE_CHUNK) {
      const batch = adminDb.batch();
      const slice = payload.items.slice(i, i + WRITE_CHUNK);
      for (let offset = 0; offset < slice.length; offset += 1) {
        const item = slice[offset];
        const matched = matchedResults[i + offset];
        const reminderId = buildPartnerStatusReminderId(
          payload.originSiteId,
          item.apartmentId,
        );
        const ref = adminDb.doc(`partner_status_reminders/${reminderId}`);

        // Loop Guard #3: Nếu trạng thái/giá nội bộ đã khớp hoàn toàn và không phải gợi ý push mới -> bỏ qua hàng đợi chờ
        const alreadyInSync = Boolean(
          matched &&
            (payload.action === "price_change"
              ? item.price > 0 && matched.price === item.price
              : payload.action !== "push" &&
                !payload.suggestedPush &&
                matched.availabilityState === payload.nextState &&
                (payload.nextState !== "available" ||
                  matched.availabilityCheckedAt ===
                    (item.availabilityCheckedAt || ""))),
        );

        const nextReminderStatus = alreadyInSync ? "applied" : "pending";
        if (nextReminderStatus === "pending") {
          pendingCount += 1;
        }

        const docData: PartnerStatusReminderItem = {
          id: reminderId,
          originSiteId: payload.originSiteId,
          originApartmentId: item.apartmentId,
          originPublicNumber: item.publicNumber ?? null,
          title: item.title || "Căn hộ đối tác",
          sourceCode: item.sourceCode || "",
          address: item.address || "",
          district: item.district || "",
          price: item.price || 0,
          action: payload.action,
          nextState: payload.nextState,
          ...(payload.action === "price_change" && item.price > 0
            ? { suggestedPrice: item.price }
            : {}),
          availabilityCheckedAt: item.availabilityCheckedAt || "",
          actorName: payload.actorName || "",
          eventId: payload.eventId || "",
          syncHop: payload.syncHop ?? 0,
          triggerSource: payload.triggerSource || "unknown",
          suggestedPush: Boolean(payload.suggestedPush || payload.action === "push"),
          matchedApartmentId: matched?.id || "",
          matchedPublicNumber: matched?.publicNumber ?? null,
          matchedTitle: matched?.title || "",
          matchedSourceCode: matched?.sourceCode || "",
          reminderStatus: nextReminderStatus,
          receivedAt: nowIso,
          updatedAt: nowIso,
          ...(alreadyInSync ? { resolvedAt: nowIso, resolvedByName: "Đã đồng bộ trước" } : {}),
        };

        batch.set(ref, docData, { merge: true });
      }
      await batch.commit();
    }

    if (pendingCount > 0) {
      try {
        const adminsSnap = await adminDb
          .collection("users")
          .where("role", "in", ["admin", "director"])
          .get();

        if (!adminsSnap.empty) {
          const actionLabel = describeActionForBell(
            payload.action,
            payload.nextState,
          );
          const first = payload.items[0];
          const message =
            payload.items.length === 1
              ? `Đối tác (${payload.originSiteId}) vừa "${actionLabel}" căn ${first.sourceCode ? `[${first.sourceCode}] ` : ""}${first.title || first.apartmentId}.`
              : `Đối tác (${payload.originSiteId}) vừa "${actionLabel}" cho ${pendingCount} căn hộ.`;
          const notifKey = buildPartnerStatusReminderId(
            payload.originSiteId,
            `${Date.now()}_${payload.items[0].apartmentId}`,
          );
          const targetLink =
            payload.triggerSource === "telesale"
              ? `/${ADMIN_PATH}/telesale?queue=partner_suggestions`
              : `/${ADMIN_PATH}/partner-sync?tab=reminders`;

          const batch = adminDb.batch();
          adminsSnap.docs.forEach((docSnap) => {
            const notifRef = adminDb.doc(
              `notifications/psn_${notifKey}_${docSnap.id}`,
            );
            batch.set(notifRef, {
              recipientId: docSnap.id,
              title: `Gợi ý đồng bộ từ đối tác (${payload.originSiteId})`,
              message,
              type: "system",
              isRead: false,
              link: targetLink,
              createdAt: FieldValue.serverTimestamp(),
            });
          });
          await batch.commit();
        }
      } catch (notifyErr) {
        console.error("Partner status reminder notify error:", notifyErr);
      }
    }

    return NextResponse.json(
      { ok: true, receivedCount: payload.items.length, pendingCount },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error:
            error.issues[0]?.message ||
            "Dữ liệu nhắc trạng thái đối tác không hợp lệ.",
        },
        { status: 400 },
      );
    }
    console.error("POST /api/partner-sync/status-reminders error:", error);
    return NextResponse.json(
      { error: "Không thể tiếp nhận nhắc trạng thái từ đối tác." },
      { status: 500 },
    );
  }
}
