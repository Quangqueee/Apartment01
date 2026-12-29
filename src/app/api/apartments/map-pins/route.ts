import { NextRequest, NextResponse } from "next/server";
import { getInternalMapPins } from "@/lib/data";
import { authErrorResponse, requireRole } from "@/lib/server-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

export async function GET(request: NextRequest) {
  try {
    await requireRole(
      request,
      ["director", "admin", "agent"],
      "Chỉ Admin, Giám đốc hoặc CTV dẫn khách mới có quyền xem bản đồ nội bộ.",
    );

    const { searchParams } = new URL(request.url);
    const readParam = (key: string) =>
      searchParams.getAll(key).filter(Boolean).join(",") || undefined;

    const { pins, totalWithCoords } = await getInternalMapPins({
      query: readParam("query"),
      district: readParam("district"),
      category: readParam("category"),
      priceRange: readParam("price"),
      roomType: readParam("roomType"),
      availability: readParam("available"),
      tags: readParam("tags"),
    });

    return NextResponse.json(
      { pins, total: totalWithCoords },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return authErr;
    console.error("GET /api/apartments/map-pins error:", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu bản đồ nội bộ.", pins: [], total: 0 },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
