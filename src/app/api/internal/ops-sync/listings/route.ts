import { NextRequest } from "next/server";
import {
  opsSyncErrorResponse,
  respondWithOpsEtag,
  verifyOpsSyncAuth,
} from "@/lib/ops-sync-auth";
import {
  getOpsListingsPayload,
  OpsSyncQueryError,
  parseOpsListingsParams,
} from "@/lib/ops-sync-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authError = verifyOpsSyncAuth(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const params = parseOpsListingsParams(searchParams);
    const payload = await getOpsListingsPayload(params);
    return respondWithOpsEtag(request, payload);
  } catch (error) {
    if (error instanceof OpsSyncQueryError) {
      return opsSyncErrorResponse(error.message, error.status);
    }
    console.error("GET /api/internal/ops-sync/listings error:", error);
    return opsSyncErrorResponse(
      "Không thể tải danh sách căn hộ đồng bộ nội bộ.",
      500,
    );
  }
}
