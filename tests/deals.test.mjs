import test from "node:test";
import assert from "node:assert/strict";
import {
  addMonthsIso,
  generateCommissionInstallments,
  getInstallmentUrgency,
  getLeaseRenewalAlert,
  summarizeDealsRevenue,
} from "../src/lib/deals.ts";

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
