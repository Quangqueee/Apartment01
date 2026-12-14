"use client";

import Link from "next/link";
import {
  SidebarProvider,
  SidebarInset,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { Loader2, PlusCircle } from "lucide-react";
import { useAuth as useAuthContext } from "@/context/auth-context";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import NotificationBell from "@/components/notification-bell";
import { AdminSidebar } from "@/components/admin-sidebar";
import { ADMIN_PATH } from "@/lib/constants";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const AGENT_ALLOWED_PATHS = [
  `/${ADMIN_PATH}`,
  `/${ADMIN_PATH}/users`,
  `/${ADMIN_PATH}/bookings`,
  `/${ADMIN_PATH}/proposals`,
];

function isAgentAllowedPath(pathname: string) {
  return AGENT_ALLOWED_PATHS.includes(pathname);
}

function getAdminPageTitle(pathname: string, isAgent = false) {
  if (pathname === `/${ADMIN_PATH}`) return isAgent ? "Tổng quan dẫn khách" : "Tổng quan hệ thống";
  if (pathname.includes("/access")) return "Trung tâm điều hành";
  if (pathname.includes("/apartments/new")) return "Thêm căn hộ mới";
  if (pathname.includes("/apartments")) return "Danh sách Căn hộ";
  if (pathname.includes("/telesale")) return "Telesale kiểm phòng";
  if (pathname.includes("/users")) return isAgent ? "Khách được phân công" : "Khách hàng & Tài khoản";
  if (pathname.includes("/bookings") && !pathname.includes("/stay-bookings")) return isAgent ? "Lịch dẫn khách của tôi" : "Quản lý lịch hẹn";
  if (pathname.includes("/deals")) return "Deal, Doanh thu Hoa hồng & Tái ký";
  if (pathname.includes("/proposals")) return "Giỏ đề xuất gửi khách";
  if (pathname.includes("/short-term")) return "Căn hộ ngắn hạn";
  if (pathname.includes("/stay-bookings")) return "Đặt phòng ngắn hạn";
  if (pathname.includes("/submissions")) return "Duyệt tin đăng";
  if (pathname.includes("/drafts")) return "Hộp thư nháp";
  if (pathname.includes("/partner-sync")) return "Đồng bộ căn hộ đối tác";
  if (pathname.includes("/partners")) return "Quản lý Đối tác";
  return "Quản trị Hanoi Residences";
}

function AdminLayoutContent({ children }: { children: React.ReactNode }) {
  const { user: authUser, userData } = useAuthContext();
  const pathname = usePathname();
  const isDirector = userData?.role === "director";
  const isAgent = userData?.role === "agent";
  const pageTitle = getAdminPageTitle(pathname || "", isAgent);

  return (
    <SidebarProvider>
      <AdminSidebar />

      <SidebarInset className="min-h-screen overflow-x-hidden bg-gray-50">
        <div className="w-full">
          <header className="sticky top-0 z-20 flex h-16 items-center gap-3 overflow-x-hidden border-b border-gray-200 bg-white px-4 shadow-sm md:hidden [@media(display-mode:standalone)]:pt-[var(--safe-top)] [@media(display-mode:standalone)]:h-[calc(4rem+var(--safe-top))]">
            <SidebarTrigger className="h-10 w-10 rounded-md border border-gray-200 bg-gray-50 text-gray-700 transition-all hover:bg-gray-100 active:scale-95" />
            <span className="flex-1 truncate font-headline text-base font-bold text-[#cda533]">
              {pageTitle}
            </span>
            <Badge
              variant="outline"
              className={
                isDirector
                  ? "shrink-0 border-amber-300 bg-amber-50 text-[10px] font-bold text-amber-800"
                  : isAgent
                    ? "shrink-0 border-teal-200 bg-teal-50 text-[10px] font-bold text-teal-700"
                    : "shrink-0 border-blue-200 bg-blue-50 text-[10px] font-bold text-blue-700"
              }
            >
              {isDirector ? "Giám đốc" : isAgent ? "CTV dẫn khách" : "Admin"}
            </Badge>
            <NotificationBell userId={authUser?.uid} />
          </header>

          <header className="sticky top-0 z-20 hidden h-16 items-center justify-between overflow-x-hidden border-b border-gray-200 bg-white px-6 shadow-sm md:flex">
            <div className="flex items-center gap-3 min-w-0">
              <SidebarTrigger className="h-9 w-9 shrink-0 rounded-md text-gray-600 hover:bg-[#f2f2f3]" />
              <span className="truncate text-sm font-semibold text-gray-800">
                {pageTitle}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <Badge
                variant="outline"
                className={
                  isDirector
                    ? "border-amber-300 bg-amber-50 text-amber-800"
                    : isAgent
                      ? "border-teal-200 bg-teal-50 text-teal-700"
                      : "border-blue-200 bg-blue-50 text-blue-700"
                }
              >
                {userData?.displayName || (isDirector ? "Giám đốc" : isAgent ? "CTV dẫn khách" : "Admin")} · {isDirector ? "Giám đốc" : isAgent ? "CTV dẫn khách" : "Admin"}
              </Badge>
              {!isAgent && (
                <Button size="sm" variant="outline" asChild className="h-8 text-xs">
                  <Link href={`/${ADMIN_PATH}/apartments/new`}>
                    <PlusCircle className="mr-1.5 h-3.5 w-3.5 text-[#cda533]" />
                    Thêm căn hộ
                  </Link>
                </Button>
              )}
              <NotificationBell userId={authUser?.uid} />
            </div>
          </header>
        </div>

        <div className="mx-auto w-full max-w-[1920px] overflow-x-hidden p-4 md:p-8">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

export default function AdminLayoutClient({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, userData, loading } = useAuthContext();
  const router = useRouter();
  const pathname = usePathname();
  const userRole = (userData?.role || "").toLowerCase();
  const allowedRole = userRole === "admin" || userRole === "director" || userRole === "agent";
  const agentBlocked = userRole === "agent" && !!pathname && !isAgentAllowedPath(pathname);

  useEffect(() => {
    if (loading) return;

    if (!user) {
      router.replace("/login");
      return;
    }

    if (!allowedRole) {
      router.replace("/");
      return;
    }

    if (agentBlocked) {
      router.replace(`/${ADMIN_PATH}`);
    }
  }, [loading, user, allowedRole, agentBlocked, router]);

  if (loading || !user || !allowedRole || agentBlocked) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-white">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return <AdminLayoutContent>{children}</AdminLayoutContent>;
}
