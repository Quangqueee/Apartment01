import { NextRequest } from "next/server";
import {
  opsSyncErrorResponse,
  respondWithOpsEtag,
  verifyOpsSyncAuth,
} from "@/lib/ops-sync-auth";
import {
  getOpsListingDetailsPayload,
  OpsSyncQueryError,
  parseOpsListingDetailsParams,
} from "@/lib/ops-sync-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const response = await handleGET(request);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function handleGET(request: NextRequest) {
  const authError = verifyOpsSyncAuth(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const params = parseOpsListingDetailsParams(searchParams);
    const payload = await getOpsListingDetailsPayload(params);
    return respondWithOpsEtag(request, payload);
  } catch (error) {
    if (error instanceof OpsSyncQueryError) {
      return opsSyncErrorResponse(error.message, error.status);
    }
    console.error("GET /api/internal/ops-sync/listings/details error:", error);
    return opsSyncErrorResponse(
      "Không thể tải chi tiết căn hộ đồng bộ nội bộ.",
      500,
    );
  }
}
