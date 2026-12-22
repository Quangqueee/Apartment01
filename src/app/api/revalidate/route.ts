import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

function safeSecretEqual(
  candidate: string | null | undefined,
  expected: string | undefined,
): boolean {
  if (!candidate || !expected) return false;
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const secret = process.env.REVALIDATE_SECRET?.trim();
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;
  const headerSecret = request.headers.get("x-revalidate-secret")?.trim() || null;

  const hasValidSecret =
    safeSecretEqual(headerSecret, secret) ||
    safeSecretEqual(bearerToken, secret);

  if (!hasValidSecret) {
    if (bearerToken) {
      try {
        await requireAdmin(request);
      } catch (error) {
        const authErr = authErrorResponse(error);
        if (authErr) return authErr;
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    } else {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  let apartmentIds: string[] = [];
  try {
    const body = (await request.json()) as {
      apartmentId?: string | null;
      apartmentIds?: string[] | null;
    };
    if (Array.isArray(body.apartmentIds)) {
      apartmentIds = body.apartmentIds.filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      );
    } else if (body.apartmentId) {
      apartmentIds = [body.apartmentId];
    }
  } catch {
    apartmentIds = [];
  }

  try {
    await revalidateApartmentListings(apartmentIds, { skipRemote: true });
    return NextResponse.json({
      revalidated: true,
      apartmentId: apartmentIds.length === 1 ? apartmentIds[0] : null,
      apartmentIds,
    });
  } catch (error) {
    console.error("revalidate API:", error);
    return NextResponse.json(
      { error: "Không thể làm mới cache." },
      { status: 500 },
    );
  }
}
