"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight,
  BedDouble,
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  ClipboardList,
  Compass,
  Home,
  Inbox,
  LayoutGrid,
  LogOut,
  PlusCircle,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { useAuth as useFirebaseAuth } from "@/firebase/provider";
import { useToast } from "@/hooks/use-toast";
import { ADMIN_PATH } from "@/lib/constants";
import { cn, normalizeSearchText } from "@/lib/utils";
import { useAuth as useAccountAuth } from "@/context/auth-context";
import { showAccessManagement } from "@/lib/customer-access-policy";

const NAV_BUTTON_CLASS =
  "h-auto min-h-9 rounded-[6px] px-2.5 py-2 text-sm text-[#2e3033] hover:bg-[#f2f2f3] data-[active=true]:bg-[#f2f2f3] data-[active=true]:font-medium [&>svg]:size-4 group-data-[collapsible=icon]:!size-10 group-data-[collapsible=icon]:!p-2.5";

type NavItemConfig = {
  href: string;
  label: string;
  tooltip: string;
  icon: LucideIcon;
  isActive?: (pathname: string) => boolean;
  disabled?: boolean;
  accent?: boolean;
};

type NavSectionConfig = {
  id: string;
  title: string;
  items: NavItemConfig[];
};

const ADMIN_SECTIONS: NavSectionConfig[] = [
  {
    id: "overview",
    title: "Tổng quan & Điều hành",
    items: [
      {
        href: `/${ADMIN_PATH}`,
        label: "Tổng quan",
        tooltip: "Tổng quan hệ thống",
        icon: LayoutGrid,
        isActive: (pathname) => pathname === `/${ADMIN_PATH}`,
      },
      {
        href: `/${ADMIN_PATH}/access`,
        label: "Điều hành",
        tooltip: "Điều hành & Phân công",
        icon: ShieldCheck,
        isActive: (pathname) => pathname.includes("/access"),
      },
    ],
  },
  {
    id: "crm",
    title: "Khách hàng & Lịch hẹn",
    items: [
      {
        href: `/${ADMIN_PATH}/users`,
        label: "Danh sách Khách hàng",
        tooltip: "Khách hàng & Tài khoản",
        icon: Users,
        isActive: (pathname) => pathname.includes("/users"),
      },
      {
        href: `/${ADMIN_PATH}/bookings`,
        label: "Quản lý lịch hẹn",
        tooltip: "Lịch xem nhà & Phân công dẫn khách",
        icon: CalendarCheck,
        isActive: (pathname) =>
          pathname.includes("/bookings") && !pathname.includes("/stay-bookings"),
      },
      {
        href: `/${ADMIN_PATH}/proposals`,
        label: "Giỏ đề xuất khách",
        tooltip: "Bộ căn hộ đề xuất gửi khách & theo dõi phản hồi",
        icon: ClipboardList,
        isActive: (pathname) => pathname.includes("/proposals"),
      },
      {
        href: `/${ADMIN_PATH}/deals`,
        label: "Deal & Hoa hồng",
        tooltip: "Phễu Deal, Tiến độ thanh toán HH, Doanh thu & Nhắc tái ký",
        icon: Wallet,
        accent: true,
        isActive: (pathname) => pathname.includes("/deals"),
      },
    ],
  },
  {
    id: "inventory",
    title: "Kho căn hộ & Đối tác",
    items: [
      {
        href: `/${ADMIN_PATH}/apartments`,
        label: "Danh sách Căn hộ",
        tooltip: "Kho căn hộ dài hạn",
        icon: Building2,
        isActive: (pathname) =>
          pathname.includes("/apartments") && !pathname.includes("/new"),
      },
      {
        href: `/${ADMIN_PATH}/drafts`,
        label: "Hộp thư nháp",
        tooltip: "Căn hộ kéo tự động từ LDPlayer chờ mở form duyệt đăng",
        icon: Inbox,
        accent: true,
        isActive: (pathname) => pathname.includes("/drafts"),
      },
      {
        href: `/${ADMIN_PATH}/submissions`,
        label: "Duyệt tin đăng",
        tooltip: "Tin chờ duyệt từ Chủ nhà",
        icon: CheckSquare,
        isActive: (pathname) => pathname.includes("/submissions"),
      },
      {
        href: `/${ADMIN_PATH}/partner-sync`,
        label: "Đồng bộ đối tác",
        tooltip: "Duyệt căn hộ từ website đối tác & nhật ký gửi đi",
        icon: ArrowLeftRight,
        isActive: (pathname) => pathname.includes("/partner-sync"),
      },
      {
        href: `/${ADMIN_PATH}/partners`,
        label: "Quản lý Đối tác",
        tooltip: "Chủ nhà & Đối tác ký gửi",
        icon: UserCheck,
        isActive: (pathname) => pathname.includes("/partners"),
      },
    ],
  },
  {
    id: "short-term",
    title: "Lưu trú ngắn hạn",
    items: [
      {
        href: `/${ADMIN_PATH}/short-term`,
        label: "Căn hộ ngắn hạn",
        tooltip: "Danh sách căn hộ ngắn hạn",
        icon: BedDouble,
        isActive: (pathname) =>
          pathname.includes("/short-term") && !pathname.includes("/new"),
      },
      {
        href: `/${ADMIN_PATH}/stay-bookings`,
        label: "Đặt phòng ngắn hạn",
        tooltip: "Quản lý đơn đặt phòng ngắn hạn",
        icon: CalendarClock,
        isActive: (pathname) => pathname.includes("/stay-bookings"),
      },
    ],
  },
  {
    id: "quick",
    title: "Tác vụ nhanh",
    items: [
      {
        href: `/${ADMIN_PATH}/apartments/new`,
        label: "Thêm căn hộ mới",
        tooltip: "Thêm căn hộ dài hạn",
        icon: PlusCircle,
        accent: true,
        isActive: (pathname) => pathname.includes("/apartments/new"),
      },
      {
        href: `/${ADMIN_PATH}/short-term/new`,
        label: "Thêm căn ngắn hạn",
        tooltip: "Thêm căn hộ ngắn hạn",
        icon: PlusCircle,
        isActive: (pathname) => pathname.includes("/short-term/new"),
      },
    ],
  },
];

const AGENT_SECTIONS: NavSectionConfig[] = [
  {
    id: "agent-work",
    title: "Công việc dẫn khách",
    items: [
      {
        href: `/${ADMIN_PATH}`,
        label: "Tổng quan",
        tooltip: "Tổng quan dẫn khách",
        icon: LayoutGrid,
        isActive: (pathname) => pathname === `/${ADMIN_PATH}`,
      },
      {
        href: `/${ADMIN_PATH}/users`,
        label: "Khách được giao",
        tooltip: "Khách hàng được phân công chăm sóc",
        icon: Users,
        isActive: (pathname) => pathname.includes("/users"),
      },
      {
        href: `/${ADMIN_PATH}/bookings`,
        label: "Lịch dẫn khách",
        tooltip: "Lịch hẹn được phân công dẫn",
        icon: CalendarCheck,
        isActive: (pathname) => pathname.includes("/bookings"),
      },
      {
        href: `/${ADMIN_PATH}/proposals`,
        label: "Giỏ đề xuất khách",
        tooltip: "Bộ căn hộ đề xuất gửi khách & theo dõi phản hồi",
        icon: ClipboardList,
        isActive: (pathname) => pathname.includes("/proposals"),
      },
    ],
  },
  {
    id: "agent-ctv",
    title: "Tiện ích CTV",
    items: [
      {
        href: "/profile/bookings",
        label: "Lịch tôi gửi khách",
        tooltip: "Theo dõi khách do bạn tự giới thiệu",
        icon: CalendarDays,
      },
      {
        href: "/tim-kiem",
        label: "Tìm căn hộ",
        tooltip: "Xem kho căn hộ & hoa hồng CTV",
        icon: Compass,
      },
      {
        href: "/huong-dan-cong-viec",
        label: "Hướng dẫn CTV",
        tooltip: "Quy trình & hướng dẫn công việc CTV",
        icon: BookOpen,
      },
    ],
  },
];

function matchesNavQuery(label: string, query: string) {
  if (!query.trim()) return true;
  return normalizeSearchText(label).includes(normalizeSearchText(query));
}

function BrandMark() {
  return (
    <svg
      className="h-8 w-8 shrink-0 text-[#cda533]"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M12 2L2 7V21H22V7L12 2Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 12L2 7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 12L22 7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 12V21"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M16 17H8V14H16V17Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function NavItem({
  item,
  pathname,
}: {
  item: NavItemConfig;
  pathname: string;
}) {
  const Icon = item.icon;
  const isActive = item.isActive?.(pathname) ?? false;

  if (item.disabled) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={item.tooltip}
          className={cn(NAV_BUTTON_CLASS, "cursor-not-allowed opacity-50")}
          aria-disabled
        >
          <Icon />
          <span>{item.label}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        tooltip={item.tooltip}
        isActive={isActive}
        className={cn(
          NAV_BUTTON_CLASS,
          item.accent && "text-[#cda533] hover:text-[#cda533]",
        )}
      >
        <Link href={item.href}>
          <Icon className={item.accent ? "text-[#cda533]" : undefined} />
          <span className={item.accent ? "font-semibold text-[#cda533]" : undefined}>
            {item.label}
          </span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function NavSection({
  title,
  items,
  pathname,
  bordered,
}: {
  title: string;
  items: NavItemConfig[];
  pathname: string;
  bordered?: boolean;
}) {
  if (items.length === 0) return null;

  return (
    <SidebarGroup
      className={cn(
        "p-0",
        bordered && "border-t border-gray-100 pt-2.5",
      )}
    >
      <SidebarGroupLabel className="h-auto px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#9ea1a8]">
        {title}
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="gap-1">
          {items.map((item) => (
            <NavItem key={item.href + item.label} item={item} pathname={pathname} />
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

export function AdminSidebar() {
  const { userData } = useAccountAuth();
  const auth = useFirebaseAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const { state, setOpen } = useSidebar();
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const collapsed = state === "collapsed";

  const isAgentRole = userData?.role === "agent";

  const sections = useMemo(() => {
    const rawSections = isAgentRole ? AGENT_SECTIONS : ADMIN_SECTIONS;
    return rawSections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => {
          if (!matchesNavQuery(item.label, query)) return false;
          if (!isAgentRole) {
            if (item.href === `/${ADMIN_PATH}/access` && !showAccessManagement(userData?.role)) {
              return false;
            }
          }
          return true;
        }),
      }))
      .filter((section) => section.items.length > 0);
  }, [query, userData?.role, isAgentRole]);

  const hasResults = sections.length > 0;

  const handleLogout = async () => {
    try {
      await signOut(auth);
      router.push("/login");
    } catch {
      toast({
        title: "Đăng xuất thất bại",
        description: "Vui lòng thử lại.",
        variant: "destructive",
      });
    }
  };

  const handleSearchFocus = () => {
    if (!collapsed) return;
    setOpen(true);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  return (
    <Sidebar
      collapsible="icon"
      className="overflow-x-hidden border-r border-gray-200 bg-white [&_[data-sidebar=sidebar]]:bg-white"
    >
      <SidebarHeader className="gap-3 p-4 pb-2">
        <Link
          href={`/${ADMIN_PATH}`}
          className="flex items-center gap-3 overflow-hidden py-1"
        >
          <BrandMark />
          <div className="min-w-0 group-data-[collapsible=icon]:hidden">
            <span className="block truncate text-[15px] font-bold leading-tight text-[#2e3033]">
              Hanoi Residences
            </span>
            <span className="mt-0.5 inline-flex items-center rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-bold text-stone-700">
              {userData?.role === "director"
                ? "Tài khoản Giám đốc"
                : userData?.role === "agent"
                  ? "Tài khoản CTV dẫn khách"
                  : "Tài khoản Quản trị viên"}
            </span>
          </div>
        </Link>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#b9bbc1] group-data-[collapsible=icon]:left-1/2 group-data-[collapsible=icon]:size-6 group-data-[collapsible=icon]:-translate-x-1/2" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={handleSearchFocus}
            onClick={handleSearchFocus}
            placeholder="Tìm menu"
            className="h-9 w-full rounded-[6px] bg-[#f2f2f3] px-3 pl-9 text-sm text-[#2e3033] outline-none placeholder:text-[13px] placeholder:text-[#b9bbc1] group-data-[collapsible=icon]:h-12 group-data-[collapsible=icon]:cursor-pointer group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:pl-0 group-data-[collapsible=icon]:text-transparent group-data-[collapsible=icon]:placeholder:text-transparent"
          />
        </div>
      </SidebarHeader>

      <SidebarContent className="gap-3.5 overflow-x-hidden px-4 py-2">
        {sections.map((section, idx) => (
          <NavSection
            key={section.id}
            title={section.title}
            items={section.items}
            pathname={pathname}
            bordered={idx > 0}
          />
        ))}
        {!hasResults && (
          <p className="px-3 text-sm text-[#b9bbc1] group-data-[collapsible=icon]:hidden">
            Không tìm thấy
          </p>
        )}
      </SidebarContent>

      <SidebarFooter className="gap-1 border-t border-gray-100 p-3">
        <SidebarMenu className="gap-1">
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              tooltip="Về trang chủ"
              className={NAV_BUTTON_CLASS}
            >
              <Link href="/">
                <Home />
                <span>Về trang chủ</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Đăng xuất"
              onClick={handleLogout}
              className={cn(
                NAV_BUTTON_CLASS,
                "text-red-500 hover:bg-red-50 hover:text-red-600",
              )}
            >
              <LogOut />
              <span>Đăng xuất</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
