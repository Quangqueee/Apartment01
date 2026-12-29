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
  getPublicApartmentById as getPublicApartmentByIdUncached,
  getPublicApartmentByPublicNumber as getPublicApartmentByPublicNumberUncached,
  getRelatedApartments,
} from "@/lib/data";
import { buildApartmentJsonLd } from "@/lib/structured-data";

const getPublicApartmentByPublicNumber = cache(
  getPublicApartmentByPublicNumberUncached,
);
const getPublicApartmentById = cache(getPublicApartmentByIdUncached);

const resolveEnApartment = cache(async (slug: string) => {
  const publicNumber = parseApartmentPublicNumberFromSlug(slug);
  if (publicNumber) {
    return getPublicApartmentByPublicNumber(publicNumber);
  }
  return getPublicApartmentById(slug);
});

type PageProps = {
  params: Promise<{ slug: string }>;
};

/** Literal required for Next.js segment config (aligned with LISTING_REVALIDATE). */
export const revalidate = 600;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const apartment = await resolveEnApartment(slug);
  if (!apartment) {
    return buildApartmentNotFoundMetadata("en");
  }

  return buildApartmentPageMetadata(
    apartment,
    buildApartmentPath(apartment, "en"),
    { locale: "en" },
  );
}

export default async function EnApartmentPage({ params }: PageProps) {
  const { slug } = await params;
  const apartment = await resolveEnApartment(slug);
  if (!apartment) {
    notFound();
  }

  const canonicalPath = buildApartmentPath(apartment, "en");
  if (`/en/apartments/${slug}` !== canonicalPath) {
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
        data={buildApartmentJsonLd(apartment, "en")}
      />

      <ApartmentDetailsPageClient
        initialApartment={apartment}
        initialRelated={publicRelated}
      />
    </>
  );
}
