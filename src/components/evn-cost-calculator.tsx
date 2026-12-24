"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calculator,
  Droplets,
  Info,
  Users,
  Wifi,
  Zap,
} from "lucide-react";
import {
  calculateRealRentCost,
  DEFAULT_KWH_BY_SEASON,
  type ElectricSeason,
  type WaterBillingMode,
} from "@/lib/evn-calculator";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { formatVndAmount, USD_EXCHANGE_RATE } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const formatVndVi = (amount: number) =>
  `${Math.round(amount).toLocaleString("vi-VN")}đ`;

export default function EvnCostCalculator() {
  const { locale, currency } = useLocaleCurrency();
  const isEn = locale === "en";

  const [baseRentVnd, setBaseRentVnd] = useState(8_000_000);
  const [occupants, setOccupants] = useState(2);
  const [season, setSeason] = useState<ElectricSeason>("summer");
  const [customKwhInput, setCustomKwhInput] = useState("");
  const [serviceElectricRate, setServiceElectricRate] = useState(4_000);

  const [waterMode, setWaterMode] = useState<WaterBillingMode>("per_person");
  const [waterFeePerPerson, setWaterFeePerPerson] = useState(100_000);
  const [waterRatePerM3, setWaterRatePerM3] = useState(30_000);
  const [waterUsageM3, setWaterUsageM3] = useState(5);

  const [serviceFeePerPerson, setServiceFeePerPerson] = useState(150_000);
  const [wifiFee, setWifiFee] = useState(100_000);

  const parsedCustomKwh = customKwhInput.trim()
    ? Number(customKwhInput)
    : null;

  const result = useMemo(
    () =>
      calculateRealRentCost({
        baseRentVnd,
        occupants,
        season,
        customKwh:
          parsedCustomKwh !== null && Number.isFinite(parsedCustomKwh)
            ? parsedCustomKwh
            : null,
        serviceElectricRate,
        waterMode,
        waterFeePerPerson,
        waterRatePerM3,
        waterUsageM3,
        serviceFeePerPerson,
        wifiFee,
      }),
    [
      baseRentVnd,
      occupants,
      season,
      parsedCustomKwh,
      serviceElectricRate,
      waterMode,
      waterFeePerPerson,
      waterRatePerM3,
      waterUsageM3,
      serviceFeePerPerson,
      wifiFee,
    ],
  );

  const formatMoney = (amount: number) => {
    if (amount <= 0) {
      return currency === "USD" ? "$0" : isEn ? "0 VND" : "0đ";
    }
    if (currency === "USD") {
      return formatVndAmount(amount, "USD", locale);
    }
    return isEn
      ? `${Math.round(amount).toLocaleString("en-US")} VND`
      : formatVndVi(amount);
  };

  const recommendedCapLabel =
    currency === "USD"
      ? formatVndAmount(result.recommendedMaxMillion * 1_000_000, "USD", locale)
      : isEn
        ? `${result.recommendedMaxMillion.toLocaleString("en-US")}M VND`
        : `${result.recommendedMaxMillion.toLocaleString("vi-VN")} triệu`;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
      {/* Cột nhập thông số */}
      <div className="space-y-5 rounded-3xl border border-stone-200 bg-white p-6 shadow-xs">
        <div className="flex items-center gap-2.5 border-b border-stone-100 pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2D4A3E] text-[#CDA533]">
            <Calculator className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-headline text-lg font-bold text-[#1E332A]">
              {isEn ? "Estimated Rental Inputs" : "Thông số thuê nhà dự kiến"}
            </h2>
            <p className="text-xs text-stone-500">
              {isEn
                ? "Adjust each item to see your true total monthly cost"
                : "Điều chỉnh để xem tổng chi phí thực tế mỗi tháng"}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
              {isEn
                ? "Base monthly rent (VND / month)"
                : "Giá thuê gốc (VND / tháng)"}
            </label>
            <input
              type="number"
              step={500_000}
              min={1_000_000}
              value={baseRentVnd}
              onChange={(e) => setBaseRentVnd(Number(e.target.value) || 0)}
              className="mt-1.5 h-11 w-full rounded-xl border border-stone-200 bg-[#FAFBF9] px-3.5 text-base font-bold tabular-nums text-[#1E332A] outline-none focus:border-[#CDA533]"
            />
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
              <Users className="h-3.5 w-3.5 text-[#2D4A3E]" />
              {isEn ? "Occupants" : "Số người ở"}
            </label>
            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setOccupants(num)}
                  className={cn(
                    "h-10 rounded-xl border text-sm font-bold transition-colors",
                    occupants === num
                      ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                      : "border-stone-200 bg-white text-stone-700 hover:border-[#CDA533]",
                  )}
                >
                  {num === 4 ? "4+" : num}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
              <Zap className="h-3.5 w-3.5 text-[#CDA533]" />
              {isEn ? "Electricity usage" : "Mức dùng điện"}
            </label>
            <select
              value={season}
              onChange={(e) => setSeason(e.target.value as ElectricSeason)}
              className="mt-1.5 h-10 w-full rounded-xl border border-stone-200 bg-[#FAFBF9] px-3 text-sm font-semibold text-stone-800 outline-none focus:border-[#CDA533]"
            >
              <option value="summer">
                {isEn
                  ? `Summer (heavy A/C use) — ${DEFAULT_KWH_BY_SEASON.summer} kWh`
                  : `Mùa hè (dùng điều hòa nhiều) — ${DEFAULT_KWH_BY_SEASON.summer} kWh`}
              </option>
              <option value="normal">
                {isEn
                  ? `Moderate — ${DEFAULT_KWH_BY_SEASON.normal} kWh`
                  : `Trung bình — ${DEFAULT_KWH_BY_SEASON.normal} kWh`}
              </option>
              <option value="winter">
                {isEn
                  ? `Winter (light A/C use) — ${DEFAULT_KWH_BY_SEASON.winter} kWh`
                  : `Mùa đông (ít dùng điều hòa) — ${DEFAULT_KWH_BY_SEASON.winter} kWh`}
              </option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-600">
              {isEn
                ? "Custom electricity (kWh/mo, optional)"
                : "Tự nhập số điện (kWh/tháng, tùy chọn)"}
            </label>
            <input
              type="number"
              min={0}
              placeholder={
                isEn
                  ? `Default: ${DEFAULT_KWH_BY_SEASON[season]} kWh`
                  : `Mặc định: ${DEFAULT_KWH_BY_SEASON[season]} kWh`
              }
              value={customKwhInput}
              onChange={(e) => setCustomKwhInput(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums outline-none focus:border-[#CDA533]"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-600">
              {isEn
                ? "Building electricity rate (VND/kWh)"
                : "Đơn giá điện dịch vụ (đ/kWh)"}
            </label>
            <input
              type="number"
              step={100}
              min={0}
              value={serviceElectricRate}
              onChange={(e) =>
                setServiceElectricRate(Number(e.target.value) || 0)
              }
              className="mt-1 h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums outline-none focus:border-[#CDA533]"
            />
          </div>

          {/* Tiền nước: chuyển đổi giữa Theo người và Theo khối */}
          <div className="space-y-3 rounded-2xl border border-stone-200/80 bg-[#FAFBF9] p-4 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-600">
                <Droplets className="h-3.5 w-3.5 text-[#2D4A3E]" />
                {isEn ? "Water billing method" : "Cách tính tiền nước"}
              </label>
              <div
                role="group"
                aria-label={
                  isEn
                    ? "Water billing method"
                    : "Phương thức tính tiền nước"
                }
                className="inline-flex rounded-full border border-stone-200 bg-white p-0.5 text-xs font-semibold"
              >
                <button
                  type="button"
                  onClick={() => setWaterMode("per_person")}
                  aria-pressed={waterMode === "per_person"}
                  className={cn(
                    "rounded-full px-3 py-1 transition-colors",
                    waterMode === "per_person"
                      ? "bg-[#2D4A3E] text-white"
                      : "text-stone-600 hover:text-[#1E332A]",
                  )}
                >
                  {isEn ? "Per person" : "Theo người"}
                </button>
                <button
                  type="button"
                  onClick={() => setWaterMode("per_m3")}
                  aria-pressed={waterMode === "per_m3"}
                  className={cn(
                    "rounded-full px-3 py-1 transition-colors",
                    waterMode === "per_m3"
                      ? "bg-[#2D4A3E] text-white"
                      : "text-stone-600 hover:text-[#1E332A]",
                  )}
                >
                  {isEn ? "Per m³" : "Theo khối"}
                </button>
              </div>
            </div>

            {waterMode === "per_person" ? (
              <div>
                <label className="text-xs font-semibold text-stone-600">
                  {isEn
                    ? "Water fee (VND/person/month)"
                    : "Tiền nước (đ/người/tháng)"}
                </label>
                <input
                  type="number"
                  step={10_000}
                  min={0}
                  value={waterFeePerPerson}
                  onChange={(e) =>
                    setWaterFeePerPerson(Number(e.target.value) || 0)
                  }
                  className="mt-1 h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums outline-none focus:border-[#CDA533]"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-stone-600">
                    {isEn ? "Water rate (VND/m³)" : "Đơn giá nước (đ/m³)"}
                  </label>
                  <input
                    type="number"
                    step={1_000}
                    min={0}
                    value={waterRatePerM3}
                    onChange={(e) =>
                      setWaterRatePerM3(Number(e.target.value) || 0)
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums outline-none focus:border-[#CDA533]"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-stone-600">
                    {isEn
                      ? "Estimated usage (m³/month)"
                      : "Số khối dự kiến (m³/tháng)"}
                  </label>
                  <input
                    type="number"
                    step={0.5}
                    min={0}
                    value={waterUsageM3}
                    onChange={(e) =>
                      setWaterUsageM3(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="mt-1 h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums outline-none focus:border-[#CDA533]"
                  />
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-600">
              {isEn
                ? "Shared service fee (VND/person/month)"
                : "Phí dịch vụ chung (đ/người/tháng)"}
            </label>
            <input
              type="number"
              step={10_000}
              min={0}
              value={serviceFeePerPerson}
              onChange={(e) =>
                setServiceFeePerPerson(Number(e.target.value) || 0)
              }
              className="mt-1 h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums outline-none focus:border-[#CDA533]"
            />
          </div>

          <div>
            <label className="flex items-center gap-1.5 text-xs font-semibold text-stone-600">
              <Wifi className="h-3.5 w-3.5 text-[#2D4A3E]" />
              {isEn
                ? "Internet / Wi-Fi (VND/unit/month)"
                : "Tiền mạng internet (đ/phòng/tháng)"}
            </label>
            <input
              type="number"
              step={10_000}
              min={0}
              value={wifiFee}
              onChange={(e) => setWifiFee(Number(e.target.value) || 0)}
              className="mt-1 h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums outline-none focus:border-[#CDA533]"
            />
          </div>
        </div>
      </div>

      {/* Cột kết quả & bảng kê chi tiết */}
      <div className="space-y-5">
        <div className="rounded-3xl bg-gradient-to-br from-[#2D4A3E] via-[#243D33] to-[#1A2D25] p-6 text-white shadow-lg">
          <p className="text-xs font-bold uppercase tracking-wider text-[#F1D47E]">
            {isEn
              ? "Estimated Total Monthly Cost"
              : "Tổng chi phí thực tế ước tính"}
          </p>
          <p className="mt-2 text-3xl font-extrabold tabular-nums text-white sm:text-4xl">
            {formatMoney(result.totalMonthlyCost)}
            <span className="ml-1 text-sm font-medium text-stone-300">
              {isEn ? "/month" : "/tháng"}
            </span>
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/15 pt-4 text-xs text-stone-200">
            <div>
              <p className="text-stone-300">
                {isEn ? "Base monthly rent" : "Giá thuê gốc"}
              </p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-white">
                {formatMoney(baseRentVnd)}
              </p>
            </div>
            <div>
              <p className="text-stone-300">
                {isEn ? "Estimated utilities & fees" : "Tổng phụ phí dự kiến"}
              </p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-[#F1D47E]">
                {formatMoney(result.extraFeesTotal)}
              </p>
            </div>
          </div>

          <Link
            href={`/tim-kiem?price=0-${result.recommendedMaxMillion}`}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#CDA533] px-5 py-3 text-sm font-bold text-[#1A2D25] transition-colors hover:bg-[#B89124]"
          >
            <span>
              {isEn
                ? `Browse apartments under ${recommendedCapLabel}/mo`
                : `Xem căn hộ giá gốc dưới ${recommendedCapLabel}/tháng`}
            </span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Bảng kê chi tiết từng khoản phí */}
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <h3 className="font-headline text-base font-bold text-[#1E332A]">
            {isEn ? "Monthly Cost Breakdown" : "Bảng kê chi phí hàng tháng"}
          </h3>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#FAFBF9] px-3.5 py-2.5">
              <span className="font-medium text-stone-700">
                {isEn ? "Base rent" : "Giá thuê gốc"}
              </span>
              <span className="shrink-0 font-bold tabular-nums text-[#1E332A]">
                {formatMoney(baseRentVnd)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#FAF7EE] px-3.5 py-2.5">
              <span className="font-medium text-stone-700">
                {isEn
                  ? `Electricity (${result.kwh} kWh × ${formatMoney(serviceElectricRate)})`
                  : `Điện dịch vụ (${result.kwh} kWh × ${formatMoney(serviceElectricRate)})`}
              </span>
              <span className="shrink-0 font-bold tabular-nums text-[#1E332A]">
                {formatMoney(result.serviceElectricTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#F3F6F4] px-3.5 py-2.5">
              <span className="font-medium text-stone-700">
                {isEn ? "Water" : "Tiền nước"} (
                {waterMode === "per_m3"
                  ? `${waterUsageM3} m³ × ${formatMoney(waterRatePerM3)}`
                  : isEn
                    ? `${occupants} ${occupants > 1 ? "people" : "person"} × ${formatMoney(waterFeePerPerson)}`
                    : `${occupants} người × ${formatMoney(waterFeePerPerson)}`}
                )
              </span>
              <span className="shrink-0 font-bold tabular-nums text-[#2D4A3E]">
                {formatMoney(result.waterTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#FAFBF9] px-3.5 py-2.5">
              <span className="font-medium text-stone-700">
                {isEn
                  ? `Shared service fee (${occupants} ${occupants > 1 ? "people" : "person"} × ${formatMoney(serviceFeePerPerson)})`
                  : `Phí dịch vụ chung (${occupants} người × ${formatMoney(serviceFeePerPerson)})`}
              </span>
              <span className="shrink-0 font-bold tabular-nums text-[#1E332A]">
                {formatMoney(result.serviceTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#FAFBF9] px-3.5 py-2.5">
              <span className="font-medium text-stone-700">
                {isEn ? "Internet / Wi-Fi" : "Mạng internet"}
              </span>
              <span className="shrink-0 font-bold tabular-nums text-[#1E332A]">
                {formatMoney(result.wifiFee)}
              </span>
            </div>
          </div>

          <p className="mt-4 flex items-start gap-1.5 text-[11px] leading-relaxed text-stone-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B89124]" />
            <span>
              {isEn
                ? `Figures are estimates based on your inputs and typical consumption; actual bills depend on meter readings and each building's policy.${currency === "USD" ? ` USD reference rate: ~${USD_EXCHANGE_RATE.toLocaleString("en-US")} VND/USD.` : ""}`
                : `Số liệu mang tính tham khảo dựa trên đơn giá bạn nhập và mức tiêu thụ ước lượng; chi phí thực tế phụ thuộc công tơ và quy định từng tòa nhà.${currency === "USD" ? ` Tỷ giá USD tham khảo: ~${USD_EXCHANGE_RATE.toLocaleString("vi-VN")}đ/USD.` : ""}`}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
