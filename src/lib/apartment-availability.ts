import type { Apartment, MapApartmentPin, MapPinStatusTone } from "@/lib/types";

export const AVAILABILITY_FRESH_WINDOW_DAYS = 20;
export const AVAILABILITY_FRESH_WINDOW_MS =
  AVAILABILITY_FRESH_WINDOW_DAYS * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 24 * 60 * 60 * 1000;
const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type ApartmentAvailabilityState = "available" | "unconfirmed" | "rented";

export type AvailabilityFilterValue = "any" | "now" | "1m" | "2m" | "3m";

export const AVAILABILITY_FILTER_OPTIONS: {
  value: AvailabilityFilterValue;
  label: string;
  shortLabel: string;
}[] = [
  { value: "any", label: "Bất kỳ lúc nào", shortLabel: "Bất kỳ" },
  { value: "now", label: "Đang trống ngay", shortLabel: "Đang trống" },
  { value: "1m", label: "Trống trong 1 tháng", shortLabel: "Trống ≤ 1 tháng" },
  { value: "2m", label: "Trống trong 2 tháng", shortLabel: "Trống ≤ 2 tháng" },
  { value: "3m", label: "Trống trong 3 tháng", shortLabel: "Trống ≤ 3 tháng" },
];

export function normalizeAvailabilityFilter(
  value?: string | null,
): AvailabilityFilterValue {
  if (!value) return "any";
  const normalized = value.trim().toLowerCase();
  if (
    normalized === "now" ||
    normalized === "available" ||
    normalized === "1" ||
    normalized === "true"
  ) {
    return "now";
  }
  if (normalized === "1m" || normalized === "2m" || normalized === "3m") {
    return normalized;
  }
  return "any";
}

export function getAvailabilityFilterLabel(
  value: AvailabilityFilterValue,
  locale: "vi" | "en" = "vi",
): string {
  if (locale === "en") {
    switch (value) {
      case "now":
        return "Available now";
      case "1m":
        return "Within 1 month";
      case "2m":
        return "Within 2 months";
      case "3m":
        return "Within 3 months";
      default:
        return "Any time";
    }
  }
  return (
    AVAILABILITY_FILTER_OPTIONS.find((item) => item.value === value)?.label ||
    "Bất kỳ lúc nào"
  );
}

const AVAILABILITY_WINDOW_DAYS: Record<
  Exclude<AvailabilityFilterValue, "any" | "now">,
  number
> = {
  "1m": 30,
  "2m": 60,
  "3m": 90,
};

export function matchesAvailabilityFilter(
  apartment: Pick<
    Apartment,
    | "status"
    | "availabilityCheckedAt"
    | "expectedAvailableDate"
    | "manualUnconfirmed"
    | "updatedAt"
    | "createdAt"
  >,
  filter: AvailabilityFilterValue,
  nowMs: number = Date.now(),
): boolean {
  if (filter === "any") return true;
  const info = getApartmentAvailabilityStatus(apartment, nowMs);
  if (info.state === "available") return true;
  if (filter === "now") return false;
  if (!info.isFutureExpected) return false;
  const expectedMs = parseVietnamDayStartMs(apartment.expectedAvailableDate);
  if (!Number.isFinite(expectedMs)) return false;
  const todayStartMs = getVietnamTodayStartMs(nowMs);
  const maxMs =
    todayStartMs + AVAILABILITY_WINDOW_DAYS[filter] * MS_PER_DAY;
  return expectedMs <= maxMs;
}

/**
 * Tính nhanh thứ tự ưu tiên theo ngày trống sớm nhất khi đã có sẵn `todayStartMs`
 * (tránh tạo Intl.DateTimeFormat và format chuỗi hiển thị trong vòng lặp sort O(N log N)).
 */
export function getAvailabilitySortRankWithToday(
  apartment: Pick<
    Apartment,
    | "status"
    | "availabilityCheckedAt"
    | "expectedAvailableDate"
    | "manualUnconfirmed"
    | "updatedAt"
    | "createdAt"
  >,
  nowMs: number,
  todayStartMs: number,
): { tier: number; dateMs: number } {
  if (apartment.manualUnconfirmed === true) {
    return { tier: 2, dateMs: Number.MAX_SAFE_INTEGER };
  }

  const checkedMs = parseVietnamDayStartMs(apartment.availabilityCheckedAt);
  const expectedMs = parseVietnamDayStartMs(apartment.expectedAvailableDate);

  if (Number.isFinite(expectedMs)) {
    if (expectedMs > todayStartMs) {
      return { tier: 1, dateMs: expectedMs };
    }

    const hasNewerCheck = Number.isFinite(checkedMs) && checkedMs > expectedMs;
    const effectiveRefMs = hasNewerCheck ? checkedMs : expectedMs;
    const isFreshFromExpected =
      effectiveRefMs <= nowMs + CLOCK_SKEW_TOLERANCE_MS &&
      nowMs - effectiveRefMs < AVAILABILITY_FRESH_WINDOW_MS;

    if (isFreshFromExpected) {
      if (apartment.status === "rented" && hasNewerCheck) {
        return { tier: 3, dateMs: Number.MAX_SAFE_INTEGER };
      }
      return { tier: 0, dateMs: 0 };
    }

    return { tier: 2, dateMs: Number.MAX_SAFE_INTEGER };
  }

  let referenceMs = NaN;
  if (Number.isFinite(checkedMs)) {
    referenceMs = checkedMs;
  } else {
    const updatedMs = toTimestampMs(apartment.updatedAt);
    const createdMs = toTimestampMs(apartment.createdAt);
    if (Number.isFinite(updatedMs) && Number.isFinite(createdMs)) {
      referenceMs = Math.max(updatedMs, createdMs);
    } else if (Number.isFinite(updatedMs)) {
      referenceMs = updatedMs;
    } else if (Number.isFinite(createdMs)) {
      referenceMs = createdMs;
    }
  }

  const isFresh =
    Number.isFinite(referenceMs) &&
    referenceMs <= nowMs + CLOCK_SKEW_TOLERANCE_MS &&
    nowMs - referenceMs < AVAILABILITY_FRESH_WINDOW_MS;

  if (isFresh) {
    if (apartment.status === "rented") {
      return { tier: 3, dateMs: Number.MAX_SAFE_INTEGER };
    }
    return { tier: 0, dateMs: 0 };
  }

  return { tier: 2, dateMs: Number.MAX_SAFE_INTEGER };
}

/**
 * Thứ tự ưu tiên khi sắp xếp theo ngày trống sớm nhất:
 * 0 = Đang trống ngay, 1 = Dự kiến trống (tăng dần theo ngày), 2 = Cần xác nhận, 3 = Đã cho thuê.
 */
export function getAvailabilitySortRank(
  apartment: Pick<
    Apartment,
    | "status"
    | "availabilityCheckedAt"
    | "expectedAvailableDate"
    | "manualUnconfirmed"
    | "updatedAt"
    | "createdAt"
  >,
  nowMs: number = Date.now(),
): { tier: number; dateMs: number } {
  return getAvailabilitySortRankWithToday(
    apartment,
    nowMs,
    getVietnamTodayStartMs(nowMs),
  );
}

export interface ApartmentAvailabilityInfo {
  state: ApartmentAvailabilityState;
  label: string;
  shortLabel: string;
  checkedDate: string | null;
  expectedAvailableDate: string | null;
  expectedAvailableShort: string | null;
  isFutureExpected: boolean;
}

/** Returns UTC timestamp (ms) for 00:00:00+07:00 of the Vietnam day containing `nowMs`. */
export function getVietnamTodayStartMs(nowMs: number = Date.now()): number {
  const vnDayIndex = Math.floor((nowMs + VN_UTC_OFFSET_MS) / MS_PER_DAY);
  return vnDayIndex * MS_PER_DAY - VN_UTC_OFFSET_MS;
}

/** Returns today's date in Vietnam timezone (UTC+7) formatted as YYYY-MM-DD (zero Intl overhead). */
export function todayVietnamIso(date: Date = new Date()): string {
  const vn = new Date(date.getTime() + VN_UTC_OFFSET_MS);
  const year = vn.getUTCFullYear();
  const month = vn.getUTCMonth() + 1;
  const day = vn.getUTCDate();
  return `${year}-${month < 10 ? "0" : ""}${month}-${day < 10 ? "0" : ""}${day}`;
}

/** Formats YYYY-MM-DD to DD/MM/YYYY for Vietnamese display. */
export function formatAvailabilityCheckedDate(value?: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

/** Formats YYYY-MM-DD to compact DD/MM for card badges & tables. */
export function formatShortDayMonth(value?: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [, month, day] = value.split("-");
  return `${day}/${month}`;
}

function parseVietnamDayStartMs(value?: string | null): number {
  if (
    !value ||
    value.length !== 10 ||
    value.charCodeAt(4) !== 45 ||
    value.charCodeAt(7) !== 45
  ) {
    return NaN;
  }
  for (let i = 0; i < 10; i++) {
    if (i === 4 || i === 7) continue;
    const code = value.charCodeAt(i);
    if (code < 48 || code > 57) return NaN;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return NaN;
  return Date.UTC(year, month - 1, day) - VN_UTC_OFFSET_MS;
}

function toTimestampMs(value: unknown): number {
  if (!value) return NaN;
  if (typeof value === "object" && value !== null) {
    const obj = value as {
      seconds?: number;
      _seconds?: number;
      toMillis?: () => number;
    };
    if (typeof obj.toMillis === "function") return obj.toMillis();
    const sec = obj.seconds ?? obj._seconds;
    if (typeof sec === "number" && Number.isFinite(sec) && sec > 0) {
      return sec * 1000;
    }
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value;
  }
  return NaN;
}

/**
 * Determines the authoritative display status for an apartment:
 * - `manualUnconfirmed === true` -> "unconfirmed" ("Cần xác nhận còn trống").
 * - If `expectedAvailableDate` (YYYY-MM-DD) is set:
 *   1. Before `expectedAvailableDate` -> "rented" with "Dự kiến trống DD/MM".
 *   2. From `expectedAvailableDate` onward -> automatically "available" ("Đang trống")
 *      for 20 days starting from `expectedAvailableDate` (or a newer `availabilityCheckedAt`),
 *      then expires to "unconfirmed" after 20 days.
 * - Without `expectedAvailableDate`:
 *   Both "available" (Đang trống) and "rented" (Tạm hết) stay fresh for 20 days from
 *   `availabilityCheckedAt` (fallback `max(updatedAt, createdAt)`), then automatically
 *   move to "unconfirmed" ("Cần xác nhận còn trống") so telesale re-verifies.
 */
export function getApartmentAvailabilityStatus(
  apartment: Pick<
    Apartment,
    | "status"
    | "availabilityCheckedAt"
    | "expectedAvailableDate"
    | "manualUnconfirmed"
    | "updatedAt"
    | "createdAt"
  >,
  nowMs: number = Date.now(),
): ApartmentAvailabilityInfo {
  const checkedDate = formatAvailabilityCheckedDate(
    apartment.availabilityCheckedAt,
  );
  const expectedAvailableDate = formatAvailabilityCheckedDate(
    apartment.expectedAvailableDate,
  );
  const expectedAvailableShort = formatShortDayMonth(
    apartment.expectedAvailableDate,
  );

  if (apartment.manualUnconfirmed === true) {
    return {
      state: "unconfirmed",
      label: "Cần xác nhận còn trống",
      shortLabel: "Cần xác nhận",
      checkedDate,
      expectedAvailableDate,
      expectedAvailableShort,
      isFutureExpected: false,
    };
  }

  const todayStartMs = getVietnamTodayStartMs(nowMs);
  const checkedMs = parseVietnamDayStartMs(apartment.availabilityCheckedAt);
  const expectedMs = parseVietnamDayStartMs(apartment.expectedAvailableDate);

  // 1. Có "Dự kiến ngày trống" hợp lệ
  if (Number.isFinite(expectedMs)) {
    if (expectedMs > todayStartMs) {
      const shortTag = expectedAvailableShort
        ? `Dự kiến trống ${expectedAvailableShort}`
        : "Đã cho thuê";
      return {
        state: "rented",
        label: expectedAvailableShort
          ? `Đã cho thuê · Dự kiến trống ${expectedAvailableShort}`
          : "Đã cho thuê",
        shortLabel: shortTag,
        checkedDate,
        expectedAvailableDate,
        expectedAvailableShort,
        isFutureExpected: true,
      };
    }

    // Đã đến hoặc qua ngày dự kiến trống -> mốc 20 ngày tính từ ngày dự kiến (hoặc ngày xác nhận mới hơn)
    const hasNewerCheck = Number.isFinite(checkedMs) && checkedMs > expectedMs;
    const effectiveRefMs = hasNewerCheck ? checkedMs : expectedMs;
    const isFreshFromExpected =
      effectiveRefMs <= nowMs + CLOCK_SKEW_TOLERANCE_MS &&
      nowMs - effectiveRefMs < AVAILABILITY_FRESH_WINDOW_MS;

    if (isFreshFromExpected) {
      // Nếu admin chủ động đánh dấu "rented" SAU ngày dự kiến trống -> giữ "rented" trong 20 ngày
      if (apartment.status === "rented" && hasNewerCheck) {
        return {
          state: "rented",
          label: "Đã cho thuê",
          shortLabel: "Đã cho thuê",
          checkedDate,
          expectedAvailableDate,
          expectedAvailableShort,
          isFutureExpected: false,
        };
      }
      return {
        state: "available",
        label: "Đang trống",
        shortLabel: "Đang trống",
        checkedDate,
        expectedAvailableDate,
        expectedAvailableShort,
        isFutureExpected: false,
      };
    }

    return {
      state: "unconfirmed",
      label: "Cần xác nhận còn trống",
      shortLabel: "Cần xác nhận",
      checkedDate,
      expectedAvailableDate,
      expectedAvailableShort,
      isFutureExpected: false,
    };
  }

  // 2. Không có "Dự kiến ngày trống" -> cả Đang trống & Tạm hết đều có hạn 20 ngày
  let referenceMs = NaN;
  if (Number.isFinite(checkedMs)) {
    referenceMs = checkedMs;
  } else {
    const updatedMs = toTimestampMs(apartment.updatedAt);
    const createdMs = toTimestampMs(apartment.createdAt);
    if (Number.isFinite(updatedMs) && Number.isFinite(createdMs)) {
      referenceMs = Math.max(updatedMs, createdMs);
    } else if (Number.isFinite(updatedMs)) {
      referenceMs = updatedMs;
    } else if (Number.isFinite(createdMs)) {
      referenceMs = createdMs;
    }
  }

  const isFresh =
    Number.isFinite(referenceMs) &&
    referenceMs <= nowMs + CLOCK_SKEW_TOLERANCE_MS &&
    nowMs - referenceMs < AVAILABILITY_FRESH_WINDOW_MS;

  if (isFresh) {
    if (apartment.status === "rented") {
      return {
        state: "rented",
        label: "Đã cho thuê",
        shortLabel: "Đã cho thuê",
        checkedDate,
        expectedAvailableDate,
        expectedAvailableShort,
        isFutureExpected: false,
      };
    }
    return {
      state: "available",
      label: "Đang trống",
      shortLabel: "Đang trống",
      checkedDate,
      expectedAvailableDate,
      expectedAvailableShort,
      isFutureExpected: false,
    };
  }

  return {
    state: "unconfirmed",
    label: "Cần xác nhận còn trống",
    shortLabel: "Cần xác nhận",
    checkedDate,
    expectedAvailableDate,
    expectedAvailableShort,
    isFutureExpected: false,
  };
}

export type MapPinVisualTone = "green" | "yellow" | "gray";

export interface ResolvedMapPinStatus {
  statusTone: MapPinStatusTone;
  visualTone: MapPinVisualTone;
  statusLabel: string;
}

export type MapPinAvailabilityInput = Pick<
  MapApartmentPin,
  | "status"
  | "availabilityCheckedAt"
  | "expectedAvailableDate"
  | "manualUnconfirmed"
  | "updatedAt"
  | "createdAt"
  | "statusTone"
  | "statusLabel"
>;

function msToTimestampLike(ms?: number): { seconds: number; nanoseconds: number } {
  if (typeof ms === "number" && Number.isFinite(ms) && ms > 0) {
    return { seconds: Math.floor(ms / 1000), nanoseconds: 0 };
  }
  return { seconds: 0, nanoseconds: 0 };
}

export function mapPinToAvailabilityInput(
  pin: MapPinAvailabilityInput,
): Pick<
  Apartment,
  | "status"
  | "availabilityCheckedAt"
  | "expectedAvailableDate"
  | "manualUnconfirmed"
  | "updatedAt"
  | "createdAt"
> {
  return {
    status: pin.status === "rented" ? "rented" : "available",
    availabilityCheckedAt: pin.availabilityCheckedAt,
    expectedAvailableDate: pin.expectedAvailableDate,
    manualUnconfirmed: pin.manualUnconfirmed,
    updatedAt: msToTimestampLike(pin.updatedAt),
    createdAt: msToTimestampLike(pin.createdAt ?? pin.updatedAt),
  };
}

/**
 * Single source of truth for internal map single-node color & badge status (Gate 0):
 * - Green: `available` ("Đang trống")
 * - Yellow: `upcoming` ("Dự kiến trống DD/MM") AND `unconfirmed` ("Cần xác nhận")
 * - Gray: `rented` ("Đã cho thuê") AND `hidden` ("Tạm ẩn")
 */
export function resolveMapPinStatus(
  pin: MapPinAvailabilityInput,
  nowMs: number = Date.now(),
): ResolvedMapPinStatus {
  if (String(pin.status) === "hidden") {
    return {
      statusTone: "rented",
      visualTone: "gray",
      statusLabel: "Tạm ẩn",
    };
  }

  const avail = getApartmentAvailabilityStatus(
    mapPinToAvailabilityInput(pin),
    nowMs,
  );

  if (avail.state === "available") {
    return {
      statusTone: "available",
      visualTone: "green",
      statusLabel: avail.shortLabel || "Đang trống",
    };
  }

  if (avail.state === "rented" && avail.isFutureExpected) {
    return {
      statusTone: "upcoming",
      visualTone: "yellow",
      statusLabel: avail.shortLabel || "Sắp trống",
    };
  }

  if (avail.state === "unconfirmed") {
    return {
      statusTone: "unconfirmed",
      visualTone: "yellow",
      statusLabel: avail.shortLabel || "Cần xác nhận",
    };
  }

  return {
    statusTone: "rented",
    visualTone: "gray",
    statusLabel: "Đã cho thuê",
  };
}
