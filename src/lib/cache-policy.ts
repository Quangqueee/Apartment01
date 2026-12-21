/**
 * Data Cache (`unstable_cache`) + ISR revalidate interval (120s) for listing queries.
 * Write paths trigger immediate revalidation via `revalidateApartmentListings()`;
 * TTL also repairs stale counts after a missed invalidation.
 *
 * Listing HTML pages (home, district landings, detail pages) use literal
 * `export const revalidate = 120;` in each `page.tsx` (Next.js cannot follow
 * imports for segment config).
 */
export const LISTING_REVALIDATE = 120;
