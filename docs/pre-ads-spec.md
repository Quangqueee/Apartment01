# TÀI LIỆU ĐẶC TẢ KỸ THUẬT & TỐI ƯU TRƯỚC KHI CHẠY QUẢNG CÁO

## 1. Mục tiêu & Nguyên tắc triển khai
* **Mục tiêu:** Đưa website bất động sản cho thuê đạt trạng thái an toàn (Security), tải nhanh và tối ưu chi phí đọc Firestore (Performance & Cost), đo lường được hiệu quả từng đồng quảng cáo đến hợp đồng chốt (Tracking & Attribution) và tối đa hóa tỷ lệ để lại SĐT/Zalo trên di động (CRO).
* **Nguyên tắc kỹ thuật:**
  * Không đập đi xây lại kiến trúc đang chạy ổn định (Next.js App Router + Firebase/Firestore + Tailwind/Radix UI).
  * Không cài thêm dependency nặng nếu nền tảng gốc hoặc package đang có (`zod`, `@next/third-parties`, `firebase-admin`, `sharp`...) đã đáp ứng được.
  * Mọi thay đổi API/quyền truy cập phải kèm kiểm thử tự động tương ứng trong bộ script có sẵn (`test:access`, `test:rules`, `test:functions`, `test:operations-ui`).

---

## 2. Giai đoạn 1 — Bảo mật & Vá lỗ hổng (P0 — Bắt buộc trước Ads)

### 2.1. Tập trung hóa Auth & RBAC Guard (`src/lib/server-auth.ts`)
* **Hiện trạng:** Logic xác thực admin/staff (`requireAdmin`, `requireAdminActor`, `verifyAdminActor`, `requireStaff`) đang bị lặp lại độc lập tại hơn 10 route API (`api/deals/*`, `api/partner-sync/*`, `api/telegram/admin`, `api/apartments/backfill-legacy`, `api/apartments/preview-images`, `api/proposals/*`).
* **Yêu cầu kỹ thuật:**
  * Tạo (hoặc hợp nhất vào) 1 module dùng chung tại `src/lib/server-auth.ts` cung cấp các hàm: `requireActor(req)`, `requireStaff(req)`, `requireAdmin(req)`, `requireDirector(req)`.
  * Xác thực Firebase ID Token qua `firebase-admin` Auth, đối chiếu trạng thái tài khoản trong Firestore (`disabled`/`active`) và chuẩn hóa danh sách role cho phép.
  * Trả về cấu trúc lỗi thống nhất (`401 Unauthorized`, `403 Forbidden`) và thay thế toàn bộ các bản copy cục bộ ở các route API nêu trên.

### 2.2. Dọn dẹp & Bảo vệ Server Actions (`src/app/actions.ts`)
* **Hiện trạng:** `src/app/actions.ts` gộp chung public actions với các hàm migration/backfill một lần và các hàm ghi dữ liệu/chạy AI nhạy cảm.
* **Yêu cầu kỹ thuật:**
  * **Xóa bỏ hoàn toàn** các Server Actions chạy migration/backfill đã có CLI tương đương trong `scripts/`: `getUnmigratedApartmentsAction`, `migrateApartmentsBatchAction`, `getUnmigratedAiApartmentsAction`, `migrateAiApartmentsBatchAction`, `backfillSubmissionStatusAction` (và dọn sạch mọi nút bấm/caller gọi tới chúng nếu còn ở UI admin).
  * **Bắt buộc xác thực server-side** (token/session + role check) bên trong mọi action ghi/xóa/tạo AI: `createOrUpdateApartmentAction`, `deleteApartmentAction`, `generateSummaryAction`, `generateSummariesBatchAction`, `pushApartmentAction`, `pushApartmentsBatchAction`, `revalidateApartmentCacheAction`.
  * **Chống leo thang đặc quyền (Mass Assignment):** Tại `createUserDocument` và `updateUserProfileAction`, chỉ whitelist rõ các field hồ sơ cá nhân được phép ghi (`displayName`, `phone`, `avatar`, `preferredDistricts`, `preferredAmenities`...), tuyệt đối loại bỏ `role`, `roles`, `permissions`, `isAdmin`, `status`, `commissionRate` khỏi payload ghi vào Firestore.

### 2.3. Vá các API Endpoints nhạy cảm
* **`src/app/api/download-image/route.ts` (Chống SSRF & lạm dụng proxy):**
  * Parse URL đầu vào bằng `new URL(rawUrl)`; chỉ chấp nhận giao thức `https:`.
  * So khớp **chính xác** `parsedUrl.hostname` với `ALLOWED_IMAGE_HOSTS` (không dùng `includes` hay `endsWith` lỏng lẻo).
  * Chặn tự động follow redirect (`redirect: 'error'` hoặc kiểm tra lại `hostname` ở từng bước redirect).
  * Áp dụng timeout (≤ 10s), giới hạn kích thước file tải về (ví dụ ≤ 15MB) và kiểm tra `Content-Type` bắt đầu bằng `image/`.
* **`src/app/api/revalidate/route.ts`:**
  * Bắt buộc kiểm tra `x-revalidate-secret` bằng so sánh hằng thời gian (`crypto.timingSafeEqual`) hoặc xác thực qua `requireAdmin(req)`. Từ chối toàn bộ request không hợp lệ với mã `401`.
* **`src/app/api/telegram/event/route.ts`:**
  * Không cho phép gọi ẩn danh từ trình duyệt bên ngoài để spam nhóm Telegram.
  * Chỉ cho phép gọi bằng internal secret từ server-side flow hoặc verify actor + validate chặt `eventSchema` kèm rate limit.
* **`src/app/api/proposals/[id]/route.ts` (Chống IDOR & Privilege Mixing):**
  * Đảm bảo ID đề xuất được tạo khi `POST /api/proposals` có độ ngẫu nhiên cao (tối thiểu 16–21 ký tự ngẫu nhiên khó đoán, không dùng số tự tăng).
  * Trong `PATCH`: tách biệt hoàn toàn 2 luồng xử lý. Request không có quyền Staff chỉ được chạy `clientSelectSchema` và chỉ được cập nhật các trường phản hồi của khách; nếu có chứa bất kỳ trường nào của `staffUpdateSchema` thì từ chối (`403`).
  * Kiểm tra `GET` không trả về thông tin nhạy cảm (PII chủ nhà, số điện thoại nội bộ, ghi chú nội bộ của staff) khi người xem là khách công khai.

### 2.4. Khóa nội dung nội bộ & Chống lộ Index
* **`src/app/huong-dan-cong-viec/page.tsx` (`SOPDocsPage`):**
  * Thêm metadata `robots: { index: false, follow: false }`.
  * Kiểm tra đăng nhập & role (chỉ cho phép `director`, `admin`, `agent`, `ctv`/tài khoản nội bộ đã duyệt); khách chưa đăng nhập tự chuyển hướng về `/login`.
* **Nhánh quản trị `src/app/[adminPath]/**`:**
  * Đảm bảo `src/app/[adminPath]/layout.tsx` và `src/app/[adminPath]/apartments/[id]/page.tsx` đều xuất `robots: { index: false, follow: false }`.
  * Xác minh `src/app/robots.ts` và `src/app/sitemap.ts` không bao giờ lộ đường dẫn `[adminPath]` hoặc `/huong-dan-cong-viec`, `/de-xuat/*`.

---

## 3. Giai đoạn 2 — Tối ưu Hiệu năng, Chi phí Firestore & Chống Spam (P0 — Bắt buộc trước Ads)

### 3.1. Chuyển trang đích Ads từ `force-dynamic` sang ISR + On-demand Revalidation
* **Hiện trạng:** `src/app/page.tsx`, 12 trang quận (`ba-dinh`, `bac-tu-liem`, `cau-giay`, `dong-da`, `ha-dong`, `hai-ba-trung`, `hoan-kiem`, `hoang-mai`, `long-bien`, `nam-tu-liem`, `tay-ho`, `thanh-xuan`) và `src/app/can-ho-ngan-han/[id]/page.tsx` đang xuất `dynamic` (chạy SSR mỗi lượt truy cập), gây tăng TTFB và tăng lượt đọc Firestore khi chạy quảng cáo.
* **Yêu cầu kỹ thuật:**
  * Thay `export const dynamic = 'force-dynamic'` bằng `export const revalidate = 120` (2 phút) tại trang chủ, 12 trang quận (hoặc factory `district-page.tsx`) và trang chi tiết căn ngắn hạn.
  * Kiểm tra các Server Component thuộc nhóm trang này không gọi `cookies()` / `headers()` làm Next.js tự động đẩy ngược về dynamic rendering.
  * Đảm bảo mọi luồng thay đổi trạng thái căn hộ (`createOrUpdateApartmentAction`, `deleteApartmentAction`, `api/apartments/create`, `api/apartments/[id]`, `api/telesale/apartment-status`, `landlord-actions.ts`) đều gọi helper `revalidateApartmentListings()` để làm mới cache ngay lập tức cho trang chủ, trang quận tương ứng và trang chi tiết căn.

### 3.2. Chống Spam Lead & Rate Limiting bền vững
* **Phạm vi áp dụng:** Các endpoint công khai nhận lead/lịch xem:
  * `POST /api/viewing-bookings`
  * `POST /api/viewing-cart-bookings`
  * `POST /api/stay-bookings`
  * Form "Nhờ tìm phòng nhanh" (bổ sung ở Giai đoạn 4)
* **Yêu cầu kỹ thuật:**
  * Tích hợp **Cloudflare Turnstile** (chế độ Managed/Invisible, đọc key từ `NEXT_PUBLIC_TURNSTILE_SITE_KEY` và `TURNSTILE_SECRET_KEY`; cho phép bypass có điều kiện khi chạy local dev nếu không cấu hình key để không cản trở dev/test).
  * Tạo rate limiter + chống gửi trùng bền vững trên Firestore (collection riêng ví dụ `rate_limits`, key là hash của `ip + route` và `normalizedPhone + apartmentId`, cửa sổ 5–10 phút, dùng transaction hoặc atomic increment, không dùng Map trong RAM để tránh lệch giữa các instance serverless).
  * Rà soát `proposalViewThrottle` trong `api/proposals/[id]/route.ts` để đảm bảo nếu scale nhiều instance không gây ghi trùng vô hạn lượt xem.

### 3.3. Dọn dẹp Dependency & Tối ưu Client Bundle
* **Dọn `package.json`:**
  * Kiểm tra bằng `graphify` các package thực sự không được import hoặc bị trùng: `@opentelemetry/exporter-jaeger`, `hono`, cặp trùng `@genkit-ai/google-genai` vs `@genkit-ai/googleai`. Gỡ bỏ các package không dùng.
* **Tối ưu tải trang trên Mobile 4G:**
  * Lazy-load (`next/dynamic` với `ssr: false`) cho các component không cần hiển thị ngay ở màn hình đầu (Above the Fold): `ShareModal`, `ImageLightbox`, biểu đồ `recharts` ở admin, và các modal nặng.
  * Kiểm tra `next.config.js` đã bật tối ưu ảnh `formats: ['image/avif', 'image/webp']`, đảm bảo ảnh hero đầu tiên trên trang chi tiết/trang quận có `priority` và `sizes` phù hợp.

---

## 4. Giai đoạn 3 — Đo lường Quảng cáo, UTM Attribution & Cảnh báo SLA (P1)

### 4.1. Module Thu thập Attribution (`src/lib/attribution.ts`)
* Khi người dùng truy cập bất kỳ trang công khai nào, đọc query params: `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `fbclid`, `gclid`, `ttclid`.
* Lưu `firstTouch` (không ghi đè trong 30 ngày) và `lastTouch` (cập nhật mỗi khi có UTM mới) + `landingPath` + `referrer` vào cookie/localStorage.
* Tự động đính kèm object `attribution` vào payload của các API tạo booking (`viewing-bookings`, `viewing-cart-bookings`, `stay-bookings`) và lưu vào Firestore document của booking đó.

### 4.2. Tracking Sự kiện Chuyển đổi (GA4 + Meta Pixel)
* Tận dụng `@next/third-parties/google` (đã cài sẵn trong `package.json`) để nạp GA4 (`NEXT_PUBLIC_GA_MEASUREMENT_ID`), đồng thời hỗ trợ Meta Pixel (`NEXT_PUBLIC_META_PIXEL_ID`) tải không chặn render (`afterInteractive`).
* Tạo 1 helper duy nhất `src/lib/analytics.ts` (`trackEvent`) bắn đồng thời sang GA4 và Meta Pixel (kèm `event_id` để sau này mở rộng Meta CAPI không bị đếm trùng):
  * `view_apartment` (`apartment_id`, `public_number`, `district`, `price`)
  * `click_zalo` / `click_call` / `click_messenger` (`apartment_id`, `public_number`, `district`, `placement`)
  * `add_to_viewing_cart` (`apartment_id`, `cart_size`)
  * `generate_lead` / `Schedule` khi gửi thành công: đặt lịch xem 1 căn, đặt lịch giỏ xem nhà, đặt phòng ngắn hạn, hoặc form nhờ tìm phòng.
* **Hiển thị nguồn trên Telegram Bot:** Khi gửi thông báo lead mới về nhóm Telegram, đính kèm thêm 1 dòng: `Nguồn: [utm_source / utm_campaign hoặc Organic]` và `Trang đích: [landingPath]`.

### 4.3. Nối mạch Attribution từ Lead → Deals → Báo cáo Doanh thu
* Cập nhật schema & API `src/app/api/deals/route.ts`, `src/app/api/deals/[id]/route.ts`, `src/components/admin/deal-form-dialog.tsx`: thêm trường tùy chọn `leadSource` (ví dụ `facebook_ads`, `google_ads`, `tiktok_ads`, `organic`, `ctv`, `zalo`, `other`) và `utmCampaign`.
* Khi tạo Deal từ một Booking có sẵn `attribution`, tự động điền sẵn `leadSource` và `utmCampaign`.
* Bổ sung 1 bảng/thanh tóm tắt nhỏ trong `src/components/admin/commission-revenue-widget.tsx` hiển thị: **Số Deal chốt & Tổng hoa hồng theo từng nguồn Lead** trong kỳ đang lọc.

### 4.4. Cảnh báo SLA phản hồi Lead qua Telegram
* Mở rộng `src/app/api/telegram/digest/route.ts` (thêm mode `sla_check` có thể gọi bằng cron mỗi 5 phút với secret sẵn có):
  * Truy vấn các booking trạng thái `pending` tạo hơn 10 phút nhưng chưa được xác nhận nhận khách (`/api/viewing-bookings/confirm`) và chưa được gắn cờ `slaAlertedAt`.
  * Gửi 1 tin nhắn nhắc nóng tới nhóm Telegram điều phối (ghi rõ tên khách, quận, mã căn, thời gian đã chờ, link mở nhanh trang bookings admin) và cập nhật `slaAlertedAt` để tránh nhắc lặp vô hạn.

---

## 5. Giai đoạn 4 — Cải tiến UX/UI Tăng Chuyển Đổi (CRO) (P1)

### 5.1. Mobile Sticky CTA Bar + Ngữ cảnh Zalo/Messenger
* **File mục tiêu:** `src/components/apartment-details-page-client.tsx`.
* **Yêu cầu UX/UI:**
  * Hiển thị thanh hành động cố định dưới đáy màn hình trên mobile (`md:hidden`), hỗ trợ `pb-[env(safe-area-inset-bottom)]`, có khoảng đệm đáy trang để không che footer/nội dung.
  * Gồm 3 nút rõ thứ bậc thị giác:
    1. **Gọi ngay** (nút phụ gọn, `tel:` link, bắn `click_call`).
    2. **Nhắn Zalo** (nút nổi bật màu nhận diện Zalo, bắn `click_zalo`).
    3. **Đặt lịch xem** (nút CTA chính, cuộn mượt tới widget đặt lịch hoặc mở bottom sheet đặt lịch).
  * **Ngữ cảnh sẵn khi bấm Zalo / Messenger:** Tự động sao chép vào clipboard mẫu tin:
    > `Chào bạn, mình quan tâm căn mã #[publicNumber] tại [Quận], giá [Giá]/tháng. Link: [URL]`
    kèm toast thông báo ngắn (*"Đã sao chép mã căn — chỉ cần dán vào khung chat Zalo"*), sau đó mở link Zalo/Messenger.

### 5.2. Kịch bản "Căn đã cho thuê" không làm rơi khách Ads
* **File mục tiêu:** `src/app/apartments/[id]/page.tsx` và `src/components/apartment-details-page-client.tsx`.
* **Yêu cầu UX/UI:**
  * Khi căn hộ có trạng thái đã cho thuê (`rented` / không còn trống) nhưng vẫn tồn tại công khai: **không trả 404**.
  * Hiển thị banner thông báo rõ ràng ở đầu trang (không dùng chỉ riêng màu sắc để phân biệt, có icon + text rõ ràng): *"Căn hộ này vừa có khách thuê — Dưới đây là các căn tương tự đang trống tại [Quận]"*.
  * Đẩy khối `RelatedApartments` (lọc căn đang trống cùng quận, chênh lệch giá trong khoảng ±15%, tối đa 6 căn) lên ngay vị trí ưu tiên phía trên phần mô tả chi tiết.
  * Đổi nút CTA chính từ "Đặt lịch xem căn này" thành **"Nhận 5 căn tương tự qua Zalo"** (mở Form nhờ tìm phòng với Quận & Ngân sách đã điền sẵn theo căn hiện tại).

### 5.3. Form "Nhờ tìm phòng theo nhu cầu" (Fallback thu Lead)
* **Vị trí hiển thị:** Trang `/tim-kiem` và 12 trang quận (`district-page.tsx`) — hiển thị nổi bật khi danh sách lọc ra `<= 3` căn, và hiển thị dạng thẻ gọn ở cuối danh sách khi có nhiều kết quả.
* **Trường nhập tối giản (giảm ma sát trên mobile):**
  * Khu vực/Quận mong muốn (prefill theo trang quận hoặc bộ lọc hiện tại).
  * Ngân sách dự kiến (chọn nhanh bằng chip: `< 7tr`, `7–10tr`, `10–15tr`, `> 15tr` — hỗ trợ wrap tự nhiên, không cắt chữ).
  * Thời gian dự kiến vào ở (`Ở ngay`, `Trong 2 tuần`, `Tháng sau`).
  * Họ tên + SĐT/Zalo (validate định dạng SĐT Việt Nam).
* **Luồng xử lý backend:** Tạo endpoint hoặc tái sử dụng luồng booking (`POST /api/viewing-bookings` với `type: 'custom_request'`) có Turnstile + rate-limit + attribution, lưu vào hệ thống booking/leads và bắn thông báo Telegram kèm link tạo nhanh trang `/de-xuat/[id]` để sale gửi tuyển tập căn cho khách trong 5 phút.

---

## 6. Tiêu chuẩn Nghiệm thu & Checklist Go-Live trước khi bật Ads
* `npm run typecheck` và `npm run lint` đạt 0 lỗi.
* Toàn bộ bộ test pass: `test:access`, `test:listeners`, `test:director`, `test:operations-ui`, `test:functions`, `test:rules`.
* `npm run build` thành công; kiểm tra log build xác nhận trang chủ `/` và 12 trang quận là ISR (không còn ký hiệu dynamic `ƒ` ép render mỗi request).
* Test thực tế trên mobile (Chrome/Safari):
  * Đặt lịch xem phòng có bật Turnstile hoạt động mượt, nhận tin Telegram kèm nguồn UTM.
  * Gửi trùng 2 lần liên tiếp cùng SĐT trong 1 phút bị chặn nhẹ nhàng với thông báo tiếng Việt thân thiện.
  * Mở một căn đã cho thuê thấy ngay căn tương tự + CTA nhận danh sách qua Zalo.
  * Truy cập `/huong-dan-cong-viec` ở chế độ ẩn danh bị chặn/chuyển hướng đăng nhập; kiểm tra thẻ `<meta name="robots" content="noindex, nofollow">` trên nhánh `[adminPath]`.