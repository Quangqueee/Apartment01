import {
  DistrictSlugPage,
  districtGenerateMetadata,
} from "@/lib/district-page";

export const revalidate = 120;
export const generateMetadata = districtGenerateMetadata("tay-ho");
export default DistrictSlugPage("tay-ho");
