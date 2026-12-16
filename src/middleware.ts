import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/** Query params that belong on /tim-kiem — keep `/` fully static for ISR/CDN. */
const SEARCH_KEYS = [
  "query",
  "q",
  "category",
  "district",
  "price",
  "roomType",
  "available",
  "tags",
  "sort",
  "page",
  "cursor",
  "before",
] as const;

export function middleware(request: NextRequest) {
  const rawHost = (
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    ""
  )
    .split(",")[0]
    ?.trim()
    .toLowerCase()
    .split(":")[0];

  if (rawHost === "www.hanoiresidences.site") {
    const target = new URL(
      `${request.nextUrl.pathname}${request.nextUrl.search}`,
      "https://hanoiresidences.site",
    );
    return NextResponse.redirect(target, 301);
  }

  if (request.nextUrl.pathname !== "/") {
    return NextResponse.next();
  }

  const { searchParams } = request.nextUrl;
  const hasSearchIntent = SEARCH_KEYS.some((key) => searchParams.has(key));
  if (!hasSearchIntent) {
    return NextResponse.next();
  }

  const url = request.nextUrl.clone();
  url.pathname = "/tim-kiem";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/((?!api/|_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|webp|svg|ico|xml|txt|json|js|css|woff|woff2)$).*)",
  ],
};
