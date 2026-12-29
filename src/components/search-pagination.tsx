"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  buildDistrictLandingHref,
  buildSearchHref,
  parseDistrictParam,
  type SearchViewMode,
} from "@/lib/districts";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { localizeHref } from "@/lib/i18n-routes";

type SearchPaginationProps = {
  currentPage: number;
  totalPages: number;
  nextCursor: string | null;
  prevAnchor?: string | null;
  query: string;
  district: string;
  category?: string;
  price: string;
  roomType: string;
  available?: string;
  tags?: string;
  sort: string;
  view?: SearchViewMode;
  basePath?: string;
  placement?: "top" | "bottom";
};

const buildHref = ({
  query,
  district,
  category,
  price,
  roomType,
  available,
  tags,
  sort,
  view,
  page,
  cursor,
  before,
  basePath,
}: {
  query: string;
  district: string;
  category?: string;
  price: string;
  roomType: string;
  available?: string;
  tags?: string;
  sort: string;
  view?: SearchViewMode;
  page: number;
  cursor?: string | null;
  before?: string | null;
  basePath?: string;
}) => {
  if (basePath) {
    return buildDistrictLandingHref(basePath.replace(/^\//, ""), {
      sort,
      page,
      cursor,
      before,
    });
  }
  return buildSearchHref({
    query,
    category,
    districts: parseDistrictParam(district),
    price,
    roomType,
    available: available || undefined,
    tags: tags || undefined,
    sort,
    view,
    page,
    cursor,
    before,
  });
};

/**
 * Cửa sổ tối đa 5 trang quanh trang hiện tại và KHÔNG hiển thị nút nhảy thẳng trang cuối
 * để tránh Firestore phải quét hàng nghìn bản ghi khi người dùng bấm nhảy sang trang 300+.
 */
function getVisiblePageTokens(
  current: number,
  total: number,
): Array<number | "ellipsis-left"> {
  const WINDOW = 5;
  if (total <= WINDOW) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const start = Math.max(1, Math.min(current - 2, total - WINDOW + 1));
  const end = Math.min(total, start + WINDOW - 1);
  const tokens: Array<number | "ellipsis-left"> = [];

  if (start > 1) {
    tokens.push(1);
    if (start > 2) tokens.push("ellipsis-left");
  }
  for (let p = start; p <= end; p += 1) tokens.push(p);
  return tokens;
}

export default function SearchPagination({
  currentPage,
  totalPages,
  nextCursor,
  prevAnchor,
  query,
  district,
  category,
  price,
  roomType,
  available,
  tags,
  sort,
  view,
  basePath,
  placement = "bottom",
}: SearchPaginationProps) {
  const router = useRouter();
  const { locale } = useLocaleCurrency();
  const [isPending, startTransition] = useTransition();
  const [pendingPage, setPendingPage] = useState<number | null>(null);

  useEffect(() => {
    setPendingPage(null);
  }, [currentPage]);

  const shared = useMemo(
    () => ({
      query,
      district,
      category,
      price,
      roomType,
      available,
      tags,
      sort,
      view,
      basePath,
    }),
    [
      query,
      district,
      category,
      price,
      roomType,
      available,
      tags,
      sort,
      view,
      basePath,
    ],
  );

  const pageHref = (targetPage: number) => {
    const rawHref =
      targetPage === currentPage + 1
        ? buildHref({ ...shared, page: targetPage, cursor: nextCursor })
        : targetPage === currentPage - 1 && targetPage > 1
          ? buildHref({ ...shared, page: targetPage, before: prevAnchor })
          : buildHref({ ...shared, page: targetPage });
    return localizeHref(rawHref, locale);
  };

  if (totalPages <= 1) return null;

  const activePage = pendingPage ?? currentPage;
  const tokens = getVisiblePageTokens(activePage, totalPages);

  const navigateTo = (targetPage: number) => {
    if (targetPage < 1 || targetPage > totalPages || targetPage === currentPage) {
      return;
    }
    const href = pageHref(targetPage);
    setPendingPage(targetPage);
    startTransition(() => {
      router.push(href, { scroll: true });
    });
  };

  return (
    <nav
      aria-label={
        locale === "en"
          ? "Search results pagination"
          : "Phân trang kết quả tìm kiếm"
      }
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 overflow-x-hidden",
        placement === "top"
          ? "mb-4 rounded-2xl border border-stone-200/75 bg-[#f8f6f1] px-3 py-2"
          : "mt-8 border-t border-stone-100 pt-6 justify-center sm:justify-between",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={currentPage <= 1 || isPending}
          onClick={() => navigateTo(currentPage - 1)}
          aria-label={locale === "en" ? "Previous page" : "Trang trước"}
          className={cn(
            "inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full border text-sm font-semibold transition-all active:scale-95",
            currentPage <= 1
              ? "cursor-not-allowed border-stone-200/70 bg-stone-100 text-stone-300"
              : "border-stone-200 bg-white text-stone-700 shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-stone-400 hover:bg-stone-50 hover:text-stone-950",
          )}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        {tokens.map((tok) => {
          if (typeof tok !== "number") {
            return (
              <span
                key={tok}
                className="inline-flex h-10 sm:h-9 w-7 select-none items-center justify-center text-sm font-semibold text-stone-400"
              >
                …
              </span>
            );
          }
          const isActive = tok === activePage;
          const isLoadingThis = isPending && pendingPage === tok;
          return (
            <button
              key={tok}
              type="button"
              onClick={() => navigateTo(tok)}
              onMouseEnter={() => router.prefetch(pageHref(tok))}
              aria-current={isActive ? "page" : undefined}
              disabled={isPending && !isActive}
              className={cn(
                "inline-flex h-10 min-w-[2.5rem] sm:h-9 sm:min-w-[2.25rem] items-center justify-center rounded-full border px-2.5 text-sm font-bold tabular-nums transition-all active:scale-95",
                isActive
                  ? "border-[#1B3A2F] bg-[#1B3A2F] text-white shadow-[0_3px_10px_rgba(27,58,47,0.28)]"
                  : "border-stone-200 bg-white text-stone-800 shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-stone-400 hover:bg-stone-50",
              )}
            >
              {isLoadingThis ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                tok
              )}
            </button>
          );
        })}

        <button
          type="button"
          disabled={currentPage >= totalPages || isPending}
          onClick={() => navigateTo(currentPage + 1)}
          aria-label={locale === "en" ? "Next page" : "Trang sau"}
          className={cn(
            "inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full border text-sm font-semibold transition-all active:scale-95",
            currentPage >= totalPages
              ? "cursor-not-allowed border-stone-200/70 bg-stone-100 text-stone-300"
              : "border-stone-200 bg-white text-stone-700 shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-stone-400 hover:bg-stone-50 hover:text-stone-950",
          )}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className="hidden items-center gap-2 text-xs font-medium text-stone-500 sm:flex">
        {isPending && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1B3A2F]" />}
        <span className="rounded-full border border-stone-200 bg-white px-3 py-1.5 font-semibold text-stone-700 tabular-nums">
          {locale === "en"
            ? `Page ${activePage} of ${totalPages}`
            : `Trang ${activePage} / ${totalPages}`}
        </span>
      </div>
    </nav>
  );
}
