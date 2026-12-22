"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth as useAuthContext } from "@/context/auth-context";
import { useCompare } from "@/context/compare-context";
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
}: {
  label: string;
  items: DropdownItem[];
  variant?: "default" | "workspace";
  align?: "left" | "right";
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
        onClick={() => {
          if (open && Date.now() - hoverOpenedAtRef.current < 350) {
            return;
          }
          setOpen((value) => !value);
        }}
        className={cn(
          variant === "workspace"
            ? cn(
                "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-all whitespace-nowrap",
                open || isAnyActive
                  ? "border-[#CDA533] bg-[#CDA533] text-[#1A2D25]"
                  : "border-[#CDA533]/70 bg-[#CDA533]/15 text-[#F1D47E] hover:border-[#CDA533] hover:bg-[#CDA533]/25",
              )
            : cn(
                "flex items-center gap-1 text-sm font-medium transition-colors whitespace-nowrap",
                open || isAnyActive
                  ? "text-white"
                  : "text-stone-100 hover:text-[#F1D47E]",
              ),
        )}
      >
        {variant === "workspace" && (
          <BriefcaseBusiness className="h-3.5 w-3.5 shrink-0" />
        )}
        {label}
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 transition-transform",
            open && "rotate-180",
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

function LanguageSwitchPlaceholder({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "inline-flex h-8 shrink-0 items-center rounded-full border border-white/20 bg-white/10 p-0.5 text-[11px] font-semibold",
        className,
      )}
      role="group"
      aria-label="Chọn ngôn ngữ"
    >
      <span
        className="rounded-full bg-[#CDA533] px-2 py-0.5 font-bold text-[#1A2D25]"
        aria-current="true"
      >
        VI
      </span>
      <Link
        href="/en"
        className="rounded-full px-2 py-0.5 text-white/75 transition-colors hover:bg-white/10 hover:text-white"
        title="English version (coming soon)"
      >
        EN
      </Link>
    </div>
  );
}

export default function Header({ topBanner }: { topBanner?: React.ReactNode } = {}) {
  const pathname = usePathname();
  const { user, userData, favoriteIds } = useAuthContext();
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

  const iconBtn =
    "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white transition-all hover:border-[#CDA533]/70 hover:bg-white/15 hover:text-[#F1D47E]";

  const navLinkClass = (href: string) =>
    cn(
      "text-sm font-medium whitespace-nowrap transition-colors",
      pathname === href
        ? "font-semibold text-[#F1D47E]"
        : "text-stone-100 hover:text-[#F1D47E]",
    );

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
          <div className="relative z-40 mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between gap-3 px-4 md:h-[72px] md:px-6">
            {/* Trái: Logo thương hiệu */}
            <Link
              href="/"
              className="group flex shrink-0 items-center gap-2"
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <svg
                className="h-7 w-7 shrink-0 text-[#CDA533] transition-transform duration-300 group-hover:scale-105 md:h-8 md:w-8"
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
              <span className="font-serif whitespace-nowrap text-[19px] font-semibold tracking-[0.025em] text-white transition-colors group-hover:text-[#F1D47E] xl:text-[21px]">
                Hanoi Residences
              </span>
            </Link>

            {/* Giữa: Đúng 5 mục điều hướng chính (Desktop) */}
            <nav
              aria-label="Điều hướng chính"
              className="hidden shrink-0 items-center gap-3.5 xl:gap-6 lg:flex"
            >
              <Link href={SITE_PATHS.search} className={navLinkClass(SITE_PATHS.search)}>
                Căn hộ
              </Link>
              {canViewInternalMap && (
                <Link
                  href="/tim-kiem?view=map"
                  className="text-sm font-medium whitespace-nowrap text-stone-100 transition-colors hover:text-[#F1D47E]"
                >
                  Bản đồ
                </Link>
              )}
              <DistrictNav label="Theo Quận" tone="light" />
              <Link href="/cam-nang" className={navLinkClass("/cam-nang")}>
                Cẩm nang
              </Link>
              <Link
                href="/submit-apartment"
                className={navLinkClass("/submit-apartment")}
              >
                Ký gửi
              </Link>
            </nav>

            {/* Phải: Zalo, Hotline, Đã lưu (không cần đăng nhập), VI/EN (+ tiện ích nội bộ khi đã đăng nhập) */}
            <div className="hidden shrink-0 items-center gap-2 lg:flex">
              <a
                href={HEADER_ZALO_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackEvent("click_zalo", { placement: "header" })}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#CDA533]/70 bg-[#CDA533]/15 px-3 text-xs font-semibold text-[#F1D47E] transition-colors hover:border-[#CDA533] hover:bg-[#CDA533] hover:text-[#1A2D25] whitespace-nowrap"
              >
                <ZaloSvgIcon size={16} className="shrink-0" />
                <span>Zalo</span>
              </a>

              <a
                href={HOTLINE_TEL_HREF}
                onClick={() => trackEvent("click_call", { placement: "header" })}
                aria-label={`Gọi ${SITE.telephoneDisplay}`}
                title={`Hotline ${SITE.telephoneDisplay}`}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#CDA533] px-2.5 text-xs font-bold text-[#1A2D25] shadow-sm transition-colors hover:bg-[#B89124] whitespace-nowrap xl:px-3.5"
              >
                <Phone className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden tabular-nums xl:inline">{SITE.telephoneDisplay}</span>
              </a>

              <Link
                href="/favorites"
                aria-label={`Căn hộ đã lưu (${savedCount})`}
                title="Căn hộ đã lưu"
                className={cn(iconBtn, "hover:text-rose-200")}
              >
                <Heart className="h-4 w-4" />
                {savedCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#CDA533] px-1 text-[10px] font-bold text-[#1A2D25]">
                    {savedCount}
                  </span>
                )}
              </Link>

              <LanguageSwitchPlaceholder />

              {user && canSeeCollaboratorGuide && (
                <div className="ml-1 flex items-center gap-1.5 border-l border-white/15 pl-2">
                  <HeaderDropdown
                    label={isAdminOrDirector ? "Quản lý & Sale" : "Công việc"}
                    items={workspaceMenuItems}
                    variant="workspace"
                    align="right"
                  />
                  <NotificationBell
                    userId={user.uid}
                    triggerClassName={iconBtn}
                  />
                  <UserNav />
                </div>
              )}

              {user && !canSeeCollaboratorGuide && (
                <div className="ml-1 flex items-center gap-1.5 border-l border-white/15 pl-2">
                  <UserNav />
                </div>
              )}

              {!user && (
                <div className="ml-1 flex items-center gap-1.5 border-l border-white/15 pl-2">
                  <Link
                    href="/login"
                    className="px-2 py-1.5 text-xs font-semibold text-stone-100 transition-colors hover:text-[#F1D47E] whitespace-nowrap"
                  >
                    Đăng nhập
                  </Link>
                  <Link
                    href="/signup"
                    className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-[#1A2D25] shadow-sm transition-colors hover:bg-[#CDA533] hover:text-[#1A2D25] whitespace-nowrap"
                  >
                    Đăng ký
                  </Link>
                </div>
              )}
            </div>

            {/* Mobile right actions (gọn 1 hàng trên 375px) */}
            <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
              <Link
                href="/favorites"
                aria-label={`Căn hộ đã lưu (${savedCount})`}
                className={iconBtn}
              >
                <Heart className="h-4 w-4" />
                {savedCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#CDA533] px-1 text-[10px] font-bold text-[#1A2D25]">
                    {savedCount}
                  </span>
                )}
              </Link>
              <a
                href={HOTLINE_TEL_HREF}
                aria-label={`Gọi ${SITE.telephoneDisplay}`}
                onClick={() => trackEvent("click_call", { placement: "header_mobile" })}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#CDA533] text-[#1A2D25] shadow-sm transition-colors hover:bg-[#B89124]"
              >
                <Phone className="h-4 w-4" />
              </a>
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                aria-label={isMobileMenuOpen ? "Đóng danh mục" : "Mở danh mục di động"}
                className={iconBtn}
              >
                {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
              </button>
            </div>
          </div>
        </header>
      </div>

      {/* Ngăn kéo điều hướng trên di động */}
      {isMobileMenuOpen ? (
        <div className="fixed inset-x-0 bottom-0 top-[var(--site-header-height)] z-[59] overflow-x-hidden bg-white lg:hidden">
          <div className="flex h-full flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 py-4 pb-[calc(6rem+var(--safe-bottom))]">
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
                  Nhắn Zalo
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
                  label="Trang chủ"
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                <MobileNavLink
                  href={SITE_PATHS.search}
                  icon={Building2}
                  label="Căn hộ"
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                {canViewInternalMap && (
                  <MobileNavLink
                    href="/tim-kiem?view=map"
                    icon={Map}
                    label="Bản đồ"
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                )}
                <DistrictNav
                  label="Theo Quận"
                  variant="mobile"
                  onNavigate={() => setIsMobileMenuOpen(false)}
                />
                <MobileNavLink
                  href="/cam-nang"
                  icon={CircleHelp}
                  label="Cẩm nang"
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                <MobileNavLink
                  href="/submit-apartment"
                  icon={KeyRound}
                  label="Ký gửi cho thuê"
                  onClick={() => setIsMobileMenuOpen(false)}
                />
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-stone-200 bg-[#F7F8F5] px-4 py-3">
                <span className="text-sm font-semibold text-stone-700">Ngôn ngữ</span>
                <div className="inline-flex items-center rounded-full border border-stone-200 bg-white p-0.5 text-xs font-semibold">
                  <span className="rounded-full bg-[#2D4A3E] px-2.5 py-1 text-white">
                    VI
                  </span>
                  <span className="px-2.5 py-1 text-stone-400" title="Sắp ra mắt">
                    EN
                  </span>
                </div>
              </div>

              {/* Tiện ích người thuê */}
              <div className="space-y-0.5 border-t border-stone-100 pt-3">
                <MobileNavLink
                  href="/favorites"
                  icon={Heart}
                  label={savedCount > 0 ? `Căn hộ đã lưu (${savedCount})` : "Căn hộ đã lưu"}
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                <MobileNavLink
                  href="/so-sanh"
                  icon={Scale}
                  label={
                    compareItems.length > 0
                      ? `So sánh căn hộ (${compareItems.length})`
                      : "So sánh căn hộ"
                  }
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                {!canSeeCollaboratorGuide ? (
                  <MobileNavLink
                    href="/gio-xem-nha"
                    icon={ShoppingBag}
                    label={
                      viewingCartItems.length > 0
                        ? `Danh sách xem nhà (${viewingCartItems.length})`
                        : "Danh sách xem nhà"
                    }
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                ) : (
                  <MobileNavLink
                    href="/profile/proposals"
                    icon={ClipboardList}
                    label={
                      proposalItems.length > 0
                        ? `Giỏ đề xuất khách (${proposalItems.length})`
                        : "Giỏ đề xuất khách"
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
                  Hỗ trợ &amp; Pháp lý
                </p>
                <div className="space-y-0.5">
                  <MobileNavLink
                    href={SITE_PATHS.about}
                    icon={Info}
                    label="Giới thiệu"
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                  <MobileNavLink
                    href="/dieu-khoan-dich-vu"
                    icon={FileText}
                    label="Điều khoản dịch vụ"
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                  <MobileNavLink
                    href="/chinh-sach-bao-mat"
                    icon={ShieldCheck}
                    label="Chính sách bảo mật"
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                  <MobileNavLink
                    href="/ctv-register"
                    icon={Handshake}
                    label="Hợp tác cộng tác viên"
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
                    <LogIn className="h-4 w-4" /> Đăng nhập
                  </Link>
                  <Link
                    href="/signup"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center justify-center gap-2 rounded-xl bg-[#2D4A3E] py-3 text-sm font-bold text-white shadow-sm"
                  >
                    <UserPlus className="h-4 w-4" /> Đăng ký
                  </Link>
                </div>
              ) : (
                <div className="rounded-xl bg-[#F7F8F5] p-3 text-center">
                  <p className="mb-1 text-xs text-stone-500">Xin chào,</p>
                  <p className="font-bold text-stone-900">
                    {user.displayName || "Thành viên"}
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
