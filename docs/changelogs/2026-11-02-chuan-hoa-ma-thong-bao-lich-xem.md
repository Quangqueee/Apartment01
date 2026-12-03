# Chuẩn hóa mã và thông báo lịch xem nhà

**Ngày:** 02/11/2026  
**Trạng thái:** Đã triển khai trong mã nguồn; chưa phát hành production.

## Thay đổi

- Thông báo thành công sau khi gửi yêu cầu chỉ nêu kết quả và bước tiếp theo; UUID vẫn dùng nội bộ để chống tạo trùng nhưng không hiển thị cho người dùng.
- Mỗi căn có một số thứ tự công khai lưu cố định trong `publicNumber`; website hiển thị `HR-000001`, `HR-000002`… cho khách. Số không đổi khi sắp xếp lại hoặc xóa căn; số đã dùng không cấp lại.
- CTV, Admin và Giám đốc tiếp tục thấy nguyên mã nội bộ `sourceCode` trong danh sách căn, trang chi tiết, form và lịch hẹn. Mã nội bộ không bị ghi đè. Với căn chưa có `sourceCode`, nhân viên thấy Firestore ID gốc.
- Tạo căn mới trên web dùng API xác thực và Firestore transaction để tăng bộ đếm cùng lúc với tạo căn; gửi lại cùng yêu cầu không cấp thêm số. Tìm kiếm công khai hỗ trợ mã `HR-000001`. Lịch hẹn cũ được nối lại với căn hiện tại để hiển thị đúng mã theo vai trò.
- Đã gán số cho **1.303/1.303 căn hiện có** trên project `quang-apartment`, theo `createdAt` tăng dần rồi Firestore ID. Kiểm tra sau ghi: 1.303 số duy nhất, bộ đếm ở 1.303, không còn căn thiếu số. Bản đối chiếu trước ghi nằm trong thư mục `migration-backups/` cục bộ và được loại khỏi Git.
- Bản ghi chưa được cấp số hiển thị “Chưa cấp mã” cho khách thay vì Firestore ID; tìm kiếm mã `HR-<document ID>` cũ vẫn được hỗ trợ để tương thích liên kết đã chia sẻ. Nút sao chép lấy mã đang hiển thị theo vai trò.
- Số điện thoại Việt Nam hiển thị theo nhóm `0812 442 111`; dữ liệu và liên kết gọi điện giữ nguyên. Ngày giờ lịch hẹn dùng thứ tự `dd/mm/yyyy · HH:mm` theo múi giờ `Asia/Bangkok`.

## Kiểm tra

- `npm run typecheck`: đạt.
- `node --test tests/source-code-display.test.cjs tests/apartment-public-number-create.test.cjs tests/viewing-booking.test.mjs tests/viewing-bookings-api.test.cjs tests/viewing-bookings-confirm.test.cjs`: 14/14 đạt.
- `npm run test:access`: 34/34 đạt sau khi bổ sung mã nội bộ cho màn hình Admin.
- `npm run build`: đạt.

## Phát hành

- Dữ liệu Firestore đã được gán số; mã web/API và `firestore.rules` trong repo chưa được phát hành production. Triển khai web trước để căn mới được cấp số; triển khai rules sau khi kiểm tra luồng tạo căn của các client khác cùng project.
- Client cũ tạo trực tiếp vào Firestore vẫn có thể sinh bản ghi chưa có số. Chạy lại `node scripts/backfill-apartment-public-numbers.cjs` để kiểm tra và dùng `--apply --project=quang-apartment` để gán nốt; cần cập nhật client đó để dùng API cấp số nếu còn hoạt động.
- Firestore emulator chưa chạy được ở môi trường này vì thiếu Java; cần kiểm thử rules trước phát hành.
