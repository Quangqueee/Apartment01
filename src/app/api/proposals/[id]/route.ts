import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import NodeCache from "node-cache";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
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
import { sanitizePublicPricingBreakdown } from "@/lib/public-fee-display";
import { ADMIN_PATH } from "@/lib/constants";
import { getPublicOriginFromRequest } from "@/lib/site";
import {
  formatViewingPhone,
  localViewingNow,
  validViewingPhone,
} from "@/lib/viewing-booking";
import {
  consumeRateLimit,
  extractClientIp,
  normalizePhoneKey,
} from "@/lib/booking-anti-abuse";
import { verifyTurnstileToken } from "@/lib/turnstile";
import {
  authErrorResponse,
  extractBearerToken,
  requireStaff,
  verifyIdTokenActor,
  type AuthenticatedActor,
} from "@/lib/server-auth";
import {
  attributionSchema,
  buildApartmentRawInfo,
  notifyTelegramProposalConfirmed,
  notifyTelegramSafe,
  type TelegramApartmentRawInfo,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Cache 60s giảm lượt Firestore read khi khách F5 hoặc nhiều người mở cùng link đề xuất CTV
const proposalReadCache = new NodeCache({ stdTTL: 60, checkperiod: 120, maxKeys: 500 });
const VIEW_COUNT_COOLDOWN_MS = 30 * 60 * 1000;

const CLIENT_SELECT_KEYS = new Set([
  "action",
  "clientSelectedIds",
  "clientName",
  "clientPhone",
  "viewingDate",
  "viewingTime",
  "viewingMode",
  "clientFeedback",
  "turnstileToken",
  "attribution",
]);

const STAFF_ONLY_KEYS = new Set([
  "title",
  "customerName",
  "note",
  "internalNote",
  "advisorName",
  "advisorPhone",
  "advisorZalo",
  "hideDetailedAddress",
  "apartmentIds",
  "workflowStatus",
]);

const STAFF_ROLES = new Set(["director", "admin", "agent", "collaborator"]);

function toMillisLike(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (value && typeof value === "object") {
    const obj = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof obj.toMillis === "function") return obj.toMillis();
    const sec = obj.seconds ?? obj._seconds;
    if (typeof sec === "number" && Number.isFinite(sec)) return sec * 1000;
  }
  return null;
}

async function incrementProposalViewIfDue(
  docRef: FirebaseFirestore.DocumentReference,
): Promise<boolean> {
  const nowMs = Date.now();
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists) return false;
    const data = snap.data() || {};
    if (data.status === "archived") return false;
    const lastMs = toMillisLike(data.lastViewCountedAt);
    if (lastMs !== null && nowMs - lastMs < VIEW_COUNT_COOLDOWN_MS) return false;
    tx.update(docRef, {
      viewCount: FieldValue.increment(1),
      lastViewCountedAt: nowMs,
    });
    return true;
  });
}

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
  turnstileToken: z.string().max(4096).optional().default(""),
  attribution: attributionSchema,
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

async function getOptionalVerifiedActor(
  request: NextRequest,
): Promise<AuthenticatedActor | null> {
  const bearer = request.headers.get("authorization");
  if (!bearer) return null;
  return verifyIdTokenActor(extractBearerToken(request));
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const response = await handleGET(request, context);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleGET(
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
        await incrementProposalViewIfDue(adminDb.doc(`proposals/${cleanId}`)).catch(
          (err) => {
            console.warn(`proposals/${cleanId} viewCount increment failed:`, err);
          },
        );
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
          : maskPublicAddressInText(
              sanitizePublicDetails(a.aiContent?.seoTitle || a.title || ""),
              a.district,
              a.address,
            ) || buildSafePublicLocation(a.title, a.district);

        const sourceHighlights = Array.isArray(a.aiContent?.highlights)
          ? a.aiContent.highlights.map((h: unknown) =>
              typeof h === "string"
                ? maskPublicAddressInText(h, a.district, a.address)
                : h,
            )
          : a.aiContent?.highlights;

        const rawHighlights = dedupeApartmentHighlights(sourceHighlights, {
          tags: Array.isArray(a.tags) ? a.tags : [],
          includeTagLabels: true,
          maxItems: 6,
        });

        const cleanDescription = maskPublicAddressInText(
          sanitizePublicDetails(
            stripSensitiveSeoText(a.aiContent?.description || a.details || ""),
          ),
          a.district,
          a.address,
        ).slice(0, 900);

        const enContent =
          a.aiContent?.en && typeof a.aiContent.en === "object"
            ? (a.aiContent.en as {
                seoTitle?: string;
                description?: string;
                highlights?: unknown;
              })
            : null;
        const cleanEnTitle = enContent?.seoTitle
          ? stripSensitiveSeoText(
              maskPublicAddressInText(enContent.seoTitle, a.district, a.address),
            )
          : "";
        const cleanEnHighlights = enContent?.highlights
          ? dedupeApartmentHighlights(
              Array.isArray(enContent.highlights)
                ? enContent.highlights.map((h: unknown) =>
                    typeof h === "string"
                      ? maskPublicAddressInText(h, a.district, a.address)
                      : h,
                  )
                : undefined,
              {
                tags: Array.isArray(a.tags) ? a.tags : [],
                includeTagLabels: false,
                maxItems: 6,
              },
            )
          : [];
        const cleanEnDescription = enContent?.description
          ? maskPublicAddressInText(
              sanitizePublicDetails(stripSensitiveSeoText(enContent.description)),
              a.district,
              a.address,
            ).slice(0, 900)
          : "";
        const safePricingBreakdown = sanitizePublicPricingBreakdown(
          a.pricingBreakdown,
        );

        // Tuyệt đối KHÔNG trả về sourceCode, address nội bộ, landlordPhoneNumber, contactPhone, commission, adminNotes, rawText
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
          ...(safePricingBreakdown ? { pricingBreakdown: safePricingBreakdown } : {}),
          deposit: String(a.deposit || ""),
          minimumLease: String(a.minimumLease || ""),
          status: String(a.status || "available"),
          availabilityCheckedAt: String(a.availabilityCheckedAt || ""),
          tags: Array.isArray(a.tags) ? a.tags : [],
          highlights: rawHighlights,
          cleanDescription,
          ...(cleanEnTitle || cleanEnDescription || cleanEnHighlights.length > 0
            ? {
                en: {
                  title: cleanEnTitle || safeLocation,
                  highlights: cleanEnHighlights,
                  cleanDescription: cleanEnDescription,
                },
              }
            : {}),
        });
      }
    }

    const viewIncremented = !isPreview
      ? await incrementProposalViewIfDue(docRef).catch((err) => {
          console.warn(`proposals/${cleanId} viewCount increment failed:`, err);
          return false;
        })
      : false;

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
        viewCount: Number(data.viewCount || 0) + (viewIncremented ? 1 : 0),
        createdAt: data.createdAt || null,
      },
      apartments,
    };

    proposalReadCache.set(cleanId, responsePayload);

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
  const response = await handlePATCH(request, context);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handlePATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await getOptionalVerifiedActor(request);
    const isStaff = Boolean(actor && STAFF_ROLES.has(actor.role));

    const rawBody: unknown = await request.json();
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Dữ liệu không hợp lệ." },
        { status: 400 },
      );
    }

    const rawRecord = rawBody as Record<string, unknown>;
    if (!isStaff) {
      const keys = Object.keys(rawRecord);
      const hasDisallowedKey = keys.some(
        (key) => STAFF_ONLY_KEYS.has(key) || !CLIENT_SELECT_KEYS.has(key),
      );
      if (rawRecord.action !== "select" || hasDisallowedKey) {
        return NextResponse.json(
          { error: "Bạn không có quyền chỉnh sửa giỏ đề xuất." },
          { status: 403 },
        );
      }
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

    if (rawRecord.action === "select") {
      if (existing.status === "archived") {
        return NextResponse.json(
          { error: "Link đề xuất này đã được lưu trữ, không thể gửi phản hồi." },
          { status: 400 },
        );
      }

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
      const selectionFingerprint = createHash("sha256")
        .update(
          JSON.stringify({
            clientSelectedIds: [...validSelection].sort(),
            clientName: effectiveCustomerName,
            clientPhone: normalizePhoneKey(parsed.clientPhone),
            viewingDate: effectiveDate,
            viewingTime: effectiveTime,
            viewingMode: parsed.viewingMode,
            clientFeedback: parsed.clientFeedback,
          }),
        )
        .digest("hex");

      // Tự động tạo lịch dẫn xem thực tế vào hệ thống (ctv_bookings / user_bookings)
      // dùng transaction + idempotency guard để không ghi đè booking đã confirmed khi retry
      const createdBookingIds: string[] = [];
      let newlyCreatedCount = 0;
      const pickedApartmentsRaw: TelegramApartmentRawInfo[] = [];
      const advisorName = String(existing.advisorName || "Cộng tác viên");

      const origin = getPublicOriginFromRequest(request);
      const advisorUid = String(existing.advisorUid || "");
      const advisorPhone = String(existing.advisorPhone || "N/A");
      const advisorRole = String(existing.advisorRole || "").toLowerCase();
      const isAdvisorAdmin =
        advisorRole === "admin" || advisorRole === "director";

      const targetBookingCollection = isAdvisorAdmin
        ? "user_bookings"
        : "ctv_bookings";
      const existingBookingSnaps = await adminDb.getAll(
        ...validSelection.map((aptId) =>
          adminDb.doc(`${targetBookingCollection}/proposal_${id}_${aptId}`),
        ),
      );
      const allBookingsAlreadyExist =
        existingBookingSnaps.length > 0 &&
        existingBookingSnaps.every((s) => s.exists);

      if (
        allBookingsAlreadyExist &&
        existing.lastSelectionFingerprint === selectionFingerprint
      ) {
        return NextResponse.json({
          ok: true,
          clientSelectedIds: validSelection,
          createdBookingIds: validSelection.map(
            (aptId) => `proposal_${id}_${aptId}`,
          ),
          created: false,
          clientRespondedAt: String(existing.clientRespondedAt || nowIso),
        });
      }

      if (!isStaff) {
        const clientIp = extractClientIp(request);
        const turnstile = await verifyTurnstileToken({
          token: parsed.turnstileToken,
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
            scope: "proposal_select_ip",
            identifier: `${clientIp}:${id}`,
            maxRequests: 10,
            windowMs: 10 * 60 * 1000,
          });
          if (!ipLimit.allowed) {
            return NextResponse.json(
              { error: "Bạn vừa thao tác quá nhanh. Vui lòng thử lại sau ít phút." },
              { status: 429 },
            );
          }
        }

        const phoneTargetLimit = await consumeRateLimit({
          db: adminDb,
          scope: "proposal_select_phone",
          identifier: `${normalizePhoneKey(parsed.clientPhone)}:${id}`,
          maxRequests: 1,
          windowMs: 5 * 60 * 1000,
        });
        if (!phoneTargetLimit.allowed) {
          return NextResponse.json(
            { error: "Bạn vừa gửi xác nhận xem bộ đề xuất này rồi. Vui lòng đợi ít phút trước khi gửi lại." },
            { status: 429 },
          );
        }
      }

      const [pickedSnaps, adminSnap] = await Promise.all([
        adminDb.getAll(
          ...validSelection.map((aptId) => adminDb.doc(`apartments/${aptId}`)),
        ),
        adminDb
          .collection("users")
          .where("role", "in", ["admin", "director"])
          .get(),
      ]);
      const hydratedPicked = await hydrateApartmentsWithPrivateServer(pickedSnaps);

      const pickedCodes: string[] = [];
      const bookingEntries: Array<{
        docId: string;
        ref: ReturnType<typeof adminDb.doc>;
        payload: Record<string, unknown>;
      }> = [];

      for (const apt of hydratedPicked) {
        pickedApartmentsRaw.push(buildApartmentRawInfo(apt.id, { ...apt }));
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
          ...(parsed.attribution ? { attribution: parsed.attribution } : {}),
          status: "pending",
          proposalId: id,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };

        const bookingRef = adminDb.doc(
          `${isAdvisorAdmin ? "user_bookings" : "ctv_bookings"}/${bookingDocId}`,
        );
        const payload: Record<string, unknown> = isAdvisorAdmin
          ? {
              ...commonFields,
              isExternal: true,
              createdByAdminId: advisorUid,
              name: effectiveCustomerName,
              phone: parsed.clientPhone,
              consultationPrice: "",
            }
          : {
              ...commonFields,
              ctvId: advisorUid || "manual_entry",
              ctvName: advisorName,
              ctvPhone: advisorPhone,
              address: String(apt.title || ""),
              clientName: effectiveCustomerName,
              clientPhone: parsed.clientPhone,
              consultationPrice: "",
              commissionSnapshot: apt.commission || "",
            };

        bookingEntries.push({ docId: bookingDocId, ref: bookingRef, payload });
        createdBookingIds.push(bookingDocId);
      }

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

      const notifEntries = Array.from(recipientEntries.entries()).map(
        ([recipientId, meta]) => {
          const isOwner = recipientId === advisorUid;
          return {
            ref: adminDb.doc(`notifications/proposal_select_${id}_${recipientId}`),
            data: {
              recipientId,
              title: isOwner
                ? `Khách ${effectiveCustomerName} đã đặt lịch xem ${pickedCodes.length} căn!`
                : `Lịch dẫn mới từ giỏ đề xuất (${advisorName})`,
              message: `Khách ${effectiveCustomerName} (${phonePreview}) muốn xem ${pickedCodes.join(", ")} vào ${timeLabel}${parsed.clientFeedback ? ` · "${parsed.clientFeedback.slice(0, 120)}"` : ""}.`,
              type: "new_booking",
              isRead: false,
              link: meta.isAdmin ? `/${ADMIN_PATH}/bookings` : "/profile/bookings",
              createdAt: FieldValue.serverTimestamp(),
            },
          };
        },
      );

      const txResult = await adminDb.runTransaction(async (tx) => {
        const [proposalSnap, bookingSnaps, notifSnaps] = await Promise.all([
          tx.get(docRef),
          Promise.all(bookingEntries.map((entry) => tx.get(entry.ref))),
          Promise.all(notifEntries.map((entry) => tx.get(entry.ref))),
        ]);

        if (!proposalSnap.exists) {
          return { archived: false, missing: true, createdCount: 0 };
        }
        const latestProposal = proposalSnap.data() || {};
        if (latestProposal.status === "archived") {
          return { archived: true, missing: false, createdCount: 0 };
        }

        let createdCount = 0;
        bookingEntries.forEach((entry, idx) => {
          if (!bookingSnaps[idx]?.exists) {
            tx.create(entry.ref, entry.payload);
            createdCount += 1;
          }
        });

        const currentWorkflow = String(latestProposal.workflowStatus || "");
        const nextWorkflowStatus = ["scheduled", "viewed", "closed"].includes(
          currentWorkflow,
        )
          ? currentWorkflow
          : "client_confirmed";

        tx.update(docRef, {
          clientSelectedIds: validSelection,
          clientFeedback: parsed.clientFeedback,
          clientPhone: parsed.clientPhone,
          clientNameConfirmed: effectiveCustomerName,
          clientViewingDate: effectiveDate,
          clientViewingTime: effectiveTime,
          clientViewingMode: parsed.viewingMode,
          clientRespondedAt: nowIso,
          lastSelectionFingerprint: selectionFingerprint,
          ...(parsed.attribution ? { attribution: parsed.attribution } : {}),
          workflowStatus: nextWorkflowStatus,
          updatedAt: nowIso,
        });

        if (createdCount > 0) {
          notifEntries.forEach((entry, idx) => {
            if (!notifSnaps[idx]?.exists) {
              tx.create(entry.ref, entry.data);
            }
          });
        }

        return { archived: false, missing: false, createdCount };
      });

      if (txResult.missing) {
        return NextResponse.json(
          { error: "Không tìm thấy bộ đề xuất." },
          { status: 404 },
        );
      }
      if (txResult.archived) {
        return NextResponse.json(
          { error: "Link đề xuất này đã được lưu trữ, không thể gửi phản hồi." },
          { status: 400 },
        );
      }

      newlyCreatedCount = txResult.createdCount;

      if (newlyCreatedCount > 0) {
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
            attribution: parsed.attribution,
          }),
        );
      }

      proposalReadCache.del(id);
      return NextResponse.json({
        ok: true,
        clientSelectedIds: validSelection,
        createdBookingIds,
        created: newlyCreatedCount > 0,
        clientRespondedAt: nowIso,
      });
    }

    if (!actor || !isStaff) {
      return NextResponse.json(
        { error: "Không có quyền chỉnh sửa giỏ đề xuất." },
        { status: 403 },
      );
    }
    if (existing.advisorUid !== actor.uid) {
      return NextResponse.json(
        { error: "Bạn chỉ có thể chỉnh sửa giỏ đề xuất do chính mình tạo." },
        { status: 403 },
      );
    }

    const parsed = staffUpdateSchema.parse(rawBody);
    if (existing.status === "archived" && parsed.action !== "activate") {
      return NextResponse.json(
        { error: "Link đề xuất đã được lưu trữ, không thể chỉnh sửa." },
        { status: 400 },
      );
    }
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
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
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
  const response = await handleDELETE(request, context);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleDELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireStaff(request);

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
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("DELETE /api/proposals/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể xóa link đề xuất." },
      { status: 500 },
    );
  }
}
