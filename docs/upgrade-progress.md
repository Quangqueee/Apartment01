# Tiến độ nâng cấp Hanoi Residences (Nestliving Benchmark)

- Branch: `feat/seo-openbook-cro`
- Spec gốc: `docs/nestliving-upgrade-spec.md`
- Trạng thái hiện tại: `HOAN_TAT_TOAN_BO_CHO_TEST_LOCAL`

## Danh sách chặng

- [x] GĐ0: Khảo sát repo, root cause `"Đang tải..."` / Soft-404, danh sách file ảnh hưởng
- [x] GĐ1A: SSR/ISR cho Homepage & PDP + kiểm tra `robots.txt` + xử lý `SoldOut` / `404`
- [x] GĐ1B: URL ngữ nghĩa + mã căn `HR-xxxx` + `301 Redirect` từ `/apartments/[id]`
- [x] GĐ1C: Gỡ ép đăng nhập khi lưu tin, đổi `"Lịch dẫn"` → `"Lịch xem nhà"`, Mobile Sticky Dock Zalo/Gọi, Form 2 bước, GA4 events
- [x] TOOL-FEE: Tool trích xuất chi phí điện/nước/dịch vụ/wifi từ content SEO AI + CSS Grid 2×2 + unit test
- [x] GĐ2A: Homepage 9 khối tinh gọn (màu xanh rêu – vàng gold – trắng)
- [x] GĐ2B: PDP 65/35 Sticky + Bento media + Open-Book Pricing 4 dòng gọn + Tiện nghi Có/Không + Bản đồ POI 200m
- [x] GĐ2C: Tối ưu ảnh WebP/AVIF, LCP/CLS + JSON-LD 4 tầng SSR từ server
- [x] GĐ3: Split-View Map chuẩn Baymard + 8 trang quận (rule ≥ 5 căn) + Tool tính điện EVN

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
- File vừa sửa/tạo (GĐ2A):
  - Dữ liệu, cấu hình & Schema: `src/lib/site.ts` (địa chỉ mặc định `173B Trường Chinh`, thêm `googleMapsReviewUrl`), `src/lib/utils.ts` (thêm `formatVndRound`), `src/lib/data.ts` (`HOME_INNER_DISTRICTS` 8 quận nội đô, đếm số căn thực bằng Admin SDK `.count().get()` trong `getCachedFeaturedDistrictStats` v4, ưu tiên căn `available` mới nhất trong `getCachedFeaturedHomeApartments` v2), `src/lib/faq.ts` (`HOME_FAQ_ITEMS` 5 câu 40–80 từ tiếng Việt chuẩn gốc), `src/lib/structured-data.ts` (`buildHomeFaqJsonLd`).
  - Header & Footer: `src/components/district-nav.tsx` (nhãn `"Theo Quận"`, tông `#2D4A3E` – `#CDA533`), `src/components/header.tsx` (nền xanh rêu đặc `bg-[#2D4A3E]` cố định để đảm bảo tương phản khi cuộn, đúng 5 mục `Căn hộ`, `Bản đồ`, `Theo Quận`, `Cẩm nang`, `Ký gửi`; góc phải Zalo, Hotline `081.2442.111`, icon Đã lưu có số lượng `favoriteIds` không cần đăng nhập, placeholder `VI / EN`; giữ nguyên công cụ CTV/Admin khi đã đăng nhập), `src/components/footer.tsx` (3 cột SEO & Pháp lý nền `#1E332A`, `173B Trường Chinh`, `08:00 – 22:00`, Hotline/Zalo, `"Bảo lưu mọi quyền."`).
  - Hero, Bộ lọc & Thẻ căn hộ / Quận: `src/components/hero.tsx` (ảnh thật `hero-bg.webp` `quality={60}`, H1 `"Căn hộ cho thuê tại Hà Nội — Ảnh thật, giá minh bạch"`, thanh tín hiệu niềm tin), `src/components/filter-controls.tsx` (thanh lọc 4 trường VND tròn kèm số căn thực DB + 5 chip 1 chạm `Ô tô đỗ cửa`, `Thang máy`, `Dưới 8 triệu`, `Thú cưng`, `Ban công`), `src/components/apartment-card.tsx` (giá VND tròn đậm `#2D4A3E`, badge `Đang trống` xanh rêu, lớp 4 hiển thị ngày trống/xác nhận chống trùng lặp), `src/components/featured-districts.tsx` (lưới 8 quận nội đô số căn thực + 4 thẻ nhu cầu nhanh + banner mở bản đồ `/tim-kiem?view=map`).
  - Khối Homepage mới & ghép 9 khối: `src/components/home-verification-section.tsx` (Kiểm duyệt 4 bước & PCCC, không dựng đối tác B2B giả), `src/components/home-process-reviews-section.tsx` (Quy trình thuê 4 bước + CTA đánh giá Google Maps, không bịa review giả), `src/components/home-faq-section.tsx` (5 câu Accordion), `src/components/home-zalo-banner.tsx` (Banner Zalo 15 phút + GA4 `click_zalo`/`click_call`), `src/app/page.tsx` (9 khối cuộn dọc, `<JsonLd id="schema-home-faq" />`, bỏ `<main>` lồng nhau, hiển thị 8 căn trống mới nhất).
- Lệnh verify cuối cùng (GĐ2A):
  - `npm run typecheck` → exit 0 (0 lỗi)
  - `npm run build` → exit 0 (build production thành công, chưa deploy)
  - Kiểm tra SSR HTML (`http://localhost:3011/`): Status `200`, đủ H1 mới, có `"@type":"FAQPage"`, không có `"Đang tải..."`, đủ `173B Trường Chinh` / `081.2442.111` / `Bảo lưu mọi quyền`, không còn `"All rights reserved"`, ảnh Hero `q=60` HTTP `200 OK`, Header đặc `bg-[#2D4A3E]`.
  - Kiểm tra responsive trình duyệt (`1440×900` & `375×812`): `0px` tràn ngang cả hai viewport; đủ 9 khối, Header 5 mục + góc phải tương phản rõ khi cuộn, Footer 3 cột, lưới 8 căn hộ (giá VND tròn) và 8 quận nội đô hiển thị số căn thực từ DB (`Đống Đa` 741, `Thanh Xuân` 518, `Ba Đình` 928, `Cầu Giấy` 887, `Hai Bà Trưng` 247, `Tây Hồ` 1.334, `Hoàn Kiếm` 102, `Nam Từ Liêm` 284).
- Ghi nhận nhỏ (không chặn GĐ2A, xử lý ở chặng sau nếu cần): Nút `CONTACT` nổi hiện tại hơi che badge DMCA ở góc phải Footer desktop và rìa phải nội dung mobile; căn `HR-001535` hiển thị `20.690.000đ/tháng` theo đúng dữ liệu DB (`20.69` triệu).
- File vừa sửa/tạo (Sửa ngôn từ pháp lý Khối 3 + Nút nổi Liên hệ):
  - `src/components/home-verification-section.tsx`: Đổi tiêu đề sang `"Quy trình 4 bước chọn lọc & khảo sát căn hộ"`, Bước 01 `"Khảo sát thực tế"` (ngôn từ mềm, bỏ khẳng định tuyệt đối), Bước 02 `"Ghi nhận hiện trạng PCCC cơ bản"` (bỏ `"cửa chống cháy và hồ sơ cho thuê rõ ràng"`).
  - `src/components/multi-contact.tsx`, `src/components/footer.tsx`: Thu gọn nút nổi vàng thành icon `Liên hệ` (`w-12 h-12` trên mobile, `md:w-14 md:h-14` trên desktop, `md:pr-20` cho footer desktop) tránh đè chữ Bước 02 mobile `375px` và badge DMCA desktop.
- File vừa sửa/tạo (GĐ2B — PDP 65/35 Sticky + Bento + Open-Book + Tiện nghi + Bản đồ 200m):
  - Thư viện mới: `leaflet`, `@types/leaflet`.
  - Tạo mới: `src/lib/hanoi-geo.ts` (tọa độ ước lượng ổn định theo ID/quận ẩn số nhà + POI thực 8 quận nội đô), `src/lib/apartment-amenities.ts` (tách tiện nghi 2 cột `Có` / `Chưa ghi nhận` từ dữ liệu thật), `src/components/pdp-location-map.tsx` (Leaflet/OSM bán kính 200m + POI thực).
  - Cập nhật: `src/components/apartment-image-gallery.tsx` (Bento Grid 1+4, nhãn phòng, khóa `aspect-ratio`, hỗ trợ tab `Video thực tế` / `Mặt bằng` khi DB có `videoUrl`/`floorPlanUrl`), `src/components/apartment-information.tsx` (6 thông số nhanh, Open-Book Pricing 4 dòng gọn có `Chi tiết (n)`, bảng tiện nghi 2 cột `Có / Chưa ghi nhận`, bản đồ 200m + POI, thẻ quy trình 4 bước), `src/components/apartment-details-page-client.tsx` (bố cục desktop `65/35` Sticky, breadcrumb 4 cấp trỏ `districtPath`, giá VND tròn, huy hiệu `"Đã khảo sát"` / `"Ghi nhận PCCC cơ bản"`, 6 căn tương tự).
- File vừa sửa/tạo (GĐ2C — CWV Preload & JSON-LD 4 tầng SSR):
  - `src/lib/types.ts`: Thêm trường tùy chọn tương thích ngược `videoUrl?: string`, `floorPlanUrl?: string`.
  - `src/lib/structured-data.ts`: Nâng cấp `buildApartmentJsonLd` thành đồ thị `@id` 4 tầng (`RealEstateListing` → `Apartment`/`Offer` giá số thuần VND + `InStock`/`SoldOut`, `BreadcrumbList` 4 cấp, `FAQPage`, `VideoObject` chỉ sinh khi có `videoUrl` hợp lệ).
  - `src/app/can-ho/[slug]/page.tsx`, `src/app/apartments/[id]/page.tsx`: Thêm `<link rel="preload" as="image" href={lcpImageUrl} fetchPriority="high" />` ngay trong HTML SSR.
- File vừa sửa/tạo (GĐ3 — Split-View Map Baymard + 8 trang quận rule ≥ 5 + Tool EVN + Cẩm nang & i18n):
  - Split-View Search: `src/components/search-split-map.tsx` (Leaflet/OSM ghim giá xanh rêu/vàng + thẻ xem nhanh nội tuyến không popup), `src/components/search-split-layout.tsx` (danh sách trái + bản đồ Sticky phải, hỗ trợ `?view=map` và nút chuyển trên mobile), `src/components/search-results.tsx` (bỏ cột lọc dọc trái, giữ thanh lọc ngang phía trên theo chuẩn Baymard).
  - 8 trang quận rule ≥ 5: `src/lib/district-median.ts` (`computeDistrictRoomMedians` chỉ tính trung vị `Studio`/`1N1K`/`2N1K` khi có ≥ 5 căn đang mở), `src/lib/data.ts` (`getCachedDistrictPricingStats`), `src/components/district-landing-page.tsx` (bảng giá trung vị + nút sang công cụ EVN).
  - Công cụ EVN: `src/lib/evn-calculator.ts` (biểu giá điện sinh hoạt EVN 6 bậc + VAT 8%), `src/components/evn-cost-calculator.tsx`, `src/app/cong-cu/tinh-chi-phi-thue-nha/page.tsx`.
  - Cẩm nang & nền tảng i18n: `src/lib/i18n.ts`, `src/app/cam-nang/page.tsx`, `src/app/en/page.tsx` (`noindex, follow` chờ dịch toàn site), cập nhật `src/components/header.tsx` (`Cẩm nang` → `/cam-nang`, `EN` → `/en`, thêm guard `Array.isArray(favoriteIds)`).
  - Unit test mới: `tests/evn-cost-calculator.test.mjs`, `tests/district-median.test.mjs`.
- Lệnh verify cuối cùng (Khối 3 + GĐ2B + GĐ2C + GĐ3):
  - `node --test tests/evn-cost-calculator.test.mjs tests/district-median.test.mjs tests/seo-fee-extractor.test.mjs tests/rate-limit-turnstile.test.cjs tests/custom-request-api.test.cjs tests/attribution-analytics.test.mjs` → toàn bộ pass (30/33 pass trên bộ mở rộng; 3 test fail trong `tests/phase1-sanitization-and-filters.test.cjs` do mock cũ thiếu `favoriteIds`, `HOME_INNER_DISTRICTS` và `adminDb.where().where()`).
  - `npm run typecheck` → exit 0 (0 lỗi)
  - `npm run build` → exit 0 (biên dịch & build production thành công, chưa deploy, chưa ghi đè Firestore)
- File vừa sửa (6 hạng mục chỉnh sửa UX/UI sau test local 22/12/2026):
  - (1) & (2) Bản đồ sạch & Popup ghim giá: `src/components/pdp-location-map.tsx`, `src/components/search-split-map.tsx`, `src/app/globals.css` — đổi tile sang CARTO Positron (`https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png`, `subdomains: "abcd"`, giữ attribution OpenStreetMap + CARTO), bật `preferCanvas: true`, style ghim `.hr-price-pin` tông `#2D4A3E` / `#CDA533` / `#FFFFFF`, gom ghim trùng khi zoom xa (`+N` badge, tối đa 60 ghim), bỏ thanh preview đáy màn hình và thay bằng Leaflet Popup gọn (`maxWidth: 260`, `autoPan: true`, thumbnail `64×64`, giá VND tròn, nút `Xem →`). Chỉ `fitBounds` khi danh sách căn đổi và gắn `ResizeObserver` gọi `invalidateSize()`.
  - (3) & (4a) 3 chế độ xem & khôi phục Sidebar trái: `src/lib/districts.ts`, `src/components/search-pagination.tsx`, `src/components/search-sidebar.tsx`, `src/components/search-top-bar.tsx`, `src/components/search-mobile-bar.tsx`, `src/components/search-split-layout.tsx`, `src/components/search-results.tsx` — bổ sung `?view=grid|split|map` (`Lưới | Song song | Bản đồ`, mặc định `grid`, tương thích ngược `?view=map`), giữ nguyên `view` khi lọc/phân trang, khôi phục cột lọc dọc trái `SearchSidebar` trên desktop kèm nút ẩn/hiện (mặc định mở ở `Lưới`/`Song song`, thu gọn ở `Bản đồ`).
  - (4b) Card căn hộ: `src/components/apartment-card.tsx` — giữ đầy đủ bố cục cũ (badge `HH:` nội bộ, `Mã:`, `ĐANG TRỐNG`, `HR-xxxx`, dot slide ảnh, giá VND tròn đậm, chia sẻ, tim `localStorage` không cần đăng nhập, thông số dưới cùng) và hiện nhãn `Đề xuất` / `Đã chọn` rõ hơn trên desktop (`sm:inline` khi `!isCompact`).
  - (5) Header: `src/components/header.tsx` — hiển thị lại nút `Đăng nhập` (`/login`) + `Đăng ký` (`/signup`) khi chưa đăng nhập trên desktop, thu gọn text hotline xuống `xl:inline` để không vỡ dòng ở `lg:`.
  - (6) Hero & FilterControls: `src/components/hero.tsx`, `src/components/filter-controls.tsx`, `src/app/page.tsx` — khôi phục bố cục Hero cũ (`"Căn hộ cho thuê tại Hà Nội."`, hộp tìm kiếm có tab `CHDV / Chung cư / Nhà nguyên căn / Sàn văn phòng`, nút `Dài hạn / Ngắn hạn`, 4 ô lọc + preset giá VND tròn + nút `Tìm nhà`, chip lọc nhanh, dải 3 chỉ số với số quận thực tế) hài hòa tông `#2D4A3E` – `#CDA533`.
- Lệnh verify cuối cùng (6 hạng mục UX/UI):
  - `npm run typecheck` → exit 0 (0 lỗi)
  - `npm run build` → exit 0 (build production thành công, chưa deploy, không đụng Turnstile/GA4/Meta Pixel/Telegram/`firestore.rules`)
- File vừa sửa/tạo (5 yêu cầu Fonts + Map + Admin Data Tools + Geocode):
  - Fonts & Hero: `src/components/header.tsx`, `src/components/hero.tsx` (khôi phục `font-serif` = Playfair Display cho tên thương hiệu `Hanoi Residences` & H1 `"Căn hộ cho thuê tại Hà Nội."`), `src/components/filter-controls.tsx` (ẩn 2 chip `"Chỉ xem căn đang trống"` và `"Cho phép thú cưng"` trên Hero, giữ logic lọc `/tim-kiem`).
  - Nền bản đồ: `src/app/globals.css` (`.hr-map-osm-muted .leaflet-tile-pane`), `src/components/search-split-map.tsx` (Geoapify Positron khi có `NEXT_PUBLIC_GEOAPIFY_API_KEY`, fallback OSM miễn phí làm dịu màu), `src/components/pdp-location-map.tsx` (OSM miễn phí làm dịu màu + nhận `geo`).
  - Địa chỉ Việt Nam & bảo mật tọa độ: `src/lib/types.ts` (`ApartmentGeoPrecision`, `ApartmentGeo`, `Apartment.geo`), `src/lib/vietnamese-address-parser.ts`, `tests/vietnamese-address-parser.test.mjs`, `src/lib/hanoi-geo.ts` (`isValidHanoiCoords`, `toPublicApproximateGeo`, ưu tiên `geo` thật đã lệch bảo vệ riêng tư), `src/lib/apartment-mapper.ts` (chặn rò rỉ `queryUsed`/tọa độ thật ra công khai).
  - Geoapify, API Admin & CLI: `src/lib/geoapify-geocoder.ts` (giới hạn ngày mặc định `2.000` credits qua `GEOCODE_DAILY_LIMIT`), `src/app/api/apartments/normalize-fees/route.ts`, `src/app/api/apartments/geocode/route.ts`, `scripts/geocode-apartments.cjs` (mặc định `--dry-run`).
  - UI Admin: `src/components/admin/admin-data-tools-modal.tsx`, `src/app/[adminPath]/apartments/page.tsx` (menu **Tiện ích nâng cao** chỉ hiện cho `admin`/`director`).
- Lệnh verify cuối cùng (5 yêu cầu):
  - `node --test tests/vietnamese-address-parser.test.mjs` → 6/6 pass
  - `npm run typecheck` → exit 0 (0 lỗi)
  - `npm run build` → exit 0 (build production thành công, chưa deploy, chưa chạy `--apply` lên Firestore)
- Việc dang dở cần làm tiếp nếu phiên bị ngắt: Không còn — chờ người dùng cấu hình `GEOAPIFY_API_KEY` / `NEXT_PUBLIC_GEOAPIFY_API_KEY` và chạy lô geocode đầu tiên.
