---
trigger: model_decision
description: "Áp dụng khi làm việc trên các giai đoạn nâng cấp SEO, UX, Open-Book Pricing, CRO hoặc tool trích xuất chi phí SEO AI theo docs/nestliving-upgrade-spec.md"
---
# Quy tắc bàn giao & an toàn
1. Luôn đọc `docs/upgrade-progress.md` trước khi sửa code để biết đang dừng ở đâu.
2. Không tự deploy production, không sửa/xóa dữ liệu Firestore thật, không làm hỏng GA4, Meta Pixel, Cloudflare Turnstile, Telegram Bot API hay `firestore.rules`.
3. Chia nhỏ thay đổi: hoàn thành xong MỖI mục con thì chạy kiểm tra tương ứng, cập nhật ngay `[x]` và phần "Ghi chú bàn giao" trong `docs/upgrade-progress.md` trước khi sang mục tiếp theo.
4. Không tạo giả review Google Maps, đối tác B2B, số căn hay mức phí chưa có trong DB.