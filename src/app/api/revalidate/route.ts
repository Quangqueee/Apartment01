import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import {
  loadPublicApartmentsIndex,
  patchCachedApartmentsByIdsFromFirestore,
  syncApartmentsIndexNow,
} from "@/lib/apartment-snapshot";
import {
  VALID_REVALIDATE_SCOPES,
  type RevalidateScope,
} from "@/lib/apartment-cache-tag";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization, x-revalidate-secret",
} as const;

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
        const authErr = authErrorResponse(error, {
          Vary: "Authorization, x-revalidate-secret",
        });
        if (authErr) return authErr;
        return NextResponse.json(
          { error: "Unauthorized" },
          { status: 401, headers: NO_STORE_HEADERS },
        );
      }
    } else {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401, headers: NO_STORE_HEADERS },
      );
    }
  }

  let apartmentIds: string[] = [];
  let scope: RevalidateScope = "full_manual";
  let force = true;
  let districts: string[] | undefined;
  let hasExplicitParams = false;
  try {
    const body = (await request.json()) as {
      apartmentId?: string | null;
      apartmentIds?: string[] | null;
      scope?: string | null;
      force?: boolean;
      districts?: string[] | null;
    };
    if (Array.isArray(body.apartmentIds)) {
      apartmentIds = body.apartmentIds.filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      );
    } else if (body.apartmentId) {
      apartmentIds = [body.apartmentId];
    }
    if (
      typeof body.scope === "string" &&
      VALID_REVALIDATE_SCOPES.includes(body.scope as RevalidateScope)
    ) {
      scope = body.scope as RevalidateScope;
      hasExplicitParams = true;
    }
    if (typeof body.force === "boolean") {
      force = body.force;
      hasExplicitParams = true;
    } else if (hasExplicitParams && scope !== "full_manual") {
      force = false;
    }
    if (Array.isArray(body.districts)) {
      districts = body.districts.filter(
        (d): d is string => typeof d === "string" && d.trim().length > 0,
      );
    }
  } catch {
    apartmentIds = [];
  }

  try {
    let ramPatched = false;
    if (
      apartmentIds.length > 0 &&
      scope !== "short_term" &&
      scope !== "pii_only"
    ) {
      await patchCachedApartmentsByIdsFromFirestore(
        apartmentIds,
        "api_revalidate",
      );
      ramPatched = true;
    }

    if (apartmentIds.length === 0 && scope === "full_manual") {
      await revalidateApartmentListings(apartmentIds, {
        skipRemote: true,
        scope,
        force,
        districts,
      });
      await loadPublicApartmentsIndex({
        forceRebuild: true,
        reason: "api_revalidate_full_manual",
      });
      await syncApartmentsIndexNow({ rebuildFromFirestore: false });
    } else if (apartmentIds.length === 0 && scope === "public_listing") {
      await loadPublicApartmentsIndex({
        forceRebuild: true,
        reason: "api_revalidate_public_listing",
      });
      await syncApartmentsIndexNow({ rebuildFromFirestore: false });
      await revalidateApartmentListings(apartmentIds, {
        skipRemote: true,
        scope,
        force,
        districts,
        ramPatched: true,
      });
    } else {
      await revalidateApartmentListings(apartmentIds, {
        skipRemote: true,
        scope,
        force,
        districts,
        ramPatched,
      });
    }

    return NextResponse.json(
      {
        revalidated: true,
        scope,
        force,
        apartmentId: apartmentIds.length === 1 ? apartmentIds[0] : null,
        apartmentIds,
        districts: districts ?? null,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    console.error("revalidate API:", error);
    return NextResponse.json(
      { error: "Không thể làm mới cache." },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}
