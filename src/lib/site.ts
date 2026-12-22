const siteName =
  process.env.NEXT_PUBLIC_SITE_NAME?.trim() || "Hanoi Residences";
const sitePhone =
  process.env.NEXT_PUBLIC_SITE_PHONE?.trim() || "+84812442111";
const sitePhoneDisplay =
  process.env.NEXT_PUBLIC_SITE_PHONE_DISPLAY?.trim() || "081.2442.111";
const siteBaseUrl = (
  process.env.NEXT_PUBLIC_BASE_URL?.trim() || "https://hanoiresidences.site"
).replace(/\/+$/, "");

const hasCustomSiteBrand = Boolean(process.env.NEXT_PUBLIC_SITE_NAME?.trim());

const sameAsLinks = [
  process.env.NEXT_PUBLIC_SITE_FACEBOOK_URL?.trim() ||
    (hasCustomSiteBrand ? "" : "https://www.facebook.com/quangluxury.9999/"),
  process.env.NEXT_PUBLIC_SITE_INSTAGRAM_URL?.trim() ||
    (hasCustomSiteBrand ? "" : "https://www.instagram.com/qquangquee/"),
  process.env.NEXT_PUBLIC_SITE_ZALO_URL?.trim() ||
    (hasCustomSiteBrand
      ? `https://zalo.me/${sitePhoneDisplay.replace(/\D/g, "")}`
      : "https://zalo.me/0812442111"),
].filter(Boolean);

export const SITE = {
  name: siteName,
  legalName: process.env.NEXT_PUBLIC_SITE_LEGAL_NAME?.trim() || siteName,
  url: siteBaseUrl,
  locale: "vi_VN",
  language: "vi-VN",
  description:
    process.env.NEXT_PUBLIC_SITE_DESCRIPTION?.trim() ||
    "Hanoi Residences (Hanoi Residence) — Nền tảng cho thuê căn hộ cao cấp, căn hộ dịch vụ và chung cư tại Hà Nội, phục vụ khách Việt Nam và chuyên gia nước ngoài.",
  telephone: sitePhone,
  telephoneDisplay: sitePhoneDisplay,
  email:
    process.env.NEXT_PUBLIC_SITE_EMAIL?.trim() ||
    (hasCustomSiteBrand ? "" : "quangluxury6886@gmail.com"),
  founderName:
    process.env.NEXT_PUBLIC_SITE_FOUNDER_NAME?.trim() ||
    (hasCustomSiteBrand ? siteName : "Nguyễn Đức Quang"),
  founderJobTitle:
    process.env.NEXT_PUBLIC_SITE_FOUNDER_TITLE?.trim() || "Chuyên viên tư vấn",
  streetAddress:
    process.env.NEXT_PUBLIC_SITE_ADDRESS?.trim() ||
    (hasCustomSiteBrand ? "Hà Nội" : "173B Trường Chinh"),
  addressLocality:
    process.env.NEXT_PUBLIC_SITE_DISTRICT?.trim() || "Đống Đa",
  addressRegion: "Hà Nội",
  addressCountry: "VN",
  googleMapsReviewUrl:
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_REVIEW_URL?.trim() ||
    "https://www.google.com/maps/search/?api=1&query=Hanoi+Residences+173B+Truong+Chinh+Ha+Noi",
  geo: {
    latitude: 21.0015,
    longitude: 105.8317,
  },
  openingHours: {
    opens: "08:00",
    closes: "22:00",
  },
  priceRange: "5,000,000 VND - 50,000,000 VND",
  areaServed: [
    "Tây Hồ, Hà Nội",
    "Ba Đình, Hà Nội",
    "Hoàn Kiếm, Hà Nội",
    "Cầu Giấy, Hà Nội",
    "Đống Đa, Hà Nội",
    "Hai Bà Trưng, Hà Nội",
    "Thanh Xuân, Hà Nội",
    "Hoàng Mai, Hà Nội",
    "Long Biên, Hà Nội",
    "Nam Từ Liêm, Hà Nội",
    "Bắc Từ Liêm, Hà Nội",
    "Hà Đông, Hà Nội",
  ],
  sameAs: sameAsLinks,
  ogImage: "/images/hero-bg.webp",
} as const;

export const SITE_PATHS = {
  home: "/",
  search: "/tim-kiem",
  shortTerm: "/can-ho-ngan-han",
  about: "/about",
  faq: "/faq",
  privacy: "/chinh-sach-bao-mat",
  terms: "/dieu-khoan-dich-vu",
  partnerRegister: "/partner-register",
  llms: "/llms.txt",
  llmsFull: "/llms-full.txt",
} as const;

export function absoluteUrl(path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${SITE.url}${normalized === "/" ? "" : normalized}`;
}

const DEFAULT_PUBLIC_SITE_URL = "https://hanoiresidences.site";
const SAFE_PUBLIC_HOST_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

function extractHostname(rawHost: string): string {
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    const close = trimmed.indexOf("]");
    return close > 1 ? trimmed.slice(1, close) : trimmed;
  }
  return trimmed.split(":")[0] || "";
}

export function isInternalHost(rawHost?: string | null): boolean {
  const host = extractHostname(String(rawHost || ""));
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::" ||
    host === "::1" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) {
    return true;
  }
  const m172 = /^172\.(\d{1,3})\./.exec(host);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

/**
 * Lấy public origin đáng tin cậy từ request (ưu tiên `x-forwarded-host` / `host` công khai).
 * Tránh lỗi `new URL(request.url).origin` trả về `http://0.0.0.0:8080` hoặc `http://localhost:...`
 * khi chạy Next.js trong container (Cloud Run / Firebase App Hosting / reverse proxy).
 */
export function getPublicOriginFromRequest(request?: {
  url?: string;
  headers?: { get(name: string): string | null };
}): string {
  const candidates: string[] = [];
  const forwardedHost = request?.headers?.get("x-forwarded-host");
  if (forwardedHost) {
    const first = forwardedHost.split(",")[0]?.trim();
    if (first) candidates.push(first);
  }
  const hostHeader = request?.headers?.get("host")?.trim();
  if (hostHeader) candidates.push(hostHeader);

  if (request?.url) {
    try {
      const parsed = new URL(request.url);
      if (parsed.host) candidates.push(parsed.host);
    } catch {
      // ignore invalid url
    }
  }

  const forwardedProto = request?.headers
    ?.get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const proto =
    forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : "https";

  for (const candidate of candidates) {
    if (SAFE_PUBLIC_HOST_RE.test(candidate) && !isInternalHost(candidate)) {
      return `${proto}://${candidate}`;
    }
  }

  try {
    const fallback = new URL(SITE.url);
    if (!isInternalHost(fallback.host)) {
      return SITE.url;
    }
  } catch {
    // ignore
  }
  return DEFAULT_PUBLIC_SITE_URL;
}

/**
 * Chuẩn hóa link "Xem chi tiết" căn hộ trong lịch hẹn thành path tương đối cùng domain
 * (VD: `/apartments/abc123`), tự sửa luôn các lịch cũ đã lưu `http://0.0.0.0:...` hoặc `http://localhost:...`.
 */
export function resolveBookingApartmentHref(
  apartmentLink?: string | null,
  apartmentId?: string | null,
): string {
  const rawLink = String(apartmentLink || "").trim();
  const rawId = String(apartmentId || "").trim();

  if (rawLink) {
    if (rawLink.startsWith("/") && !rawLink.startsWith("//")) {
      return rawLink;
    }
    try {
      const parsed = new URL(rawLink);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        const relativePath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
        if (
          isInternalHost(parsed.host) ||
          parsed.pathname.startsWith("/apartments/") ||
          parsed.pathname.startsWith("/can-ho/") ||
          parsed.pathname.startsWith("/can-ho-ngan-han/")
        ) {
          if (relativePath.startsWith("/") && relativePath !== "/") {
            return relativePath;
          }
        } else {
          return parsed.toString();
        }
      }
    } catch {
      // ignore malformed URL and fall back to apartmentId
    }
  }

  if (rawId) {
    return `/apartments/${encodeURIComponent(rawId)}`;
  }

  return "";
}
