import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireDraftAdmin } from "@/lib/draft-inbox-server";
import { seasonalThemeConfigSchema } from "@/lib/seasonal-theme";
import {
  getSeasonalThemeConfigServer,
  invalidateSeasonalThemeCache,
  saveSeasonalThemeConfigServer,
} from "@/lib/seasonal-theme-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PUBLIC_THEME_HEADERS = {
  "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400",
};

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
};

function withNoStore(response: NextResponse): NextResponse {
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

export async function GET() {
  try {
    const config = await getSeasonalThemeConfigServer();
    return NextResponse.json({ config }, { headers: PUBLIC_THEME_HEADERS });
  } catch (error) {
    console.error("GET /api/site-theme error:", error);
    return NextResponse.json(
      { error: "Không thể tải cấu hình giao diện mùa lễ." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return withNoStore(auth.error);

    const input = seasonalThemeConfigSchema.parse(await request.json());
    const saved = await saveSeasonalThemeConfigServer(input);
    invalidateSeasonalThemeCache();
    revalidatePath("/");

    return NextResponse.json(
      { ok: true, config: saved },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Cấu hình template không hợp lệ." },
        { status: 400, headers: NO_STORE_HEADERS },
      );
    }
    console.error("PUT /api/site-theme error:", error);
    return NextResponse.json(
      { error: "Không thể lưu cấu hình giao diện mùa lễ." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
