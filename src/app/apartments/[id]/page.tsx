import { cache } from "react";
import { Metadata } from "next";
import { notFound } from "next/navigation";
import ApartmentDetailsPageClient from "@/components/apartment-details-page-client";
import { JsonLd } from "@/components/json-ld";
import { SITE } from "@/lib/site";
import { buildApartmentJsonLd } from "@/lib/structured-data";
import { cleanSeoTitle, stripSensitiveSeoText } from "@/lib/seo-content-cleaner";
import {
  toApartmentCardPayload,
  toPublicApartment,
} from "@/lib/apartment-mapper";
import {
  getApartmentById as getApartmentByIdUncached,
  getRelatedApartments,
} from "@/lib/data";

const getApartmentById = cache(getApartmentByIdUncached);

type PageProps = {
  params: Promise<{ id: string }>;
};

/** Literal bắt buộc — Next.js không theo dõi import (invalid-page-config). Đồng bộ với LISTING_REVALIDATE. */
export const revalidate = 120;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { id } = await params;
  const apartment = await getApartmentById(id);

  if (!apartment) {
    return {
      title: "Căn hộ không tồn tại | Hanoi Residences",
      description:
        "Rất tiếc, thông tin căn hộ bạn tìm kiếm không tồn tại hoặc đã bị gỡ bỏ.",
      robots: { index: false, follow: false },
    };
  }

  const publicApartment = toPublicApartment(apartment);

  // Ưu tiên tuyệt đối cho tiêu đề và mô tả SEO do AI tạo nằm bên trong object aiContent (lọc sạch thông tin nội bộ nếu có)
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
  const canonicalPath = `/apartments/${id}`;

  return {
    title: title,
    description: description,
    authors: [{ name: SITE.founderName, url: SITE.sameAs[0] }],
    openGraph: {
      title: title,
      description: description,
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
      title: title,
      description: description,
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

export default async function ApartmentPage({ params }: PageProps) {
  const { id } = await params;

  const apartment = await getApartmentById(id);

  if (!apartment) {
    notFound();
  }

  const publicApartment = toPublicApartment(apartment);
  const relatedApartments = await getRelatedApartments(apartment);
  const publicRelated = relatedApartments.map(toApartmentCardPayload);

  return (
    <>
      <JsonLd
        id="schema-apartment"
        data={buildApartmentJsonLd(publicApartment)}
      />

      <ApartmentDetailsPageClient
        initialApartment={publicApartment}
        initialRelated={publicRelated}
      />
    </>
  );
}
