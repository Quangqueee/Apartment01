export type Locale = "vi" | "en";

export const DEFAULT_LOCALE: Locale = "vi";
export const SUPPORTED_LOCALES: readonly Locale[] = ["vi", "en"];

export const SITE_DICTIONARY: Record<
  Locale,
  {
    brandName: string;
    tagline: string;
    navApartments: string;
    navMap: string;
    navDistricts: string;
    navGuide: string;
    navSubmit: string;
    ctaExplore: string;
    ctaZalo: string;
    zeroBrokerFee: string;
  }
> = {
  vi: {
    brandName: "Hanoi Residences",
    tagline: "Căn hộ cho thuê tại Hà Nội — Ảnh thật, giá minh bạch",
    navApartments: "Căn hộ",
    navMap: "Bản đồ",
    navDistricts: "Theo Quận",
    navGuide: "Cẩm nang",
    navSubmit: "Ký gửi",
    ctaExplore: "Xem danh sách căn hộ",
    ctaZalo: "Nhắn Zalo ngay",
    zeroBrokerFee: "0đ phí môi giới khách thuê",
  },
  en: {
    brandName: "Hanoi Residences",
    tagline: "Verified apartments for rent in Hanoi — Real photos, transparent VND pricing",
    navApartments: "Apartments",
    navMap: "Map",
    navDistricts: "Districts",
    navGuide: "Rental Guide",
    navSubmit: "List Property",
    ctaExplore: "Browse Vietnamese catalog",
    ctaZalo: "Chat on Zalo",
    zeroBrokerFee: "0% tenant brokerage fee",
  },
};

export function getDictionary(locale: Locale = DEFAULT_LOCALE) {
  return SITE_DICTIONARY[locale] || SITE_DICTIONARY[DEFAULT_LOCALE];
}

export function getAlternateLocalePath(locale: Locale): string {
  return locale === "en" ? "/en" : "/";
}
