const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-typescript.cjs');
function render(file, role, resource, props = {}) {
  const auth = { user: { uid: role }, userData: { role }, loading: false };
  const mocks = {
    '@/context/auth-context': { useAuth: () => auth },
    '@/firebase/provider': { useAuth: () => null },
    '@/lib/access-client': { operationsApi: async () => { throw new Error('No API calls during static render'); } },
    '@/hooks/use-director-resource': { useDirectorResource: () => ({ data: null, loading: false, refreshing: false, reload() {}, error: '', ...resource }) },
    '@/hooks/use-toast': { useToast: () => ({ toast() {} }) },
    'next/navigation': { usePathname: () => '/management/users', useRouter: () => ({ push() {} }) },
    'next/link': { __esModule: true, default: ({ children, ...p }) => React.createElement('a', p, children) },
  };
  const passthrough = ({ children }) => React.createElement('div', null, children);
  mocks['@/components/ui/sidebar'] = Object.fromEntries(['Sidebar', 'SidebarContent', 'SidebarFooter', 'SidebarGroup', 'SidebarGroupContent', 'SidebarGroupLabel', 'SidebarHeader', 'SidebarMenu', 'SidebarMenuButton', 'SidebarMenuItem', 'SidebarRail'].map(key => [key, passthrough]));
  mocks['@/components/ui/sidebar'].useSidebar = () => ({ state: 'expanded', setOpen() {} });
  const exported = load(file, mocks);
  return renderToStaticMarkup(React.createElement(exported.default || exported.AdminSidebar, props));
}
test('admin sidebar exposes operations center while hiding shared-data menu; agent sidebar shows only scoped menus', () => {
  const admin = render('src/components/admin-sidebar.tsx', 'admin');
  assert.match(admin, /Tổng quan &amp; Điều hành/);
  assert.match(admin, /Khách hàng &amp; Lịch hẹn/);
  assert.match(admin, /Kho căn hộ &amp; Đối tác/);
  assert.match(admin, /Lưu trú ngắn hạn/);
  assert.match(admin, /Danh sách Khách hàng/); assert.match(admin, /Quản lý lịch hẹn/);
  assert.match(admin, /Điều hành/);
  for (const label of ['Dữ liệu được chia sẻ', 'Lịch sử thao tác']) assert.ok(!admin.includes(label), label);
  const director = render('src/components/admin-sidebar.tsx', 'director'); assert.match(director, /Điều hành/);
  const agent = render('src/components/admin-sidebar.tsx', 'agent');
  assert.match(agent, /Công việc dẫn khách/);
  assert.match(agent, /Tiện ích CTV/);
  assert.match(agent, /Tổng quan/);
  assert.match(agent, /Khách được giao/);
  assert.match(agent, /Lịch dẫn khách/);
  assert.match(agent, /Lịch tôi gửi khách/);
  assert.match(agent, /Hướng dẫn CTV/);
  for (const forbidden of ['Điều hành', 'Danh sách Căn hộ', 'Duyệt tin đăng', 'Quản lý Đối tác', 'Thêm căn hộ mới']) {
    assert.ok(!agent.includes(forbidden), `Agent sidebar must not contain ${forbidden}`);
  }
});
test('operations customer UI allows admin and director, denies non-staff roles even with cached data', () => {
  for (const role of ['collaborator', 'user']) {
    const html = render('src/components/customer-access-manager.tsx', role, { data: { rows: [{ displayName: 'SHOULD_NOT_RENDER' }] } });
    assert.match(html, /Không có quyền truy cập/); assert.ok(!html.includes('SHOULD_NOT_RENDER')); assert.ok(!html.includes('Cấp quyền xem'));
  }
  const adminHtml = render('src/components/customer-access-manager.tsx', 'admin', { data: { rows: [], admins: [], collaborators: [], total: 0, page: 1, pageSize: 25, baselineReady: true } });
  assert.match(adminHtml, /khách hàng tập trung/i);
});
test('director activity audit UI is director-only; access management hides audit and admin revocation from admin', () => {
  const adminAudit = render('src/components/director-activity.tsx', 'admin', { data: { events: [{ id: '1', actorUid: 'director', action: 'admin-revoked', count: 1, target: ['users/admin_a'], createdAt: null }] } }, { accounts: [] });
  assert.match(adminAudit, /Chỉ Giám đốc mới xem được lịch sử thao tác/);
  assert.ok(!adminAudit.includes('Truất quyền Admin'));
  const adminAccess = render('src/components/access-management.tsx', 'admin', { data: { accounts: [{ uid: 'admin_b', label: 'Admin B', role: 'admin' }], requests: [], grants: [], legacyAdminAccess: [], total: 0, accountsCount: 0, leads: 0, newCustomers: 0, unknownAge: 0, unassigned: 0, processing: 0, todayBookings: 0, unassignedBookings: 0, baselineReady: true, admins: [] } });
  assert.match(adminAccess, /Trung tâm điều hành/);
  assert.match(adminAccess, /Nhân sự &amp; Phân quyền/);
  assert.ok(!adminAccess.includes('Lịch sử thao tác'));
  assert.ok(!adminAccess.includes('Truất quyền Admin'));
  assert.ok(!adminAccess.includes('Phân công &amp; vai trò'));
  assert.ok(!adminAccess.includes('Chia sẻ danh sách nâng cao'));
  const directorAccess = render('src/components/access-management.tsx', 'director', { data: { accounts: [{ uid: 'admin_b', label: 'Admin B', role: 'admin' }], requests: [], grants: [], legacyAdminAccess: [], total: 0, accountsCount: 0, leads: 0, newCustomers: 0, unknownAge: 0, unassigned: 0, processing: 0, todayBookings: 0, unassignedBookings: 0, baselineReady: true, admins: [] } });
  assert.match(directorAccess, /Điều hành của Giám đốc/);
  assert.match(directorAccess, /Lịch sử thao tác/);
  assert.ok(!directorAccess.includes('Phân công &amp; vai trò'));
});
test('director dashboard displays loading, retryable error and zero real counts without invented statistics', () => {
  assert.match(render('src/components/director-dashboard.tsx', 'director', { loading: true }), /role="status"/);
  const error = render('src/components/director-dashboard.tsx', 'director', { error: 'Không thể tải' });
  assert.match(error, /role="alert"/); assert.match(error, /Thử lại/);
  const data = { total: 0, accounts: 0, leads: 0, newCustomers: 0, unknownAge: 0, unassigned: 0, processing: 0, todayBookings: 0, unassignedBookings: 0, baselineReady: true, admins: [] };
  const html = render('src/components/director-dashboard.tsx', 'director', { data });
  assert.match(html, /Chưa có Admin nội bộ/); assert.match(html, /0 hồ sơ tài khoản và 0 nguồn khách/);
});
test('empty/error customer list has explicit states and the server-wide selection cannot execute without results', () => {
  const html = render('src/components/customer-access-manager.tsx', 'director', { data: { rows: [], admins: [], collaborators: [], total: 0, page: 1, pageSize: 25, baselineReady: true } });
  assert.match(html, /Không có khách phù hợp/); assert.match(html, /disabled=""[^>]*>Chọn toàn bộ 0 kết quả/);
  const error = render('src/components/customer-access-manager.tsx', 'director', { error: 'Lỗi kết nối' });
  assert.match(error, /role="alert"/); assert.match(error, /Thử lại/);
});
