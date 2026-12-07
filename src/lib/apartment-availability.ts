import type { Apartment } from "@/lib/types";

export const AVAILABILITY_FRESH_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_TOLERANCE_MS = 24 * 60 * 60 * 1000;

export type ApartmentAvailabilityState = "available" | "unconfirmed" | "rented";

export interface ApartmentAvailabilityInfo {
  state: ApartmentAvailabilityState;
  label: string;
  shortLabel: string;
  checkedDate: string | null;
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
 * - "rented": explicitly marked rented.
 * - "unconfirmed": explicitly flagged `manualUnconfirmed: true` by Admin/Director,
 *   OR not rented and older than 30 days without confirmation/push.
 * - "available" ("Đang trống"): not rented, not manually unconfirmed, AND either:
 *   1. `availabilityCheckedAt` is within the last 30 days (set from TP Source post date, new post, admin push, status toggle, approval), OR
 *   2. `availabilityCheckedAt` is unset AND `updatedAt`/`createdAt` is within the last 30 days.
 */
export function getApartmentAvailabilityStatus(
  apartment: Pick<
    Apartment,
    | "status"
    | "availabilityCheckedAt"
    | "manualUnconfirmed"
    | "updatedAt"
    | "createdAt"
  >,
  nowMs: number = Date.now(),
): ApartmentAvailabilityInfo {
  const checkedDate = formatAvailabilityCheckedDate(
    apartment.availabilityCheckedAt,
  );

  if (apartment.status === "rented") {
    return {
      state: "rented",
      label: "Đã cho thuê",
      shortLabel: "Đã cho thuê",
      checkedDate,
    };
  }

  if (apartment.manualUnconfirmed === true) {
    return {
      state: "unconfirmed",
      label: "Cần xác nhận còn trống",
      shortLabel: "Cần xác nhận",
      checkedDate,
    };
  }

  let referenceMs = NaN;

  if (
    apartment.availabilityCheckedAt &&
    /^\d{4}-\d{2}-\d{2}$/.test(apartment.availabilityCheckedAt)
  ) {
    referenceMs = new Date(
      `${apartment.availabilityCheckedAt}T00:00:00+07:00`,
    ).getTime();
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

  const isRecentlyAvailable =
    Number.isFinite(referenceMs) &&
    referenceMs <= nowMs + CLOCK_SKEW_TOLERANCE_MS &&
    nowMs - referenceMs < AVAILABILITY_FRESH_WINDOW_MS;

  if (isRecentlyAvailable) {
    return {
      state: "available",
      label: "Đang trống",
      shortLabel: "Đang trống",
      checkedDate,
    };
  }

  return {
    state: "unconfirmed",
    label: "Cần xác nhận còn trống",
    shortLabel: "Cần xác nhận",
    checkedDate,
  };
}
