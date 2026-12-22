/** Shared cache tag — safe for client + server. Do not import next/cache here. */
export const APARTMENTS_CACHE_TAG = "apartments";
export const MAP_PINS_CACHE_TAG = "map-pins";
export const SHORT_TERM_CACHE_TAG = "short-term-apartments";
export const DISTRICT_STATS_CACHE_TAG = "district-pricing-stats";

export type RevalidateScope =
  | "full_manual"
  | "public_listing"
  | "map_pins"
  | "short_term"
  | "telesale"
  | "district_stats"
  | "pii_only";

export const VALID_REVALIDATE_SCOPES: readonly RevalidateScope[] = [
  "full_manual",
  "public_listing",
  "map_pins",
  "short_term",
  "telesale",
  "district_stats",
  "pii_only",
] as const;

export interface RevalidateOptions {
  scope?: RevalidateScope;
  force?: boolean;
  districts?: string[];
  skipRemote?: boolean;
  ramPatched?: boolean;
}
