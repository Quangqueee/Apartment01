import test from "node:test";
import assert from "node:assert/strict";
import {
  PARTNER_SYNC_MAX_CLOCK_SKEW_MS,
  buildPartnerInboxId,
  getPartnerSyncConfig,
  isEligibleForOutboundPartnerSync,
  isSafePartnerImageUrl,
  partnerSyncApartmentPayloadSchema,
  signPartnerSyncPayload,
  verifyPartnerSyncRequest,
} from "../src/lib/partner-sync.ts";

test("getPartnerSyncConfig parses env values cleanly", () => {
  const cfg = getPartnerSyncConfig({
    PARTNER_SYNC_ENABLED: "true",
    PARTNER_SYNC_SITE_ID: "site-a",
    PARTNER_SYNC_TARGET_URL: "https://site-b.example.com/api/partner-sync/apartments",
    PARTNER_SYNC_SECRET: "super-secret-key-123",
    PARTNER_SYNC_ALLOWED_SITES: "site-b, site-c , ",
  });

  assert.equal(cfg.enabled, true);
  assert.equal(cfg.siteId, "site-a");
  assert.equal(
    cfg.targetUrl,
    "https://site-b.example.com/api/partner-sync/apartments",
  );
  assert.equal(cfg.secret, "super-secret-key-123");
  assert.deepEqual(cfg.allowedOriginSites, ["site-b", "site-c"]);
  assert.deepEqual(cfg.targetUrls, [
    "https://site-b.example.com/api/partner-sync/apartments",
  ]);
});

test("getPartnerSyncConfig normalizes domains and wires multi-domain fallbacks", () => {
  const site1Cfg = getPartnerSyncConfig({
    PARTNER_SYNC_ENABLED: "true",
    PARTNER_SYNC_SITE_ID: "hanoiresidences",
    PARTNER_SYNC_TARGET_URL: "thuenhahanoi.com.vn",
    PARTNER_SYNC_FALLBACK_URLS: "https://www.thuenhahanoi.com.vn/",
    PARTNER_SYNC_SECRET: "secret-1",
  });
  assert.deepEqual(site1Cfg.targetUrls, [
    "https://thuenhahanoi.com.vn/api/partner-sync/apartments",
    "https://www.thuenhahanoi.com.vn/api/partner-sync/apartments",
    "https://hunganhland--hunganhland-94ddc.asia-southeast1.hosted.app/api/partner-sync/apartments",
    "https://hunganhland-94ddc.web.app/api/partner-sync/apartments",
    "https://hunganhland-94ddc.firebaseapp.com/api/partner-sync/apartments",
  ]);

  const site2Cfg = getPartnerSyncConfig({
    PARTNER_SYNC_ENABLED: "true",
    PARTNER_SYNC_SITE_ID: "hunganhland",
    PARTNER_SYNC_TARGET_URL: "https://hanoiresidences.site/api/partner-sync/apartments",
    PARTNER_SYNC_SECRET: "secret-1",
  });
  assert.deepEqual(site2Cfg.targetUrls, [
    "https://hanoiresidences.site/api/partner-sync/apartments",
    "https://hanoiresidences.com/api/partner-sync/apartments",
    "https://quang-apartment.web.app/api/partner-sync/apartments",
    "https://quang-apartment.firebaseapp.com/api/partner-sync/apartments",
  ]);
});

test("HMAC signing and verification succeed for valid request and reject tampering/replay/self-loop", () => {
  const secret = "shared-secret-value-for-test";
  const rawBody = JSON.stringify({
    originSiteId: "site-b",
    originApartmentId: "apt_123",
  });
  const nowMs = 1_770_000_000_000;
  const ts = String(nowMs);
  const sig = signPartnerSyncPayload(rawBody, ts, secret);

  // Valid request
  const okRes = verifyPartnerSyncRequest({
    rawBody,
    siteIdHeader: "site-b",
    timestampHeader: ts,
    signatureHeader: sig,
    secret,
    localSiteId: "site-a",
    allowedOriginSites: ["site-b"],
    nowMs,
  });
  assert.equal(okRes.ok, true);

  // Tampered body
  const tamperedRes = verifyPartnerSyncRequest({
    rawBody: rawBody + " ",
    siteIdHeader: "site-b",
    timestampHeader: ts,
    signatureHeader: sig,
    secret,
    localSiteId: "site-a",
    nowMs,
  });
  assert.equal(tamperedRes.ok, false);

  // Wrong secret
  const wrongSecretRes = verifyPartnerSyncRequest({
    rawBody,
    siteIdHeader: "site-b",
    timestampHeader: ts,
    signatureHeader: sig,
    secret: "wrong-secret",
    localSiteId: "site-a",
    nowMs,
  });
  assert.equal(wrongSecretRes.ok, false);

  // Expired timestamp (replay attack > 5 min)
  const expiredTs = String(nowMs - PARTNER_SYNC_MAX_CLOCK_SKEW_MS - 1_000);
  const expiredSig = signPartnerSyncPayload(rawBody, expiredTs, secret);
  const expiredRes = verifyPartnerSyncRequest({
    rawBody,
    siteIdHeader: "site-b",
    timestampHeader: expiredTs,
    signatureHeader: expiredSig,
    secret,
    localSiteId: "site-a",
    nowMs,
  });
  assert.equal(expiredRes.ok, false);

  // Self-loop guard (originSiteId === localSiteId)
  const selfLoopRes = verifyPartnerSyncRequest({
    rawBody,
    siteIdHeader: "site-a",
    timestampHeader: ts,
    signatureHeader: sig,
    secret,
    localSiteId: "site-a",
    nowMs,
  });
  assert.equal(selfLoopRes.ok, false);

  // Disallowed origin site
  const disallowedRes = verifyPartnerSyncRequest({
    rawBody,
    siteIdHeader: "site-unknown",
    timestampHeader: ts,
    signatureHeader: sig,
    secret,
    localSiteId: "site-a",
    allowedOriginSites: ["site-b"],
    nowMs,
  });
  assert.equal(disallowedRes.ok, false);
});

test("isEligibleForOutboundPartnerSync strictly blocks partner-origin apartments (infinite loop prevention)", () => {
  // Local apartment created on this site -> allowed
  assert.equal(
    isEligibleForOutboundPartnerSync(
      {
        title: "Studio Tây Hồ",
        syncMeta: { originType: "local", originSiteId: "site-a" },
      },
      "site-a",
    ),
    true,
  );

  // Legacy apartment without syncMeta -> allowed on manual retry
  assert.equal(
    isEligibleForOutboundPartnerSync({ title: "Legacy Studio" }, "site-a"),
    true,
  );

  // Apartment imported from partner -> MUST be blocked
  assert.equal(
    isEligibleForOutboundPartnerSync(
      {
        title: "From Partner",
        syncMeta: { originType: "partner", originSiteId: "site-b" },
      },
      "site-a",
    ),
    false,
  );

  // Apartment with foreign originSiteId even if originType missing -> MUST be blocked
  assert.equal(
    isEligibleForOutboundPartnerSync(
      {
        title: "Foreign origin",
        syncMeta: { originSiteId: "site-b" },
      },
      "site-a",
    ),
    false,
  );

  assert.equal(isEligibleForOutboundPartnerSync(null, "site-a"), false);
});

test("buildPartnerInboxId is deterministic and collision-resistant across sites", () => {
  const id1 = buildPartnerInboxId("site-b", "apt_001");
  const id2 = buildPartnerInboxId("site-b", "apt_001");
  const id3 = buildPartnerInboxId("site-c", "apt_001");
  const id4 = buildPartnerInboxId("site-b", "apt_002");

  assert.equal(id1, id2);
  assert.match(id1, /^pinbox_[a-f0-9]{32}$/);
  assert.notEqual(id1, id3);
  assert.notEqual(id1, id4);
});

test("isSafePartnerImageUrl allows HTTPS public URLs and blocks SSRF targets", () => {
  assert.equal(
    isSafePartnerImageUrl(
      "https://firebasestorage.googleapis.com/v0/b/partner.appspot.com/o/apartments%2F1.jpg?alt=media",
    ),
    true,
  );
  assert.equal(
    isSafePartnerImageUrl("https://storage.googleapis.com/bucket/img.webp"),
    true,
  );

  // Blocked protocols & private/metadata hosts
  assert.equal(isSafePartnerImageUrl("http://firebasestorage.googleapis.com/a.jpg"), false);
  assert.equal(isSafePartnerImageUrl("https://localhost/a.jpg"), false);
  assert.equal(isSafePartnerImageUrl("https://127.0.0.1/a.jpg"), false);
  assert.equal(isSafePartnerImageUrl("https://10.0.0.5/a.jpg"), false);
  assert.equal(isSafePartnerImageUrl("https://192.168.1.10/a.jpg"), false);
  assert.equal(isSafePartnerImageUrl("https://172.16.0.1/a.jpg"), false);
  assert.equal(isSafePartnerImageUrl("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(isSafePartnerImageUrl("https://metadata.google.internal/computeMetadata"), false);
  assert.equal(isSafePartnerImageUrl("https://[::1]/a.jpg"), false);
  assert.equal(isSafePartnerImageUrl("https://[fe80::1]/a.jpg"), false);
  assert.equal(isSafePartnerImageUrl("not-a-url"), false);
});

test("partnerSyncApartmentPayloadSchema validates full warehouse payload and strips unknown customer fields", () => {
  const parsed = partnerSyncApartmentPayloadSchema.parse({
    originSiteId: "site-a",
    originApartmentId: "apt_999",
    originPublicNumber: 1205,
    sentAt: "2026-12-05T08:00:00.000Z",
    apartment: {
      title: "Căn hộ 1N1K view Hồ Tây",
      sourceCode: "TH-102",
      category: "serviced_apartment",
      roomType: "1n1k",
      district: "Tây Hồ",
      area: 45,
      price: 12_000_000,
      details: "Full đồ cao cấp",
      address: "123 Trích Sài, Tây Hồ",
      landlordPhoneNumber: "0901234567",
      commission: "50%",
      status: "available",
      tags: ["lake_view", "pet_friendly"],
      imageUrls: ["https://firebasestorage.googleapis.com/v0/b/test/o/1.jpg?alt=media"],
      expectedAvailableDate: "2026-12-30",
      actualLandlordPhone: "0999999999", // should be stripped by Zod
      customerBookings: [{ name: "Secret" }], // should be stripped by Zod
    },
  });

  assert.equal(parsed.apartment.title, "Căn hộ 1N1K view Hồ Tây");
  assert.equal(parsed.apartment.expectedAvailableDate, "2026-12-30");
  assert.equal("actualLandlordPhone" in parsed.apartment, false);
  assert.equal("customerBookings" in parsed.apartment, false);
});
