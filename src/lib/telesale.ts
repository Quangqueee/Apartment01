import type { ApartmentAvailabilityState } from "@/lib/apartment-availability";
import { parsePhoneList } from "@/lib/phone-list";
import { ROOM_TYPES } from "@/lib/constants";
import { getPublicListingCode } from "@/lib/source-code";
import type { ApartmentCategory, RoomType } from "@/lib/types";

export type TelesaleDisposition =
  | "uncalled"
  | "answered_verified"
  | "no_answer"
  | "busy"
  | "callback_scheduled"
  | "zalo_sent"
  | "wrong_number"
  | "uncooperative";

export interface TelesaleDispositionMeta {
  value: TelesaleDisposition;
  label: string;
  shortLabel: string;
  isConnected: boolean;
  isResolvedForDay: boolean;
  badgeClass: string;
  activeClass: string;
}

export const TELESALE_DISPOSITIONS: TelesaleDispositionMeta[] = [
  {
    value: "uncalled",
    label: "Chưa gọi",
    shortLabel: "Chưa gọi",
    isConnected: false,
    isResolvedForDay: false,
    badgeClass: "border-slate-200 bg-slate-50 text-slate-600",
    activeClass: "border-slate-500 bg-slate-700 text-white",
  },
  {
    value: "answered_verified",
    label: "Đã gọi · Xác nhận xong",
    shortLabel: "Xác nhận xong",
    isConnected: true,
    isResolvedForDay: true,
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
    activeClass: "border-emerald-600 bg-emerald-600 text-white",
  },
  {
    value: "no_answer",
    label: "Không nghe máy",
    shortLabel: "Không nghe",
    isConnected: false,
    isResolvedForDay: false,
    badgeClass: "border-amber-200 bg-amber-50 text-amber-700",
    activeClass: "border-amber-600 bg-amber-600 text-white",
  },
  {
    value: "busy",
    label: "Máy bận / Tắt máy",
    shortLabel: "Máy bận",
    isConnected: false,
    isResolvedForDay: false,
    badgeClass: "border-orange-200 bg-orange-50 text-orange-700",
    activeClass: "border-orange-600 bg-orange-600 text-white",
  },
  {
    value: "callback_scheduled",
    label: "Hẹn gọi lại",
    shortLabel: "Hẹn gọi lại",
    isConnected: true,
    isResolvedForDay: false,
    badgeClass: "border-sky-200 bg-sky-50 text-sky-700",
    activeClass: "border-sky-600 bg-sky-600 text-white",
  },
  {
    value: "zalo_sent",
    label: "Đã nhắn Zalo check",
    shortLabel: "Đã nhắn Zalo",
    isConnected: false,
    isResolvedForDay: true,
    badgeClass: "border-indigo-200 bg-indigo-50 text-indigo-700",
    activeClass: "border-indigo-600 bg-indigo-600 text-white",
  },
  {
    value: "wrong_number",
    label: "Sai số / Thuê bao",
    shortLabel: "Sai số",
    isConnected: false,
    isResolvedForDay: true,
    badgeClass: "border-rose-200 bg-rose-50 text-rose-700",
    activeClass: "border-rose-600 bg-rose-600 text-white",
  },
  {
    value: "uncooperative",
    label: "Không hợp tác / Chặn",
    shortLabel: "Không hợp tác",
    isConnected: true,
    isResolvedForDay: true,
    badgeClass: "border-red-200 bg-red-50 text-red-700",
    activeClass: "border-red-600 bg-red-600 text-white",
  },
];

const DISPOSITION_MAP = new Map<TelesaleDisposition, TelesaleDispositionMeta>(
  TELESALE_DISPOSITIONS.map((item) => [item.value, item]),
);

export function getDispositionMeta(
  value?: string | null,
): TelesaleDispositionMeta {
  return (
    DISPOSITION_MAP.get((value || "uncalled") as TelesaleDisposition) ||
    TELESALE_DISPOSITIONS[0]
  );
}

export interface TelesaleApartmentItem {
  id: string;
  title: string;
  address: string;
  district: string;
  category: ApartmentCategory;
  roomType: RoomType;
  area: number;
  price: number;
  sourceCode: string;
  publicNumber: number | null;
  landlordPhoneNumber: string;
  normalizedPhones: string[];
  primaryPhoneKey: string;
  status: "available" | "rented";
  manualUnconfirmed: boolean;
  availabilityCheckedAt: string;
  expectedAvailableDate: string;
  availabilityState: ApartmentAvailabilityState;
  daysSinceCheck: number | null;
  createdAtMs: number | null;
  updatedAtMs: number | null;
}

export interface TelesaleContactRecord {
  groupKey: string;
  displayPhone: string;
  sourceCodes: string[];
  lastDisposition: TelesaleDisposition;
  lastCalledAt: string | null;
  lastCalledDate: string | null;
  lastCalledByUid: string | null;
  lastCalledByName: string | null;
  nextCallbackAt: string | null;
  note: string;
  totalCalls: number;
  noAnswerStreak: number;
  claimedByUid: string | null;
  claimedByName: string | null;
  claimedDate: string | null;
  updatedAt: string;
}

export interface TelesaleCallLogItem {
  id: string;
  type?: "call" | "status_update";
  groupKey: string;
  displayPhone: string;
  disposition: TelesaleDisposition;
  note: string;
  nextCallbackAt: string | null;
  calledAt: string;
  calledDate: string;
  actorUid: string;
  actorName: string;
  apartmentCount: number;
  statusChangesCount: number;
  action?: string;
}

export interface TelesaleStaffSummary {
  uid: string;
  name: string;
  calls: number;
  connected: number;
  verified: number;
  apartmentsUpdated: number;
}

export interface TelesalePartnerSuggestion {
  id: string;
  originSiteId: string;
  originApartmentId: string;
  matchedApartmentId: string;
  action: "push" | "status_change" | "price_change";
  nextState: "available" | "unconfirmed" | "rented";
  suggestedPush: boolean;
  triggerSource: string;
  availabilityCheckedAt: string;
  receivedAt: string;
  title: string;
  sourceCode: string;
  district: string;
  price: number;
}

export interface TelesaleDailySummary {
  date: string;
  dailyTarget: number;
  totalCalls: number;
  uniqueContactsCalled: number;
  connectedCalls: number;
  connectedRate: number;
  verifiedDoneCount: number;
  noAnswerCount: number;
  busyCount: number;
  wrongNumberCount: number;
  zaloSentCount: number;
  callbackScheduledCount: number;
  uncooperativeCount: number;
  callbacksDueNow: number;
  apartmentsUpdatedToday: number;
  byStaff: TelesaleStaffSummary[];
}

export interface TelesaleSourceCodeBucket {
  sourceCode: string;
  apartments: TelesaleApartmentItem[];
}

export interface TelesaleGroup {
  groupKey: string;
  groupType: "phone" | "sourceCode";
  displayLabel: string;
  secondaryPhones: string[];
  sourceCodes: string[];
  districts: string[];
  apartments: TelesaleApartmentItem[];
  sourceCodeBuckets: TelesaleSourceCodeBucket[];
  stats: {
    total: number;
    available: number;
    unconfirmed: number;
    rented: number;
    expiringSoon: number;
  };
  contact: TelesaleContactRecord | null;
  priorityScore: number;
  isCallbackDue: boolean;
  calledToday: boolean;
}

export function normalizeVietnamPhone(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 8) return "";
  if (digits.startsWith("84") && digits.length >= 10 && digits.length <= 12) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export function extractNormalizedPhones(
  raw?: string | null,
): Array<{ raw: string; normalized: string }> {
  const items = parsePhoneList(raw);
  const seen = new Set<string>();
  const out: Array<{ raw: string; normalized: string }> = [];

  for (const item of items) {
    const normalized = normalizeVietnamPhone(item);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push({ raw: item, normalized });
  }
  return out;
}

export function normalizeSourceCodeKey(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  return trimmed ? trimmed.toUpperCase() : "__EMPTY__";
}

export function sanitizeContactDocId(groupKey: string): string {
  return groupKey.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 200) || "empty";
}

function getRoomTypeLabel(roomType: string): string {
  return ROOM_TYPES.find((r) => r.value === roomType)?.label || roomType || "Khác";
}

function buildSourceCodeBuckets(
  apartments: TelesaleApartmentItem[],
): TelesaleSourceCodeBucket[] {
  const bucketsMap = new Map<string, TelesaleApartmentItem[]>();

  for (const apt of apartments) {
    const code = apt.sourceCode.trim() || "(Chưa có mã nguồn)";
    const key = code.toUpperCase();
    const list = bucketsMap.get(key) || [];
    list.push(apt);
    bucketsMap.set(key, list);
  }

  return Array.from(bucketsMap.values())
    .map((list) => {
      const sorted = [...list].sort((a, b) => {
        // Put unconfirmed & available ahead of rented inside each sourceCode bucket
        const rank = (state: ApartmentAvailabilityState) =>
          state === "unconfirmed" ? 0 : state === "available" ? 1 : 2;
        const diff = rank(a.availabilityState) - rank(b.availabilityState);
        if (diff !== 0) return diff;
        return a.price - b.price;
      });
      return {
        sourceCode: sorted[0].sourceCode.trim() || "(Chưa có mã nguồn)",
        apartments: sorted,
      };
    })
    .sort((a, b) => {
      if (a.sourceCode === "(Chưa có mã nguồn)") return 1;
      if (b.sourceCode === "(Chưa có mã nguồn)") return -1;
      return a.sourceCode.localeCompare(b.sourceCode, "vi");
    });
}

export function buildTelesaleGroups(params: {
  apartments: TelesaleApartmentItem[];
  contactsByKey: Record<string, TelesaleContactRecord>;
  groupBy: "phone" | "sourceCode";
  todayIso: string;
  nowMs?: number;
}): TelesaleGroup[] {
  const {
    apartments,
    contactsByKey,
    groupBy,
    todayIso,
    nowMs = Date.now(),
  } = params;

  const grouped = new Map<string, TelesaleApartmentItem[]>();

  for (const apt of apartments) {
    const key =
      groupBy === "phone"
        ? apt.primaryPhoneKey
        : `src:${normalizeSourceCodeKey(apt.sourceCode)}`;
    const bucket = grouped.get(key) || [];
    bucket.push(apt);
    grouped.set(key, bucket);
  }

  const results: TelesaleGroup[] = [];

  for (const [groupKey, groupApartments] of grouped.entries()) {
    const uniquePhones: string[] = [];
    const phoneSeen = new Set<string>();
    const sourceCodeSet = new Set<string>();
    const districtSet = new Set<string>();

    let available = 0;
    let unconfirmed = 0;
    let rented = 0;
    let expiringSoon = 0;

    for (const apt of groupApartments) {
      for (const phone of apt.normalizedPhones) {
        if (!phoneSeen.has(phone)) {
          phoneSeen.add(phone);
          uniquePhones.push(phone);
        }
      }
      const trimmedCode = apt.sourceCode.trim();
      if (trimmedCode) sourceCodeSet.add(trimmedCode);
      if (apt.district.trim()) districtSet.add(apt.district.trim());

      if (apt.availabilityState === "rented") {
        rented += 1;
      } else if (apt.availabilityState === "unconfirmed") {
        unconfirmed += 1;
      } else {
        available += 1;
        if (apt.daysSinceCheck !== null && apt.daysSinceCheck >= 15) {
          expiringSoon += 1;
        }
      }
    }

    const sourceCodeBuckets = buildSourceCodeBuckets(groupApartments);
    const orderedApartments = sourceCodeBuckets.flatMap((b) => b.apartments);

    // Lookup contact either by exact groupKey or (in sourceCode mode) fallback to primary phone contact
    let contact = contactsByKey[groupKey] || null;
    if (!contact && groupBy === "sourceCode" && uniquePhones.length > 0) {
      contact = contactsByKey[`phone:${uniquePhones[0]}`] || null;
    }

    const displayLabel =
      groupBy === "phone"
        ? uniquePhones[0] || "(Chưa có SĐT chủ nhà)"
        : groupApartments[0]?.sourceCode.trim() || "(Chưa có mã nguồn)";

    const secondaryPhones =
      groupBy === "phone" ? uniquePhones.slice(1) : uniquePhones;

    const calledToday = Boolean(contact && contact.lastCalledDate === todayIso);
    const callbackMs = contact?.nextCallbackAt
      ? Date.parse(contact.nextCallbackAt)
      : NaN;
    const isCallbackDue =
      contact?.lastDisposition === "callback_scheduled" &&
      Number.isFinite(callbackMs) &&
      callbackMs <= nowMs;

    let priorityScore = 0;
    if (isCallbackDue) priorityScore += 1000;
    if (
      contact?.lastDisposition === "wrong_number" ||
      contact?.lastDisposition === "uncooperative"
    ) {
      priorityScore -= 400;
    }
    if (calledToday && contact?.lastDisposition === "answered_verified") {
      priorityScore -= 300;
    }
    priorityScore += Math.min(300, unconfirmed * 30);
    priorityScore += Math.min(200, expiringSoon * 20);
    priorityScore += Math.min(240, groupApartments.length * 12);
    const lastCalledMs = contact?.lastCalledAt
      ? Date.parse(contact.lastCalledAt)
      : NaN;
    if (!Number.isFinite(lastCalledMs) || nowMs - lastCalledMs >= 7 * 86_400_000) {
      priorityScore += 60;
    }

    results.push({
      groupKey,
      groupType: groupBy,
      displayLabel,
      secondaryPhones,
      sourceCodes: Array.from(sourceCodeSet).sort((a, b) =>
        a.localeCompare(b, "vi"),
      ),
      districts: Array.from(districtSet).sort((a, b) =>
        a.localeCompare(b, "vi"),
      ),
      apartments: orderedApartments,
      sourceCodeBuckets,
      stats: {
        total: groupApartments.length,
        available,
        unconfirmed,
        rented,
        expiringSoon,
      },
      contact,
      priorityScore,
      isCallbackDue,
      calledToday,
    });
  }

  return results;
}

export function buildZaloCheckMessage(
  group: TelesaleGroup,
  siteName: string,
): string {
  const maxItems = 12;
  const shown = group.apartments.slice(0, maxItems);
  const lines = shown.map((apt, index) => {
    const code =
      apt.sourceCode.trim() ||
      getPublicListingCode(apt.id, apt.publicNumber);
    const room = getRoomTypeLabel(apt.roomType);
    const priceText = apt.price > 0 ? `${apt.price}tr` : "thỏa thuận";
    const loc = apt.address || apt.title || apt.district;
    return `${index + 1}. [${code}] ${loc} (${room}, ${priceText})`;
  });

  if (group.apartments.length > maxItems) {
    lines.push(`... và ${group.apartments.length - maxItems} căn khác cùng số.`);
  }

  return [
    `Chào anh/chị, bên ${siteName} xin phép kiểm tra nhanh tình trạng phòng trống hôm nay ạ:`,
    ...lines,
    `Anh/chị cho em xin xác nhận các căn nào hiện còn trống và giá mới nhất (nếu có thay đổi) để bên em đẩy khách xem ngay nhé ạ. Em cảm ơn anh/chị!`,
  ].join("\n");
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildTelesaleCsv(groups: TelesaleGroup[]): string {
  const headers = [
    "Nhom SĐT / Ma nguon",
    "SĐT phu",
    "So luong can",
    "Can trong",
    "Can xac nhan",
    "Tam het",
    "Cac ma nguon",
    "Quan",
    "Trang thai goi gan nhat",
    "Ngay goi gan nhat",
    "Nhan su goi",
    "Hen goi lai",
    "Ghi chu chu nha",
  ];

  const rows = groups.map((g) => {
    const disp = getDispositionMeta(g.contact?.lastDisposition);
    return [
      g.displayLabel,
      g.secondaryPhones.join(" | "),
      g.stats.total,
      g.stats.available,
      g.stats.unconfirmed,
      g.stats.rented,
      g.sourceCodes.join(" | "),
      g.districts.join(" | "),
      disp.label,
      g.contact?.lastCalledDate || "",
      g.contact?.lastCalledByName || "",
      g.contact?.nextCallbackAt || "",
      g.contact?.note || "",
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  return "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
}

export function buildDailyReportCsv(logs: TelesaleCallLogItem[]): string {
  const headers = [
    "Thoi gian",
    "Ngay",
    "Loai tac vu",
    "SĐT / Nhom",
    "Ket qua goi",
    "So can cap nhat",
    "Nhan su thuc hien",
    "Hen goi lai",
    "Ghi chu",
  ];

  const rows = logs.map((log) => {
    const disp = getDispositionMeta(log.disposition);
    return [
      log.calledAt,
      log.calledDate,
      log.type === "status_update" ? `Cập nhật trạng thái (${log.action || ""})` : "Gọi điện",
      log.displayPhone || log.groupKey,
      log.type === "status_update" ? "-" : disp.label,
      log.statusChangesCount || 0,
      log.actorName,
      log.nextCallbackAt || "",
      log.note || "",
    ]
      .map(escapeCsvCell)
      .join(",");
  });

  return "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
}
