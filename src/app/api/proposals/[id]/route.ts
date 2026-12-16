import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import NodeCache from "node-cache";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { hydrateApartmentsWithPrivateServer } from "@/lib/apartment-pii-server";
import {
  buildSafePublicLocation,
  sanitizePublicDetails,
} from "@/lib/ctv-share-kit";
import {
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";
import { getPublicListingCode } from "@/lib/source-code";
import { ADMIN_PATH } from "@/lib/constants";
import { getPublicOriginFromRequest } from "@/lib/site";
import {
  formatViewingPhone,
  localViewingNow,
  validViewingPhone,
} from "@/lib/viewing-booking";
import { extractClientIp } from "@/lib/booking-anti-abuse";
import {
  buildApartmentRawInfo,
  notifyTelegramProposalConfirmed,
  notifyTelegramSafe,
  type TelegramApartmentRawInfo,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Cache 60s giảm lượt Firestore read khi khách F5 hoặc nhiều người mở cùng link đề xuất CTV
const proposalReadCache = new NodeCache({ stdTTL: 60, checkperiod: 120, maxKeys: 500 });
// Chống ghi viewCount lặp liên tục từ cùng 1 IP trong 30 phút (tiết kiệm lượt Firestore write)
const proposalViewThrottle = new NodeCache({ stdTTL: 1800, checkperiod: 300, maxKeys: 2000 });

const clientSelectSchema = z.object({
  action: z.literal("select"),
  clientSelectedIds: z.array(z.string().trim().min(1).max(120)).min(1, "Vui lòng chọn ít nhất 1 căn muốn đi xem.").max(8),
  clientName: z.string().trim().max(80).optional().default(""),
  clientPhone: z
    .string()
    .trim()
    .refine(validViewingPhone, "Vui lòng nhập số điện thoại hợp lệ (9-15 số)."),
  viewingDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày xem không hợp lệ.")
    .or(z.literal(""))
    .optional()
    .default(""),
  viewingTime: z
    .string()
    .trim()
    .regex(/^\d{2}:\d{2}$/, "Giờ xem không hợp lệ.")
    .or(z.literal(""))
    .optional()
    .default(""),
  viewingMode: z.enum(["in_person", "video"]).optional().default("in_person"),
  clientFeedback: z.string().trim().max(1000).optional().default(""),
});

const workflowStatusEnum = z.enum([
  "sent",
  "client_confirmed",
  "scheduled",
  "viewed",
  "closed",
  "archived",
]);

const staffUpdateSchema = z.object({
  action: z.enum(["archive", "activate", "update"]),
  title: z.string().trim().max(160).optional(),
  customerName: z.string().trim().min(1).max(100).optional(),
  note: z.string().trim().max(1500).optional(),
  internalNote: z.string().trim().max(1500).optional(),
  advisorName: z.string().trim().min(1).max(80).optional(),
  advisorPhone: z.string().trim().max(30).optional(),
  advisorZalo: z.string().trim().max(30).optional(),
  hideDetailedAddress: z.boolean().optional(),
  apartmentIds: z.array(z.string().trim().min(1).max(120)).min(1).max(8).optional(),
  workflowStatus: workflowStatusEnum.optional(),
});

async function getOptionalActor(request: NextRequest) {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) return null;
  try {
    const uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
    const snap = await adminDb.doc(`users/${uid}`).get();
    const role = String(snap.data()?.role || "").toLowerCase();
    return { uid, role };
  } catch {
    return null;
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const cleanId = (id || "").trim();
    if (!cleanId || cleanId.length > 64) {
      return NextResponse.json(
        { error: "Link đề xuất không hợp lệ." },
        { status: 400 },
      );
    }

    const { searchParams } = new URL(request.url);
    const isPreview = searchParams.get("preview") === "1";

    // Phục vụ nhanh từ cache nếu có (0 lượt Firestore read khi F5)
    const cached = proposalReadCache.get<{
      proposal: Record<string, unknown>;
      apartments: Record<string, unknown>[];
    }>(cleanId);

    if (cached) {
      if (!isPreview) {
        const ip = extractClientIp(request);
        const throttleKey = `${cleanId}:${ip}`;
        if (!proposalViewThrottle.get(throttleKey)) {
          proposalViewThrottle.set(throttleKey, true);
          adminDb
            .doc(`proposals/${cleanId}`)
            .update({ viewCount: FieldValue.increment(1) })
            .catch(() => {});
        }
      }
      return NextResponse.json(cached);
    }

    const docRef = adminDb.doc(`proposals/${cleanId}`);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy bộ đề xuất này." },
        { status: 404 },
      );
    }

    const data = snap.data() || {};
    if (data.status === "archived") {
      return NextResponse.json(
        { error: "Link đề xuất này đã được lưu trữ hoặc hết hiệu lực." },
        { status: 410 },
      );
    }

    const apartmentIds: string[] = Array.isArray(data.apartmentIds)
      ? data.apartmentIds.slice(0, 8)
      : [];

    const apartments: Record<string, unknown>[] = [];
    if (apartmentIds.length > 0) {
      const refs = apartmentIds.map((aptId) => adminDb.doc(`apartments/${aptId}`));
      const aptSnaps = await adminDb.getAll(...refs);
      const hideAddr = data.hideDetailedAddress !== false;

      for (const aptSnap of aptSnaps) {
        if (!aptSnap.exists) continue;
        const a = aptSnap.data() || {};
        if (a.submissionStatus === "rejected") continue;

        const rawCode = getPublicListingCode(aptSnap.id, a.publicNumber);
        const publicCode =
          rawCode && rawCode !== "Chưa cấp mã"
            ? rawCode
            : `HR-${aptSnap.id.slice(0, 6).toUpperCase()}`;
        const safeLocation = hideAddr
          ? buildSafePublicLocation(a.title, a.district)
          : sanitizePublicDetails(a.aiContent?.seoTitle || a.title || "") ||
            buildSafePublicLocation(a.title, a.district);

        const sourceHighlights = Array.isArray(a.aiContent?.highlights)
          ? hideAddr
            ? a.aiContent.highlights.map((h: unknown) =>
                typeof h === "string"
                  ? maskPublicAddressInText(h, a.district, a.address)
                  : h,
              )
            : a.aiContent.highlights
          : a.aiContent?.highlights;

        const rawHighlights = dedupeApartmentHighlights(sourceHighlights, {
          tags: Array.isArray(a.tags) ? a.tags : [],
          includeTagLabels: true,
          maxItems: 6,
        });

        const cleanDescription = sanitizePublicDetails(
          stripSensitiveSeoText(a.aiContent?.description || a.details || ""),
        ).slice(0, 900);

        // Tuyệt đối KHÔNG trả về sourceCode, address nội bộ, landlordPhoneNumber, contactPhone, commission
        apartments.push({
          id: aptSnap.id,
          publicCode,
          title: safeLocation,
          district: String(a.district || ""),
          category: String(a.category || "serviced_apartment"),
          roomType: String(a.roomType || "studio"),
          area: Number(a.area) || 0,
          price: Number(a.price) || 0,
          imageUrls: Array.isArray(a.imageUrls) ? a.imageUrls.slice(0, 12) : [],
          electricityFee: String(a.electricityFee || ""),
          waterFee: String(a.waterFee || ""),
          internetFee: String(a.internetFee || ""),
          serviceFees: String(a.serviceFees || ""),
          deposit: String(a.deposit || ""),
          minimumLease: String(a.minimumLease || ""),
          status: String(a.status || "available"),
          availabilityCheckedAt: String(a.availabilityCheckedAt || ""),
          tags: Array.isArray(a.tags) ? a.tags : [],
          highlights: rawHighlights,
          cleanDescription,
        });
      }
    }

    const responsePayload = {
      proposal: {
        id: snap.id,
        title: String(data.title || "Đề xuất căn hộ"),
        customerName: String(data.customerName || "Quý khách"),
        note: String(data.note || ""),
        advisorName: String(data.advisorName || "Hanoi Residences"),
        advisorPhone: String(data.advisorPhone || ""),
        advisorZalo: String(data.advisorZalo || data.advisorPhone || ""),
        hideDetailedAddress: data.hideDetailedAddress !== false,
        clientSelectedIds: Array.isArray(data.clientSelectedIds)
          ? data.clientSelectedIds
          : [],
        clientFeedback: String(data.clientFeedback || ""),
        clientRespondedAt: data.clientRespondedAt || null,
        viewCount: Number(data.viewCount || 0) + (isPreview ? 0 : 1),
        createdAt: data.createdAt || null,
      },
      apartments,
    };

    proposalReadCache.set(cleanId, responsePayload);

    if (!isPreview) {
      const ip = extractClientIp(request);
      const throttleKey = `${cleanId}:${ip}`;
      if (!proposalViewThrottle.get(throttleKey)) {
        proposalViewThrottle.set(throttleKey, true);
        await docRef
          .update({ viewCount: FieldValue.increment(1) })
          .catch(() => {});
      }
    }

    return NextResponse.json(responsePayload);
  } catch (error) {
    console.error("GET /api/proposals/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể tải bộ đề xuất." },
      { status: 500 },
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const docRef = adminDb.doc(`proposals/${id}`);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy bộ đề xuất." },
        { status: 404 },
      );
    }

    const existing = snap.data() || {};
    const rawBody = await request.json();

    if (rawBody?.action === "select") {
      const parsed = clientSelectSchema.parse(rawBody);
      const allowedSet = new Set<string>(
        Array.isArray(existing.apartmentIds) ? existing.apartmentIds : [],
      );
      const validSelection = Array.from(new Set(parsed.clientSelectedIds)).filter(
        (aptId) => allowedSet.has(aptId),
      );
      if (validSelection.length === 0) {
        return NextResponse.json(
          { error: "Vui lòng chọn ít nhất 1 căn hộ hợp lệ để đặt lịch xem." },
          { status: 400 },
        );
      }

      const nowIso = new Date().toISOString();
      const effectiveCustomerName =
        parsed.clientName || String(existing.customerName || "Khách hàng");
      const effectiveDate = parsed.viewingDate || localViewingNow().slice(0, 10);
      const effectiveTime = parsed.viewingTime || "";
      const effectiveDateTime = effectiveTime
        ? `${effectiveDate}T${effectiveTime}`
        : effectiveDate;

      await docRef.update({
        clientSelectedIds: validSelection,
        clientFeedback: parsed.clientFeedback,
        clientPhone: parsed.clientPhone,
        clientNameConfirmed: effectiveCustomerName,
        clientViewingDate: effectiveDate,
        clientViewingTime: effectiveTime,
        clientViewingMode: parsed.viewingMode,
        clientRespondedAt: nowIso,
        workflowStatus: "client_confirmed",
        updatedAt: nowIso,
      });

      // Tự động tạo lịch dẫn xem thực tế vào hệ thống (ctv_bookings / user_bookings)
      // để CTV, Admin và Giám đốc đều thấy đầy đủ trong mục Lịch dẫn khách!
      const createdBookingIds: string[] = [];
      try {
        const origin = getPublicOriginFromRequest(request);
        const advisorUid = String(existing.advisorUid || "");
        const advisorName = String(existing.advisorName || "Cộng tác viên");
        const advisorPhone = String(existing.advisorPhone || "N/A");
        const advisorRole = String(existing.advisorRole || "").toLowerCase();
        const isAdvisorAdmin =
          advisorRole === "admin" || advisorRole === "director";

        const pickedSnaps = await adminDb.getAll(
          ...validSelection.map((aptId) => adminDb.doc(`apartments/${aptId}`)),
        );
        const hydratedPicked = await hydrateApartmentsWithPrivateServer(pickedSnaps);

        const pickedCodes: string[] = [];
        const pickedApartmentsRaw: TelegramApartmentRawInfo[] = [];
        const batch = adminDb.batch();

        for (const apt of hydratedPicked) {
          pickedApartmentsRaw.push(buildApartmentRawInfo(apt.id, apt));
          const publicCode = getPublicListingCode(apt.id, apt.publicNumber);
          const readablePublicCode =
            publicCode && publicCode !== "Chưa cấp mã"
              ? publicCode
              : `HR-${apt.id.slice(0, 6).toUpperCase()}`;
          pickedCodes.push(readablePublicCode);

          const bookingDocId = `proposal_${id}_${apt.id}`;
          const noteLines = [
            `[Xác nhận từ giỏ đề xuất ${id}]`,
            parsed.clientFeedback ? parsed.clientFeedback : "",
          ].filter(Boolean);

          const ownerAdminId = isAdvisorAdmin
            ? advisorUid
            : String(apt.ownerAdminId || "");

          const commonFields = {
            apartmentId: apt.id,
            ...(ownerAdminId ? { ownerAdminId } : {}),
            apartmentCode: String(apt.sourceCode || apt.id),
            apartmentPublicNumber: apt.publicNumber || null,
            apartmentLink: `${origin}/apartments/${apt.id}`,
            dateTime: effectiveDateTime,
            viewingPreferences: {
              mode: parsed.viewingMode,
              slots: [{ date: effectiveDate, time: effectiveTime }],
              contactChannel: "zalo",
              contactEmail: "",
              moveInDate: "",
            },
            notes: noteLines.join(" — "),
            budget: "",
            status: "pending",
            proposalId: id,
            updatedAt: FieldValue.serverTimestamp(),
          };

          if (isAdvisorAdmin) {
            const bookingRef = adminDb.doc(`user_bookings/${bookingDocId}`);
            batch.set(
              bookingRef,
              {
                ...commonFields,
                isExternal: true,
                createdByAdminId: advisorUid,
                name: effectiveCustomerName,
                phone: parsed.clientPhone,
                consultationPrice: "",
                createdAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
          } else {
            const bookingRef = adminDb.doc(`ctv_bookings/${bookingDocId}`);
            batch.set(
              bookingRef,
              {
                ...commonFields,
                ctvId: advisorUid || "manual_entry",
                ctvName: advisorName,
                ctvPhone: advisorPhone,
                address: String(apt.title || ""),
                clientName: effectiveCustomerName,
                clientPhone: parsed.clientPhone,
                consultationPrice: "",
                commissionSnapshot: apt.commission || "",
                createdAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
          }
          createdBookingIds.push(bookingDocId);
        }

        // Gửi thông báo vào chuông cho CTV (trỏ Lịch dẫn) + Admin & Giám đốc (trỏ Quản lý lịch hẹn)
        const adminSnap = await adminDb
          .collection("users")
          .where("role", "in", ["admin", "director"])
          .get();

        const recipientEntries = new Map<string, { isAdmin: boolean }>();
        adminSnap.docs.forEach((u) => {
          recipientEntries.set(u.id, { isAdmin: true });
        });
        if (advisorUid && !recipientEntries.has(advisorUid)) {
          recipientEntries.set(advisorUid, { isAdmin: false });
        }

        const phonePreview = formatViewingPhone(parsed.clientPhone);
        const timeLabel = effectiveTime
          ? `${effectiveTime} ngày ${effectiveDate}`
          : `ngày ${effectiveDate}`;

        recipientEntries.forEach((meta, recipientId) => {
          const notifRef = adminDb.collection("notifications").doc();
          const isOwner = recipientId === advisorUid;
          batch.set(notifRef, {
            recipientId,
            title: isOwner
              ? `Khách ${effectiveCustomerName} đã đặt lịch xem ${pickedCodes.length} căn!`
              : `Lịch dẫn mới từ giỏ đề xuất (${advisorName})`,
            message: `Khách ${effectiveCustomerName} (${phonePreview}) muốn xem ${pickedCodes.join(", ")} vào ${timeLabel}${parsed.clientFeedback ? ` · "${parsed.clientFeedback.slice(0, 120)}"` : ""}.`,
            type: "new_booking",
            isRead: false,
            link: meta.isAdmin ? `/${ADMIN_PATH}/bookings` : "/profile/bookings",
            createdAt: FieldValue.serverTimestamp(),
          });
        });

        await batch.commit();
        await notifyTelegramSafe(() =>
          notifyTelegramProposalConfirmed({
            proposalId: id,
            customerName: effectiveCustomerName,
            customerPhone: parsed.clientPhone,
            advisorName,
            apartments: pickedApartmentsRaw,
            viewingDate: effectiveDate,
            viewingTime: effectiveTime,
            viewingMode: parsed.viewingMode,
            feedback: parsed.clientFeedback,
          }),
        );
      } catch (bookingErr) {
        console.error("Proposal auto-booking creation error:", bookingErr);
      }

      proposalReadCache.del(id);
      return NextResponse.json({
        ok: true,
        clientSelectedIds: validSelection,
        createdBookingIds,
        clientRespondedAt: nowIso,
      });
    }

    const actor = await getOptionalActor(request);
    if (!actor) {
      return NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 });
    }
    if (existing.advisorUid !== actor.uid) {
      return NextResponse.json(
        { error: "Bạn chỉ có thể chỉnh sửa giỏ đề xuất do chính mình tạo." },
        { status: 403 },
      );
    }

    const parsed = staffUpdateSchema.parse(rawBody);
    const updatePayload: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };
    if (parsed.action === "archive") {
      updatePayload.status = "archived";
      updatePayload.workflowStatus = "archived";
    }
    if (parsed.action === "activate") {
      updatePayload.status = "active";
      updatePayload.workflowStatus =
        Array.isArray(existing.clientSelectedIds) &&
        existing.clientSelectedIds.length > 0
          ? "client_confirmed"
          : "sent";
    }
    if (parsed.action === "update") {
      if (parsed.title !== undefined) updatePayload.title = parsed.title;
      if (parsed.customerName !== undefined)
        updatePayload.customerName = parsed.customerName;
      if (parsed.note !== undefined) updatePayload.note = parsed.note;
      if (parsed.internalNote !== undefined)
        updatePayload.internalNote = parsed.internalNote;
      if (parsed.advisorName !== undefined)
        updatePayload.advisorName = parsed.advisorName;
      if (parsed.advisorPhone !== undefined) {
        updatePayload.advisorPhone = parsed.advisorPhone;
        updatePayload.advisorZalo = parsed.advisorZalo || parsed.advisorPhone;
      } else if (parsed.advisorZalo !== undefined) {
        updatePayload.advisorZalo = parsed.advisorZalo;
      }
      if (parsed.hideDetailedAddress !== undefined)
        updatePayload.hideDetailedAddress = parsed.hideDetailedAddress;
      if (parsed.apartmentIds !== undefined) {
        const uniqueIds = Array.from(new Set(parsed.apartmentIds)).slice(0, 8);
        updatePayload.apartmentIds = uniqueIds;
      }
      if (parsed.workflowStatus !== undefined) {
        updatePayload.workflowStatus = parsed.workflowStatus;
        updatePayload.status =
          parsed.workflowStatus === "archived" ? "archived" : "active";
      }
    }

    await docRef.update(updatePayload);
    proposalReadCache.del(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("PATCH /api/proposals/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật bộ đề xuất." },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await getOptionalActor(request);
    if (!actor) {
      return NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 });
    }

    const { id } = await context.params;
    const docRef = adminDb.doc(`proposals/${id}`);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy bộ đề xuất." },
        { status: 404 },
      );
    }

    const existing = snap.data() || {};
    if (existing.advisorUid !== actor.uid) {
      return NextResponse.json(
        { error: "Bạn chỉ có thể xóa giỏ đề xuất do chính mình tạo." },
        { status: 403 },
      );
    }

    await docRef.delete();
    proposalReadCache.del(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/proposals/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể xóa link đề xuất." },
      { status: 500 },
    );
  }
}
