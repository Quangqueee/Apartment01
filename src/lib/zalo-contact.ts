import type { Apartment } from "@/lib/types";
import { getDownloadListingCode, getPublicListingCode } from "@/lib/source-code";
import { formatPrice } from "@/lib/utils";

export const ZALO_PHONE_NUMBER = "0812442111";
export const HOTLINE_TEL_HREF = "tel:0812442111";

type ApartmentZaloInput = Pick<
  Apartment,
  "id" | "publicNumber" | "district" | "price"
> & {
  street?: string | null;
  ward?: string | null;
};

export function getZaloListingCode(
  apartment: Pick<Apartment, "id" | "publicNumber">,
): string {
  const publicCode = getPublicListingCode(apartment.id, apartment.publicNumber);
  if (publicCode && publicCode !== "Chưa cấp mã") {
    return publicCode;
  }
  return getDownloadListingCode(apartment.id, apartment.publicNumber);
}

/**
 * Build a pre-filled Zalo inquiry message using only public listing fields
 * (HR-xxxx code, street/ward/district, price, and optional page URL).
 * Never includes exact house numbers or landlord contact info.
 */
export function buildApartmentZaloMessage(
  apartment: ApartmentZaloInput,
  pageUrl?: string,
): string {
  const code = getZaloListingCode(apartment);
  const location =
    [apartment.street, apartment.ward, apartment.district]
      .map((part) => (typeof part === "string" ? part.trim() : ""))
      .filter(Boolean)
      .join(", ") || "Hà Nội";
  const priceLabel =
    typeof apartment.price === "number" && Number.isFinite(apartment.price)
      ? `₫${(apartment.price * 1_000_000).toLocaleString("vi-VN")}/tháng`
      : formatPrice(apartment.price);

  const base = `Chào Hanoi Residences, mình quan tâm căn ${code} tại ${location}, giá ${priceLabel}.`;
  return pageUrl ? `${base} Link: ${pageUrl}` : base;
}

export function buildApartmentZaloUrl(
  apartment: ApartmentZaloInput,
  pageUrl?: string,
): string {
  const message = buildApartmentZaloMessage(apartment, pageUrl);
  return `https://zalo.me/${ZALO_PHONE_NUMBER}?text=${encodeURIComponent(message)}`;
}
