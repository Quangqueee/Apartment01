import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const rootDir = process.cwd();

function loadTsModule(relPath) {
  const cache = new Map();

  function resolveFile(specifier, fromDir) {
    const base = specifier.startsWith("@/")
      ? path.join(rootDir, "src", specifier.slice(2))
      : path.resolve(fromDir, specifier);
    for (const ext of ["", ".ts", ".tsx", ".js", ".cjs"]) {
      const candidate = base + ext;
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
    return null;
  }

  function execFile(absPath) {
    if (cache.has(absPath)) return cache.get(absPath).exports;
    const mod = { exports: {} };
    cache.set(absPath, mod);
    const source = fs.readFileSync(absPath, "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
      fileName: absPath,
    });
    const localRequire = (spec) => {
      if (spec.startsWith("@/") || spec.startsWith("./") || spec.startsWith("../")) {
        const resolved = resolveFile(spec, path.dirname(absPath));
        if (resolved) return execFile(resolved);
      }
      return require(spec);
    };
    const fn = new Function("require", "module", "exports", outputText);
    fn(localRequire, mod, mod.exports);
    return mod.exports;
  }

  return execFile(path.join(rootDir, relPath));
}

const {
  buildPublicFeeSummary,
  formatLeaseTermText,
  sanitizePublicPricingBreakdown,
} = loadTsModule("src/lib/public-fee-display.ts");
const { formatRentPrice, USD_EXCHANGE_RATE } = loadTsModule("src/lib/i18n.ts");

test("sanitizePublicPricingBreakdown strips rawText, origin, source, needsReview and reviewReasons", () => {
  const dirty = {
    electricity: {
      amount: 4000,
      unit: "/kWh",
      display: "4.000đ/kWh",
      source: "auto_seo",
      origin: "seo_ai",
      needsReview: true,
      rawText: "LH chủ 0912345678 điện 4k",
    },
    serviceFee: {
      amount: 150000,
      unit: "/người",
      display: "150.000đ/người",
      source: "auto_seo",
      otherUnitCount: 1,
      breakdown: [
        {
          label: "Gửi xe máy",
          amount: 100000,
          unit: "/xe",
          display: "100.000đ/xe",
          rawText: "xe 100k pass 1234",
          ambiguous: false,
        },
      ],
    },
    reviewReasons: ["bundled fee"],
  };

  const clean = sanitizePublicPricingBreakdown(dirty);
  assert.ok(clean);
  assert.equal("reviewReasons" in clean, false);
  assert.equal("rawText" in clean.electricity, false);
  assert.equal("origin" in clean.electricity, false);
  assert.equal("source" in clean.electricity, false);
  assert.equal("needsReview" in clean.electricity, false);
  assert.equal("rawText" in clean.serviceFee.breakdown[0], false);
  assert.equal(clean.serviceFee.breakdown[0].label, "Gửi xe máy");
});

test("buildPublicFeeSummary translates fees to EN and separates parking from other extras", () => {
  const summary = buildPublicFeeSummary(
    {
      electricityFee: "Giá dân",
      waterFee: "100.000đ/người",
      internetFee: "Miễn phí",
      serviceFees: "150.000đ/người",
      pricingBreakdown: {
        electricity: { amount: null, unit: "", display: "Giá dân" },
        water: { amount: 100000, unit: "/người", display: "100.000đ/người" },
        wifi: { amount: null, unit: "", display: "Miễn phí" },
        serviceFee: {
          amount: 150000,
          unit: "/người",
          display: "150.000đ/người",
          otherUnitCount: 2,
          breakdown: [
            { label: "Gửi xe máy", amount: 120000, unit: "/xe", display: "120.000đ/xe" },
            { label: "Tiền rác", amount: 30000, unit: "/phòng", display: "30.000đ/phòng" },
          ],
        },
      },
    },
    "en",
    "VND",
  );

  assert.equal(summary.coreRows[0].value, "EVN / Gov. rate");
  assert.equal(summary.coreRows[2].value, "Free");
  assert.match(summary.parkingHighlight, /Motorbike parking/i);
  assert.equal(summary.otherExtraItems.length, 1);
  assert.match(summary.otherExtraItems[0].label, /Trash collection/i);
});

test("USD conversion uses static rate for rent and numeric fees", () => {
  const usdRent = formatRentPrice(12.7, "USD", "en");
  const expected = Math.round(12_700_000 / USD_EXCHANGE_RATE).toLocaleString("en-US");
  assert.equal(usdRent, `$${expected}`);

  const summary = buildPublicFeeSummary(
    {
      electricityFee: "4.000đ/kWh",
      waterFee: "100.000đ/người",
      internetFee: "Miễn phí",
      serviceFees: "Đã bao gồm",
      pricingBreakdown: {
        electricity: { amount: 4000, unit: "/kWh", display: "4.000đ/kWh" },
        water: { amount: 100000, unit: "/người", display: "100.000đ/người" },
      },
    },
    "en",
    "USD",
  );

  assert.match(summary.coreRows[0].value, /^\$\d+(?:\.\d+)?\/kWh$/);
  assert.match(summary.coreRows[1].value, /^\$\d+(?:\.\d+)?\/person$/);
  assert.equal(summary.coreRows[2].value, "Free");
  assert.equal(summary.coreRows[3].value, "Included");
});

test("formatLeaseTermText translates common Vietnamese lease terms", () => {
  assert.equal(formatLeaseTermText("1 tháng", "en", "1 month"), "1 month");
  assert.equal(formatLeaseTermText("6 tháng", "en", "1 year"), "6 months");
  assert.equal(formatLeaseTermText("1 năm", "en", "1 year"), "1 year");
  assert.equal(formatLeaseTermText("", "vi", "Chưa cập nhật"), "Chưa cập nhật");
});
