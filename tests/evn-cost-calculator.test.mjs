import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_KWH_BY_SEASON,
  calculateRealRentCost,
  estimateMonthlyKwh,
} from "../src/lib/evn-calculator.ts";

test("DEFAULT_KWH_BY_SEASON and estimateMonthlyKwh return expected seasonal defaults", () => {
  assert.deepEqual(DEFAULT_KWH_BY_SEASON, {
    summer: 600,
    normal: 450,
    winter: 350,
  });

  assert.equal(estimateMonthlyKwh(1, "summer"), 600);
  assert.equal(estimateMonthlyKwh(1, "normal"), 450);
  assert.equal(estimateMonthlyKwh(1, "winter"), 350);
  assert.equal(estimateMonthlyKwh(3, "normal"), 450);
  assert.ok(estimateMonthlyKwh(1, "summer") > estimateMonthlyKwh(1, "winter"));
});

test("calculateRealRentCost computes per_person water, service fees, wifi, and total monthly cost", () => {
  const res = calculateRealRentCost({
    baseRentVnd: 8_000_000,
    occupants: 2,
    season: "summer",
    customKwh: 300,
    serviceElectricRate: 4_000,
    waterMode: "per_person",
    waterFeePerPerson: 100_000,
    waterRatePerM3: 25_000,
    waterUsageM3: 6,
    serviceFeePerPerson: 150_000,
    wifiFee: 100_000,
  });

  assert.equal(res.kwh, 300);
  assert.equal(res.serviceElectricTotal, 1_200_000);
  assert.equal(res.waterTotal, 200_000);
  assert.equal(res.serviceTotal, 300_000);
  assert.equal(res.wifiFee, 100_000);
  assert.equal(res.extraFeesTotal, 1_800_000);
  assert.equal(res.totalMonthlyCost, 9_800_000);
  assert.equal(res.recommendedMaxMillion, 8);
});

test("calculateRealRentCost supports per_m3 water mode, season kWh fallback, and input clamping", () => {
  const perM3 = calculateRealRentCost({
    baseRentVnd: 7_500_000,
    occupants: 2,
    season: "normal",
    customKwh: null,
    serviceElectricRate: 3_800,
    waterMode: "per_m3",
    waterFeePerPerson: 100_000,
    waterRatePerM3: 25_000,
    waterUsageM3: 7,
    serviceFeePerPerson: 120_000,
    wifiFee: 100_000,
  });

  assert.equal(perM3.kwh, 450);
  assert.equal(perM3.serviceElectricTotal, 1_710_000);
  assert.equal(perM3.waterTotal, 175_000);
  assert.equal(perM3.serviceTotal, 240_000);
  assert.equal(perM3.extraFeesTotal, 2_225_000);
  assert.equal(perM3.totalMonthlyCost, 9_725_000);
  assert.equal(perM3.recommendedMaxMillion, 8);

  // Invalid customKwh <= 0 falls back to season estimate; occupants clamp to [1, 8]; negative baseRent clamps to 0 with min 1M recommended
  const clamped = calculateRealRentCost({
    baseRentVnd: -500_000,
    occupants: 12,
    season: "winter",
    customKwh: 0,
    serviceElectricRate: 3_500,
    waterMode: "per_person",
    waterFeePerPerson: 100_000,
    waterRatePerM3: 0,
    waterUsageM3: 0,
    serviceFeePerPerson: 50_000,
    wifiFee: 0,
  });

  assert.equal(clamped.kwh, 350);
  assert.equal(clamped.waterTotal, 800_000);
  assert.equal(clamped.serviceTotal, 400_000);
  assert.equal(clamped.extraFeesTotal, 350 * 3_500 + 800_000 + 400_000);
  assert.equal(clamped.totalMonthlyCost, clamped.extraFeesTotal);
  assert.equal(clamped.recommendedMaxMillion, 1);
});
