import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { ADMIN_PATH } from "@/lib/constants";
import {
  PARTNER_SYNC_HEADERS,
  buildPartnerInboxId,
  getPartnerSyncConfig,
  partnerSyncApartmentPayloadSchema,
  verifyPartnerSyncRequest,
  type PartnerApartmentInboxItem,
} from "@/lib/partner-sync";
import {
  notifyTelegramPartnerSyncInbox,
  notifyTelegramSafe,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Đầu nhận API đồng bộ căn hộ từ website đối tác:
 * - Xác thực HMAC-SHA256 + timestamp replay protection + chặn tự gửi về chính mình
 * - Chống trùng lặp tuyệt đối theo (originSiteId, originApartmentId)
 * - Lưu vào khu vực chờ duyệt `partner_apartment_inbox` (KHÔNG đăng thẳng vào `apartments`)
 */
export async function POST(request: NextRequest) {
  const response = await handlePOST(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set(
      "Vary",
      `${PARTNER_SYNC_HEADERS.siteId}, ${PARTNER_SYNC_HEADERS.timestamp}, ${PARTNER_SYNC_HEADERS.signature}`,
    );
  }
  return response;
}

async function handlePOST(request: NextRequest) {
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
        { error: "Payload đồng bộ không phải JSON hợp lệ." },
        { status: 400 },
      );
    }

    const payload = partnerSyncApartmentPayloadSchema.parse(parsedJson);
    const headerSiteId = (
      request.headers.get(PARTNER_SYNC_HEADERS.siteId) || ""
    ).trim();

    if (payload.originSiteId !== headerSiteId) {
      return NextResponse.json(
        { error: "originSiteId trong payload không khớp header xác thực." },
        { status: 400 },
      );
    }

    if (payload.originSiteId === config.siteId) {
      return NextResponse.json(
        { error: "Từ chối đồng bộ vòng lặp về chính hệ thống nguồn." },
        { status: 400 },
      );
    }

    const inboxId = buildPartnerInboxId(
      payload.originSiteId,
      payload.originApartmentId,
    );
    const inboxRef = adminDb.doc(`partner_apartment_inbox/${inboxId}`);
    const nowIso = new Date().toISOString();
    const deliveryId =
      (request.headers.get(PARTNER_SYNC_HEADERS.deliveryId) || "").trim() ||
      undefined;

    const txResult = await adminDb.runTransaction(async (tx) => {
      const existing = await tx.get(inboxRef);
      if (existing.exists) {
        const prev = existing.data() || {};
        return {
          duplicate: true,
          inboxId,
          reviewStatus: String(prev.reviewStatus || "pending"),
        };
      }

      const inboxItem: PartnerApartmentInboxItem = {
        id: inboxId,
        originSiteId: payload.originSiteId,
        originApartmentId: payload.originApartmentId,
        originPublicNumber: payload.originPublicNumber ?? null,
        ...(deliveryId ? { deliveryId } : {}),
        apartment: payload.apartment,
        reviewStatus: "pending",
        receivedAt: nowIso,
        updatedAt: nowIso,
      };

      tx.create(inboxRef, inboxItem);
      return {
        duplicate: false,
        inboxId,
        reviewStatus: "pending",
      };
    });

    // Bắn thông báo vào chuông cho Admin & Giám đốc khi có căn hộ mới từ đối tác chờ duyệt
    if (!txResult.duplicate) {
      try {
        const adminsSnap = await adminDb
          .collection("users")
          .where("role", "in", ["admin", "director"])
          .get();

        if (!adminsSnap.empty) {
          const batch = adminDb.batch();
          adminsSnap.docs.forEach((docSnap) => {
            const notifRef = adminDb.doc(
              `notifications/psync_${inboxId}_${docSnap.id}`,
            );
            batch.set(notifRef, {
              recipientId: docSnap.id,
              title: `Căn hộ mới từ đối tác (${payload.originSiteId})`,
              message: `${payload.apartment.title} · ${payload.apartment.district} · ${payload.apartment.price} tr (${payload.apartment.imageUrls.length} ảnh) đang chờ duyệt.`,
              type: "new_submission",
              isRead: false,
              link: `/${ADMIN_PATH}/partner-sync`,
              createdAt: FieldValue.serverTimestamp(),
            });
          });
          await batch.commit();
        }
      } catch (notifyErr) {
        console.error("Partner sync notify admins error:", notifyErr);
      }
      await notifyTelegramSafe(() =>
        notifyTelegramPartnerSyncInbox({
          originSiteId: payload.originSiteId,
          apartment: {
            sourceCode: payload.apartment.sourceCode,
            title: payload.apartment.title,
            address: payload.apartment.address,
            district: payload.apartment.district,
            category: payload.apartment.category,
            roomType: payload.apartment.roomType,
            area: payload.apartment.area,
            price: payload.apartment.price,
            commission: payload.apartment.commission,
            electricityFee: payload.apartment.electricityFee,
            waterFee: payload.apartment.waterFee,
            internetFee: payload.apartment.internetFee,
            serviceFees: payload.apartment.serviceFees,
            deposit: payload.apartment.deposit,
            minimumLease: payload.apartment.minimumLease,
            details: payload.apartment.details,
            imageCount: payload.apartment.imageUrls.length,
          },
        }),
      );
    }

    return NextResponse.json(
      {
        ok: true,
        ...txResult,
      },
      { status: txResult.duplicate ? 200 : 201 },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error:
            error.issues[0]?.message || "Dữ liệu căn hộ đồng bộ không hợp lệ.",
        },
        { status: 400 },
      );
    }
    console.error("POST /api/partner-sync/apartments error:", error);
    return NextResponse.json(
      { error: "Không thể tiếp nhận căn hộ từ đối tác." },
      { status: 500 },
    );
  }
}
