import type { Apartment, RoomType } from "@/lib/types";
import type { DistrictLanding } from "@/lib/districts";
import { FAQ_ITEMS, HOME_FAQ_ITEMS } from "@/lib/faq";
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";
import { buildApartmentPath } from "@/lib/apartment-url";
import { districtPath } from "@/lib/districts";
import { sanitizePublicDetails } from "@/lib/ctv-share-kit";
import {
  cleanSeoTitle,
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  sanitizeDisplayAddressFromExact,
  stripSensitiveSeoText,
} from "@/lib/seo-content-cleaner";

export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function organizationId() {
  return `${SITE.url}/#organization`;
}

function websiteId() {
  return `${SITE.url}/#website`;
}

export function getBedroomCount(roomType: RoomType): number {
  const map: Record<RoomType, number> = {
    studio: 0,
    "1n1k": 1,
    "2n1k": 2,
    "3n1k": 3,
    "4n1k": 4,
    duplex: 2,
    penthouse: 3,
    other: 1,
  };
  return map[roomType] ?? 1;
}

export function getRoomCount(roomType: RoomType): number {
  if (roomType === "studio") return 1;
  return getBedroomCount(roomType) + 1;
}

export function buildOrganizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "RealEstateAgent",
        "@id": organizationId(),
        name: SITE.name,
        alternateName: Array.from(
          new Set([
            SITE.name,
            "Hanoi Residence",
            "Hanoi Residences",
            "hanoiresidences.site",
            "hanoiresidences.com",
          ]),
        ),
        legalName: SITE.legalName,
        url: SITE.url,
        image: absoluteUrl(SITE.ogImage),
        logo: absoluteUrl("/favicon.ico"),
        telephone: SITE.telephone,
        email: SITE.email,
        priceRange: SITE.priceRange,
        areaServed: SITE.areaServed,
        knowsAbout: [
          "Cho thuê căn hộ dịch vụ tại Hà Nội",
          "Cho thuê chung cư cao cấp tại Hà Nội",
          "Cho thuê căn hộ ngắn hạn tại Hà Nội",
          "Cho thuê nhà nguyên căn tại Hà Nội",
          "Căn hộ cho người nước ngoài (expat) tại Tây Hồ, Ba Đình, Cầu Giấy, Đống Đa",
        ],
        sameAs: [...SITE.sameAs],
        address: {
          "@type": "PostalAddress",
          streetAddress: SITE.streetAddress,
          addressLocality: SITE.addressLocality,
          addressRegion: SITE.addressRegion,
          addressCountry: SITE.addressCountry,
        },
        geo: {
          "@type": "GeoCoordinates",
          latitude: SITE.geo.latitude,
          longitude: SITE.geo.longitude,
        },
        openingHoursSpecification: {
          "@type": "OpeningHoursSpecification",
          dayOfWeek: [
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
            "Sunday",
          ],
          opens: SITE.openingHours.opens,
          closes: SITE.openingHours.closes,
        },
        founder: {
          "@type": "Person",
          name: SITE.founderName,
          jobTitle: SITE.founderJobTitle,
          sameAs: SITE.sameAs[0],
        },
        contactPoint: {
          "@type": "ContactPoint",
          telephone: SITE.telephone,
          email: SITE.email,
          contactType: "customer service",
          areaServed: "VN",
          availableLanguage: ["Vietnamese", "English"],
        },
      },
      {
        "@type": "WebSite",
        "@id": websiteId(),
        url: SITE.url,
        name: SITE.name,
        alternateName: ["Hanoi Residence", "hanoiresidences.site"],
        description: SITE.description,
        inLanguage: SITE.language,
        publisher: { "@id": organizationId() },
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${SITE.url}${SITE_PATHS.search}?query={search_term_string}`,
          },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

export function buildFaqJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    name: `Câu hỏi thường gặp | ${SITE.name}`,
    mainEntity: FAQ_ITEMS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildHomeFaqJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    name: `Câu hỏi thường gặp khi thuê căn hộ tại Hà Nội | ${SITE.name}`,
    mainEntity: HOME_FAQ_ITEMS.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

function amenityFeatures(apartment: Apartment) {
  const features: Array<{
    "@type": "LocationFeatureSpecification";
    name: string;
    value?: boolean;
  }> = [];

  if (apartment.tags?.includes("pet_friendly")) {
    features.push({
      "@type": "LocationFeatureSpecification",
      name: "Cho phép nuôi thú cưng",
      value: true,
    });
  }
  if (apartment.tags?.includes("lake_view")) {
    features.push({
      "@type": "LocationFeatureSpecification",
      name: "View hồ",
      value: true,
    });
  }
  const cleanHighlights = dedupeApartmentHighlights(
    apartment.aiContent?.highlights,
    {
      tags: apartment.tags,
      includeTagLabels: false,
    },
  );
  for (const highlight of cleanHighlights) {
    features.push({
      "@type": "LocationFeatureSpecification",
      name: highlight,
    });
  }
  return features;
}

export function buildApartmentJsonLd(apartment: Apartment) {
  const pageUrl = absoluteUrl(buildApartmentPath(apartment));
  const priceVnd =
    typeof apartment.price === "number"
      ? apartment.price * 1_000_000
      : apartment.price;
  const rawDescription =
    apartment.aiContent?.seoDescription ||
    apartment.listingSummary ||
    (apartment.details
      ? sanitizePublicDetails(apartment.details).slice(0, 200)
      : "") ||
    "";
  const description = stripSensitiveSeoText(rawDescription) || SITE.description;
  const publicTitle =
    cleanSeoTitle(
      maskPublicAddressInText(
        apartment.title,
        apartment.district,
        apartment.address,
      ),
      apartment.district,
    ) || (apartment.district ? `Căn hộ tại ${apartment.district}` : "Căn hộ cho thuê");
  const publicName =
    cleanSeoTitle(
      maskPublicAddressInText(
        apartment.aiContent?.seoTitle || apartment.title,
        apartment.district,
        apartment.address,
      ),
      apartment.district,
    ) || publicTitle;
  const publicStreetAddress =
    sanitizeDisplayAddressFromExact(apartment.address) ||
    sanitizeDisplayAddressFromExact(apartment.title) ||
    (apartment.district ? `${apartment.district}, Hà Nội` : "Hà Nội");
  const images = (apartment.imageUrls || []).filter(Boolean);
  const bedrooms = getBedroomCount(apartment.roomType);
  const offerAvailability =
    apartment.status === "rented"
      ? "https://schema.org/SoldOut"
      : "https://schema.org/InStock";

  const apartmentNode: Record<string, unknown> = {
    "@type": "Apartment",
    "@id": `${pageUrl}#apartment`,
    name: publicName,
    url: pageUrl,
    description,
    numberOfRooms: getRoomCount(apartment.roomType),
    numberOfBedrooms: bedrooms,
    floorSize: {
      "@type": "QuantitativeValue",
      value: apartment.area,
      unitCode: "MTK",
    },
    address: {
      "@type": "PostalAddress",
      streetAddress: publicStreetAddress,
      addressLocality: apartment.district,
      addressRegion: SITE.addressRegion,
      addressCountry: SITE.addressCountry,
    },
    offers: {
      "@type": "Offer",
      url: pageUrl,
      availability: offerAvailability,
      priceCurrency: "VND",
      price: priceVnd,
      businessFunction: "http://purl.org/goodrelations/v1#LeaseOut",
      priceSpecification: {
        "@type": "UnitPriceSpecification",
        price: priceVnd,
        priceCurrency: "VND",
        unitText: "MONTH",
        referenceQuantity: {
          "@type": "QuantitativeValue",
          value: 1,
          unitCode: "MON",
        },
      },
      seller: { "@id": organizationId() },
    },
  };

  if (images.length > 0) {
    apartmentNode.image = images;
  }

  const amenities = amenityFeatures(apartment);
  if (amenities.length > 0) {
    apartmentNode.amenityFeature = amenities;
  }

  const listingNode: Record<string, unknown> = {
    "@type": "RealEstateListing",
    "@id": `${pageUrl}#listing`,
    name: publicName,
    url: pageUrl,
    description,
    inLanguage: SITE.language,
    publisher: { "@id": organizationId() },
    provider: { "@id": organizationId() },
    mainEntity: { "@id": `${pageUrl}#apartment` },
    offers: apartmentNode.offers,
  };
  if (images.length > 0) {
    listingNode.image = images[0];
  }

  const breadcrumbItems: Array<Record<string, unknown>> = [
    {
      "@type": "ListItem",
      position: 1,
      name: "Trang chủ",
      item: SITE.url,
    },
    {
      "@type": "ListItem",
      position: 2,
      name: "Căn hộ Hà Nội",
      item: absoluteUrl(SITE_PATHS.search),
    },
  ];
  if (apartment.district?.trim()) {
    breadcrumbItems.push({
      "@type": "ListItem",
      position: 3,
      name: `Quận ${apartment.district.trim()}`,
      item: absoluteUrl(districtPath(apartment.district.trim())),
    });
  }
  breadcrumbItems.push({
    "@type": "ListItem",
    position: breadcrumbItems.length + 1,
    name: publicTitle,
    item: pageUrl,
  });

  const graph: Array<Record<string, unknown>> = [
    listingNode,
    apartmentNode,
    {
      "@type": "BreadcrumbList",
      "@id": `${pageUrl}#breadcrumb`,
      itemListElement: breadcrumbItems,
    },
    {
      "@type": "FAQPage",
      "@id": `${pageUrl}#faq`,
      mainEntity: HOME_FAQ_ITEMS.slice(0, 3).map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.answer,
        },
      })),
    },
  ];

  const videoUrl = apartment.videoUrl?.trim();
  if (videoUrl && /^https?:\/\//i.test(videoUrl)) {
    graph.push({
      "@type": "VideoObject",
      "@id": `${pageUrl}#video`,
      name: `Video thực tế ${publicTitle}`,
      description,
      contentUrl: videoUrl,
      thumbnailUrl: images[0] || absoluteUrl(SITE.ogImage),
      publisher: { "@id": organizationId() },
    });
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}

export function buildDistrictSearchJsonLd({
  landing,
  apartments,
  totalResults,
  page,
  pageSize,
}: {
  landing: DistrictLanding;
  apartments: Apartment[];
  totalResults: number;
  page: number;
  pageSize: number;
}) {
  const pageUrl = absoluteUrl(`/${landing.slug}`);
  const startPosition = (Math.max(page, 1) - 1) * pageSize;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "ItemList",
        name: landing.title,
        description: landing.description,
        numberOfItems: totalResults,
        url: pageUrl,
        itemListElement: apartments.map((apartment, index) => ({
          "@type": "ListItem",
          position: startPosition + index + 1,
          url: absoluteUrl(buildApartmentPath(apartment)),
          name:
            cleanSeoTitle(
              maskPublicAddressInText(
                apartment.aiContent?.seoTitle || apartment.title,
                apartment.district,
                apartment.address,
              ),
              apartment.district,
            ) || apartment.title,
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Trang chủ",
            item: SITE.url,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Tìm kiếm căn hộ",
            item: absoluteUrl(SITE_PATHS.search),
          },
          {
            "@type": "ListItem",
            position: 3,
            name: landing.name,
            item: pageUrl,
          },
        ],
      },
    ],
  };
}
