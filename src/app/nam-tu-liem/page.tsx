import {
  DistrictSlugPage,
  districtGenerateMetadata,
} from "@/lib/district-page";

export const revalidate = 120;
export const generateMetadata = districtGenerateMetadata("nam-tu-liem");
export default DistrictSlugPage("nam-tu-liem");
