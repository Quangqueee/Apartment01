import { NextRequest } from "next/server";
import {
  opsSyncErrorResponse,
  respondWithOpsEtag,
  verifyOpsSyncAuth,
} from "@/lib/ops-sync-auth";
import {
  getOpsSummaryPayload,
  OpsSyncQueryError,
} from "@/lib/ops-sync-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authError = verifyOpsSyncAuth(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const monthFilter = (searchParams.get("month") || "").trim();
    const payload = await getOpsSummaryPayload({ monthFilter });
    return respondWithOpsEtag(request, payload);
  } catch (error) {
    if (error instanceof OpsSyncQueryError) {
      return opsSyncErrorResponse(error.message, error.status);
    }
    console.error("GET /api/internal/ops-sync/summary error:", error);
    return opsSyncErrorResponse(
      "Không thể tổng hợp số liệu quản trị nội bộ.",
      500,
    );
  }
}
