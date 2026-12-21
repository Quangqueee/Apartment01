import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { adminAuth, adminDb } from '@/firebase/admin-init';
import { canChangeRole, grantId, SHARE_KINDS, sharedView } from '@/lib/sharing-policy';
import type { UserRole } from '@/lib/rbac';
import { directoryText } from '@/lib/director-account-directory';
import { ADMIN_PATH } from '@/lib/constants';
import {
  MAX_PHONE_LIST_LENGTH,
  normalizePhoneListString,
  validatePhoneListString,
} from '@/lib/phone-list';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const uidSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const idSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
const kindSchema = z.enum(SHARE_KINDS);
const recipientsSchema = z.array(uidSchema).max(50).transform(values => [...new Set(values)]);
const managedCollections = ['users', 'user_bookings', 'ctv_bookings', 'guest_consultations',
  'apartments', 'short_term_apartments'] as const;
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('overview') }).strict(),
  z.object({ action: z.literal('history') }).strict(),
  z.object({ action: z.literal('request'), kind: kindSchema, recipients: recipientsSchema,
    note: z.string().trim().min(1).max(1000) }).strict(),
  z.object({ action: z.literal('review'), id: idSchema, decision: z.enum(['approved', 'rejected']),
    recipients: recipientsSchema }).strict(),
  z.object({ action: z.literal('grant'), ownerAdminId: uidSchema, kind: kindSchema,
    recipients: recipientsSchema }).strict(),
  z.object({ action: z.literal('shared'), ownerAdminId: uidSchema, kind: kindSchema,
    id: idSchema.optional(), collection: z.enum(managedCollections).optional() }).strict(),
  z.object({ action: z.literal('phone-read'), collection: z.enum(['apartments', 'short_term_apartments']), id: idSchema }).strict(),
  z.object({ action: z.literal('phone-write'), collection: z.enum(['apartments', 'short_term_apartments']), id: idSchema,
    phone: z.string().trim().max(MAX_PHONE_LIST_LENGTH).refine(
      v => validatePhoneListString(v, { allowEmpty: true }).valid,
      { message: 'Danh sách số điện thoại không hợp lệ (tối đa 5 số, mỗi số 8–15 chữ số).' },
    ) }).strict(),
  z.object({ action: z.literal('role'), uid: uidSchema,
    role: z.enum(['user', 'collaborator', 'landlord', 'agent', 'admin', 'director']),
    approveLandlord: z.boolean().optional() }).strict(),
  z.object({ action: z.literal('revoke-admin'), uid: uidSchema,
    disableAuth: z.boolean().optional() }).strict(),
  z.object({ action: z.literal('set-auth-disabled'), uid: uidSchema,
    disabled: z.boolean() }).strict(),
  z.object({ action: z.literal('assign'), collection: z.enum(managedCollections), id: idSchema,
    ownerAdminId: uidSchema }).strict(),
  z.object({ action: z.literal('unassigned'), collection: z.enum(managedCollections) }).strict(),
]);
class AccessError extends Error { constructor(public status: number, message: string) { super(message); } }
const denied = () => { throw new AccessError(403, 'Không có quyền truy cập.'); };
function audit(actor: string, action: string, target: string, before: unknown, after: unknown) {
  return { actorUid: actor, action, target, before, after, createdAt: FieldValue.serverTimestamp() };
}

export async function POST(request: NextRequest) {
  try {
    const bearer = request.headers.get('authorization');
    if (!bearer?.startsWith('Bearer ')) throw new AccessError(401, 'Vui lòng đăng nhập.');
    let actorUid: string;
    try { actorUid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid; }
    catch { throw new AccessError(401, 'Phiên đăng nhập không hợp lệ.'); }
    const input = bodySchema.parse(await request.json());
    // Every operation re-reads authority. Mutations also re-read it inside their transaction.
    const actorRef = adminDb.doc(`users/${actorUid}`);
    const actor = (await actorRef.get()).data();
    if (!actor) denied();
    const role = actor!.role as UserRole;
    const staff = role === 'admin' || role === 'director';
    const director = role === 'director';
    if (input.action === 'history') {
      if (!director) denied();
      const events = await adminDb.collection('accessAudit').orderBy('createdAt', 'desc').limit(50).get();
      if ((await actorRef.get()).data()?.role !== 'director') denied();
      return reply({ events: events.docs.map(s => {
        const event = s.data();
        return { id: s.id, actorUid: event.actorUid || '', action: event.action || '',
          count: Array.isArray(event.target) ? event.target.length : 1,
          target: Array.isArray(event.target) ? event.target.filter((v: unknown) => typeof v === 'string') : typeof event.target === 'string' ? [event.target] : [],
          createdAt: typeof event.createdAt?.seconds === 'number' && Number.isFinite(new Date(event.createdAt.seconds * 1000).getTime()) ? { seconds: event.createdAt.seconds, nanoseconds: event.createdAt.nanoseconds || 0 } : null };
      }) });
    }

    if (input.action === 'overview') {
      if (!staff) denied();
      const [requests, grants, accounts, legacyAdmins] = await Promise.all([
        adminDb.collection('shareRequests').get(),
        adminDb.collection('shareGrants').get(),
        adminDb.collection('users').get(),
        adminDb.doc('accessConfig/legacyAdminAccess').get(),
      ]);
      const picker = accounts.docs.map(s => ({ uid: s.id, label: directoryText(s.data().displayName) || directoryText(s.data().email) || s.id,
        email: directoryText(s.data().email), role: directoryText(s.data().role) || 'unclassified' }));
      if ((await actorRef.get()).data()?.role !== role) denied();
      return reply({ requests: requests.docs.map(s => ({ ...s.data(), id: s.id })),
        grants: grants.docs.map(s => ({ ...s.data(), id: s.id })), accounts: picker,
        legacyAdminAccess: legacyAdmins.data()?.status === 'complete' ? legacyAdmins.data()?.adminUids || [] : [] });
    }

    if (input.action === 'shared') {
      if (input.kind === 'bookings' && !staff) denied();
      const collections = input.kind === 'bookings' ? ['user_bookings', 'ctv_bookings', 'guest_consultations'] : ['users'];
      const ref = adminDb.doc(`shareGrants/${grantId(input.ownerAdminId, input.kind, actorUid)}`);
      await adminDb.runTransaction(async tx => {
        const freshActor = (await tx.get(actorRef)).data();
        if (input.kind === 'bookings' && !['admin', 'director'].includes(freshActor?.role)) denied();
        const grant = (await tx.get(ref)).data();
        if (!(['admin', 'director'].includes(freshActor?.role) || grant?.active === true)) denied();
      });
      const rows: Record<string, unknown>[] = [];
      if (input.id && (!input.collection || !collections.includes(input.collection))) denied();
      for (const collection of collections) {
        const query = adminDb.collection(collection).where('ownerAdminId', '==', input.ownerAdminId);
        const docs = input.id ? (collection === input.collection ? [await adminDb.doc(`${collection}/${input.id}`).get()] : [])
          : (await (collection === 'users' ? query.where('role', '==', input.kind === 'collaborators' ? 'collaborator' : 'user') : query).get()).docs;
        for (const s of docs) {
          const data = s.data();
          if (!data || data.ownerAdminId !== input.ownerAdminId) continue;
          if (collection === 'users' && data.role !== (input.kind === 'collaborators' ? 'collaborator' : 'user')) continue;
          if (input.kind === 'customers' && !staff) {
            const permission = (await adminDb.doc(`customerVisibility/${s.id}`).get()).data();
            if (permission?.legacy !== true) continue;
          }
          rows.push(sharedView(s.id, collection, data));
        }
      }
      // Recheck after reads so a concurrent revocation cannot authorize a later response.
      const [freshActor, freshGrant] = await Promise.all([actorRef.get(), ref.get()]);
      if (input.kind === 'bookings' && !['admin', 'director'].includes(freshActor.data()?.role)) denied();
      if (!(['admin', 'director'].includes(freshActor.data()?.role) || freshGrant.data()?.active === true)) denied();
      return reply({ rows });
    }

    if (input.action === 'phone-read') {
      if (!director) denied();
      const s = await adminDb.doc(`landlordContacts/${input.collection}~${input.id}`).get();
      if ((await actorRef.get()).data()?.role !== 'director') denied();
      return reply({ phone: s.data()?.phone || '' });
    }

    if (input.action === 'unassigned') {
      if (!staff) denied();
      const docs = await adminDb.collection(input.collection).get();
      if ((await actorRef.get()).data()?.role !== role) denied();
      return reply({ rows: docs.docs.filter(s => !s.data().ownerAdminId
        && !(input.collection === 'users' && ['admin', 'director'].includes(s.data().role))).map(s => ({ id: s.id,
        label: s.data().title || s.data().displayName || s.data().name || s.data().clientName || s.id,
        role: s.data().role || null })) });
    }

    const auditRef = adminDb.collection('accessAudit').doc();
    const postAuth: { revokeTokensForUid: string | null; setAuthDisabledForUid: { uid: string; disabled: boolean } | null } = {
      revokeTokensForUid: null,
      setAuthDisabledForUid: null,
    };
    await adminDb.runTransaction(async tx => {
      const freshActor = (await tx.get(actorRef)).data();
      const currentRole = freshActor?.role as UserRole;
      const isDirector = currentRole === 'director';
      const isStaff = isDirector || currentRole === 'admin';
      if (!isStaff) denied();

      if (input.action === 'phone-write') {
        if (!isDirector) denied();
        const apartment = await tx.get(adminDb.doc(`${input.collection}/${input.id}`));
        if (!apartment.exists) throw new AccessError(404, 'Không tìm thấy căn hộ.');
        const contactRef = adminDb.doc(`landlordContacts/${input.collection}~${input.id}`);
        const normalizedPhone = normalizePhoneListString(input.phone);
        tx.set(contactRef, { phone: normalizedPhone, updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp() });
        // Never log old or new phone values.
        tx.set(auditRef, audit(actorUid, 'phone-update', contactRef.path, null, { updated: true }));
        return;
      }
      if (input.action === 'revoke-admin') {
        if (!isDirector || input.uid === actorUid) denied();
        const targetRef = adminDb.doc(`users/${input.uid}`);
        const [targetSnap, legacySnap, activeGrants, customerVis, leadVis] = await Promise.all([
          tx.get(targetRef),
          tx.get(adminDb.doc('accessConfig/legacyAdminAccess')),
          tx.get(adminDb.collection('shareGrants').where('recipientUid', '==', input.uid).where('active', '==', true)),
          tx.get(adminDb.collection('customerVisibility')),
          tx.get(adminDb.collection('customerLeadVisibility')),
        ]);
        const target = targetSnap.data();
        if (!target) throw new AccessError(404, 'Không tìm thấy tài khoản.');
        if (target.role !== 'admin') throw new AccessError(400, 'Chỉ có thể truất quyền tài khoản đang là Admin.');
        tx.update(targetRef, {
          role: 'user',
          requestStatus: FieldValue.delete(),
          adminRevokedAt: FieldValue.serverTimestamp(),
          adminRevokedBy: actorUid,
        });
        const legacyData = legacySnap.data();
        if (legacySnap.exists && Array.isArray(legacyData?.adminUids) && legacyData.adminUids.includes(input.uid)) {
          tx.update(legacySnap.ref, {
            adminUids: legacyData.adminUids.filter((id: unknown) => id !== input.uid),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        for (const g of activeGrants.docs) {
          tx.update(g.ref, { active: false, updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp() });
        }
        for (const docSnap of [...customerVis.docs, ...leadVis.docs]) {
          const readers = docSnap.data()?.adminReaders;
          if (Array.isArray(readers) && readers.includes(input.uid)) {
            tx.update(docSnap.ref, {
              adminReaders: readers.filter((id: unknown) => id !== input.uid),
              updatedBy: actorUid,
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        }
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        tx.set(auditRef, audit(actorUid, 'admin-revoked', targetRef.path,
          { role: target.role }, { role: 'user', disableAuth: input.disableAuth === true }));
        postAuth.revokeTokensForUid = input.uid;
        if (input.disableAuth === true) postAuth.setAuthDisabledForUid = { uid: input.uid, disabled: true };
        return;
      }
      if (input.action === 'set-auth-disabled') {
        if (!isDirector || input.uid === actorUid) denied();
        const targetRef = adminDb.doc(`users/${input.uid}`);
        const target = (await tx.get(targetRef)).data();
        if (target?.role === 'director') throw new AccessError(403, 'Hãy hạ vai trò Giám đốc trước khi khóa đăng nhập.');
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        tx.set(auditRef, audit(actorUid, input.disabled ? 'account-disabled' : 'account-enabled',
          targetRef.path, null, { disabled: input.disabled }));
        postAuth.setAuthDisabledForUid = { uid: input.uid, disabled: input.disabled };
        if (input.disabled) postAuth.revokeTokensForUid = input.uid;
        return;
      }
      if (input.action === 'role') {
        if (input.role === 'director') throw new AccessError(403, 'Không thể cấp vai trò Giám đốc từ trang quản lý.');
        const targetRef = adminDb.doc(`users/${input.uid}`);
        const targetSnap = await tx.get(targetRef);
        const target = targetSnap.data();
        if (!target) throw new AccessError(404, 'Không tìm thấy tài khoản.');
        const landlordRequest = target.landlordApprovalStatus === 'pending' && input.role === 'landlord' && input.approveLandlord === true;
        if (!canChangeRole(currentRole, actorUid, input.uid, target.role, input.role, target.ownerAdminId, landlordRequest)) denied();
        if (input.approveLandlord && input.role !== 'landlord') denied();
        const demotingStaff = ['admin', 'director'].includes(target.role) && !['admin', 'director'].includes(input.role);
        let legacySnap = null;
        let activeGrants = null;
        let customerVis = null;
        let leadVis = null;
        if (demotingStaff) {
          [legacySnap, activeGrants, customerVis, leadVis] = await Promise.all([
            tx.get(adminDb.doc('accessConfig/legacyAdminAccess')),
            tx.get(adminDb.collection('shareGrants').where('recipientUid', '==', input.uid).where('active', '==', true)),
            tx.get(adminDb.collection('customerVisibility')),
            tx.get(adminDb.collection('customerLeadVisibility')),
          ]);
        }
        const revokingLandlord =
          target.role === 'landlord' &&
          input.role !== 'landlord' &&
          input.approveLandlord === false;
        tx.update(targetRef, { role: input.role, requestStatus: FieldValue.delete(),
          ...(input.approveLandlord ? { landlordApprovalStatus: 'approved' } : {}),
          ...(revokingLandlord
            ? {
                landlordApprovalStatus: 'rejected',
                landlordRequestData: FieldValue.delete(),
                landlordRequestSubmittedAt: FieldValue.delete(),
              }
            : {}),
          ...(demotingStaff ? { adminRevokedAt: FieldValue.serverTimestamp(), adminRevokedBy: actorUid } : {}) });
        if (demotingStaff && legacySnap?.exists && Array.isArray(legacySnap.data()?.adminUids) && legacySnap.data()!.adminUids.includes(input.uid)) {
          tx.update(legacySnap.ref, {
            adminUids: legacySnap.data()!.adminUids.filter((id: unknown) => id !== input.uid),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        if (demotingStaff && activeGrants) {
          for (const g of activeGrants.docs) {
            tx.update(g.ref, { active: false, updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp() });
          }
        }
        if (demotingStaff && customerVis && leadVis) {
          for (const docSnap of [...customerVis.docs, ...leadVis.docs]) {
            const readers = docSnap.data()?.adminReaders;
            if (Array.isArray(readers) && readers.includes(input.uid)) {
              tx.update(docSnap.ref, {
                adminReaders: readers.filter((id: unknown) => id !== input.uid),
                updatedBy: actorUid,
                updatedAt: FieldValue.serverTimestamp(),
              });
            }
          }
        }
        if (!demotingStaff && input.role !== target.role && ['collaborator', 'agent', 'landlord', 'admin'].includes(input.role)) {
          const roleNames: Record<string, string> = {
            collaborator: 'Cộng tác viên (CTV)',
            agent: 'CTV dẫn khách',
            landlord: 'Chủ nhà / Đối tác',
            admin: 'Quản trị viên (Admin)',
          };
          const destLink = input.role === 'agent' || input.role === 'admin'
            ? `/${ADMIN_PATH}`
            : input.role === 'landlord'
              ? '/profile/apartments'
              : '/profile/bookings';
          tx.set(adminDb.collection('notifications').doc(), {
            recipientId: input.uid,
            title: `Cập nhật vai trò: ${roleNames[input.role] || input.role}`,
            message: input.role === 'agent'
              ? 'Tài khoản của bạn đã được cấp quyền CTV dẫn khách. Bạn có thể xem đầy đủ tính năng CTV và vào Khu vực dẫn khách để quản lý lịch được phân công.'
              : `Tài khoản của bạn đã được cấp vai trò ${roleNames[input.role] || input.role} trên Hanoi Residences.`,
            type: 'system',
            link: destLink,
            isRead: false,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        tx.set(auditRef, audit(actorUid, 'role-change', targetRef.path, { role: target.role }, { role: input.role }));
        if (demotingStaff) postAuth.revokeTokensForUid = input.uid;
        return;
      }
      if (input.action === 'assign') {
        const owner = (await tx.get(adminDb.doc(`users/${input.ownerAdminId}`))).data();
        if (!['admin', 'director'].includes(owner?.role)) throw new AccessError(400, 'Chủ sở hữu phải là Admin hoặc Giám đốc.');
        const targetRef = adminDb.doc(`${input.collection}/${input.id}`);
        const target = (await tx.get(targetRef)).data();
        if (!target) throw new AccessError(404, 'Không tìm thấy bản ghi.');
        if (input.collection === 'users' && ['director', 'admin'].includes(target.role)) denied();
        if (target.ownerAdminId) throw new AccessError(409, 'Bản ghi đã có chủ quản lý. Dùng phân công công việc để giữ nguyên nguồn tạo.');
        tx.update(targetRef, { ownerAdminId: input.ownerAdminId });
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        tx.set(auditRef, audit(actorUid, 'owner-assign', targetRef.path,
          { ownerAdminId: target.ownerAdminId || null }, { ownerAdminId: input.ownerAdminId }));
        return;
      }
      if (input.action === 'request') {
        if (input.kind === 'customers') throw new AccessError(400, 'Chọn khách hàng cụ thể ở khu vực Khách hàng.');
        const targets = await Promise.all(input.recipients.map(uid => tx.get(adminDb.doc(`users/${uid}`))));
        if (!input.recipients.length || targets.some(s => !s.exists)) throw new AccessError(400, 'Chọn tài khoản hợp lệ.');
        if (input.kind === 'bookings' && targets.some(s => !['admin', 'director'].includes(s.data()?.role))) throw new AccessError(400, 'Lịch dẫn khách chỉ được chia sẻ cho Admin nội bộ.');
        const ref = adminDb.collection('shareRequests').doc();
        tx.set(ref, { ownerAdminId: actorUid, kind: input.kind, proposedRecipients: input.recipients,
          note: input.note, status: 'pending', createdAt: FieldValue.serverTimestamp() });
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        tx.set(auditRef, audit(actorUid, 'share-request', ref.path, null, { kind: input.kind, recipients: input.recipients }));
        return;
      }
      if (input.action === 'review' || input.action === 'grant') {
        const requestRef = input.action === 'review' ? adminDb.doc(`shareRequests/${input.id}`) : null;
        const pending = requestRef ? (await tx.get(requestRef)).data() : null;
        if (requestRef && (!pending || pending.status !== 'pending')) throw new AccessError(409, 'Đề nghị đã được xử lý hoặc không tồn tại.');
        const owner = input.action === 'grant' ? input.ownerAdminId : pending!.ownerAdminId;
        const kind = input.action === 'grant' ? input.kind : kindSchema.parse(pending!.kind);
        if (kind === 'customers' && !(input.action === 'review' && input.decision === 'rejected')) {
          throw new AccessError(400, 'Quyền khách hàng cần cấp theo từng khách hàng.');
        }
        const ownerDoc = (await tx.get(adminDb.doc(`users/${owner}`))).data();
        if (!['admin', 'director'].includes(ownerDoc?.role)) throw new AccessError(400, 'Admin sở hữu không hợp lệ.');
        const rejected = input.action === 'review' && input.decision === 'rejected';
        const old = await tx.get(adminDb.collection('shareGrants').where('ownerAdminId', '==', owner).where('kind', '==', kind).where('active', '==', true));
        const targets = await Promise.all(input.recipients.map(uid => tx.get(adminDb.doc(`users/${uid}`))));
        if (!rejected && targets.some(s => !s.exists)) throw new AccessError(400, 'Tài khoản được cấp quyền không tồn tại.');
        if (!rejected && kind === 'bookings' && targets.some(s => !['admin', 'director'].includes(s.data()?.role))) throw new AccessError(400, 'Lịch dẫn khách chỉ được chia sẻ cho Admin nội bộ.');
        const previous = old.docs.filter(s => s.data().active).map(s => s.data().recipientUid);
        if (!rejected) {
          // Replace the exact recipient list, atomically revoke removed recipients.
          for (const s of old.docs) tx.update(s.ref, { active: false, updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp() });
          for (const uid of input.recipients) tx.set(adminDb.doc(`shareGrants/${grantId(owner, kind, uid)}`), {
            ownerAdminId: owner, kind, recipientUid: uid, active: true,
            updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp(),
          });
        }
        if (requestRef) tx.update(requestRef, { status: input.action === 'review' ? input.decision : 'approved',
          approvedRecipients: rejected ? [] : input.recipients, reviewedBy: actorUid, reviewedAt: FieldValue.serverTimestamp() });
        tx.set(adminDb.doc('customerAccessState/records'), { updatedAt: FieldValue.serverTimestamp() });
        tx.set(auditRef, audit(actorUid, rejected ? 'share-rejected' : input.action === 'review' ? 'share-approved' : 'share-replaced',
          `${owner}/${kind}`, { recipients: previous }, { recipients: rejected ? previous : input.recipients,
            requestId: requestRef?.id || null }));
      }
    });
    let revokedTokens = false;
    let authUpdated = false;
    const { revokeTokensForUid, setAuthDisabledForUid } = postAuth;
    if (setAuthDisabledForUid && typeof adminAuth.updateUser === 'function') {
      try {
        await adminAuth.updateUser(setAuthDisabledForUid.uid, { disabled: setAuthDisabledForUid.disabled });
        authUpdated = true;
      } catch (err) {
        if (input.action === 'set-auth-disabled') throw new AccessError(404, 'Không tìm thấy tài khoản đăng nhập (Auth) để cập nhật.');
        console.error('setAuthDisabled after revoke:', err);
      }
    }
    if (revokeTokensForUid && typeof adminAuth.revokeRefreshTokens === 'function') {
      try {
        await adminAuth.revokeRefreshTokens(revokeTokensForUid);
        revokedTokens = true;
      } catch (err) {
        console.error('revokeRefreshTokens:', err);
      }
    }
    return reply({ success: true, ...(revokeTokensForUid ? { revokedTokens } : {}), ...(setAuthDisabledForUid ? { authUpdated, disabled: setAuthDisabledForUid.disabled } : {}) });
  } catch (error) {
    // No request bodies, private values, credential errors or document contents in logs.
    const status = error instanceof AccessError ? error.status : error instanceof z.ZodError ? 400 : 500;
    return reply({ error: error instanceof AccessError ? error.message : status === 400 ? 'Dữ liệu yêu cầu không hợp lệ.' : 'Không thể xử lý yêu cầu.' }, status);
  }
}
function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Authorization' } });
}
