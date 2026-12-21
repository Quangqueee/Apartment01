# Tiến độ nâng cấp Hanoi Residences (Nestliving Benchmark)

- Branch: `feat/seo-openbook-cro`
- Spec gốc: `docs/nestliving-upgrade-spec.md`
- Trạng thái hiện tại: `CHUA_BAT_DAU`

## Danh sách chặng

- [ ] GĐ0: Khảo sát repo, root cause `"Đang tải..."` / Soft-404, danh sách file ảnh hưởng
- [ ] GĐ1A: SSR/ISR cho Homepage & PDP + kiểm tra `robots.txt` + xử lý `SoldOut` / `404`
- [ ] GĐ1B: URL ngữ nghĩa + mã căn `HR-xxxx` + `301 Redirect` từ `/apartments/[id]`
- [ ] GĐ1C: Gỡ ép đăng nhập khi lưu tin, đổi `"Lịch dẫn"` → `"Lịch xem nhà"`, Mobile Sticky Dock Zalo/Gọi, Form 2 bước, GA4 events
- [ ] TOOL-FEE: Tool trích xuất chi phí điện/nước/dịch vụ/wifi từ content SEO AI + CSS Grid 2×2 + unit test
- [ ] GĐ2A: Homepage 9 khối tinh gọn (màu xanh rêu – vàng gold – trắng)
- [ ] GĐ2B: PDP 65/35 Sticky + Bento media + Open-Book Pricing 4 dòng gọn + Tiện nghi Có/Không + Bản đồ POI 200m
- [ ] GĐ2C: Tối ưu ảnh WebP/AVIF, LCP/CLS + JSON-LD 4 tầng SSR từ server
- [ ] GĐ3: Split-View Map chuẩn Baymard + 8 trang quận (rule ≥ 5 căn) + Tool tính điện EVN

## Ghi chú bàn giao (agent tự cập nhật sau mỗi đầu việc)

- File vừa sửa:
- Lệnh verify cuối cùng (`npm run build` / typecheck / test):
- Việc dang dở cần làm tiếp nếu phiên bị ngắt:
