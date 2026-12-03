'use client';
import { useState } from 'react';
import { RefreshCcw } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { useDirectorResource } from '@/hooks/use-director-resource';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { searchText, WORK_TIME_ZONE } from '@/lib/booking-workflow';

type Event = {
  id: string;
  actorUid: string;
  action: string;
  count: number;
  target: string[];
  createdAt: { seconds: number } | null;
};

const labels: Record<string, string> = {
  'booking-work-assign': 'Giao / đổi người dẫn khách',
  'booking-work-unassign': 'Bỏ phân công lịch hẹn',
  'booking-reminder': 'Nhắc nhở / thúc giục lịch hẹn',
  'customer-work-assign': 'Giao / chuyển khách phụ trách',
  'customer-view-grant': 'Cấp quyền xem khách',
  'customer-view-revoke': 'Thu hồi quyền riêng',
  'customer-create': 'Thêm nguồn khách',
  'customer-progress': 'Cập nhật tiến độ khách',
  'customer-lead-legacy-baseline': 'Chốt nguồn khách cũ',
  'customer-lead-legacy-rollback': 'Rollback nguồn khách cũ',
  'customer-view-add': 'Cấp quyền xem khách hàng',
  'customer-view-remove': 'Thu hồi quyền xem riêng',
  'role-change': 'Đổi vai trò tài khoản',
  'operator-role-change': 'Operator đổi vai trò',
  'owner-assign': 'Phân công chủ quản lý',
  'share-approved': 'Duyệt chia sẻ',
  'share-rejected': 'Từ chối chia sẻ',
  'share-replaced': 'Cập nhật quyền xem danh sách',
  'share-request': 'Tạo đề nghị',
  'phone-update': 'Cập nhật liên hệ chủ nhà',
  'customer-legacy-baseline': 'Chốt khách hàng cũ',
  'legacy-admin-read-restore': 'Khôi phục quyền Admin cũ',
  'admin-revoked': 'Truất quyền Admin',
  'account-disabled': 'Khóa đăng nhập tài khoản',
  'account-enabled': 'Mở khóa đăng nhập tài khoản',
};

function actionCategory(action: string): 'assign' | 'remind' | 'security' | 'other' {
  if (action === 'booking-reminder') return 'remind';
  if (['booking-work-assign', 'booking-work-unassign', 'customer-work-assign', 'customer-progress', 'customer-create'].includes(action)) {
    return 'assign';
  }
  if (['role-change', 'operator-role-change', 'admin-revoked', 'account-disabled', 'account-enabled', 'phone-update'].includes(action)) {
    return 'security';
  }
  return 'other';
}

function actionBadgeClass(action: string) {
  if (['admin-revoked', 'account-disabled'].includes(action)) return 'border-red-200 bg-red-50 text-red-700';
  if (action === 'booking-reminder') return 'border-orange-200 bg-orange-50 text-orange-800';
  if (['booking-work-assign', 'customer-work-assign'].includes(action)) return 'border-teal-200 bg-teal-50 text-teal-700';
  if (['role-change', 'account-enabled'].includes(action)) return 'border-blue-200 bg-blue-50 text-blue-700';
  return 'border-gray-200 bg-gray-50 text-gray-700';
}

export default function DirectorActivity({ accounts }: { accounts: { uid: string; label: string }[] }) {
  const { userData } = useAuth();
  const { data, loading, refreshing, error, reload } = useDirectorResource<{ events: Event[] }>('history');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | 'assign' | 'remind' | 'security'>('all');

  if (userData?.role !== 'director') return <p role="alert">Chỉ Giám đốc mới xem được lịch sử thao tác.</p>;

  const name = (uid: string) => accounts.find((a) => a.uid === uid)?.label || uid || 'Chưa xác định';
  const visible = (data?.events || []).filter((e) => {
    if (category !== 'all' && actionCategory(e.action) !== category) return false;
    return searchText(`${labels[e.action] || e.action} ${name(e.actorUid)} ${e.target.join(' ')}`).includes(searchText(search));
  });

  if (loading) return <p role="status" className="py-8 text-sm text-muted-foreground">Đang tải lịch sử…</p>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Lịch sử phân công và bảo mật</h2>
          <p className="text-xs text-muted-foreground">
            50 sự kiện gần nhất · chỉ Giám đốc xem (phân công, thúc giục lịch, đổi vai trò, truất quyền, khóa tài khoản).
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={refreshing} onClick={reload}>
          <RefreshCcw className={`mr-1.5 h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Làm mới
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ['all', 'Tất cả'],
            ['assign', 'Phân công & Tiến độ'],
            ['remind', 'Nhắc nhở / Thúc giục'],
            ['security', 'Phân quyền & Bảo mật'],
          ] as const
        ).map(([key, title]) => (
          <Button
            key={key}
            size="sm"
            variant={category === key ? 'default' : 'outline'}
            onClick={() => setCategory(key)}
          >
            {title}
          </Button>
        ))}
      </div>

      <Input
        className="text-sm bg-white"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Tìm hành động, người thao tác hoặc mã bản ghi..."
        aria-label="Tìm lịch sử phân công"
      />

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!visible.length && <p className="py-8 text-center text-sm text-muted-foreground">Không có sự kiện phù hợp.</p>}

      <div className="space-y-2.5">
        {visible.map((e) => (
          <Card key={e.id} className="shadow-sm">
            <CardContent className="p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className={`text-xs font-semibold ${actionBadgeClass(e.action)}`}>
                    {labels[e.action] || e.action}
                  </Badge>
                  <span className="text-sm font-semibold text-gray-900">{name(e.actorUid)}</span>
                  <span className="text-xs text-muted-foreground">· {e.count} đối tượng</span>
                </div>
                <span className="text-xs text-muted-foreground">
                  {e.createdAt
                    ? new Intl.DateTimeFormat('vi-VN', {
                        timeZone: WORK_TIME_ZONE,
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }).format(new Date(e.createdAt.seconds * 1000))
                    : 'Chưa có thời gian'}
                </span>
              </div>
              {e.target.length > 0 && (
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer hover:text-gray-700">Xem mã đối tượng ({e.target.length})</summary>
                  <div className="mt-1 space-y-0.5 pl-2">
                    {e.target.map((path) => (
                      <p key={path} className="break-all font-mono text-[11px]">
                        {path}
                      </p>
                    ))}
                  </div>
                </details>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
