# 📂 Lịch Sử Cập Nhật Hệ Thống (Changelogs)

Thư mục này lưu trữ tài liệu kỹ thuật và lịch sử các tính năng, bản vá lỗi được phát triển cho hệ thống **Hanoi Residences**.

---

## 📋 Bảng Mục Lục Cập Nhật

| Ngày           | Tiêu Đề / Tính Năng                                             | Mô Tả Ngắn Gọn                                                                                                                                           | File Chi Tiết                                                                              |
| :------------- | :-------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- |
| **02/11/2026** | Chuẩn hóa mã và thông báo lịch xem nhà | Mã công khai theo số thứ tự `HR-000001`; CTV/Admin/Giám đốc thấy mã gốc, bỏ UUID khỏi thông báo và thống nhất định dạng ngày giờ. | [Xem chi tiết](./docs/changelogs/2026-11-02-chuan-hoa-ma-thong-bao-lich-xem.md) |
| **31/10/2026** | Cải tiến lịch xem nhà P0/P1 | Yêu cầu xem nhiều thời gian, chốt lịch, chống gửi trùng, luồng CTV, mã tin công khai và chi phí. | [Xem chi tiết](./docs/changelogs/2026-10-31-cai-tien-lich-xem-nha-p0-p1.md) |
| **30/10/2026** | Đồng bộ số lượng căn hộ | Kiểm tra Firestore 1303 căn, sửa cache vô thời hạn và dùng chung nguồn dữ liệu cho trang chủ/tìm kiếm. | [Xem chi tiết](./docs/changelogs/2026-10-30-dong-bo-so-luong-can-ho.md) |
| **30/10/2026** | Căn hộ ngắn ngày: giá, lịch, CTV và tòa | Giá giờ/đêm/tuần, xác nhận chống trùng, hoa hồng riêng, nhóm tòa và phương án đồng bộ đối tác. | [Xem chi tiết](./docs/changelogs/2026-10-30-can-ho-ngan-ngay-gia-lich-ctv-va-toa.md) |
| **29/10/2026** | Kiểm tra Firebase và điều kiện phát hành | 75 kiểm thử; xác minh rules/index, API production 404, snapshot lịch cũ và bản vá callable cho Director. | [Xem chi tiết](./docs/changelogs/2026-10-29-kiem-tra-firebase-va-phat-hanh.md) |
| **23/10/2026** | Hoàn thiện phân quyền và điều hành | Khách từ nhiều nguồn, giao khách tách giao lịch, bulk backend, dashboard, lịch cũ theo ID, export server và migration an toàn. | [Xem chi tiết](./docs/changelogs/2026-10-23-hoan-thien-phan-quyen-va-van-hanh.md) |
| **12/10/2026** | Tối ưu vận hành Giám đốc | Tải công việc Admin, lọc lịch, preview/cảnh báo trùng, lịch sử quyền, gộp refresh và đề xuất quy trình còn thiếu. | [Xem chi tiết](./docs/changelogs/2026-10-12-toi-uu-van-hanh-giam-doc.md) |
| **12/10/2026** | Giám đốc phân công Admin dẫn khách | CTV là nguồn khách bên ngoài; giao từng lịch cho Admin nội bộ, tách quyền xem và quyền xử lý. | [Xem chi tiết](./docs/changelogs/2026-10-12-phan-cong-admin-dan-khach.md) |
| **12/10/2026** | Quyền xem Admin cũ và danh bạ Giám đốc | Khôi phục xem toàn bộ lịch/CTV cho Admin cũ; đối chiếu Auth và hồ sơ, giao diện bốn tab rõ ràng. | [Xem chi tiết](./docs/changelogs/2026-10-12-khoi-phuc-admin-cu-va-danh-ba-giam-doc.md) |
| **12/10/2026** | Khách cũ và cấp quyền không thông báo | Admin xem khách cũ; Giám đốc chọn hàng loạt khách mới và Admin nhận quyền; bỏ menu chia sẻ của Admin. | [Xem chi tiết](./docs/changelogs/2026-10-12-khach-cu-va-chia-se-khong-thong-bao.md) |
| **12/10/2026** | Sửa lỗi Firestore listener và deploy rules | Cập nhật SDK vá ca9, quản lý listener an toàn, triển khai rules/index cho Giám đốc. | [Xem chi tiết](./docs/changelogs/2026-10-12-sua-loi-firestore-listener-va-deploy-rules.md) |
| **12/10/2026** | Giám đốc và duyệt chia sẻ dữ liệu | Vai trò director, số chủ nhà riêng tư, chia sẻ theo Admin, audit và migration an toàn. | [Xem chi tiết](./docs/changelogs/2026-10-12-giam-doc-va-duyet-chia-se.md) |
| **07/09/2026** | Căn Hộ Ngắn Hạn, PWA, Tìm Kiếm & Bảo Mật Firestore              | Thêm luồng thuê theo đêm (`short_term_apartments` / `stay_bookings`), PWA, yêu thích, landing quận, phân trang, cache/revalidate và siết Firestore rules. | [Xem chi tiết](./docs/changelogs/2026-09-07-can-ho-ngan-han-pwa-tim-kiem-va-bao-mat.md)     |
| **07/08/2026** | Tối Ưu Hóa Luồng Push, Khôi Phục AI SEO & Tích Hợp Graphify     | Tách biệt luồng duyệt Push, realtime onSnapshot, fix cache Next.js, đồng bộ schema AI SEO, cài đặt Graphify xây dựng mô hình Machine Learning cho Agent. | [Xem chi tiết](./docs/changelogs/2026-08-07-toi-uu-luong-push-ai-seo-va-graphify.md)        |
| **06/08/2026** | Tối Ưu Hóa SEO Toàn Diện, Bảo Mật Next.js, UX & Hệ Thống AI     | Bổ sung Schema Markup (JSON-LD), cấu hình strict TypeScript, tối ưu trang 404 căn hộ, cải tiến Accessibility, nâng cấp cơ chế AI caching & rate limiter. | [Xem chi tiết](./docs/changelogs/2026-08-06-toi-uu-seo-ai-va-bao-mat-he-thong.md)    |
| **03/08/2026** | Nâng Cấp Hệ Thống Thông Báo Toàn Diện & Quản Lý Admin           | Xây dựng hệ thống thông báo đa luồng (Admin, User, CTV, Khách vãng lai), chuẩn hóa wording, bổ sung thống kê chờ duyệt, bộ lọc trạng thái và vá lỗi.     | [Xem chi tiết](./docs/changelogs/2026-08-03-he-thong-thong-bao-va-quan-ly-admin.md)  |
| **02/08/2026** | Nâng Cấp Toàn Diện Hệ Thống Đặt Lịch & Quản Lý Khách Hàng (CRM) | Xây dựng Booking Widget đa luồng, trang quản lý Admin & Profile, tìm kiếm không dấu, phân quyền Khách cá nhân/CTV, tối ưu hiệu năng Firestore.           | [Xem chi tiết](./docs/changelogs/2026-08-02-he-thong-quan-ly-dat-lich.md)            |
| **01/08/2026** | Tối Ưu UI Chi Tiết Căn Hộ & Modal Chia Sẻ                       | Bổ sung tải ảnh ZIP (B2B), chuyển Share Modal sang Bottom Sheet, thêm chia sẻ Messenger, cấu trúc lại cụm nút Floating trên Mobile.                      | [Xem chi tiết](./docs/changelogs/2026-08-01-toi-uu-ui-chi-tiet-can-ho.md)            |
| **31/07/2026** | Khắc Phục Cache, Serialization & Tối Ưu Markdown                | Xử lý triệt để lỗi chuyển đổi Timestamp Firebase sang Client Component, khắc phục kẹt cache, tích hợp hiển thị Markdown chuẩn SEO.                       | [Xem chi tiết](./docs/changelogs/2026-07-31-xu-ly-cache-serialization-markdown.md)   |
| **30/07/2026** | Phân Quyền Tag & Giao Diện Card                                 | Nâng cấp hệ thống Zod schema, tách biệt tag B2B/B2C, thiết kế UI dạng ruy-băng cho thẻ căn hộ.                                                           | [Xem chi tiết](./docs/changelogs/2026-07-30-tag-marketing-phan-quyen.md)             |

---

## 📌 Quy Tắc Đặt Tên File Tài Liệu Mới

Khi phát triển tính năng mới sau này, hãy tuân thủ quy tắc đặt tên file:

- **Cú pháp:** `docs/changelogs/YYYY-MM-DD-ten-tinh-nang-ngan-gon.md`
- **Ví dụ:** `docs/changelogs/2026-09-07-can-ho-ngan-han-pwa-tim-kiem-va-bao-mat.md`
- Sau khi tạo file mới, nhớ cập nhật bổ sung vào bảng mục lục ở trên để dễ dàng tra cứu.
