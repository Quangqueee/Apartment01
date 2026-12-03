import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { validateViewingSlots } from "@/lib/viewing-booking";
import { getReadableListingCode } from "@/lib/source-code";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  collection: z.enum(["user_bookings", "ctv_bookings", "guest_consultations"]),
  bookingId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  date: z.string(),
  time: z.string(),
  mode: z.enum(["in_person", "video"]),
}).strict();

class ConfirmError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function POST(request: NextRequest) {
  try {
    const bearer = request.headers.get("authorization");
    if (!bearer?.startsWith("Bearer ")) throw new ConfirmError(401, "Vui lòng đăng nhập.");
    let uid: string;
    try { uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid; }
    catch { throw new ConfirmError(401, "Phiên đăng nhập không hợp lệ."); }
    const input = schema.parse(await request.json());
    const slotError = validateViewingSlots([{ date: input.date, time: input.time }]);
    if (!input.time || slotError) throw new ConfirmError(400, slotError || "Cần chọn giờ xem cụ thể.");
    const actor = (await adminDb.doc(`users/${uid}`).get()).data();
    if (!actor || !["admin", "director"].includes(actor.role)) throw new ConfirmError(403, "Chỉ Admin hoặc Giám đốc được xác nhận lịch.");

    const ref = adminDb.doc(`${input.collection}/${input.bookingId}`);
    const dateTime = `${input.date}T${input.time}`;
    const result = await adminDb.runTransaction(async tx => {
      const snapshot = await tx.get(ref);
      if (!snapshot.exists) throw new ConfirmError(404, "Không tìm thấy yêu cầu xem nhà.");
      const booking = snapshot.data()!;
      if (["contacted", "failed"].includes(booking.status)) throw new ConfirmError(409, "Lịch đã đóng, không thể xác nhận lại.");
      if (booking.status === "confirmed" && booking.confirmedDateTime === dateTime && booking.confirmedMode === input.mode) {
        return { changed: false, responsibleName: booking.assignedAdminName || booking.confirmedByName || "Hanoi Residences" };
      }
      const responsibleName = booking.assignedAdminName || actor.displayName || "Hanoi Residences";
      tx.update(ref, {
        status: "confirmed", dateTime, confirmedDateTime: dateTime,
        confirmedMode: input.mode, confirmedByName: actor.displayName || "Hanoi Residences",
        confirmedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      });
      const recipientId = input.collection === "ctv_bookings" ? booking.ctvId : booking.userId;
      if (recipientId && recipientId !== "manual_entry") {
        const notificationId = `viewing_confirmed_${input.collection}_${input.bookingId}_${Date.now()}`;
        tx.create(adminDb.doc(`notifications/${notificationId}`), {
          recipientId, title: "Lịch xem nhà đã được xác nhận",
          message: `Lịch xem căn ${input.collection === "ctv_bookings" ? booking.apartmentCode || "" : getReadableListingCode(booking.apartmentCode) || ""}: ${input.date.split("-").reverse().join("/")} · ${input.time} (${input.mode === "video" ? "qua video" : "trực tiếp"}). Người phụ trách: ${responsibleName}.`,
          type: "status_update", link: "/profile/bookings", isRead: false, createdAt: FieldValue.serverTimestamp(),
        });
      }
      return { changed: true, responsibleName };
    });
    return NextResponse.json({ ...result, dateTime, mode: input.mode });
  } catch (error) {
    if (!(error instanceof ConfirmError) && !(error instanceof z.ZodError)) console.error("confirm viewing booking:", error);
    const status = error instanceof ConfirmError ? error.status : error instanceof z.ZodError ? 400 : 500;
    return NextResponse.json({ error: error instanceof ConfirmError ? error.message :
      status === 400 ? "Thông tin xác nhận không hợp lệ." : "Không thể xác nhận lịch. Vui lòng thử lại." }, { status });
  }
}
