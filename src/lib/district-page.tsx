import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DistrictLandingPage from "@/components/district-landing-page";
import { districtMetadata, getDistrictBySlug } from "@/lib/districts";

/** District `page.tsx` files must `export const revalidate = 120` locally. Next.js cannot follow re-exports for segment config. */

export function districtGenerateMetadata(slug: string) {
  return async function generateMetadata(): Promise<Metadata> {
    const landing = getDistrictBySlug(slug);
    if (!landing) return { title: "Không tìm thấy khu vực" };
    return districtMetadata(landing);
  };
}

export function DistrictSlugPage(slug: string) {
  return async function Page() {
    const landing = getDistrictBySlug(slug);
    if (!landing) notFound();
    return <DistrictLandingPage landing={landing} />;
  };
}
