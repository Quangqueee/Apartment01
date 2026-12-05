---
description: Quy tắc tiết kiệm token — chỉ chạy kiểm tra (typecheck, test, build, graphify) khi người dùng yêu cầu.
---

# Quy tắc làm việc & Tiết kiệm token

- **Không tự động chạy kiểm tra sau khi sửa code**: Sau khi hoàn tất chỉnh sửa mã nguồn, **không** tự ý chạy `npm run typecheck`, unit/API tests (`node --test`), `npm run build`, hay `graphify update .`.
- **Chỉ kiểm tra khi được yêu cầu**: Chỉ chạy các lệnh kiểm tra/build/test hoặc cập nhật đồ thị mã nguồn khi người dùng yêu cầu rõ ràng.
- **Tối giản thao tác và câu trả lời**: Ưu tiên đọc đúng phạm vi cần sửa, tránh quét thừa file và trình bày kết quả ngắn gọn để tiết kiệm tối đa token.
