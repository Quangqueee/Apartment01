import { MetadataRoute } from "next";
import { loadPublicApartmentsIndex } from "@/lib/apartment-snapshot";
import { buildApartmentPath } from "@/lib/apartment-url";
import { DISTRICT_LANDINGS } from "@/lib/districts";
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";

/** Tự làm mới tối đa mỗi 10 phút + đồng bộ từ public index snapshot (0 lượt đọc Firestore). Literal bắt buộc — Next.js không theo dõi import (invalid-page-config). */
export const revalidate = 600;

const SAFE_FALLBACK_DATE = new Date("2026-01-01T00:00:00.000Z");

function resolveValidDate(ms: number | undefined, fallback: Date): Date {
  if (typeof ms === "number" && Number.isFinite(ms) && ms > 0) {
    const parsed = new Date(ms);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return fallback;
}

function staticEntries(
  districtLastModMap?: ReadonlyMap<string, Date>,
  defaultLastMod?: Date,
): MetadataRoute.Sitemap {
  const baseDate = defaultLastMod ?? new Date();
  return [
    {
      url: SITE.url,
      lastModified: baseDate,
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: absoluteUrl(SITE_PATHS.search),
      lastModified: baseDate,
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: absoluteUrl(SITE_PATHS.shortTerm),
      lastModified: baseDate,
      changeFrequency: "daily",
      priority: 0.85,
    },
    {
      url: absoluteUrl(SITE_PATHS.about),
      lastModified: baseDate,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: absoluteUrl(SITE_PATHS.faq),
      lastModified: baseDate,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: absoluteUrl(SITE_PATHS.privacy),
      lastModified: baseDate,
      changeFrequency: "yearly",
      priority: 0.4,
    },
    {
      url: absoluteUrl(SITE_PATHS.terms),
      lastModified: baseDate,
      changeFrequency: "yearly",
      priority: 0.4,
    },
    {
      url: absoluteUrl(SITE_PATHS.partnerRegister),
      lastModified: baseDate,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: absoluteUrl(SITE_PATHS.llms),
      lastModified: baseDate,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: absoluteUrl(SITE_PATHS.llmsFull),
      lastModified: baseDate,
      changeFrequency: "monthly",
      priority: 0.5,
    },
    ...DISTRICT_LANDINGS.map((district) => ({
      url: absoluteUrl(`/${district.slug}`),
      lastModified: districtLastModMap?.get(district.name) ?? baseDate,
      changeFrequency: "daily" as const,
      priority: 0.85,
    })),
  ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  try {
    const snapshot = await loadPublicApartmentsIndex({ reason: "sitemap" });
    const items = Array.isArray(snapshot?.items) ? snapshot.items : [];
    const indexFallbackDate = resolveValidDate(
      snapshot?.generatedAt,
      SAFE_FALLBACK_DATE,
    );

    const districtMaxMs = new Map<string, number>();
    let latestApartmentMs = 0;
    const apartmentEntries: MetadataRoute.Sitemap = [];

    for (const item of items) {
      if (item.submissionStatus && item.submissionStatus !== "published") {
        continue;
      }

      const bestSec = Math.max(
        Number(item.updatedAtSec) || 0,
        Number(item.seoUpdatedAtSec) || 0,
      );
      const effectiveSec =
        bestSec > 0 ? bestSec : Number(item.createdAtSec) || 0;
      const lastModified =
        effectiveSec > 0
          ? resolveValidDate(effectiveSec * 1000, indexFallbackDate)
          : indexFallbackDate;
      const lastModMs = lastModified.getTime();

      if (lastModMs > latestApartmentMs) {
        latestApartmentMs = lastModMs;
      }
      if (item.district) {
        const prev = districtMaxMs.get(item.district) ?? 0;
        if (lastModMs > prev) {
          districtMaxMs.set(item.district, lastModMs);
        }
      }

      const canonicalPath =
        typeof item.slug === "string" && item.slug.startsWith("/")
          ? item.slug
          : buildApartmentPath({
              id: item.id,
              title: item.title,
              district: item.district,
              publicNumber: item.publicNumber ?? null,
            });

      apartmentEntries.push({
        url: absoluteUrl(canonicalPath),
        lastModified,
        changeFrequency: "weekly",
        priority: 0.9,
      });
    }

    const districtLastModMap = new Map<string, Date>();
    for (const [districtName, maxMs] of districtMaxMs.entries()) {
      districtLastModMap.set(
        districtName,
        resolveValidDate(maxMs, indexFallbackDate),
      );
    }

    const globalLastMod = resolveValidDate(
      Math.max(latestApartmentMs, Number(snapshot?.generatedAt) || 0),
      indexFallbackDate,
    );

    return [
      ...staticEntries(districtLastModMap, globalLastMod),
      ...apartmentEntries,
    ];
  } catch (error) {
    console.error("Lỗi khi tạo sitemap căn hộ:", error);
    return staticEntries();
  }
}
