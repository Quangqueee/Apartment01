import type { Apartment, RoomType } from "@/lib/types";

export const MIN_SAMPLE_FOR_MEDIAN = 5;

export type DistrictMedianRoomType = "studio" | "1n1k" | "2n1k";

export interface DistrictRoomMedianStat {
  roomType: DistrictMedianRoomType;
  label: string;
  count: number;
  medianVnd: number | null;
  minVnd: number | null;
  maxVnd: number | null;
  hasEnoughSample: boolean;
}

const TARGET_ROOM_TYPES: Array<{ roomType: DistrictMedianRoomType; label: string }> = [
  { roomType: "studio", label: "Căn hộ Studio" },
  { roomType: "1n1k", label: "1 phòng ngủ (1N1K)" },
  { roomType: "2n1k", label: "2 phòng ngủ (2N1K)" },
];

export function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Tính giá thuê trung vị (VND tròn) theo loại căn cho các căn đang mở (available).
 * Quy tắc chặt chẽ: CHỈ trả về `medianVnd` khi nhóm có >= 5 căn đang mở.
 */
export function computeDistrictRoomMedians(
  apartments: Array<
    Pick<Apartment, "price" | "status" | "submissionStatus"> & {
      roomType?: RoomType | string;
    }
  >,
): DistrictRoomMedianStat[] {
  const openPublished = apartments.filter(
    (apt) =>
      (apt.submissionStatus === undefined || apt.submissionStatus === "published") &&
      apt.status !== "rented" &&
      typeof apt.price === "number" &&
      Number.isFinite(apt.price) &&
      apt.price > 0,
  );

  return TARGET_ROOM_TYPES.map(({ roomType, label }) => {
    const pricesVnd = openPublished
      .filter((apt) => apt.roomType === roomType)
      .map((apt) => Math.round(apt.price * 1_000_000));

    const count = pricesVnd.length;
    const hasEnoughSample = count >= MIN_SAMPLE_FOR_MEDIAN;
    const medianRaw = hasEnoughSample ? computeMedian(pricesVnd) : null;

    return {
      roomType,
      label,
      count,
      medianVnd: medianRaw !== null ? Math.round(medianRaw / 10_000) * 10_000 : null,
      minVnd: hasEnoughSample ? Math.min(...pricesVnd) : null,
      maxVnd: hasEnoughSample ? Math.max(...pricesVnd) : null,
      hasEnoughSample,
    };
  });
}
