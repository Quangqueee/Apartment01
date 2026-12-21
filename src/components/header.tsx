"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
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
  MoonStar,
  LayoutGrid,
  KeyRound,
  ChevronDown,
  Search,
  Scale,
  BriefcaseBusiness,
  FileText,
  ShieldCheck,
  House,
  ClipboardList,
  ShoppingBag,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SITE_PATHS } from "@/lib/site";
import { ADMIN_PATH, SHORT_TERM_PUBLIC_ACCESS } from "@/lib/constants";

const COLLABORATOR_GUIDE_URL = "/huong-dan-cong-viec";

const HEADER_CATEGORY_PILLS = [
  {
    key: "serviced_apartment",
    label: "CHDV",
    href: "/tim-kiem?category=serviced_apartment",
  },
  {
    key: "condo",
    label: "Chung cư",
    href: "/tim-kiem?category=condo",
  },
  {
    key: "whole_house",
    label: "Nhà nguyên căn",
    href: "/tim-kiem?category=whole_house",
  },
] as const;

function CategoryPillGroupInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeCategory = searchParams.get("category") || "";

  return (
    <div
      role="navigation"
      aria-label="Hạng mục bất động sản"
      className="hidden xl:inline-flex shrink-0 items-center rounded-full border border-white/15 bg-white/[0.04] p-0.5"
    >
      {HEADER_CATEGORY_PILLS.map((pill) => {
        const isActive =
          (pathname === "/tim-kiem" && activeCategory === pill.key) ||
          (pathname === "/" && pill.key === "serviced_apartment");
        return (
          <Link
            key={pill.key}
            href={pill.href}
            className={cn(
              "rounded-full px-3 py-1 text-xs font-semibold transition-all whitespace-nowrap",
              isActive
                ? "bg-white text-stone-950 shadow-xs"
                : "text-stone-300 hover:text-white",
            )}
          >
            {pill.label}
          </Link>
        );
      })}
    </div>
  );
}

function CategoryPillGroup() {
  return (
    <Suspense
      fallback={
        <div className="hidden xl:inline-flex shrink-0 items-center rounded-full border border-white/15 bg-white/[0.04] p-0.5">
          {HEADER_CATEGORY_PILLS.map((pill) => (
            <Link
              key={pill.key}
              href={pill.href}
              className="rounded-full px-3 py-1 text-xs font-semibold text-stone-300 whitespace-nowrap"
            >
              {pill.label}
            </Link>
          ))}
        </div>
      }
    >
      <CategoryPillGroupInner />
    </Suspense>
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
                "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-all whitespace-nowrap",
                open || isAnyActive
                  ? "border-[#cda533] bg-[#cda533] text-stone-950"
                  : "border-[#cda533]/65 bg-[#cda533]/12 text-[#f3d684] hover:border-[#cda533] hover:bg-[#cda533]/25",
              )
            : cn(
                "flex items-center gap-1 text-sm font-medium transition-colors whitespace-nowrap",
                open || isAnyActive
                  ? "text-white"
                  : "text-stone-200 hover:text-white",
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
            "overflow-hidden rounded-2xl border border-white/10 bg-[#181817] p-2 shadow-2xl shadow-black/40 transition-all",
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
                  ? "font-semibold text-[#f1d47e] hover:bg-[#cda533]/15"
                  : pathname === item.href
                    ? "bg-white/10 font-semibold text-white"
                    : "text-stone-200 hover:bg-white/10 hover:text-white",
              )}
            >
              <div className="leading-snug">{item.label}</div>
              {item.description && (
                <div className="mt-0.5 text-[11px] leading-snug text-stone-400">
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

export default function Header({ topBanner }: { topBanner?: React.ReactNode } = {}) {
  const pathname = usePathname();
  const { user, userData } = useAuthContext();
  const {
    items: compareItems,
    viewingCartItems,
    proposalItems,
  } = useCompare();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  const isHomePage = pathname === "/";
  const isTransparentHero = isHomePage && !scrolled && !isMobileMenuOpen;

  const userRole = (userData?.role || "user").toLowerCase();
  const canSeeCollaboratorGuide =
    userRole === "collaborator" ||
    userRole === "agent" ||
    userRole === "admin" ||
    userRole === "director";
  const canAccessAdminPanel =
    userRole === "admin" || userRole === "director" || userRole === "agent";

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onScroll = () => {
      const next = window.scrollY > 24;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isMobileMenuOpen]);

  const isAdminOrDirector = userRole === "admin" || userRole === "director";

  const workspaceMenuItems: DropdownItem[] = [
    {
      label: "Lịch hẹn xem nhà",
      href: isAdminOrDirector ? `/${ADMIN_PATH}/bookings` : "/profile/bookings",
      description: "Quản lý lịch dẫn khách",
    },
    {
      label: "Đề xuất cho khách",
      href: "/profile/proposals",
      description: "Link bộ căn hộ đã tạo",
      highlight: true,
    },
    {
      label: isAdminOrDirector ? "Hoa hồng & Hợp đồng" : "Hoa hồng của tôi",
      href: isAdminOrDirector ? `/${ADMIN_PATH}/deals` : "/profile/commissions",
      description: isAdminOrDirector
        ? "Theo dõi doanh thu & tái ký"
        : "Xem deal chốt & tiền hoa hồng",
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
      label: "Hướng dẫn CTV",
      href: COLLABORATOR_GUIDE_URL,
      description: "Quy trình làm việc & tính phí",
    },
  ];

  const serviceMenuItems: DropdownItem[] = [
    {
      label: "Sàn văn phòng",
      href: "/tim-kiem?category=office",
      description: "Mặt bằng & văn phòng cho thuê",
    },
    ...(SHORT_TERM_PUBLIC_ACCESS
      ? [
          {
            label: "Căn hộ ngắn hạn",
            href: "/can-ho-ngan-han",
            description: "Thuê theo giờ, ngày, tuần",
          },
        ]
      : []),
    {
      label: "Tất cả bất động sản",
      href: SITE_PATHS.search,
    },
    {
      label: "Hợp tác CTV",
      href: "/ctv-register",
    },
    ...(user && !canSeeCollaboratorGuide
      ? [
          {
            label: "Tin đã đăng của tôi",
            href: "/profile/apartments",
          },
          {
            label: "Lịch xem phòng",
            href: "/profile/bookings",
          },
        ]
      : []),
  ];

  const helpMenuItems: DropdownItem[] = [
    { label: "Giới thiệu", href: SITE_PATHS.about },
    { label: "Hỏi đáp (FAQ)", href: SITE_PATHS.faq },
    { label: "Điều khoản dịch vụ", href: "/dieu-khoan-dich-vu" },
    { label: "Chính sách bảo mật", href: "/chinh-sach-bao-mat" },
    ...(canSeeCollaboratorGuide
      ? [
          {
            label: "Hướng dẫn CTV",
            href: COLLABORATOR_GUIDE_URL,
            highlight: true,
          },
        ]
      : []),
  ];

  const iconBtn =
    "relative flex h-8 w-8 xl:h-9 xl:w-9 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.04] text-stone-200 transition-all hover:border-white/25 hover:bg-white/10 hover:text-white";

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
        {!isTransparentHero && !topBanner && (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[var(--safe-top)] bg-[#141413]"
          />
        )}
        <header
          className={cn(
            "w-full font-sans text-white transition-all duration-300",
            !topBanner && "pt-[var(--safe-top)]",
            isTransparentHero
              ? "border-b border-transparent bg-gradient-to-b from-[#141413]/85 via-[#141413]/40 to-transparent"
              : "border-b border-white/10 bg-[#141413]/[0.98] backdrop-blur-md shadow-lg shadow-black/15",
          )}
        >
        <div className="relative z-40 mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between gap-3 px-4 md:h-[72px] md:px-6">
          {/* Trái: Logo + 3 nút hạng mục kiểu Nestliving */}
          <div className="flex shrink-0 items-center gap-3 xl:gap-4 2xl:gap-6">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2 group"
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <svg
                className="h-7 w-7 shrink-0 text-[#d8b454] transition-transform duration-300 group-hover:scale-105 md:h-8 md:w-8"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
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
              <span className="font-serif whitespace-nowrap text-[19px] font-semibold tracking-[0.025em] text-white transition-colors group-hover:text-[#e5c46a] xl:text-[21px]">
                Hanoi Residences
              </span>
            </Link>

            <CategoryPillGroup />

            <nav className="hidden shrink-0 items-center gap-3.5 xl:gap-4 2xl:gap-5 lg:flex">
              <HeaderDropdown label="Dịch vụ" items={serviceMenuItems} />
              <DistrictNav tone="light" />
              <HeaderDropdown label="Trợ giúp" items={helpMenuItems} />
            </nav>
          </div>

          {/* Phải: Khu vực làm việc CTV/Admin + Đăng nhà cho thuê + Tiện ích nhanh + Tài khoản */}
          <div className="hidden shrink-0 items-center gap-1.5 xl:gap-2 lg:flex">
            {user && canSeeCollaboratorGuide ? (
              <HeaderDropdown
                label={isAdminOrDirector ? "Quản lý & Sale" : "Công việc"}
                items={workspaceMenuItems}
                variant="workspace"
                align="right"
              />
            ) : (
              <Link
                href="/submit-apartment"
                className="inline-flex h-8 xl:h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#cda533]/65 bg-[#cda533]/12 px-3 xl:px-3.5 text-xs font-semibold text-[#f3d684] transition-all hover:border-[#cda533] hover:bg-[#cda533] hover:text-stone-950 whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                Đăng nhà cho thuê
              </Link>
            )}

            {user && canSeeCollaboratorGuide && (
              <Link
                href="/submit-apartment"
                aria-label="Đăng nhà cho thuê"
                title="Đăng nhà cho thuê"
                className={iconBtn}
              >
                <KeyRound className="h-4 w-4" />
              </Link>
            )}

            {user && canSeeCollaboratorGuide ? (
              <Link
                href="/profile/proposals"
                aria-label="Giỏ đề xuất khách"
                title="Giỏ đề xuất khách"
                className="relative flex h-8 w-8 xl:h-9 xl:w-9 shrink-0 items-center justify-center rounded-full border border-[#cda533]/50 bg-[#cda533]/15 text-[#f3d684] transition-all hover:border-[#cda533] hover:bg-[#cda533] hover:text-stone-950"
              >
                <ClipboardList className="h-4 w-4" />
                {proposalItems.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#cda533] px-1 text-[10px] font-bold text-stone-950">
                    {proposalItems.length}
                  </span>
                )}
              </Link>
            ) : (
              <Link
                href="/gio-xem-nha"
                aria-label="Giỏ xem nhà"
                title="Giỏ xem nhà"
                className={iconBtn}
              >
                <ShoppingBag className="h-4 w-4" />
                {viewingCartItems.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#cda533] px-1 text-[10px] font-bold text-stone-950">
                    {viewingCartItems.length}
                  </span>
                )}
              </Link>
            )}

            <Link
              href="/so-sanh"
              aria-label="So sánh căn hộ"
              title="So sánh căn hộ"
              className={iconBtn}
            >
              <Scale className="h-4 w-4" />
              {compareItems.length > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#cda533] px-1 text-[10px] font-bold text-stone-950">
                  {compareItems.length}
                </span>
              )}
            </Link>

            <Link
              href="/favorites"
              aria-label="Bộ sưu tập yêu thích"
              title="Yêu thích"
              className={cn(iconBtn, "hover:text-rose-300")}
            >
              <Heart className="h-4 w-4" />
            </Link>

            <Link
              href={SITE_PATHS.search}
              aria-label="Tìm kiếm"
              title="Tìm kiếm"
              className={iconBtn}
            >
              <Search className="h-4 w-4" />
            </Link>

            {user ? (
              <div className="ml-1 flex items-center gap-2 pl-2 border-l border-white/10">
                <NotificationBell
                  userId={user.uid}
                  triggerClassName={iconBtn}
                />
                <UserNav />
              </div>
            ) : (
              <div className="ml-1 flex items-center gap-2 pl-2 border-l border-white/10">
                <Link
                  href="/login"
                  className="px-2.5 py-1.5 text-xs font-semibold text-stone-200 transition-colors hover:text-white whitespace-nowrap"
                >
                  Đăng nhập
                </Link>
                <Link
                  href="/signup"
                  className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-stone-950 transition-colors hover:bg-[#cda533] hover:text-stone-950 whitespace-nowrap"
                >
                  Đăng ký
                </Link>
              </div>
            )}
          </div>

          {/* Mobile right actions */}
          <div className="flex items-center gap-1.5 lg:hidden">
            {user && canSeeCollaboratorGuide ? (
              <Link
                href="/profile/proposals"
                aria-label="Giỏ đề xuất khách"
                title="Giỏ đề xuất khách"
                className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[#cda533]/50 bg-[#cda533]/15 text-[#f3d684] transition-all hover:bg-[#cda533]/25"
              >
                <ClipboardList className="h-4 w-4" />
                {proposalItems.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#cda533] px-1 text-[10px] font-bold text-stone-950">
                    {proposalItems.length}
                  </span>
                )}
              </Link>
            ) : (
              <Link
                href="/gio-xem-nha"
                aria-label="Giỏ xem nhà"
                title="Giỏ xem nhà"
                className={iconBtn}
              >
                <ShoppingBag className="h-4 w-4" />
                {viewingCartItems.length > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#cda533] px-1 text-[10px] font-bold text-stone-950">
                    {viewingCartItems.length}
                  </span>
                )}
              </Link>
            )}
            <Link
              href="/so-sanh"
              aria-label="So sánh căn hộ"
              className={iconBtn}
            >
              <Scale className="h-4 w-4" />
              {compareItems.length > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#cda533] px-1 text-[10px] font-bold text-stone-950">
                  {compareItems.length}
                </span>
              )}
            </Link>
            <Link
              href="/favorites"
              aria-label="Yêu thích"
              className={iconBtn}
            >
              <Heart className="h-4 w-4" />
            </Link>
            {user && (
              <NotificationBell userId={user.uid} triggerClassName={iconBtn} />
            )}
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              aria-label={isMobileMenuOpen ? "Đóng menu" : "Mở menu di động"}
              className={iconBtn}
            >
              {isMobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>
        </header>
      </div>

      {/* Mobile Drawer */}
      {isMobileMenuOpen ? (
        <div className="fixed inset-x-0 bottom-0 top-[var(--site-header-height)] z-[59] overflow-x-hidden bg-white lg:hidden">
          <div className="flex h-full flex-col">
            <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 pb-[calc(6rem+var(--safe-bottom))] space-y-4">
              {/* CTA Đăng nhà cho thuê nổi bật */}
              <Link
                href="/submit-apartment"
                onClick={() => setIsMobileMenuOpen(false)}
                className="flex items-center justify-center gap-2 rounded-2xl bg-[#161615] px-4 py-3.5 text-sm font-bold text-[#f3d684] shadow-sm"
              >
                <KeyRound className="h-4 w-4" />
                Đăng nhà cho thuê miễn phí
              </Link>

              {/* Phím tắt Khu vực làm việc cho CTV / Admin / Giám đốc */}
              {user && canSeeCollaboratorGuide && (
                <div>
                  <p className="mb-2 px-2 text-[11px] font-bold uppercase tracking-wider text-[#9b8052]">
                    {isAdminOrDirector ? "Quản lý & Sale nhanh" : "Công việc"}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      href={
                        isAdminOrDirector
                          ? `/${ADMIN_PATH}/bookings`
                          : "/profile/bookings"
                      }
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-xl border border-[#e7dcc1] bg-[#faf7f0] px-3 py-2.5 text-xs font-bold text-stone-900"
                    >
                      <CalendarDays className="h-4 w-4 shrink-0 text-[#9b8052]" />
                      Lịch dẫn khách
                    </Link>
                    <Link
                      href="/profile/proposals"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-xl border border-[#e7dcc1] bg-[#faf7f0] px-3 py-2.5 text-xs font-bold text-stone-900"
                    >
                      <ClipboardList className="h-4 w-4 shrink-0 text-[#9b8052]" />
                      Giỏ đề xuất
                    </Link>
                    <Link
                      href="/profile/apartments"
                      onClick={() => setIsMobileMenuOpen(false)}
                      className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-xs font-semibold text-stone-800"
                    >
                      <Building className="h-4 w-4 shrink-0 text-[#9b8052]" />
                      Tin đã đăng
                    </Link>
                    {canAccessAdminPanel ? (
                      <Link
                        href={`/${ADMIN_PATH}`}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-xs font-semibold text-stone-800"
                      >
                        <LayoutGrid className="h-4 w-4 shrink-0 text-[#9b8052]" />
                        {userRole === "agent" ? "Dẫn khách" : "Trang quản trị"}
                      </Link>
                    ) : (
                      <Link
                        href={COLLABORATOR_GUIDE_URL}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-xs font-semibold text-stone-800"
                      >
                        <BookOpen className="h-4 w-4 shrink-0 text-[#9b8052]" />
                        Hướng dẫn CTV
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {/* Hạng mục nhanh */}
              <div>
                <p className="mb-2 px-2 text-[11px] font-bold uppercase tracking-wider text-stone-400">
                  Hạng mục bất động sản
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/tim-kiem?category=serviced_apartment"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-sm font-semibold text-stone-800"
                  >
                    <Building2 className="h-4 w-4 text-[#9b8052]" /> CHDV
                  </Link>
                  <Link
                    href="/tim-kiem?category=condo"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-sm font-semibold text-stone-800"
                  >
                    <Building className="h-4 w-4 text-[#9b8052]" /> Chung cư
                  </Link>
                  <Link
                    href="/tim-kiem?category=whole_house"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-sm font-semibold text-stone-800"
                  >
                    <House className="h-4 w-4 text-[#9b8052]" /> Nhà nguyên căn
                  </Link>
                  <Link
                    href="/tim-kiem?category=office"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2.5 text-sm font-semibold text-stone-800"
                  >
                    <BriefcaseBusiness className="h-4 w-4 text-[#9b8052]" /> Sàn văn phòng
                  </Link>
                </div>
              </div>

              <div className="space-y-0.5">
                <MobileNavLink
                  href="/"
                  icon={Home}
                  label="Trang chủ"
                  onClick={() => setIsMobileMenuOpen(false)}
                />
                {SHORT_TERM_PUBLIC_ACCESS ? (
                  <MobileNavLink
                    href="/can-ho-ngan-han"
                    icon={MoonStar}
                    label="Căn hộ ngắn hạn"
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                ) : null}
                <DistrictNav
                  variant="mobile"
                  onNavigate={() => setIsMobileMenuOpen(false)}
                />
                {!canSeeCollaboratorGuide && (
                  <MobileNavLink
                    href="/gio-xem-nha"
                    icon={ShoppingBag}
                    label={
                      viewingCartItems.length > 0
                        ? `Giỏ xem nhà (${viewingCartItems.length})`
                        : "Giỏ xem nhà"
                    }
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                )}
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
                <MobileNavLink
                  href="/favorites"
                  icon={Heart}
                  label="Yêu thích"
                  onClick={() => setIsMobileMenuOpen(false)}
                />
              </div>

              <div className="h-px bg-stone-100" />

              {/* Khu vực tài khoản / CTV */}
              {user && (
                <div className="space-y-0.5">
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
                      href="/profile/proposals"
                      icon={ClipboardList}
                      label="Giỏ đề xuất khách"
                      onClick={() => setIsMobileMenuOpen(false)}
                    />
                  )}
                  {canSeeCollaboratorGuide && (
                    <MobileNavLink
                      href={COLLABORATOR_GUIDE_URL}
                      icon={BookOpen}
                      label="Hướng dẫn CTV"
                      onClick={() => setIsMobileMenuOpen(false)}
                    />
                  )}
                </div>
              )}

              {/* Trợ giúp & Điều khoản */}
              <div>
                <p className="mb-1 px-2 text-[11px] font-bold uppercase tracking-wider text-stone-400">
                  Trợ giúp &amp; Pháp lý
                </p>
                <div className="space-y-0.5">
                  <MobileNavLink
                    href={SITE_PATHS.about}
                    icon={Info}
                    label="Giới thiệu"
                    onClick={() => setIsMobileMenuOpen(false)}
                  />
                  <MobileNavLink
                    href={SITE_PATHS.faq}
                    icon={CircleHelp}
                    label="Hỏi đáp (FAQ)"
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
                    label="Hợp tác CTV"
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
                    className="flex items-center justify-center gap-2 rounded-xl bg-[#cda533] py-3 text-sm font-bold text-stone-950 shadow-sm"
                  >
                    <UserPlus className="h-4 w-4" /> Đăng ký
                  </Link>
                </div>
              ) : (
                <div className="rounded-xl bg-stone-50 p-3 text-center">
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
    className="flex items-center gap-3.5 rounded-xl p-2.5 font-medium text-stone-700 transition-colors hover:bg-stone-50"
  >
    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#cda533]/12 text-[#9b8052]">
      <Icon size={18} />
    </div>
    <span className="text-[15px]">{label}</span>
  </Link>
);
