"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Calculator, Zap, Users, Info } from "lucide-react";
import {
  calculateRealRentCost,
  type ElectricSeason,
} from "@/lib/evn-calculator";
import { cn } from "@/lib/utils";

const formatVnd = (amount: number) =>
  `${Math.round(amount).toLocaleString("vi-VN")}đ`;

export default function EvnCostCalculator() {
  const [baseRentVnd, setBaseRentVnd] = useState(8_000_000);
  const [occupants, setOccupants] = useState(2);
  const [season, setSeason] = useState<ElectricSeason>("summer");
  const [customKwhInput, setCustomKwhInput] = useState("");
  const [serviceElectricRate, setServiceElectricRate] = useState(4_000);
  const [waterFeePerPerson, setWaterFeePerPerson] = useState(100_000);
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
        waterFeePerPerson,
        serviceFeePerPerson,
        wifiFee,
      }),
    [
      baseRentVnd,
      occupants,
      season,
      parsedCustomKwh,
      serviceElectricRate,
      waterFeePerPerson,
      serviceFeePerPerson,
      wifiFee,
    ],
  );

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
              Thông số thuê nhà dự kiến
            </h2>
            <p className="text-xs text-stone-500">
              Điều chỉnh để xem tổng chi phí thực tế mỗi tháng
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="text-xs font-bold uppercase tracking-wider text-stone-600">
              Giá thuê gốc (VND / tháng)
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
              Số người ở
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
              Mức dùng điện
            </label>
            <select
              value={season}
              onChange={(e) => setSeason(e.target.value as ElectricSeason)}
              className="mt-1.5 h-10 w-full rounded-xl border border-stone-200 bg-[#FAFBF9] px-3 text-sm font-semibold text-stone-800 outline-none focus:border-[#CDA533]"
            >
              <option value="summer">Mùa hè (dùng điều hòa nhiều)</option>
              <option value="normal">Trung bình quanh năm</option>
              <option value="winter">Mùa đông (ít dùng điều hòa)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-600">
              Tự nhập số điện (kWh/tháng, tùy chọn)
            </label>
            <input
              type="number"
              min={0}
              placeholder={`Ước tính: ${result.kwh} kWh`}
              value={customKwhInput}
              onChange={(e) => setCustomKwhInput(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums outline-none focus:border-[#CDA533]"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-600">
              Đơn giá điện dịch vụ (đ/kWh)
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

          <div>
            <label className="text-xs font-semibold text-stone-600">
              Tiền nước (đ/người/tháng)
            </label>
            <input
              type="number"
              step={10_000}
              min={0}
              value={waterFeePerPerson}
              onChange={(e) => setWaterFeePerPerson(Number(e.target.value) || 0)}
              className="mt-1 h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-semibold tabular-nums outline-none focus:border-[#CDA533]"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-stone-600">
              Phí dịch vụ chung (đ/người/tháng)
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

          <div className="sm:col-span-2">
            <label className="text-xs font-semibold text-stone-600">
              Tiền mạng internet (đ/phòng/tháng)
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

      {/* Cột kết quả & so sánh EVN */}
      <div className="space-y-5">
        <div className="rounded-3xl bg-gradient-to-br from-[#2D4A3E] via-[#243D33] to-[#1A2D25] p-6 text-white shadow-lg">
          <p className="text-xs font-bold uppercase tracking-wider text-[#F1D47E]">
            Tổng chi phí thực tế ước tính (điện dịch vụ)
          </p>
          <p className="mt-2 text-3xl font-extrabold tabular-nums text-white sm:text-4xl">
            {formatVnd(result.totalWithServiceElectric)}
            <span className="text-sm font-medium text-stone-300">/tháng</span>
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/15 pt-4 text-xs text-stone-200">
            <div>
              <p className="text-stone-300">Nếu dùng điện dân EVN</p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-[#F1D47E]">
                {formatVnd(result.totalWithEvnElectric)}
              </p>
            </div>
            <div>
              <p className="text-stone-300">Chênh lệch tiền điện / tháng</p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-white">
                {result.electricDifference >= 0 ? "+" : ""}
                {formatVnd(result.electricDifference)}
              </p>
            </div>
          </div>

          <Link
            href={`/tim-kiem?price=0-${result.recommendedMaxMillion}`}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#CDA533] px-5 py-3 text-sm font-bold text-[#1A2D25] transition-colors hover:bg-[#B89124]"
          >
            <span>
              Xem căn hộ giá gốc dưới{" "}
              {result.recommendedMaxMillion.toLocaleString("vi-VN")} triệu/tháng
            </span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {/* Bảng so sánh chi tiết */}
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <h3 className="font-headline text-base font-bold text-[#1E332A]">
            So sánh tiền điện ({result.kwh} kWh/tháng)
          </h3>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex items-center justify-between rounded-xl bg-[#FAF7EE] px-3.5 py-2.5">
              <span className="font-medium text-stone-700">
                Điện dịch vụ ({formatVnd(serviceElectricRate)}/kWh)
              </span>
              <span className="font-bold tabular-nums text-[#1E332A]">
                {formatVnd(result.serviceElectricTotal)}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-[#F3F6F4] px-3.5 py-2.5">
              <span className="font-medium text-stone-700">
                Bậc thang EVN + VAT 8% (TB ~{formatVnd(result.evnBill.averagePerKwh)}/kWh)
              </span>
              <span className="font-bold tabular-nums text-[#2D4A3E]">
                {formatVnd(result.evnBill.totalWithVat)}
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-1.5 border-t border-stone-100 pt-3 text-xs text-stone-600">
            {result.evnBill.tiers.map((t) => (
              <div key={t.tier} className="flex items-center justify-between">
                <span>
                  {t.label}: {t.kwh} kWh × {formatVnd(t.unitPrice)}
                </span>
                <span className="font-semibold tabular-nums">
                  {formatVnd(t.amount)}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between pt-1 font-medium text-stone-700">
              <span>Thuế GTGT (VAT 8%)</span>
              <span className="tabular-nums">{formatVnd(result.evnBill.vatAmount)}</span>
            </div>
          </div>

          <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-stone-500">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B89124]" />
            <span>
              Số liệu tính theo biểu giá điện sinh hoạt EVN tham chiếu và mức
              tiêu thụ ước lượng; hóa đơn thực tế phụ thuộc công tơ và thói quen
              sử dụng từng hộ.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
