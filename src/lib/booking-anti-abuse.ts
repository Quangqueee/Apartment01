import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { FieldValue, type Firestore } from "firebase-admin/firestore";

const FAKE_PHONE_PATTERNS = [
  /^0(\d)\1{8,10}$/, // 0999999999, 0000000000, 0111111111
  /^0?123456789\d?$/,
  /^0?987654321\d?$/,
  /^0?12345678\d?$/,
];

/**
 * Chuẩn hóa số điện thoại về dạng 10 số đầu 0 (nếu là +84 / 84) để đối chiếu chống spam.
 */
export function normalizePhoneKey(raw: string): string {
  let digits = String(raw || "").replace(/[^\d]/g, "");
  if (digits.startsWith("84") && digits.length >= 10 && digits.length <= 12) {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
}

/**
 * Kiểm tra SĐT có dấu hiệu số ảo / số lặp spam không.
 */
export function isSuspiciousFakePhone(raw: string): boolean {
  const normalized = normalizePhoneKey(raw);
  if (normalized.length < 9 || normalized.length > 15) return true;
  if (FAKE_PHONE_PATTERNS.some((re) => re.test(normalized))) return true;
  // Quá ít chữ số khác nhau (VD: 0900000009 -> chỉ 2 chữ số khác nhau)
  const uniqueDigits = new Set(normalized.split("")).size;
  if (uniqueDigits <= 2) return true;
  return false;
}

export function extractClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return (
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim() ||
    "unknown"
  );
}

export function hashKey(prefix: string, raw: string): string {
  return `${prefix}_${createHash("sha256").update(raw).digest("hex").slice(0, 24)}`;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export async function consumeRateLimit(params: {
  db: Firestore;
  scope: string;
  identifier: string;
  maxRequests: number;
  windowMs: number;
  nowMs?: number;
}): Promise<RateLimitResult> {
  const {
    db,
    scope,
    identifier,
    maxRequests,
    windowMs,
    nowMs = Date.now(),
  } = params;
  const bucketKey = createHash("sha256")
    .update(`${scope}:${identifier}`)
    .digest("hex");
  const ref = db.doc(`rate_limits/${bucketKey}`);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() || {} : {};
    const prevCount =
      typeof data.count === "number" && Number.isFinite(data.count)
        ? data.count
        : 0;
    const prevWindowStart =
      typeof data.windowStartMs === "number" && Number.isFinite(data.windowStartMs)
        ? data.windowStartMs
        : 0;

    if (!snap.exists || nowMs - prevWindowStart >= windowMs) {
      const expiresAt = new Date(nowMs + windowMs);
      tx.set(ref, {
        bucketKey,
        scope,
        count: 1,
        windowStartMs: nowMs,
        expiresAt,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        retryAfterSeconds: 0,
      };
    }

    if (prevCount >= maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((prevWindowStart + windowMs - nowMs) / 1000),
      );
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    const nextCount = prevCount + 1;
    tx.set(
      ref,
      {
        bucketKey,
        scope,
        count: nextCount,
        windowStartMs: prevWindowStart,
        expiresAt: new Date(prevWindowStart + windowMs),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - nextCount),
      retryAfterSeconds: 0,
    };
  });
}

export interface AntiAbuseCheckResult {
  allowed: boolean;
  status: number;
  reason?: string;
  silentDrop?: boolean;
}

export const MAX_PENDING_APARTMENTS_PER_GUEST = 4;

/**
 * Kiểm tra chống spam cho khách thuê:
 * 1. Honeypot & thời gian điền form tối thiểu (chống bot).
 * 2. Số điện thoại ảo / lặp ký tự.
 * 3. Hạn mức tối đa 4 căn đang chờ xác nhận (pending):
 *    - Nếu mới đặt 2 căn pending -> vẫn đặt tiếp được thêm tối đa 2 căn nữa!
 *    - Chặn đặt trùng căn hộ đã đang pending.
 *    - Chỉ khóa khi tổng số căn pending đạt đủ 4 căn (hoặc vượt 4 căn).
 * 4. Rate limit theo IP: tối đa 5 lượt/15 phút và 10 lượt/24 giờ.
 */
export async function checkGuestBookingAntiAbuse(params: {
  db: Firestore;
  request: NextRequest;
  phone: string;
  uid?: string;
  requestedApartmentIds?: string[];
  honeypot?: string;
  formOpenedAt?: number;
}): Promise<AntiAbuseCheckResult> {
  const {
    db,
    request,
    phone,
    uid,
    requestedApartmentIds = [],
    honeypot,
    formOpenedAt,
  } = params;

  // 1. Honeypot trap — bot tự điền trường ẩn -> báo thành công giả nhưng không lưu DB
  if (honeypot && honeypot.trim().length > 0) {
    return {
      allowed: false,
      status: 400,
      silentDrop: true,
      reason: "Yêu cầu không hợp lệ.",
    };
  }

  // 2. Minimum form interaction time (>= 1.5s) để chặn script bắn API liên thanh
  if (typeof formOpenedAt === "number" && formOpenedAt > 0) {
    const elapsedMs = Date.now() - formOpenedAt;
    if (elapsedMs >= 0 && elapsedMs < 1500) {
      return {
        allowed: false,
        status: 429,
        reason: "Thao tác quá nhanh. Vui lòng kiểm tra lại thông tin rồi gửi lại.",
      };
    }
  }

  // 3. Kiểm tra SĐT ảo
  if (isSuspiciousFakePhone(phone)) {
    return {
      allowed: false,
      status: 400,
      reason:
        "Số điện thoại không hợp lệ hoặc có dấu hiệu số ảo. Vui lòng nhập đúng số Zalo/điện thoại.",
    };
  }

  const normalizedPhone = normalizePhoneKey(phone);
  const phoneVariants = Array.from(
    new Set([
      phone.trim(),
      normalizedPhone,
      normalizedPhone.replace(/^0/, "+84"),
      normalizedPhone.replace(/^0/, "84"),
    ]),
  ).filter(Boolean);

  // 4. Đếm tổng số căn đang ở trạng thái `pending` của SĐT / tài khoản này
  const pendingDocsMap = new Map<string, string>(); // docKey -> apartmentId
  const pendingQueries: Promise<void>[] = [];

  if (normalizedPhone) {
    pendingQueries.push(
      db
        .collection("guest_consultations")
        .where("normalizedPhone", "==", normalizedPhone)
        .limit(20)
        .get()
        .then((snap) => {
          snap.docs.forEach((doc) => {
            const d = doc.data() || {};
            if (String(d.status || "").toLowerCase() === "pending") {
              pendingDocsMap.set(
                `guest:${doc.id}`,
                String(d.apartmentId || doc.id),
              );
            }
          });
        })
        .catch((err) => {
          console.warn("anti-abuse guest_consultations normalizedPhone query failed:", err);
        }),
    );
    pendingQueries.push(
      db
        .collection("user_bookings")
        .where("normalizedPhone", "==", normalizedPhone)
        .limit(20)
        .get()
        .then((snap) => {
          snap.docs.forEach((doc) => {
            const d = doc.data() || {};
            if (String(d.status || "").toLowerCase() === "pending") {
              pendingDocsMap.set(
                `user:${doc.id}`,
                String(d.apartmentId || doc.id),
              );
            }
          });
        })
        .catch((err) => {
          console.warn("anti-abuse user_bookings normalizedPhone query failed:", err);
        }),
    );
  }

  for (const variant of phoneVariants) {
    pendingQueries.push(
      db
        .collection("guest_consultations")
        .where("phone", "==", variant)
        .limit(20)
        .get()
        .then((snap) => {
          snap.docs.forEach((doc) => {
            const d = doc.data() || {};
            if (String(d.status || "").toLowerCase() === "pending") {
              pendingDocsMap.set(
                `guest:${doc.id}`,
                String(d.apartmentId || doc.id),
              );
            }
          });
        })
        .catch((err) => {
          console.warn("anti-abuse guest_consultations phone query failed:", err);
        }),
    );
    pendingQueries.push(
      db
        .collection("user_bookings")
        .where("phone", "==", variant)
        .limit(20)
        .get()
        .then((snap) => {
          snap.docs.forEach((doc) => {
            const d = doc.data() || {};
            if (String(d.status || "").toLowerCase() === "pending") {
              pendingDocsMap.set(
                `user:${doc.id}`,
                String(d.apartmentId || doc.id),
              );
            }
          });
        })
        .catch((err) => {
          console.warn("anti-abuse user_bookings phone query failed:", err);
        }),
    );
  }

  if (uid) {
    pendingQueries.push(
      db
        .collection("user_bookings")
        .where("userId", "==", uid)
        .limit(20)
        .get()
        .then((snap) => {
          snap.docs.forEach((doc) => {
            const d = doc.data() || {};
            if (String(d.status || "").toLowerCase() === "pending") {
              pendingDocsMap.set(
                `user:${doc.id}`,
                String(d.apartmentId || doc.id),
              );
            }
          });
        })
        .catch((err) => {
          console.warn("anti-abuse user_bookings uid query failed:", err);
        }),
    );
  }

  await Promise.all(pendingQueries);

  const pendingAptIds = new Set(pendingDocsMap.values());
  const currentPendingCount = pendingAptIds.size;
  const uniqueRequested = Array.from(new Set(requestedApartmentIds)).filter(
    Boolean,
  );
  const newRequestedCount =
    uniqueRequested.length > 0
      ? uniqueRequested.filter((id) => !pendingAptIds.has(id)).length
      : 1;

  if (uniqueRequested.length > 0 && newRequestedCount === 0) {
    return {
      allowed: false,
      status: 409,
      reason:
        "Căn hộ bạn chọn đã có trong lịch đang chờ xác nhận trước đó. Nhân viên sẽ sớm liên hệ với bạn.",
    };
  }

  const remainingSlots = Math.max(
    0,
    MAX_PENDING_APARTMENTS_PER_GUEST - currentPendingCount,
  );

  if (remainingSlots <= 0) {
    return {
      allowed: false,
      status: 429,
      reason: `Bạn đã có đủ ${MAX_PENDING_APARTMENTS_PER_GUEST} căn đang chờ xác nhận. Vui lòng đợi nhân viên xác nhận lịch cũ (hoặc gọi 081.2442.111) trước khi đặt thêm.`,
    };
  }

  if (newRequestedCount > remainingSlots) {
    return {
      allowed: false,
      status: 429,
      reason: `Bạn đang có ${currentPendingCount} căn chờ xác nhận nên chỉ có thể đặt thêm tối đa ${remainingSlots} căn nữa (tổng tối đa ${MAX_PENDING_APARTMENTS_PER_GUEST} căn chờ xác nhận).`,
    };
  }

  // 5. Sliding-window IP rate limit (chống đối thủ đổi nhiều SĐT ảo từ cùng mạng)
  const ip = extractClientIp(request);
  if (ip !== "unknown") {
    const now = Date.now();
    const bucketKey = createHash("sha256").update(`guest_ip:${ip}`).digest("hex");
    const guardRef = db.doc(`rate_limits/${bucketKey}`);
    try {
      const rateLimitResult = await db.runTransaction(async (tx) => {
        const snap = await tx.get(guardRef);
        const data = snap.exists ? snap.data() || {} : {};
        const timestamps: number[] = Array.isArray(data.timestamps)
          ? data.timestamps.filter(
              (t: unknown): t is number =>
                typeof t === "number" && now - t < 24 * 60 * 60 * 1000,
            )
          : [];

        const recent15m = timestamps.filter((t) => now - t < 15 * 60 * 1000);
        if (recent15m.length >= 5) {
          return {
            allowed: false as const,
            status: 429,
            reason:
              "Thiết bị của bạn vừa gửi nhiều yêu cầu đặt lịch liên tiếp. Vui lòng thử lại sau 15 phút hoặc gọi trực tiếp 081.2442.111.",
          };
        }
        if (timestamps.length >= 10) {
          return {
            allowed: false as const,
            status: 429,
            reason:
              "Bạn đã đạt giới hạn số lượt đặt lịch trong ngày. Vui lòng liên hệ hotline 081.2442.111 để được hỗ trợ ngay.",
          };
        }

        const nextTimestamps = [...timestamps, now].slice(-10);
        tx.set(
          guardRef,
          {
            bucketKey,
            scope: "guest_booking_ip",
            count: nextTimestamps.length,
            windowStartMs: nextTimestamps[0] ?? now,
            expiresAt: new Date(now + 24 * 60 * 60 * 1000),
            timestamps: nextTimestamps,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        return { allowed: true as const, status: 200 };
      });

      if (!rateLimitResult.allowed) {
        return rateLimitResult;
      }
    } catch (err) {
      console.warn("rate_limits transaction failed:", err);
    }
  }

  return { allowed: true, status: 200 };
}

export async function recordGuestBookingAttempt(params: {
  db: Firestore;
  request: NextRequest;
}) {
  const { db, request } = params;
  const ip = extractClientIp(request);
  if (ip === "unknown") return;

  const now = Date.now();
  const bucketKey = createHash("sha256").update(`guest_ip:${ip}`).digest("hex");
  const guardRef = db.doc(`rate_limits/${bucketKey}`);
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(guardRef);
      const existing: number[] =
        snap.exists && Array.isArray(snap.data()?.timestamps)
          ? snap
              .data()!
              .timestamps.filter(
                (t: unknown): t is number =>
                  typeof t === "number" && now - t < 24 * 60 * 60 * 1000,
              )
          : [];
      existing.push(now);
      const trimmed = existing.slice(-10);
      tx.set(
        guardRef,
        {
          bucketKey,
          scope: "guest_booking_ip",
          count: trimmed.length,
          windowStartMs: trimmed[0] ?? now,
          expiresAt: new Date(now + 24 * 60 * 60 * 1000),
          timestamps: trimmed,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    });
  } catch (err) {
    console.warn("recordGuestBookingAttempt transaction failed:", err);
  }
}
