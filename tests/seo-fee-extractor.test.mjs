import test from "node:test";
import assert from "node:assert/strict";
import {
  extractFeesFromSeoContent,
  mergeExtractedFeesIntoForm,
  normalizeApartmentFeesForSave,
} from "../src/lib/seo-fee-extractor.ts";

test("1. extracts 4 core slots and sums same-unit service fees", () => {
  const result = extractFeesFromSeoContent({
    aiContent: {
      description: `
## Chi phí & dịch vụ
- Tiền điện: 4k/số
- Tiền nước: 100k/ng
- Wifi: 100k/phòng
- Dịch vụ chung: 150k/người
- Giặt sấy: 100k/người
`,
    },
  });

  assert.equal(result.fields.electricityFee, "4.000đ/kWh");
  assert.equal(result.fields.waterFee, "100.000đ/người");
  assert.equal(result.fields.internetFee, "100.000đ/phòng");
  assert.equal(result.fields.serviceFees, "250.000đ/người");
  assert.equal(result.breakdown.serviceFee?.amount, 250000);
  assert.equal(result.breakdown.serviceFee?.unit, "/người");
  assert.equal(result.breakdown.serviceFee?.breakdown.length, 2);
  assert.equal(result.breakdown.serviceFee?.otherUnitCount, 0);
  assert.equal(result.needsReview, false);
  assert.equal(result.foundCount, 4);
});

test("2. keeps different-unit extra fees separate without mixing arithmetic or confusing EV charging", () => {
  const result = extractFeesFromSeoContent({
    aiContent: {
      description: `
- Điện: 3.8k/kWh
- Dịch vụ chung: 150k/người
- Gửi ô tô: 2,5tr/xe
- Sạc xe máy điện: 120k/xe
- Phí thú cưng: 200k/tháng
`,
    },
  });

  assert.equal(result.fields.electricityFee, "3.800đ/kWh");
  assert.equal(result.breakdown.serviceFee?.amount, 150000);
  assert.equal(result.breakdown.serviceFee?.unit, "/người");
  assert.equal(result.breakdown.serviceFee?.otherUnitCount, 3);
  assert.equal(result.breakdown.serviceFee?.breakdown.length, 4);
  assert.equal(result.needsReview, false);
  assert.match(result.fields.serviceFees, /^150\.000đ\/người\n/);
  assert.match(result.fields.serviceFees, /2\.500\.000đ\/xe/);
  assert.match(result.fields.serviceFees, /120\.000đ\/xe/);
  assert.match(result.fields.serviceFees, /200\.000đ\/tháng/);
});

test("3. flags ambiguous bundled phrases with needsReview instead of splitting", () => {
  const result = extractFeesFromSeoContent({
    aiContent: {
      description: `
- Điện: 4k/số
- Nước + dịch vụ: 200k/ng
- Free wifi
`,
    },
  });

  assert.equal(result.fields.electricityFee, "4.000đ/kWh");
  assert.equal(result.fields.waterFee, "");
  assert.equal(result.fields.internetFee, "Miễn phí");
  assert.match(result.fields.serviceFees, /Nước \+ dịch vụ: 200k\/ng/i);
  assert.equal(result.needsReview, true);
  assert.equal(result.breakdown.serviceFee?.needsReview, true);
  assert.equal(result.breakdown.serviceFee?.breakdown[0]?.ambiguous, true);
  assert.ok(result.reviewReasons.length > 0);
});

test("4. returns empty fields when text has no concrete fee amounts", () => {
  const result = extractFeesFromSeoContent({
    aiContent: {
      description: `
Căn hộ Studio thoáng sáng, full nội thất cao cấp gần Hồ Tây.
- Dọn phòng 2 lần/tuần
- Chi phí liên hệ chủ nhà, thỏa thuận theo nhu cầu sử dụng.
`,
    },
  });

  assert.equal(result.fields.electricityFee, "");
  assert.equal(result.fields.waterFee, "");
  assert.equal(result.fields.serviceFees, "");
  assert.equal(result.fields.internetFee, "");
  assert.equal(result.foundCount, 0);
  assert.equal(result.needsReview, false);
});

test("5. handles special values (Miễn phí, Giá dân, Đã bao gồm) and falls back to details", () => {
  const result = extractFeesFromSeoContent({
    aiContent: {
      description: "Điện: Giá dân\nNước: Đã bao gồm trong giá thuê",
    },
    details: "Điện 4k/số, Free wifi, Dịch vụ: Miễn phí",
  });

  assert.equal(result.fields.electricityFee, "Giá dân");
  assert.equal(result.fields.waterFee, "Đã bao gồm");
  assert.equal(result.fields.internetFee, "Miễn phí");
  assert.equal(result.fields.serviceFees, "Miễn phí");
  assert.equal(result.foundCount, 4);
});

test("6. respects manualFields in both fill_empty and normalize_all modes", () => {
  const extracted = extractFeesFromSeoContent({
    aiContent: {
      description: "Điện: 4k/số\nNước: 100k/ng\nDịch vụ: 150k/ng\nWifi: 100k/p",
    },
  });

  const current = {
    electricityFee: "3.900đ/kWh",
    waterFee: "100k/ng",
    serviceFees: "",
    internetFee: "100k/p",
  };
  const manualFields = new Set(["electricity"]);

  const fillOnly = mergeExtractedFeesIntoForm({
    current,
    currentBreakdown: null,
    manualFields,
    extracted,
    mode: "fill_empty",
  });
  assert.equal(fillOnly.values.electricityFee, "3.900đ/kWh");
  assert.equal(fillOnly.values.waterFee, "100k/ng");
  assert.equal(fillOnly.values.serviceFees, "150.000đ/người");
  assert.equal(fillOnly.values.internetFee, "100k/p");
  assert.deepEqual(fillOnly.filledFields, ["serviceFee"]);
  assert.equal(fillOnly.pricingSource, "mixed");

  const normAll = mergeExtractedFeesIntoForm({
    current,
    currentBreakdown: null,
    manualFields,
    extracted,
    mode: "normalize_all",
  });
  assert.equal(normAll.values.electricityFee, "3.900đ/kWh");
  assert.equal(normAll.values.waterFee, "100.000đ/người");
  assert.equal(normAll.values.serviceFees, "150.000đ/người");
  assert.equal(normAll.values.internetFee, "100.000đ/phòng");
  assert.equal(normAll.pricingSource, "mixed");
  assert.deepEqual(normAll.skippedManualFields, ["electricity"]);
  assert.equal(
    normAll.diffs.find((d) => d.key === "water")?.before,
    "100k/ng",
  );
  assert.equal(
    normAll.diffs.find((d) => d.key === "water")?.after,
    "100.000đ/người",
  );
});

test("7. normalizeApartmentFeesForSave cleans messy legacy strings consistently", () => {
  const normalized = normalizeApartmentFeesForSave({
    electricityFee: "4k",
    waterFee: "4.000đ/số",
    serviceFees: "dịch vụ 100k/ng + gửi xe 100k/ng",
    internetFee: "free wifi",
    pricingSource: "manual",
  });

  assert.equal(normalized.electricityFee, "4.000đ/kWh");
  assert.equal(normalized.serviceFees, "200.000đ/người");
  assert.equal(normalized.pricingBreakdown?.serviceFee?.amount, 200000);
  assert.equal(normalized.pricingBreakdown?.serviceFee?.breakdown.length, 2);
});
