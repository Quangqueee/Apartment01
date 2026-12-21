/**
 * Bộ tính tổng chi phí thuê căn hộ thực tế tại Hà Nội
 * So sánh đơn giá điện dịch vụ với biểu giá bậc thang sinh hoạt EVN (6 bậc + 8% VAT).
 */

export type ElectricSeason = "summer" | "normal" | "winter";

export interface EvnTierBreakdown {
  tier: number;
  label: string;
  kwh: number;
  unitPrice: number;
  amount: number;
}

export interface EvnBillResult {
  kwh: number;
  subtotal: number;
  vatAmount: number;
  totalWithVat: number;
  averagePerKwh: number;
  tiers: EvnTierBreakdown[];
}

export interface RealRentCostInput {
  baseRentVnd: number;
  occupants: number;
  season: ElectricSeason;
  customKwh?: number | null;
  serviceElectricRate: number;
  waterFeePerPerson: number;
  serviceFeePerPerson: number;
  wifiFee: number;
}

export interface RealRentCostResult {
  kwh: number;
  evnBill: EvnBillResult;
  serviceElectricTotal: number;
  electricDifference: number;
  waterTotal: number;
  serviceTotal: number;
  wifiFee: number;
  totalWithServiceElectric: number;
  totalWithEvnElectric: number;
  recommendedMaxMillion: number;
}

/** Biểu giá điện sinh hoạt EVN tham chiếu (chưa gồm VAT 8%) */
export const EVN_TIERS: Array<{ tier: number; label: string; limit: number; unitPrice: number }> = [
  { tier: 1, label: "Bậc 1 (0–50 kWh)", limit: 50, unitPrice: 1893 },
  { tier: 2, label: "Bậc 2 (51–100 kWh)", limit: 50, unitPrice: 1956 },
  { tier: 3, label: "Bậc 3 (101–200 kWh)", limit: 100, unitPrice: 2271 },
  { tier: 4, label: "Bậc 4 (201–300 kWh)", limit: 100, unitPrice: 2860 },
  { tier: 5, label: "Bậc 5 (301–400 kWh)", limit: 100, unitPrice: 3197 },
  { tier: 6, label: "Bậc 6 (trên 400 kWh)", limit: Number.POSITIVE_INFINITY, unitPrice: 3302 },
];

export const EVN_VAT_RATE = 0.08;

export function estimateMonthlyKwh(occupants: number, season: ElectricSeason): number {
  const safeOccupants = Math.max(1, Math.min(8, Math.round(occupants)));
  const basePerPerson =
    season === "summer" ? 180 : season === "winter" ? 95 : 120;
  // Giảm nhẹ theo hệ số dùng chung điều hòa / tủ lạnh
  const sharedFactor = safeOccupants === 1 ? 1 : 1 + (safeOccupants - 1) * 0.65;
  return Math.round((basePerPerson * sharedFactor) / 10) * 10;
}

export function calculateEvnBill(rawKwh: number): EvnBillResult {
  const kwh = Math.max(0, Math.round(rawKwh));
  let remaining = kwh;
  const tiers: EvnTierBreakdown[] = [];
  let subtotal = 0;

  for (const t of EVN_TIERS) {
    if (remaining <= 0) break;
    const used = Math.min(remaining, t.limit);
    const amount = Math.round(used * t.unitPrice);
    tiers.push({
      tier: t.tier,
      label: t.label,
      kwh: used,
      unitPrice: t.unitPrice,
      amount,
    });
    subtotal += amount;
    remaining -= used;
  }

  const vatAmount = Math.round(subtotal * EVN_VAT_RATE);
  const totalWithVat = subtotal + vatAmount;
  const averagePerKwh = kwh > 0 ? Math.round(totalWithVat / kwh) : 0;

  return { kwh, subtotal, vatAmount, totalWithVat, averagePerKwh, tiers };
}

export function calculateRealRentCost(input: RealRentCostInput): RealRentCostResult {
  const baseRentVnd = Math.max(0, Math.round(input.baseRentVnd));
  const occupants = Math.max(1, Math.min(8, Math.round(input.occupants)));
  const kwh =
    typeof input.customKwh === "number" && Number.isFinite(input.customKwh) && input.customKwh > 0
      ? Math.round(input.customKwh)
      : estimateMonthlyKwh(occupants, input.season);

  const evnBill = calculateEvnBill(kwh);
  const serviceElectricRate = Math.max(0, Math.round(input.serviceElectricRate));
  const serviceElectricTotal = kwh * serviceElectricRate;
  const electricDifference = serviceElectricTotal - evnBill.totalWithVat;

  const waterTotal = Math.max(0, Math.round(input.waterFeePerPerson)) * occupants;
  const serviceTotal = Math.max(0, Math.round(input.serviceFeePerPerson)) * occupants;
  const wifiFee = Math.max(0, Math.round(input.wifiFee));

  const fixedNonElectric = baseRentVnd + waterTotal + serviceTotal + wifiFee;
  const totalWithServiceElectric = fixedNonElectric + serviceElectricTotal;
  const totalWithEvnElectric = fixedNonElectric + evnBill.totalWithVat;
  const recommendedMaxMillion = Math.max(
    1,
    Math.ceil(baseRentVnd / 1_000_000),
  );

  return {
    kwh,
    evnBill,
    serviceElectricTotal,
    electricDifference,
    waterTotal,
    serviceTotal,
    wifiFee,
    totalWithServiceElectric,
    totalWithEvnElectric,
    recommendedMaxMillion,
  };
}
