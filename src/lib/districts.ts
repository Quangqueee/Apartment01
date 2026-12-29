import type { Metadata } from "next";
import { HANOI_DISTRICTS } from "@/lib/constants";
import type { Locale } from "@/lib/i18n";
import { SITE } from "@/lib/site";

export type DistrictLanding = {
  slug: string;
  name: (typeof HANOI_DISTRICTS)[number];
  title: string;
  description: string;
  intro: string;
  image: string;
  highlights: [string, string, string];
  enName: string;
  enTitle: string;
  enDescription: string;
  enIntro: string;
  enHighlights: [string, string, string];
};

/**
 * Ảnh hero đã crop 2400×800 (3:1) từ Wikimedia Commons, nén WebP.
 * Tái tạo: `node scripts/optimize-district-heroes.mjs`
 */

export const DISTRICT_LANDINGS: DistrictLanding[] = [
  {
    slug: "ba-dinh",
    name: "Ba Đình",
    title: "Cho thuê căn hộ Ba Đình, Hà Nội",
    description:
      "Căn hộ và căn hộ dịch vụ cao cấp cho thuê tại Ba Đình. Tận hưởng không gian sống yên tĩnh, an ninh, giao thoa giữa nét cổ kính và tiện ích hiện đại.",
    intro:
      "Ba Đình mang đến nhịp sống thanh bình giữa lòng thủ đô với những tuyến phố rợp bóng cây xanh và mạng lưới tiện ích đa dạng. Khu vực này luôn thu hút giới chuyên gia và người nước ngoài nhờ môi trường an ninh tuyệt đối, vị trí đắc địa cùng hệ thống nhà hàng, dịch vụ chuẩn quốc tế.",
    image: "/images/districts/ba-dinh.webp",
    highlights: [
      "Trung tâm hành chính",
      "Môi trường sống yên tĩnh",
      "Nhiều tiện ích quốc tế",
    ],
    enName: "Ba Dinh",
    enTitle: "Apartments for Rent in Ba Dinh, Hanoi",
    enDescription:
      "Verified serviced apartments and condos for rent in Ba Dinh, Hanoi. Quiet tree-lined streets, embassy-grade security, transparent VND pricing, and 0% tenant fee.",
    enIntro:
      "Ba Dinh offers a peaceful, secure residential atmosphere in central Hanoi with leafy boulevards and diplomatic neighborhoods. Popular among expats and Japanese/Korean professionals, the district pairs historic charm with convenient international dining, cafes, and quick access across the city.",
    enHighlights: [
      "Administrative center",
      "Quiet & secure streets",
      "International amenities",
    ],
  },
  {
    slug: "hoan-kiem",
    name: "Hoàn Kiếm",
    title: "Cho thuê căn hộ Hoàn Kiếm, Hà Nội",
    description:
      "Cho thuê căn hộ quận Hoàn Kiếm vị trí đắc địa. Trải nghiệm nhịp sống sôi động, đậm chất văn hóa ngay trái tim thủ đô Hà Nội.",
    intro:
      "Là trái tim của thủ đô, Hoàn Kiếm mang đến trải nghiệm sống độc đáo giữa không gian văn hóa di sản và nhịp sống đô thị nhộn nhịp. Khu vực này luôn được săn đón gắt gao nhờ hệ thống tiện ích đẳng cấp, ẩm thực tinh hoa và khả năng kết nối không thể hoàn hảo hơn.",
    image: "/images/districts/hoan-kiem.webp",
    highlights: ["Trái tim thủ đô", "Không gian văn hóa", "Tiện ích đẳng cấp"],
    enName: "Hoan Kiem",
    enTitle: "Apartments for Rent in Hoan Kiem, Hanoi",
    enDescription:
      "Central apartments and boutique residences for rent in Hoan Kiem, Hanoi. Walkable heritage quarters, lakeside living, real photos, and 0% tenant brokerage fee.",
    enIntro:
      "As the historic heart of Hanoi, Hoan Kiem blends French-colonial architecture, vibrant cultural streets, and walkable access to Hoan Kiem Lake. Ideal for professionals who want premier dining, cafes, and business hubs right outside their doorstep.",
    enHighlights: [
      "Heart of Hanoi",
      "Walkable heritage hub",
      "Premier dining & cafes",
    ],
  },
  {
    slug: "tay-ho",
    name: "Tây Hồ",
    title: "Cho thuê căn hộ Tây Hồ, Hà Nội",
    description:
      "Khám phá căn hộ cho thuê quận Tây Hồ với tầm nhìn hồ thoáng đãng. Không gian sống lý tưởng, cộng đồng tinh hoa, trọn vẹn tiện ích nội khu.",
    intro:
      "Được mệnh danh là 'đất vàng' của cộng đồng quốc tế, Tây Hồ sở hữu không gian sống trong lành với tầm nhìn đắt giá ra mặt hồ. Nơi đây hội tụ phong cách sống thư thái, tách biệt khỏi sự ồn ào nhưng vẫn đầy đủ các tiện ích giải trí, ẩm thực và nghệ thuật cao cấp.",
    image: "/images/districts/tay-ho.webp",
    highlights: [
      "Không gian trong lành",
      "Cộng đồng quốc tế",
      "Tiện ích nội khu",
    ],
    enName: "Tay Ho",
    enTitle: "Apartments for Rent in Tay Ho (West Lake), Hanoi",
    enDescription:
      "Explore lake-view apartments and serviced residences for rent in Tay Ho, Hanoi. Fresh lakeside air, thriving expat community, verified photos, 0% tenant fee.",
    enIntro:
      "Widely known as Hanoi's premier expat neighborhood, Tay Ho (West Lake) pairs breezy lakeside living with international schools, artisan bakeries, fitness studios, and lakeside cafes — offering a calm retreat while staying well connected to central districts.",
    enHighlights: [
      "Breezy lakeside living",
      "Thriving expat community",
      "International schools & cafes",
    ],
  },
  {
    slug: "cau-giay",
    name: "Cầu Giấy",
    title: "Cho thuê căn hộ Cầu Giấy, Hà Nội",
    description:
      "Thuê căn hộ quận Cầu Giấy với thiết kế hiện đại, tiện nghi tối ưu. Vị trí thuận tiện, lý tưởng cho giới văn phòng và chuyên gia trẻ.",
    intro:
      "Cầu Giấy là cực phát triển năng động bậc nhất thủ đô, tập trung hàng loạt tòa nhà văn phòng, khu công nghệ cao và hệ thống giáo dục đa dạng. Không gian sống tại đây mang hơi thở hiện đại, tiện lợi với mạng lưới giao thông đồng bộ cùng vô vàn trung tâm thương mại sầm uất.",
    image: "/images/districts/cau-giay.webp",
    highlights: [
      "Trung tâm văn phòng",
      "Nhịp sống năng động",
      "Tiện ích hiện đại",
    ],
    enName: "Cau Giay",
    enTitle: "Apartments for Rent in Cau Giay, Hanoi",
    enDescription:
      "Modern studios and condominiums for rent in Cau Giay, Hanoi. Close to Grade-A offices, tech hubs, shopping malls, and metro lines — 0% tenant brokerage fee.",
    enIntro:
      "Cau Giay is one of Hanoi's fastest-growing commercial and tech corridors, anchored by Grade-A office towers, universities, and major shopping malls. Its modern apartment stock makes it a top choice for young professionals and corporate commuters.",
    enHighlights: [
      "Office & tech hub",
      "Modern apartment stock",
      "Malls & transit access",
    ],
  },
  {
    slug: "dong-da",
    name: "Đống Đa",
    title: "Cho thuê căn hộ Đống Đa, Hà Nội",
    description:
      "Danh sách căn hộ và chung cư cho thuê tại Đống Đa. Vị trí trung tâm kết nối linh hoạt, nhịp sống sầm uất với vô vàn tiện ích bao quanh.",
    intro:
      "Sở hữu mật độ dân cư đông đúc và nhịp sống sầm uất, Đống Đa là điểm nút giao thông quan trọng kết nối linh hoạt tới mọi khu vực của thành phố. Nơi đây mang đến sự tiện lợi tối đa với mạng lưới tiện ích dày đặc từ y tế, giáo dục đến các khu vui chơi, giải trí đa dạng.",
    image: "/images/districts/dong-da.webp",
    highlights: ["Giao thông kết nối", "Nhịp sống sầm uất", "Tiện ích dày đặc"],
    enName: "Dong Da",
    enTitle: "Apartments for Rent in Dong Da, Hanoi",
    enDescription:
      "Browse apartments and serviced studios for rent in Dong Da, Hanoi. Central transit connections, lively local amenities, transparent VND rent, and 0% tenant fee.",
    enIntro:
      "Centrally positioned in Hanoi, Dong Da connects effortlessly to Ba Dinh, Hoan Kiem, Cau Giay, and Thanh Xuan. Tenants benefit from dense everyday conveniences — hospitals, cafes, supermarkets, and metro stations — at balanced monthly rents.",
    enHighlights: [
      "Central transit links",
      "Vibrant urban lifestyle",
      "Dense daily amenities",
    ],
  },
  {
    slug: "hai-ba-trung",
    name: "Hai Bà Trưng",
    title: "Cho thuê căn hộ Hai Bà Trưng, Hà Nội",
    description:
      "Cho thuê căn hộ cao cấp và dịch vụ tại Hai Bà Trưng. Tận hưởng không gian sống cân bằng giữa nét đô thị truyền thống và khu đô thị kiểu mới.",
    intro:
      "Sự giao thoa hoàn hảo giữa những khu phố sầm uất truyền thống và các đại đô thị quy mô tạo nên sức hút riêng cho Hai Bà Trưng. Nơi đây cung cấp môi trường sống chất lượng cao với các công viên lớn, trung tâm thương mại hiện đại và hệ thống dịch vụ thiết yếu hàng đầu.",
    image: "/images/districts/hai-ba-trung.webp",
    highlights: [
      "Giao thoa cũ & mới",
      "Đại đô thị hiện đại",
      "Hệ thống y tế & giáo dục",
    ],
    enName: "Hai Ba Trung",
    enTitle: "Apartments for Rent in Hai Ba Trung, Hanoi",
    enDescription:
      "Serviced apartments and modern condos for rent in Hai Ba Trung, Hanoi. Minutes from Times City, Vincom Ba Trieu, parks, and top hospitals — 0% tenant fee.",
    enIntro:
      "Hai Ba Trung balances classic Hanoi neighborhoods with large-scale modern developments like Times City and Vincom Ba Trieu. Residents enjoy large green parks, leading international hospitals, shopping complexes, and quick links to Hoan Kiem.",
    enHighlights: [
      "Classic meets modern",
      "Integrated urban townships",
      "Top healthcare & parks",
    ],
  },
  {
    slug: "thanh-xuan",
    name: "Thanh Xuân",
    title: "Cho thuê căn hộ Thanh Xuân, Hà Nội",
    description:
      "Tìm thuê căn hộ quận Thanh Xuân với đa dạng lựa chọn từ studio đến chung cư cao cấp. Vị trí thuận lợi, hạ tầng đồng bộ, tiện nghi đầy đủ.",
    intro:
      "Là một trong những khu vực phát triển hạ tầng mạnh mẽ, Thanh Xuân mang đến trải nghiệm sống tiện nghi với hàng loạt tổ hợp chung cư thương mại quy mô lớn. Vị trí cửa ngõ giúp cư dân dễ dàng di chuyển, đồng thời tận hưởng trọn vẹn các tiện ích sống nội khu phong phú.",
    image: "/images/districts/thanh-xuan.webp",
    highlights: ["Hạ tầng đồng bộ", "Tổ hợp chung cư lớn", "Tiện ích trọn vẹn"],
    enName: "Thanh Xuan",
    enTitle: "Apartments for Rent in Thanh Xuan, Hanoi",
    enDescription:
      "Studios to multi-bedroom condos for rent in Thanh Xuan, Hanoi. Major residential complexes, Cat Linh – Ha Dong metro access, and transparent VND pricing.",
    enIntro:
      "Thanh Xuan offers well-planned residential complexes along key radial avenues and the Cat Linh – Ha Dong urban rail line. With wide selections from practical studios to family-sized condominiums, it delivers strong value and on-site conveniences.",
    enHighlights: [
      "Synchronized infrastructure",
      "Large condo complexes",
      "Full on-site facilities",
    ],
  },
  {
    slug: "hoang-mai",
    name: "Hoàng Mai",
    title: "Cho thuê căn hộ Hoàng Mai, Hà Nội",
    description:
      "Căn hộ cho thuê quận Hoàng Mai view hồ thoáng mát, không gian sống xanh. Đa dạng phân khúc, thiết kế tối ưu cho gia đình và cá nhân.",
    intro:
      "Được thiên nhiên ưu ái với nhiều hồ điều hòa và công viên cây xanh quy mô lớn, Hoàng Mai mang đến không gian sống thoáng đãng, gần gũi với thiên nhiên. Quỹ căn hộ tại đây đa dạng, đáp ứng hoàn hảo nhu cầu của những cư dân mong muốn một môi trường sống cân bằng và trong lành.",
    image: "/images/districts/hoang-mai.webp",
    highlights: ["Không gian xanh", "Nhiều hồ điều hòa", "Phù hợp an cư"],
    enName: "Hoang Mai",
    enTitle: "Apartments for Rent in Hoang Mai, Hanoi",
    enDescription:
      "Affordable and spacious apartments for rent in Hoang Mai, Hanoi. Green parks, regulating lakes, family-friendly layouts, real photos, and 0% tenant fee.",
    enIntro:
      "Surrounded by expansive parks and regulating lakes such as Yen So and Linh Dam, Hoang Mai offers airy green surroundings and generous floor plans at accessible monthly rents — well suited for families and long-term residents.",
    enHighlights: [
      "Green open spaces",
      "Lakeside parks nearby",
      "Great value for families",
    ],
  },
  {
    slug: "long-bien",
    name: "Long Biên",
    title: "Cho thuê căn hộ Long Biên, Hà Nội",
    description:
      "Thuê căn hộ quận Long Biên không gian rộng rãi, quy hoạch chuẩn mực. Trải nghiệm cuộc sống thanh bình chỉ cách phố cổ một cây cầu.",
    intro:
      "Long Biên nổi bật với quy hoạch hạ tầng rộng rãi, hiện đại cùng bầu không khí trong lành, thoáng đãng. Chỉ cách trung tâm phố cổ một cây cầu, nơi đây là lựa chọn lý tưởng cho những ai tìm kiếm sự bình yên, tách biệt khỏi khói bụi nhưng vẫn sở hữu hệ thống tiện ích chuẩn quốc tế.",
    image: "/images/districts/long-bien.webp",
    highlights: ["Quy hoạch rộng rãi", "Không gian bình yên", "Tiện ích quốc tế"],
    enName: "Long Bien",
    enTitle: "Apartments for Rent in Long Bien, Hanoi",
    enDescription:
      "Spacious apartments and riverside residences for rent in Long Bien, Hanoi. Master-planned streets, international schools, AEON Mall, just across the river from Old Quarter.",
    enIntro:
      "Just across the Red River from Hanoi's Old Quarter, Long Bien stands out for wide boulevards, low congestion, golf courses, international schools, and AEON Mall — ideal for residents seeking quiet master-planned living without sacrificing convenience.",
    enHighlights: [
      "Wide master-planned roads",
      "Calm riverside air",
      "International schools & malls",
    ],
  },
  {
    slug: "nam-tu-liem",
    name: "Nam Từ Liêm",
    title: "Cho thuê căn hộ Nam Từ Liêm, Hà Nội",
    description:
      "Cho thuê chung cư và căn hộ quận Nam Từ Liêm. Tâm điểm phát triển mới với hạ tầng thông minh, kiến trúc hiện đại và cộng đồng văn minh.",
    intro:
      "Là tâm điểm phát triển mới của thủ đô, Nam Từ Liêm quy tụ hàng loạt biểu tượng kiến trúc và các khu đô thị thông minh mang tầm vóc quốc tế. Khu vực này thu hút tầng lớp trí thức trẻ và cộng đồng cư dân đa quốc gia nhờ môi trường sống văn minh, không gian mở và hạ tầng giao thông xuất sắc.",
    image: "/images/districts/nam-tu-liem.webp",
    highlights: [
      "Tâm điểm mới",
      "Cộng đồng đa quốc gia",
      "Khu đô thị thông minh",
    ],
    enName: "Nam Tu Liem",
    enTitle: "Apartments for Rent in Nam Tu Liem (My Dinh), Hanoi",
    enDescription:
      "Modern condos and serviced apartments for rent in Nam Tu Liem (My Dinh & Keangnam), Hanoi. Korean & international community, smart townships, 0% tenant fee.",
    enIntro:
      "Home to My Dinh, Keangnam Landmark, and major smart townships, Nam Tu Liem is Hanoi's modern western hub. Featuring a large Korean and multinational community, wide avenues, and contemporary high-rise residences, it is built for seamless urban living.",
    enHighlights: [
      "Hanoi's modern west hub",
      "Multinational community",
      "Smart urban townships",
    ],
  },
  {
    slug: "bac-tu-liem",
    name: "Bắc Từ Liêm",
    title: "Cho thuê căn hộ Bắc Từ Liêm, Hà Nội",
    description:
      "Khám phá căn hộ cho thuê quận Bắc Từ Liêm. Môi trường sống trong lành, quy hoạch hiện đại, không gian lý tưởng để an cư và làm việc.",
    intro:
      "Bắc Từ Liêm đang chuyển mình mạnh mẽ với các đại đô thị được quy hoạch bài bản và mật độ cây xanh cao. Sự hiện diện của các khu ngoại giao và công viên rộng lớn giúp nơi đây duy trì được nhịp sống thanh bình, an ninh đảm bảo cùng một không gian an cư lý tưởng.",
    image: "/images/districts/bac-tu-liem.webp",
    highlights: [
      "Quy hoạch bài bản",
      "Mật độ cây xanh cao",
      "Không gian an ninh",
    ],
    enName: "Bac Tu Liem",
    enTitle: "Apartments for Rent in Bac Tu Liem, Hanoi",
    enDescription:
      "Apartments and modern condos for rent in Bac Tu Liem, Hanoi. Near Diplomatic Corps (Ngoai Giao Doan) & Starlake, lush parks, secure townships, 0% tenant fee.",
    enIntro:
      "Anchored by the Diplomatic Corps urban area and Starlake, Bac Tu Liem offers thoughtfully master-planned residential zones with high greenery ratios, expansive parks, and quiet security just minutes from West Lake.",
    enHighlights: [
      "Master-planned townships",
      "High greenery coverage",
      "Secure residential zones",
    ],
  },
  {
    slug: "ha-dong",
    name: "Hà Đông",
    title: "Cho thuê căn hộ Hà Đông, Hà Nội",
    description:
      "Cho thuê căn hộ quận Hà Đông đa dạng diện tích. Vị trí kết nối thuận tiện qua tuyến metro, tiện ích nội khu phong phú cho cuộc sống năng động.",
    intro:
      "Hà Đông vươn mình trở thành một cực an cư sầm uất với nhịp sống trẻ trung và năng động. Hệ thống tiện ích phong phú từ các trung tâm thương mại lớn đến sự tiện lợi của tuyến đường sắt trên cao giúp cư dân tại đây tận hưởng một cuộc sống trọn vẹn, dễ dàng kết nối tới muôn nơi.",
    image: "/images/districts/ha-dong.webp",
    highlights: ["Nhịp sống trẻ trung", "Kết nối Metro", "Tiện ích phong phú"],
    enName: "Ha Dong",
    enTitle: "Apartments for Rent in Ha Dong, Hanoi",
    enDescription:
      "Modern apartments for rent in Ha Dong, Hanoi. Direct Cat Linh – Ha Dong metro access, AEON Mall Ha Dong, competitive monthly rents, and 0% tenant fee.",
    enIntro:
      "Ha Dong is a vibrant residential hub in southwest Hanoi connected directly to the city center via the Cat Linh – Ha Dong elevated metro line. With AEON Mall Ha Dong, modern high-rises, and competitive rents, it suits young families and commuters alike.",
    enHighlights: [
      "Direct metro connection",
      "Youthful urban energy",
      "Rich shopping & parks",
    ],
  },
];

const bySlug = new Map(DISTRICT_LANDINGS.map((item) => [item.slug, item]));
const byName = new Map(DISTRICT_LANDINGS.map((item) => [item.name, item]));

function normalizeDistrictKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const byNormalizedKey = new Map(
  DISTRICT_LANDINGS.map((item) => [normalizeDistrictKey(item.name), item]),
);

export function resolveDistrict(raw: string): DistrictLanding | undefined {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "all") return undefined;
  return (
    byName.get(trimmed) ||
    bySlug.get(trimmed.toLowerCase()) ||
    byNormalizedKey.get(normalizeDistrictKey(trimmed))
  );
}

/**
 * Chuẩn hóa tham số quận (đơn, ngăn cách dấu phẩy, lặp param, slug hoặc tên cũ)
 * sang mảng tên quận hợp lệ theo hằng số dự án, loại trùng và giữ thứ tự.
 */
export function parseDistrictParam(
  raw?: string | string[] | null,
): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of items) {
    if (typeof item !== "string") continue;
    for (const part of item.split(",")) {
      const landing = resolveDistrict(part);
      if (!landing || seen.has(landing.name)) continue;
      seen.add(landing.name);
      result.push(landing.name);
    }
  }

  return result;
}

/**
 * Serialize mảng quận sang định dạng URL chuẩn bằng slug:
 * 0 quận -> undefined, 1 quận -> "ba-dinh", 2+ quận -> "ba-dinh,dong-da".
 */
export function serializeDistrictParam(
  raw?: string | string[] | null,
): string | undefined {
  const names = parseDistrictParam(raw);
  if (names.length === 0) return undefined;
  return names
    .map((name) => byName.get(name)?.slug)
    .filter((slug): slug is string => Boolean(slug))
    .join(",");
}

export function formatDistrictHeading(districts: string[]): string {
  const names = parseDistrictParam(districts);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return names.join(", ");
  return `${names.length} quận đã chọn`;
}

export function formatDistrictTriggerLabel(
  districts: string[],
  compact = false,
  locale: "vi" | "en" = "vi",
): string {
  const names = parseDistrictParam(districts);
  if (names.length === 0) return locale === "en" ? "All districts" : "Tất cả quận";
  const formatName = (name: string) =>
    locale === "en"
      ? name
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/đ/g, "d")
          .replace(/Đ/g, "D")
      : name;
  if (names.length === 1) return formatName(names[0]);
  return compact
    ? locale === "en"
      ? `${names.length} districts`
      : `Đã chọn ${names.length} quận`
    : `${formatName(names[0])} +${names.length - 1}`;
}

export function getDistrictBySlug(slug: string): DistrictLanding | undefined {
  return bySlug.get(slug);
}

export function getDistrictByName(name: string): DistrictLanding | undefined {
  return byName.get(name);
}

export function districtPath(name: string, locale: Locale = "vi"): string {
  const landing = getDistrictByName(name);
  if (locale === "en") {
    if (landing) return `/en/${landing.slug}`;
    return `/en/search?district=${encodeURIComponent(name)}`;
  }
  if (landing) return `/${landing.slug}`;
  return `/tim-kiem?district=${encodeURIComponent(name)}`;
}

export function districtFromPathname(pathname: string): string | undefined {
  const trimmed = pathname.replace(/\/+$/, "") || "/";
  const searchMatch = trimmed.match(/^\/tim-kiem\/([^/?#]+)/);
  if (searchMatch) return getDistrictBySlug(searchMatch[1])?.name;
  const enMatch = trimmed.match(/^\/en\/([^/?#]+)/);
  if (enMatch) return getDistrictBySlug(enMatch[1])?.name;
  if (trimmed === "/" || trimmed.includes("/", 1)) return undefined;
  return getDistrictBySlug(trimmed.slice(1))?.name;
}

export type SearchViewMode = "grid" | "split" | "map";

export type SearchHrefInput = {
  query?: string;
  /** @deprecated Dùng `districts` (mảng). Giữ để tương thích ngược. */
  district?: string;
  districts?: string[];
  category?: string;
  price?: string;
  roomType?: string;
  available?: boolean | string;
  tags?: string;
  sort?: string;
  view?: SearchViewMode;
  page?: number;
  cursor?: string | null;
  before?: string | null;
  locale?: Locale;
};

export function buildSearchHref(input: SearchHrefInput): string {
  const serializedDistrict = serializeDistrictParam([
    ...(input.districts ?? []),
    ...(input.district ? [input.district] : []),
  ]);
  const params = new URLSearchParams();

  if (input.query) params.set("query", input.query);
  if (input.category) params.set("category", input.category);
  if (serializedDistrict) {
    params.set("district", serializedDistrict);
  }
  if (input.price) params.set("price", input.price);
  if (input.roomType) params.set("roomType", input.roomType);
  if (input.available === true) {
    params.set("available", "now");
  } else if (typeof input.available === "string") {
    const trimmed = input.available.trim().toLowerCase();
    if (trimmed === "1" || trimmed === "true" || trimmed === "available" || trimmed === "now") {
      params.set("available", "now");
    } else if (trimmed === "1m" || trimmed === "2m" || trimmed === "3m") {
      params.set("available", trimmed);
    }
  }
  if (input.tags) params.set("tags", input.tags);
  if (input.sort && input.sort !== "newest") params.set("sort", input.sort);
  if (input.view === "split" || input.view === "map") {
    params.set("view", input.view);
  }
  if (input.page && input.page > 1) params.set("page", String(input.page));
  if (input.cursor && input.page && input.page > 1) {
    params.set("cursor", input.cursor);
  }
  if (input.before && input.page && input.page > 1) {
    params.set("before", input.before);
  }

  const basePath = input.locale === "en" ? "/en/search" : "/tim-kiem";
  const queryString = params.toString();
  return queryString ? `${basePath}?${queryString}` : basePath;
}

export function buildDistrictLandingHref(
  slug: string,
  input: Pick<SearchHrefInput, "sort" | "page" | "cursor" | "before" | "locale"> = {},
): string {
  const params = new URLSearchParams();
  if (input.sort && input.sort !== "newest") params.set("sort", input.sort);
  if (input.page && input.page > 1) params.set("page", String(input.page));
  if (input.cursor && input.page && input.page > 1) {
    params.set("cursor", input.cursor);
  }
  if (input.before && input.page && input.page > 1) {
    params.set("before", input.before);
  }
  const basePath = input.locale === "en" ? `/en/${slug}` : `/${slug}`;
  const queryString = params.toString();
  return queryString ? `${basePath}?${queryString}` : basePath;
}

export interface DistrictMetadataOptions {
  locale?: Locale;
  includeEnAlternate?: boolean;
}

export function getDistrictMetadata(
  landing: DistrictLanding,
  canonicalPath?: string,
  options?: DistrictMetadataOptions,
): Metadata {
  const locale: Locale = options?.locale ?? "vi";
  const includeEnAlternate = Boolean(options?.includeEnAlternate);
  const viPath = `/${landing.slug}`;
  const enPath = `/en/${landing.slug}`;
  const effectiveCanonical =
    canonicalPath || (locale === "en" ? enPath : viPath);

  if (locale === "en") {
    return {
      title: landing.enTitle,
      description: landing.enDescription,
      keywords: [
        `${landing.enName} apartment for rent`,
        `serviced apartment ${landing.enName}`,
        `apartments in ${landing.enName} Hanoi`,
        "hanoi apartment for rent",
      ],
      ...(includeEnAlternate ? {} : { robots: { index: false, follow: true } }),
      alternates: {
        canonical: effectiveCanonical,
        languages: includeEnAlternate
          ? {
              "vi-VN": viPath,
              en: effectiveCanonical,
              "x-default": viPath,
            }
          : {
              "vi-VN": viPath,
              "x-default": viPath,
            },
      },
      openGraph: {
        title: `${landing.enTitle} | ${SITE.name}`,
        description: landing.enDescription,
        url: effectiveCanonical,
        siteName: SITE.name,
        locale: "en_US",
        type: "website",
        images: [
          {
            url: landing.image,
            alt: landing.enTitle,
          },
        ],
      },
      twitter: {
        card: "summary_large_image",
        title: `${landing.enTitle} | ${SITE.name}`,
        description: landing.enDescription,
        images: [landing.image],
      },
    };
  }

  return {
    title: landing.title,
    description: landing.description,
    keywords: [
      `thuê căn hộ ${landing.name}`,
      `căn hộ dịch vụ ${landing.name}`,
      `${landing.name} apartment for rent`,
      "hanoi apartment for rent",
    ],
    alternates: {
      canonical: effectiveCanonical,
      languages: {
        "vi-VN": effectiveCanonical,
        ...(includeEnAlternate ? { en: enPath } : {}),
        "x-default": effectiveCanonical,
      },
    },
    openGraph: {
      title: `${landing.title} | ${SITE.name}`,
      description: landing.description,
      url: effectiveCanonical,
      siteName: SITE.name,
      locale: SITE.locale,
      type: "website",
      images: [
        {
          url: landing.image,
          alt: landing.title,
        },
      ],
    },
  };
}

export function districtMetadata(
  landing: DistrictLanding,
  options?: DistrictMetadataOptions,
): Metadata {
  return getDistrictMetadata(landing, undefined, options);
}

export function buildDistrictMetadata(
  landing: DistrictLanding,
  options?: DistrictMetadataOptions,
): Metadata {
  return getDistrictMetadata(landing, undefined, options);
}