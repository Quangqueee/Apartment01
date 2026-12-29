import { createHash, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { getFullShortTermApartmentServer } from "@/lib/apartment-pii-server";
import {
  consumeRateLimit,
  extractClientIp,
  normalizePhoneKey,
} from "@/lib/booking-anti-abuse";
import { verifyTurnstileToken } from "@/lib/turnstile";
import { blockedStayDate, quoteStay, stayInterval, stayIntervalsOverlap, type StaySelection } from "@/lib/stay-pricing";
import {
  attributionSchema,
  notifyTelegramSafe,
  notifyTelegramStayBooking,
} from "@/lib/telegram-bot";
import type { ShortTermApartment } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const id = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    requestId: z.string().uuid().optional(),
    apartmentId: id,
    selection: z.discriminatedUnion("stayType", [
      z.object({ stayType: z.literal("nightly"), checkIn: date, checkOut: date }).strict(),
      z.object({ stayType: z.literal("hourly"), checkIn: date, startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), hours: z.number().int().min(2).max(12) }).strict(),
    ]),
    guestsCount: z.number().int().min(1).max(30),
    guestName: z.string().trim().min(2).max(80),
    guestPhone: z.string().trim().regex(/^[0-9+() \-]{8,20}$/),
    notes: z.string().trim().max(2000).default(""),
    turnstileToken: z.string().max(4096).optional().default(""),
    attribution: attributionSchema,
  }).strict(),
  z.object({ action: z.literal("confirm"), bookingId: id }).strict(),
]);

class StayError extends Error { constructor(public status: number, message: string) { super(message); } }
const localToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

function selectionOf(data: Record<string, unknown>): StaySelection {
  const checkIn = typeof data.checkIn === "string" ? data.checkIn : "";
  const checkOut = typeof data.checkOut === "string" ? data.checkOut : "";
  const checkInAt = typeof data.checkInAt === "string" ? data.checkInAt : "";
  if (data.bookingSchemaVersion === 2 && data.stayType === "hourly") {
    return {
      stayType: "hourly",
      checkIn,
      startTime: checkInAt.slice(11),
      hours: typeof data.hours === "number" ? data.hours : 0,
    };
  }
  return { stayType: "nightly", checkIn, checkOut };
}

function toQuoteInput(data: Record<string, unknown>): Pick<
  ShortTermApartment,
  "nightlyPrice" | "weeklyPrice" | "hourlyPrice" | "minNights" | "minHours"
> {
  return {
    nightlyPrice: Number(data.nightlyPrice) || 0,
    weeklyPrice: typeof data.weeklyPrice === "number" ? data.weeklyPrice : undefined,
    hourlyPrice: typeof data.hourlyPrice === "number" ? data.hourlyPrice : undefined,
    minNights: typeof data.minNights === "number" ? data.minNights : 1,
    minHours: typeof data.minHours === "number" ? data.minHours : undefined,
  };
}

function checkApartment(
  data: Pick<ShortTermApartment, "submissionStatus" | "status" | "maxGuests" | "blockedDates">,
  selection: StaySelection,
  guestsCount: number,
) {
  if (data.submissionStatus !== "published" || data.status === "rented") throw new StayError(409, "Căn hộ hiện không nhận đặt phòng.");
  if (guestsCount > (data.maxGuests || 0)) throw new StayError(400, "Số khách vượt quá sức chứa của căn hộ.");
  if (selection.checkIn < localToday()) throw new StayError(400, "Ngày nhận phòng đã qua.");
  if (blockedStayDate(selection, Array.isArray(data.blockedDates) ? data.blockedDates : [])) throw new StayError(409, "Khoảng thời gian này đã bị khóa trên lịch.");
}

function checkConflicts(
  rows: Array<{ id: string; data: Record<string, unknown> }>,
  apartment: { checkInTime?: string; checkOutTime?: string },
  proposed: Record<string, unknown>,
  excludeId?: string,
) {
  const wanted = stayInterval(proposed, apartment);
  if (!wanted || wanted.start >= wanted.end) throw new StayError(400, "Thời gian lưu trú không hợp lệ.");
  for (const row of rows) {
    if (row.id === excludeId) continue;
    const other = stayInterval(row.data, apartment);
    if (other && stayIntervalsOverlap(wanted, other)) throw new StayError(409, "Khung thời gian này đã có đơn được xác nhận.");
  }
}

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
    const bearer = request.headers.get("authorization");
    if (!bearer?.startsWith("Bearer ")) throw new StayError(401, "Vui lòng đăng nhập.");
    let uid: string;
    try { uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid; }
    catch { throw new StayError(401, "Phiên đăng nhập không hợp lệ."); }
    const input = schema.parse(await request.json());
    const actor = (await adminDb.doc(`users/${uid}`).get()).data();
    if (!actor) throw new StayError(403, "Tài khoản chưa có hồ sơ.");
    if (actor.disabled === true) throw new StayError(403, "Tài khoản đã bị khóa.");

    if (input.action === "create") {
      const {
        turnstileToken: _turnstileToken,
        attribution: _attribution,
        ...fingerprintInput
      } = input;
      const effectiveRequestId = input.requestId || randomUUID();
      const fingerprint = createHash("sha256")
        .update(JSON.stringify({ uid, input: fingerprintInput }))
        .digest("hex");

      const bookingRef = adminDb.doc(`stay_bookings/${effectiveRequestId}`);
      if (input.requestId) {
        const preExisting = await bookingRef.get();
        if (preExisting.exists) {
          const prev = preExisting.data() || {};
          if (prev.requestFingerprint !== fingerprint) {
            throw new StayError(
              409,
              "Nội dung đặt phòng đã thay đổi. Vui lòng tải lại trang rồi thử lại.",
            );
          }
          return NextResponse.json({
            id: preExisting.id,
            totalAmount: Number(prev.totalAmount) || 0,
            created: false,
          });
        }
      }

      const isAdminActor = ["admin", "director"].includes(String(actor.role || ""));
      if (!isAdminActor) {
        const clientIp = extractClientIp(request);
        const turnstile = await verifyTurnstileToken({
          token: input.turnstileToken,
          remoteIp: clientIp,
        });
        if (!turnstile.ok) {
          throw new StayError(
            400,
            "Xác minh bảo mật chưa hoàn tất. Vui lòng thử lại.",
          );
        }

        if (clientIp !== "unknown") {
          const ipLimit = await consumeRateLimit({
            db: adminDb,
            scope: "stay_bookings_ip",
            identifier: clientIp,
            maxRequests: 10,
            windowMs: 10 * 60 * 1000,
          });
          if (!ipLimit.allowed) {
            throw new StayError(
              429,
              "Bạn vừa gửi nhiều yêu cầu đặt phòng liên tiếp. Vui lòng thử lại sau ít phút.",
            );
          }
        }
      }

      const [apartment, commissionSnap] = await Promise.all([
        getFullShortTermApartmentServer(input.apartmentId),
        adminDb.doc(`short_term_commissions/${input.apartmentId}`).get(),
      ]);
      if (!apartment) throw new StayError(404, "Không tìm thấy căn hộ.");

      checkApartment(apartment, input.selection, input.guestsCount);
      const quote = quoteStay(apartment, input.selection);
      const start = input.selection.checkIn;
      if (start > new Date(Date.now() + 366 * 86_400_000).toISOString().slice(0, 10)) throw new StayError(400, "Chỉ nhận yêu cầu trong 12 tháng tới.");
      const proposed = {
        ...quote,
        bookingSchemaVersion: 2,
        stayType: input.selection.stayType,
        checkInAt: quote.checkInAt || `${quote.checkIn}T${apartment.checkInTime || "14:00"}`,
        checkOutAt: quote.checkOutAt || `${quote.checkOut}T${apartment.checkOutTime || "12:00"}`,
      };
      const localNow = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Bangkok", hour12: false }).replace(" ", "T");
      if (proposed.checkInAt <= localNow) throw new StayError(400, "Giờ nhận phòng đã qua.");

      const isCtvActor = actor.role === "collaborator" || actor.role === "agent";
      const commissionText = String(commissionSnap.data()?.commission || "");
      const activeQuery = adminDb
        .collection("stay_bookings")
        .where("apartmentId", "==", input.apartmentId)
        .where("status", "in", ["confirmed", "awaiting_payment"]);

      const preActiveSnap = await activeQuery.get();
      checkConflicts(
        preActiveSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
        apartment,
        proposed,
      );

      if (!isAdminActor) {
        const phoneTargetLimit = await consumeRateLimit({
          db: adminDb,
          scope: "stay_phone_target",
          identifier: `${normalizePhoneKey(input.guestPhone)}:${input.apartmentId}`,
          maxRequests: 1,
          windowMs: 5 * 60 * 1000,
        });
        if (!phoneTargetLimit.allowed) {
          throw new StayError(
            429,
            "Bạn vừa gửi yêu cầu đặt căn hộ này rồi. Vui lòng đợi ít phút trước khi gửi lại.",
          );
        }
      }

      const txResult = await adminDb.runTransaction(async (tx) => {
        const [existingSnap, activeSnap] = await Promise.all([
          tx.get(bookingRef),
          tx.get(activeQuery),
        ]);

        if (existingSnap.exists) {
          const prev = existingSnap.data() || {};
          if (prev.requestFingerprint !== fingerprint) {
            throw new StayError(409, "Nội dung đặt phòng đã thay đổi. Vui lòng tải lại trang rồi thử lại.");
          }
          return {
            id: bookingRef.id,
            totalAmount: Number(prev.totalAmount || quote.totalAmount),
            created: false,
          };
        }

        checkConflicts(
          activeSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
          apartment,
          proposed,
        );

        const bookingDoc: Record<string, unknown> = {
          apartmentId: input.apartmentId,
          apartmentTitle: apartment.title,
          apartmentCode: apartment.sourceCode || "",
          userId: uid,
          guestName: input.guestName,
          guestPhone: input.guestPhone,
          guestsCount: input.guestsCount,
          checkIn: quote.checkIn,
          checkOut: quote.checkOut,
          checkInAt: proposed.checkInAt,
          checkOutAt: proposed.checkOutAt,
          stayType: input.selection.stayType,
          nights: quote.nights,
          ...(input.selection.stayType === "hourly" && typeof quote.hours === "number"
            ? { hours: quote.hours }
            : {}),
          rateLabel: quote.rateLabel,
          bookingSchemaVersion: 2,
          nightlyPrice: apartment.nightlyPrice,
          totalAmount: quote.totalAmount,
          ctvId: isCtvActor ? uid : "",
          ctvName: isCtvActor ? String(actor.displayName || "CTV") : "",
          ...(isCtvActor && { commissionSnapshot: commissionText }),
          notes: input.notes,
          ...(input.attribution ? { attribution: input.attribution } : {}),
          requestFingerprint: fingerprint,
          status: "pending",
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };

        tx.create(bookingRef, bookingDoc);
        return { id: bookingRef.id, totalAmount: quote.totalAmount, created: true };
      });

      if (txResult.created) {
        await notifyTelegramSafe(() =>
          notifyTelegramStayBooking({
            bookingId: txResult.id,
            apartmentCode: String(apartment.sourceCode || ""),
            apartmentTitle: String(apartment.title || input.apartmentId),
            district: String(apartment.district || ""),
            address: String(apartment.address || ""),
            roomType: String(apartment.roomType || ""),
            area: Number.isFinite(Number(apartment.area)) ? Number(apartment.area) : undefined,
            nightlyPrice: Number.isFinite(Number(apartment.nightlyPrice))
              ? Number(apartment.nightlyPrice)
              : undefined,
            commission: commissionText,
            details: String(apartment.details || ""),
            guestName: input.guestName,
            guestPhone: input.guestPhone,
            guestsCount: input.guestsCount,
            stayType: input.selection.stayType,
            checkInAt: proposed.checkInAt,
            checkOutAt: proposed.checkOutAt,
            rateLabel: quote.rateLabel,
            totalAmount: quote.totalAmount,
            ctvName: isCtvActor ? String(actor.displayName || "CTV") : undefined,
            notes: input.notes,
            attribution: input.attribution,
          }),
        );
      }
      return NextResponse.json({
        id: txResult.id,
        totalAmount: txResult.totalAmount,
        created: txResult.created,
      });
    }

    if (!["admin", "director"].includes(actor.role)) throw new StayError(403, "Không có quyền xác nhận đơn.");
    const bookingRef = adminDb.doc(`stay_bookings/${input.bookingId}`);
    await adminDb.runTransaction(async tx => {
      const bookingSnap = await tx.get(bookingRef);
      if (!bookingSnap.exists || !["pending", "awaiting_payment"].includes(bookingSnap.data()?.status)) throw new StayError(409, "Đơn không còn ở trạng thái chờ.");
      const booking = bookingSnap.data()!;
      const apartmentRef = adminDb.doc(`short_term_apartments/${booking.apartmentId}`);
      const inventoryRef = adminDb.doc(`stay_inventory/${booking.apartmentId}`);
      const activeQuery = adminDb
        .collection("stay_bookings")
        .where("apartmentId", "==", booking.apartmentId)
        .where("status", "in", ["confirmed", "awaiting_payment"]);
      const [apartmentSnap, , active] = await Promise.all([
        tx.get(apartmentRef),
        tx.get(inventoryRef),
        tx.get(activeQuery),
      ]);
      if (!apartmentSnap.exists) throw new StayError(404, "Căn hộ đã bị xóa.");
      const apartmentData = apartmentSnap.data()!;
      const selection = selectionOf(booking);
      checkApartment(
        {
          submissionStatus: typeof apartmentData.submissionStatus === "string"
            ? (apartmentData.submissionStatus as ShortTermApartment["submissionStatus"])
            : undefined,
          status: apartmentData.status === "rented" ? "rented" : "available",
          maxGuests: Number(apartmentData.maxGuests) || 0,
          blockedDates: Array.isArray(apartmentData.blockedDates)
            ? (apartmentData.blockedDates as string[])
            : [],
        },
        selection,
        Number(booking.guestsCount) || 1,
      );
      if (booking.bookingSchemaVersion !== 2) {
        const currentQuote = quoteStay(toQuoteInput(apartmentData), selection);
        if (booking.totalAmount !== currentQuote.totalAmount || booking.nightlyPrice !== apartmentData.nightlyPrice) {
          throw new StayError(409, "Giá đơn cũ khác giá hiện tại. Vui lòng kiểm tra và tạo lại yêu cầu.");
        }
      }
      checkConflicts(
        active.docs.map(d => ({ id: d.id, data: d.data() })),
        {
          checkInTime: typeof apartmentData.checkInTime === "string" ? apartmentData.checkInTime : undefined,
          checkOutTime: typeof apartmentData.checkOutTime === "string" ? apartmentData.checkOutTime : undefined,
        },
        booking,
        input.bookingId,
      );
      tx.set(inventoryRef, { version: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.update(bookingRef, { status: "confirmed", updatedAt: FieldValue.serverTimestamp() });
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (!(error instanceof StayError) && !(error instanceof z.ZodError)) console.error("stay-bookings API:", error);
    const status = error instanceof StayError ? error.status : error instanceof z.ZodError ? 400 : 500;
    return NextResponse.json({ error: error instanceof StayError ? error.message : status === 400 ? "Thông tin đặt phòng không hợp lệ." : "Không thể xử lý đơn. Vui lòng thử lại." }, { status });
  }
}
