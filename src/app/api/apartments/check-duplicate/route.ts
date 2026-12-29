import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminDb } from "@/firebase/admin-init";
import { ServerAuthError, requireActor } from "@/lib/server-auth";
import { maskPublicAddressInText } from "@/lib/seo-content-cleaner";
import {
  findDuplicateApartments,
  normalizeSourceCode,
  type ExistingApartmentLite,
} from "@/lib/apartment-duplicate";
import {
  getPrivateParentApartmentId,
} from "@/lib/apartment-pii";
import { getFullApartmentServer } from "@/lib/apartment-pii-server";
import { getWarmBaseSnapshotRecordsWithOverlay } from "@/lib/apartment-snapshot";
import {
  baseRecordToDuplicateLiteCandidate,
  getDuplicateDistrictCandidates,
  toDuplicateLiteCandidate,
} from "@/lib/duplicate-candidates-cache";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const checkSchema = z.object({
  title: z.string().trim().max(300).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
  district: z.string().trim().max(150).optional().default(""),
  sourceCode: z.string().trim().max(100).optional().default(""),
  roomType: z.string().trim().max(50).optional().default(""),
  category: z.string().trim().max(50).optional().default(""),
  price: z.union([z.number(), z.string()]).optional(),
  area: z.union([z.number(), z.string()]).optional(),
  excludeId: z.string().trim().max(120).optional().default(""),
});

export async function POST(request: NextRequest) {
  const response = await handlePOST(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handlePOST(request: NextRequest) {
  try {
    const actor = await requireActor(request);

    const body = checkSchema.parse(await request.json());
    const numericPrice = Number(body.price);
    const numericArea = Number(body.area);
    const hasUnitSpecs =
      (Number.isFinite(numericPrice) && numericPrice > 0) ||
      (Number.isFinite(numericArea) && numericArea > 0);
    const hasEnoughInput =
      hasUnitSpecs &&
      (body.sourceCode.length >= 3 ||
        (body.district.length >= 2 &&
          (body.title.length >= 4 || body.address.length >= 4)));

    if (!hasEnoughInput) {
      return NextResponse.json({ matches: [] });
    }

    const canSeeInternal = actor.role === "admin" || actor.role === "director";

    const candidateMap = new Map<string, ExistingApartmentLite>();
    const cleanCode = body.sourceCode.trim();
    const upperCode = normalizeSourceCode(cleanCode);
    const districtKey = body.district.trim();

    // Ưu tiên số 1: Tái sử dụng BaseSnapshot + RuntimeOverlay sẵn có trong RAM server (0 Firestore reads)
    const warmRecords = getWarmBaseSnapshotRecordsWithOverlay();
    if (warmRecords !== null) {
      for (const record of warmRecords) {
        const matchByCode =
          canSeeInternal &&
          cleanCode.length >= 3 &&
          Boolean(record.sourceCode) &&
          (record.sourceCode.trim() === cleanCode ||
            normalizeSourceCode(record.sourceCode) === upperCode);
        const matchByDistrict =
          Boolean(districtKey) &&
          (record.apt.district || "").trim() === districtKey;

        if (matchByCode || matchByDistrict) {
          candidateMap.set(
            record.id,
            baseRecordToDuplicateLiteCandidate(record),
          );
        }
      }
    } else {
      const queries: Promise<void>[] = [];

      // Fallback khi BaseSnapshot chưa sẵn sàng:
      // 1. Tra cứu trực tiếp theo sourceCode qua collectionGroup("private")
      if (canSeeInternal && cleanCode.length >= 3) {
        const codeVariants = Array.from(new Set([cleanCode, upperCode]));
        for (const variant of codeVariants) {
          queries.push(
            adminDb
              .collectionGroup("private")
              .where("sourceCode", "==", variant)
              .limit(20)
              .get()
              .then(async (snap) => {
                const parentIds = Array.from(
                  new Set(
                    snap.docs
                      .map((doc) => getPrivateParentApartmentId(doc, "apartments"))
                      .filter((id): id is string => Boolean(id)),
                  ),
                );
                const hydrated = await Promise.all(
                  parentIds.map((id) => getFullApartmentServer(id)),
                );
                for (const apt of hydrated) {
                  if (!apt) continue;
                  candidateMap.set(
                    apt.id,
                    toDuplicateLiteCandidate(apt.id, { ...apt }),
                  );
                }
              })
              .catch((err) => {
                console.warn("check-duplicate sourceCode query failed:", err);
              }),
          );
        }
      }

      // 2. Tra cứu các căn cùng quận từ cache độc lập 15 phút
      if (districtKey) {
        queries.push(
          getDuplicateDistrictCandidates(districtKey)
            .then((items) => {
              items.forEach((item) => {
                if (!candidateMap.has(item.id)) {
                  candidateMap.set(item.id, item);
                }
              });
            })
            .catch((err) => {
              console.warn("check-duplicate district query failed:", err);
            }),
        );
      }

      await Promise.all(queries);
    }

    const rawMatches = findDuplicateApartments(
      {
        title: body.title,
        address: body.address,
        district: body.district,
        sourceCode: canSeeInternal ? body.sourceCode : "",
        roomType: body.roomType,
        category: body.category,
        price: body.price,
        area: body.area,
        excludeId: body.excludeId,
      },
      Array.from(candidateMap.values()),
      5,
    );

    const sanitizeReasonForPublic = (reason: string): string => {
      if (
        reason.startsWith("Cùng tòa nhà (mã nguồn") ||
        reason.includes("số nhà") ||
        reason.includes("tuyến phố")
      ) {
        return "Thông tin vị trí tương đồng";
      }
      return maskPublicAddressInText(reason);
    };

    const safeMatches = rawMatches.map((item) => ({
      ...item,
      title: canSeeInternal
        ? item.title
        : maskPublicAddressInText(item.title, item.district, item.address) ||
          (item.district ? `Căn hộ tại ${item.district}` : "Căn hộ cho thuê"),
      reasons: canSeeInternal
        ? item.reasons
        : Array.from(
            new Set(item.reasons.map(sanitizeReasonForPublic).filter(Boolean)),
          ),
      sourceCode: canSeeInternal ? item.sourceCode : undefined,
      address: canSeeInternal ? item.address : undefined,
      landlordPhoneNumber: canSeeInternal ? item.landlordPhoneNumber : undefined,
    }));

    return NextResponse.json({ matches: safeMatches });
  } catch (error) {
    if (error instanceof ServerAuthError) {
      return NextResponse.json(
        { error: error.message, matches: [] },
        { status: error.status },
      );
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json({ matches: [] });
    }
    console.error("POST /api/apartments/check-duplicate error:", error);
    return NextResponse.json(
      { error: "Không thể kiểm tra trùng căn hộ.", matches: [] },
      { status: 500 },
    );
  }
}
