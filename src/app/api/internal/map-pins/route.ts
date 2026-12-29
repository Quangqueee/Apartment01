import { NextRequest, NextResponse } from "next/server";
import { getCachedInternalMapPinsPayload } from "@/lib/data";
import { canAccessInternalMap } from "@/lib/rbac";
import {
  authErrorResponse,
  requireActor,
  ServerAuthError,
} from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function matchesVersion(
  headerValue: string | null,
  queryVersion: string | null,
  currentVersion: string,
): boolean {
  if (queryVersion && queryVersion.trim() === currentVersion) {
    return true;
  }
  if (!headerValue) return false;
  return headerValue
    .split(",")
    .map((part) => part.trim().replace(/^W\//i, "").replace(/^"|"$/g, ""))
    .some((tag) => tag === currentVersion);
}

export async function GET(request: NextRequest) {
  try {
    const actor = await requireActor(request);
    if (!canAccessInternalMap(actor)) {
      throw new ServerAuthError(
        403,
        "Chỉ Admin, Giám đốc hoặc CTV dẫn khách mới có quyền xem bản đồ nội bộ.",
      );
    }

    const snapshot = await getCachedInternalMapPinsPayload();
    const etag = `"${snapshot.version}"`;
    const baseHeaders = {
      ETag: etag,
      "Cache-Control": "private, no-cache",
      Vary: "Authorization",
    };

    const { searchParams } = new URL(request.url);
    if (
      matchesVersion(
        request.headers.get("if-none-match"),
        searchParams.get("version"),
        snapshot.version,
      )
    ) {
      return new NextResponse(null, { status: 304, headers: baseHeaders });
    }

    return NextResponse.json(snapshot, { status: 200, headers: baseHeaders });
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET /api/internal/map-pins error:", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu bản đồ nội bộ.", pins: [], total: 0 },
      {
        status: 500,
        headers: {
          "Cache-Control": "private, no-store",
          Vary: "Authorization",
        },
      },
    );
  }
}
