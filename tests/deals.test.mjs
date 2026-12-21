import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  addMonthsIso,
  generateCommissionInstallments,
  getInstallmentUrgency,
  getLeaseRenewalAlert,
  inferDealLeadSource,
  summarizeDealsByLeadSource,
  summarizeDealsRevenue,
} from "../src/lib/deals.ts";

const require = createRequire(import.meta.url);
const { NextRequest } = require("next/server");
const loadTs = require("./load-typescript.cjs");

test("splits 2-sided installments accurately across 3 periods with zero rounding loss", () => {
  const rows = generateCommissionInstallments({
    totalLandlordCommission: 10_000_000,
    ctvSplitPercent: 50,
    hasCtv: true,
    installmentCount: 3,
    startDate: "2026-01-31",
    intervalMonths: 3,
  });

  assert.equal(rows.length, 3);
  assert.equal(rows[0].dueDate, "2026-01-31");
  assert.equal(rows[1].dueDate, "2026-04-30"); // clamped to April 30
  assert.equal(rows[2].dueDate, "2026-07-31");

  const landlordSum = rows.reduce((s, r) => s + r.landlordAmount, 0);
  const ctvSum = rows.reduce((s, r) => s + r.ctvAmount, 0);
  assert.equal(landlordSum, 10_000_000);
  assert.equal(ctvSum, 5_000_000);
  assert.ok(rows.every((r) => r.ctvStatus === "unpaid"));
});

test("addMonthsIso clamps month-end dates properly", () => {
  assert.equal(addMonthsIso("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonthsIso("2026-05-15", 12), "2027-05-15");
});

test("detects overdue and due-soon installments and expiring leases accurately", () => {
  const today = "2026-12-05";
  assert.equal(
    getInstallmentUrgency(
      { dueDate: "2026-12-01", landlordStatus: "pending" },
      today,
    ).status,
    "overdue",
  );
  assert.equal(
    getInstallmentUrgency(
      { dueDate: "2026-12-10", landlordStatus: "pending" },
      today,
    ).status,
    "due_soon",
  );
  assert.equal(
    getInstallmentUrgency(
      { dueDate: "2026-12-01", landlordStatus: "received" },
      today,
    ).status,
    "received",
  );

  const expiring = getLeaseRenewalAlert(
    { stage: "signed", leaseEndDate: "2027-01-10", renewalStatus: "none" },
    today,
  );
  assert.equal(expiring.isExpiringSoon, true);
  assert.equal(expiring.daysLeft, 36);

  const alreadyRenewed = getLeaseRenewalAlert(
    { stage: "signed", leaseEndDate: "2027-01-10", renewalStatus: "renewed" },
    today,
  );
  assert.equal(alreadyRenewed.isExpiringSoon, false);
});

test("summarizes gross, overdue, CTV payouts, net profit and monthly trend", () => {
  const summary = summarizeDealsRevenue(
    [
      {
        id: "DL-1",
        code: "DL-1",
        stage: "collecting",
        apartmentTitle: "12 Xuân Diệu",
        clientName: "Anh Minh",
        monthlyRent: 12_000_000,
        leaseStartDate: "2026-01-10",
        leaseMonths: 12,
        leaseEndDate: "2027-01-10",
        paymentCycleMonths: 3,
        totalLandlordCommission: 12_000_000,
        ctvSplitPercent: 50,
        totalCtvCommission: 6_000_000,
        ownerAdminId: "admin1",
        createdAt: "2026-01-10T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
        installments: [
          {
            id: "i1",
            label: "Đợt 1",
            dueDate: "2026-01-10",
            landlordAmount: 6_000_000,
            landlordStatus: "received",
            landlordPaidAt: "2026-01-12",
            ctvAmount: 3_000_000,
            ctvStatus: "paid",
            ctvPaidAt: "2026-01-15",
          },
          {
            id: "i2",
            label: "Đợt 2",
            dueDate: "2026-11-30",
            landlordAmount: 6_000_000,
            landlordStatus: "pending",
            ctvAmount: 3_000_000,
            ctvStatus: "unpaid",
          },
        ],
      },
    ],
    { todayIso: "2026-12-05" },
  );

  assert.equal(summary.totalGrossExpected, 12_000_000);
  assert.equal(summary.totalGrossReceived, 6_000_000);
  assert.equal(summary.totalGrossOverdue, 6_000_000);
  assert.equal(summary.totalCtvPaid, 3_000_000);
  assert.equal(summary.totalCtvUnpaid, 3_000_000);
  assert.equal(summary.netReceivedProfit, 3_000_000);
  assert.equal(summary.netExpectedProfit, 6_000_000);
  assert.equal(summary.overdueInstallmentCount, 1);
  assert.equal(summary.expiringLeaseCount, 1);
  assert.ok(summary.monthlySeries.length >= 2);
});

test("inferDealLeadSource prioritizes CTV and falls back cleanly from attribution", () => {
  assert.equal(
    inferDealLeadSource(
      { firstTouch: { fbclid: "fb1" }, lastTouch: { fbclid: "fb1" } },
      true,
    ),
    "ctv",
  );
  assert.equal(
    inferDealLeadSource(
      { lastTouch: { fbclid: "fb1" } },
      false,
    ),
    "facebook_ads",
  );
  assert.equal(
    inferDealLeadSource(
      { lastTouch: { gclid: "g1" } },
      false,
    ),
    "google_ads",
  );
  assert.equal(
    inferDealLeadSource(
      { lastTouch: { ttclid: "tt1" } },
      false,
    ),
    "tiktok_ads",
  );
  assert.equal(
    inferDealLeadSource(
      { firstTouch: { utmSource: "zalo" } },
      false,
    ),
    "zalo",
  );
  assert.equal(inferDealLeadSource(null, false), "organic");
});

test("summarizeDealsByLeadSource aggregates signed counts, gross/CTV/net commission, campaigns, and monthFilter", () => {
  const deals = [
    {
      id: "d1",
      code: "D1",
      stage: "signed",
      apartmentTitle: "Căn A",
      clientName: "Khách A",
      monthlyRent: 10_000_000,
      leaseStartDate: "2026-12-01",
      leaseMonths: 12,
      paymentCycleMonths: 6,
      totalLandlordCommission: 10_000_000,
      ctvSplitPercent: 50,
      totalCtvCommission: 5_000_000,
      installments: [{ installmentNo: 1, dueDate: "2026-12-01", landlordAmount: 10_000_000, landlordStatus: "received", ctvAmount: 5_000_000, ctvStatus: "unpaid" }],
      leadSource: "facebook_ads",
      utmCampaign: "tay_ho_q4",
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "d2",
      code: "D2",
      stage: "deposit_paid",
      apartmentTitle: "Căn B",
      clientName: "Khách B",
      monthlyRent: 8_000_000,
      leaseStartDate: "2026-12-10",
      leaseMonths: 6,
      paymentCycleMonths: 6,
      totalLandlordCommission: 4_000_000,
      ctvSplitPercent: 0,
      totalCtvCommission: 0,
      installments: [{ installmentNo: 1, dueDate: "2026-12-10", landlordAmount: 4_000_000, landlordStatus: "pending", ctvAmount: 0, ctvStatus: "na" }],
      leadSource: "facebook_ads",
      utmCampaign: "tay_ho_q4",
      createdAt: "2026-12-10T00:00:00.000Z",
    },
    {
      id: "d3",
      code: "D3",
      stage: "completed",
      apartmentTitle: "Căn C",
      clientName: "Khách C",
      monthlyRent: 12_000_000,
      leaseStartDate: "2026-11-05",
      leaseMonths: 12,
      paymentCycleMonths: 12,
      totalLandlordCommission: 12_000_000,
      ctvSplitPercent: 50,
      totalCtvCommission: 6_000_000,
      installments: [{ installmentNo: 1, dueDate: "2026-11-05", landlordAmount: 12_000_000, landlordStatus: "received", ctvAmount: 6_000_000, ctvStatus: "paid" }],
      ctvId: "ctv-1",
      createdAt: "2026-11-05T00:00:00.000Z",
    },
    {
      id: "d4",
      code: "D4",
      stage: "cancelled",
      apartmentTitle: "Căn Huỷ",
      clientName: "Khách Huỷ",
      monthlyRent: 9_000_000,
      leaseStartDate: "2026-12-03",
      leaseMonths: 12,
      paymentCycleMonths: 12,
      totalLandlordCommission: 9_000_000,
      ctvSplitPercent: 0,
      totalCtvCommission: 0,
      installments: [],
      leadSource: "google_ads",
      utmCampaign: "should_ignore",
      createdAt: "2026-12-03T00:00:00.000Z",
    },
  ];

  const allSummary = summarizeDealsByLeadSource(deals);
  const fb = allSummary.byLeadSource.find((item) => item.leadSource === "facebook_ads");
  const ctv = allSummary.byLeadSource.find((item) => item.leadSource === "ctv");
  assert.ok(fb);
  assert.equal(fb.dealCount, 2);
  assert.equal(fb.signedDealCount, 1);
  assert.equal(fb.totalCommission, 14_000_000);
  assert.equal(fb.totalCtvCommission, 5_000_000);
  assert.equal(fb.netCommission, 9_000_000);
  assert.ok(ctv);
  assert.equal(ctv.dealCount, 1);
  assert.equal(allSummary.byLeadSource.some((i) => i.leadSource === "google_ads"), false);

  assert.equal(allSummary.byCampaign.length, 1);
  assert.equal(allSummary.byCampaign[0].utmCampaign, "tay_ho_q4");
  assert.equal(allSummary.byCampaign[0].dealCount, 2);
  assert.equal(allSummary.byCampaign[0].totalCommission, 14_000_000);

  const decSummary = summarizeDealsByLeadSource(deals, { monthFilter: "2026-12" });
  assert.equal(decSummary.byLeadSource.length, 1);
  assert.equal(decSummary.byLeadSource[0].leadSource, "facebook_ads");
});

test("POST /api/deals and PATCH /api/deals/[id] persist leadSource and attribution fields", async () => {
  const store = new Map();
  const fakeDb = {
    doc(path) {
      return {
        path,
        async get() {
          const data = store.get(path);
          return { exists: Boolean(data), id: path.split("/").pop(), data: () => data };
        },
        async set(data, opts) {
          store.set(path, opts?.merge ? { ...(store.get(path) || {}), ...data } : { ...data });
        },
        async update(patch) {
          store.set(path, { ...(store.get(path) || {}), ...patch });
        },
      };
    },
    collection() {
      return { orderBy: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }) };
    },
  };

  const authStub = {
    requireAdmin: async () => ({ uid: "admin-1", displayName: "Admin", role: "admin" }),
    requireRole: async () => ({ uid: "admin-1", displayName: "Admin", role: "admin" }),
    requireAdminOrDirector: async () => ({ uid: "admin-1", displayName: "Admin", role: "admin" }),
    authErrorResponse: (err) =>
      err && err.status ? Response.json({ error: err.message }, { status: err.status }) : null,
  };

  const dealsRoute = loadTs("src/app/api/deals/route.ts", {
    "@/firebase/admin-init": { adminDb: fakeDb },
    "@/lib/server-auth": authStub,
  });

  const postReq = new NextRequest("http://localhost/api/deals", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer ok" },
    body: JSON.stringify({
      apartmentTitle: "Studio Xuân Diệu",
      clientName: "Khách Test",
      monthlyRent: 10_000_000,
      leaseStartDate: "2026-12-01",
      leaseMonths: 12,
      paymentCycleMonths: 6,
      totalLandlordCommission: 10_000_000,
      ctvSplitPercent: 0,
      leadSource: "facebook_ads",
      utmCampaign: "winter_tay_ho",
      utmSource: "facebook",
      utmMedium: "cpc",
      sourceBookingId: "bk-101",
      sourceBookingCollection: "guest_consultations",
      installments: [
        {
          id: "inst-1",
          label: "Đợt 1",
          dueDate: "2026-12-01",
          landlordAmount: 10_000_000,
          landlordStatus: "pending",
          ctvAmount: 0,
          ctvStatus: "na",
        },
      ],
    }),
  });

  const postRes = await dealsRoute.POST(postReq);
  assert.equal(postRes.status, 200);
  const postBody = await postRes.json();
  assert.ok(postBody.id);

  const createdDeal = store.get(`deals/${postBody.id}`);
  assert.equal(createdDeal.leadSource, "facebook_ads");
  assert.equal(createdDeal.utmCampaign, "winter_tay_ho");
  assert.equal(createdDeal.utmSource, "facebook");
  assert.equal(createdDeal.utmMedium, "cpc");
  assert.equal(createdDeal.sourceBookingId, "bk-101");
  assert.equal(createdDeal.sourceBookingCollection, "guest_consultations");

  const dealIdRoute = loadTs("src/app/api/deals/[id]/route.ts", {
    "@/firebase/admin-init": { adminDb: fakeDb },
    "@/lib/server-auth": authStub,
  });

  const patchReq = new NextRequest(`http://localhost/api/deals/${postBody.id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: "Bearer ok" },
    body: JSON.stringify({
      action: "update",
      leadSource: "google_ads",
      utmCampaign: "brand_search_2026",
      utmSource: "google",
      utmMedium: "cpc",
    }),
  });

  const patchRes = await dealIdRoute.PATCH(patchReq, { params: Promise.resolve({ id: postBody.id }) });
  assert.equal(patchRes.status, 200);

  const updatedDeal = store.get(`deals/${postBody.id}`);
  assert.equal(updatedDeal.leadSource, "google_ads");
  assert.equal(updatedDeal.utmCampaign, "brand_search_2026");
  assert.equal(updatedDeal.utmSource, "google");
});
