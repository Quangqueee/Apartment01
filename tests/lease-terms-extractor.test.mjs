import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DEPOSIT,
  DEFAULT_MINIMUM_LEASE,
  INCLUDED_IN_RENT,
  INCLUDED_IN_SERVICE,
  canEnrichServiceFees,
  extractApartmentSpecs,
  extractLeaseTerms,
  fillMissingLeaseTerms,
} from "../src/lib/lease-terms-extractor.ts";

test("collects every explicit service charge in the supplied listing example", () => {
  const result = extractLeaseTerms({ aiDescription: `
## Chi phí & dịch vụ
- Giá thuê: 15.000.000 VNĐ/tháng
- Phí dịch vụ sinh hoạt: 100k/người (bao gồm nước uống + sinh hoạt)
- Phí giặt sấy: 150k/người
- Phí dịch vụ chung: 150k/người (bao gồm internet, thang máy, gửi xe máy, thu gom rác, vệ sinh chung)
- Phí gửi ô tô: 2.500.000 VNĐ/xe
- Phí sạc xe máy điện: 120k/xe
` });
  assert.equal(result.values.serviceFees?.split("\n").length, 5);
  assert.match(result.values.serviceFees, /Phí gửi ô tô: 2\.500\.000 VNĐ\/xe/);
  assert.equal(result.values.waterFee, undefined);
  assert.equal(result.values.electricityFee, undefined);
  assert.equal(result.sources.serviceFees, "aiDescription");
});

test("extracts labelled utilities and lease conditions from Markdown", () => {
  const result = extractLeaseTerms({ details: `
- **Tiền điện:** 4.000đ/kWh
- Tiền nước: 250.000đ/phòng
- Phí dịch vụ: Miễn phí
- Cọc: 1 tháng tiền thuê
- Thuê tối thiểu: 6 tháng
` });
  assert.deepEqual(result.values, {
    electricityFee: "4.000đ/kWh",
    waterFee: "250.000đ/phòng",
    serviceFees: "Phí dịch vụ: Miễn phí",
    deposit: "1 tháng tiền thuê",
    minimumLease: "6 tháng",
  });
});

test("does not infer fees from prose or overwrite a manual fee", () => {
  const extracted = extractLeaseTerms({
    details: "Điện nước giá rẻ. Phí dịch vụ được chủ nhà hỗ trợ. Căn hộ gần hồ.",
    aiDescription: "- Tiền điện: 4.000đ/số\n- Phí dịch vụ: 200.000đ/tháng",
  });
  const current = {
    electricityFee: "3.800đ/số",
    waterFee: "",
    internetFee: "",
    serviceFees: "",
    deposit: "",
    minimumLease: "",
  };
  const merged = fillMissingLeaseTerms(current, extracted);
  assert.equal(merged.values.electricityFee, "3.800đ/số");
  assert.equal(merged.values.serviceFees, "Phí dịch vụ: 200.000đ/tháng");
  assert.deepEqual(merged.filled, ["serviceFees"]);
});

test("prefers original notes when the rewritten description disagrees", () => {
  const result = extractLeaseTerms({
    details: "Tiền nước: 100k/người",
    aiDescription: "Tiền nước: 250.000đ/phòng",
  });
  assert.equal(result.values.waterFee, "100.000đ/người");
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.disagreements, ["waterFee"]);
});

test("normalizes equivalent k and full-number amounts across sources", () => {
  const result = extractLeaseTerms({
    details: "Tiền nước: 100k/người",
    aiDescription: "Tiền nước: 100.000đ/người",
  });
  assert.equal(result.values.waterFee, "100.000đ/người");
  assert.deepEqual(result.conflicts, []);
});

test("reads compact original notes before the rewritten description", () => {
  const result = extractLeaseTerms({
    details: "📝 Dịch vụ: Điện 4k/số, Nước 35k/khối, Internet 100k/phòng, Dịch vụ chung 220k/người",
    aiDescription: "- Tiền điện: 4.000 VNĐ/số\n- Tiền nước: 35.000 VNĐ/khối",
  });
  assert.equal(result.values.electricityFee, "4.000đ/số");
  assert.equal(result.values.waterFee, "35.000đ/khối");
  assert.equal(result.values.internetFee, "100.000đ/phòng");
  assert.match(result.values.serviceFees, /Dịch vụ chung: 220\.000đ\/người/);
  assert.equal(result.sources.electricityFee, "details");
  assert.deepEqual(result.conflicts, []);
});

test("applies smart defaults for omitted water, wifi, service fees, deposit and lease", () => {
  const emptyCurrent = {
    electricityFee: "",
    waterFee: "",
    internetFee: "",
    serviceFees: "",
    deposit: "",
    minimumLease: "",
  };

  // Không ghi nước, dịch vụ, wifi -> đều là Đã bao gồm trong giá thuê
  const allIncluded = fillMissingLeaseTerms(
    emptyCurrent,
    extractLeaseTerms({ details: "Điện 4k/số" }),
    { applyDefaults: true },
  );
  assert.equal(allIncluded.values.electricityFee, "4.000đ/số");
  assert.equal(allIncluded.values.waterFee, INCLUDED_IN_RENT);
  assert.equal(allIncluded.values.serviceFees, INCLUDED_IN_RENT);
  assert.equal(allIncluded.values.internetFee, INCLUDED_IN_RENT);
  assert.equal(allIncluded.values.deposit, DEFAULT_DEPOSIT);
  assert.equal(allIncluded.values.minimumLease, DEFAULT_MINIMUM_LEASE);

  // Có ghi phí dịch vụ nhưng không ghi wifi -> Wifi là Đã bao gồm trong phí dịch vụ
  const wifiInService = fillMissingLeaseTerms(
    emptyCurrent,
    extractLeaseTerms({ details: "Điện 4k5, Nước 150k/người, Dịch vụ: 150k/người" }),
    { applyDefaults: true },
  );
  assert.equal(wifiInService.values.electricityFee, "4.500đ");
  assert.equal(wifiInService.values.waterFee, "150.000đ/người");
  assert.equal(wifiInService.values.internetFee, INCLUDED_IN_SERVICE);
  assert.match(wifiInService.values.serviceFees || "", /150\.000đ\/người/);

  // Trích xuất giá, diện tích, dạng phòng, hoa hồng từ tin gốc
  const specs = extractApartmentSpecs("💸 Giá phòng:\n- 8tr\nThiết kế: Studio\nDiện tích: 35m2\nHH: 50%/12th\nNgõ 62 Ngọc Hà, Ba Đình");
  assert.equal(specs.price, 8);
  assert.equal(specs.area, 35);
  assert.equal(specs.roomType, "studio");
  assert.equal(specs.commission, "50%/12th");
  assert.equal(specs.district, "Ba Đình");
});

test("ignores uncertain or non-price service descriptions", () => {
  const result = extractLeaseTerms({ aiDescription: `
- Phí dịch vụ: Đã bao gồm trong giá thuê hoặc thỏa thuận thêm (liên hệ chủ nhà nếu có)
- Dịch vụ dọn phòng: 2 lần/tuần
` });
  assert.equal(result.values.serviceFees, undefined);
});

test("does not confuse household electricity with charging an electric vehicle", () => {
  const result = extractLeaseTerms({ details: "Dịch vụ: Điện 4k/số, sạc xe máy điện 120k/xe" });
  assert.equal(result.values.electricityFee, "4.000đ/số");
  assert.match(result.values.serviceFees, /sạc xe máy điện: 120\.000đ\/xe/);
  assert.deepEqual(result.conflicts, []);
});

test("separates semicolon costs and ignores a generic service heading", () => {
  const result = extractLeaseTerms({ details: "Dịch vụ: • Điện: 4k/số; Nước: 100k/1 người; Internet + An ninh + dọn rác: 300k/1 phòng" });
  assert.equal(result.values.electricityFee, "4.000đ/số");
  assert.equal(result.values.waterFee, "100.000đ/1 người");
  assert.equal(result.values.serviceFees, "Internet + An ninh + dọn rác: 300.000đ/1 phòng");
});

test("enriches an existing service list only if all its lines are preserved", () => {
  const oldValue = "giặt sấy: 150.000đ/người\nsạc xe máy điện: 120.000đ/xe";
  const richer = "Nước uống + sinh hoạt: 100.000đ/người\n" + oldValue + "\ngửi ô tô: 2.500.000đ/xe";
  assert.equal(canEnrichServiceFees(oldValue, richer), true);
  assert.equal(canEnrichServiceFees("Phí dịch vụ: 200.000đ/tháng", richer), false);
});

test("keeps all five charges from the compact note in the screenshot", () => {
  const result = extractLeaseTerms({ details: "📝 Dịch vụ: Nước uống + sinh hoạt 100k/người, giặt sấy 150k/người, DV chung (internet, thang máy, gửi xe máy, thu gom rác, vệ sinh chung...) 150k/người. Thêm: gửi ô tô 2,5tr/xe, sạc xe máy điện 120k/xe" });
  const rows = result.values.serviceFees?.split("\n") || [];
  assert.equal(rows.length, 5);
  assert.match(rows[0], /100\.000đ\/người/);
  assert.match(rows[3], /2\.500\.000đ\/xe/);
  assert.match(rows[4], /120\.000đ\/xe/);
});
