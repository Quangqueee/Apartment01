import { NextRequest, NextResponse } from "next/server";
import {
  deleteDraftStorageObjects,
  inspectDraftStorage,
  requireDraftAdmin,
} from "@/lib/draft-inbox-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const response = await handleGET(request);
  if (response?.headers && typeof response.headers.set === "function") {
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("Vary", "Authorization");
  }
  return response;
}

async function handleGET(request: NextRequest) {
  try {
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const stats = await inspectDraftStorage();
    return NextResponse.json({
      bucketName: stats.bucketName,
      totalFiles: stats.totalFiles,
      totalBytes: stats.totalBytes,
      referencedFiles: stats.referencedFiles,
      referencedBytes: stats.referencedBytes,
      orphanFiles: stats.orphanFiles,
      orphanBytes: stats.orphanBytes,
    });
  } catch (error) {
    console.error("GET /api/draft-inbox/storage-stats error:", error);
    return NextResponse.json(
      { error: "Không thể kiểm tra dung lượng Storage." },
      { status: 500 },
    );
  }
}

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
    const auth = await requireDraftAdmin(request);
    if ("error" in auth) return auth.error;

    const stats = await inspectDraftStorage();
    if (stats.orphanPaths.length === 0) {
      return NextResponse.json({
        ok: true,
        deletedFiles: 0,
        freedBytes: 0,
        failedFiles: 0,
      });
    }

    const res = await deleteDraftStorageObjects(stats.orphanPaths, [], false);
    return NextResponse.json({
      ok: true,
      deletedFiles: res.deleted,
      freedBytes: stats.orphanBytes,
      failedFiles: res.failed,
    });
  } catch (error) {
    console.error("POST /api/draft-inbox/storage-stats error:", error);
    return NextResponse.json(
      { error: "Không thể dọn ảnh mồ côi trên Storage." },
      { status: 500 },
    );
  }
}
