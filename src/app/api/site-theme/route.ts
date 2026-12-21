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

export async function GET() {
  try {
    const config = await getSeasonalThemeConfigServer();
    return NextResponse.json({ config });
  } catch (error) {
    console.error("GET /api/site-theme error:", error);
    return NextResponse.json(
      { error: "Không thể tải cấu hình giao diện mùa lễ." },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const input = seasonalThemeConfigSchema.parse(await request.json());
    const saved = await saveSeasonalThemeConfigServer(input);
    invalidateSeasonalThemeCache();
    revalidatePath("/");

    return NextResponse.json({ ok: true, config: saved });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Cấu hình template không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("PUT /api/site-theme error:", error);
    return NextResponse.json(
      { error: "Không thể lưu cấu hình giao diện mùa lễ." },
      { status: 500 },
    );
  }
}
