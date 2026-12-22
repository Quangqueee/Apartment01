import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateEvnBill,
  calculateRealRentCost,
  estimateMonthlyKwh,
} from "../src/lib/evn-calculator.ts";

test("calculateEvnBill computes 6-tier residential bill + 8% VAT", () => {
  const zero = calculateEvnBill(0);
  assert.equal(zero.totalWithVat, 0);
  assert.equal(zero.tiers.length, 0);

  const tier1 = calculateEvnBill(50);
  assert.equal(tier1.subtotal, 50 * 1893);
  assert.equal(tier1.tiers.length, 1);

  const high = calculateEvnBill(450);
  assert.equal(high.tiers.length, 6);
  assert.equal(high.tiers[5].kwh, 50);
  assert.ok(high.totalWithVat > high.subtotal);
  assert.ok(high.averagePerKwh > 1893 && high.averagePerKwh < 4000);
});

test("estimateMonthlyKwh scales by season and occupants", () => {
  assert.ok(estimateMonthlyKwh(1, "summer") > estimateMonthlyKwh(1, "winter"));
  assert.ok(estimateMonthlyKwh(3, "normal") > estimateMonthlyKwh(1, "normal"));
});

test("calculateRealRentCost compares service rate vs EVN accurately", () => {
  const res = calculateRealRentCost({
    baseRentVnd: 8_000_000,
    occupants: 2,
    season: "summer",
    customKwh: 300,
    serviceElectricRate: 4_000,
    waterFeePerPerson: 100_000,
    serviceFeePerPerson: 150_000,
    wifiFee: 100_000,
  });

  assert.equal(res.serviceElectricTotal, 1_200_000);
  assert.equal(res.waterTotal, 200_000);
  assert.equal(res.serviceTotal, 300_000);
  assert.equal(res.totalWithServiceElectric, 9_800_000);
  assert.ok(res.electricDifference > 0);
  assert.equal(res.recommendedMaxMillion, 8);
});
