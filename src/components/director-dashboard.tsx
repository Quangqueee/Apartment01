'use client';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarCheck,
  CalendarClock,
  RefreshCcw,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import { useDirectorResource } from '@/hooks/use-director-resource';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ADMIN_PATH } from '@/lib/constants';

type AdminStat = {
  uid: string;
  displayName: string;
  email?: string;
  role?: string;
  customers: number;
  processing: number;
  active: number;
  today: number;
  overdue: number;
  unconfirmed?: number;
  reminded?: number;
};

type Dashboard = {
  total: number;
  accounts: number;
  leads: number;
  newCustomers: number;
  unknownAge: number;
  unassigned: number;
  processing: number;
  todayBookings: number;
  unassignedBookings: number;
  unconfirmedBookings?: number;
  overdueBookings?: number;
  baselineReady: boolean;
  admins: AdminStat[];
};

function formatStaffName(a: AdminStat) {
  const name = (a.displayName || '').trim();
  const isRawUid = !name || name === a.uid || (/^[A-Za-z0-9]{20,}$/.test(name) && !name.includes(' '));
  if (!isRawUid) return name;
  if (a.email) return a.email;
  return `Tài khoản chưa đặt tên (${a.uid.slice(0, 6)}…${a.uid.slice(-4)})`;
}

export default function DirectorDashboard({ navigate }: { navigate: (tab: string) => void }) {
  const { data, loading, error, refreshing, reload } = useDirectorResource<Dashboard>('dashboard');
  if (loading) return <p role="status" className="py-8 text-sm text-muted-foreground">Đang tổng hợp vận hành…</p>;
  if (error || !data) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50/50 p-4 space-y-3">
        <p className="text-sm text-red-700">{error || 'Chưa có dữ liệu.'}</p>
        <Button size="sm" variant="outline" onClick={reload}>Thử lại</Button>
      </div>
    );
  }

  const followUpTotal = (data.unconfirmedBookings || 0) + (data.overdueBookings || 0);
  const sortedAdmins = [...data.admins].sort(
    (a, b) =>
      b.overdue - a.overdue ||
      (b.unconfirmed || 0) - (a.unconfirmed || 0) ||
      b.active - a.active ||
      formatStaffName(a).localeCompare(formatStaffName(b), 'vi'),
  );

  const metrics = [
    {
      label: 'Lịch mở chưa giao',
      count: data.unassignedBookings,
      desc: 'Lịch xem nhà đang mở nhưng chưa có người dẫn.',
      icon: CalendarClock,
      accent: data.unassignedBookings > 0 ? 'border-amber-200 bg-amber-50/40' : '',
      iconClass: 'bg-amber-100 text-amber-700',
      action: () => navigate('settings'),
      actionLabel: 'Điều phối ngay',
    },
    {
      label: 'Lịch cần thúc giục',
      count: followUpTotal,
      desc: `${data.unconfirmedBookings || 0} chưa xác nhận · ${data.overdueBookings || 0} quá hạn chưa đóng.`,
      icon: BellRing,
      accent: followUpTotal > 0 ? 'border-red-200 bg-red-50/40' : '',
      iconClass: 'bg-red-100 text-red-600',
      href: `/${ADMIN_PATH}/bookings?filter=followup`,
      actionLabel: 'Kiểm tra & nhắc nhở',
    },
    {
      label: 'Lịch hẹn hôm nay',
      count: data.todayBookings,
      desc: 'Lịch xem nhà diễn ra trong hôm nay (không tính lịch hủy).',
      icon: CalendarCheck,
      accent: '',
      iconClass: 'bg-indigo-100 text-indigo-700',
      href: `/${ADMIN_PATH}/bookings`,
      actionLabel: 'Xem bảng lịch hẹn',
    },
    {
      label: 'Khách chưa giao',
      count: data.unassigned,
      desc: 'Khách hàng và nguồn khách chưa có nhân sự chăm sóc.',
      icon: UserX,
      accent: '',
      iconClass: 'bg-orange-100 text-orange-700',
      action: () => navigate('customers'),
      actionLabel: 'Phân công khách',
    },
    {
      label: 'Khách đang chăm sóc',
      count: data.processing,
      desc: 'Đã giao cho đội ngũ, đang ở trạng thái tiếp nhận / liên hệ.',
      icon: UserCheck,
      accent: '',
      iconClass: 'bg-emerald-100 text-emerald-700',
      action: () => navigate('customers'),
      actionLabel: 'Theo dõi tiến độ',
    },
    {
      label: 'Tổng khách hàng',
      count: data.total,
      desc: `${data.accounts} hồ sơ tài khoản và ${data.leads} nguồn khách chưa liên kết UID.`,
      icon: Users,
      accent: '',
      iconClass: 'bg-blue-100 text-blue-700',
      action: () => navigate('customers'),
      actionLabel: 'Mở danh sách',
    },
  ];

  return (
    <div className="space-y-6 overflow-x-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Tổng quan vận hành</h2>
          <p className="text-xs text-muted-foreground">
            Ưu tiên hiển thị các đầu việc tồn đọng, lịch cần thúc giục và tải công việc của từng nhân sự.
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={refreshing} onClick={reload}>
          <RefreshCcw className={`mr-1.5 h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Đang cập nhật…' : 'Làm mới'}
        </Button>
      </div>

      {(!data.baselineReady || !!data.unknownAge) && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p>
            Có <strong>{data.unknownAge}</strong> nguồn khách chưa đủ mốc thời gian cũ/mới. Hệ thống vẫn giữ nguyên chủ quản lý đã xác minh.
          </p>
        </div>
      )}

      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <Card key={m.label} className={`shadow-sm transition-shadow hover:shadow ${m.accent}`}>
              <CardContent className="flex h-full flex-col justify-between gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {m.label}
                    </p>
                    <p className="text-3xl font-bold tracking-tight text-gray-900">{m.count}</p>
                  </div>
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${m.iconClass}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{m.desc}</p>
                <div className="pt-1">
                  {m.href ? (
                    <Link
                      href={m.href}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#b88e22] hover:text-[#967016]"
                    >
                      {m.actionLabel} <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={m.action}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#b88e22] hover:text-[#967016]"
                    >
                      {m.actionLabel} <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-gray-900">Giám sát nhân sự &amp; CTV dẫn khách</h3>
            <p className="text-xs text-muted-foreground">
              Tự động xếp người có lịch quá hạn / chưa xác nhận lên đầu để dễ kiểm soát và nhắc nhở kịp thời.
            </p>
          </div>
          <Button size="sm" variant="outline" asChild>
            <Link href={`/${ADMIN_PATH}/bookings?filter=followup`}>
              <BellRing className="mr-1.5 h-3.5 w-3.5 text-red-600" />
              Mở tất cả lịch cần thúc giục
            </Link>
          </Button>
        </div>

        {!sortedAdmins.length && (
          <Card>
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              Chưa có Admin nội bộ.
            </CardContent>
          </Card>
        )}

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {sortedAdmins.map((a) => {
            const hasOverdue = a.overdue > 0;
            const hasUnconfirmed = (a.unconfirmed || 0) > 0;
            return (
              <Card
                key={a.uid}
                className={`shadow-sm ${
                  hasOverdue
                    ? 'border-red-200 bg-red-50/25'
                    : hasUnconfirmed
                      ? 'border-amber-200 bg-amber-50/25'
                      : 'border-gray-200'
                }`}
              >
                <CardContent className="flex h-full flex-col justify-between gap-3 p-4">
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-gray-900">{formatStaffName(a)}</p>
                        {a.email && formatStaffName(a) !== a.email && (
                          <p className="truncate text-[11px] text-muted-foreground">{a.email}</p>
                        )}
                      </div>
                      {a.role && (
                        <Badge
                          variant="outline"
                          className={
                            a.role === 'agent'
                              ? 'shrink-0 border-teal-200 bg-teal-50 text-teal-700 text-[10px]'
                              : a.role === 'director'
                                ? 'shrink-0 border-amber-200 bg-amber-50 text-amber-800 text-[10px]'
                                : 'shrink-0 border-blue-200 bg-blue-50 text-blue-700 text-[10px]'
                          }
                        >
                          {a.role === 'agent' ? 'CTV dẫn khách' : a.role === 'director' ? 'Giám đốc' : 'Admin'}
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-xs">
                      <Badge variant="secondary">{a.customers} khách ({a.processing} đang xử lý)</Badge>
                      <Badge variant="outline">{a.active} lịch mở</Badge>
                      {hasUnconfirmed && (
                        <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">
                          {a.unconfirmed} chưa xác nhận
                        </Badge>
                      )}
                      {a.today > 0 && (
                        <Badge className="bg-blue-100 text-blue-800 hover:bg-blue-100">
                          {a.today} hôm nay
                        </Badge>
                      )}
                      {hasOverdue && (
                        <Badge variant="destructive">{a.overdue} quá hạn</Badge>
                      )}
                      {!!a.reminded && (
                        <Badge className="bg-orange-100 text-orange-800 hover:bg-orange-100">
                          {a.reminded} đã nhắc
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-gray-100 pt-2.5 text-xs">
                    <span className="text-muted-foreground">
                      {hasOverdue ? 'Cần đôn đốc ngay' : hasUnconfirmed ? 'Có lịch chờ chốt giờ' : 'Tiến độ ổn định'}
                    </span>
                    <Link
                      href={`/${ADMIN_PATH}/bookings?assignee=${a.uid}`}
                      className="inline-flex items-center gap-1 font-semibold text-[#b88e22] hover:underline"
                    >
                      Xem lịch &amp; nhắc nhở <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}
