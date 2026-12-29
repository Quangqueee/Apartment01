import { MetadataRoute } from "next";
import { loadPublicApartmentsIndex } from "@/lib/apartment-snapshot";
import { buildApartmentPath } from "@/lib/apartment-url";
import { DISTRICT_LANDINGS } from "@/lib/districts";
import { isEnDistrictIndexable } from "@/lib/seo-en-quality";
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";

/** Tự làm mới tối đa mỗi 1 giờ + đồng bộ từ public index snapshot (0 lượt đọc Firestore). Literal bắt buộc — Next.js không theo dõi import (invalid-page-config). */
export const revalidate = 3600;

const SAFE_FALLBACK_DATE = new Date("2026-01-01T00:00:00.000Z");

interface DistrictEnStats {
  totalCount: number;
  enIndexableCount: number;
}

const BILINGUAL_STATIC_PAIRS: ReadonlyArray<{
  viPath: string;
  enPath: string;
  changeFrequency: NonNullable<MetadataRoute.Sitemap[number]["changeFrequency"]>;
  priority: number;
}> = [
  { viPath: "/", enPath: "/en", changeFrequency: "daily", priority: 1 },
  {
    viPath: SITE_PATHS.search,
    enPath: "/en/search",
    changeFrequency: "daily",
    priority: 0.9,
  },
  {
    viPath: SITE_PATHS.about,
    enPath: "/en/about",
    changeFrequency: "monthly",
    priority: 0.8,
  },
  {
    viPath: SITE_PATHS.faq,
    enPath: "/en/faq",
    changeFrequency: "monthly",
    priority: 0.8,
  },
  {
    viPath: "/cam-nang",
    enPath: "/en/guide",
    changeFrequency: "monthly",
    priority: 0.75,
  },
  {
    viPath: "/cong-cu/tinh-chi-phi-thue-nha",
    enPath: "/en/tools/rent-cost-calculator",
    changeFrequency: "monthly",
    priority: 0.7,
  },
  {
    viPath: SITE_PATHS.privacy,
    enPath: "/en/privacy",
    changeFrequency: "yearly",
    priority: 0.4,
  },
  {
    viPath: SITE_PATHS.terms,
    enPath: "/en/terms",
    changeFrequency: "yearly",
    priority: 0.4,
  },
];

function resolveValidDate(ms: number | undefined, fallback: Date): Date {
  if (typeof ms === "number" && Number.isFinite(ms) && ms > 0) {
    const parsed = new Date(ms);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return fallback;
}

function resolveApartmentPaths(item: {
  id: string;
  title?: string;
  district?: string;
  publicNumber?: number | null;
  slug?: string;
}): { viPath: string; enPath: string } {
  const input = {
    id: item.id,
    title: item.title,
    district: item.district,
    publicNumber: item.publicNumber ?? null,
  };
  const viPath =
    typeof item.slug === "string" && item.slug.startsWith("/")
      ? item.slug
      : buildApartmentPath(input, "vi");

  let enPath: string;
  if (viPath.startsWith("/can-ho/")) {
    enPath = `/en/apartments/${viPath.slice("/can-ho/".length)}`;
  } else if (viPath.startsWith("/apartments/")) {
    enPath = `/en/apartments/${viPath.slice("/apartments/".length)}`;
  } else {
    enPath = buildApartmentPath(input, "en");
  }

  return { viPath, enPath };
}

function staticEntries(
  districtLastModMap?: ReadonlyMap<string, Date>,
  districtStatsMap?: ReadonlyMap<string, DistrictEnStats>,
  defaultLastMod?: Date,
): MetadataRoute.Sitemap {
  const baseDate = defaultLastMod ?? new Date();

  const bilingualStaticEntries: MetadataRoute.Sitemap = [];
  for (const pair of BILINGUAL_STATIC_PAIRS) {
    const viUrl = pair.viPath === "/" ? SITE.url : absoluteUrl(pair.viPath);
    const enUrl = absoluteUrl(pair.enPath);
    const languages = {
      "vi-VN": viUrl,
      en: enUrl,
      "x-default": viUrl,
    };

    bilingualStaticEntries.push(
      {
        url: viUrl,
        lastModified: baseDate,
        changeFrequency: pair.changeFrequency,
        priority: pair.priority,
        alternates: { languages },
      },
      {
        url: enUrl,
        lastModified: baseDate,
        changeFrequency: pair.changeFrequency,
        priority: pair.priority,
        alternates: { languages },
      },
    );
  }

  const districtEntries: MetadataRoute.Sitemap = [];
  for (const district of DISTRICT_LANDINGS) {
    const viUrl = absoluteUrl(`/${district.slug}`);
    const enUrl = absoluteUrl(`/en/${district.slug}`);
    const lastModified = districtLastModMap?.get(district.name) ?? baseDate;
    const stats = districtStatsMap?.get(district.name) ?? {
      totalCount: 0,
      enIndexableCount: 0,
    };
    const enDistrictReady = isEnDistrictIndexable(stats);

    const viLanguages: Record<string, string> = {
      "vi-VN": viUrl,
      ...(enDistrictReady ? { en: enUrl } : {}),
      "x-default": viUrl,
    };

    districtEntries.push({
      url: viUrl,
      lastModified,
      changeFrequency: "daily",
      priority: 0.85,
      alternates: { languages: viLanguages },
    });

    if (enDistrictReady) {
      districtEntries.push({
        url: enUrl,
        lastModified,
        changeFrequency: "daily",
        priority: 0.85,
        alternates: {
          languages: {
            "vi-VN": viUrl,
            en: enUrl,
            "x-default": viUrl,
          },
        },
      });
    }
  }

  return [
    ...bilingualStaticEntries,
    {
      url: absoluteUrl(SITE_PATHS.shortTerm),
      lastModified: baseDate,
      changeFrequency: "daily",
      priority: 0.85,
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
    ...districtEntries,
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
    const districtStatsMap = new Map<string, DistrictEnStats>();
    let latestApartmentMs = 0;
    const apartmentEntries: MetadataRoute.Sitemap = [];

    for (const item of items) {
      if (item.submissionStatus && item.submissionStatus !== "published") {
        continue;
      }
      if (String(item.status ?? "available") === "hidden") {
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

      const enReady = item.hasIndexableEn === true;

      if (item.district) {
        const prev = districtMaxMs.get(item.district) ?? 0;
        if (lastModMs > prev) {
          districtMaxMs.set(item.district, lastModMs);
        }
        const stats = districtStatsMap.get(item.district) ?? {
          totalCount: 0,
          enIndexableCount: 0,
        };
        stats.totalCount += 1;
        if (enReady) {
          stats.enIndexableCount += 1;
        }
        districtStatsMap.set(item.district, stats);
      }

      const { viPath, enPath } = resolveApartmentPaths(item);
      const viUrl = absoluteUrl(viPath);
      const enUrl = absoluteUrl(enPath);

      apartmentEntries.push({
        url: viUrl,
        lastModified,
        changeFrequency: "weekly",
        priority: 0.9,
        alternates: {
          languages: {
            "vi-VN": viUrl,
            ...(enReady ? { en: enUrl } : {}),
            "x-default": viUrl,
          },
        },
      });

      if (enReady) {
        apartmentEntries.push({
          url: enUrl,
          lastModified,
          changeFrequency: "weekly",
          priority: 0.9,
          alternates: {
            languages: {
              "vi-VN": viUrl,
              en: enUrl,
              "x-default": viUrl,
            },
          },
        });
      }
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
      ...staticEntries(districtLastModMap, districtStatsMap, globalLastMod),
      ...apartmentEntries,
    ];
  } catch (error) {
    console.error("Lỗi khi tạo sitemap căn hộ:", error);
    return staticEntries();
  }
}
