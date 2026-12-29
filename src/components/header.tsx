"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth as useAuthContext } from "@/context/auth-context";
import { useCompare } from "@/context/compare-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { PUBLIC_UI_COPY, type Currency, type Locale } from "@/lib/i18n";
import {
  classifyRouteLocale,
  localizeHref,
  mapPathToLocale,
} from "@/lib/i18n-routes";
import UserNav from "./user-nav";
import NotificationBell from "./notification-bell";
import DistrictNav from "./district-nav";
import {
  Menu,
  X,
  Heart,
  Home,
  Info,
  Building2,
  LogIn,
  UserPlus,
  CalendarDays,
  BookOpen,
  Building,
  Handshake,
  CircleHelp,
  LayoutGrid,
  KeyRound,
  ChevronDown,
  ChevronRight,
  Globe,
  Map,
  Scale,
  Search,
  BriefcaseBusiness,
  FileText,
  ShieldCheck,
  ClipboardList,
  ShoppingBag,
  Phone,
  type LucideIcon,
} from "lucide-react";
import { ZaloSvgIcon } from "@/components/icons/zalo-icon";
import { canAccessInternalMap } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { SITE, SITE_PATHS } from "@/lib/site";
import { ADMIN_PATH } from "@/lib/constants";
import { HOTLINE_TEL_HREF, ZALO_PHONE_NUMBER } from "@/lib/zalo-contact";
import { trackEvent } from "@/lib/analytics";
import {
  isDifferentAppRoute,
  shouldRestoreScrollAfterUnlock,
} from "@/lib/mobile-scroll-lock";

const COLLABORATOR_GUIDE_URL = "/huong-dan-cong-viec";
const HEADER_ZALO_URL = `https://zalo.me/${ZALO_PHONE_NUMBER}`;
const useSafeRouter =
  typeof useRouter === "function" ? useRouter : () => null;

function useLocaleNavigation() {
  const pathname = usePathname() || "/";
  const router = useSafeRouter();
  const { setLocale } = useLocaleCurrency();

  return useCallback(
    (nextLocale: Locale) => {
      setLocale(nextLocale);
      if (classifyRouteLocale(pathname) === "unlocalized") {
        return;
      }
      const currentSearch =
        typeof window !== "undefined" ? window.location.search : "";
      const targetUrl = mapPathToLocale(pathname, nextLocale, currentSearch);
      if (router && typeof router.push === "function") {
        router.push(targetUrl);
      } else if (typeof window !== "undefined") {
        window.location.assign(targetUrl);
      }
    },
    [pathname, router, setLocale],
  );
}

type DropdownItem = {
  label: string;
  href: string;
  description?: string;
  highlight?: boolean;
};

export function HeaderDropdown({
  label,
  items,
  variant = "default",
  align = "left",
  compactBelow2xl = false,
}: {
  label: string;
  items: DropdownItem[];
  variant?: "default" | "workspace";
  align?: "left" | "right";
  /** Chỉ hiện icon dưới 2xl để header luôn gọn 1 hàng trên laptop 1280–1366px. */
  compactBelow2xl?: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const hoverOpenedAtRef = useRef(0);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const isAnyActive = items.some((item) => pathname === item.href.split("?")[0]);

  return (
    <div
      ref={wrapRef}
      className="relative"
      onMouseEnter={() => {
        if (!open) hoverOpenedAtRef.current = Date.now();
        setOpen(true);
      }}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={label}
        onClick={() => {
          if (open && Date.now() - hoverOpenedAtRef.current < 350) {
            return;
          }
          setOpen((value) => !value);
        }}
        className={cn(
          variant === "workspace"
            ? cn(
                "inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-all whitespace-nowrap",
                compactBelow2xl && "w-8 px-0 2xl:w-auto 2xl:px-3",
                open || isAnyActive
                  ? "border-[#CDA533] bg-[#CDA533] text-[#1A2D25]"
                  : "border-[#CDA533]/70 bg-[#CDA533]/15 text-[#F1D47E] hover:border-[#CDA533] hover:bg-[#CDA533]/25",
              )
            : cn(
                "flex items-center gap-1 py-1.5 text-sm font-medium transition-colors whitespace-nowrap",
                open || isAnyActive
                  ? "font-semibold text-[#F1D47E]"
                  : "text-stone-100 hover:text-[#F1D47E]",
              ),
        )}
      >
        {variant === "workspace" && (
          <BriefcaseBusiness className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className={cn(compactBelow2xl && "hidden 2xl:inline")}>{label}</span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 transition-transform",
            open && "rotate-180",
            compactBelow2xl && "hidden 2xl:block",
          )}
        />
      </button>

      <div
        role="menu"
        className={cn(
          "absolute top-full z-50 w-64 pt-3",
          align === "right" ? "right-0" : "left-0",
          open ? "visible pointer-events-auto" : "invisible pointer-events-none",
        )}
      >
        <div
          className={cn(
            "overflow-hidden rounded-2xl border border-[#CDA533]/25 bg-[#1E332A] p-2 shadow-2xl shadow-black/35 transition-all",
            open ? "translate-y-0 opacity-100" : "-translate-y-1 opacity-0",
          )}
        >
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              role="menuitem"
              onClick={() => setOpen(false)}
              className={cn(
                "block rounded-xl px-3.5 py-2.5 text-sm transition-colors",
                item.highlight
                  ? "font-semibold text-[#F1D47E] hover:bg-[#CDA533]/15"
                  : pathname === item.href
                    ? "bg-white/10 font-semibold text-white"
                    : "text-stone-100 hover:bg-white/10 hover:text-white",
              )}
            >
              <div className="leading-snug">{item.label}</div>
              {item.description && (
                <div className="mt-0.5 text-[11px] leading-snug text-stone-300">
                  {item.description}
                </div>
              )}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}

function LocaleCurrencySwitches({
  tone = "dark",
}: {
  compact?: boolean;
  tone?: "dark" | "light";
}) {
  const { locale, currency, setCurrency } = useLocaleCurrency();
  const switchLocale = useLocaleNavigation();
  const h = PUBLIC_UI_COPY[locale].header;
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const currencyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!currencyOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!currencyRef.current?.contains(event.target as Node)) {
        setCurrencyOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCurrencyOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [currencyOpen]);

  const btnClass =
    tone === "dark"
      ? "border-white/25 bg-white/10 text-white hover:border-[#CDA533]/80 hover:bg-white/15"
      : "border-stone-300 bg-white text-[#1E332A] hover:border-[#2D4A3E]";

  return (
    <div
      className={cn(
        "relative inline-flex h-7 shrink-0 items-center rounded-full border text-[10.5px] font-bold tracking-wide sm:h-8 sm:text-[11px]",
        btnClass,
      )}
    >
      <button
        type="button"
        onClick={() => switchLocale(locale === "vi" ? "en" : "vi")}
        aria-label={`${h.language}: ${locale.toUpperCase()}`}
        title={locale === "vi" ? "Switch to English" : "Chuyển sang tiếng Việt"}
        className="inline-flex h-full items-center rounded-l-full pl-2 pr-0.5 uppercase transition-colors hover:text-[#F1D47E] sm:pl-2.5 sm:pr-1"
      >
        {locale.toUpperCase()}
      </button>
      <span aria-hidden="true" className="opacity-60">·</span>
      <div ref={currencyRef} className="relative h-full">
        <button
          type="button"
          onClick={() => setCurrencyOpen((v) => !v)}
          aria-expanded={currencyOpen}
          aria-haspopup="listbox"
          aria-label={`${h.currency}: ${currency}`}
          className="inline-flex h-full items-center gap-0.5 rounded-r-full pl-0.5 pr-1.5 transition-colors hover:text-[#F1D47E] sm:pl-1 sm:pr-2"
        >
          <span>{currency}</span>
          <ChevronDown
            className={cn(
              "h-3 w-3 opacity-80 transition-transform",
              currencyOpen && "rotate-180",
            )}
          />
        </button>

        {currencyOpen && (
          <div
            role="listbox"
            aria-label={h.currency}
            className={cn(
              "absolute right-0 top-full z-[70] mt-1.5 min-w-[84px] overflow-hidden rounded-xl border p-1 shadow-xl",
              tone === "dark"
                ? "border-[#CDA533]/30 bg-[#1E332A] text-white"
                : "border-stone-200 bg-white text-stone-800",
            )}
          >
            {(["VND", "USD"] as Currency[]).map((cur) => (
              <button
                key={cur}
                type="button"
                role="option"
                aria-selected={currency === cur}
                onClick={() => {
                  setCurrency(cur);
                  setCurrencyOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors",
                  currency === cur
                    ? "bg-[#CDA533] text-[#1A2D25]"
                    : tone === "dark"
                      ? "text-stone-100 hover:bg-white/10"
                      : "text-stone-700 hover:bg-stone-100",
                )}
              >
                <span>{cur}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function LocaleCurrencyControlGrid({
  onSelect,
}: {
  onSelect?: () => void;
}) {
  const { locale, currency, setCurrency } = useLocaleCurrency();
  const switchLocale = useLocaleNavigation();
  const h = PUBLIC_UI_COPY[locale].header;

  const localeOptions: Array<{ value: Locale; title: string; badge: string }> = [
    { value: "vi", title: "Tiếng Việt", badge: "VI" },
    { value: "en", title: "English", badge: "EN" },
  ];

  const currencyOptions: Array<{ value: Currency; title: string; symbol: string }> = [
    { value: "VND", title: "VND", symbol: "₫" },
    { value: "USD", title: "USD", symbol: "$" },
  ];

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-500">
          {h.language}
        </p>
        <div
          role="group"
          aria-label={h.language}
          className="grid grid-cols-2 gap-2"
        >
          {localeOptions.map((opt) => {
            const active = locale === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  switchLocale(opt.value);
                  onSelect?.();
                }}
                className={cn(
                  "flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-bold transition-all active:scale-[0.98]",
                  active
                    ? "border-[#2D4A3E] bg-[#2D4A3E] text-white shadow-xs"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300 hover:bg-stone-100",
                )}
              >
                <span>{opt.title}</span>
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide",
                    active
                      ? "bg-white/15 text-[#F1D47E]"
                      : "bg-stone-200/80 text-stone-600",
                  )}
                >
                  {opt.badge}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-500">
          {h.currency}
        </p>
        <div
          role="group"
          aria-label={h.currency}
          className="grid grid-cols-2 gap-2"
        >
          {currencyOptions.map((opt) => {
            const active = currency === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setCurrency(opt.value);
                  onSelect?.();
                }}
                className={cn(
                  "flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-bold transition-all active:scale-[0.98]",
                  active
                    ? "border-[#2D4A3E] bg-[#2D4A3E] text-white shadow-xs"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300 hover:bg-stone-100",
                )}
              >
                <span>{opt.title}</span>
                <span
                  className={cn(
                    "text-xs font-semibold",
                    active ? "text-[#F1D47E]" : "text-stone-500",
                  )}
                >
                  ({opt.symbol})
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function Header({ topBanner }: { topBanner?: React.ReactNode } = {}) {
  const pathname = usePathname();
  const { user, userData, favoriteIds } = useAuthContext();
  const { locale, currency } = useLocaleCurrency();
  const h = PUBLIC_UI_COPY[locale].header;
  const {
    items: compareItems,
    viewingCartItems,
    proposalItems,
  } = useCompare();
  const [mounted, setMounted] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileLocaleOpen, setIsMobileLocaleOpen] = useState(false);
  const [localePopoverPos, setLocalePopoverPos] = useState<{
    top: number;
    right: number;
  }>({ top: 72, right: 12 });
  const mobileLocaleBtnRef = useRef<HTMLButtonElement>(null);
  const navigatingFromDrawerRef = useRef(false);

  const isHomePage = pathname === "/" || pathname === "/en";
  const homeHref = localizeHref("/", locale);
  const searchHref = localizeHref(SITE_PATHS.search, locale);
  const searchMapHref = localizeHref("/tim-kiem?view=map", locale);

  const userRole = (userData?.role || "user").toLowerCase();
  const canSeeCollaboratorGuide =
    userRole === "collaborator" ||
    userRole === "agent" ||
    userRole === "admin" ||
    userRole === "director";
  const canAccessAdminPanel =
    userRole === "admin" || userRole === "director" || userRole === "agent";
  const isAdminOrDirector = userRole === "admin" || userRole === "director";
  const canViewInternalMap = canAccessInternalMap(userData);
  const savedCount = Array.isArray(favoriteIds) ? favoriteIds.length : 0;

  useEffect(() => {
    setMounted(true);
  }, []);

  const updateLocalePopoverPosition = useCallback(() => {
    const btn = mobileLocaleBtnRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const maxTop = Math.max(56, window.innerHeight - 240);
    const nextTop = Math.min(Math.max(Math.round(rect.bottom + 8), 52), maxTop);
    const nextRight = Math.max(12, Math.round(window.innerWidth - rect.right));
    setLocalePopoverPos({ top: nextTop, right: nextRight });
  }, []);

  const closeAllMobileOverlays = useCallback(() => {
    setIsMobileMenuOpen(false);
    setIsMobileLocaleOpen(false);
  }, []);

  const handleToggleMobileMenu = useCallback(() => {
    setIsMobileLocaleOpen(false);
    setIsMobileMenuOpen((prev) => !prev);
  }, []);

  const handleToggleMobileLocale = useCallback(() => {
    setIsMobileMenuOpen(false);
    setIsMobileLocaleOpen((prev) => {
      const next = !prev;
      if (next) {
        updateLocalePopoverPosition();
      }
      return next;
    });
  }, [updateLocalePopoverPosition]);

  useEffect(() => {
    closeAllMobileOverlays();
  }, [pathname, closeAllMobileOverlays]);

  // Keep mobile locale popover anchored to actual button position even with/without seasonal banner
  useEffect(() => {
    if (!isMobileLocaleOpen) return;
    updateLocalePopoverPosition();
    const onViewportChange = () => updateLocalePopoverPosition();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMobileLocaleOpen(false);
    };
    window.addEventListener("resize", onViewportChange, { passive: true });
    window.addEventListener("scroll", onViewportChange, { passive: true });
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobileLocaleOpen, updateLocalePopoverPosition]);

  // Close mobile overlays cleanly if viewport expands to desktop
  useEffect(() => {
    if (!isMobileMenuOpen && !isMobileLocaleOpen) return;
    const onResize = () => {
      if (window.innerWidth >= 1024) {
        closeAllMobileOverlays();
      }
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      window.removeEventListener("resize", onResize);
    };
  }, [isMobileMenuOpen, isMobileLocaleOpen, closeAllMobileOverlays]);

  // Lock background scroll safely on iOS WebKit while mobile menu drawer is open:
  // - In-place close (X / backdrop / Escape) restores exact scrollY.
  // - Clicking an in-app navigation link or changing routes releases cleanly without pulling the next page down.
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    navigatingFromDrawerRef.current = false;
    const lockedScrollY = window.scrollY || window.pageYOffset || 0;
    const lockedHref = `${window.location.pathname}${window.location.search}`;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyPosition = document.body.style.position;
    const prevBodyTop = document.body.style.top;
    const prevBodyLeft = document.body.style.left;
    const prevBodyRight = document.body.style.right;
    const prevBodyWidth = document.body.style.width;

    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${lockedScrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.width = "100%";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMobileMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.position = prevBodyPosition;
      document.body.style.top = prevBodyTop;
      document.body.style.left = prevBodyLeft;
      document.body.style.right = prevBodyRight;
      document.body.style.width = prevBodyWidth;
      document.removeEventListener("keydown", onKeyDown);

      const currentHref = `${window.location.pathname}${window.location.search}`;
      const wasNavigating = navigatingFromDrawerRef.current;
      navigatingFromDrawerRef.current = false;

      if (
        shouldRestoreScrollAfterUnlock({
          lockedHref,
          currentHref,
          isNavigating: wasNavigating,
        }) &&
        lockedScrollY > 0
      ) {
        window.scrollTo({
          top: lockedScrollY,
          left: 0,
          behavior: "instant" as ScrollBehavior,
        });
      }
    };
  }, [isMobileMenuOpen]);

  const workspaceMenuItems: DropdownItem[] = [
    {
      label: "Lịch hẹn xem nhà",
      href: isAdminOrDirector ? `/${ADMIN_PATH}/bookings` : "/profile/bookings",
      description: "Quản lý lịch dẫn khách",
    },
    {
      label: "Đề xuất cho khách",
      href: "/profile/proposals",
      description: "Liên kết bộ căn hộ đã tạo",
      highlight: true,
    },
    {
      label: isAdminOrDirector ? "Hoa hồng & Hợp đồng" : "Hoa hồng của tôi",
      href: isAdminOrDirector ? `/${ADMIN_PATH}/deals` : "/profile/commissions",
      description: isAdminOrDirector
        ? "Theo dõi doanh thu & tái ký"
        : "Xem giao dịch chốt & hoa hồng",
    },
    {
      label: "Tin của tôi",
      href: "/profile/apartments",
      description: "Căn hộ bạn đã đăng",
    },
    ...(canAccessAdminPanel
      ? [
          {
            label:
              userRole === "agent" ? "Khu vực dẫn khách" : "Trang quản trị",
            href: `/${ADMIN_PATH}`,
            description: "Quản lý kho căn & hệ thống",
          },
        ]
      : []),
    {
      label: "Hướng dẫn cộng tác viên",
      href: COLLABORATOR_GUIDE_URL,
      description: "Quy trình làm việc & tính phí",
    },
  ];

  const categoryPills = [
    { category: "serviced_apartment", label: h.pillServiced },
    { category: "condo", label: h.pillCondo },
    { category: "whole_house", label: h.pillHouse },
  ];

  const serviceItems: DropdownItem[] = [
    {
      label: h.officeFloor,
      href: localizeHref(`${SITE_PATHS.search}?category=office`, locale),
      description: h.officeFloorDesc,
    },
    {
      label: h.shortStay,
      href: SITE_PATHS.shortTerm,
      description: h.shortStayDesc,
    },
    { label: h.allProperties, href: searchHref },
  ];

  const helpItems: DropdownItem[] = [
    { label: h.guide, href: localizeHref("/cam-nang", locale) },
    { label: h.about, href: localizeHref(SITE_PATHS.about, locale) },
    { label: h.faqLink, href: localizeHref(SITE_PATHS.faq, locale) },
    { label: h.terms, href: localizeHref(SITE_PATHS.terms, locale) },
    { label: h.privacy, href: localizeHref(SITE_PATHS.privacy, locale) },
  ];

  const iconBtn =
    "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition-all hover:border-[#CDA533]/70 hover:bg-white/15 hover:text-[#F1D47E]";

  return (
    <>
      {!isHomePage && (
        <div
          aria-hidden="true"
          className="h-[var(--site-header-height)] w-full shrink-0"
        />
      )}
      <div className="pwa-fixed-bar fixed inset-x-0 top-0 z-[60] w-full bg-[#2D4A3E] pt-[var(--safe-top)]">
        {topBanner}
        <header className="w-full border-b border-[#CDA533]/25 bg-[#2D4A3E] font-sans text-white shadow-md shadow-black/15">
          <div className="relative z-40 mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4 md:h-[72px] md:px-6">
            {/* Trái: Logo thương hiệu */}
            <Link
              href={homeHref}
              className="group flex min-w-0 shrink items-center gap-1.5 sm:shrink-0 sm:gap-2"
              onClick={closeAllMobileOverlays}
            >
              <svg
                className="h-6 w-6 shrink-0 text-[#CDA533] transition-transform duration-300 group-hover:scale-105 sm:h-7 sm:w-7 md:h-8 md:w-8"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <path
                  d="M12 2L2 7V21H22V7L12 2Z"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 12L2 7"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 12L22 7"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 12V21"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M16 17H8V14H16V17Z"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="truncate font-serif text-[15px] font-semibold tracking-[0.01em] text-white transition-colors group-hover:text-[#F1D47E] sm:whitespace-nowrap sm:text-[18px] sm:tracking-[0.02em] lg:text-[19px] 2xl:text-[21px]">
                Hanoi Residences
              </span>
            </Link>

            {/* Giữa: pill loại hình + 3 menu thả xuống (Dịch vụ / Khu vực / Trợ giúp) */}
            <nav
              aria-label={locale === "en" ? "Primary navigation" : "Điều hướng chính"}
              className="hidden min-w-0 shrink items-center gap-3 lg:flex xl:gap-4"
            >
              <div
                role="group"
                aria-label={h.categoryNav}
                className="hidden shrink-0 items-center gap-0.5 rounded-full border border-white/15 bg-white/5 p-0.5 xl:flex"
              >
                {categoryPills.map((pill) => (
                  <Link
                    key={pill.category}
                    href={localizeHref(`${SITE_PATHS.search}?category=${pill.category}`, locale)}
                    className="whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold text-stone-100 transition-colors hover:bg-[#CDA533] hover:text-[#1A2D25]"
                  >
                    {pill.label}
                  </Link>
                ))}
              </div>
              <HeaderDropdown label={h.services} items={serviceItems} />
              <DistrictNav label={h.area} tone="light" />
              <HeaderDropdown label={h.help} items={helpItems} />
            </nav>

            {/* Phải: Ký gửi, icon So sánh/Yêu thích/Tìm kiếm, VI · VND, tài khoản (+ công cụ nội bộ) */}
            <div className="hidden shrink-0 items-center gap-2 lg:flex">
              <Link
                href="/submit-apartment"
                className={cn(
                  "inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-xs font-semibold transition-colors whitespace-nowrap",
                  pathname === "/submit-apartment"
                    ? "border-[#CDA533] bg-[#CDA533] text-[#1A2D25]"
                    : "border-[#CDA533]/70 bg-[#CDA533]/15 text-[#F1D47E] hover:border-[#CDA533] hover:bg-[#CDA533] hover:text-[#1A2D25]",
                )}
              >
                {h.listProperty}
              </Link>

              <div className="flex shrink-0 items-center gap-1.5">
                <Link
                  href="/so-sanh"
                  aria-label={`${h.compare} (${compareItems.length})`}
                  title={h.compare}
                  className={cn(iconBtn, "h-8 w-8")}
                >
                  <Scale className="h-3.5 w-3.5" />
                  {compareItems.length > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#CDA533] px-1 text-[10px] font-bold text-[#1A2D25]">
                      {compareItems.length}
                    </span>
                  )}
                </Link>
                <Link
                  href="/favorites"
                  aria-label={`${h.favorites} (${savedCount})`}
                  title={h.favorites}
                  className={cn(iconBtn, "h-8 w-8 hover:text-rose-200")}
                >
                  <Heart className="h-3.5 w-3.5" />
                  {savedCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#CDA533] px-1 text-[10px] font-bold text-[#1A2D25]">
                      {savedCount}
                    </span>
                  )}
                </Link>
                <Link
                  href={searchHref}
                  aria-label={h.search}
                  title={h.search}
                  className={cn(iconBtn, "h-8 w-8")}
                >
                  <Search className="h-3.5 w-3.5" />
                </Link>
                {canViewInternalMap && (
                  <Link
                    href={searchMapHref}
                    aria-label={h.map}
                    title={h.map}
                    className={cn(iconBtn, "h-8 w-8")}
                  >
                    <Map className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>

              <LocaleCurrencySwitches compact />

              {user && canSeeCollaboratorGuide && (
                <div className="flex shrink-0 items-center gap-1.5 border-l border-white/15 pl-2">
                  <HeaderDropdown
                    label={isAdminOrDirector ? h.adminWorkspace : h.workspace}
                    items={workspaceMenuItems}
                    variant="workspace"
                    align="right"
                    compactBelow2xl
                  />
                  <NotificationBell
                    userId={user.uid}
                    triggerClassName={cn(iconBtn, "h-8 w-8")}
                  />
                  <UserNav />
                </div>
              )}

              {user && !canSeeCollaboratorGuide && (
                <div className="flex shrink-0 items-center gap-1.5 border-l border-white/15 pl-2">
                  <UserNav />
                </div>
              )}

              {!user && (
                <Link
                  href="/login"
                  className="inline-flex h-8 shrink-0 items-center rounded-full bg-white px-3.5 text-xs font-bold text-[#1A2D25] shadow-sm transition-colors hover:bg-[#CDA533] hover:text-[#1A2D25] whitespace-nowrap"
                >
                  {h.login}
                </Link>
              )}
            </div>

            {/* Mobile right actions: tối giản chỉ giữ bộ chuyển Ngôn ngữ/Tiền tệ thoáng chạm + nút Menu */}
            <div className="flex shrink-0 items-center gap-2.5 lg:hidden">
              <button
                ref={mobileLocaleBtnRef}
                type="button"
                onClick={handleToggleMobileLocale}
                aria-expanded={isMobileLocaleOpen}
                aria-haspopup="dialog"
                aria-label={`${h.localeCurrencyLabel}: ${locale.toUpperCase()} · ${currency}`}
                className={cn(
                  "inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold tracking-wide transition-all active:scale-[0.97]",
                  isMobileLocaleOpen
                    ? "border-[#CDA533] bg-[#CDA533] text-[#1A2D25] shadow-sm"
                    : "border-white/25 bg-white/10 text-white hover:border-[#CDA533]/80 hover:bg-white/15",
                )}
              >
                <Globe
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    isMobileLocaleOpen ? "text-[#1A2D25]" : "text-[#F1D47E]",
                  )}
                  aria-hidden="true"
                />
                <span className="whitespace-nowrap">
                  {locale.toUpperCase()} · {currency}
                </span>
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 opacity-85 transition-transform duration-200",
                    isMobileLocaleOpen && "rotate-180",
                  )}
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={handleToggleMobileMenu}
                aria-expanded={isMobileMenuOpen}
                aria-controls="mobile-navigation-drawer"
                aria-label={isMobileMenuOpen ? h.closeMenu : h.openMenu}
                className={cn(
                  iconBtn,
                  "h-10 w-10 border-white/25 active:scale-[0.97]",
                  isMobileMenuOpen &&
                    "border-[#CDA533] bg-[#CDA533] text-[#1A2D25] hover:bg-[#CDA533] hover:text-[#1A2D25]",
                )}
              >
                {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
            </div>
          </div>
        </header>
      </div>

      {/* Bảng chọn Ngôn ngữ & Tiền tệ nổi từ Header Mobile (Portal z-[72]: trên Header/Banner/MobileNav, dưới Lightbox z-[75]/Dialog z-[85]/Toast z-[100]) */}
      {mounted && isMobileLocaleOpen && typeof document !== "undefined"
        ? createPortal(
            <div className="lg:hidden">
              <div
                aria-hidden="true"
                onClick={() => setIsMobileLocaleOpen(false)}
                className="fixed inset-0 z-[71] bg-black/25 backdrop-blur-[1px]"
              />
              <div
                role="dialog"
                aria-label={h.settingsSection}
                style={{
                  top: `${localePopoverPos.top}px`,
                  right: `${localePopoverPos.right}px`,
                }}
                className="fixed z-[72] w-[min(320px,calc(100vw-24px))] rounded-2xl border border-stone-200/90 bg-white p-4 shadow-2xl shadow-black/25"
              >
                <div className="mb-3 flex items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2D4A3E]/10 text-[#2D4A3E]">
                      <Globe className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <span className="text-sm font-bold text-stone-900">
                      {h.settingsSection}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsMobileLocaleOpen(false)}
                    aria-label={h.closeMenu}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                  <LocaleCurrencyControlGrid
                    onSelect={() => setIsMobileLocaleOpen(false)}
                  />
              </div>
            </div>,
            document.body,
          )
        : null}

      {/* Ngăn kéo điều hướng Mobile / PWA độc lập (Portal z-[70]: phủ trên Header/Banner/Sticky CTA z-[60]/MobileNav z-[65], dưới Lightbox z-[75]/Dialog z-[85]/Toast z-[100]) */}
      {mounted && isMobileMenuOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              id="mobile-navigation-drawer"
              role="dialog"
              aria-modal="true"
              aria-label={h.openMenu}
              onClickCapture={(event) => {
                const target = event.target as Element | null;
                const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
                const rawHref = anchor?.getAttribute("href");
                if (rawHref && isDifferentAppRoute(rawHref, pathname)) {
                  navigatingFromDrawerRef.current = true;
                }
              }}
              className="fixed inset-0 z-[70] flex justify-end lg:hidden"
            >
              <div
                aria-hidden="true"
                onClick={closeAllMobileOverlays}
                className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
              />
              <div className="relative z-10 flex h-full w-full max-w-[400px] flex-col bg-[#FAFAF8] shadow-2xl">
                {/* Thanh đỉnh độc lập của Menu (luôn chuẩn safe-top, không bị lệch bởi banner Noel/Tết) */}
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#CDA533]/25 bg-[#2D4A3E] px-4 pb-3.5 pt-[max(0.875rem,var(--safe-top))] text-white">
                  <Link
                    href={homeHref}
                    onClick={closeAllMobileOverlays}
                    className="flex min-w-0 items-center gap-2"
                  >
                    <svg
                      className="h-6 w-6 shrink-0 text-[#CDA533]"
                      viewBox="0 0 24 24"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      aria-hidden="true"
                    >
                      <path
                        d="M12 2L2 7V21H22V7L12 2Z"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M12 12L2 7"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M12 12L22 7"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M12 12V21"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M16 17H8V14H16V17Z"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="truncate font-serif text-[17px] font-semibold tracking-[0.01em] text-white">
                      Hanoi Residences
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={closeAllMobileOverlays}
                    aria-label={h.closeMenu}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white transition-colors hover:border-[#CDA533] hover:bg-white/15 active:scale-[0.96]"
                  >
                    <X size={20} />
                  </button>
                </div>

                {/* Nội dung cuộn của Menu với vùng đệm đáy chuẩn safe-bottom cho PWA iPhone */}
                <div className="flex-1 space-y-5 overflow-y-auto overflow-x-hidden overscroll-contain px-4 pt-4 pb-[max(2rem,calc(var(--safe-bottom)+1.5rem))]">
                  {/* 1. Cụm liên hệ nhanh Zalo & Hotline — luôn hiện trọn vẹn ở đầu menu */}
                  <section aria-label={h.quickContact}>
                    <div className="grid grid-cols-2 gap-2.5">
                      <a
                        href={HEADER_ZALO_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          trackEvent("click_zalo", { placement: "mobile_drawer" });
                          closeAllMobileOverlays();
                        }}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#2D4A3E] px-3 py-3 text-sm font-bold text-white shadow-sm transition-transform active:scale-[0.98]"
                      >
                        <ZaloSvgIcon size={18} className="shrink-0" />
                        <span>{h.chatZalo}</span>
                      </a>
                      <a
                        href={HOTLINE_TEL_HREF}
                        onClick={() => {
                          trackEvent("click_call", { placement: "mobile_drawer" });
                          closeAllMobileOverlays();
                        }}
                        className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#CDA533] px-3 py-3 text-sm font-bold text-[#1A2D25] shadow-sm transition-transform active:scale-[0.98]"
                      >
                        <Phone className="h-4 w-4 shrink-0" />
                        <span className="tabular-nums">{SITE.telephoneDisplay}</span>
                      </a>
                    </div>
                  </section>

                  {/* 2. Điều hướng chính */}
                  <section aria-label={h.exploreSection} className="space-y-2">
                    <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-stone-400">
                      {h.exploreSection}
                    </p>
                    <div className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white divide-y divide-stone-100">
                      <MobileNavLink
                        href={homeHref}
                        icon={Home}
                        label={h.home}
                        active={pathname === homeHref}
                        onClick={closeAllMobileOverlays}
                      />
                      <MobileNavLink
                        href={searchHref}
                        icon={Building2}
                        label={h.allProperties}
                        active={pathname === searchHref}
                        onClick={closeAllMobileOverlays}
                      />
                      {canViewInternalMap && (
                        <MobileNavLink
                          href="/ban-do"
                          icon={Map}
                          label={h.map}
                          active={pathname === "/ban-do"}
                          onClick={closeAllMobileOverlays}
                        />
                      )}
                    </div>
                  </section>

                  {/* 3. Loại hình bất động sản — lưới 2 cột gọn mắt */}
                  <section aria-label={h.categoryNav} className="space-y-2">
                    <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-stone-400">
                      {h.categoryNav}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {categoryPills.map((pill) => (
                        <Link
                          key={pill.category}
                          href={localizeHref(`${SITE_PATHS.search}?category=${pill.category}`, locale)}
                          onClick={closeAllMobileOverlays}
                          className="flex min-h-[54px] items-center gap-2.5 rounded-2xl border border-stone-200/80 bg-white px-3 py-2.5 text-left transition-colors hover:border-[#2D4A3E]/30 hover:bg-[#F7F8F5] active:scale-[0.98]"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2D4A3E]/10 text-[#2D4A3E]">
                            <Building className="h-4 w-4" />
                          </span>
                          <span className="min-w-0 truncate text-[13.5px] font-semibold text-stone-800">
                            {pill.label}
                          </span>
                        </Link>
                      ))}
                      <Link
                        href={localizeHref(`${SITE_PATHS.search}?category=office`, locale)}
                        onClick={closeAllMobileOverlays}
                        className="flex min-h-[54px] items-center gap-2.5 rounded-2xl border border-stone-200/80 bg-white px-3 py-2.5 text-left transition-colors hover:border-[#2D4A3E]/30 hover:bg-[#F7F8F5] active:scale-[0.98]"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2D4A3E]/10 text-[#2D4A3E]">
                          <BriefcaseBusiness className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 truncate text-[13.5px] font-semibold text-stone-800">
                          {h.officeFloor}
                        </span>
                      </Link>
                      <Link
                        href={SITE_PATHS.shortTerm}
                        onClick={closeAllMobileOverlays}
                        className="col-span-2 flex min-h-[52px] items-center justify-between gap-2.5 rounded-2xl border border-stone-200/80 bg-white px-3.5 py-2.5 transition-colors hover:border-[#2D4A3E]/30 hover:bg-[#F7F8F5] active:scale-[0.99]"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#CDA533]/20 text-[#8F6D17]">
                            <CalendarDays className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-semibold text-stone-800">
                              {h.shortStay}
                            </p>
                            <p className="truncate text-[11px] text-stone-500">
                              {h.shortStayDesc}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" />
                      </Link>
                    </div>
                  </section>

                  {/* 4. Khu vực Hà Nội mở rộng gọn */}
                  <section aria-label={h.area}>
                    <DistrictNav
                      label={h.area}
                      variant="mobile"
                      onNavigate={closeAllMobileOverlays}
                    />
                  </section>

                  {/* 5. Tiện ích người thuê / CTV */}
                  <section aria-label={h.tenantTools} className="space-y-2">
                    <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-stone-400">
                      {h.tenantTools}
                    </p>
                    <div className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white divide-y divide-stone-100">
                      <MobileNavLink
                        href="/favorites"
                        icon={Heart}
                        label={h.favorites}
                        badge={savedCount > 0 ? savedCount : undefined}
                        active={pathname === "/favorites"}
                        onClick={closeAllMobileOverlays}
                      />
                      <MobileNavLink
                        href="/so-sanh"
                        icon={Scale}
                        label={h.compare}
                        badge={compareItems.length > 0 ? compareItems.length : undefined}
                        active={pathname === "/so-sanh"}
                        onClick={closeAllMobileOverlays}
                      />
                      {!canSeeCollaboratorGuide ? (
                        <MobileNavLink
                          href="/gio-xem-nha"
                          icon={ShoppingBag}
                          label={h.viewingCart}
                          badge={
                            viewingCartItems.length > 0
                              ? viewingCartItems.length
                              : undefined
                          }
                          active={pathname === "/gio-xem-nha"}
                          onClick={closeAllMobileOverlays}
                        />
                      ) : (
                        <MobileNavLink
                          href="/profile/proposals"
                          icon={ClipboardList}
                          label={h.proposalCart}
                          badge={
                            proposalItems.length > 0
                              ? proposalItems.length
                              : undefined
                          }
                          active={pathname === "/profile/proposals"}
                          onClick={closeAllMobileOverlays}
                        />
                      )}
                    </div>
                  </section>

                  {/* 6. Khu vực tài khoản / CTV / Quản trị (giữ 100% phân quyền theo vai trò) */}
                  {user ? (
                    <section className="space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#2D4A3E]">
                          {isAdminOrDirector ? "Quản lý & Vận hành" : h.account}
                        </p>
                        <span className="max-w-[180px] truncate text-xs font-semibold text-stone-600">
                          {h.hello} {user.displayName || h.member}
                        </span>
                      </div>
                      <div className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white divide-y divide-stone-100">
                        <MobileNavLink
                          href="/profile/apartments"
                          icon={Building}
                          label="Tin đã đăng của tôi"
                          active={pathname === "/profile/apartments"}
                          onClick={closeAllMobileOverlays}
                        />
                        <MobileNavLink
                          href="/profile/bookings"
                          icon={CalendarDays}
                          label={
                            canSeeCollaboratorGuide
                              ? "Quản lý lịch dẫn khách"
                              : "Quản lý lịch xem nhà"
                          }
                          active={pathname === "/profile/bookings"}
                          onClick={closeAllMobileOverlays}
                        />
                        {canAccessAdminPanel && (
                          <MobileNavLink
                            href={`/${ADMIN_PATH}`}
                            icon={LayoutGrid}
                            label={
                              userRole === "agent"
                                ? "Khu vực dẫn khách"
                                : "Trang quản trị"
                            }
                            active={pathname.startsWith(`/${ADMIN_PATH}`)}
                            onClick={closeAllMobileOverlays}
                          />
                        )}
                        {canSeeCollaboratorGuide && (
                          <MobileNavLink
                            href={COLLABORATOR_GUIDE_URL}
                            icon={BookOpen}
                            label="Hướng dẫn cộng tác viên"
                            active={pathname === COLLABORATOR_GUIDE_URL}
                            onClick={closeAllMobileOverlays}
                          />
                        )}
                      </div>
                    </section>
                  ) : (
                    <section className="grid grid-cols-2 gap-2.5">
                      <Link
                        href="/login"
                        onClick={closeAllMobileOverlays}
                        className="flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-stone-200 bg-white py-3 text-sm font-bold text-stone-800 shadow-2xs transition-colors hover:bg-stone-50"
                      >
                        <LogIn className="h-4 w-4" /> {h.login}
                      </Link>
                      <Link
                        href="/signup"
                        onClick={closeAllMobileOverlays}
                        className="flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-[#2D4A3E] py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#233b31]"
                      >
                        <UserPlus className="h-4 w-4" /> {h.signup}
                      </Link>
                    </section>
                  )}

                  {/* 7. Ký gửi & Trợ giúp / Pháp lý */}
                  <section aria-label={h.supportLegal} className="space-y-2.5">
                    <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-stone-400">
                      {h.supportLegal}
                    </p>
                    <Link
                      href="/submit-apartment"
                      onClick={closeAllMobileOverlays}
                      className="flex min-h-[54px] items-center justify-between gap-3 rounded-2xl border border-[#CDA533]/50 bg-[#FDF9EE] px-3.5 py-2.5 transition-colors hover:bg-[#FAF1D8]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#CDA533] text-[#1A2D25]">
                          <KeyRound className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-[#1E332A]">
                            {h.listProperty}
                          </p>
                          <p className="truncate text-[11px] text-stone-600">
                            {h.listPropertyDesc}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#8F6D17]" />
                    </Link>

                    <div className="grid grid-cols-2 gap-2">
                      <MobileCompactSupportLink
                        href={localizeHref("/cam-nang", locale)}
                        icon={BookOpen}
                        label={h.guide}
                        onClick={closeAllMobileOverlays}
                      />
                      <MobileCompactSupportLink
                        href={localizeHref(SITE_PATHS.about, locale)}
                        icon={Info}
                        label={h.about}
                        onClick={closeAllMobileOverlays}
                      />
                      <MobileCompactSupportLink
                        href={localizeHref(SITE_PATHS.faq, locale)}
                        icon={CircleHelp}
                        label={h.faqLink}
                        onClick={closeAllMobileOverlays}
                      />
                      <MobileCompactSupportLink
                        href="/ctv-register"
                        icon={Handshake}
                        label={h.partner}
                        onClick={closeAllMobileOverlays}
                      />
                      <MobileCompactSupportLink
                        href={localizeHref(SITE_PATHS.terms, locale)}
                        icon={FileText}
                        label={h.terms}
                        onClick={closeAllMobileOverlays}
                      />
                      <MobileCompactSupportLink
                        href={localizeHref(SITE_PATHS.privacy, locale)}
                        icon={ShieldCheck}
                        label={h.privacy}
                        onClick={closeAllMobileOverlays}
                      />
                    </div>
                  </section>

                  {/* 8. Khối cài đặt Ngôn ngữ (VI | EN) & Tiền tệ (VND | USD) 1 chạm cỡ lớn */}
                  <section
                    aria-label={h.settingsSection}
                    className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-2xs"
                  >
                    <div className="mb-3 flex items-center gap-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2D4A3E]/10 text-[#2D4A3E]">
                        <Globe className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="text-xs font-bold uppercase tracking-wider text-stone-700">
                        {h.settingsSection}
                      </span>
                    </div>
                      <LocaleCurrencyControlGrid
                    onSelect={() => setIsMobileLocaleOpen(false)}
                  />
                  </section>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

const MobileNavLink = ({
  href,
  icon: Icon,
  label,
  badge,
  active,
  onClick,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  badge?: number;
  active?: boolean;
  onClick: () => void;
}) => (
  <Link
    href={href}
    onClick={onClick}
    className={cn(
      "flex min-h-[52px] items-center gap-3 px-3.5 py-2.5 font-medium transition-colors active:bg-stone-50",
      active ? "bg-[#F4F7F5] text-[#1E332A]" : "text-stone-700 hover:bg-[#FAFAF8]",
    )}
  >
    <div
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
        active
          ? "bg-[#2D4A3E] text-white"
          : "bg-[#2D4A3E]/10 text-[#2D4A3E]",
      )}
    >
      <Icon size={18} />
    </div>
    <span className={cn("min-w-0 flex-1 truncate text-[15px]", active && "font-semibold")}>
      {label}
    </span>
    {typeof badge === "number" && badge > 0 ? (
      <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#CDA533] px-1.5 text-[11px] font-bold text-[#1A2D25]">
        {badge}
      </span>
    ) : (
      <ChevronRight className="h-4 w-4 shrink-0 text-stone-300" aria-hidden="true" />
    )}
  </Link>
);

const MobileCompactSupportLink = ({
  href,
  icon: Icon,
  label,
  onClick,
}: {
  href: string;
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) => (
  <Link
    href={href}
    onClick={onClick}
    className="flex min-h-[44px] items-center gap-2 rounded-xl border border-stone-200/80 bg-white px-3 py-2 text-[13px] font-medium text-stone-700 transition-colors hover:bg-stone-50 active:scale-[0.98]"
  >
    <Icon className="h-3.5 w-3.5 shrink-0 text-[#2D4A3E]" aria-hidden="true" />
    <span className="truncate">{label}</span>
  </Link>
);
