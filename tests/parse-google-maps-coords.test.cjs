const { test } = require("node:test");
const assert = require("node:assert/strict");
const load = require("./load-typescript.cjs");

const { parseGoogleMapsCoords } = load("src/lib/parse-google-maps-coords.ts");

test("parseGoogleMapsCoords parses plain coordinate formats", () => {
  assert.deepEqual(parseGoogleMapsCoords("21.03582, 105.81423"), {
    ok: true,
    lat: 21.03582,
    lng: 105.81423,
  });
  assert.deepEqual(parseGoogleMapsCoords("21.03582 105.81423"), {
    ok: true,
    lat: 21.03582,
    lng: 105.81423,
  });
  assert.deepEqual(parseGoogleMapsCoords("21.03582; 105.81423"), {
    ok: true,
    lat: 21.03582,
    lng: 105.81423,
  });
});

test("parseGoogleMapsCoords parses Google Maps @lat,lng URLs", () => {
  const url =
    "https://www.google.com/maps/@21.035821,105.814234,17z";
  assert.deepEqual(parseGoogleMapsCoords(url), {
    ok: true,
    lat: 21.035821,
    lng: 105.814234,
  });
});

test("parseGoogleMapsCoords prefers !3d...!4d... pin over @lat,lng viewport", () => {
  const url =
    "https://www.google.com/maps/place/Hanoi/@21.0285,105.8542,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d21.03582!4d105.81423";
  assert.deepEqual(parseGoogleMapsCoords(url), {
    ok: true,
    lat: 21.03582,
    lng: 105.81423,
  });
});

test("parseGoogleMapsCoords parses ?q=lat,lng and ll=lat,lng URLs", () => {
  assert.deepEqual(
    parseGoogleMapsCoords("https://www.google.com/maps?q=21.03582,105.81423"),
    { ok: true, lat: 21.03582, lng: 105.81423 },
  );
  assert.deepEqual(
    parseGoogleMapsCoords("https://www.google.com/maps?ll=21.03582%2C105.81423&z=16"),
    { ok: true, lat: 21.03582, lng: 105.81423 },
  );
});

test("parseGoogleMapsCoords rejects out-of-Hanoi coords, short links, and invalid text", () => {
  const hcm = parseGoogleMapsCoords("10.7769, 106.7009");
  assert.equal(hcm.ok, false);
  assert.match(hcm.error, /Hà Nội/);

  const shortLink = parseGoogleMapsCoords("https://maps.app.goo.gl/abc123XYZ");
  assert.equal(shortLink.ok, false);
  assert.match(shortLink.error, /rút gọn/i);

  const invalid = parseGoogleMapsCoords("so 12 doi can ba dinh");
  assert.equal(invalid.ok, false);
  assert.match(invalid.error, /Không nhận diện/);
});
