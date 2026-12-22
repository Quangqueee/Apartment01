import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { loadApartmentBaseSnapshotSingleflight } from "@/lib/apartment-snapshot";
import { fetchApartmentPrivateMapsByIdsServer } from "@/lib/apartment-pii-server";
import {
  geocodeAddressWithFallback,
  getGeoapifyApiKey,
  getGeocodeDailyLimit,
  getVietnamDateKey,
  hasValidApartmentGeo,
} from "@/lib/geoapify-geocoder";
import { buildGeocodeQueries } from "@/lib/vietnamese-address-parser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BATCH_SIZE = 50;

const postSchema = z.object({
  dryRun: z.boolean().default(true),
  batchSize: z.number().int().min(1).max(MAX_BATCH_SIZE).default(50),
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

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const dateKey = getVietnamDateKey();
    const [baseSnapshot, quota] = await Promise.all([
      loadApartmentBaseSnapshotSingleflight({ reason: "admin_geocode_get" }),
      getQuotaState(dateKey),
    ]);

    let geocodedCount = 0;
    for (const record of baseSnapshot.items) {
      const geo = record.apt.geo;
      if (isProtectedManualGeo(geo) || hasValidApartmentGeo(geo)) {
        geocodedCount += 1;
      }
    }

    const totalApartments = baseSnapshot.items.length;
    return NextResponse.json({
      totalApartments,
      geocodedCount,
      missingGeoCount: Math.max(0, totalApartments - geocodedCount),
      dateKey,
      usedCreditsToday: quota.usedCredits,
      dailyLimit: quota.dailyLimit,
      remainingCredits: quota.remainingCredits,
      hasApiKey: Boolean(getGeoapifyApiKey()),
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET apartments/geocode:", error);
    return NextResponse.json(
      { error: "Không thể tải trạng thái gắn tọa độ." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được dùng công cụ này.");
    const body = await request.json().catch(() => ({}));
    const { dryRun, batchSize } = postSchema.parse(body);

    const dateKey = getVietnamDateKey();
    const [apartmentsSnap, quota] = await Promise.all([
      adminDb
        .collection("apartments")
        .select("geo", "address", "district", "publicNumber")
        .get(),
      getQuotaState(dateKey),
    ]);

    const missingDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    let geocodedCount = 0;
    for (const docSnap of apartmentsSnap.docs) {
      const geo = docSnap.data()?.geo;
      if (isProtectedManualGeo(geo) || hasValidApartmentGeo(geo)) {
        geocodedCount += 1;
      } else {
        missingDocs.push(docSnap);
      }
    }

    const targetDocs = missingDocs.slice(0, batchSize);
    const { contactMap } =
      targetDocs.length > 0
        ? await fetchApartmentPrivateMapsByIdsServer(
            targetDocs.map((d) => d.id),
            "apartments",
          )
        : { contactMap: new Map<string, Record<string, unknown>>() };

    if (dryRun) {
      const previews = targetDocs.map((docSnap) => {
        const data = docSnap.data() || {};
        const contact = contactMap.get(docSnap.id);
        const rawAddress =
          (typeof contact?.address === "string" && contact.address.trim()) ||
          (typeof data.address === "string" && data.address.trim()) ||
          "";
        const district = typeof data.district === "string" ? data.district : "";
        const queries = buildGeocodeQueries(rawAddress, district);
        return {
          id: docSnap.id,
          publicNumber: typeof data.publicNumber === "number" ? data.publicNumber : null,
          district,
          hasRawAddress: Boolean(rawAddress),
          primaryQuery: queries[0]?.query || "",
          fallbackCount: Math.max(0, queries.length - 1),
          status: "preview" as const,
        };
      });

      return NextResponse.json({
        success: true,
        dryRun: true,
        dateKey,
        totalApartments: apartmentsSnap.size,
        geocodedCount,
        missingGeoCount: missingDocs.length,
        usedCreditsToday: quota.usedCredits,
        dailyLimit: quota.dailyLimit,
        remainingCredits: quota.remainingCredits,
        creditsSpentThisRun: 0,
        updatedCount: 0,
        stoppedByLimit: false,
        items: previews,
      });
    }

    const apiKey = getGeoapifyApiKey();
    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            "Chưa cấu hình GEOAPIFY_API_KEY hoặc NEXT_PUBLIC_GEOAPIFY_API_KEY trên server.",
        },
        { status: 400 },
      );
    }

    if (quota.remainingCredits <= 0) {
      return NextResponse.json(
        {
          error: `Đã chạm hạn mức an toàn ${quota.dailyLimit.toLocaleString("vi-VN")} credits trong ngày ${dateKey}. Vui lòng chạy tiếp vào ngày mai.`,
          dateKey,
          usedCreditsToday: quota.usedCredits,
          dailyLimit: quota.dailyLimit,
          remainingCredits: 0,
          stoppedByLimit: true,
        },
        { status: 429 },
      );
    }

    let remaining = quota.remainingCredits;
    let creditsSpentThisRun = 0;
    let updatedCount = 0;
    let stoppedByLimit = false;
    const updatedIds: string[] = [];
    const results: Array<{
      id: string;
      publicNumber: number | null;
      district: string;
      status: "geocoded" | "not_found" | "stopped_limit" | "error";
      precision?: string;
      creditsSpent: number;
      error?: string;
    }> = [];

    for (const docSnap of targetDocs) {
      if (remaining <= 0) {
        stoppedByLimit = true;
        break;
      }

      const data = docSnap.data() || {};
      const contact = contactMap.get(docSnap.id);
      const rawAddress =
        (typeof contact?.address === "string" && contact.address.trim()) ||
        (typeof data.address === "string" && data.address.trim()) ||
        "";
      const district = typeof data.district === "string" ? data.district : "";

      const outcome = await geocodeAddressWithFallback({
        rawAddress,
        district,
        apiKey,
        maxCredits: remaining,
      });

      creditsSpentThisRun += outcome.creditsSpent;
      remaining = Math.max(0, remaining - outcome.creditsSpent);

      if (outcome.found && outcome.geo) {
        if (isProtectedManualGeo(data.geo)) continue;
        await docSnap.ref.update({ geo: outcome.geo });
        updatedCount += 1;
        updatedIds.push(docSnap.id);
        results.push({
          id: docSnap.id,
          publicNumber: typeof data.publicNumber === "number" ? data.publicNumber : null,
          district,
          status: "geocoded",
          precision: outcome.geo.precision,
          creditsSpent: outcome.creditsSpent,
        });
      } else if (outcome.stoppedByLimit) {
        stoppedByLimit = true;
        results.push({
          id: docSnap.id,
          publicNumber: typeof data.publicNumber === "number" ? data.publicNumber : null,
          district,
          status: "stopped_limit",
          creditsSpent: outcome.creditsSpent,
          error: outcome.error,
        });
        break;
      } else if (outcome.error) {
        results.push({
          id: docSnap.id,
          publicNumber: typeof data.publicNumber === "number" ? data.publicNumber : null,
          district,
          status: "error",
          creditsSpent: outcome.creditsSpent,
          error: outcome.error,
        });
      } else {
        results.push({
          id: docSnap.id,
          publicNumber: typeof data.publicNumber === "number" ? data.publicNumber : null,
          district,
          status: "not_found",
          creditsSpent: outcome.creditsSpent,
        });
      }
    }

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

    if (updatedIds.length > 0) {
      await revalidateApartmentListings(
        updatedIds.length <= 50 ? updatedIds : undefined,
        { scope: "map_pins" },
      );
    }

    const nextGeocodedCount = geocodedCount + updatedCount;
    const nextUsedCredits = quota.usedCredits + creditsSpentThisRun;

    return NextResponse.json({
      success: true,
      dryRun: false,
      dateKey,
      totalApartments: apartmentsSnap.size,
      geocodedCount: nextGeocodedCount,
      missingGeoCount: Math.max(0, apartmentsSnap.size - nextGeocodedCount),
      usedCreditsToday: nextUsedCredits,
      dailyLimit: quota.dailyLimit,
      remainingCredits: Math.max(0, quota.dailyLimit - nextUsedCredits),
      creditsSpentThisRun,
      updatedCount,
      stoppedByLimit,
      items: results,
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Tham số không hợp lệ." }, { status: 400 });
    }
    console.error("POST apartments/geocode:", error);
    return NextResponse.json(
      { error: "Không thể gắn tọa độ căn hộ." },
      { status: 500 },
    );
  }
}
