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
import { buildApartmentPath } from "@/lib/apartment-url";
import {
  getPublicApartmentById as getPublicApartmentByIdUncached,
  getRelatedApartments,
} from "@/lib/data";
import { buildApartmentJsonLd } from "@/lib/structured-data";

const getPublicApartmentById = cache(getPublicApartmentByIdUncached);

type PageProps = {
  params: Promise<{ id: string }>;
};

/** Literal bắt buộc — Next.js không theo dõi import (invalid-page-config). Đồng bộ với LISTING_REVALIDATE. */
export const revalidate = 600;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { id } = await params;
  const apartment = await getPublicApartmentById(id);

  if (!apartment) {
    return buildApartmentNotFoundMetadata();
  }

  return buildApartmentPageMetadata(apartment, buildApartmentPath(apartment), {
    locale: "vi",
  });
}

export default async function ApartmentPage({ params }: PageProps) {
  const { id } = await params;
  const apartment = await getPublicApartmentById(id);

  if (!apartment) {
    notFound();
  }

  const targetPath = buildApartmentPath(apartment);
  if (targetPath.startsWith("/can-ho/")) {
    permanentRedirect(targetPath);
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
