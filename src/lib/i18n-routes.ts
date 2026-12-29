import { parseApartmentPublicNumberFromSlug } from "./apartment-url";
import { ADMIN_PATH } from "./constants";
import { DISTRICT_LANDINGS } from "./districts";
import type { Locale } from "./i18n";

export type RouteLocaleClass = "en" | "vi_seo" | "unlocalized";

export const VALID_PUBLIC_SEARCH_FILTER_KEYS = [
  "query",
  "q",
  "district",
  "category",
  "price",
  "roomType",
  "available",
  "tags",
  "sort",
  "view",
  "page",
] as const;

const DISTRICT_SLUGS = new Set(DISTRICT_LANDINGS.map((d) => d.slug));

const STATIC_VI_TO_EN: Record<string, string> = {
  "/": "/en",
  "/tim-kiem": "/en/search",
  "/about": "/en/about",
  "/faq": "/en/faq",
  "/cam-nang": "/en/guide",
  "/cong-cu/tinh-chi-phi-thue-nha": "/en/tools/rent-cost-calculator",
  "/chinh-sach-bao-mat": "/en/privacy",
  "/dieu-khoan-dich-vu": "/en/terms",
};

const STATIC_EN_TO_VI: Record<string, string> = Object.fromEntries(
  Object.entries(STATIC_VI_TO_EN).map(([vi, en]) => [en, vi]),
);

const UNLOCALIZED_PREFIXES = [
  "/ban-do",
  "/favorites",
  "/gio-xem-nha",
  "/so-sanh",
  "/de-xuat",
  "/profile",
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/partner-register",
  "/ctv-register",
  "/submit-apartment",
  "/huong-dan-cong-viec",
  "/thanh-toan",
  "/admin",
  "/api",
  ...(ADMIN_PATH && ADMIN_PATH !== "admin" ? [`/${ADMIN_PATH}`] : []),
];

function stripQueryAndHash(rawPath: string): string {
  const qIdx = rawPath.indexOf("?");
  const hIdx = rawPath.indexOf("#");
  let end = rawPath.length;
  if (qIdx >= 0 && qIdx < end) end = qIdx;
  if (hIdx >= 0 && hIdx < end) end = hIdx;
  return rawPath.slice(0, end);
}

function normalizePathname(pathname: string): string {
  const clean = stripQueryAndHash(String(pathname || "").trim());
  if (!clean || clean === "/") return "/";
  const withLeading = clean.startsWith("/") ? clean : `/${clean}`;
  return withLeading.replace(/\/+$/, "") || "/";
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function isUnlocalizedPath(pathname: string): boolean {
  return UNLOCALIZED_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix));
}

function splitHrefParts(href: string): {
  pathname: string;
  search: string;
  hash: string;
} {
  const hIdx = href.indexOf("#");
  const hash = hIdx >= 0 ? href.slice(hIdx) : "";
  const withoutHash = hIdx >= 0 ? href.slice(0, hIdx) : href;
  const qIdx = withoutHash.indexOf("?");
  const search = qIdx >= 0 ? withoutHash.slice(qIdx) : "";
  const rawPath = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  return {
    pathname: normalizePathname(rawPath),
    search,
    hash,
  };
}

function isExternalOrSpecialHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("#")) return true;
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return true;
  if (/^(?:https?:|mailto:|tel:|javascript:|data:|blob:)/i.test(trimmed)) {
    return true;
  }
  return !trimmed.startsWith("/");
}

function mapViSeoPathnameToEn(pathname: string): string | null {
  if (pathname in STATIC_VI_TO_EN) {
    return STATIC_VI_TO_EN[pathname];
  }

  const singleSegment = pathname.startsWith("/") ? pathname.slice(1) : pathname;
  if (!singleSegment.includes("/") && DISTRICT_SLUGS.has(singleSegment)) {
    return `/en/${singleSegment}`;
  }

  if (pathname.startsWith("/tim-kiem/")) {
    const seg = pathname.slice("/tim-kiem/".length);
    if (seg && !seg.includes("/") && DISTRICT_SLUGS.has(seg)) {
      return `/en/${seg}`;
    }
  }

  if (pathname.startsWith("/can-ho/")) {
    const slug = pathname.slice("/can-ho/".length);
    if (slug) return `/en/apartments/${slug}`;
  }

  if (pathname === "/apartments") {
    return "/en/search";
  }

  if (pathname.startsWith("/apartments/")) {
    const id = pathname.slice("/apartments/".length);
    if (id) return `/en/apartments/${id}`;
  }

  return null;
}

function mapEnPathnameToVi(pathname: string): string | null {
  if (pathname in STATIC_EN_TO_VI) {
    return STATIC_EN_TO_VI[pathname];
  }

  if (pathname.startsWith("/en/apartments/")) {
    const slugOrId = pathname.slice("/en/apartments/".length);
    if (!slugOrId) return "/tim-kiem";
    return parseApartmentPublicNumberFromSlug(slugOrId) !== null
      ? `/can-ho/${slugOrId}`
      : `/apartments/${slugOrId}`;
  }

  if (pathname === "/en/apartments") {
    return "/tim-kiem";
  }

  if (pathname.startsWith("/en/")) {
    const seg = pathname.slice("/en/".length);
    if (seg && !seg.includes("/") && DISTRICT_SLUGS.has(seg)) {
      return `/${seg}`;
    }
  }

  return null;
}

function isSearchLikePath(pathname: string): boolean {
  if (pathname === "/tim-kiem" || pathname === "/en/search") return true;
  if (pathname === "/apartments" || pathname === "/en/apartments") return true;
  if (pathname.startsWith("/tim-kiem/")) {
    const seg = pathname.slice("/tim-kiem/".length);
    return DISTRICT_SLUGS.has(seg);
  }
  if (pathname.startsWith("/en/")) {
    const seg = pathname.slice("/en/".length);
    return DISTRICT_SLUGS.has(seg);
  }
  const single = pathname.startsWith("/") ? pathname.slice(1) : pathname;
  return !single.includes("/") && DISTRICT_SLUGS.has(single);
}

function toSearchParams(
  searchParams?:
    | URLSearchParams
    | string
    | Record<string, string | string[] | undefined>
    | null,
): URLSearchParams {
  if (!searchParams) return new URLSearchParams();
  if (searchParams instanceof URLSearchParams) {
    return new URLSearchParams(searchParams.toString());
  }
  if (typeof searchParams === "string") {
    const clean = searchParams.startsWith("?")
      ? searchParams.slice(1)
      : searchParams;
    return new URLSearchParams(clean);
  }
  const out = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === "string") {
      out.set(key, value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string") out.append(key, item);
      }
    }
  }
  return out;
}

function pickValidSearchQueryString(params: URLSearchParams): string {
  const filtered = new URLSearchParams();
  for (const key of VALID_PUBLIC_SEARCH_FILTER_KEYS) {
    const values = params
      .getAll(key)
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
    if (values.length === 0) continue;
    if (key === "page") {
      const pageNum = Number(values[0]);
      if (Number.isFinite(pageNum) && pageNum >= 1) {
        if (pageNum > 1) filtered.set("page", String(Math.floor(pageNum)));
      }
      continue;
    }
    for (const val of values) {
      filtered.append(key, val);
    }
  }
  return filtered.toString();
}

export function classifyRouteLocale(pathname: string): RouteLocaleClass {
  const norm = normalizePathname(pathname);
  if (norm === "/en" || norm.startsWith("/en/")) {
    return "en";
  }
  if (isUnlocalizedPath(norm)) {
    return "unlocalized";
  }
  if (
    norm === "/" ||
    matchesPrefix(norm, "/tim-kiem") ||
    matchesPrefix(norm, "/can-ho") ||
    matchesPrefix(norm, "/apartments") ||
    matchesPrefix(norm, "/can-ho-ngan-han") ||
    norm === "/about" ||
    norm === "/faq" ||
    norm === "/cam-nang" ||
    matchesPrefix(norm, "/cong-cu") ||
    norm === "/chinh-sach-bao-mat" ||
    norm === "/dieu-khoan-dich-vu"
  ) {
    return "vi_seo";
  }
  const single = norm.slice(1);
  if (!single.includes("/") && DISTRICT_SLUGS.has(single)) {
    return "vi_seo";
  }
  return "unlocalized";
}

export function localizeHref(href: string, locale: Locale): string {
  if (!href || typeof href !== "string") return href || "/";
  if (isExternalOrSpecialHref(href)) return href;

  const { pathname, search, hash } = splitHrefParts(href);

  if (locale !== "en") {
    return href;
  }

  if (pathname === "/en" || pathname.startsWith("/en/")) {
    return `${pathname}${search}${hash}`;
  }

  if (isUnlocalizedPath(pathname)) {
    return `${pathname}${search}${hash}`;
  }

  const mappedEn = mapViSeoPathnameToEn(pathname);
  if (mappedEn) {
    return `${mappedEn}${search}${hash}`;
  }

  return `${pathname}${search}${hash}`;
}

export function mapPathToLocale(
  pathname: string,
  targetLocale: Locale,
  searchParams?:
    | URLSearchParams
    | string
    | Record<string, string | string[] | undefined>
    | null,
): string {
  const raw = String(pathname || "/").trim() || "/";
  if (isExternalOrSpecialHref(raw)) {
    return targetLocale === "en" ? "/en" : "/";
  }
  const qIdx = raw.indexOf("?");
  const inlineSearch = qIdx >= 0 ? raw.slice(qIdx + 1) : "";
  const norm = normalizePathname(raw);

  const effectiveParams =
    searchParams !== undefined && searchParams !== null
      ? toSearchParams(searchParams)
      : toSearchParams(inlineSearch);

  let targetPath = norm;
  if (targetLocale === "en") {
    if (norm === "/en" || norm.startsWith("/en/")) {
      targetPath = norm;
    } else if (!isUnlocalizedPath(norm)) {
      targetPath = mapViSeoPathnameToEn(norm) ?? norm;
    }
  } else {
    if (norm === "/en" || norm.startsWith("/en/")) {
      targetPath = mapEnPathnameToVi(norm) ?? "/";
    } else {
      targetPath = norm;
    }
  }

  if (isSearchLikePath(norm) || isSearchLikePath(targetPath)) {
    const qs = pickValidSearchQueryString(effectiveParams);
    return qs ? `${targetPath}?${qs}` : targetPath;
  }

  return targetPath;
}
