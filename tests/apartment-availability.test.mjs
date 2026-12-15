import test from "node:test";
import assert from "node:assert/strict";
import {
  AVAILABILITY_FRESH_WINDOW_DAYS,
  getApartmentAvailabilityStatus,
} from "../src/lib/apartment-availability.ts";

function isoWithOffset(baseIso, offsetDays) {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

test("AVAILABILITY_FRESH_WINDOW_DAYS is 20 days", () => {
  assert.equal(AVAILABILITY_FRESH_WINDOW_DAYS, 20);
});

test("available apartment stays fresh within 20 days and expires to unconfirmed after 20 days", () => {
  const nowMs = new Date("2026-12-15T12:00:00+07:00").getTime();
  const day19 = getApartmentAvailabilityStatus(
    { status: "available", availabilityCheckedAt: isoWithOffset("2026-12-15", -19) },
    nowMs,
  );
  assert.equal(day19.state, "available");
  assert.equal(day19.shortLabel, "Đang trống");

  const day20 = getApartmentAvailabilityStatus(
    { status: "available", availabilityCheckedAt: isoWithOffset("2026-12-15", -20) },
    nowMs,
  );
  assert.equal(day20.state, "unconfirmed");
  assert.equal(day20.shortLabel, "Cần xác nhận");
});

test("rented apartment without expectedAvailableDate also expires to unconfirmed after 20 days", () => {
  const nowMs = new Date("2026-12-15T12:00:00+07:00").getTime();
  const day19 = getApartmentAvailabilityStatus(
    { status: "rented", availabilityCheckedAt: isoWithOffset("2026-12-15", -19) },
    nowMs,
  );
  assert.equal(day19.state, "rented");
  assert.equal(day19.isFutureExpected, false);

  const day20 = getApartmentAvailabilityStatus(
    { status: "rented", availabilityCheckedAt: isoWithOffset("2026-12-15", -20) },
    nowMs,
  );
  assert.equal(day20.state, "unconfirmed");
});

test("future expectedAvailableDate keeps rented state with Dự kiến trống DD/MM badge", () => {
  const nowMs = new Date("2026-12-15T12:00:00+07:00").getTime();
  const res = getApartmentAvailabilityStatus(
    {
      status: "rented",
      availabilityCheckedAt: "2026-10-01",
      expectedAvailableDate: "2026-12-28",
    },
    nowMs,
  );
  assert.equal(res.state, "rented");
  assert.equal(res.isFutureExpected, true);
  assert.equal(res.expectedAvailableShort, "28/12");
  assert.equal(res.shortLabel, "Dự kiến trống 28/12");
});

test("on and after expectedAvailableDate switches to available for 20 days then unconfirmed", () => {
  const nowMs = new Date("2026-12-15T12:00:00+07:00").getTime();

  // Exactly on expectedAvailableDate -> available
  const onDay = getApartmentAvailabilityStatus(
    {
      status: "rented",
      availabilityCheckedAt: "2026-10-01",
      expectedAvailableDate: "2026-12-15",
    },
    nowMs,
  );
  assert.equal(onDay.state, "available");
  assert.equal(onDay.isFutureExpected, false);

  // 19 days after expectedAvailableDate -> still available
  const after19 = getApartmentAvailabilityStatus(
    {
      status: "rented",
      availabilityCheckedAt: "2026-10-01",
      expectedAvailableDate: isoWithOffset("2026-12-15", -19),
    },
    nowMs,
  );
  assert.equal(after19.state, "available");

  // 20+ days after expectedAvailableDate -> unconfirmed
  const after20 = getApartmentAvailabilityStatus(
    {
      status: "rented",
      availabilityCheckedAt: "2026-10-01",
      expectedAvailableDate: isoWithOffset("2026-12-15", -20),
    },
    nowMs,
  );
  assert.equal(after20.state, "unconfirmed");
});
