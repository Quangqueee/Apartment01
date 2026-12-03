"use client";

import ReactMarkdown from "react-markdown";
import {
  BadgeCheck,
  CalendarClock,
  Check,
  Clock,
  Copy,
  Droplets,
  Hash,
  LayoutGrid,
  MapPin,
  Maximize,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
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
  const roomType =
    ROOM_TYPES.find((item) => item.value === apartment.roomType)?.label ||
    apartment.roomType ||
    "Cần xác nhận";
  const district = apartment.district?.trim();
  const area =
    Number.isFinite(apartment.area) && apartment.area > 0
      ? `${apartment.area} m²`
      : "Cần xác nhận";
  const location = district ? `${district}, Hà Nội` : "Hà Nội";
  const checkedDate = formatCheckedDate(apartment.availabilityCheckedAt);
  const isRented = apartment.status === "rented";
  const description =
    apartment.aiContent?.description?.trim() || apartment.details?.trim();
  const introduction = `Căn ${roomType.toLowerCase()} tại ${location}${area !== "Cần xác nhận" ? `, diện tích ${area}` : ""}. Giá thuê ${formattedPrice}/tháng.`;

  const highlights = [
    ...(apartment.tags?.includes("pet_friendly") ? ["Cho phép thú cưng"] : []),
    ...(apartment.tags?.includes("lake_view") ? ["Tầm nhìn hồ"] : []),
    ...(apartment.aiContent?.highlights || [])
      .map((item) => item.trim())
      .filter(Boolean),
  ];
  const uniqueHighlights = [...new Set(highlights)];

  const facts = [
    { label: "Diện tích", value: area, icon: Maximize },
    { label: "Loại căn", value: roomType, icon: LayoutGrid },
    { label: "Khu vực", value: district || "Hà Nội", icon: MapPin },
    { label: "Mã căn", value: displayCode, icon: Hash },
  ];

  const fees = [
    { label: "Tiền điện", value: apartment.electricityFee, icon: Zap },
    { label: "Tiền nước", value: apartment.waterFee, icon: Droplets },
  ] as const;

  const serviceFeeItems =
    apartment.serviceFees
      ?.split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean) || [];

  const terms = [
    { label: "Tiền đặt cọc", value: apartment.deposit, icon: ShieldCheck },
    {
      label: "Thời hạn tối thiểu",
      value: apartment.minimumLease,
      icon: CalendarClock,
    },
  ] as const;

  const hasMissingCostField = [
    apartment.electricityFee,
    apartment.waterFee,
    apartment.serviceFees,
    apartment.deposit,
    apartment.minimumLease,
  ].some((value) => !value?.trim());

  const quickNav = [
    { href: "#tong-quan", label: "Tổng quan" },
    ...(uniqueHighlights.length > 0
      ? [{ href: "#diem-noi-bat", label: "Điểm nổi bật" }]
      : []),
    { href: "#chi-phi", label: "Chi phí thực tế" },
    { href: "#vi-tri", label: "Vị trí" },
  ];

  return (
    <div className="space-y-8 md:space-y-10">
      {/* Thanh cam kết minh bạch & định hướng nhanh */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/90 px-3 py-1 text-xs font-semibold text-emerald-800">
            <BadgeCheck aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600" />
            0đ phí môi giới khách thuê
          </span>
          <span
            className={
              isRented
                ? "inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-100 px-3 py-1 text-xs font-semibold text-stone-600"
                : "inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50/80 px-3 py-1 text-xs font-semibold text-amber-900"
            }
          >
            <Clock aria-hidden="true" className="h-3.5 w-3.5" />
            {isRented
              ? "Đã cho thuê"
              : checkedDate
                ? `Còn trống · Xác minh ${checkedDate}`
                : "Còn trống"}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-[#faf9f6] px-3 py-1 text-xs font-medium text-stone-700">
            <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5 text-[#9b8052]" />
            Xem nhà miễn phí · Minh bạch chi phí
          </span>
        </div>

        <nav
          aria-label="Mục thông tin căn hộ"
          className="flex flex-wrap gap-2 border-b border-stone-200/80 pb-3"
        >
          {quickNav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:border-[#cda533] hover:bg-[#faf7f0] hover:text-stone-900"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </div>

      {/* 4 thông số cốt lõi */}
      <section
        aria-label="Thông tin nhanh về căn hộ"
        className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-3"
      >
        {facts.map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="min-w-0 rounded-2xl border border-stone-200 bg-[#faf9f6] px-4 py-4 transition-colors hover:border-[#cda533]/60 md:px-5 md:py-5"
          >
            <div className="mb-2.5 flex items-center gap-2 text-xs font-medium text-stone-500">
              <Icon aria-hidden="true" className="h-4 w-4 text-[#9b8052]" />
              <span>{label}</span>
            </div>
            {label === "Mã căn" ? (
              <ListingReference
                code={value}
                compactLegacy={!isCollaborator}
                wrap={isCollaborator}
              />
            ) : (
              <p className="break-words text-base font-semibold leading-snug text-stone-900">
                {value}
              </p>
            )}
          </div>
        ))}
      </section>

      {/* Bảng chi phí thực tế hàng tháng (Open-book pricing) */}
      <section
        id="chi-phi"
        aria-labelledby="chi-phi-title"
        className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10"
      >
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">
          Minh bạch chi phí
        </p>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="chi-phi-title"
              className="font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]"
            >
              Chi phí thực tế &amp; điều kiện thuê
            </h2>
            <p className="mt-1 text-sm leading-6 text-stone-600">
              Tổng hợp rõ tiền thuê cơ bản, các khoản điện nước, dịch vụ tòa nhà và điều kiện hợp đồng trước khi đặt lịch xem.
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-[#faf7f0] px-5 py-5 md:px-6">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                Giá thuê cơ bản / tháng
              </span>
              <div className="mt-0.5 flex items-baseline gap-1.5">
                <strong className="text-2xl font-bold tracking-tight text-stone-900 md:text-[26px]">
                  {formattedPrice}
                </strong>
                <span className="text-sm text-stone-500">/tháng</span>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 shadow-2xs">
              <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600" />
              Không thu phí môi giới khách thuê
            </div>
          </div>

          <div className="grid gap-6 p-5 md:grid-cols-2 md:gap-8 md:p-6">
            <div>
              <h3 className="mb-3 flex items-center gap-2 font-airbnb text-sm font-semibold text-stone-900">
                <ReceiptText aria-hidden="true" className="h-4 w-4 text-[#9b8052]" />
                Chi phí hàng tháng khác
              </h3>
              <dl className="divide-y divide-stone-100">
                {fees.map(({ label, value, icon: Icon }) => (
                  <div
                    key={label}
                    className="flex items-start justify-between gap-4 py-3 text-sm"
                  >
                    <dt className="flex shrink-0 items-center gap-2 text-stone-600">
                      <Icon aria-hidden="true" className="h-4 w-4 text-[#9b8052]" />
                      {label}
                    </dt>
                    <dd className="max-w-[65%] text-right font-semibold leading-6 text-stone-900">
                      {knownValue(value)}
                    </dd>
                  </div>
                ))}
                <div className="py-3 text-sm">
                  <p className="mb-2 flex items-center gap-2 text-stone-600">
                    <ReceiptText aria-hidden="true" className="h-4 w-4 text-[#9b8052]" />
                    Phí dịch vụ &amp; tiện ích tòa nhà
                  </p>
                  {serviceFeeItems.length > 0 ? (
                    <ul className="space-y-1.5 rounded-xl bg-[#faf9f6] p-3 text-stone-900">
                      {serviceFeeItems.map((item, index) => (
                        <li
                          key={`${item}-${index}`}
                          className="flex gap-2 text-xs leading-5 md:text-sm md:leading-6"
                        >
                          <span aria-hidden="true" className="font-bold text-[#9b8052]">
                            •
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="font-medium text-stone-900">Chưa cập nhật</p>
                  )}
                </div>
              </dl>
            </div>

            <div>
              <h3 className="mb-3 flex items-center gap-2 font-airbnb text-sm font-semibold text-stone-900">
                <ShieldCheck aria-hidden="true" className="h-4 w-4 text-[#9b8052]" />
                Điều kiện hợp đồng &amp; đặt cọc
              </h3>
              <dl className="divide-y divide-stone-100">
                {terms.map(({ label, value, icon: Icon }) => (
                  <div
                    key={label}
                    className="flex items-start justify-between gap-4 py-3 text-sm"
                  >
                    <dt className="flex shrink-0 items-center gap-2 text-stone-600">
                      <Icon aria-hidden="true" className="h-4 w-4 text-[#9b8052]" />
                      {label}
                    </dt>
                    <dd className="max-w-[55%] text-right font-semibold text-stone-900">
                      {knownValue(value)}
                    </dd>
                  </div>
                ))}
                <div className="flex items-start justify-between gap-4 py-3 text-sm">
                  <dt className="flex shrink-0 items-center gap-2 text-stone-600">
                    <BadgeCheck aria-hidden="true" className="h-4 w-4 text-emerald-600" />
                    Phí tư vấn &amp; dẫn xem
                  </dt>
                  <dd className="text-right font-semibold text-emerald-700">
                    Miễn phí (0đ)
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-4 py-3 text-sm">
                  <dt className="flex shrink-0 items-center gap-2 text-stone-600">
                    <Clock aria-hidden="true" className="h-4 w-4 text-[#9b8052]" />
                    Tình trạng phòng
                  </dt>
                  <dd className="text-right font-semibold text-stone-900">
                    {isRented
                      ? "Đã cho thuê"
                      : checkedDate
                        ? `Còn trống (${checkedDate})`
                        : "Còn trống"}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>

        {hasMissingCostField && (
          <p className="mt-3 text-xs leading-5 text-stone-500">
            Một số khoản phí chưa tách riêng trong bảng trên. Nếu phần mô tả có ghi mức phí cụ thể, nhân viên sẽ xác nhận chính xác với chủ nhà trước khi đặt cọc.
          </p>
        )}
      </section>

      {/* Điểm nổi bật */}
      {uniqueHighlights.length > 0 && (
        <section
          id="diem-noi-bat"
          aria-labelledby="diem-noi-bat-title"
          className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10"
        >
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">
            Điều đáng chú ý
          </p>
          <h2
            id="diem-noi-bat-title"
            className="mb-5 font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]"
          >
            Điểm nổi bật &amp; Tiện ích
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {uniqueHighlights.map((highlight) => (
              <li
                key={highlight}
                className="flex items-start gap-3 rounded-xl border border-stone-200/70 bg-[#faf9f6] px-4 py-3.5 text-sm leading-6 text-stone-800"
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#cda533]/15 text-[#9b8052]">
                  <Check aria-hidden="true" className="h-3.5 w-3.5" />
                </span>
                <span>{highlight}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Tổng quan / Thông tin nội bộ */}
      <section
        id="tong-quan"
        aria-labelledby="tong-quan-title"
        className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10"
      >
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">
          Không gian sống
        </p>
        <h2
          id="tong-quan-title"
          className="mb-4 font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]"
        >
          Tổng quan căn hộ
        </h2>
        <p className="mb-5 max-w-2xl text-[15px] leading-7 text-stone-600 md:text-base">
          {introduction}
        </p>
        {apartment.design?.trim() && (
          <p className="mb-5 text-sm leading-6 text-stone-700">
            <strong>Thiết kế:</strong> {apartment.design}
          </p>
        )}
        {isCollaborator ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-stone-900">
                Thông tin nội bộ (CTV &amp; Quản trị)
              </h3>
              <button
                type="button"
                onClick={onCopyInternalInfo}
                className="inline-flex items-center gap-2 rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-colors hover:bg-stone-50"
              >
                <Copy className="h-4 w-4" /> Sao chép thông tin
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
                <p className="text-xs font-medium text-amber-900/70">Hoa hồng CTV</p>
                <p className="mt-1 font-semibold text-stone-900">{commissionLabel}</p>
              </div>
              {isAdmin && (
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-xs text-stone-500">Số liên hệ hiển thị</p>
                  <p className="mt-1 font-semibold text-stone-900">
                    {knownValue(apartment.landlordPhoneNumber)}
                  </p>
                </div>
              )}
            </div>
            <LandlordContact id={apartment.id} editable />
            <div className="whitespace-pre-wrap rounded-2xl border border-stone-200/80 bg-stone-50 p-5 text-[15px] leading-7 text-stone-700">
              {apartment.details || "Chưa có ghi chú chi tiết."}
            </div>
          </div>
        ) : (
          <div className="prose prose-stone max-w-none text-[15px] leading-7 prose-p:leading-7 prose-headings:font-airbnb prose-headings:font-semibold prose-headings:text-stone-900 prose-h2:text-xl prose-h3:text-lg prose-li:my-1 md:text-base">
            {description ? (
              <ReactMarkdown>{description}</ReactMarkdown>
            ) : (
              <p>
                Thông tin mô tả đang được cập nhật. Vui lòng liên hệ để được tư vấn.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Vị trí & quy trình xem nhà */}
      <section id="vi-tri" aria-labelledby="vi-tri-title" className="scroll-mt-28 pb-2">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">
          Khu vực
        </p>
        <h2
          id="vi-tri-title"
          className="mb-4 font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]"
        >
          Vị trí căn hộ
        </h2>
        <div className="flex items-start gap-3.5 rounded-2xl border border-stone-200 bg-[#faf9f6] p-5">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white border border-stone-200 text-[#9b8052]">
            <MapPin aria-hidden="true" className="h-5 w-5" />
          </div>
          <div>
            <p className="font-semibold text-stone-900">
              {isCollaborator && apartment.address?.trim()
                ? apartment.address
                : location}
            </p>
            <p className="mt-1 text-sm leading-6 text-stone-600">
              {isCollaborator
                ? "Địa chỉ chính xác trong hệ thống; xác nhận lại tình trạng phòng với quản lý trước khi dẫn khách."
                : "Nhân viên Hanoi Residences sẽ gửi định vị điểm hẹn và dẫn xem căn hộ trực tiếp hoàn toàn miễn phí."}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
