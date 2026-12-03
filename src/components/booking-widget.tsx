"use client";

import { useState, useEffect, useRef } from "react";
import { useAuth } from "@/context/auth-context";
import { db } from "@/firebase";
import {
  collection,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Heart, Phone, Loader2, UserPlus, Users, Search } from "lucide-react";
import { cn, formatPrice } from "@/lib/utils";
import { Apartment } from "@/lib/types";
import { canViewInternalSourceCode, getDisplaySourceCode, getReadableListingCode } from "@/lib/source-code";
import { localViewingNow, validViewingPhone, validateViewingSlots, type ViewingSlot } from "@/lib/viewing-booking";

// Helper function to remove Vietnamese tone marks
const removeVietnameseTones = (str: string = "") => {
  if (!str) return "";
  return str
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")      // Bổ sung xử lý chữ đ
    .replace(/Đ/g, "D")      // Bổ sung xử lý chữ Đ
    .toLowerCase()
    .trim();
};

interface BookingWidgetProps {
  apartment: Apartment;
  isFavorited: boolean;
  onFavoriteToggle: (e?: React.MouseEvent) => void;
  isFavLoading: boolean;
  statusHeader: string;
  statusLabel: string;
  statusTextColor: string;
  statusDotColor: string;
  hideMobileBar?: boolean;
}

export default function BookingWidget({
  apartment,
  isFavorited,
  onFavoriteToggle,
  isFavLoading,
  statusHeader,
  statusLabel,
  statusTextColor,
  statusDotColor,
  hideMobileBar = false,
}: BookingWidgetProps) {
  const { user, userData } = useAuth();
  const { toast } = useToast();

  const [isOpen, setIsOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const requestIdRef = useRef<string | null>(null);

  const [ctvList, setCtvList] = useState<any[]>([]);
  const [ctvSearchTerm, setCtvSearchTerm] = useState("");
  const [isCtvDropdownOpen, setIsCtvDropdownOpen] = useState(false);

  const [formData, setFormData] = useState({
    name: userData?.displayName || "",
    phone: userData?.phoneNumber || "",
    clientName: "",
    clientPhone: "",
    bookingDate: "",
    bookingTime: "",
    budget: "",
    notes: "",
    consultationPrice: "",
    adminBookingType: "external",
    ctvId: "",
    ctvName: "",
    ctvPhone: "",
    viewingMode: "in_person" as "in_person" | "video",
    contactChannel: "zalo" as "zalo" | "phone" | "whatsapp" | "email",
    contactEmail: "",
    moveInDate: "",
    extraSlots: [] as ViewingSlot[],
    clientConsent: false,
  });

  const role = userData?.role;
  const isCollaborator = role === "collaborator" || (role === "admin" || role === "director");

  const isCtvSelectedFromList = !!(
    formData.ctvId && formData.ctvId !== "manual_entry"
  );

  useEffect(() => {
    let cancelled = false;
    setCtvList([]);
    if ((role === "admin" || role === "director")) {
      const fetchCTVs = async () => {
        try {
        const q = query(
          collection(db, "users"),
          where("role", "==", "collaborator"),
          ...(userData?.role === "director" ? [] : [where("ownerAdminId", "==", user?.uid || "")]),
        );
        const snap = await getDocs(q);
        const ctvs = snap.docs.map((doc) => ({ uid: doc.id, ...doc.data() }));
        if (!cancelled) setCtvList(ctvs);
        } catch { if (!cancelled) { setCtvList([]); toast({ variant: "destructive", title: "Không thể tải danh sách CTV trong phạm vi của bạn" }); } }
      };
      fetchCTVs();
    }
    return () => { cancelled = true; };
  }, [role, user?.uid]);

  const normalizedCtvSearchTerm = removeVietnameseTones(ctvSearchTerm);
  const filteredCtvs = ctvList.filter(
    (c) =>
      removeVietnameseTones(c.displayName).includes(normalizedCtvSearchTerm) ||
      (c.phoneNumber || "").includes(ctvSearchTerm),
  );

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >,
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => {
      let newCtvId = prev.ctvId;
      if (
        (name === "ctvName" || name === "ctvPhone") &&
        prev.ctvId &&
        prev.ctvId !== "manual_entry"
      ) {
        newCtvId = "manual_entry";
      }
      return { ...prev, [name]: value, ctvId: newCtvId };
    });
  };

  const handleSelectCtv = (ctv: any) => {
    setFormData((prev) => ({
      ...prev,
      ctvId: ctv.uid,
      ctvName: ctv.displayName || "",
      ctvPhone: ctv.phoneNumber || "",
    }));
    setCtvSearchTerm(`${ctv.displayName} - ${ctv.phoneNumber}`);
    setIsCtvDropdownOpen(false);
  };

  const handleClearSelectedCtv = () => {
    setFormData((prev) => ({ ...prev, ctvId: "", ctvName: "", ctvPhone: "" }));
    setCtvSearchTerm("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const slots = [{ date: formData.bookingDate, time: formData.bookingTime }, ...formData.extraSlots];
    const slotError = validateViewingSlots(slots);
    const phone = useCtvFields ? formData.clientPhone : formData.phone;
    if (slotError || !validViewingPhone(phone) || (formData.contactChannel === "email" && !formData.contactEmail) ||
      (role === "collaborator" && !formData.clientConsent)) {
      toast({ variant: "destructive", title: slotError || "Kiểm tra lại thông tin liên hệ và xác nhận của khách." });
      return;
    }
    setIsSubmitting(true);

    try {
      const requestId = requestIdRef.current || crypto.randomUUID();
      requestIdRef.current = requestId;
      const response = await fetch("/api/viewing-bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {}) },
        body: JSON.stringify({
          requestId, apartmentId: apartment.id,
          name: useCtvFields ? formData.clientName : formData.name,
          phone, budget: formData.budget, notes: formData.notes,
          quotedPrice: formData.consultationPrice,
          viewingMode: formData.viewingMode, contactChannel: formData.contactChannel,
          contactEmail: formData.contactEmail, moveInDate: formData.moveInDate,
          slots, adminBookingType: formData.adminBookingType,
          ctvId: formData.ctvId, ctvName: formData.ctvName, ctvPhone: formData.ctvPhone,
          clientConsent: formData.clientConsent,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Không thể gửi yêu cầu.");

      toast({
        title: isAdminRole ? "Đã tạo lịch trong hệ thống" : "Đã nhận yêu cầu xem nhà",
        description: isAdminRole
          ? "Yêu cầu đã được lưu. Bạn có thể xem và chốt lịch trong mục Lịch hẹn."
          : "Yêu cầu đã được ghi nhận. Nhân viên sẽ liên hệ xác nhận ngày giờ.",
        className: "bg-green-50 text-green-900 border-green-200",
      });
      requestIdRef.current = null;
      setIsOpen(false);
      setCtvSearchTerm("");
      setFormData({
        ...formData,
        clientName: "",
        clientPhone: "",
        bookingDate: "",
        bookingTime: "",
        notes: "",
        budget: "",
        consultationPrice: "",
        ctvId: "",
        ctvName: "",
        ctvPhone: "",
        contactEmail: "",
        moveInDate: "",
        extraSlots: [],
        clientConsent: false,
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Chưa xác nhận được yêu cầu",
        description: error instanceof Error ? error.message : "Vui lòng thử lại. Hệ thống sẽ tránh tạo yêu cầu trùng.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const getButtonText = () => {
    if ((role === "admin" || role === "director")) return "Thêm lịch cho căn này";
    if (isCollaborator) return "Gửi yêu cầu dẫn khách";
    return "Yêu cầu xem nhà";
  };

  const getMobileButtonText = () => {
    if ((role === "admin" || role === "director")) return "Thêm lịch";
    if (isCollaborator) return "Yêu cầu dẫn khách";
    return "Yêu cầu xem nhà";
  };

  const formattedPrice =
    typeof apartment.price === "number"
      ? `₫${(apartment.price * 1000000).toLocaleString("vi-VN")}`
      : formatPrice(apartment.price);

  const isAdminRole = (role === "admin" || role === "director");
  const useCtvFields = role === "collaborator" || isAdminRole;
  const showCommission = role === "collaborator" || (isAdminRole && formData.adminBookingType === "ctv");

  const inputClass =
    "w-full border border-[#e2e2e2] rounded-lg px-3 py-2.5 text-base outline-none focus:border-[#cda533] focus:ring-1 focus:ring-[#cda533]";
  const labelClass = "text-sm font-semibold text-[#222222]";

  const renderLeadFields = () => (
    <>
      {useCtvFields ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className={labelClass}>
                Tên khách <span className="text-red-500">*</span>
              </label>
              <input
                required
                type="text"
                maxLength={80}
                name="clientName"
                value={formData.clientName}
                onChange={handleChange}
                className={inputClass}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className={labelClass}>
                SĐT khách <span className="text-red-500">*</span>
              </label>
              <input
                required
                type="tel"
                maxLength={24}
                name="clientPhone"
                value={formData.clientPhone}
                onChange={handleChange}
                className={inputClass}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label className={labelClass}>Mã căn</label>
              <input
                type="text"
                value={canViewInternalSourceCode(role)
                  ? getDisplaySourceCode(apartment.sourceCode, role, apartment.id, apartment.publicNumber)
                  : getReadableListingCode(getDisplaySourceCode(apartment.sourceCode, role, apartment.id, apartment.publicNumber))}
                readOnly
                className={`${inputClass} bg-gray-50 text-gray-500`}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className={labelClass}>Ngân sách</label>
              <input
                type="text"
                name="budget"
                maxLength={200}
                value={formData.budget}
                onChange={handleChange}
                placeholder="VD: 5-7tr"
                className={inputClass}
              />
            </div>
          </div>
          {showCommission && <div className="rounded-lg bg-gray-50 p-3 text-sm space-y-1">
            <p>Giá thuê đăng: <strong>{formattedPrice}/tháng</strong></p>
            <p>Hoa hồng CTV dự kiến: <strong>{apartment.commission ? String(apartment.commission) : "Liên hệ Admin"}</strong></p>
            <p className="text-xs text-gray-500">Hoa hồng chỉ được chốt khi hoàn tất giao dịch và đối soát.</p>
          </div>}
          <div className="flex flex-col gap-1.5">
            <label className={labelClass}>Giá báo khách (nếu khác giá đăng)</label>
            <input
              type="text"
              name="consultationPrice"
              maxLength={100}
              value={formData.consultationPrice}
              onChange={handleChange}
              placeholder="Giá báo khách..."
              className={inputClass}
            />
          </div>
          {role === "collaborator" && <label className="flex items-start gap-2 text-sm text-gray-700"><input type="checkbox" checked={formData.clientConsent} onChange={e => setFormData(prev => ({ ...prev, clientConsent: e.target.checked }))} required />Khách đã đồng ý để tôi gửi thông tin liên hệ cho Hanoi Residences.</label>}
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <label className={labelClass}>
              Họ và tên <span className="text-red-500">*</span>
            </label>
            <input
              required
              type="text"
                maxLength={80}
              name="name"
              value={formData.name}
              onChange={handleChange}
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className={labelClass}>
              Số điện thoại <span className="text-red-500">*</span>
            </label>
            <input
              required
              type="tel"
                maxLength={24}
              name="phone"
              value={formData.phone}
              onChange={handleChange}
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className={labelClass}>Ngân sách</label>
            <input
              type="text"
              name="budget"
                maxLength={200}
              value={formData.budget}
              onChange={handleChange}
              placeholder="VD: 5-7 triệu"
              className={inputClass}
            />
          </div>
        </>
      )}

      <div className="space-y-2">
        <p className={labelClass}>Hình thức xem nhà</p>
        <div className="flex gap-4 text-sm">
          <label><input type="radio" name="viewingMode" value="in_person" checked={formData.viewingMode === "in_person"} onChange={handleChange} /> Xem trực tiếp</label>
          <label><input type="radio" name="viewingMode" value="video" checked={formData.viewingMode === "video"} onChange={handleChange} /> Xem qua video</label>
        </div>
      </div>
      <div className="space-y-2">
        <p className={labelClass}>Thời gian đề xuất <span className="text-red-500">*</span></p>
        <p className="text-xs text-gray-500">Chọn tối đa 3 phương án. Để trống giờ nếu linh hoạt (trừ hôm nay). Nhân viên sẽ liên hệ chốt một giờ cụ thể trong khung 08:00–22:00, hẹn trước ít nhất 2 giờ.</p>
        {[{ date: formData.bookingDate, time: formData.bookingTime }, ...formData.extraSlots].map((slot, index) => (
          <div className="grid grid-cols-2 gap-2" key={index}>
            <input aria-label={`Ngày xem phương án ${index + 1}`} required type="date" min={localViewingNow().slice(0, 10)} value={slot.date} onChange={e => index === 0 ? setFormData(prev => ({ ...prev, bookingDate: e.target.value })) : setFormData(prev => ({ ...prev, extraSlots: prev.extraSlots.map((s, i) => i === index - 1 ? { ...s, date: e.target.value } : s) }))} className={`${inputClass} min-w-0`} />
            <input aria-label={`Giờ xem phương án ${index + 1}`} type="time" min="08:00" max="22:00" value={slot.time} onChange={e => index === 0 ? setFormData(prev => ({ ...prev, bookingTime: e.target.value })) : setFormData(prev => ({ ...prev, extraSlots: prev.extraSlots.map((s, i) => i === index - 1 ? { ...s, time: e.target.value } : s) }))} className={`${inputClass} min-w-0`} />
            {index > 0 && <button className="col-span-2 justify-self-end text-xs text-red-600" type="button" aria-label={`Xóa phương án ${index + 1}`} onClick={() => setFormData(prev => ({ ...prev, extraSlots: prev.extraSlots.filter((_, i) => i !== index - 1) }))}>Xóa phương án này</button>}
          </div>
        ))}
        {formData.extraSlots.length < 2 && <button type="button" className="text-sm font-semibold text-[#cda533]" onClick={() => setFormData(prev => ({ ...prev, extraSlots: [...prev.extraSlots, { date: "", time: "" }] }))}>+ Thêm thời gian khác</button>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className={labelClass}>{useCtvFields ? "Liên hệ với khách qua" : "Liên hệ qua"}
          <select name="contactChannel" value={formData.contactChannel} onChange={handleChange} className={inputClass}>
            <option value="zalo">Zalo</option><option value="phone">Điện thoại</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option>
          </select>
        </label>
        <label className={labelClass}>Dự kiến chuyển vào
          <input type="date" name="moveInDate" min={formData.bookingDate || localViewingNow().slice(0, 10)} value={formData.moveInDate} onChange={handleChange} className={inputClass} />
        </label>
      </div>
      {formData.contactChannel === "email" && <label className={labelClass}>Email liên hệ <span className="text-red-500">*</span><input type="email" required maxLength={120} name="contactEmail" value={formData.contactEmail} onChange={handleChange} className={inputClass} /></label>}

      <div className="flex flex-col gap-1.5">
        <label className={labelClass}>Lưu ý thêm</label>
        <textarea
          name="notes"
          maxLength={2000}
          value={formData.notes}
          onChange={handleChange}
          placeholder="Khu vực cần tìm, ngày cần chuyển, có xe điện, có nuôi pet..."
          className={`${inputClass} resize-none h-20`}
        />
      </div>
    </>
  );

  return (
    <>
      <div className="hidden lg:block sticky top-[calc(var(--site-header-height)+0.75rem)]">
        {isAdminRole ? (
          <div className="rounded-[2.5rem] bg-white p-8 shadow-[0_20px_50px_rgba(0,0,0,0.08)] border border-gray-100 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-40 h-40 bg-primary/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/3 pointer-events-none"></div>
            <div className="relative z-10 space-y-6">
              <div className="bg-gray-50 rounded-2xl p-5 border border-gray-100/50">
                <div className="flex items-center justify-between border-b border-gray-200 pb-4 mb-4">
                  <span className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-500">
                    {statusHeader}
                  </span>
                  <span
                    className={`flex items-center gap-2 ${statusTextColor} text-xs font-bold uppercase tracking-wide`}
                  >
                    <span className="relative flex h-2.5 w-2.5">
                      <span
                        className={`animate-ping absolute inline-flex h-full w-full rounded-full ${statusDotColor} opacity-40`}
                      ></span>
                      <span
                        className={`relative inline-flex rounded-full h-2.5 w-2.5 ${statusDotColor}`}
                      ></span>
                    </span>
                    {statusLabel}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-500">
                    Hotline 24/7
                  </span>
                  <span className="font-mono text-xl font-bold text-gray-900 tracking-wide">
                    081.2442.111
                  </span>
                </div>
              </div>
              <div className="space-y-3 pt-2">
                <button
                  onClick={() => setIsOpen(true)}
                  className="flex items-center justify-center w-full py-4 rounded-2xl bg-gradient-to-r from-[#FF385C] to-[#D70466] text-white font-bold uppercase tracking-widest hover:shadow-[0_10px_25px_rgba(215,4,102,0.35)] hover:scale-[1.01] transition-all duration-300 gap-2 shadow-lg"
                >
                  <Phone className="h-5 w-5 fill-current" /> {getButtonText()}
                </button>
                <button
                  onClick={onFavoriteToggle}
                  disabled={isFavLoading}
                  className={cn(
                    "hidden lg:flex items-center justify-center w-full py-4 rounded-2xl border-2 font-bold uppercase tracking-widest transition-all group gap-2 text-xs",
                    isFavorited
                      ? "border-red-200 bg-red-50 text-red-500 hover:bg-red-100 hover:border-red-300"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50 hover:border-primary hover:text-primary",
                  )}
                >
                  <Heart
                    className={cn(
                      "h-5 w-5 transition-transform group-hover:scale-110",
                      isFavorited && "fill-current",
                    )}
                  />
                  {isFavorited ? "Đã lưu tin" : "Lưu tin này"}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-white p-5 shadow-[0_6px_20px_rgba(0,0,0,0.08)] border border-[#e2e2e2] max-h-[calc(100vh-8rem)] overflow-y-auto overflow-x-hidden">
            <div className="mb-4 pb-4 border-b border-[#e2e2e2]">
              <p className="text-sm font-semibold text-[#222222]">
                Hanoi Residences
              </p>
              <p className="text-xs text-[#757575]">
                Tư vấn căn hộ · Phản hồi trong ngày
              </p>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              {renderLeadFields()}

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-11 mt-1 rounded-xl bg-gradient-to-r from-[#FF385C] to-[#D70466] hover:from-[#E31C5F] hover:to-[#BD0458] text-white font-bold shadow-[0_8px_20px_rgba(215,4,102,0.28)]"
              >
                {isSubmitting ? (
                  <Loader2 className="animate-spin h-5 w-5" />
                ) : (
                  getButtonText()
                )}
              </Button>

              <a
                href="tel:0812442111"
                className="flex items-center justify-center w-full h-11 rounded-xl border border-[#222222] text-[#222222] font-semibold text-sm hover:bg-gray-50 transition-colors gap-2"
              >
                <Phone className="h-4 w-4" />
                Gọi 081.2442.111
              </a>

              <button
                type="button"
                onClick={onFavoriteToggle}
                disabled={isFavLoading}
                className={cn(
                  "flex items-center justify-center w-full gap-1.5 py-1 text-sm font-semibold underline underline-offset-2 transition-colors",
                  isFavorited
                    ? "text-red-500"
                    : "text-[#222222] hover:text-[#cda533]",
                )}
              >
                <Heart
                  className={cn(
                    "h-4 w-4",
                    isFavorited && "fill-current",
                  )}
                />
                {isFavorited ? "Đã lưu tin" : "Lưu tin này"}
              </button>
            </form>
          </div>
        )}
      </div>

      <div
        className={cn(
          "listing-sticky-cta lg:hidden fixed left-0 right-0 z-30 bg-white border-t border-[#e2e2e2] px-5 py-3 flex items-center gap-3 overflow-x-hidden",
          hideMobileBar && "hidden",
        )}
      >
        <div className="flex-1 min-w-0" aria-label={`Giá thuê ${formattedPrice} mỗi tháng`}>
          <div className="flex items-baseline gap-1">
            <p className="font-bold text-[18px] leading-7 tracking-[-0.08px] text-[#a3832e] whitespace-nowrap">
              {typeof apartment.price === "number" ? `${apartment.price.toLocaleString("vi-VN", { maximumFractionDigits: 3 })} triệu` : formattedPrice}
            </p>
            <p className="font-normal text-[12px] leading-5 text-[#757575] shrink-0">
              /tháng
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="shrink-0 min-w-[148px] bg-gradient-to-r from-[#FF385C] to-[#D70466] hover:from-[#E31C5F] hover:to-[#BD0458] active:scale-[0.98] text-white font-bold text-[15px] leading-5 px-4 py-3.5 rounded-xl shadow-[0_8px_20px_rgba(215,4,102,0.35)] transition-all"
        >
          {getMobileButtonText()}
        </button>
      </div>

      <Dialog
        open={isOpen}
        onOpenChange={(open) => {
          setIsOpen(open);
          if (!open) {
            setCtvSearchTerm("");
            setIsCtvDropdownOpen(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-[450px] rounded-2xl bg-white max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">
              {getButtonText()}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4 mt-2">
            {(role === "admin" || role === "director") && (
              <div className="flex bg-gray-100 p-1 rounded-xl mb-2">
                <button
                  type="button"
                  onClick={() =>
                    setFormData({ ...formData, adminBookingType: "external" })
                  }
                  className={`flex-1 py-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all ${formData.adminBookingType === "external" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
                >
                  <UserPlus className="h-3.5 w-3.5" /> Khách cá nhân (Private)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setFormData({ ...formData, adminBookingType: "ctv" })
                  }
                  className={`flex-1 py-2 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all ${formData.adminBookingType === "ctv" ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-700"}`}
                >
                  <Users className="h-3.5 w-3.5" /> Khách CTV (Shared)
                </button>
              </div>
            )}

            {(role === "admin" || role === "director") && formData.adminBookingType === "ctv" && (
              <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 space-y-3 animate-in slide-in-from-top-2">
                <div className="space-y-1.5 relative">
                  <label className="text-xs font-bold text-blue-800">
                    Tìm & chọn CTV trong hệ thống
                  </label>
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-blue-400" />
                    <input
                      type="text"
                      placeholder="Gõ tên hoặc SĐT để tìm..."
                      value={ctvSearchTerm}
                      onChange={(e) => {
                        setCtvSearchTerm(e.target.value);
                        setIsCtvDropdownOpen(true);
                      }}
                      onFocus={() => setIsCtvDropdownOpen(true)}
                      className="w-full pl-9 pr-3 py-2.5 border border-blue-200 rounded-lg text-sm outline-none bg-white focus:border-blue-400 shadow-sm transition-all"
                    />

                    {isCtvDropdownOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-40"
                          onClick={() => setIsCtvDropdownOpen(false)}
                        ></div>
                        <div className="absolute z-50 w-full mt-1.5 bg-white border border-gray-100 rounded-xl shadow-[0_10px_40px_rgba(0,0,0,0.08)] max-h-48 overflow-y-auto divide-y divide-gray-50">
                          {filteredCtvs.length > 0 ? (
                            filteredCtvs.map((c) => (
                              <div
                                key={c.uid}
                                onClick={() => handleSelectCtv(c)}
                                className="px-4 py-2.5 hover:bg-blue-50/80 cursor-pointer flex flex-col transition-colors"
                              >
                                <span className="font-bold text-gray-900 text-sm">
                                  {c.displayName}
                                </span>
                                <span className="text-gray-500 text-xs">
                                  {c.phoneNumber}
                                </span>
                              </div>
                            ))
                          ) : (
                            <div className="px-4 py-4 text-sm text-gray-400 text-center italic">
                              Không tìm thấy CTV nào.
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1 border-t border-blue-100/50 relative">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-600">
                      Tên CTV <span className="text-red-500">*</span>
                    </label>
                    <input
                      required={formData.adminBookingType === "ctv"}
                      type="text"
                      name="ctvName"
                      value={formData.ctvName}
                      onChange={handleChange}
                      readOnly={isCtvSelectedFromList}
                      className={`w-full border rounded-md p-2 text-sm outline-none ${isCtvSelectedFromList ? "bg-gray-100 text-gray-500 border-gray-200" : "bg-white/60 focus:border-blue-400"}`}
                      placeholder="Tên CTV..."
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-gray-600">
                      SĐT CTV
                    </label>
                    <input
                      type="text"
                      name="ctvPhone"
                      value={formData.ctvPhone}
                      onChange={handleChange}
                      readOnly={isCtvSelectedFromList}
                      className={`w-full border rounded-md p-2 text-sm outline-none ${isCtvSelectedFromList ? "bg-gray-100 text-gray-500 border-gray-200" : "bg-white/60 focus:border-blue-400"}`}
                      placeholder="SĐT CTV..."
                    />
                  </div>
                  {isCtvSelectedFromList && (
                    <div className="col-span-2 text-right">
                      <button
                        type="button"
                        onClick={handleClearSelectedCtv}
                        className="text-xs font-bold text-red-500 hover:text-red-700 underline"
                      >
                        Huỷ chọn CTV này (Nhập tay)
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {renderLeadFields()}

            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-[#cda533] hover:bg-[#b88e22] text-white font-bold h-11 mt-2 rounded-xl transition-colors"
            >
              {isSubmitting ? (
                <Loader2 className="animate-spin h-5 w-5" />
              ) : (
                isAdminRole ? "Tạo yêu cầu trong hệ thống" : "Gửi yêu cầu xem nhà"
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
