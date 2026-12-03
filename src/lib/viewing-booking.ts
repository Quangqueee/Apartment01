export type ViewingSlot = { date: string; time: string };
export type ViewingMode = "in_person" | "video";
export type ContactChannel = "zalo" | "phone" | "whatsapp" | "email";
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
  const channel = { zalo: "Zalo", phone: "điện thoại", whatsapp: "WhatsApp", email: "email" }[value.contactChannel] || "điện thoại";
  return `${value.mode === "video" ? "Video" : "Trực tiếp"} · ${value.slots.map(viewingSlotLabel).join("; ")} · Liên hệ: ${channel}${value.contactChannel === "email" && value.contactEmail ? ` (${value.contactEmail})` : ""}${value.moveInDate ? ` · Chuyển vào: ${viewingSlotLabel({ date: value.moveInDate, time: "" }).replace(" (giờ linh hoạt)", "")}` : ""}`;
}
