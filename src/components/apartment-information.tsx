"use client";

import ReactMarkdown from "react-markdown";
import {
  BadgeCheck,
  CalendarClock,
  Check,
  Clock,
  Copy,
  Hash,
  LayoutGrid,
  MapPin,
  Maximize,
  Phone,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { LandlordContact } from "@/components/landlord-contact";
import { ListingReference } from "@/components/listing-reference";
import type { ApartmentAvailabilityInfo } from "@/lib/apartment-availability";
import { ROOM_TYPES } from "@/lib/constants";
import { parsePhoneList } from "@/lib/phone-list";
import {
  dedupeApartmentHighlights,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";
import type { Apartment } from "@/lib/types";

interface ApartmentInformationProps {
  apartment: Apartment;
  displayCode: string;
  internalCode?: string;
  publicCode?: string;
  formattedPrice: string;
  availability: ApartmentAvailabilityInfo;
  isCollaborator: boolean;
  isAdmin: boolean;
  commissionLabel: string;
  onCopyInternalInfo: () => void;
}

const knownValue = (value?: string | null) => value?.trim() || "Chưa cập nhật";
// Tạm ẩn khối Khu vực / Vị trí căn hộ cho đến khi tích hợp bản đồ (Map View)
const SHOW_LOCATION_SECTION = false;

export default function ApartmentInformation({
  apartment,
  displayCode,
  internalCode,
  publicCode,
  formattedPrice,
  availability,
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
  const description = stripSensitiveSeoText(
    apartment.aiContent?.description?.trim() || apartment.details?.trim(),
  );
  const introduction = `Căn ${roomType.toLowerCase()} tại ${location}${area !== "Cần xác nhận" ? `, diện tích ${area}` : ""}. Giá thuê ${formattedPrice}/tháng.`;

  const uniqueHighlights = dedupeApartmentHighlights(
    apartment.aiContent?.highlights,
    {
      tags: apartment.tags,
      includeTagLabels: true,
    },
  );

  const facts = [
    { label: "Diện tích", value: area, icon: Maximize },
    { label: "Loại căn", value: roomType, icon: LayoutGrid },
    { label: "Khu vực", value: district || "Hà Nội", icon: MapPin },
    {
      label: isCollaborator ? "Mã nguồn" : "Mã căn",
      value: displayCode,
      icon: Hash,
      isCode: true,
    },
  ];

  const terms = [
    { label: "Tiền đặt cọc", value: apartment.deposit, icon: ShieldCheck },
    {
      label: "Thời hạn tối thiểu",
      value: apartment.minimumLease,
      icon: CalendarClock,
    },
  ] as const;

  const quickNav = isCollaborator
    ? [
        { href: "#tong-quan", label: "Tổng quan" },
        ...(uniqueHighlights.length > 0
          ? [{ href: "#diem-noi-bat", label: "Điểm nổi bật" }]
          : []),
        ...(SHOW_LOCATION_SECTION ? [{ href: "#vi-tri", label: "Vị trí" }] : []),
      ]
    : [
        { href: "#chi-phi", label: "Điều kiện thuê" },
        ...(uniqueHighlights.length > 0
          ? [{ href: "#diem-noi-bat", label: "Điểm nổi bật" }]
          : []),
        { href: "#tong-quan", label: "Tổng quan" },
        ...(SHOW_LOCATION_SECTION ? [{ href: "#vi-tri", label: "Vị trí" }] : []),
      ];

  const overviewSection = (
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
        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/80 bg-[#faf7f0] px-5 py-3.5">
            <h3 className="text-sm md:text-base font-bold text-stone-900">
              Thông tin nội bộ (CTV &amp; Quản trị)
            </h3>
            <button
              type="button"
              onClick={onCopyInternalInfo}
              className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-stone-800 transition-colors hover:border-[#cda533] hover:bg-stone-50"
            >
              <Copy className="h-3.5 w-3.5 text-[#9b8052]" /> Sao chép thông tin
            </button>
          </div>
          <div className="space-y-4 p-4 md:p-5">
            {isAdmin && (
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 sm:col-span-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Mã nguồn nội bộ
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-stone-900 break-all">
                    {internalCode || apartment.sourceCode?.trim() || "Chưa có"}
                  </p>
                </div>
                <div className="rounded-xl border border-[#cda533]/35 bg-[#faf7f0]/60 p-3.5 sm:col-span-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9b8052]">
                    Mã nguồn Public
                  </p>
                  <p className="mt-1 font-mono text-sm font-bold text-stone-900 break-all">
                    {publicCode || displayCode}
                  </p>
                </div>
                <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 sm:col-span-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    Địa chỉ chính xác
                  </p>
                  <p className="mt-1 text-xs font-bold leading-5 text-stone-900 break-words">
                    {knownValue(apartment.address)}
                  </p>
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
                <p className="text-xs font-medium text-amber-900/70">Hoa hồng CTV</p>
                <p className="mt-1 font-semibold text-stone-900">{commissionLabel}</p>
              </div>
              {isAdmin && (
                <div className="rounded-xl border border-stone-200 bg-white p-4">
                  <p className="text-xs text-stone-500">Số liên hệ hiển thị</p>
                  {(() => {
                    const phones = parsePhoneList(apartment.landlordPhoneNumber);
                    if (phones.length === 0) {
                      return (
                        <p className="mt-1 font-semibold text-stone-900">
                          {knownValue(apartment.landlordPhoneNumber)}
                        </p>
                      );
                    }
                    return (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {phones.map((phone, idx) => (
                          <a
                            key={`${phone}-${idx}`}
                            href={`tel:${phone.replace(/[^0-9+]/g, "")}`}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-semibold text-stone-900 transition-colors hover:border-[#cda533] hover:bg-amber-50/60"
                          >
                            <Phone className="h-3 w-3 text-[#9b8052]" />
                            {phone}
                          </a>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
            <LandlordContact id={apartment.id} editable />
            <div className="whitespace-pre-wrap rounded-xl border border-stone-200/80 bg-stone-50/80 p-4 md:p-5 text-[14px] md:text-[15px] leading-7 text-stone-700">
              {apartment.details || "Chưa có ghi chú chi tiết."}
            </div>
          </div>
        </div>
      ) : (
        <div className="prose prose-stone max-w-none text-[15px] leading-7 prose-p:leading-7 prose-headings:font-body prose-headings:font-bold prose-headings:tracking-tight prose-headings:text-stone-900 prose-h1:text-lg prose-h1:mt-6 prose-h1:mb-3 prose-h2:text-base prose-h2:mt-5 prose-h2:mb-2.5 prose-h3:text-[15px] prose-h3:mt-4 prose-h3:mb-2 prose-li:my-1 md:text-base">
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
  );

  const highlightsSection = uniqueHighlights.length > 0 && (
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
  );

  const pricingSection = !isCollaborator && (
    <section
      id="chi-phi"
      aria-labelledby="chi-phi-title"
      className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10"
    >
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">
        Minh bạch hợp đồng
      </p>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2
            id="chi-phi-title"
            className="font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]"
          >
            Giá thuê &amp; điều kiện hợp đồng
          </h2>
          <p className="mt-1 text-sm leading-6 text-stone-600">
            Chi tiết điện, nước &amp; dịch vụ tòa nhà được nêu trong phần Tổng quan căn hộ và xác nhận lại trực tiếp trước khi đặt cọc.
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

        <dl className="grid divide-y divide-stone-100 p-5 sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0 md:p-6">
          {terms.map(({ label, value, icon: Icon }) => (
            <div
              key={label}
              className="flex items-start justify-between gap-4 border-stone-100 py-3 text-sm sm:border-b"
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
              {availability.state === "available" && availability.checkedDate
                ? `${availability.label} (${availability.checkedDate})`
                : availability.label}
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );

  return (
    <div className="space-y-6 md:space-y-8">
      {/* Thanh 4 thông số cốt lõi liền khối kiểu Nestliving */}
      <div className="space-y-3.5">
        <section
          aria-label="Thông tin nhanh về căn hộ"
          className="overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-[0_2px_14px_rgba(28,25,23,0.04)]"
        >
          <div className="grid grid-cols-2 divide-stone-100 md:grid-cols-4 md:divide-x">
            {facts.map(({ label, value, icon: Icon, isCode }, index) => (
              <div
                key={label}
                className={`flex min-w-0 items-center gap-2.5 px-3 py-3 md:px-3.5 md:py-3.5 ${
                  index >= 2 ? "border-t border-stone-100 md:border-t-0" : ""
                } ${index % 2 === 1 ? "border-l border-stone-100 md:border-l-0" : ""}`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#faf7f0] text-[#9b8052] border border-[#cda533]/20">
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  {isCode ? (
                    <ListingReference
                      code={value}
                      compactLegacy={!isCollaborator}
                      wrap={isCollaborator}
                      className="text-[13px] sm:text-sm font-bold text-stone-900"
                    />
                  ) : (
                    <p className="break-words text-[13px] sm:text-sm font-bold leading-snug text-stone-900">
                      {value}
                    </p>
                  )}
                  <p className="mt-0.5 text-[11px] sm:text-xs font-medium text-stone-500">
                    {label}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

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

      {/* Bố cục theo vai trò:
          - CTV / Admin / Giám đốc: đưa Tổng quan căn hộ (kèm Thông tin nội bộ) lên ngay dưới thanh thông số và bỏ bảng chi phí điện nước/cọc.
          - Khách thuê: giữ bảng Chi phí thực tế → Điểm nổi bật → Tổng quan căn hộ. */}
      {isCollaborator ? (
        <>
          {overviewSection}
          {highlightsSection}
        </>
      ) : (
        <>
          {pricingSection}
          {highlightsSection}
          {overviewSection}
        </>
      )}

      {/* Vị trí & quy trình xem nhà — tạm ẩn chờ tích hợp Map View */}
      {SHOW_LOCATION_SECTION && (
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
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white text-[#9b8052]">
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
      )}
    </div>
  );
}
