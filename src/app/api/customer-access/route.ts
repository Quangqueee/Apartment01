import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { adminAuth, adminDb } from '@/firebase/admin-init';
import { customerReadable } from '@/lib/customer-access-policy';
import { grantId } from '@/lib/sharing-policy';
import type { UserRole } from '@/lib/rbac';
import { directoryText, mergeAccountDirectory } from '@/lib/director-account-directory';
import { assignmentVersion } from '@/lib/booking-workflow';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const uid = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const bookingCollection = z.enum(['user_bookings', 'ctv_bookings', 'guest_consultations']);
const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list'), id: uid.optional() }).strict(),
  z.object({ action: z.literal('export'), ids: z.array(uid).min(1).max(1000) }).strict(),
  z.object({ action: z.literal('manage') }).strict(),
  z.object({ action: z.literal('accounts') }).strict(),
  z.object({ action: z.literal('partners'), id: uid.optional() }).strict(),
  z.object({ action: z.literal('bookings') }).strict(),
  z.object({ action: z.literal('assign-bookings'), bookings: z.array(z.object({ collection: bookingCollection, id: uid,
    expectedAdminUid: uid.nullable(), expectedVersion: z.string().min(1).max(300).optional() }).strict()).min(1).max(100), adminUid: uid.nullable() }).strict(),
  z.object({ action: z.literal('register') }).strict(),
  z.object({ action: z.literal('grant'), customerIds: z.array(uid).min(1).max(100),
    adminIds: z.array(uid).min(1).max(50), operation: z.enum(['add', 'remove']) }).strict(),
]);
class AccessError extends Error { constructor(public status: number, message: string) { super(message); } }
const deny = () => { throw new AccessError(403, 'Không có quyền truy cập.'); };
const profileKeys = ['email', 'displayName', 'phoneNumber', 'photoURL', 'dob', 'gender', 'interests',
  'ctvIntroduction', 'role', 'requestStatus', 'createdAt', 'lastActiveAt'];
function profileView(id: string, data: Record<string, any>, director: boolean, staff: boolean) {
  const isStaffTarget = ['admin', 'director'].includes(data.role);
  const canOperate = director || (staff && !isStaffTarget);
  const row: Record<string, unknown> = { uid: id, canManage: canOperate, canExport: canOperate };
  for (const key of profileKeys) {
    if (data[key] === undefined) continue;
    row[key] = ['createdAt', 'lastActiveAt'].includes(key) ? (typeof data[key]?.toMillis === 'function'
      ? { seconds: data[key].seconds, nanoseconds: data[key].nanoseconds } : data[key]) : directoryText(data[key]);
  }
  if (staff) row.ownerAdminId = data.ownerAdminId || '';
  return row;
}
export async function POST(request: NextRequest) {
  try {
    const bearer = request.headers.get('authorization');
    if (!bearer?.startsWith('Bearer ')) throw new AccessError(401, 'Vui lòng đăng nhập.');
    let actorUid: string;
    try { actorUid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid; }
    catch { throw new AccessError(401, 'Phiên đăng nhập không hợp lệ.'); }
    const input = schema.parse(await request.json());
    const actorRef = adminDb.doc(`users/${actorUid}`);
    const role = (await actorRef.get()).data()?.role as UserRole;
    if (input.action === 'register') {
      if (role !== 'user') deny();
      await adminDb.runTransaction(async tx => {
        const signal = adminDb.doc(`customerRegistrations/${actorUid}`);
        const [profile, previous] = await Promise.all([tx.get(actorRef), tx.get(signal)]);
        if (profile.data()?.role !== 'user') deny();
        if (previous.exists) return;
        tx.set(signal, { registeredAt: FieldValue.serverTimestamp() });
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
      });
      return reply({ success: true });
    }
    if (!['admin', 'director'].includes(role)) deny();
    const director = role === 'director';
    const staff = true;
    if (input.action === 'export') {
      return reply(await adminDb.runTransaction(async tx => {
        const [actor, profiles] = await Promise.all([tx.get(actorRef), Promise.all([...new Set(input.ids)].map(id => tx.get(adminDb.doc(`users/${id}`))))]);
        if (actor.data()?.role !== role) deny();
        if (profiles.some(s => !s.exists || (!director && ['admin', 'director'].includes(s.data()?.role)))) deny();
        return { rows: profiles.map(s => profileView(s.id, s.data()!, director, staff)) };
      }));
    }
    if (input.action === 'assign-bookings') {
      if (new Set(input.bookings.map(b => `${b.collection}/${b.id}`)).size !== input.bookings.length) throw new AccessError(400, 'Danh sách lịch bị trùng.');
      if (input.adminUid) {
        try { if ((await adminAuth.getUser(input.adminUid)).disabled) throw new Error('Disabled'); }
        catch { throw new AccessError(400, 'Admin nhận việc phải có tài khoản đăng nhập đang hoạt động.'); }
      }
      const changedCount = await adminDb.runTransaction(async tx => {
        const [actor, admin, bookings] = await Promise.all([tx.get(actorRef),
          input.adminUid ? tx.get(adminDb.doc(`users/${input.adminUid}`)) : Promise.resolve(null),
          Promise.all(input.bookings.map(b => tx.get(adminDb.doc(`${b.collection}/${b.id}`)))),
        ]);
        if (!['admin', 'director'].includes(actor.data()?.role)) deny();
        if (input.adminUid && !['admin', 'director'].includes(admin?.data()?.role)) throw new AccessError(400, 'Chỉ phân công lịch dẫn khách cho Admin nội bộ.');
        if (bookings.some(b => !b.exists)) throw new AccessError(404, 'Có lịch không còn tồn tại.');
        if (bookings.some((b, i) => (b.data()?.assignedAdminId || null) !== input.bookings[i].expectedAdminUid)) throw new AccessError(409, 'Phân công đã thay đổi. Tải lại lịch trước khi giao việc.');
        if (bookings.some((b, i) => input.bookings[i].expectedVersion && assignmentVersion(b.data()!) !== input.bookings[i].expectedVersion)) throw new AccessError(409, 'Phân công đã thay đổi. Tải lại lịch trước khi giao việc.');
        const changes = bookings.map((b, i) => ({ path: `${input.bookings[i].collection}/${b.id}`, before: b.data()?.assignedAdminId || null, after: input.adminUid })).filter(c => c.before !== c.after);
        if (!changes.length) return 0;
        for (const c of changes) tx.update(adminDb.doc(c.path), { assignedAdminId: input.adminUid,
          assignedAdminName: input.adminUid ? directoryText(admin?.data()?.displayName) || directoryText(admin?.data()?.email) || 'Admin' : '',
          assignedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        tx.set(adminDb.collection('accessAudit').doc(), { actorUid, action: input.adminUid ? 'booking-work-assign' : 'booking-work-unassign',
          target: changes.map(c => c.path), before: changes.map(c => ({ path: c.path, assignedAdminId: c.before })),
          after: changes.map(c => ({ path: c.path, assignedAdminId: c.after })), createdAt: FieldValue.serverTimestamp() });
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        return changes.length;
      });
      return reply({ success: true, updatedCount: changedCount, unchangedCount: input.bookings.length - changedCount });
    }
    if (input.action === 'accounts') {
      const profiles = await adminDb.collection('users').get();
      const authAccounts = []; let pageToken: string | undefined;
      do {
        const page = await adminAuth.listUsers(1000, pageToken);
        authAccounts.push(...page.users); pageToken = page.pageToken;
      } while (pageToken);
      if ((await actorRef.get()).data()?.role !== role) deny();
      return reply(mergeAccountDirectory(profiles.docs, authAccounts));
    }
    if (input.action === 'grant') {
      const customerIds = [...new Set(input.customerIds)], adminIds = [...new Set(input.adminIds)];
      const changedCount = await adminDb.runTransaction(async tx => {
        if (!['admin', 'director'].includes((await tx.get(actorRef)).data()?.role)) deny();
        const [customers, admins, permissions] = await Promise.all([
          Promise.all(customerIds.map(id => tx.get(adminDb.doc(`users/${id}`)))),
          Promise.all(adminIds.map(id => tx.get(adminDb.doc(`users/${id}`)))),
          Promise.all(customerIds.map(id => tx.get(adminDb.doc(`customerVisibility/${id}`)))),
        ]);
        if (customers.some(s => s.data()?.role !== 'user')) throw new AccessError(400, 'Chỉ chọn hồ sơ khách hàng.');
        if (input.operation === 'add' && admins.some(s => !['admin', 'director'].includes(s.data()?.role))) throw new AccessError(400, 'Tài khoản nhận quyền phải là Admin.');
        const changes = permissions.map((s, i) => {
          const before = Array.isArray(s.data()?.adminReaders) ? s.data()!.adminReaders.filter((id: unknown) => typeof id === 'string') : [];
          const after = input.operation === 'add' ? s.data()?.legacy === true ? before : [...new Set([...before, ...adminIds])]
            : before.filter((id: string) => !adminIds.includes(id));
          if (after.length > 50) throw new AccessError(400, 'Tối đa 50 Admin được cấp quyền riêng cho mỗi khách hàng.');
          return { id: customerIds[i], before, after, legacy: s.data()?.legacy === true };
        });
        const changed = changes.filter(c => c.before.length !== c.after.length || c.before.some((uid: string) => !c.after.includes(uid)));
        if (!changed.length) return 0;
        for (const change of changed) tx.set(adminDb.doc(`customerVisibility/${change.id}`), {
          ...permissions[customerIds.indexOf(change.id)].data(),
          legacy: change.legacy, adminReaders: change.after, updatedBy: actorUid,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(adminDb.collection('accessAudit').doc(), { actorUid, action: `customer-view-${input.operation}`,
          target: changed.map(c => c.id), before: changed.map(c => ({ id: c.id, adminReaders: c.before })),
          after: changed.map(c => ({ id: c.id, adminReaders: c.after })), createdAt: FieldValue.serverTimestamp() });
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        // Deliberately no notification, email or client announcement.
        return changed.length;
      });
      return reply({ success: true, updatedCount: changedCount, unchangedCount: customerIds.length - changedCount });
    }
    if (input.action === 'bookings') {
      // Use one consistent authority/data snapshot for work assignments and revoked roles.
      const result = await adminDb.runTransaction(async tx => {
      const [fresh, allUsers, bookings] = await Promise.all([tx.get(actorRef),
        tx.get(adminDb.collection('users')),
        Promise.all(['user_bookings', 'ctv_bookings', 'guest_consultations'].map(name => tx.get(adminDb.collection(name)))),
      ]);
      if (fresh.data()?.role !== role) deny();
      const staffDocs = allUsers.docs.filter(s => ['admin', 'director'].includes(s.data().role));
      const adminNames = new Map(staffDocs.map(s => [s.id, directoryText(s.data().displayName) || directoryText(s.data().email) || 'Admin']));
      const allowedKeys = ['apartmentId', 'apartmentCode', 'apartmentPublicNumber', 'apartmentLink', 'clientName', 'clientPhone', 'ctvName', 'ctvPhone',
        'name', 'phone', 'dateTime', 'budget', 'consultationPrice', 'commissionSnapshot', 'status', 'isExternal', 'confirmedDateTime', 'confirmedMode', 'confirmedByName', 'viewingPreferences', 'createdAt', 'updatedAt'];
      const rows = bookings.flatMap((snapshot, index) => snapshot.docs.map(s => {
        const data = s.data(), assigned = data.assignedAdminId === actorUid;
        const row: Record<string, unknown> = { id: s.id, collection: ['user_bookings', 'ctv_bookings', 'guest_consultations'][index], type: index === 0 ? data.isExternal === true ? 'external' : 'user' : index === 1 ? 'ctv' : 'guest',
          canManage: true, canDelete: true, isAssignedToMe: assigned,
          assignedAdminId: data.assignedAdminId || null, assignedAdminName: data.assignedAdminId ? adminNames.get(data.assignedAdminId) || 'Admin không còn hoạt động' : '' };
        for (const key of [...allowedKeys, 'notes', 'adminNotes', 'userId', 'ctvId', 'ownerAdminId', 'createdByAdminId', 'assignedAt']) {
          if (data[key] !== undefined) row[key] = ['createdAt', 'updatedAt', 'assignedAt'].includes(key)
            ? typeof data[key]?.toMillis === 'function' ? { seconds: data[key].seconds, nanoseconds: data[key].nanoseconds } : data[key]
            : key === 'isExternal' ? data[key] === true : ['viewingPreferences', 'apartmentPublicNumber'].includes(key) ? data[key] : directoryText(data[key]);
        }
        row.assignmentVersion = assignmentVersion(data);
        return row;
      }));
      return { rows, admins: staffDocs.map(s => ({ uid: s.id, displayName: directoryText(s.data().displayName) || directoryText(s.data().email) || 'Admin', email: directoryText(s.data().email) })) };
      });
      const apartmentIds = [...new Set(result.rows
        .filter(row => !row.apartmentCode || String(row.apartmentCode).startsWith('HR-'))
        .map(row => row.apartmentId).filter((id): id is string => typeof id === 'string' && id.length > 0))];
      const apartmentCodes = new Map<string, { sourceCode: string; publicNumber?: number }>();
      for (let offset = 0; offset < apartmentIds.length; offset += 100) {
        const group = apartmentIds.slice(offset, offset + 100);
        const apartments = await adminDb.getAll(...group.map(id => adminDb.doc(`apartments/${id}`)));
        for (const apartment of apartments) {
          if (apartment.exists) apartmentCodes.set(apartment.id, {
            sourceCode: apartment.data()?.sourceCode || apartment.id,
            publicNumber: apartment.data()?.publicNumber,
          });
        }
      }
      result.rows = result.rows.map(row => {
        const apartment = apartmentCodes.get(String(row.apartmentId || ''));
        return { ...row,
          apartmentCode: apartment?.sourceCode || row.apartmentCode,
          apartmentPublicNumber: apartment?.publicNumber || row.apartmentPublicNumber };
      });
      return reply(result);
    }
    const profiles = (input.action === 'list' || input.action === 'partners') && input.id ? [await adminDb.doc(`users/${input.id}`).get()]
      : (await adminDb.collection('users').get()).docs;
    if (input.action === 'partners') {
      if ((await actorRef.get()).data()?.role !== role) deny();
      const partners = profiles.filter(s => s.data() && !['admin', 'director'].includes(s.data()!.role)
        && ['pending', 'approved', 'rejected'].includes(s.data()!.landlordApprovalStatus)).map(s => {
        const data = s.data()!, application = data.landlordRequestData || {}, submittedAt = data.landlordRequestSubmittedAt;
        return { id: s.id, email: data.email || '', role: data.role, status: data.landlordApprovalStatus,
          displayName: application.displayName || '', phoneNumber: application.phoneNumber || '', district: application.district || '', message: application.message || '',
          submittedAt: submittedAt ? { seconds: submittedAt.seconds, nanoseconds: submittedAt.nanoseconds } : null };
      });
      if (input.id && !partners.length) deny();
      return reply({ partners });
    }
    // Re-read all authority before responding; no profile fields are exposed through metadata.
    const [permissions, freshActor, baseline, oldAdmins] = await Promise.all([
      adminDb.collection('customerVisibility').get(), actorRef.get(),
      adminDb.doc('accessConfig/customerLegacy').get(),
      adminDb.doc('accessConfig/legacyAdminAccess').get(),
    ]);
    if (freshActor.data()?.role !== role) deny();
    const byId = new Map(permissions.docs.map(s => [s.id, s.data()]));
    if (input.action === 'manage') return reply({
      customers: profiles.filter(s => s.data()?.role === 'user').map(s => ({ ...profileView(s.id, s.data()!, director, staff),
        legacy: byId.get(s.id)?.legacy === true, adminReaders: Array.isArray(byId.get(s.id)?.adminReaders) ? byId.get(s.id)!.adminReaders.filter((id: unknown) => typeof id === 'string') : [] })),
      admins: profiles.filter(s => ['admin', 'director'].includes(s.data()?.role)).map(s => ({ uid: s.id, displayName: directoryText(s.data()?.displayName) || s.id, email: directoryText(s.data()?.email) })),
      baselineReady: baseline?.data()?.status === 'complete',
      legacyAdminAccess: oldAdmins.data()?.status === 'complete' ? oldAdmins.data()?.adminUids || [] : [],
    });
    const rows = [];
    for (const s of profiles) {
      const data = s.data(); if (!data) continue;
      if (!customerReadable(role, actorUid, data, byId.get(s.id))) continue;
      rows.push(profileView(s.id, data, director, staff));
    }
    if (input.action === 'list' && input.id && !rows.length) deny();
    return reply({ rows });
  } catch (e) {
    const status = e instanceof AccessError ? e.status : e instanceof z.ZodError ? 400 : 500;
    return reply({ error: e instanceof AccessError ? e.message : status === 400 ? 'Dữ liệu không hợp lệ.' : 'Không thể tải dữ liệu.' }, status);
  }
}
function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Authorization' } });
}
