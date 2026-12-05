'use client';
import { useState } from 'react';
import { useDirectorResource } from '@/hooks/use-director-resource';
import { searchText } from '@/lib/booking-workflow';
import { useAuth } from '@/context/auth-context';
import { accessApi } from '@/lib/access-client';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

type Account = { uid: string; displayName: string; email: string; role: string; ownerAdminId?: string; hasProfile: boolean; hasAuth: boolean; disabled: boolean };
type Directory = { accounts: Account[]; counts: { total: number; authentication: number; profiles: number; withoutProfile: number; withoutAuth: number; customers: number; collaborators: number; agents?: number; admins: number; unclassified: number } };
const roles: Record<string, string> = { user: 'Khách hàng', collaborator: 'CTV', agent: 'CTV dẫn khách', admin: 'Admin', director: 'Giám đốc', landlord: 'Chủ nhà', unclassified: 'Chưa xác định vai trò' };
export default function DirectorAccountDirectory() {
  const { user, userData } = useAuth();
  const { toast } = useToast();
  const { data: directory, loading, refreshing, error, reload: load } = useDirectorResource<Directory>('accounts');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const director = userData?.role === 'director';
  const staff = director || userData?.role === 'admin';
  if (!staff) return null;
  if (loading) return <p role="status">Đang đối chiếu tài khoản đăng nhập và hồ sơ…</p>;
  if (!directory) return <div role="alert" className="space-y-3"><p>{error}</p><Button onClick={load}>Thử lại</Button></div>;

  const revokeAdmin = async (account: Account, disableAuth = false) => {
    const label = account.displayName || account.email || account.uid;
    const ok = window.confirm(
      disableAuth
        ? `Truất quyền Admin và KHÓA ĐĂNG NHẬP của ${label}? Tài khoản sẽ mất quyền ngay lập tức, bị đăng xuất và không thể đăng nhập lại.`
        : `Truất quyền Admin của ${label}? Tài khoản sẽ hạ ngay về Khách hàng, thu hồi quyền phụ và đăng xuất phiên hiện tại.`
    );
    if (!ok) return;
    setBusyUid(account.uid);
    try {
      await accessApi('revoke-admin', { uid: account.uid, disableAuth });
      toast({ title: disableAuth ? 'Đã truất quyền và khóa đăng nhập' : 'Đã truất quyền Admin', description: label });
      await load();
    } catch (e) {
      toast({ variant: 'destructive', title: e instanceof Error ? e.message : 'Không thể truất quyền' });
    } finally {
      setBusyUid(null);
    }
  };

  const changeRole = async (account: Account, nextRole: string) => {
    if (!staff || account.uid === user?.uid || account.role === 'director' || nextRole === 'director') return;
    if (!director && (account.role === 'admin' || nextRole === 'admin')) return;
    if (nextRole === account.role) return;
    const label = account.displayName || account.email || account.uid;
    if (!window.confirm(`Đổi vai trò ${label} thành ${roles[nextRole] || nextRole}?`)) return;
    setBusyUid(account.uid);
    try {
      await accessApi('role', { uid: account.uid, role: nextRole });
      toast({ title: 'Đã cập nhật vai trò', description: `${label} → ${roles[nextRole] || nextRole}` });
      await load();
    } catch (e) {
      toast({ variant: 'destructive', title: e instanceof Error ? e.message : 'Không thể đổi vai trò' });
    } finally {
      setBusyUid(null);
    }
  };

  const toggleDisable = async (account: Account) => {
    const label = account.displayName || account.email || account.uid;
    const nextDisabled = !account.disabled;
    const ok = window.confirm(
      nextDisabled
        ? `Khóa đăng nhập tài khoản ${label}? Người này sẽ bị đăng xuất và không thể đăng nhập.`
        : `Mở khóa đăng nhập cho tài khoản ${label}?`
    );
    if (!ok) return;
    setBusyUid(account.uid);
    try {
      await accessApi('set-auth-disabled', { uid: account.uid, disabled: nextDisabled });
      toast({ title: nextDisabled ? 'Đã khóa đăng nhập' : 'Đã mở khóa đăng nhập', description: label });
      await load();
    } catch (e) {
      toast({ variant: 'destructive', title: e instanceof Error ? e.message : 'Không thể cập nhật trạng thái tài khoản' });
    } finally {
      setBusyUid(null);
    }
  };

  const needle = searchText(search);
  const visible = directory.accounts.filter(a => (!needle || searchText(`${a.displayName} ${a.email} ${a.uid}`).includes(needle))
    && (filter === 'all' || filter === 'missing' ? filter !== 'missing' || !a.hasProfile || !a.hasAuth || a.role === 'unclassified' : a.role === filter))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'vi'));
  const pages = Math.max(1, Math.ceil(visible.length / 25)), currentPage = Math.min(page, pages);
  const current = visible.slice((currentPage - 1) * 25, currentPage * 25);
  const { counts } = directory;
  return <div className="space-y-5 overflow-x-hidden">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {[['Danh bạ đối chiếu', counts.total], ['Khách hàng', counts.customers], ['CTV', counts.collaborators], ['CTV dẫn khách', counts.agents ?? directory.accounts.filter(a => a.role === 'agent').length], ['Admin', counts.admins]].map(([label, count]) =>
        <Card key={label}><CardContent className="p-4"><p className="text-sm text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-bold">{count}</p></CardContent></Card>)}
    </div>
    <p className="text-sm text-muted-foreground">Đã đối chiếu {counts.authentication} tài khoản đăng nhập và {counts.profiles} hồ sơ dữ liệu. {counts.withoutProfile} tài khoản chưa có hồ sơ; {counts.withoutAuth} hồ sơ chưa có tài khoản đăng nhập tương ứng.</p>
    <Card><CardContent className="p-4 space-y-4">
      <div className="flex gap-2"><Input className="text-sm min-w-0" aria-label="Tìm trong tất cả tài khoản" placeholder="Tìm tên, email hoặc mã tài khoản..." value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /><Button size="sm" variant="outline" disabled={refreshing} onClick={load}>{refreshing ? 'Đang tải…' : 'Làm mới'}</Button></div>
      <div className="flex flex-wrap gap-1.5">{[['all', 'Tất cả'], ['agent', 'CTV dẫn khách'], ['collaborator', 'CTV'], ['admin', 'Admin'], ['director', 'Giám đốc'], ['landlord', 'Chủ nhà'], ['user', 'Khách hàng'], ['missing', 'Cần kiểm tra hồ sơ']].map(([value, label]) =>
        <Button key={value} size="sm" variant={filter === value ? 'default' : 'outline'} onClick={() => { setFilter(value); setPage(1); }}>{label}</Button>)}</div>
      <p className="text-sm">Hiển thị {current.length ? (currentPage - 1) * 25 + 1 : 0}–{Math.min(currentPage * 25, visible.length)} / {visible.length} kết quả · tổng {counts.total} tài khoản.</p>
      {!current.length && <p className="py-8 text-center text-muted-foreground">Không có tài khoản phù hợp.</p>}
      {current.map(a => <div key={a.uid} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0"><p className="font-medium break-words">{a.displayName}</p><p className="text-sm text-muted-foreground break-all">{a.email || 'Chưa có email'}</p>
          <details className="text-xs text-muted-foreground mt-1"><summary className="cursor-pointer">Mã tài khoản</summary><p className="break-all">{a.uid}</p></details></div>
        <div className="flex flex-wrap items-center gap-2">
          {staff && a.uid !== user?.uid && a.hasProfile && a.role !== 'director' && (director || a.role !== 'admin') ? (
            <select
              aria-label={`Đổi vai trò ${a.displayName}`}
              className="h-8 rounded-md border bg-background px-2 text-xs"
              value={['user', 'collaborator', 'landlord', 'agent', 'admin'].includes(a.role) ? a.role : 'user'}
              disabled={busyUid === a.uid}
              onChange={e => void changeRole(a, e.target.value)}
            >
              <option value="user">Khách hàng</option>
              <option value="collaborator">CTV</option>
              <option value="landlord">Chủ nhà</option>
              <option value="agent">CTV dẫn khách</option>
              {director && <option value="admin">Admin</option>}
            </select>
          ) : (
            <Badge variant="secondary">{roles[a.role] || a.role}</Badge>
          )}
          {!a.hasProfile && <Badge variant="outline">Chưa có hồ sơ</Badge>}
          {!a.hasAuth && <Badge variant="outline">Chỉ có hồ sơ</Badge>}
          {a.disabled && <Badge variant="destructive">Đã khóa đăng nhập</Badge>}
          {director && a.uid !== user?.uid && a.role === 'admin' && (
            <Button size="sm" variant="destructive" disabled={busyUid === a.uid} onClick={() => void revokeAdmin(a, false)}>
              {busyUid === a.uid ? 'Đang xử lý…' : 'Ngắt Admin'}
            </Button>
          )}
          {director && a.uid !== user?.uid && a.hasAuth && a.role !== 'director' && (
            <Button size="sm" variant="outline" disabled={busyUid === a.uid} onClick={() => void toggleDisable(a)}>
              {a.disabled ? 'Mở khóa' : 'Khóa đăng nhập'}
            </Button>
          )}
        </div>
      </div>)}
      {pages > 1 && <div className="flex items-center justify-between"><Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Trước</Button><span className="text-sm">Trang {currentPage}/{pages}</span><Button variant="outline" size="sm" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}>Sau</Button></div>}
    </CardContent></Card>
    <p className="text-sm text-muted-foreground">Giao khách và cấp quyền xem ở tab “Khách hàng tập trung”. Tài khoản chưa có hồ sơ hoặc vai trò xác định được liệt kê để kiểm tra; không tự suy đoán vai trò hay tạo hồ sơ thay cho người dùng. {director ? 'Giám đốc có thể truất quyền Admin hoặc khóa đăng nhập ngay tại danh bạ này.' : 'Chỉ Giám đốc có quyền nâng/truất quyền Admin và khóa đăng nhập.'}</p>
  </div>;
}
