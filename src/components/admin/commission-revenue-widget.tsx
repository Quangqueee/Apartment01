"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Clock,
  DollarSign,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { ADMIN_PATH } from "@/lib/constants";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  formatVnd,
  formatVndCompact,
  getDealLeadSourceMeta,
  type DealsRevenueSummary,
} from "@/lib/deals";

export default function AdminCommissionRevenueWidget() {
  const { user, userData } = useAuth();
  const [summary, setSummary] = useState<DealsRevenueSummary | null>(null);
  const [loading, setLoading] = useState(true);

  const isAdmin =
    userData?.role === "admin" || userData?.role === "director";

  useEffect(() => {
    let cancelled = false;
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }

    user
      .getIdToken()
      .then((token) =>
        fetch("/api/deals", {
          headers: { Authorization: `Bearer ${token}` },
        }),
      )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.summary) {
          setSummary(data.summary);
        }
      })
      .catch((err) => {
        console.warn("AdminCommissionRevenueWidget fetch error:", err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, isAdmin]);

  if (!isAdmin) return null;

  return (
    <Card className="border-emerald-200/80 bg-gradient-to-br from-emerald-50/40 via-white to-teal-50/30 shadow-sm overflow-hidden rounded-2xl">
      <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-emerald-100/80">
        <div>
          <CardTitle className="flex items-center gap-2 text-base font-bold text-emerald-950">
            <Wallet className="h-5 w-5 text-emerald-700" />
            Doanh thu Hoa hồng &amp; Cảnh báo Tiến độ
          </CardTitle>
          <p className="text-xs text-stone-500 mt-0.5">
            Tổng hợp thu hoa hồng từ chủ nhà theo đợt, đối soát chi CTV và hợp
            đồng sắp đến hạn tái ký.
          </p>
        </div>

        <Link
          href={`/${ADMIN_PATH}/deals`}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0b3b2c] px-3.5 text-xs font-bold text-emerald-100 hover:bg-[#114e3a] transition-colors shrink-0"
        >
          Xem chi tiết Deal &amp; Hoa hồng
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
          <div className="flex flex-col justify-between rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/75 via-white to-white p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                Thực thu chủ nhà
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                <DollarSign className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2.5">
              <p className="text-2xl font-black tracking-tight text-emerald-900">
                {loading ? "..." : formatVndCompact(summary?.totalGrossReceived)}
              </p>
              <p className="mt-1 text-[11px] font-medium text-emerald-900/70">
                Dự kiến:{" "}
                <strong className="text-emerald-950">
                  {loading ? "..." : formatVnd(summary?.totalGrossExpected)}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-teal-200/90 bg-gradient-to-br from-teal-50/75 via-white to-white p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800">
                Chờ thu / Quá hạn
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-100 text-teal-800">
                <Clock className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2.5">
              <p className="text-2xl font-black tracking-tight text-teal-950">
                {loading
                  ? "..."
                  : formatVndCompact(
                      (summary?.totalGrossPending || 0) +
                        (summary?.totalGrossOverdue || 0),
                    )}
              </p>
              <p className="mt-1 text-[11px] font-medium text-teal-900/70">
                Quá hạn:{" "}
                <strong
                  className={
                    (summary?.totalGrossOverdue || 0) > 0
                      ? "text-rose-600 font-bold"
                      : "text-teal-950"
                  }
                >
                  {loading ? "..." : formatVnd(summary?.totalGrossOverdue)}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-sky-200/90 bg-gradient-to-br from-sky-50/80 via-white to-white p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-sky-800">
                Chi hoa hồng CTV
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-100 text-sky-800">
                <Users className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2.5">
              <p className="text-2xl font-black tracking-tight text-sky-900">
                {loading ? "..." : formatVndCompact(summary?.totalCtvPaid)}
              </p>
              <p className="mt-1 text-[11px] font-medium text-sky-900/70">
                Còn nợ CTV:{" "}
                <strong className="text-sky-950">
                  {loading ? "..." : formatVnd(summary?.totalCtvUnpaid)}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-emerald-700/60 bg-gradient-to-br from-[#0b3b2c] via-[#114e3a] to-[#0c3c4c] p-4 text-white shadow-md">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-200">
                Lợi nhuận ròng
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-emerald-200">
                <TrendingUp className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2.5">
              <p className="text-2xl font-black tracking-tight text-emerald-100">
                {loading ? "..." : formatVndCompact(summary?.netReceivedProfit)}
              </p>
              <p className="mt-1 text-[11px] text-emerald-100/75">
                {summary?.signedOrBetterDeals || 0} hợp đồng đang hiệu lực
              </p>
            </div>
          </div>
        </div>

        {summary &&
          (summary.overdueInstallmentCount > 0 ||
            summary.dueSoonInstallmentCount > 0 ||
            summary.expiringLeaseCount > 0) && (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              {summary.overdueInstallmentCount > 0 && (
                <Link
                  href={`/${ADMIN_PATH}/deals`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-rose-50 px-3 py-1 font-bold text-rose-700 hover:bg-rose-100"
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {summary.overdueInstallmentCount} đợt HH quá hạn chưa thu
                </Link>
              )}
              {summary.dueSoonInstallmentCount > 0 && (
                <Link
                  href={`/${ADMIN_PATH}/deals`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-teal-300 bg-teal-50 px-3 py-1 font-bold text-teal-800 hover:bg-teal-100"
                >
                  {summary.dueSoonInstallmentCount} đợt HH sắp đến hạn (≤ 7 ngày)
                </Link>
              )}
              {summary.expiringLeaseCount > 0 && (
                <Link
                  href={`/${ADMIN_PATH}/deals`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  {summary.expiringLeaseCount} hợp đồng sắp hết hạn tái ký (≤ 45 ngày)
                </Link>
              )}
            </div>
          )}

        {summary && summary.byLeadSource?.length > 0 && (
          <div className="rounded-xl border border-emerald-100 bg-white/85 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-950">
                Hiệu quả theo nguồn Lead
              </h4>
              <span className="text-[11px] text-stone-500">
                Số deal chốt &amp; tổng hoa hồng dự kiến
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
              {summary.byLeadSource.map((item) => {
                const meta = getDealLeadSourceMeta(item.leadSource);
                return (
                  <div
                    key={item.leadSource}
                    className="rounded-lg border border-stone-200/80 bg-stone-50/70 px-3 py-2 flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                      >
                        {item.label}
                      </span>
                      <span className="text-[11px] font-semibold text-stone-600">
                        {item.dealCount} deal
                      </span>
                    </div>
                    <p className="text-sm font-black text-emerald-900">
                      {formatVndCompact(item.totalCommission)}
                    </p>
                  </div>
                );
              })}
            </div>
            {summary.byCampaign?.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-stone-100 text-[11px]">
                <span className="font-semibold text-stone-500">
                  Top chiến dịch:
                </span>
                {summary.byCampaign.slice(0, 5).map((camp) => (
                  <span
                    key={`${camp.leadSource}:${camp.utmCampaign}`}
                    className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-0.5 font-medium text-stone-700"
                  >
                    <span>{camp.utmCampaign}</span>
                    <strong className="text-emerald-800">
                      ({camp.dealCount} · {formatVndCompact(camp.totalCommission)})
                    </strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
