import type { Locale } from "./i18n";
import { maskPublicAddressInText } from "./seo-content-cleaner";
import { SITE } from "./site";

export interface ApartmentUrlInput {
  id?: string | null;
  title?: string | null;
  district?: string | null;
  address?: string | null;
  publicNumber?: number | null;
  publicCode?: string | null;
}

const PUBLIC_CODE_RE = /^hr-(\d+)$/i;
const SLUG_PUBLIC_NUMBER_RE = /(?:^|-)hr-(\d+)$/i;
const DEFAULT_MAX_SLUG_LENGTH = 72;

export function resolvePublicNumber(
  input: Pick<ApartmentUrlInput, "publicNumber" | "publicCode">,
): number | null {
  if (
    typeof input.publicNumber === "number" &&
    Number.isSafeInteger(input.publicNumber) &&
    input.publicNumber > 0
  ) {
    return input.publicNumber;
  }

  if (typeof input.publicCode === "string") {
    const match = input.publicCode.trim().match(PUBLIC_CODE_RE);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        return parsed;
      }
    }
  }

  return null;
}

export function slugifyApartmentTitle(
  input: string,
  maxLength = DEFAULT_MAX_SLUG_LENGTH,
): string {
  const normalized = String(input || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!normalized) return "can-ho";
  if (normalized.length <= maxLength) return normalized;

  const sliced = normalized.slice(0, maxLength);
  const lastDash = sliced.lastIndexOf("-");
  const trimmed =
    lastDash >= 16 ? sliced.slice(0, lastDash) : sliced.replace(/-+$/g, "");
  return trimmed || "can-ho";
}

export function buildApartmentSlug(apt: ApartmentUrlInput): string | null {
  const publicNumber = resolvePublicNumber(apt);
  if (!publicNumber) return null;

  const maskedTitle = maskPublicAddressInText(
    apt.title || "",
    apt.district || undefined,
    apt.address || undefined,
  );
  const baseText =
    maskedTitle.trim() ||
    (apt.district?.trim() ? `can ho ${apt.district.trim()}` : "can ho");

  const titleSlug = slugifyApartmentTitle(baseText);
  return `${titleSlug}-hr-${publicNumber}`;
}

export function buildApartmentPath(
  apt: ApartmentUrlInput,
  locale: Locale = "vi",
): string {
  const slug = buildApartmentSlug(apt);
  const id = typeof apt.id === "string" ? apt.id.trim() : "";

  if (locale === "en") {
    if (slug) return `/en/apartments/${slug}`;
    if (id) return `/en/apartments/${encodeURIComponent(id)}`;
    return "/en/search";
  }

  if (slug) return `/can-ho/${slug}`;
  if (id) return `/apartments/${encodeURIComponent(id)}`;
  return "/tim-kiem";
}

export function buildApartmentAbsoluteUrl(
  apt: ApartmentUrlInput,
  origin?: string,
  locale: Locale = "vi",
): string {
  const base = (origin || SITE.url).replace(/\/+$/, "");
  return `${base}${buildApartmentPath(apt, locale)}`;
}

export function parseApartmentPublicNumberFromSlug(slug: string): number | null {
  if (!slug || typeof slug !== "string") return null;

  let decoded = slug;
  try {
    decoded = decodeURIComponent(slug);
  } catch {
    decoded = slug;
  }

  const trimmed = decoded.trim();
  if (!trimmed) return null;

  const match = trimmed.match(SLUG_PUBLIC_NUMBER_RE);
  if (!match) return null;

  const parsed = Number.parseInt(match[1], 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return null;
  return parsed;
}
