import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import {
  loadApartmentBaseSnapshotSingleflight,
  patchApartmentRuntimeOverlay,
} from "@/lib/apartment-snapshot";
import { fetchApartmentPrivateMapsByIdsServer } from "@/lib/apartment-pii-server";
import {
  getGeoapifyApiKey,
  getGeocodeDailyLimit,
  getVietnamDateKey,
  hasValidApartmentGeo,
} from "@/lib/geoapify-geocoder";
import {
  GOONG_DEFAULT_RATE_LIMIT_RPS,
  GOONG_DEFAULT_REQUEST_TIMEOUT_MS,
  buildInternalGeoIndex,
  buildNormalizedAddressKeys,
  createRateLimiter,
  geocodeAddress3Tier,
  getGoongApiKey,
  lookupInternalInheritedGeo,
  type GeocodeProviderName,
  type ThreeTierGeocodeResult,
} from "@/lib/goong-geocoder";
import {
  detectSuspectCoordClusters,
  diagnoseInternalGeo,
  haversineDistanceMeters,
  isPreciseInternalGeo,
  normalizeDistrictKey,
} from "@/lib/hanoi-geo";
import { buildGeocodeQueries } from "@/lib/vietnamese-address-parser";
import { GEOCODE_MAX_BATCH_SIZE } from "@/lib/geocode-batch";
import type { ApartmentGeo } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

const MAX_BATCH_SIZE = GEOCODE_MAX_BATCH_SIZE;
export const maxDuration = 90;

/** Ngân sách tổng cho 1 lượt dry-run (luôn trả kết quả trước mốc này, không bao giờ chờ tới 180s). */
const DRY_RUN_BUDGET_MS = 45_000;
const PER_ADDRESS_BUDGET_MS = 14_000;
const GEOCODE_REQUEST_TIMEOUT_MS = 5_500;
const GEOCODE_CONCURRENCY = 4;
const GOONG_MAX_QUERIES_PER_ADDRESS = 3;
const MAX_QUERIES_PER_ADDRESS = 4;
const PRIVATE_LOOKUP_TIMEOUT_MS = 12_000;
const ALLOWED_APPLY_SOURCES = new Set<GeocodeProviderName>([
  "internal_inherit",
  "goong",
  "geoapify",
]);

interface GeocodePreviewItem {
  id: string;
  publicNumber: number | null;
  district: string;
  addressPreview: string;
  status: "ready" | "not_found" | "stopped_limit" | "error";
  provider: GeocodeProviderName | null;
  oldGeo: { lat: number; lng: number; precision: string } | null;
  newGeo: ApartmentGeo | null;
  distanceMeters: number | null;
  lowConfidence: boolean;
  apiCalls: number;
  creditsSpent: number;
  error?: string;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

const geoSchema = z.object({
  lat: z.number().finite(),
  lng: z.number().finite(),
  precision: z.enum(["exact", "sub_alley", "alley", "street", "district"]),
  source: z.string().optional(),
  queryUsed: z.string().optional(),
  geocodedAt: z.string().optional(),
  confidence: z.number().finite().optional(),
  matchedDistrict: z.string().optional(),
});

const dryRunSchema = z.object({
  action: z.literal("dry_run").optional(),
  dryRun: z.boolean().optional(),
  district: z.string().trim().optional(),
  mode: z.enum(["missing_only", "bad_only", "regeocode_all"]).default("missing_only"),
  batchSize: z.number().int().min(1).max(MAX_BATCH_SIZE).default(25),
  ids: z.array(z.string().trim().min(1)).max(MAX_BATCH_SIZE).optional(),
});

const applyConfirmedSchema = z.object({
  action: z.literal("apply_confirmed"),
  district: z.string().trim().optional(),
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        geo: geoSchema,
      }),
    )
    .min(1)
    .max(MAX_BATCH_SIZE),
});

function isProtectedManualGeo(rawGeo: unknown): boolean {
  return Boolean(
    rawGeo &&
      typeof rawGeo === "object" &&
      (rawGeo as Record<string, unknown>).source === "manual",
  );
}

async function getQuotaState(dateKey: string) {
  const ref = adminDb.doc(`system_meta/geocode_quota_${dateKey}`);
  const snap = await ref.get();
  const data = snap.exists ? snap.data() || {} : {};
  const usedCredits =
    typeof data.usedCredits === "number" && Number.isFinite(data.usedCredits)
      ? Math.max(0, Math.floor(data.usedCredits))
      : 0;
  const dailyLimit = getGeocodeDailyLimit();
  const remainingCredits = Math.max(0, dailyLimit - usedCredits);
  return { ref, usedCredits, dailyLimit, remainingCredits };
}

function matchesDistrict(docDistrict: string, targetDistrict: string): boolean {
  if (!targetDistrict) return true;
  return normalizeDistrictKey(docDistrict) === normalizeDistrictKey(targetDistrict);
}

/**
 * GET /api/apartments/geocode?district=Cầu+Giấy
 * Bước 1 (0 credit): Quét và thống kê theo từng quận cũ Hà Nội,
 * tách rõ 2 nhóm: (a) chưa cắm map (missingItems) và (b) đã cắm map (existingItems kèm trạng thái nghi lệch/dồn tâm).
 */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const { searchParams } = new URL(request.url);
    const selectedDistrict = (searchParams.get("district") || "").trim();
    const dateKey = getVietnamDateKey();

    const [baseSnapshot, quota] = await Promise.all([
      loadApartmentBaseSnapshotSingleflight({ reason: "admin_geocode_get" }),
      getQuotaState(dateKey),
    ]);

    // Phát hiện cụm tọa độ dồn bất thường (>= 5 căn, >= 3 địa chỉ khác nhau trong ~11m)
    const coordEntries: Array<{ id: string; lat: number; lng: number; address: string }> = [];
    for (const record of baseSnapshot.items) {
      const geo = record.apt.geo;
      if (!geo || !hasValidApartmentGeo(geo) || isProtectedManualGeo(geo)) continue;
      coordEntries.push({
        id: record.id,
        lat: geo.lat,
        lng: geo.lng,
        address: record.address || record.apt.address || "",
      });
    }
    const suspectClusters = detectSuspectCoordClusters(coordEntries, {
      minCount: 5,
      minDistinctAddresses: 3,
      gridDigits: 4,
    });
    const clusterByDocId = new Map<string, { count: number; distinctAddressCount: number }>();
    for (const cluster of suspectClusters.values()) {
      for (const docId of cluster.docIds) {
        clusterByDocId.set(docId, {
          count: cluster.count,
          distinctAddressCount: cluster.distinctAddressCount,
        });
      }
    }

    const districtStatsMap = new Map<
      string,
      {
        district: string;
        total: number;
        missing: number;
        valid: number;
        manual: number;
        bad: number;
      }
    >();

    let totalMissing = 0;
    let totalGeocoded = 0;
    let totalManual = 0;
    let totalBad = 0;

    const missingItems: Array<{
      id: string;
      publicNumber: number | null;
      district: string;
      addressPreview: string;
      hasRawAddress: boolean;
      primaryQuery: string;
    }> = [];

    const existingItems: Array<{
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
    }> = [];

    for (const record of baseSnapshot.items) {
      const apt = record.apt;
      const distName = (apt.district || "").trim() || "(Trống)";
      let stat = districtStatsMap.get(distName);
      if (!stat) {
        stat = { district: distName, total: 0, missing: 0, valid: 0, manual: 0, bad: 0 };
        districtStatsMap.set(distName, stat);
      }
      stat.total += 1;

      const geo = apt.geo;
      const inSelectedDistrict = selectedDistrict
        ? matchesDistrict(distName, selectedDistrict)
        : false;
      const rawAddress = (record.address || apt.address || "").trim();

      if (!geo || !hasValidApartmentGeo(geo)) {
        stat.missing += 1;
        totalMissing += 1;
        if (inSelectedDistrict) {
          const queries = buildGeocodeQueries(rawAddress, distName);
          missingItems.push({
            id: record.id,
            publicNumber: typeof apt.publicNumber === "number" ? apt.publicNumber : null,
            district: distName,
            addressPreview: rawAddress,
            hasRawAddress: Boolean(rawAddress),
            primaryQuery: queries[0]?.query || "",
          });
        }
        continue;
      }

      totalGeocoded += 1;

      if (isProtectedManualGeo(geo)) {
        stat.manual += 1;
        totalManual += 1;
        if (inSelectedDistrict) {
          existingItems.push({
            id: record.id,
            publicNumber: typeof apt.publicNumber === "number" ? apt.publicNumber : null,
            district: distName,
            addressPreview: rawAddress,
            lat: geo.lat,
            lng: geo.lng,
            precision: geo.precision || "exact",
            source: "manual",
            confidence: null,
            status: "manual",
            reasons: [],
            clusterCount: 0,
            clusterDistinctAddresses: 0,
            queryUsed: geo.queryUsed || "",
          });
        }
        continue;
      }

      const diag = diagnoseInternalGeo(geo, distName);
      const clusterInfo = clusterByDocId.get(record.id);
      const reasons: string[] = [];
      if (!diag.valid && diag.reason) {
        reasons.push(diag.reason);
      }
      if (clusterInfo) {
        reasons.push("suspect_cluster");
      }
      const isBad = reasons.length > 0;
      if (isBad) {
        stat.bad += 1;
        totalBad += 1;
      } else {
        stat.valid += 1;
      }

      if (inSelectedDistrict) {
        existingItems.push({
          id: record.id,
          publicNumber: typeof apt.publicNumber === "number" ? apt.publicNumber : null,
          district: distName,
          addressPreview: rawAddress,
          lat: geo.lat,
          lng: geo.lng,
          precision: geo.precision || "",
          source: geo.source || "geoapify",
          confidence: typeof geo.confidence === "number" ? geo.confidence : null,
          status: isBad ? "bad" : "valid",
          reasons,
          clusterCount: clusterInfo?.count ?? 0,
          clusterDistinctAddresses: clusterInfo?.distinctAddressCount ?? 0,
          queryUsed: geo.queryUsed || "",
        });
      }
    }

    // Sắp xếp căn nghi lỗi/dồn tâm lên trước để dễ kiểm tra
    existingItems.sort((a, b) => {
      const rank = (s: string) => (s === "bad" ? 0 : s === "valid" ? 1 : 2);
      return rank(a.status) - rank(b.status) || b.clusterCount - a.clusterCount;
    });

    const districts = Array.from(districtStatsMap.values()).sort(
      (a, b) => b.total - a.total,
    );

    const selectedSummary = selectedDistrict
      ? districtStatsMap.get(selectedDistrict) ||
        districts.find((d) => matchesDistrict(d.district, selectedDistrict)) || {
          district: selectedDistrict,
          total: 0,
          missing: 0,
          valid: 0,
          manual: 0,
          bad: 0,
        }
      : null;

    const hasGoongApiKey = Boolean(getGoongApiKey());
    const hasGeoapifyApiKey = Boolean(getGeoapifyApiKey());
    const primaryProvider = hasGoongApiKey
      ? "goong"
      : hasGeoapifyApiKey
        ? "geoapify"
        : "internal_only";

    return NextResponse.json(
      {
        totalApartments: baseSnapshot.items.length,
        geocodedCount: totalGeocoded,
        missingGeoCount: totalMissing,
        manualCount: totalManual,
        badGeoCount: totalBad,
        suspectClusterCount: suspectClusters.size,
        dateKey,
        usedCreditsToday: quota.usedCredits,
        dailyLimit: quota.dailyLimit,
        remainingCredits: quota.remainingCredits,
        hasApiKey: hasGoongApiKey || hasGeoapifyApiKey,
        hasGoongApiKey,
        hasGeoapifyApiKey,
        primaryProvider,
        districts,
        selectedDistrict: selectedDistrict || null,
        selectedSummary,
        missingItems,
        existingItems,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET apartments/geocode:", error);
    return NextResponse.json(
      { error: "Không thể tải trạng thái gắn tọa độ." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

/**
 * POST /api/apartments/geocode
 * - action: "dry_run" → Gọi Geoapify thật (tốn credit), KHÔNG ghi Firebase, trả diff cũ → mới để admin duyệt.
 * - action: "apply_confirmed" → Ghi đúng danh sách tọa độ admin đã xác nhận (0 credit thêm), bảo vệ tuyệt đối source="manual".
 */
export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const rawBody = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    // === BƯỚC 3: XÁC NHẬN GHI ĐÈ LÊN FIREBASE (0 CREDIT GEOAPIFY) ===
    if (rawBody?.action === "apply_confirmed") {
      const parsed = applyConfirmedSchema.parse(rawBody);
      const ids = parsed.items.map((item) => item.id);
      const refs = ids.map((id) => adminDb.doc(`apartments/${id}`));
      const snaps = await adminDb.getAll(...refs);

      const batch = adminDb.batch();
      const updatedIds: string[] = [];
      const appliedEntries: Array<{ id: string; geo: ApartmentGeo }> = [];
      let skippedManualCount = 0;
      let rejectedCount = 0;
      const results: Array<{
        id: string;
        status: "applied" | "skipped_manual" | "rejected" | "not_found";
        error?: string;
      }> = [];

      for (let i = 0; i < parsed.items.length; i += 1) {
        const entry = parsed.items[i];
        const snap = snaps[i];
        if (!snap || !snap.exists) {
          results.push({ id: entry.id, status: "not_found", error: "Không tìm thấy căn hộ." });
          continue;
        }
        const data = snap.data() || {};
        if (isProtectedManualGeo(data.geo)) {
          skippedManualCount += 1;
          results.push({ id: entry.id, status: "skipped_manual" });
          continue;
        }
        const district = typeof data.district === "string" ? data.district : parsed.district || "";
        const rawSource =
          typeof entry.geo.source === "string"
            ? entry.geo.source.trim().toLowerCase()
            : "";
        const verifiedSource: GeocodeProviderName = ALLOWED_APPLY_SOURCES.has(
          rawSource as GeocodeProviderName,
        )
          ? (rawSource as GeocodeProviderName)
          : "geoapify";
        const candidateGeo: ApartmentGeo = {
          lat: Number(entry.geo.lat.toFixed(6)),
          lng: Number(entry.geo.lng.toFixed(6)),
          precision: entry.geo.precision,
          source: verifiedSource,
          updatedAt: new Date().toISOString(),
          ...(entry.geo.queryUsed ? { queryUsed: entry.geo.queryUsed } : {}),
          ...(entry.geo.geocodedAt ? { geocodedAt: entry.geo.geocodedAt } : {}),
          ...(typeof entry.geo.confidence === "number"
            ? { confidence: entry.geo.confidence }
            : {}),
          ...(entry.geo.matchedDistrict
            ? { matchedDistrict: entry.geo.matchedDistrict }
            : {}),
        };
        if (!isPreciseInternalGeo(candidateGeo, district)) {
          rejectedCount += 1;
          results.push({
            id: entry.id,
            status: "rejected",
            error: "Tọa độ không vượt qua kiểm tra quận cũ / tâm cụm.",
          });
          continue;
        }
        batch.update(snap.ref, { geo: candidateGeo });
        updatedIds.push(entry.id);
        appliedEntries.push({ id: entry.id, geo: candidateGeo });
        results.push({ id: entry.id, status: "applied" });
      }

      if (updatedIds.length > 0) {
        await batch.commit();
        for (const applied of appliedEntries) {
          patchApartmentRuntimeOverlay(applied.id, {
            aptPatch: { geo: applied.geo },
          });
        }
        await revalidateApartmentListings(
          updatedIds.length <= MAX_BATCH_SIZE ? updatedIds : undefined,
          { scope: "map_pins", ramPatched: true },
        );
      }

      return NextResponse.json(
        {
          success: true,
          action: "apply_confirmed",
          appliedCount: updatedIds.length,
          skippedManualCount,
          rejectedCount,
          results,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    // === BƯỚC 2: CHẠY THỬ DRY-RUN 3 TẦNG (KẾ THỪA NỘI BỘ → GOONG → GEOAPIFY, KHÔNG GHI FIRESTORE) ===
    const { district = "", mode, batchSize, ids } = dryRunSchema.parse(rawBody);
    const goongApiKey = getGoongApiKey();
    const geoapifyApiKey = getGeoapifyApiKey();
    const primaryProvider = goongApiKey
      ? "goong"
      : geoapifyApiKey
        ? "geoapify"
        : "internal_only";

    const dateKey = getVietnamDateKey();
    const [baseSnapshot, quota] = await Promise.all([
      loadApartmentBaseSnapshotSingleflight({ reason: "admin_geocode_dry_run" }),
      getQuotaState(dateKey),
    ]);

    // Xây dựng danh sách điểm dồn cụm động toàn DB để chặn kết quả mới rơi trùng cụm xấu
    const allCoordEntries: Array<{ id: string; lat: number; lng: number; address: string }> = [];
    for (const record of baseSnapshot.items) {
      const geo = record.apt.geo;
      if (!geo || !hasValidApartmentGeo(geo) || isProtectedManualGeo(geo)) continue;
      allCoordEntries.push({
        id: record.id,
        lat: geo.lat,
        lng: geo.lng,
        address: record.address || record.apt.address || "",
      });
    }
    const suspectClusters = detectSuspectCoordClusters(allCoordEntries, {
      minCount: 5,
      minDistinctAddresses: 3,
      gridDigits: 4,
    });
    const blockedClusterPoints = Array.from(suspectClusters.values()).map((c) => ({
      lat: c.lat,
      lng: c.lng,
    }));
    const clusterDocIds = new Set<string>();
    for (const c of suspectClusters.values()) {
      for (const id of c.docIds) clusterDocIds.add(id);
    }

    // Tầng 0: Chỉ mục kế thừa nội bộ (0 lượt gọi API) ưu tiên căn ghim tay & căn đã định vị chuẩn.
    const internalGeoIndex = buildInternalGeoIndex(
      baseSnapshot.items.map((record) => ({
        id: record.id,
        publicNumber:
          typeof record.apt.publicNumber === "number"
            ? record.apt.publicNumber
            : null,
        district: record.apt.district || "",
        address: record.address || record.apt.address || "",
        geo: record.apt.geo,
      })),
      clusterDocIds,
    );

    const idFilterSet = ids && ids.length > 0 ? new Set(ids) : null;
    const candidates = baseSnapshot.items.filter((record) => {
      if (idFilterSet && !idFilterSet.has(record.id)) return false;
      const distName = (record.apt.district || "").trim();
      if (district && !matchesDistrict(distName, district)) return false;
      const geo = record.apt.geo;
      if (isProtectedManualGeo(geo)) return false;
      const hasGeo = Boolean(geo && hasValidApartmentGeo(geo));

      if (mode === "missing_only") return !hasGeo;
      if (mode === "bad_only") {
        if (!hasGeo) return false;
        const diag = diagnoseInternalGeo(geo, distName);
        return !diag.valid || clusterDocIds.has(record.id);
      }
      // regeocode_all (vẫn đã loại manual ở trên)
      return true;
    });

    const targetRecords = candidates.slice(0, batchSize);
    const emptyContactMap = new Map<string, Record<string, unknown>>();
    const privateMaps =
      targetRecords.length > 0
        ? await withTimeout(
            fetchApartmentPrivateMapsByIdsServer(
              targetRecords.map((r) => r.id),
              "apartments",
            ),
            PRIVATE_LOOKUP_TIMEOUT_MS,
          )
        : null;
    const contactMap = privateMaps?.contactMap ?? emptyContactMap;

    // === Chạy song song có giới hạn + điều tiết tốc độ Goong (~5 req/s) + gom trùng địa chỉ chuẩn hóa ===
    const startedAt = Date.now();
    const deadlineAt = startedAt + DRY_RUN_BUDGET_MS;
    const goongRateLimiter = createRateLimiter(GOONG_DEFAULT_RATE_LIMIT_RPS);
    let goongDisabled = !goongApiKey;
    let goongFallbackTriggered = false;
    let remaining = quota.remainingCredits;
    let reserved = 0;
    let creditsSpentThisRun = 0;
    let stoppedByLimit = false;
    let dedupedCount = 0;
    let timedOutCount = 0;

    const inflight = new Map<string, Promise<ThreeTierGeocodeResult>>();
    const results: GeocodePreviewItem[] = new Array(targetRecords.length);

    const processRecord = async (record: (typeof targetRecords)[number]): Promise<GeocodePreviewItem> => {
      const contact = contactMap.get(record.id);
      const rawAddress = (
        (typeof contact?.address === "string" && contact.address.trim()) ||
        record.address ||
        record.apt.address ||
        ""
      ).trim();
      const distName = (record.apt.district || "").trim();
      const oldGeo =
        record.apt.geo && hasValidApartmentGeo(record.apt.geo)
          ? {
              lat: record.apt.geo.lat,
              lng: record.apt.geo.lng,
              precision: record.apt.geo.precision || "",
            }
          : null;
      const base = {
        id: record.id,
        publicNumber:
          typeof record.apt.publicNumber === "number" ? record.apt.publicNumber : null,
        district: distName,
        addressPreview: rawAddress,
        provider: null as GeocodeProviderName | null,
        oldGeo,
        newGeo: null as ApartmentGeo | null,
        distanceMeters: null as number | null,
        lowConfidence: false,
        apiCalls: 0,
        creditsSpent: 0,
      };

      if (!rawAddress) {
        return { ...base, status: "error", error: "Căn hộ chưa có địa chỉ để tra cứu." };
      }

      // Tầng 0: Kế thừa trực tiếp từ căn hộ đã có tọa độ chuẩn / ghim tay cùng tòa/số nhà (0đ)
      const inheritedGeo = lookupInternalInheritedGeo({
        apartmentId: record.id,
        rawAddress,
        district: distName,
        index: internalGeoIndex,
      });
      if (inheritedGeo) {
        const distanceMeters = oldGeo
          ? haversineDistanceMeters(oldGeo.lat, oldGeo.lng, inheritedGeo.lat, inheritedGeo.lng)
          : null;
        return {
          ...base,
          status: "ready",
          provider: "internal_inherit",
          newGeo: inheritedGeo,
          distanceMeters,
          lowConfidence: false,
          apiCalls: 0,
          creditsSpent: 0,
        };
      }

      if (Date.now() >= deadlineAt) {
        timedOutCount += 1;
        return {
          ...base,
          status: "error",
          error: "Hết thời gian xử lý lượt này nên chưa tra cứu — hãy chạy lại căn này.",
        };
      }

      const { dedupeKey } = buildNormalizedAddressKeys(rawAddress, distName);
      let outcome: ThreeTierGeocodeResult;
      let isDuplicate = false;
      const existing = inflight.get(dedupeKey);
      if (existing) {
        isDuplicate = true;
        dedupedCount += 1;
        outcome = await existing;
      } else {
        if (!goongApiKey && !geoapifyApiKey) {
          return {
            ...base,
            status: "error",
            error:
              "Không tìm thấy căn trùng để kế thừa nội bộ và chưa cấu hình GOONG_API_KEY hay GEOAPIFY_API_KEY.",
          };
        }
        const maxPerAddress =
          (goongApiKey && !goongDisabled ? GOONG_MAX_QUERIES_PER_ADDRESS : 0) +
          (geoapifyApiKey ? MAX_QUERIES_PER_ADDRESS : 0);
        const allowance = Math.min(remaining - reserved, Math.max(1, maxPerAddress));
        if (allowance <= 0) {
          stoppedByLimit = true;
          return {
            ...base,
            status: "stopped_limit",
            error: "Đã chạm hạn mức lượt gọi an toàn trong ngày.",
          };
        }
        reserved += allowance;
        const promise = geocodeAddress3Tier({
          apartmentId: record.id,
          rawAddress,
          district: distName,
          goongApiKey,
          geoapifyApiKey,
          goongDisabled,
          maxCredits: allowance,
          blockedClusterPoints,
          goongRateLimiter,
          goongMaxQueries: GOONG_MAX_QUERIES_PER_ADDRESS,
          geoapifyMaxQueries: MAX_QUERIES_PER_ADDRESS,
          goongTimeoutMs: GOONG_DEFAULT_REQUEST_TIMEOUT_MS,
          geoapifyTimeoutMs: GEOCODE_REQUEST_TIMEOUT_MS,
          deadlineAt: Math.min(Date.now() + PER_ADDRESS_BUDGET_MS, deadlineAt),
        }).catch(
          (err): ThreeTierGeocodeResult => ({
            found: false,
            geo: null,
            provider: null,
            apiCalls: 0,
            creditsSpent: 0,
            stoppedByLimit: false,
            error: err instanceof Error ? err.message : "Lỗi không xác định khi tra cứu.",
          }),
        );
        inflight.set(dedupeKey, promise);
        outcome = await promise;
        reserved -= allowance;
        remaining = Math.max(0, remaining - outcome.apiCalls);
        creditsSpentThisRun += outcome.apiCalls;
        if (outcome.goongDisabledForBatch) {
          goongDisabled = true;
        }
        if (outcome.usedFallbackFromGoong) {
          goongFallbackTriggered = true;
        }
      }

      const spent = isDuplicate ? 0 : outcome.apiCalls;
      if (outcome.timedOut) timedOutCount += 1;

      if (outcome.found && outcome.geo) {
        const distanceMeters = oldGeo
          ? haversineDistanceMeters(oldGeo.lat, oldGeo.lng, outcome.geo.lat, outcome.geo.lng)
          : null;
        const lowConfidence =
          outcome.geo.precision === "street" ||
          outcome.geo.precision === "district" ||
          (typeof outcome.geo.confidence === "number" && outcome.geo.confidence < 0.5);
        return {
          ...base,
          status: "ready",
          provider: outcome.provider,
          newGeo: outcome.geo,
          distanceMeters,
          lowConfidence,
          apiCalls: spent,
          creditsSpent: spent,
        };
      }
      if (outcome.stoppedByLimit) {
        stoppedByLimit = true;
        return {
          ...base,
          status: "stopped_limit",
          apiCalls: spent,
          creditsSpent: spent,
          error: outcome.error || "Đã chạm hạn mức lượt gọi an toàn trong ngày.",
        };
      }
      if (outcome.error) {
        return {
          ...base,
          status: "error",
          apiCalls: spent,
          creditsSpent: spent,
          error: outcome.error,
        };
      }
      return {
        ...base,
        status: "not_found",
        apiCalls: spent,
        creditsSpent: spent,
      };
    };

    let cursor = 0;
    const worker = async () => {
      for (;;) {
        const idx = cursor;
        cursor += 1;
        if (idx >= targetRecords.length) return;
        const record = targetRecords[idx];
        try {
          results[idx] = await processRecord(record);
        } catch (err) {
          results[idx] = {
            id: record.id,
            publicNumber:
              typeof record.apt.publicNumber === "number" ? record.apt.publicNumber : null,
            district: (record.apt.district || "").trim(),
            addressPreview: record.address || record.apt.address || "",
            status: "error",
            provider: null,
            oldGeo: null,
            newGeo: null,
            distanceMeters: null,
            lowConfidence: false,
            apiCalls: 0,
            creditsSpent: 0,
            error: err instanceof Error ? err.message : "Lỗi không xác định khi xử lý căn này.",
          };
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(GEOCODE_CONCURRENCY, targetRecords.length) }, worker),
    );

    const previewItems = results.filter(Boolean);
    const readyCount = previewItems.filter((i) => i.status === "ready").length;
    const notFoundCount = previewItems.filter((i) => i.status === "not_found").length;
    const errorCount = previewItems.filter((i) => i.status === "error").length;
    const inheritedCount = previewItems.filter(
      (i) => i.status === "ready" && i.provider === "internal_inherit",
    ).length;
    const goongCount = previewItems.filter(
      (i) => i.status === "ready" && i.provider === "goong",
    ).length;
    const geoapifyCount = previewItems.filter(
      (i) => i.status === "ready" && i.provider === "geoapify",
    ).length;
    const lowConfidenceCount = previewItems.filter(
      (i) => i.status === "ready" && i.lowConfidence,
    ).length;

    if (creditsSpentThisRun > 0) {
      await quota.ref.set(
        {
          dateKey,
          usedCredits: FieldValue.increment(creditsSpentThisRun),
          dailyLimit: quota.dailyLimit,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
    }

    const nextUsedCredits = quota.usedCredits + creditsSpentThisRun;

    return NextResponse.json(
      {
        success: true,
        action: "dry_run",
        district: district || null,
        mode,
        primaryProvider,
        candidateCount: candidates.length,
        readyCount,
        notFoundCount,
        stoppedByLimit,
        errorCount,
        inheritedCount,
        goongCount,
        geoapifyCount,
        lowConfidenceCount,
        goongFallbackTriggered,
        processedCount: previewItems.length,
        dedupedCount,
        timedOutCount,
        durationMs: Date.now() - startedAt,
        apiCallsThisRun: creditsSpentThisRun,
        creditsSpentThisRun,
        dateKey,
        usedCreditsToday: nextUsedCredits,
        dailyLimit: quota.dailyLimit,
        remainingCredits: Math.max(0, quota.dailyLimit - nextUsedCredits),
        items: previewItems,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Tham số không hợp lệ.", issues: error.issues },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("POST apartments/geocode:", error);
    return NextResponse.json(
      { error: "Không thể xử lý yêu cầu gắn tọa độ." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
