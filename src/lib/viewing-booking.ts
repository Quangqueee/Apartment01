export type ViewingSlot = { date: string; time: string };
export type ViewingMode = "in_person" | "video";
export type ContactChannel = "zalo" | "phone" | "whatsapp" | "telegram" | "email";
export type ViewingPreferences = {
  mode: ViewingMode;
  slots: ViewingSlot[];
  contactChannel: ContactChannel;
  contactEmail?: string;
  moveInDate?: string;
};

const BANGKOK = "Asia/Bangkok";
const DAY_MS = 86_400_000;

export function localViewingNow(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: BANGKOK,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(now).replace(" ", "T");
}

export function validViewingPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return /^[0-9+() .-]{8,24}$/.test(value) && digits.length >= 9 && digits.length <= 15;
}

export function formatViewingPhone(value: string | null | undefined) {
  if (!value) return "";
  const digits = value.replace(/\D/g, "");
  if (/^0\d{9}$/.test(digits)) return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  if (/^84\d{9}$/.test(digits)) return `+84 ${digits.slice(2, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}`;
  return value.trim();
}

export function validViewingDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date)
    && !Number.isNaN(Date.parse(`${date}T00:00:00Z`))
    && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
}

export function validateViewingSlots(slots: ViewingSlot[], now = new Date()): string | null {
  if (slots.length < 1 || slots.length > 3) return "Chọn từ một đến ba thời gian xem nhà.";
  const localNow = localViewingNow(now);
  const today = localNow.slice(0, 10);
  const latest = new Date(now.getTime() + 366 * DAY_MS).toISOString().slice(0, 10);
  const seen = new Set<string>();
  for (const slot of slots) {
    if (!validViewingDate(slot.date) ||
      slot.date < today || slot.date > latest) return "Ngày xem phải nằm trong 12 tháng tới.";
    if (slot.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.time)) return "Giờ xem không hợp lệ.";
    if (slot.time && (slot.time < "08:00" || slot.time > "22:00")) return "Chọn giờ xem từ 08:00 đến 22:00.";
    if (slot.date === today) {
      if (!slot.time) return "Nếu xem trong hôm nay, hãy chọn giờ cụ thể hoặc gọi hotline.";
      const earliest = localViewingNow(new Date(now.getTime() + 2 * 60 * 60 * 1000));
      if (`${slot.date}T${slot.time}` < earliest) return "Vui lòng hẹn trước ít nhất 2 giờ.";
    }
    const key = `${slot.date}T${slot.time}`;
    if (seen.has(key)) return "Các phương án thời gian cần khác nhau.";
    seen.add(key);
  }
  return null;
}

export function viewingSlotLabel(slot: ViewingSlot) {
  const [year, month, day] = slot.date.split("-");
  return `${day}/${month}/${year}${slot.time ? ` lúc ${slot.time}` : " (giờ linh hoạt)"}`;
}

export function viewingPreferencesLabel(value?: ViewingPreferences | null) {
  if (!value) return "";
  const channel = { zalo: "Zalo", phone: "điện thoại", whatsapp: "WhatsApp", telegram: "Telegram", email: "email" }[value.contactChannel] || "điện thoại";
  return `${value.mode === "video" ? "Video" : "Trực tiếp"} · ${value.slots.map(viewingSlotLabel).join("; ")} · Liên hệ: ${channel}${value.contactChannel === "email" && value.contactEmail ? ` (${value.contactEmail})` : ""}${value.moveInDate ? ` · Chuyển vào: ${viewingSlotLabel({ date: value.moveInDate, time: "" }).replace(" (giờ linh hoạt)", "")}` : ""}`;
}

export type OneTapDayPreset = "today" | "tomorrow" | "weekend";
export type OneTapPeriodPreset = "morning" | "afternoon" | "evening";

export const ONE_TAP_DAY_OPTIONS: ReadonlyArray<{ id: OneTapDayPreset; label: string }> = [
  { id: "today", label: "Hôm nay" },
  { id: "tomorrow", label: "Ngày mai" },
  { id: "weekend", label: "Cuối tuần" },
];

export const ONE_TAP_PERIOD_OPTIONS: ReadonlyArray<{
  id: OneTapPeriodPreset;
  label: string;
  time: string;
  maxMinutes: number;
}> = [
  { id: "morning", label: "Sáng", time: "09:30", maxMinutes: 11 * 60 + 45 },
  { id: "afternoon", label: "Chiều", time: "15:00", maxMinutes: 17 * 60 + 45 },
  { id: "evening", label: "Tối", time: "19:00", maxMinutes: 21 * 60 + 30 },
];

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function addDaysToIso(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function getOneTapDateIso(day: OneTapDayPreset, now = new Date()): string {
  const todayIso = localViewingNow(now).slice(0, 10);
  if (day === "today") return todayIso;
  if (day === "tomorrow") return addDaysToIso(todayIso, 1);

  // Weekend: upcoming Saturday (or today if Saturday/Sunday and still bookable before 19:30)
  const dayOfWeek = new Date(`${todayIso}T00:00:00Z`).getUTCDay(); // 0=Sun..6=Sat
  const nowHm = localViewingNow(now).slice(11, 16);
  const canBookToday = nowHm < "19:30";
  if (dayOfWeek === 6 && canBookToday) return todayIso;
  if (dayOfWeek === 0 && canBookToday) return todayIso;
  const daysUntilSaturday = dayOfWeek === 0 ? 6 : 6 - dayOfWeek;
  return addDaysToIso(todayIso, daysUntilSaturday === 0 ? 7 : daysUntilSaturday);
}

export function resolveOneTapViewingSlot(
  day: OneTapDayPreset,
  period: OneTapPeriodPreset,
  now = new Date(),
): { date: string; time: string; label: string; disabled: boolean } {
  const date = getOneTapDateIso(day, now);
  const periodMeta =
    ONE_TAP_PERIOD_OPTIONS.find((item) => item.id === period) ||
    ONE_TAP_PERIOD_OPTIONS[0];
  const dayLabel =
    ONE_TAP_DAY_OPTIONS.find((item) => item.id === day)?.label || "Ngày mai";

  const localNow = localViewingNow(now);
  const todayIso = localNow.slice(0, 10);
  let resolvedTime = periodMeta.time;

  if (date === todayIso) {
    const earliest = localViewingNow(new Date(now.getTime() + 2 * 60 * 60 * 1000));
    const earliestDate = earliest.slice(0, 10);
    if (earliestDate > todayIso) {
      return {
        date,
        time: resolvedTime,
        label: `${dayLabel} · ${periodMeta.label}`,
        disabled: true,
      };
    }
    const [eh, em] = earliest.slice(11, 16).split(":").map(Number);
    const earliestRoundedMins = Math.ceil((eh * 60 + em) / 15) * 15;
    const [dh, dm] = periodMeta.time.split(":").map(Number);
    const defaultMins = dh * 60 + dm;

    if (earliestRoundedMins > periodMeta.maxMinutes) {
      return {
        date,
        time: resolvedTime,
        label: `${dayLabel} · ${periodMeta.label}`,
        disabled: true,
      };
    }
    if (earliestRoundedMins > defaultMins) {
      resolvedTime = `${pad2(Math.floor(earliestRoundedMins / 60))}:${pad2(earliestRoundedMins % 60)}`;
    }
  }

  const slotError = validateViewingSlots([{ date, time: resolvedTime }], now);
  return {
    date,
    time: resolvedTime,
    label: `${dayLabel} · ${periodMeta.label} (${resolvedTime})`,
    disabled: Boolean(slotError),
  };
}

export function getDefaultOneTapSelection(now = new Date()): {
  day: OneTapDayPreset;
  period: OneTapPeriodPreset;
} {
  for (const period of ["morning", "afternoon", "evening"] as const) {
    if (!resolveOneTapViewingSlot("today", period, now).disabled) {
      return { day: "today", period };
    }
  }
  return { day: "tomorrow", period: "morning" };
}

export const VIEWING_TIME_SLOTS: ReadonlyArray<string> = Array.from(
  { length: 27 },
  (_, idx) => {
    const totalMinutes = 8 * 60 + idx * 30;
    return `${pad2(Math.floor(totalMinutes / 60))}:${pad2(totalMinutes % 60)}`;
  },
);

export function getAvailableTimeSlotsForDate(
  isoDate: string,
  now = new Date(),
): string[] {
  const todayIso = localViewingNow(now).slice(0, 10);
  if (!isoDate || isoDate > todayIso) {
    return [...VIEWING_TIME_SLOTS];
  }
  if (isoDate < todayIso) {
    return [];
  }
  const earliest = localViewingNow(new Date(now.getTime() + 2 * 60 * 60 * 1000));
  const earliestDate = earliest.slice(0, 10);
  if (earliestDate > todayIso) return [];
  const earliestTime = earliest.slice(11, 16);
  return VIEWING_TIME_SLOTS.filter((slot) => slot >= earliestTime);
}

export function getDefaultViewingDateTime(now = new Date()): {
  date: string;
  time: string;
} {
  const todayIso = localViewingNow(now).slice(0, 10);
  const todaySlots = getAvailableTimeSlotsForDate(todayIso, now);
  if (todaySlots.length > 0) {
    return { date: todayIso, time: todaySlots[0] };
  }
  return { date: addDaysToIso(todayIso, 1), time: "09:30" };
}

export function formatViewingDateVi(isoDate: string): string {
  if (!validViewingDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split("-");
  return `${d}/${m}/${y}`;
}
