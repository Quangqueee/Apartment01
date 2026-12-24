"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth as useAuthContext } from "@/context/auth-context";
import { useCompare } from "@/context/compare-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { PUBLIC_UI_COPY, type Currency } from "@/lib/i18n";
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

const COLLABORATOR_GUIDE_URL = "/huong-dan-cong-viec";
const HEADER_ZALO_URL = `https://zalo.me/${ZALO_PHONE_NUMBER}`;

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
  const { locale, currency, setCurrency, toggleLocale } = useLocaleCurrency();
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
        onClick={toggleLocale}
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

export default function Header({ topBanner }: { topBanner?: React.ReactNode } = {}) {
  const pathname = usePathname();
  const { user, userData, favoriteIds } = useAuthContext();
  const { locale } = useLocaleCurrency();
  const h = PUBLIC_UI_COPY[locale].header;
  const {
    items: compareItems,
    viewingCartItems,
    proposalItems,
  } = useCompare();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const isHomePage = pathname === "/";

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
    setIsMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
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
      href: `${SITE_PATHS.search}?category=office`,
      description: h.officeFloorDesc,
    },
    {
      label: h.shortStay,
      href: SITE_PATHS.shortTerm,
      description: h.shortStayDesc,
    },
    { label: h.allProperties, href: SITE_PATHS.search },
  ];

  const helpItems: DropdownItem[] = [
    { label: h.guide, href: "/cam-nang" },
    { label: h.about, href: SITE_PATHS.about },
    { label: h.faqLink, href: SITE_PATHS.faq },
    { label: h.terms, href: SITE_PATHS.terms },
    { label: h.privacy, href: SITE_PATHS.privacy },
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
      <div className="fixed inset-x-0 top-0 z-[60] w-full">
        {topBanner}
        {!topBanner && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[var(--safe-top)] bg-[#2D4A3E]"
          />
        )}
        <header
          className={cn(
            "w-full border-b border-[#CDA533]/25 bg-[#2D4A3E] font-sans text-white shadow-md shadow-black/15",
            !topBanner && "pt-[var(--safe-top)]",
          )}
        >
          <div className="relative z-40 mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4 md:h-[72px] md:px-6">
            {/* Trái: Logo thương hiệu */}
            <Link
              href="/"
              className="group flex min-w-0 shrink items-center gap-1.5 sm:shrink-0 sm:gap-2"
              onClick={() => setIsMobileMenuOpen(false)}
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
                    href={`${SITE_PATHS.search}?category=${pill.category}`}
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
                  href={SITE_PATHS.search}
                  aria-label={h.search}
                  title={h.search}
                  className={cn(iconBtn, "h-8 w-8")}
                >
                  <Search className="h-3.5 w-3.5" />
                </Link>
                {canViewInternalMap && (
                  <Link
                    href="/tim-kiem?view=map"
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

            {/* Mobile right actions (gọn 1 hàng trên 360px–375px, không tràn ngang) */}
            <div className="flex shrink-0 items-center gap-1 sm:gap-1.5 lg:hidden">
              <LocaleCurrencySwitches />
              <Link
                href="/favorites"
                aria-label={`${h.favorites} (${savedCount})`}
                className={cn(iconBtn, "h-7 w-7 sm:h-8 sm:w-8")}
              >
                <Heart className="h-3.5 w-3.5" />
                {savedCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#CDA533] px-1 text-[10px] font-bold text-[#1A2D25]">
                    {savedCount}
                  </span>
                )}
              </Link>
              <a
                href={HOTLINE_TEL_HREF}
                aria-label={`${h.call} ${SITE.telephoneDisplay}`}
                onClick={() => trackEvent("click_call", { placement: "header_mobile" })}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#CDA533] text-[#1A2D25] shadow-sm transition-colors hover:bg-[#B89124] sm:h-8 sm:w-8"
              >
                <Phone className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                aria-label={isMobileMenuOpen ? h.closeMenu : h.openMenu}
                className={cn(iconBtn, "h-7 w-7 sm:h-8 sm:w-8")}
              >
                {isMobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
              </button>
            </div>
          </div>
        </header>
      </div>

      {/* Ngăn kéo điều hướng trên di động */}
      {isMobileMenuOpen ? (
        <div className="fixed inset-x-0 bottom-0 top-[var(--site-header-height)] z-[59] overflow-x-hidden bg-white lg:hidden">
          <div className="flex h-full flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 py-4 pb-[calc(56px+env(safe-area-inset-bottom))]">
              {/* Liên hệ nhanh Zalo & Hotline */}
              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={HEADER_ZALO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    trackEvent("click_zalo", { placement: "mobile_drawer" });
                    setIsMobileMenuOpen(false);
                  }}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-[#2D4A3E] px-3 py-3 text-sm font-bold text-white shadow-sm"
                >
                  <ZaloSvgIcon size={18} className="shrink-0" />
                  {h.chatZalo}
                </a>
                <a
                  href={HOTLINE_TEL_HREF}
                  onClick={() => {
                    trackEvent("click_call", { placement: "mobile_drawer" });
                    setIsMobileMenuOpen(false);
                  }}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-[#CDA533] px-3 py-3 text-sm font-bold text-[#1A2D25] shadow-sm"
                >
                  <Phone className="h-4 w-4" />
                  <span className="tabular-nums">{SITE.telephoneDisplay}</span>
                </a>
              </div>

              {/* 5 mục điều hướng chính */}
              <div className="space-y-0.5">
                <MobileNavLink
                  href="/"
                  icon={Home}
                  label={h.home}
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                <MobileNavLink
                  href={SITE_PATHS.search}
                  icon={Building2}
                  label={h.apartments}
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                {canViewInternalMap && (
                  <MobileNavLink
                    href="/ban-do"
                    icon={Map}
                    label={h.map}
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                )}
                {categoryPills.map((pill) => (
                  <MobileNavLink
                    key={pill.category}
                    href={`${SITE_PATHS.search}?category=${pill.category}`}
                    icon={Building}
                    label={pill.label}
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                ))}
                <MobileNavLink
                  href={`${SITE_PATHS.search}?category=office`}
                  icon={BriefcaseBusiness}
                  label={h.officeFloor}
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                <MobileNavLink
                  href={SITE_PATHS.shortTerm}
                  icon={CalendarDays}
                  label={h.shortStay}
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                <DistrictNav
                  label={h.area}
                  variant="mobile"
                  onNavigate={() => setIsMobileMenuOpen(false)}
                />
                <MobileNavLink
                  href="/cam-nang"
                  icon={CircleHelp}
                  label={h.guide}
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                <MobileNavLink
                  href="/submit-apartment"
                  icon={KeyRound}
                  label={h.listProperty}
                  onClick={() => setIsMobileMenuOpen(false)}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-[#F7F8F5] px-4 py-3">
                <span className="text-xs font-bold uppercase tracking-wide text-stone-600">
                  {h.language} / {h.currency}
                </span>
                <LocaleCurrencySwitches tone="light" />
              </div>

              {/* Tiện ích người thuê */}
              <div className="space-y-0.5 border-t border-stone-100 pt-3">
                <MobileNavLink
                  href="/favorites"
                  icon={Heart}
                  label={savedCount > 0 ? `${h.favorites} (${savedCount})` : h.favorites}
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                <MobileNavLink
                  href="/so-sanh"
                  icon={Scale}
                  label={
                    compareItems.length > 0
                      ? `${h.compare} (${compareItems.length})`
                      : h.compare
                  }
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                {!canSeeCollaboratorGuide ? (
                  <MobileNavLink
                    href="/gio-xem-nha"
                    icon={ShoppingBag}
                    label={
                      viewingCartItems.length > 0
                        ? `${h.viewingCart} (${viewingCartItems.length})`
                        : h.viewingCart
                    }
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                ) : (
                  <MobileNavLink
                    href="/profile/proposals"
                    icon={ClipboardList}
                    label={
                      proposalItems.length > 0
                        ? `${h.proposalCart} (${proposalItems.length})`
                        : h.proposalCart
                    }
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                )}
              </div>

              {/* Khu vực tài khoản / CTV */}
              {user && (
                <div className="space-y-0.5 border-t border-stone-100 pt-3">
                  <p className="mb-1 px-2 text-[11px] font-bold uppercase tracking-wider text-[#2D4A3E]">
                    {isAdminOrDirector ? "Quản lý & Vận hành" : "Tài khoản của tôi"}
                  </p>
                  <MobileNavLink
                    href="/profile/apartments"
                    icon={Building}
                    label="Tin đã đăng của tôi"
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                  <MobileNavLink
                    href="/profile/bookings"
                    icon={CalendarDays}
                    label={
                      canSeeCollaboratorGuide
                        ? "Quản lý lịch dẫn khách"
                        : "Quản lý lịch xem nhà"
                    }
                    onClick={() => setIsMobileMenuOpen(false)}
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
                      onClick={() => setIsMobileMenuOpen(false)}
                    />
                  )}
                  {canSeeCollaboratorGuide && (
                    <MobileNavLink
                      href={COLLABORATOR_GUIDE_URL}
                      icon={BookOpen}
                      label="Hướng dẫn cộng tác viên"
                      onClick={() => setIsMobileMenuOpen(false)}
                    />
                  )}
                </div>
              )}

              {/* Hỗ trợ & Pháp lý */}
              <div className="border-t border-stone-100 pt-3">
                <p className="mb-1 px-2 text-[11px] font-bold uppercase tracking-wider text-stone-400">
                  {h.supportLegal}
                </p>
                <div className="space-y-0.5">
                  <MobileNavLink
                    href={SITE_PATHS.about}
                    icon={Info}
                    label={h.about}
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                  <MobileNavLink
                    href={SITE_PATHS.faq}
                    icon={CircleHelp}
                    label={h.faqLink}
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                  <MobileNavLink
                    href="/dieu-khoan-dich-vu"
                    icon={FileText}
                    label={h.terms}
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                  <MobileNavLink
                    href="/chinh-sach-bao-mat"
                    icon={ShieldCheck}
                    label={h.privacy}
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                  <MobileNavLink
                    href="/ctv-register"
                    icon={Handshake}
                    label={h.partner}
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                </div>
              </div>

              <div className="h-px bg-stone-100" />

              {!user ? (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <Link
                    href="/login"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center justify-center gap-2 rounded-xl bg-stone-100 py-3 text-sm font-bold text-stone-800"
                  >
                    <LogIn className="h-4 w-4" /> {h.login}
                  </Link>
                  <Link
                    href="/signup"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] py-3 text-sm font-bold text-white shadow-sm"
                  >
                    <UserPlus className="h-4 w-4" /> {h.signup}
                  </Link>
                </div>
              ) : (
                <div className="rounded-xl bg-[#F7F8F5] p-3 text-center">
                  <p className="mb-1 text-xs text-stone-500">{h.hello}</p>
                  <p className="font-bold text-stone-900">
                    {user.displayName || h.member}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

const MobileNavLink = ({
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
    className="flex items-center gap-3.5 rounded-xl p-2.5 font-medium text-stone-700 transition-colors hover:bg-[#F7F8F5]"
  >
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2D4A3E]/10 text-[#2D4A3E]">
      <Icon size={18} />
    </div>
    <span className="text-[15px]">{label}</span>
  </Link>
);
