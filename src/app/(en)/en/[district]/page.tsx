import type { Metadata } from "next";
import {
  DistrictSlugPage,
  districtGenerateMetadata,
} from "@/lib/district-page";
import { DISTRICT_LANDINGS } from "@/lib/districts";

type PageProps = {
  params: Promise<{ district: string }>;
};

export const revalidate = 600;

export function generateStaticParams() {
  return DISTRICT_LANDINGS.map((item) => ({ district: item.slug }));
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { district } = await params;
  return districtGenerateMetadata(district, { locale: "en" })();
}

export default async function EnDistrictPage({ params }: PageProps) {
  const { district } = await params;
  return DistrictSlugPage(district, { locale: "en" })();
}
