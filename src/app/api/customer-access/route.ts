import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { adminAuth, adminDb } from '@/firebase/admin-init';
import { hydrateApartmentsWithPrivateServer } from '@/lib/apartment-pii-server';
import { customerReadable } from '@/lib/customer-access-policy';
import type { UserRole } from '@/lib/rbac';
import { directoryText, mergeAccountDirectory } from '@/lib/director-account-directory';
import { assignmentVersion } from '@/lib/booking-workflow';
import { ADMIN_PATH } from '@/lib/constants';
import { getPublicListingCode } from '@/lib/source-code';
import { resolveBookingApartmentHref } from '@/lib/site';
import {
  lookupApartmentRawInfo,
  notifyTelegramBookingAssigned,
  notifyTelegramBookingChanged,
  notifyTelegramNewUserSignup,
  notifyTelegramSafe,
} from '@/lib/telegram-bot';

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
    expectedAdminUid: uid.nullable(), expectedVersion: z.string().min(1).max(300).optional() }).strict()).min(1).max(100),
    adminUid: uid.nullable(), alsoAssignCustomer: z.boolean().optional() }).strict(),
  z.object({ action: z.literal('remind-booking'), collection: bookingCollection, id: uid,
    message: z.string().trim().max(500).optional(), urgent: z.boolean().optional() }).strict(),
  z.object({ action: z.literal('update-booking'), collection: bookingCollection, id: uid,
    status: z.enum(['pending', 'approved', 'contacted', 'failed']).optional(),
    adminNotes: z.string().max(4000).optional() }).strict(),
  z.object({ action: z.literal('register') }).strict(),
  z.object({ action: z.literal('grant'), customerIds: z.array(uid).min(1).max(100),
    adminIds: z.array(uid).min(1).max(50), operation: z.enum(['add', 'remove']) }).strict(),
]);
class AccessError extends Error { constructor(public status: number, message: string) { super(message); } }
const deny = () => { throw new AccessError(403, 'Không có quyền truy cập.'); };
const profileKeys = ['email', 'displayName', 'phoneNumber', 'photoURL', 'dob', 'gender', 'interests',
  'preferredDistrict', 'preferredBudget', 'preferredMoveInDate', 'preferenceNotes',
  'ctvIntroduction', 'role', 'requestStatus', 'createdAt', 'lastActiveAt'];
const profileArrayKeys = ['preferredDistricts', 'preferredCategories', 'preferredRoomTypes', 'preferredAmenities'];
function profileView(id: string, data: Record<string, unknown>, director: boolean, staff: boolean) {
  const isStaffTarget = ['admin', 'director'].includes(String(data.role || ''));
  const canOperate = director || (staff && !isStaffTarget);
  const row: Record<string, unknown> = { uid: id, canManage: canOperate, canExport: canOperate };
  for (const key of profileKeys) {
    const val = data[key];
    if (val === undefined) continue;
    if (['createdAt', 'lastActiveAt'].includes(key)) {
      const ts = val && typeof val === 'object' ? (val as { toMillis?: () => number; seconds?: number; nanoseconds?: number }) : null;
      row[key] = ts && typeof ts.toMillis === 'function'
        ? { seconds: ts.seconds, nanoseconds: ts.nanoseconds }
        : val;
    } else {
      row[key] = directoryText(val);
    }
  }
  for (const key of profileArrayKeys) {
    if (Array.isArray(data[key])) {
      row[key] = data[key].filter((v: unknown): v is string => typeof v === 'string' && v.trim().length > 0);
    }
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
    const actorData = (await actorRef.get()).data();
    if (actorData?.disabled === true) deny();
    const role = actorData?.role as UserRole;
    if (input.action === 'register') {
      if (role !== 'user') deny();
      const registeredProfile = await adminDb.runTransaction(async tx => {
        const signal = adminDb.doc(`customerRegistrations/${actorUid}`);
        const [profile, previous] = await Promise.all([tx.get(actorRef), tx.get(signal)]);
        if (profile.data()?.role !== 'user') deny();
        if (previous.exists) return null;
        tx.set(signal, { registeredAt: FieldValue.serverTimestamp() });
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        const pData = profile.data() || {};
        return {
          displayName: directoryText(pData.displayName),
          email: directoryText(pData.email),
          phoneNumber: directoryText(pData.phoneNumber),
        };
      });
      if (registeredProfile) {
        await notifyTelegramSafe(() =>
          notifyTelegramNewUserSignup(registeredProfile),
        );
      }
      return reply({ success: true });
    }
    if (!['admin', 'director', 'agent'].includes(role)) deny();
    const director = role === 'director';
    const isAgent = role === 'agent';
    const staff = role === 'admin' || role === 'director';
    if (isAgent && input.action !== 'bookings' && input.action !== 'update-booking') deny();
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
      const assignResult = await adminDb.runTransaction(async tx => {
        const [actor, admin, bookings] = await Promise.all([tx.get(actorRef),
          input.adminUid ? tx.get(adminDb.doc(`users/${input.adminUid}`)) : Promise.resolve(null),
          Promise.all(input.bookings.map(b => tx.get(adminDb.doc(`${b.collection}/${b.id}`)))),
        ]);
        if (!['admin', 'director'].includes(actor.data()?.role)) deny();
        if (input.adminUid && !['admin', 'director', 'agent'].includes(admin?.data()?.role)) throw new AccessError(400, 'Chỉ phân công lịch dẫn khách cho Admin hoặc Nhân viên dẫn khách.');
        if (bookings.some(b => !b.exists)) throw new AccessError(404, 'Có lịch không còn tồn tại.');
        if (bookings.some((b, i) => (b.data()?.assignedAdminId || null) !== input.bookings[i].expectedAdminUid)) throw new AccessError(409, 'Phân công đã thay đổi. Tải lại lịch trước khi giao việc.');
        if (bookings.some((b, i) => input.bookings[i].expectedVersion && assignmentVersion(b.data()!) !== input.bookings[i].expectedVersion)) throw new AccessError(409, 'Phân công đã thay đổi. Tải lại lịch trước khi giao việc.');
        const changes = bookings.map((b, i) => ({
          collection: input.bookings[i].collection,
          id: b.id,
          data: b.data()!,
          path: `${input.bookings[i].collection}/${b.id}`,
          before: b.data()?.assignedAdminId || null,
          after: input.adminUid,
        })).filter(c => c.before !== c.after);
        if (!changes.length) return { count: 0, actorName: '', assigneeName: null as string | null, items: [] as Array<{ apartmentId: string; apartmentCode: string; clientName: string; clientPhone?: string; dateTime?: string; ctvName?: string }> };
        // If requested, also resolve and read customerWork docs BEFORE writes.
        const customerSyncTargets: { key: string; workSnap: FirebaseFirestore.DocumentSnapshot }[] = [];
        if (input.alsoAssignCustomer === true && input.adminUid) {
          const customerKeys = new Set<string>();
          for (const c of changes) {
            if (c.collection === 'user_bookings' && c.data.isExternal !== true && typeof c.data.userId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(c.data.userId)) {
              customerKeys.add(`users~${c.data.userId}`);
            } else {
              customerKeys.add(`${c.collection}~${c.id}`);
            }
          }
          const keyList = [...customerKeys];
          const workSnaps = await Promise.all(keyList.map(k => tx.get(adminDb.doc(`customerWork/${k}`))));
          for (let i = 0; i < keyList.length; i++) customerSyncTargets.push({ key: keyList[i], workSnap: workSnaps[i] });
        }
        const actorName = directoryText(actor.data()?.displayName) || directoryText(actor.data()?.email) || 'Quản lý';
        const assigneeName = input.adminUid ? directoryText(admin?.data()?.displayName) || directoryText(admin?.data()?.email) || 'Nhân viên' : null;
        for (const c of changes) tx.update(adminDb.doc(c.path), { assignedAdminId: input.adminUid,
          assignedAdminName: assigneeName || '',
          assignedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        for (const target of customerSyncTargets) {
          const prev = target.workSnap.data() || {};
          const prevRev = Number.isSafeInteger(prev.revision) && prev.revision >= 0 ? prev.revision : 0;
          if (prev.assignedAdminId === input.adminUid) continue;
          tx.set(adminDb.doc(`customerWork/${target.key}`), {
            ...prev,
            assignedAdminId: input.adminUid,
            assignedAt: FieldValue.serverTimestamp(),
            status: ['new', 'in_progress', 'contacted', 'completed', 'cancelled'].includes(prev.status) ? prev.status : 'new',
            revision: prevRev + 1,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        if (input.adminUid && input.adminUid !== actorUid) {
          const single = changes.length === 1 ? changes[0] : null;
          const clientLabel = single ? directoryText(single.data.clientName || single.data.name) || 'khách hàng' : '';
          const aptLabel = single ? directoryText(single.data.apartmentCode || single.data.apartmentId) || '' : '';
          const whenLabel = single ? directoryText(single.data.confirmedDateTime || single.data.dateTime) : '';
          tx.set(adminDb.collection('notifications').doc(), {
            recipientId: input.adminUid,
            title: single ? 'Bạn được phân công lịch dẫn khách mới' : `Bạn được phân công ${changes.length} lịch dẫn khách mới`,
            message: single
              ? `${actorName} vừa giao bạn dẫn khách ${clientLabel}${aptLabel ? ` xem căn ${aptLabel}` : ''}${whenLabel ? ` (${whenLabel.replace('T', ' · ')})` : ''}.${input.alsoAssignCustomer ? ' Hồ sơ khách hàng đã được đồng bộ.' : ''}`
              : `${actorName} vừa phân công bạn phụ trách ${changes.length} lịch xem nhà. Vui lòng kiểm tra và xác nhận lịch sớm.`,
            type: 'work_assigned',
            link: `/${ADMIN_PATH}/bookings`,
            isRead: false,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
        const removedByPrev = new Map<string, number>();
        for (const c of changes) {
          if (c.before && c.before !== input.adminUid && c.before !== actorUid) {
            removedByPrev.set(c.before, (removedByPrev.get(c.before) || 0) + 1);
          }
        }
        for (const [prevUid, removedCount] of removedByPrev.entries()) {
          tx.set(adminDb.collection('notifications').doc(), {
            recipientId: prevUid,
            title: 'Thay đổi phân công lịch dẫn khách',
            message: `${actorName} đã ${input.adminUid ? 'chuyển' : 'gỡ'} ${removedCount} lịch hẹn khỏi danh sách phụ trách của bạn.`,
            type: 'work_assigned',
            link: `/${ADMIN_PATH}/bookings`,
            isRead: false,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
        tx.set(adminDb.collection('accessAudit').doc(), { actorUid, action: input.adminUid ? 'booking-work-assign' : 'booking-work-unassign',
          target: changes.map(c => c.path), before: changes.map(c => ({ path: c.path, assignedAdminId: c.before })),
          after: changes.map(c => ({ path: c.path, assignedAdminId: c.after })), createdAt: FieldValue.serverTimestamp() });
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        return {
          count: changes.length,
          actorName,
          assigneeName,
          items: changes.map(c => ({
            apartmentId: directoryText(c.data.apartmentId),
            apartmentCode: directoryText(c.data.apartmentInternalCode || c.data.apartmentCode || c.data.apartmentId) || c.id,
            clientName: directoryText(c.data.clientName || c.data.name) || 'Khách hàng',
            clientPhone: directoryText(c.data.clientPhone || c.data.phone),
            dateTime: directoryText(c.data.confirmedDateTime || c.data.dateTime),
            ctvName: c.collection === 'ctv_bookings' ? directoryText(c.data.ctvName) : '',
          })),
        };
      });
      if (assignResult.count > 0) {
        await notifyTelegramSafe(async () => {
          const enrichedItems = await Promise.all(
            assignResult.items.slice(0, 8).map(async (item) => ({
              ...item,
              apartment: await lookupApartmentRawInfo(
                adminDb,
                item.apartmentId,
                item.apartmentCode,
              ),
            })),
          );
          return notifyTelegramBookingAssigned({
            actorName: assignResult.actorName,
            assigneeName: assignResult.assigneeName,
            items: [
              ...enrichedItems,
              ...assignResult.items.slice(8),
            ],
          });
        });
      }
      return reply({ success: true, updatedCount: assignResult.count, unchangedCount: input.bookings.length - assignResult.count });
    }
    if (input.action === 'remind-booking') {
      const statusLabels: Record<string, string> = {
        pending: 'Chờ xác nhận', approved: 'Đã tiếp nhận', confirmed: 'Đã xác nhận',
        contacted: 'Đã dẫn khách', failed: 'Hủy / Từ chối',
      };
      const result = await adminDb.runTransaction(async tx => {
        const ref = adminDb.doc(`${input.collection}/${input.id}`);
        const [actor, snap] = await Promise.all([tx.get(actorRef), tx.get(ref)]);
        if (!['admin', 'director'].includes(actor.data()?.role)) deny();
        if (!snap.exists) throw new AccessError(404, 'Không tìm thấy lịch hẹn.');
        const data = snap.data()!;
        if (['contacted', 'failed'].includes(data.status)) throw new AccessError(409, 'Lịch hẹn đã hoàn tất hoặc đã hủy, không cần nhắc nhở.');
        const recipientId = typeof data.assignedAdminId === 'string' ? data.assignedAdminId.trim() : '';
        if (!recipientId) throw new AccessError(400, 'Lịch chưa được phân công cho ai để nhắc nhở.');
        const actorName = directoryText(actor.data()?.displayName) || directoryText(actor.data()?.email) || 'Quản lý';
        const prevCount = typeof data.reminderCount === 'number' && Number.isFinite(data.reminderCount) ? data.reminderCount : 0;
        const nextCount = prevCount + 1;
        const note = input.message || '';
        const clientLabel = directoryText(data.clientName || data.name) || 'khách hàng';
        const aptLabel = directoryText(data.apartmentCode || data.apartmentId) || '';
        const whenLabel = directoryText(data.confirmedDateTime || data.dateTime).replace('T', ' · ');
        const statusText = statusLabels[data.status] || data.status || 'Chưa hoàn tất';
        tx.update(ref, {
          reminderCount: nextCount,
          lastRemindedAt: FieldValue.serverTimestamp(),
          lastRemindedBy: actorUid,
          lastRemindedByName: actorName,
          lastReminderNote: note,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(adminDb.collection('notifications').doc(), {
          recipientId,
          title: input.urgent ? 'THÚC GIỤC KHẨN: Lịch hẹn cần xử lý ngay' : 'Nhắc nhở xử lý lịch hẹn',
          message: `${actorName} nhắc nhở lịch dẫn khách ${clientLabel}${aptLabel ? ` · căn ${aptLabel}` : ''}${whenLabel ? ` (${whenLabel})` : ''} hiện ở trạng thái "${statusText}".${note ? ` Lời nhắn: "${note}"` : ' Vui lòng xác nhận hoặc cập nhật tiến độ sớm.'}`,
          type: 'booking_reminder',
          link: `/${ADMIN_PATH}/bookings`,
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(adminDb.collection('accessAudit').doc(), {
          actorUid, action: 'booking-reminder', target: [`${input.collection}/${input.id}`],
          after: { recipientId, reminderCount: nextCount, urgent: input.urgent === true },
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        return { success: true, reminderCount: nextCount, recipientId };
      });
      return reply(result);
    }
    if (input.action === 'update-booking') {
      if (input.status === undefined && input.adminNotes === undefined) {
        throw new AccessError(400, 'Cần cung cấp trạng thái hoặc ghi chú cập nhật.');
      }
      const statusLabels: Record<string, string> = {
        pending: 'Chờ xác nhận', approved: 'Đã tiếp nhận', confirmed: 'Đã xác nhận',
        contacted: 'Đã dẫn khách', failed: 'Hủy / Từ chối',
      };
      const result = await adminDb.runTransaction(async tx => {
        const ref = adminDb.doc(`${input.collection}/${input.id}`);
        const [actor, snap, allUsers] = await Promise.all([
          tx.get(actorRef),
          tx.get(ref),
          isAgent ? tx.get(adminDb.collection('users')) : Promise.resolve(null),
        ]);
        if (actor.data()?.role !== role) deny();
        if (!snap.exists) throw new AccessError(404, 'Không tìm thấy lịch hẹn.');
        const data = snap.data()!;
        if (isAgent && data.assignedAdminId !== actorUid) deny();
        if (input.status !== undefined) {
          if ((data.status === 'confirmed' && ['pending', 'approved'].includes(input.status))
            || (['contacted', 'failed'].includes(data.status) && ['pending', 'approved'].includes(input.status))) {
            throw new AccessError(409, 'Lịch đã chốt hoặc đã đóng, không thể quay lại trạng thái trước.');
          }
        }
        const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
        const statusChanged = input.status !== undefined && input.status !== data.status;
        const notesChanged = input.adminNotes !== undefined && input.adminNotes !== (data.adminNotes || '');
        if (!statusChanged && !notesChanged) return { success: true, changed: false };
        if (statusChanged) patch.status = input.status;
        if (notesChanged) patch.adminNotes = input.adminNotes;
        tx.update(ref, patch);

        const actorName = directoryText(actor.data()?.displayName) || directoryText(actor.data()?.email) || 'Nhân viên';
        const aptCode = input.collection === 'ctv_bookings'
          ? directoryText(data.apartmentCode || data.apartmentId) || 'N/A'
          : getPublicListingCode(directoryText(data.apartmentId), typeof data.apartmentPublicNumber === 'number' ? data.apartmentPublicNumber : undefined);
        const recipientId = input.collection === 'ctv_bookings' ? directoryText(data.ctvId) : directoryText(data.userId);
        if (recipientId && recipientId !== 'manual_entry' && recipientId !== actorUid) {
          if (statusChanged) {
            tx.set(adminDb.collection('notifications').doc(), {
              recipientId,
              title: 'Cập nhật trạng thái lịch hẹn',
              message: `Yêu cầu xem căn ${aptCode} đã chuyển sang: ${statusLabels[input.status!] || input.status}.`,
              type: 'status_update',
              link: '/profile/bookings',
              isRead: false,
              createdAt: FieldValue.serverTimestamp(),
            });
          } else if (notesChanged && input.adminNotes!.trim()) {
            tx.set(adminDb.collection('notifications').doc(), {
              recipientId,
              title: 'Ghi chú lịch hẹn được cập nhật',
              message: `${actorName} đã cập nhật ghi chú cho lịch hẹn căn ${aptCode}: ${input.adminNotes!.trim().slice(0, 200)}`,
              type: 'status_update',
              link: '/profile/bookings',
              isRead: false,
              createdAt: FieldValue.serverTimestamp(),
            });
          }
        }
        if (isAgent && allUsers) {
          const clientLabel = directoryText(data.clientName || data.name) || 'khách hàng';
          const managers = allUsers.docs.filter(u => ['admin', 'director'].includes(u.data().role) && u.id !== actorUid);
          const summary = statusChanged
            ? `${actorName} (CTV dẫn khách) vừa chuyển lịch khách ${clientLabel} · căn ${directoryText(data.apartmentCode || data.apartmentId)} sang "${statusLabels[input.status!] || input.status}".`
            : `${actorName} (CTV dẫn khách) vừa cập nhật ghi chú buổi dẫn cho khách ${clientLabel} · căn ${directoryText(data.apartmentCode || data.apartmentId)}.`;
          for (const mgr of managers) {
            tx.set(adminDb.collection('notifications').doc(), {
              recipientId: mgr.id,
              title: statusChanged ? 'CTV dẫn khách cập nhật lịch hẹn' : 'Ghi chú mới từ CTV dẫn khách',
              message: summary,
              type: 'work_update',
              link: `/${ADMIN_PATH}/bookings`,
              isRead: false,
              createdAt: FieldValue.serverTimestamp(),
            });
          }
        }
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        return {
          success: true,
          changed: true,
          telegramMeta: statusChanged
            ? {
                apartmentId: directoryText(data.apartmentId),
                apartmentCode: directoryText(data.apartmentInternalCode || data.apartmentCode || data.apartmentId) || input.id,
                clientName: directoryText(data.clientName || data.name) || 'Khách hàng',
                clientPhone: directoryText(data.clientPhone || data.phone),
                ctvName: input.collection === 'ctv_bookings' ? directoryText(data.ctvName) : '',
                assignedAdminName: directoryText(data.assignedAdminName),
                actorName,
                newDateTime: directoryText(data.confirmedDateTime || data.dateTime),
                newStatus: input.status!,
                note: input.adminNotes !== undefined ? input.adminNotes : directoryText(data.adminNotes),
              }
            : null,
        };
      });
      if (result.changed && 'telegramMeta' in result && result.telegramMeta) {
        const meta = result.telegramMeta;
        const kind =
          meta.newStatus === 'failed'
            ? 'cancelled'
            : meta.newStatus === 'contacted'
              ? 'completed'
              : 'status_updated';
        await notifyTelegramSafe(async () => {
          const apartment = await lookupApartmentRawInfo(
            adminDb,
            meta.apartmentId,
            meta.apartmentCode,
          );
          return notifyTelegramBookingChanged({
            kind,
            apartmentCode: meta.apartmentCode,
            apartment,
            clientName: meta.clientName,
            clientPhone: meta.clientPhone,
            ctvName: meta.ctvName || undefined,
            assignedAdminName: meta.assignedAdminName || undefined,
            actorName: meta.actorName,
            newDateTime: meta.newDateTime || undefined,
            newStatus: meta.newStatus,
            note: meta.note || undefined,
          });
        });
      }
      return reply({ success: result.success, changed: result.changed });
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
      const assigneeDocs = allUsers.docs.filter(s => ['admin', 'director', 'agent'].includes(s.data().role));
      const adminNames = new Map(assigneeDocs.map(s => [s.id, directoryText(s.data().displayName) || directoryText(s.data().email) || 'Nhân viên']));
      const allowedKeys = ['apartmentId', 'apartmentCode', 'apartmentPublicNumber', 'apartmentLink', 'clientName', 'clientPhone', 'ctvName', 'ctvPhone',
        'name', 'phone', 'dateTime', 'budget', 'consultationPrice', 'commissionSnapshot', 'status', 'isExternal', 'confirmedDateTime', 'confirmedMode', 'confirmedByName', 'viewingPreferences', 'reminderCount', 'lastRemindedAt', 'lastRemindedByName', 'lastReminderNote', 'createdAt', 'updatedAt'];
      const rows = bookings.flatMap((snapshot, index) => snapshot.docs.flatMap(s => {
        const data = s.data(), assigned = data.assignedAdminId === actorUid;
        if (isAgent && !assigned) return [];
        const row: Record<string, unknown> = { id: s.id, collection: ['user_bookings', 'ctv_bookings', 'guest_consultations'][index], type: index === 0 ? data.isExternal === true ? 'external' : 'user' : index === 1 ? 'ctv' : 'guest',
          canManage: true, canDelete: staff, isAssignedToMe: assigned,
          assignedAdminId: data.assignedAdminId || null, assignedAdminName: data.assignedAdminId ? adminNames.get(data.assignedAdminId) || 'Nhân viên không còn hoạt động' : '' };
        const extraKeys = staff ? ['notes', 'adminNotes', 'userId', 'ctvId', 'ownerAdminId', 'createdByAdminId', 'assignedAt'] : ['notes', 'adminNotes'];
        for (const key of [...allowedKeys, ...extraKeys]) {
          if (data[key] !== undefined) row[key] = ['createdAt', 'updatedAt', 'assignedAt', 'lastRemindedAt'].includes(key)
            ? typeof data[key]?.toMillis === 'function' ? { seconds: data[key].seconds, nanoseconds: data[key].nanoseconds } : data[key]
            : key === 'isExternal' ? data[key] === true : ['viewingPreferences', 'apartmentPublicNumber', 'reminderCount'].includes(key) ? data[key] : directoryText(data[key]);
        }
        if (staff) row.assignmentVersion = assignmentVersion(data);
        return [row];
      }));
      return { rows, ...(staff ? { admins: assigneeDocs.map(s => ({ uid: s.id, displayName: directoryText(s.data().displayName) || directoryText(s.data().email) || 'Nhân viên', email: directoryText(s.data().email), role: directoryText(s.data().role) })) } : {}) };
      });
      const apartmentIds = [...new Set(result.rows
        .filter(row => !row.apartmentCode || String(row.apartmentCode).startsWith('HR-'))
        .map(row => row.apartmentId).filter((id): id is string => typeof id === 'string' && id.length > 0))];
      const apartmentCodes = new Map<string, { sourceCode: string; publicNumber?: number }>();
      for (let offset = 0; offset < apartmentIds.length; offset += 100) {
        const group = apartmentIds.slice(offset, offset + 100);
        const aptSnaps = await adminDb.getAll(...group.map(id => adminDb.doc(`apartments/${id}`)));
        const apartments = await hydrateApartmentsWithPrivateServer(aptSnaps);
        for (const apartment of apartments) {
          apartmentCodes.set(apartment.id, {
            sourceCode: apartment.sourceCode || apartment.id,
            publicNumber: apartment.publicNumber,
          });
        }
      }
      result.rows = result.rows.map(row => {
        const apartment = apartmentCodes.get(String(row.apartmentId || ''));
        const normalizedLink = resolveBookingApartmentHref(
          typeof row.apartmentLink === 'string' ? row.apartmentLink : undefined,
          typeof row.apartmentId === 'string' ? row.apartmentId : undefined,
        );
        return { ...row,
          apartmentCode: apartment?.sourceCode || row.apartmentCode,
          apartmentPublicNumber: apartment?.publicNumber || row.apartmentPublicNumber,
          ...(normalizedLink ? { apartmentLink: normalizedLink } : {}) };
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
