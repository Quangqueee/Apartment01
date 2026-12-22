import { searchText } from './booking-workflow';
import { APARTMENT_CATEGORIES, PRICE_RANGES, ROOM_TYPES } from './constants';

export const CUSTOMER_SOURCES = ['users', 'user_bookings', 'ctv_bookings', 'guest_consultations', 'customerLeads'] as const;
export const CUSTOMER_STATUSES = ['untracked', 'new', 'in_progress', 'contacted', 'completed', 'cancelled'] as const;
export const CUSTOMER_STATUS_LABELS: Record<string, string> = { untracked: 'Chưa cập nhật', new: 'Mới tiếp nhận', in_progress: 'Đang xử lý', contacted: 'Đã liên hệ', completed: 'Đã xử lý', cancelled: 'Dừng xử lý' };
export type CustomerFilters = { search?: string; ownerAdminId?: string; assignedAdminId?: string; ctvId?: string;
  age?: 'all' | 'legacy' | 'new' | 'unknown'; assignment?: 'all' | 'assigned' | 'unassigned'; status?: string;
  source?: string; createdFrom?: string; createdTo?: string };
export type CustomerPreferenceProfile = {
  districts: string[];
  categories: string[];
  roomTypes: string[];
  budget: string;
  moveInDate: string;
  amenities: string[];
  notes: string;
};
export type OperationCustomer = { key: string; collection: string; id: string; displayName: string; phoneNumber: string; email: string;
  ownerAdminId: string; createdByAdminId: string; referralCtvId: string; referralName: string; source: string;
  assignedAdminId: string | null; status: string; careNotes?: string; revision: number; age: 'legacy' | 'new' | 'unknown';
  createdAt: string | null; updatedAt: string | null; legacy: boolean; adminReaders: string[]; bookingKeys: string[]; needs: string;
  preferenceProfile?: CustomerPreferenceProfile | null;
  canProcess: boolean; canManage: boolean; canExport: boolean };
export function customerKey(collection: string, id: string) { return `${collection}~${id}`; }
export function parseCustomerKey(key: string) {
  const match = /^(users|user_bookings|ctv_bookings|guest_consultations|customerLeads)~([A-Za-z0-9_-]{1,128})$/.exec(key);
  return match ? { collection: match[1], id: match[2] } : null;
}
export function safeText(value: unknown) { return typeof value === 'string' ? value : ''; }
export function stringIds(value: unknown): string[] { return Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string'))] : []; }
export function extractPreferenceProfile(data: Record<string, unknown> | null | undefined): CustomerPreferenceProfile | null {
  if (!data || typeof data !== 'object') return null;
  const legacyDistricts = safeText(data.preferredDistrict)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const districts = stringIds(data.preferredDistricts).length > 0
    ? stringIds(data.preferredDistricts)
    : legacyDistricts;
  const categories = stringIds(data.preferredCategories);
  const roomTypes = stringIds(data.preferredRoomTypes);
  const budget = safeText(data.preferredBudget).trim();
  const moveInDate = safeText(data.preferredMoveInDate).trim();
  const amenities = stringIds(data.preferredAmenities);
  const notes = safeText(data.preferenceNotes).trim();
  if (!districts.length && !categories.length && !roomTypes.length && !budget && !moveInDate && !amenities.length && !notes) {
    return null;
  }
  return { districts, categories, roomTypes, budget, moveInDate, amenities, notes };
}
export function summarizePreferenceProfile(profile?: CustomerPreferenceProfile | null, fallback = ''): string {
  const parts: string[] = [];
  if (profile) {
    if (profile.districts.length) parts.push(`KV: ${profile.districts.join(', ')}`);
    if (profile.categories.length) {
      parts.push(profile.categories.map((c) => APARTMENT_CATEGORIES.find((x) => x.value === c)?.shortLabel || c).join(', '));
    }
    if (profile.roomTypes.length) {
      parts.push(profile.roomTypes.map((r) => ROOM_TYPES.find((x) => x.value === r)?.label || r).join(', '));
    }
    if (profile.budget) {
      parts.push(`Ngân sách: ${PRICE_RANGES.find((p) => p.value === profile.budget)?.label || profile.budget}`);
    }
    if (profile.moveInDate) parts.push(`Vào ở: ${profile.moveInDate}`);
    if (profile.amenities.length) parts.push(profile.amenities.join(', '));
    if (profile.notes) parts.push(profile.notes);
  }
  const extra = fallback.trim();
  if (extra && !parts.includes(extra)) parts.push(extra);
  return parts.join(' · ');
}
export function isoTime(value: unknown): string | null {
  let millis = NaN;
  if (typeof value === 'string') {
    millis = Date.parse(value);
  } else if (value && typeof value === 'object') {
    const ts = value as { toMillis?: () => number; seconds?: number };
    if (typeof ts.toMillis === 'function') {
      millis = ts.toMillis();
    } else if (typeof ts.seconds === 'number') {
      millis = ts.seconds * 1000;
    }
  }
  return Number.isFinite(millis) && Number.isFinite(new Date(millis).getTime()) ? new Date(millis).toISOString() : null;
}
export function customerMatches(c: OperationCustomer, f: CustomerFilters) {
  const needle = searchText(f.search || '');
  const day = c.createdAt ? new Date(Date.parse(c.createdAt) + 7 * 3600000).toISOString().slice(0, 10) : '';
  return (!needle || searchText(`${c.displayName} ${c.email} ${c.phoneNumber} ${c.referralName} ${c.needs}`).includes(needle))
    && (!f.ownerAdminId || c.ownerAdminId === f.ownerAdminId)
    && (!f.assignedAdminId || c.assignedAdminId === f.assignedAdminId)
    && (!f.ctvId || c.referralCtvId === f.ctvId)
    && (!f.age || f.age === 'all' || c.age === f.age)
    && (!f.assignment || f.assignment === 'all' || (f.assignment === 'assigned' ? !!c.assignedAdminId : !c.assignedAdminId))
    && (!f.status || f.status === 'all' || c.status === f.status)
    && (!f.source || f.source === 'all' || c.source === f.source)
    && (!f.createdFrom || !!day && day >= f.createdFrom) && (!f.createdTo || !!day && day <= f.createdTo);
}
export function customerCanRead(c: OperationCustomer, role: string, uid: string) {
  return role === 'director' || role === 'admin' || (role === 'agent' && c.assignedAdminId === uid);
}
export function customerCanProcess(c: OperationCustomer, role: string, uid: string) {
  return role === 'director' || role === 'admin' || (role === 'agent' && c.assignedAdminId === uid);
}
