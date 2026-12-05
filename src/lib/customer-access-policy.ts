import type { UserRole } from './rbac';

export type CustomerVisibility = { legacy?: boolean; adminReaders?: string[]; assignedAdminId?: string | null };
export function customerReadable(role: UserRole, _uid: string, profile: { role?: string; ownerAdminId?: string }, _visibility?: CustomerVisibility) {
  if (role === 'director' || role === 'admin') return true;
  return false;
}
export function showAccessManagement(role?: string) { return role === 'director' || role === 'admin'; }
export function showSharedMenu(role?: string) { return !!role && role !== 'admin' && role !== 'director' && role !== 'agent'; }
export function freezeLegacyCustomerIds(profiles: { id: string; role?: string }[]) {
  return profiles.filter(p => p.role === 'user').map(p => p.id).sort();
}
