import type { Metadata } from "next";
import { cleanSeoTitle, stripSensitiveSeoText } from "./seo-content-cleaner";
import { SITE } from "./site";
import type { Apartment } from "./types";

export function buildApartmentNotFoundMetadata(): Metadata {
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
): Metadata {
  const fallbackTitle = `${publicApartment.title} - ${publicApartment.district} | Hanoi Residences`;
  const title =
    cleanSeoTitle(publicApartment.aiContent?.seoTitle, publicApartment.district) ||
    fallbackTitle;

  const rawDescription =
    publicApartment.aiContent?.seoDescription ||
    publicApartment.aiContent?.description ||
    publicApartment.details ||
    "";
  const cleanedDescription = stripSensitiveSeoText(rawDescription)
    .replace(/^#{1,4}\s+/gm, "")
    .replace(/^\-\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  const description =
    (cleanedDescription.length > 260
      ? `${cleanedDescription.slice(0, 257).trim()}...`
      : cleanedDescription) ||
    "Nền tảng tìm thuê căn hộ uy tín tại Hà Nội. Khám phá ngay không gian lý tưởng để an cư.";

  const primaryImage = publicApartment.imageUrls?.[0] || SITE.ogImage;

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
        "x-default": canonicalPath,
      },
    },
  };
}
