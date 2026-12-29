import { Metadata } from "next";
import { getApartmentById as getApartmentByIdServer } from "@/lib/data";
import ApartmentDetailsPageClient from "@/components/apartment-details-page-client";
import { notFound } from "next/navigation";
import { SITE, absoluteUrl } from "@/lib/site";
import type { Apartment } from "@/lib/types";

type PageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { id } = await params;
  const apartment = await getApartmentByIdServer(id);

  if (!apartment) {
    return {
      title: "Căn hộ không tồn tại | Hanoi Residences",
      description:
        "Rất tiếc, thông tin căn hộ bạn tìm kiếm không tồn tại hoặc đã bị gỡ bỏ.",
      robots: { index: false, follow: false },
      openGraph: {
        title: "Căn hộ không tồn tại | Hanoi Residences",
        description:
          "Rất tiếc, thông tin căn hộ bạn tìm kiếm không tồn tại hoặc đã bị gỡ bỏ.",
      },
    };
  }

  const title = `${apartment.title} - ${apartment.district} | Hanoi Residences`;
  const description = (
    apartment.aiContent?.seoDescription ||
    apartment.aiContent?.description ||
    apartment.details ||
    ""
  ).slice(0, 155);
  const primaryImage = apartment.imageUrls?.[0] || "/default-og-image.png";

  return {
    title: title,
    description: description,
    robots: { index: false, follow: false },
    openGraph: {
      title: title,
      description: description,
      url: absoluteUrl(`/apartments/${id}`),
      siteName: SITE.name,
      images: [
        {
          url: primaryImage,
          width: 1200,
          height: 630,
          alt: apartment.title,
        },
      ],
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title: title,
      description: description,
      images: [primaryImage],
    },
    keywords: [
      apartment.title,
      `thuê căn hộ ${apartment.district}`,
      "căn hộ để ở tại hà nội",
      "căn hộ cho người đi làm",
      "căn hộ cho người nước ngoài",
      "căn hộ cho người nước ngoài tại hà nội",
      "căn hộ cho thuê giá rẻ",
      "cho thuê căn hộ cao cấp",
      "cho thuê căn hộ trung tâm hà nội",
      "căn hộ cho thuê cao cấp",
      "căn hộ cho thuê trung tâm hà nội",
      "căn hộ cho thuê gần trung tâm hà nội",
      "căn hộ cho thuê gần hồ gươm",
      "căn hộ cho thuê gần các trường đại học",
      "căn hộ cho thuê gần các khu công nghiệp",
      "cho thuê nhà nguyên căn",
    ],
    alternates: {
      canonical: `/apartments/${id}`,
    },
  };
}

function normalizeTimestamp(
  value: unknown,
): { seconds: number; nanoseconds: number } | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as {
    seconds?: unknown;
    nanoseconds?: unknown;
    toDate?: () => Date;
  };
  if (typeof candidate.toDate === "function") {
    const ms = candidate.toDate().getTime();
    return {
      seconds: Math.floor(ms / 1000),
      nanoseconds: (ms % 1000) * 1e6,
    };
  }
  if (typeof candidate.seconds === "number") {
    return {
      seconds: candidate.seconds,
      nanoseconds:
        typeof candidate.nanoseconds === "number" ? candidate.nanoseconds : 0,
    };
  }
  return null;
}

export default async function ApartmentPage({ params }: PageProps) {
  const { id } = await params;
  const apartment = await getApartmentByIdServer(id);

  if (!apartment) {
    notFound();
  }

  const relatedApartments: Apartment[] = [];
  const fallbackStamp = { seconds: 0, nanoseconds: 0 };

  const safeApartment: Apartment = {
    ...apartment,
    createdAt: normalizeTimestamp(apartment.createdAt) ?? fallbackStamp,
    updatedAt: normalizeTimestamp(apartment.updatedAt) ?? fallbackStamp,
    aiContent: apartment.aiContent
      ? {
          ...apartment.aiContent,
          updatedAt:
            normalizeTimestamp(apartment.aiContent.updatedAt) ??
            (typeof apartment.aiContent.updatedAt === "string" ||
            typeof apartment.aiContent.updatedAt === "number"
              ? apartment.aiContent.updatedAt
              : null),
        }
      : null,
  };

  return (
    <ApartmentDetailsPageClient
      initialApartment={safeApartment}
      initialRelated={relatedApartments}
    />
  );
}
