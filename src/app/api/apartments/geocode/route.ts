import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import {
  loadApartmentBaseSnapshotSingleflight,
  patchApartmentRuntimeOverlay,
  patchBaseSnapshotRecordInPlace,
} from "@/lib/apartment-snapshot";
import {
  getGeoapifyApiKey,
  getVietnamDateKey,
  hasValidApartmentGeo,
} from "@/lib/geoapify-geocoder";
import {
  GOONG_DEFAULT_RATE_LIMIT_RPS,
  GOONG_DEFAULT_REQUEST_TIMEOUT_MS,
  buildNormalizedAddressKeys,
  createRateLimiter,
  geocodeAddress3Tier,
  getGoongApiKey,
  lookupInternalInheritedGeo,
  type GeocodeProviderName,
  type ThreeTierGeocodeResult,
} from "@/lib/goong-geocoder";
import {
  diagnoseInternalGeo,
  haversineDistanceMeters,
  isPreciseInternalGeo,
  normalizeDistrictKey,
} from "@/lib/hanoi-geo";
import { GEOCODE_MAX_BATCH_SIZE } from "@/lib/geocode-batch";
import {
  buildGeocodeAddressFingerprint,
  classifyDryRunSkipOutcome,
  isActiveGeocodeSkip,
  isLowConfidenceGeoResult,
  type AppliedGeocodeResultItem,
  type GeocodeDistrictSummaryView,
  type GeocodeExistingItemView,
  type GeocodeMissingItemView,
  type GeocodeSkipReason,
  type GeocodeSkippedEntry,
  type GeocodeSkippedItemView,
} from "@/lib/geocode-queue";
import {
  bumpGeocodeQuotaCache,
  clearGeocodeSkippedIdsBestEffort,
  getGeocodeDerivedState,
  getGeocodeQuotaStateCached,
  loadGeocodeSkippedMap,
  mutateGeocodeSkippedEntries,
  resolveEffectiveBaseRecords,
} from "@/lib/geocode-skipped-server";
import type { ApartmentGeo } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

const MAX_BATCH_SIZE = GEOCODE_MAX_BATCH_SIZE;
export const maxDuration = 90;

/** Ngân sách tổng cho 1 lượt dry-run (luôn trả kết quả trước mốc này, không bao giờ chờ tới 180s). */
const DRY_RUN_BUDGET_MS = 45_000;
const PER_ADDRESS_BUDGET_MS = 14_000;
const GEOCODE_REQUEST_TIMEOUT_MS = 5_500;
const GEOCODE_CONCURRENCY = 4;
const GOONG_MAX_QUERIES_PER_ADDRESS = 3;
const MAX_QUERIES_PER_ADDRESS = 4;
const MAX_CONSECUTIVE_TRANSIENT_ERRORS = 3;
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
  transientError?: boolean;
  skipReason?: GeocodeSkipReason | null;
  apiCalls: number;
  creditsSpent: number;
  error?: string;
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
  mode: z
    .enum(["missing_only", "skipped_only", "bad_only", "regeocode_all"])
    .default("missing_only"),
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

const requeueSkippedSchema = z.object({
  action: z.literal("requeue_skipped"),
  district: z.string().trim().optional(),
  ids: z.array(z.string().trim().min(1)).max(500).optional(),
});

function isProtectedManualGeo(rawGeo: unknown): boolean {
  return Boolean(
    rawGeo &&
      typeof rawGeo === "object" &&
      String((rawGeo as Record<string, unknown>).source || "")
        .trim()
        .toLowerCase() === "manual",
  );
}

function matchesDistrict(docDistrict: string, targetDistrict: string): boolean {
  if (!targetDistrict) return true;
  return normalizeDistrictKey(docDistrict) === normalizeDistrictKey(targetDistrict);
}

/**
 * GET /api/apartments/geocode?district=Cầu+Giấy
 * Bước 1 (0 credit): Quét và thống kê theo từng quận cũ Hà Nội từ BaseSnapshot + RuntimeOverlay,
 * tách rõ 3 nhóm: (a) Chưa quét mới (missingItems), (b) Tạm bỏ qua (skippedItems) và (c) Đã cắm map (existingItems).
 */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const { searchParams } = new URL(request.url);
    const selectedDistrict = (searchParams.get("district") || "").trim();
    const dateKey = getVietnamDateKey();

    const [baseSnapshot, quota, skippedMap] = await Promise.all([
      loadApartmentBaseSnapshotSingleflight({ reason: "admin_geocode_get" }),
      getGeocodeQuotaStateCached(dateKey),
      loadGeocodeSkippedMap(),
    ]);

    const effectiveRecords = resolveEffectiveBaseRecords(baseSnapshot);
    const derived = getGeocodeDerivedState(baseSnapshot, effectiveRecords, {
      needInternalIndex: false,
    });
    const { suspectClusters, clusterByDocId } = derived;

    const districtStatsMap = new Map<string, GeocodeDistrictSummaryView>();

    let totalMissing = 0;
    let totalMissingUnscanned = 0;
    let totalSkipped = 0;
    let totalGeocoded = 0;
    let totalManual = 0;
    let totalBad = 0;

    const missingItems: GeocodeMissingItemView[] = [];
    const skippedItems: GeocodeSkippedItemView[] = [];
    const existingItems: GeocodeExistingItemView[] = [];

    for (const record of effectiveRecords) {
      const apt = record.apt;
      const distName = (apt.district || "").trim() || "(Trống)";
      let stat = districtStatsMap.get(distName);
      if (!stat) {
        stat = {
          district: distName,
          total: 0,
          missing: 0,
          missingUnscanned: 0,
          skipped: 0,
          valid: 0,
          manual: 0,
          bad: 0,
        };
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

        const skipEntry = skippedMap.get(record.id);
        const isSkipped = isActiveGeocodeSkip(skipEntry, rawAddress, distName);
        if (isSkipped && skipEntry) {
          stat.skipped += 1;
          totalSkipped += 1;
          if (inSelectedDistrict) {
            skippedItems.push({
              id: record.id,
              publicNumber:
                typeof apt.publicNumber === "number" ? apt.publicNumber : null,
              district: distName,
              addressPreview: rawAddress,
              hasRawAddress: Boolean(rawAddress),
              reason: skipEntry.r,
              attemptCount: skipEntry.c,
              lastTriedAt: skipEntry.at,
              lastProvider: skipEntry.p ?? null,
              lastPrecision: skipEntry.pr ?? null,
              lastConfidence:
                typeof skipEntry.cf === "number" ? skipEntry.cf : null,
              detail: skipEntry.d ?? null,
            });
          }
        } else {
          stat.missingUnscanned += 1;
          totalMissingUnscanned += 1;
          if (inSelectedDistrict) {
            missingItems.push({
              id: record.id,
              publicNumber:
                typeof apt.publicNumber === "number" ? apt.publicNumber : null,
              district: distName,
              addressPreview: rawAddress,
              hasRawAddress: Boolean(rawAddress),
              primaryQuery: "",
            });
          }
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
            publicNumber:
              typeof apt.publicNumber === "number" ? apt.publicNumber : null,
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
          publicNumber:
            typeof apt.publicNumber === "number" ? apt.publicNumber : null,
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

    // Sắp xếp Tạm bỏ qua: low_confidence lên trước (có thể duyệt lại), sau đó not_found, empty_address
    skippedItems.sort((a, b) => {
      const rank = (r: GeocodeSkipReason) =>
        r === "low_confidence" ? 0 : r === "not_found" ? 1 : 2;
      return rank(a.reason) - rank(b.reason) || b.lastTriedAt.localeCompare(a.lastTriedAt);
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
          missingUnscanned: 0,
          skipped: 0,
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
        totalApartments: effectiveRecords.length,
        geocodedCount: totalGeocoded,
        missingGeoCount: totalMissing,
        missingUnscannedCount: totalMissingUnscanned,
        skippedGeoCount: totalSkipped,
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
        skippedItems,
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
 * - action: "dry_run" → Tra cứu 3 tầng (Kế thừa nội bộ → Goong → Geoapify), KHÔNG ghi tọa độ thật vào `apartments/*`.
 * - action: "apply_confirmed" → Ghi đúng danh sách tọa độ admin đã xác nhận (0 credit thêm), bảo vệ tuyệt đối source="manual".
 * - action: "requeue_skipped" → Đưa các căn từ Tạm bỏ qua về lại hàng đợi Chưa quét mới (0 credit).
 */
export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const rawBody = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    // === HÀNH ĐỘNG ĐƯA NHÓM TẠM BỎ QUA LẠI HÀNG ĐỢI CHƯA QUÉT MỚI (0 CREDIT) ===
    if (rawBody?.action === "requeue_skipped") {
      const parsed = requeueSkippedSchema.parse(rawBody);
      const skippedMap = await loadGeocodeSkippedMap();
      let requeuedIds: string[] = [];

      if (parsed.ids && parsed.ids.length > 0) {
        requeuedIds = Array.from(new Set(parsed.ids)).filter((id) =>
          skippedMap.has(id),
        );
      } else if (parsed.district) {
        const baseSnapshot = await loadApartmentBaseSnapshotSingleflight({
          reason: "admin_geocode_requeue",
        });
        const effectiveRecords = resolveEffectiveBaseRecords(baseSnapshot);
        for (const record of effectiveRecords) {
          if (!skippedMap.has(record.id)) continue;
          const distName = (record.apt.district || "").trim();
          if (!matchesDistrict(distName, parsed.district)) continue;
          const geo = record.apt.geo;
          if (geo && hasValidApartmentGeo(geo)) continue;
          requeuedIds.push(record.id);
        }
      } else {
        requeuedIds = Array.from(skippedMap.keys());
      }

      if (requeuedIds.length > 0) {
        await mutateGeocodeSkippedEntries({ deleteIds: requeuedIds });
      }

      return NextResponse.json(
        {
          success: true,
          action: "requeue_skipped",
          requeuedCount: requeuedIds.length,
          requeuedIds,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    // === BƯỚC 3: XÁC NHẬN GHI ĐÈ LÊN FIREBASE (0 CREDIT) ===
    if (rawBody?.action === "apply_confirmed") {
      const parsed = applyConfirmedSchema.parse(rawBody);
      const APPLY_BATCH_CHUNK_SIZE = 200; // <= 200 căn/batch = tối đa 400 writes (< giới hạn 500 ops của Firestore)

      const updatedIds: string[] = [];
      const skippedManualIds: string[] = [];
      const appliedItems: AppliedGeocodeResultItem[] = [];
      let skippedManualCount = 0;
      let rejectedCount = 0;
      const results: Array<{
        id: string;
        status: "applied" | "skipped_manual" | "rejected" | "not_found";
        error?: string;
      }> = [];

      for (
        let chunkStart = 0;
        chunkStart < parsed.items.length;
        chunkStart += APPLY_BATCH_CHUNK_SIZE
      ) {
        const chunkItems = parsed.items.slice(
          chunkStart,
          chunkStart + APPLY_BATCH_CHUNK_SIZE,
        );
        const refs = chunkItems.flatMap((item) => [
          adminDb.doc(`apartments/${item.id}`),
          adminDb.doc(`apartments/${item.id}/private/contact`),
        ]);
        const snaps = await adminDb.getAll(...refs);

        const batch = adminDb.batch();
        let chunkWriteCount = 0;

        for (let i = 0; i < chunkItems.length; i += 1) {
          const entry = chunkItems[i];
          const snap = snaps[i * 2];
          const contactSnap = snaps[i * 2 + 1];
          if (!snap || !snap.exists) {
            results.push({ id: entry.id, status: "not_found", error: "Không tìm thấy căn hộ." });
            continue;
          }
          const data = snap.data() || {};
          const contactData = contactSnap?.exists ? contactSnap.data() || {} : {};
          const existingGeo = contactData.geo ?? data.geo;
          if (isProtectedManualGeo(existingGeo)) {
            skippedManualCount += 1;
            skippedManualIds.push(entry.id);
            results.push({ id: entry.id, status: "skipped_manual" });
            continue;
          }
          const district =
            typeof data.district === "string" ? data.district : parsed.district || "";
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
          // Chỉ ghi `geo` vào private/contact (merge) & dọn legacy `root.geo`, tuyệt đối không sửa `updatedAt` công khai.
          const contactRef = adminDb.doc(`apartments/${entry.id}/private/contact`);
          batch.set(contactRef, { geo: candidateGeo }, { merge: true });
          batch.update(snap.ref, { geo: FieldValue.delete() });
          chunkWriteCount += 1;
          updatedIds.push(entry.id);
          appliedItems.push({
            id: entry.id,
            publicNumber:
              typeof data.publicNumber === "number" ? data.publicNumber : null,
            district,
            geo: candidateGeo,
          });
          results.push({ id: entry.id, status: "applied" });
        }

        if (chunkWriteCount > 0) {
          await batch.commit();
        }
      }

      if (updatedIds.length > 0) {
        for (const applied of appliedItems) {
          patchBaseSnapshotRecordInPlace(applied.id, {
            aptPatch: { geo: applied.geo },
          });
          patchApartmentRuntimeOverlay(applied.id, {
            aptPatch: { geo: applied.geo },
          });
        }
        await clearGeocodeSkippedIdsBestEffort([
          ...updatedIds,
          ...skippedManualIds,
        ]);
        await revalidateApartmentListings(
          updatedIds.length <= MAX_BATCH_SIZE ? updatedIds : undefined,
          { scope: "map_pins", ramPatched: true },
        );
      } else if (skippedManualIds.length > 0) {
        await clearGeocodeSkippedIdsBestEffort(skippedManualIds);
      }

      return NextResponse.json(
        {
          success: true,
          action: "apply_confirmed",
          appliedCount: updatedIds.length,
          skippedManualCount,
          rejectedCount,
          appliedItems,
          results,
        },
        { headers: NO_STORE_HEADERS },
      );
    }

    // === BƯỚC 2: CHẠY THỬ DRY-RUN 3 TẦNG (KẾ THỪA NỘI BỘ → GOONG → GEOAPIFY, KHÔNG GHI TỌA ĐỘ THẬT) ===
    const { district = "", mode, batchSize, ids } = dryRunSchema.parse(rawBody);
    const goongApiKey = getGoongApiKey();
    const geoapifyApiKey = getGeoapifyApiKey();
    const primaryProvider = goongApiKey
      ? "goong"
      : geoapifyApiKey
        ? "geoapify"
        : "internal_only";

    const dateKey = getVietnamDateKey();
    const [baseSnapshot, quota, skippedMap] = await Promise.all([
      loadApartmentBaseSnapshotSingleflight({ reason: "admin_geocode_dry_run" }),
      getGeocodeQuotaStateCached(dateKey),
      loadGeocodeSkippedMap(),
    ]);

    const effectiveRecords = resolveEffectiveBaseRecords(baseSnapshot);
    const derived = getGeocodeDerivedState(baseSnapshot, effectiveRecords, {
      needInternalIndex: true,
    });
    const { blockedClusterPoints, clusterDocIds } = derived;
    const internalGeoIndex = derived.internalGeoIndex!;

    const idFilterSet = ids && ids.length > 0 ? new Set(ids) : null;
    const rawCandidates = effectiveRecords.filter((record) => {
      if (idFilterSet && !idFilterSet.has(record.id)) return false;
      const distName = (record.apt.district || "").trim();
      if (district && !matchesDistrict(distName, district)) return false;
      const geo = record.apt.geo;
      if (isProtectedManualGeo(geo)) return false;
      const hasGeo = Boolean(geo && hasValidApartmentGeo(geo));
      const rawAddress = (record.address || record.apt.address || "").trim();
      const activeSkip = isActiveGeocodeSkip(
        skippedMap.get(record.id),
        rawAddress,
        distName,
      );

      if (mode === "missing_only") {
        // Ưu tiên tuyệt đối hàng đợi Chưa quét mới (tự động bỏ qua nhóm Tạm bỏ qua hiện hành)
        return !hasGeo && !activeSkip;
      }
      if (mode === "skipped_only") {
        return !hasGeo && activeSkip;
      }
      if (mode === "bad_only") {
        if (!hasGeo) return false;
        const diag = diagnoseInternalGeo(geo, distName);
        return !diag.valid || clusterDocIds.has(record.id);
      }
      // regeocode_all (vẫn đã loại manual ở trên)
      return true;
    });

    // Giữ thứ tự ưu tiên rõ ràng cho regeocode_all: Chưa quét mới → Nghi lỗi → Tạm bỏ qua → Đã hợp lệ
    const candidates =
      mode === "regeocode_all"
        ? [...rawCandidates].sort((a, b) => {
            const rankOf = (rec: (typeof rawCandidates)[number]) => {
              const dist = (rec.apt.district || "").trim();
              const addr = (rec.address || rec.apt.address || "").trim();
              const geo = rec.apt.geo;
              const hasGeo = Boolean(geo && hasValidApartmentGeo(geo));
              if (!hasGeo) {
                return isActiveGeocodeSkip(skippedMap.get(rec.id), addr, dist)
                  ? 2
                  : 0;
              }
              const diag = diagnoseInternalGeo(geo, dist);
              return !diag.valid || clusterDocIds.has(rec.id) ? 1 : 3;
            };
            return rankOf(a) - rankOf(b);
          })
        : rawCandidates;

    const targetRecords = candidates.slice(0, batchSize);

    // === Chạy song song có giới hạn + điều tiết tốc độ Goong (~5 req/s) + gom trùng địa chỉ chuẩn hóa ===
    // Địa chỉ chính xác đã nằm sẵn trong BaseSnapshot + RuntimeOverlay (0 lượt đọc private/contact thừa).
    const startedAt = Date.now();
    const deadlineAt = startedAt + DRY_RUN_BUDGET_MS;
    const goongRateLimiter = createRateLimiter(GOONG_DEFAULT_RATE_LIMIT_RPS);
    let goongDisabled = !goongApiKey;
    let goongFallbackTriggered = false;
    let remaining = quota.remainingCredits;
    let reserved = 0;
    let creditsSpentThisRun = 0;
    let stoppedByLimit = false;
    let stoppedByTransientError = false;
    let consecutiveTransientErrors = 0;
    let dedupedCount = 0;
    let timedOutCount = 0;

    const inflight = new Map<string, Promise<ThreeTierGeocodeResult>>();
    const results: GeocodePreviewItem[] = new Array(targetRecords.length);

    const processRecord = async (
      record: (typeof targetRecords)[number],
    ): Promise<GeocodePreviewItem> => {
      const rawAddress = (record.address || record.apt.address || "").trim();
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
          typeof record.apt.publicNumber === "number"
            ? record.apt.publicNumber
            : null,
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
        return {
          ...base,
          status: "error",
          transientError: false,
          skipReason: "empty_address",
          error: "Căn hộ chưa có địa chỉ để tra cứu.",
        };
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
          ? haversineDistanceMeters(
              oldGeo.lat,
              oldGeo.lng,
              inheritedGeo.lat,
              inheritedGeo.lng,
            )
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

      if (stoppedByLimit) {
        return {
          ...base,
          status: "stopped_limit",
          transientError: true,
          error: "Đã dừng an toàn do chạm hạn mức / giới hạn tốc độ tra cứu.",
        };
      }

      if (stoppedByTransientError) {
        return {
          ...base,
          status: "error",
          transientError: true,
          error:
            "Tạm dừng an toàn do lỗi mạng / máy chủ tra cứu tạm thời (không đánh dấu tạm bỏ qua).",
        };
      }

      if (Date.now() >= deadlineAt) {
        timedOutCount += 1;
        return {
          ...base,
          status: "error",
          transientError: true,
          error:
            "Hết thời gian xử lý lượt này nên chưa tra cứu — căn vẫn giữ trong hàng đợi.",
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
            transientError: true,
            error:
              "Không tìm thấy căn trùng để kế thừa nội bộ và chưa cấu hình GOONG_API_KEY hay GEOAPIFY_API_KEY.",
          };
        }
        if (goongDisabled && !geoapifyApiKey) {
          stoppedByLimit = true;
          return {
            ...base,
            status: "stopped_limit",
            transientError: true,
            error:
              "Goong Maps tạm ngưng do vượt giới hạn hoặc từ chối truy cập — dừng an toàn.",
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
            transientError: true,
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
            transientError: true,
            error: err instanceof Error ? err.message : "Lỗi mạng khi tra cứu.",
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
        if (outcome.stoppedByLimit) {
          stoppedByLimit = true;
          consecutiveTransientErrors = 0;
        } else if (outcome.transientError || outcome.timedOut || outcome.error) {
          consecutiveTransientErrors += 1;
          if (consecutiveTransientErrors >= MAX_CONSECUTIVE_TRANSIENT_ERRORS) {
            stoppedByTransientError = true;
          }
        } else {
          consecutiveTransientErrors = 0;
        }
      }

      const spent = isDuplicate ? 0 : outcome.apiCalls;
      if (outcome.timedOut) timedOutCount += 1;

      if (outcome.found && outcome.geo) {
        const distanceMeters = oldGeo
          ? haversineDistanceMeters(
              oldGeo.lat,
              oldGeo.lng,
              outcome.geo.lat,
              outcome.geo.lng,
            )
          : null;
        const lowConfidence = isLowConfidenceGeoResult(outcome.geo);
        return {
          ...base,
          status: "ready",
          provider: outcome.provider,
          newGeo: outcome.geo,
          distanceMeters,
          lowConfidence,
          ...(lowConfidence ? { skipReason: "low_confidence" as const } : {}),
          apiCalls: spent,
          creditsSpent: spent,
        };
      }
      if (outcome.stoppedByLimit) {
        stoppedByLimit = true;
        return {
          ...base,
          status: "stopped_limit",
          transientError: true,
          apiCalls: spent,
          creditsSpent: spent,
          error: outcome.error || "Đã chạm hạn mức lượt gọi an toàn trong ngày.",
        };
      }
      if (outcome.transientError || outcome.timedOut || outcome.error) {
        return {
          ...base,
          status: "error",
          transientError: true,
          apiCalls: spent,
          creditsSpent: spent,
          error:
            outcome.error ||
            "Lỗi mạng hoặc quá thời gian tra cứu (không đưa vào nhóm tạm bỏ qua).",
        };
      }
      return {
        ...base,
        status: "not_found",
        transientError: false,
        skipReason: "not_found",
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
              typeof record.apt.publicNumber === "number"
                ? record.apt.publicNumber
                : null,
            district: (record.apt.district || "").trim(),
            addressPreview: record.address || record.apt.address || "",
            status: "error",
            transientError: true,
            provider: null,
            oldGeo: null,
            newGeo: null,
            distanceMeters: null,
            lowConfidence: false,
            apiCalls: 0,
            creditsSpent: 0,
            error:
              err instanceof Error
                ? err.message
                : "Lỗi tạm thời khi xử lý căn này.",
          };
        }
      }
    };
    await Promise.all(
      Array.from(
        { length: Math.min(GEOCODE_CONCURRENCY, targetRecords.length) },
        worker,
      ),
    );

    const previewItems = results.filter(Boolean);

    // Ghi nhận nhóm Tạm bỏ qua vào `system_meta/geocode_skipped_v1` (tuyệt đối KHÔNG chạm `apartments/*`!).
    // Chỉ áp dụng cho các căn chưa có tọa độ hợp lệ (mode missing_only / skipped_only / căn chưa cắm trong regeocode_all),
    // và TUYỆT ĐỐI không đánh dấu Tạm bỏ qua khi gặp lỗi tạm thời (mạng, timeout, 429, hết quota).
    const skipUpserts = new Map<string, GeocodeSkippedEntry>();
    const clearedSkipIds: string[] = [];
    const newlySkippedItems: GeocodeSkippedItemView[] = [];
    const nowIso = new Date().toISOString();

    for (const item of previewItems) {
      if (item.oldGeo) continue; // Căn đã có tọa độ cũ (bad_only / regeocode_all) không vào nhóm Tạm bỏ qua của thiếu tọa độ
      const decision = classifyDryRunSkipOutcome({
        status: item.status,
        lowConfidence: item.lowConfidence,
        transientError: item.transientError,
        emptyAddress: item.skipReason === "empty_address",
        newGeo: item.newGeo,
      });

      if (decision === "clear") {
        if (skippedMap.has(item.id)) {
          clearedSkipIds.push(item.id);
        }
        continue;
      }

      if (decision) {
        const prevEntry = skippedMap.get(item.id);
        const fp = buildGeocodeAddressFingerprint(
          item.addressPreview,
          item.district,
        );
        const nextCount =
          prevEntry && prevEntry.fp === fp ? prevEntry.c + 1 : 1;
        const entry: GeocodeSkippedEntry = {
          r: decision,
          fp,
          at: nowIso,
          c: nextCount,
          ...(item.provider ? { p: item.provider } : {}),
          ...(item.newGeo?.precision ? { pr: item.newGeo.precision } : {}),
          ...(typeof item.newGeo?.confidence === "number"
            ? { cf: item.newGeo.confidence }
            : {}),
          ...(item.error ? { d: item.error.slice(0, 120) } : {}),
        };
        skipUpserts.set(item.id, entry);
        newlySkippedItems.push({
          id: item.id,
          publicNumber: item.publicNumber,
          district: item.district,
          addressPreview: item.addressPreview,
          hasRawAddress: Boolean(item.addressPreview),
          reason: decision,
          attemptCount: nextCount,
          lastTriedAt: nowIso,
          lastProvider: entry.p ?? null,
          lastPrecision: entry.pr ?? null,
          lastConfidence: typeof entry.cf === "number" ? entry.cf : null,
          detail: entry.d ?? null,
        });
      }
    }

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

    const persistTasks: Array<Promise<unknown>> = [];
    if (skipUpserts.size > 0 || clearedSkipIds.length > 0) {
      persistTasks.push(
        mutateGeocodeSkippedEntries({
          upserts: skipUpserts,
          deleteIds: clearedSkipIds,
        }),
      );
    }
    if (creditsSpentThisRun > 0) {
      persistTasks.push(
        quota.ref.set(
          {
            dateKey,
            usedCredits: FieldValue.increment(creditsSpentThisRun),
            dailyLimit: quota.dailyLimit,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        ),
      );
    }
    if (persistTasks.length > 0) {
      await Promise.all(persistTasks);
    }

    const nextUsedCredits = quota.usedCredits + creditsSpentThisRun;
    if (creditsSpentThisRun > 0) {
      bumpGeocodeQuotaCache(dateKey, creditsSpentThisRun, nextUsedCredits);
    }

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
        stoppedByTransientError,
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
        newlySkippedItems,
        clearedSkipIds,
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
