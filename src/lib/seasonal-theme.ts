import { z } from "zod";

export const SEASONAL_EFFECTS = [
  "none",
  "snow",
  "petals",
  "sparkles",
  "confetti",
] as const;

export type SeasonalEffectType = (typeof SEASONAL_EFFECTS)[number];

export const SEASONAL_ORNAMENTS = [
  "none",
  "holly",
  "blossom",
  "stars",
] as const;

export type SeasonalOrnamentType = (typeof SEASONAL_ORNAMENTS)[number];

export interface SeasonalThemeTemplate {
  id: string;
  name: string;
  effect: SeasonalEffectType;
  accentColor: string;
  secondaryColor: string;
  bannerEnabled: boolean;
  bannerBadge: string;
  bannerText: string;
  cornerOrnament: SeasonalOrnamentType;
  builtIn?: boolean;
}

export interface SeasonalThemeConfig {
  enabled: boolean;
  activeTemplateId: string;
  customTemplates: SeasonalThemeTemplate[];
  updatedAt?: string;
}

export const BUILTIN_SEASONAL_TEMPLATES: SeasonalThemeTemplate[] = [
  {
    id: "noel",
    name: "Giáng Sinh (Noel)",
    effect: "snow",
    accentColor: "#991b1b",
    secondaryColor: "#166534",
    bannerEnabled: true,
    bannerBadge: "Merry Christmas",
    bannerText:
      "Mùa Giáng Sinh an lành — Khám phá không gian sống ấm áp giữa lòng Hà Nội cùng Hanoi Residences.",
    cornerOrnament: "holly",
    builtIn: true,
  },
  {
    id: "tet",
    name: "Tết Nguyên Đán",
    effect: "petals",
    accentColor: "#b91c1c",
    secondaryColor: "#b45309",
    bannerEnabled: true,
    bannerBadge: "Chúc Mừng Năm Mới",
    bannerText:
      "An khang thịnh vượng — Tìm tổ ấm khởi đầu năm mới trọn vẹn tại Hà Nội.",
    cornerOrnament: "blossom",
    builtIn: true,
  },
];

export const DEFAULT_SEASONAL_THEME_CONFIG: SeasonalThemeConfig = {
  enabled: true,
  activeTemplateId: "noel",
  customTemplates: [],
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const seasonalTemplateSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(48)
    .regex(/^[a-z0-9_-]+$/i, "ID template chỉ gồm chữ, số, - hoặc _"),
  name: z.string().trim().min(1).max(80),
  effect: z.enum(SEASONAL_EFFECTS),
  accentColor: z.string().regex(HEX_COLOR_RE, "Mã màu không hợp lệ"),
  secondaryColor: z.string().regex(HEX_COLOR_RE, "Mã màu không hợp lệ"),
  bannerEnabled: z.boolean(),
  bannerBadge: z.string().trim().max(48).default(""),
  bannerText: z.string().trim().max(220).default(""),
  cornerOrnament: z.enum(SEASONAL_ORNAMENTS),
});

export const seasonalThemeConfigSchema = z.object({
  enabled: z.boolean(),
  activeTemplateId: z.string().trim().min(1).max(48),
  customTemplates: z.array(seasonalTemplateSchema).max(20).default([]),
});

export function getAllSeasonalTemplates(
  config: SeasonalThemeConfig,
): SeasonalThemeTemplate[] {
  const customIds = new Set(config.customTemplates.map((t) => t.id));
  const builtIns = BUILTIN_SEASONAL_TEMPLATES.filter((t) => !customIds.has(t.id));
  return [...builtIns, ...config.customTemplates];
}

export function resolveActiveSeasonalTemplate(
  config: SeasonalThemeConfig,
): SeasonalThemeTemplate | null {
  if (!config.enabled) return null;
  const all = getAllSeasonalTemplates(config);
  return all.find((t) => t.id === config.activeTemplateId) ?? all[0] ?? null;
}
