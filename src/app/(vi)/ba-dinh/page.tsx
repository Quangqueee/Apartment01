import {
  DistrictSlugPage,
  districtGenerateMetadata,
} from "@/lib/district-page";

export const revalidate = 600;
export const generateMetadata = districtGenerateMetadata("ba-dinh");
export default DistrictSlugPage("ba-dinh");
