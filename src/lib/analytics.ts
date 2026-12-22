export type AnalyticsEventName =
  | "view_apartment"
  | "click_zalo"
  | "click_call"
  | "click_messenger"
  | "add_to_viewing_cart"
  | "generate_lead"
  | "save_listing";

export interface AnalyticsEventParams {
  event_id?: string;
  apartment_id?: string;
  public_number?: number;
  district?: string;
  price?: number;
  placement?: string;
  cart_size?: number;
  lead_type?: string;
}

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
  }
}

const META_EVENT_MAP: Record<AnalyticsEventName, string> = {
  view_apartment: "ViewContent",
  click_zalo: "Contact",
  click_call: "Contact",
  click_messenger: "Contact",
  add_to_viewing_cart: "AddToCart",
  generate_lead: "Lead",
  save_listing: "AddToWishlist",
};

function generateEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function cleanEventParams(
  params: AnalyticsEventParams,
): Record<string, string | number> {
  const cleaned: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    cleaned[key] = value;
  }
  return cleaned;
}

export function trackEvent(
  name: AnalyticsEventName,
  params: AnalyticsEventParams = {},
): string {
  const eventId = params.event_id || generateEventId();
  if (typeof window === "undefined") return eventId;

  const cleaned = cleanEventParams({ ...params, event_id: eventId });

  try {
    window.gtag?.("event", name, cleaned);
  } catch (err) {
    console.warn("GA4 trackEvent failed:", err);
  }

  try {
    const fbEvent = META_EVENT_MAP[name];
    const fbParams: Record<string, string | number> = {
      ...(cleaned.apartment_id ? { content_ids: String(cleaned.apartment_id) } : {}),
      ...(cleaned.district ? { content_category: String(cleaned.district) } : {}),
      ...(typeof cleaned.price === "number"
        ? { value: cleaned.price, currency: "VND" }
        : {}),
      ...(cleaned.lead_type ? { lead_type: String(cleaned.lead_type) } : {}),
      ...(cleaned.placement ? { placement: String(cleaned.placement) } : {}),
    };
    window.fbq?.("track", fbEvent, fbParams, { eventID: eventId });
  } catch (err) {
    console.warn("Meta Pixel trackEvent failed:", err);
  }

  return eventId;
}
