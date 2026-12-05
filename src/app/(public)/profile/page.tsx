"use client";

import { useAuth as useAppAuth } from "@/context/auth-context";
import { useCompare } from "@/context/compare-context";
import { signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { auth } from "@/firebase";
import {
  Loader2,
  ChevronRight,
  Settings,
  ShieldCheck,
  HelpCircle,
  LogOut,
  Sparkles,
  BadgeCheck,
  User as UserIcon,
  CalendarDays,
  LayoutGrid,
  MapPin,
  Wallet,
  BedDouble,
  CalendarClock,
  SlidersHorizontal,
  ArrowRight,
  Heart,
  Scale,
  ShoppingBag,
  Building2,
  ClipboardList,
  Landmark,
  BookOpen,
  KeyRound,
  Handshake,
  Pencil,
  CheckCircle2,
  AlertCircle,
  type LucideIcon,
} from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";
import Link from "next/link";
import {
  ADMIN_PATH,
  APARTMENT_CATEGORIES,
  PRICE_RANGES,
  ROOM_TYPES,
} from "@/lib/constants";
import { buildSearchHref } from "@/lib/districts";
import { SITE } from "@/lib/site";

const ROLE_META: Record<string, { label: string; className: string }> = {
  director: {
    label: "Tài khoản Giám đốc",
    className: "border-[#cda533]/60 bg-[#f6f1e1] text-[#7c5d1f]",
  },
  admin: {
    label: "Tài khoản Quản trị viên",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  agent: {
    label: "Tài khoản CTV dẫn khách",
    className: "border-teal-200 bg-teal-50 text-teal-800",
  },
  collaborator: {
    label: "Tài khoản Cộng tác viên",
    className: "border-sky-200 bg-sky-50 text-sky-800",
  },
  landlord: {
    label: "Tài khoản Chủ nhà đối tác",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
  user: {
    label: "Tài khoản Khách hàng",
    className: "border-stone-200 bg-stone-100 text-stone-700",
  },
};

type QuickActionItem = {
  icon: LucideIcon;
  label: string;
  sub: string;
  href: string;
  badge?: string | number;
  external?: boolean;
};

export default function ProfilePage() {
  const { user, userData, favoriteIds, loading: isUserLoading } = useAppAuth();
  const { items: compareItems, viewingCartItems } = useCompare();
  const router = useRouter();

  const currentRole = (userData?.role || "user").toLowerCase();
  const roleBadge = ROLE_META[currentRole] || ROLE_META.user;

  const isStaff =
    currentRole === "collaborator" ||
    currentRole === "agent" ||
    currentRole === "admin" ||
    currentRole === "director";
  const isLandlord = currentRole === "landlord";
  const isCustomer = !isStaff && !isLandlord;
  const isAdminOrDirector =
    currentRole === "admin" || currentRole === "director";
  const canAccessAdminPanel = isAdminOrDirector || currentRole === "agent";

  if (isUserLoading || !user) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#f8f7f4]">
        <Loader2 className="h-10 w-10 animate-spin text-[#141413]" />
      </div>
    );
  }

  const displayAvatar = userData?.photoURL || user.photoURL || null;

  const preferredDistricts =
    Array.isArray(userData?.preferredDistricts) &&
    userData.preferredDistricts.length > 0
      ? userData.preferredDistricts
      : userData?.preferredDistrict
        ? userData.preferredDistrict
            .split(",")
            .map((d) => d.trim())
            .filter(Boolean)
        : [];
  const preferredCategories = Array.isArray(userData?.preferredCategories)
    ? userData.preferredCategories
    : [];
  const preferredRoomTypes = Array.isArray(userData?.preferredRoomTypes)
    ? userData.preferredRoomTypes
    : [];
  const preferredAmenities = Array.isArray(userData?.preferredAmenities)
    ? userData.preferredAmenities
    : [];
  const preferredBudgetLabel = userData?.preferredBudget
    ? PRICE_RANGES.find((r) => r.value === userData.preferredBudget)?.label ||
      userData.preferredBudget
    : "";

  const hasCustomerPreferences =
    preferredDistricts.length > 0 ||
    preferredCategories.length > 0 ||
    preferredRoomTypes.length > 0 ||
    Boolean(userData?.preferredBudget) ||
    Boolean(userData?.preferredMoveInDate) ||
    preferredAmenities.length > 0 ||
    Boolean(userData?.preferenceNotes?.trim());

  const hasBankInfo = Boolean(
    userData?.bankName?.trim() &&
      userData?.bankAccountName?.trim() &&
      userData?.bankAccountNumber?.trim(),
  );

  const matchedSearchHref = buildSearchHref({
    districts: preferredDistricts,
    category: preferredCategories.join(",") || undefined,
    roomType: preferredRoomTypes.join(",") || undefined,
    price: userData?.preferredBudget || undefined,
  });

  const zaloUrl =
    SITE.sameAs.find((url) => url.includes("zalo.me")) ||
    `https://zalo.me/${SITE.telephoneDisplay.replace(/\D/g, "")}`;

  // Danh sách lối tắt thông minh theo từng vai trò
  const primaryActions: QuickActionItem[] = isStaff
    ? [
        ...(canAccessAdminPanel
          ? [
              {
                icon: LayoutGrid,
                label:
                  currentRole === "agent"
                    ? "Khu vực dẫn khách"
                    : "Trang quản trị",
                sub:
                  currentRole === "agent"
                    ? "Khách được phân công & lịch dẫn"
                    : "Điều hành kho phòng & đối tác",
                href: `/${ADMIN_PATH}`,
              },
            ]
          : []),
        {
          icon: ClipboardList,
          label: "Giỏ đề xuất gửi khách",
          sub: "Tạo bộ căn hộ & theo dõi phản hồi",
          href: "/profile/proposals",
        },
        {
          icon: CalendarDays,
          label: "Lịch dẫn khách",
          sub: "Theo dõi trạng thái & giờ hẹn xem",
          href: isAdminOrDirector
            ? `/${ADMIN_PATH}/bookings`
            : "/profile/bookings",
        },
        {
          icon: Wallet,
          label: isAdminOrDirector ? "Deal & Doanh thu HH" : "Hoa hồng của tôi",
          sub: isAdminOrDirector
            ? "Quản lý deal chốt & lịch chi trả"
            : "Theo dõi deal chốt & lịch nhận HH",
          href: isAdminOrDirector
            ? `/${ADMIN_PATH}/deals`
            : "/profile/commissions",
        },
        {
          icon: Building2,
          label: "Tin căn hộ đã đăng",
          sub: "Quản lý & đẩy tin các căn bạn phụ trách",
          href: "/profile/apartments",
        },
        {
          icon: BookOpen,
          label: "Hướng dẫn công việc CTV",
          sub: "Quy trình làm việc, mẫu tin & chính sách",
          href: "/huong-dan-cong-viec",
        },
      ]
    : isLandlord
      ? [
          {
            icon: Building2,
            label: "Căn hộ của tôi",
            sub: "Theo dõi trạng thái duyệt & đẩy tin",
            href: "/profile/apartments",
          },
          {
            icon: KeyRound,
            label: "Đăng nhà cho thuê mới",
            sub: "Gửi thông tin căn hộ miễn phí",
            href: "/submit-apartment",
          },
          {
            icon: CalendarDays,
            label: "Lịch khách xem nhà",
            sub: "Xem các lịch hẹn sắp tới",
            href: "/profile/bookings",
          },
          {
            icon: Heart,
            label: "Căn hộ đã lưu",
            sub: "Tham khảo các căn hộ tương tự",
            href: "/favorites",
            badge: favoriteIds.length || undefined,
          },
        ]
      : [
          {
            icon: CalendarDays,
            label: "Lịch xem phòng của tôi",
            sub: "Theo dõi xác nhận & giờ hẹn xem nhà",
            href: "/profile/bookings",
          },
          {
            icon: ShoppingBag,
            label: "Giỏ đặt lịch xem nhiều căn",
            sub: "Gộp tối đa 4 căn đi xem cùng 1 lượt",
            href: "/gio-xem-nha",
            badge: viewingCartItems.length || undefined,
          },
          {
            icon: Heart,
            label: "Bộ sưu tập yêu thích",
            sub: "Các căn hộ bạn đã lưu để xem lại",
            href: "/favorites",
            badge: favoriteIds.length || undefined,
          },
          {
            icon: Scale,
            label: "So sánh căn hộ",
            sub: "Đối chiếu giá thuê, diện tích & chi phí",
            href: "/so-sanh",
            badge: compareItems.length || undefined,
          },
          {
            icon: KeyRound,
            label: "Đăng nhà cho thuê",
            sub: "Dành cho chủ nhà cần tìm khách nhanh",
            href: "/submit-apartment",
          },
          {
            icon: Handshake,
            label: "Đăng ký làm Cộng tác viên",
            sub: "Hợp tác giới thiệu khách nhận hoa hồng",
            href: "/ctv-register",
          },
        ];

  const systemActions: QuickActionItem[] = [
    {
      icon: Settings,
      label: "Bảo mật & Đổi mật khẩu",
      sub: "Đổi mật khẩu đăng nhập & thông tin bổ sung",
      href: "/profile/settings",
    },
    {
      icon: ShieldCheck,
      label: "Chính sách bảo mật",
      sub: "Quyền riêng tư & bảo vệ dữ liệu",
      href: "/chinh-sach-bao-mat",
    },
    {
      icon: HelpCircle,
      label: "Hỗ trợ nhanh qua Zalo",
      sub: `Hotline ${SITE.telephoneDisplay} · Phản hồi nhanh`,
      href: zaloUrl,
      external: true,
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#f8f7f4] font-body">
      <Header />

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-8 lg:py-12">
        <div className="mb-7 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-headline text-2xl sm:text-3xl font-black tracking-tight text-[#141413]">
              Trung tâm tài khoản
            </h1>
            <p className="mt-1 text-sm text-stone-500">
              {isStaff
                ? "Quản lý hồ sơ chuyên viên, tài khoản nhận hoa hồng và các công cụ bán hàng."
                : isLandlord
                  ? "Quản lý thông tin chủ nhà, tin đăng cho thuê và lịch hẹn xem căn hộ."
                  : "Quản lý hồ sơ nhu cầu thuê nhà, danh sách yêu thích và lịch đi xem phòng."}
            </p>
          </div>
          <Link
            href="/profile/edit"
            className="inline-flex w-fit items-center gap-1.5 rounded-xl border border-[#e4e2dc] bg-white px-4 py-2 text-xs font-bold text-[#141413] shadow-2xs transition-colors hover:border-[#cda533] hover:bg-[#faf8f1]"
          >
            <Pencil className="h-3.5 w-3.5 text-[#9b8052]" />
            {isStaff
              ? "Sửa hồ sơ & TK ngân hàng"
              : isLandlord
                ? "Cập nhật thông tin chủ nhà"
                : "Chỉnh sửa hồ sơ"}
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* CỘT TRÁI: THẺ THÔNG TIN CÁ NHÂN + CHỈ SỐ NHANH */}
          <aside className="lg:col-span-4 lg:sticky lg:top-[calc(var(--site-header-height)+1.25rem)] space-y-4">
            <div className="rounded-3xl border border-[#e7e5e0] bg-white p-6 shadow-xs">
              <div className="flex flex-col items-center text-center">
                <div className="relative mb-4">
                  <div className="h-24 w-24 rounded-full overflow-hidden border-4 border-white shadow-md bg-stone-50 flex items-center justify-center ring-1 ring-[#e4e2dc]">
                    {displayAvatar ? (
                      <img
                        src={displayAvatar}
                        className="h-full w-full object-cover"
                        alt="Avatar"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = "none";
                        }}
                      />
                    ) : (
                      <UserIcon className="h-11 w-11 text-stone-300" />
                    )}
                  </div>
                  <Link
                    href="/profile/edit"
                    title="Đổi ảnh & chỉnh sửa hồ sơ"
                    className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#141413] text-[#f3d684] shadow-sm transition-transform hover:scale-105"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Link>
                </div>

                <h2 className="text-xl font-black tracking-tight text-[#141413] flex items-center gap-1.5">
                  <span className="truncate max-w-[210px]">
                    {userData?.displayName || user.displayName || "Người dùng"}
                  </span>
                  <BadgeCheck className="h-5 w-5 text-[#cda533] shrink-0" />
                </h2>

                <span
                  className={`mt-2 inline-flex items-center rounded-full border px-3 py-0.5 text-[11px] font-bold ${roleBadge.className}`}
                >
                  {roleBadge.label}
                </span>
              </div>

              {/* Chỉ số nhanh theo vai trò */}
              {isCustomer && (
                <div className="mt-6 grid grid-cols-3 gap-2 rounded-2xl bg-[#f8f7f4] p-3 text-center">
                  <Link
                    href="/favorites"
                    className="rounded-xl py-1.5 transition-colors hover:bg-white"
                  >
                    <p className="text-lg font-black text-[#141413]">
                      {favoriteIds.length}
                    </p>
                    <p className="text-[11px] font-medium text-stone-500">
                      Yêu thích
                    </p>
                  </Link>
                  <Link
                    href="/gio-xem-nha"
                    className="rounded-xl py-1.5 transition-colors hover:bg-white"
                  >
                    <p className="text-lg font-black text-[#141413]">
                      {viewingCartItems.length}
                    </p>
                    <p className="text-[11px] font-medium text-stone-500">
                      Giỏ xem
                    </p>
                  </Link>
                  <Link
                    href="/so-sanh"
                    className="rounded-xl py-1.5 transition-colors hover:bg-white"
                  >
                    <p className="text-lg font-black text-[#141413]">
                      {compareItems.length}
                    </p>
                    <p className="text-[11px] font-medium text-stone-500">
                      So sánh
                    </p>
                  </Link>
                </div>
              )}

              <div className="mt-6 space-y-3 border-t border-stone-100 pt-5 text-left">
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Email đăng nhập
                  </span>
                  <span className="mt-0.5 block truncate text-sm font-semibold text-stone-800">
                    {user.email}
                  </span>
                </div>

                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Số điện thoại / Zalo
                  </span>
                  <span className="mt-0.5 block text-sm font-semibold text-stone-800">
                    {userData?.phoneNumber || (
                      <Link
                        href="/profile/edit"
                        className="text-xs font-semibold text-[#9b8052] underline underline-offset-2"
                      >
                        Chưa cập nhật — Thêm ngay
                      </Link>
                    )}
                  </span>
                </div>

                {isStaff && (
                  <div className="pt-1">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
                      Tài khoản nhận hoa hồng
                    </span>
                    {hasBankInfo ? (
                      <div className="mt-1 rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-950">
                        <p className="font-bold flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                          {userData?.bankName}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] text-emerald-800">
                          {userData?.bankAccountNumber} ·{" "}
                          {userData?.bankAccountName}
                        </p>
                      </div>
                    ) : (
                      <Link
                        href="/profile/edit"
                        className="mt-1 flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100/70"
                      >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                        Chưa cài đặt TK ngân hàng — Bổ sung ngay
                      </Link>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => signOut(auth).then(() => router.push("/"))}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-red-200/80 bg-red-50/60 py-2.5 text-xs font-bold uppercase tracking-wider text-red-600 transition-colors hover:bg-red-100/70"
              >
                <LogOut className="h-4 w-4" />
                Đăng xuất
              </button>
            </div>
          </aside>

          {/* CỘT PHẢI: THẺ NỔI BẬT THEO VAI TRÒ + LƯỚI CÔNG CỤ */}
          <div className="lg:col-span-8 space-y-6">
            {/* BANNER CHÍNH THEO VAI TRÒ */}
            {isCustomer ? (
              <div className="relative overflow-hidden rounded-3xl border border-[#cda533]/30 bg-gradient-to-br from-[#141413] via-[#1a1a19] to-[#26241d] p-6 sm:p-8 text-white shadow-lg">
                <div className="relative z-10 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1.5">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#cda533]/40 bg-[#cda533]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#f3d684]">
                        <Sparkles className="h-3.5 w-3.5" />
                        {hasCustomerPreferences
                          ? "Hồ sơ nhu cầu đã thiết lập"
                          : "Gợi ý căn hộ cá nhân hóa"}
                      </span>
                      <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                        Hồ sơ nhu cầu thuê nhà
                      </h2>
                      <p className="max-w-xl text-sm text-[#d6d3cd] leading-relaxed">
                        {hasCustomerPreferences
                          ? "Tư vấn viên sẽ ưu tiên lọc và gửi báo giá những căn hộ khớp đúng tiêu chí bên dưới của bạn."
                          : "Thiết lập nhanh khu vực, loại phòng, ngân sách và yêu cầu riêng để lọc căn hộ phù hợp chỉ với 1 bấm."}
                      </p>
                    </div>
                    <div className="hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#cda533]/35 bg-[#cda533]/12 text-[#f3d684]">
                      <SlidersHorizontal className="h-5 w-5" />
                    </div>
                  </div>

                  {hasCustomerPreferences && (
                    <div className="flex flex-wrap gap-2">
                      {preferredDistricts.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white">
                          <MapPin className="h-3.5 w-3.5 text-[#f3d684]" />
                          {preferredDistricts.join(", ")}
                        </span>
                      )}
                      {preferredCategories.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white">
                          {preferredCategories
                            .map(
                              (c) =>
                                APARTMENT_CATEGORIES.find((x) => x.value === c)
                                  ?.shortLabel || c,
                            )
                            .join(", ")}
                        </span>
                      )}
                      {preferredRoomTypes.length > 0 && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white">
                          <BedDouble className="h-3.5 w-3.5 text-[#f3d684]" />
                          {preferredRoomTypes
                            .map(
                              (r) =>
                                ROOM_TYPES.find((x) => x.value === r)?.label ||
                                r,
                            )
                            .join(", ")}
                        </span>
                      )}
                      {preferredBudgetLabel && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white">
                          <Wallet className="h-3.5 w-3.5 text-[#f3d684]" />
                          {preferredBudgetLabel}
                        </span>
                      )}
                      {userData?.preferredMoveInDate && (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-white">
                          <CalendarClock className="h-3.5 w-3.5 text-[#f3d684]" />
                          Vào ở: {userData.preferredMoveInDate}
                        </span>
                      )}
                      {preferredAmenities.slice(0, 4).map((amenity) => (
                        <span
                          key={amenity}
                          className="inline-flex items-center rounded-full border border-[#cda533]/35 bg-[#cda533]/12 px-3 py-1 text-xs font-semibold text-[#f3d684]"
                        >
                          {amenity}
                        </span>
                      ))}
                    </div>
                  )}

                  {userData?.preferenceNotes?.trim() && (
                    <p className="rounded-xl border border-white/10 bg-black/20 px-3.5 py-2 text-xs text-[#e5e2dc] leading-relaxed">
                      Ghi chú: {userData.preferenceNotes.trim()}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <Link
                      href="/profile/edit"
                      className="inline-flex items-center gap-2 rounded-xl bg-[#f3d684] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#141413] transition-colors hover:bg-[#cda533]"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      {hasCustomerPreferences
                        ? "Chỉnh sửa hồ sơ nhu cầu"
                        : "Thiết lập nhu cầu ngay"}
                    </Link>
                    {hasCustomerPreferences && (
                      <Link
                        href={matchedSearchHref}
                        className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-white/20"
                      >
                        Xem căn hộ phù hợp
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    )}
                  </div>
                </div>
                <div className="pointer-events-none absolute -right-10 -top-10 h-48 w-48 rounded-full bg-[#cda533]/15 blur-3xl" />
              </div>
            ) : isStaff ? (
              <div className="relative overflow-hidden rounded-3xl border border-[#cda533]/30 bg-gradient-to-br from-[#141413] via-[#1a1a19] to-[#26241d] p-6 sm:p-8 text-white shadow-lg">
                <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#cda533]/40 bg-[#cda533]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#f3d684]">
                      <Landmark className="h-3.5 w-3.5" />
                      Hồ sơ chuyên viên &amp; Hoa hồng
                    </span>
                    <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                      {hasBankInfo
                        ? "Sẵn sàng nhận hoa hồng & tư vấn khách"
                        : "Cập nhật thông tin chuyên viên & TK ngân hàng"}
                    </h2>
                    <p className="max-w-xl text-sm text-[#d6d3cd] leading-relaxed">
                      {hasBankInfo
                        ? `Tài khoản nhận HH: ${userData?.bankName} · ${userData?.bankAccountNumber} (${userData?.bankAccountName}).`
                        : "Bổ sung SĐT/Zalo tư vấn, khu vực phụ trách và tài khoản ngân hàng để hệ thống đối soát & chi trả hoa hồng nhanh chóng."}
                    </p>
                  </div>
                  <Link
                    href="/profile/edit"
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#f3d684] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#141413] transition-colors hover:bg-[#cda533]"
                  >
                    <Pencil className="h-4 w-4" />
                    {hasBankInfo ? "Chỉnh sửa hồ sơ" : "Cập nhật ngay"}
                  </Link>
                </div>
                <div className="pointer-events-none absolute -right-10 -top-10 h-48 w-48 rounded-full bg-[#cda533]/15 blur-3xl" />
              </div>
            ) : (
              <div className="relative overflow-hidden rounded-3xl border border-[#cda533]/30 bg-gradient-to-br from-[#141413] via-[#1a1a19] to-[#26241d] p-6 sm:p-8 text-white shadow-lg">
                <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#cda533]/40 bg-[#cda533]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#f3d684]">
                      <Building2 className="h-3.5 w-3.5" />
                      Không gian Chủ nhà đối tác
                    </span>
                    <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                      Quản lý nguồn phòng cho thuê của bạn
                    </h2>
                    <p className="max-w-xl text-sm text-[#d6d3cd] leading-relaxed">
                      Đăng tin miễn phí, cập nhật tình trạng phòng trống và nhận
                      lịch khách đặt xem nhà trực tiếp từ {SITE.name}.
                    </p>
                  </div>
                  <Link
                    href="/submit-apartment"
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#f3d684] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#141413] transition-colors hover:bg-[#cda533]"
                  >
                    <KeyRound className="h-4 w-4" />
                    Đăng căn hộ mới
                  </Link>
                </div>
                <div className="pointer-events-none absolute -right-10 -top-10 h-48 w-48 rounded-full bg-[#cda533]/15 blur-3xl" />
              </div>
            )}

            {/* NHÓM 1: TIỆN ÍCH CHÍNH THEO VAI TRÒ */}
            <section className="space-y-3">
              <h3 className="px-1 text-xs font-black uppercase tracking-widest text-stone-400">
                {isStaff
                  ? "Công cụ làm việc & bán hàng"
                  : isLandlord
                    ? "Quản lý bất động sản"
                    : "Tiện ích tìm & xem căn hộ"}
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {primaryActions.map((item, idx) => (
                  <Link
                    key={idx}
                    href={item.href}
                    target={item.external ? "_blank" : undefined}
                    rel={item.external ? "noopener noreferrer" : undefined}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[#e7e5e0] bg-white p-4 sm:p-5 transition-all hover:border-[#cda533]/60 hover:shadow-md group"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#f5f4f0] text-[#141413] transition-colors group-hover:bg-[#141413] group-hover:text-[#f3d684]">
                        <item.icon size={20} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-[#141413]">
                            {item.label}
                          </span>
                          {item.badge !== undefined && (
                            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#cda533] px-1.5 text-[10px] font-bold text-[#141413]">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <span className="mt-0.5 block truncate text-xs text-stone-500">
                          {item.sub}
                        </span>
                      </div>
                    </div>
                    <ChevronRight
                      size={16}
                      className="shrink-0 text-stone-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#141413]"
                    />
                  </Link>
                ))}
              </div>
            </section>

            {/* NHÓM 2: CÀI ĐẶT & HỖ TRỢ */}
            <section className="space-y-3">
              <h3 className="px-1 text-xs font-black uppercase tracking-widest text-stone-400">
                Cài đặt &amp; Hỗ trợ
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {systemActions.map((item, idx) => (
                  <Link
                    key={idx}
                    href={item.href}
                    target={item.external ? "_blank" : undefined}
                    rel={item.external ? "noopener noreferrer" : undefined}
                    className="flex items-center gap-3 rounded-2xl border border-[#e7e5e0] bg-white p-4 transition-all hover:border-[#cda533]/60 hover:shadow-sm group"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f5f4f0] text-[#141413] transition-colors group-hover:bg-[#141413] group-hover:text-[#f3d684]">
                      <item.icon size={17} />
                    </div>
                    <div className="min-w-0">
                      <span className="block truncate text-xs font-bold text-[#141413]">
                        {item.label}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-stone-500">
                        {item.sub}
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
