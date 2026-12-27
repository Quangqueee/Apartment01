// src/lib/types.ts

export type RoomType =
  | "studio"
  | "1n1k"
  | "2n1k"
  | "3n1k"
  | "4n1k"
  | "duplex"
  | "penthouse"
  | "other";
export type ApartmentCategory =
  | "serviced_apartment"
  | "condo"
  | "whole_house"
  | "office";
export type ApartmentStatus = "available" | "rented"; // "available": Còn trống, "rented": Đã cho thuê
export type FeatureTag = "pet_friendly" | "lake_view";

// Workflow status for landlord-submitted apartments. Distinct from ApartmentStatus
// (which tracks room occupancy) — this tracks admin review of the listing itself.
export type SubmissionStatus = "pending" | "published" | "rejected";

export interface FirestoreTimestampLike {
  seconds: number;
  nanoseconds: number;
}

// Interface chuẩn hóa đóng gói toàn bộ dữ liệu AI & SEO
export interface AiContentLocaleFields {
  seoTitle?: string;
  seoDescription?: string;
  description?: string;
  highlights?: string[];
  updatedAt?: FirestoreTimestampLike | string | number | null;
}

export type SeoContentOrigin = "ai" | "manual" | "mixed";

export interface AiContent extends AiContentLocaleFields {
  en?: AiContentLocaleFields | null;
  seoSource?: SeoContentOrigin;
  manuallyEdited?: boolean;
  manuallyEditedAt?: FirestoreTimestampLike | string | number | null;
}

export type PricingSource = "manual" | "auto_seo" | "mixed";
export type FeeFieldKey = "electricity" | "water" | "serviceFee" | "wifi";

export interface ServiceFeeBreakdownItem {
  label: string;
  amount: number | null; // VND; null for non-numeric ("Miễn phí", "Giá dân", etc.)
  unit: string; // Normalized: "/người", "/phòng", "/tháng", "/xe", "/thẻ", "/lần", "/con", ""
  display: string; // e.g. "150.000đ/người", "Miễn phí"
  rawText: string; // Original snippet from SEO/details
  ambiguous?: boolean; // true when bundled across core categories (e.g. "nước + dịch vụ 200k/ng")
  sameUnitAsPrimary?: boolean;
}

export type FeeOrigin = "seo_ai" | "condo_default" | "unchanged" | "manual";

export interface FeeFieldMeta {
  amount: number | null;
  unit: string; // Normalized: "/kWh", "/m³", "/người", "/phòng", "/tháng", ""
  display: string; // Normalized display string, e.g. "4.000đ/kWh", "Miễn phí", "Giá dân"
  source: "manual" | "auto_seo";
  origin?: FeeOrigin;
  needsReview?: boolean;
  rawText?: string;
}

export interface ApartmentPricingBreakdown {
  electricity?: FeeFieldMeta;
  water?: FeeFieldMeta;
  serviceFee?: FeeFieldMeta & {
    breakdown: ServiceFeeBreakdownItem[];
    otherUnitCount: number;
  };
  wifi?: FeeFieldMeta;
  reviewReasons?: string[];
}

export type ApartmentGeoPrecision =
  | "exact"
  | "sub_alley"
  | "alley"
  | "street"
  | "district";

export interface PublicApartmentGeo {
  lat: number;
  lng: number;
  publicOffsetApplied: true;
}

export interface ApartmentGeo {
  lat: number;
  lng: number;
  precision?: ApartmentGeoPrecision;
  source?: "manual" | "internal_inherit" | "goong" | "geoapify" | string;
  updatedAt?: string;
  queryUsed?: string;
  geocodedAt?: string;
  confidence?: number;
  matchedDistrict?: string;
  publicOffsetApplied?: boolean;
}

export interface ApartmentSyncMeta {
  originType: "local" | "partner";
  originSiteId: string;
  originApartmentId: string;
  inboxId?: string;
  syncedAt?: string;
}

export interface Apartment {
  id: string;
  title: string;
  sourceCode: string; // For admin use
  publicNumber?: number; // Stable public listing sequence, assigned by server
  category?: ApartmentCategory; // Hạng mục: CHDV, Chung cư, Nhà nguyên căn, Sàn văn phòng
  roomType: RoomType;
  area: number; // in m²
  district: string;
  price: number; // in millions VND
  details: string;

  listingSummary?: string;
  address: string; // For admin use
  landlordPhoneNumber: string; // Legacy field name: display contact only, never actual landlord phone.
  inventorySheetUrl?: string; // URL bảng hàng nội bộ (chỉ admin/director/agent; lưu tại private/contact)
  commission?: number | string;
  isFavorited?: boolean;
  imageUrls: string[];
  videoUrl?: string; // URL video tour (tùy chọn)
  floorPlanUrl?: string; // URL ảnh mặt bằng (tùy chọn)
  searchKeywords?: string[]; // Dùng để Firebase tìm kiếm

  status?: ApartmentStatus;
  tags?: FeatureTag[];
  isFeatured?: boolean;
  isPushRequested?: boolean;

  // Landlord submission workflow fields
  submissionStatus?: SubmissionStatus;
  ownerAdminId?: string;
  landlordId?: string; // UID của chủ nhà đã đăng thông tin căn hộ này
  adminNotes?: string; // Phản hồi từ quản trị viên, hiển thị cho chủ nhà khi bị từ chối hoặc chỉnh sửa
  design?: string; // Thiết kế
  serviceFees?: string; // Phí dịch vụ
  electricityFee?: string;
  waterFee?: string;
  internetFee?: string; // Chi phí mạng / Wifi
  pricingSource?: PricingSource;
  needsReview?: boolean;
  pricingBreakdown?: ApartmentPricingBreakdown | null;
  deposit?: string;
  minimumLease?: string;
  availabilityCheckedAt?: string; // yyyy-MM-dd, confirmed by staff
  expectedAvailableDate?: string; // yyyy-MM-dd, projected vacancy date
  manualUnconfirmed?: boolean; // true when Admin/Director manually marks "Cần xác nhận"
  contactPhone?: string; // Landlord-facing contact phone (distinct from admin-only landlordPhoneNumber)

  // SỬA: Ép kiểu chặt chẽ toàn bộ nội dung SEO/AI vào object này
  aiContent?: AiContent | null;
  syncMeta?: ApartmentSyncMeta | null;
  geo?: ApartmentGeo | null;

  createdAt: {
    seconds: number;
    nanoseconds: number;
  };
  updatedAt: {
    seconds: number;
    nanoseconds: number;
  };
}

// Represents a document in the /users/{userId} collection
export interface UserProfile {
  id: string;
  ownerAdminId?: string;
  email: string;
  displayName?: string;
  phoneNumber?: string;
  address?: string;

  // Quyền của người dùng
  role?: "user" | "collaborator" | "landlord" | "admin" | string;

  // Các trường phục vụ quy trình đăng ký và duyệt Chủ nhà (Landlord Workflow)
  landlordApprovalStatus?: "pending" | "approved" | "rejected";
  landlordRejectionReason?: string;
  landlordRequestData?: {
    displayName: string;
    phoneNumber: string;
    district: string;
    message?: string;
  };
  landlordRequestSubmittedAt?: FirestoreTimestampLike | string | number | null;

  createdAt: {
    seconds: number;
    nanoseconds: number;
  };
}

// Bí danh UserData ánh xạ từ UserProfile
export type UserData = UserProfile;

// ===============================================================
// Căn hộ NGẮN HẠN (short-term) — collection `short_term_apartments`
// Tách hoàn toàn khỏi `apartments` (dài hạn) để không ảnh hưởng
// luồng cũ. Giá tính theo ĐÊM, đơn vị VND (không phải triệu).
// ===============================================================

export interface ShortTermApartment {
  id: string;
  title: string;
  sourceCode: string; // For admin use
  roomType: RoomType;
  area: number; // m²
  district: string;
  nightlyPrice: number; // VND / đêm
  hourlyPrice?: number; // VND / giờ; bỏ trống nếu không nhận khách theo giờ
  weeklyPrice?: number; // VND / 7 đêm; bỏ trống nếu tính theo giá đêm
  minHours?: number;
  buildingName?: string;
  unitCode?: string;
  operationModel?: "self" | "partner";
  distributionChannels?: string[];
  minNights: number; // số đêm tối thiểu
  maxGuests: number; // số khách tối đa
  checkInTime: string; // "14:00"
  checkOutTime: string; // "12:00"
  amenities: string[]; // danh sách tiện nghi
  blockedDates: string[]; // ngày admin/chủ nhà chặn tay, dạng "YYYY-MM-DD"
  details: string;
  address: string; // For admin use
  landlordPhoneNumber?: string; // Legacy field name: display contact only.
  contactPhone?: string; // SĐT liên hệ landlord tự khai
  imageUrls: string[];
  searchKeywords?: string[];
  status?: ApartmentStatus;
  submissionStatus?: SubmissionStatus;
  ownerAdminId?: string;
  landlordId?: string;
  adminNotes?: string;
  aiContent?: AiContent | null;
  createdAt: {
    seconds: number;
    nanoseconds: number;
  };
  updatedAt: {
    seconds: number;
    nanoseconds: number;
  };
}

// Trạng thái đơn đặt phòng ngắn hạn — collection `stay_bookings`
// pending → (admin duyệt) confirmed → completed
// Nhánh phụ: rejected (admin từ chối), cancelled (khách hủy)
// awaiting_payment / expired: trạng thái cũ (khi còn cổng thanh toán), không tạo mới
export type StayBookingStatus =
  | "pending"
  | "awaiting_payment"
  | "confirmed"
  | "completed"
  | "rejected"
  | "cancelled"
  | "expired";

export interface StayBooking {
  id: string;
  apartmentId: string;
  apartmentTitle?: string;
  apartmentCode?: string;
  userId: string;
  guestName: string;
  guestPhone: string;
  checkIn: string; // "YYYY-MM-DD"
  checkOut: string; // "YYYY-MM-DD" (ngày trả phòng, không tính là đêm ở)
  nights: number;
  stayType?: "hourly" | "nightly";
  hours?: number;
  checkInAt?: string; // giờ địa phương, YYYY-MM-DDTHH:mm
  checkOutAt?: string;
  ctvId?: string;
  ctvName?: string;
  commissionSnapshot?: string;
  rateLabel?: string;
  guestsCount: number;
  nightlyPrice: number; // VND, chốt tại thời điểm đặt
  totalAmount: number; // VND = nights × nightlyPrice (ước tính, môi giới — chưa thu online)
  status: StayBookingStatus;
  notes?: string;
  adminNotes?: string;
  createdAt: {
    seconds: number;
    nanoseconds: number;
  };
  updatedAt: {
    seconds: number;
    nanoseconds: number;
  };
}

export type UploadedImage = {
  file: File;
  preview: string;
};

// Represents a document in the /users/{userId}/favorites subcollection
export interface Favorite {
  id: string; // This will be the apartmentId
  addedAt: {
    seconds: number;
    nanoseconds: number;
  };
}
export interface LandlordApartmentInput {
  category?: ApartmentCategory;
  title: string;
  roomType: RoomType;
  district: string;
  area: number;
  price: number;
  details: string;
  commission?: string;
  contactPhone: string;
  status: ApartmentStatus;
  imageUrls: string[];

  // ĐỒNG BỘ LUỒNG DỮ LIỆU: Bắt buộc khai báo để TS không ném lỗi
  aiContent?: AiContent | null;
}

export type MapPinStatusTone = "available" | "upcoming" | "rented" | "unconfirmed";

export interface MapApartmentPin {
  id: string;
  slug: string | null;
  lat: number;
  lng: number;
  price: number;
  district: string;
  roomType: string;
  category: string;
  status: string;
  area: number;
  address: string;
  sourceCode: string;
  commission?: number | string | null;
  publicCode: string;
  thumbnail: string;
  updatedAt: number;
  availabilityCheckedAt?: string;
  expectedAvailableDate?: string;
  manualUnconfirmed?: boolean;
  createdAt?: number;
  statusLabel?: string;
  statusTone?: MapPinStatusTone;
}
