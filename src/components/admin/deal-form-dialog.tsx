"use client";

import { useCallback, useEffect, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import {
  Calculator,
  CalendarDays,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
  Wallet,
} from "lucide-react";
import { db } from "@/firebase";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HANOI_DISTRICTS } from "@/lib/constants";
import {
  DEAL_LEAD_SOURCES,
  DEAL_STAGES,
  RENEWAL_STATUSES,
  addMonthsIso,
  formatVnd,
  generateCommissionInstallments,
  roundCleanVnd,
  todayIsoVietnam,
  type CommissionInstallment,
  type DealLeadSource,
  type DealRecord,
  type DealStage,
  type RenewalStatus,
} from "@/lib/deals";

interface CtvOption {
  uid: string;
  displayName: string;
  phoneNumber: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
}

interface AptPickerOption {
  id: string;
  title: string;
  district: string;
  price: number;
  sourceCode?: string;
  publicCode?: string;
}

interface DealFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingDeal?: DealRecord | null;
  initialDraft?: Partial<DealRecord> | null;
  onSaved: () => void;
}

const MAX_INSTALLMENTS = 36;

/**
 * Ô nhập số mượt: cho phép xóa sạch về rỗng (không tự nhảy về 0 khi bấm Backspace),
 * dùng bàn phím số trên điện thoại, tự động lọc ký tự không phải số.
 */
function CleanNumberInput({
  value,
  onValueChange,
  max,
  disabled,
  placeholder,
  className,
}: {
  value: number;
  onValueChange: (next: number) => void;
  max?: number;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
}) {
  const [text, setText] = useState<string>(() =>
    value > 0 ? String(value) : "",
  );
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(value > 0 ? String(value) : "");
    }
  }, [value, focused]);

  return (
    <input
      type="text"
      inputMode="numeric"
      disabled={disabled}
      placeholder={placeholder || "0"}
      value={text}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(text.replace(/[^\d]/g, "")) || 0;
        const clamped =
          typeof max === "number" ? Math.min(max, parsed) : parsed;
        onValueChange(clamped);
        setText(clamped > 0 ? String(clamped) : "");
      }}
      onChange={(e) => {
        const digitsOnly = e.target.value.replace(/[^\d]/g, "");
        if (!digitsOnly) {
          setText("");
          onValueChange(0);
          return;
        }
        let parsed = Number(digitsOnly);
        if (typeof max === "number" && parsed > max) {
          parsed = max;
        }
        setText(String(parsed));
        onValueChange(parsed);
      }}
      className={className}
    />
  );
}

export default function DealFormDialog({
  open,
  onOpenChange,
  editingDeal = null,
  initialDraft = null,
  onSaved,
}: DealFormDialogProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const isEditMode = Boolean(editingDeal?.id);

  // CTV list for quick select
  const [ctvList, setCtvList] = useState<CtvOption[]>([]);
  const [aptSearch, setAptSearch] = useState("");
  const [aptResults, setAptResults] = useState<AptPickerOption[]>([]);
  const [aptDropdownOpen, setAptDropdownOpen] = useState(false);

  // Deal fields
  const [stage, setStage] = useState<DealStage>("signed");
  const [apartmentId, setApartmentId] = useState("");
  const [apartmentCode, setApartmentCode] = useState("");
  const [apartmentTitle, setApartmentTitle] = useState("");
  const [district, setDistrict] = useState("");
  const [landlordName, setLandlordName] = useState("");
  const [landlordPhone, setLandlordPhone] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");

  const [hasCtv, setHasCtv] = useState(true);
  const [ctvId, setCtvId] = useState("");
  const [ctvName, setCtvName] = useState("");
  const [ctvPhone, setCtvPhone] = useState("");
  const [ctvBankName, setCtvBankName] = useState("");
  const [ctvBankAccountName, setCtvBankAccountName] = useState("");
  const [ctvBankAccountNumber, setCtvBankAccountNumber] = useState("");

  const [monthlyRent, setMonthlyRent] = useState<number>(10_000_000);
  const [leaseStartDate, setLeaseStartDate] = useState("");
  const [leaseMonths, setLeaseMonths] = useState<number>(12);
  const [leaseEndDate, setLeaseEndDate] = useState("");
  const [paymentCycleMonths, setPaymentCycleMonths] = useState<number>(3);

  const [commissionCalcMode, setCommissionCalcMode] = useState<
    "percent" | "manual"
  >("percent");
  const [landlordCommissionPercent, setLandlordCommissionPercent] =
    useState<number>(100);
  const [totalLandlordCommission, setTotalLandlordCommission] =
    useState<number>(10_000_000);
  const [ctvSplitPercent, setCtvSplitPercent] = useState<number>(50);
  const [quickInstallmentCount, setQuickInstallmentCount] = useState<number>(1);
  const [quickIntervalMonths, setQuickIntervalMonths] = useState<number>(3);

  const [installments, setInstallments] = useState<CommissionInstallment[]>([]);
  const [renewalStatus, setRenewalStatus] = useState<RenewalStatus>("none");
  const [renewalNote, setRenewalNote] = useState("");
  const [leadSource, setLeadSource] = useState<DealLeadSource>("organic");
  const [utmCampaign, setUtmCampaign] = useState("");
  const [utmSource, setUtmSource] = useState("");
  const [utmMedium, setUtmMedium] = useState("");
  const [sourceBookingId, setSourceBookingId] = useState("");
  const [sourceBookingCollection, setSourceBookingCollection] = useState("");
  const [notes, setNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Load CTV list once when opened
  useEffect(() => {
    if (!open || ctvList.length > 0) return;
    const q = query(
      collection(db, "users"),
      where("role", "in", ["collaborator", "agent"]),
    );
    getDocs(q)
      .then((snap) => {
        setCtvList(
          snap.docs.map((d) => ({
            uid: d.id,
            displayName: String(d.data().displayName || "CTV"),
            phoneNumber: String(d.data().phoneNumber || ""),
            bankName: String(d.data().bankName || ""),
            bankAccountName: String(d.data().bankAccountName || ""),
            bankAccountNumber: String(d.data().bankAccountNumber || ""),
          })),
        );
      })
      .catch((err) => {
        console.warn("DealFormDialog: failed to load CTV list:", err);
      });
  }, [open, ctvList.length]);

  // Hydrate form when opened
  useEffect(() => {
    if (!open) return;
    setAptSearch("");
    setAptResults([]);
    setAptDropdownOpen(false);

    if (editingDeal) {
      setStage(editingDeal.stage);
      setApartmentId(editingDeal.apartmentId || "");
      setApartmentCode(editingDeal.apartmentCode || "");
      setApartmentTitle(editingDeal.apartmentTitle || "");
      setDistrict(editingDeal.district || "");
      setLandlordName(editingDeal.landlordName || "");
      setLandlordPhone(editingDeal.landlordPhone || "");
      setClientName(editingDeal.clientName || "");
      setClientPhone(editingDeal.clientPhone || "");
      const dealHasCtv = Boolean(
        editingDeal.ctvId ||
          editingDeal.ctvName ||
          editingDeal.ctvSplitPercent > 0,
      );
      setHasCtv(dealHasCtv);
      setCtvId(editingDeal.ctvId || "");
      setCtvName(editingDeal.ctvName || "");
      setCtvPhone(editingDeal.ctvPhone || "");
      setCtvBankName(editingDeal.ctvBankName || "");
      setCtvBankAccountName(editingDeal.ctvBankAccountName || "");
      setCtvBankAccountNumber(editingDeal.ctvBankAccountNumber || "");
      const rentNum = Number(editingDeal.monthlyRent) || 0;
      const totalCommNum = Number(editingDeal.totalLandlordCommission) || 0;
      setMonthlyRent(rentNum);
      setLeaseStartDate(editingDeal.leaseStartDate || todayIsoVietnam());
      setLeaseMonths(Number(editingDeal.leaseMonths) || 12);
      setLeaseEndDate(
        editingDeal.leaseEndDate ||
          addMonthsIso(
            editingDeal.leaseStartDate || todayIsoVietnam(),
            Number(editingDeal.leaseMonths) || 12,
          ),
      );
      setPaymentCycleMonths(Number(editingDeal.paymentCycleMonths) || 3);
      setTotalLandlordCommission(totalCommNum);
      setCommissionCalcMode("manual");
      setLandlordCommissionPercent(
        rentNum > 0 ? Math.round((totalCommNum / rentNum) * 100) : 100,
      );
      setCtvSplitPercent(Number(editingDeal.ctvSplitPercent) || 0);
      setQuickInstallmentCount(editingDeal.installments?.length || 1);
      setInstallments(
        editingDeal.installments?.length
          ? editingDeal.installments
          : generateCommissionInstallments({
              totalLandlordCommission:
                Number(editingDeal.totalLandlordCommission) || 0,
              ctvSplitPercent: Number(editingDeal.ctvSplitPercent) || 0,
              hasCtv: dealHasCtv,
              installmentCount: 1,
              startDate: editingDeal.leaseStartDate || todayIsoVietnam(),
              intervalMonths: 3,
            }),
      );
      setRenewalStatus(editingDeal.renewalStatus || "none");
      setRenewalNote(editingDeal.renewalNote || "");
      setLeadSource(
        editingDeal.leadSource || (dealHasCtv ? "ctv" : "organic"),
      );
      setUtmCampaign(editingDeal.utmCampaign || "");
      setUtmSource(editingDeal.utmSource || "");
      setUtmMedium(editingDeal.utmMedium || "");
      setSourceBookingId(editingDeal.sourceBookingId || "");
      setSourceBookingCollection(editingDeal.sourceBookingCollection || "");
      setNotes(editingDeal.notes || "");
    } else if (initialDraft) {
      const today = todayIsoVietnam();
      const draftHasCtv = Boolean(initialDraft.ctvId || initialDraft.ctvName);
      const rentNum =
        Number(initialDraft.monthlyRent) > 0
          ? Number(initialDraft.monthlyRent)
          : 10_000_000;
      const defaultSplit = draftHasCtv ? 50 : 0;
      setStage(initialDraft.stage || "signed");
      setApartmentId(initialDraft.apartmentId || "");
      setApartmentCode(initialDraft.apartmentCode || "");
      setApartmentTitle(initialDraft.apartmentTitle || "");
      setDistrict(initialDraft.district || "");
      setLandlordName(initialDraft.landlordName || "");
      setLandlordPhone(initialDraft.landlordPhone || "");
      setClientName(initialDraft.clientName || "");
      setClientPhone(initialDraft.clientPhone || "");
      setHasCtv(draftHasCtv);
      setCtvId(initialDraft.ctvId || "");
      setCtvName(initialDraft.ctvName || "");
      setCtvPhone(initialDraft.ctvPhone || "");
      setCtvBankName(initialDraft.ctvBankName || "");
      setCtvBankAccountName(initialDraft.ctvBankAccountName || "");
      setCtvBankAccountNumber(initialDraft.ctvBankAccountNumber || "");
      setMonthlyRent(rentNum);
      setLeaseStartDate(initialDraft.leaseStartDate || today);
      setLeaseMonths(Number(initialDraft.leaseMonths) || 12);
      setLeaseEndDate(
        initialDraft.leaseEndDate ||
          addMonthsIso(
            initialDraft.leaseStartDate || today,
            Number(initialDraft.leaseMonths) || 12,
          ),
      );
      setPaymentCycleMonths(Number(initialDraft.paymentCycleMonths) || 3);
      setCommissionCalcMode("percent");
      setLandlordCommissionPercent(100);
      setTotalLandlordCommission(rentNum);
      setCtvSplitPercent(defaultSplit);
      setQuickInstallmentCount(1);
      setQuickIntervalMonths(3);
      setInstallments(
        generateCommissionInstallments({
          totalLandlordCommission: rentNum,
          ctvSplitPercent: defaultSplit,
          hasCtv: draftHasCtv,
          installmentCount: 1,
          startDate: initialDraft.leaseStartDate || today,
          intervalMonths: 3,
        }),
      );
      setRenewalStatus("none");
      setRenewalNote("");
      setLeadSource(
        initialDraft.leadSource || (draftHasCtv ? "ctv" : "organic"),
      );
      setUtmCampaign(initialDraft.utmCampaign || "");
      setUtmSource(initialDraft.utmSource || "");
      setUtmMedium(initialDraft.utmMedium || "");
      setSourceBookingId(initialDraft.sourceBookingId || "");
      setSourceBookingCollection(initialDraft.sourceBookingCollection || "");
      setNotes(initialDraft.notes || "");
    } else {
      const today = todayIsoVietnam();
      setStage("signed");
      setApartmentId("");
      setApartmentCode("");
      setApartmentTitle("");
      setDistrict("");
      setLandlordName("");
      setLandlordPhone("");
      setClientName("");
      setClientPhone("");
      setHasCtv(true);
      setCtvId("");
      setCtvName("");
      setCtvPhone("");
      setCtvBankName("");
      setCtvBankAccountName("");
      setCtvBankAccountNumber("");
      setMonthlyRent(10_000_000);
      setLeaseStartDate(today);
      setLeaseMonths(12);
      setLeaseEndDate(addMonthsIso(today, 12));
      setPaymentCycleMonths(3);
      setCommissionCalcMode("percent");
      setLandlordCommissionPercent(100);
      setTotalLandlordCommission(10_000_000);
      setCtvSplitPercent(50);
      setQuickInstallmentCount(1);
      setQuickIntervalMonths(3);
      setInstallments(
        generateCommissionInstallments({
          totalLandlordCommission: 10_000_000,
          ctvSplitPercent: 50,
          hasCtv: true,
          installmentCount: 1,
          startDate: today,
          intervalMonths: 3,
        }),
      );
      setRenewalStatus("none");
      setRenewalNote("");
      setLeadSource("ctv");
      setUtmCampaign("");
      setUtmSource("");
      setUtmMedium("");
      setSourceBookingId("");
      setSourceBookingCollection("");
      setNotes("");
    }
  }, [open, editingDeal, initialDraft]);

  // Search apartments in inventory
  const searchInventory = useCallback(async () => {
    if (!user || !aptSearch.trim() || aptSearch.trim().length < 2) {
      setAptResults([]);
      return;
    }
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/proposals/search-apartments?q=${encodeURIComponent(aptSearch.trim())}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.apartments)) {
        setAptResults(data.apartments.slice(0, 8));
      }
    } catch {
      /* ignore */
    }
  }, [user, aptSearch]);

  useEffect(() => {
    if (!aptDropdownOpen) return;
    const t = window.setTimeout(() => void searchInventory(), 300);
    return () => window.clearTimeout(t);
  }, [aptDropdownOpen, searchInventory]);

  const handlePickApartment = (apt: AptPickerOption) => {
    setApartmentId(apt.id);
    setApartmentCode(apt.sourceCode || apt.publicCode || "");
    setApartmentTitle(apt.title);
    setDistrict(apt.district || "");
    const rentVnd = Math.round((Number(apt.price) || 0) * 1_000_000);
    if (rentVnd > 0) {
      setMonthlyRent(rentVnd);
      if (commissionCalcMode === "percent") {
        setTotalLandlordCommission(
          roundCleanVnd((rentVnd * landlordCommissionPercent) / 100),
        );
      }
    }
    setAptDropdownOpen(false);
    setAptSearch("");
  };

  const effectiveTotalLandlord =
    commissionCalcMode === "percent"
      ? roundCleanVnd((monthlyRent * landlordCommissionPercent) / 100)
      : Math.max(0, Math.round(totalLandlordCommission));

  const effectiveTotalCtv = hasCtv
    ? roundCleanVnd((effectiveTotalLandlord * ctvSplitPercent) / 100)
    : 0;

  const applySplitInstallments = (override?: {
    totalLandlord?: number;
    ctvPct?: number;
    count?: number;
    interval?: number;
  }) => {
    const landlordVal = override?.totalLandlord ?? effectiveTotalLandlord;
    const ctvPctVal = override?.ctvPct ?? (hasCtv ? ctvSplitPercent : 0);
    const countVal = override?.count ?? quickInstallmentCount;
    const intervalVal = override?.interval ?? quickIntervalMonths;

    const generated = generateCommissionInstallments({
      totalLandlordCommission: landlordVal,
      ctvSplitPercent: ctvPctVal,
      hasCtv,
      installmentCount: countVal,
      startDate: leaseStartDate || todayIsoVietnam(),
      intervalMonths: intervalVal,
    });
    setTotalLandlordCommission(landlordVal);
    setInstallments(generated);
    toast({
      title:
        generated.length === 1
          ? "Đã áp dụng thanh toán 1 lần"
          : `Đã chia ${generated.length} đợt (làm tròn chẵn 10.000đ)`,
      description: `Tổng thu chủ nhà: ${formatVnd(landlordVal)}${hasCtv ? ` · Chia CTV: ${formatVnd(generated.reduce((s, r) => s + r.ctvAmount, 0))}` : ""}`,
    });
  };

  const handleAddInstallmentRow = () => {
    if (installments.length >= MAX_INSTALLMENTS) {
      toast({
        title: `Tối đa ${MAX_INSTALLMENTS} đợt thanh toán`,
      });
      return;
    }
    const last = installments[installments.length - 1];
    const nextDue = last?.dueDate
      ? addMonthsIso(last.dueDate, quickIntervalMonths || 1)
      : leaseStartDate || todayIsoVietnam();
    setInstallments((prev) => [
      ...prev,
      {
        id: `inst_${Date.now().toString(36)}`,
        label: `Đợt ${prev.length + 1}`,
        dueDate: nextDue,
        landlordAmount: 0,
        landlordStatus: "pending",
        ctvAmount: 0,
        ctvStatus: hasCtv ? "unpaid" : "na",
        note: "",
      },
    ]);
  };

  const updateInstallment = (
    idx: number,
    patch: Partial<CommissionInstallment>,
  ) => {
    setInstallments((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)),
    );
  };

  const removeInstallment = (idx: number) => {
    if (installments.length <= 1) return;
    setInstallments((prev) => prev.filter((_, i) => i !== idx));
  };

  const sumLandlord = installments.reduce(
    (acc, i) =>
      acc + (i.landlordStatus === "cancelled" ? 0 : Number(i.landlordAmount) || 0),
    0,
  );
  const sumCtv = installments.reduce(
    (acc, i) =>
      acc +
      (i.ctvStatus === "na" || i.ctvStatus === "cancelled"
        ? 0
        : Number(i.ctvAmount) || 0),
    0,
  );
  const netProfit = sumLandlord - sumCtv;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isSubmitting) return;
    if (!apartmentTitle.trim() || !clientName.trim()) {
      toast({
        variant: "destructive",
        title: "Thiếu thông tin bắt buộc",
        description: "Vui lòng nhập Tên/Địa chỉ căn hộ và Tên khách thuê.",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const token = await user.getIdToken();
      const payload = {
        ...(isEditMode ? { action: "update" as const } : {}),
        stage,
        apartmentId,
        apartmentCode: apartmentCode.trim(),
        apartmentTitle: apartmentTitle.trim(),
        district: district.trim(),
        landlordName: landlordName.trim(),
        landlordPhone: landlordPhone.trim(),
        clientName: clientName.trim(),
        clientPhone: clientPhone.trim(),
        ctvId: hasCtv ? ctvId : "",
        ctvName: hasCtv ? ctvName.trim() : "",
        ctvPhone: hasCtv ? ctvPhone.trim() : "",
        ctvBankName: hasCtv ? ctvBankName.trim() : "",
        ctvBankAccountName: hasCtv ? ctvBankAccountName.trim().toUpperCase() : "",
        ctvBankAccountNumber: hasCtv ? ctvBankAccountNumber.trim() : "",
        monthlyRent: Math.max(0, Math.round(monthlyRent)),
        leaseStartDate,
        leaseMonths: Math.max(1, leaseMonths || 12),
        leaseEndDate:
          leaseEndDate || addMonthsIso(leaseStartDate, Math.max(1, leaseMonths || 12)),
        paymentCycleMonths,
        totalLandlordCommission: sumLandlord,
        ctvSplitPercent: hasCtv ? ctvSplitPercent : 0,
        installments: installments.map((inst) => ({
          ...inst,
          landlordAmount: Math.max(0, Math.round(Number(inst.landlordAmount) || 0)),
          ctvAmount:
            hasCtv && inst.ctvStatus !== "na"
              ? Math.max(0, Math.round(Number(inst.ctvAmount) || 0))
              : 0,
          ctvStatus: hasCtv ? inst.ctvStatus : "na",
        })),
        renewalStatus,
        renewalNote: renewalNote.trim(),
        leadSource,
        utmCampaign: utmCampaign.trim(),
        utmSource: utmSource.trim(),
        utmMedium: utmMedium.trim(),
        sourceBookingId: sourceBookingId.trim(),
        sourceBookingCollection: sourceBookingCollection.trim(),
        notes: notes.trim(),
      };

      const url = isEditMode
        ? `/api/deals/${encodeURIComponent(editingDeal!.id)}`
        : "/api/deals";
      const res = await fetch(url, {
        method: isEditMode ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Không thể lưu hợp đồng.");
      }

      toast({
        title: isEditMode
          ? `Đã cập nhật hợp đồng ${editingDeal!.code}`
          : `Đã tạo hợp đồng ${data.id}`,
        description: "Tiến độ thanh toán hoa hồng và lịch nhắc tái ký đã được lưu.",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
      onSaved();
      onOpenChange(false);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lưu thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass =
    "w-full min-w-0 max-w-full h-10 rounded-xl border border-stone-200 bg-white px-3 text-sm text-stone-900 outline-none focus:border-[#b8922a] focus:ring-2 focus:ring-[#cda533]/20";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="dialog-sheet-mobile rounded-t-3xl sm:rounded-2xl sm:max-w-[820px] bg-white p-0 overflow-hidden max-h-[92dvh] flex flex-col gap-0 border border-stone-200">
        <DialogHeader className="border-b border-stone-200/80 bg-[#faf8f4] px-5 py-4 text-left shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-stone-900 pr-7">
            <Wallet className="h-5 w-5 text-[#9b8052]" />
            {isEditMode
              ? `Sửa Hợp đồng & Tiến độ Hoa hồng (${editingDeal?.code})`
              : "Tạo Deal / Hợp đồng & Lịch Thanh toán Hoa hồng"}
          </DialogTitle>
          <p className="text-xs text-stone-500 mt-0.5">
            Theo dõi phễu chốt giao dịch, tách rõ 2 vế Thu chủ nhà &amp; Chi CTV
            theo từng đợt thanh toán và tự động nhắc tái ký hợp đồng.
          </p>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          className="overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y px-5 py-4 pb-[max(1.5rem,calc(var(--safe-bottom)+1rem))] space-y-5"
        >
          {/* 1. Thông tin căn hộ & Trạng thái Deal */}
          <div className="rounded-2xl border border-stone-200/80 bg-stone-50/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                1. Căn hộ &amp; Trạng thái Deal
              </h3>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={aptSearch}
                  onFocus={() => setAptDropdownOpen(true)}
                  onChange={(e) => {
                    setAptSearch(e.target.value);
                    setAptDropdownOpen(true);
                  }}
                  placeholder="Tìm chọn nhanh căn từ kho..."
                  className="w-full h-9 rounded-lg border border-stone-200 bg-white pl-8 pr-2.5 text-xs outline-none focus:border-[#b8922a]"
                />
                {aptDropdownOpen && aptResults.length > 0 && (
                  <div className="absolute right-0 z-30 mt-1 w-full sm:w-80 max-h-52 overflow-y-auto rounded-xl border border-stone-200 bg-white shadow-xl divide-y divide-stone-100">
                    {aptResults.map((apt) => (
                      <button
                        key={apt.id}
                        type="button"
                        onClick={() => handlePickApartment(apt)}
                        className="w-full px-3 py-2 text-left hover:bg-[#faf7f0] transition-colors"
                      >
                        <p className="text-xs font-bold text-stone-900 truncate">
                          {apt.sourceCode || apt.publicCode} · {apt.title}
                        </p>
                        <p className="text-[11px] text-stone-500">
                          {apt.district} · {apt.price} tr/tháng
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-6 space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Tên / Địa chỉ căn hộ <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  type="text"
                  value={apartmentTitle}
                  onChange={(e) => setApartmentTitle(e.target.value)}
                  placeholder="VD: 12/34 Xuân Diệu, P.402"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-3 space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Mã căn / Mã nguồn
                </label>
                <input
                  type="text"
                  value={apartmentCode}
                  onChange={(e) => setApartmentCode(e.target.value)}
                  placeholder="VD: TH0123"
                  className={inputClass}
                />
              </div>
              <div className="sm:col-span-3 space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Quận
                </label>
                <select
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Chọn quận</option>
                  {HANOI_DISTRICTS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Giai đoạn Deal
                </label>
                <select
                  value={stage}
                  onChange={(e) => setStage(e.target.value as DealStage)}
                  className={inputClass}
                >
                  {DEAL_STAGES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Tên chủ nhà
                </label>
                <input
                  type="text"
                  value={landlordName}
                  onChange={(e) => setLandlordName(e.target.value)}
                  placeholder="Chú Hùng / Chị Hoa..."
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  SĐT chủ nhà (bảo mật)
                </label>
                <input
                  type="tel"
                  value={landlordPhone}
                  onChange={(e) => setLandlordPhone(e.target.value)}
                  placeholder="09xx xxx xxx"
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* 2. Khách thuê & CTV phụ trách */}
          <div className="rounded-2xl border border-stone-200/80 bg-stone-50/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600">
                2. Khách thuê &amp; CTV phụ trách
              </h3>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-stone-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasCtv}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setHasCtv(checked);
                    if (!checked) {
                      setCtvSplitPercent(0);
                      setInstallments((prev) =>
                        prev.map((i) => ({
                          ...i,
                          ctvAmount: 0,
                          ctvStatus: "na",
                        })),
                      );
                    }
                  }}
                  className="h-4 w-4 accent-stone-900"
                />
                Có CTV / Sale dẫn khách (chia hoa hồng)
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Tên khách thuê <span className="text-rose-500">*</span>
                </label>
                <input
                  required
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Nguyễn Văn A"
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  SĐT / Zalo khách thuê
                </label>
                <input
                  type="tel"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="09xx xxx xxx"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Nguồn Lead (ROI)
                </label>
                <select
                  value={leadSource}
                  onChange={(e) => setLeadSource(e.target.value as DealLeadSource)}
                  className={inputClass}
                >
                  {DEAL_LEAD_SOURCES.map((src) => (
                    <option key={src.value} value={src.value}>
                      {src.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Chiến dịch (UTM Campaign)
                </label>
                <input
                  type="text"
                  value={utmCampaign}
                  onChange={(e) => setUtmCampaign(e.target.value)}
                  placeholder="VD: tayho-studio-t12"
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  UTM Source
                </label>
                <input
                  type="text"
                  value={utmSource}
                  onChange={(e) => setUtmSource(e.target.value)}
                  placeholder="VD: facebook, google, tiktok"
                  className={inputClass}
                />
              </div>
            </div>

            {hasCtv && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-700">
                      Chọn CTV trong hệ thống
                    </label>
                    <select
                      value={ctvId}
                      onChange={(e) => {
                        const uid = e.target.value;
                        setCtvId(uid);
                        const picked = ctvList.find((c) => c.uid === uid);
                        if (picked) {
                          setCtvName(picked.displayName);
                          setCtvPhone(picked.phoneNumber);
                          if (picked.bankName) setCtvBankName(picked.bankName);
                          if (picked.bankAccountName)
                            setCtvBankAccountName(picked.bankAccountName);
                          if (picked.bankAccountNumber)
                            setCtvBankAccountNumber(picked.bankAccountNumber);
                        }
                      }}
                      className={inputClass}
                    >
                      <option value="">-- Nhập tay hoặc chọn CTV --</option>
                      {ctvList.map((c) => (
                        <option key={c.uid} value={c.uid}>
                          {c.displayName} {c.phoneNumber ? `(${c.phoneNumber})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-700">
                      Tên CTV
                    </label>
                    <input
                      type="text"
                      value={ctvName}
                      onChange={(e) => setCtvName(e.target.value)}
                      placeholder="Tên CTV..."
                      className={inputClass}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-stone-700">
                      SĐT CTV
                    </label>
                    <input
                      type="tel"
                      value={ctvPhone}
                      onChange={(e) => setCtvPhone(e.target.value)}
                      placeholder="09xx xxx xxx"
                      className={inputClass}
                    />
                  </div>
                </div>

                {/* Thông tin tài khoản ngân hàng nhận hoa hồng của CTV */}
                <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-3 space-y-2">
                  <p className="text-[11px] font-bold text-emerald-900">
                    Tài khoản ngân hàng nhận hoa hồng CTV (tự lưu về hồ sơ CTV)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-stone-600">
                        Tên ngân hàng
                      </label>
                      <input
                        type="text"
                        list="vn-banks-list"
                        value={ctvBankName}
                        onChange={(e) => setCtvBankName(e.target.value)}
                        placeholder="VD: Vietcombank, Techcombank, MB..."
                        className={inputClass}
                      />
                      <datalist id="vn-banks-list">
                        <option value="Vietcombank" />
                        <option value="Techcombank" />
                        <option value="MB Bank" />
                        <option value="VPBank" />
                        <option value="BIDV" />
                        <option value="VietinBank" />
                        <option value="ACB" />
                        <option value="TPBank" />
                        <option value="Sacombank" />
                        <option value="Agribank" />
                        <option value="VIB" />
                        <option value="SHB" />
                      </datalist>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-stone-600">
                        Tên chủ tài khoản
                      </label>
                      <input
                        type="text"
                        value={ctvBankAccountName}
                        onChange={(e) =>
                          setCtvBankAccountName(e.target.value.toUpperCase())
                        }
                        placeholder="VD: NGUYEN VAN A"
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-stone-600">
                        Số tài khoản
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={ctvBankAccountNumber}
                        onChange={(e) =>
                          setCtvBankAccountNumber(
                            e.target.value.replace(/[^\d\s-]/g, ""),
                          )
                        }
                        placeholder="VD: 1903xxxx..."
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Thời hạn Hợp đồng & Nhắc tái ký */}
          <div className="rounded-2xl border border-stone-200/80 bg-stone-50/60 p-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5 text-[#9b8052]" />
              3. Thông số Hợp đồng &amp; Lịch tái ký
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="space-y-1 lg:col-span-2">
                <label className="text-xs font-semibold text-stone-700">
                  Giá thuê chốt (VND/tháng)
                </label>
                <CleanNumberInput
                  value={monthlyRent}
                  placeholder="VD: 13000000"
                  onValueChange={(nextRent) => {
                    setMonthlyRent(nextRent);
                    if (commissionCalcMode === "percent") {
                      setTotalLandlordCommission(
                        roundCleanVnd((nextRent * landlordCommissionPercent) / 100),
                      );
                    }
                  }}
                  className={inputClass}
                />
                <p className="text-[11px] text-stone-500">
                  Hiển thị: <strong>{formatVnd(monthlyRent)}</strong>/tháng
                </p>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Ngày bắt đầu HĐ
                </label>
                <input
                  required
                  type="date"
                  value={leaseStartDate}
                  onChange={(e) => {
                    const next = e.target.value;
                    setLeaseStartDate(next);
                    if (next) setLeaseEndDate(addMonthsIso(next, leaseMonths || 1));
                  }}
                  className={`${inputClass} appearance-none`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Thời hạn (tháng)
                </label>
                <CleanNumberInput
                  value={leaseMonths}
                  max={120}
                  placeholder="12"
                  onValueChange={(m) => {
                    setLeaseMonths(m);
                    if (leaseStartDate && m > 0) {
                      setLeaseEndDate(addMonthsIso(leaseStartDate, m));
                    }
                  }}
                  className={inputClass}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Ngày hết hạn HĐ
                </label>
                <input
                  type="date"
                  value={leaseEndDate}
                  onChange={(e) => setLeaseEndDate(e.target.value)}
                  className={`${inputClass} appearance-none`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Chu kỳ khách đóng tiền nhà
                </label>
                <select
                  value={paymentCycleMonths}
                  onChange={(e) => {
                    const v = Number(e.target.value) || 3;
                    setPaymentCycleMonths(v);
                    setQuickIntervalMonths(v);
                  }}
                  className={inputClass}
                >
                  <option value={1}>Đóng 1 tháng / lần</option>
                  <option value={3}>Đóng 3 tháng / lần</option>
                  <option value={6}>Đóng 6 tháng / lần</option>
                  <option value={12}>Đóng 1 năm / lần</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Trạng thái tái ký
                </label>
                <select
                  value={renewalStatus}
                  onChange={(e) =>
                    setRenewalStatus(e.target.value as RenewalStatus)
                  }
                  className={inputClass}
                >
                  {RENEWAL_STATUSES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-stone-700">
                  Ghi chú tái ký / hợp đồng
                </label>
                <input
                  type="text"
                  value={renewalNote}
                  onChange={(e) => setRenewalNote(e.target.value)}
                  placeholder="VD: Gọi chủ nhà trước 30 ngày..."
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* 4. Máy tính hoa hồng mini & Tiến độ thanh toán 2 vế (Thu chủ nhà & Chi CTV) */}
          <div className="rounded-2xl border border-[#e7dcc1] bg-[#faf7f0]/70 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#8c6e23] flex items-center gap-1.5">
                <Calculator className="h-4 w-4" />
                4. Máy tính Hoa hồng &amp; Lịch thanh toán 2 vế
              </h3>

              {/* Chuyển chế độ: Tính theo % giá thuê vs Nhập tay */}
              <div className="inline-flex rounded-lg border border-stone-200 bg-white p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setCommissionCalcMode("percent");
                    setTotalLandlordCommission(
                      roundCleanVnd((monthlyRent * landlordCommissionPercent) / 100),
                    );
                  }}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    commissionCalcMode === "percent"
                      ? "bg-stone-900 text-[#f3d684]"
                      : "text-stone-600 hover:text-stone-900"
                  }`}
                >
                  Tính theo % giá thuê
                </button>
                <button
                  type="button"
                  onClick={() => setCommissionCalcMode("manual")}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    commissionCalcMode === "manual"
                      ? "bg-stone-900 text-[#f3d684]"
                      : "text-stone-600 hover:text-stone-900"
                  }`}
                >
                  Nhập tay tổng tiền
                </button>
              </div>
            </div>

            {/* Máy tính hoa hồng mini */}
            <div className="rounded-xl border border-stone-200/90 bg-white p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-start">
                {commissionCalcMode === "percent" ? (
                  <div className="lg:col-span-4 space-y-1.5">
                    <label className="text-[11px] font-semibold text-stone-600">
                      % Chủ nhà trả (trên giá {formatVnd(monthlyRent)})
                    </label>
                    <div className="flex items-center gap-1.5">
                      <CleanNumberInput
                        value={landlordCommissionPercent}
                        max={300}
                        placeholder="100"
                        onValueChange={(pct) => {
                          setLandlordCommissionPercent(pct);
                          setTotalLandlordCommission(
                            roundCleanVnd((monthlyRent * pct) / 100),
                          );
                        }}
                        className={inputClass}
                      />
                      <span className="text-xs font-bold text-stone-500">%</span>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {[50, 70, 100, 150].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            setLandlordCommissionPercent(pct);
                            setTotalLandlordCommission(
                              roundCleanVnd((monthlyRent * pct) / 100),
                            );
                          }}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                            landlordCommissionPercent === pct
                              ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                              : "border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="lg:col-span-4 space-y-1.5">
                    <label className="text-[11px] font-semibold text-stone-600">
                      Tổng HH chủ nhà trả (VND)
                    </label>
                    <CleanNumberInput
                      value={totalLandlordCommission}
                      placeholder="VD: 6500000"
                      onValueChange={(val) => setTotalLandlordCommission(val)}
                      className={inputClass}
                    />
                    <p className="text-[11px] text-stone-500">
                      Hiển thị: <strong>{formatVnd(totalLandlordCommission)}</strong>
                    </p>
                  </div>
                )}

                <div className="lg:col-span-4 space-y-1.5">
                  <label className="text-[11px] font-semibold text-stone-600">
                    % Chia CTV
                  </label>
                  <div className="flex items-center gap-1.5">
                    <CleanNumberInput
                      value={hasCtv ? ctvSplitPercent : 0}
                      max={100}
                      disabled={!hasCtv}
                      placeholder="50"
                      onValueChange={(pct) => setCtvSplitPercent(pct)}
                      className={inputClass}
                    />
                    <span className="text-xs font-bold text-stone-500">%</span>
                  </div>
                  {hasCtv && (
                    <div className="flex flex-wrap gap-1">
                      {[40, 50, 60, 70].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setCtvSplitPercent(pct)}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                            ctvSplitPercent === pct
                              ? "border-blue-400 bg-blue-50 text-blue-800"
                              : "border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-4 space-y-1.5">
                  <label className="text-[11px] font-semibold text-stone-600">
                    Số đợt (1–{MAX_INSTALLMENTS}) &amp; Chu kỳ trả HH
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <CleanNumberInput
                      value={quickInstallmentCount}
                      max={MAX_INSTALLMENTS}
                      placeholder="1"
                      onValueChange={(n) => setQuickInstallmentCount(n)}
                      className={inputClass}
                    />
                    <select
                      disabled={quickInstallmentCount <= 1}
                      value={quickIntervalMonths}
                      onChange={(e) =>
                        setQuickIntervalMonths(Number(e.target.value) || 1)
                      }
                      className={`${inputClass} disabled:bg-stone-100 disabled:text-stone-400`}
                    >
                      <option value={1}>Mỗi 1 tháng</option>
                      <option value={2}>Mỗi 2 tháng</option>
                      <option value={3}>Mỗi 3 tháng</option>
                      <option value={6}>Mỗi 6 tháng</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: "1 lần", count: 1, interval: 1 },
                      { label: "2 đợt", count: 2, interval: 6 },
                      { label: "4 đợt", count: 4, interval: 3 },
                      { label: "12 đợt (1 năm)", count: 12, interval: 1 },
                      { label: "24 đợt (2 năm)", count: 24, interval: 1 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setQuickInstallmentCount(preset.count);
                          setQuickIntervalMonths(preset.interval);
                        }}
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          quickInstallmentCount === preset.count &&
                          (preset.count === 1 ||
                            quickIntervalMonths === preset.interval)
                            ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                            : "border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Thanh kết quả máy tính mini + nút áp dụng xuống các đợt */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200/80 bg-[#faf8f4] px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    HH Chủ nhà:{" "}
                    <strong className="text-emerald-700">
                      {formatVnd(effectiveTotalLandlord)}
                    </strong>
                  </span>
                  {hasCtv && (
                    <>
                      <span>·</span>
                      <span>
                        Chia CTV ({ctvSplitPercent}%):{" "}
                        <strong className="text-blue-700">
                          {formatVnd(effectiveTotalCtv)}
                        </strong>
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span>
                    Ròng:{" "}
                    <strong className="text-[#8c6e23]">
                      {formatVnd(effectiveTotalLandlord - effectiveTotalCtv)}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setQuickInstallmentCount(1);
                      applySplitInstallments({ count: 1 });
                    }}
                    className="h-8 rounded-lg border-stone-300 bg-white text-xs font-semibold text-stone-800 hover:bg-stone-50"
                  >
                    Áp dụng trả 1 lần
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => applySplitInstallments()}
                    className="h-8 rounded-lg bg-stone-900 hover:bg-stone-800 text-[#f3d684] text-xs font-bold gap-1.5"
                  >
                    <Calculator className="h-3.5 w-3.5" />
                    {quickInstallmentCount === 1
                      ? "Đẩy xuống bảng"
                      : `Chia ${quickInstallmentCount} đợt (làm tròn)`}
                  </Button>
                </div>
              </div>
            </div>

            {/* Danh sách chi tiết từng đợt (chỉnh tay tự do) */}
            <div className="space-y-2.5">
              {installments.map((inst, idx) => (
                <div
                  key={inst.id}
                  className="rounded-xl border border-stone-200 bg-white p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <span className="rounded-md bg-stone-900 px-2 py-0.5 text-[11px] font-bold text-white">
                        #{idx + 1}
                      </span>
                      <input
                        type="text"
                        value={inst.label}
                        onChange={(e) =>
                          updateInstallment(idx, { label: e.target.value })
                        }
                        placeholder="Tên đợt thanh toán..."
                        className="flex-1 h-9 rounded-lg border border-stone-200 px-2.5 text-xs font-semibold text-stone-900 outline-none focus:border-[#b8922a]"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] font-semibold text-stone-500">
                        Hạn thanh toán:
                      </label>
                      <input
                        required
                        type="date"
                        value={inst.dueDate}
                        onChange={(e) =>
                          updateInstallment(idx, { dueDate: e.target.value })
                        }
                        className="h-9 rounded-lg border border-stone-200 px-2 text-xs font-semibold outline-none appearance-none focus:border-[#b8922a]"
                      />
                      {installments.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeInstallment(idx)}
                          aria-label="Xóa đợt"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 2 Vế: Thu từ chủ nhà & Chi cho CTV */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {/* Vế 1: Thu chủ nhà */}
                    <div className="rounded-lg border border-emerald-200/70 bg-emerald-50/40 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <p className="font-bold text-emerald-800">
                          Vế 1 · Thu từ Chủ nhà
                        </p>
                        <span className="font-semibold text-emerald-700">
                          {formatVnd(inst.landlordAmount)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <CleanNumberInput
                          value={inst.landlordAmount}
                          placeholder="0"
                          onValueChange={(val) =>
                            updateInstallment(idx, {
                              landlordAmount: val,
                            })
                          }
                          className="h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-bold outline-none focus:border-emerald-500"
                        />
                        <select
                          value={inst.landlordStatus}
                          onChange={(e) => {
                            const st = e.target.value as
                              | "pending"
                              | "received"
                              | "cancelled";
                            updateInstallment(idx, {
                              landlordStatus: st,
                              landlordPaidAt:
                                st === "received"
                                  ? inst.landlordPaidAt || todayIsoVietnam()
                                  : "",
                              ctvStatus:
                                st === "cancelled" && inst.ctvStatus === "unpaid"
                                  ? "cancelled"
                                  : st === "pending" && inst.ctvStatus === "cancelled"
                                    ? "unpaid"
                                    : inst.ctvStatus,
                            });
                          }}
                          className="h-9 rounded-lg border border-stone-200 bg-white px-2 text-xs font-semibold outline-none"
                        >
                          <option value="pending">Chờ thu</option>
                          <option value="received">Đã thu ✓</option>
                          <option value="cancelled">Đã ngắt</option>
                        </select>
                      </div>
                    </div>

                    {/* Vế 2: Chi CTV */}
                    <div className="rounded-lg border border-blue-200/70 bg-blue-50/40 p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <p className="font-bold text-blue-800">
                          Vế 2 · Chi cho CTV
                        </p>
                        <span className="font-semibold text-blue-700">
                          {hasCtv ? formatVnd(inst.ctvAmount) : "0đ"}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <CleanNumberInput
                          disabled={!hasCtv}
                          value={hasCtv ? inst.ctvAmount : 0}
                          placeholder="0"
                          onValueChange={(val) =>
                            updateInstallment(idx, {
                              ctvAmount: val,
                            })
                          }
                          className="h-9 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-bold outline-none focus:border-blue-500 disabled:bg-stone-100"
                        />
                        <select
                          disabled={!hasCtv}
                          value={hasCtv ? inst.ctvStatus : "na"}
                          onChange={(e) => {
                            const st = e.target.value as
                              | "unpaid"
                              | "paid"
                              | "na"
                              | "cancelled";
                            updateInstallment(idx, {
                              ctvStatus: st,
                              ctvPaidAt:
                                st === "paid"
                                  ? inst.ctvPaidAt || todayIsoVietnam()
                                  : "",
                            });
                          }}
                          className="h-9 rounded-lg border border-stone-200 bg-white px-2 text-xs font-semibold outline-none disabled:bg-stone-100"
                        >
                          <option value="unpaid">Chưa chi CTV</option>
                          <option value="paid">Đã chi CTV ✓</option>
                          <option value="cancelled">Đã ngắt</option>
                          <option value="na">Không có CTV</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              ))}

              <button
                type="button"
                onClick={handleAddInstallmentRow}
                className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:border-[#cda533] hover:text-[#9b8052]"
              >
                <Plus className="h-3.5 w-3.5" /> Thêm 1 đợt thanh toán nữa
              </button>
            </div>

            {/* Tổng kết nhanh 2 vế */}
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-stone-900 p-3 text-white text-xs">
              <div>
                <p className="text-stone-400">Tổng thu Chủ nhà</p>
                <p className="font-bold text-sm text-emerald-300 mt-0.5">
                  {formatVnd(sumLandlord)}
                </p>
              </div>
              <div>
                <p className="text-stone-400">Tổng chi CTV</p>
                <p className="font-bold text-sm text-blue-300 mt-0.5">
                  {formatVnd(sumCtv)}
                </p>
              </div>
              <div>
                <p className="text-stone-400">Lợi nhuận ròng</p>
                <p className="font-bold text-sm text-[#f3d684] mt-0.5">
                  {formatVnd(netProfit)}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-stone-700">
              Ghi chú nội bộ (điều khoản cọc, thỏa thuận hoa hồng với chủ nhà...)
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="VD: Chủ nhà cam kết trả đợt 2 khi khách thanh toán kỳ quý 2..."
              className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#b8922a] resize-none h-16"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-xl"
            >
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl bg-stone-900 hover:bg-stone-800 text-[#f3d684] font-bold px-6 gap-2"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {isEditMode ? "Lưu thay đổi hợp đồng" : "Lưu Deal & Lịch hoa hồng"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
