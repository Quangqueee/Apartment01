import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import {
  authErrorResponse,
  requireAdmin,
  requireRole,
} from "@/lib/server-auth";
import {
  addMonthsIso,
  summarizeDealsRevenue,
  todayIsoVietnam,
  type DealRecord,
} from "@/lib/deals";
import {
  lookupApartmentRawInfo,
  notifyTelegramNewDeal,
  notifyTelegramSafe,
} from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const leadSourceEnum = z.enum([
  "facebook_ads",
  "google_ads",
  "tiktok_ads",
  "organic",
  "ctv",
  "zalo",
  "other",
]);

const installmentSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày đến hạn không hợp lệ."),
  landlordAmount: z.number().finite().nonnegative(),
  landlordStatus: z.enum(["pending", "received", "cancelled"]).default("pending"),
  landlordPaidAt: z.string().max(20).optional().default(""),
  ctvAmount: z.number().finite().nonnegative(),
  ctvStatus: z.enum(["unpaid", "paid", "na", "cancelled"]).default("unpaid"),
  ctvPaidAt: z.string().max(20).optional().default(""),
  note: z.string().trim().max(500).optional().default(""),
});

const createDealSchema = z.object({
  stage: z
    .enum([
      "viewing",
      "deposit",
      "signed",
      "collecting",
      "completed",
      "terminated",
      "cancelled",
    ])
    .default("signed"),
  apartmentId: z.string().trim().max(120).optional().default(""),
  apartmentCode: z.string().trim().max(100).optional().default(""),
  apartmentTitle: z.string().trim().min(2, "Vui lòng nhập tên / địa chỉ căn hộ.").max(250),
  district: z.string().trim().max(100).optional().default(""),
  landlordName: z.string().trim().max(100).optional().default(""),
  landlordPhone: z.string().trim().max(30).optional().default(""),
  clientName: z.string().trim().min(1, "Vui lòng nhập tên khách thuê.").max(100),
  clientPhone: z.string().trim().max(30).optional().default(""),
  ctvId: z.string().trim().max(120).optional().default(""),
  ctvName: z.string().trim().max(100).optional().default(""),
  ctvPhone: z.string().trim().max(30).optional().default(""),
  ctvBankName: z.string().trim().max(100).optional().default(""),
  ctvBankAccountName: z.string().trim().max(120).optional().default(""),
  ctvBankAccountNumber: z.string().trim().max(50).optional().default(""),
  monthlyRent: z.number().finite().nonnegative(),
  leaseStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Ngày bắt đầu HĐ không hợp lệ."),
  leaseMonths: z.number().int().min(1).max(120).default(12),
  leaseEndDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal(""))
    .optional()
    .default(""),
  paymentCycleMonths: z.number().int().min(1).max(24).default(3),
  totalLandlordCommission: z.number().finite().nonnegative(),
  ctvSplitPercent: z.number().finite().min(0).max(100).default(0),
  installments: z.array(installmentSchema).min(1, "Cần ít nhất 1 đợt thanh toán hoa hồng.").max(36, "Tối đa 36 đợt thanh toán."),
  renewalStatus: z.enum(["none", "contacted", "renewed", "ended"]).optional().default("none"),
  renewalNote: z.string().trim().max(1000).optional().default(""),
  leadSource: leadSourceEnum.optional(),
  utmCampaign: z.string().trim().max(150).optional().default(""),
  utmSource: z.string().trim().max(100).optional().default(""),
  utmMedium: z.string().trim().max(100).optional().default(""),
  sourceBookingId: z.string().trim().max(128).optional().default(""),
  sourceBookingCollection: z.string().trim().max(64).optional().default(""),
  notes: z.string().trim().max(2000).optional().default(""),
});

export async function GET(request: NextRequest) {
  const response = await handleGET(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleGET(request: NextRequest) {
  try {
    const actor = await requireRole(
      request,
      ["director", "admin", "agent", "collaborator"],
      "Bạn không có quyền xem dữ liệu deal & hoa hồng.",
    );

    const isAdmin = actor.role === "admin" || actor.role === "director";

    const { searchParams } = new URL(request.url);
    const monthFilter = (searchParams.get("month") || "").trim();

    const snap = isAdmin
      ? await adminDb.collection("deals").limit(500).get()
      : await adminDb
          .collection("deals")
          .where("ctvId", "==", actor.uid)
          .limit(200)
          .get();

    const allDeals = snap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }) as DealRecord)
      .sort((a, b) =>
        String(b.updatedAt || b.createdAt || "").localeCompare(
          String(a.updatedAt || a.createdAt || ""),
        ),
      );

    if (isAdmin) {
      const summary = summarizeDealsRevenue(allDeals, { monthFilter });
      return NextResponse.json({ deals: allDeals, summary });
    }

    // CTV chỉ nhìn thấy phần hoa hồng của chính mình (ẩn SĐT chủ nhà & tổng HH công ty thu)
    const sanitizedForCtv = allDeals.map((deal) => ({
      ...deal,
      landlordName: undefined,
      landlordPhone: undefined,
      totalLandlordCommission: 0,
      installments: (deal.installments || []).map((inst) => ({
        ...inst,
        landlordAmount: 0,
      })),
    }));

    const summary = summarizeDealsRevenue(sanitizedForCtv, { monthFilter });
    return NextResponse.json({ deals: sanitizedForCtv, summary });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET /api/deals error:", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách deal & hoa hồng." },
      { status: 500 },
    );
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
    const actor = await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới được tạo hợp đồng & lịch hoa hồng.",
    );

    const body = createDealSchema.parse(await request.json());
    const nowIso = new Date().toISOString();
    const code = `DL-${todayIsoVietnam().replace(/-/g, "").slice(2, 6)}-${randomBytes(2)
      .toString("hex")
      .toUpperCase()}`;

    const leaseEndDate =
      body.leaseEndDate || addMonthsIso(body.leaseStartDate, body.leaseMonths);

    const totalLandlordCommission = body.installments.reduce(
      (acc, i) =>
        acc +
        (i.landlordStatus === "cancelled"
          ? 0
          : Math.max(0, Math.round(i.landlordAmount))),
      0,
    );
    const totalCtvCommission = body.installments.reduce(
      (acc, i) =>
        acc +
        (i.ctvStatus === "na" || i.ctvStatus === "cancelled"
          ? 0
          : Math.max(0, Math.round(i.ctvAmount))),
      0,
    );

    const record: DealRecord = {
      id: code,
      code,
      stage: body.stage,
      apartmentId: body.apartmentId,
      apartmentCode: body.apartmentCode,
      apartmentTitle: body.apartmentTitle,
      district: body.district,
      landlordName: body.landlordName,
      landlordPhone: body.landlordPhone,
      clientName: body.clientName,
      clientPhone: body.clientPhone,
      ctvId: body.ctvId,
      ctvName: body.ctvName,
      ctvPhone: body.ctvPhone,
      ctvBankName: body.ctvBankName,
      ctvBankAccountName: body.ctvBankAccountName,
      ctvBankAccountNumber: body.ctvBankAccountNumber,
      monthlyRent: Math.round(body.monthlyRent),
      leaseStartDate: body.leaseStartDate,
      leaseMonths: body.leaseMonths,
      leaseEndDate,
      paymentCycleMonths: body.paymentCycleMonths,
      totalLandlordCommission:
        body.installments.length > 0
          ? totalLandlordCommission
          : Math.round(body.totalLandlordCommission),
      ctvSplitPercent: body.ctvSplitPercent,
      totalCtvCommission,
      installments: body.installments.map((inst) => ({
        ...inst,
        landlordAmount: Math.round(inst.landlordAmount),
        ctvAmount: Math.round(inst.ctvAmount),
      })),
      renewalStatus: body.renewalStatus,
      renewalNote: body.renewalNote,
      leadSource: body.leadSource || (body.ctvId || body.ctvName ? "ctv" : "organic"),
      ...(body.utmCampaign ? { utmCampaign: body.utmCampaign } : {}),
      ...(body.utmSource ? { utmSource: body.utmSource } : {}),
      ...(body.utmMedium ? { utmMedium: body.utmMedium } : {}),
      ...(body.sourceBookingId ? { sourceBookingId: body.sourceBookingId } : {}),
      ...(body.sourceBookingCollection
        ? { sourceBookingCollection: body.sourceBookingCollection }
        : {}),
      notes: body.notes,
      ownerAdminId: actor.uid,
      ownerAdminName: String(actor.displayName || "Admin"),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await adminDb.doc(`deals/${code}`).set(record);

    // Tự động lưu/cập nhật STK ngân hàng về hồ sơ CTV để lần sau tự điền sẵn
    if (
      body.ctvId &&
      (body.ctvBankName || body.ctvBankAccountName || body.ctvBankAccountNumber)
    ) {
      await adminDb
        .doc(`users/${body.ctvId}`)
        .set(
          {
            bankName: body.ctvBankName,
            bankAccountName: body.ctvBankAccountName,
            bankAccountNumber: body.ctvBankAccountNumber,
          },
          { merge: true },
        )
        .catch((err) => {
          console.warn(`POST /api/deals: failed to sync CTV bank info for ${body.ctvId}:`, err);
        });
    }

    await notifyTelegramSafe(async () => {
      const apartment = await lookupApartmentRawInfo(
        adminDb,
        record.apartmentId,
        record.apartmentCode,
      );
      return notifyTelegramNewDeal({ deal: record, apartment });
    });

    return NextResponse.json({ id: code, deal: record });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu hợp đồng không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/deals error:", error);
    return NextResponse.json(
      { error: "Không thể tạo deal. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}
