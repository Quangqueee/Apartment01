# Cải tiến lịch xem nhà P0/P1

**Ngày:** 31/10/2026  
**Trạng thái:** Đã triển khai trong mã nguồn; chưa phát hành production.

## Phạm vi

- Khách và CTV gửi **yêu cầu** xem nhà. Trạng thái `pending` hiển thị “Chờ xác nhận”; `approved` hiển thị “Đã tiếp nhận”. Admin chọn ngày, giờ cụ thể và hình thức xem để chuyển sang `confirmed` (“Đã xác nhận”), đồng thời gửi thông báo cho tài khoản khách/CTV.
- Form cho chọn xem trực tiếp/video, tối đa ba thời gian đề xuất, kênh liên hệ, email nếu chọn email và ngày dự kiến chuyển vào. Giờ xem 08:00–22:00 theo `Asia/Bangkok`; lịch trong ngày phải có giờ và đặt trước ít nhất 2 giờ. Số điện thoại, ngày và số phương án được kiểm tra ở client lẫn API.
- `POST /api/viewing-bookings` xác thực vai trò từ Firebase token, tự lấy owner căn hộ từ Firestore và chỉ nhận tin đã đăng/còn trống. Mỗi yêu cầu dùng UUID cố định; transaction trả lại kết quả cũ nếu gửi lại cùng nội dung, từ chối dùng cùng UUID với nội dung khác. Lịch và thông báo trong ứng dụng được ghi cùng transaction.
- `POST /api/viewing-bookings/confirm` kiểm tra Admin/Director có quyền trên lịch, lưu ngày giờ/hình thức đã chốt và thông báo tài khoản khách/CTV cùng transaction. Thử lại đúng lịch đã chốt không tạo thêm thông báo.
- CTV thấy giá thuê đăng, “Giá báo khách” nếu khác giá đăng và hoa hồng **dự kiến** riêng; phải xác nhận khách đồng ý chia sẻ liên hệ. Lịch CTV hiển thị Admin được giao, lịch chốt và hoa hồng chờ đối soát. Không coi đây là sổ chi trả hoa hồng.
- Mã tin công khai chuyển sang `HR-<Firestore document ID>` để duy nhất, vẫn giữ mã nguồn riêng cho CTV/Admin. Tìm kiếm theo đúng mã tin này qua document ID.
- Admin có trường riêng cho tiền điện, nước, phí dịch vụ, cọc, thời hạn thuê tối thiểu và ngày xác minh còn trống. Trang chi tiết chỉ hiển thị số liệu đã nhập; dữ liệu cũ thiếu trường được ghi “Liên hệ xác nhận”.
- Khách/CTV không thể tự sửa yêu cầu sau khi `confirmed`, `contacted` hoặc `failed`. Admin được phân công xác nhận qua API kiểm tra quyền và ghi transaction.

## Kiểm tra

- `npm run typecheck`: đạt.
- `npm run build`: đạt, gồm route `/api/viewing-bookings` và `/api/viewing-bookings/confirm`.
- `node --test tests/viewing-booking.test.mjs tests/viewing-bookings-api.test.cjs tests/viewing-bookings-confirm.test.cjs`: 9/9 đạt, bao gồm giờ hẹn, UUID gửi lại, đồng ý chia sẻ liên hệ, quyền CTV/Admin và thông báo khi chốt lịch.
- Firestore emulator chưa chạy được trong môi trường này vì thiếu Java. Cần kiểm thử rules với emulator trước phát hành.

## Phát hành và giới hạn

1. Triển khai `firestore.rules` trước web để khóa quyền tự sửa lịch của khách/CTV sau khi xác nhận và cho phép cập nhật các phương án đề xuất.
2. Triển khai web/API cùng bản; thử bằng tài khoản test: khách vãng lai, user, CTV, Admin được phân công, Director. Kiểm tra một yêu cầu gửi lại vẫn có một bản ghi, rồi Admin chốt lịch và tài khoản nhận trạng thái.
3. Thông báo trong ứng dụng khi tạo/chốt lịch được ghi cùng bản ghi lịch. Chưa có bảo đảm gửi push/email bên ngoài; các lần đổi trạng thái khác vẫn dùng Firebase callable client.
4. Đợt này chưa có lịch trống đồng bộ của chủ nhà, chưa chống hai nhân viên xác nhận cùng một giờ trên hai căn khác nhau và chưa có nút dời/hủy cho khách. Đây là yêu cầu tiếp theo của hệ thống điều phối lịch, không được ngụ ý đã giải quyết bởi trạng thái `confirmed`.
