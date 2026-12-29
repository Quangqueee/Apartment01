import {
  DistrictSlugPage,
  districtGenerateMetadata,
} from "@/lib/district-page";

export const revalidate = 600;
export const generateMetadata = districtGenerateMetadata("hoan-kiem");
export default DistrictSlugPage("hoan-kiem");
