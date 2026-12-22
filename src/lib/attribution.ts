export const ATTRIBUTION_STORAGE_KEY = "hr_attribution_v1";
export const ATTRIBUTION_COOKIE_NAME = "hr_attr";
export const ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AttributionTouch {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  gclid?: string;
  ttclid?: string;
  landingPath: string;
  referrer?: string;
  capturedAt: string;
}

export interface AttributionPayload {
  firstTouch: AttributionTouch;
  lastTouch: AttributionTouch;
}

export type InferredLeadSource =
  | "facebook_ads"
  | "google_ads"
  | "tiktok_ads"
  | "zalo"
  | "organic"
  | "other";

function cleanParam(value: string | null | undefined, maxLen = 160): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLen) : undefined;
}

function safeParseUrl(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl, "https://hanoiresidences.site");
  } catch {
    return null;
  }
}

function isExternalReferrer(referrer: string | undefined, currentHost: string | undefined): string | undefined {
  const cleaned = cleanParam(referrer, 300);
  if (!cleaned) return undefined;
  try {
    const refUrl = new URL(cleaned);
    if (refUrl.protocol !== "http:" && refUrl.protocol !== "https:") return undefined;
    if (currentHost && refUrl.hostname.toLowerCase() === currentHost.toLowerCase()) {
      return undefined;
    }
    return cleaned;
  } catch {
    return undefined;
  }
}

function hasCampaignParams(touch: AttributionTouch): boolean {
  return Boolean(
    touch.utmSource ||
      touch.utmMedium ||
      touch.utmCampaign ||
      touch.utmContent ||
      touch.utmTerm ||
      touch.fbclid ||
      touch.gclid ||
      touch.ttclid,
  );
}

function isValidTouch(value: unknown): value is AttributionTouch {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<AttributionTouch>;
  return (
    typeof candidate.landingPath === "string" &&
    typeof candidate.capturedAt === "string" &&
    Number.isFinite(Date.parse(candidate.capturedAt))
  );
}

export function isAttributionExpired(
  payload: AttributionPayload,
  nowMs = Date.now(),
): boolean {
  const firstMs = Date.parse(payload.firstTouch.capturedAt);
  if (!Number.isFinite(firstMs)) return true;
  return nowMs - firstMs > ATTRIBUTION_TTL_MS;
}

export function parseStoredAttribution(
  raw: string | null | undefined,
  nowMs = Date.now(),
): AttributionPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AttributionPayload> | null;
    if (
      !parsed ||
      !isValidTouch(parsed.firstTouch) ||
      !isValidTouch(parsed.lastTouch)
    ) {
      return null;
    }
    const payload: AttributionPayload = {
      firstTouch: parsed.firstTouch,
      lastTouch: parsed.lastTouch,
    };
    return isAttributionExpired(payload, nowMs) ? null : payload;
  } catch {
    return null;
  }
}

export function captureAttribution(params: {
  url: string;
  referrer?: string;
  currentHost?: string;
  nowMs?: number;
  existing?: AttributionPayload | null;
}): AttributionPayload {
  const nowMs = params.nowMs ?? Date.now();
  const parsedUrl = safeParseUrl(params.url);
  const searchParams = parsedUrl?.searchParams;
  const landingPath = (parsedUrl?.pathname || "/").slice(0, 240);
  const externalReferrer = isExternalReferrer(
    params.referrer,
    params.currentHost || parsedUrl?.hostname,
  );

  const currentTouch: AttributionTouch = {
    ...(cleanParam(searchParams?.get("utm_source"))
      ? { utmSource: cleanParam(searchParams?.get("utm_source")) }
      : {}),
    ...(cleanParam(searchParams?.get("utm_medium"))
      ? { utmMedium: cleanParam(searchParams?.get("utm_medium")) }
      : {}),
    ...(cleanParam(searchParams?.get("utm_campaign"))
      ? { utmCampaign: cleanParam(searchParams?.get("utm_campaign")) }
      : {}),
    ...(cleanParam(searchParams?.get("utm_content"))
      ? { utmContent: cleanParam(searchParams?.get("utm_content")) }
      : {}),
    ...(cleanParam(searchParams?.get("utm_term"))
      ? { utmTerm: cleanParam(searchParams?.get("utm_term")) }
      : {}),
    ...(cleanParam(searchParams?.get("fbclid"))
      ? { fbclid: cleanParam(searchParams?.get("fbclid")) }
      : {}),
    ...(cleanParam(searchParams?.get("gclid"))
      ? { gclid: cleanParam(searchParams?.get("gclid")) }
      : {}),
    ...(cleanParam(searchParams?.get("ttclid"))
      ? { ttclid: cleanParam(searchParams?.get("ttclid")) }
      : {}),
    landingPath,
    ...(externalReferrer ? { referrer: externalReferrer } : {}),
    capturedAt: new Date(nowMs).toISOString(),
  };

  const existingValid =
    params.existing && !isAttributionExpired(params.existing, nowMs)
      ? params.existing
      : null;

  if (!existingValid) {
    return {
      firstTouch: currentTouch,
      lastTouch: currentTouch,
    };
  }

  const shouldUpdateLastTouch =
    hasCampaignParams(currentTouch) || Boolean(externalReferrer);

  return {
    firstTouch: existingValid.firstTouch,
    lastTouch: shouldUpdateLastTouch ? currentTouch : existingValid.lastTouch,
  };
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${encodeURIComponent(name)}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return null;
      }
    }
  }
  return null;
}

function writeCookie(name: string, value: string, maxAgeSeconds: number) {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Max-Age=${maxAgeSeconds}; Path=/; SameSite=Lax`;
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

export function getAttributionPayload(): AttributionPayload | null {
  if (typeof window === "undefined") return null;
  const nowMs = Date.now();
  try {
    const fromStorage = parseStoredAttribution(
      window.localStorage.getItem(ATTRIBUTION_STORAGE_KEY),
      nowMs,
    );
    if (fromStorage) return fromStorage;
  } catch {
    // Fall back to cookie
  }
  return parseStoredAttribution(readCookie(ATTRIBUTION_COOKIE_NAME), nowMs);
}

export function captureAttributionFromWindow(): AttributionPayload | null {
  if (typeof window === "undefined") return null;
  const nowMs = Date.now();
  const existing = getAttributionPayload();
  const next = captureAttribution({
    url: window.location.href,
    referrer: document.referrer,
    currentHost: window.location.hostname,
    nowMs,
    existing,
  });

  const serialized = JSON.stringify(next);
  try {
    window.localStorage.setItem(ATTRIBUTION_STORAGE_KEY, serialized);
  } catch {
    // Ignore storage quota/private mode errors
  }
  writeCookie(
    ATTRIBUTION_COOKIE_NAME,
    serialized,
    Math.floor(ATTRIBUTION_TTL_MS / 1000),
  );
  return next;
}

export function inferLeadSourceFromAttribution(
  attribution?: AttributionPayload | null,
): InferredLeadSource {
  const touch = attribution?.lastTouch || attribution?.firstTouch;
  if (!touch) return "organic";

  const src = (touch.utmSource || "").toLowerCase();
  if (
    touch.fbclid ||
    src.includes("facebook") ||
    src.includes("fb") ||
    src.includes("instagram") ||
    src.includes("meta")
  ) {
    return "facebook_ads";
  }
  if (touch.gclid || src.includes("google") || src.includes("adwords")) {
    return "google_ads";
  }
  if (touch.ttclid || src.includes("tiktok")) {
    return "tiktok_ads";
  }
  if (src.includes("zalo")) {
    return "zalo";
  }
  if (src || touch.utmCampaign || touch.referrer) {
    return "other";
  }
  return "organic";
}

export function formatAttributionSourceLabel(
  attribution?: AttributionPayload | null,
): string {
  const touch = attribution?.lastTouch || attribution?.firstTouch;
  if (!touch) return "Organic · /";

  const sourceParts: string[] = [];
  if (touch.utmSource) sourceParts.push(touch.utmSource);
  else if (touch.fbclid) sourceParts.push("facebook");
  else if (touch.gclid) sourceParts.push("google");
  else if (touch.ttclid) sourceParts.push("tiktok");
  else if (touch.referrer) {
    try {
      sourceParts.push(new URL(touch.referrer).hostname);
    } catch {
      sourceParts.push("referral");
    }
  } else {
    sourceParts.push("Organic");
  }

  if (touch.utmCampaign) {
    sourceParts.push(touch.utmCampaign);
  }

  const landing = touch.landingPath || "/";
  return `${sourceParts.join(" / ")} · Trang đích: ${landing}`;
}
