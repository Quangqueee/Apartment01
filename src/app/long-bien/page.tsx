import {
  DistrictSlugPage,
  districtGenerateMetadata,
} from "@/lib/district-page";

export const revalidate = 120;
export const generateMetadata = districtGenerateMetadata("long-bien");
export default DistrictSlugPage("long-bien");
