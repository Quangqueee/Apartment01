import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { consumeRateLimit } from "@/lib/booking-anti-abuse";
import { authErrorResponse, requireActor } from "@/lib/server-auth";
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

function safeSecretEqual(
  candidate: string | null | undefined,
  expected: string | undefined,
): boolean {
  if (!candidate || !expected) return false;
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

function isAlreadyExistsError(error: unknown): boolean {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? (error as { code?: unknown }).code
      : undefined;
  const msg = error instanceof Error ? error.message : "";
  return (
    code === 6 ||
    code === "already-exists" ||
    msg.includes("ALREADY_EXISTS")
  );
}

export async function POST(request: NextRequest) {
  const response = await handlePOST(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization, x-internal-telegram-secret");
  }
  return response;
}

async function handlePOST(request: NextRequest) {
  try {
    const internalSecretHeader =
      request.headers.get("x-internal-telegram-secret")?.trim() || null;
    const internalSecretMatches =
      safeSecretEqual(
        internalSecretHeader,
        process.env.TELEGRAM_INTERNAL_SECRET?.trim(),
      ) ||
      safeSecretEqual(
        internalSecretHeader,
        process.env.TELEGRAM_CRON_SECRET?.trim(),
      );

    let uid = "";
    let isAdmin = false;
    let actorDisplayName = "Hệ thống";

    if (internalSecretMatches) {
      uid = request.headers.get("x-actor-uid")?.trim() || "internal";
      isAdmin = true;
    } else {
      const actor = await requireActor(request);
      uid = actor.uid;
      isAdmin = actor.role === "admin" || actor.role === "director";
      actorDisplayName = actor.displayName || actor.email || "Người dùng";

      const rateLimit = await consumeRateLimit({
        db: adminDb,
        scope: "telegram_event",
        identifier: actor.uid,
        maxRequests: 5,
        windowMs: 10 * 60 * 1000,
      });
      if (!rateLimit.allowed) {
        return NextResponse.json(
          { error: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút." },
          { status: 429 },
        );
      }
    }

    const input = eventSchema.parse(await request.json());

    let userData: Record<string, unknown> = {};
    if (uid && uid !== "internal") {
      const userSnap = await adminDb.doc(`users/${uid}`).get();
      if (!userSnap.exists) {
        return NextResponse.json({ ok: false }, { status: 404 });
      }
      userData = userSnap.data() || {};
      actorDisplayName = String(
        userData.displayName || userData.email || actorDisplayName,
      );
    }

    if (input.event === "ctv_register") {
      if (!uid || uid === "internal") {
        return NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 });
      }
      if (userData.requestStatus !== "pending") {
        return NextResponse.json({ ok: false, skipped: true });
      }
      try {
        await adminDb.doc(`telegram_event_dedup/${uid}_ctv_register`).create({
          uid,
          event: "ctv_register",
          createdAt: FieldValue.serverTimestamp(),
        });
      } catch (err) {
        if (isAlreadyExistsError(err)) {
          return NextResponse.json({ ok: true, deduplicated: true, skipped: true });
        }
        throw err;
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
      if (!uid || uid === "internal") {
        return NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 });
      }
      if (userData.landlordApprovalStatus !== "pending") {
        return NextResponse.json({ ok: false, skipped: true });
      }
      try {
        await adminDb.doc(`telegram_event_dedup/${uid}_partner_register`).create({
          uid,
          event: "partner_register",
          createdAt: FieldValue.serverTimestamp(),
        });
      } catch (err) {
        if (isAlreadyExistsError(err)) {
          return NextResponse.json({ ok: true, deduplicated: true, skipped: true });
        }
        throw err;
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
          createdByName: actorDisplayName || "Admin",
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
        actorName: actorDisplayName || "Người dùng",
        previousDateTime: input.previousDateTime,
        newDateTime: nextDateTime,
        note: String(booking.notes || ""),
      });
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
    }
    console.error("POST /api/telegram/event error:", error);
    return NextResponse.json({ error: "Lỗi xử lý sự kiện." }, { status: 500 });
  }
}
