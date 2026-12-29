import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { getFullApartmentServer } from "@/lib/apartment-pii-server";
import { formatViewingPhone, validViewingDate, validViewingPhone, validateViewingSlots } from "@/lib/viewing-booking";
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
  notifyTelegramCustomRequestBooking,
  notifyTelegramSafe,
  notifyTelegramViewingBooking,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const text = (max: number) => z.string().trim().max(max);
const phone = z.string().trim().refine(validViewingPhone, "Số điện thoại không hợp lệ.");
const schema = z.object({
  requestId: z.string().uuid(),
  apartmentId: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().trim().min(2).max(80),
  phone,
  budget: text(200).default(""),
  notes: text(2000).default(""),
  quotedPrice: text(100).default(""),
  viewingMode: z.enum(["in_person", "video"]),
  contactChannel: z.enum(["zalo", "phone", "whatsapp", "telegram", "email"]),
  viewingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  viewingTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  viewingMethod: z.enum(["in_person", "video"]).optional(),
  contactMethod: z.enum(["zalo", "phone", "whatsapp", "telegram", "email"]).optional(),
  contactEmail: z.string().trim().email().max(120).or(z.literal("")).default(""),
  moveInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).default(""),
  slots: z.array(z.object({ date: z.string(), time: z.string() }).strict()).min(1).max(3),
  adminBookingType: z.enum(["external", "ctv"]).default("external"),
  ctvId: text(128).default(""),
  ctvName: text(80).default(""),
  ctvPhone: text(24).default(""),
  clientConsent: z.boolean().default(false),
  turnstileToken: z.string().max(4096).optional().default(""),
  attribution: attributionSchema,
}).strict();

class BookingError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const customRequestSchema = z.object({
  type: z.literal("custom_request"),
  requestId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  district: text(120).min(1, "Vui lòng chọn khu vực."),
  budgetRange: text(60).min(1, "Vui lòng chọn khoảng ngân sách."),
  moveInTimeframe: text(60).min(1, "Vui lòng chọn thời gian chuyển vào."),
  name: z.string().trim().min(2, "Vui lòng nhập họ tên.").max(80),
  phone,
  note: text(500).optional().default(""),
  turnstileToken: z.string().max(4096).optional().default(""),
  attribution: attributionSchema,
}).strict();

async function resolveBookingActor(request: NextRequest) {
  let uid = "";
  const bearer = request.headers.get("authorization");
  if (bearer) {
    if (!bearer.startsWith("Bearer ")) {
      throw new BookingError(401, "Phiên đăng nhập không hợp lệ.");
    }
    try {
      uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
    } catch {
      throw new BookingError(401, "Phiên đăng nhập không hợp lệ.");
    }
  }
  const actor = uid ? (await adminDb.doc(`users/${uid}`).get()).data() : null;
  if (uid && !actor) throw new BookingError(403, "Tài khoản chưa có hồ sơ.");
  if (actor?.disabled === true) throw new BookingError(403, "Tài khoản đã bị khóa.");
  const role = String(actor?.role || "guest");
  const isAdmin = role === "admin" || role === "director";
  const isCtvRole = role === "collaborator" || role === "agent";
  return { uid, actor, role, isAdmin, isCtvRole };
}

async function handleCustomRequest(request: NextRequest, rawBody: unknown) {
  const input = customRequestSchema.parse(rawBody);
  const { uid, actor, role, isAdmin, isCtvRole } = await resolveBookingActor(request);
  const collectionName = isCtvRole
    ? "ctv_bookings"
    : role === "user" || isAdmin
      ? "user_bookings"
      : "guest_consultations";

  const {
    turnstileToken: _turnstileToken,
    attribution: _attribution,
    ...fingerprintInput
  } = input;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ input: fingerprintInput, uid, collectionName }))
    .digest("hex");

  const ref = adminDb.doc(`${collectionName}/${input.requestId}`);
  const existing = await ref.get();
  if (existing.exists) {
    if (existing.data()?.requestFingerprint !== fingerprint) {
      throw new BookingError(
        409,
        "Nội dung yêu cầu đã thay đổi. Hãy tải lại trang rồi gửi lại.",
      );
    }
    return NextResponse.json({
      ok: true,
      id: ref.id,
      status: existing.data()?.status,
      created: false,
    });
  }

  const normalizedPhone = normalizePhoneKey(input.phone);
  if (!isAdmin && !isCtvRole) {
    const clientIp = extractClientIp(request);
    const turnstile = await verifyTurnstileToken({
      token: input.turnstileToken,
      remoteIp: clientIp,
    });
    if (!turnstile.ok) {
      throw new BookingError(
        400,
        "Xác minh bảo mật chưa hoàn tất. Vui lòng thử lại.",
      );
    }

    if (clientIp !== "unknown") {
      const ipLimit = await consumeRateLimit({
        db: adminDb,
        scope: "viewing_bookings_ip",
        identifier: clientIp,
        maxRequests: 10,
        windowMs: 10 * 60 * 1000,
      });
      if (!ipLimit.allowed) {
        throw new BookingError(
          429,
          "Bạn vừa gửi nhiều yêu cầu đặt lịch liên tiếp. Vui lòng thử lại sau ít phút.",
        );
      }
    }

    const districtKey = input.district.toLowerCase().replace(/\s+/g, " ").trim();
    const phoneDistrictLimit = await consumeRateLimit({
      db: adminDb,
      scope: "custom_request_phone",
      identifier: `${normalizedPhone}:${districtKey}`,
      maxRequests: 1,
      windowMs: 5 * 60 * 1000,
    });
    if (!phoneDistrictLimit.allowed) {
      throw new BookingError(
        429,
        "Bạn vừa gửi yêu cầu tìm phòng khu vực này rồi. Vui lòng đợi ít phút trước khi gửi lại.",
      );
    }

    const antiAbuse = await checkGuestBookingAntiAbuse({
      db: adminDb,
      request,
      phone: input.phone,
      uid,
      requestedApartmentIds: [],
    });
    if (!antiAbuse.allowed) {
      throw new BookingError(
        antiAbuse.status,
        antiAbuse.reason || "Không thể gửi yêu cầu lúc này.",
      );
    }
  }

  const composedNote = [
    `[Tìm phòng theo nhu cầu] Khu vực: ${input.district}`,
    `Ngân sách: ${input.budgetRange}`,
    `Chuyển vào: ${input.moveInTimeframe}`,
    input.note ? `Ghi chú: ${input.note}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const base = {
    type: "custom_request",
    requestType: "custom_request",
    apartmentId: "",
    apartmentCode: `Tìm phòng · ${input.district}`,
    apartmentTitle: `Nhờ tìm phòng · ${input.district}`,
    apartmentDistrict: input.district,
    district: input.district,
    budgetRange: input.budgetRange,
    budget: input.budgetRange,
    moveInTimeframe: input.moveInTimeframe,
    dateTime: "",
    notes: composedNote,
    normalizedPhone,
    ...(input.attribution ? { attribution: input.attribution } : {}),
    requestFingerprint: fingerprint,
    status: isAdmin ? "approved" : "pending",
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };

  const payload = isCtvRole
    ? {
        ...base,
        ctvId: uid,
        ctvName: actor?.displayName || "Cộng tác viên",
        ctvPhone: actor?.phoneNumber || "N/A",
        address: `Nhờ tìm phòng · ${input.district}`,
        clientName: input.name,
        clientPhone: input.phone,
      }
    : collectionName === "user_bookings"
      ? {
          ...base,
          ...(isAdmin ? { isExternal: true, createdByAdminId: uid } : { userId: uid }),
          name: input.name,
          phone: input.phone,
        }
      : { ...base, name: input.name, phone: input.phone };

  const staff = isAdmin
    ? []
    : (await adminDb.collection("users").where("role", "in", ["admin", "director"]).get()).docs;
  const notifications = staff.map((member) => ({
    id: member.id,
    title: "Yêu cầu tìm phòng theo nhu cầu mới",
    message: `Khách ${input.name} (${formatViewingPhone(input.phone)}) nhờ tìm phòng tại ${input.district} · ${input.budgetRange} (${input.moveInTimeframe}).`,
    link: `/${ADMIN_PATH}/bookings`,
  }));
  if (uid && !isAdmin) {
    notifications.push({
      id: uid,
      title: "Đã nhận yêu cầu tìm phòng",
      message: `Yêu cầu tìm phòng tại ${input.district} (${input.budgetRange}) đã được ghi nhận.`,
      link: "/profile/bookings",
    });
  }

  const created = await adminDb.runTransaction(async (tx) => {
    const previous = await tx.get(ref);
    if (previous.exists) {
      if (previous.data()?.requestFingerprint !== fingerprint) {
        throw new BookingError(
          409,
          "Nội dung yêu cầu đã thay đổi. Hãy tải lại trang rồi gửi lại.",
        );
      }
      return false;
    }
    tx.create(ref, payload);
    for (const notice of notifications) {
      tx.create(
        adminDb.doc(`notifications/custom_request_${collectionName}_${input.requestId}_${notice.id}`),
        {
          recipientId: notice.id,
          title: notice.title,
          message: notice.message,
          type: "new_booking",
          link: notice.link,
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        },
      );
    }
    return true;
  });

  if (created) {
    await notifyTelegramSafe(() =>
      notifyTelegramCustomRequestBooking({
        bookingId: ref.id,
        customerName: input.name,
        customerPhone: input.phone,
        district: input.district,
        budgetRange: input.budgetRange,
        moveInTimeframe: input.moveInTimeframe,
        note: input.note,
        attribution: input.attribution,
      }),
    );
  }

  return NextResponse.json({
    ok: true,
    id: ref.id,
    status: base.status,
    created,
  });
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
    const rawBody: unknown = await request.json();
    if (
      rawBody &&
      typeof rawBody === "object" &&
      !Array.isArray(rawBody) &&
      (rawBody as Record<string, unknown>).type === "custom_request"
    ) {
      return await handleCustomRequest(request, rawBody);
    }
    const input = schema.parse(rawBody);
    const slotError = validateViewingSlots(input.slots);
    if (slotError) throw new BookingError(400, slotError);
    if (input.contactChannel === "email" && !input.contactEmail) throw new BookingError(400, "Vui lòng nhập email liên hệ.");
    if (input.moveInDate && (input.moveInDate < input.slots[0].date.slice(0, 10) ||
      !validViewingDate(input.moveInDate))) {
      throw new BookingError(400, "Ngày dự kiến chuyển vào không hợp lệ.");
    }

    const { uid, actor, role, isAdmin } = await resolveBookingActor(request);
    const isCtv = role === "collaborator" || role === "agent" || (isAdmin && input.adminBookingType === "ctv");
    if (isCtv && !input.clientConsent && !isAdmin) throw new BookingError(400, "Vui lòng xác nhận khách đã đồng ý chia sẻ số liên hệ.");

    const collectionName = isCtv ? "ctv_bookings" : role === "user" || isAdmin ? "user_bookings" : "guest_consultations";
    const ref = adminDb.doc(`${collectionName}/${input.requestId}`);
    const {
      turnstileToken: _turnstileToken,
      attribution: _attribution,
      ...fingerprintInput
    } = input;
    const fingerprint = createHash("sha256").update(JSON.stringify({ input: fingerprintInput, uid, collectionName })).digest("hex");
    const existing = await ref.get();
    if (existing.exists) {
      if (existing.data()?.requestFingerprint !== fingerprint) throw new BookingError(409, "Nội dung yêu cầu đã thay đổi. Hãy tải lại trang rồi gửi lại.");
      return NextResponse.json({ id: ref.id, status: existing.data()?.status, created: false });
    }

    if (!isAdmin && !isCtv) {
      const clientIp = extractClientIp(request);
      const turnstile = await verifyTurnstileToken({
        token: input.turnstileToken,
        remoteIp: clientIp,
      });
      if (!turnstile.ok) {
        throw new BookingError(
          400,
          "Xác minh bảo mật chưa hoàn tất. Vui lòng thử lại.",
        );
      }

      if (clientIp !== "unknown") {
        const ipLimit = await consumeRateLimit({
          db: adminDb,
          scope: "viewing_bookings_ip",
          identifier: clientIp,
          maxRequests: 10,
          windowMs: 10 * 60 * 1000,
        });
        if (!ipLimit.allowed) {
          throw new BookingError(
            429,
            "Bạn vừa gửi nhiều yêu cầu đặt lịch liên tiếp. Vui lòng thử lại sau ít phút.",
          );
        }
      }

      const phoneTargetLimit = await consumeRateLimit({
        db: adminDb,
        scope: "viewing_phone_target",
        identifier: `${normalizePhoneKey(input.phone)}:${input.apartmentId}`,
        maxRequests: 1,
        windowMs: 5 * 60 * 1000,
      });
      if (!phoneTargetLimit.allowed) {
        throw new BookingError(
          429,
          "Bạn vừa gửi yêu cầu xem căn hộ này rồi. Vui lòng đợi ít phút trước khi gửi lại.",
        );
      }

      const antiAbuse = await checkGuestBookingAntiAbuse({
        db: adminDb,
        request,
        phone: input.phone,
        uid,
        requestedApartmentIds: [input.apartmentId],
      });
      if (!antiAbuse.allowed) {
        throw new BookingError(antiAbuse.status, antiAbuse.reason || "Không thể gửi yêu cầu lúc này.");
      }
    }

    const apartment = await getFullApartmentServer(input.apartmentId);
    if (!apartment || apartment.submissionStatus !== "published") {
      throw new BookingError(404, "Không tìm thấy căn hộ đang đăng.");
    }
    if (apartment.status === "rented") throw new BookingError(409, "Căn hộ này đã cho thuê. Vui lòng chọn căn khác.");

    if (isAdmin && isCtv && input.ctvId && input.ctvId !== "manual_entry") {
      const ctv = (await adminDb.doc(`users/${input.ctvId}`).get()).data();
      if (ctv?.role !== "collaborator" && ctv?.role !== "agent") {
        throw new BookingError(403, "Tài khoản được chọn không phải là CTV.");
      }
    }
    if (isAdmin && isCtv && !input.ctvName) throw new BookingError(400, "Vui lòng nhập tên CTV.");

    const ownerAdminId = isAdmin ? uid : apartment.ownerAdminId || "";
    const normalizedPhone = normalizePhoneKey(input.phone);
    const base = {
      apartmentId: input.apartmentId,
      ...(ownerAdminId ? { ownerAdminId } : {}),
      apartmentCode: isCtv || isAdmin ? apartment.sourceCode || input.apartmentId : getPublicListingCode(input.apartmentId, apartment.publicNumber),
      apartmentPublicNumber: apartment.publicNumber || null,
      apartmentLink: `${getPublicOriginFromRequest(request)}/apartments/${input.apartmentId}`,
      dateTime: `${input.slots[0].date}${input.slots[0].time ? `T${input.slots[0].time}` : ""}`,
      viewingDate: input.viewingDate || input.slots[0].date,
      viewingTime: input.viewingTime || input.slots[0].time,
      viewingMethod: input.viewingMethod || input.viewingMode,
      contactMethod: input.contactMethod || input.contactChannel,
      viewingPreferences: {
        mode: input.viewingMode,
        slots: input.slots,
        contactChannel: input.contactChannel,
        contactEmail: input.contactEmail,
        moveInDate: input.moveInDate,
      },
      notes: input.notes,
      budget: input.budget,
      normalizedPhone,
      ...(input.attribution ? { attribution: input.attribution } : {}),
      requestFingerprint: fingerprint,
      status: isAdmin ? "approved" : "pending",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    const payload = isCtv ? {
      ...base,
      ctvId: isAdmin ? input.ctvId || "manual_entry" : uid,
      ctvName: isAdmin ? input.ctvName : actor?.displayName || "Cộng tác viên",
      ctvPhone: isAdmin ? input.ctvPhone || "N/A" : actor?.phoneNumber || "N/A",
      address: apartment.title,
      clientName: input.name,
      clientPhone: input.phone,
      consultationPrice: input.quotedPrice,
      commissionSnapshot: apartment.commission || "",
      ...(isAdmin ? { createdByAdminId: uid } : {}),
    } : collectionName === "user_bookings" ? {
      ...base,
      ...(isAdmin ? { isExternal: true, createdByAdminId: uid } : { userId: uid }),
      name: input.name,
      phone: input.phone,
      ...(isAdmin ? { consultationPrice: input.quotedPrice } : {}),
    } : { ...base, name: input.name, phone: input.phone };

    const staff = isAdmin ? [] : (await adminDb.collection("users").where("role", "in", ["admin", "director"]).get()).docs;
    const notifications = staff.map(member => ({
      id: member.id,
      title: isCtv ? "Yêu cầu dẫn khách từ CTV" : "Yêu cầu xem nhà mới",
      message: `${isCtv ? `CTV ${actor?.displayName || "Cộng tác viên"} gửi khách` : `Khách ${input.name} (${formatViewingPhone(input.phone)}) muốn xem`} căn ${apartment.sourceCode || input.apartmentId}.`,
      link: `/${ADMIN_PATH}/bookings`,
    }));
    if (uid && !isAdmin) notifications.push({ id: uid, title: "Đã nhận yêu cầu xem nhà",
      message: "Yêu cầu xem nhà đã được ghi nhận. Nhân viên sẽ liên hệ xác nhận ngày giờ.", link: "/profile/bookings" });

    const created = await adminDb.runTransaction(async tx => {
      const previous = await tx.get(ref);
      if (previous.exists) {
        if (previous.data()?.requestFingerprint !== fingerprint) throw new BookingError(409, "Nội dung yêu cầu đã thay đổi. Hãy tải lại trang rồi gửi lại.");
        return false;
      }
      tx.create(ref, payload);
      for (const notice of notifications) tx.create(adminDb.doc(`notifications/viewing_${collectionName}_${input.requestId}_${notice.id}`), {
        recipientId: notice.id, title: notice.title, message: notice.message,
        type: "new_booking", link: notice.link, isRead: false, createdAt: FieldValue.serverTimestamp(),
      });
      return true;
    });
    if (created) {
      await notifyTelegramSafe(() =>
        notifyTelegramViewingBooking({
          source: isCtv ? "ctv" : isAdmin ? "admin" : role === "user" ? "user" : "guest",
          apartment: buildApartmentRawInfo(input.apartmentId, { ...apartment }),
          clientName: input.name,
          clientPhone: input.phone,
          ctvName: isCtv
            ? isAdmin
              ? input.ctvName
              : String(actor?.displayName || "Cộng tác viên")
            : undefined,
          ctvPhone: isCtv
            ? isAdmin
              ? input.ctvPhone
              : String(actor?.phoneNumber || "")
            : undefined,
          createdByName: isAdmin
            ? String(actor?.displayName || actor?.email || "Admin")
            : undefined,
          slots: input.slots,
          viewingMode: input.viewingMode,
          contactChannel: input.contactChannel,
          contactEmail: input.contactEmail,
          moveInDate: input.moveInDate,
          budget: input.budget,
          quotedPrice: input.quotedPrice,
          notes: input.notes,
          attribution: input.attribution,
        }),
      );
    }
    return NextResponse.json({ id: ref.id, status: base.status, created });
  } catch (error) {
    if (!(error instanceof BookingError) && !(error instanceof z.ZodError)) console.error("viewing-bookings API:", error);
    const status = error instanceof BookingError ? error.status : error instanceof z.ZodError ? 400 : 500;
    return NextResponse.json({ error: error instanceof BookingError ? error.message :
      status === 400 ? "Thông tin yêu cầu xem nhà không hợp lệ." : "Không thể gửi yêu cầu. Vui lòng thử lại." }, { status });
  }
}

const step2PatchSchema = z.object({
  requestId: z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  phone,
  type: z.enum(["viewing", "custom_request"]).optional().default("viewing"),
  viewingMode: z.enum(["in_person", "video"]).optional(),
  budget: text(200).optional(),
  moveInDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).optional(),
  notes: text(2000).optional(),
  district: text(120).optional(),
  budgetRange: text(60).optional(),
  moveInTimeframe: text(60).optional(),
  note: text(500).optional(),
}).strict();

export async function PATCH(request: NextRequest) {
  const response = await handlePATCH(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handlePATCH(request: NextRequest) {
  try {
    const rawBody: unknown = await request.json();
    const input = step2PatchSchema.parse(rawBody);
    const { role, isAdmin, isCtvRole } = await resolveBookingActor(request);
    const preferredCollection = isCtvRole
      ? "ctv_bookings"
      : role === "user" || isAdmin
        ? "user_bookings"
        : "guest_consultations";

    const candidateCollections = Array.from(
      new Set([preferredCollection, "guest_consultations", "user_bookings", "ctv_bookings"]),
    );

    let matchedRef: FirebaseFirestore.DocumentReference | null = null;
    let matchedData: FirebaseFirestore.DocumentData | null = null;
    for (const colName of candidateCollections) {
      const candidateRef = adminDb.doc(`${colName}/${input.requestId}`);
      const snap = await candidateRef.get();
      if (snap.exists) {
        matchedRef = candidateRef;
        matchedData = snap.data() || null;
        break;
      }
    }

    if (!matchedRef || !matchedData) {
      throw new BookingError(404, "Không tìm thấy yêu cầu đặt lịch cần bổ sung.");
    }

    const requestPhoneKey = normalizePhoneKey(input.phone);
    const storedPhoneKey =
      typeof matchedData.normalizedPhone === "string" && matchedData.normalizedPhone
        ? matchedData.normalizedPhone
        : normalizePhoneKey(String(matchedData.phone || matchedData.clientPhone || ""));
    if (!storedPhoneKey || storedPhoneKey !== requestPhoneKey) {
      throw new BookingError(403, "Không thể cập nhật yêu cầu này.");
    }
    if (matchedData.status && matchedData.status !== "pending") {
      return NextResponse.json({ ok: true, id: matchedRef.id, updated: false });
    }

    const patch: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
      step2Completed: true,
    };

    if (input.type === "custom_request" || matchedData.type === "custom_request") {
      const nextDistrict = input.district?.trim() || String(matchedData.district || "");
      const nextBudgetRange =
        input.budgetRange?.trim() || String(matchedData.budgetRange || "");
      const nextTimeframe =
        input.moveInTimeframe?.trim() || String(matchedData.moveInTimeframe || "");
      const nextNote = input.note?.trim() ?? "";

      if (nextDistrict) {
        patch.district = nextDistrict;
        patch.apartmentDistrict = nextDistrict;
        patch.apartmentCode = `Tìm phòng · ${nextDistrict}`;
        patch.apartmentTitle = `Nhờ tìm phòng · ${nextDistrict}`;
      }
      if (nextBudgetRange) {
        patch.budgetRange = nextBudgetRange;
        patch.budget = nextBudgetRange;
      }
      if (nextTimeframe) {
        patch.moveInTimeframe = nextTimeframe;
      }
      patch.notes = [
        nextDistrict ? `[Tìm phòng theo nhu cầu] Khu vực: ${nextDistrict}` : "",
        nextBudgetRange ? `Ngân sách: ${nextBudgetRange}` : "",
        nextTimeframe ? `Chuyển vào: ${nextTimeframe}` : "",
        nextNote ? `Ghi chú: ${nextNote}` : "",
      ]
        .filter(Boolean)
        .join(" · ");
    } else {
      if (input.viewingMode) {
        patch["viewingPreferences.mode"] = input.viewingMode;
      }
      if (input.budget !== undefined) {
        patch.budget = input.budget;
      }
      if (input.moveInDate !== undefined) {
        if (input.moveInDate && !validViewingDate(input.moveInDate)) {
          throw new BookingError(400, "Ngày dự kiến chuyển vào không hợp lệ.");
        }
        patch["viewingPreferences.moveInDate"] = input.moveInDate;
      }
      if (input.notes !== undefined) {
        patch.notes = input.notes;
      }
    }

    await matchedRef.update(patch);
    return NextResponse.json({ ok: true, id: matchedRef.id, updated: true });
  } catch (error) {
    if (!(error instanceof BookingError) && !(error instanceof z.ZodError)) {
      console.error("viewing-bookings PATCH API:", error);
    }
    const status =
      error instanceof BookingError ? error.status : error instanceof z.ZodError ? 400 : 500;
    return NextResponse.json(
      {
        error:
          error instanceof BookingError
            ? error.message
            : status === 400
              ? "Thông tin bổ sung chưa hợp lệ."
              : "Không thể lưu thông tin bổ sung. Vui lòng thử lại.",
      },
      { status },
    );
  }
}
