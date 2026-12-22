import test from "node:test";
import assert from "node:assert/strict";
import {
  CONDO_DEFAULT_FEES,
  extractFeesFromSeoContent,
  mergeExtractedFeesIntoForm,
  normalizeApartmentFeesForSave,
  normalizeApartmentFeesFromDoc,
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
  assert.equal(result.fields.waterFee, "Đã bao gồm trong giá thuê");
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

test("8. condo with no fees in SEO fills all 4 Chung cu defaults with empty unit", () => {
  const res = normalizeApartmentFeesFromDoc(
    {
      category: "condo",
      electricityFee: "",
      waterFee: "",
      serviceFees: "",
      internetFee: "",
      aiContent: { description: "Căn hộ chung cư 2PN đẹp, view thoáng, đầy đủ nội thất." },
    },
    { overwriteAll: false },
  );

  assert.equal(res.changed, true);
  assert.equal(res.updatedFromSeoCount, 0);
  assert.equal(res.filledCondoDefaultCount, 4);
  assert.equal(res.primaryOrigin, "condo_default");
  assert.deepEqual(res.values, {
    electricityFee: CONDO_DEFAULT_FEES.electricityFee,
    waterFee: CONDO_DEFAULT_FEES.waterFee,
    serviceFees: CONDO_DEFAULT_FEES.serviceFees,
    internetFee: CONDO_DEFAULT_FEES.internetFee,
  });
  assert.equal(res.pricingBreakdown.electricity?.unit, "");
  assert.equal(res.pricingBreakdown.water?.unit, "");
  assert.equal(res.pricingBreakdown.serviceFee?.unit, "");
  assert.equal(res.pricingBreakdown.wifi?.unit, "");
  assert.equal(res.pricingBreakdown.electricity?.origin, "condo_default");
  assert.equal(res.pricingBreakdown.wifi?.origin, "condo_default");
  assert.equal(res.pricingBreakdown.serviceFee?.origin, "condo_default");
});

test("9. condo with explicit service fee in SEO keeps it and fills only 3 missing defaults", () => {
  const res = normalizeApartmentFeesFromDoc(
    {
      category: "condo",
      electricityFee: "",
      waterFee: "",
      serviceFees: "",
      internetFee: "",
      aiContent: { description: "Căn hộ chung cư. Phí dịch vụ: 500k/tháng" },
    },
    { overwriteAll: false },
  );

  assert.equal(res.changed, true);
  assert.equal(res.updatedFromSeoCount, 1);
  assert.equal(res.filledCondoDefaultCount, 3);
  assert.equal(res.primaryOrigin, "mixed");
  assert.equal(res.values.serviceFees, "500.000đ/tháng");
  assert.equal(res.values.electricityFee, "Giá dân");
  assert.equal(res.values.waterFee, "Giá dân");
  assert.equal(res.values.internetFee, "Tự lắp đặt");
  assert.equal(res.pricingBreakdown.serviceFee?.origin, "seo_ai");
  assert.equal(res.pricingBreakdown.electricity?.origin, "condo_default");
  assert.equal(res.pricingBreakdown.water?.origin, "condo_default");
  assert.equal(res.pricingBreakdown.wifi?.origin, "condo_default");
});

test("10. non-condo categories (CHDV / whole_house / office) NEVER receive Chung cu defaults", () => {
  for (const category of ["serviced_apartment", "whole_house", "office", undefined]) {
    const res = normalizeApartmentFeesFromDoc(
      {
        category,
        electricityFee: "",
        waterFee: "",
        serviceFees: "",
        internetFee: "",
        aiContent: { description: "Phòng thoáng sáng, nội thất đầy đủ." },
      },
      { overwriteAll: true },
    );

    assert.equal(res.changed, false);
    assert.equal(res.filledCondoDefaultCount, 0);
    assert.equal(res.values.electricityFee, "");
    assert.equal(res.values.waterFee, "");
    assert.equal(res.values.serviceFees, "");
    assert.equal(res.values.internetFee, "");
  }
});

test("11. normalizeApartmentFeesForSave keeps condo text defaults clean without appending units", () => {
  const normalized = normalizeApartmentFeesForSave({
    electricityFee: "Giá dân",
    waterFee: "Giá dân",
    serviceFees: "Theo toà nhà",
    internetFee: "Tự lắp đặt",
    pricingSource: "auto_seo",
    pricingBreakdown: {
      electricity: { amount: null, unit: "", display: "Giá dân", source: "auto_seo", origin: "condo_default" },
      water: { amount: null, unit: "", display: "Giá dân", source: "auto_seo", origin: "condo_default" },
      serviceFee: { amount: null, unit: "", display: "Theo toà nhà", source: "auto_seo", origin: "condo_default", breakdown: [], otherUnitCount: 0 },
      wifi: { amount: null, unit: "", display: "Tự lắp đặt", source: "auto_seo", origin: "condo_default" },
    },
  });

  assert.equal(normalized.electricityFee, "Giá dân");
  assert.equal(normalized.waterFee, "Giá dân");
  assert.equal(normalized.serviceFees, "Theo toà nhà");
  assert.equal(normalized.internetFee, "Tự lắp đặt");
  assert.equal(normalized.pricingBreakdown?.electricity?.unit, "");
  assert.equal(normalized.pricingBreakdown?.water?.unit, "");
  assert.equal(normalized.pricingBreakdown?.serviceFee?.unit, "");
  assert.equal(normalized.pricingBreakdown?.wifi?.unit, "");
  assert.equal(normalized.pricingBreakdown?.wifi?.origin, "condo_default");
});

test("12. cross-field unit guards prevent kWh on water, m³ on electricity, and kWh/m³ on wifi", () => {
  // waterFee "33.000 đ/số" (reasonable water price) -> "33.000đ/m³", never /kWh
  const waterOk = extractFeesFromSeoContent({
    aiContent: { description: "Nước: 33.000 đ/số\nGửi xe: 100k/xe\nDịch vụ chung: 150k/người" },
  });
  assert.equal(waterOk.fields.waterFee, "33.000đ/m³");
  assert.equal(waterOk.needsReview, false);
  assert.match(waterOk.fields.serviceFees, /Phí gửi xe: 100\.000đ\/xe/);

  // waterFee with implausible /kWh price -> strip /kWh + needsReview
  const waterBad = extractFeesFromSeoContent({
    aiContent: { description: "Nước: 4.000đ/kWh" },
  });
  assert.ok(!waterBad.fields.waterFee.includes("kWh"));
  assert.equal(waterBad.needsReview, true);
  assert.equal(waterBad.breakdown.water?.needsReview, true);

  // electricityFee with /m³ -> strip /m³ + needsReview
  const elecBad = extractFeesFromSeoContent({
    aiContent: { description: "Điện: 35.000đ/m³" },
  });
  assert.ok(!elecBad.fields.electricityFee.includes("m³"));
  assert.equal(elecBad.needsReview, true);
  assert.equal(elecBad.breakdown.electricity?.needsReview, true);

  // internetFee with /kWh or /m³ -> strip unit + needsReview
  const wifiBadKwh = extractFeesFromSeoContent({
    aiContent: { description: "Wifi: 100.000đ/kWh" },
  });
  assert.ok(!wifiBadKwh.fields.internetFee.includes("kWh"));
  assert.equal(wifiBadKwh.needsReview, true);
  assert.equal(wifiBadKwh.breakdown.wifi?.needsReview, true);

  const wifiBadM3 = extractFeesFromSeoContent({
    aiContent: { description: "Wifi: 100.000đ/m³" },
  });
  assert.ok(!wifiBadM3.fields.internetFee.includes("m³"));
  assert.equal(wifiBadM3.needsReview, true);
  assert.equal(wifiBadM3.breakdown.wifi?.needsReview, true);
});
