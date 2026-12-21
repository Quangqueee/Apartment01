import type { Apartment } from "@/lib/types";

export interface AmenityChecklistResult {
  available: string[];
  unconfirmed: string[];
}

const STANDARD_AMENITIES: Array<{
  label: string;
  tag?: string;
  keywords: string[];
}> = [
  { label: "Thang máy", keywords: ["thang máy", "thang may", "elevator"] },
  { label: "Ban công / Cửa sổ thoáng", keywords: ["ban công", "ban cong", "balcony", "cửa sổ thoáng"] },
  { label: "Điều hòa", keywords: ["điều hòa", "dieu hoa", "máy lạnh", "air con"] },
  { label: "Bình nóng lạnh", keywords: ["nóng lạnh", "nong lanh", "nước nóng"] },
  { label: "Máy giặt riêng", keywords: ["máy giặt", "may giat", "giặt sấy", "giặt riêng"] },
  { label: "Tủ lạnh", keywords: ["tủ lạnh", "tu lanh", "fridge"] },
  { label: "Khu bếp nấu ăn", keywords: ["bếp", "bep", "tủ bếp", "bếp từ", "kitchen"] },
  { label: "Khóa vân tay / Thẻ từ", keywords: ["vân tay", "van tay", "thẻ từ", "smart lock", "khóa từ"] },
  { label: "Chỗ để xe máy", keywords: ["để xe", "de xe", "gửi xe", "bãi xe", "parking"] },
  { label: "Cho phép thú cưng", tag: "pet_friendly", keywords: ["thú cưng", "thu cung", "nuôi mèo", "nuôi chó", "pet"] },
  { label: "Ô tô đỗ cửa / Gần bãi ô tô", keywords: ["ô tô", "o to", "oto", "xe hơi"] },
  { label: "Tầm nhìn hồ", tag: "lake_view", keywords: ["view hồ", "tầm nhìn hồ", "gần hồ"] },
];

/**
 * Tách danh sách tiện nghi 2 cột (Có / Chưa ghi nhận) dựa hoàn toàn trên dữ liệu thật của căn hộ.
 * Tuyệt đối không tự bịa "Có" nếu không có trong tags / highlights / mô tả.
 */
export function extractAmenityChecklist(
  apartment: Pick<Apartment, "tags" | "aiContent" | "details" | "design">,
): AmenityChecklistResult {
  const tags = new Set((apartment.tags || []).map((t) => String(t).toLowerCase()));
  const textBlob = [
    ...(apartment.aiContent?.highlights || []),
    apartment.aiContent?.description || "",
    apartment.details || "",
    apartment.design || "",
  ]
    .join(" \n ")
    .toLowerCase();

  const available: string[] = [];
  const unconfirmed: string[] = [];

  for (const item of STANDARD_AMENITIES) {
    const matchedTag = item.tag ? tags.has(item.tag) : false;
    const matchedText = item.keywords.some((kw) => textBlob.includes(kw));
    if (matchedTag || matchedText) {
      available.push(item.label);
    } else {
      unconfirmed.push(item.label);
    }
  }

  return { available, unconfirmed };
}
