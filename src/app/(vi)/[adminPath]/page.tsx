"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  collection,
  doc,
  getCountFromServer,
  query,
  where,
} from "firebase/firestore";
import { useAuth } from "@/context/auth-context";
import { customerAccessApi, operationsApi } from "@/lib/access-client";
import { watchDoc } from "@/lib/firestore-listener";
import { db } from "@/firebase";
import { ADMIN_PATH } from "@/lib/constants";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import AdminCommissionRevenueWidget from "@/components/admin/commission-revenue-widget";
import AdminTelegramBotWidget from "@/components/admin/telegram-bot-widget";
import {
  BedDouble,
  Building2,
  Users,
  TrendingUp,
  Activity,
  CalendarClock,
  UserCheck,
  CheckSquare,
  RefreshCcw,
  PlusCircle,
  ShieldCheck,
  CalendarCheck,
  ArrowRight,
  AlertCircle,
  Phone,
  ClipboardCopy,
  CheckCircle2,
  Clock,
  ExternalLink,
  BellRing,
} from "lucide-react";

async function safeCount(
  label: string,
  run: () => ReturnType<typeof getCountFromServer>,
): Promise<number> {
  try {
    const snap = await run();
    return snap.data().count;
  } catch (error) {
    console.error(
      `Admin dashboard count (${label}):`,
      error instanceof Error ? error.message : error,
    );
    return 0;
  }
}

type AdminLoad = {
  uid: string;
  displayName: string;
  role?: string;
  customers: number;
  processing: number;
  active: number;
  today: number;
  overdue: number;
  unconfirmed?: number;
  reminded?: number;
};

type AgentBookingItem = {
  id: string;
  type: string;
  apartmentId?: string;
  apartmentCode?: string;
  clientName?: string;
  clientPhone?: string;
  name?: string;
  phone?: string;
  ctvName?: string;
  dateTime?: string;
  confirmedDateTime?: string;
  status: string;
};

type AgentDashboardState = {
  total: number;
  ctvCustomers: number;
  processing: number;
  completedCustomers: number;
  totalBookings: number;
  openBookings: number;
  todayBookings: number;
  overdueBookings: number;
  completedBookings: number;
  upcomingBookings: AgentBookingItem[];
  isLoading: boolean;
  isRefreshing: boolean;
  error: string;
};

const initialAgentState: AgentDashboardState = {
  total: 0,
  ctvCustomers: 0,
  processing: 0,
  completedCustomers: 0,
  totalBookings: 0,
  openBookings: 0,
  todayBookings: 0,
  overdueBookings: 0,
  completedBookings: 0,
  upcomingBookings: [],
  isLoading: true,
  isRefreshing: false,
  error: "",
};

function formatDateTimeShort(dt?: string) {
  if (!dt) return "Chưa chốt giờ";
  if (dt.includes("T")) {
    const [d, t] = dt.split("T");
    const [y, m, day] = d.split("-");
    return `${day}/${m}/${y} · ${t}`;
  }
  const [y, m, day] = dt.split("-");
  return day ? `${day}/${m}/${y}` : dt;
}

const BOOKING_STATUS_LABELS: Record<string, string> = {
  pending: "Chờ xác nhận",
  approved: "Đã tiếp nhận",
  confirmed: "Đã xác nhận",
  contacted: "Đã dẫn khách",
  failed: "Hủy / từ chối",
};

function AgentOverviewDashboard() {
  const { user, userData, loading } = useAuth();
  const { toast } = useToast();
  const [state, setState] = useState<AgentDashboardState>(initialAgentState);

  const loadAgentStats = useCallback(
    async (isManual = false) => {
      if (!user || !userData) return;
      setState((prev) => ({
        ...prev,
        isLoading: prev.isLoading && !isManual,
        isRefreshing: isManual,
        error: "",
      }));
      try {
        const [dash, bookingsRes] = await Promise.all([
          operationsApi("dashboard"),
          customerAccessApi("bookings"),
        ]);
        const rows = ((bookingsRes?.rows || []) as AgentBookingItem[])
          .filter((b) => !["contacted", "failed"].includes(b.status))
          .sort((a, b) =>
            (a.confirmedDateTime || a.dateTime || "9999").localeCompare(
              b.confirmedDateTime || b.dateTime || "9999",
            ),
          )
          .slice(0, 6);

        setState({
          total: Number(dash?.total || 0),
          ctvCustomers: Number(dash?.ctvCustomers || 0),
          processing: Number(dash?.processing || 0),
          completedCustomers: Number(dash?.completedCustomers || 0),
          totalBookings: Number(dash?.totalBookings || 0),
          openBookings: Number(dash?.openBookings || 0),
          todayBookings: Number(dash?.todayBookings || 0),
          overdueBookings: Number(dash?.overdueBookings || 0),
          completedBookings: Number(dash?.completedBookings || 0),
          upcomingBookings: rows,
          isLoading: false,
          isRefreshing: false,
          error: "",
        });
      } catch (err) {
        setState((prev) => ({
          ...prev,
          isLoading: false,
          isRefreshing: false,
          error: err instanceof Error ? err.message : "Không thể tải tổng quan dẫn khách.",
        }));
      }
    },
    [user, userData],
  );

  useEffect(() => {
    if (loading || !user || !userData) return;
    void loadAgentStats(false);
    const unsubscribe = watchDoc(
      doc(db, "customerAccessState", "records"),
      () => void loadAgentStats(false),
      () => {},
    );
    return () => unsubscribe();
  }, [loading, user?.uid, userData?.role, loadAgentStats]);

  const cards = [
    {
      title: "Khách được phân công",
      value: state.total,
      sub: `${state.ctvCustomers} khách CTV gửi · ${state.processing} đang chăm sóc`,
      href: `/${ADMIN_PATH}/users`,
      icon: Users,
      iconClass: "bg-teal-50 text-teal-600",
      subClass: "text-gray-600",
    },
    {
      title: "Lịch hẹn chưa dẫn",
      value: state.openBookings,
      sub: "Lịch mở cần xác nhận & dẫn xem",
      href: `/${ADMIN_PATH}/bookings`,
      icon: CalendarClock,
      iconClass: "bg-orange-50 text-orange-600",
      subClass: state.openBookings > 0 ? "text-orange-600" : "text-gray-500",
    },
    {
      title: "Lịch dẫn hôm nay",
      value: state.todayBookings,
      sub: "Theo múi giờ Việt Nam (+07)",
      href: `/${ADMIN_PATH}/bookings`,
      icon: Clock,
      iconClass: "bg-amber-50 text-amber-600",
      subClass: state.todayBookings > 0 ? "text-amber-700" : "text-gray-500",
    },
    {
      title: "Lịch quá hạn chưa đóng",
      value: state.overdueBookings,
      sub: state.overdueBookings > 0 ? "Cần cập nhật kết quả ngay" : "Không có lịch quá hạn",
      href: `/${ADMIN_PATH}/bookings`,
      icon: AlertCircle,
      iconClass: state.overdueBookings > 0 ? "bg-red-50 text-red-600" : "bg-gray-50 text-gray-500",
      subClass: state.overdueBookings > 0 ? "text-red-600" : "text-gray-500",
    },
    {
      title: "Đã dẫn thành công",
      value: state.completedBookings,
      sub: `Trên tổng ${state.totalBookings} lịch được giao`,
      href: `/${ADMIN_PATH}/bookings`,
      icon: CheckCircle2,
      iconClass: "bg-emerald-50 text-emerald-600",
      subClass: "text-emerald-700",
    },
    {
      title: "Khách đã chăm sóc xong",
      value: state.completedCustomers,
      sub: "Khách đã hoàn tất quy trình tư vấn",
      href: `/${ADMIN_PATH}/users`,
      icon: UserCheck,
      iconClass: "bg-blue-50 text-blue-600",
      subClass: "text-gray-600",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-3xl font-bold tracking-tight text-gray-900">
              Tổng quan dẫn khách
            </h2>
            <Badge variant="outline" className="border-teal-200 bg-teal-50 text-teal-700">
              CTV dẫn khách
            </Badge>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            Theo dõi nhanh toàn bộ khách hàng và lịch xem nhà được phân công cho bạn.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadAgentStats(true)}
          disabled={state.isLoading || state.isRefreshing}
        >
          <RefreshCcw className={`mr-2 h-4 w-4 ${state.isRefreshing ? "animate-spin" : ""}`} />
          {state.isRefreshing ? "Đang cập nhật..." : "Tải lại"}
        </Button>
      </div>

      {state.error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{state.error}</span>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.title} href={card.href} className="group block">
              <Card className="h-full border-gray-100 shadow-sm transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-gray-200 group-hover:shadow-md">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-bold uppercase tracking-wide text-gray-500">
                    {card.title}
                  </CardTitle>
                  <div className={`rounded-xl p-2.5 ${card.iconClass}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-baseline justify-between">
                    <span className="text-4xl font-black text-gray-900">
                      {state.isLoading ? "..." : card.value.toLocaleString("vi-VN")}
                    </span>
                    <ArrowRight className="h-4 w-4 text-gray-300 transition-transform group-hover:translate-x-1 group-hover:text-gray-600" />
                  </div>
                  <p className={`mt-2 text-xs font-medium ${card.subClass}`}>{card.sub}</p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      <Card className="border-gray-100 shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-base font-semibold text-gray-900">
              Lịch hẹn chưa dẫn sắp tới
            </CardTitle>
            <p className="mt-0.5 text-xs text-gray-500">
              Các lịch mở được giao cho bạn, ưu tiên theo thời gian hẹn gần nhất.
            </p>
          </div>
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/${ADMIN_PATH}/bookings`}>
              Xem tất cả lịch <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {state.isLoading ? (
            <p className="py-6 text-center text-sm text-gray-400">Đang tải lịch hẹn...</p>
          ) : state.upcomingBookings.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">
              Hiện chưa có lịch hẹn mở nào được phân công cho bạn.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {state.upcomingBookings.map((b) => {
                const guestName = b.clientName || b.name || "Khách hàng";
                const guestPhone = b.clientPhone || b.phone || "";
                return (
                  <div
                    key={b.id}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-gray-100 bg-gray-50/60 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-gray-900">{guestName}</p>
                        <p className="text-xs text-gray-600">
                          {formatDateTimeShort(b.confirmedDateTime || b.dateTime)} · Căn{" "}
                          <span className="font-semibold text-gray-900">
                            {b.apartmentCode || "N/A"}
                          </span>
                        </p>
                        {b.type === "ctv" && (
                          <p className="text-xs text-purple-600">
                            Nguồn: CTV {b.ctvName || "gửi khách"}
                          </p>
                        )}
                      </div>
                      <Badge variant="secondary" className="shrink-0 text-[11px]">
                        {BOOKING_STATUS_LABELS[b.status] || b.status}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {guestPhone && (
                        <>
                          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" asChild>
                            <a href={`tel:${guestPhone}`}>
                              <Phone className="mr-1 h-3 w-3 text-green-600" />
                              {guestPhone}
                            </a>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={() => {
                              navigator.clipboard.writeText(guestPhone);
                              toast({ title: "Đã sao chép SĐT khách" });
                            }}
                          >
                            <ClipboardCopy className="h-3 w-3" />
                          </Button>
                        </>
                      )}
                      {b.apartmentId && (
                        <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-xs" asChild>
                          <Link href={`/apartments/${b.apartmentId}`} target="_blank">
                            Xem căn <ExternalLink className="ml-1 h-3 w-3" />
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

type DashboardState = {
  totalApartments: number;
  pendingSubmissions: number;
  totalShortTerm: number;
  totalCustomers: number;
  registeredCustomers: number;
  leadCustomers: number;
  totalAccounts: number;
  totalCtv: number;
  totalAgents: number;
  totalAdmins: number;
  pendingBookings: number;
  todayBookings: number;
  unassignedBookings: number;
  pendingCtvRequests: number;
  pendingPartners: number;
  pendingStayBookings: number;
  adminsLoad: AdminLoad[];
  isLoading: boolean;
  isRefreshing: boolean;
  error: string;
};

const initialState: DashboardState = {
  totalApartments: 0,
  pendingSubmissions: 0,
  totalShortTerm: 0,
  totalCustomers: 0,
  registeredCustomers: 0,
  leadCustomers: 0,
  totalAccounts: 0,
  totalCtv: 0,
  totalAgents: 0,
  totalAdmins: 0,
  pendingBookings: 0,
  todayBookings: 0,
  unassignedBookings: 0,
  pendingCtvRequests: 0,
  pendingPartners: 0,
  pendingStayBookings: 0,
  adminsLoad: [],
  isLoading: true,
  isRefreshing: false,
  error: "",
};

export default function AdminDashboardPage() {
  const { user, userData, loading } = useAuth();
  const [stats, setStats] = useState<DashboardState>(initialState);
  const isAgent = userData?.role === "agent";

  const userUid = user?.uid ?? "";
  const userRole = userData?.role ?? "";

  const fetchStats = useCallback(
    async (isManualRefresh = false) => {
      if (!userUid || !userRole || userRole === "agent") return;
      setStats((prev) => ({
        ...prev,
        isLoading: prev.isLoading && !isManualRefresh,
        isRefreshing: isManualRefresh,
        error: "",
      }));

      try {
        const aptCol = collection(db, "apartments");
        const shortCol = collection(db, "short_term_apartments");

        const [
          totalApartments,
          pendingLongSubmissions,
          pendingShortSubmissions,
          totalShortTerm,
          pendingStayBookings,
          opDashboard,
          userListRes,
          bookingsRes,
          partnersRes,
        ] = await Promise.all([
          safeCount("apartments", () => getCountFromServer(aptCol)),
          safeCount("apartments_pending", () =>
            getCountFromServer(query(aptCol, where("submissionStatus", "==", "pending"))),
          ),
          safeCount("short_term_pending", () =>
            getCountFromServer(query(shortCol, where("submissionStatus", "==", "pending"))),
          ),
          safeCount("short_term_apartments", () => getCountFromServer(shortCol)),
          safeCount("stay_bookings", () =>
            getCountFromServer(
              query(collection(db, "stay_bookings"), where("status", "==", "pending")),
            ),
          ),
          operationsApi("dashboard").catch(() => null),
          customerAccessApi("list").catch(() => ({ rows: [] })),
          customerAccessApi("bookings").catch(() => ({ rows: [] })),
          customerAccessApi("partners").catch(() => ({ partners: [] })),
        ]);

        const accountRows = (userListRes?.rows || []) as Array<{
          role?: string;
          requestStatus?: string;
        }>;
        const bookingRows = (bookingsRes?.rows || []) as Array<{ status?: string }>;
        const partnerRows = (partnersRes?.partners || []) as Array<{ status?: string }>;

        const registeredCustomers =
          typeof opDashboard?.accounts === "number"
            ? opDashboard.accounts
            : accountRows.filter((r) => r.role === "user").length;
        const leadCustomers = typeof opDashboard?.leads === "number" ? opDashboard.leads : 0;
        const totalCustomers =
          typeof opDashboard?.total === "number"
            ? opDashboard.total
            : registeredCustomers + leadCustomers;

        setStats({
          totalApartments,
          pendingSubmissions: pendingLongSubmissions + pendingShortSubmissions,
          totalShortTerm,
          totalCustomers,
          registeredCustomers,
          leadCustomers,
          totalAccounts: accountRows.length,
          totalCtv: accountRows.filter((r) => r.role === "collaborator").length,
          totalAgents: accountRows.filter((r) => r.role === "agent").length,
          totalAdmins: accountRows.filter((r) => r.role === "admin" || r.role === "director").length,
          pendingBookings: bookingRows.filter((r) => r.status === "pending").length,
          todayBookings: typeof opDashboard?.todayBookings === "number" ? opDashboard.todayBookings : 0,
          unassignedBookings:
            typeof opDashboard?.unassignedBookings === "number"
              ? opDashboard.unassignedBookings
              : 0,
          pendingCtvRequests: accountRows.filter((r) => r.requestStatus === "pending").length,
          pendingPartners: partnerRows.filter((p) => p.status === "pending").length,
          pendingStayBookings,
          adminsLoad: Array.isArray(opDashboard?.admins) ? opDashboard.admins : [],
          isLoading: false,
          isRefreshing: false,
          error: "",
        });
      } catch (err) {
        console.error("Admin dashboard fetch:", err);
        setStats((prev) => ({
          ...prev,
          isLoading: false,
          isRefreshing: false,
          error: "Không thể tải đầy đủ số liệu tổng quan. Vui lòng thử lại.",
        }));
      }
    },
    [userUid, userRole],
  );

  useEffect(() => {
    if (loading || !userUid || !userRole || isAgent) return;
    void fetchStats(false);
  }, [loading, userUid, userRole, isAgent, fetchStats]);

  if (isAgent) {
    return <AgentOverviewDashboard />;
  }

  const cards = [
    {
      title: "Tổng số căn hộ",
      value: stats.totalApartments,
      sub: `${stats.totalShortTerm} căn ngắn hạn · Đang hoạt động`,
      href: `/${ADMIN_PATH}/apartments`,
      icon: Building2,
      iconClass: "bg-blue-50 text-blue-600",
      subClass: "text-green-600",
      subIcon: TrendingUp,
    },
    {
      title: "Tổng khách hàng",
      value: stats.totalCustomers,
      sub: `${stats.registeredCustomers} tài khoản · ${stats.leadCustomers} khách từ lịch & CTV`,
      href: `/${ADMIN_PATH}/users`,
      icon: Users,
      iconClass: "bg-amber-50 text-amber-600",
      subClass: "text-gray-600",
      subIcon: Activity,
    },
    {
      title: "Lịch hẹn chờ duyệt",
      value: stats.pendingBookings,
      sub: `${stats.todayBookings} lịch hôm nay · ${stats.unassignedBookings} chưa phân công`,
      href: `/${ADMIN_PATH}/bookings`,
      icon: CalendarClock,
      iconClass: "bg-orange-50 text-orange-600",
      subClass: stats.pendingBookings > 0 ? "text-orange-600" : "text-gray-500",
      subIcon: Activity,
    },
    {
      title: "Đặt phòng ngắn hạn chờ duyệt",
      value: stats.pendingStayBookings,
      sub: "Đơn lưu trú cần xác nhận",
      href: `/${ADMIN_PATH}/stay-bookings`,
      icon: BedDouble,
      iconClass: "bg-rose-50 text-rose-600",
      subClass: stats.pendingStayBookings > 0 ? "text-rose-600" : "text-gray-500",
      subIcon: Activity,
    },
    {
      title: "CTV, CTV dẫn khách & Tài khoản",
      value: stats.totalAccounts,
      sub: `${stats.totalCtv} CTV · ${stats.totalAgents} CTV dẫn khách · ${stats.totalAdmins} quản trị`,
      href: `/${ADMIN_PATH}/users?tab=accounts`,
      icon: UserCheck,
      iconClass: "bg-purple-50 text-purple-600",
      subClass: stats.pendingCtvRequests > 0 ? "text-purple-600" : "text-gray-600",
      subIcon: Activity,
    },
    {
      title: "Tin đăng & Đối tác chờ duyệt",
      value: stats.pendingSubmissions + stats.pendingPartners,
      sub: `${stats.pendingSubmissions} tin chờ duyệt · ${stats.pendingPartners} đơn đối tác`,
      href:
        stats.pendingSubmissions > 0
          ? `/${ADMIN_PATH}/submissions`
          : `/${ADMIN_PATH}/partners`,
      icon: CheckSquare,
      iconClass: "bg-emerald-50 text-emerald-600",
      subClass:
        stats.pendingSubmissions + stats.pendingPartners > 0
          ? "text-emerald-600"
          : "text-gray-500",
      subIcon: Activity,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-3xl font-bold tracking-tight text-gray-900">
              Tổng quan
            </h2>
            <Badge
              variant="outline"
              className={
                userData?.role === "director"
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : "border-blue-200 bg-blue-50 text-blue-700"
              }
            >
              {userData?.role === "director" ? "Giám đốc" : "Quản trị viên"}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            Báo cáo nhanh hoạt động hệ thống Hanoi Residences · Bấm vào từng thẻ để mở trang xử lý.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchStats(true)}
            disabled={stats.isLoading || stats.isRefreshing}
          >
            <RefreshCcw
              className={`mr-2 h-4 w-4 ${stats.isRefreshing ? "animate-spin" : ""}`}
            />
            {stats.isRefreshing ? "Đang cập nhật..." : "Tải lại"}
          </Button>
          <Button size="sm" asChild className="bg-[#cda533] text-white hover:bg-[#b8922a]">
            <Link href={`/${ADMIN_PATH}/apartments/new`}>
              <PlusCircle className="mr-2 h-4 w-4" />
              Thêm căn hộ mới
            </Link>
          </Button>
        </div>
      </div>

      {stats.error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{stats.error}</span>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => {
          const Icon = card.icon;
          const SubIcon = card.subIcon;
          return (
            <Link key={card.title} href={card.href} className="group block">
              <Card className="h-full border-gray-100 shadow-sm transition-all duration-200 group-hover:-translate-y-0.5 group-hover:border-gray-200 group-hover:shadow-md">
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-xs font-bold uppercase tracking-wide text-gray-500">
                    {card.title}
                  </CardTitle>
                  <div className={`rounded-xl p-2.5 ${card.iconClass}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-baseline justify-between">
                    <span className="text-4xl font-black text-gray-900">
                      {stats.isLoading ? "..." : card.value.toLocaleString("vi-VN")}
                    </span>
                    <ArrowRight className="h-4 w-4 text-gray-300 transition-transform group-hover:translate-x-1 group-hover:text-gray-600" />
                  </div>
                  <p className={`mt-2 flex items-center text-xs font-medium ${card.subClass}`}>
                    <SubIcon className="mr-1.5 h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{card.sub}</span>
                  </p>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      <AdminCommissionRevenueWidget />

      <AdminTelegramBotWidget />

      <Card className="border-gray-100 shadow-sm">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold text-gray-900">
            Truy cập nhanh khu vực quản lý
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/${ADMIN_PATH}/users`}>
              <Users className="mr-2 h-4 w-4 text-amber-600" />
              Quản lý Khách hàng &amp; Tài khoản
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/${ADMIN_PATH}/bookings`}>
              <CalendarCheck className="mr-2 h-4 w-4 text-orange-600" />
              Quản lý lịch hẹn
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/${ADMIN_PATH}/access`}>
              <ShieldCheck className="mr-2 h-4 w-4 text-blue-600" />
              Trung tâm Điều hành
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/${ADMIN_PATH}/bookings?filter=followup`}>
              <BellRing className="mr-2 h-4 w-4 text-red-600" />
              Kiểm tra &amp; thúc giục lịch
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/${ADMIN_PATH}/submissions`}>
              <CheckSquare className="mr-2 h-4 w-4 text-emerald-600" />
              Duyệt tin đăng
            </Link>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/${ADMIN_PATH}/short-term`}>
              <BedDouble className="mr-2 h-4 w-4 text-rose-600" />
              Căn hộ ngắn hạn
            </Link>
          </Button>
        </CardContent>
      </Card>

      {!stats.isLoading && stats.adminsLoad.length > 0 && (
        <Card className="border-gray-100 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base font-semibold text-gray-900">
                Công việc hiện tại theo nhân sự &amp; đội dẫn khách
              </CardTitle>
              <p className="mt-0.5 text-xs text-gray-500">
                Số khách hàng &amp; lịch xem nhà đang được giao phụ trách.
              </p>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link href={`/${ADMIN_PATH}/access`}>
                Phân công chi tiết <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {stats.adminsLoad.map((a) => {
                const needAttention = (a.unconfirmed || 0) > 0 || a.overdue > 0;
                return (
                <div
                  key={a.uid}
                  className={`rounded-lg border p-3.5 flex flex-col justify-between gap-2.5 ${
                    a.overdue > 0
                      ? "border-red-200 bg-red-50/30"
                      : needAttention
                        ? "border-amber-200 bg-amber-50/30"
                        : "border-gray-100 bg-gray-50/60"
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate font-semibold text-gray-900">
                        {a.displayName}
                      </p>
                      <Badge
                        variant="outline"
                        className={
                          a.role === "agent"
                            ? "border-teal-200 bg-teal-50 text-teal-700 text-[10px]"
                            : a.role === "director"
                              ? "border-amber-200 bg-amber-50 text-amber-800 text-[10px]"
                              : "border-blue-200 bg-blue-50 text-blue-700 text-[10px]"
                        }
                      >
                        {a.role === "agent" ? "CTV dẫn khách" : a.role === "director" ? "Giám đốc" : "Admin"}
                      </Badge>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                      <Badge variant="secondary">{a.customers} khách</Badge>
                      <Badge variant="outline">{a.active} lịch mở</Badge>
                      {(a.unconfirmed || 0) > 0 && (
                        <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">
                          {a.unconfirmed} chưa xác nhận
                        </Badge>
                      )}
                      {a.today > 0 && (
                        <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
                          {a.today} hôm nay
                        </Badge>
                      )}
                      {a.overdue > 0 && (
                        <Badge variant="destructive">{a.overdue} quá hạn</Badge>
                      )}
                      {(a.reminded || 0) > 0 && (
                        <Badge className="bg-orange-100 text-orange-800 hover:bg-orange-100">
                          {a.reminded} đã nhắc
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="pt-1 border-t border-gray-200/60 flex justify-end">
                    <Link
                      href={`/${ADMIN_PATH}/bookings?assignee=${a.uid}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#b88e22] hover:text-[#967016]"
                    >
                      <BellRing className="h-3.5 w-3.5" />
                      Kiểm tra &amp; nhắc nhở <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
