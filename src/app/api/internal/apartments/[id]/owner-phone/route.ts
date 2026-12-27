import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/firebase/admin-init";
import { parsePhoneList } from "@/lib/phone-list";
import { isDirector } from "@/lib/rbac";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DOC_ID_PATTERN = /^[a-zA-Z0-9_-]{3,128}$/;
const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
};

function toDialKey(raw: string): string {
  return raw.replace(/[^0-9+]/g, "").replace(/(?!^)\+/g, "");
}

function extractCleanPhones(sources: Array<unknown>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const source of sources) {
    if (typeof source !== "string" || !source.trim()) continue;
    for (const part of parsePhoneList(source)) {
      const cleaned = part.trim();
      const dial = toDialKey(cleaned);
      const digitCount = dial.replace(/\D/g, "").length;
      if (digitCount < 7 || digitCount > 15) continue;
      if (seen.has(dial)) continue;
      seen.add(dial);
      out.push(cleaned);
    }
  }

  return out;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const response = await handleGET(request, context);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleGET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền xem SĐT chủ nhà.",
    );

    const { id: rawId } = await context.params;
    const id = (rawId || "").trim();
    if (!DOC_ID_PATTERN.test(id)) {
      return NextResponse.json(
        { error: "Mã căn hộ không hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }

    const canReadRealLandlord = isDirector(actor.role);
    const refs = [
      adminDb.doc(`apartments/${id}`),
      adminDb.doc(`apartments/${id}/private/contact`),
    ];
    if (canReadRealLandlord) {
      refs.push(adminDb.doc(`landlordContacts/apartments~${id}`));
    }

    const [aptSnap, contactSnap, realLandlordSnap] = await adminDb.getAll(...refs);
    if (!aptSnap.exists) {
      console.warn(`[owner-phone] 404 apartment not found: ${id}`);
      return NextResponse.json(
        { error: "Không tìm thấy căn hộ." },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    // Re-check role after reading director-only collection to guard against concurrent revocation.
    if (canReadRealLandlord) {
      const freshActorSnap = await adminDb.doc(`users/${actor.uid}`).get();
      if (freshActorSnap.data()?.role !== "director") {
        return NextResponse.json(
          { error: "Quyền truy cập đã thay đổi." },
          { status: 403, headers: NO_STORE_HEADERS },
        );
      }
    }

    const aptData = aptSnap.data() || {};
    const contactData = contactSnap.exists ? contactSnap.data() || {} : {};
    const realLandlordPhone =
      canReadRealLandlord && realLandlordSnap?.exists
        ? realLandlordSnap.data()?.phone
        : undefined;

    const realPhones = canReadRealLandlord
      ? extractCleanPhones([realLandlordPhone])
      : [];
    const phones =
      realPhones.length > 0
        ? realPhones
        : extractCleanPhones([
            contactData.landlordPhoneNumber,
            contactData.contactPhone,
            aptData.landlordPhoneNumber,
            aptData.contactPhone,
          ]);

    const rawOwnerName =
      typeof contactData.ownerName === "string" && contactData.ownerName.trim()
        ? contactData.ownerName.trim()
        : typeof contactData.landlordName === "string" &&
            contactData.landlordName.trim()
          ? contactData.landlordName.trim()
          : "";

    return NextResponse.json(
      rawOwnerName ? { phones, ownerName: rawOwnerName } : { phones },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) {
      console.warn(`[owner-phone] auth denied HTTP ${authErr.status}`);
      return authErr;
    }
    console.error("GET /api/internal/apartments/[id]/owner-phone error:", error);
    return NextResponse.json(
      { error: "Không thể lấy SĐT chủ nhà." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
