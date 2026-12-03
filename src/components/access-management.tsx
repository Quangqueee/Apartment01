'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  CalendarCheck,
  History,
  LayoutDashboard,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react';
import CustomerAccessManager from '@/components/customer-access-manager';
import DirectorAccountDirectory from '@/components/director-account-directory';
import BookingAssignmentManager from '@/components/booking-assignment-manager';
import DirectorActivity from '@/components/director-activity';
import DirectorDashboard from '@/components/director-dashboard';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/context/auth-context';
import { accessApi } from '@/lib/access-client';
import { useDirectorResource } from '@/hooks/use-director-resource';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { ADMIN_PATH } from '@/lib/constants';

type Account = { uid: string; label: string; role: string; email?: string };
const emptyAccounts: Account[] = [];

export default function AccessManagement() {
  const { user, userData, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const director = userData?.role === 'director';
  const staff = director || userData?.role === 'admin';
  const { data, loading, reload: load } = useDirectorResource<{ accounts: Account[] }>('overview');
  const accounts = data?.accounts || emptyAccounts;
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('dashboard');
  const [bookingKeys, setBookingKeys] = useState<string[] | null>(null);

  const currentAdmins = accounts.filter((a) => a.role === 'admin' && a.uid !== user?.uid);

  useEffect(() => {
    if (!director && tab === 'history') setTab('dashboard');
  }, [director, tab]);

  const run = async (action: string, values: Record<string, unknown>) => {
    setBusy(true);
    try {
      await accessApi(action, values);
      toast({ title: 'Đã cập nhật thành công' });
      await load();
    } catch (e) {
      toast({ variant: 'destructive', title: e instanceof Error ? e.message : 'Không thể xử lý' });
    } finally {
      setBusy(false);
    }
  };

  if (authLoading || loading) return <p role="status" className="py-8 text-sm text-muted-foreground">Đang tải trung tâm điều hành…</p>;
  if (!staff) return <p role="alert" className="text-red-600">Không có quyền truy cập.</p>;

  return (
    <div className="space-y-5 overflow-x-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">
              {director ? 'Điều hành của Giám đốc' : 'Trung tâm điều hành'}
            </h1>
            <Badge
              variant="outline"
              className={
                director
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-blue-200 bg-blue-50 text-blue-700'
              }
            >
              {director ? 'Toàn quyền Giám đốc' : 'Quyền vận hành Admin'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {director
              ? 'Giám sát nhân sự, điều phối lịch dẫn khách, phân công khách hàng, kiểm soát đội ngũ Admin và nhật ký bảo mật.'
              : 'Điều phối lịch dẫn khách, phân công khách hàng cho CTV dẫn khách và quản lý vai trò người dùng. Nâng/truất quyền Admin và nhật ký bảo mật thuộc Giám đốc.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" asChild>
            <Link href={`/${ADMIN_PATH}/bookings?filter=followup`}>
              <CalendarCheck className="mr-1.5 h-4 w-4 text-[#cda533]" />
              Bảng lịch hẹn &amp; nhắc nhở
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href={`/${ADMIN_PATH}/users`}>
              <Users className="mr-1.5 h-4 w-4 text-blue-600" />
              Danh sách Khách hàng
            </Link>
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="space-y-5">
        <TabsList
          className={`grid h-auto w-full grid-cols-2 gap-1 rounded-xl border border-gray-200 bg-white p-1.5 shadow-sm sm:grid-cols-3 ${
            director ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
          }`}
        >
          <TabsTrigger
            value="dashboard"
            className="flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-semibold data-[state=active]:bg-gray-900 data-[state=active]:text-white"
          >
            <LayoutDashboard className="h-4 w-4" />
            <span>Tổng quan vận hành</span>
          </TabsTrigger>
          <TabsTrigger
            value="settings"
            className="flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-semibold data-[state=active]:bg-gray-900 data-[state=active]:text-white"
          >
            <CalendarCheck className="h-4 w-4" />
            <span>Điều phối lịch dẫn</span>
          </TabsTrigger>
          <TabsTrigger
            value="customers"
            className="flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-semibold data-[state=active]:bg-gray-900 data-[state=active]:text-white"
          >
            <Users className="h-4 w-4" />
            <span>Khách hàng tập trung</span>
          </TabsTrigger>
          <TabsTrigger
            value="accounts"
            className="flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-semibold data-[state=active]:bg-gray-900 data-[state=active]:text-white"
          >
            <UserCog className="h-4 w-4" />
            <span>Nhân sự &amp; Phân quyền</span>
          </TabsTrigger>
          {director && (
            <TabsTrigger
              value="history"
              className="flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-semibold data-[state=active]:bg-gray-900 data-[state=active]:text-white"
            >
              <History className="h-4 w-4" />
              <span>Lịch sử thao tác</span>
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="dashboard">
          <DirectorDashboard navigate={setTab} />
        </TabsContent>

        <TabsContent value="settings">
          <BookingAssignmentManager
            customerBookingKeys={bookingKeys}
            clearCustomer={() => setBookingKeys(null)}
          />
        </TabsContent>

        <TabsContent value="customers">
          <CustomerAccessManager
            accounts={accounts}
            openBookings={(keys) => {
              setBookingKeys(keys.length ? keys : null);
              setTab('settings');
            }}
          />
        </TabsContent>

        <TabsContent value="accounts" className="space-y-5">
          {director && (
            <Card className="border-red-200/80 bg-red-50/20 shadow-sm">
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-red-600" />
                    <h2 className="text-sm font-bold text-gray-900">
                      Kiểm soát nhanh tài khoản Admin ({currentAdmins.length}) · Chỉ Giám đốc
                    </h2>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Truất quyền sẽ hạ ngay về Khách hàng, thu hồi quyền phụ &amp; đăng xuất phiên hiện tại.
                  </span>
                </div>
                {!currentAdmins.length ? (
                  <p className="text-xs text-muted-foreground">Hiện chưa có tài khoản Admin nào khác.</p>
                ) : (
                  <div className="grid gap-2.5 md:grid-cols-2">
                    {currentAdmins.map((a) => (
                      <div
                        key={a.uid}
                        className="flex flex-col justify-between gap-2 rounded-xl border border-gray-200 bg-white p-3 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                            <p className="truncate text-sm font-semibold text-gray-900">{a.label}</p>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">{a.email || a.uid}</p>
                        </div>
                        <div className="flex flex-wrap gap-1.5 shrink-0">
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Truất quyền Admin của ${a.label}? Tài khoản sẽ hạ ngay về Khách hàng, thu hồi quyền phụ và đăng xuất phiên hiện tại.`,
                                )
                              ) {
                                void run('revoke-admin', { uid: a.uid, disableAuth: false });
                              }
                            }}
                          >
                            Truất quyền Admin
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Truất quyền Admin VÀ khóa đăng nhập của ${a.label}? Tài khoản sẽ mất quyền ngay và không thể đăng nhập lại cho tới khi Giám đốc mở khóa.`,
                                )
                              ) {
                                void run('revoke-admin', { uid: a.uid, disableAuth: true });
                              }
                            }}
                          >
                            Truất &amp; Khóa
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          <DirectorAccountDirectory />
        </TabsContent>

        {director && (
          <TabsContent value="history">
            <DirectorActivity accounts={accounts} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
