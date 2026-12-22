"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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
import { useNavProgress } from "@/components/navigation-progress";
import { ADMIN_PATH } from "@/lib/constants";
import { isAdmin, isAgent, isCollaborator } from "@/lib/rbac";
import { SITE_PATHS } from "@/lib/site";
import { districtFromPathname } from "@/lib/districts";
import { useEffect, useRef, useState } from "react";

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
  const router = useRouter();
  const { user, userData, loading: authLoading } = useAuth();
  const { pendingPath } = useNavProgress();
  const [mounted, setMounted] = useState(false);
  const [optimisticNavId, setOptimisticNavId] = useState<NavId | null>(null);
  const [isStretching, setIsStretching] = useState(false);
  const stretchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isStaffRole =
    isAdmin(userData?.role) ||
    isCollaborator(userData?.role) ||
    isAgent(userData?.role);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (stretchTimerRef.current) clearTimeout(stretchTimerRef.current);
    };
  }, []);

  // Đồng bộ lại trạng thái active ngay khi route thật hoàn tất điều hướng
  useEffect(() => {
    setOptimisticNavId(null);
  }, [pathname]);

  const authReady = mounted && !authLoading;

  useEffect(() => {
    [
      SITE_PATHS.home,
      SITE_PATHS.search,
      "/favorites",
      "/profile",
      "/profile/bookings",
      "/login",
    ].forEach((href) => {
      try {
        router.prefetch(href);
      } catch {
        /* prefetch is best-effort */
      }
    });
  }, [router]);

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

  if (pathname.startsWith(`/${ADMIN_PATH}`)) return null;

  const targetPath = pendingPath || pathname;
  const activeNavId: NavId | null =
    optimisticNavId ??
    navItems.find((item) => isNavActive(item.id, targetPath))?.id ??
    null;

  const activeNavIndex = activeNavId
    ? navItems.findIndex((item) => item.id === activeNavId)
    : -1;

  const triggerLiquidTransition = (id: NavId) => {
    if (id !== activeNavId) {
      setIsStretching(true);
      if (stretchTimerRef.current) clearTimeout(stretchTimerRef.current);
      stretchTimerRef.current = setTimeout(() => {
        setIsStretching(false);
      }, 260);
    }
    setOptimisticNavId(id);
  };

  return (
    <nav
      aria-label="Điều hướng nhanh trên di động"
      className={cn(
        "pointer-events-none fixed inset-x-0 z-[65] flex justify-center px-4 md:hidden",
        isApartmentDetails
          ? "bottom-[calc(0.625rem+var(--safe-bottom))]"
          : "bottom-[calc(1rem+var(--safe-bottom))]",
      )}
    >
      <div className="pointer-events-auto relative flex h-[58px] w-full max-w-[332px] items-center rounded-full border border-white/10 bg-[#1A2E26]/95 p-1.5 shadow-[0_14px_34px_rgba(12,24,19,0.42)] backdrop-blur-md">
        {/* Gooey / liquid sliding golden orb indicator (GPU-accelerated) */}
        {activeNavIndex >= 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-1.5"
          >
            {/* Trailing liquid stretch layer */}
            <div
              className="absolute inset-y-0 left-0 w-1/5 transition-transform duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none"
              style={{
                transform: `translate3d(${activeNavIndex * 100}%, 0, 0)`,
              }}
            >
              <div
                className={cn(
                  "mx-auto h-full w-[46px] rounded-full bg-[#CDA533]/40 blur-[5px] transition-transform duration-200 ease-out motion-reduce:transition-none",
                  isStretching ? "scale-x-[1.45] scale-y-[0.78]" : "scale-100",
                )}
              />
            </div>

            {/* Primary glowing gold orb */}
            <div
              className="relative h-full w-1/5 transition-transform duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none"
              style={{
                transform: `translate3d(${activeNavIndex * 100}%, 0, 0)`,
              }}
            >
              <div
                className={cn(
                  "mx-auto h-full w-[46px] rounded-full bg-gradient-to-br from-[#E5C158] via-[#CDA533] to-[#B08A22] shadow-[0_0_16px_rgba(205,165,51,0.55)] transition-transform duration-200 ease-out motion-reduce:transition-none",
                  isStretching ? "scale-x-[1.24] scale-y-[0.86]" : "scale-100",
                )}
              />
            </div>
          </div>
        )}

        {navItems.map((item) => {
          const targetHref = !authReady
            ? item.href
            : user && item.loggedInHref
              ? item.loggedInHref
              : !user && item.guestHref
                ? item.guestHref
                : item.href;

          const label = !authReady
            ? item.label
            : item.id === "account"
              ? user
                ? "Tài khoản"
                : "Đăng nhập"
              : item.id === "schedule"
                ? user && isStaffRole
                  ? "Lịch dẫn khách"
                  : "Lịch xem nhà"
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
              prefetch
              suppressHydrationWarning
              aria-current={isNavActive(item.id, pathname) ? "page" : undefined}
              aria-busy={isPending || undefined}
              aria-label={label}
              title={label}
              onPointerDown={() => triggerLiquidTransition(item.id)}
              onClick={() => triggerLiquidTransition(item.id)}
              className={cn(
                "relative z-10 flex h-full min-h-[44px] min-w-[44px] flex-1 items-center justify-center rounded-full",
                "transition-colors duration-200 motion-reduce:transition-none",
                isHighlighted
                  ? "text-[#1A2E26]"
                  : "text-white/65 hover:text-white/95 active:text-white",
              )}
            >
              <span
                className={cn(
                  "flex items-center justify-center transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:transform-none",
                  isHighlighted ? "scale-[1.06]" : "scale-100",
                )}
              >
                {isPending ? (
                  <Loader2
                    className="h-[21px] w-[21px] animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <item.icon
                    className="h-[21px] w-[21px]"
                    strokeWidth={isHighlighted ? 2.4 : 1.9}
                    fill={
                      isHighlighted && item.id === "favorites"
                        ? "currentColor"
                        : "none"
                    }
                    aria-hidden="true"
                  />
                )}
              </span>
              <span suppressHydrationWarning className="sr-only">
                {label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
