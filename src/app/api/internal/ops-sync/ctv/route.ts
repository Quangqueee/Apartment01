import { NextRequest } from "next/server";
import {
  opsSyncErrorResponse,
  respondWithOpsEtag,
  verifyOpsSyncAuth,
} from "@/lib/ops-sync-auth";
import {
  getOpsCtvPayload,
  OpsSyncQueryError,
  parseOpsCtvParams,
} from "@/lib/ops-sync-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authError = verifyOpsSyncAuth(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const params = parseOpsCtvParams(searchParams);
    const payload = await getOpsCtvPayload(params);
    return respondWithOpsEtag(request, payload);
  } catch (error) {
    if (error instanceof OpsSyncQueryError) {
      return opsSyncErrorResponse(error.message, error.status);
    }
    console.error("GET /api/internal/ops-sync/ctv error:", error);
    return opsSyncErrorResponse(
      "Không thể tải dữ liệu CTV đồng bộ nội bộ.",
      500,
    );
  }
}
