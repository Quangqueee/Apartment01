"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import {
  BadgeCheck,
  CalendarClock,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Droplets,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Hash,
  Home,
  LayoutGrid,
  MapPin,
  Maximize,
  Phone,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import { extractAmenityChecklist } from "@/lib/apartment-amenities";
import { getApartmentCategoryMeta, ROOM_TYPES } from "@/lib/constants";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  PUBLIC_UI_COPY,
  localizeAvailabilityText,
  localizeCategoryLabel,
  localizeDistrictName,
  localizeRoomTypeLabel,
} from "@/lib/i18n";
import {
  buildPublicFeeSummary,
  formatLeaseTermText,
} from "@/lib/public-fee-display";

import PdpLocationMap from "@/components/pdp-location-map";
import { LandlordContact } from "@/components/landlord-contact";
import { ListingReference } from "@/components/listing-reference";
import type { ApartmentAvailabilityInfo } from "@/lib/apartment-availability";
import {
  getInventorySheetDisplayLabel,
  getSafeInventorySheetUrl,
} from "@/lib/inventory-sheet";
import { parsePhoneList } from "@/lib/phone-list";
import {
  dedupeApartmentHighlights,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";
import type {
  Apartment,
  ApartmentGeo,
  PublicApartmentGeo,
} from "@/lib/types";

interface ApartmentInformationProps {
  apartment: Apartment;
  publicGeo?: PublicApartmentGeo | ApartmentGeo | null;
  displayCode: string;
  internalCode?: string;
  publicCode?: string;
  formattedPrice: string;
  availability: ApartmentAvailabilityInfo;
  isCollaborator: boolean;
  isAdmin: boolean;
  isAgent?: boolean;
  isDirector?: boolean;
  inventorySheetUrl?: string | null;
  commissionLabel: string;
  onCopyInternalInfo: () => void;
  onCopyField?: (value: string, label: string) => void;
}

const KNOWN_HEADINGS_EN: Array<[RegExp, string]> = [
  [/^(#{1,4}\s*)Thông tin căn hộ\s*$/gim, "$1Apartment details"],
  [/^(#{1,4}\s*)Chi phí\s*&\s*dịch vụ\s*$/gim, "$1Costs & services"],
  [/^(#{1,4}\s*)Vị trí\s*&\s*kết nối\s*$/gim, "$1Location & connectivity"],
  [/^(#{1,4}\s*)Vì sao nên thuê\??\s*$/gim, "$1Why rent this apartment?"],
  [/^(#{1,4}\s*)Tổng quan căn hộ\s*$/gim, "$1Apartment overview"],
  [/^(#{1,4}\s*)Điểm nổi bật\s*$/gim, "$1Key highlights"],
  [/^(#{1,4}\s*)Tiện ích(?:\s*&\s*nội thất)?\s*$/gim, "$1Amenities & furnishings"],
];

function localizeMarkdownHeadings(text: string, locale: "vi" | "en"): string {
  if (!text || locale !== "en") return text;
  let out = text;
  for (const [re, rep] of KNOWN_HEADINGS_EN) {
    out = out.replace(re, rep);
  }
  return out;
}

const knownValue = (value?: string | null) => value?.trim() || "Chưa cập nhật";
// Tạm ẩn mục Tiện nghi căn hộ (2 cột Có ghi nhận / Chưa ghi nhận) chờ hoàn thiện dữ liệu
const SHOW_AMENITIES_SECTION = false;

export default function ApartmentInformation({
  apartment,
  publicGeo,
  displayCode,
  internalCode,
  publicCode,
  formattedPrice,
  availability,
  isCollaborator,
  isAdmin,
  isAgent = false,
  isDirector = false,
  inventorySheetUrl = null,
  commissionLabel,
  onCopyInternalInfo,
  onCopyField,
}: ApartmentInformationProps) {
  const [adminNotesTab, setAdminNotesTab] = useState<"raw" | "seo">("raw");
  const [feeBreakdownOpen, setFeeBreakdownOpen] = useState(false);
  const { locale, currency } = useLocaleCurrency();
  const p = PUBLIC_UI_COPY[locale].pdp;
  const knownValueLocalized = (value?: string | null) =>
    formatLeaseTermText(value, locale, p.notUpdated);

  const roomType = localizeRoomTypeLabel(
    apartment.roomType,
    ROOM_TYPES.find((item) => item.value === apartment.roomType)?.label ||
      apartment.roomType ||
      p.confirming,
    locale,
  );
  const district = apartment.district?.trim();
  const displayDistrict = district ? localizeDistrictName(district, locale) : "";
  const area =
    Number.isFinite(apartment.area) && apartment.area > 0
      ? `${apartment.area} m²`
      : p.confirming;
  const location = displayDistrict ? `${displayDistrict}, ${p.hanoi}` : p.hanoi;

  const hasEnDescription = Boolean(
    locale === "en" && apartment.aiContent?.en?.description?.trim(),
  );
  const rawDescription = stripSensitiveSeoText(
    hasEnDescription
      ? apartment.aiContent?.en?.description?.trim()
      : apartment.aiContent?.description?.trim() || apartment.details?.trim(),
  );
  const description = localizeMarkdownHeadings(rawDescription, locale);
  const introduction =
    locale === "en"
      ? `${roomType} in ${location}${area !== p.confirming ? `, ${area}` : ""}. Monthly rent ${formattedPrice}${p.perMonth}.`
      : `Căn ${roomType.toLowerCase()} tại ${location}${area !== p.confirming ? `, diện tích ${area}` : ""}. Giá thuê ${formattedPrice}${p.perMonth}.`;
  const showEnFallbackNotice =
    !isCollaborator && locale === "en" && !hasEnDescription && Boolean(description);

  const sourceHighlights =
    locale === "en" && apartment.aiContent?.en?.highlights?.length
      ? apartment.aiContent.en.highlights
      : apartment.aiContent?.highlights;

  const uniqueHighlights = dedupeApartmentHighlights(sourceHighlights, {
    tags: apartment.tags,
    includeTagLabels: locale !== "en",
  });

  const categoryMeta = getApartmentCategoryMeta(apartment.category);
  const categoryLabel = localizeCategoryLabel(
    apartment.category,
    categoryMeta.shortLabel,
    locale,
  );
  const amenityChecklist = extractAmenityChecklist(apartment);

  const facts = [
    { label: p.areaLabel, value: area, icon: Maximize, isCode: false },
    { label: p.roomTypeLabel, value: roomType, icon: LayoutGrid, isCode: false },
    { label: p.categoryLabel, value: categoryLabel, icon: Home, isCode: false },
    { label: p.districtLabel, value: displayDistrict || p.hanoi, icon: MapPin, isCode: false },
    {
      label: p.depositLabel,
      value: formatLeaseTermText(apartment.deposit, locale, p.negotiable),
      icon: ShieldCheck,
      isCode: false,
    },
    isAdmin
      ? {
          label: p.minLeaseLabel,
          value: formatLeaseTermText(apartment.minimumLease, locale, p.negotiable),
          icon: CalendarClock,
          isCode: false,
        }
      : {
          label: isCollaborator ? p.internalCodeLabel : p.codeLabel,
          value: displayCode,
          icon: Hash,
          isCode: true,
        },
  ];

  const terms = [
    { label: p.depositLabel, value: apartment.deposit, icon: ShieldCheck },
    {
      label: p.minLeaseLabel,
      value: apartment.minimumLease,
      icon: CalendarClock,
    },
  ] as const;

  const feeSummary = buildPublicFeeSummary(apartment, locale, currency);

  const quickNav = isCollaborator
    ? [
        { href: "#tong-quan", label: p.quickNavOverview },
        ...(uniqueHighlights.length > 0
          ? [{ href: "#diem-noi-bat", label: p.quickNavHighlights }]
          : []),
        { href: "#vi-tri", label: p.quickNavLocation },
      ]
    : [
        { href: "#chi-phi", label: p.quickNavTerms },
        ...(uniqueHighlights.length > 0
          ? [{ href: "#diem-noi-bat", label: p.quickNavHighlights }]
          : []),
        { href: "#tong-quan", label: p.quickNavOverview },
        { href: "#vi-tri", label: p.quickNavLocation },
      ];

  const resolvedInternalCode =
    internalCode || apartment.sourceCode?.trim() || "Chưa có";
  const resolvedPublicCode = publicCode || displayCode;
  const resolvedAddress = knownValue(apartment.address);
  const displayPhones = parsePhoneList(apartment.landlordPhoneNumber);
  const safeInventorySheetUrl =
    isAdmin || isAgent ? getSafeInventorySheetUrl(inventorySheetUrl) : null;

  const overviewSection = isAdmin ? (
    <section
      id="tong-quan"
      aria-labelledby="tong-quan-title"
      className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10"
    >
      <div className="overflow-hidden rounded-2xl border border-stone-200/90 bg-white shadow-[0_2px_14px_rgba(28,25,23,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/80 bg-[#faf8f4] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="tong-quan-title"
              className="text-sm md:text-base font-bold text-stone-900"
            >
              Hồ sơ nội bộ
            </h2>
            <span
              className={
                isDirector
                  ? "inline-flex items-center rounded-md border border-[#cda533]/40 bg-[#faf7f0] px-2 py-0.5 text-[11px] font-semibold text-[#9b8052]"
                  : "inline-flex items-center rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-600"
              }
            >
              {isDirector ? "Giám đốc" : "Quản trị viên"}
            </span>
          </div>
          <button
            type="button"
            onClick={onCopyInternalInfo}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800 transition-colors hover:border-[#cda533] hover:bg-stone-50"
          >
            <Copy className="h-3.5 w-3.5 text-[#9b8052]" /> Sao chép trọn bộ
          </button>
        </div>

        <div className="space-y-4 p-4 md:p-5">
          {/* Địa chỉ chính xác (nguồn duy nhất) */}
          <div className="flex items-start justify-between gap-3 rounded-xl border border-stone-200/80 bg-stone-50/60 px-4 py-3">
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                Địa chỉ chính xác
              </p>
              <p className="text-sm font-semibold leading-snug text-stone-900 break-words">
                {resolvedAddress}
              </p>
            </div>
            {apartment.address?.trim() && onCopyField && (
              <button
                type="button"
                aria-label="Sao chép địa chỉ chính xác"
                onClick={() =>
                  onCopyField(apartment.address, "địa chỉ chính xác")
                }
                className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 transition-colors hover:border-[#cda533] hover:text-stone-900"
              >
                <Copy className="h-3 w-3" /> Copy
              </button>
            )}
          </div>

          {/* 3 chỉ số định danh & hoa hồng */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-stone-200/80 bg-white p-3.5">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Mã nội bộ
                </p>
                {apartment.sourceCode?.trim() && onCopyField && (
                  <button
                    type="button"
                    aria-label="Sao chép mã nội bộ"
                    onClick={() => onCopyField(resolvedInternalCode, "mã nội bộ")}
                    className="text-stone-400 transition-colors hover:text-stone-900"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-1 font-mono text-sm font-bold text-stone-900 break-all">
                {resolvedInternalCode}
              </p>
            </div>

            <div className="rounded-xl border border-[#cda533]/35 bg-[#faf7f0]/70 p-3.5">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9b8052]">
                  Mã Public
                </p>
                {resolvedPublicCode !== "Chưa cấp mã" && onCopyField && (
                  <button
                    type="button"
                    aria-label="Sao chép mã public"
                    onClick={() => onCopyField(resolvedPublicCode, "mã public")}
                    className="text-[#9b8052] transition-colors hover:text-stone-900"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-1 font-mono text-sm font-bold text-stone-900 break-all">
                {resolvedPublicCode}
              </p>
            </div>

            <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-900/75">
                Hoa hồng CTV
              </p>
              <p className="mt-1 text-sm font-bold text-stone-900">
                {commissionLabel}
              </p>
            </div>
          </div>

          {/* Liên hệ chủ nhà */}
          <div
            className={
              isDirector ? "grid gap-3 md:grid-cols-2" : "grid gap-3 grid-cols-1"
            }
          >
            <div className="rounded-xl border border-stone-200/80 bg-white p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-stone-800">
                  Số liên hệ hiển thị
                </p>
                {displayPhones.length > 0 && onCopyField && (
                  <button
                    type="button"
                    aria-label="Sao chép số liên hệ hiển thị"
                    onClick={() =>
                      onCopyField(displayPhones.join(", "), "số liên hệ")
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-semibold text-stone-600 transition-colors hover:border-[#cda533] hover:text-stone-900"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                )}
              </div>
              {displayPhones.length === 0 ? (
                <p className="text-xs font-medium text-stone-500">
                  {knownValue(apartment.landlordPhoneNumber)}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {displayPhones.map((phone, idx) => (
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
              )}
            </div>

            {isDirector && (
              <LandlordContact id={apartment.id} editable compactView />
            )}
          </div>

          {/* Bảng hàng nội bộ (chỉ Admin, Giám đốc & CTV dẫn khách) */}
          {safeInventorySheetUrl && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/90 bg-emerald-50/55 px-4 py-3">
              <div className="min-w-0 space-y-0.5">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-900/80">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                  Bảng hàng nguồn
                </p>
                <p className="truncate text-xs font-medium text-emerald-950/80">
                  {getInventorySheetDisplayLabel(safeInventorySheetUrl)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={safeInventorySheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở Bảng hàng
                </a>
                {onCopyField && (
                  <button
                    type="button"
                    aria-label="Sao chép link Bảng hàng"
                    onClick={() =>
                      onCopyField(safeInventorySheetUrl, "link Bảng hàng")
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-900 transition-colors hover:border-emerald-400 hover:bg-emerald-50"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Ghi chú chi tiết & Xem trước bản SEO */}
          <div className="space-y-2.5 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-stone-600">
                Nội dung căn hộ
              </p>
              {description && (
                <div
                  role="tablist"
                  aria-label="Chế độ xem nội dung căn hộ"
                  className="inline-flex rounded-xl border border-stone-200 bg-stone-100/80 p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adminNotesTab === "raw"}
                    onClick={() => setAdminNotesTab("raw")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                      adminNotesTab === "raw"
                        ? "bg-white text-stone-900 shadow-2xs"
                        : "text-stone-500 hover:text-stone-800"
                    }`}
                  >
                    <FileText className="h-3 w-3" />
                    Ghi chú nội bộ
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adminNotesTab === "seo"}
                    onClick={() => setAdminNotesTab("seo")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                      adminNotesTab === "seo"
                        ? "bg-white text-stone-900 shadow-2xs"
                        : "text-stone-500 hover:text-stone-800"
                    }`}
                  >
                    <Eye className="h-3 w-3" />
                    Bản khách thấy (SEO)
                  </button>
                </div>
              )}
            </div>

            {adminNotesTab === "seo" && description ? (
              <div className="rounded-xl border border-stone-200/80 bg-[#faf9f6] p-4 md:p-5 prose prose-stone max-w-none text-[14px] leading-7 prose-headings:font-body prose-headings:font-bold prose-headings:tracking-tight prose-headings:text-stone-900 prose-h2:text-base prose-h2:mt-4 prose-h2:mb-2 prose-li:my-0.5">
                <ReactMarkdown>{description}</ReactMarkdown>
              </div>
            ) : (
              <div className="space-y-2.5 rounded-xl border border-stone-200/80 bg-stone-50/70 p-4 md:p-5">
                {apartment.design?.trim() && (
                  <p className="text-xs font-medium text-stone-700 border-b border-stone-200/70 pb-2">
                    <strong className="text-stone-900">Thiết kế:</strong>{" "}
                    {apartment.design}
                  </p>
                )}
                <div className="whitespace-pre-wrap text-[14px] leading-7 text-stone-800">
                  {apartment.details || "Chưa có ghi chú chi tiết."}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  ) : (
    <section
      id="tong-quan"
      aria-labelledby="tong-quan-title"
      className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10"
    >
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">
        {locale === "en" ? "Living space" : "Không gian sống"}
      </p>
      <h2
        id="tong-quan-title"
        className="mb-4 font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]"
      >
        {p.overviewTitle}
      </h2>
      <p className="mb-5 max-w-2xl text-[15px] leading-7 text-stone-600 md:text-base">
        {introduction}
      </p>
      {apartment.design?.trim() && (
        <p className="mb-5 text-sm leading-6 text-stone-700">
          <strong>{locale === "en" ? "Design:" : "Thiết kế:"}</strong> {apartment.design}
        </p>
      )}
      {isCollaborator ? (
        <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/80 bg-[#faf7f0] px-5 py-3.5">
            <h3 className="text-sm md:text-base font-bold text-stone-900">
              Thông tin nội bộ (CTV)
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
            <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
              <p className="text-xs font-medium text-amber-900/70">Hoa hồng CTV</p>
              <p className="mt-1 font-semibold text-stone-900">{commissionLabel}</p>
            </div>
            {isAgent && safeInventorySheetUrl && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200/90 bg-emerald-50/55 px-4 py-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                    <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                    Bảng hàng nguồn
                  </p>
                  <p className="text-xs text-emerald-900/80">
                    {getInventorySheetDisplayLabel(safeInventorySheetUrl)} · Dành cho CTV dẫn khách
                  </p>
                </div>
                <a
                  href={safeInventorySheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở Bảng hàng
                </a>
              </div>
            )}
            <div className="whitespace-pre-wrap rounded-xl border border-stone-200/80 bg-stone-50/80 p-4 md:p-5 text-[14px] md:text-[15px] leading-7 text-stone-700">
              {apartment.details || "Chưa có ghi chú chi tiết."}
            </div>
          </div>
        </div>
      ) : (
        <div className="prose prose-stone max-w-none text-[15px] leading-7 prose-p:leading-7 prose-headings:font-body prose-headings:font-bold prose-headings:tracking-tight prose-headings:text-stone-900 prose-h1:text-lg prose-h1:mt-6 prose-h1:mb-3 prose-h2:text-base prose-h2:mt-5 prose-h2:mb-2.5 prose-h3:text-[15px] prose-h3:mt-4 prose-h3:mb-2 prose-li:my-1 md:text-base">
          {showEnFallbackNotice && (
            <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs font-medium text-amber-900 not-prose">
              {p.enFallbackNotice}
            </p>
          )}
          {description ? (
            <ReactMarkdown>{description}</ReactMarkdown>
          ) : (
            <p>
              {locale === "en"
                ? "Description is being updated. Please contact us for details."
                : "Thông tin mô tả đang được cập nhật. Vui lòng liên hệ để được tư vấn."}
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
        {locale === "en" ? "Worth noting" : "Điều đáng chú ý"}
      </p>
      <h2
        id="diem-noi-bat-title"
        className="mb-5 font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]"
      >
        {p.highlightsTitle}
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

  const hasUtilityFees = Boolean(
    apartment.electricityFee?.trim() ||
      apartment.waterFee?.trim() ||
      apartment.serviceFees?.trim() ||
      apartment.internetFee?.trim() ||
      apartment.pricingBreakdown,
  );

  const serviceBreakdownItems =
    apartment.pricingBreakdown?.serviceFee?.breakdown || [];
  const legacyServiceLines =
    serviceBreakdownItems.length === 0 && apartment.serviceFees?.includes("\n")
      ? apartment.serviceFees
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(1)
      : [];
  const serviceDetailCount =
    serviceBreakdownItems.length > 0
      ? serviceBreakdownItems.length
      : legacyServiceLines.length;
  const serviceOtherUnitCount =
    apartment.pricingBreakdown?.serviceFee?.otherUnitCount ||
    legacyServiceLines.length;
  const servicePrimaryDisplay =
    apartment.pricingBreakdown?.serviceFee?.display ||
    apartment.serviceFees?.split(/\r?\n/)[0]?.trim() ||
    "";

  const utilityRows = [
    {
      key: "electricity",
      label: feeSummary.coreRows[0].label,
      value: feeSummary.coreRows[0].hasValue ? feeSummary.coreRows[0].value : "",
      icon: Zap,
    },
    {
      key: "water",
      label: feeSummary.coreRows[1].label,
      value: feeSummary.coreRows[1].hasValue ? feeSummary.coreRows[1].value : "",
      icon: Droplets,
    },
    {
      key: "serviceFee",
      label: feeSummary.coreRows[3].label,
      value: feeSummary.coreRows[3].hasValue ? feeSummary.coreRows[3].value : "",
      icon: ReceiptText,
    },
    {
      key: "wifi",
      label: feeSummary.coreRows[2].label,
      value: feeSummary.coreRows[2].hasValue ? feeSummary.coreRows[2].value : "",
      icon: Wifi,
    },
  ];
  const localizedExtraItems = feeSummary.extraItems;
  const localizedDetailCount = localizedExtraItems.length;

  const pricingSection = !isCollaborator && (
    <section
      id="chi-phi"
      aria-labelledby="chi-phi-title"
      className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10"
    >
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#9b8052]">
        {locale === "en" ? "Transparent pricing" : "Minh bạch hợp đồng"}
      </p>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2
            id="chi-phi-title"
            className="font-airbnb text-2xl font-semibold tracking-tight text-stone-900 md:text-[28px]"
          >
            {p.pricingTitle}
          </h2>
          <p className="mt-1 text-sm leading-6 text-stone-600">
            {p.pricingSubtitle}
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-[#faf7f0] px-5 py-5 md:px-6">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              {p.baseRentLabel}
            </span>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <strong className="text-2xl font-bold tracking-tight text-stone-900 md:text-[26px]">
                {formattedPrice}
              </strong>
              <span className="text-sm text-stone-500">{p.perMonth}</span>
            </div>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-800 shadow-2xs">
            <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600" />
            {p.zeroBrokerBadge}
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
                {knownValueLocalized(value)}
              </dd>
            </div>
          ))}
          <div className="flex items-start justify-between gap-4 py-3 text-sm">
            <dt className="flex shrink-0 items-center gap-2 text-stone-600">
              <BadgeCheck aria-hidden="true" className="h-4 w-4 text-emerald-600" />
              {p.consultingFeeLabel}
            </dt>
            <dd className="text-right font-semibold text-emerald-700">
              {locale === "en"
                ? currency === "USD"
                  ? "Free ($0)"
                  : "Free"
                : p.consultingFeeValue}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-4 py-3 text-sm">
            <dt className="flex shrink-0 items-center gap-2 text-stone-600">
              <Clock aria-hidden="true" className="h-4 w-4 text-[#9b8052]" />
              {p.statusLabel}
            </dt>
            <dd className="text-right font-semibold text-stone-900">
              {(() => {
                const availLabel = localizeAvailabilityText(
                  availability.state,
                  availability.label,
                  locale,
                );
                // Khách chỉ cần thấy "Đang trống"; ngày xác nhận chỉ hiện ở khu vực quản trị.
                return availLabel;
              })()}
            </dd>
          </div>
        </dl>

        {hasUtilityFees && (
          <div className="border-t border-stone-200 px-5 py-4 md:px-6">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#2D4A3E]">
              {p.feesTitle}
            </p>
            <div className="divide-y divide-stone-100">
              {utilityRows.map(({ key, label, value, icon: Icon }) => (
                <div key={key} className="py-2.5 text-sm">
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex min-w-0 items-center gap-2 text-stone-600">
                      <Icon
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-[#2D4A3E]"
                      />
                      <span className="truncate">{label}</span>
                      {key === "serviceFee" && serviceOtherUnitCount > 0 && (
                        <span className="hidden shrink-0 rounded-full border border-[#CDA533]/50 bg-[#FAF7F0] px-2 py-0 text-[11px] font-semibold text-[#8A6D1B] sm:inline-flex">
                          + {serviceOtherUnitCount}{" "}
                          {locale === "en" ? "other fees" : "phụ phí khác"}
                        </span>
                      )}
                    </span>
                    <div className="flex shrink-0 items-center gap-2 text-right">
                      <span className="font-semibold tabular-nums text-stone-900">
                        {value || p.negotiable}
                      </span>
                      {key === "serviceFee" && localizedDetailCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setFeeBreakdownOpen((prev) => !prev)}
                          className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#2D4A3E] hover:underline"
                        >
                          {p.feeDetails} ({localizedDetailCount})
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform duration-200 ${
                              feeBreakdownOpen ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      )}
                    </div>
                  </div>

                  {key === "serviceFee" && serviceOtherUnitCount > 0 && (
                    <div className="mt-1 sm:hidden">
                      <span className="inline-flex rounded-full border border-[#CDA533]/50 bg-[#FAF7F0] px-2 py-0 text-[11px] font-semibold text-[#8A6D1B]">
                        + {serviceOtherUnitCount}{" "}
                        {locale === "en" ? "other fees" : "phụ phí khác"}
                      </span>
                    </div>
                  )}

                  {key === "serviceFee" &&
                    feeBreakdownOpen &&
                    localizedDetailCount > 0 && (
                      <ul className="mt-2.5 space-y-1.5 rounded-xl border border-[#D4E2DC]/80 bg-[#F9FBFA] px-3.5 py-2.5 text-xs text-stone-700">
                        {localizedExtraItems.map((item, idx) => (
                          <li
                            key={`${item.label}-${idx}`}
                            className="flex items-center justify-between gap-3"
                          >
                            <span className="truncate">{item.label}</span>
                            <span className="shrink-0 font-semibold tabular-nums text-stone-900">
                              {item.display}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                </div>
              ))}
            </div>
          </div>
        )}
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
          <div className="grid grid-cols-2 divide-stone-100 sm:grid-cols-3 md:divide-x">
            {facts.map(({ label, value, icon: Icon, isCode }, index) => (
              <div
                key={label}
                className={`flex min-w-0 items-center gap-2.5 px-3 py-3 md:px-3.5 md:py-3.5 ${
                  index >= 2 ? "border-t border-stone-100" : ""
                } ${index >= 3 ? "sm:border-t" : "sm:border-t-0"} ${index % 2 === 1 ? "border-l border-stone-100 sm:border-l-0" : ""}`}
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

        {!isAdmin && (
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
        )}
      </div>

      {/* Bố cục theo vai trò:
          - CTV / Admin / Giám đốc: đưa Tổng quan căn hộ (kèm Thông tin nội bộ) lên ngay dưới thanh thông số và bỏ bảng chi phí điện nước/cọc.
          - Khách thuê: giữ bảng Chi phí thực tế → Điểm nổi bật → Tổng quan căn hộ. */}
      {isCollaborator ? (
        <>
          {overviewSection}
          {highlightsSection}
          <PdpLocationMap apartment={apartment} publicGeo={publicGeo} />
        </>
      ) : (
        <>
          {pricingSection}

          {/* Bảng tiện nghi 2 cột: Có / Chưa ghi nhận (tạm ẩn qua SHOW_AMENITIES_SECTION) */}
          {SHOW_AMENITIES_SECTION && (
            <section
              id="tien-nghi"
              aria-labelledby="tien-nghi-title"
              className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10"
            >
              <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-[#B89124]">
                Trang bị theo tin đăng
              </p>
              <h2
                id="tien-nghi-title"
                className="mb-4 font-headline text-2xl font-bold tracking-tight text-[#1E332A]"
              >
                Tiện nghi căn hộ
              </h2>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-2xl border border-[#2D4A3E]/20 bg-[#F3F6F4] p-4">
                  <p className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#2D4A3E]">
                    <Check className="h-4 w-4 text-[#2D4A3E]" />
                    Có ghi nhận ({amenityChecklist.available.length})
                  </p>
                  {amenityChecklist.available.length > 0 ? (
                    <ul className="space-y-2 text-sm text-stone-800">
                      {amenityChecklist.available.map((item) => (
                        <li key={item} className="flex items-center gap-2">
                          <Check className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-stone-500">
                      Đang cập nhật chi tiết tiện nghi — vui lòng hỏi chuyên viên
                      khi xem nhà.
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-stone-200 bg-[#FAFBF9] p-4">
                  <p className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-500">
                    <X className="h-4 w-4 text-stone-400" />
                    Chưa ghi nhận / Cần xác nhận ({amenityChecklist.unconfirmed.length})
                  </p>
                  <ul className="space-y-2 text-sm text-stone-500">
                    {amenityChecklist.unconfirmed.map((item) => (
                      <li key={item} className="flex items-center gap-2">
                        <X className="h-4 w-4 shrink-0 text-stone-400" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}

          {highlightsSection}
          {overviewSection}

          {/* Bản đồ nhỏ khu vực tương đối ~200m (MapLibre + OpenFreeMap 0đ, không lộ số nhà) */}
          <PdpLocationMap apartment={apartment} publicGeo={publicGeo} />

          {/* Thẻ quy trình thuê 4 bước gọn gàng */}
          <section className="rounded-2xl border border-[#CDA533]/35 bg-[#F7F8F5] p-5">
            <h2 className="font-headline text-lg font-bold text-[#1E332A]">
              {locale === "en"
                ? "4-step viewing & lease process"
                : "Quy trình xem nhà & ký hợp đồng 4 bước"}
            </h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
              {(locale === "en"
                ? [
                    { n: "01", t: "Book a free viewing" },
                    { n: "02", t: "On-site tour & basic fire safety check" },
                    { n: "03", t: "Review transparent VND fee sheet" },
                    { n: "04", t: "Sign directly & residency registration support" },
                  ]
                : [
                    { n: "01", t: "Chốt lịch xem miễn phí" },
                    { n: "02", t: "Khảo sát thực tế & PCCC cơ bản" },
                    { n: "03", t: "Đối chiếu bảng chi phí VND" },
                    { n: "04", t: "Ký trực tiếp & hỗ trợ tạm trú" },
                  ]
              ).map((step) => (
                <div
                  key={step.n}
                  className="rounded-xl border border-stone-200/80 bg-white px-3.5 py-3"
                >
                  <span className="text-xs font-bold text-[#B89124] tabular-nums">
                    {locale === "en" ? `Step ${step.n}` : `Bước ${step.n}`}
                  </span>
                  <p className="mt-1 text-sm font-semibold text-[#1E332A]">
                    {step.t}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
