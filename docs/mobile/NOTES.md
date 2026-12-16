# Lưu ý bắt buộc — app Hướng 1

Đọc file này trước khi viết bất kỳ màn Firebase nào. Rule Cursor: `.cursor/rules/mobile-firebase-sync.mdc`.

## Cấm

1. Clone Firestore / tạo database “bản mobile”.
2. Viết REST để giả Server Actions (`createOrUpdateApartmentAction`, `toggleFavoriteAction`, …).
3. Gọi URL website như API (trừ WebView trang pháp lý).
4. Đưa `GROQ_API_KEY` hoặc Firebase **service account** vào app.
5. Bỏ `submissionStatus == "published"` trên feed khách.
6. Cho client tự set `role: "admin"` hoặc tự `submissionStatus: "published"` khi là landlord.
7. Xóa hay “đơn giản hóa” field website để app chạy cho nhanh.

## Bẫy dữ liệu

- **Giá** là triệu VND (`12` = 12 triệu), không phải VND đầy đủ.
- **Đẩy tin** không có field `priority`. Website ghi đè `createdAt` + `updatedAt`.
- Tin thiếu `submissionStatus` **biến mất** khỏi query `== published`. Đừng lặp lại; admin có `backfillSubmissionStatusAction`.
- `aiContent.description` mới là mô tả B2C. Đừng đọc `listingSummary` cũ (đang migrate xóa).
- Favorite ID = apartment ID, nằm subcollection, không phải mảng `users.favorites` (signup còn ghi `favorites: []` rác — đừng dựa vào mảng đó).
- `notifyAdmins` cần **list** user `role==admin`. Rules repo **không cho list users** → trên app có thể fail; fallback Cloud Function.
- Notification `link` là path web. Map sang route app; đừng `Linking.openURL` vào `ADMIN_PATH`.

## Auth

- Cùng project → cùng tài khoản web/app.
- Google: native SDK, không `signInWithPopup`.
- Lần đầu Google: `setDoc(users/{uid}, { role: "user", email, ... }, { merge: true })`.
- Đổi mật khẩu: reauth `EmailAuthProvider` như `changePassword` trong `auth-service.ts`.
- User Google không đổi mật khẩu email (website đã chặn).

## Ảnh

- Path: `apartments/...` (form dùng `apartments/{Date.now()}-{id}.jpg`).
- Tối đa 15; nén trước khi upload (web: max width 1920, quality ~0.82).
- Xóa tin: xóa object Storage còn lại.
- `storage.rules` đang `allow write: if true` — siết `request.auth != null` trước store.

## Rules

So **rules đang deploy** trên Firebase Console với file repo. Repo đang thiếu booking + notification.

Khi siết:

- Public chỉ đọc tin `published` (hoặc tách field nhạy cảm).
- Write apartments: admin; landlord chỉ tin `landlordId == uid` và không tự published.
- Bookings: create đúng collection theo role; guest chỉ `guest_consultations`.
- Notifications: user chỉ đọc/sửa `isRead` tin `recipientId == uid`.

Test trên Expo với 4 tài khoản: user, CTV, landlord, admin.

## UI / UX app

- Mobile-first; không tràn ngang.
- Input font ≥ 16px (iOS zoom).
- Hoa hồng / địa chỉ / SĐT chủ nhà / mã `-` ẩn đúng `rbac.ts` + `source-code.ts`.
- Realtime chuông: `onSnapshot`, unsubscribe khi unmount.
- Offline: Firestore persistence mặc định; ghi rõ khi đang stale.

## Monorepo (khuyến nghị)

```
packages/shared   types, rbac, constants, search, price-range, source-code
apps/web          Next.js hiện tại
apps/mobile       Expo
```

Chưa tách monorepo thì copy có kiểm soát các file `src/lib/*` trên, không copy component React DOM.

## Chặng 2 — Tách PII sang `/private/{contact,staff}` & Siết `firestore.rules`

Từ Chặng 2, toàn bộ PII/dữ liệu nội bộ bị cấm ghi lên document gốc của `apartments` và `short_term_apartments` (`noRootPiiFields` / `noShortTermRootPiiFields` trong `firestore.rules`).

### Schema mới cho `apartments/{id}` & `short_term_apartments/{id}`

- **Root `apartments/{id}` (Công khai, không PII):** chỉ chứa trường công khai đã che số nhà/ngõ lồng (`title`, `aiContent`, `details` đã làm sạch hoặc `""`, `searchKeywords` chỉ từ trường công khai — không chứa `sourceCode`, `address`, SĐT), cùng `ownerAdminId`, `landlordId`, `publicNumber`, `submissionStatus`. Cấm tuyệt đối 6 key: `address`, `landlordPhoneNumber`, `contactPhone`, `sourceCode`, `commission`, `adminNotes` (và `actualLandlordPhone`, `ownerPhone`).
- **`apartments/{id}/private/contact`:** `{ address, landlordPhoneNumber, contactPhone, adminNotes, landlordId, updatedAt }`. Quyền đọc/ghi: `admin`/`director`, hoặc `landlord` sở hữu căn hộ (`create` kiểm tra `getAfter(...)`, `update`/`delete` kiểm tra `get(...)`).
- **`apartments/{id}/private/staff`:** `{ sourceCode, commission, details (thô), rawTitle, updatedAt }`. Quyền đọc: `admin`/`director`, hoặc `collaborator`/`agent` **chỉ khi căn hộ cha có `submissionStatus == "published"`**. Quyền tạo/sửa: `admin`/`director`; quyền xóa: `admin`/`director` hoặc `landlord` sở hữu căn (khi xóa căn, xóa `/private/contact` + `/private/staff` **trước** khi xóa document cha).
- **Root `short_term_apartments/{id}` (Công khai, không PII):** ngoài 6 key cấm trên còn **cấm `unitCode`** ở root (và bỏ hiển thị `unitCode` trên màn công khai).
- **`short_term_apartments/{id}/private/contact`:** `{ address, unitCode, landlordPhoneNumber, contactPhone, adminNotes, landlordId, updatedAt }` (`unitCode` chuyển từ root vào đây).
- **`short_term_apartments/{id}/private/staff`:** `{ sourceCode, details (thô), rawTitle, updatedAt }` (`commission` tiếp tục giữ riêng ở `short_term_commissions/{id}`).

### Tác động tương thích ngược trên `hanoi-residences-app`

1. **Khách & User thường (`user` / chưa đăng nhập):** Tương thích 100% ngay lập tức (vẫn query `apartments` và `short_term_apartments` như cũ, nhận dữ liệu đã che địa chỉ).
2. **CTV / Agent (`collaborator` / `agent`):** Màn chi tiết phải đọc thêm `apartments/{id}/private/staff` (`commission`, `sourceCode`, `details` thô) và `short_term_apartments/{id}/private/staff` (`sourceCode`, `details` thô) khi tin `published`.
3. **Chủ nhà (`landlord`):** Tạo/sửa tin phải tách ghi PII vào `/private/contact` (bắt buộc không gửi `address`, `landlordPhoneNumber`, `contactPhone`, `sourceCode`, `commission`, `adminNotes`, `unitCode` lên root). Khi xóa tin, xóa `/private/contact` + `/private/staff` trước khi xóa doc cha.
4. **Admin (`admin` / `director`):** Đọc hợp nhất root + `/private/contact` + `/private/staff`; `collectionGroup("private")` phải lọc `snap.ref.parent.parent.parent.id === "apartments"` (hoặc `"short_term_apartments"`) để tránh đụng độ chéo và bỏ qua doc mồ côi.
5. **Đặt lịch khách (`guest_consultations`):** `firestore.rules` khóa `allow create: if false;`. App mobile **không** được `setDoc` trực tiếp vào `guest_consultations`; phải gọi Cloud Function callable hoặc endpoint `/api/viewing-bookings` (có App Check / chống spam).

### Thứ tự triển khai bắt buộc (Zero-Downtime + Minimum-Version Gate)

1. **Deploy Web Chặng 2:** Web chuyển sang split-write root + `/private/*` và đọc fallback an toàn cả root cũ lẫn `/private/*`.
2. **Chạy Backfill & Kiểm tra Zero-Legacy:**
   - Dry-run: `node scripts/migrate-apartment-pii.cjs --project quang-apartment`
   - Apply: `node scripts/migrate-apartment-pii.cjs --project quang-apartment --apply`
   - Đảm bảo cổng kiểm tra `--verify-only` trả exit code `0` (không còn root doc nào giữ key PII cấm).
3. **Đồng bộ `firestore.rules` & Minimum-Version Gate trên Mobile:**
   - Copy `firestore.rules` từ repo web sang `hanoi-residences-app/firestore.rules`.
   - Phát hành bản `hanoi-residences-app` mới (đọc/ghi `/private/*` + booking qua callable/API) và bật **minimum-version gate / forced update** buộc các máy cũ nâng cấp *trước* khi deploy rules mới (tránh bản app cũ ghi root bị rules `noRootPiiFields` hoặc `guest_consultations: allow create: if false` chặn do trễ store).
4. **Deploy Indexes & Rules theo thứ tự:**
   - `firebase deploy --only firestore:indexes` (tạo `fieldOverrides` `COLLECTION_GROUP` cho `private.sourceCode` và `private.landlordPhoneNumber`).
   - Xác nhận lại `node scripts/migrate-apartment-pii.cjs --project quang-apartment --verify-only` pass.
   - `firebase deploy --only firestore:rules`.

## Graphify

Sau khi sửa code: `graphify update .`  
Hỏi kiến trúc: `graphify query "..."` — xem skill graphify.
