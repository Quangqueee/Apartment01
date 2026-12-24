import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { hydrateApartmentsWithPrivateServer } from "@/lib/apartment-pii-server";
import {
  formatViewingPhone,
  validViewingDate,
  validViewingPhone,
  validateViewingSlots,
} from "@/lib/viewing-booking";
import {
  checkGuestBookingAntiAbuse,
  consumeRateLimit,
  extractClientIp,
  normalizePhoneKey,
} from "@/lib/booking-anti-abuse";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { getPublicListingCode } from "@/lib/source-code";
import { ADMIN_PATH } from "@/lib/constants";
import { getPublicOriginFromRequest } from "@/lib/site";
import {
  attributionSchema,
  buildApartmentRawInfo,
  notifyTelegramSafe,
  notifyTelegramViewingCartBooking,
} from "@/lib/telegram-bot";
import type { Apartment } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_VIEWING_CART_ITEMS = 4;

class CartBookingError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const schema = z.object({
  requestId: z.string().uuid(),
  apartmentIds: z
    .array(z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/))
    .min(1, "Vui lòng chọn ít nhất 1 căn hộ.")
    .max(MAX_VIEWING_CART_ITEMS, `Khách hàng chỉ được đặt tối đa ${MAX_VIEWING_CART_ITEMS} căn mỗi lượt.`),
  name: z.string().trim().min(2, "Vui lòng nhập họ tên.").max(80),
  phone: z
    .string()
    .trim()
    .refine(validViewingPhone, "Số điện thoại không hợp lệ."),
  viewingMode: z.enum(["in_person", "video"]).default("in_person"),
  contactChannel: z.enum(["zalo", "phone", "whatsapp", "email"]).default("zalo"),
  contactEmail: z
    .string()
    .trim()
    .email()
    .max(120)
    .or(z.literal(""))
    .optional()
    .default(""),
  moveInDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal(""))
    .optional()
    .default(""),
  slots: z
    .array(z.object({ date: z.string(), time: z.string() }).strict())
    .min(1)
    .max(2),
  notes: z.string().trim().max(1500).optional().default(""),
  budget: z.string().trim().max(200).optional().default(""),
  // Anti-bot fields
  website: z.string().max(200).optional().default(""),
  formOpenedAt: z.number().optional(),
  turnstileToken: z.string().max(4096).optional().default(""),
  attribution: attributionSchema,
});

export async function POST(request: NextRequest) {
  const response = await handlePOST(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
  }
  return response;
}

async function handlePOST(request: NextRequest) {
  try {
    const input = schema.parse(await request.json());

    const slotError = validateViewingSlots(input.slots);
    if (slotError) {
      return NextResponse.json({ error: slotError }, { status: 400 });
    }
    if (input.contactChannel === "email" && !input.contactEmail) {
      return NextResponse.json(
        { error: "Vui lòng nhập email liên hệ." },
        { status: 400 },
      );
    }
    if (
      input.moveInDate &&
      (input.moveInDate < input.slots[0].date.slice(0, 10) ||
        !validViewingDate(input.moveInDate))
    ) {
      return NextResponse.json(
        { error: "Ngày dự kiến chuyển vào không hợp lệ." },
        { status: 400 },
      );
    }

    let uid = "";
    const bearer = request.headers.get("authorization");
    if (bearer) {
      if (!bearer.startsWith("Bearer ")) {
        return NextResponse.json(
          { error: "Phiên đăng nhập không hợp lệ." },
          { status: 401 },
        );
      }
      try {
        uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
      } catch {
        return NextResponse.json(
          { error: "Phiên đăng nhập không hợp lệ." },
          { status: 401 },
        );
      }
    }

    const actor = uid ? (await adminDb.doc(`users/${uid}`).get()).data() : null;
    if (uid && !actor) {
      return NextResponse.json(
        { error: "Tài khoản chưa có hồ sơ." },
        { status: 403 },
      );
    }
    if (actor?.disabled === true) {
      return NextResponse.json(
        { error: "Tài khoản đã bị khóa." },
        { status: 403 },
      );
    }

    const role = String(actor?.role || "guest").toLowerCase();
    const isAdmin = role === "admin" || role === "director";
    const isCtv = role === "collaborator" || role === "agent";
    const isStaff = isAdmin || isCtv;

    const collectionName = isCtv
      ? "ctv_bookings"
      : role === "user" || isAdmin
        ? "user_bookings"
        : "guest_consultations";

    const {
      formOpenedAt: _formOpenedAt,
      turnstileToken: _turnstileToken,
      attribution: _attribution,
      ...fingerprintInput
    } = input;
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          input: fingerprintInput,
          uid,
          collectionName,
        }),
      )
      .digest("hex");

    const reqRef = adminDb.doc(`viewing_cart_requests/${input.requestId}`);
    const existingReq = await reqRef.get();
    if (existingReq.exists) {
      const prev = existingReq.data() || {};
      if (prev.requestFingerprint !== fingerprint) {
        return NextResponse.json(
          { error: "Nội dung yêu cầu đã thay đổi. Hãy tải lại trang rồi gửi lại." },
          { status: 409 },
        );
      }
      return NextResponse.json({
        ok: true,
        id: input.requestId,
        groupBookingId: input.requestId,
        created: false,
        createdIds: Array.isArray(prev.createdIds) ? prev.createdIds : [],
        count: Number(prev.count) || 0,
        codes: Array.isArray(prev.codes) ? prev.codes : [],
      });
    }

    // Chống spam / khóa chờ xác nhận áp dụng cho khách vãng lai & khách thuê
    if (!isStaff) {
      const clientIp = extractClientIp(request);
      const turnstile = await verifyTurnstileToken({
        token: input.turnstileToken,
        remoteIp: clientIp,
      });
      if (!turnstile.ok) {
        return NextResponse.json(
          { error: "Xác minh bảo mật chưa hoàn tất. Vui lòng thử lại." },
          { status: 400 },
        );
      }

      if (clientIp !== "unknown") {
        const ipLimit = await consumeRateLimit({
          db: adminDb,
          scope: "viewing_cart_bookings_ip",
          identifier: clientIp,
          maxRequests: 10,
          windowMs: 10 * 60 * 1000,
        });
        if (!ipLimit.allowed) {
          return NextResponse.json(
            { error: "Bạn vừa gửi nhiều yêu cầu đặt lịch liên tiếp. Vui lòng thử lại sau ít phút." },
            { status: 429 },
          );
        }
      }

      const sortedTargets = Array.from(new Set(input.apartmentIds)).sort().join(",");
      const phoneTargetLimit = await consumeRateLimit({
        db: adminDb,
        scope: "viewing_cart_phone_target",
        identifier: `${normalizePhoneKey(input.phone)}:${sortedTargets}`,
        maxRequests: 1,
        windowMs: 5 * 60 * 1000,
      });
      if (!phoneTargetLimit.allowed) {
        return NextResponse.json(
          { error: "Bạn vừa gửi yêu cầu xem các căn hộ này rồi. Vui lòng đợi ít phút trước khi gửi lại." },
          { status: 429 },
        );
      }

      const check = await checkGuestBookingAntiAbuse({
        db: adminDb,
        request,
        phone: input.phone,
        uid,
        requestedApartmentIds: input.apartmentIds,
        honeypot: input.website,
        formOpenedAt: input.formOpenedAt,
      });

      if (!check.allowed) {
        if (check.silentDrop) {
          // Shadow-drop bot: trả 200 giả nhưng không lưu DB và không báo chuông
          return NextResponse.json({
            ok: true,
            id: input.requestId,
            groupBookingId: input.requestId,
            created: false,
            count: input.apartmentIds.length,
          });
        }
        return NextResponse.json(
          { error: check.reason || "Không thể gửi yêu cầu lúc này." },
          { status: check.status },
        );
      }
    }

    const uniqueIds = Array.from(new Set(input.apartmentIds)).slice(
      0,
      MAX_VIEWING_CART_ITEMS,
    );
    const aptRefs = uniqueIds.map((id) => adminDb.doc(`apartments/${id}`));
    const aptSnaps = await adminDb.getAll(...aptRefs);
    const hydratedApts = await hydrateApartmentsWithPrivateServer(aptSnaps);

    const validApartments: Apartment[] = hydratedApts.filter(
      (apt) => apt.submissionStatus === "published" && apt.status !== "rented",
    );

    if (validApartments.length === 0) {
      return NextResponse.json(
        {
          error:
            "Các căn hộ bạn chọn hiện đã cho thuê hoặc không còn khả dụng. Vui lòng chọn căn khác.",
        },
        { status: 409 },
      );
    }

    const normalizedPhone = normalizePhoneKey(input.phone);
    const origin = getPublicOriginFromRequest(request);
    const dateTime = `${input.slots[0].date}${input.slots[0].time ? `T${input.slots[0].time}` : ""}`;

    const publicCodes: string[] = [];
    const bookingEntries = validApartments.map((apt) => {
      const bookingDocId = `cart_${input.requestId.slice(0, 12)}_${apt.id}`;
      const rawPublicCode = getPublicListingCode(
        apt.id,
        typeof apt.publicNumber === "number" ? apt.publicNumber : null,
      );
      const readableCode =
        rawPublicCode && rawPublicCode !== "Chưa cấp mã"
          ? rawPublicCode
          : `HR-${apt.id.slice(0, 6).toUpperCase()}`;
      publicCodes.push(readableCode);

      const ownerAdminId = isAdmin ? uid : String(apt.ownerAdminId || "");
      const bookingNote = [
        validApartments.length > 1
          ? `[Giỏ xem nhà ${validApartments.length} căn]`
          : "[Giỏ xem nhà]",
        input.notes,
      ]
        .filter(Boolean)
        .join(" — ");

      const base = {
        apartmentId: apt.id,
        ...(ownerAdminId ? { ownerAdminId } : {}),
        apartmentCode: isStaff ? String(apt.sourceCode || readableCode) : readableCode,
        apartmentInternalCode: String(apt.sourceCode || apt.id),
        apartmentPublicNumber: apt.publicNumber || null,
        apartmentLink: `${origin}/apartments/${apt.id}`,
        dateTime,
        viewingPreferences: {
          mode: input.viewingMode,
          slots: input.slots,
          contactChannel: input.contactChannel,
          contactEmail: input.contactEmail,
          moveInDate: input.moveInDate,
        },
        notes: bookingNote,
        budget: input.budget,
        normalizedPhone,
        ...(input.attribution ? { attribution: input.attribution } : {}),
        groupBookingId: input.requestId,
        requestFingerprint: fingerprint,
        status: isAdmin ? "approved" : "pending",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      const payload: Record<string, unknown> = isCtv
        ? {
            ...base,
            ctvId: uid,
            ctvName: String(actor?.displayName || "Cộng tác viên"),
            ctvPhone: String(actor?.phoneNumber || "N/A"),
            address: String(apt.title || ""),
            clientName: input.name,
            clientPhone: input.phone,
            commissionSnapshot: String(apt.commission || ""),
          }
        : collectionName === "user_bookings"
          ? {
              ...base,
              ...(isAdmin
                ? { isExternal: true, createdByAdminId: uid }
                : { userId: uid }),
              name: input.name,
              phone: input.phone,
            }
          : {
              ...base,
              name: input.name,
              phone: input.phone,
            };

      return {
        docId: bookingDocId,
        ref: adminDb.doc(`${collectionName}/${bookingDocId}`),
        payload,
      };
    });

    // Gửi 1 thông báo gộp gọn gàng cho Admin & Giám đốc
    const staffSnap = isAdmin
      ? null
      : await adminDb
          .collection("users")
          .where("role", "in", ["admin", "director"])
          .get();

    const phoneMask = formatViewingPhone(normalizedPhone);
    const notificationWrites: Array<{
      ref: ReturnType<typeof adminDb.doc>;
      data: Record<string, unknown>;
    }> = [];

    staffSnap?.docs.forEach((member) => {
      notificationWrites.push({
        ref: adminDb.doc(`notifications/cart_${input.requestId}_${member.id}`),
        data: {
          recipientId: member.id,
          title: isCtv
            ? `CTV gửi lịch xem ${validApartments.length} căn từ Giỏ xem nhà`
            : `Khách đặt lịch xem ${validApartments.length} căn từ Giỏ xem nhà`,
          message: isCtv
            ? `CTV ${String(actor?.displayName || "Cộng tác viên")} gửi khách ${input.name} (${phoneMask}) xem ${publicCodes.join(", ")} vào ${dateTime}.`
            : `Khách ${input.name} (${phoneMask}) muốn xem ${publicCodes.join(", ")} vào ${dateTime}.`,
          type: "new_booking",
          link: `/${ADMIN_PATH}/bookings`,
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        },
      });
    });

    if (uid && !isStaff) {
      notificationWrites.push({
        ref: adminDb.doc(`notifications/cart_${input.requestId}_${uid}`),
        data: {
          recipientId: uid,
          title: `Đã nhận lịch xem ${validApartments.length} căn hộ`,
          message: `Yêu cầu xem ${publicCodes.join(", ")} đã được ghi nhận và đang chờ xác nhận.`,
          type: "new_booking",
          link: "/profile/bookings",
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        },
      });
    }

    const createdIds = bookingEntries.map((e) => e.docId);

    const txResult = await adminDb.runTransaction(async (tx) => {
      const [reqSnap, ...bookingSnaps] = await Promise.all([
        tx.get(reqRef),
        ...bookingEntries.map((entry) => tx.get(entry.ref)),
      ]);

      if (reqSnap.exists) {
        const prev = reqSnap.data() || {};
        if (prev.requestFingerprint !== fingerprint) {
          throw new CartBookingError(
            409,
            "Nội dung yêu cầu đã thay đổi. Hãy tải lại trang rồi gửi lại.",
          );
        }
        return {
          created: false,
          createdIds: Array.isArray(prev.createdIds) ? (prev.createdIds as string[]) : createdIds,
          count: Number(prev.count) || validApartments.length,
          codes: Array.isArray(prev.codes) ? (prev.codes as string[]) : publicCodes,
        };
      }

      for (const snap of bookingSnaps) {
        if (snap.exists) {
          if (snap.data()?.requestFingerprint !== fingerprint) {
            throw new CartBookingError(
              409,
              "Nội dung yêu cầu đã thay đổi. Hãy tải lại trang rồi gửi lại.",
            );
          }
          return {
            created: false,
            createdIds,
            count: validApartments.length,
            codes: publicCodes,
          };
        }
      }

      tx.create(reqRef, {
        requestFingerprint: fingerprint,
        collectionName,
        createdIds,
        count: validApartments.length,
        codes: publicCodes,
        ...(input.attribution ? { attribution: input.attribution } : {}),
        createdAt: FieldValue.serverTimestamp(),
      });

      for (const entry of bookingEntries) {
        tx.create(entry.ref, entry.payload);
      }

      for (const notif of notificationWrites) {
        tx.create(notif.ref, notif.data);
      }

      return {
        created: true,
        createdIds,
        count: validApartments.length,
        codes: publicCodes,
      };
    });

    if (txResult.created) {
      await notifyTelegramSafe(() =>
        notifyTelegramViewingCartBooking({
          source: isCtv ? "staff" : isAdmin ? "staff" : uid ? "user" : "guest",
          clientName: input.name,
          clientPhone: input.phone,
          slots: input.slots,
          viewingMode: input.viewingMode,
          contactChannel: input.contactChannel,
          contactEmail: input.contactEmail,
          moveInDate: input.moveInDate,
          budget: input.budget,
          notes: input.notes,
          apartments: validApartments.map((apt) =>
            buildApartmentRawInfo(apt.id, { ...apt }),
          ),
          attribution: input.attribution,
        }),
      );
    }

    return NextResponse.json({
      ok: true,
      id: input.requestId,
      groupBookingId: input.requestId,
      created: txResult.created,
      createdIds: txResult.createdIds,
      count: txResult.count,
      codes: txResult.codes,
    });
  } catch (error) {
    if (error instanceof CartBookingError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Thông tin đặt lịch không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/viewing-cart-bookings error:", error);
    return NextResponse.json(
      { error: "Không thể gửi yêu cầu đặt lịch. Vui lòng thử lại sau." },
      { status: 500 },
    );
  }
}
