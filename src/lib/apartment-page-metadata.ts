import type { Metadata } from "next";
import { buildApartmentPath } from "./apartment-url";
import {
  formatRentPrice,
  localizeDistrictName,
  localizeRoomTypeLabel,
  type Locale,
} from "./i18n";
import {
  cleanSeoTitle,
  maskPublicAddressInText,
  stripSensitiveSeoText,
} from "./seo-content-cleaner";
import { isEnApartmentIndexable } from "./seo-en-quality";
import { SITE } from "./site";
import type { Apartment } from "./types";

function cleanDescriptionSnippet(raw: string): string {
  const cleaned = stripSensitiveSeoText(raw)
    .replace(/^#{1,4}\s+/gm, "")
    .replace(/^[-*•✓]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.length > 260
    ? `${cleaned.slice(0, 257).trim()}...`
    : cleaned;
}

export function buildApartmentNotFoundMetadata(locale: Locale = "vi"): Metadata {
  if (locale === "en") {
    return {
      title: "Apartment Not Found | Hanoi Residences",
      description:
        "Sorry, the apartment listing you are looking for does not exist or has been removed.",
      robots: { index: false, follow: false },
    };
  }
  return {
    title: "Căn hộ không tồn tại | Hanoi Residences",
    description:
      "Rất tiếc, thông tin căn hộ bạn tìm kiếm không tồn tại hoặc đã bị gỡ bỏ.",
    robots: { index: false, follow: false },
  };
}

export function buildApartmentPageMetadata(
  publicApartment: Apartment,
  canonicalPath: string,
  options?: { locale?: Locale; includeEnAlternate?: boolean },
): Metadata {
  const locale: Locale = options?.locale ?? "vi";
  const enIndexable =
    typeof options?.includeEnAlternate === "boolean"
      ? options.includeEnAlternate
      : isEnApartmentIndexable(publicApartment);
  const viPath = buildApartmentPath(publicApartment, "vi");
  const enPath = buildApartmentPath(publicApartment, "en");
  const primaryImage = publicApartment.imageUrls?.[0] || SITE.ogImage;

  if (locale === "en") {
    const districtEn =
      localizeDistrictName(publicApartment.district || "", "en").trim() ||
      "Hanoi";
    const safePublicTitle =
      cleanSeoTitle(
        stripSensitiveSeoText(
          maskPublicAddressInText(
            publicApartment.title,
            publicApartment.district,
            publicApartment.address,
          ),
        ),
        publicApartment.district,
      ) || `Apartment in ${districtEn}`;

    const rawEnSeoTitle = publicApartment.aiContent?.en?.seoTitle;
    const cleanedEnSeoTitle = rawEnSeoTitle
      ? cleanSeoTitle(
          stripSensitiveSeoText(
            maskPublicAddressInText(
              rawEnSeoTitle,
              publicApartment.district,
              publicApartment.address,
            ),
          ),
          publicApartment.district,
        )
      : "";
    const title =
      cleanedEnSeoTitle ||
      `${safePublicTitle} for Rent in ${districtEn}, Hanoi | Hanoi Residences`;

    const rawEnDescription =
      publicApartment.aiContent?.en?.seoDescription ||
      publicApartment.aiContent?.en?.description ||
      "";
    const maskedEnDescription = rawEnDescription
      ? maskPublicAddressInText(
          rawEnDescription,
          publicApartment.district,
          publicApartment.address,
        )
      : "";
    const roomLabel = localizeRoomTypeLabel(
      publicApartment.roomType,
      "Apartment",
      "en",
    );
    const areaPart =
      typeof publicApartment.area === "number" && publicApartment.area > 0
        ? ` (${Math.round(publicApartment.area)}m²)`
        : "";
    const priceLabel = formatRentPrice(publicApartment.price, "VND", "en");
    const pricePart =
      priceLabel && priceLabel !== "Contact"
        ? `Transparent rent ${priceLabel}/month`
        : "Transparent monthly VND rent";
    const fallbackEnDescription = `${roomLabel}${areaPart} for rent in ${districtEn}, Hanoi. ${pricePart}, verified on-site photos, 0% tenant brokerage fee.`;

    const description =
      cleanDescriptionSnippet(maskedEnDescription) || fallbackEnDescription;

    return {
      title,
      description,
      authors: [{ name: SITE.founderName, url: SITE.sameAs[0] }],
      ...(enIndexable ? {} : { robots: { index: false, follow: true } }),
      openGraph: {
        title,
        description,
        url: `${SITE.url}${canonicalPath}`,
        siteName: SITE.name,
        images: [
          {
            url: primaryImage,
            width: 1200,
            height: 630,
            alt: safePublicTitle,
          },
        ],
        type: "article",
        locale: "en_US",
      },
      twitter: {
        card: "summary_large_image",
        title,
        description,
        images: [primaryImage],
      },
      alternates: {
        canonical: canonicalPath,
        languages: enIndexable
          ? {
              "vi-VN": viPath,
              en: canonicalPath,
              "x-default": viPath,
            }
          : {
              "vi-VN": viPath,
              "x-default": viPath,
            },
      },
    };
  }

  const fallbackTitle = `${publicApartment.title} - ${publicApartment.district} | Hanoi Residences`;
  const title =
    cleanSeoTitle(publicApartment.aiContent?.seoTitle, publicApartment.district) ||
    fallbackTitle;

  const rawDescription =
    publicApartment.aiContent?.seoDescription ||
    publicApartment.aiContent?.description ||
    publicApartment.details ||
    "";
  const description =
    cleanDescriptionSnippet(rawDescription) ||
    "Nền tảng tìm thuê căn hộ uy tín tại Hà Nội. Khám phá ngay không gian lý tưởng để an cư.";

  return {
    title,
    description,
    authors: [{ name: SITE.founderName, url: SITE.sameAs[0] }],
    openGraph: {
      title,
      description,
      url: `${SITE.url}${canonicalPath}`,
      siteName: SITE.name,
      images: [
        {
          url: primaryImage,
          width: 1200,
          height: 630,
          alt: publicApartment.title,
        },
      ],
      type: "article",
      locale: SITE.locale,
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [primaryImage],
    },
    alternates: {
      canonical: canonicalPath,
      languages: {
        "vi-VN": canonicalPath,
        ...(enIndexable ? { en: enPath } : {}),
        "x-default": canonicalPath,
      },
    },
  };
}
