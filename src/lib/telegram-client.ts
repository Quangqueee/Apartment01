"use client";

import { auth } from "@/firebase";

export type ClientTelegramEventPayload =
  | { event: "ctv_register" }
  | { event: "partner_register" }
  | {
      event: "booking_rescheduled";
      collection: "user_bookings" | "ctv_bookings";
      bookingId: string;
      previousDateTime?: string;
    }
  | {
      event: "manual_booking_created";
      collection: "user_bookings" | "ctv_bookings";
      bookingId: string;
    };

/**
 * Gọi API nội bộ để server xác thực dữ liệu thật trên Firestore rồi mới bắn Telegram.
 * Không bao giờ throw để không ảnh hưởng thao tác người dùng.
 */
export async function triggerTelegramEvent(
  payload: ClientTelegramEventPayload,
): Promise<void> {
  try {
    const user = auth.currentUser;
    if (!user) return;
    const token = await user.getIdToken();
    await fetch("/api/telegram/event", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Fail-safe: không làm gián đoạn trải nghiệm người dùng
  }
}
