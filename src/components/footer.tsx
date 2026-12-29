"use client";

import Link from "next/link";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { PUBLIC_UI_COPY, localizeDistrictName } from "@/lib/i18n";
import { localizeHref } from "@/lib/i18n-routes";
import {
  Phone,
  Mail,
  MapPin,
  Clock,
  Facebook,
  Instagram,
} from "lucide-react";
import { ZaloSvgIcon } from "@/components/icons/zalo-icon";
import { PUBLIC_MAP_ENABLED } from "@/lib/constants";
import { SITE, SITE_PATHS } from "@/lib/site";
import { districtPath } from "@/lib/districts";
import { HOTLINE_TEL_HREF, ZALO_PHONE_NUMBER } from "@/lib/zalo-contact";

const FOOTER_DISTRICTS = [
  "Đống Đa",
  "Thanh Xuân",
  "Ba Đình",
  "Cầu Giấy",
  "Hai Bà Trưng",
  "Tây Hồ",
  "Hoàn Kiếm",
  "Nam Từ Liêm",
] as const;

export default function Footer() {
  const { locale } = useLocaleCurrency();
  const f = PUBLIC_UI_COPY[locale].footer;
  return (
    <footer className="border-t border-[#CDA533]/25 bg-[#1E332A] text-stone-100">
      <div className="container mx-auto overflow-x-hidden px-4 py-12 lg:py-14">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-3 lg:gap-12">
          {/* Cột 1: Thương hiệu & Liên hệ văn phòng */}
          <div className="space-y-4">
            <div>
              <h2 className="font-headline text-2xl font-bold tracking-tight text-white">
                {SITE.name}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-stone-300">
                {f.tagline}
              </p>
            </div>

            <ul className="space-y-2.5 text-sm text-stone-200">
              <li className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#CDA533]" />
                <span>
                  {localizeDistrictName(SITE.streetAddress, locale)},{" "}
                  {localizeDistrictName(SITE.addressLocality, locale)},{" "}
                  {localizeDistrictName(SITE.addressRegion, locale)}
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#CDA533]" />
                <span>
                  {f.hoursPrefix} {SITE.openingHours.opens} –{" "}
                  {SITE.openingHours.closes} {f.days}
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-[#CDA533]" />
                <a
                  href={HOTLINE_TEL_HREF}
                  className="font-semibold tabular-nums transition-colors hover:text-[#F1D47E]"
                >
                  {SITE.telephoneDisplay}
                </a>
              </li>
              <li className="flex items-start gap-2.5">
                <ZaloSvgIcon size={18} className="mt-0.5 shrink-0" />
                <a
                  href={`https://zalo.me/${ZALO_PHONE_NUMBER}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tabular-nums transition-colors hover:text-[#F1D47E]"
                >
                  Zalo: {ZALO_PHONE_NUMBER}
                </a>
              </li>
              <li className="flex items-start gap-2.5">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#CDA533]" />
                <a
                  href={`mailto:${SITE.email}`}
                  className="break-all transition-colors hover:text-[#F1D47E]"
                >
                  {SITE.email}
                </a>
              </li>
            </ul>

            <div className="flex gap-3 pt-1">
              {SITE.sameAs[0] && (
                <a
                  href={SITE.sameAs[0]}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-stone-200 transition-colors hover:border-[#CDA533] hover:text-[#F1D47E]"
                  aria-label={locale === "en" ? "Facebook page" : "Trang Facebook"}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Facebook className="h-4 w-4" />
                </a>
              )}
              {SITE.sameAs[1] && (
                <a
                  href={SITE.sameAs[1]}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-stone-200 transition-colors hover:border-[#CDA533] hover:text-[#F1D47E]"
                  aria-label={locale === "en" ? "Instagram page" : "Trang Instagram"}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Instagram className="h-4 w-4" />
                </a>
              )}
              <a
                href={`https://zalo.me/${ZALO_PHONE_NUMBER}`}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-stone-200 transition-colors hover:border-[#CDA533] hover:text-[#F1D47E]"
                aria-label={locale === "en" ? "Chat on Zalo" : "Nhắn Zalo"}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ZaloSvgIcon size={20} />
              </a>
            </div>
          </div>

          {/* Cột 2: Khu vực cho thuê (SEO 8 quận nội đô) */}
          <div>
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-[#F1D47E]">
              {f.districtsHeading}
            </h3>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm text-stone-200">
              {FOOTER_DISTRICTS.map((name) => (
                <li key={name}>
                  <Link
                    href={localizeHref(districtPath(name), locale)}
                    className="transition-colors hover:text-[#F1D47E]"
                  >
                    {f.districtItem(localizeDistrictName(name, locale))}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/10 pt-4 text-sm text-stone-300">
              <Link
                href={localizeHref(SITE_PATHS.search, locale)}
                className="transition-colors hover:text-[#F1D47E]"
              >
                {f.allApartments}
              </Link>
              {PUBLIC_MAP_ENABLED && (
                <Link
                  href={localizeHref("/tim-kiem?view=map", locale)}
                  className="transition-colors hover:text-[#F1D47E]"
                >
                  {f.map}
                </Link>
              )}
              <Link
                href="/submit-apartment"
                className="transition-colors hover:text-[#F1D47E]"
              >
                {f.listProperty}
              </Link>
            </div>
          </div>

          {/* Cột 3: Hỗ trợ & Pháp lý */}
          <div>
            <h3 className="mb-4 text-sm font-bold uppercase tracking-wider text-[#F1D47E]">
              {f.supportHeading}
            </h3>
            <ul className="space-y-3 text-sm text-stone-200">
              <li>
                <Link
                  href={localizeHref(SITE_PATHS.about, locale)}
                  className="transition-colors hover:text-[#F1D47E]"
                >
                  {f.about}
                </Link>
              </li>
              <li>
                <Link
                  href={localizeHref(SITE_PATHS.faq, locale)}
                  className="transition-colors hover:text-[#F1D47E]"
                >
                  {f.faq}
                </Link>
              </li>
              <li>
                <Link
                  href={localizeHref(SITE_PATHS.privacy, locale)}
                  className="transition-colors hover:text-[#F1D47E]"
                >
                  {f.privacy}
                </Link>
              </li>
              <li>
                <Link
                  href={localizeHref(SITE_PATHS.terms, locale)}
                  className="transition-colors hover:text-[#F1D47E]"
                >
                  {f.terms}
                </Link>
              </li>
              <li>
                <Link
                  href={SITE_PATHS.partnerRegister}
                  className="transition-colors hover:text-[#F1D47E]"
                >
                  {f.partner}
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-stone-300 md:flex-row md:pr-20">
          <p>
            &copy; {new Date().getFullYear()} {SITE.name}. {f.rights}
          </p>

          <div className="flex items-center gap-2">
            <a
              href="https://www.dmca.com/Protection/Status.aspx?ID=a6b9ac16-e5b4-48be-b3c0-2fb3a6f9ff25"
              title={
                locale === "en"
                  ? "DMCA Content Protection Status"
                  : "Chứng nhận bảo vệ nội dung DMCA"
              }
              className="dmca-badge"
              target="_blank"
              rel="noopener noreferrer"
            >
              <img
                src="https://images.dmca.com/Badges/DMCA_logo-grn-btn100w.png?ID=a6b9ac16-e5b4-48be-b3c0-2fb3a6f9ff25"
                alt={
                  locale === "en"
                    ? "DMCA Content Protection Status"
                    : "Chứng nhận bảo vệ nội dung DMCA"
                }
              />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
