export type Locale = "vi" | "en";
export type Currency = "VND" | "USD";

export const DEFAULT_LOCALE: Locale = "vi";
export const DEFAULT_CURRENCY: Currency = "VND";
export const SUPPORTED_LOCALES: readonly Locale[] = ["vi", "en"];

const rawRate = Number(process.env.NEXT_PUBLIC_USD_EXCHANGE_RATE);
export const USD_EXCHANGE_RATE =
  Number.isFinite(rawRate) && rawRate > 10_000 ? rawRate : 25_400;

export const LOCALE_STORAGE_KEY = "hr_pref_locale_v1";
export const CURRENCY_STORAGE_KEY = "hr_pref_currency_v1";

export const SITE_DICTIONARY: Record<
  Locale,
  {
    brandName: string;
    tagline: string;
    navApartments: string;
    navMap: string;
    navDistricts: string;
    navGuide: string;
    navSubmit: string;
    ctaExplore: string;
    ctaZalo: string;
    zeroBrokerFee: string;
  }
> = {
  vi: {
    brandName: "Hanoi Residences",
    tagline: "Căn hộ cho thuê tại Hà Nội — Ảnh thật, giá minh bạch",
    navApartments: "Căn hộ",
    navMap: "Bản đồ",
    navDistricts: "Theo Quận",
    navGuide: "Cẩm nang",
    navSubmit: "Ký gửi",
    ctaExplore: "Xem danh sách căn hộ",
    ctaZalo: "Nhắn Zalo ngay",
    zeroBrokerFee: "0đ phí môi giới khách thuê",
  },
  en: {
    brandName: "Hanoi Residences",
    tagline: "Verified apartments for rent in Hanoi — Real photos, transparent VND pricing",
    navApartments: "Apartments",
    navMap: "Map",
    navDistricts: "Districts",
    navGuide: "Rental Guide",
    navSubmit: "List Property",
    ctaExplore: "Browse Vietnamese catalog",
    ctaZalo: "Chat on Zalo",
    zeroBrokerFee: "0% tenant brokerage fee",
  },
};

export function getDictionary(locale: Locale = DEFAULT_LOCALE) {
  return SITE_DICTIONARY[locale] || SITE_DICTIONARY[DEFAULT_LOCALE];
}

export function getAlternateLocalePath(locale: Locale): string {
  return locale === "en" ? "/en" : "/";
}

export function formatVndAmount(
  amountVnd: number,
  currency: Currency = DEFAULT_CURRENCY,
  locale: Locale = DEFAULT_LOCALE,
): string {
  if (!Number.isFinite(amountVnd) || amountVnd <= 0) {
    return locale === "en" ? "Contact" : "Liên hệ";
  }
  if (currency === "USD") {
    const usd = amountVnd / USD_EXCHANGE_RATE;
    const rounded =
      usd >= 100
        ? Math.round(usd).toLocaleString("en-US")
        : usd >= 10
          ? usd.toFixed(1).replace(/\.0$/, "")
          : usd.toFixed(2).replace(/\.?0+$/, "");
    return `$${rounded}`;
  }
  const formatted = Math.round(amountVnd).toLocaleString("vi-VN");
  return locale === "en" ? `${formatted} VND` : `₫${formatted}`;
}

export function formatRentPrice(
  priceMillions: number | string,
  currency: Currency = DEFAULT_CURRENCY,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const num = typeof priceMillions === "number" ? priceMillions : Number(priceMillions);
  if (!Number.isFinite(num) || num <= 0) {
    return locale === "en" ? "Contact" : "Liên hệ";
  }
  return formatVndAmount(num * 1_000_000, currency, locale);
}

export function localizeCategoryLabel(
  category: string | undefined,
  viFallback: string,
  locale: Locale,
): string {
  if (locale !== "en") return viFallback;
  switch (category) {
    case "serviced_apartment":
      return "Serviced Apartment";
    case "condo":
      return "Condominium";
    case "whole_house":
      return "Whole House";
    case "office":
      return "Office Space";
    default:
      return viFallback;
  }
}

export function localizeRoomTypeLabel(
  roomType: string | undefined,
  viFallback: string,
  locale: Locale,
): string {
  if (locale !== "en") return viFallback;
  switch ((roomType || "").toLowerCase()) {
    case "studio":
      return "Studio";
    case "1n1k":
      return "1 bedroom";
    case "2n1k":
      return "2 bedrooms";
    case "3n1k":
      return "3 bedrooms";
    case "4n1k":
      return "4 bedrooms";
    case "duplex":
      return "Duplex";
    case "penthouse":
      return "Penthouse";
    case "other":
      return "Other";
    default:
      return viFallback;
  }
}

export function localizeDistrictName(
  name: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  if (!name || locale !== "en") return name;
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

export function localizeAvailabilityText(
  state: string,
  viLabel: string,
  locale: Locale,
): string {
  if (locale !== "en") return viLabel;
  switch (state) {
    case "available":
      return "Available";
    case "rented": {
      const expectedMatch = viLabel.match(/Dự kiến trống\s+(\d{2}\/\d{2}(?:\/\d{4})?)/i);
      return expectedMatch
        ? `Rented · Expected available ${expectedMatch[1]}`
        : "Rented";
    }
    case "upcoming":
      return "Upcoming";
    default:
      return "Confirming";
  }
}

export const COMPARISON_COPY: Record<
  Locale,
  {
    perMonth: string;
    bestPrice: string;
    largest: string;
    notUpdated: string;
    status: string;
    rentPrice: string;
    pricePerSqm: string;
    category: string;
    roomType: string;
    area: string;
    district: string;
    deposit: string;
    minLease: string;
    commission: string;
    highlights: string;
    electricity: string;
    water: string;
    internet: string;
    serviceFee: string;
    parking: string;
    extraFees: string;
    feeDetails: string;
    feesHeading: string;
    backToSearch: string;
    compareTitle: string;
    compareSubtitle: (max: number) => string;
    criteria: string;
    codePublic: string;
    codeInternal: string;
    viewDetails: string;
    bookAll: (count: number) => string;
    createProposal: string;
    createdLinks: string;
    addMore: string;
    clearAll: string;
    emptyTitle: string;
    emptyDesc: (max: number) => string;
    explore: string;
    quickCompareTitle: string;
    quickCompareSubtitle: string;
    selectForViewing: string;
    selectedForViewing: string;
    selectAll: (count: number) => string;
    clearSelection: string;
    selectedSummary: (sel: number, total: number) => string;
    usdEstimateNote: string;
    advisorTitle: string;
    zeroBrokerPitch: string;
    callNow: string;
    chatZalo: string;
    proposalBadge: (name: string) => string;
    defaultProposalIntro: (count: number) => string;
    detailsShort: string;
    bookingTitle: string;
    bookingSubtitleEmpty: string;
    bookingSubtitleSelected: (count: number, codes: string) => string;
    bookingSent: string;
    inPerson: string;
    videoTour: string;
    fullName: string;
    phoneZalo: string;
    preferredDate: string;
    preferredTime: string;
    notesOptional: string;
    confirmBooking: (count: number) => string;
    transparencyNote: string;
  }
> = {
  vi: {
    perMonth: "/tháng",
    bestPrice: "Giá tốt nhất",
    largest: "Rộng nhất",
    notUpdated: "Chưa cập nhật",
    status: "Tình trạng phòng",
    rentPrice: "Giá thuê / tháng",
    pricePerSqm: "Đơn giá / m²",
    category: "Hạng mục",
    roomType: "Loại phòng",
    area: "Diện tích",
    district: "Khu vực",
    deposit: "Tiền đặt cọc",
    minLease: "Thời hạn tối thiểu",
    commission: "Hoa hồng CTV",
    highlights: "Tiện ích & Điểm nổi bật",
    electricity: "Điện",
    water: "Nước",
    internet: "Internet / Wifi",
    serviceFee: "Phí dịch vụ / quản lý",
    parking: "Gửi xe máy / ô tô",
    extraFees: "Phụ phí khác",
    feeDetails: "Chi tiết",
    feesHeading: "Phí dịch vụ minh bạch",
    backToSearch: "Quay lại danh sách tìm kiếm",
    compareTitle: "So sánh bất động sản",
    compareSubtitle: (max) =>
      `Đối chiếu trực tiếp giá thuê, phí dịch vụ, diện tích và tiện ích (tối đa ${max} căn cùng lúc).`,
    criteria: "Tiêu chí so sánh",
    codePublic: "Mã căn",
    codeInternal: "Mã nguồn",
    viewDetails: "Xem chi tiết",
    bookAll: (count) => `Đặt lịch xem nhanh (${count} căn)`,
    createProposal: "Tạo giỏ đề xuất gửi khách",
    createdLinks: "Link đã tạo",
    addMore: "Thêm căn so sánh",
    clearAll: "Xóa tất cả",
    emptyTitle: "Chưa có bất động sản nào được chọn",
    emptyDesc: (max) =>
      `Tick vào nút So sánh trên từng thẻ căn hộ hoặc trang chi tiết để đặt tối đa ${max} căn cạnh nhau.`,
    explore: "Khám phá danh sách căn hộ",
    quickCompareTitle: "Bảng so sánh nhanh giá & phí dịch vụ",
    quickCompareSubtitle:
      "Đối chiếu nhanh chi phí hàng tháng giữa các căn trong bộ đề xuất trước khi chốt lịch xem.",
    selectForViewing: "Chọn căn này đi xem",
    selectedForViewing: "Đã chọn đi xem",
    selectAll: (count) => `Chọn tất cả (${count} căn)`,
    clearSelection: "Bỏ chọn",
    selectedSummary: (sel, total) =>
      `Đã chọn ${sel}/${total} căn trong bộ đề xuất để đi xem`,
    usdEstimateNote: `Quy đổi USD tham khảo (~${USD_EXCHANGE_RATE.toLocaleString("vi-VN")}đ/USD).`,
    advisorTitle: "Chuyên viên phụ trách",
    zeroBrokerPitch: "0đ phí môi giới · Dẫn xem nhà miễn phí",
    callNow: "Gọi ngay",
    chatZalo: "Nhắn Zalo",
    proposalBadge: (name) => `Bộ đề xuất riêng · Dành cho ${name}`,
    defaultProposalIntro: (count) =>
      `Dưới đây là ${count} căn hộ phù hợp nhất được chọn lọc sẵn. Anh/chị có thể lướt ảnh, so sánh chi phí và tick trực tiếp những căn muốn đi xem thực tế.`,
    detailsShort: "Chi tiết",
    bookingTitle: "Xác nhận đặt lịch xem nhà",
    bookingSubtitleEmpty:
      "Tick chọn các căn ưng ý ở trên rồi điền SĐT & ngày xem để xếp lịch ngay.",
    bookingSubtitleSelected: (count, codes) =>
      `Đang chọn ${count} căn: ${codes}`,
    bookingSent: "Đã gửi lịch xem thành công",
    inPerson: "Xem trực tiếp",
    videoTour: "Xem qua video",
    fullName: "Họ và tên",
    phoneZalo: "Số điện thoại / Zalo",
    preferredDate: "Ngày dự kiến xem",
    preferredTime: "Giờ xem (tùy chọn)",
    notesOptional: "Ghi chú thêm (nếu có)",
    confirmBooking: (count) => `Xác nhận đặt lịch xem (${count} căn)`,
    transparencyNote:
      "Cam kết thông tin minh bạch, xem nhà trực tiếp miễn phí 100%.",
  },
  en: {
    perMonth: "/mo",
    bestPrice: "Best price",
    largest: "Largest",
    notUpdated: "Not updated",
    status: "Availability",
    rentPrice: "Monthly rent",
    pricePerSqm: "Price / m²",
    category: "Property type",
    roomType: "Layout",
    area: "Area",
    district: "District",
    deposit: "Security deposit",
    minLease: "Minimum lease",
    commission: "Agent commission",
    highlights: "Highlights & Amenities",
    electricity: "Electricity",
    water: "Water",
    internet: "Internet / Wifi",
    serviceFee: "Service / Mgmt fee",
    parking: "Parking (Motorbike / Car)",
    extraFees: "Other fees",
    feeDetails: "Details",
    feesHeading: "Transparent Service Fees",
    backToSearch: "Back to search results",
    compareTitle: "Compare Apartments",
    compareSubtitle: (max) =>
      `Compare rent, utility fees, size, lease terms, and highlights side by side (up to ${max} units).`,
    criteria: "Comparison criteria",
    codePublic: "Listing ID",
    codeInternal: "Source code",
    viewDetails: "View details",
    bookAll: (count) => `Quick viewing (${count} units)`,
    createProposal: "Create client proposal",
    createdLinks: "Saved links",
    addMore: "Add apartment",
    clearAll: "Clear all",
    emptyTitle: "No apartments selected yet",
    emptyDesc: (max) =>
      `Tap Compare on any apartment card or detail page to place up to ${max} listings side by side.`,
    explore: "Browse apartments",
    quickCompareTitle: "Quick Rent & Service Fee Comparison",
    quickCompareSubtitle:
      "Compare monthly rent and utility rates across this curated shortlist before booking a viewing.",
    selectForViewing: "Select for viewing",
    selectedForViewing: "Selected",
    selectAll: (count) => `Select all (${count})`,
    clearSelection: "Clear",
    selectedSummary: (sel, total) =>
      `Selected ${sel}/${total} units in this shortlist for viewing`,
    usdEstimateNote: `USD figures are estimates (~${USD_EXCHANGE_RATE.toLocaleString("en-US")} VND/USD).`,
    advisorTitle: "Your advisor",
    zeroBrokerPitch: "0% tenant brokerage fee · Free viewings",
    callNow: "Call now",
    chatZalo: "Chat Zalo",
    proposalBadge: (name) => `Curated Shortlist · For ${name}`,
    defaultProposalIntro: (count) =>
      `Here are ${count} curated apartments matching your criteria. Browse photos, compare transparent fees, and select the units you would like to visit.`,
    detailsShort: "Details",
    bookingTitle: "Schedule a viewing",
    bookingSubtitleEmpty:
      "Select the apartments you like above, then enter your phone number and preferred date.",
    bookingSubtitleSelected: (count, codes) =>
      `Selected ${count} units: ${codes}`,
    bookingSent: "Viewing request sent",
    inPerson: "In-person",
    videoTour: "Video call",
    fullName: "Full name",
    phoneZalo: "Phone / Zalo",
    preferredDate: "Preferred date",
    preferredTime: "Preferred time (optional)",
    notesOptional: "Additional notes (optional)",
    confirmBooking: (count) => `Confirm viewing (${count} units)`,
    transparencyNote:
      "Transparent pricing and 100% free in-person apartment viewings.",
  },
};

export const PUBLIC_UI_COPY: Record<
  Locale,
  {
    header: {
      home: string;
      apartments: string;
      map: string;
      districts: string;
      guide: string;
      listProperty: string;
      favorites: string;
      compare: string;
      viewingCart: string;
      proposalCart: string;
      login: string;
      signup: string;
      account: string;
      workspace: string;
      adminWorkspace: string;
      language: string;
      currency: string;
      call: string;
      chatZalo: string;
      supportLegal: string;
      about: string;
      terms: string;
      privacy: string;
      partner: string;
      hello: string;
      member: string;
      openMenu: string;
      closeMenu: string;
      pillServiced: string;
      pillCondo: string;
      pillHouse: string;
      services: string;
      area: string;
      help: string;
      officeFloor: string;
      officeFloorDesc: string;
      shortStay: string;
      shortStayDesc: string;
      allProperties: string;
      faqLink: string;
      search: string;
      categoryNav: string;
      quickContact: string;
      exploreSection: string;
      tenantTools: string;
      settingsSection: string;
      localeCurrencyLabel: string;
      listPropertyDesc: string;
    };
    footer: {
      tagline: string;
      hoursPrefix: string;
      days: string;
      districtsHeading: string;
      districtItem: (name: string) => string;
      allApartments: string;
      map: string;
      listProperty: string;
      supportHeading: string;
      about: string;
      faq: string;
      privacy: string;
      terms: string;
      partner: string;
      rights: string;
    };
    filter: {
      longTerm: string;
      shortTerm: string;
      availablePrefix: string;
      availableSuffixMobile: string;
      availableSuffixDesktop: string;
      reset: string;
      keywordLabel: string;
      keywordPlaceholder: string;
      categoryLabel: string;
      allCategories: string;
      roomTypeLabel: string;
      allTypes: string;
      multipleRooms: (count: number) => string;
      priceLabel: string;
      anyPrice: string;
      from: (v: string) => string;
      upTo: (v: string) => string;
      pricePresetsTitle: (cur: Currency) => string;
      minMillions: string;
      maxMillions: string;
      searchBtn: string;
      under: (v: string) => string;
      over: (v: string) => string;
    };
    card: {
      perMonth: string;
      contact: string;
      codePrefix: string;
      rented: string;
      petFriendly: string;
      lakeView: string;
      addCompare: string;
      removeCompare: string;
      addProposal: string;
      removeProposal: string;
      proposalShort: string;
      selectedShort: string;
      share: string;
      copiedLink: string;
      saveFavorite: string;
      removeFavorite: string;
      hanoi: string;
      imageAlt: (title: string, idx: number) => string;
    };
    pdp: {
      perMonth: string;
      callNow: string;
      chatZalo: string;
      bookViewing: string;
      quickBookingCount: (count: number) => string;
      copyListing: string;
      copied: string;
      enFallbackNotice: string;
      zeroBrokerBadge: string;
      verifiedBadge: string;
      fireSafetyBadge: string;
      overviewTitle: string;
      highlightsTitle: string;
      pricingTitle: string;
      pricingSubtitle: string;
      baseRentLabel: string;
      feesTitle: string;
      feeDetails: string;
      depositLabel: string;
      minLeaseLabel: string;
      consultingFeeLabel: string;
      consultingFeeValue: string;
      statusLabel: string;
      areaLabel: string;
      roomTypeLabel: string;
      categoryLabel: string;
      districtLabel: string;
      codeLabel: string;
      internalCodeLabel: string;
      notUpdated: string;
      negotiable: string;
      confirming: string;
      quickNavTerms: string;
      quickNavHighlights: string;
      quickNavOverview: string;
      quickNavLocation: string;
      locationEyebrow: string;
      locationTitle: (district: string) => string;
      locationRadiusNote: string;
      locationDistrictFallbackNote: string;
      locationMapLoading: string;
      locationMapFallback: string;
      locationScrollHint: string;
      locationApproxBadge: string;
      locationDistrictBadge: string;
      locationAriaLabel: (district: string) => string;
      hanoi: string;
      similarHeading: string;
    };
  }
> = {
  vi: {
    header: {
      home: "Trang chủ",
      apartments: "Căn hộ",
      map: "Bản đồ",
      districts: "Theo Quận",
      guide: "Cẩm nang",
      listProperty: "Ký gửi căn hộ",
      favorites: "Căn hộ đã lưu",
      compare: "So sánh căn hộ",
      viewingCart: "Danh sách xem nhà",
      proposalCart: "Giỏ đề xuất khách",
      login: "Đăng nhập",
      signup: "Đăng ký",
      account: "Tài khoản của tôi",
      workspace: "Công việc",
      adminWorkspace: "Quản lý & Sale",
      language: "Ngôn ngữ",
      currency: "Tiền tệ",
      call: "Gọi",
      chatZalo: "Nhắn Zalo",
      supportLegal: "Hỗ trợ & Pháp lý",
      about: "Giới thiệu",
      terms: "Điều khoản dịch vụ",
      privacy: "Chính sách bảo mật",
      partner: "Hợp tác cộng tác viên",
      hello: "Xin chào,",
      member: "Thành viên",
      openMenu: "Mở danh mục di động",
      closeMenu: "Đóng danh mục",
      pillServiced: "CHDV",
      pillCondo: "Chung cư",
      pillHouse: "Nhà nguyên căn",
      services: "Dịch vụ",
      area: "Khu vực",
      help: "Trợ giúp",
      officeFloor: "Sàn văn phòng",
      officeFloorDesc: "Mặt bằng & văn phòng cho thuê",
      shortStay: "Căn hộ ngắn hạn",
      shortStayDesc: "Thuê theo giờ, ngày, tuần",
      allProperties: "Tất cả bất động sản",
      faqLink: "Hỏi đáp (FAQ)",
      search: "Tìm kiếm",
      categoryNav: "Loại hình cho thuê",
      quickContact: "Liên hệ nhanh",
      exploreSection: "Khám phá",
      tenantTools: "Tiện ích của bạn",
      settingsSection: "Ngôn ngữ & Tiền tệ",
      localeCurrencyLabel: "Chọn ngôn ngữ và tiền tệ",
      listPropertyDesc: "Đăng căn hộ cho thuê miễn phí",
    },
    footer: {
      tagline:
        "Nền tảng cho thuê căn hộ tại Hà Nội với ảnh thực tế, giá thuê minh bạch và miễn phí hoàn toàn cho khách thuê.",
      hoursPrefix: "Giờ hỗ trợ:",
      days: "(Thứ 2 – Chủ nhật)",
      districtsHeading: "Khu vực cho thuê tại Hà Nội",
      districtItem: (name) => `Căn hộ ${name}`,
      allApartments: "Tất cả căn hộ",
      map: "Bản đồ căn hộ",
      listProperty: "Ký gửi cho thuê",
      supportHeading: "Hỗ trợ & Pháp lý",
      about: "Về chúng tôi",
      faq: "Câu hỏi thường gặp",
      privacy: "Chính sách bảo mật",
      terms: "Điều khoản dịch vụ",
      partner: "Hợp tác chủ nhà & nhà đầu tư",
      rights: "Bảo lưu mọi quyền.",
    },
    filter: {
      longTerm: "Dài hạn",
      shortTerm: "Ngắn hạn",
      availablePrefix: "Hiện có",
      availableSuffixMobile: "căn tại Hà Nội",
      availableSuffixDesktop: "bất động sản cho thuê tại Hà Nội.",
      reset: "Đặt lại",
      keywordLabel: "Từ khóa / Địa chỉ",
      keywordPlaceholder: "Tìm phố, tòa nhà, mã HR-...",
      categoryLabel: "Hạng mục",
      allCategories: "Mọi hạng mục",
      roomTypeLabel: "Loại phòng",
      allTypes: "Mọi loại",
      multipleRooms: (count) => `${count} loại phòng`,
      priceLabel: "Giá / tháng",
      anyPrice: "Mọi mức giá",
      from: (v) => `Từ ${v}`,
      upTo: (v) => `Đến ${v}`,
      pricePresetsTitle: (cur) =>
        `Khoảng giá phổ biến (${cur} / tháng)`,
      minMillions: "Tối thiểu (triệu đ)",
      maxMillions: "Tối đa (triệu đ)",
      searchBtn: "Tìm nhà",
      under: (v) => `Dưới ${v}`,
      over: (v) => `Trên ${v}`,
    },
    card: {
      perMonth: "/tháng",
      contact: "Liên hệ",
      codePrefix: "Mã:",
      rented: "Đã cho thuê",
      petFriendly: "Cho phép thú cưng",
      lakeView: "Tầm nhìn hồ",
      addCompare: "So sánh căn hộ",
      removeCompare: "Bỏ so sánh",
      addProposal: "Thêm vào giỏ đề xuất",
      removeProposal: "Bỏ khỏi giỏ đề xuất",
      proposalShort: "Đề xuất",
      selectedShort: "Đã chọn",
      share: "Chia sẻ căn hộ",
      copiedLink: "Đã sao chép liên kết!",
      saveFavorite: "Lưu yêu thích",
      removeFavorite: "Bỏ lưu yêu thích",
      hanoi: "Hà Nội",
      imageAlt: (title, idx) => `${title} - ảnh ${idx + 1}`,
    },
    pdp: {
      perMonth: "/tháng",
      callNow: "Gọi ngay",
      chatZalo: "Chat Zalo",
      bookViewing: "Đặt lịch xem nhà",
      quickBookingCount: (count) => `Đặt lịch ngay (${count})`,
      copyListing: "Copy tin",
      copied: "Đã copy!",
      enFallbackNotice: "",
      zeroBrokerBadge: "Không thu phí môi giới khách thuê",
      verifiedBadge: "Đã khảo sát",
      fireSafetyBadge: "Ghi nhận PCCC cơ bản",
      overviewTitle: "Tổng quan căn hộ",
      highlightsTitle: "Điểm nổi bật",
      pricingTitle: "Giá thuê & điều kiện hợp đồng",
      pricingSubtitle:
        "Chi tiết điện, nước & dịch vụ tòa nhà được nêu rõ bên dưới và xác nhận lại trực tiếp trước khi đặt cọc.",
      baseRentLabel: "Giá thuê cơ bản / tháng",
      feesTitle: "Phí dịch vụ minh bạch",
      feeDetails: "Chi tiết",
      depositLabel: "Tiền đặt cọc",
      minLeaseLabel: "Thời hạn tối thiểu",
      consultingFeeLabel: "Phí tư vấn & dẫn xem",
      consultingFeeValue: "Miễn phí (0đ)",
      statusLabel: "Tình trạng phòng",
      areaLabel: "Diện tích",
      roomTypeLabel: "Loại phòng",
      categoryLabel: "Hạng mục",
      districtLabel: "Khu vực",
      codeLabel: "Mã căn",
      internalCodeLabel: "Mã nguồn",
      notUpdated: "Chưa cập nhật",
      negotiable: "Thỏa thuận",
      confirming: "Cần xác nhận",
      quickNavTerms: "Điều kiện thuê",
      quickNavHighlights: "Điểm nổi bật",
      quickNavOverview: "Tổng quan",
      quickNavLocation: "Vị trí",
      locationEyebrow: "Vị trí & Tiện ích quanh khu vực",
      locationTitle: (district) => `Khu vực ${district}`,
      locationRadiusNote:
        "Vị trí tương đối trong vòng tròn bán kính ~200m nhằm bảo mật địa chỉ; chuyên viên sẽ gửi định vị điểm hẹn khi xác nhận lịch xem nhà.",
      locationDistrictFallbackNote:
        "Hiển thị khu vực ước lượng theo quận để bảo mật địa chỉ; chuyên viên sẽ gửi định vị cụ thể khi xác nhận lịch xem nhà.",
      locationMapLoading: "Đang tải bản đồ khu vực...",
      locationMapFallback:
        "Bản đồ tương tác tạm thời không khả dụng — hiển thị khu vực ước lượng.",
      locationScrollHint:
        "Dùng 2 ngón tay (hoặc giữ Ctrl + cuộn) để khám phá bản đồ",
      locationApproxBadge: "Khu vực ~200m",
      locationDistrictBadge: "Khu vực quận",
      locationAriaLabel: (district) => `Bản đồ khu vực tương đối tại ${district}`,
      hanoi: "Hà Nội",
      similarHeading: "Căn hộ tương tự",
    },
  },
  en: {
    header: {
      home: "Home",
      apartments: "Apartments",
      map: "Map",
      districts: "Districts",
      guide: "Guide",
      listProperty: "List Property",
      favorites: "Saved Apartments",
      compare: "Compare Apartments",
      viewingCart: "Viewing List",
      proposalCart: "Proposal Cart",
      login: "Sign In",
      signup: "Sign Up",
      account: "My Account",
      workspace: "Workspace",
      adminWorkspace: "Admin & Sales",
      language: "Language",
      currency: "Currency",
      call: "Call",
      chatZalo: "Chat Zalo",
      supportLegal: "Support & Legal",
      about: "About Us",
      terms: "Terms of Service",
      privacy: "Privacy Policy",
      partner: "Partner With Us",
      hello: "Hello,",
      member: "Member",
      openMenu: "Open menu",
      closeMenu: "Close menu",
      pillServiced: "Serviced",
      pillCondo: "Condo",
      pillHouse: "Whole house",
      services: "Services",
      area: "Areas",
      help: "Help",
      officeFloor: "Office space",
      officeFloorDesc: "Offices & commercial space for rent",
      shortStay: "Short-stay apartments",
      shortStayDesc: "Rent by the hour, day or week",
      allProperties: "All properties",
      faqLink: "FAQ",
      search: "Search",
      categoryNav: "Property types",
      quickContact: "Quick contact",
      exploreSection: "Explore",
      tenantTools: "Your tools",
      settingsSection: "Language & Currency",
      localeCurrencyLabel: "Choose language and currency",
      listPropertyDesc: "List your apartment for free",
    },
    footer: {
      tagline:
        "Verified apartment rentals in Hanoi with real photos, transparent pricing, and 0% tenant brokerage fee.",
      hoursPrefix: "Support hours:",
      days: "(Mon – Sun)",
      districtsHeading: "Popular Districts in Hanoi",
      districtItem: (name) => `${name} Apartments`,
      allApartments: "All Apartments",
      map: "Apartment Map",
      listProperty: "List Your Property",
      supportHeading: "Support & Legal",
      about: "About Us",
      faq: "FAQ",
      privacy: "Privacy Policy",
      terms: "Terms of Service",
      partner: "Landlord & Investor Partnership",
      rights: "All rights reserved.",
    },
    filter: {
      longTerm: "Long-term",
      shortTerm: "Short-term",
      availablePrefix: "Currently",
      availableSuffixMobile: "listings in Hanoi",
      availableSuffixDesktop: "apartments available in Hanoi.",
      reset: "Reset",
      keywordLabel: "Keyword / Street",
      keywordPlaceholder: "Street, building, HR- code...",
      categoryLabel: "Property Type",
      allCategories: "All types",
      roomTypeLabel: "Layout",
      allTypes: "All layouts",
      multipleRooms: (count) => `${count} layouts`,
      priceLabel: "Monthly Rent",
      anyPrice: "Any budget",
      from: (v) => `From ${v}`,
      upTo: (v) => `Up to ${v}`,
      pricePresetsTitle: (cur) => `Popular ranges (${cur} / mo)`,
      minMillions: "Min (million VND)",
      maxMillions: "Max (million VND)",
      searchBtn: "Search",
      under: (v) => `Under ${v}`,
      over: (v) => `Over ${v}`,
    },
    card: {
      perMonth: "/mo",
      contact: "Contact",
      codePrefix: "ID:",
      rented: "Rented",
      petFriendly: "Pet friendly",
      lakeView: "Lake view",
      addCompare: "Compare apartment",
      removeCompare: "Remove from compare",
      addProposal: "Add to proposal cart",
      removeProposal: "Remove from proposal cart",
      proposalShort: "Propose",
      selectedShort: "Selected",
      share: "Share apartment",
      copiedLink: "Link copied!",
      saveFavorite: "Save to favorites",
      removeFavorite: "Remove favorite",
      hanoi: "Hanoi",
      imageAlt: (title, idx) => `${title} - photo ${idx + 1}`,
    },
    pdp: {
      perMonth: "/mo",
      callNow: "Call now",
      chatZalo: "Chat Zalo",
      bookViewing: "Book a viewing",
      quickBookingCount: (count) => `Book viewing (${count})`,
      copyListing: "Copy listing",
      copied: "Copied!",
      enFallbackNotice:
        "English description is being updated — showing Vietnamese original.",
      zeroBrokerBadge: "0% tenant brokerage fee",
      verifiedBadge: "Verified",
      fireSafetyBadge: "Basic fire safety checked",
      overviewTitle: "Apartment Overview",
      highlightsTitle: "Key Highlights",
      pricingTitle: "Rent & Lease Terms",
      pricingSubtitle:
        "Electricity, water, internet, and building service fees are listed below and reconfirmed before deposit.",
      baseRentLabel: "Base monthly rent",
      feesTitle: "Transparent Service Fees",
      feeDetails: "Details",
      depositLabel: "Security deposit",
      minLeaseLabel: "Minimum lease",
      consultingFeeLabel: "Viewing & advisory fee",
      consultingFeeValue: "Free",
      statusLabel: "Availability",
      areaLabel: "Area",
      roomTypeLabel: "Layout",
      categoryLabel: "Property type",
      districtLabel: "District",
      codeLabel: "Listing ID",
      internalCodeLabel: "Source code",
      notUpdated: "Not updated",
      negotiable: "Negotiable",
      confirming: "Confirming",
      quickNavTerms: "Lease Terms",
      quickNavHighlights: "Highlights",
      quickNavOverview: "Overview",
      quickNavLocation: "Location",
      locationEyebrow: "Location & Neighborhood",
      locationTitle: (district) => `${district} Area`,
      locationRadiusNote:
        "Approximate location within a ~200m radius for address privacy; our advisor will share the exact meeting pin upon booking confirmation.",
      locationDistrictFallbackNote:
        "Showing approximate district area for address privacy; our advisor will share the exact meeting location upon booking confirmation.",
      locationMapLoading: "Loading neighborhood map...",
      locationMapFallback:
        "Interactive map temporarily unavailable — showing approximate neighborhood.",
      locationScrollHint:
        "Use two fingers (or Ctrl + scroll) to explore the map",
      locationApproxBadge: "~200m area",
      locationDistrictBadge: "District area",
      locationAriaLabel: (district) => `Approximate neighborhood map in ${district}`,
      hanoi: "Hanoi",
      similarHeading: "Similar Apartments",
    },
  },
};
