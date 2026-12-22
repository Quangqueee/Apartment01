export type DealStage =
  | "viewing"
  | "deposit"
  | "signed"
  | "collecting"
  | "completed"
  | "terminated"
  | "cancelled";

export type InstallmentLandlordStatus = "pending" | "received" | "cancelled";
export type InstallmentCtvStatus = "unpaid" | "paid" | "na" | "cancelled";
export type RenewalStatus = "none" | "contacted" | "renewed" | "ended";
export type DealLeadSource =
  | "facebook_ads"
  | "google_ads"
  | "tiktok_ads"
  | "organic"
  | "ctv"
  | "zalo"
  | "other";

export interface DealAttributionTouchLike {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  gclid?: string;
  ttclid?: string;
  landingPath?: string;
  referrer?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
}

export interface DealAttributionLike {
  firstTouch?: DealAttributionTouchLike | null;
  lastTouch?: DealAttributionTouchLike | null;
}

export interface CommissionInstallment {
  id: string;
  label: string;
  dueDate: string; // yyyy-MM-dd
  landlordAmount: number; // VND thu từ chủ nhà
  landlordStatus: InstallmentLandlordStatus;
  landlordPaidAt?: string;
  ctvAmount: number; // VND chi cho CTV
  ctvStatus: InstallmentCtvStatus;
  ctvPaidAt?: string;
  note?: string;
}

export interface DealRecord {
  id: string;
  code: string;
  stage: DealStage;
  apartmentId?: string;
  apartmentCode?: string;
  apartmentTitle: string;
  district?: string;
  landlordName?: string;
  landlordPhone?: string;
  clientName: string;
  clientPhone?: string;
  ctvId?: string;
  ctvName?: string;
  ctvPhone?: string;
  ctvBankName?: string;
  ctvBankAccountName?: string;
  ctvBankAccountNumber?: string;
  monthlyRent: number; // VND/tháng
  leaseStartDate: string; // yyyy-MM-dd
  leaseMonths: number;
  leaseEndDate: string; // yyyy-MM-dd
  paymentCycleMonths: number; // Chu kỳ khách đóng tiền nhà (1, 3, 6, 12)
  totalLandlordCommission: number; // VND
  ctvSplitPercent: number; // 0..100
  totalCtvCommission: number; // VND
  installments: CommissionInstallment[];
  renewalStatus?: RenewalStatus;
  renewalNote?: string;
  terminatedAt?: string;
  terminationReason?: string;
  leadSource?: DealLeadSource;
  utmCampaign?: string;
  utmSource?: string;
  utmMedium?: string;
  sourceBookingId?: string;
  sourceBookingCollection?: string;
  notes?: string;
  ownerAdminId: string;
  ownerAdminName?: string;
  createdAt: string;
  updatedAt: string;
}

export const DEAL_STAGES: {
  value: DealStage;
  label: string;
  badgeClass: string;
}[] = [
  {
    value: "viewing",
    label: "Đã dẫn xem",
    badgeClass: "border-stone-200 bg-stone-100 text-stone-700",
  },
  {
    value: "deposit",
    label: "Đang giữ cọc",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  {
    value: "signed",
    label: "Đã ký hợp đồng",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
  },
  {
    value: "collecting",
    label: "Đang thu hoa hồng",
    badgeClass: "border-indigo-200 bg-indigo-50 text-indigo-700",
  },
  {
    value: "completed",
    label: "Đã quyết toán xong",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  {
    value: "terminated",
    label: "Ngắt / Thanh lý sớm",
    badgeClass: "border-orange-200 bg-orange-50 text-orange-800",
  },
  {
    value: "cancelled",
    label: "Đã hủy deal",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-700",
  },
];

export const RENEWAL_STATUSES: {
  value: RenewalStatus;
  label: string;
  badgeClass: string;
}[] = [
  {
    value: "none",
    label: "Chưa liên hệ",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  {
    value: "contacted",
    label: "Đã liên hệ chủ nhà",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
  },
  {
    value: "renewed",
    label: "Khách đã tái ký",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  {
    value: "ended",
    label: "Trả phòng / Lấy lại giỏ",
    badgeClass: "border-purple-200 bg-purple-50 text-purple-700",
  },
];

export const DEAL_LEAD_SOURCES: {
  value: DealLeadSource;
  label: string;
  badgeClass: string;
}[] = [
  {
    value: "facebook_ads",
    label: "Facebook Ads",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
  },
  {
    value: "google_ads",
    label: "Google Ads",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  {
    value: "tiktok_ads",
    label: "TikTok Ads",
    badgeClass: "border-zinc-300 bg-zinc-100 text-zinc-800",
  },
  {
    value: "zalo",
    label: "Zalo",
    badgeClass: "border-sky-200 bg-sky-50 text-sky-700",
  },
  {
    value: "ctv",
    label: "CTV / Sale",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  {
    value: "organic",
    label: "Organic / SEO",
    badgeClass: "border-teal-200 bg-teal-50 text-teal-800",
  },
  {
    value: "other",
    label: "Nguồn khác",
    badgeClass: "border-stone-200 bg-stone-100 text-stone-700",
  },
];

export function getDealLeadSourceMeta(source?: DealLeadSource) {
  return (
    DEAL_LEAD_SOURCES.find((item) => item.value === source) ||
    DEAL_LEAD_SOURCES[DEAL_LEAD_SOURCES.length - 1]
  );
}

export function inferDealLeadSource(
  attribution?: DealAttributionLike | null,
  isCtv = false,
): DealLeadSource {
  if (isCtv) return "ctv";
  const touch = attribution?.lastTouch || attribution?.firstTouch;
  if (!touch) return "organic";

  const src = String(touch.utmSource || touch.utm_source || "")
    .trim()
    .toLowerCase();
  const med = String(touch.utmMedium || touch.utm_medium || "")
    .trim()
    .toLowerCase();

  if (
    touch.fbclid ||
    src.includes("facebook") ||
    src === "fb" ||
    src.includes("instagram") ||
    src === "ig" ||
    src.includes("meta")
  ) {
    return "facebook_ads";
  }
  if (touch.ttclid || src.includes("tiktok")) {
    return "tiktok_ads";
  }
  if (
    touch.gclid ||
    (src.includes("google") &&
      (!med ||
        med.includes("cpc") ||
        med.includes("ppc") ||
        med.includes("ads") ||
        med.includes("paid")))
  ) {
    return "google_ads";
  }
  if (src.includes("zalo")) {
    return "zalo";
  }
  if (
    src.includes("ctv") ||
    src.includes("referral") ||
    src.includes("affiliate")
  ) {
    return "ctv";
  }
  if (!src || src === "direct" || src === "organic" || src === "google") {
    return "organic";
  }
  return "other";
}

export function getDealStageMeta(stage: DealStage) {
  return DEAL_STAGES.find((s) => s.value === stage) || DEAL_STAGES[0];
}

export function getRenewalStatusMeta(status?: RenewalStatus) {
  return (
    RENEWAL_STATUSES.find((s) => s.value === (status || "none")) ||
    RENEWAL_STATUSES[0]
  );
}

export function todayIsoVietnam(now = new Date()): string {
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return vn.toISOString().slice(0, 10);
}

export function addMonthsIso(dateIso: string, months: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return "";
  const [y, m, d] = dateIso.split("-").map(Number);
  const totalMonths = y * 12 + (m - 1) + Math.round(months);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(
    clampedDay,
  ).padStart(2, "0")}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromIso) || !/^\d{4}-\d{2}-\d{2}$/.test(toIso)) {
    return null;
  }
  const fromMs = Date.parse(`${fromIso}T00:00:00Z`);
  const toMs = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000));
}

export function formatVnd(amount: number | undefined | null): string {
  const num = Number(amount);
  if (!Number.isFinite(num) || num === 0) return "0đ";
  return `${Math.round(num).toLocaleString("vi-VN")}đ`;
}

export function formatVndCompact(amount: number | undefined | null): string {
  const num = Number(amount);
  if (!Number.isFinite(num) || num === 0) return "0đ";
  const abs = Math.abs(num);
  const sign = num < 0 ? "-" : "";
  if (abs >= 1_000_000_000) {
    return `${sign}${(abs / 1_000_000_000).toLocaleString("vi-VN", {
      maximumFractionDigits: 2,
    })} tỷ`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${(abs / 1_000_000).toLocaleString("vi-VN", {
      maximumFractionDigits: 2,
    })} tr`;
  }
  return `${sign}${Math.round(abs).toLocaleString("vi-VN")}đ`;
}

/**
 * Làm tròn đẹp về bội số 10.000đ (khi số tiền >= 100.000đ) để tránh số lẻ kiểu 1.083.333đ.
 */
export function roundCleanVnd(amount: number, unit = 10_000): number {
  const num = Math.max(0, Math.round(amount || 0));
  if (num < unit * 2) return num;
  return Math.round(num / unit) * unit;
}

/**
 * Tự động chia các đợt thanh toán hoa hồng theo tiến độ (2 vế: Thu chủ nhà & Chi CTV).
 * Các đợt đầu được làm tròn chẵn chục nghìn (10.000đ), đợt cuối nhận phần bù
 * để tổng các đợt luôn khớp chính xác 100% tổng hoa hồng.
 */
export function generateCommissionInstallments(params: {
  totalLandlordCommission: number;
  ctvSplitPercent: number;
  hasCtv: boolean;
  installmentCount: number;
  startDate: string;
  intervalMonths: number;
  roundUnit?: number;
}): CommissionInstallment[] {
  const count = Math.max(1, Math.min(36, Math.round(params.installmentCount || 1)));
  const unit = params.roundUnit ?? 10_000;
  const totalLandlord = Math.max(0, Math.round(params.totalLandlordCommission || 0));
  const splitPct = params.hasCtv
    ? Math.max(0, Math.min(100, Number(params.ctvSplitPercent) || 0))
    : 0;
  const totalCtv = roundCleanVnd((totalLandlord * splitPct) / 100, unit);
  const interval = Math.max(1, Math.round(params.intervalMonths || 3));
  const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(params.startDate)
    ? params.startDate
    : todayIsoVietnam();

  const perLandlordRaw = totalLandlord / count;
  const perCtvRaw = totalCtv / count;
  const perLandlord =
    count === 1 ? totalLandlord : Math.floor(perLandlordRaw / unit) * unit || Math.floor(perLandlordRaw);
  const perCtv =
    count === 1 ? totalCtv : Math.floor(perCtvRaw / unit) * unit || Math.floor(perCtvRaw);

  const installments: CommissionInstallment[] = [];
  let landlordAllocated = 0;
  let ctvAllocated = 0;

  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const landlordAmount = isLast
      ? Math.max(0, totalLandlord - landlordAllocated)
      : Math.min(perLandlord, Math.max(0, totalLandlord - landlordAllocated));
    const ctvAmount = isLast
      ? Math.max(0, totalCtv - ctvAllocated)
      : Math.min(perCtv, Math.max(0, totalCtv - ctvAllocated));

    landlordAllocated += landlordAmount;
    ctvAllocated += ctvAmount;

    const dueDate = i === 0 ? baseDate : addMonthsIso(baseDate, i * interval);
    const label =
      count === 1
        ? "Thanh toán 1 lần (Khi ký HĐ)"
        : i === 0
          ? "Đợt 1 (Khi ký HĐ)"
          : `Đợt ${i + 1} (Tháng thứ ${i * interval + 1})`;

    installments.push({
      id: `inst_${i + 1}`,
      label,
      dueDate,
      landlordAmount,
      landlordStatus: "pending",
      ctvAmount,
      ctvStatus: params.hasCtv && ctvAmount > 0 ? "unpaid" : "na",
      note: "",
    });
  }

  return installments;
}

export type InstallmentUrgency =
  | "received"
  | "cancelled"
  | "overdue"
  | "due_soon"
  | "upcoming";

export function getInstallmentUrgency(
  inst: Pick<CommissionInstallment, "dueDate" | "landlordStatus">,
  todayIso = todayIsoVietnam(),
): { status: InstallmentUrgency; daysDiff: number | null } {
  if (inst.landlordStatus === "received") {
    return { status: "received", daysDiff: null };
  }
  if (inst.landlordStatus === "cancelled") {
    return { status: "cancelled", daysDiff: null };
  }
  const days = diffDaysIso(todayIso, inst.dueDate);
  if (days === null) return { status: "upcoming", daysDiff: null };
  if (days < 0) return { status: "overdue", daysDiff: days };
  if (days <= 7) return { status: "due_soon", daysDiff: days };
  return { status: "upcoming", daysDiff: days };
}

export function getLeaseRenewalAlert(
  deal: Pick<DealRecord, "stage" | "leaseEndDate" | "renewalStatus">,
  todayIso = todayIsoVietnam(),
): {
  daysLeft: number | null;
  isExpiringSoon: boolean;
  isExpired: boolean;
} {
  if (
    deal.stage === "cancelled" ||
    deal.stage === "terminated" ||
    deal.stage === "viewing" ||
    deal.renewalStatus === "renewed" ||
    deal.renewalStatus === "ended"
  ) {
    return { daysLeft: null, isExpiringSoon: false, isExpired: false };
  }
  const daysLeft = diffDaysIso(todayIso, deal.leaseEndDate);
  if (daysLeft === null) {
    return { daysLeft: null, isExpiringSoon: false, isExpired: false };
  }
  return {
    daysLeft,
    isExpired: daysLeft < 0,
    isExpiringSoon: daysLeft >= 0 && daysLeft <= 45,
  };
}

export interface MonthlyRevenuePoint {
  month: string; // yyyy-MM
  label: string; // T12/26
  grossReceived: number;
  grossExpected: number;
  ctvPaid: number;
  netReceived: number;
}

export interface DealLeadSourceBreakdownItem {
  leadSource: DealLeadSource;
  label: string;
  dealCount: number;
  signedDealCount: number;
  totalCommission: number;
  totalCtvCommission: number;
  netCommission: number;
}

export interface DealCampaignBreakdownItem {
  utmCampaign: string;
  leadSource: DealLeadSource;
  dealCount: number;
  totalCommission: number;
}

export interface DealsLeadSourceSummary {
  byLeadSource: DealLeadSourceBreakdownItem[];
  byCampaign: DealCampaignBreakdownItem[];
}

export interface DealsRevenueSummary {
  totalDeals: number;
  activeDeals: number;
  signedOrBetterDeals: number;
  totalGrossExpected: number;
  totalGrossReceived: number;
  totalGrossPending: number;
  totalGrossOverdue: number;
  totalCtvExpected: number;
  totalCtvPaid: number;
  totalCtvUnpaid: number;
  netReceivedProfit: number;
  netExpectedProfit: number;
  overdueInstallmentCount: number;
  dueSoonInstallmentCount: number;
  expiringLeaseCount: number;
  monthlySeries: MonthlyRevenuePoint[];
  byLeadSource: DealLeadSourceBreakdownItem[];
  byCampaign: DealCampaignBreakdownItem[];
}

export function summarizeDealsByLeadSource(
  deals: DealRecord[],
  options: { monthFilter?: string } = {},
): DealsLeadSourceSummary {
  const monthFilter = (options.monthFilter || "").trim();
  const sourceMap = new Map<DealLeadSource, DealLeadSourceBreakdownItem>();
  const campaignMap = new Map<string, DealCampaignBreakdownItem>();

  for (const deal of deals) {
    if (deal.stage === "cancelled") continue;

    if (monthFilter) {
      const installments = Array.isArray(deal.installments) ? deal.installments : [];
      const matchesInstallment = installments.some((inst) => {
        const dueMonth = (inst.dueDate || "").slice(0, 7);
        const paidMonth = (inst.landlordPaidAt || inst.dueDate || "").slice(0, 7);
        return (
          dueMonth === monthFilter ||
          (inst.landlordStatus === "received" && paidMonth === monthFilter)
        );
      });
      const dealMonth = (deal.leaseStartDate || deal.createdAt || "").slice(0, 7);
      if (!matchesInstallment && dealMonth !== monthFilter) continue;
    }

    const leadSource: DealLeadSource =
      deal.leadSource ||
      (deal.ctvId || deal.ctvName ? "ctv" : "organic");
    const isSignedOrBetter = ["signed", "collecting", "completed"].includes(
      deal.stage,
    );
    const totalCommission = Math.max(
      0,
      Number(deal.totalLandlordCommission) || 0,
    );
    const totalCtvCommission = Math.max(0, Number(deal.totalCtvCommission) || 0);

    const existing = sourceMap.get(leadSource) || {
      leadSource,
      label: getDealLeadSourceMeta(leadSource).label,
      dealCount: 0,
      signedDealCount: 0,
      totalCommission: 0,
      totalCtvCommission: 0,
      netCommission: 0,
    };
    existing.dealCount += 1;
    if (isSignedOrBetter) existing.signedDealCount += 1;
    existing.totalCommission += totalCommission;
    existing.totalCtvCommission += totalCtvCommission;
    existing.netCommission =
      existing.totalCommission - existing.totalCtvCommission;
    sourceMap.set(leadSource, existing);

    const campaign = (deal.utmCampaign || "").trim();
    if (campaign) {
      const key = `${leadSource}:${campaign}`;
      const campEntry = campaignMap.get(key) || {
        utmCampaign: campaign,
        leadSource,
        dealCount: 0,
        totalCommission: 0,
      };
      campEntry.dealCount += 1;
      campEntry.totalCommission += totalCommission;
      campaignMap.set(key, campEntry);
    }
  }

  const byLeadSource = Array.from(sourceMap.values()).sort(
    (a, b) =>
      b.totalCommission - a.totalCommission || b.dealCount - a.dealCount,
  );
  const byCampaign = Array.from(campaignMap.values())
    .sort(
      (a, b) =>
        b.totalCommission - a.totalCommission || b.dealCount - a.dealCount,
    )
    .slice(0, 10);

  return { byLeadSource, byCampaign };
}

export function summarizeDealsRevenue(
  deals: DealRecord[],
  options: { monthFilter?: string; todayIso?: string } = {},
): DealsRevenueSummary {
  const todayIso = options.todayIso || todayIsoVietnam();
  const monthFilter = (options.monthFilter || "").trim(); // yyyy-MM or ""

  let totalDeals = 0;
  let activeDeals = 0;
  let signedOrBetterDeals = 0;
  let totalGrossExpected = 0;
  let totalGrossReceived = 0;
  let totalGrossPending = 0;
  let totalGrossOverdue = 0;
  let totalCtvExpected = 0;
  let totalCtvPaid = 0;
  let totalCtvUnpaid = 0;
  let overdueInstallmentCount = 0;
  let dueSoonInstallmentCount = 0;
  let expiringLeaseCount = 0;

  const monthlyMap = new Map<string, MonthlyRevenuePoint>();

  const ensureMonth = (monthKey: string) => {
    if (!/^\d{4}-\d{2}$/.test(monthKey)) return null;
    let point = monthlyMap.get(monthKey);
    if (!point) {
      const [y, m] = monthKey.split("-");
      point = {
        month: monthKey,
        label: `T${Number(m)}/${y.slice(2)}`,
        grossReceived: 0,
        grossExpected: 0,
        ctvPaid: 0,
        netReceived: 0,
      };
      monthlyMap.set(monthKey, point);
    }
    return point;
  };

  for (const deal of deals) {
    totalDeals += 1;
    if (deal.stage === "cancelled") continue;
    if (deal.stage !== "terminated") {
      activeDeals += 1;
    }
    if (["signed", "collecting", "completed"].includes(deal.stage)) {
      signedOrBetterDeals += 1;
    }

    const renewal = getLeaseRenewalAlert(deal, todayIso);
    if (renewal.isExpiringSoon || renewal.isExpired) {
      expiringLeaseCount += 1;
    }

    const installments = Array.isArray(deal.installments) ? deal.installments : [];
    for (const inst of installments) {
      const landlordCancelled = inst.landlordStatus === "cancelled";
      const ctvCancelled =
        inst.ctvStatus === "na" || inst.ctvStatus === "cancelled";

      const dueMonth = (inst.dueDate || "").slice(0, 7);
      const paidMonth = (inst.landlordPaidAt || inst.dueDate || "").slice(0, 7);
      const ctvPaidMonth = (inst.ctvPaidAt || inst.dueDate || "").slice(0, 7);

      const landlordAmt = landlordCancelled
        ? 0
        : Math.max(0, Number(inst.landlordAmount) || 0);
      const ctvAmt = ctvCancelled
        ? 0
        : Math.max(0, Number(inst.ctvAmount) || 0);

      // Monthly chart aggregation (chỉ tính các đợt không bị ngắt)
      if (!landlordCancelled) {
        const expectedPoint = ensureMonth(dueMonth);
        if (expectedPoint) expectedPoint.grossExpected += landlordAmt;
      }

      if (inst.landlordStatus === "received") {
        const recPoint = ensureMonth(paidMonth);
        if (recPoint) recPoint.grossReceived += landlordAmt;
      }
      if (inst.ctvStatus === "paid") {
        const ctvPoint = ensureMonth(ctvPaidMonth);
        if (ctvPoint) ctvPoint.ctvPaid += ctvAmt;
      }

      // Apply monthFilter to KPI totals if specified
      if (monthFilter) {
        const matchesMonth =
          dueMonth === monthFilter ||
          (inst.landlordStatus === "received" && paidMonth === monthFilter) ||
          (inst.ctvStatus === "paid" && ctvPaidMonth === monthFilter);
        if (!matchesMonth) continue;
      }

      totalGrossExpected += landlordAmt;
      totalCtvExpected += ctvAmt;

      const urgency = getInstallmentUrgency(inst, todayIso);
      if (inst.landlordStatus === "received") {
        totalGrossReceived += landlordAmt;
      } else if (urgency.status === "overdue") {
        totalGrossOverdue += landlordAmt;
        overdueInstallmentCount += 1;
      } else if (urgency.status !== "cancelled") {
        totalGrossPending += landlordAmt;
        if (urgency.status === "due_soon") {
          dueSoonInstallmentCount += 1;
        }
      }

      if (inst.ctvStatus === "paid") {
        totalCtvPaid += ctvAmt;
      } else if (inst.ctvStatus === "unpaid") {
        totalCtvUnpaid += ctvAmt;
      }
    }
  }

  const monthlySeries = Array.from(monthlyMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-12)
    .map((p) => ({
      ...p,
      netReceived: p.grossReceived - p.ctvPaid,
    }));

  const leadSourceSummary = summarizeDealsByLeadSource(deals, { monthFilter });

  return {
    totalDeals,
    activeDeals,
    signedOrBetterDeals,
    totalGrossExpected,
    totalGrossReceived,
    totalGrossPending,
    totalGrossOverdue,
    totalCtvExpected,
    totalCtvPaid,
    totalCtvUnpaid,
    netReceivedProfit: totalGrossReceived - totalCtvPaid,
    netExpectedProfit: totalGrossExpected - totalCtvExpected,
    overdueInstallmentCount,
    dueSoonInstallmentCount,
    expiringLeaseCount,
    monthlySeries,
    byLeadSource: leadSourceSummary.byLeadSource,
    byCampaign: leadSourceSummary.byCampaign,
  };
}
