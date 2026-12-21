# Tiến độ nâng cấp Hanoi Residences (Nestliving Benchmark)

- Branch: `feat/seo-openbook-cro`
- Spec gốc: `docs/nestliving-upgrade-spec.md`
- Trạng thái hiện tại: `TOOL_FEE_XONG_CHO_TEST_LOCAL`

## Danh sách chặng

- [x] GĐ0: Khảo sát repo, root cause `"Đang tải..."` / Soft-404, danh sách file ảnh hưởng
- [x] GĐ1A: SSR/ISR cho Homepage & PDP + kiểm tra `robots.txt` + xử lý `SoldOut` / `404`
- [x] GĐ1B: URL ngữ nghĩa + mã căn `HR-xxxx` + `301 Redirect` từ `/apartments/[id]`
- [x] GĐ1C: Gỡ ép đăng nhập khi lưu tin, đổi `"Lịch dẫn"` → `"Lịch xem nhà"`, Mobile Sticky Dock Zalo/Gọi, Form 2 bước, GA4 events
- [x] TOOL-FEE: Tool trích xuất chi phí điện/nước/dịch vụ/wifi từ content SEO AI + CSS Grid 2×2 + unit test
- [ ] GĐ2A: Homepage 9 khối tinh gọn (màu xanh rêu – vàng gold – trắng)
- [ ] GĐ2B: PDP 65/35 Sticky + Bento media + Open-Book Pricing 4 dòng gọn + Tiện nghi Có/Không + Bản đồ POI 200m
- [ ] GĐ2C: Tối ưu ảnh WebP/AVIF, LCP/CLS + JSON-LD 4 tầng SSR từ server
- [ ] GĐ3: Split-View Map chuẩn Baymard + 8 trang quận (rule ≥ 5 căn) + Tool tính điện EVN

## Kết quả GĐ0 (khảo sát 22/12/2026, chưa sửa code)

### Nguyên nhân gốc "Đang tải..." → "Căn hộ không tồn tại" (đã đo trên production)
- RC1 – `src/app/loading.tsx` (root) + `src/app/(public)/loading.tsx` bọc MỌI trang trong Suspense: HTML gửi đầu tiên chỉ có spinner `PageLoading` "Đang tải...", nội dung thật stream sau và cần JS để hiện. Đo bằng Googlebot UA: trang chủ 200 nhưng HTML hiển thị có "Đang tải..."; PDP thật cũng có "Đang tải..." trong `<main>`.
- RC2 – Soft-404: vì shell đã gửi status 200 trước, `notFound()` trong `src/app/apartments/[id]/page.tsx` không đổi được status → `/apartments/khong-co-that-123` trả **200** + giao diện "Không tìm thấy căn hộ" (Google coi là Soft-404).
- RC3 – `getApartmentById` (`src/lib/data.ts` ~dòng 982) dùng Firestore **client SDK chưa đăng nhập** trên server (`src/firebase/server-init.ts`) nên bị `firestore.rules` chặn (chỉ đọc được `submissionStatus == 'published'`). Mọi lỗi (permission-denied với tin cũ thiếu `submissionStatus`, timeout lúc cold start, quota) bị `catch` nuốt → trả `null` → `notFound()` → căn có thật vẫn hiện "Căn hộ không tồn tại"; ISR `revalidate = 120` có thể cache luôn bản lỗi này.
- Phụ: `sitemap.ts` và `getApartments` cũng đọc qua client SDK; PDP không phân biệt "đã cho thuê" (nên 200 + `SoldOut`) với "đã xoá/ẩn" (nên 404 thật).

### File hiện có liên quan
- Homepage: `src/app/page.tsx` (ISR 120s, `getCachedFeaturedHomeApartments` / `getCachedFeaturedDistrictStats` trong `src/lib/data.ts`), `components/hero.tsx`, `featured-districts.tsx`, `apartment-card.tsx`.
- PDP: `src/app/apartments/[id]/page.tsx`, `[id]/not-found.tsx`, `src/components/apartment-details-page-client.tsx`, `src/lib/apartment-mapper.ts` (`toPublicApartment`), `src/lib/structured-data.ts` (đã có `SoldOut`/`InStock`), `src/components/related-apartments.tsx`.
- Loading/streaming: `src/app/loading.tsx`, `src/app/(public)/loading.tsx`, `src/app/[adminPath]/loading.tsx`, `src/components/page-loading.tsx`.
- Server actions: `src/app/actions.ts` (`revalidateApartmentCacheAction`, `generateSummaryAction`, `generateSummariesBatchAction`, `fetchApartmentsAction`); cache: `src/lib/apartment-cache.ts`, `cache-policy.ts`.
- SEO: `src/app/robots.ts` (ổn, không chặn trang công khai), `src/app/sitemap.ts` (revalidate 3600, URL `/apartments/{docId}`).
- Form nhập/sửa căn: `src/components/apartment-form.tsx`; trang admin `src/app/[adminPath]/apartments/{page,new/page,[id]/page,[id]/edit/page}.tsx`; AI flow `src/ai/flows/generate-listing-summary.ts`.
- Field lưu content SEO AI: `apartment.aiContent` = `{ seoTitle, seoDescription, description, highlights[], updatedAt }` (`src/lib/types.ts` `AiContent`). Mã căn công khai: `publicNumber` (hiển thị `HR-xxxx`).
- Tracking: `src/app/layout.tsx` (GA4 qua `@next/third-parties`, Meta Pixel inline, GTM chỉ khi có `NEXT_PUBLIC_GTM_ID`), `src/lib/analytics.ts` (`trackEvent` GA4 + fbq dùng chung event_id), `src/lib/attribution.ts`, `components/attribution-tracker.tsx`; Turnstile: `components/turnstile-widget.tsx`, `src/lib/turnstile.ts`; Telegram: `src/lib/telegram-bot.ts`, `src/app/api/telegram/*`.
- GĐ1C: chỗ ép đăng nhập khi lưu tin: `apartment-details-page-client.tsx` (~dòng 571), `apartment-card.tsx` (`AuthModal`), `src/lib/favorites-client.ts`, `src/lib/favorites.ts` (đã có `mergeFavoriteIds`); chữ "Lịch dẫn": `components/mobile-nav.tsx:39`, `header.tsx`, `profile/*`; liên hệ: `components/multi-contact.tsx`, `quick-contact.tsx`; form lead: `custom-request-form.tsx`, `booking-widget.tsx`.

### Kế hoạch GĐ1A – SSR thật + 404 đúng chuẩn
- Sửa: xoá (hoặc chuyển xuống chỉ trong admin) `src/app/loading.tsx` và `src/app/(public)/loading.tsx`; giữ `[adminPath]/loading.tsx`. Thanh tiến trình chuyển trang vẫn có nhờ `NavigationProgressProvider`.
- Sửa `src/lib/data.ts`: thêm `getPublicApartmentById` đọc bằng Admin SDK (`adminDb`), kiểm tra `submissionStatus === 'published'`; không tìm thấy → `null`, lỗi hạ tầng → **throw** (ra 500/error boundary, không cache thành 404).
- Sửa `src/app/apartments/[id]/page.tsx`: dùng hàm mới; căn `rented` → vẫn 200 + badge "Đã cho thuê" + `SoldOut` + căn tương tự; đã xoá/ẩn → `notFound()` (lúc này mới ra 404 thật). Thêm `src/app/apartments/[id]/error.tsx` nếu chưa có.
- Sửa `src/app/sitemap.ts`: đọc bằng Admin SDK, chỉ tin published. `robots.ts`: chỉ kiểm tra lại, gần như giữ nguyên.
- Kiểm chứng: `npm run build` + `next start`, curl với UA Googlebot: trang chủ/PDP không còn "Đang tải..." trong HTML; id giả → 404; căn đã thuê → 200 + SoldOut.
- Rủi ro: mất spinner lúc trang tải chậm (TTFB tăng nhẹ); Admin SDK bỏ qua rules nên bắt buộc lọc published + `toPublicApartment` để không lộ PII; test trong `tests/` đang mock `@/lib/data` cần cập nhật.

### Kế hoạch GĐ1B – URL ngữ nghĩa + HR-xxxx + redirect
- Tạo `src/lib/apartment-url.ts`: `buildApartmentPath(apt)` → `/can-ho/{slug-tieu-de}-hr-{publicNumber}`; căn thiếu `publicNumber` thì dùng tạm `/apartments/{id}`. Thêm unit test.
- Tạo `src/app/can-ho/[slug]/page.tsx` (+ `not-found.tsx`): tách `hr-(\d+)` ở cuối, tra theo `publicNumber` bằng Admin SDK; slug sai → redirect về slug đúng.
- Sửa `src/app/apartments/[id]/page.tsx`: căn có `publicNumber` → `permanentRedirect(buildApartmentPath)`.
- Thay mọi chỗ build link `/apartments/${id}`: `apartment-card.tsx`, `related-apartments.tsx`, `share-modal.tsx`, `sitemap.ts`, `structured-data.ts`, canonical/OG, `telegram-bot.ts`, `proposal-view-client.tsx`, `viewing-cart-page-client.tsx`, và tìm thêm bằng grep `/apartments/`.
- Rủi ro: link cũ trong Telegram/Zalo/partner-sync phải còn chạy (redirect giữ được); canonical đổi làm index biến động tạm thời; `publicNumber` phải duy nhất (đã có server cấp số); KHÔNG cho trang admin `[adminPath]/apartments` redirect theo.

### Kế hoạch GĐ1C – CRO
- Lưu tin không cần đăng nhập: `favorites-client.ts` lưu localStorage cho khách, gộp lên Firestore khi đăng nhập bằng `mergeFavoriteIds`; bỏ toast/AuthModal ép đăng nhập trong `apartment-details-page-client.tsx`, `apartment-card.tsx`.
- Đổi "Lịch dẫn" → "Lịch xem nhà" ở menu phía khách/người dùng thường (`mobile-nav.tsx`, `header.tsx`, `profile/bookings/page.tsx`); giữ "Lịch dẫn khách" cho CTV/Admin nội bộ và Telegram.
- Mobile Sticky Dock Zalo/Gọi trên PDP (tái sử dụng `multi-contact.tsx`/`quick-contact.tsx`, `md:hidden`, chừa `--safe-bottom`, không đè `mobile-nav`).
- Form lead 2 bước (bước 1: SĐT + nhu cầu, bước 2: thời gian/ghi chú) trong `custom-request-form.tsx`/`booking-widget.tsx`, giữ Turnstile + rate-limit + Telegram.
- GA4/Pixel: dùng sẵn `trackEvent` cho `click_call`, `click_zalo`, `add_to_viewing_cart`, `generate_lead` (event_id dùng chung).
- Rủi ro: gộp favorites trùng/mất dữ liệu; dock che nút khác trên iOS; đổi form có thể làm hỏng anti-spam → phải chạy `tests/rate-limit-turnstile.test.cjs`, `custom-request-api.test.cjs`, `attribution-analytics.test.mjs`.

### Cần người dùng quyết
- Redirect `/apartments/[id]` dùng `permanentRedirect` của Next (308, Google coi như 301) hay bắt buộc đúng mã 301 (phải tự viết Route Handler)?
- Mẫu URL: `/can-ho/{slug}-hr-{so}` có được không?
- Căn đã xoá: 404 hay 410?

## Ghi chú bàn giao (agent tự cập nhật sau mỗi đầu việc)

- File vừa sửa/tạo/xoá (GĐ1C):
  - Tạo mới: `src/lib/zalo-contact.ts` (helper deep link Zalo tự điền sẵn `HR-xxxx`, phố/ngõ/quận công khai, giá thuê — không lộ PII).
  - Sửa thuật ngữ `"Lịch dẫn"` → `"Lịch xem nhà"` cho khách/người dùng thường (giữ `"Lịch dẫn khách"` ở giao diện nội bộ CTV/Admin & Telegram): `src/components/mobile-nav.tsx`, `src/components/header.tsx`, `src/app/(public)/profile/bookings/page.tsx`, `src/app/(public)/profile/page.tsx`.
  - Gỡ ép đăng nhập khi lưu tin + tự gộp `localStorage` → Firestore khi đăng nhập (`mergeFavoriteIds`): `src/lib/favorites-client.ts`, `src/context/auth-context.tsx`, `src/components/apartment-card.tsx`, `src/components/apartment-details-page-client.tsx`, `src/app/(public)/favorites/page.tsx`.
  - Mobile Sticky Bottom Dock 50/50 (`md:hidden`: `Gọi Ngay` | `Chat Zalo`, chừa `--safe-bottom`, không đè `mobile-nav`): `src/components/multi-contact.tsx`, `src/components/booking-widget.tsx`, `src/app/globals.css`, `src/components/apartment-details-page-client.tsx`.
  - Form đặt lịch 2 bước (Bước 1 đúng 3 trường: Tên, SĐT/Zalo, Khung giờ 1 chạm Hôm nay/Ngày mai/Cuối tuần + Sáng/Chiều/Tối; giữ nguyên Turnstile + rate-limit + Telegram; Bước 2 tùy chọn cập nhật qua `PATCH /api/viewing-bookings`): `src/lib/viewing-booking.ts`, `src/app/api/viewing-bookings/route.ts`, `src/components/booking-widget.tsx`, `src/components/custom-request-form.tsx`.
  - GA4 / Meta Pixel (`trackEvent` dùng chung `event_id` / `eventID`): bổ sung `save_listing` (`AddToWishlist`) trong `src/lib/analytics.ts`, cập nhật `tests/attribution-analytics.test.mjs`, sửa mock `adminDb.where().where()` còn thiếu từ GĐ1A trong `tests/custom-request-api.test.cjs`.
- Lệnh verify cuối cùng:
  - `npm run typecheck` → exit 0 (0 lỗi)
  - `node --test tests/rate-limit-turnstile.test.cjs tests/custom-request-api.test.cjs tests/attribution-analytics.test.mjs` → 11/11 pass
  - `npm run build` → exit 0 (đã compile & build production thành công, chưa deploy)
- File vừa sửa/tạo (TOOL-FEE):
  - Schema tương thích ngược (`pricingSource`, `needsReview`, `pricingBreakdown`, `FeeFieldKey`, `ServiceFeeBreakdownItem`, `FeeFieldMeta`): `src/lib/types.ts`, `src/lib/apartments-write-client.ts`, `src/app/api/apartments/create/route.ts`.
  - Tạo mới parser & normalizer thuần TypeScript phía client (không gọi API AI nền): `src/lib/seo-fee-extractor.ts` (`extractFeesFromSeoContent`, `mergeExtractedFeesIntoForm` hỗ trợ 2 chế độ `"fill_empty"` & `"normalize_all"` kèm preview `Cũ → Mới`, `normalizeApartmentFeesForSave`, chuẩn hoá tiền/đơn vị, cộng dồn cùng đơn vị, tách riêng phụ phí khác đơn vị, giữ nguyên bản + gắn `needsReview` cho cụm gộp mơ hồ).
  - Tạo mới UI panel Grid `2×2` tông xanh rêu (`#2D4A3E`) – vàng gold (`#CDA533`) – trắng: `src/components/apartment-fee-panel.tsx` (nút `"Tự điền chi phí từ SEO"`, nút `"Chuẩn hoá lại tất cả từ SEO"` có preview `Cũ → Mới` trước khi áp dụng, nút `"Hoàn tác"`, bảo vệ `manualFields`, chi tiết phụ phí & câu gốc thu gọn mặc định).
  - Tích hợp vào form Admin/CTV & chuẩn hoá trước khi lưu DB: `src/components/apartment-form.tsx`.
  - Cập nhật PDP Open-Book Pricing 4 dòng ngang thoáng + link `Chi tiết (n)` thu gọn (chỉ hiện khi DB có dữ liệu): `src/components/apartment-information.tsx`.
  - Tạo mới script dry-run mặc định (không ghi đè production): `scripts/normalize-fees-from-seo.cjs`.
  - Tạo mới unit test (7 mẫu thực tế): `tests/seo-fee-extractor.test.mjs`.
- Lệnh verify cuối cùng (TOOL-FEE):
  - `node --test tests/seo-fee-extractor.test.mjs tests/lease-terms-extractor.test.mjs` → 19/19 pass
  - `npm run typecheck` → exit 0 (0 lỗi)
  - `npm run build` → exit 0 (build production thành công, chưa deploy, chưa chạy `--apply`)
- Việc dang dở cần làm tiếp nếu phiên bị ngắt: Chờ người dùng test local `TOOL-FEE` (form thêm/sửa căn hộ + PDP khách + tùy chọn chạy `node scripts/normalize-fees-from-seo.cjs --dry-run`) trước khi chuyển sang `GĐ2A`.
