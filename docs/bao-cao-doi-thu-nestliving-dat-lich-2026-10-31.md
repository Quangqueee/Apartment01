# Báo cáo đối chiếu Nestliving và Hanoi Residences: đặt lịch xem nhà

**Ngày khảo sát:** 31/10/2026  
**Lưu ý:** Bản đối chiếu phản ánh giao diện và mã nguồn trước đợt cải tiến P0/P1 cùng ngày; xem changelog triển khai để biết trạng thái mới.
**Phạm vi:** Website công khai của [Nestliving](https://nestliving.vn/) và [Hanoi Residences](https://hanoiresidence.site/); mã nguồn hiện tại của Hanoi Residences trong workspace. CTV = cộng tác viên giới thiệu khách.

## Kết luận điều hành

Nestliving trình bày hành trình thuê nhà rõ và tạo cảm giác tin cậy trước khi khách gửi yêu cầu: căn hộ có người phụ trách cụ thể, chi phí và điều khoản được bóc tách, cách kiểm chứng tin được giải thích. Form xem nhà cho phép chọn trực tiếp/video, đề xuất tối đa ba khung giờ hoặc để nhân viên sắp xếp, chọn cách liên hệ và ngày dự kiến chuyển vào. Đây là **yêu cầu hẹn**, chưa phải lịch được xác nhận tức thì. [Trang căn hộ mẫu](https://nestliving.vn/property/11505-3-bedroom-apartment-west-lake), [quy trình xác minh](https://nestliving.vn/verified).

Hanoi Residences mạnh hơn ở quy trình CTV và điều hành lịch: CTV có vai trò riêng, nhập khách của mình, theo dõi lịch; Admin/Giám đốc có danh sách lịch, phân công người dẫn và thông báo trạng thái. Phần này được xác minh qua mã nguồn; không thể xem trải nghiệm CTV sau đăng nhập trên production nếu không có tài khoản thử. Form khách công khai trên [trang căn hộ mẫu](https://hanoiresidence.site/apartments/f0jYSXHLUt94UCKfeKgc) đã cho đặt ngày xem mà không cần đăng nhập, nhưng chưa giúp khách hiểu rằng lịch đang **chờ xác nhận**.

**Ưu tiên trước tiên:** sửa thông điệp gửi lịch, bổ sung bước xác nhận khung giờ và kênh liên hệ, làm rõ trạng thái cho cả khách lẫn CTV. Song song, chuẩn hóa mã căn công khai và thông tin giá/phí để tăng niềm tin trước khi khách bấm gửi.

## 1. Trải nghiệm đặt lịch trên Nestliving

Từ [trang chi tiết căn hộ](https://nestliving.vn/property/11505-3-bedroom-apartment-west-lake), khách thấy giá thuê, tình trạng còn trống, cọc, thời hạn thuê, phí và tiện ích rồi đến form “Request a viewing”. Form hiển thị:

1. Tên, email, số điện thoại có mã quốc gia.
2. Xem trực tiếp hoặc qua video trực tiếp.
3. Tối đa ba phương án ngày/khung buổi; có lựa chọn linh hoạt nếu không cố định giờ. Trang nói rõ nhân viên sẽ liên hệ để thống nhất một lịch.
4. Số người đến xem, ngày dự kiến chuyển vào, cách liên hệ ưu tiên (Zalo, WhatsApp, điện thoại, email), lời nhắn điền sẵn theo căn.
5. Người phụ trách có tên, ảnh, ngôn ngữ, chuyên khu vực và kênh liên hệ riêng; kèm bốn bước từ hỏi nhà đến nhận bàn giao.

**Điểm tốt:** khách có nhiều cách hẹn và biết ai sẽ phản hồi. Xem video giúp khách ở xa. Chi phí/cọc và quy trình xuất hiện ngay trước quyết định liên hệ. [Nguồn](https://nestliving.vn/property/11505-3-bedroom-apartment-west-lake).

**Giới hạn quan sát:** website công khai không cho thấy lịch trống theo thời gian thực, mã xác nhận lịch, thao tác dời/hủy sau gửi, hay hệ thống CTV riêng. Không kết luận Nestliving không có các quy trình này ở nội bộ. Tôi không gửi form thử vì thao tác đó sẽ tạo yêu cầu thật. Nội dung “Still loading” trong bản trích xuất trang có thể là trạng thái tải JavaScript, chưa đủ bằng chứng để coi là lỗi với người dùng. [Trang căn hộ](https://nestliving.vn/property/11505-3-bedroom-apartment-west-lake), [trang chủ và điều hướng](https://nestliving.vn/).

## 2. Trải nghiệm hiện tại của Hanoi Residences

### Khách tìm nhà

- [Trang căn hộ đang chạy](https://hanoiresidence.site/apartments/f0jYSXHLUt94UCKfeKgc) có form ngay bên cạnh nội dung: họ tên, điện thoại, ngày xem bắt buộc, giờ tùy chọn, ngân sách, ghi chú; có nút gọi và thanh thao tác trên mobile. Khách vãng lai gửi được yêu cầu mà không cần tạo tài khoản. Mã nguồn: `src/components/booking-widget.tsx:449-530`, `:597-677`.
- Sau khi ghi yêu cầu, giao diện hiện “Gửi yêu cầu thành công!” nhưng nội dung thông báo nội bộ và `successMessage` dùng chữ “đặt lịch hẹn thành công”, trong khi bản ghi khách/CTV vẫn là `pending`. Đây là nguy cơ khách hiểu nhầm đã được chốt giờ. Mã nguồn: `src/components/booking-widget.tsx:181`, `:250-295`; `src/app/(public)/profile/bookings/page.tsx:274-305`.
- Form chưa có chọn trực tiếp/video, nhiều thời gian đề xuất, kênh phản hồi ưu tiên, thời điểm chuyển vào. `type="date"` không đặt ngày tối thiểu; `type="tel"` không tự kiểm tra số hợp lệ ở giao diện. Quy tắc Firestore của khách vãng lai kiểm tra độ dài chuỗi ngày, chưa kiểm tra ngày tương lai hay xung đột lịch. Mã nguồn: `src/components/booking-widget.tsx:449-530`; `firestore.rules:205-215`.
- Trên website công khai, nhiều căn hiển thị cùng mã `888` do quy tắc che mã nguồn có dấu gạch nối. Điều này làm khách khó báo đúng căn và khó phân biệt các tin giống nhau. Nên giữ việc che mã nguồn nội bộ nhưng tạo **mã tin công khai duy nhất**. [Ví dụ trang tìm kiếm](https://hanoiresidence.site/tim-kiem), `src/lib/source-code.ts:3-27`.

### CTV

- Tài khoản CTV có form “Đặt lịch dẫn khách”, nhập tên/SĐT khách, mã căn, ngân sách, “giá tư vấn”, ngày và giờ dẫn, ghi chú; yêu cầu vào `ctv_bookings` với CTV sở hữu. CTV xem lại lịch, trạng thái và ghi chú Admin trong trang cá nhân. Mã nguồn: `src/components/booking-widget.tsx:215-229`, `:323-446`; `src/app/(public)/profile/bookings/page.tsx:133-145`, `:274-305`, `:525-542`.
- Admin/Giám đốc xem nguồn lịch, đổi trạng thái, nhận phân công người dẫn và gửi thông báo cho khách/CTV. Đây là lợi thế vận hành mà không quan sát thấy trên phần công khai của Nestliving. Mã nguồn: `src/app/[adminPath]/bookings/page.tsx:281-310`, `:492-562`, `:655-752`.
- “Giá tư vấn” là trường văn bản bắt buộc trong form CTV nhưng không giải thích đó là giá báo khách, giá thuê đã xác nhận hay hoa hồng. Không nên gộp ba khái niệm này. Hoa hồng cho **đặt phòng ngắn ngày** có cấu trúc riêng trong mã nguồn, nhưng [changelog ngày 30/10](./changelogs/2026-10-30-can-ho-ngan-ngay-gia-lich-ctv-va-toa.md) ghi chưa triển khai production; cần kiểm tra lại bản phát hành trước khi giới thiệu như tính năng đang chạy.
- Trước cải tiến, `addDoc` tạo ID mới mỗi lần gửi. Nếu mạng ngắt sau khi đã ghi, người dùng thử lại có thể tạo lịch trùng. Hàm thông báo tự bắt lỗi, nên lỗi thông báo **không** làm form báo lỗi; đổi lại, lịch có thể được lưu mà không có thông báo đến Admin. Mã nguồn cũ: `src/components/booking-widget.tsx:250-319`, `src/lib/notifications.ts`.

## 3. Đối chiếu hai chiều

| Chủ đề | Nestliving công khai | Hanoi Residences | Hướng xử lý |
| --- | --- | --- | --- |
| Hẹn xem nhà | Trực tiếp/video, tối đa ba khung buổi, liên hệ để chốt | Một ngày, giờ tùy chọn; gửi yêu cầu ngay | Học cách cho khách đề xuất nhiều phương án và giải thích bước chốt lịch. |
| Cách liên hệ | Zalo, WhatsApp, gọi, email; người phụ trách có tên | Điện thoại trên form; hotline; tài khoản Quang ở FAQ | Thêm kênh ưu tiên, ngôn ngữ và người sẽ xử lý lịch. |
| Niềm tin vào tin đăng | Quy tắc “Verified” có hạn 60 ngày, người phụ trách, chi phí/cọc rõ | Có ngày cập nhật, trạng thái và một số tin có giá điện/nước trong mô tả | Chuẩn hóa trường phí, cọc, thời hạn thuê, ngày xác minh và mã tin công khai. |
| Hành trình CTV | Chưa thấy cổng CTV trên các trang công khai đã khảo sát | Vai trò CTV, lịch riêng, Admin phân công và đổi trạng thái trong mã nguồn | Giữ lợi thế; làm rõ SLA, xác nhận lịch và đối soát hoa hồng. |
| Tìm nhà | Bản đồ, khu vực, bộ sưu tập/so sánh, nhiều ngôn ngữ | Lọc quận, loại phòng, ngân sách; yêu thích; tập trung Hà Nội | Ưu tiên bộ lọc/địa điểm sát nhu cầu Hà Nội; chỉ thêm bản đồ/đa ngôn ngữ khi dữ liệu đủ chính xác. |
| Phạm vi sản phẩm | Thuê dài/ngắn hạn, mua nhà và dịch vụ hỗ trợ chuyển nơi ở | Thuê căn hộ Hà Nội; module đặt phòng ngắn ngày có trong source | Không mở rộng danh mục chỉ để giống đối thủ; hoàn thiện luồng thuê và CTV trước. |

Nguồn cho cột Nestliving: [trang căn hộ](https://nestliving.vn/property/11505-3-bedroom-apartment-west-lake), [trang chủ](https://nestliving.vn/), [khu vực](https://nestliving.vn/neighbourhoods), [xác minh](https://nestliving.vn/verified). Nguồn cho website của bạn: [trang chủ](https://hanoiresidence.site/), [tìm kiếm](https://hanoiresidence.site/tim-kiem), [trang căn hộ](https://hanoiresidence.site/apartments/f0jYSXHLUt94UCKfeKgc) và mã nguồn nêu ở trên.

## 4. Danh sách cải thiện theo ưu tiên

| Ưu tiên | Việc nên làm | Lý do / điều kiện hoàn tất |
| --- | --- | --- |
| **P0** | Đổi lời nhắn sau gửi thành “Đã nhận yêu cầu; chúng tôi sẽ xác nhận lịch qua …”, hiện trạng thái “Chờ xác nhận” trong tài khoản và thông báo. | Không hứa đã chốt khi dữ liệu còn `pending`. Chỉ gọi “Đã xác nhận” sau khi nhân viên chốt ngày, giờ, hình thức và người dẫn. |
| **P0** | Tách ghi lịch khỏi gửi thông báo; trả về mã yêu cầu và chống gửi trùng khi người dùng thử lại. | Ghi thành công phải luôn được báo thành công; lỗi thông báo đưa vào cơ chế thử lại của hệ thống. |
| **P0** | Chặn ngày/giờ quá khứ, định dạng SĐT sai; xác định quy tắc giờ làm việc và thời gian báo trước. | Form và máy chủ/quy tắc cùng bảo vệ dữ liệu lịch. |
| **P1** | Cho khách chọn xem trực tiếp/video, 1–3 khung thời gian hoặc “linh hoạt”; chọn Zalo/điện thoại/WhatsApp/email. | Tăng tỷ lệ nhân viên liên hệ được và giảm vòng hỏi lại; giữ form gọn bằng các trường mở rộng có điều kiện. |
| **P1** | Với CTV, đổi “Giá tư vấn” thành nhãn đúng nghiệp vụ, hiện giá thuê công khai và hoa hồng dự kiến tách biệt; cho biết ai đã nhận dẫn, giờ đã chốt và kết quả. | CTV hiểu rõ quyền lợi và tiến độ; tránh nhầm giá báo khách với khoản hoa hồng. |
| **P1** | Cấp mã tin công khai duy nhất; đưa giá thuê, điện, nước, phí dịch vụ, cọc, thời hạn thuê, ngày kiểm tra còn trống thành trường riêng trên trang chi tiết. | Khách và CTV đối chiếu đúng căn; giảm tranh cãi về chi phí sau khi gửi yêu cầu. |
| **P2** | Công khai người phụ trách, thời gian phản hồi dự kiến và quy trình từ gửi yêu cầu đến nhận nhà; thêm xác minh tin có ngày hết hiệu lực. | Học phần tạo niềm tin của Nestliving, áp dụng theo năng lực kiểm tra thực tế của đội ngũ. |
| **P2** | Đo phễu theo vai trò: xem trang → mở form → gửi → liên hệ được → xác nhận lịch → đã xem → thuê; đo tỷ lệ trùng và thời gian phản hồi. | Quyết định bước tiếp theo bằng dữ liệu, không dựa vào cảm giác. |

### Luồng đề xuất ngắn gọn

**Khách:** chọn căn → chọn hình thức xem và 1–3 thời gian → nhập liên hệ/kênh ưu tiên → nhận mã yêu cầu và trạng thái *Chờ xác nhận* → nhận thời gian, người dẫn và điểm hẹn khi nhân viên chốt → có liên kết dời/hủy.

**CTV:** chọn căn → nhập khách và thời gian đề xuất → xác nhận đã được khách đồng ý chia sẻ liên hệ → nhận mã yêu cầu → theo dõi Admin phụ trách, lịch đã chốt, kết quả dẫn → xem mức hoa hồng dự kiến và trạng thái đối soát riêng. Cần giới hạn CTV chỉ xem khách/lịch của mình như quy tắc hiện tại đang làm (`firestore.rules:436-444`).

## Giới hạn và cách đọc báo cáo

- Các nhận định về Nestliving dựa trên những trang công khai truy cập được ngày 31/10/2026, không gồm CRM hay tài khoản nội bộ. “Chưa thấy” không có nghĩa “không tồn tại”.
- Luồng CTV và Admin của Hanoi Residences được rà qua mã nguồn, không đăng nhập để kiểm thử đầu cuối trên production. Tính năng ngắn ngày trong source được tách khỏi so sánh tính năng đang chạy vì trạng thái phát hành cần xác minh thêm.
- Không gửi yêu cầu xem nhà thật trên hai website. Không dùng các số lượng tin đăng của hai bên để so sánh quy mô vì phạm vi thành phố, thời điểm tải và cách đếm khác nhau.
