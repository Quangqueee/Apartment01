"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  DollarSign,
  Landmark,
  Loader2,
  Pencil,
  Phone,
  PlusCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import DealFormDialog from "@/components/admin/deal-form-dialog";
import {
  DEAL_STAGES,
  RENEWAL_STATUSES,
  formatVnd,
  formatVndCompact,
  getDealStageMeta,
  getInstallmentUrgency,
  getLeaseRenewalAlert,
  summarizeDealsRevenue,
  todayIsoVietnam,
  type DealRecord,
  type DealStage,
  type DealsRevenueSummary,
  type RenewalStatus,
} from "@/lib/deals";
import { cn } from "@/lib/utils";
import { copyTextNow } from "@/lib/web-share";

type ActiveTab = "all" | "due_alerts" | "ctv_unpaid" | "renewals";

export default function AdminDealsPage() {
  const { user, userData, loading } = useAuth();
  const { toast } = useToast();

  const [deals, setDeals] = useState<DealRecord[]>([]);
  const [fetching, setFetching] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>("all");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [monthFilter, setMonthFilter] = useState<string>("");
  const [searchTerm, setSearchTerm] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedBankDealId, setCopiedBankDealId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingDeal, setEditingDeal] = useState<DealRecord | null>(null);
  const [sendingDigest, setSendingDigest] = useState(false);

  const handleSendTelegramDigest = async () => {
    if (!user || sendingDigest) return;
    setSendingDigest(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/telegram/admin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "digest" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Không thể gửi bản tin Telegram.");
      }
      const s = data.stats || {};
      toast({
        title: "Đã gửi bản tin nhắc hạn tới nhóm Telegram!",
        description: `${s.todayBookingsCount || 0} lịch hôm nay · ${(s.overdueLandlordCount || 0) + (s.dueSoonLandlordCount || 0)} đợt thu HH · ${s.pendingCtvPayoutCount || 0} chi CTV · ${s.expiringLeasesCount || 0} HĐ sắp hết hạn · ${s.newUsersTodayCount || 0} TK mới · ${s.newCtvRequestsTodayCount || 0} đơn CTV.`,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Gửi Telegram thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSendingDigest(false);
    }
  };

  const isAdmin =
    userData?.role === "admin" || userData?.role === "director";

  const loadDeals = useCallback(async () => {
    if (!user || !isAdmin) {
      setFetching(false);
      return;
    }
    setFetching(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/deals", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể tải danh sách.");
      setDeals(Array.isArray(data.deals) ? data.deals : []);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi tải dữ liệu Deal",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setFetching(false);
    }
  }, [user, isAdmin, toast]);

  useEffect(() => {
    if (!loading) void loadDeals();
  }, [loading, loadDeals]);

  const todayIso = useMemo(() => todayIsoVietnam(), []);

  const summary: DealsRevenueSummary = useMemo(
    () => summarizeDealsRevenue(deals, { monthFilter, todayIso }),
    [deals, monthFilter, todayIso],
  );

  // Danh sách các tháng có dữ liệu để chọn nhanh
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    deals.forEach((d) => {
      (d.installments || []).forEach((i) => {
        if (i.dueDate && i.dueDate.length >= 7) set.add(i.dueDate.slice(0, 7));
        if (i.landlordPaidAt && i.landlordPaidAt.length >= 7) {
          set.add(i.landlordPaidAt.slice(0, 7));
        }
      });
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [deals]);

  const filteredDeals = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return deals.filter((deal) => {
      if (activeTab === "due_alerts") {
        if (deal.stage === "cancelled") return false;
        const hasAlert = (deal.installments || []).some((inst) => {
          const u = getInstallmentUrgency(inst, todayIso);
          return u.status === "overdue" || u.status === "due_soon";
        });
        if (!hasAlert) return false;
      } else if (activeTab === "ctv_unpaid") {
        if (deal.stage === "cancelled") return false;
        const hasUnpaidCtv = (deal.installments || []).some(
          (inst) => inst.ctvStatus === "unpaid" && inst.ctvAmount > 0,
        );
        if (!hasUnpaidCtv) return false;
      } else if (activeTab === "renewals") {
        const renewal = getLeaseRenewalAlert(deal, todayIso);
        if (!renewal.isExpiringSoon && !renewal.isExpired) return false;
      }

      if (stageFilter !== "all" && deal.stage !== stageFilter) return false;

      if (monthFilter) {
        const matchMonth = (deal.installments || []).some(
          (i) =>
            i.dueDate?.slice(0, 7) === monthFilter ||
            i.landlordPaidAt?.slice(0, 7) === monthFilter,
        );
        if (!matchMonth) return false;
      }

      if (!q) return true;
      const blob = [
        deal.code,
        deal.apartmentCode,
        deal.apartmentTitle,
        deal.district,
        deal.clientName,
        deal.clientPhone,
        deal.ctvName,
        deal.landlordName,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(q);
    });
  }, [deals, activeTab, stageFilter, monthFilter, searchTerm, todayIso]);

  const handleToggleInstallment = async (
    dealId: string,
    installmentId: string,
    side: "landlord" | "ctv",
    nextStatus: string,
  ) => {
    if (!user) return;
    const key = `${dealId}-${installmentId}-${side}`;
    setBusyKey(key);
    try {
      const token = await user.getIdToken();
      const body =
        side === "landlord"
          ? {
              action: "toggle_landlord",
              installmentId,
              landlordStatus: nextStatus,
            }
          : {
              action: "toggle_ctv",
              installmentId,
              ctvStatus: nextStatus,
            };

      const res = await fetch(`/api/deals/${encodeURIComponent(dealId)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể cập nhật đợt.");

      setDeals((prev) =>
        prev.map((d) =>
          d.id === dealId
            ? {
                ...d,
                installments: data.installments || d.installments,
                stage: data.stage || d.stage,
                ...(typeof data.totalLandlordCommission === "number"
                  ? { totalLandlordCommission: data.totalLandlordCommission }
                  : {}),
                ...(typeof data.totalCtvCommission === "number"
                  ? { totalCtvCommission: data.totalCtvCommission }
                  : {}),
              }
            : d,
        ),
      );
      toast({
        title:
          side === "landlord"
            ? nextStatus === "received"
              ? "Đã xác nhận thu tiền chủ nhà!"
              : nextStatus === "cancelled"
                ? "Đã ngắt đợt thanh toán này."
                : "Đã khôi phục về chờ thu."
            : nextStatus === "paid"
              ? "Đã xác nhận chi hoa hồng CTV!"
              : nextStatus === "cancelled"
                ? "Đã ngắt chi CTV cho đợt này."
                : "Đã chuyển lại trạng thái chưa chi CTV.",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Cập nhật thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleStopRemaining = async (deal: DealRecord) => {
    if (!user) return;
    const pendingCount = (deal.installments || []).filter(
      (i) => i.landlordStatus === "pending",
    ).length;
    if (pendingCount === 0) return;

    const reason = window.prompt(
      `Ngắt ${pendingCount} đợt hoa hồng chưa thu còn lại của hợp đồng ${deal.code}?\n(Các đợt đã thu/chi trước đó vẫn giữ nguyên trong báo cáo doanh thu)\n\nNhập lý do ngắt (tùy chọn):`,
      "Khách dừng thanh toán / trả phòng sớm",
    );
    if (reason === null) return;

    setBusyKey(`${deal.id}-stop`);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/deals/${encodeURIComponent(deal.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: "stop_remaining",
          reason: reason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể ngắt tiến độ.");

      setDeals((prev) =>
        prev.map((d) =>
          d.id === deal.id
            ? {
                ...d,
                installments: data.installments || d.installments,
                stage: data.stage || "terminated",
                renewalStatus: "ended",
                terminatedAt: data.terminatedAt,
                terminationReason: data.terminationReason,
                totalLandlordCommission: data.totalLandlordCommission,
                totalCtvCommission: data.totalCtvCommission,
              }
            : d,
        ),
      );
      toast({
        title: `Đã ngắt ${pendingCount} đợt còn lại của ${deal.code}`,
        description:
          "Doanh thu các đợt đã thu trước đó vẫn được bảo toàn chính xác.",
        className: "bg-amber-50 text-amber-950 border-amber-200",
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Ngắt tiến độ thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickStageChange = async (dealId: string, stage: DealStage) => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/deals/${encodeURIComponent(dealId)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "update_stage", stage }),
      });
      if (!res.ok) throw new Error("Không thể đổi trạng thái.");
      setDeals((prev) =>
        prev.map((d) => (d.id === dealId ? { ...d, stage } : d)),
      );
    } catch (err) {
      toast({
        variant: "destructive",
        title: err instanceof Error ? err.message : "Lỗi cập nhật.",
      });
    }
  };

  const handleQuickRenewalChange = async (
    dealId: string,
    renewalStatus: RenewalStatus,
  ) => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/deals/${encodeURIComponent(dealId)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "update_renewal", renewalStatus }),
      });
      if (!res.ok) throw new Error("Không thể cập nhật trạng thái tái ký.");
      setDeals((prev) =>
        prev.map((d) => (d.id === dealId ? { ...d, renewalStatus } : d)),
      );
      toast({ title: "Đã cập nhật trạng thái tái ký hợp đồng." });
    } catch (err) {
      toast({
        variant: "destructive",
        title: err instanceof Error ? err.message : "Lỗi cập nhật.",
      });
    }
  };

  const handleDeleteDeal = async (dealId: string) => {
    if (!user) return;
    if (!window.confirm(`Xóa hợp đồng ${dealId}? Hành động này không thể hoàn tác.`)) {
      return;
    }
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/deals/${encodeURIComponent(dealId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Không thể xóa hợp đồng.");
      setDeals((prev) => prev.filter((d) => d.id !== dealId));
      toast({ title: `Đã xóa hợp đồng ${dealId}.` });
    } catch (err) {
      toast({
        variant: "destructive",
        title: err instanceof Error ? err.message : "Lỗi xóa hợp đồng.",
      });
    }
  };

  const chartData = useMemo(
    () =>
      summary.monthlySeries.map((pt) => ({
        label: pt.label,
        "Thực thu chủ nhà (tr)": Number((pt.grossReceived / 1_000_000).toFixed(2)),
        "Chi CTV (tr)": Number((pt.ctvPaid / 1_000_000).toFixed(2)),
        "Lợi nhuận ròng (tr)": Number((pt.netReceived / 1_000_000).toFixed(2)),
      })),
    [summary.monthlySeries],
  );

  if (loading || fetching) {
    return (
      <div className="flex items-center justify-center py-24 text-stone-500 gap-2">
        <Loader2 className="h-6 w-6 animate-spin text-[#b8922a]" />
        <span>Đang tải báo cáo Doanh thu Hoa hồng &amp; Deal...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Tiêu đề & hành động */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 flex items-center gap-2.5">
            <Wallet className="h-7 w-7 text-[#9b8052]" />
            Deal, Doanh thu Hoa hồng &amp; Nhắc tái ký
          </h1>
          <p className="text-sm text-stone-500 mt-1">
            Kiểm soát thu hoa hồng chủ nhà theo tiến độ từng đợt, đối soát chi
            CTV, lợi nhuận ròng công ty và cảnh báo hợp đồng sắp hết hạn.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Lọc doanh thu theo tháng"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="h-10 rounded-xl border border-stone-200 bg-white px-3 text-xs sm:text-sm font-semibold text-stone-800 outline-none focus:border-[#b8922a]"
          >
            <option value="">Tất cả thời gian</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                Tháng {m.slice(5)}/{m.slice(0, 4)}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="outline"
            onClick={() => void handleSendTelegramDigest()}
            disabled={sendingDigest}
            className="h-10 rounded-xl border-sky-200 text-sky-800 hover:bg-sky-50 gap-1.5 text-xs font-semibold"
          >
            {sendingDigest ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Gửi nhắc hạn Telegram
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={loadDeals}
            className="h-10 rounded-xl gap-1.5 text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Làm mới
          </Button>

          <Button
            type="button"
            onClick={() => {
              setEditingDeal(null);
              setFormOpen(true);
            }}
            className="h-10 rounded-xl bg-stone-900 hover:bg-stone-800 text-[#f3d684] font-bold px-4 gap-2"
          >
            <PlusCircle className="h-4 w-4" /> Tạo Deal / Hợp đồng
          </Button>
        </div>
      </div>

      {/* 4 Thẻ KPI Doanh thu Hoa hồng — Bảng màu Mệnh Mộc (Xanh lục bảo / Xanh rừng sâu + Thủy xanh dương tương sinh) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
        <div className="flex flex-col justify-between rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/75 via-white to-white p-5 shadow-[0_4px_20px_rgba(6,78,59,0.06)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
              Thực thu Chủ nhà
            </span>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100/90 text-emerald-800">
              <DollarSign className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3">
            <p className="text-2xl sm:text-[26px] font-black tracking-tight text-emerald-900">
              {formatVndCompact(summary.totalGrossReceived)}
            </p>
            <p className="mt-1.5 text-xs font-medium text-emerald-800/75">
              Tổng dự kiến:{" "}
              <strong className="text-emerald-950">
                {formatVnd(summary.totalGrossExpected)}
              </strong>
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-teal-200/90 bg-gradient-to-br from-teal-50/75 via-white to-white p-5 shadow-[0_4px_20px_rgba(13,148,136,0.06)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-800">
              Chờ thu &amp; Quá hạn
            </span>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-100/90 text-teal-800">
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3">
            <p className="text-2xl sm:text-[26px] font-black tracking-tight text-teal-950">
              {formatVndCompact(
                summary.totalGrossPending + summary.totalGrossOverdue,
              )}
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-teal-900/75">
              <span>Quá hạn:</span>
              <strong
                className={
                  summary.totalGrossOverdue > 0
                    ? "rounded-md bg-rose-100 px-1.5 py-0.5 text-rose-700 font-bold"
                    : "text-teal-900"
                }
              >
                {formatVnd(summary.totalGrossOverdue)} (
                {summary.overdueInstallmentCount} đợt)
              </strong>
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-sky-200/90 bg-gradient-to-br from-sky-50/80 via-white to-white p-5 shadow-[0_4px_20px_rgba(3,105,161,0.06)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-800">
              Chi hoa hồng CTV
            </span>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-100/90 text-sky-800">
              <Users className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3">
            <p className="text-2xl sm:text-[26px] font-black tracking-tight text-sky-900">
              {formatVndCompact(summary.totalCtvPaid)}
            </p>
            <p className="mt-1.5 text-xs font-medium text-sky-900/75">
              Còn nợ CTV:{" "}
              <strong className="text-sky-950">
                {formatVnd(summary.totalCtvUnpaid)}
              </strong>
            </p>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-emerald-700/60 bg-gradient-to-br from-[#0b3b2c] via-[#114e3a] to-[#0c3c4c] p-5 text-white shadow-[0_10px_28px_rgba(11,59,44,0.22)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-200">
              Lợi nhuận ròng công ty
            </span>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-emerald-200">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3">
            <p className="text-2xl sm:text-[26px] font-black tracking-tight text-emerald-100">
              {formatVndCompact(summary.netReceivedProfit)}
            </p>
            <p className="mt-1.5 text-xs text-emerald-100/75">
              Dự kiến ròng:{" "}
              <strong className="text-white">
                {formatVnd(summary.netExpectedProfit)}
              </strong>
            </p>
          </div>
        </div>
      </div>

      {/* Biểu đồ doanh thu hoa hồng theo tháng */}
      {chartData.length > 0 && (
        <Card className="border-emerald-200/70 bg-white shadow-xs rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold text-emerald-950">
              Biểu đồ Doanh thu Hoa hồng theo tháng (triệu VND)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e6f2ed" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    dataKey="Thực thu chủ nhà (tr)"
                    fill="#10b981"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="Chi CTV (tr)"
                    fill="#0284c7"
                    radius={[6, 6, 0, 0]}
                  />
                  <Bar
                    dataKey="Lợi nhuận ròng (tr)"
                    fill="#0f4c3a"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 4 Tab cảnh báo & lọc */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab("all")}
          className={cn(
            "rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold border transition-colors",
            activeTab === "all"
              ? "border-stone-900 bg-stone-900 text-white"
              : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50",
          )}
        >
          Tất cả Deal ({deals.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("due_alerts")}
          className={cn(
            "rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold border transition-colors inline-flex items-center gap-1.5",
            activeTab === "due_alerts"
              ? "border-rose-600 bg-rose-600 text-white"
              : "border-rose-200 bg-white text-rose-700 hover:bg-rose-50",
          )}
        >
          <Clock className="h-3.5 w-3.5" />
          Quá hạn / Sắp đến hạn thu ({summary.overdueInstallmentCount + summary.dueSoonInstallmentCount})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("ctv_unpaid")}
          className={cn(
            "rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold border transition-colors",
            activeTab === "ctv_unpaid"
              ? "border-blue-600 bg-blue-600 text-white"
              : "border-blue-200 bg-white text-blue-700 hover:bg-blue-50",
          )}
        >
          Còn nợ chi CTV
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("renewals")}
          className={cn(
            "rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold border transition-colors inline-flex items-center gap-1.5",
            activeTab === "renewals"
              ? "border-amber-600 bg-amber-600 text-white"
              : "border-amber-200 bg-white text-amber-800 hover:bg-amber-50",
          )}
        >
          <CalendarClock className="h-3.5 w-3.5" />
          Nhắc tái ký HĐ ≤ 45 ngày ({summary.expiringLeaseCount})
        </button>
      </div>

      {/* Tìm kiếm & Lọc trạng thái phễu */}
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm mã DL-, mã căn, tên khách, CTV, chủ nhà..."
            className="w-full h-10 rounded-xl border border-stone-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-[#b8922a]"
          />
        </div>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="h-10 rounded-xl border border-stone-200 bg-white px-3 text-sm outline-none focus:border-[#b8922a] sm:w-52"
        >
          <option value="all">Tất cả giai đoạn Deal</option>
          {DEAL_STAGES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {/* Danh sách Deal & Tiến độ thanh toán hoa hồng */}
      {filteredDeals.length === 0 ? (
        <div className="rounded-3xl border border-stone-200 bg-white p-10 text-center space-y-4">
          <Wallet className="mx-auto h-10 w-10 text-stone-300" />
          <h2 className="text-lg font-bold text-stone-900">
            {deals.length === 0
              ? "Chưa có Hợp đồng / Deal nào được ghi nhận"
              : "Không có Deal nào trong mục lọc hiện tại"}
          </h2>
          <p className="text-sm text-stone-500 max-w-md mx-auto">
            Tạo Deal mới khi có khách giữ cọc / ký hợp đồng để hệ thống tự động
            theo dõi ngày chủ nhà thanh toán hoa hồng theo từng đợt và nhắc tái ký.
          </p>
          <Button
            type="button"
            onClick={() => {
              setEditingDeal(null);
              setFormOpen(true);
            }}
            className="rounded-full bg-stone-900 text-[#f3d684] hover:bg-stone-800 px-6 gap-2"
          >
            <PlusCircle className="h-4 w-4" /> Tạo Deal đầu tiên
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredDeals.map((deal) => {
            const stageMeta = getDealStageMeta(deal.stage);
            const renewal = getLeaseRenewalAlert(deal, todayIso);

            return (
              <div
                key={deal.id}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs space-y-4"
              >
                {/* Header Deal */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-stone-900 px-2 py-0.5 font-mono text-[11px] font-bold text-[#f3d684]">
                        {deal.code}
                      </span>
                      {deal.apartmentCode && (
                        <span className="rounded-md bg-stone-100 px-2 py-0.5 font-mono text-[11px] font-bold text-stone-700">
                          {deal.apartmentCode}
                        </span>
                      )}
                      <span
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
                          stageMeta.badgeClass,
                        )}
                      >
                        {stageMeta.label}
                      </span>
                      {(renewal.isExpiringSoon || renewal.isExpired) && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          <CalendarClock className="h-3 w-3" />
                          {renewal.isExpired
                            ? `Đã hết hạn ${Math.abs(renewal.daysLeft || 0)} ngày`
                            : `Còn ${renewal.daysLeft} ngày hết HĐ`}
                        </span>
                      )}
                    </div>

                    <h3 className="text-base sm:text-lg font-bold text-stone-900">
                      {deal.apartmentTitle}
                      {deal.district ? ` · ${deal.district}` : ""}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-600">
                      <span>
                        Khách: <strong className="text-stone-900">{deal.clientName}</strong>
                        {deal.clientPhone ? ` (${deal.clientPhone})` : ""}
                      </span>
                      {deal.ctvName && (
                        <span>
                          CTV: <strong className="text-blue-700">{deal.ctvName}</strong>{" "}
                          ({deal.ctvSplitPercent}%)
                        </span>
                      )}
                      {deal.landlordName && (
                        <span>
                          Chủ nhà: <strong className="text-stone-900">{deal.landlordName}</strong>
                          {deal.landlordPhone && (
                            <a
                              href={`tel:${deal.landlordPhone.replace(/[^\d]/g, "")}`}
                              className="ml-1 inline-flex items-center gap-0.5 text-emerald-700 hover:underline font-semibold"
                            >
                              <Phone className="h-3 w-3" /> {deal.landlordPhone}
                            </a>
                          )}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-stone-500">
                      <span>
                        Giá thuê: <strong className="text-stone-900">{formatVnd(deal.monthlyRent)}/tháng</strong>
                      </span>
                      <span>
                        HĐ: <strong>{deal.leaseStartDate}</strong> →{" "}
                        <strong>{deal.leaseEndDate}</strong> ({deal.leaseMonths} tháng)
                      </span>
                      <span>
                        Đóng tiền: <strong>{deal.paymentCycleMonths} tháng/lần</strong>
                      </span>
                    </div>
                  </div>

                  {/* Hành động nhanh */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Giai đoạn ${deal.code}`}
                      value={deal.stage}
                      onChange={(e) =>
                        handleQuickStageChange(deal.id, e.target.value as DealStage)
                      }
                      className="h-9 rounded-xl border border-stone-300 bg-stone-50 px-2.5 text-xs font-semibold text-stone-800 outline-none"
                    >
                      {DEAL_STAGES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>

                    {(renewal.isExpiringSoon || renewal.isExpired || activeTab === "renewals") && (
                      <select
                        aria-label={`Tái ký ${deal.code}`}
                        value={deal.renewalStatus || "none"}
                        onChange={(e) =>
                          handleQuickRenewalChange(
                            deal.id,
                            e.target.value as RenewalStatus,
                          )
                        }
                        className="h-9 rounded-xl border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 outline-none"
                      >
                        {RENEWAL_STATUSES.map((r) => (
                          <option key={r.value} value={r.value}>
                            Tái ký: {r.label}
                          </option>
                        ))}
                      </select>
                    )}

                    {(deal.installments || []).some(
                      (i) => i.landlordStatus === "pending",
                    ) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyKey === `${deal.id}-stop`}
                        onClick={() => handleStopRemaining(deal)}
                        className="h-9 rounded-xl border-orange-300 bg-orange-50 text-xs font-semibold text-orange-800 hover:bg-orange-100 gap-1.5"
                      >
                        <Ban className="h-3.5 w-3.5" /> Ngắt tiến độ
                      </Button>
                    )}

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingDeal(deal);
                        setFormOpen(true);
                      }}
                      className="h-9 rounded-xl text-xs gap-1.5"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Sửa
                    </Button>

                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => handleDeleteDeal(deal.id)}
                      className="h-9 w-9 rounded-xl text-stone-400 hover:text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                {(deal.ctvBankName ||
                  deal.ctvBankAccountNumber ||
                  deal.ctvBankAccountName) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200/80 bg-sky-50/55 px-3.5 py-2.5 text-xs text-sky-950">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="inline-flex items-center gap-1.5 font-bold text-sky-900">
                        <Landmark className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                        STK CTV:
                      </span>
                      {deal.ctvBankName && (
                        <span className="rounded bg-white px-2 py-0.5 font-bold text-sky-900 border border-sky-200/70">
                          {deal.ctvBankName}
                        </span>
                      )}
                      {deal.ctvBankAccountNumber && (
                        <span className="font-mono font-extrabold tracking-wide text-stone-900">
                          {deal.ctvBankAccountNumber}
                        </span>
                      )}
                      {deal.ctvBankAccountName && (
                        <span className="font-semibold text-sky-900/90">
                          · {deal.ctvBankAccountName}
                        </span>
                      )}
                    </div>
                    {deal.ctvBankAccountNumber && (
                      <button
                        type="button"
                        onClick={() => {
                          const ok = copyTextNow(
                            deal.ctvBankAccountNumber!.replace(/\s+/g, ""),
                          );
                          if (ok) {
                            setCopiedBankDealId(deal.id);
                            toast({
                              title: "Đã sao chép số tài khoản CTV!",
                              description: `${deal.ctvBankName || ""} · ${deal.ctvBankAccountNumber} · ${deal.ctvBankAccountName || ""}`,
                            });
                            window.setTimeout(
                              () => setCopiedBankDealId(null),
                              1800,
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100 transition-colors"
                      >
                        {copiedBankDealId === deal.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600" /> Đã copy STK
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copy STK
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {deal.terminationReason && (
                  <div className="flex items-center gap-2 rounded-xl border border-orange-200 bg-orange-50/70 px-3.5 py-2 text-xs text-orange-900">
                    <Ban className="h-3.5 w-3.5 shrink-0 text-orange-600" />
                    <span>
                      <strong>Đã ngắt tiến độ{deal.terminatedAt ? ` (${deal.terminatedAt})` : ""}:</strong>{" "}
                      {deal.terminationReason}
                    </span>
                  </div>
                )}

                {/* Bảng tiến độ thanh toán hoa hồng 2 vế */}
                <div className="overflow-x-auto rounded-xl border border-stone-200/80">
                  <table className="w-full min-w-[660px] text-left text-xs">
                    <thead className="bg-stone-50 text-stone-500 border-b border-stone-200/80">
                      <tr>
                        <th className="px-3.5 py-2.5 font-bold">Đợt thanh toán</th>
                        <th className="px-3.5 py-2.5 font-bold">Ngày đến hạn</th>
                        <th className="px-3.5 py-2.5 font-bold">Vế 1 · Thu Chủ nhà</th>
                        <th className="px-3.5 py-2.5 font-bold">Vế 2 · Chi CTV</th>
                        <th className="px-3.5 py-2.5 font-bold text-right">Ròng công ty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {(deal.installments || []).map((inst) => {
                        const urgency = getInstallmentUrgency(inst, todayIso);
                        const isCancelled = inst.landlordStatus === "cancelled";
                        const netInst = isCancelled
                          ? 0
                          : inst.landlordAmount -
                            (inst.ctvStatus === "na" ||
                            inst.ctvStatus === "cancelled"
                              ? 0
                              : inst.ctvAmount);

                        return (
                          <tr
                            key={inst.id}
                            className={cn(
                              isCancelled
                                ? "bg-stone-50/80 text-stone-400"
                                : urgency.status === "overdue"
                                  ? "bg-rose-50/50"
                                  : urgency.status === "due_soon"
                                    ? "bg-amber-50/40"
                                    : "bg-white",
                            )}
                          >
                            <td
                              className={cn(
                                "px-3.5 py-2.5 font-semibold",
                                isCancelled
                                  ? "line-through text-stone-400"
                                  : "text-stone-900",
                              )}
                            >
                              {inst.label}
                            </td>
                            <td className="px-3.5 py-2.5 whitespace-nowrap">
                              <span
                                className={cn(
                                  "font-mono font-semibold",
                                  isCancelled
                                    ? "line-through text-stone-400"
                                    : "text-stone-800",
                                )}
                              >
                                {inst.dueDate}
                              </span>
                              {isCancelled && (
                                <span className="ml-1.5 rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-bold text-stone-600">
                                  Đã ngắt
                                </span>
                              )}
                              {urgency.status === "overdue" && (
                                <span className="ml-1.5 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  Quá hạn {Math.abs(urgency.daysDiff || 0)} ngày
                                </span>
                              )}
                              {urgency.status === "due_soon" && (
                                <span className="ml-1.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  Còn {urgency.daysDiff} ngày
                                </span>
                              )}
                            </td>

                            {/* Vế 1: Thu chủ nhà */}
                            <td className="px-3.5 py-2.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className={cn(
                                    "font-bold whitespace-nowrap",
                                    isCancelled
                                      ? "line-through text-stone-400"
                                      : "text-stone-900",
                                  )}
                                >
                                  {formatVnd(inst.landlordAmount)}
                                </span>
                                {isCancelled ? (
                                  <button
                                    type="button"
                                    disabled={
                                      busyKey === `${deal.id}-${inst.id}-landlord`
                                    }
                                    onClick={() =>
                                      handleToggleInstallment(
                                        deal.id,
                                        inst.id,
                                        "landlord",
                                        "pending",
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-100 whitespace-nowrap"
                                  >
                                    <RotateCcw className="h-3 w-3" /> Khôi phục
                                  </button>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={
                                        busyKey === `${deal.id}-${inst.id}-landlord`
                                      }
                                      onClick={() =>
                                        handleToggleInstallment(
                                          deal.id,
                                          inst.id,
                                          "landlord",
                                          inst.landlordStatus === "received"
                                            ? "pending"
                                            : "received",
                                        )
                                      }
                                      className={cn(
                                        "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap",
                                        inst.landlordStatus === "received"
                                          ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                                          : "bg-stone-900 text-white hover:bg-emerald-600",
                                      )}
                                    >
                                      {inst.landlordStatus === "received" ? (
                                        <>
                                          <CheckCircle2 className="h-3 w-3" /> Đã thu{" "}
                                          {inst.landlordPaidAt
                                            ? `(${inst.landlordPaidAt.slice(5)})`
                                            : ""}
                                        </>
                                      ) : (
                                        "Xác nhận đã thu"
                                      )}
                                    </button>
                                    {inst.landlordStatus === "pending" && (
                                      <button
                                        type="button"
                                        title="Ngắt riêng đợt này (khách không đóng)"
                                        disabled={
                                          busyKey === `${deal.id}-${inst.id}-landlord`
                                        }
                                        onClick={() =>
                                          handleToggleInstallment(
                                            deal.id,
                                            inst.id,
                                            "landlord",
                                            "cancelled",
                                          )
                                        }
                                        className="inline-flex items-center gap-0.5 rounded-lg border border-orange-200 bg-orange-50 px-2 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-100 whitespace-nowrap"
                                      >
                                        <Ban className="h-3 w-3" /> Ngắt
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>

                            {/* Vế 2: Chi CTV */}
                            <td className="px-3.5 py-2.5">
                              {inst.ctvStatus === "na" || inst.ctvAmount <= 0 ? (
                                <span className="text-stone-400">Không có CTV</span>
                              ) : inst.ctvStatus === "cancelled" ? (
                                <span className="line-through text-stone-400">
                                  {formatVnd(inst.ctvAmount)} · Đã ngắt
                                </span>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-blue-700 whitespace-nowrap">
                                    {formatVnd(inst.ctvAmount)}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={
                                      busyKey === `${deal.id}-${inst.id}-ctv`
                                    }
                                    onClick={() =>
                                      handleToggleInstallment(
                                        deal.id,
                                        inst.id,
                                        "ctv",
                                        inst.ctvStatus === "paid"
                                          ? "unpaid"
                                          : "paid",
                                      )
                                    }
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap",
                                      inst.ctvStatus === "paid"
                                        ? "bg-blue-100 text-blue-800 hover:bg-blue-200"
                                        : "border border-blue-300 bg-white text-blue-700 hover:bg-blue-600 hover:text-white",
                                    )}
                                  >
                                    {inst.ctvStatus === "paid" ? (
                                      <>
                                        <CheckCircle2 className="h-3 w-3" /> Đã chi{" "}
                                        {inst.ctvPaidAt
                                          ? `(${inst.ctvPaidAt.slice(5)})`
                                          : ""}
                                      </>
                                    ) : (
                                      "Đánh dấu đã chi"
                                    )}
                                  </button>
                                </div>
                              )}
                            </td>

                            <td
                              className={cn(
                                "px-3.5 py-2.5 text-right font-bold whitespace-nowrap",
                                isCancelled
                                  ? "text-stone-400"
                                  : "text-[#8c6e23]",
                              )}
                            >
                              {formatVnd(netInst)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {deal.notes && (
                  <p className="text-xs text-stone-500 italic">
                    Ghi chú: {deal.notes}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <DealFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        editingDeal={editingDeal}
        onSaved={loadDeals}
      />
    </div>
  );
}
