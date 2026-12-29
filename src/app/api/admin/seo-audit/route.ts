import { NextRequest, NextResponse } from "next/server";
import { loadPublicApartmentsIndex } from "@/lib/apartment-snapshot";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
};

function noStoreJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE_HEADERS });
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới được quét dữ liệu SEO.",
    );

    const snapshot = await loadPublicApartmentsIndex({
      reason: "admin_seo_audit",
    });

    let missingVi = 0;
    let missingEn = 0;
    let missingBoth = 0;
    let legacy = 0;

    const items = snapshot.items.map((item) => {
      const hasVi = Boolean(item.hasSeoVi);
      const hasEn = Boolean(item.hasSeoEn);
      const hasLegacyRoot = Boolean(item.hasLegacyRoot);
      const isMissingVi = !hasVi || hasLegacyRoot;
      const isMissingEn = !hasEn;
      const isMissingBoth = !hasVi && !hasEn;

      if (isMissingVi) missingVi += 1;
      if (isMissingEn) missingEn += 1;
      if (isMissingBoth) missingBoth += 1;
      if (hasLegacyRoot) legacy += 1;

      return {
        id: item.id,
        publicNumber:
          typeof item.publicNumber === "number" ? item.publicNumber : null,
        missingVi: isMissingVi,
        missingEn: isMissingEn,
        missingBoth: isMissingBoth,
        hasLegacyRoot,
      };
    });

    return noStoreJson({
      total: snapshot.items.length,
      counts: {
        missingVi,
        missingEn,
        missingBoth,
        legacy,
      },
      items,
    });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) {
      authErr.headers.set("Cache-Control", "private, no-store");
      return authErr;
    }
    console.error("GET /api/admin/seo-audit:", error);
    return noStoreJson(
      { error: "Không thể quét danh sách căn hộ thiếu SEO." },
      500,
    );
  }
}
