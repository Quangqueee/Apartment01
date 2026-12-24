const { test } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

const { diagnoseInternalGeo, isPreciseInternalGeo } = load("src/lib/hanoi-geo.ts");
const { geocodeAddressWithFallback } = load("src/lib/geoapify-geocoder.ts");

test("diagnoseInternalGeo rejects missing, coarse, and centroid fallback coordinates", () => {
  assert.equal(diagnoseInternalGeo(null, "Ba Đình").reason, "missing_geo");
  assert.equal(
    diagnoseInternalGeo({ lat: 21.036, lng: 105.817 }, "Ba Đình").reason,
    "missing_precision",
  );
  assert.equal(
    diagnoseInternalGeo({ lat: 21.036, lng: 105.817, precision: "district" }, "Ba Đình").reason,
    "coarse_precision",
  );
  assert.equal(
    diagnoseInternalGeo({ lat: 21.036, lng: 105.817, precision: "city" }, "Ba Đình").reason,
    "coarse_precision",
  );
  assert.equal(
    diagnoseInternalGeo({ lat: 21.036, lng: 105.817, precision: "fallback" }, "Ba Đình").reason,
    "coarse_precision",
  );
  assert.equal(
    diagnoseInternalGeo({ lat: 21.0245, lng: 105.8225, precision: "street" }, "Đống Đa").reason,
    "city_or_district_centroid",
  );
  assert.equal(
    diagnoseInternalGeo({ lat: 21.0338, lng: 105.8141, precision: "exact" }, "Ba Đình").reason,
    "city_or_district_centroid",
  );
});

test("diagnoseInternalGeo rejects cross-district mismatches and accepts valid in-district coordinates", () => {
  // Tọa độ Cầu Giấy nhưng ghi quận Hai Bà Trưng
  assert.equal(
    diagnoseInternalGeo({ lat: 21.0365, lng: 105.7895, precision: "exact" }, "Hai Bà Trưng").reason,
    "out_of_district_bounds",
  );
  assert.equal(
    isPreciseInternalGeo({ lat: 21.0365, lng: 105.7895, precision: "exact" }, "Hai Bà Trưng"),
    false,
  );
  // Tọa độ Đội Cấn, Ba Đình hợp lệ
  assert.equal(
    isPreciseInternalGeo({ lat: 21.0358, lng: 105.8172, precision: "alley" }, "Ba Đình"),
    true,
  );
  // Tọa độ Hà Đông hợp lệ
  assert.equal(
    isPreciseInternalGeo({ lat: 20.9718, lng: 105.7689, precision: "exact" }, "Hà Đông"),
    true,
  );
});

test("diagnoseInternalGeo always accepts manual Hanoi coordinates", () => {
  const manualGeo = { lat: 21.0338, lng: 105.8141, precision: "exact", source: "manual" };
  assert.deepEqual(diagnoseInternalGeo(manualGeo, "Ba Đình"), { valid: true });
  assert.equal(isPreciseInternalGeo(manualGeo, "Ba Đình"), true);
});

test("geocodeAddressWithFallback falls back to clean street query when full address hits centroid", async () => {
  const seenQueries = [];
  const result = await geocodeAddressWithFallback({
    rawAddress: "Số 2 Ngách 35 Ngõ 285 Đội Cấn",
    district: "Ba Đình",
    apiKey: "test-key",
    maxCredits: 10,
    fetchImpl: async (url) => {
      const q = new URL(url).searchParams.get("text") || "";
      seenQueries.push(q);
      const isCleanStreet = q === "Đội Cấn, Ba Đình, Hà Nội";
      return {
        ok: true,
        status: 200,
        json: async () => ({
          features: [
            {
              geometry: {
                coordinates: isCleanStreet ? [105.8172, 21.0358] : [105.84117, 21.0245],
              },
              properties: {
                result_type: isCleanStreet ? "street" : "street",
                ...(isCleanStreet ? { city_district: "Ba Đình" } : {}),
                rank: { confidence: 0.8 },
              },
            },
          ],
        }),
      };
    },
  });

  assert.equal(result.found, true);
  assert.equal(result.geo?.precision, "street");
  assert.equal(result.geo?.queryUsed, "Đội Cấn, Ba Đình, Hà Nội");
  assert.equal(isPreciseInternalGeo(result.geo, "Ba Đình"), true);
  assert.ok(seenQueries.includes("Đội Cấn, Ba Đình, Hà Nội"));
});

test("geocodeAddressWithFallback rejects all coarse city or out-of-district results", async () => {
  const result = await geocodeAddressWithFallback({
    rawAddress: "Số 12 Ngõ 52 Tô Ngọc Vân",
    district: "Tây Hồ",
    apiKey: "test-key",
    maxCredits: 10,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        features: [
          {
            geometry: { coordinates: [105.8542, 21.0285] },
            properties: { result_type: "city", rank: { confidence: 0.9 } },
          },
        ],
      }),
    }),
  });

  assert.equal(result.found, false);
  assert.equal(result.geo, null);
});
