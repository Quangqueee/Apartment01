import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import {
  addMonthsIso,
  todayIsoVietnam,
  type CommissionInstallment,
  type DealRecord,
} from "@/lib/deals";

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

const stageEnum = z.enum([
  "viewing",
  "deposit",
  "signed",
  "collecting",
  "completed",
  "terminated",
  "cancelled",
]);

const installmentSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  landlordAmount: z.number().finite().nonnegative(),
  landlordStatus: z.enum(["pending", "received", "cancelled"]),
  landlordPaidAt: z.string().max(20).optional().default(""),
  ctvAmount: z.number().finite().nonnegative(),
  ctvStatus: z.enum(["unpaid", "paid", "na", "cancelled"]),
  ctvPaidAt: z.string().max(20).optional().default(""),
  note: z.string().trim().max(500).optional().default(""),
});

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("toggle_landlord"),
    installmentId: z.string().min(1),
    landlordStatus: z.enum(["pending", "received", "cancelled"]),
    paidAt: z.string().max(20).optional(),
  }),
  z.object({
    action: z.literal("toggle_ctv"),
    installmentId: z.string().min(1),
    ctvStatus: z.enum(["unpaid", "paid", "na", "cancelled"]),
    paidAt: z.string().max(20).optional(),
  }),
  z.object({
    action: z.literal("stop_remaining"),
    reason: z.string().trim().max(500).optional().default(""),
  }),
  z.object({
    action: z.literal("update_renewal"),
    renewalStatus: z.enum(["none", "contacted", "renewed", "ended"]),
    renewalNote: z.string().trim().max(1000).optional(),
  }),
  z.object({
    action: z.literal("update_stage"),
    stage: stageEnum,
  }),
  z.object({
    action: z.literal("update"),
    stage: stageEnum.optional(),
    apartmentId: z.string().trim().max(120).optional(),
    apartmentCode: z.string().trim().max(100).optional(),
    apartmentTitle: z.string().trim().min(2).max(250).optional(),
    district: z.string().trim().max(100).optional(),
    landlordName: z.string().trim().max(100).optional(),
    landlordPhone: z.string().trim().max(30).optional(),
    clientName: z.string().trim().min(1).max(100).optional(),
    clientPhone: z.string().trim().max(30).optional(),
    ctvId: z.string().trim().max(120).optional(),
    ctvName: z.string().trim().max(100).optional(),
    ctvPhone: z.string().trim().max(30).optional(),
    ctvBankName: z.string().trim().max(100).optional(),
    ctvBankAccountName: z.string().trim().max(120).optional(),
    ctvBankAccountNumber: z.string().trim().max(50).optional(),
    monthlyRent: z.number().finite().nonnegative().optional(),
    leaseStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    leaseMonths: z.number().int().min(1).max(120).optional(),
    leaseEndDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .or(z.literal(""))
      .optional(),
    paymentCycleMonths: z.number().int().min(1).max(24).optional(),
    totalLandlordCommission: z.number().finite().nonnegative().optional(),
    ctvSplitPercent: z.number().finite().min(0).max(100).optional(),
    installments: z.array(installmentSchema).min(1).max(36).optional(),
    renewalStatus: z.enum(["none", "contacted", "renewed", "ended"]).optional(),
    renewalNote: z.string().trim().max(1000).optional(),
    leadSource: leadSourceEnum.optional(),
    utmCampaign: z.string().trim().max(150).optional(),
    utmSource: z.string().trim().max(100).optional(),
    utmMedium: z.string().trim().max(100).optional(),
    sourceBookingId: z.string().trim().max(128).optional(),
    sourceBookingCollection: z.string().trim().max(64).optional(),
    notes: z.string().trim().max(2000).optional(),
  }),
]);

function autoDeriveStageFromInstallments(
  currentStage: DealRecord["stage"],
  installments: CommissionInstallment[],
): DealRecord["stage"] {
  if (currentStage === "cancelled" || currentStage === "terminated") {
    return currentStage;
  }
  if (installments.length === 0) return currentStage;
  const activeInstallments = installments.filter(
    (i) => i.landlordStatus !== "cancelled",
  );
  if (activeInstallments.length === 0) return "terminated";
  const allLandlordReceived = activeInstallments.every(
    (i) => i.landlordStatus === "received",
  );
  const allCtvDone = activeInstallments.every(
    (i) =>
      i.ctvStatus === "paid" ||
      i.ctvStatus === "na" ||
      i.ctvStatus === "cancelled" ||
      i.ctvAmount <= 0,
  );
  const anyReceived = activeInstallments.some(
    (i) => i.landlordStatus === "received",
  );

  if (allLandlordReceived && allCtvDone) return "completed";
  if (anyReceived && (currentStage === "signed" || currentStage === "deposit")) {
    return "collecting";
  }
  if (!allLandlordReceived && currentStage === "completed") {
    return "collecting";
  }
  return currentStage;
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
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới có quyền thao tác.");

    const { id } = await context.params;
    const docRef = adminDb.doc(`deals/${id}`);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy hợp đồng / deal này." },
        { status: 404 },
      );
    }

    const existing = { id: snap.id, ...snap.data() } as DealRecord;
    const parsed = patchSchema.parse(await request.json());
    const nowIso = new Date().toISOString();
    const today = todayIsoVietnam();

    if (parsed.action === "stop_remaining") {
      const nextInstallments = (existing.installments || []).map((inst) => {
        if (inst.landlordStatus === "received") return inst;
        return {
          ...inst,
          landlordStatus: "cancelled" as const,
          ctvStatus:
            inst.ctvStatus === "paid"
              ? ("paid" as const)
              : inst.ctvStatus === "na"
                ? ("na" as const)
                : ("cancelled" as const),
        };
      });

      const totalLandlordCommission = nextInstallments.reduce(
        (acc, i) =>
          acc + (i.landlordStatus === "cancelled" ? 0 : Math.round(i.landlordAmount)),
        0,
      );
      const totalCtvCommission = nextInstallments.reduce(
        (acc, i) =>
          acc +
          (i.ctvStatus === "na" || i.ctvStatus === "cancelled"
            ? 0
            : Math.round(i.ctvAmount)),
        0,
      );

      await docRef.update({
        installments: nextInstallments,
        stage: "terminated",
        renewalStatus: "ended",
        terminatedAt: today,
        terminationReason: parsed.reason || "Khách dừng thanh toán / thanh lý sớm",
        totalLandlordCommission,
        totalCtvCommission,
        updatedAt: nowIso,
      });

      return NextResponse.json({
        ok: true,
        installments: nextInstallments,
        stage: "terminated",
        terminatedAt: today,
        terminationReason: parsed.reason || "Khách dừng thanh toán / thanh lý sớm",
        totalLandlordCommission,
        totalCtvCommission,
      });
    }

    if (parsed.action === "toggle_landlord") {
      const nextInstallments = (existing.installments || []).map((inst) => {
        if (inst.id !== parsed.installmentId) return inst;
        const nextCtvStatus =
          parsed.landlordStatus === "cancelled" && inst.ctvStatus === "unpaid"
            ? ("cancelled" as const)
            : parsed.landlordStatus === "pending" && inst.ctvStatus === "cancelled"
              ? ("unpaid" as const)
              : inst.ctvStatus;
        return {
          ...inst,
          landlordStatus: parsed.landlordStatus,
          landlordPaidAt:
            parsed.landlordStatus === "received"
              ? parsed.paidAt || today
              : "",
          ctvStatus: nextCtvStatus,
        };
      });
      const nextStage = autoDeriveStageFromInstallments(
        existing.stage,
        nextInstallments,
      );
      const totalLandlordCommission = nextInstallments.reduce(
        (acc, i) =>
          acc + (i.landlordStatus === "cancelled" ? 0 : Math.round(i.landlordAmount)),
        0,
      );
      const totalCtvCommission = nextInstallments.reduce(
        (acc, i) =>
          acc +
          (i.ctvStatus === "na" || i.ctvStatus === "cancelled"
            ? 0
            : Math.round(i.ctvAmount)),
        0,
      );
      await docRef.update({
        installments: nextInstallments,
        stage: nextStage,
        totalLandlordCommission,
        totalCtvCommission,
        updatedAt: nowIso,
      });
      return NextResponse.json({
        ok: true,
        installments: nextInstallments,
        stage: nextStage,
        totalLandlordCommission,
        totalCtvCommission,
      });
    }

    if (parsed.action === "toggle_ctv") {
      const nextInstallments = (existing.installments || []).map((inst) =>
        inst.id === parsed.installmentId
          ? {
              ...inst,
              ctvStatus: parsed.ctvStatus,
              ctvPaidAt:
                parsed.ctvStatus === "paid" ? parsed.paidAt || today : "",
            }
          : inst,
      );
      const nextStage = autoDeriveStageFromInstallments(
        existing.stage,
        nextInstallments,
      );
      await docRef.update({
        installments: nextInstallments,
        stage: nextStage,
        updatedAt: nowIso,
      });
      return NextResponse.json({
        ok: true,
        installments: nextInstallments,
        stage: nextStage,
      });
    }

    if (parsed.action === "update_renewal") {
      await docRef.update({
        renewalStatus: parsed.renewalStatus,
        ...(parsed.renewalNote !== undefined
          ? { renewalNote: parsed.renewalNote }
          : {}),
        updatedAt: nowIso,
      });
      return NextResponse.json({ ok: true });
    }

    if (parsed.action === "update_stage") {
      await docRef.update({
        stage: parsed.stage,
        updatedAt: nowIso,
      });
      return NextResponse.json({ ok: true });
    }

    // Full edit
    const { action: _, ...fields } = parsed;
    const nextStart = fields.leaseStartDate ?? existing.leaseStartDate;
    const nextMonths = fields.leaseMonths ?? existing.leaseMonths;
    const nextEnd =
      fields.leaseEndDate !== undefined
        ? fields.leaseEndDate || addMonthsIso(nextStart, nextMonths)
        : existing.leaseEndDate;

    const nextInstallments = fields.installments
      ? fields.installments.map((inst) => ({
          ...inst,
          landlordAmount: Math.round(inst.landlordAmount),
          ctvAmount: Math.round(inst.ctvAmount),
        }))
      : existing.installments;

    const totalLandlordCommission = nextInstallments.reduce(
      (acc, i) =>
        acc +
        (i.landlordStatus === "cancelled"
          ? 0
          : Math.max(0, Math.round(i.landlordAmount))),
      0,
    );
    const totalCtvCommission = nextInstallments.reduce(
      (acc, i) =>
        acc +
        (i.ctvStatus === "na" || i.ctvStatus === "cancelled"
          ? 0
          : Math.max(0, Math.round(i.ctvAmount))),
      0,
    );

    const updatePayload: Record<string, unknown> = {
      ...fields,
      leaseEndDate: nextEnd,
      installments: nextInstallments,
      totalLandlordCommission,
      totalCtvCommission,
      updatedAt: nowIso,
    };

    if (fields.monthlyRent !== undefined) {
      updatePayload.monthlyRent = Math.round(fields.monthlyRent);
    }

    await docRef.update(updatePayload);

    const effectiveCtvId = fields.ctvId ?? existing.ctvId;
    if (
      effectiveCtvId &&
      (fields.ctvBankName || fields.ctvBankAccountName || fields.ctvBankAccountNumber)
    ) {
      await adminDb
        .doc(`users/${effectiveCtvId}`)
        .set(
          {
            ...(fields.ctvBankName !== undefined
              ? { bankName: fields.ctvBankName }
              : {}),
            ...(fields.ctvBankAccountName !== undefined
              ? { bankAccountName: fields.ctvBankAccountName }
              : {}),
            ...(fields.ctvBankAccountNumber !== undefined
              ? { bankAccountNumber: fields.ctvBankAccountNumber }
              : {}),
          },
          { merge: true },
        )
        .catch((err) => {
          console.warn(`PATCH /api/deals/${id}: failed to sync CTV bank info for ${effectiveCtvId}:`, err);
        });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu cập nhật không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("PATCH /api/deals/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật hợp đồng." },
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
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới có quyền thao tác.");

    const { id } = await context.params;
    const docRef = adminDb.doc(`deals/${id}`);
    const snap = await docRef.get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy hợp đồng." },
        { status: 404 },
      );
    }

    await docRef.delete();
    return NextResponse.json({ ok: true });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("DELETE /api/deals/[id] error:", error);
    return NextResponse.json(
      { error: "Không thể xóa hợp đồng." },
      { status: 500 },
    );
  }
}
