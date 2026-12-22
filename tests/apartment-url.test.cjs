const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

const {
  slugifyApartmentTitle,
  buildApartmentSlug,
  buildApartmentPath,
  buildApartmentAbsoluteUrl,
  parseApartmentPublicNumberFromSlug,
  resolvePublicNumber,
} = load("src/lib/apartment-url.ts");

test("slugifyApartmentTitle normalizes Vietnamese diacritics, d/D, and punctuation", () => {
  assert.equal(
    slugifyApartmentTitle("Studio Ban Công Đẹp - Hồ Tây, Đống Đa!"),
    "studio-ban-cong-dep-ho-tay-dong-da",
  );
  assert.equal(slugifyApartmentTitle("   !!!   "), "can-ho");
});

test("slugifyApartmentTitle truncates long titles at word boundaries within maxLength", () => {
  const longTitle =
    "Căn hộ dịch vụ cao cấp hai phòng ngủ ban công rộng thoáng view hồ Tây nội thất nhập khẩu châu Âu";
  const slug = slugifyApartmentTitle(longTitle, 72);
  assert.ok(slug.length <= 72, `expected <= 72, got ${slug.length}: ${slug}`);
  assert.ok(!slug.startsWith("-") && !slug.endsWith("-"));
  assert.equal(slug.includes("--"), false);
});

test("buildApartmentSlug masks exact house numbers from title", () => {
  const slug = buildApartmentSlug({
    id: "abc123",
    title: "285/53/19 Đội Cấn Studio ban công thoáng",
    district: "Ba Đình",
    address: "285/53/19 Đội Cấn, Ba Đình",
    publicNumber: 1304,
  });
  assert.ok(slug.endsWith("-hr-1304"));
  assert.equal(slug.includes("285"), false);
  assert.equal(slug.includes("53-19"), false);
});

test("buildApartmentPath uses /can-ho/{slug}-hr-{publicNumber} and supports publicCode", () => {
  assert.equal(
    buildApartmentPath({
      id: "doc-1",
      title: "Studio Tây Hồ",
      district: "Tây Hồ",
      publicNumber: 1304,
    }),
    "/can-ho/studio-tay-ho-hr-1304",
  );

  assert.equal(
    buildApartmentPath({
      id: "doc-2",
      title: "1PN Ba Đình",
      district: "Ba Đình",
      publicCode: "HR-001304",
    }),
    "/can-ho/1pn-ba-dinh-hr-1304",
  );

  assert.equal(
    buildApartmentAbsoluteUrl(
      {
        id: "doc-1",
        title: "Studio Tây Hồ",
        district: "Tây Hồ",
        publicNumber: 42,
      },
      "https://hanoiresidences.site/",
    ),
    "https://hanoiresidences.site/can-ho/studio-tay-ho-hr-42",
  );
});

test("buildApartmentPath falls back to /apartments/{id} when publicNumber is missing or invalid", () => {
  assert.equal(
    buildApartmentPath({ id: "legacyDoc123", title: "Studio" }),
    "/apartments/legacyDoc123",
  );
  assert.equal(
    buildApartmentPath({ id: "legacy0", title: "Studio", publicNumber: 0 }),
    "/apartments/legacy0",
  );
  assert.equal(
    buildApartmentPath({ id: "legacyNeg", title: "Studio", publicNumber: -5 }),
    "/apartments/legacyNeg",
  );
  assert.equal(
    buildApartmentPath({ id: "legacyNaN", title: "Studio", publicNumber: Number.NaN }),
    "/apartments/legacyNaN",
  );
  assert.equal(buildApartmentPath({}), "/tim-kiem");
});

test("resolvePublicNumber and parseApartmentPublicNumberFromSlug handle valid and invalid inputs", () => {
  assert.equal(resolvePublicNumber({ publicNumber: 7 }), 7);
  assert.equal(resolvePublicNumber({ publicCode: "HR-000042" }), 42);
  assert.equal(resolvePublicNumber({ publicCode: "Chưa cấp mã" }), null);

  assert.equal(parseApartmentPublicNumberFromSlug("studio-tay-ho-hr-1304"), 1304);
  assert.equal(parseApartmentPublicNumberFromSlug("studio-hr-001304"), 1304);
  assert.equal(parseApartmentPublicNumberFromSlug("hr-42"), 42);
  assert.equal(parseApartmentPublicNumberFromSlug("khong-co-ma"), null);
  assert.equal(parseApartmentPublicNumberFromSlug("studio-hr-0"), null);
  assert.equal(parseApartmentPublicNumberFromSlug("studio-hr-abc"), null);
  assert.equal(parseApartmentPublicNumberFromSlug(""), null);
});
