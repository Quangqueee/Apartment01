import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { adminAuth, adminDb } from "@/firebase/admin-init";
import { getPublicListingCode } from "@/lib/source-code";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_STAFF_ROLES = new Set([
  "collaborator",
  "agent",
  "admin",
  "director",
]);

const createProposalSchema = z.object({
  title: z.string().trim().max(160).optional(),
  customerName: z.string().trim().min(1, "Vui lòng nhập tên khách hàng.").max(100),
  note: z.string().trim().max(1500).optional().default(""),
  apartmentIds: z
    .array(z.string().trim().min(1).max(120))
    .min(1, "Vui lòng chọn ít nhất 1 căn hộ.")
    .max(8, "Tối đa 8 căn hộ trong một link đề xuất."),
  advisorName: z.string().trim().min(1, "Vui lòng nhập tên người tư vấn.").max(80),
  advisorPhone: z.string().trim().max(30).optional().default(""),
  advisorZalo: z.string().trim().max(30).optional().default(""),
  hideDetailedAddress: z.boolean().optional().default(true),
});

async function requireStaff(request: NextRequest) {
  const bearer = request.headers.get("authorization");
  if (!bearer?.startsWith("Bearer ")) {
    return { error: NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 }) };
  }
  let uid: string;
  try {
    uid = (await adminAuth.verifyIdToken(bearer.slice(7), true)).uid;
  } catch {
    return {
      error: NextResponse.json(
        { error: "Phiên đăng nhập đã hết hạn." },
        { status: 401 },
      ),
    };
  }
  const userSnap = await adminDb.doc(`users/${uid}`).get();
  const userData = userSnap.data() || {};
  const role = String(userData.role || "").toLowerCase();
  if (!ALLOWED_STAFF_ROLES.has(role)) {
    return {
      error: NextResponse.json(
        { error: "Chức năng này chỉ dành cho CTV, Sale hoặc Quản trị viên." },
        { status: 403 },
      ),
    };
  }
  return { uid, role, userData };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireStaff(request);
    if ("error" in auth && auth.error) return auth.error;

    const snap = await adminDb
      .collection("proposals")
      .where("advisorUid", "==", auth.uid)
      .limit(100)
      .get();

    const rawProposals = snap.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }) as Record<string, any>)
      .sort((a, b) =>
        String(b.updatedAt || b.createdAt || "").localeCompare(
          String(a.updatedAt || a.createdAt || ""),
        ),
      );

    // Fetch lightweight apartment previews for all referenced IDs in one batch
    const uniqueAptIds = Array.from(
      new Set(
        rawProposals.flatMap((p) =>
          Array.isArray(p.apartmentIds) ? p.apartmentIds.slice(0, 8) : [],
        ),
      ),
    ).slice(0, 120);

    const aptMap = new Map<
      string,
      { id: string; title: string; district: string; price: number; publicCode: string; imageUrl?: string }
    >();

    if (uniqueAptIds.length > 0) {
      const refs = uniqueAptIds.map((id) => adminDb.doc(`apartments/${id}`));
      const aptSnaps = await adminDb.getAll(...refs);
      aptSnaps.forEach((docSnap) => {
        if (!docSnap.exists) return;
        const d = docSnap.data() || {};
        const rawCode = getPublicListingCode(docSnap.id, d.publicNumber);
        aptMap.set(docSnap.id, {
          id: docSnap.id,
          title: String(d.title || "Căn hộ"),
          district: String(d.district || ""),
          price: Number(d.price) || 0,
          publicCode:
            rawCode && rawCode !== "Chưa cấp mã"
              ? rawCode
              : `HR-${docSnap.id.slice(0, 6).toUpperCase()}`,
          imageUrl: Array.isArray(d.imageUrls) ? d.imageUrls[0] : undefined,
        });
      });
    }

    const proposals = rawProposals.map((p) => ({
      ...p,
      apartmentsPreview: (Array.isArray(p.apartmentIds) ? p.apartmentIds : [])
        .map((id: string) => aptMap.get(id))
        .filter(Boolean),
    }));

    return NextResponse.json({ proposals });
  } catch (error) {
    console.error("GET /api/proposals error:", error);
    return NextResponse.json(
      { error: "Không thể tải danh sách link đề xuất." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireStaff(request);
    if ("error" in auth && auth.error) return auth.error;

    const body = createProposalSchema.parse(await request.json());
    const uniqueIds = Array.from(new Set(body.apartmentIds)).slice(0, 8);

    // Verify all apartments exist
    const refs = uniqueIds.map((id) => adminDb.doc(`apartments/${id}`));
    const snaps = await adminDb.getAll(...refs);
    const validIds = snaps.filter((s) => s.exists).map((s) => s.id);
    if (validIds.length === 0) {
      return NextResponse.json(
        { error: "Không tìm thấy căn hộ hợp lệ để tạo link đề xuất." },
        { status: 400 },
      );
    }

    const shortId = `DX-${randomBytes(4).toString("hex").toUpperCase()}`;
    const nowIso = new Date().toISOString();
    const resolvedTitle =
      body.title || `Đề xuất ${validIds.length} căn hộ cho ${body.customerName}`;

    const record = {
      id: shortId,
      title: resolvedTitle,
      customerName: body.customerName,
      note: body.note,
      internalNote: "",
      apartmentIds: validIds,
      advisorUid: auth.uid,
      advisorName: body.advisorName,
      advisorPhone: body.advisorPhone,
      advisorZalo: body.advisorZalo || body.advisorPhone,
      advisorRole: auth.role,
      hideDetailedAddress: body.hideDetailedAddress,
      clientSelectedIds: [] as string[],
      clientFeedback: "",
      clientPhone: "",
      clientRespondedAt: null,
      viewCount: 0,
      status: "active",
      workflowStatus: "sent",
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await adminDb.doc(`proposals/${shortId}`).set(record);

    return NextResponse.json({
      id: shortId,
      path: `/de-xuat/${shortId}`,
      proposal: record,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message || "Dữ liệu không hợp lệ." },
        { status: 400 },
      );
    }
    console.error("POST /api/proposals error:", error);
    return NextResponse.json(
      { error: "Không thể tạo link đề xuất. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}
