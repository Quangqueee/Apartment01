/**
 * Logic thuần (dùng chung an toàn giữa client và server) cho hàng đợi gắn tọa độ bản đồ (Goong):
 * - Dấu vân tay địa chỉ + quận (không lưu địa chỉ thô) để tự động quay lại hàng đợi Chưa quét mới
 *   ngay khi địa chỉ hoặc quận thay đổi (Phương án A).
 * - Phân loại kết quả chạy thử: tách bạch lỗi tạm thời (mạng, timeout, 429, hết hạn mức)
 *   với căn khó (không tìm thấy / độ tin cậy thấp / thiếu địa chỉ).
 * - Bộ cập nhật trạng thái UI tại chỗ (0 refetch sau khi xác nhận hoặc chạy thử).
 */

import { normalizeDistrictKey } from "./hanoi-geo";
import type { ApartmentGeo } from "./types";

export const GEOCODE_SKIPPED_DOC_PATH = "system_meta/geocode_skipped_v1";

export type GeocodeSkipReason =
  | "not_found"
  | "low_confidence"
  | "empty_address";

export type GeocodeDryRunMode =
  | "missing_only"
  | "skipped_only"
  | "bad_only"
  | "regeocode_all";

export const GEOCODE_SKIP_REASON_LABEL: Record<GeocodeSkipReason, string> = {
  not_found: "Không tìm thấy tọa độ",
  low_confidence: "Tin cậy thấp / tâm đường",
  empty_address: "Thiếu địa chỉ",
};

/**
 * Bản ghi gọn lưu trong `system_meta/geocode_skipped_v1` (chỉ Admin SDK truy cập,
 * tuyệt đối không lưu địa chỉ gốc hay PII, không chạm vào document `apartments/{id}`).
 */
export interface GeocodeSkippedEntry {
  r: GeocodeSkipReason;
  /** Dấu vân tay hex 32 ký tự của (quận chuẩn hóa + địa chỉ chuẩn hóa). */
  fp: string;
  /** ISO timestamp lần thử gần nhất. */
  at: string;
  /** Số lần đã thử. */
  c: number;
  /** Nguồn gần nhất ("goong" | "geoapify" | null). */
  p?: string | null;
  /** Độ chính xác gần nhất (vd: "street") với nhóm low_confidence. */
  pr?: string | null;
  /** Độ tin cậy gần nhất (0..1) với nhóm low_confidence. */
  cf?: number | null;
  /** Ghi chú ngắn không chứa PII. */
  d?: string | null;
}

export interface GeocodeSkippedItemView {
  id: string;
  publicNumber: number | null;
  district: string;
  addressPreview: string;
  hasRawAddress: boolean;
  reason: GeocodeSkipReason;
  attemptCount: number;
  lastTriedAt: string;
  lastProvider: string | null;
  lastPrecision: string | null;
  lastConfidence: number | null;
  detail: string | null;
}

export interface GeocodeMissingItemView {
  id: string;
  publicNumber: number | null;
  district: string;
  addressPreview: string;
  hasRawAddress: boolean;
  primaryQuery: string;
}

export interface GeocodeExistingItemView {
  id: string;
  publicNumber: number | null;
  district: string;
  addressPreview: string;
  lat: number;
  lng: number;
  precision: string;
  source: string;
  confidence: number | null;
  status: "valid" | "manual" | "bad";
  reasons: string[];
  clusterCount: number;
  clusterDistinctAddresses: number;
  queryUsed: string;
}

export interface GeocodeDistrictSummaryView {
  district: string;
  total: number;
  missing: number;
  missingUnscanned: number;
  skipped: number;
  valid: number;
  manual: number;
  bad: number;
}

export interface GeocodeStatsView {
  totalApartments: number;
  geocodedCount: number;
  missingGeoCount: number;
  missingUnscannedCount?: number;
  skippedGeoCount?: number;
  manualCount?: number;
  badGeoCount?: number;
  suspectClusterCount?: number;
  dateKey: string;
  usedCreditsToday: number;
  dailyLimit: number;
  remainingCredits: number;
  hasApiKey?: boolean;
  hasGoongApiKey?: boolean;
  hasGeoapifyApiKey?: boolean;
  primaryProvider?: "goong" | "geoapify" | "internal_only";
  districts?: GeocodeDistrictSummaryView[];
  selectedDistrict?: string | null;
  selectedSummary?: GeocodeDistrictSummaryView | null;
  missingItems?: GeocodeMissingItemView[];
  skippedItems?: GeocodeSkippedItemView[];
  existingItems?: GeocodeExistingItemView[];
}

export interface AppliedGeocodeResultItem {
  id: string;
  publicNumber?: number | null;
  district: string;
  addressPreview?: string;
  geo: ApartmentGeo;
}

function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  // Avalanche mix
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35) >>> 0;
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/**
 * Tạo dấu vân tay ổn định (128-bit hex) từ quận chuẩn hóa + địa chỉ chuẩn hóa (giữ dấu tiếng Việt).
 * Bất kỳ thay đổi thực chất nào ở địa chỉ hoặc quận đều tạo dấu vân tay mới → căn tự động quay lại
 * hàng đợi Chưa quét mới mà không cần lưu địa chỉ thô vào document metadata nội bộ.
 */
export function buildGeocodeAddressFingerprint(
  rawAddress?: string | null,
  district?: string | null,
): string {
  const distKey = normalizeDistrictKey(district || "");
  const normAddr = String(rawAddress || "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  const canonical = `${distKey}|${normAddr}`;
  const h1 = fnv1a32(canonical, 0x811c9dc5);
  const h2 = fnv1a32(`#2:${canonical}`, 0x9e3779b1);
  const h3 = fnv1a32(`${canonical}:#3`, 0x85ebca77);
  const h4 = fnv1a32(`len:${canonical.length}:${canonical}`, 0xc2b2ae3d);
  return [h1, h2, h3, h4]
    .map((v) => v.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Kiểm tra bản ghi *Tạm bỏ qua* còn hiệu lực với địa chỉ & quận hiện tại hay không.
 * Nếu quản trị viên đã sửa địa chỉ hoặc đổi quận → trả về `false` để căn tự động quay lại hàng đợi Chưa quét mới.
 */
export function isActiveGeocodeSkip(
  entry: GeocodeSkippedEntry | undefined | null,
  rawAddress?: string | null,
  district?: string | null,
): boolean {
  if (!entry || typeof entry.fp !== "string" || !entry.fp) return false;
  return entry.fp === buildGeocodeAddressFingerprint(rawAddress, district);
}

export function isLowConfidenceGeoResult(
  geo: Pick<ApartmentGeo, "precision" | "confidence"> | null | undefined,
  explicitLowConfidence?: boolean,
): boolean {
  if (explicitLowConfidence === true) return true;
  if (!geo) return false;
  return (
    geo.precision === "street" ||
    geo.precision === "district" ||
    (typeof geo.confidence === "number" && geo.confidence < 0.5)
  );
}

/**
 * Phân loại kết quả dry-run cho 1 căn hộ theo Phương án A + bảo vệ tuyệt đối lỗi tạm thời:
 * - Lỗi tạm thời (mạng, timeout, 429, 5xx, hết quota) → `null` (tuyệt đối KHÔNG đánh dấu Tạm bỏ qua).
 * - Thiếu địa chỉ / Không tìm thấy / Độ tin cậy thấp (mức đường hoặc confidence < 0.5) → đánh dấu Tạm bỏ qua.
 * - Tìm thấy tọa độ tin cậy tốt (`ready` & `!lowConfidence`) → `"clear"` (xóa khỏi Tạm bỏ qua nếu trước đó nằm trong nhóm này).
 */
export function classifyDryRunSkipOutcome(item: {
  status: "ready" | "not_found" | "stopped_limit" | "error";
  lowConfidence?: boolean;
  transientError?: boolean;
  emptyAddress?: boolean;
  newGeo?: Pick<ApartmentGeo, "precision" | "confidence"> | null;
}): GeocodeSkipReason | "clear" | null {
  if (item.status === "stopped_limit" || item.transientError === true) {
    return null;
  }
  if (item.emptyAddress === true) {
    return "empty_address";
  }
  if (item.status === "error") {
    return null;
  }
  if (item.status === "not_found") {
    return "not_found";
  }
  if (item.status === "ready") {
    if (isLowConfidenceGeoResult(item.newGeo, item.lowConfidence)) {
      return "low_confidence";
    }
    return "clear";
  }
  return null;
}

const VALID_SKIP_REASONS = new Set<GeocodeSkipReason>([
  "not_found",
  "low_confidence",
  "empty_address",
]);

export function parseGeocodeSkippedDoc(
  rawDoc: Record<string, unknown> | null | undefined,
): Map<string, GeocodeSkippedEntry> {
  const map = new Map<string, GeocodeSkippedEntry>();
  if (!rawDoc || typeof rawDoc !== "object") return map;
  const rawEntries = rawDoc.entries;
  if (!rawEntries || typeof rawEntries !== "object" || Array.isArray(rawEntries)) {
    return map;
  }
  for (const [id, rawVal] of Object.entries(rawEntries as Record<string, unknown>)) {
    const cleanId = id.trim();
    if (!cleanId || !rawVal || typeof rawVal !== "object" || Array.isArray(rawVal)) {
      continue;
    }
    const obj = rawVal as Record<string, unknown>;
    const reason = obj.r as GeocodeSkipReason;
    const fp = typeof obj.fp === "string" ? obj.fp.trim() : "";
    if (!VALID_SKIP_REASONS.has(reason) || !fp) continue;
    const at = typeof obj.at === "string" && obj.at ? obj.at : "";
    const c =
      typeof obj.c === "number" && Number.isFinite(obj.c) && obj.c >= 1
        ? Math.floor(obj.c)
        : 1;
    map.set(cleanId, {
      r: reason,
      fp,
      at,
      c,
      ...(typeof obj.p === "string" ? { p: obj.p } : {}),
      ...(typeof obj.pr === "string" ? { pr: obj.pr } : {}),
      ...(typeof obj.cf === "number" && Number.isFinite(obj.cf)
        ? { cf: obj.cf }
        : {}),
      ...(typeof obj.d === "string" ? { d: obj.d.slice(0, 120) } : {}),
    });
  }
  return map;
}

function matchesDistrictName(a: string, b: string): boolean {
  return normalizeDistrictKey(a) === normalizeDistrictKey(b);
}

/**
 * Cập nhật tức thì state `geoStats` tại chỗ sau 1 lượt dry-run (0 refetch):
 * - Chuyển các căn vừa bị đưa vào Tạm bỏ qua từ `missingItems` → `skippedItems`.
 * - Chuyển các căn vừa được gỡ khỏi Tạm bỏ qua (nếu có) từ `skippedItems` → `missingItems`.
 */
export function applyDryRunUpdatesToGeoStats(
  prev: GeocodeStatsView | null,
  params: {
    newlySkippedItems?: GeocodeSkippedItemView[];
    clearedSkipIds?: string[];
    quota?: {
      dateKey?: string;
      usedCreditsToday?: number;
      dailyLimit?: number;
      remainingCredits?: number;
    };
  },
): GeocodeStatsView | null {
  if (!prev) return prev;

  const newlySkipped = params.newlySkippedItems ?? [];
  const clearedIds = new Set(params.clearedSkipIds ?? []);

  let nextMissingItems = prev.missingItems ? [...prev.missingItems] : undefined;
  let nextSkippedItems = prev.skippedItems ? [...prev.skippedItems] : undefined;
  const nextDistricts = prev.districts
    ? prev.districts.map((d) => ({ ...d }))
    : undefined;
  const nextSelectedSummary = prev.selectedSummary
    ? { ...prev.selectedSummary }
    : prev.selectedSummary;

  let deltaUnscanned = 0;
  let deltaSkipped = 0;

  const existingSkippedById = new Map<string, GeocodeSkippedItemView>();
  for (const item of nextSkippedItems ?? []) {
    existingSkippedById.set(item.id, item);
  }
  const existingMissingById = new Map<string, GeocodeMissingItemView>();
  for (const item of nextMissingItems ?? []) {
    existingMissingById.set(item.id, item);
  }

  for (const skipped of newlySkipped) {
    const wasMissingUnscanned = existingMissingById.has(skipped.id);
    const wasAlreadySkipped = existingSkippedById.has(skipped.id);

    if (wasMissingUnscanned) {
      existingMissingById.delete(skipped.id);
    }
    existingSkippedById.set(skipped.id, skipped);

    if (wasMissingUnscanned && !wasAlreadySkipped) {
      deltaUnscanned -= 1;
      deltaSkipped += 1;
      if (nextDistricts) {
        const dRow = nextDistricts.find((d) =>
          matchesDistrictName(d.district, skipped.district),
        );
        if (dRow) {
          dRow.missingUnscanned = Math.max(0, dRow.missingUnscanned - 1);
          dRow.skipped += 1;
        }
      }
      if (
        nextSelectedSummary &&
        matchesDistrictName(nextSelectedSummary.district, skipped.district)
      ) {
        nextSelectedSummary.missingUnscanned = Math.max(
          0,
          nextSelectedSummary.missingUnscanned - 1,
        );
        nextSelectedSummary.skipped += 1;
      }
    }
  }

  for (const id of clearedIds) {
    const oldSkipped = existingSkippedById.get(id);
    if (!oldSkipped) continue;
    existingSkippedById.delete(id);
    if (!existingMissingById.has(id)) {
      existingMissingById.set(id, {
        id: oldSkipped.id,
        publicNumber: oldSkipped.publicNumber,
        district: oldSkipped.district,
        addressPreview: oldSkipped.addressPreview,
        hasRawAddress: oldSkipped.hasRawAddress,
        primaryQuery: "",
      });
      deltaUnscanned += 1;
      deltaSkipped -= 1;
      if (nextDistricts) {
        const dRow = nextDistricts.find((d) =>
          matchesDistrictName(d.district, oldSkipped.district),
        );
        if (dRow) {
          dRow.missingUnscanned += 1;
          dRow.skipped = Math.max(0, dRow.skipped - 1);
        }
      }
      if (
        nextSelectedSummary &&
        matchesDistrictName(nextSelectedSummary.district, oldSkipped.district)
      ) {
        nextSelectedSummary.missingUnscanned += 1;
        nextSelectedSummary.skipped = Math.max(0, nextSelectedSummary.skipped - 1);
      }
    }
  }

  if (nextMissingItems !== undefined) {
    nextMissingItems = Array.from(existingMissingById.values());
  }
  if (nextSkippedItems !== undefined) {
    nextSkippedItems = Array.from(existingSkippedById.values());
  }

  return {
    ...prev,
    ...(params.quota?.dateKey !== undefined ? { dateKey: params.quota.dateKey } : {}),
    ...(params.quota?.usedCreditsToday !== undefined
      ? { usedCreditsToday: params.quota.usedCreditsToday }
      : {}),
    ...(params.quota?.dailyLimit !== undefined
      ? { dailyLimit: params.quota.dailyLimit }
      : {}),
    ...(params.quota?.remainingCredits !== undefined
      ? { remainingCredits: params.quota.remainingCredits }
      : {}),
    missingUnscannedCount: Math.max(
      0,
      (prev.missingUnscannedCount ?? prev.missingGeoCount) + deltaUnscanned,
    ),
    skippedGeoCount: Math.max(0, (prev.skippedGeoCount ?? 0) + deltaSkipped),
    districts: nextDistricts,
    selectedSummary: nextSelectedSummary,
    missingItems: nextMissingItems,
    skippedItems: nextSkippedItems,
  };
}

/**
 * Cập nhật tức thì state `geoStats` tại chỗ sau khi quản trị viên bấm Bước 3 (Xác nhận ghi tọa độ).
 * Không cần gọi lại GET /api/apartments/geocode hay reload danh sách căn hộ quản trị.
 */
export function applyConfirmedUpdatesToGeoStats(
  prev: GeocodeStatsView | null,
  appliedItems: ReadonlyArray<AppliedGeocodeResultItem>,
): GeocodeStatsView | null {
  if (!prev || appliedItems.length === 0) return prev;

  const missingById = new Map<string, GeocodeMissingItemView>(
    (prev.missingItems ?? []).map((item) => [item.id, item]),
  );
  const skippedById = new Map<string, GeocodeSkippedItemView>(
    (prev.skippedItems ?? []).map((item) => [item.id, item]),
  );
  const existingById = new Map<string, GeocodeExistingItemView>(
    (prev.existingItems ?? []).map((item) => [item.id, item]),
  );

  const nextDistricts = prev.districts
    ? prev.districts.map((d) => ({ ...d }))
    : undefined;
  const nextSelectedSummary = prev.selectedSummary
    ? { ...prev.selectedSummary }
    : prev.selectedSummary;

  let nextGeocodedCount = prev.geocodedCount;
  let nextMissingGeoCount = prev.missingGeoCount;
  let nextMissingUnscannedCount =
    prev.missingUnscannedCount ??
    Math.max(0, prev.missingGeoCount - (prev.skippedGeoCount ?? 0));
  let nextSkippedGeoCount = prev.skippedGeoCount ?? 0;
  let nextBadGeoCount = prev.badGeoCount ?? 0;

  for (const applied of appliedItems) {
    const id = applied.id;
    const oldMissing = missingById.get(id);
    const oldSkipped = skippedById.get(id);
    const oldExisting = existingById.get(id);

    const distName =
      applied.district ||
      oldMissing?.district ||
      oldSkipped?.district ||
      oldExisting?.district ||
      prev.selectedDistrict ||
      "";
    const dRow = nextDistricts?.find((d) => matchesDistrictName(d.district, distName));
    const isSelectedDistrict = Boolean(
      nextSelectedSummary &&
        distName &&
        matchesDistrictName(nextSelectedSummary.district, distName),
    );

    if (oldMissing) {
      missingById.delete(id);
      nextMissingGeoCount = Math.max(0, nextMissingGeoCount - 1);
      nextMissingUnscannedCount = Math.max(0, nextMissingUnscannedCount - 1);
      nextGeocodedCount += 1;
      if (dRow) {
        dRow.missing = Math.max(0, dRow.missing - 1);
        dRow.missingUnscanned = Math.max(0, dRow.missingUnscanned - 1);
        dRow.valid += 1;
      }
      if (isSelectedDistrict && nextSelectedSummary) {
        nextSelectedSummary.missing = Math.max(0, nextSelectedSummary.missing - 1);
        nextSelectedSummary.missingUnscanned = Math.max(
          0,
          nextSelectedSummary.missingUnscanned - 1,
        );
        nextSelectedSummary.valid += 1;
      }
    } else if (oldSkipped) {
      skippedById.delete(id);
      nextMissingGeoCount = Math.max(0, nextMissingGeoCount - 1);
      nextSkippedGeoCount = Math.max(0, nextSkippedGeoCount - 1);
      nextGeocodedCount += 1;
      if (dRow) {
        dRow.missing = Math.max(0, dRow.missing - 1);
        dRow.skipped = Math.max(0, dRow.skipped - 1);
        dRow.valid += 1;
      }
      if (isSelectedDistrict && nextSelectedSummary) {
        nextSelectedSummary.missing = Math.max(0, nextSelectedSummary.missing - 1);
        nextSelectedSummary.skipped = Math.max(0, nextSelectedSummary.skipped - 1);
        nextSelectedSummary.valid += 1;
      }
    } else if (oldExisting) {
      if (oldExisting.status === "bad") {
        nextBadGeoCount = Math.max(0, nextBadGeoCount - 1);
        if (dRow) {
          dRow.bad = Math.max(0, dRow.bad - 1);
          dRow.valid += 1;
        }
        if (isSelectedDistrict && nextSelectedSummary) {
          nextSelectedSummary.bad = Math.max(0, nextSelectedSummary.bad - 1);
          nextSelectedSummary.valid += 1;
        }
      }
    }

    if (
      !prev.selectedDistrict ||
      (distName && matchesDistrictName(prev.selectedDistrict, distName))
    ) {
      const addressPreview =
        applied.addressPreview ??
        oldMissing?.addressPreview ??
        oldSkipped?.addressPreview ??
        oldExisting?.addressPreview ??
        "";
      const publicNumber =
        applied.publicNumber ??
        oldMissing?.publicNumber ??
        oldSkipped?.publicNumber ??
        oldExisting?.publicNumber ??
        null;
      existingById.set(id, {
        id,
        publicNumber,
        district: distName,
        addressPreview,
        lat: applied.geo.lat,
        lng: applied.geo.lng,
        precision: applied.geo.precision || "exact",
        source: applied.geo.source || "goong",
        confidence:
          typeof applied.geo.confidence === "number"
            ? applied.geo.confidence
            : null,
        status: "valid",
        reasons: [],
        clusterCount: 0,
        clusterDistinctAddresses: 0,
        queryUsed: applied.geo.queryUsed || "",
      });
    }
  }

  return {
    ...prev,
    geocodedCount: nextGeocodedCount,
    missingGeoCount: nextMissingGeoCount,
    missingUnscannedCount: nextMissingUnscannedCount,
    skippedGeoCount: nextSkippedGeoCount,
    badGeoCount: nextBadGeoCount,
    districts: nextDistricts,
    selectedSummary: nextSelectedSummary,
    missingItems: prev.missingItems ? Array.from(missingById.values()) : prev.missingItems,
    skippedItems: prev.skippedItems ? Array.from(skippedById.values()) : prev.skippedItems,
    existingItems: prev.existingItems
      ? Array.from(existingById.values())
      : prev.existingItems,
  };
}

/**
 * Cập nhật tức thì state `geoStats` tại chỗ khi quản trị viên đưa các căn từ Tạm bỏ qua về Chưa quét mới.
 */
export function applyRequeueUpdatesToGeoStats(
  prev: GeocodeStatsView | null,
  requeuedIds: ReadonlyArray<string>,
): GeocodeStatsView | null {
  if (!prev || requeuedIds.length === 0) return prev;
  return applyDryRunUpdatesToGeoStats(prev, {
    clearedSkipIds: [...requeuedIds],
  });
}
