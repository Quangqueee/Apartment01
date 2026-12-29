import type { Apartment, RoomType } from "@/lib/types";
import type { DistrictLanding } from "@/lib/districts";
import { districtPath } from "@/lib/districts";
import {
  FAQ_ITEMS,
  FAQ_ITEMS_EN,
  HOME_FAQ_ITEMS,
  HOME_FAQ_ITEMS_EN,
} from "@/lib/faq";
import {
  formatRentPrice,
  localizeDistrictName,
  localizeRoomTypeLabel,
  type Locale,
} from "@/lib/i18n";
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";
import { buildApartmentPath } from "@/lib/apartment-url";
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

function websiteId(locale: Locale = "vi") {
  return locale === "en" ? `${SITE.url}/en/#website` : `${SITE.url}/#website`;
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

export function buildOrganizationJsonLd(locale: Locale = "vi") {
  const isEn = locale === "en";
  const websiteUrl = isEn ? absoluteUrl("/en") : SITE.url;
  const searchTemplate = isEn
    ? `${SITE.url}/en/search?query={search_term_string}`
    : `${SITE.url}${SITE_PATHS.search}?query={search_term_string}`;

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
        knowsAbout: isEn
          ? [
              "Serviced apartments for rent in Hanoi",
              "Luxury condominiums for rent in Hanoi",
              "Short-term apartments for rent in Hanoi",
              "Whole houses for rent in Hanoi",
              "Expat apartments in Tay Ho, Ba Dinh, Cau Giay, Dong Da",
            ]
          : [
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
          addressLocality: isEn
            ? localizeDistrictName(SITE.addressLocality, "en")
            : SITE.addressLocality,
          addressRegion: isEn ? "Hanoi" : SITE.addressRegion,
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
          jobTitle: isEn ? "Leasing Advisor" : SITE.founderJobTitle,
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
        "@id": websiteId(locale),
        url: websiteUrl,
        name: SITE.name,
        alternateName: ["Hanoi Residence", "hanoiresidences.site"],
        description: isEn
          ? "Hanoi Residences — Verified apartments, serviced residences, and condominiums for rent in Hanoi with transparent monthly VND pricing and 0% tenant brokerage fee."
          : SITE.description,
        inLanguage: isEn ? "en" : SITE.language,
        publisher: { "@id": organizationId() },
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: searchTemplate,
          },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

export function buildFaqJsonLd(locale: Locale = "vi") {
  const isEn = locale === "en";
  const items = isEn ? FAQ_ITEMS_EN : FAQ_ITEMS;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    name: isEn
      ? `Frequently Asked Questions | ${SITE.name}`
      : `Câu hỏi thường gặp | ${SITE.name}`,
    ...(isEn ? { inLanguage: "en" } : {}),
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildHomeFaqJsonLd(locale: Locale = "vi") {
  const isEn = locale === "en";
  const items = isEn ? HOME_FAQ_ITEMS_EN : HOME_FAQ_ITEMS;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    name: isEn
      ? `Frequently Asked Questions about Renting in Hanoi | ${SITE.name}`
      : `Câu hỏi thường gặp khi thuê căn hộ tại Hà Nội | ${SITE.name}`,
    ...(isEn ? { inLanguage: "en" } : {}),
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

function amenityFeatures(apartment: Apartment, locale: Locale = "vi") {
  const isEn = locale === "en";
  const features: Array<{
    "@type": "LocationFeatureSpecification";
    name: string;
    value?: boolean;
  }> = [];

  if (apartment.tags?.includes("pet_friendly")) {
    features.push({
      "@type": "LocationFeatureSpecification",
      name: isEn ? "Pet friendly" : "Cho phép nuôi thú cưng",
      value: true,
    });
  }
  if (apartment.tags?.includes("lake_view")) {
    features.push({
      "@type": "LocationFeatureSpecification",
      name: isEn ? "Lake view" : "View hồ",
      value: true,
    });
  }
  const rawHighlights =
    isEn &&
    Array.isArray(apartment.aiContent?.en?.highlights) &&
    apartment.aiContent.en.highlights.length > 0
      ? apartment.aiContent.en.highlights
      : apartment.aiContent?.highlights;

  const maskedHighlights = Array.isArray(rawHighlights)
    ? rawHighlights.map((h) =>
        typeof h === "string"
          ? maskPublicAddressInText(h, apartment.district, apartment.address)
          : h,
      )
    : rawHighlights;

  const cleanHighlights = dedupeApartmentHighlights(maskedHighlights, {
    tags: apartment.tags,
    includeTagLabels: false,
  });
  for (const highlight of cleanHighlights) {
    features.push({
      "@type": "LocationFeatureSpecification",
      name: highlight,
    });
  }
  return features;
}

export function buildApartmentJsonLd(
  apartment: Apartment,
  locale: Locale = "vi",
) {
  const isEn = locale === "en";
  const pageUrl = absoluteUrl(buildApartmentPath(apartment, locale));
  const priceVnd =
    typeof apartment.price === "number"
      ? apartment.price * 1_000_000
      : apartment.price;
  const districtEn = apartment.district?.trim()
    ? localizeDistrictName(apartment.district.trim(), "en")
    : "";

  const enFallbackDesc = `${localizeRoomTypeLabel(apartment.roomType, "Apartment", "en")}${typeof apartment.area === "number" && apartment.area > 0 ? ` (${Math.round(apartment.area)}m²)` : ""} for rent in ${districtEn || "Hanoi"}, Hanoi. Transparent rent ${formatRentPrice(apartment.price, "VND", "en")}/month, 0% tenant fee.`;

  const rawDescription = isEn
    ? apartment.aiContent?.en?.seoDescription ||
      apartment.aiContent?.en?.description ||
      apartment.aiContent?.seoDescription ||
      ""
    : apartment.aiContent?.seoDescription ||
      apartment.listingSummary ||
      (apartment.details
        ? sanitizePublicDetails(apartment.details).slice(0, 200)
        : "") ||
      "";
  const maskedDescription = rawDescription
    ? maskPublicAddressInText(
        rawDescription,
        apartment.district,
        apartment.address,
      )
    : "";
  const description =
    stripSensitiveSeoText(maskedDescription)
      .replace(/^#{1,4}\s+/gm, "")
      .replace(/^[-*•✓]\s+/gm, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300) || (isEn ? enFallbackDesc : SITE.description);

  const publicTitle =
    cleanSeoTitle(
      maskPublicAddressInText(
        apartment.title,
        apartment.district,
        apartment.address,
      ),
      apartment.district,
    ) ||
    (isEn
      ? districtEn
        ? `Apartment in ${districtEn}`
        : "Apartment for Rent"
      : apartment.district
        ? `Căn hộ tại ${apartment.district}`
        : "Căn hộ cho thuê");

  const rawSeoTitle = isEn
    ? apartment.aiContent?.en?.seoTitle ||
      apartment.aiContent?.seoTitle ||
      apartment.title
    : apartment.aiContent?.seoTitle || apartment.title;
  const publicName =
    cleanSeoTitle(
      stripSensitiveSeoText(
        maskPublicAddressInText(
          rawSeoTitle,
          apartment.district,
          apartment.address,
        ),
      ),
      apartment.district,
    ) || publicTitle;

  const publicStreetAddress =
    sanitizeDisplayAddressFromExact(apartment.address) ||
    sanitizeDisplayAddressFromExact(apartment.title) ||
    (isEn
      ? districtEn
        ? `${districtEn}, Hanoi`
        : "Hanoi"
      : apartment.district
        ? `${apartment.district}, Hà Nội`
        : "Hà Nội");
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
      addressLocality: isEn ? districtEn || apartment.district : apartment.district,
      addressRegion: isEn ? "Hanoi" : SITE.addressRegion,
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

  const amenities = amenityFeatures(apartment, locale);
  if (amenities.length > 0) {
    apartmentNode.amenityFeature = amenities;
  }

  const listingNode: Record<string, unknown> = {
    "@type": "RealEstateListing",
    "@id": `${pageUrl}#listing`,
    name: publicName,
    url: pageUrl,
    description,
    inLanguage: isEn ? "en" : SITE.language,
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
      name: isEn ? "Home" : "Trang chủ",
      item: isEn ? absoluteUrl("/en") : SITE.url,
    },
    {
      "@type": "ListItem",
      position: 2,
      name: isEn ? "Hanoi Apartments" : "Căn hộ Hà Nội",
      item: absoluteUrl(isEn ? "/en/search" : SITE_PATHS.search),
    },
  ];
  if (apartment.district?.trim()) {
    breadcrumbItems.push({
      "@type": "ListItem",
      position: 3,
      name: isEn
        ? `${districtEn} District`
        : `Quận ${apartment.district.trim()}`,
      item: absoluteUrl(districtPath(apartment.district.trim(), locale)),
    });
  }
  breadcrumbItems.push({
    "@type": "ListItem",
    position: breadcrumbItems.length + 1,
    name: publicTitle,
    item: pageUrl,
  });

  const faqSlice = isEn ? HOME_FAQ_ITEMS_EN.slice(0, 3) : HOME_FAQ_ITEMS.slice(0, 3);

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
      mainEntity: faqSlice.map((item) => ({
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
      name: isEn
        ? `Property walkthrough ${publicTitle}`
        : `Video thực tế ${publicTitle}`,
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
  locale = "vi",
}: {
  landing: DistrictLanding;
  apartments: Apartment[];
  totalResults: number;
  page: number;
  pageSize: number;
  locale?: Locale;
}) {
  const isEn = locale === "en";
  const pageUrl = absoluteUrl(
    isEn ? `/en/${landing.slug}` : `/${landing.slug}`,
  );
  const startPosition = (Math.max(page, 1) - 1) * pageSize;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "ItemList",
        name: isEn ? landing.enTitle : landing.title,
        description: isEn ? landing.enDescription : landing.description,
        ...(isEn ? { inLanguage: "en" } : {}),
        numberOfItems: totalResults,
        url: pageUrl,
        itemListElement: apartments.map((apartment, index) => ({
          "@type": "ListItem",
          position: startPosition + index + 1,
          url: absoluteUrl(buildApartmentPath(apartment, locale)),
          name:
            cleanSeoTitle(
              stripSensitiveSeoText(
                maskPublicAddressInText(
                  (isEn ? apartment.aiContent?.en?.seoTitle : undefined) ||
                    apartment.aiContent?.seoTitle ||
                    apartment.title,
                  apartment.district,
                  apartment.address,
                ),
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
            name: isEn ? "Home" : "Trang chủ",
            item: isEn ? absoluteUrl("/en") : SITE.url,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: isEn ? "Search Apartments" : "Tìm kiếm căn hộ",
            item: absoluteUrl(isEn ? "/en/search" : SITE_PATHS.search),
          },
          {
            "@type": "ListItem",
            position: 3,
            name: isEn ? landing.enName : landing.name,
            item: pageUrl,
          },
        ],
      },
    ],
  };
}
