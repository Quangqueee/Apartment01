/**
 * Tiện ích chia lô & gom trùng địa chỉ cho công cụ Gắn tọa độ bản đồ (Geocode).
 * Dùng chung an toàn giữa client (AdminDataToolsModal) và server (/api/apartments/geocode).
 */

export const GEOCODE_MAX_BATCH_SIZE = 100;

export const GEOCODE_BATCH_SIZE_OPTIONS = [10, 25, 50, 100] as const;

export type GeocodeBatchSizeOption = (typeof GEOCODE_BATCH_SIZE_OPTIONS)[number];

/** Số địa chỉ duy nhất tối đa mỗi lô nhỏ gửi lên API để luôn phản hồi nhanh, không chạm timeout máy chủ. */
export const GEOCODE_CHUNK_MAX_DISTINCT_KEYS = 10;

/** Trần cứng tổng số căn mỗi lô nhỏ (khi nhiều căn trùng cùng 1 tòa nhà/địa chỉ). */
export const GEOCODE_CHUNK_MAX_ITEMS = 50;

export interface GeocodeBatchCandidate {
  id: string;
  address?: string | null;
  primaryQuery?: string | null;
}

/**
 * Tạo khóa gom nhóm địa chỉ đã chuẩn hóa (lược số phòng/tầng, gộp khoảng trắng, bỏ dấu)
 * để các căn hộ trong cùng tòa nhà / cùng số nhà rơi vào chung 1 lô gửi lên server,
 * tận dụng tối đa cơ chế gom trùng in-flight (`inflight.get(dedupeKey)`).
 */
export function normalizeGeocodeGroupKey(
  rawAddress?: string | null,
  primaryQuery?: string | null,
): string {
  const source = (primaryQuery || "").trim() || (rawAddress || "").trim();
  if (!source) return "";

  const cleaned = source
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    // Lược các tiền tố phòng/tầng/căn đứng đầu hoặc sau dấu phẩy để gom cùng tòa nhà
    .replace(
      /(?:^|[,\s;|/-])(?:phong|p|tang|t|can|can\s+ho|ch|ma\s+phong|room|floor|unit)\.?\s*[a-z]?\d+[a-z0-9-]*(?=\s|[,\s;|/-]|$)/g,
      " ",
    )
    .replace(/[^a-z0-9/\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned;
}

/**
 * Chọn tối đa `batchSize` căn (giữ nguyên thứ tự ưu tiên từ Bước 1),
 * sau đó gom các căn trùng địa chỉ chuẩn hóa lại cạnh nhau và chia thành các lô nhỏ
 * giới hạn theo số địa chỉ duy nhất (`maxDistinctKeysPerChunk`) để:
 * - Luôn hoàn tất từng lô nhỏ trong vài giây (không chạm timeout máy chủ 90s / ngân sách 45s).
 * - Tối đa hóa gom trùng địa chỉ trên cùng 1 lô gửi lên server (tiết kiệm lượt gọi Goong/Geoapify).
 * - Cập nhật tiến độ & lượt gọi API theo thời gian thực qua từng lô.
 */
export function planGeocodeDryRunChunks(
  candidates: ReadonlyArray<GeocodeBatchCandidate>,
  batchSize: number,
  options?: {
    maxDistinctKeysPerChunk?: number;
    maxItemsPerChunk?: number;
  },
): {
  targetIds: string[];
  chunks: string[][];
  distinctAddressCount: number;
} {
  const safeBatchSize = Math.max(
    1,
    Math.min(GEOCODE_MAX_BATCH_SIZE, Math.floor(batchSize)),
  );
  const maxDistinctKeys = Math.max(
    1,
    Math.floor(options?.maxDistinctKeysPerChunk ?? GEOCODE_CHUNK_MAX_DISTINCT_KEYS),
  );
  const maxItems = Math.max(
    maxDistinctKeys,
    Math.min(
      GEOCODE_MAX_BATCH_SIZE,
      Math.floor(options?.maxItemsPerChunk ?? GEOCODE_CHUNK_MAX_ITEMS),
    ),
  );

  const selected = candidates.slice(0, safeBatchSize);
  if (selected.length === 0) {
    return { targetIds: [], chunks: [], distinctAddressCount: 0 };
  }

  // Nhóm các căn theo khóa địa chỉ chuẩn hóa, giữ nguyên thứ tự xuất hiện đầu tiên
  const groupOrder: string[] = [];
  const groups = new Map<string, string[]>();

  for (const item of selected) {
    const key = normalizeGeocodeGroupKey(item.address, item.primaryQuery) || `__id:${item.id}`;
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = [];
      groups.set(key, bucket);
      groupOrder.push(key);
    }
    bucket.push(item.id);
  }

  const targetIds: string[] = [];
  const chunks: string[][] = [];
  let currentChunk: string[] = [];
  let currentDistinctCount = 0;

  const flushChunk = () => {
    if (currentChunk.length > 0) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentDistinctCount = 0;
    }
  };

  for (const key of groupOrder) {
    const ids = groups.get(key) || [];
    for (const id of ids) targetIds.push(id);

    // Nếu 1 nhóm đơn lẻ lớn hơn maxItems (hiếm gặp), tách riêng thành các lô kích thước maxItems
    if (ids.length > maxItems) {
      flushChunk();
      for (let i = 0; i < ids.length; i += maxItems) {
        chunks.push(ids.slice(i, i + maxItems));
      }
      continue;
    }

    const wouldExceedKeys = currentDistinctCount + 1 > maxDistinctKeys;
    const wouldExceedItems = currentChunk.length + ids.length > maxItems;
    if (currentChunk.length > 0 && (wouldExceedKeys || wouldExceedItems)) {
      flushChunk();
    }

    currentChunk.push(...ids);
    currentDistinctCount += 1;
  }

  flushChunk();

  return {
    targetIds,
    chunks,
    distinctAddressCount: groupOrder.length,
  };
}
