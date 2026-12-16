import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  PARTNER_SYNC_MAX_CLOCK_SKEW_MS,
  buildPartnerInboxId,
  getPartnerSyncConfig,
  isEligibleForOutboundPartnerSync,
  isSafePartnerImageUrl,
  partnerSyncApartmentPayloadSchema,
  partnerSyncStatusEventSchema,
  signPartnerSyncPayload,
  verifyPartnerSyncRequest,
} from "../src/lib/partner-sync.ts";

const require = createRequire(import.meta.url);
const loadTs = require("./load-typescript.cjs");
const { buildOutboundApartmentPayload } = loadTs("src/lib/partner-sync-server.ts", {
  "@/firebase/admin-init": {
    adminDb: {},
    adminStorage: {},
    adminStorageBucketName: "",
  },
});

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

test("getPartnerSyncConfig defaults payloadMode to trusted and still parses trusted/sanitized", () => {
  assert.equal(getPartnerSyncConfig({}).payloadMode, "trusted");
  assert.equal(
    getPartnerSyncConfig({ PARTNER_SYNC_PAYLOAD_MODE: "unknown" }).payloadMode,
    "trusted",
  );
  assert.equal(
    getPartnerSyncConfig({ PARTNER_SYNC_PAYLOAD_MODE: " SANITIZED " }).payloadMode,
    "sanitized",
  );
  assert.equal(
    getPartnerSyncConfig({ PARTNER_SYNC_PAYLOAD_MODE: "sanitized" }).payloadMode,
    "sanitized",
  );
  assert.equal(
    getPartnerSyncConfig({ PARTNER_SYNC_PAYLOAD_MODE: " TRUSTED " }).payloadMode,
    "trusted",
  );
});

test("buildOutboundApartmentPayload omits PII and masks addresses in sanitized mode while passing schema", () => {
  const rawApartment = {
    title: "Studio 45m² tại Ngõ 213/29/4 Giáp Nhị",
    sourceCode: "TH-213",
    category: "serviced_apartment",
    roomType: "studio",
    district: "Hoàng Mai",
    area: 45,
    price: 8_500_000,
    address: "Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị",
    landlordPhoneNumber: "0912345678, 0987654321",
    commission: "50%/12th",
    status: "available",
    tags: ["lake_view"],
    imageUrls: ["https://firebasestorage.googleapis.com/v0/b/test/o/1.jpg?alt=media"],
    details: [
      "Phòng 45m² tại Số 4 Ngách 29/4 Ngõ 213 Giáp Nhị",
      "Mã nguồn: TH-213",
      "Hoa hồng: 50%/12th",
      "SĐT: 0912345678",
    ].join("\n"),
    aiContent: {
      seoTitle: "Căn hộ Ngõ 213/29 Giáp Nhị, Hoàng Mai, Hoàng Mai",
      seoDescription: "Phòng tại Ngõ 213/29/4 Giáp Nhị, hoa hồng 50%/12th, gọi 0912345678.",
      description: "## Vị trí\n- Gần 273 Tôn Đức Thắng\n- Full nội thất 45m²\n- Hoa hồng 50%/12th\n- SĐT: 0912345678",
      highlights: ["Full nội thất tại Ngõ 213/29 Giáp Nhị", "Hoa hồng 50%/12th"],
    },
  };

  const sanitized = buildOutboundApartmentPayload({
    apartmentId: "apt_san_1",
    publicNumber: 1205,
    apartmentData: rawApartment,
    originSiteId: "site-a",
    mode: "sanitized",
  });

  for (const key of ["address", "landlordPhoneNumber", "sourceCode", "commission"]) {
    assert.equal(key in sanitized.apartment, false, `sanitized outbound must omit ${key}`);
  }
  assert.ok(!sanitized.apartment.title.includes("213"));
  assert.ok(!sanitized.apartment.title.includes("29"));
  assert.match(sanitized.apartment.title, /Giáp Nhị/);
  assert.equal(sanitized.apartment.details, "");
  assert.ok(!sanitized.apartment.aiContent.seoTitle.includes("213"));
  assert.ok(!sanitized.apartment.aiContent.seoTitle.includes("Hoàng Mai, Hoàng Mai"));
  assert.ok(!sanitized.apartment.aiContent.seoDescription.includes("213"));
  assert.ok(!sanitized.apartment.aiContent.seoDescription.includes("0912345678"));
  assert.ok(!sanitized.apartment.aiContent.seoDescription.includes("50%/12th"));
  assert.ok(!/\b273\b/.test(sanitized.apartment.aiContent.description));
  assert.ok(!sanitized.apartment.aiContent.description.includes("0912345678"));
  assert.ok(!sanitized.apartment.aiContent.description.includes("50%/12th"));
  assert.ok(!sanitized.apartment.aiContent.highlights.some((h) => h.includes("213") || h.includes("50%/12th")));

  const parsedSanitized = partnerSyncApartmentPayloadSchema.parse(sanitized);
  assert.equal(parsedSanitized.apartment.address, "");
  assert.equal(parsedSanitized.apartment.sourceCode, "");

  // When aiContent is absent, sanitized details still strips PII & masks exact address
  const sanitizedNoAi = buildOutboundApartmentPayload({
    apartmentId: "apt_san_2",
    apartmentData: { ...rawApartment, aiContent: null },
    originSiteId: "site-a",
    mode: "sanitized",
  });
  assert.ok(!sanitizedNoAi.apartment.details.includes("213"));
  assert.ok(!sanitizedNoAi.apartment.details.includes("TH-213"));
  assert.ok(!sanitizedNoAi.apartment.details.includes("50%/12th"));
  assert.ok(!sanitizedNoAi.apartment.details.includes("0912345678"));
  assert.match(sanitizedNoAi.apartment.details, /Giáp Nhị/);
  partnerSyncApartmentPayloadSchema.parse(sanitizedNoAi);

  // Trusted mode preserves warehouse fields for sister sites
  const trusted = buildOutboundApartmentPayload({
    apartmentId: "apt_tr_1",
    publicNumber: 1205,
    apartmentData: rawApartment,
    originSiteId: "site-a",
    mode: "trusted",
  });
  assert.equal(trusted.apartment.title, rawApartment.title);
  assert.equal(trusted.apartment.address, rawApartment.address);
  assert.equal(trusted.apartment.landlordPhoneNumber, rawApartment.landlordPhoneNumber);
  assert.equal(trusted.apartment.sourceCode, rawApartment.sourceCode);
  assert.equal(trusted.apartment.commission, rawApartment.commission);
  assert.equal(trusted.apartment.details, rawApartment.details);
  partnerSyncApartmentPayloadSchema.parse(trusted);

  // Default mode (no `mode`) is now trusted: full source data is sent
  const byDefault = buildOutboundApartmentPayload({
    apartmentId: "apt_def_1",
    apartmentData: { ...rawApartment, contactPhone: "0900000000", adminNotes: "Internal", actualLandlordPhone: "0911111111" },
    originSiteId: "site-a",
  });
  for (const key of ["address", "landlordPhoneNumber", "sourceCode", "commission", "details"]) {
    assert.equal(byDefault.apartment[key], rawApartment[key], `default trusted outbound must include ${key}`);
  }
  for (const key of ["contactPhone", "adminNotes", "actualLandlordPhone"]) {
    assert.equal(key in byDefault.apartment, false, `outbound must never include ${key}`);
  }
  partnerSyncApartmentPayloadSchema.parse(byDefault);
});

function createPartnerSyncHarness(privateDocs) {
  const docRef = (path) => ({
    path,
    get: async () => ({ exists: false, data: () => undefined }),
    set: async () => {},
  });
  const adminDb = {
    doc: docRef,
    getAll: async (...refs) =>
      refs.map((ref) => ({
        exists: Boolean(privateDocs[ref.path]),
        data: () => privateDocs[ref.path],
      })),
  };
  return loadTs("src/lib/partner-sync-server.ts", {
    "@/firebase/admin-init": { adminDb, adminStorage: {}, adminStorageBucketName: "" },
  });
}

async function withPartnerEnv(mode, fn) {
  const keys = ["PARTNER_SYNC_ENABLED", "PARTNER_SYNC_SITE_ID", "PARTNER_SYNC_TARGET_URL", "PARTNER_SYNC_FALLBACK_URLS", "PARTNER_SYNC_SECRET", "PARTNER_SYNC_PAYLOAD_MODE"];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const savedFetch = globalThis.fetch;
  const bodies = [];
  Object.assign(process.env, {
    PARTNER_SYNC_ENABLED: "true",
    PARTNER_SYNC_SITE_ID: "site-test",
    PARTNER_SYNC_TARGET_URL: "https://partner.example.com/api/partner-sync/apartments",
    PARTNER_SYNC_FALLBACK_URLS: "",
    PARTNER_SYNC_SECRET: "secret-123",
  });
  if (mode) process.env.PARTNER_SYNC_PAYLOAD_MODE = mode;
  else delete process.env.PARTNER_SYNC_PAYLOAD_MODE;
  globalThis.fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ ok: true, inboxId: "pinbox_x" }), { status: 200 });
  };
  try {
    await fn(bodies);
  } finally {
    globalThis.fetch = savedFetch;
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

const MIGRATED_PRIVATE_DOCS = {
  "apartments/apt_mig/private/contact": {
    address: "Số 4 Ngõ 213 Giáp Nhị",
    landlordPhoneNumber: "0912345678",
    contactPhone: "0900000000",
    adminNotes: "Internal note",
  },
  "apartments/apt_mig/private/staff": {
    sourceCode: "SRC-101",
    commission: "50%",
    details: "Raw details Số 4 Ngõ 213",
    rawTitle: "Studio Số 4 Ngõ 213 Giáp Nhị",
  },
};
// Root doc after `migrate-apartment-pii.cjs --apply`: no PII left on root.
const MIGRATED_ROOT = {
  title: "Studio Giáp Nhị",
  roomType: "studio",
  district: "Hoàng Mai",
  area: 30,
  price: 6_000_000,
  imageUrls: [],
  syncMeta: { originType: "local", originSiteId: "site-test" },
};

test("dispatchApartmentToPartner (default trusted) hydrates /private/{contact,staff} so partner gets 100% source data after PII migration", async () => {
  const { dispatchApartmentToPartner } = createPartnerSyncHarness(MIGRATED_PRIVATE_DOCS);
  await withPartnerEnv(undefined, async (bodies) => {
    const result = await dispatchApartmentToPartner({ apartmentId: "apt_mig", publicNumber: 101, apartmentData: MIGRATED_ROOT });
    assert.equal(result.status, "sent");
    assert.equal(bodies.length, 1);
    const apt = bodies[0].apartment;
    assert.equal(apt.title, "Studio Số 4 Ngõ 213 Giáp Nhị");
    assert.equal(apt.address, "Số 4 Ngõ 213 Giáp Nhị");
    assert.equal(apt.landlordPhoneNumber, "0912345678");
    assert.equal(apt.sourceCode, "SRC-101");
    assert.equal(apt.commission, "50%");
    assert.equal(apt.details, "Raw details Số 4 Ngõ 213");
    for (const key of ["contactPhone", "adminNotes"]) assert.equal(key in apt, false);
    partnerSyncApartmentPayloadSchema.parse(bodies[0]);
  });
});

test("dispatchApartmentToPartner in sanitized mode still omits PII even after hydrating private docs", async () => {
  const { dispatchApartmentToPartner } = createPartnerSyncHarness(MIGRATED_PRIVATE_DOCS);
  await withPartnerEnv("sanitized", async (bodies) => {
    await dispatchApartmentToPartner({ apartmentId: "apt_mig", apartmentData: MIGRATED_ROOT });
    const apt = bodies[0].apartment;
    for (const key of ["address", "landlordPhoneNumber", "sourceCode", "commission"]) assert.equal(key in apt, false);
    assert.ok(!apt.details.includes("0912345678"));
  });
});

test("dispatchStatusReminderToPartner sends full private source data in trusted mode and strips it in sanitized mode", async () => {
  const { dispatchStatusReminderToPartner } = createPartnerSyncHarness(MIGRATED_PRIVATE_DOCS);
  const items = [{ apartmentId: "apt_mig", publicNumber: 101, title: "Studio Giáp Nhị", sourceCode: "", address: "", district: "Hoàng Mai", price: 6_000_000, availabilityCheckedAt: "", linkedOriginSiteId: "", linkedOriginApartmentId: "" }];

  await withPartnerEnv(undefined, async (bodies) => {
    const result = await dispatchStatusReminderToPartner({ action: "push", nextState: "available", items });
    assert.equal(result.status, "sent");
    const item = partnerSyncStatusEventSchema.parse(bodies[0]).items[0];
    assert.equal(item.title, "Studio Số 4 Ngõ 213 Giáp Nhị");
    assert.equal(item.address, "Số 4 Ngõ 213 Giáp Nhị");
    assert.equal(item.landlordPhoneNumber, "0912345678");
    assert.equal(item.sourceCode, "SRC-101");
    assert.equal(item.commission, "50%");
    assert.equal(item.details, "Raw details Số 4 Ngõ 213");
    for (const key of ["contactPhone", "adminNotes"]) assert.equal(key in bodies[0].items[0], false);
  });

  await withPartnerEnv("sanitized", async (bodies) => {
    await dispatchStatusReminderToPartner({ action: "push", nextState: "available", items: [{ ...items[0], address: "Số 4 Ngõ 213 Giáp Nhị", sourceCode: "SRC-101" }] });
    const raw = bodies[0].items[0];
    for (const key of ["address", "sourceCode", "landlordPhoneNumber", "commission", "details"]) assert.equal(key in raw, false);
  });
});
