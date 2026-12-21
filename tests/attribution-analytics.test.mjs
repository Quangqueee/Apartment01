import test from "node:test";
import assert from "node:assert/strict";

import {
  ATTRIBUTION_TTL_MS,
  captureAttribution,
  formatAttributionSourceLabel,
  inferLeadSourceFromAttribution,
  isAttributionExpired,
  parseStoredAttribution,
} from "../src/lib/attribution.ts";
import { trackEvent } from "../src/lib/analytics.ts";

test("captureAttribution preserves firstTouch for 30 days and updates lastTouch on new UTM/click-ID/referrer", () => {
  const t0 = 1_770_000_000_000;
  const first = captureAttribution({
    url: "https://thuecanhohn.vn/tay-ho?utm_source=facebook&utm_medium=cpc&utm_campaign=tet_sale&fbclid=fb-123",
    referrer: "https://l.facebook.com/",
    currentHost: "thuecanhohn.vn",
    nowMs: t0,
  });

  assert.equal(first.firstTouch.utmSource, "facebook");
  assert.equal(first.firstTouch.utmCampaign, "tet_sale");
  assert.equal(first.firstTouch.fbclid, "fb-123");
  assert.equal(first.firstTouch.landingPath, "/tay-ho");
  assert.equal(first.lastTouch.utmSource, "facebook");

  // Same-host internal navigation without new UTMs preserves both firstTouch and lastTouch
  const tInternal = t0 + 60_000;
  const afterInternal = captureAttribution({
    url: "https://thuecanhohn.vn/apartments/apt-1",
    referrer: "https://thuecanhohn.vn/tay-ho",
    currentHost: "thuecanhohn.vn",
    nowMs: tInternal,
    existing: first,
  });
  assert.deepEqual(afterInternal.firstTouch, first.firstTouch);
  assert.deepEqual(afterInternal.lastTouch, first.lastTouch);

  // External campaign arrival within 30 days updates lastTouch but preserves firstTouch
  const t15d = t0 + 15 * 24 * 60 * 60 * 1000;
  const second = captureAttribution({
    url: "https://thuecanhohn.vn/cau-giay?utm_source=google&utm_medium=cpc&utm_campaign=brand_search&gclid=g-999",
    referrer: "https://www.google.com/",
    currentHost: "thuecanhohn.vn",
    nowMs: t15d,
    existing: afterInternal,
  });
  assert.equal(second.firstTouch.utmSource, "facebook");
  assert.equal(second.firstTouch.utmCampaign, "tet_sale");
  assert.equal(second.firstTouch.fbclid, "fb-123");
  assert.equal(second.lastTouch.utmSource, "google");
  assert.equal(second.lastTouch.utmCampaign, "brand_search");
  assert.equal(second.lastTouch.gclid, "g-999");
  assert.equal(second.lastTouch.landingPath, "/cau-giay");

  // External organic referrer without UTMs also refreshes lastTouch without overwriting firstTouch
  const t20d = t0 + 20 * 24 * 60 * 60 * 1000;
  const third = captureAttribution({
    url: "https://thuecanhohn.vn/dong-da",
    referrer: "https://zalo.me/oa",
    currentHost: "thuecanhohn.vn",
    nowMs: t20d,
    existing: second,
  });
  assert.equal(third.firstTouch.utmSource, "facebook");
  assert.equal(third.lastTouch.referrer, "https://zalo.me/oa");
  assert.equal(third.lastTouch.landingPath, "/dong-da");
  assert.equal(third.lastTouch.utmSource, undefined);
});

test("parseStoredAttribution and isAttributionExpired enforce 30-day TTL", () => {
  const t0 = 1_770_000_000_000;
  const stored = captureAttribution({
    url: "https://thuecanhohn.vn/ba-dinh?ttclid=tt-1",
    nowMs: t0,
  });
  const raw = JSON.stringify(stored);

  assert.equal(isAttributionExpired(stored, t0 + ATTRIBUTION_TTL_MS - 1), false);
  assert.ok(parseStoredAttribution(raw, t0 + ATTRIBUTION_TTL_MS - 1));

  assert.equal(isAttributionExpired(stored, t0 + ATTRIBUTION_TTL_MS + 1), true);
  assert.equal(parseStoredAttribution(raw, t0 + ATTRIBUTION_TTL_MS + 1), null);
  assert.equal(parseStoredAttribution("{invalid-json", t0), null);
});

test("inferLeadSourceFromAttribution and formatAttributionSourceLabel classify all channels", () => {
  assert.equal(
    inferLeadSourceFromAttribution({
      firstTouch: { fbclid: "fb1", landingPath: "/tay-ho", capturedAt: "2026-01-01T00:00:00.000Z" },
      lastTouch: { fbclid: "fb1", landingPath: "/tay-ho", capturedAt: "2026-01-01T00:00:00.000Z" },
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    "facebook_ads",
  );
  assert.equal(
    inferLeadSourceFromAttribution({
      firstTouch: { utmSource: "instagram", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      lastTouch: { utmSource: "instagram", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    "facebook_ads",
  );
  assert.equal(
    inferLeadSourceFromAttribution({
      firstTouch: { gclid: "g1", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      lastTouch: { gclid: "g1", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    "google_ads",
  );
  assert.equal(
    inferLeadSourceFromAttribution({
      firstTouch: { ttclid: "t1", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      lastTouch: { ttclid: "t1", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    "tiktok_ads",
  );
  assert.equal(
    inferLeadSourceFromAttribution({
      firstTouch: { utmSource: "zalo_oa", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      lastTouch: { utmSource: "zalo_oa", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    "zalo",
  );
  assert.equal(
    inferLeadSourceFromAttribution({
      firstTouch: { utmSource: "partner_blog", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      lastTouch: { utmSource: "partner_blog", landingPath: "/", capturedAt: "2026-01-01T00:00:00.000Z" },
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    "other",
  );
  assert.equal(inferLeadSourceFromAttribution(null), "organic");

  assert.equal(formatAttributionSourceLabel(null), "Organic · /");
  assert.equal(
    formatAttributionSourceLabel({
      firstTouch: {
        utmSource: "facebook",
        utmCampaign: "studio_q1",
        landingPath: "/tay-ho",
        capturedAt: "2026-01-01T00:00:00.000Z",
      },
      lastTouch: {
        utmSource: "facebook",
        utmCampaign: "studio_q1",
        landingPath: "/tay-ho",
        capturedAt: "2026-01-01T00:00:00.000Z",
      },
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
    "facebook / studio_q1 · Trang đích: /tay-ho",
  );
});

test("trackEvent generates event_id and dispatches GA4 gtag and Meta Pixel fbq with matching eventID", () => {
  const gtagCalls = [];
  const fbqCalls = [];
  const prevWindow = globalThis.window;

  globalThis.window = {
    gtag: (...args) => gtagCalls.push(args),
    fbq: (...args) => fbqCalls.push(args),
  };

  try {
    const cases = [
      { name: "view_apartment", fbEvent: "ViewContent", params: { apartment_id: "apt-1", district: "Tây Hồ", price: 12 } },
      { name: "click_zalo", fbEvent: "Contact", params: { apartment_id: "apt-1", channel: "zalo" } },
      { name: "click_call", fbEvent: "Contact", params: { apartment_id: "apt-1", channel: "phone" } },
      { name: "click_messenger", fbEvent: "Contact", params: { apartment_id: "apt-1", channel: "messenger" } },
      { name: "add_to_viewing_cart", fbEvent: "AddToCart", params: { apartment_id: "apt-1", district: "Tây Hồ", price: 12 } },
      { name: "generate_lead", fbEvent: "Lead", params: { booking_type: "custom_request", district: "Cầu Giấy", lead_source: "facebook_ads" } },
      { name: "save_listing", fbEvent: "AddToWishlist", params: { apartment_id: "apt-1", district: "Tây Hồ", price: 12, placement: "apartment_card" } },
    ];

    const seenIds = new Set();
    for (const c of cases) {
      const id = trackEvent(c.name, c.params);
      assert.ok(id && id.length > 0);
      assert.equal(seenIds.has(id), false, "event_id should be unique per event");
      seenIds.add(id);
    }

    assert.equal(gtagCalls.length, cases.length);
    assert.equal(fbqCalls.length, cases.length);

    cases.forEach((c, idx) => {
      const [gAction, gName, gPayload] = gtagCalls[idx];
      assert.equal(gAction, "event");
      assert.equal(gName, c.name);
      assert.ok(gPayload.event_id);

      const [fAction, fEvent, fPayload, fOpts] = fbqCalls[idx];
      assert.equal(fAction, "track");
      assert.equal(fEvent, c.fbEvent);
      assert.equal(fOpts.eventID, gPayload.event_id);
      if (c.params.price !== undefined) {
        assert.equal(fPayload.currency, "VND");
        assert.equal(fPayload.value, c.params.price);
      }
      if (c.params.apartment_id) {
        assert.equal(fPayload.content_ids, String(c.params.apartment_id));
      }
    });
  } finally {
    if (prevWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = prevWindow;
    }
  }
});
