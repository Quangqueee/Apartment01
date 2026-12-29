"use client";

import { useState, useRef, useEffect } from "react";
import { useAuth } from "@/context/auth-context";
import { db, storage } from "@/firebase";
import { doc, updateDoc } from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { checkPhoneNumber } from "@/lib/password-utils";
import {
  APARTMENT_CATEGORIES,
  HANOI_DISTRICTS,
  PRICE_RANGES,
  ROOM_TYPES,
} from "@/lib/constants";
import { buildSearchHref } from "@/lib/districts";
import { SITE } from "@/lib/site";
import {
  Camera,
  Save,
  ArrowLeft,
  User as UserIcon,
  Loader2,
  Search,
  Check,
  Landmark,
  SlidersHorizontal,
  Building2,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useRouter } from "next/navigation";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { cn } from "@/lib/utils";

const PREFERRED_AMENITY_OPTIONS = [
  "Nuôi thú cưng",
  "View hồ",
  "Ban công thoáng",
  "Full nội thất",
  "Thang máy",
  "Chỗ để xe",
  "Gần văn phòng / trường học",
  "Yên tĩnh / an ninh",
] as const;

const ROLE_LABELS: Record<string, string> = {
  director: "Tài khoản Giám đốc",
  admin: "Tài khoản Quản trị viên",
  agent: "Tài khoản CTV dẫn khách",
  collaborator: "Tài khoản Cộng tác viên",
  landlord: "Tài khoản Chủ nhà đối tác",
  user: "Tài khoản Khách hàng",
};

function toggleInList(list: string[], value: string): string[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

const INPUT_CLASS =
  "h-11 rounded-xl border-[#e4e2dc] bg-white px-3.5 text-sm font-medium text-[#141413] placeholder:text-stone-400 focus-visible:border-[#cda533] focus-visible:ring-2 focus-visible:ring-[#cda533]/25 focus-visible:ring-offset-0";

export default function ProfileEditPage() {
  const { user, userData, loading: isUserLoading } = useAuth();
  const router = useRouter();
  const [isUpdating, setIsUpdating] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    displayName: "",
    phoneNumber: "",
    preferredDistricts: [] as string[],
    preferredCategories: [] as string[],
    preferredRoomTypes: [] as string[],
    preferredBudget: "",
    preferredMoveInDate: "",
    preferredAmenities: [] as string[],
    preferenceNotes: "",
    bankName: "",
    bankAccountName: "",
    bankAccountNumber: "",
  });

  const userRole = String(userData?.role || "user").toLowerCase();
  const isStaffAccount = [
    "collaborator",
    "agent",
    "admin",
    "director",
  ].includes(userRole);
  const isLandlordAccount = userRole === "landlord";
  const isCustomerAccount = !isStaffAccount && !isLandlordAccount;

  useEffect(() => {
    if (user || userData) {
      const legacyDistricts = userData?.preferredDistrict
        ? userData.preferredDistrict
            .split(",")
            .map((d) => d.trim())
            .filter(Boolean)
        : [];
      setFormData({
        displayName: userData?.displayName || user?.displayName || "",
        phoneNumber: userData?.phoneNumber || "",
        preferredDistricts:
          Array.isArray(userData?.preferredDistricts) &&
          userData.preferredDistricts.length > 0
            ? userData.preferredDistricts
            : legacyDistricts,
        preferredCategories: Array.isArray(userData?.preferredCategories)
          ? userData.preferredCategories
          : [],
        preferredRoomTypes: Array.isArray(userData?.preferredRoomTypes)
          ? userData.preferredRoomTypes
          : [],
        preferredBudget: userData?.preferredBudget || "",
        preferredMoveInDate: userData?.preferredMoveInDate || "",
        preferredAmenities: Array.isArray(userData?.preferredAmenities)
          ? userData.preferredAmenities
          : [],
        preferenceNotes: userData?.preferenceNotes || "",
        bankName: userData?.bankName || "",
        bankAccountName: userData?.bankAccountName || "",
        bankAccountNumber: userData?.bankAccountNumber || "",
      });
    }
  }, [user, userData]);

  const displayAvatar = userData?.photoURL || user?.photoURL;

  const saveProfile = async (redirectToMatches = false) => {
    if (!user) return;

    if (formData.phoneNumber.trim()) {
      const ketQua = checkPhoneNumber(formData.phoneNumber);
      if (!ketQua.isValid) {
        toast({
          variant: "destructive",
          title: "Số điện thoại chưa hợp lệ",
          description: ketQua.errorMessage || "Vui lòng kiểm tra lại SĐT.",
        });
        return;
      }
    }

    setIsUpdating(true);
    try {
      const payload: Record<string, unknown> = {
        displayName: formData.displayName.trim(),
        phoneNumber: formData.phoneNumber.trim(),
        preferredDistrict: formData.preferredDistricts.join(", "),
        preferredDistricts: formData.preferredDistricts,
      };

      // Chỉ lưu các trường hồ sơ nhu cầu thuê nhà cho tài khoản Khách hàng
      if (isCustomerAccount) {
        payload.preferredCategories = formData.preferredCategories;
        payload.preferredRoomTypes = formData.preferredRoomTypes;
        payload.preferredBudget = formData.preferredBudget;
        payload.preferredMoveInDate = formData.preferredMoveInDate;
        payload.preferredAmenities = formData.preferredAmenities;
        payload.preferenceNotes = formData.preferenceNotes.trim();
      }

      // Chỉ lưu tài khoản ngân hàng nhận hoa hồng cho CTV / Agent / Admin / Director
      if (isStaffAccount) {
        payload.bankName = formData.bankName.trim();
        payload.bankAccountName = formData.bankAccountName.trim();
        payload.bankAccountNumber = formData.bankAccountNumber.trim();
      }

      await updateDoc(doc(db, "users", user.uid), payload);

      toast({
        title: isCustomerAccount
          ? "Đã lưu hồ sơ nhu cầu"
          : "Đã cập nhật hồ sơ thành công",
        description:
          isCustomerAccount && redirectToMatches
            ? "Đang chuyển sang danh sách căn hộ phù hợp với bạn."
            : "Thông tin tài khoản của bạn đã được lưu lại.",
      });

      if (isCustomerAccount && redirectToMatches) {
        const href = buildSearchHref({
          districts: formData.preferredDistricts,
          category: formData.preferredCategories.join(",") || undefined,
          roomType: formData.preferredRoomTypes.join(",") || undefined,
          price: formData.preferredBudget || undefined,
        });
        router.push(href);
      } else {
        router.push("/profile");
      }
    } catch {
      toast({
        variant: "destructive",
        title: "Không thể lưu hồ sơ",
        description: "Vui lòng thử lại sau giây lát.",
      });
    } finally {
      setIsUpdating(false);
    }
  };

  if (isUserLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#f8f7f4]">
        <Loader2 className="h-10 w-10 animate-spin text-[#141413]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8f7f4] font-body">
      <Header />
      <main className="mx-auto w-full max-w-5xl px-4 sm:px-6 py-8 lg:py-12">
        <button
          type="button"
          onClick={() => router.push("/profile")}
          className="mb-6 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-500 transition-colors hover:text-[#141413]"
        >
          <ArrowLeft size={15} /> Quay lại tài khoản
        </button>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* CỘT TRÁI: THẺ AVATAR + TÓM TẮT VAI TRÒ (STICKY) */}
          <aside className="lg:col-span-4 lg:sticky lg:top-[calc(var(--site-header-height)+1.25rem)]">
            <div className="rounded-3xl border border-[#e7e5e0] bg-white p-6 shadow-xs space-y-5">
              <div className="flex flex-col items-center text-center">
                <div className="relative">
                  <div className="h-28 w-28 rounded-full overflow-hidden border-4 border-white shadow-lg bg-stone-50 flex items-center justify-center ring-1 ring-[#e4e2dc]">
                    {displayAvatar ? (
                      <img
                        src={displayAvatar}
                        className="h-full w-full object-cover"
                        alt="Avatar"
                        onError={(e) => {
                          (e.target as HTMLImageElement).style.display = "none";
                        }}
                      />
                    ) : (
                      <UserIcon className="h-12 w-12 text-stone-300" />
                    )}

                    {isUpdating && (
                      <div className="absolute inset-0 bg-black/50 flex items-center justify-center z-10">
                        <Loader2 className="h-6 w-6 text-white animate-spin" />
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isUpdating}
                    aria-label="Đổi ảnh đại diện"
                    className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-[#141413] text-[#f3d684] shadow-md transition-transform hover:scale-105 active:scale-95"
                  >
                    <Camera size={16} />
                  </button>

                  <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    accept="image/*"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file || !user) return;
                      if (file.size > 10 * 1024 * 1024) {
                        toast({
                          variant: "destructive",
                          title: "Ảnh quá lớn (>10MB)",
                        });
                        return;
                      }
                      setIsUpdating(true);
                      try {
                        const storageRef = ref(
                          storage,
                          `avatars/${user.uid}/${Date.now()}`,
                        );
                        await uploadBytes(storageRef, file, {
                          contentType: file.type || "image/jpeg",
                          cacheControl: "public, max-age=31536000, immutable",
                        });
                        const url = await getDownloadURL(storageRef);
                        await updateDoc(doc(db, "users", user.uid), {
                          photoURL: url,
                        });
                        toast({ title: "Đã cập nhật ảnh đại diện" });
                      } catch {
                        toast({
                          variant: "destructive",
                          title: "Lỗi tải ảnh",
                        });
                      } finally {
                        setIsUpdating(false);
                      }
                    }}
                  />
                </div>

                <h1 className="mt-4 font-headline text-xl font-black tracking-tight text-[#141413]">
                  {isCustomerAccount
                    ? "Hồ sơ nhu cầu"
                    : isStaffAccount
                      ? "Hồ sơ chuyên viên"
                      : "Hồ sơ chủ nhà"}
                </h1>
                <span className="mt-1.5 inline-flex items-center rounded-full border border-[#cda533]/45 bg-[#f6f1e1] px-3 py-0.5 text-[11px] font-bold text-[#7c5d1f]">
                  {ROLE_LABELS[userRole] || "Tài khoản Khách hàng"}
                </span>
              </div>

              <p className="border-t border-stone-100 pt-4 text-xs leading-relaxed text-stone-500">
                {isCustomerAccount
                  ? `Thông tin nhu cầu giúp đội ngũ ${SITE.name} chọn lọc chính xác các căn hộ hợp gu, đúng ngân sách và sẵn phòng để gửi báo giá nhanh.`
                  : isStaffAccount
                    ? "Cập nhật SĐT/Zalo tư vấn (tự điền khi tạo giỏ đề xuất gửi khách) và tài khoản ngân hàng nhận hoa hồng khi chốt deal."
                    : `Cập nhật SĐT/Zalo và khu vực có căn hộ để đội ngũ ${SITE.name} liên hệ xác nhận lịch dẫn khách nhanh chóng.`}
              </p>
            </div>
          </aside>

          {/* CỘT PHẢI: FORM CHỈNH SỬA PHÂN TÁCH THEO VAI TRÒ */}
          <div className="lg:col-span-8 space-y-6 rounded-3xl border border-[#e7e5e0] bg-white p-6 sm:p-8 shadow-xs">
            {/* 1. THÔNG TIN LIÊN HỆ (CHUNG CHO MỌI VAI TRÒ) */}
            <section className="space-y-4">
              <h2 className="text-xs font-black uppercase tracking-widest text-[#9b8052]">
                1. Thông tin cơ bản
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-stone-600">
                    Họ và tên hiển thị
                  </label>
                  <Input
                    value={formData.displayName}
                    onChange={(e) =>
                      setFormData({ ...formData, displayName: e.target.value })
                    }
                    className={INPUT_CLASS}
                    placeholder="Nhập họ và tên"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-stone-600">
                    {isStaffAccount
                      ? "SĐT / Zalo tư vấn khách"
                      : isLandlordAccount
                        ? "SĐT / Zalo liên hệ chủ nhà"
                        : "Số điện thoại (Nhận báo giá Zalo)"}
                  </label>
                  <Input
                    value={formData.phoneNumber}
                    onChange={(e) =>
                      setFormData({ ...formData, phoneNumber: e.target.value })
                    }
                    className={INPUT_CLASS}
                    placeholder="09xx..."
                  />
                </div>
              </div>
            </section>

            {/* 2A. CHỈ HIỂN THỊ CHO KHÁCH HÀNG: HỒ SƠ NHU CẦU THUÊ NHÀ */}
            {isCustomerAccount && (
              <>
                <div className="h-px bg-[#efede8]" />
                <section className="space-y-5">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4 text-[#9b8052]" />
                    <h2 className="text-xs font-black uppercase tracking-widest text-[#9b8052]">
                      2. Tiêu chí tìm căn hộ của bạn
                    </h2>
                  </div>

                  {/* Hạng mục */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-stone-600">
                      Hạng mục quan tâm (chọn 1 hoặc nhiều)
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {APARTMENT_CATEGORIES.map((cat) => {
                        const active = formData.preferredCategories.includes(
                          cat.value,
                        );
                        return (
                          <button
                            key={cat.value}
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                preferredCategories: toggleInList(
                                  prev.preferredCategories,
                                  cat.value,
                                ),
                              }))
                            }
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all",
                              active
                                ? "border-[#141413] bg-[#141413] text-[#f3d684]"
                                : "border-[#e4e2dc] bg-[#faf9f5] text-stone-700 hover:border-[#cda533]",
                            )}
                          >
                            {active && <Check className="h-3.5 w-3.5" />}
                            {cat.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Khu vực ưu tiên */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-stone-600">
                      Khu vực ưu tiên thuê
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {HANOI_DISTRICTS.map((district) => {
                        const active =
                          formData.preferredDistricts.includes(district);
                        return (
                          <button
                            key={district}
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                preferredDistricts: toggleInList(
                                  prev.preferredDistricts,
                                  district,
                                ),
                              }))
                            }
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all",
                              active
                                ? "border-[#141413] bg-[#141413] text-[#f3d684]"
                                : "border-[#e4e2dc] bg-[#faf9f5] text-stone-700 hover:border-[#cda533]",
                            )}
                          >
                            {active && <Check className="h-3.5 w-3.5" />}
                            {district}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Loại phòng */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-stone-600">
                      Loại phòng mong muốn
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {ROOM_TYPES.map((rt) => {
                        const active = formData.preferredRoomTypes.includes(
                          rt.value,
                        );
                        return (
                          <button
                            key={rt.value}
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                preferredRoomTypes: toggleInList(
                                  prev.preferredRoomTypes,
                                  rt.value,
                                ),
                              }))
                            }
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all",
                              active
                                ? "border-[#141413] bg-[#141413] text-[#f3d684]"
                                : "border-[#e4e2dc] bg-[#faf9f5] text-stone-700 hover:border-[#cda533]",
                            )}
                          >
                            {active && <Check className="h-3.5 w-3.5" />}
                            {rt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Ngân sách + Ngày chuyển vào */}
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-stone-600">
                        Ngân sách dự kiến / tháng
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {PRICE_RANGES.map((range) => {
                          const active =
                            formData.preferredBudget === range.value;
                          return (
                            <button
                              key={range.value}
                              type="button"
                              onClick={() =>
                                setFormData((prev) => ({
                                  ...prev,
                                  preferredBudget: active ? "" : range.value,
                                }))
                              }
                              className={cn(
                                "rounded-full border px-3 py-1.5 text-xs font-semibold transition-all",
                                active
                                  ? "border-[#cda533] bg-[#cda533] text-[#141413]"
                                  : "border-[#e4e2dc] bg-[#faf9f5] text-stone-700 hover:border-[#cda533]",
                              )}
                            >
                              {range.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-stone-600">
                        Ngày dự kiến chuyển vào
                      </label>
                      <Input
                        type="date"
                        value={formData.preferredMoveInDate}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            preferredMoveInDate: e.target.value,
                          })
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  {/* Tiện ích ưu tiên */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-stone-600">
                      Tiện ích &amp; yêu cầu ưu tiên
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {PREFERRED_AMENITY_OPTIONS.map((amenity) => {
                        const active =
                          formData.preferredAmenities.includes(amenity);
                        return (
                          <button
                            key={amenity}
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                preferredAmenities: toggleInList(
                                  prev.preferredAmenities,
                                  amenity,
                                ),
                              }))
                            }
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all",
                              active
                                ? "border-[#cda533] bg-[#f6f1e1] text-[#7c5d1f]"
                                : "border-[#e4e2dc] bg-[#faf9f5] text-stone-700 hover:border-[#cda533]",
                            )}
                          >
                            {active && <Check className="h-3.5 w-3.5" />}
                            {amenity}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Ghi chú thêm */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-stone-600">
                      Ghi chú thêm cho tư vấn viên (tùy chọn)
                    </label>
                    <textarea
                      rows={3}
                      value={formData.preferenceNotes}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          preferenceNotes: e.target.value,
                        })
                      }
                      placeholder="VD: Cần gần Lotte Liễu Giai, tầng cao nhiều ánh sáng, nuôi 1 bé mèo, ở 1 năm..."
                      className="w-full rounded-xl border border-[#e4e2dc] bg-white p-3.5 text-sm text-[#141413] placeholder:text-stone-400 focus:border-[#cda533] focus:outline-none focus:ring-2 focus:ring-[#cda533]/25"
                    />
                  </div>
                </section>
              </>
            )}

            {/* 2B. CHỈ HIỂN THỊ CHO CTV / AGENT / ADMIN / DIRECTOR: KHU VỰC PHỤ TRÁCH + TK NGÂN HÀNG */}
            {isStaffAccount && (
              <>
                <div className="h-px bg-[#efede8]" />
                <section className="space-y-3">
                  <h2 className="text-xs font-black uppercase tracking-widest text-[#9b8052]">
                    2. Khu vực phụ trách chuyên sâu (tùy chọn)
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {HANOI_DISTRICTS.map((district) => {
                      const active =
                        formData.preferredDistricts.includes(district);
                      return (
                        <button
                          key={district}
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              preferredDistricts: toggleInList(
                                prev.preferredDistricts,
                                district,
                              ),
                            }))
                          }
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all",
                            active
                              ? "border-[#141413] bg-[#141413] text-[#f3d684]"
                              : "border-[#e4e2dc] bg-[#faf9f5] text-stone-700 hover:border-[#cda533]",
                          )}
                        >
                          {active && <Check className="h-3.5 w-3.5" />}
                          {district}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <div className="h-px bg-[#efede8]" />
                <section className="space-y-4 rounded-2xl border border-[#e4e2dc] bg-[#faf8f2] p-5">
                  <div className="flex items-center gap-2">
                    <Landmark className="h-4 w-4 text-[#141413]" />
                    <h2 className="text-xs font-black uppercase tracking-widest text-[#141413]">
                      3. Tài khoản ngân hàng nhận hoa hồng
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5 sm:col-span-2">
                      <label className="text-xs font-semibold text-stone-600">
                        Tên ngân hàng
                      </label>
                      <Input
                        value={formData.bankName}
                        onChange={(e) =>
                          setFormData({ ...formData, bankName: e.target.value })
                        }
                        className={INPUT_CLASS}
                        placeholder="VD: Vietcombank, Techcombank, MB Bank..."
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-stone-600">
                        Tên chủ tài khoản (in hoa không dấu)
                      </label>
                      <Input
                        value={formData.bankAccountName}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            bankAccountName: e.target.value.toUpperCase(),
                          })
                        }
                        className={INPUT_CLASS}
                        placeholder="VD: NGUYEN VAN A"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-stone-600">
                        Số tài khoản
                      </label>
                      <Input
                        inputMode="numeric"
                        value={formData.bankAccountNumber}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            bankAccountNumber: e.target.value.replace(
                              /[^\d\s-]/g,
                              "",
                            ),
                          })
                        }
                        className={cn(INPUT_CLASS, "font-mono font-bold")}
                        placeholder="Nhập số tài khoản"
                      />
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* 2C. CHỈ HIỂN THỊ CHO CHỦ NHÀ ĐỐI TÁC */}
            {isLandlordAccount && (
              <>
                <div className="h-px bg-[#efede8]" />
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-[#9b8052]" />
                    <h2 className="text-xs font-black uppercase tracking-widest text-[#9b8052]">
                      2. Khu vực có căn hộ cho thuê
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {HANOI_DISTRICTS.map((district) => {
                      const active =
                        formData.preferredDistricts.includes(district);
                      return (
                        <button
                          key={district}
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              preferredDistricts: toggleInList(
                                prev.preferredDistricts,
                                district,
                              ),
                            }))
                          }
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all",
                            active
                              ? "border-[#141413] bg-[#141413] text-[#f3d684]"
                              : "border-[#e4e2dc] bg-[#faf9f5] text-stone-700 hover:border-[#cda533]",
                          )}
                        >
                          {active && <Check className="h-3.5 w-3.5" />}
                          {district}
                        </button>
                      );
                    })}
                  </div>
                </section>
              </>
            )}

            {/* NÚT LƯU THEO ĐÚNG VAI TRÒ */}
            <div className="flex flex-col gap-3 border-t border-[#efede8] pt-5 sm:flex-row">
              <Button
                type="button"
                onClick={() => void saveProfile(false)}
                disabled={isUpdating}
                className="h-11 flex-1 rounded-xl bg-[#141413] text-sm font-bold text-[#f3d684] shadow-sm hover:bg-[#242422]"
              >
                {isUpdating ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Save className="mr-2 h-4 w-4" />
                )}
                {isCustomerAccount ? "Lưu hồ sơ nhu cầu" : "Lưu thay đổi"}
              </Button>
              {isCustomerAccount && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void saveProfile(true)}
                  disabled={isUpdating}
                  className="h-11 flex-1 rounded-xl border-[#cda533] bg-white text-sm font-bold text-[#141413] hover:bg-[#f6f1e1]"
                >
                  <Search className="mr-2 h-4 w-4 text-[#9b8052]" />
                  Lưu &amp; Xem căn hộ phù hợp
                </Button>
              )}
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
