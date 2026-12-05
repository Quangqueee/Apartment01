# Tự động tách chi phí và điều kiện thuê

**Ngày:** 02/11/2026  
**Trạng thái:** Công cụ và giao diện đã triển khai trong mã nguồn; dữ liệu Firestore đã cập nhật. Website production chưa phát hành bản giao diện mới.

## Cách dùng trong form quản trị

- “Điền nhanh thông số & phí” đọc ghi chú căn và bài mô tả, gợi ý điện, nước, phí dịch vụ, cọc, thời hạn thuê vào **ô còn trống**. Tạo mô tả AI cũng gọi cùng bộ tách.
- Nhiều phụ phí được giữ thành từng dòng trong ô phí dịch vụ và trên trang chi tiết. Ký hiệu `4k`, `4k2`, `2,5tr` được đổi thành `4.000đ`, `4.200đ`, `2.500.000đ` mà không tự đoán đơn vị tính chưa ghi.
- Giá trị cần được nhân viên kiểm tra trước khi lưu. Dữ liệu nhập tay không bị thay thế.

## Công cụ cho căn cũ

```powershell
node scripts/backfill-apartment-lease-terms.mjs
node scripts/backfill-apartment-lease-terms.mjs --apply --project=quang-apartment
```

Lệnh đầu chỉ rà soát và xuất báo cáo JSON trong `migration-backups/` (đã loại khỏi Git). Lệnh `--apply` chỉ điền trường còn trống từ **ghi chú gốc**; riêng phí dịch vụ có thể được bổ sung nếu danh sách mới giữ nguyên từng dòng cũ. Mỗi căn được ghi bằng transaction, kiểm tra nội dung nguồn chưa đổi. Thêm `--include-ai` chỉ khi đã duyệt báo cáo vì bài mô tả AI đôi khi khác ghi chú gốc.

## Kết quả trên `quang-apartment`

- Lượt đầu: điền 2.701 trường cho 1.213 căn.
- Lượt bổ sung: thêm 191 trường/cải tiến danh sách phụ phí của 190 căn. Căn `HR-001298` trong ảnh người dùng đã có đủ 5 khoản phụ phí từ ghi chú gốc.
- Rà soát sau ghi: 1.303 căn, **0 trường còn đủ điều kiện từ ghi chú gốc**. Còn 639 gợi ý chỉ có trong mô tả AI, giữ trong báo cáo để kiểm tra trước khi dùng.
- Không tự tạo tiền cọc, thời hạn thuê hoặc ngày xác minh nếu ghi chú gốc không có dữ liệu rõ ràng.

## Kiểm tra

- `node --test tests/lease-terms-extractor.test.mjs`: 11/11 đạt.
- `npm run typecheck`: đạt.
- Kiểm tra trang chi tiết căn `HR-001298` trên desktop và màn hình 390 px: 5 phụ phí hiển thị thành danh sách, không tràn khung.
