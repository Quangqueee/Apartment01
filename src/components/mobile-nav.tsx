"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarDays,
  Heart,
  Home,
  Loader2,
  Search,
  User,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/auth-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { useNavProgress } from "@/components/navigation-progress";
import { ADMIN_PATH } from "@/lib/constants";
import { isAdmin, isAgent, isCollaborator } from "@/lib/rbac";
import { SITE_PATHS } from "@/lib/site";
import { districtFromPathname } from "@/lib/districts";
import { useEffect, useState } from "react";

type NavId = "home" | "schedule" | "search" | "favorites" | "account";

type NavItem = {
  id: NavId;
  href: string;
  loggedInHref?: string;
  guestHref?: string;
  label: string;
  icon: LucideIcon;
};

const navItems: NavItem[] = [
  { id: "home", href: SITE_PATHS.home, label: "Trang chủ", icon: Home },
  {
    id: "schedule",
    href: "/profile/bookings",
    guestHref: "/login?redirect=/profile/bookings",
    label: "Lịch xem nhà",
    icon: CalendarDays,
  },
  { id: "search", href: SITE_PATHS.search, label: "Tìm kiếm", icon: Search },
  { id: "favorites", href: "/favorites", label: "Yêu thích", icon: Heart },
  {
    id: "account",
    href: "/login",
    loggedInHref: "/profile",
    label: "Tài khoản",
    icon: User,
  },
];

function isNavActive(id: NavId, pathname: string): boolean {
  switch (id) {
    case "home":
      return pathname === "/";
    case "schedule":
      return pathname.startsWith("/profile/bookings");
    case "search":
      return (
        pathname === SITE_PATHS.search ||
        pathname.startsWith(`${SITE_PATHS.search}/`) ||
        pathname === "/apartments" ||
        pathname.startsWith("/apartments/") ||
        pathname.startsWith("/can-ho/") ||
        pathname.startsWith("/can-ho-ngan-han") ||
        Boolean(districtFromPathname(pathname))
      );
    case "favorites":
      return pathname === "/favorites" || pathname.startsWith("/favorites/");
    case "account":
      return (
        pathname === "/login" ||
        pathname === "/signup" ||
        (pathname.startsWith("/profile") &&
          !pathname.startsWith("/profile/bookings"))
      );
  }
}

export default function MobileNav() {
  const pathname = usePathname();
  const { user, userData, loading: authLoading } = useAuth();
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const { pendingPath } = useNavProgress();
  const [mounted, setMounted] = useState(false);

  const isStaffRole =
    isAdmin(userData?.role) ||
    isCollaborator(userData?.role) ||
    isAgent(userData?.role);

  useEffect(() => {
    setMounted(true);
  }, []);

  const authReady = mounted && !authLoading;

  const isApartmentDetails = /^\/(apartments|can-ho|can-ho-ngan-han)\/[^/]+/.test(
    pathname,
  );

  useEffect(() => {
    if (!isApartmentDetails) {
      document.body.removeAttribute("data-listing-page");
      document.body.removeAttribute("data-listing-nav-hidden");
      return;
    }

    document.body.setAttribute("data-listing-page", "true");
    document.body.removeAttribute("data-listing-nav-hidden");
    return () => {
      document.body.removeAttribute("data-listing-page");
      document.body.removeAttribute("data-listing-nav-hidden");
    };
  }, [isApartmentDetails]);

  if (
    pathname.startsWith(`/${ADMIN_PATH}`) ||
    pathname === "/ban-do" ||
    pathname.startsWith("/ban-do/") ||
    pathname === "/huong-dan-cong-viec" ||
    pathname.startsWith("/huong-dan-cong-viec/")
  ) {
    return null;
  }

  const targetPath = pendingPath || pathname;
  const activeNavId: NavId | null =
    navItems.find((item) => isNavActive(item.id, targetPath))?.id ?? null;

  return (
    <nav
      aria-label={
        isEn ? "Mobile quick navigation" : "Điều hướng nhanh trên di động"
      }
      className="pwa-fixed-bar fixed inset-x-0 bottom-0 z-[65] border-t border-stone-200/90 bg-white pb-[var(--safe-bottom)] shadow-[0_-2px_12px_rgba(0,0,0,0.05)] md:hidden"
    >
      <div className="flex h-[var(--mobile-nav-height)] w-full items-stretch justify-around px-1">
        {navItems.map((item) => {
          const targetHref = !authReady
            ? item.href
            : user && item.loggedInHref
              ? item.loggedInHref
              : !user && item.guestHref
                ? item.guestHref
                : item.href;

          const label = isEn
            ? item.id === "home"
              ? "Home"
              : item.id === "search"
                ? "Search"
                : item.id === "favorites"
                  ? "Saved"
                  : item.id === "schedule"
                    ? authReady && user && isStaffRole
                      ? "Tours"
                      : "Viewings"
                    : authReady && !user
                      ? "Sign in"
                      : "Account"
            : !authReady
              ? item.id === "schedule"
                ? "Lịch xem"
                : item.label
              : item.id === "account"
                ? user
                  ? "Tài khoản"
                  : "Đăng nhập"
                : item.id === "schedule"
                  ? user && isStaffRole
                    ? "Lịch dẫn"
                    : "Lịch xem"
                  : item.label;

          const isHighlighted = activeNavId === item.id;
          const isPending = Boolean(
            pendingPath &&
              isNavActive(item.id, pendingPath) &&
              !isNavActive(item.id, pathname),
          );

          return (
            <Link
              key={item.id}
              href={targetHref}
              prefetch={false}
              suppressHydrationWarning
              aria-current={isNavActive(item.id, pathname) ? "page" : undefined}
              aria-busy={isPending || undefined}
              className={cn(
                "relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 transition-colors duration-150 motion-reduce:transition-none",
                isHighlighted
                  ? "font-semibold text-[#2D4A3E]"
                  : "font-medium text-stone-500 active:text-[#2D4A3E]",
              )}
            >
              {isHighlighted && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-4 top-0 h-[2px] rounded-b-full bg-[#2D4A3E]"
                />
              )}
              {isPending ? (
                <Loader2
                  className="h-5 w-5 shrink-0 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <item.icon
                  className="h-5 w-5 shrink-0"
                  strokeWidth={isHighlighted ? 2.2 : 1.75}
                  fill={
                    isHighlighted && item.id === "favorites"
                      ? "currentColor"
                      : "none"
                  }
                  aria-hidden="true"
                />
              )}
              <span
                suppressHydrationWarning
                className="max-w-full truncate text-[10.5px] leading-tight whitespace-nowrap"
              >
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
