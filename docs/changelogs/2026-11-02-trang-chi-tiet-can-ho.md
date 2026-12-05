# Cải tiến trang chi tiết căn hộ

**Ngày:** 02/11/2026  
**Trạng thái:** Đã triển khai trong mã nguồn; chưa phát hành production.

## Tham khảo

Trang [Nestliving – căn hộ 9044 tại Ba Đình](https://nestliving.vn/property/9044-2-bedroom-apartment-ba-dinh) trình bày ảnh lớn, thông số dễ quét, mô tả theo từng chủ đề, chi phí thuê và form liên hệ cạnh nội dung. Bản triển khai dùng cùng cách tổ chức thông tin, giữ nhận diện và dữ liệu của Hanoi Residences.

## Đã thay đổi

- Mô tả căn hộ hiển thị đầy đủ trên trang, không cần mở hộp xem thêm. Thông số diện tích, loại căn, khu vực và mã căn được đặt ngay sau tiêu đề.
- Tách rõ các mục tổng quan, điểm nổi bật, chi phí và điều kiện thuê, vị trí. Chỉ dùng trường hiện có; không tự tạo số phòng tắm, nội thất hoặc tiện ích chưa được khai báo.
- Bảng phí phân biệt giá thuê với điện, nước, phí dịch vụ, tiền cọc và thời hạn thuê. Trường trống ghi “Chưa cập nhật”; khách được nhắc xác nhận mức phí trước khi đặt cọc.
- Trạng thái căn dùng ngày kiểm tra còn trống, nếu có, thay cho nhãn quảng bá tự sinh như “Trending” hay “Best Price”. Thẻ danh sách không hiện nhãn trạng thái khi chưa có dữ liệu xác minh.
- Thanh đặt lịch trên điện thoại hiển thị giá dạng “12,5 triệu/tháng”, tránh cắt dãy số. Mã căn vẫn lấy theo vai trò: khách thấy mã công khai, CTV/Admin/Giám đốc thấy mã nội bộ.

## Kiểm tra

- `npm run typecheck`: đạt.
- `git diff --check` trên các tệp giao diện: đạt.
- Kiểm tra trực quan desktop và màn hình 390 px với căn `f0jYSXHLUt94UCKfeKgc`: thông số, mô tả, bảng phí và thanh đặt lịch hiển thị đúng.

## Dữ liệu cần bổ sung

Nhiều căn cũ có phí trong bài mô tả nhưng chưa có các trường phí riêng. Cần đối chiếu và điền các trường điện, nước, dịch vụ, cọc, thời hạn thuê và ngày xác minh còn trống cho từng căn để bảng chi phí đầy đủ, nhất quán với bài viết.
