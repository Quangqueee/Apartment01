"use client";

import { useAuth as useAppAuth } from "@/context/auth-context";
import { Loader2, Home, ListChecks } from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";
import Link from "next/link";
import ApartmentForm from "@/components/apartment-form";
import ShortTermForm from "@/components/short-term-form";
import { useSearchParams } from "next/navigation";
import { useEffect, useState, Suspense } from "react";
import { getApartmentById } from "@/lib/data-client";
import { getShortTermApartmentByIdClient } from "@/lib/short-term-data-client";
import { Apartment, ShortTermApartment } from "@/lib/types";
import { cn } from "@/lib/utils";
import { SHORT_TERM_PUBLIC_ACCESS } from "@/lib/constants";

// Tách Component con để sử dụng useSearchParams an toàn trong Suspense
function SubmitApartmentContent() {
  const { user, userData, loading } = useAppAuth();
  const searchParams = useSearchParams();
  const editId = searchParams.get("edit"); // Bắt tham số ?edit=... trên URL
  const editShortId = searchParams.get("editShort"); // Sửa căn NGẮN HẠN

  const [apartmentData, setApartmentData] = useState<Apartment | null>(null);
  const [shortTermData, setShortTermData] =
    useState<ShortTermApartment | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  // Loại hình cho thuê: dài hạn (mặc định) hoặc ngắn hạn
  const [rentalType, setRentalType] = useState<"long" | "short">(
    editShortId ||
      (SHORT_TERM_PUBLIC_ACCESS && searchParams.get("type") === "short")
      ? "short"
      : "long",
  );

  // FETCH DỮ LIỆU CĂN HỘ NẾU LÀ CHẾ ĐỘ SỬA
  useEffect(() => {
    if (loading || !user || !editId) return;
    let cancelled = false;
    setIsFetching(true);
    getApartmentById(editId, { role: userData?.role })
      .then((data) => {
        if (cancelled) return;
        if (data) {
          // ĐỒNG BỘ DATA FLOW: Đảm bảo object AI SEO không bị lỗi undefined
          if (!data.aiContent) {
            data.aiContent = {
              seoTitle: "",
              seoDescription: "",
              description: "",
              highlights: [],
            };
          }
          setApartmentData(data as Apartment);
        }
      })
      .catch((error) => console.error("Lỗi lấy dữ liệu:", error))
      .finally(() => {
        if (!cancelled) setIsFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [editId, loading, user, userData?.role]);

  // FETCH DỮ LIỆU CĂN NGẮN HẠN NẾU SỬA TIN NGẮN HẠN
  useEffect(() => {
    if (loading || !user || !editShortId) return;
    let cancelled = false;
    setIsFetching(true);
    getShortTermApartmentByIdClient(editShortId, { role: userData?.role })
      .then((data) => {
        if (cancelled) return;
        if (data) {
          setShortTermData(data);
          setRentalType("short");
        }
      })
      .catch((error) => console.error("Lỗi lấy dữ liệu:", error))
      .finally(() => {
        if (!cancelled) setIsFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [editShortId, loading, user, userData?.role]);

  if (loading || isFetching) {
    return (
      <div className="flex h-screen items-center justify-center bg-white flex-col gap-4">
        <Loader2 className="h-10 w-10 animate-spin text-gray-900" />
        <p className="text-sm text-gray-500 font-medium animate-pulse">
          Đang tải dữ liệu...
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col bg-white">
        <Header />
        <main className="flex-1 container mx-auto px-6 py-20 max-w-3xl text-center flex flex-col items-center justify-center">
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-[2rem] bg-amber-50 text-[#9b8052]">
            <Home className="h-10 w-10" />
          </div>
          <h1 className="text-3xl md:text-4xl font-bold text-stone-900 tracking-tight mb-4 font-headline">
            Đăng nhà cho thuê
          </h1>
          <p className="text-stone-500 mb-10 max-w-xl text-sm leading-relaxed">
            Đăng nhập tài khoản để gửi tin cho thuê căn hộ dịch vụ, chung cư,
            nhà nguyên căn hoặc sàn văn phòng. Không cần chờ duyệt tài khoản chủ
            nhà — đội ngũ Admin sẽ kiểm duyệt tin đăng trước khi hiển thị công
            khai.
          </p>
          <Link
            href="/login?redirect=/submit-apartment"
            className="rounded-full bg-stone-900 px-10 py-4 font-semibold text-white hover:bg-[#cda533] transition-all shadow-lg text-sm"
          >
            Đăng nhập / Đăng ký để đăng tin
          </Link>
        </main>
        <Footer />
      </div>
    );
  }

  const isEditing = !!editId || !!editShortId;

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <Header />
      <main className="flex-1 container mx-auto px-6 py-10 lg:py-16 overflow-x-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold font-headline tracking-tight text-stone-900 mb-2">
              {isEditing ? "Cập nhật tin đăng cho thuê" : "Đăng nhà cho thuê"}
            </h1>
            <p className="text-stone-500 text-sm">
              {isEditing
                ? "Chỉnh sửa thông tin bất động sản. Sau khi lưu, Admin sẽ kiểm duyệt trước khi hiển thị."
                : "Mọi thành viên đều có thể gửi tin đăng ngay. Admin sẽ duyệt và xuất bản lên hệ thống trong thời gian sớm nhất."}
            </p>
          </div>
          <Link
            href="/profile/apartments"
            className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50 px-4 py-2 text-xs font-semibold text-stone-700 transition-colors hover:border-[#cda533] hover:bg-[#faf7f0] hover:text-stone-900"
          >
            <ListChecks className="h-4 w-4 text-[#9b8052]" />
            Tin đã đăng của tôi
          </Link>
        </div>

        {/* CHỌN LOẠI HÌNH CHO THUÊ (chỉ khi tạo mới) */}
        {!isEditing && SHORT_TERM_PUBLIC_ACCESS && (
          <div className="mb-8 inline-flex bg-gray-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setRentalType("long")}
              className={cn(
                "px-5 py-2.5 text-sm font-bold rounded-lg transition-all",
                rentalType === "long"
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700",
              )}
            >
              Cho thuê dài hạn
            </button>
            <button
              type="button"
              onClick={() => setRentalType("short")}
              className={cn(
                "px-5 py-2.5 text-sm font-bold rounded-lg transition-all",
                rentalType === "short"
                  ? "bg-white text-gray-900 shadow-sm"
                  : "text-gray-500 hover:text-gray-700",
              )}
            >
              Cho thuê ngắn ngày (giờ/ngày/tuần)
            </button>
          </div>
        )}

        {/* TRUYỀN DỮ LIỆU XUỐNG FORM ĐỂ HIỂN THỊ THÔNG TIN CŨ */}
        {rentalType === "short" ? (
          <ShortTermForm
            mode="landlord"
            apartment={shortTermData || undefined}
          />
        ) : (
          <ApartmentForm
            mode="landlord"
            apartment={apartmentData || undefined}
          />
        )}
      </main>
      <Footer />
    </div>
  );
}

// Bọc Suspense để tuân thủ chuẩn Client Component của Next.js khi dùng useSearchParams
export default function SubmitApartmentPage() {
  return (
    <Suspense
      fallback={
        <div className="h-screen flex items-center justify-center">
          <Loader2 className="animate-spin" />
        </div>
      }
    >
      <SubmitApartmentContent />
    </Suspense>
  );
}
