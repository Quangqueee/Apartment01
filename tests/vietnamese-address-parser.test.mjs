import test from "node:test";
import assert from "node:assert/strict";
import {
  buildGeocodeQueries,
  parseVietnameseAddress,
} from "../src/lib/vietnamese-address-parser.ts";

test("1. parses 3-level slash Hanoi address with exact-to-street fallback order", () => {
  const queries = buildGeocodeQueries("285/35/2 Đội Cấn, Ba Đình");
  assert.deepEqual(
    queries.map((q) => ({ query: q.query, precision: q.precision })),
    [
      {
        query: "Số 2, Ngách 35, Ngõ 285 Đội Cấn, Ba Đình, Hà Nội, Việt Nam",
        precision: "exact",
      },
      {
        query: "Số 2 285/35 Đội Cấn, Ba Đình, Hà Nội, Việt Nam",
        precision: "exact",
      },
      {
        query: "Ngách 35, Ngõ 285 Đội Cấn, Ba Đình, Hà Nội, Việt Nam",
        precision: "sub_alley",
      },
      {
        query: "Ngõ 285 Đội Cấn, Ba Đình, Hà Nội, Việt Nam",
        precision: "alley",
      },
      {
        query: "Đội Cấn, Ba Đình, Hà Nội, Việt Nam",
        precision: "street",
      },
      {
        query: "Ba Đình, Hà Nội, Việt Nam",
        precision: "district",
      },
    ],
  );
});

test("2. uses district hint when raw address omits district", () => {
  const queries = buildGeocodeQueries("285/35/2 Đội Cấn", "Ba Đình");
  assert.equal(
    queries[0].query,
    "Số 2, Ngách 35, Ngõ 285 Đội Cấn, Ba Đình, Hà Nội, Việt Nam",
  );
  assert.equal(queries[0].precision, "exact");
  assert.equal(queries[3].query, "Ngõ 285 Đội Cấn, Ba Đình, Hà Nội, Việt Nam");
  assert.equal(queries[3].precision, "alley");
});

test("3. parses 2-level slash address", () => {
  const queries = buildGeocodeQueries("12/45 Chùa Bộc, Đống Đa");
  assert.equal(queries[0].query, "Số 45, Ngõ 12 Chùa Bộc, Đống Đa, Hà Nội, Việt Nam");
  assert.equal(queries[1].query, "12/45 Chùa Bộc, Đống Đa, Hà Nội, Việt Nam");
  assert.equal(queries[2].query, "Ngõ 12 Chùa Bộc, Đống Đa, Hà Nội, Việt Nam");
  assert.equal(queries[2].precision, "alley");
  assert.equal(queries[3].query, "Chùa Bộc, Đống Đa, Hà Nội, Việt Nam");
  assert.equal(queries[3].precision, "street");
});

test("4. strips floor, room, parenthetical notes, phone numbers, and expands abbreviations", () => {
  const parsed = parseVietnameseAddress(
    "SN 2, Ngách 35, Ngõ 285 Đ. Đội Cấn, Tầng 3, P.302 (gần công viên) 0912345678, Q. Ba Đình",
  );
  assert.equal(parsed.houseNumber, "2");
  assert.equal(parsed.subAlley, "35");
  assert.equal(parsed.alley, "285");
  assert.equal(parsed.street, "Đội Cấn");
  assert.equal(parsed.district, "Ba Đình");

  const queries = buildGeocodeQueries(
    "SN 2, Ngách 35, Ngõ 285 Đ. Đội Cấn, Tầng 3, P.302 (gần công viên) 0912345678, Q. Ba Đình",
  );
  assert.equal(
    queries[0].query,
    "Số 2, Ngách 35, Ngõ 285 Đội Cấn, Ba Đình, Hà Nội, Việt Nam",
  );
});

test("5. parses main street house number like 173B Trường Chinh", () => {
  const queries = buildGeocodeQueries("173B Trường Chinh, Thanh Xuân");
  assert.equal(queries[0].query, "173B Trường Chinh, Thanh Xuân, Hà Nội, Việt Nam");
  assert.equal(queries[0].precision, "exact");
  assert.equal(queries[2].query, "Trường Chinh, Thanh Xuân, Hà Nội, Việt Nam");
  assert.equal(queries[2].precision, "street");
});

test("6. parses street-only address and empty address falls back to district", () => {
  const streetQueries = buildGeocodeQueries("Xuân Diệu", "Tây Hồ");
  assert.equal(streetQueries[0].query, "Xuân Diệu, Tây Hồ, Hà Nội, Việt Nam");
  assert.equal(streetQueries[0].precision, "street");

  const emptyQueries = buildGeocodeQueries("", "Cầu Giấy");
  assert.deepEqual(emptyQueries, [
    { query: "Cầu Giấy, Hà Nội, Việt Nam", precision: "district" },
  ]);
});

test("7. cleans '/?' and '/ ?' junk patterns into alley/sub-alley queries", () => {
  const q1 = buildGeocodeQueries("279/? ĐỘI CẤN", "Ba Đình");
  assert.equal(q1[0].query, "Ngõ 279 ĐỘI CẤN, Ba Đình, Hà Nội, Việt Nam");
  assert.equal(q1[0].precision, "alley");

  const q2 = buildGeocodeQueries("14/ ? NGUYỄN LÂN", "Thanh Xuân");
  assert.equal(q2[0].query, "Ngõ 14 NGUYỄN LÂN, Thanh Xuân, Hà Nội, Việt Nam");
  assert.equal(q2[0].precision, "alley");

  const q3 = buildGeocodeQueries("285/35/? Đội Cấn", "Ba Đình");
  assert.equal(q3[0].query, "Ngách 35, Ngõ 285 Đội Cấn, Ba Đình, Hà Nội, Việt Nam");
  assert.equal(q3[0].precision, "sub_alley");
});

test("8. prefixes 'Phố' for streets sharing a district name like Sơn Tây in Ba Đình", () => {
  const q1 = buildGeocodeQueries("Sơn Tây", "Ba Đình");
  assert.equal(q1[0].query, "Phố Sơn Tây, Ba Đình, Hà Nội, Việt Nam");
  assert.equal(q1[0].precision, "street");

  const q2 = buildGeocodeQueries("15 Sơn Tây", "Ba Đình");
  assert.equal(q2[0].query, "15 Phố Sơn Tây, Ba Đình, Hà Nội, Việt Nam");
  assert.equal(q2[0].precision, "exact");
  assert.equal(q2[2].query, "Phố Sơn Tây, Ba Đình, Hà Nội, Việt Nam");

  const q3 = buildGeocodeQueries("Sơn Tây, Ba Đình");
  assert.equal(q3[0].query, "Phố Sơn Tây, Ba Đình, Hà Nội, Việt Nam");
});
