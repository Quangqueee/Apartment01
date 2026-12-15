import type { Apartment } from "@/lib/types";

export const AVAILABILITY_FRESH_WINDOW_DAYS = 20;
export const AVAILABILITY_FRESH_WINDOW_MS =
  AVAILABILITY_FRESH_WINDOW_DAYS * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 24 * 60 * 60 * 1000;

export type ApartmentAvailabilityState = "available" | "unconfirmed" | "rented";

export interface ApartmentAvailabilityInfo {
  state: ApartmentAvailabilityState;
  label: string;
  shortLabel: string;
  checkedDate: string | null;
  expectedAvailableDate: string | null;
  expectedAvailableShort: string | null;
  isFutureExpected: boolean;
}

/** Returns today's date in Vietnam timezone (UTC+7) formatted as YYYY-MM-DD. */
export function todayVietnamIso(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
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
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  return new Date(`${value}T00:00:00+07:00`).getTime();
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

  const todayIso = todayVietnamIso(new Date(nowMs));
  const todayStartMs = parseVietnamDayStartMs(todayIso);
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
