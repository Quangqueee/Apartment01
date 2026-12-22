import {
  DistrictSlugPage,
  districtGenerateMetadata,
} from "@/lib/district-page";

export const revalidate = 120;
export const generateMetadata = districtGenerateMetadata("hoang-mai");
export default DistrictSlugPage("hoang-mai");
