import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/firebase/admin-init";
import { todayVietnamIso } from "@/lib/apartment-availability";
import {
  getDispositionMeta,
  type TelesaleCallLogItem,
  type TelesaleContactRecord,
  type TelesaleDailySummary,
  type TelesaleDisposition,
  type TelesalePartnerSuggestion,
  type TelesaleStaffSummary,
} from "@/lib/telesale";
import {
  getCachedTelesaleApartments,
  requireTelesaleAdmin,
} from "@/lib/telesale-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    const auth = await requireTelesaleAdmin(request);
    if ("error" in auth && auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const today = todayVietnamIso();
    const rawDate = (searchParams.get("date") || "").trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today;
    const forceRefresh = searchParams.get("refresh") === "1";

    const [apartments, contactsSnap, logsSnap, settingsSnap, remindersSnap] =
      await Promise.all([
        getCachedTelesaleApartments(forceRefresh),
        adminDb.collection("telesale_contacts").get(),
        adminDb
          .collection("telesale_call_logs")
          .where("calledDate", "==", date)
          .get(),
        adminDb.doc("telesale_settings/default").get(),
        adminDb
          .collection("partner_status_reminders")
          .where("reminderStatus", "==", "pending")
          .get(),
      ]);

    const nowMs = Date.now();
    const contacts: Record<string, TelesaleContactRecord> = {};
    let callbacksDueNow = 0;

    for (const doc of contactsSnap.docs) {
      const d = doc.data() || {};
      const groupKey = String(d.groupKey || doc.id);
      const nextCallbackAt = d.nextCallbackAt ? String(d.nextCallbackAt) : null;
      const lastDisposition = String(
        d.lastDisposition || "uncalled",
      ) as TelesaleDisposition;

      const record: TelesaleContactRecord = {
        groupKey,
        displayPhone: String(d.displayPhone || ""),
        sourceCodes: Array.isArray(d.sourceCodes) ? d.sourceCodes.map(String) : [],
        lastDisposition,
        lastCalledAt: d.lastCalledAt ? String(d.lastCalledAt) : null,
        lastCalledDate: d.lastCalledDate ? String(d.lastCalledDate) : null,
        lastCalledByUid: d.lastCalledByUid ? String(d.lastCalledByUid) : null,
        lastCalledByName: d.lastCalledByName ? String(d.lastCalledByName) : null,
        nextCallbackAt,
        note: String(d.note || ""),
        totalCalls: Number(d.totalCalls) || 0,
        noAnswerStreak: Number(d.noAnswerStreak) || 0,
        claimedByUid: d.claimedByUid ? String(d.claimedByUid) : null,
        claimedByName: d.claimedByName ? String(d.claimedByName) : null,
        claimedDate: d.claimedDate ? String(d.claimedDate) : null,
        updatedAt: String(d.updatedAt || ""),
      };

      contacts[groupKey] = record;

      if (lastDisposition === "callback_scheduled" && nextCallbackAt) {
        const cbMs = Date.parse(nextCallbackAt);
        if (Number.isFinite(cbMs) && cbMs <= nowMs) {
          callbacksDueNow += 1;
        }
      }
    }

    const todayLogs: TelesaleCallLogItem[] = logsSnap.docs
      .map((doc) => {
        const d = doc.data() || {};
        return {
          id: doc.id,
          type: d.type === "status_update" ? ("status_update" as const) : ("call" as const),
          groupKey: String(d.groupKey || ""),
          displayPhone: String(d.displayPhone || ""),
          disposition: String(d.disposition || "uncalled") as TelesaleDisposition,
          note: String(d.note || ""),
          nextCallbackAt: d.nextCallbackAt ? String(d.nextCallbackAt) : null,
          calledAt: String(d.calledAt || ""),
          calledDate: String(d.calledDate || date),
          actorUid: String(d.actorUid || ""),
          actorName: String(d.actorName || "Admin"),
          apartmentCount: Number(d.apartmentCount) || 0,
          statusChangesCount: Number(d.statusChangesCount) || 0,
          ...(d.action ? { action: String(d.action) } : {}),
        };
      })
      .sort((a, b) => b.calledAt.localeCompare(a.calledAt));

    const dailyTarget = Math.max(
      1,
      Number(settingsSnap.data()?.dailyTarget) || 50,
    );

    const uniqueGroupSet = new Set<string>();
    const staffMap = new Map<string, TelesaleStaffSummary>();

    let totalCalls = 0;
    let connectedCalls = 0;
    let verifiedDoneCount = 0;
    let noAnswerCount = 0;
    let busyCount = 0;
    let wrongNumberCount = 0;
    let zaloSentCount = 0;
    let callbackScheduledCount = 0;
    let uncooperativeCount = 0;
    let apartmentsUpdatedToday = 0;

    for (const log of todayLogs) {
      const uid = log.actorUid || "unknown";
      const staff = staffMap.get(uid) || {
        uid,
        name: log.actorName || "Admin",
        calls: 0,
        connected: 0,
        verified: 0,
        apartmentsUpdated: 0,
      };

      if (log.type === "status_update") {
        const delta = Math.max(0, log.statusChangesCount || 0);
        apartmentsUpdatedToday += delta;
        staff.apartmentsUpdated += delta;
        staffMap.set(uid, staff);
        continue;
      }

      totalCalls += 1;
      if (log.groupKey) uniqueGroupSet.add(log.groupKey);
      const dispMeta = getDispositionMeta(log.disposition);
      staff.calls += 1;

      if (dispMeta.isConnected) {
        connectedCalls += 1;
        staff.connected += 1;
      }
      if (log.disposition === "answered_verified") {
        verifiedDoneCount += 1;
        staff.verified += 1;
      } else if (log.disposition === "no_answer") {
        noAnswerCount += 1;
      } else if (log.disposition === "busy") {
        busyCount += 1;
      } else if (log.disposition === "wrong_number") {
        wrongNumberCount += 1;
      } else if (log.disposition === "zalo_sent") {
        zaloSentCount += 1;
      } else if (log.disposition === "callback_scheduled") {
        callbackScheduledCount += 1;
      } else if (log.disposition === "uncooperative") {
        uncooperativeCount += 1;
      }

      if (log.statusChangesCount > 0) {
        apartmentsUpdatedToday += log.statusChangesCount;
        staff.apartmentsUpdated += log.statusChangesCount;
      }

      staffMap.set(uid, staff);
    }

    const summary: TelesaleDailySummary = {
      date,
      dailyTarget,
      totalCalls,
      uniqueContactsCalled: uniqueGroupSet.size,
      connectedCalls,
      connectedRate:
        totalCalls > 0 ? Math.round((connectedCalls / totalCalls) * 100) : 0,
      verifiedDoneCount,
      noAnswerCount,
      busyCount,
      wrongNumberCount,
      zaloSentCount,
      callbackScheduledCount,
      uncooperativeCount,
      callbacksDueNow,
      apartmentsUpdatedToday,
      byStaff: Array.from(staffMap.values()).sort((a, b) => b.calls - a.calls),
    };

    const pendingPartnerSuggestions: TelesalePartnerSuggestion[] =
      remindersSnap.docs
        .map((doc) => {
          const d = doc.data() || {};
          return {
            id: doc.id,
            originSiteId: String(d.originSiteId || ""),
            originApartmentId: String(d.originApartmentId || ""),
            matchedApartmentId: String(d.matchedApartmentId || ""),
            action: (d.action === "push"
              ? "push"
              : d.action === "price_change"
                ? "price_change"
                : "status_change") as "push" | "status_change" | "price_change",
            nextState: (["available", "unconfirmed", "rented"].includes(
              String(d.nextState || ""),
            )
              ? String(d.nextState)
              : "available") as "available" | "unconfirmed" | "rented",
            suggestedPush: Boolean(d.suggestedPush || d.action === "push"),
            triggerSource: String(d.triggerSource || "unknown"),
            availabilityCheckedAt: String(d.availabilityCheckedAt || ""),
            receivedAt: String(d.receivedAt || d.updatedAt || ""),
            title: String(d.matchedTitle || d.title || ""),
            sourceCode: String(d.matchedSourceCode || d.sourceCode || ""),
            district: String(d.district || ""),
            price: Math.max(0, Number(d.suggestedPrice || d.price) || 0),
          };
        })
        .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));

    const partnerSuggestionsByApartmentId: Record<
      string,
      TelesalePartnerSuggestion
    > = {};
    for (const suggestion of pendingPartnerSuggestions) {
      if (
        suggestion.matchedApartmentId &&
        !partnerSuggestionsByApartmentId[suggestion.matchedApartmentId]
      ) {
        partnerSuggestionsByApartmentId[suggestion.matchedApartmentId] =
          suggestion;
      }
    }

    return NextResponse.json({
      date,
      today,
      dailyTarget,
      apartments,
      contacts,
      todayLogs,
      summary,
      pendingPartnerSuggestions,
      partnerSuggestionsByApartmentId,
    });
  } catch (error) {
    console.error("[GET /api/telesale] Error:", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu Telesale." },
      { status: 500 },
    );
  }
}
