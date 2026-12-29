import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { todayVietnamIso } from "@/lib/apartment-availability";
import {
  sanitizeContactDocId,
  type TelesaleCallLogItem,
  type TelesaleContactRecord,
  type TelesaleDisposition,
} from "@/lib/telesale";
import { requireTelesaleAdmin } from "@/lib/telesale-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const dispositionValues = [
  "uncalled",
  "answered_verified",
  "no_answer",
  "busy",
  "callback_scheduled",
  "zalo_sent",
  "wrong_number",
  "uncooperative",
] as const;

const requestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("log_call"),
    groupKey: z.string().trim().min(1).max(200),
    displayPhone: z.string().trim().max(150).optional().default(""),
    sourceCodes: z.array(z.string().trim().max(100)).max(100).optional().default([]),
    apartmentCount: z.number().int().min(0).max(5000).optional().default(0),
    disposition: z.enum(dispositionValues),
    note: z.string().trim().max(1500).optional(),
    nextCallbackAt: z.string().trim().max(60).nullable().optional(),
  }),
  z.object({
    mode: z.literal("save_note"),
    groupKey: z.string().trim().min(1).max(200),
    displayPhone: z.string().trim().max(150).optional().default(""),
    sourceCodes: z.array(z.string().trim().max(100)).max(100).optional().default([]),
    note: z.string().trim().max(1500),
  }),
  z.object({
    mode: z.literal("claim"),
    groupKey: z.string().trim().min(1).max(200),
    displayPhone: z.string().trim().max(150).optional().default(""),
    sourceCodes: z.array(z.string().trim().max(100)).max(100).optional().default([]),
  }),
  z.object({
    mode: z.literal("unclaim"),
    groupKey: z.string().trim().min(1).max(200),
  }),
  z.object({
    mode: z.literal("update_target"),
    dailyTarget: z.number().int().min(1).max(1000),
  }),
]);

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
    const auth = await requireTelesaleAdmin(request);
    if ("error" in auth) return auth.error;

    const rawBody: unknown = await request.json();
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Dữ liệu không hợp lệ." },
        { status: 400 },
      );
    }
    const rawRecord = rawBody as Record<string, unknown>;
    const body = requestSchema.parse({
      ...rawRecord,
      mode:
        typeof rawRecord.mode === "string" && rawRecord.mode
          ? rawRecord.mode
          : "log_call",
    });

    const nowIso = new Date().toISOString();
    const today = todayVietnamIso();

    if (body.mode === "update_target") {
      await adminDb.doc("telesale_settings/default").set(
        {
          dailyTarget: body.dailyTarget,
          updatedAt: nowIso,
          updatedByUid: auth.uid,
          updatedByName: auth.displayName,
        },
        { merge: true },
      );
      return NextResponse.json({ ok: true, dailyTarget: body.dailyTarget });
    }

    const contactRef = adminDb.doc(
      `telesale_contacts/${sanitizeContactDocId(body.groupKey)}`,
    );

    if (body.mode === "unclaim") {
      const updated = await adminDb.runTransaction(async (tx) => {
        const existingSnap = await tx.get(contactRef);
        const existing = (existingSnap.data() || {}) as Partial<TelesaleContactRecord>;
        tx.set(
          contactRef,
          {
            groupKey: body.groupKey,
            claimedByUid: null,
            claimedByName: null,
            claimedDate: null,
            updatedAt: nowIso,
          },
          { merge: true },
        );
        const nextContact: TelesaleContactRecord = {
          groupKey: body.groupKey,
          displayPhone: String(existing.displayPhone || ""),
          sourceCodes: Array.isArray(existing.sourceCodes) ? existing.sourceCodes : [],
          lastDisposition: (existing.lastDisposition || "uncalled") as TelesaleDisposition,
          lastCalledAt: existing.lastCalledAt || null,
          lastCalledDate: existing.lastCalledDate || null,
          lastCalledByUid: existing.lastCalledByUid || null,
          lastCalledByName: existing.lastCalledByName || null,
          nextCallbackAt: existing.nextCallbackAt || null,
          note: String(existing.note || ""),
          totalCalls: Number(existing.totalCalls) || 0,
          noAnswerStreak: Number(existing.noAnswerStreak) || 0,
          claimedByUid: null,
          claimedByName: null,
          claimedDate: null,
          updatedAt: nowIso,
        };
        return nextContact;
      });
      return NextResponse.json({ ok: true, contact: updated });
    }

    if (body.mode === "claim") {
      const nextContact = await adminDb.runTransaction(async (tx) => {
        const existingSnap = await tx.get(contactRef);
        const existing = (existingSnap.data() || {}) as Partial<TelesaleContactRecord>;
        const updated: TelesaleContactRecord = {
          groupKey: body.groupKey,
          displayPhone: body.displayPhone || String(existing.displayPhone || ""),
          sourceCodes:
            body.sourceCodes.length > 0
              ? body.sourceCodes
              : Array.isArray(existing.sourceCodes)
                ? existing.sourceCodes
                : [],
          lastDisposition: (existing.lastDisposition || "uncalled") as TelesaleDisposition,
          lastCalledAt: existing.lastCalledAt || null,
          lastCalledDate: existing.lastCalledDate || null,
          lastCalledByUid: existing.lastCalledByUid || null,
          lastCalledByName: existing.lastCalledByName || null,
          nextCallbackAt: existing.nextCallbackAt || null,
          note: String(existing.note || ""),
          totalCalls: Number(existing.totalCalls) || 0,
          noAnswerStreak: Number(existing.noAnswerStreak) || 0,
          claimedByUid: auth.uid,
          claimedByName: auth.displayName,
          claimedDate: today,
          updatedAt: nowIso,
        };
        tx.set(contactRef, updated, { merge: true });
        return updated;
      });
      return NextResponse.json({ ok: true, contact: nextContact });
    }

    if (body.mode === "save_note") {
      const nextContact = await adminDb.runTransaction(async (tx) => {
        const existingSnap = await tx.get(contactRef);
        const existing = (existingSnap.data() || {}) as Partial<TelesaleContactRecord>;
        const updated: TelesaleContactRecord = {
          groupKey: body.groupKey,
          displayPhone: body.displayPhone || String(existing.displayPhone || ""),
          sourceCodes:
            body.sourceCodes.length > 0
              ? body.sourceCodes
              : Array.isArray(existing.sourceCodes)
                ? existing.sourceCodes
                : [],
          lastDisposition: (existing.lastDisposition || "uncalled") as TelesaleDisposition,
          lastCalledAt: existing.lastCalledAt || null,
          lastCalledDate: existing.lastCalledDate || null,
          lastCalledByUid: existing.lastCalledByUid || null,
          lastCalledByName: existing.lastCalledByName || null,
          nextCallbackAt: existing.nextCallbackAt || null,
          note: body.note,
          totalCalls: Number(existing.totalCalls) || 0,
          noAnswerStreak: Number(existing.noAnswerStreak) || 0,
          claimedByUid: existing.claimedByUid || null,
          claimedByName: existing.claimedByName || null,
          claimedDate: existing.claimedDate || null,
          updatedAt: nowIso,
        };
        tx.set(contactRef, updated, { merge: true });
        return updated;
      });
      return NextResponse.json({ ok: true, contact: nextContact });
    }

    // mode === "log_call"
    const { nextContact, logId, logData } = await adminDb.runTransaction(async (tx) => {
      const existingSnap = await tx.get(contactRef);
      const existing = (existingSnap.data() || {}) as Partial<TelesaleContactRecord>;
      const isMiss = body.disposition === "no_answer" || body.disposition === "busy";
      const nextStreak = isMiss ? (Number(existing.noAnswerStreak) || 0) + 1 : 0;
      const totalCalls = (Number(existing.totalCalls) || 0) + 1;
      const nextCallbackAt =
        body.disposition === "callback_scheduled"
          ? body.nextCallbackAt || null
          : null;
      const nextNote =
        typeof body.note === "string" ? body.note : String(existing.note || "");

      const updated: TelesaleContactRecord = {
        groupKey: body.groupKey,
        displayPhone: body.displayPhone || String(existing.displayPhone || ""),
        sourceCodes:
          body.sourceCodes.length > 0
            ? body.sourceCodes
            : Array.isArray(existing.sourceCodes)
              ? existing.sourceCodes
              : [],
        lastDisposition: body.disposition,
        lastCalledAt: nowIso,
        lastCalledDate: today,
        lastCalledByUid: auth.uid,
        lastCalledByName: auth.displayName,
        nextCallbackAt,
        note: nextNote,
        totalCalls,
        noAnswerStreak: nextStreak,
        claimedByUid: auth.uid,
        claimedByName: auth.displayName,
        claimedDate: today,
        updatedAt: nowIso,
      };

      const callLog: Omit<TelesaleCallLogItem, "id"> = {
        type: "call",
        groupKey: body.groupKey,
        displayPhone: updated.displayPhone,
        disposition: body.disposition,
        note: nextNote,
        nextCallbackAt,
        calledAt: nowIso,
        calledDate: today,
        actorUid: auth.uid,
        actorName: auth.displayName,
        apartmentCount: body.apartmentCount,
        statusChangesCount: 0,
      };

      const logRef = adminDb.collection("telesale_call_logs").doc();
      tx.set(contactRef, updated, { merge: true });
      tx.create(logRef, callLog);

      return { nextContact: updated, logId: logRef.id, logData: callLog };
    });

    return NextResponse.json({
      ok: true,
      contact: nextContact,
      log: { id: logId, ...logData },
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("[POST /api/telesale/call] Error:", error);
    return NextResponse.json(
      { error: "Không thể lưu lịch sử cuộc gọi." },
      { status: 500 },
    );
  }
}
