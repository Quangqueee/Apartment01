"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { doc, updateDoc } from "firebase/firestore";
import {
  CheckCircle2,
  Clock,
  Landmark,
  Loader2,
  Save,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { db } from "@/firebase";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import {
  formatVnd,
  formatVndCompact,
  getDealStageMeta,
  type DealRecord,
  type DealsRevenueSummary,
} from "@/lib/deals";
import { cn } from "@/lib/utils";

export default function CtvCommissionsPage() {
  const { user, userData, loading } = useAuth();
  const { toast } = useToast();

  const [deals, setDeals] = useState<DealRecord[]>([]);
  const [summary, setSummary] = useState<DealsRevenueSummary | null>(null);
  const [fetching, setFetching] = useState(true);

  const [bankName, setBankName] = useState("");
  const [bankAccountName, setBankAccountName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [savingBank, setSavingBank] = useState(false);

  useEffect(() => {
    if (!userData) return;
    setBankName((userData as any).bankName || "");
    setBankAccountName((userData as any).bankAccountName || "");
    setBankAccountNumber((userData as any).bankAccountNumber || "");
  }, [userData]);

  const handleSaveBankInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || savingBank) return;
    setSavingBank(true);
    try {
      await updateDoc(doc(db, "users", user.uid), {
        bankName: bankName.trim(),
        bankAccountName: bankAccountName.trim().toUpperCase(),
        bankAccountNumber: bankAccountNumber.trim(),
      });
      toast({
        title: "Đã lưu tài khoản ngân hàng!",
        description:
          "Thông tin STK sẽ tự động hiển thị khi Admin đối soát và chuyển khoản hoa hồng cho bạn.",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    } catch {
      toast({
        variant: "destructive",
        title: "Không thể lưu thông tin ngân hàng",
      });
    } finally {
      setSavingBank(false);
    }
  };

  const role = (userData?.role || "").toLowerCase();
  const allowed =
    role === "collaborator" ||
    role === "agent" ||
    role === "admin" ||
    role === "director";

  const loadData = useCallback(async () => {
    if (!user || !allowed) {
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
      if (!res.ok) throw new Error(data.error || "Không thể tải hoa hồng.");
      setDeals(Array.isArray(data.deals) ? data.deals : []);
      setSummary(data.summary || null);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi tải dữ liệu hoa hồng",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setFetching(false);
    }
  }, [user, allowed, toast]);

  useEffect(() => {
    if (!loading) void loadData();
  }, [loading, loadData]);

  return (
    <div className="min-h-screen flex flex-col bg-[#fbf8f3]">
      <Header />

      <main className="flex-1 container mx-auto px-4 py-8 md:px-6 max-w-5xl space-y-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-stone-900 flex items-center gap-2.5">
            <Wallet className="h-7 w-7 text-[#9b8052]" />
            Hoa hồng &amp; Deal của tôi
          </h1>
          <p className="text-sm text-stone-500 mt-1">
            Theo dõi tiến độ hợp đồng bạn đã dẫn khách và lịch nhận hoa hồng theo
            từng đợt thanh toán.
          </p>
        </div>

        {loading || fetching ? (
          <div className="flex items-center justify-center py-20 text-stone-500 gap-2">
            <Loader2 className="h-6 w-6 animate-spin text-[#b8922a]" />
            <span>Đang tải bảng hoa hồng...</span>
          </div>
        ) : !user || !allowed ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center space-y-3">
            <p className="font-semibold text-stone-800">
              Trang này dành riêng cho tài khoản CTV, Sale hoặc Quản trị viên.
            </p>
            <Link
              href="/login"
              className="inline-flex rounded-full bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Đăng nhập ngay
            </Link>
          </div>
        ) : (
          <>
            {/* 3 Thẻ tổng quan hoa hồng CTV — Đồng bộ bảng màu Mệnh Mộc */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
              <div className="flex flex-col justify-between rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/75 via-white to-white p-5 shadow-[0_4px_18px_rgba(6,78,59,0.06)]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Hoa hồng đã nhận
                </p>
                <div className="mt-2.5">
                  <p className="text-2xl font-black text-emerald-900">
                    {formatVndCompact(summary?.totalCtvPaid)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-900/70">
                    {formatVnd(summary?.totalCtvPaid)}
                  </p>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-sky-200/90 bg-gradient-to-br from-sky-50/80 via-white to-white p-5 shadow-[0_4px_18px_rgba(3,105,161,0.06)]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-800">
                  Hoa hồng chờ đối soát
                </p>
                <div className="mt-2.5">
                  <p className="text-2xl font-black text-sky-900">
                    {formatVndCompact(summary?.totalCtvUnpaid)}
                  </p>
                  <p className="mt-1 text-xs text-sky-900/70">
                    {formatVnd(summary?.totalCtvUnpaid)}
                  </p>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-emerald-700/60 bg-gradient-to-br from-[#0b3b2c] via-[#114e3a] to-[#0c3c4c] p-5 text-white shadow-[0_10px_28px_rgba(11,59,44,0.2)]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-200 flex items-center gap-1.5">
                  <TrendingUp className="h-3.5 w-3.5" /> Tổng dự kiến
                </p>
                <div className="mt-2.5">
                  <p className="text-2xl font-black text-emerald-100">
                    {formatVndCompact(summary?.totalCtvExpected)}
                  </p>
                  <p className="mt-1 text-xs text-emerald-100/75">
                    Trên {summary?.activeDeals || 0} hợp đồng đang hoạt động
                  </p>
                </div>
              </div>
            </div>

            {/* Thông tin tài khoản ngân hàng nhận hoa hồng của CTV */}
            <form
              onSubmit={handleSaveBankInfo}
              className="rounded-2xl border border-emerald-200/80 bg-white p-5 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-emerald-700" />
                  <h2 className="text-sm font-bold text-stone-900">
                    Tài khoản ngân hàng nhận hoa hồng
                  </h2>
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingBank}
                  className="h-9 rounded-xl bg-[#0b3b2c] hover:bg-[#114e3a] text-emerald-100 text-xs font-bold gap-1.5"
                >
                  {savingBank ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  Lưu STK
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="Tên ngân hàng (VD: Techcombank, MB...)"
                  className="h-10 rounded-xl border border-stone-200 bg-stone-50/70 px-3 text-sm outline-none focus:border-emerald-600 focus:bg-white"
                />
                <input
                  type="text"
                  value={bankAccountName}
                  onChange={(e) =>
                    setBankAccountName(e.target.value.toUpperCase())
                  }
                  placeholder="Tên chủ tài khoản (VD: NGUYEN VAN A)"
                  className="h-10 rounded-xl border border-stone-200 bg-stone-50/70 px-3 text-sm outline-none focus:border-emerald-600 focus:bg-white"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={bankAccountNumber}
                  onChange={(e) =>
                    setBankAccountNumber(e.target.value.replace(/[^\d\s-]/g, ""))
                  }
                  placeholder="Số tài khoản ngân hàng"
                  className="h-10 rounded-xl border border-stone-200 bg-stone-50/70 px-3 font-mono text-sm outline-none focus:border-emerald-600 focus:bg-white"
                />
              </div>
            </form>

            {deals.length === 0 ? (
              <div className="rounded-3xl border border-stone-200 bg-white p-10 text-center space-y-3">
                <Wallet className="mx-auto h-10 w-10 text-stone-300" />
                <h2 className="text-lg font-bold text-stone-900">
                  Chưa có giao dịch chốt nào
                </h2>
                <p className="text-sm text-stone-500 max-w-md mx-auto">
                  Khi khách bạn dẫn cọc/ký hợp đồng và Admin cập nhật lên hệ
                  thống, lịch nhận hoa hồng từng đợt sẽ hiển thị minh bạch tại đây.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {deals.map((deal) => {
                  const stageMeta = getDealStageMeta(deal.stage);
                  return (
                    <div
                      key={deal.id}
                      className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-stone-900 px-2 py-0.5 font-mono text-[11px] font-bold text-[#f3d684]">
                              {deal.code}
                            </span>
                            <span
                              className={cn(
                                "rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
                                stageMeta.badgeClass,
                              )}
                            >
                              {stageMeta.label}
                            </span>
                          </div>
                          <h2 className="text-base sm:text-lg font-bold text-stone-900">
                            {deal.apartmentTitle}
                            {deal.district ? ` · ${deal.district}` : ""}
                          </h2>
                          <p className="text-xs text-stone-500">
                            Khách thuê: <strong className="text-stone-800">{deal.clientName}</strong>{" "}
                            · Giá thuê: <strong>{formatVnd(deal.monthlyRent)}/tháng</strong> · HĐ{" "}
                            {deal.leaseStartDate} → {deal.leaseEndDate}
                          </p>
                        </div>

                        <div className="text-left sm:text-right">
                          <p className="text-[11px] text-stone-500">Tổng hoa hồng CTV</p>
                          <p className="text-lg font-extrabold text-[#9b8052]">
                            {formatVnd(deal.totalCtvCommission)}
                          </p>
                        </div>
                      </div>

                      <div className="divide-y divide-stone-100 rounded-xl border border-stone-200/80 overflow-hidden">
                        {(deal.installments || [])
                          .filter((i) => i.ctvStatus !== "na" && i.ctvAmount > 0)
                          .map((inst) => (
                            <div
                              key={inst.id}
                              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs bg-stone-50/40"
                            >
                              <div>
                                <p className="font-bold text-stone-900">
                                  {inst.label}
                                </p>
                                <p className="text-stone-500">
                                  Ngày dự kiến: <strong>{inst.dueDate}</strong>
                                </p>
                              </div>
                              <div className="flex items-center gap-3">
                                <span
                                  className={cn(
                                    "text-sm font-extrabold",
                                    inst.ctvStatus === "cancelled"
                                      ? "line-through text-stone-400"
                                      : "text-stone-900",
                                  )}
                                >
                                  {formatVnd(inst.ctvAmount)}
                                </span>
                                {inst.ctvStatus === "paid" ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Đã nhận{" "}
                                    {inst.ctvPaidAt ? `(${inst.ctvPaidAt})` : ""}
                                  </span>
                                ) : inst.ctvStatus === "cancelled" ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-stone-200 px-2.5 py-1 text-[11px] font-bold text-stone-600">
                                    Đã ngắt (khách dừng đóng)
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-800">
                                    <Clock className="h-3.5 w-3.5" /> Chờ đối soát
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
