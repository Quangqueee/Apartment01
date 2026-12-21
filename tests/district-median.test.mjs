import test from "node:test";
import assert from "node:assert/strict";
import { computeDistrictRoomMedians } from "../src/lib/district-median.ts";

test("computeDistrictRoomMedians hides median when open sample < 5", () => {
  const stats = computeDistrictRoomMedians([
    { roomType: "studio", price: 6, status: "available", submissionStatus: "published" },
    { roomType: "studio", price: 7, status: "available", submissionStatus: "published" },
    { roomType: "studio", price: 8, status: "available", submissionStatus: "published" },
    { roomType: "studio", price: 9, status: "available", submissionStatus: "published" },
    // Rented apartments must NOT count toward open sample
    { roomType: "studio", price: 10, status: "rented", submissionStatus: "published" },
  ]);

  const studio = stats.find((s) => s.roomType === "studio");
  assert.equal(studio.count, 4);
  assert.equal(studio.hasEnoughSample, false);
  assert.equal(studio.medianVnd, null);
});

test("computeDistrictRoomMedians computes exact median when open sample >= 5", () => {
  const stats = computeDistrictRoomMedians([
    { roomType: "1n1k", price: 8, status: "available", submissionStatus: "published" },
    { roomType: "1n1k", price: 12, status: "available", submissionStatus: "published" },
    { roomType: "1n1k", price: 9, status: "available", submissionStatus: "published" },
    { roomType: "1n1k", price: 10, status: "available", submissionStatus: "published" },
    { roomType: "1n1k", price: 15, status: "available", submissionStatus: "published" },
  ]);

  const oneBed = stats.find((s) => s.roomType === "1n1k");
  assert.equal(oneBed.count, 5);
  assert.equal(oneBed.hasEnoughSample, true);
  assert.equal(oneBed.medianVnd, 10_000_000);
  assert.equal(oneBed.minVnd, 8_000_000);
  assert.equal(oneBed.maxVnd, 15_000_000);
});
