export type FaqItem = {
  question: string;
  answer: string;
};

/**
 * 5 câu hỏi trọng tâm dành cho người thuê căn hộ tại Hà Nội trên Trang chủ
 * (mỗi câu trả lời 40–80 từ, 100% tiếng Việt chuẩn gốc, dùng chung cho Accordion & FAQPage Schema).
 */
export const HOME_FAQ_ITEMS: FaqItem[] = [
  {
    question: "Thuê căn hộ qua Hanoi Residences có mất phí môi giới không?",
    answer:
      "Khách thuê hoàn toàn không mất phí môi giới hay phí dẫn đi xem nhà. Bạn được chuyên viên tư vấn chọn căn theo đúng ngân sách, sắp xếp lịch xem trực tiếp nhiều căn hộ trong cùng một buổi và hỗ trợ đối chiếu hợp đồng hoàn toàn miễn phí. Chi phí hoa hồng được chi trả bởi chủ nhà hoặc đơn vị vận hành tòa nhà theo thỏa thuận riêng.",
  },
  {
    question: "Hình ảnh và giá thuê trên trang web có đúng thực tế khi đi xem nhà không?",
    answer:
      "Toàn bộ căn hộ đăng tải đều ưu tiên ảnh quay chụp thực tế tại hiện trường và được kiểm duyệt trước khi hiển thị. Giá thuê được niêm yết bằng đồng Việt Nam tròn theo tháng để bạn dễ so sánh ngân sách. Trước mỗi lịch hẹn xem nhà, đội ngũ sẽ xác nhận lại tình trạng còn trống, mức giá và các khoản phụ phí trực tiếp với chủ nhà.",
  },
  {
    question: "Ngoài tiền thuê hàng tháng, người thuê cần lưu ý những khoản chi phí nào?",
    answer:
      "Ngoài giá thuê cố định ghi trên hợp đồng, các căn hộ tại Hà Nội thường có thêm tiền điện, tiền nước, mạng internet và phí dịch vụ chung như thang máy, dọn vệ sinh khu vực chung hoặc gửi xe máy. Tùy từng tòa nhà, một số khoản có thể đã gộp sẵn trong giá thuê. Mọi khoản phí đều được ghi rõ khi có dữ liệu và trao đổi minh bạch trước khi bạn đặt cọc.",
  },
  {
    question: "Thủ tục đặt cọc, ký hợp đồng và đăng ký tạm trú tại Hà Nội diễn ra ra sao?",
    answer:
      "Sau khi chọn được căn hộ ưng ý, bạn sẽ ký thỏa thuận đặt cọc giữ phòng trực tiếp với chủ nhà hoặc người đại diện hợp pháp, thường tương đương một tháng tiền thuê. Hợp đồng thuê dài hạn phổ biến từ sáu đến mười hai tháng và ghi rõ quyền lợi hai bên. Khi nhận bàn giao căn hộ, Hanoi Residences hỗ trợ hướng dẫn chuẩn bị giấy tờ đăng ký tạm trú theo quy định địa phương.",
  },
  {
    question: "Nếu cần tìm gấp căn hộ theo tiêu chí riêng thì đặt lịch xem nhà như thế nào?",
    answer:
      "Bạn có thể lọc nhanh theo khu vực, loại phòng, ngân sách hoặc bấm chọn nhu cầu như thang máy, ban công, cho phép nuôi thú cưng ngay trên trang chủ. Nếu cần gợi ý gấp, hãy nhắn trực tiếp qua Zalo hoặc gọi đường dây nóng 081.2442.111 kèm quận mong muốn, khoảng giá và ngày dự kiến dọn vào để nhận ngay năm căn đang trống phù hợp trong vòng mười lăm phút.",
  },
];

export const HOME_FAQ_ITEMS_EN: FaqItem[] = [
  {
    question: "Is there any brokerage fee when renting through Hanoi Residences?",
    answer:
      "Tenants pay zero brokerage fee and zero viewing fee. Our advisors shortlist apartments that match your budget, arrange back-to-back in-person viewings, and help review your lease at no cost. Commission is paid by the landlord or building operator under a separate agreement.",
  },
  {
    question: "Do the photos and prices online match the actual apartments?",
    answer:
      "Listings prioritize real on-site photos and are reviewed before publishing. Monthly rent is clearly listed in VND (with optional USD estimate for reference) so you can compare budgets easily. Before every viewing, our team reconfirms availability, rent, and extra fees directly with the landlord.",
  },
  {
    question: "What extra monthly costs should tenants expect beyond base rent?",
    answer:
      "Depending on the building, tenants may pay electricity, water, internet, motorbike parking, and shared service fees (elevator, cleaning, security). Some apartments already include certain utilities in the rent. All available fee details are clearly shown and confirmed before you place a deposit.",
  },
  {
    question: "How do deposit, lease signing, and temporary residence registration work?",
    answer:
      "Once you choose a unit, you sign a deposit agreement directly with the landlord or authorized representative — typically equal to one month's rent. Long-term leases commonly run 6 to 12 months. Upon move-in, Hanoi Residences helps guide the required documents for temporary residence registration.",
  },
  {
    question: "How can I quickly book viewings for specific criteria?",
    answer:
      "Filter directly by district, layout, budget, or quick needs such as pet-friendly or move-in ready right on the homepage. If you need a fast shortlist, message us on Zalo or call +84 81 2442 111 with your preferred district, budget, and move-in date to receive 5 available options within 15 minutes.",
  },
];

export const FAQ_ITEMS: FaqItem[] = [
  {
    question: "Hanoi Residences là gì?",
    answer:
      "Hanoi Residences là nền tảng cho thuê căn hộ chung cư cao cấp và căn hộ dịch vụ tại Hà Nội, hoạt động từ năm 2020. Chúng tôi cung cấp thông tin minh bạch về giá, hình ảnh thực tế, tiện ích, và hỗ trợ khách thuê từ khâu tìm kiếm đến ký hợp đồng.",
  },
  {
    question: "Cho thuê căn hộ ở những quận nào tại Hà Nội?",
    answer:
      "Danh mục tập trung các khu vực trung tâm và nơi có đông cộng đồng người nước ngoài: Tây Hồ, Ba Đình, Cầu Giấy, Đống Đa, Thanh Xuân, Nam Từ Liêm (Mỹ Đình), cùng các khu lân cận như Trung Hòa - Nhân Chính.",
  },
  {
    question: "Giá thuê căn hộ khoảng bao nhiêu?",
    answer:
      "Mức giá niêm yết trên website thường dao động từ khoảng 5 triệu đến 50 triệu đồng/tháng, tùy loại phòng (studio đến 4 phòng ngủ, duplex, penthouse), diện tích, nội thất và vị trí. Giá từng căn được ghi rõ trên trang chi tiết và xác nhận lại khi xem nhà.",
  },
  {
    question: "Có hỗ trợ khách nước ngoài, chuyên gia Nhật Bản và Hàn Quốc không?",
    answer:
      "Có. Hanoi Residences phục vụ cả khách Việt Nam và cộng đồng expat, đặc biệt chuyên gia Nhật Bản, Hàn Quốc và người nước ngoài làm việc tại Hà Nội. Chúng tôi hỗ trợ xem nhà, tư vấn khu vực (gần trường quốc tế, văn phòng, an ninh) và thủ tục hợp đồng thuê.",
  },
  {
    question: "Làm sao để xem nhà và đặt lịch?",
    answer:
      "Chọn căn hộ trên website, sau đó liên hệ chuyên viên Nguyễn Đức Quang qua điện thoại +84 81 2442 111, Facebook Quang Luxury, Zalo 0812442111, hoặc form liên hệ trên trang chi tiết. Buổi xem nhà được sắp xếp trực tiếp tại căn hộ.",
  },
  {
    question: "Đặt cọc và thời hạn hợp đồng thuê như thế nào?",
    answer:
      "Điều kiện cọc và thời hạn hợp đồng phụ thuộc từng căn và thỏa thuận với bên cho thuê. Thông thường khách đặt cọc để giữ nhà sau khi xem, hợp đồng thuê phổ biến theo tháng với thời hạn tối thiểu được nêu rõ khi tư vấn. Không chốt số tiền cọc hay thời hạn qua điện thoại nếu chưa xem nhà và chưa xác nhận nguồn.",
  },
  {
    question: "Căn hộ có cho nuôi thú cưng không?",
    answer:
      "Tùy từng căn. Một số listing được gắn nhãn cho phép nuôi thú cưng (pet friendly). Nếu trang chi tiết chưa ghi rõ, hãy hỏi tư vấn viên trước khi xem nhà để tránh nhầm quy định của tòa nhà hoặc chủ nhà.",
  },
  {
    question: "Giá thuê đã gồm phí dịch vụ, gửi xe, internet chưa?",
    answer:
      "Không mặc định. Một số căn giá đã gồm phí quản lý hoặc internet, số khác tính riêng. Phí dịch vụ, gửi xe, điện nước được ghi trong mô tả căn hộ khi có dữ liệu. Luôn đối chiếu tin đăng và xác nhận lại khi xem nhà.",
  },
  {
    question: "Căn hộ có sẵn nội thất không? Có hỗ trợ đăng ký tạm trú không?",
    answer:
      "Hầu hết căn hộ dịch vụ được cho thuê full nội thất, phù hợp khách xách vali vào ở. Việc mang thêm đồ hoặc thay nội thất cần thỏa thuận với chủ nhà. Hanoi Residences hỗ trợ hướng dẫn thủ tục hợp đồng và tạm trú khi nguồn cho phép.",
  },
  {
    question: "Tôi là chủ nhà, làm sao để đăng căn hộ hoặc hợp tác quản lý?",
    answer:
      "Chủ nhà và nhà đầu tư có thể đăng ký hợp tác tại trang Đăng ký đối tác. Hanoi Residences hỗ trợ môi giới lấp phòng hoặc quản lý vận hành trọn gói (tìm khách, bảo trì, thu tiền). Văn phòng: 21X Văn Chương, Đống Đa, Hà Nội.",
  },
];

export const FAQ_ITEMS_EN: FaqItem[] = [
  {
    question: "What is Hanoi Residences?",
    answer:
      "Hanoi Residences is an apartment and serviced residence rental platform in Hanoi operating since 2020. We provide transparent monthly pricing, real on-site photos, verified property details, and end-to-end tenant support from search to lease signing.",
  },
  {
    question: "Which districts in Hanoi do you cover?",
    answer:
      "Our listings focus on central Hanoi and major expatriate neighborhoods: Tay Ho, Ba Dinh, Cau Giay, Dong Da, Thanh Xuan, Nam Tu Liem (My Dinh), as well as surrounding residential hubs such as Trung Hoa – Nhan Chinh, Hoan Kiem, and Hai Ba Trung.",
  },
  {
    question: "What is the typical monthly rent range?",
    answer:
      "Listed apartments typically range from 5,000,000 VND to 50,000,000 VND per month depending on layout (studio up to 4-bedroom, duplex, or penthouse), floor area, furnishings, and location. Exact pricing is stated on each listing and reconfirmed during your viewing.",
  },
  {
    question: "Do you assist international tenants and expats (Japanese, Korean, Western)?",
    answer:
      "Yes. Hanoi Residences serves both local Vietnamese tenants and the expat community — including Japanese, Korean, and international professionals working in Hanoi. We advise on neighborhoods near offices and international schools, arrange viewings, and guide lease procedures.",
  },
  {
    question: "How do I schedule an apartment viewing?",
    answer:
      "Pick the apartments you like on the website, then contact our advisor Nguyen Duc Quang by phone at +84 81 2442 111, Facebook (Quang Luxury), Zalo (0812442111), or the booking form on any listing page. Viewings are arranged directly at the property free of charge.",
  },
  {
    question: "How do security deposits and lease terms work?",
    answer:
      "Deposit requirements and minimum lease durations depend on each building and landlord agreement. Typically, tenants place a holding deposit after viewing in person, and standard leases run 6 to 12 months. Never finalize a deposit by phone before inspecting the apartment and confirming terms with the landlord.",
  },
  {
    question: "Are pets allowed in the apartments?",
    answer:
      "Pet policies vary by building and unit. Listings that accept pets are marked as pet-friendly. If a listing does not state its pet policy explicitly, please ask your advisor before viewing to confirm building and landlord rules.",
  },
  {
    question: "Does the monthly rent include service fees, parking, and internet?",
    answer:
      "Not by default. Some serviced apartments include management fees, housekeeping, or Wi-Fi in the rent, while others bill electricity, water, parking, and building fees separately. All available fee breakdowns are shown on the listing and reconfirmed before you place a deposit.",
  },
  {
    question: "Are apartments fully furnished? Do you help with temporary residence registration?",
    answer:
      "Most serviced apartments come fully furnished so you can move in with just your luggage. Bringing extra furniture or adjusting items is agreed directly with the landlord. Hanoi Residences also guides you through lease documentation and local temporary residence registration where supported by the building.",
  },
  {
    question: "I am a landlord — how can I list my apartment or partner on management?",
    answer:
      "Landlords and property investors can apply via our Partner Registration page. Hanoi Residences offers both tenant placement (leasing) and full-service operations management (marketing, maintenance, rent collection). Office: 21X Van Chuong, Dong Da, Hanoi.",
  },
];
