import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { splitApartmentWritePayload } from "@/lib/apartment-pii";
import { todayVietnamIso } from "@/lib/apartment-availability";
import { isValidHanoiCoords } from "@/lib/hanoi-geo";
import {
  MAX_INVENTORY_SHEET_URL_LENGTH,
  normalizeInventorySheetUrl,
} from "@/lib/inventory-sheet";
import { getPartnerSyncConfig } from "@/lib/partner-sync";
import { scheduleApartmentPartnerSyncInBackground } from "@/lib/partner-sync-server";
import {
  buildApartmentRawInfo,
  notifyTelegramPendingSubmission,
  notifyTelegramSafe,
} from "@/lib/telegram-bot";
import {
  MAX_PHONE_LIST_LENGTH,
  normalizePhoneListString,
  validatePhoneListString,
} from "@/lib/phone-list";
import { generateSearchKeywords } from "@/lib/utils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization",
} as const;

const roomType = z.enum(["studio", "1n1k", "2n1k", "3n1k", "4n1k", "duplex", "penthouse", "other"]);
const apartmentCategory = z.enum(["serviced_apartment", "condo", "whole_house", "office"]);
const common = {
  title: z.string().trim().min(1).max(300),
  category: apartmentCategory.optional(),
  roomType,
  district: z.string().trim().min(1).max(150),
  area: z.number().finite().nonnegative(),
  price: z.number().finite().nonnegative(),
  details: z.string().max(50000),
  commission: z.union([z.string().max(100), z.number().finite()]).optional(),
  status: z.enum(["available", "rented"]).optional(),
  imageUrls: z.array(z.string().min(1).max(2000)).max(50),
  aiContent: z.record(z.unknown()).nullable().optional(),
};
const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("admin"), requestId: z.string().uuid(), data: z.object({
    ...common,
    sourceCode: z.string().trim().min(1).max(100),
    address: z.string().trim().min(1).max(500),
    landlordPhoneNumber: z.string().max(MAX_PHONE_LIST_LENGTH),
    inventorySheetUrl: z.string().max(MAX_INVENTORY_SHEET_URL_LENGTH).optional(),
    tags: z.array(z.enum(["pet_friendly", "lake_view"])).max(2).optional(),
    serviceFees: z.string().max(1000).optional(),
    electricityFee: z.string().max(200).optional(),
    waterFee: z.string().max(200).optional(),
    internetFee: z.string().max(200).optional(),
    pricingSource: z.enum(["manual", "auto_seo", "mixed"]).optional(),
    needsReview: z.boolean().optional(),
    pricingBreakdown: z.record(z.unknown()).nullable().optional(),
    deposit: z.string().max(200).optional(),
    minimumLease: z.string().max(200).optional(),
    availabilityCheckedAt: z.string().max(20).optional(),
    expectedAvailableDate: z.string().max(20).optional(),
    actualLandlordPhone: z.string().trim().max(MAX_PHONE_LIST_LENGTH).optional(),
    geo: z
      .object({
        lat: z.number().finite(),
        lng: z.number().finite(),
        precision: z.enum(["exact", "sub_alley", "alley", "street", "district"]),
        source: z.string().max(40).optional(),
        updatedAt: z.string().max(50).optional(),
      })
      .optional(),
  }).strict() }).strict(),
  z.object({ kind: z.literal("landlord"), requestId: z.string().uuid(), data: z.object({
    ...common,
    contactPhone: z.string().max(MAX_PHONE_LIST_LENGTH),
  }).strict() }).strict(),
]);

class CreateError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function POST(request: NextRequest) {
  try {
    const bearer = request.headers.get("authorization");
    if (!bearer?.startsWith("Bearer ")) throw new CreateError(401, "Vui lòng đăng nhập.");
    let uid: string;
    try { uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid; }
    catch { throw new CreateError(401, "Phiên đăng nhập không hợp lệ."); }
    const input = schema.parse(await request.json());
    const actor = (await adminDb.doc(`users/${uid}`).get()).data();
    if (actor?.disabled === true) {
      throw new CreateError(403, "Tài khoản đã bị khóa.");
    }
    if (input.kind === "admin" && (!actor || !["admin", "director"].includes(actor.role))) {
      throw new CreateError(403, "Tài khoản không có quyền tạo căn hộ quản trị.");
    }
    const fingerprint = createHash("sha256").update(JSON.stringify({ uid, input })).digest("hex");
    const apartmentRef = adminDb.doc(`apartments/${input.requestId}`);
    const counterRef = adminDb.doc("listingCounters/apartments");
    let payload: Record<string, unknown>;
    let actualLandlordPhone = "";
    let normalizedGeo: Record<string, unknown> | undefined;
    if (input.kind === "admin") {
      const {
        actualLandlordPhone: rawActualPhone,
        geo: rawGeo,
        inventorySheetUrl: rawInventorySheetUrl,
        ...data
      } = input.data;
      const checkedSheetUrl = normalizeInventorySheetUrl(rawInventorySheetUrl);
      if (!checkedSheetUrl.ok) {
        throw new CreateError(400, checkedSheetUrl.error);
      }
      const normalizedInventorySheetUrl = checkedSheetUrl.value;
      if (rawGeo) {
        if (!isValidHanoiCoords(rawGeo.lat, rawGeo.lng)) {
          throw new CreateError(400, "Tọa độ bản đồ nằm ngoài phạm vi Hà Nội hợp lệ.");
        }
        normalizedGeo = {
          lat: Number(rawGeo.lat.toFixed(6)),
          lng: Number(rawGeo.lng.toFixed(6)),
          precision: "exact",
          source: "manual",
          updatedAt: rawGeo.updatedAt || new Date().toISOString(),
        };
      }
      actualLandlordPhone = (rawActualPhone || "").trim();
      if (actualLandlordPhone && actor?.role !== "director") {
        throw new CreateError(403, "Chỉ Giám đốc mới được lưu số chủ nhà thật.");
      }
      if (actualLandlordPhone) {
        const checkedActual = validatePhoneListString(actualLandlordPhone, { allowEmpty: true });
        if (!checkedActual.valid) {
          throw new CreateError(
            400,
            checkedActual.error || "Số chủ nhà thật không hợp lệ (8-15 chữ số mỗi số).",
          );
        }
        actualLandlordPhone = checkedActual.normalized;
      }
      const normalizedDisplayPhone =
        normalizePhoneListString(data.landlordPhoneNumber) ||
        data.landlordPhoneNumber.trim();
      const effectiveStatus = data.status || "available";
      const syncConfig = getPartnerSyncConfig();
      payload = {
        ...data,
        landlordPhoneNumber: normalizedDisplayPhone,
        ...(normalizedInventorySheetUrl
          ? { inventorySheetUrl: normalizedInventorySheetUrl }
          : {}),
        category: data.category || "serviced_apartment",
        commission: data.commission ?? "",
        aiContent: data.aiContent ?? null,
        status: effectiveStatus,
        tags: data.tags || [],
        serviceFees: data.serviceFees || "",
        electricityFee: data.electricityFee || "",
        waterFee: data.waterFee || "",
        internetFee: data.internetFee || "",
        ...(data.pricingSource ? { pricingSource: data.pricingSource } : {}),
        ...(typeof data.needsReview === "boolean" ? { needsReview: data.needsReview } : {}),
        ...(data.pricingBreakdown !== undefined
          ? { pricingBreakdown: data.pricingBreakdown }
          : {}),
        ...(normalizedGeo ? { geo: normalizedGeo } : {}),
        deposit: data.deposit || "",
        minimumLease: data.minimumLease || "",
        availabilityCheckedAt:
          data.availabilityCheckedAt ||
          todayVietnamIso(),
        expectedAvailableDate:
          data.expectedAvailableDate && /^\d{4}-\d{2}-\d{2}$/.test(data.expectedAvailableDate)
            ? data.expectedAvailableDate
            : "",
        manualUnconfirmed: false,
        searchKeywords: generateSearchKeywords(
          `${data.title} ${data.address} ${data.district} ${data.sourceCode} ${normalizedDisplayPhone}`.trim(),
        ),
        submissionStatus: "published",
        ownerAdminId: uid,
        syncMeta: {
          originType: "local",
          originSiteId: syncConfig.siteId,
          originApartmentId: apartmentRef.id,
        },
      };
    } else {
      const data = input.data;
      const normalizedContactPhone =
        normalizePhoneListString(data.contactPhone) || data.contactPhone.trim();
      const effectiveStatus = data.status || "available";
      payload = {
        ...data,
        contactPhone: normalizedContactPhone,
        category: data.category || "serviced_apartment",
        commission: data.commission ?? "",
        aiContent: data.aiContent ?? null,
        status: effectiveStatus,
        sourceCode: "",
        address: data.district,
        landlordPhoneNumber: normalizedContactPhone,
        tags: [],
        availabilityCheckedAt:
          effectiveStatus === "available" ? todayVietnamIso() : "",
        manualUnconfirmed: false,
        searchKeywords: generateSearchKeywords(`${data.title} ${data.district}`.trim()),
        submissionStatus: "pending",
        landlordId: uid,
      };
    }

    const result = await adminDb.runTransaction(async tx => {
      const [existing, counter] = await Promise.all([tx.get(apartmentRef), tx.get(counterRef)]);
      if (existing.exists) {
        if (existing.data()?.creationFingerprint !== fingerprint) throw new CreateError(409, "Yêu cầu tạo căn đã thay đổi. Hãy tải lại trang rồi thử lại.");
        return { id: apartmentRef.id, publicNumber: existing.data()?.publicNumber, created: false };
      }
      const last = counter.data()?.last;
      if (!counter.exists || !Number.isSafeInteger(last) || last < 0) {
        throw new CreateError(503, "Hệ thống cấp mã căn chưa sẵn sàng. Vui lòng thử lại sau.");
      }
      const publicNumber = last + 1;
      const nowTs = FieldValue.serverTimestamp();
      const { publicDoc, contactDoc, staffDoc } = splitApartmentWritePayload(
        {
          ...payload,
          publicNumber,
          creationFingerprint: fingerprint,
          createdAt: nowTs,
        },
        { publicNumber, updatedAt: nowTs },
      );
      tx.create(apartmentRef, publicDoc);
      tx.set(adminDb.doc(`apartments/${apartmentRef.id}/private/contact`), contactDoc);
      tx.set(adminDb.doc(`apartments/${apartmentRef.id}/private/staff`), staffDoc);
      tx.update(counterRef, { last: publicNumber, updatedAt: nowTs });
      if (actualLandlordPhone && actor?.role === "director") {
        const contactRef = adminDb.doc(`landlordContacts/apartments~${apartmentRef.id}`);
        tx.set(contactRef, {
          phone: actualLandlordPhone,
          updatedBy: uid,
          updatedAt: FieldValue.serverTimestamp(),
        });
        if (typeof adminDb.collection === "function") {
          tx.set(adminDb.collection("accessAudit").doc(), {
            actorUid: uid,
            action: "phone-update",
            target: [contactRef.path],
            before: null,
            after: { updated: true },
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      }
      return { id: apartmentRef.id, publicNumber, created: true };
    });

    if (result.created) {
      try {
        const { toDuplicateLiteCandidate, upsertDuplicateCandidateInCache } =
          await import("@/lib/duplicate-candidates-cache");
        upsertDuplicateCandidateInCache(
          toDuplicateLiteCandidate(result.id, {
            ...payload,
            publicNumber: result.publicNumber,
          }),
        );
      } catch {
        // Không ảnh hưởng luồng tạo căn (hoặc unit test không khởi tạo next/cache)
      }
    }

    // Chiều gửi đi: chỉ tự động gửi khi Admin/Giám đốc tạo mới căn gốc trực tiếp
    // (không gửi tin từ /submit-apartment và không làm lỗi giao dịch tạo căn nội bộ).
    let partnerSync: ReturnType<
      typeof scheduleApartmentPartnerSyncInBackground
    > | null = null;
    if (input.kind === "admin" && result.created) {
      try {
        const {
          patchCachedApartments,
          upsertBaseSnapshotRecordInPlace,
        } = await import("@/lib/apartment-snapshot");
        const { toApartment } = await import("@/lib/apartment-mapper");
        const { revalidateApartmentListings } = await import("@/lib/apartment-cache");
        const nowSec = Math.floor(Date.now() / 1000);
        const { publicDoc: cleanPublicDoc } = splitApartmentWritePayload(
          {
            ...(payload as Record<string, unknown>),
            publicNumber: result.publicNumber,
            createdAt: { seconds: nowSec, nanoseconds: 0 },
            updatedAt: { seconds: nowSec, nanoseconds: 0 },
          },
          {
            publicNumber: result.publicNumber,
            updatedAt: { seconds: nowSec, nanoseconds: 0 },
          },
        );
        const cleanAptForSnapshot = toApartment({
          id: result.id,
          data: () => ({
            ...cleanPublicDoc,
            createdAt: { seconds: nowSec, nanoseconds: 0 },
            updatedAt: { seconds: nowSec, nanoseconds: 0 },
            geo: normalizedGeo ?? null,
          }),
        });
        patchCachedApartments(
          [
            {
              id: result.id,
              aptPatch: {
                ...cleanPublicDoc,
                id: result.id,
                createdAt: { seconds: nowSec, nanoseconds: 0 },
                updatedAt: { seconds: nowSec, nanoseconds: 0 },
                geo: normalizedGeo ?? null,
              } as Record<string, unknown>,
              privatePatch: {
                address: String(payload.address || ""),
                rawTitle: String(payload.title || ""),
                sourceCode: String(payload.sourceCode || ""),
                commission: payload.commission as number | string | undefined,
                landlordPhoneNumber: String(payload.landlordPhoneNumber || ""),
                inventorySheetUrl:
                  typeof payload.inventorySheetUrl === "string"
                    ? payload.inventorySheetUrl
                    : "",
              },
            },
          ],
          { reason: "api_create_apartment" },
        );
        upsertBaseSnapshotRecordInPlace({
          id: result.id,
          apt: cleanAptForSnapshot,
          rawTitle: String(payload.title || "").trim(),
          address: String(payload.address || "").trim(),
          sourceCode: String(payload.sourceCode || "").trim(),
          commission: payload.commission as number | string | undefined,
          landlordPhoneNumber: String(payload.landlordPhoneNumber || "").trim(),
          inventorySheetUrl:
            typeof payload.inventorySheetUrl === "string"
              ? payload.inventorySheetUrl
              : "",
          rawData: {},
          isPublished: true,
          isTelesaleEligible: true,
        });
        const createdDistrict =
          typeof payload.district === "string" && payload.district.trim()
            ? [payload.district.trim()]
            : undefined;
        await revalidateApartmentListings(result.id, {
          scope: "public_listing",
          districts: createdDistrict,
          ramPatched: true,
        });
      } catch (revalError) {
        console.warn("revalidateApartmentListings failed:", revalError);
      }
      try {
        partnerSync = scheduleApartmentPartnerSyncInBackground({
          apartmentId: result.id,
          publicNumber: result.publicNumber,
          apartmentData: payload,
          alreadyHydrated: true,
        });
      } catch (syncError) {
        console.error("partner outbound sync schedule failed:", syncError);
      }
    }

    if (input.kind === "landlord" && result.created) {
      await notifyTelegramSafe(() =>
        notifyTelegramPendingSubmission({
          apartment: buildApartmentRawInfo(result.id, {
            ...payload,
            publicNumber: result.publicNumber,
          }),
          submitterName: String(actor?.displayName || actor?.email || ""),
        }),
      );
    }

    return NextResponse.json(
      {
        ...result,
        ...(partnerSync ? { partnerSync } : {}),
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    if (!(error instanceof CreateError) && !(error instanceof z.ZodError)) console.error("create apartment:", error);
    const status = error instanceof CreateError ? error.status : error instanceof z.ZodError ? 400 : 500;
    return NextResponse.json(
      {
        error:
          error instanceof CreateError
            ? error.message
            : status === 400
              ? "Thông tin căn hộ không hợp lệ."
              : "Không thể tạo căn hộ. Vui lòng thử lại.",
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
