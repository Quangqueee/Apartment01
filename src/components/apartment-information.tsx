"use client";

import ReactMarkdown from "react-markdown";
import { Check, Copy, Hash, LayoutGrid, MapPin, Maximize } from "lucide-react";
import { LandlordContact } from "@/components/landlord-contact";
import { ListingReference } from "@/components/listing-reference";
import { ROOM_TYPES } from "@/lib/constants";
import type { Apartment } from "@/lib/types";

interface ApartmentInformationProps {
  apartment: Apartment;
  displayCode: string;
  formattedPrice: string;
  isCollaborator: boolean;
  isAdmin: boolean;
  commissionLabel: string;
  onCopyInternalInfo: () => void;
}

const knownValue = (value?: string | null) => value?.trim() || "Chưa cập nhật";

function formatCheckedDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

export default function ApartmentInformation({
  apartment,
  displayCode,
  formattedPrice,
  isCollaborator,
  isAdmin,
  commissionLabel,
  onCopyInternalInfo,
}: ApartmentInformationProps) {
  const roomType = ROOM_TYPES.find((item) => item.value === apartment.roomType)?.label || apartment.roomType || "Cần xác nhận";
  const district = apartment.district?.trim();
  const area = Number.isFinite(apartment.area) && apartment.area > 0 ? `${apartment.area} m²` : "Cần xác nhận";
  const location = district ? `${district}, Hà Nội` : "Hà Nội";
  const checkedDate = formatCheckedDate(apartment.availabilityCheckedAt);
  const description = apartment.aiContent?.description?.trim() || apartment.details?.trim();
  const introduction = `Căn ${roomType.toLowerCase()} tại ${location}${area !== "Cần xác nhận" ? `, diện tích ${area}` : ""}. Giá thuê ${formattedPrice}/tháng.`;
  const highlights = [
    ...(apartment.tags?.includes("pet_friendly") ? ["Cho phép thú cưng"] : []),
    ...(apartment.tags?.includes("lake_view") ? ["Tầm nhìn hồ"] : []),
    ...(apartment.aiContent?.highlights || []).map((item) => item.trim()).filter(Boolean),
  ];
  const uniqueHighlights = [...new Set(highlights)];
  const facts = [
    { label: "Diện tích", value: area, icon: Maximize },
    { label: "Loại căn", value: roomType, icon: LayoutGrid },
    { label: "Khu vực", value: district || "Hà Nội", icon: MapPin },
    { label: "Mã căn", value: displayCode, icon: Hash },
  ];
  const fees = [
    ["Tiền điện", apartment.electricityFee],
    ["Tiền nước", apartment.waterFee],
  ] as const;
  const serviceFeeItems = apartment.serviceFees?.split(/\r?\n/).map((item) => item.trim()).filter(Boolean) || [];
  const terms = [
    ["Tiền cọc", apartment.deposit],
    ["Thời hạn thuê tối thiểu", apartment.minimumLease],
  ] as const;

  return (
    <div className="space-y-8 md:space-y-10">
      <section aria-label="Thông tin nhanh về căn hộ" className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-3">
        {facts.map(({ label, value, icon: Icon }) => (
          <div key={label} className="min-w-0 rounded-2xl border border-stone-200 bg-[#faf9f6] px-4 py-4 md:px-5 md:py-5">
            <div className="mb-3 flex items-center gap-2 text-xs font-medium text-stone-500">
              <Icon aria-hidden="true" className="h-4 w-4 text-[#9b8052]" />
              <span>{label}</span>
            </div>
            {label === "Mã căn" ? (
              <ListingReference code={value} compactLegacy={!isCollaborator} wrap={isCollaborator} />
            ) : (
              <p className="break-words text-base font-semibold leading-snug text-stone-900">{value}</p>
            )}
          </div>
        ))}
      </section>

      <section id="tong-quan" aria-labelledby="tong-quan-title" className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">Không gian sống</p>
        <h2 id="tong-quan-title" className="mb-4 font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]">Tổng quan căn hộ</h2>
        <p className="mb-5 max-w-2xl text-[15px] leading-7 text-stone-600 md:text-base">
          {introduction}
        </p>
        {apartment.design?.trim() && <p className="mb-5 text-sm leading-6 text-stone-700"><strong>Thiết kế:</strong> {apartment.design}</p>}
        {isCollaborator ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-stone-900">Thông tin nội bộ</h3>
              <button type="button" onClick={onCopyInternalInfo} className="inline-flex items-center gap-2 rounded-full border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
                <Copy className="h-4 w-4" /> Sao chép thông tin
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-stone-200 p-4"><p className="text-xs text-stone-500">Hoa hồng CTV</p><p className="mt-1 font-semibold text-stone-900">{commissionLabel}</p></div>
              {isAdmin && <div className="rounded-xl border border-stone-200 p-4"><p className="text-xs text-stone-500">Số liên hệ hiển thị</p><p className="mt-1 font-semibold text-stone-900">{knownValue(apartment.landlordPhoneNumber)}</p></div>}
            </div>
            <LandlordContact id={apartment.id} editable />
            <div className="whitespace-pre-wrap rounded-2xl bg-stone-50 p-5 text-[15px] leading-7 text-stone-700">{apartment.details || "Chưa có ghi chú chi tiết."}</div>
          </div>
        ) : (
          <div className="prose prose-stone max-w-none text-[15px] leading-7 prose-p:leading-7 prose-headings:font-airbnb prose-headings:font-semibold prose-headings:text-stone-900 prose-h2:text-xl prose-h3:text-lg prose-li:my-1 md:text-base">
            {description ? <ReactMarkdown>{description}</ReactMarkdown> : <p>Thông tin mô tả đang được cập nhật. Vui lòng liên hệ để được tư vấn.</p>}
          </div>
        )}
      </section>

      {uniqueHighlights.length > 0 && (
        <section aria-labelledby="diem-noi-bat-title" className="border-b border-stone-200 pb-8 md:pb-10">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">Điều đáng chú ý</p>
          <h2 id="diem-noi-bat-title" className="mb-5 font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]">Điểm nổi bật</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {uniqueHighlights.map((highlight) => (
              <li key={highlight} className="flex items-start gap-3 rounded-xl bg-[#faf9f6] px-4 py-3 text-sm leading-6 text-stone-700">
                <Check aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[#9b8052]" />{highlight}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section id="chi-phi" aria-labelledby="chi-phi-title" className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">Trước khi quyết định</p>
        <h2 id="chi-phi-title" className="mb-2 font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]">Chi phí và điều kiện thuê</h2>
        <p className="mb-5 text-sm leading-6 text-stone-600">Các khoản dưới đây là thông tin đang có trên hệ thống. Nhân viên sẽ xác nhận lại khi tư vấn.</p>
        <div className="overflow-hidden rounded-2xl border border-stone-200">
          <div className="flex flex-wrap items-end justify-between gap-2 bg-[#faf7f0] px-5 py-5 md:px-6">
            <span className="text-sm font-medium text-stone-600">Giá thuê / tháng</span>
            <strong className="text-2xl font-semibold tracking-tight text-stone-900">{formattedPrice}</strong>
          </div>
          <div className="grid gap-6 p-5 md:grid-cols-2 md:gap-8 md:p-6">
            <div>
              <h3 className="mb-2 font-airbnb text-sm font-semibold text-stone-900">Chi phí hàng tháng khác</h3>
              <dl>{fees.map(([label, value]) => <div key={label} className="flex justify-between gap-4 border-b border-stone-100 py-2.5 text-sm"><dt className="shrink-0 text-stone-600">{label}</dt><dd className="max-w-[65%] text-right font-medium leading-6 text-stone-900">{knownValue(value)}</dd></div>)}</dl>
              <div className="border-b border-stone-100 py-3 text-sm">
                <p className="mb-2 text-stone-600">Phí dịch vụ và phụ phí</p>
                {serviceFeeItems.length ? <ul className="space-y-1.5 text-stone-900">{serviceFeeItems.map((item, index) => <li key={`${item}-${index}`} className="flex gap-2 leading-6"><span aria-hidden="true" className="text-[#9b8052]">•</span><span>{item}</span></li>)}</ul> : <p className="font-medium text-stone-900">Chưa cập nhật</p>}
              </div>
            </div>
            <div>
              <h3 className="mb-2 font-airbnb text-sm font-semibold text-stone-900">Điều kiện thuê</h3>
              <dl>{terms.map(([label, value]) => <div key={label} className="flex justify-between gap-4 border-b border-stone-100 py-2.5 text-sm"><dt className="text-stone-600">{label}</dt><dd className="max-w-[55%] text-right font-medium text-stone-900">{knownValue(value)}</dd></div>)}</dl>
            </div>
          </div>
        </div>
        {[...fees, ["Phí dịch vụ", apartment.serviceFees] as const, ...terms].some(([, value]) => !value?.trim()) && (
          <p className="mt-3 text-xs leading-5 text-stone-500">Một số khoản chưa được nhập riêng trong bảng phí. Nếu mô tả có nêu mức phí, hãy xác nhận mức áp dụng trước khi đặt cọc.</p>
        )}
        <p className="mt-4 text-sm leading-6 text-stone-600">
          Tình trạng căn: {apartment.status === "rented" ? "đã cho thuê" : checkedDate ? `đã kiểm tra ngày ${checkedDate}` : "cần xác nhận lại"}. Thời gian xem nhà được chốt sau khi nhân viên liên hệ.
        </p>
      </section>

      <section aria-labelledby="vi-tri-title" className="pb-2">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">Khu vực</p>
        <h2 id="vi-tri-title" className="mb-4 font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]">Vị trí căn hộ</h2>
        <div className="flex items-start gap-3 rounded-2xl border border-stone-200 bg-[#faf9f6] p-5">
          <MapPin aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[#9b8052]" />
          <div><p className="font-semibold text-stone-900">{isCollaborator && apartment.address?.trim() ? apartment.address : location}</p><p className="mt-1 text-sm leading-6 text-stone-600">{isCollaborator ? "Thông tin địa chỉ trong hệ thống; xác nhận trước khi dẫn khách." : "Nhân viên sẽ xác nhận điểm hẹn và hướng dẫn đường đi khi chốt lịch."}</p></div>
        </div>
      </section>
    </div>
  );
}
