# MEGA PROMPT: NÂNG CẤP SEO, UX, OPEN-BOOK PRICING & CRO CHO HANOIRESIDENCES.SITE

## 1. VAI TRÒ & MỤC TIÊU
Bạn là Senior Full-Stack Architect (Next.js App Router + Firebase/Firestore), Technical SEO Engineer và Conversion UX Designer.
Nhiệm vụ của bạn là cải tiến toàn diện website **Hanoi Residences (`https://hanoiresidences.site`)** dựa trên kết quả nghiên cứu đối thủ Nestliving (`nestliving.vn`).

**Định vị chiến lược (TUYỆT ĐỐI KHÔNG sao chép nguyên bản Nestliving):**
- Đưa "chuẩn mực minh bạch quốc tế" (Open-Book Pricing, kiểm duyệt thực tế, SEO/SSR sạch, tín hiệu niềm tin đa lớp) vào **phân khúc căn hộ nội đô Hà Nội tầm giá ₫5–20 triệu/tháng**.
- Đánh trọng tâm **8 quận**: Đống Đa, Thanh Xuân, Ba Đình, Cầu Giấy, Hai Bà Trưng, Tây Hồ, Hoàn Kiếm, Nam Từ Liêm.
- **Loại bỏ hoàn toàn** mảng Mua bán / Dự án sơ cấp và biểu mẫu 9 trường kiểu Expat.
- **100% tiếng Việt chuẩn gốc** trên giao diện mặc định (không trộn từ lai Anh–Việt, không ép tiếng Anh trên popup/cookie). Đơn vị tiền tệ mặc định là **VND tròn**.
- Mục tiêu dài hạn: chuyển đổi Zalo-First cho khách thuê Việt Nam, đạt chuẩn Core Web Vitals, xóa sổ lỗi CSR/Soft-404 và biến kho hàng thật thành tài sản SEO bền vững.

---

## 2. NGỮ CẢNH HỆ THỐNG, THƯƠNG HIỆU & RÀNG BUỘC AN TOÀN
- **Thương hiệu:** Hanoi Residences | Hotline/Zalo: `081.2442.111` (`tel:0812442111`) | Văn phòng: `173B Trường Chinh, Đống Đa, Hà Nội` | Giờ làm việc: `08:00–22:00`.
- **Nhận diện thương hiệu:** Bảng màu **xanh rêu (moss green), vàng gold, trắng**; heading dùng font display tinh tế, body dùng font sans-serif rõ ràng, dễ đọc trên mobile.
- **Stack hiện tại:** Next.js App Router + Firebase/Firestore (`quang-apartment`), Telegram Bot notification, Cloudflare Turnstile, GA4, Meta Pixel. Nhánh làm việc hiện tại: `feat/pre-ads-teamworks`.
- **Ràng buộc bắt buộc:**
  1. **KHÔNG tự động deploy lên production**, không đẩy/sửa/xóa dữ liệu production thật trên Firestore.
  2. **KHÔNG làm hỏng hoặc gây trùng lặp** cấu hình GA4, Meta Pixel, Cloudflare Turnstile, Telegram Bot API và `firestore.rules` hiện có.
  3. **Trung thực dữ liệu (Zero Fake Proof):** Tuyệt đối không bịa đặt đánh giá Google Maps, đối tác B2B, số căn giả hay thông số căn hộ. Nếu DB chưa có trường dữ liệu mới (ví dụ phí điện/nước, review thực, video tour), thiết kế schema tương thích ngược (backward-compatible) kèm fallback UI sạch sẽ và/hoặc empty state gọn gàng.
  4. **Bảo mật thông tin chủ nhà:** Trang công khai chỉ hiện khu vực ngõ/phố (VD: `Khu vực Ngõ 279 Đội Cấn, Ba Đình`), **không để lộ số nhà chính xác**; bản đồ khoanh vùng bán kính 200 m.
  5. Tận dụng các skill/công cụ nội bộ sẵn có (`graphify`, `ponytail`, `ui-ux-pro-max`) nếu đã cài trong workspace để khảo sát cấu trúc mã nguồn và đảm bảo chất lượng UI/UX.

---

## 3. YÊU CẦU TRIỂN KHAI THEO 3 GIAI ĐOẠN (WAVES)

### GIAI ĐOẠN 1 (ƯU TIÊN CAO NHẤT — CẤP CỨU KỸ THUẬT SEO & KHAI THÔNG PHỄU ZALO-FIRST)

1. **Chuyển sang SSR / ISR & Xử lý lỗi CSR / Soft-404:**
   - Kiểm tra nguyên nhân gốc màn hình `"Đang tải..."` → `"Căn hộ không tồn tại"` trên trang chủ và trang căn hộ (`/apartments/[id]`).
   - Bảo đảm Trang chủ, Trang Danh sách/Quận và Trang Chi tiết căn hộ (PDP) được render bằng **Server Components (SSR hoặc ISR)** sao cho HTML trả về từ máy chủ chứa đầy đủ `<h1>`, giá thuê, ảnh chính, bảng chi phí, liên kết `<a href>` và JSON-LD (phục vụ Googlebot lẫn AI Search crawlers).
   - Kiểm tra `robots.txt` không chặn `Googlebot`, `Bingbot`, `OAI-SearchBot`, `PerplexityBot`, `ClaudeBot`.
   - **Vòng đời căn đã cho thuê (tuyệt đối không trả HTTP 200 kèm "Căn hộ không tồn tại"):**
     - Nếu căn đã cho thuê (vẫn tồn tại bản ghi): giữ URL sống (HTTP 200), hiển thị băng rôn **"Căn hộ này đã có khách thuê"**, đổi Schema `Offer.availability` thành `SoldOut`, và đẩy lưới **6 căn còn trống tương tự** (cùng quận, giá ±20%) lên ngay đầu màn hình.
     - Nếu ID không tồn tại / đã xóa vĩnh viễn: trả đúng mã HTTP `404` (`notFound()`) hoặc `410 Gone`, hoặc chuyển hướng `301` về trang quận tương ứng.

2. **URL ngữ nghĩa, Mã căn ngắn & 301 Redirect:**
   - Thay thế URL chuỗi 20 ký tự ngẫu nhiên (`/apartments/DXXydNekGs63HRdSZNQT`) bằng định dạng ngữ nghĩa kèm mã ngắn ở cuối:
     `/cho-thue-can-ho/[slug-quan]/[mo-ta-ngan]-[ma-ngan]`
     *(VD: `/cho-thue-can-ho/ba-dinh/2-phong-ngu-60m2-doi-can-hr2791`)*.
   - Sinh và lưu mã căn ngắn dễ đọc qua điện thoại/Zalo (dạng `HR-xxxx`).
   - Giữ tương thích ngược & cấu hình **301 Redirect** từ route cũ `/apartments/[legacyId]` sang URL ngữ nghĩa mới để bảo toàn thứ hạng SEO.

3. **Dọn dẹp rào cản tâm lý & thuật ngữ nội bộ:**
   - Đổi toàn bộ `"Lịch dẫn"` → **`"Lịch xem nhà"`** (và rà soát xóa các thuật ngữ môi giới nội bộ khác trên giao diện khách).
   - **Gỡ bắt buộc đăng nhập** khi `"Lưu tin"`, `"Yêu thích"` hoặc `"So sánh"`: lưu trực tiếp vào `localStorage` cho khách vãng lai (chỉ đồng bộ Firestore nếu người dùng chủ động đăng nhập).
   - Thay các nhãn ảnh thô (`View 1`, `View 2`...) bằng mô tả không gian có nghĩa (`Phòng khách`, `Bếp`, `Ban công`, `Phòng ngủ`, `WC`, ...).

4. **Phễu chuyển đổi "Hai làn tốc độ" (Dual-Speed Conversion) & Mobile Sticky Dock:**
   - **Làn nhanh (Zalo-First):** Tạo deep link Zalo kèm tin nhắn soạn sẵn tự động điền mã căn, tên phố/ngõ, giá thuê:
     `"Chào Hanoi Residences, mình quan tâm căn [HR-xxxx] ([Loại căn] [Phố/Ngõ], [Giá]/tháng), căn này hiện còn trống không?"`
     Đặt cạnh nút gọi `081.2442.111` (`tel:0812442111`).
   - **Mobile Sticky Bottom Dock (`< 768px`):** Thanh cố định đáy màn hình (vùng ngón cái) chia đôi **50/50**: `Gọi Ngay` | `Chat Zalo`.
   - **Làn đặt lịch tiết lộ từng bước (Progressive 2-Step Form):**
     - *Bước 1 (hiển thị mặc định — chỉ đúng 3 trường):* (1) Tên của bạn, (2) Số điện thoại/Zalo, (3) Khung giờ xem dạng nút bấm 1 chạm (`Hôm nay`, `Ngày mai`, `Cuối tuần` + `Sáng` / `Chiều` / `Tối`). CTA: `"Đặt lịch xem miễn phí"`.
     - *Bước 2 (tùy chọn — chỉ mở sau khi Bước 1 đã lưu lead thành công & gửi Telegram Bot):* Hình thức (`Xem trực tiếp` / `Video Call`), thời điểm dự kiến dọn vào, ghi chú (`thú cưng`, `chỗ gửi ô tô`...). Tích hợp mượt với Turnstile/rate-limit hiện có.

5. **Đo lường GA4 (không trùng lặp tracking cũ):**
   - Kiểm tra và chuẩn hóa các sự kiện: `click_zalo`, `click_call`, `submit_viewing_form`, `save_listing`, `compare_listing`, `open_gallery`, `play_video_tour`.
   - Tạo biến môi trường/slot sẵn để gắn **Microsoft Clarity** và xác minh **Google Search Console**.

---

### GIAI ĐOẠN 2 — TÁI THIẾT KẾ HOMEPAGE 9 KHỐI & PDP MINH BẠCH (OPEN-BOOK)

#### A. Homepage tinh gọn 9 khối cuộn dọc
1. **Header tinh gọn:** Logo trái; tối đa 5 mục (`Căn hộ`, `Bản đồ`, `Theo Quận`, `Cẩm nang`, `Ký gửi`); góc phải gồm nút **Zalo**, **Hotline `081.2442.111`**, icon **Đã lưu** (không yêu cầu đăng nhập) và placeholder chuyển ngôn ngữ `VI / EN`.
2. **Hero ảnh thật + Thanh tìm kiếm VND & Chip nhanh:** H1 `"Căn hộ cho thuê tại Hà Nội — Ảnh thật, giá minh bạch"`; thanh tín hiệu ngay dưới H1: `100% ảnh quay chụp thực tế · Miễn phí xem nhà · 0đ phí môi giới khách thuê`. Thanh lọc 4 trường VND tròn (tab `Thuê dài hạn` / `Ngắn hạn`; `Quận/Phố`; `Loại căn`: Studio, 1N1K, 2N1K, 3PN; `Khoảng giá VND tròn`: `< 6tr`, `6–10tr`, `10–15tr`, `15–25tr`, `> 25tr`) kèm nút tìm hiển thị **số căn trống thực tế** và hàng chip lọc 1 chạm (`Ô tô đỗ cửa`, `Thang máy`, `Dưới 8 triệu`, `Thú cưng`, `Ban công`).
3. **Khối Cam kết Kiểm duyệt 4 bước & PCCC:** (1) Xác nhận tình trạng trống trong 7 ngày, (2) Ảnh & Video quay thực tế, (3) Công khai bảng giá điện/nước/dịch vụ, (4) Ghi nhận hiện trạng PCCC & lối thoát hiểm. (Không dựng khối đối tác B2B giả).
4. **Lưới Căn hộ trống mới nhất (6–8 thẻ) — Chuẩn hóa 5 lớp thông tin chống trùng lặp:**
   - Lớp 1: Tên phố/ngõ chính + Quận + đặc điểm đắt giá (VD: `Ngõ 279 Đội Cấn, Ba Đình · Ban công thoáng`). *Bắt buộc phân biệt rõ các căn cùng tòa.*
   - Lớp 2: Ngày trống (`Trống ngay` chấm xanh / `Trống dd/mm`); bỏ nhãn "Hot Listing" nếu tin đã cũ.
   - Lớp 3: Hàng thông số gọn (`60 m² · 2N1K · Thang máy · Ô tô đỗ cửa`).
   - Lớp 4: Giá VND đậm (mặc định VND, không quy đổi lẻ từ USD).
   - Lớp 5: Nút Lưu tim (`localStorage`) + Nút So sánh.
5. **Lưới 8 Quận nội đô & Lối vào Bản đồ:** Thẻ ảnh cho `Đống Đa`, `Thanh Xuân`, `Ba Đình`, `Cầu Giấy`, `Hai Bà Trưng`, `Tây Hồ`, `Hoàn Kiếm`, `Nam Từ Liêm` (lấy số căn đang trống & giá từ bao nhiêu thực tế từ DB) + 3–4 thẻ nhu cầu nhanh (`Studio dưới 7 triệu`, `2N1K gia đình trẻ`, `Gần tuyến Metro`) + banner `Mở bản đồ lọc theo vị trí`.
6. **Đánh giá Google Maps & Quy trình thuê 4 bước:** Khối hiển thị điểm sao + 3 review thực có tên chuyên viên phụ trách và link sang Google Maps `173B Trường Chinh` (nếu chưa có dữ liệu thật trong config/DB thì ẩn review giả, chỉ hiển thị CTA mời đánh giá hoặc trạng thái cấu hình). Kết hợp thanh 4 bước: `Chọn căn → Xem trực tiếp/Video call → Ký hợp đồng minh bạch → Hỗ trợ sau dọn vào`.
7. **FAQ người thuê Hà Nội (5 câu Accordion + `FAQPage` Schema):** (1) Khách thuê có mất phí môi giới không? (2) Giá điện, nước, dịch vụ tính ra sao? (3) Hợp đồng tối thiểu mấy tháng & quy định hoàn cọc? (4) Có hỗ trợ xem nhà buổi tối/cuối tuần không? (5) Tòa nhà có đảm bảo PCCC & đăng ký tạm trú không? *(Mỗi câu trả lời tự trọn ý dài 40–80 từ).*
8. **Banner Zalo Concierge:** `"Chưa tìm thấy căn ưng ý? Nhắn ngay tiêu chí để nhận 5 căn trống phù hợp nhất trong 15 phút qua Zalo"`.
9. **Footer 3 cột SEO & Pháp lý:** `173B Trường Chinh`, giờ `08:00–22:00`, Hotline/Zalo; **Cột 1** Thuê theo Quận; **Cột 2** Loại căn & Khoảng giá; **Cột 3** Hỗ trợ & Pháp lý (Về chúng tôi, Quy trình kiểm duyệt, Bảng giá tham khảo, Ký gửi nhà). Không đặt nặng huy hiệu DMCA.com.

#### B. Trang chi tiết căn hộ (PDP) — Desktop 65/35 Sticky & Mobile 1 cột
- **Cột trái cuộn nội dung (65%):**
  1. **Breadcrumb 4 cấp** (`Trang chủ / Hà Nội / Quận / Phố`) + `BreadcrumbList` Schema.
  2. **H1 + Mã căn ngắn (`HR-xxxx`)** + nút Sao chép mã / Chia sẻ Zalo + nhãn `Trống ngay` (chấm xanh) / `Trống dd/mm` + huy hiệu `Đã kiểm duyệt & PCCC` + khu vực ngõ/phố (giấu số nhà chính xác).
  3. **Media Bento Grid (1 lớn + 4 nhỏ + nút "Xem tất cả ảnh"):** Hiển thị nhãn phòng cho từng ảnh; hỗ trợ **Video Tour 45–90s** (trên ảnh bìa & khối phát riêng kèm `VideoObject` Schema) và **Sơ đồ mặt bằng 2D (Floor Plan)** khi căn hộ có dữ liệu.
  4. **Thanh 5–6 thông số nhanh:** Diện tích, Thiết kế (`Studio`/`1N1K`/`2N1K`), Tầng & Thang máy, Nội thất, Ngõ ô tô / Để xe, Hợp đồng tối thiểu.
  5. **Mô tả không gian thực tế** (3 đoạn gọn, 120–180 chữ: không gian & ánh sáng, nội thất bàn giao, đối tượng phù hợp & lưu ý giờ giấc/ô tô).
  6. **Bảng Minh bạch Chi phí (`Open-Book Pricing`)** — *trọng tâm tạo khác biệt ở phân khúc 7–15tr*:
     - Giá thuê gốc / tháng
     - Phí cố định (internet, vệ sinh, gửi xe...) → Tổng cố định
     - Biến phí theo công tơ/người (điện/kWh, nước, dịch vụ)
     - Hạng mục miễn phí đi kèm
     - Tiền cọc & Tổng tiền cần chuẩn bị lúc dọn vào
     - Phí môi giới: **`0đ`**
     - Dòng nổi bật: **Ước tính tổng chi phí thực / tháng** (tự động tính dựa trên mức điện/số người gợi ý theo loại căn; nếu bản ghi cũ thiếu trường phí thì hiện trạng thái rõ ràng `"Liên hệ xác nhận biểu phí"`, tuyệt đối không bịa số).
  7. **Bảng Tiện ích 2 cột trung thực (`✓ Có` / `✗ Không có`):** VD `✓ Thang máy`, `✓ PCCC & lối thoát hiểm`, `✓ Máy giặt riêng` (hoặc `✗ Giặt chung`), `✗ Không nuôi thú cưng`, `✓ Ô tô đỗ cửa`...
  8. **Bản đồ bán kính 200 m (OpenStreetMap/Leaflet)** khoanh vùng khu vực + danh sách **6 mốc khoảng cách POI thực tế** (WinMart+/Circle K, Ga Metro/điểm buýt, Gym, Nhà thuốc/Bệnh viện, Bãi gửi ô tô, Trường/Văn phòng).
  9. **Khối Quy trình thuê an tâm (4 bước)** & cam kết kiểm tra PCCC.
  10. **Lưới 6 căn hộ tương tự** cùng quận và tầm giá ±20%.
- **Cột phải Sticky (35%):**
  1. Tóm tắt giá thuê + dòng phụ `Tổng cố định · Cọc · 0đ phí môi giới`.
  2. Nút chính **Nhắn Zalo ngay** (điền sẵn mã căn).
  3. Nút viền **Gọi 081.2442.111**.
  4. **Form Đặt lịch 2 bước** (Bước 1: 3 trường).
  5. **Thẻ Chuyên viên phụ trách quận** (ảnh thật, tên, khu vực, tốc độ phản hồi, nút Lưu tin / Chia sẻ). *(Dùng thông tin chuyên viên cấu hình sẵn/DB; không bịa tên người thật).*
- **Mobile (`< 768px`):** 1 cột theo thứ tự: Ảnh/Video → Giá & Trạng thái → Thanh thông số → Open-Book Pricing → Tiện nghi → Bản đồ POI → Form 3 trường → Thẻ chuyên viên + **Sticky Bottom Dock 50/50** (`Gọi Ngay` | `Chat Zalo`).

#### C. Core Web Vitals & JSON-LD Schema.org 4 tầng (SSR từ máy chủ)
- **Tối ưu hiệu năng:** Ảnh `WebP/AVIF`, responsive `srcset`, `fetchpriority="high"` + preload cho ảnh LCP đầu tiên, khóa sẵn `aspect-ratio` / `width`–`height` cho ảnh và khung bản đồ. Mục tiêu: **LCP ≤ 2,5s** (đích `< 1,5s`), **CLS ≤ 0,1**, **INP ≤ 200ms**.
- **JSON-LD 4 tầng liên kết qua `@id` (render trong HTML từ server, không tiêm qua GTM/client JS):**
  1. `RealEstateAgent` (một nút `@id` duy nhất toàn site, `name`, `image`/`logo`, `telephone`, `address` `173B Trường Chinh, Đống Đa, Hà Nội`, `openingHours`, `areaServed`, `sameAs`).
  2. `RealEstateListing` → `mainEntity: Apartment` (`numberOfBedrooms`, `numberOfBathroomsTotal`, `floorSize` với `unitCode: "MTK"`, `petsAllowed`, `PostalAddress`, `GeoCoordinates`) + `Offer` (`price` số thuần, `priceCurrency: "VND"`, `availability: InStock | SoldOut`, `leaseLength`).
  3. `BreadcrumbList`.
  4. `FAQPage` & `VideoObject` (`uploadDate`, `duration` ISO 8601, `thumbnailUrl` khi có video).

---

### GIAI ĐOẠN 3 — SPLIT-VIEW MAP, HÀO DỮ LIỆU & MỞ RỘNG SONG NGỮ

1. **Trang Tìm kiếm Split-View chuẩn Baymard:** Danh sách bên trái + bản đồ ghim giá OpenStreetMap/Leaflet bên phải hiển thị trực tiếp trên trang. **Tuyệt đối tránh:** đặt Split-View trong popup/overlay, đặt bộ lọc thành cột dọc bên trái (bắt buộc dùng **thanh lọc ngang phía trên**), chèn quảng cáo dọc.
2. **8 Trang đích cấp Quận (SEO Pillar Pages):** Tự động tổng hợp **bảng giá thuê trung vị** theo loại căn (`Studio`, `1N1K`, `2N1K`) và mức phí điện/nước phổ biến từ kho hàng thật trên Firestore. **Quy tắc thống kê trung thực:** chỉ hiển thị số trung vị cho nhóm có **≥ 5 căn hộ** đang mở; dưới 5 căn thì ẩn/ghi rõ chưa đủ mẫu.
3. **Công cụ tương tác "Tính tổng chi phí thuê nhà thật tại Hà Nội":** Nhập giá thuê gốc, số người ở, mức dùng điện ước tính (mùa hè/mùa đông) → tính tổng thực tế/tháng, so sánh đơn giá điện dịch vụ (VD: `4.000đ/kWh`) với biểu giá điện bậc thang EVN → CTA `"Xem các căn phù hợp với tổng ngân sách này"`.
4. **Cấu trúc Cẩm nang thuê nội đô:** Route & template SEO chuẩn cho 5 bài trụ cột (PCCC theo Chỉ thị 19/CT-TTg, mẫu hợp đồng & bảo vệ tiền cọc, so sánh giá thuê dọc tuyến Metro Cát Linh–Hà Đông & Nhổn–Cầu Giấy...).
5. **Nền tảng sẵn sàng cho `/en` (chưa bắt buộc bật ngay):** Thiết kế cấu trúc i18n để khi mở tiếng Anh sẽ đồng bộ 100% UI/popup/cookie banner, chuẩn `hreflang`, tùy chọn đổi tiền tệ phụ `USD`, và tự động hiện nút `WhatsApp` song song Zalo.

---

## 4. CẬP NHẬT MÔ HÌNH DỮ LIỆU (BACKWARD-COMPATIBLE)
Đề xuất (không chạy migration ghi đè dữ liệu production khi chưa được duyệt) các trường mở rộng cho collection căn hộ trên Firestore:
- `shortCode` (VD: `HR-2791`), `slug`, `legacyIds` (mảng hỗ trợ 301 redirect), `status` (`available` | `rented` | `hidden`), `availableDate`, `verifiedAt`, `pcccStatus`.
- `streetLabel` (khu vực ngõ/phố công khai, không số nhà chính xác), `districtSlug`, `approxLat`, `approxLng` (đã làm tròn/offset bán kính 200 m).
- `pricing`: `baseRentVnd`, `fixedFees` (internet, management, parking...), `electricityRate`, `waterFee`, `serviceFee`, `depositMonths`, `includedFree`, `brokerFeeVnd` (`0`).
- `amenitiesYes[]`, `amenitiesNo[]`, `media[]` (gồm `url`, `label` mô tả phòng, `type`), `videoTour` (`url`, `durationSec`, `thumbnailUrl`, `uploadedAt`), `floorPlanUrl`, `nearbyPois[]` (`name`, `category`, `distanceM`), `agentId`.

---

## 5. QUY TRÌNH THỰC THI BẮT BUỘC CHO AGENT
1. **Bước 0 — Khảo sát & Lập kế hoạch trước khi sửa code:** Quét cấu trúc repo, xác định các file liên quan đến Trang chủ, `/apartments/[id]`, `src/app/actions.ts`, `robots.txt`, `sitemap.ts`, Firestore schema, tracking (GA4/Meta Pixel/Turnstile/Telegram). Báo cáo ngắn gọn **Root Cause**, **Danh sách file sẽ tạo/sửa**, và **Kế hoạch triển khai Giai đoạn 1** kèm rủi ro. **Chờ tôi xác nhận rồi mới code Giai đoạn 1.**
2. **Làm theo từng Giai đoạn riêng biệt:** Hoàn thành + kiểm tra build (`npm run build`, typecheck, lint) và bàn giao checklist test local của **Giai đoạn 1** trước khi sang Giai đoạn 2 và 3.
3. **KPI nghiệm thu để kiểm chứng:**
   - GĐ1: HTML SSR đầy đủ trên Homepage & PDP, `0` lỗi Soft-404, 301 redirect hoạt động, Sticky Bottom Dock Zalo/Gọi + Form 3 trường + GA4 events bắn đúng 1 lần không trùng lặp.
   - GĐ2: Mobile `LCP ≤ 2,5s` (hướng `< 1,5s`), `CLS ≤ 0,1`, `INP ≤ 200ms`; JSON-LD hợp lệ Rich Results Test; Homepage 9 khối & PDP 65/35 + Open-Book Pricing hiển thị chuẩn trên màu xanh rêu – vàng gold – trắng.
   - GĐ3: Split-View chuẩn Baymard, 8 trang quận (rule ≥ 5 căn mới hiện trung vị), công cụ tính chi phí thật so sánh EVN.


