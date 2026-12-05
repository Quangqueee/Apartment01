import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import {
  lookupApartmentRawInfo,
  notifyTelegramBookingChanged,
  notifyTelegramCtvApplication,
  notifyTelegramPartnerApplication,
  notifyTelegramSafe,
  notifyTelegramViewingBooking,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const eventSchema = z.discriminatedUnion("event", [
  z.object({ event: z.literal("ctv_register") }).strict(),
  z.object({ event: z.literal("partner_register") }).strict(),
  z
    .object({
      event: z.literal("booking_rescheduled"),
      collection: z.enum(["user_bookings", "ctv_bookings"]),
      bookingId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
      previousDateTime: z.string().trim().max(40).optional().default(""),
    })
    .strict(),
  z
    .object({
      event: z.literal("manual_booking_created"),
      collection: z.enum(["user_bookings", "ctv_bookings"]),
      bookingId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
    })
    .strict(),
]);

export async function POST(request: NextRequest) {
  try {
    const bearer = request.headers.get("authorization");
    if (!bearer?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 });
    }
    let uid: string;
    try {
      uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
    } catch {
      return NextResponse.json(
        { error: "Phiên đăng nhập không hợp lệ." },
        { status: 401 },
      );
    }

    const input = eventSchema.parse(await request.json());
    const userSnap = await adminDb.doc(`users/${uid}`).get();
    if (!userSnap.exists) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }
    const userData = userSnap.data() || {};
    const role = String(userData.role || "").toLowerCase();
    const isAdmin = role === "admin" || role === "director";

    if (input.event === "ctv_register") {
      if (userData.requestStatus !== "pending") {
        return NextResponse.json({ ok: false, skipped: true });
      }
      await notifyTelegramSafe(() =>
        notifyTelegramCtvApplication({
          displayName: String(userData.displayName || userData.email || "Thành viên"),
          email: String(userData.email || ""),
          phoneNumber: String(userData.phoneNumber || "Chưa có"),
          dob: String(userData.dob || ""),
          gender: String(userData.gender || ""),
          introduction: String(userData.ctvIntroduction || ""),
        }),
      );
      return NextResponse.json({ ok: true });
    }

    if (input.event === "partner_register") {
      if (userData.landlordApprovalStatus !== "pending") {
        return NextResponse.json({ ok: false, skipped: true });
      }
      const reqData = (userData.landlordRequestData || {}) as Record<string, unknown>;
      await notifyTelegramSafe(() =>
        notifyTelegramPartnerApplication({
          displayName: String(
            reqData.displayName || userData.displayName || "Đối tác",
          ),
          email: String(userData.email || ""),
          phoneNumber: String(
            reqData.phoneNumber || userData.phoneNumber || "Chưa có",
          ),
          district: String(reqData.district || "Hà Nội"),
          message: String(reqData.message || ""),
        }),
      );
      return NextResponse.json({ ok: true });
    }

    if (input.event === "manual_booking_created") {
      if (!isAdmin) {
        return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
      }
      const bookingSnap = await adminDb
        .doc(`${input.collection}/${input.bookingId}`)
        .get();
      if (!bookingSnap.exists) {
        return NextResponse.json({ ok: false }, { status: 404 });
      }
      const booking = bookingSnap.data() || {};
      const aptCode = String(booking.apartmentCode || "").trim();
      const rawDt = String(booking.dateTime || "").trim();
      const [datePart = "", timePart = ""] = rawDt.split("T");

      await notifyTelegramSafe(async () => {
        const lookedUp = await lookupApartmentRawInfo(
          adminDb,
          String(booking.apartmentId || ""),
          aptCode,
        );
        return notifyTelegramViewingBooking({
          source: "manual",
          apartment: lookedUp || {
            sourceCode: aptCode || "Chưa nhập mã",
          },
          clientName: String(booking.clientName || booking.name || "Khách hàng"),
          clientPhone: String(booking.clientPhone || booking.phone || "N/A"),
          ctvName:
            input.collection === "ctv_bookings"
              ? String(booking.ctvName || "")
              : undefined,
          ctvPhone:
            input.collection === "ctv_bookings"
              ? String(booking.ctvPhone || "")
              : undefined,
          createdByName: String(userData.displayName || userData.email || "Admin"),
          slots: datePart ? [{ date: datePart, time: timePart }] : [],
          budget: String(booking.budget || ""),
          quotedPrice: String(booking.consultationPrice || ""),
          notes: String(booking.notes || ""),
        });
      });

      return NextResponse.json({ ok: true });
    }

    // booking_rescheduled
    const bookingSnap = await adminDb
      .doc(`${input.collection}/${input.bookingId}`)
      .get();
    if (!bookingSnap.exists) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }
    const booking = bookingSnap.data() || {};
    const isOwner =
      input.collection === "ctv_bookings"
        ? booking.ctvId === uid
        : booking.userId === uid || booking.ownerAdminId === uid;
    if (!isAdmin && !isOwner) {
      return NextResponse.json({ error: "Không có quyền." }, { status: 403 });
    }

    const nextDateTime = String(booking.dateTime || "");
    if (!nextDateTime || nextDateTime === input.previousDateTime) {
      return NextResponse.json({ ok: true, skipped: true });
    }

    await notifyTelegramSafe(async () => {
      const apartment = await lookupApartmentRawInfo(
        adminDb,
        String(booking.apartmentId || ""),
        String(booking.apartmentInternalCode || booking.apartmentCode || ""),
      );
      return notifyTelegramBookingChanged({
        kind: "rescheduled",
        apartmentCode: String(
          booking.apartmentInternalCode ||
            booking.apartmentCode ||
            booking.apartmentId ||
            "N/A",
        ),
        apartment,
        clientName: String(booking.clientName || booking.name || "Khách hàng"),
        clientPhone: String(booking.clientPhone || booking.phone || ""),
        ctvName:
          input.collection === "ctv_bookings"
            ? String(booking.ctvName || "")
            : undefined,
        assignedAdminName: String(booking.assignedAdminName || ""),
        actorName: String(userData.displayName || userData.email || "Người dùng"),
        previousDateTime: input.previousDateTime,
        newDateTime: nextDateTime,
        note: String(booking.notes || ""),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
    }
    console.error("POST /api/telegram/event error:", error);
    return NextResponse.json({ error: "Lỗi xử lý sự kiện." }, { status: 500 });
  }
}
