import { adminDb } from "@/firebase/admin-init";
import {
  DEFAULT_SEASONAL_THEME_CONFIG,
  seasonalThemeConfigSchema,
  type SeasonalThemeConfig,
} from "@/lib/seasonal-theme";

const DOC_PATH = "siteConfig/seasonalTheme";
const CACHE_TTL_MS = 60_000;

const globalStore = globalThis as typeof globalThis & {
  __hrSeasonalThemeCache?: { expiresAt: number; config: SeasonalThemeConfig } | null;
};

export function invalidateSeasonalThemeCache() {
  globalStore.__hrSeasonalThemeCache = null;
}

export async function getSeasonalThemeConfigServer(): Promise<SeasonalThemeConfig> {
  const now = Date.now();
  const cached = globalStore.__hrSeasonalThemeCache;
  if (cached && cached.expiresAt > now) {
    return cached.config;
  }

  try {
    const snap = await adminDb.doc(DOC_PATH).get();
    if (!snap.exists) {
      globalStore.__hrSeasonalThemeCache = {
        expiresAt: now + CACHE_TTL_MS,
        config: DEFAULT_SEASONAL_THEME_CONFIG,
      };
      return DEFAULT_SEASONAL_THEME_CONFIG;
    }
    const raw = snap.data() || {};
    const parsed = seasonalThemeConfigSchema.safeParse({
      enabled: raw.enabled ?? DEFAULT_SEASONAL_THEME_CONFIG.enabled,
      activeTemplateId:
        raw.activeTemplateId ?? DEFAULT_SEASONAL_THEME_CONFIG.activeTemplateId,
      customTemplates: Array.isArray(raw.customTemplates)
        ? raw.customTemplates
        : [],
    });
    const config: SeasonalThemeConfig = parsed.success
      ? {
          ...parsed.data,
          updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
        }
      : DEFAULT_SEASONAL_THEME_CONFIG;

    globalStore.__hrSeasonalThemeCache = {
      expiresAt: now + CACHE_TTL_MS,
      config,
    };
    return config;
  } catch (err) {
    console.error("getSeasonalThemeConfigServer error:", err);
    return DEFAULT_SEASONAL_THEME_CONFIG;
  }
}

export async function saveSeasonalThemeConfigServer(
  next: SeasonalThemeConfig,
): Promise<SeasonalThemeConfig> {
  const validated = seasonalThemeConfigSchema.parse(next);
  const payload: SeasonalThemeConfig = {
    ...validated,
    updatedAt: new Date().toISOString(),
  };
  await adminDb.doc(DOC_PATH).set(payload, { merge: false });
  globalStore.__hrSeasonalThemeCache = {
    expiresAt: Date.now() + CACHE_TTL_MS,
    config: payload,
  };
  return payload;
}
