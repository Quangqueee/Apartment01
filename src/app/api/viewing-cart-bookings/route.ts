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
  normalizePhoneKey,
  recordGuestBookingAttempt,
} from "@/lib/booking-anti-abuse";
import { getPublicListingCode } from "@/lib/source-code";
import { ADMIN_PATH } from "@/lib/constants";
import { getPublicOriginFromRequest } from "@/lib/site";
import {
  buildApartmentRawInfo,
  notifyTelegramSafe,
  notifyTelegramViewingCartBooking,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_VIEWING_CART_ITEMS = 4;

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
});

export async function POST(request: NextRequest) {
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
    const role = String(actor?.role || "guest").toLowerCase();
    const isStaff = ["admin", "director", "collaborator", "agent"].includes(role);

    // Chống spam / khóa chờ xác nhận áp dụng cho khách vãng lai & khách thuê
    if (!isStaff) {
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
            groupBookingId: input.requestId,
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

    const validApartments = hydratedApts
      .filter((apt) => apt.submissionStatus === "published" && apt.status !== "rented")
      .map((apt) => ({ id: apt.id, data: apt as unknown as Record<string, unknown> }));

    if (validApartments.length === 0) {
      return NextResponse.json(
        {
          error:
            "Các căn hộ bạn chọn hiện đã cho thuê hoặc không còn khả dụng. Vui lòng chọn căn khác.",
        },
        { status: 409 },
      );
    }

    const collectionName = uid ? "user_bookings" : "guest_consultations";
    const normalizedPhone = normalizePhoneKey(input.phone);
    const origin = getPublicOriginFromRequest(request);
    const dateTime = `${input.slots[0].date}${input.slots[0].time ? `T${input.slots[0].time}` : ""}`;

    const batch = adminDb.batch();
    const publicCodes: string[] = [];
    const createdIds: string[] = [];

    for (const apt of validApartments) {
      const bookingDocId = `cart_${input.requestId.slice(0, 12)}_${apt.id}`;
      const rawPublicCode = getPublicListingCode(
        apt.id,
        typeof apt.data.publicNumber === "number" ? apt.data.publicNumber : null,
      );
      const readableCode =
        rawPublicCode && rawPublicCode !== "Chưa cấp mã"
          ? rawPublicCode
          : `HR-${apt.id.slice(0, 6).toUpperCase()}`;
      publicCodes.push(readableCode);

      const ownerAdminId = String(apt.data.ownerAdminId || "");
      const bookingNote = [
        validApartments.length > 1
          ? `[Giỏ xem nhà ${validApartments.length} căn]`
          : "[Giỏ xem nhà]",
        input.notes,
      ]
        .filter(Boolean)
        .join(" — ");

      const payload: Record<string, unknown> = {
        apartmentId: apt.id,
        ...(ownerAdminId ? { ownerAdminId } : {}),
        apartmentCode: readableCode,
        apartmentInternalCode: String(apt.data.sourceCode || apt.id),
        apartmentPublicNumber: apt.data.publicNumber || null,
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
        name: input.name,
        phone: normalizedPhone,
        ...(uid ? { userId: uid } : {}),
        groupBookingId: input.requestId,
        status: "pending",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      batch.set(adminDb.doc(`${collectionName}/${bookingDocId}`), payload);
      createdIds.push(bookingDocId);
    }

    // Gửi 1 thông báo gộp gọn gàng cho Admin & Giám đốc
    const staffSnap = await adminDb
      .collection("users")
      .where("role", "in", ["admin", "director"])
      .get();

    const phoneMask = formatViewingPhone(normalizedPhone);
    staffSnap.docs.forEach((member) => {
      const notifRef = adminDb.doc(
        `notifications/cart_${input.requestId}_${member.id}`,
      );
      batch.set(notifRef, {
        recipientId: member.id,
        title: `Khách đặt lịch xem ${validApartments.length} căn từ Giỏ xem nhà`,
        message: `Khách ${input.name} (${phoneMask}) muốn xem ${publicCodes.join(", ")} vào ${dateTime}.`,
        type: "new_booking",
        link: `/${ADMIN_PATH}/bookings`,
        isRead: false,
        createdAt: FieldValue.serverTimestamp(),
      });
    });

    if (uid && !isStaff) {
      batch.set(
        adminDb.doc(`notifications/cart_${input.requestId}_${uid}`),
        {
          recipientId: uid,
          title: `Đã nhận lịch xem ${validApartments.length} căn hộ`,
          message: `Yêu cầu xem ${publicCodes.join(", ")} đã được ghi nhận và đang chờ xác nhận.`,
          type: "new_booking",
          link: "/profile/bookings",
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        },
      );
    }

    await batch.commit();

    if (!isStaff) {
      await recordGuestBookingAttempt({ db: adminDb, request });
    }

    await notifyTelegramSafe(() =>
      notifyTelegramViewingCartBooking({
        source: isStaff ? "staff" : uid ? "user" : "guest",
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
          buildApartmentRawInfo(apt.id, apt.data),
        ),
      }),
    );

    return NextResponse.json({
      ok: true,
      groupBookingId: input.requestId,
      createdIds,
      count: validApartments.length,
      codes: publicCodes,
    });
  } catch (error) {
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
