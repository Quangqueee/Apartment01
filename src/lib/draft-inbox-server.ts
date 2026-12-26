import { NextRequest, NextResponse } from "next/server";
import {
  adminDb,
  adminStorage,
  adminStorageBucketName,
} from "@/firebase/admin-init";
import { authErrorResponse, requireAdmin } from "@/lib/server-auth";
import {
  DRAFT_INBOX_COLLECTION,
  extractStorageObjectPathFromUrl,
  isApartmentStoragePath,
  isDraftInboxStoragePath,
  type DraftInboxItem,
} from "@/lib/draft-inbox";
import { revalidateApartmentListings } from "@/lib/apartment-cache";
import {
  getRuntimeOverlaySnapshot,
  loadApartmentBaseSnapshotSingleflight,
  patchCachedApartments,
  removeBaseSnapshotRecordInPlace,
} from "@/lib/apartment-snapshot";
import { peekWarmDraftInboxItems } from "@/lib/draft-inbox-cache";
import { removeDuplicateCandidateFromCache } from "@/lib/duplicate-candidates-cache";

export interface DraftAdminActor {
  uid: string;
  role: "admin" | "director";
  displayName: string;
}

export async function requireDraftAdmin(
  request: NextRequest,
): Promise<{ actor: DraftAdminActor } | { error: NextResponse }> {
  try {
    const actor = await requireAdmin(
      request,
      "Chỉ Admin hoặc Giám đốc mới có quyền truy cập hộp thư nháp.",
    );
    return {
      actor: {
        uid: actor.uid,
        role: actor.role as "admin" | "director",
        displayName: actor.displayName || "Admin",
      },
    };
  } catch (error) {
    const authErr = authErrorResponse(error);
    if (authErr) return { error: authErr };
    throw error;
  }
}

/**
 * Lấy toàn bộ object path trong `apartments/draft-inbox/` đang được BẤT KỲ căn hộ nào
 * trong collection `apartments` tham chiếu — khóa cứng không bao giờ xóa nhầm ảnh căn đã đăng.
 */
export async function loadLiveApartmentDraftImagePaths(): Promise<Set<string>> {
  const snapshot = await loadApartmentBaseSnapshotSingleflight({
    reason: "draft_image_paths",
  });
  const overlayMap = getRuntimeOverlaySnapshot();
  const protectedPaths = new Set<string>();
  const collectUrls = (imgs: unknown) => {
    if (!Array.isArray(imgs)) return;
    for (const u of imgs) {
      const p = extractStorageObjectPathFromUrl(String(u || ""));
      if (p && isDraftInboxStoragePath(p)) {
        protectedPaths.add(p);
      }
    }
  };
  for (const record of snapshot.items) {
    const ov = overlayMap.get(record.id);
    if (ov?.deleted) continue;
    collectUrls(record.apt.imageUrls);
    if (ov?.aptPatch?.imageUrls) {
      collectUrls(ov.aptPatch.imageUrls);
    }
  }
  for (const ov of overlayMap.values()) {
    if (ov.deleted || !ov.aptPatch?.imageUrls) continue;
    collectUrls(ov.aptPatch.imageUrls);
  }
  return protectedPaths;
}

/**
 * Xóa an toàn các file ảnh nháp nằm trong `apartments/draft-inbox/`.
 * Bỏ qua mọi object path nằm trong `keepUrls` hoặc `protectedPaths` để không bao giờ xóa ảnh đã dùng cho căn đã đăng.
 */
export async function deleteDraftStorageObjects(
  storagePaths: string[] | undefined,
  keepUrls: string[] = [],
  allowAnyApartmentPath = false,
  protectedPaths?: ReadonlySet<string>,
): Promise<{ deleted: number; failed: number }> {
  const validator = allowAnyApartmentPath
    ? isApartmentStoragePath
    : isDraftInboxStoragePath;
  const candidates = Array.isArray(storagePaths)
    ? Array.from(new Set(storagePaths.filter(validator)))
    : [];
  if (candidates.length === 0) return { deleted: 0, failed: 0 };

  const keepPaths = new Set(
    keepUrls
      .map((url) => extractStorageObjectPathFromUrl(url))
      .filter((p): p is string => Boolean(p)),
  );

  const toDelete = candidates.filter(
    (objectPath) => !keepPaths.has(objectPath) && !protectedPaths?.has(objectPath),
  );
  if (toDelete.length === 0) return { deleted: 0, failed: 0 };

  const bucket = adminStorage.bucket(adminStorageBucketName);
  let deleted = 0;
  let failed = 0;

  await Promise.all(
    toDelete.map(async (objectPath) => {
      try {
        await bucket.file(objectPath).delete({ ignoreNotFound: true });
        deleted += 1;
      } catch (err) {
        console.error(`deleteDraftStorageObjects failed (${objectPath}):`, err);
        failed += 1;
      }
    }),
  );

  return { deleted, failed };
}

/**
 * Xóa hoàn toàn 1 bản nháp khỏi Firestore + Firebase Storage.
 * Nếu `deletePublishedApartment = true` và bản nháp đã đăng thành căn hộ live,
 * sẽ xóa cả document `apartments/{id}`, `landlordContacts/apartments~{id}` và toàn bộ ảnh của căn đó.
 */
export async function purgeDraftRecord(
  item: DraftInboxItem,
  options: {
    deletePublishedApartment?: boolean;
    protectedDraftPaths?: ReadonlySet<string>;
  } = {},
): Promise<{
  deletedImages: number;
  failedImages: number;
  deletedApartmentId?: string;
}> {
  const { deletePublishedApartment = false } = options;
  let deletedImages = 0;
  let failedImages = 0;
  let deletedApartmentId: string | undefined;

  const isPublished =
    item.reviewStatus === "published" && Boolean(item.publishedApartmentId);

  if (isPublished && deletePublishedApartment && item.publishedApartmentId) {
    const aptId = item.publishedApartmentId;
    const aptRef = adminDb.doc(`apartments/${aptId}`);
    const aptSnap = await aptRef.get();

    const pathsToRemove = new Set<string>(
      Array.isArray(item.storagePaths) ? item.storagePaths : [],
    );

    if (aptSnap.exists) {
      const aptData = aptSnap.data() || {};
      if (Array.isArray(aptData.imageUrls)) {
        for (const url of aptData.imageUrls) {
          const objPath = extractStorageObjectPathFromUrl(String(url || ""));
          if (objPath && isApartmentStoragePath(objPath)) {
            pathsToRemove.add(objPath);
          }
        }
      }
      await Promise.all([
        adminDb.doc(`apartments/${aptId}/private/contact`).delete().catch((err) => {
          console.warn(`purgeDraftRecord(${aptId}): failed to delete private/contact:`, err);
        }),
        adminDb.doc(`apartments/${aptId}/private/staff`).delete().catch((err) => {
          console.warn(`purgeDraftRecord(${aptId}): failed to delete private/staff:`, err);
        }),
      ]);
      await aptRef.delete();
      deletedApartmentId = aptId;
      removeDuplicateCandidateFromCache(aptId);
      removeBaseSnapshotRecordInPlace(aptId);
      await adminDb
        .doc(`landlordContacts/apartments~${aptId}`)
        .delete()
        .catch((err) => {
          console.warn(`purgeDraftRecord(${aptId}): failed to delete landlordContacts:`, err);
        });
      patchCachedApartments([{ id: aptId, deleted: true }], {
        reason: "purge_draft_record",
      });
      await revalidateApartmentListings(aptId, {
        scope: "public_listing",
        ramPatched: true,
      }).catch((err) => {
        console.warn(`purgeDraftRecord(${aptId}): revalidateApartmentListings failed:`, err);
      });
    }

    const res = await deleteDraftStorageObjects(
      Array.from(pathsToRemove),
      [],
      true,
    );
    deletedImages += res.deleted;
    failedImages += res.failed;
  } else if (!isPublished) {
    const pathsToRemove = new Set<string>(
      Array.isArray(item.storagePaths) ? item.storagePaths : [],
    );
    if (Array.isArray(item.apartment?.imageUrls)) {
      for (const url of item.apartment.imageUrls) {
        const objPath = extractStorageObjectPathFromUrl(String(url || ""));
        if (objPath && isDraftInboxStoragePath(objPath)) {
          pathsToRemove.add(objPath);
        }
      }
    }
    if (pathsToRemove.size > 0) {
      const protectedPaths =
        options.protectedDraftPaths ?? (await loadLiveApartmentDraftImagePaths());
      const res = await deleteDraftStorageObjects(
        Array.from(pathsToRemove),
        [],
        false,
        protectedPaths,
      );
      deletedImages += res.deleted;
      failedImages += res.failed;
    }
  }

  await adminDb.doc(`${DRAFT_INBOX_COLLECTION}/${item.id}`).delete();

  return { deletedImages, failedImages, deletedApartmentId };
}

export interface DraftStorageStats {
  bucketName: string;
  totalFiles: number;
  totalBytes: number;
  referencedFiles: number;
  referencedBytes: number;
  orphanFiles: number;
  orphanBytes: number;
  orphanPaths: string[];
}

export async function inspectDraftStorage(): Promise<DraftStorageStats> {
  const bucket = adminStorage.bucket(adminStorageBucketName);
  const warmDrafts = peekWarmDraftInboxItems();

  const [[files], liveDraftImagePaths, draftsSnap] = await Promise.all([
    bucket.getFiles({ prefix: "apartments/draft-inbox/" }),
    // Tái sử dụng BaseSnapshot + RuntimeOverlay sẵn có trong RAM server (0 Firestore reads khi warm)
    loadLiveApartmentDraftImagePaths(),
    warmDrafts && warmDrafts.isComplete
      ? Promise.resolve(null)
      : adminDb
          .collection(DRAFT_INBOX_COLLECTION)
          .select("storagePaths", "apartment.imageUrls")
          .get(),
  ]);

  const referenced = new Set<string>(liveDraftImagePaths);

  const collectDraftRefs = (data: {
    storagePaths?: unknown;
    apartment?: { imageUrls?: unknown };
  }) => {
    if (Array.isArray(data.storagePaths)) {
      for (const p of data.storagePaths) {
        if (typeof p === "string") referenced.add(p);
      }
    }
    const aptImgs = data.apartment?.imageUrls;
    if (Array.isArray(aptImgs)) {
      for (const u of aptImgs) {
        const p = extractStorageObjectPathFromUrl(String(u || ""));
        if (p) referenced.add(p);
      }
    }
  };

  if (warmDrafts && warmDrafts.isComplete) {
    for (const item of warmDrafts.items) {
      collectDraftRefs(item);
    }
  } else if (draftsSnap) {
    for (const doc of draftsSnap.docs) {
      collectDraftRefs((doc.data() || {}) as {
        storagePaths?: unknown;
        apartment?: { imageUrls?: unknown };
      });
    }
  }

  let totalBytes = 0;
  let referencedFiles = 0;
  let referencedBytes = 0;
  let orphanFiles = 0;
  let orphanBytes = 0;
  const orphanPaths: string[] = [];

  for (const file of files) {
    if (!isDraftInboxStoragePath(file.name) || file.name.endsWith("/")) continue;
    const size = Number(file.metadata?.size || 0);
    totalBytes += size;
    if (referenced.has(file.name)) {
      referencedFiles += 1;
      referencedBytes += size;
    } else {
      orphanFiles += 1;
      orphanBytes += size;
      orphanPaths.push(file.name);
    }
  }

  return {
    bucketName: bucket.name,
    totalFiles: referencedFiles + orphanFiles,
    totalBytes,
    referencedFiles,
    referencedBytes,
    orphanFiles,
    orphanBytes,
    orphanPaths,
  };
}
