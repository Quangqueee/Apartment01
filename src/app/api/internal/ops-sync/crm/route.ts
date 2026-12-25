import { NextRequest } from "next/server";
import {
  opsSyncErrorResponse,
  respondWithOpsEtag,
  verifyOpsSyncAuth,
} from "@/lib/ops-sync-auth";
import {
  getOpsCrmPayload,
  OpsSyncQueryError,
  parseOpsCrmParams,
} from "@/lib/ops-sync-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authError = verifyOpsSyncAuth(request);
  if (authError) return authError;

  try {
    const { searchParams } = new URL(request.url);
    const params = parseOpsCrmParams(searchParams);
    const payload = await getOpsCrmPayload(params);
    return respondWithOpsEtag(request, payload);
  } catch (error) {
    if (error instanceof OpsSyncQueryError) {
      return opsSyncErrorResponse(error.message, error.status);
    }
    console.error("GET /api/internal/ops-sync/crm error:", error);
    return opsSyncErrorResponse(
      "Không thể tải dữ liệu CRM đồng bộ nội bộ.",
      500,
    );
  }
}
