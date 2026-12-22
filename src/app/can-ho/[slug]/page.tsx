import { cache } from "react";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import ApartmentDetailsPageClient from "@/components/apartment-details-page-client";
import { JsonLd } from "@/components/json-ld";
import { toApartmentCardPayload } from "@/lib/apartment-mapper";
import {
  buildApartmentNotFoundMetadata,
  buildApartmentPageMetadata,
} from "@/lib/apartment-page-metadata";
import {
  buildApartmentPath,
  parseApartmentPublicNumberFromSlug,
} from "@/lib/apartment-url";
import {
  getPublicApartmentByPublicNumber as getPublicApartmentByPublicNumberUncached,
  getRelatedApartments,
} from "@/lib/data";
import { buildApartmentJsonLd } from "@/lib/structured-data";

const getPublicApartmentByPublicNumber = cache(
  getPublicApartmentByPublicNumberUncached,
);

type PageProps = {
  params: Promise<{ slug: string }>;
};

/** Literal bắt buộc — Next.js không theo dõi import (invalid-page-config). Đồng bộ với LISTING_REVALIDATE. */
export const revalidate = 120;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const publicNumber = parseApartmentPublicNumberFromSlug(slug);
  if (!publicNumber) {
    return buildApartmentNotFoundMetadata();
  }

  const apartment = await getPublicApartmentByPublicNumber(publicNumber);
  if (!apartment) {
    return buildApartmentNotFoundMetadata();
  }

  return buildApartmentPageMetadata(apartment, buildApartmentPath(apartment));
}

export default async function CanHoPage({ params }: PageProps) {
  const { slug } = await params;
  const publicNumber = parseApartmentPublicNumberFromSlug(slug);
  if (!publicNumber) {
    notFound();
  }

  const apartment = await getPublicApartmentByPublicNumber(publicNumber);
  if (!apartment) {
    notFound();
  }

  const canonicalPath = buildApartmentPath(apartment);
  if (`/can-ho/${slug}` !== canonicalPath) {
    permanentRedirect(canonicalPath);
  }

  const relatedApartments = await getRelatedApartments(apartment);
  const publicRelated = relatedApartments.map(toApartmentCardPayload);
  const lcpImageUrl = apartment.imageUrls?.[0];

  return (
    <>
      {lcpImageUrl ? (
        <link
          rel="preload"
          as="image"
          href={lcpImageUrl}
          fetchPriority="high"
        />
      ) : null}
      <JsonLd
        id="schema-apartment"
        data={buildApartmentJsonLd(apartment)}
      />

      <ApartmentDetailsPageClient
        initialApartment={apartment}
        initialRelated={publicRelated}
      />
    </>
  );
}
