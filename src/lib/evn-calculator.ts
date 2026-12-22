/**
 * Bộ tính tổng chi phí thuê căn hộ thực tế tại Hà Nội
 * Tính theo giá thuê gốc, đơn giá điện dịch vụ, tiền nước (theo người hoặc theo khối), phí dịch vụ và mạng internet.
 */

export type ElectricSeason = "summer" | "normal" | "winter";
export type WaterBillingMode = "per_person" | "per_m3";

export const DEFAULT_KWH_BY_SEASON: Record<ElectricSeason, number> = {
  summer: 600,
  normal: 450,
  winter: 350,
};

export interface RealRentCostInput {
  baseRentVnd: number;
  occupants: number;
  season: ElectricSeason;
  customKwh?: number | null;
  serviceElectricRate: number;
  waterMode: WaterBillingMode;
  waterFeePerPerson: number;
  waterRatePerM3: number;
  waterUsageM3: number;
  serviceFeePerPerson: number;
  wifiFee: number;
}

export interface RealRentCostResult {
  kwh: number;
  serviceElectricTotal: number;
  waterTotal: number;
  serviceTotal: number;
  wifiFee: number;
  extraFeesTotal: number;
  totalMonthlyCost: number;
  recommendedMaxMillion: number;
}

export function estimateMonthlyKwh(
  _occupants: number,
  season: ElectricSeason,
): number {
  return DEFAULT_KWH_BY_SEASON[season];
}

export function calculateRealRentCost(
  input: RealRentCostInput,
): RealRentCostResult {
  const baseRentVnd = Math.max(0, Math.round(input.baseRentVnd));
  const occupants = Math.max(1, Math.min(8, Math.round(input.occupants)));
  const kwh =
    typeof input.customKwh === "number" &&
    Number.isFinite(input.customKwh) &&
    input.customKwh > 0
      ? Math.round(input.customKwh)
      : estimateMonthlyKwh(occupants, input.season);

  const serviceElectricRate = Math.max(
    0,
    Math.round(input.serviceElectricRate),
  );
  const serviceElectricTotal = kwh * serviceElectricRate;

  const waterTotal =
    input.waterMode === "per_m3"
      ? Math.round(
          Math.max(0, Math.round(input.waterRatePerM3)) *
            Math.max(0, input.waterUsageM3),
        )
      : Math.max(0, Math.round(input.waterFeePerPerson)) * occupants;

  const serviceTotal =
    Math.max(0, Math.round(input.serviceFeePerPerson)) * occupants;
  const wifiFee = Math.max(0, Math.round(input.wifiFee));

  const extraFeesTotal =
    serviceElectricTotal + waterTotal + serviceTotal + wifiFee;
  const totalMonthlyCost = baseRentVnd + extraFeesTotal;
  const recommendedMaxMillion = Math.max(
    1,
    Math.ceil(baseRentVnd / 1_000_000),
  );

  return {
    kwh,
    serviceElectricTotal,
    waterTotal,
    serviceTotal,
    wifiFee,
    extraFeesTotal,
    totalMonthlyCost,
    recommendedMaxMillion,
  };
}
