import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { todayVietnamIso } from "@/lib/apartment-availability";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import { splitApartmentWritePayload } from "@/lib/apartment-pii";
import { mirrorPartnerImagesToLocalStorage } from "@/lib/partner-sync-server";
import type { PartnerApartmentInboxItem } from "@/lib/partner-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reviewSchema = z.discriminatedUnion("decision", [
  z.object({
    decision: z.literal("reject"),
    reviewNotes: z.string().trim().max(1000).optional().default(""),
  }),
  z.object({
    decision: z.literal("approve"),
    title: z.string().trim().min(1).max(300).optional(),
    sourceCode: z.string().trim().max(100).optional(),
    address: z.string().trim().max(500).optional(),
    landlordPhoneNumber: z.string().trim().max(40).optional(),
    commission: z.union([z.string().max(100), z.number().finite()]).optional(),
    category: z
      .enum(["serviced_apartment", "condo", "whole_house", "office"])
      .optional(),
    status: z.enum(["available", "rented"]).optional(),
    reviewNotes: z.string().trim().max(1000).optional().default(""),
  }),
]);

async function requireAdmin(request: NextRequest) {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) {
    return {
      error: NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 }),
    };
  }
  let uid: string;
  try {
    uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
  } catch {
    return {
      error: NextResponse.json(
        { error: "Phiên đăng nhập không hợp lệ." },
        { status: 401 },
      ),
    };
  }
  const snap = await adminDb.doc(`users/${uid}`).get();
  const data = snap.data() || {};
  const role = String(data.role || "").toLowerCase();
  if (role !== "admin" && role !== "director") {
    return {
      error: NextResponse.json(
        { error: "Chỉ Admin hoặc Giám đốc mới có quyền duyệt căn hộ đối tác." },
        { status: 403 },
      ),
    };
  }
  return { uid, role, displayName: String(data.displayName || "Admin") };
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAdmin(request);
    if ("error" in auth && auth.error) return auth.error;

    const { id } = await context.params;
    const inboxRef = adminDb.doc(`partner_apartment_inbox/${id}`);
    const inboxSnap = await inboxRef.get();
    if (!inboxSnap.exists) {
      return NextResponse.json(
        { error: "Không tìm thấy căn hộ chờ duyệt này." },
        { status: 404 },
      );
    }

    const inboxItem = {
      id: inboxSnap.id,
      ...inboxSnap.data(),
    } as PartnerApartmentInboxItem;

    const parsed = reviewSchema.parse(await request.json());
    const nowIso = new Date().toISOString();

    if (parsed.decision === "reject") {
      if (inboxItem.reviewStatus === "approved") {
        return NextResponse.json(
          { error: "Căn hộ này đã được duyệt nhập kho, không thể từ chối." },
          { status: 409 },
        );
      }

      await inboxRef.update({
        reviewStatus: "rejected",
        reviewNotes: parsed.reviewNotes || "",
        reviewedByUid: auth.uid,
        reviewedByName: auth.displayName,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      });

      return NextResponse.json({ ok: true, reviewStatus: "rejected" });
    }

    // decision === "approve"
    if (
      inboxItem.reviewStatus === "approved" &&
      inboxItem.importedApartmentId
    ) {
      return NextResponse.json({
        ok: true,
        alreadyApproved: true,
        importedApartmentId: inboxItem.importedApartmentId,
        importedPublicNumber: inboxItem.importedPublicNumber,
      });
    }

    const src = inboxItem.apartment;
    const sourceImageUrls = Array.isArray(src.imageUrls) ? src.imageUrls : [];

    // Bước 1: Tải toàn bộ ảnh từ nguồn đối tác và lưu độc lập sang Firebase Storage hiện tại
    const mirrored = await mirrorPartnerImagesToLocalStorage({
      sourceImageUrls,
      approverUid: auth.uid,
    });

    if (sourceImageUrls.length > 0 && mirrored.mirroredUrls.length === 0) {
      return NextResponse.json(
        {
          error:
            "Không thể tải được ảnh nào từ nguồn đối tác về bộ nhớ hệ thống hiện tại. Vui lòng kiểm tra lại kết nối hoặc quyền truy cập ảnh nguồn.",
        },
        { status: 502 },
      );
    }

    // Bước 2: Tạo căn hộ chính thức trong kho `apartments` + cấp `publicNumber` mới + gắn `syncMeta` chống bắn ngược
    const newApartmentId = randomUUID();
    const apartmentRef = adminDb.doc(`apartments/${newApartmentId}`);
    const contactRef = adminDb.doc(
      `apartments/${newApartmentId}/private/contact`,
    );
    const staffRef = adminDb.doc(`apartments/${newApartmentId}/private/staff`);
    const counterRef = adminDb.doc("listingCounters/apartments");

    const finalTitle = (parsed.title || src.title || "").trim();
    const finalSourceCode = (
      parsed.sourceCode !== undefined ? parsed.sourceCode : src.sourceCode || ""
    ).trim();
    const finalAddress = (
      parsed.address !== undefined
        ? parsed.address
        : src.address || src.district || ""
    ).trim();
    const finalPhone = (
      parsed.landlordPhoneNumber !== undefined
        ? parsed.landlordPhoneNumber
        : src.landlordPhoneNumber || ""
    ).trim();
    const finalCommission =
      parsed.commission !== undefined ? parsed.commission : src.commission ?? "";
    const finalCategory = parsed.category || src.category || "serviced_apartment";
    const finalStatus = parsed.status || src.status || "available";

    const apartmentPayload = {
      title: finalTitle,
      sourceCode: finalSourceCode,
      category: finalCategory,
      roomType: src.roomType || "studio",
      district: src.district || "Hà Nội",
      area: Math.max(0, Number(src.area) || 0),
      price: Math.max(0, Number(src.price) || 0),
      details: src.details || "",
      address: finalAddress,
      landlordPhoneNumber: finalPhone,
      commission: finalCommission,
      status: finalStatus,
      tags: Array.isArray(src.tags) ? src.tags : [],
      imageUrls: mirrored.mirroredUrls,
      serviceFees: src.serviceFees || "",
      electricityFee: src.electricityFee || "",
      waterFee: src.waterFee || "",
      internetFee: src.internetFee || "",
      deposit: src.deposit || "",
      minimumLease: src.minimumLease || "",
      availabilityCheckedAt:
        src.availabilityCheckedAt || todayVietnamIso(),
      expectedAvailableDate: src.expectedAvailableDate || "",
      aiContent: src.aiContent ?? null,
      submissionStatus: "published",
      ownerAdminId: auth.uid,
      // Khóa chống vòng lặp vô hạn: đánh dấu căn hộ nhận từ đối tác -> KHÔNG BAO GIỜ bắn ngược lại!
      syncMeta: {
        originType: "partner",
        originSiteId: inboxItem.originSiteId,
        originApartmentId: inboxItem.originApartmentId,
        inboxId: inboxItem.id,
        syncedAt: nowIso,
      },
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    const txResult = await adminDb.runTransaction(async (tx) => {
      const [freshInbox, counter] = await Promise.all([
        tx.get(inboxRef),
        tx.get(counterRef),
      ]);
      const freshData = freshInbox.data() || {};
      if (
        freshData.reviewStatus === "approved" &&
        freshData.importedApartmentId
      ) {
        return {
          alreadyApproved: true,
          importedApartmentId: String(freshData.importedApartmentId),
          importedPublicNumber: Number(freshData.importedPublicNumber) || 0,
        };
      }

      const last = counter.data()?.last;
      if (!counter.exists || !Number.isSafeInteger(last) || last < 0) {
        throw new Error(
          "Hệ thống cấp mã căn (listingCounters/apartments) chưa sẵn sàng.",
        );
      }
      const publicNumber = last + 1;
      const { publicDoc, contactDoc, staffDoc } = splitApartmentWritePayload(
        {
          ...apartmentPayload,
          publicNumber,
        },
        {
          publicNumber,
          updatedAt: FieldValue.serverTimestamp(),
        },
      );

      tx.create(apartmentRef, publicDoc);
      tx.create(contactRef, contactDoc);
      tx.create(staffRef, staffDoc);
      tx.update(counterRef, {
        last: publicNumber,
        updatedAt: FieldValue.serverTimestamp(),
      });
      tx.update(inboxRef, {
        reviewStatus: "approved",
        reviewNotes: parsed.reviewNotes || "",
        importedApartmentId: newApartmentId,
        importedPublicNumber: publicNumber,
        mirroredImageCount: mirrored.mirroredUrls.length,
        failedImageCount: mirrored.failedCount,
        reviewedByUid: auth.uid,
        reviewedByName: auth.displayName,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      });

      return {
        alreadyApproved: false,
        importedApartmentId: newApartmentId,
        importedPublicNumber: publicNumber,
      };
    });

    // Làm mới cache danh sách căn hộ để tin xuất hiện ngay
    try {
      await revalidateApartmentListings(txResult.importedApartmentId);
    } catch {
      /* best effort */
    }

    return NextResponse.json({
      ok: true,
      reviewStatus: "approved",
      ...txResult,
      mirroredImageCount: mirrored.mirroredUrls.length,
      failedImageCount: mirrored.failedCount,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu duyệt không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/partner-sync/inbox/[id]/review error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Không thể duyệt căn hộ từ đối tác.",
      },
      { status: 500 },
    );
  }
}
