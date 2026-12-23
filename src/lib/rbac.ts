/**
 * RBAC (Role-Based Access Control) utilities
 * Định nghĩa các role, quyền hạn, và các hàm kiểm tra quyền
 */

import { PUBLIC_MAP_ENABLED } from "./constants";

// Định nghĩa các role có trong hệ thống
export type UserRole = 'user' | 'collaborator' | 'admin' | 'landlord' | 'director' | 'agent';

// Định nghĩa các permission (quyền hạn)
export type Permission =
    | 'view_full_address'
    | 'view_commission'
    | 'manage_apartments'
    | 'approve_collaborators'
    | 'view_analytics'
    | 'manage_notifications'
    | 'submit_apartments';

// Mapping giữa role và các permission tương ứng
export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
    director: ['view_full_address', 'view_commission', 'manage_apartments', 'approve_collaborators', 'view_analytics', 'manage_notifications', 'submit_apartments'],
    user: [
        // User thường chỉ có quyền xem tin đăng cơ bản
    ],
    collaborator: [
        'view_commission',  // Chỉ CTV mới thấy hoa hồng
    ],
    landlord: [
        'submit_apartments', // Landlord chỉ được nộp tin đăng của chính mình để duyệt
    ],
    agent: [
        'view_full_address', // CTV dẫn khách xem được địa chỉ chính xác để dẫn khách
        'view_commission',   // Vẫn có đầy đủ quyền xem hoa hồng như CTV thông thường
    ],
    admin: [
        'view_full_address',
        'view_commission',
        'manage_apartments',
        'approve_collaborators',
        'view_analytics',
        'manage_notifications',
        'submit_apartments',
    ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
    return ROLE_PERMISSIONS[role]?.includes(permission) || false;
}

export function hasRole(role: UserRole | null | undefined, targetRole: UserRole): boolean {
    return role === targetRole;
}

export function hasMinimumRole(role: UserRole | null | undefined, minRequiredRole: UserRole): boolean {
    const roleHierarchy: Record<UserRole, number> = {
        user: 0,
        collaborator: 1,
        landlord: 1,
        agent: 1,
        admin: 2,
        director: 3,
    };

    if (!role) return false;
    return roleHierarchy[role] >= roleHierarchy[minRequiredRole];
}

export function isAdmin(role: UserRole | null | undefined): boolean {
    return role === 'admin' || role === 'director';
}

export function isDirector(role: UserRole | null | undefined): boolean {
    return role === 'director';
}

export function isAgent(role: UserRole | null | undefined): boolean {
    return role === 'agent';
}

export function isAdminPanelRole(role: UserRole | null | undefined): boolean {
    return role === 'admin' || role === 'director' || role === 'agent';
}

export function canAccessInternalMap(
    user?: { role?: UserRole | string | null } | UserRole | string | null,
): boolean {
    const role =
        typeof user === 'string'
            ? user.toLowerCase()
            : String(user?.role || '').toLowerCase();
    return role === 'admin' || role === 'director' || role === 'agent';
}

/**
 * Kiểm tra quyền hiển thị bản đồ (trang chi tiết & bộ lọc/view bản đồ).
 * - Khi PUBLIC_MAP_ENABLED = false: chỉ giữ cho CTV dẫn khách (agent), Admin và Giám đốc (director).
 * - API nội bộ (/api/internal/map-pins, /api/apartments/map-pins) vẫn luôn dùng canAccessInternalMap().
 */
export function canViewMap(
    user?: { role?: UserRole | string | null } | UserRole | string | null,
): boolean {
    return PUBLIC_MAP_ENABLED || canAccessInternalMap(user);
}

export function isCollaborator(role: UserRole | null | undefined): boolean {
    return role === 'collaborator';
}

export function hasCtvAccess(role: UserRole | null | undefined): boolean {
    return role === 'collaborator' || role === 'agent' || role === 'admin' || role === 'director';
}

export function isCtvOrAgent(role: UserRole | null | undefined): boolean {
    return role === 'collaborator' || role === 'agent';
}

export function isRegularUser(role: UserRole | null | undefined): boolean {
    return role === 'user';
}

export function isLandlord(role: UserRole | null | undefined): boolean {
    return role === 'landlord';
}

export function getRoleLabel(role: UserRole): string {
    const labels: Record<UserRole, string> = {
        user: 'Khách hàng',
        collaborator: 'Cộng tác viên',
        landlord: 'Chủ nhà',
        agent: 'CTV dẫn khách',
        admin: 'Quản trị viên',
        director: 'Giám đốc',
    };
    return labels[role];
}
