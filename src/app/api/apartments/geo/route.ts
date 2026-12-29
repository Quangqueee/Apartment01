import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import {
  patchApartmentRuntimeOverlay,
  patchBaseSnapshotRecordInPlace,
} from "@/lib/apartment-snapshot";
import { clearGeocodeSkippedIdsBestEffort } from "@/lib/geocode-skipped-server";
import { isValidHanoiCoords } from "@/lib/hanoi-geo";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import type { ApartmentGeo } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

const bodySchema = z.object({
  apartmentId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{3,128}$/, "Mã căn hộ không hợp lệ."),
  lat: z.number().finite("Vĩ độ không hợp lệ."),
  lng: z.number().finite("Kinh độ không hợp lệ."),
});

export async function POST(request: NextRequest) {
  try {
    await requireAdmin(request, "Chỉ Admin hoặc Giám đốc mới được cập nhật tọa độ.");

    const rawBody = await request.json().catch(() => null);
    const { apartmentId, lat, lng } = bodySchema.parse(rawBody);

    if (!isValidHanoiCoords(lat, lng)) {
      return NextResponse.json(
        { error: "Tọa độ nằm ngoài phạm vi Hà Nội hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const aptRef = adminDb.doc(`apartments/${apartmentId}`);
    const snap = await aptRef.get();
    if (!snap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy căn hộ." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const geo: ApartmentGeo = {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      precision: "exact",
      source: "manual",
      updatedAt: new Date().toISOString(),
    };

    const contactRef = adminDb.doc(`apartments/${apartmentId}/private/contact`);
    const batch = adminDb.batch();
    batch.set(contactRef, { geo }, { merge: true });
    batch.update(aptRef, { geo: FieldValue.delete() });
    await batch.commit();

    patchBaseSnapshotRecordInPlace(apartmentId, { aptPatch: { geo } });
    patchApartmentRuntimeOverlay(apartmentId, { aptPatch: { geo } });
    await clearGeocodeSkippedIdsBestEffort([apartmentId]);
    await revalidateApartmentListings(apartmentId, {
      scope: "map_pins",
      ramPatched: true,
    }).catch((err) => {
      console.warn(`POST /api/apartments/geo (${apartmentId}): revalidate failed:`, err);
    });

    return NextResponse.json(
      { ok: true, apartmentId, geo },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;

    if (error instanceof z.ZodError) {
      const message = error.issues[0]?.message || "Dữ liệu tọa độ không hợp lệ.";
      return NextResponse.json(
        { error: message },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    console.error("POST /api/apartments/geo error:", error);
    return NextResponse.json(
      { error: "Không thể cập nhật tọa độ căn hộ." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export const PATCH = POST;
