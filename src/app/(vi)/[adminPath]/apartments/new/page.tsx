"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Inbox,
  Send,
  XCircle,
} from "lucide-react";
import ApartmentFormSkeleton from "@/components/apartment-form-skeleton";
import DuplicateWarningPanel from "@/components/duplicate-warning-panel";
import type { DuplicateMatchItem } from "@/lib/apartment-duplicate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { ADMIN_PATH } from "@/lib/constants";
import type { DraftInboxItem } from "@/lib/draft-inbox";
import {
  advancePendingDraftQueue,
  patchDraftInboxClientCacheItem,
  readCachedDraftDetail,
  writeCachedDraftDetail,
} from "@/lib/draft-inbox-client-cache";
import type { PartnerSyncCreateResult } from "@/lib/apartments-write-client";
import {
  getInventorySheetDisplayLabel,
  getSafeInventorySheetUrl,
} from "@/lib/inventory-sheet";
import { getPublicListingCode } from "@/lib/source-code";
import { copyTextNow } from "@/lib/web-share";

const ApartmentForm = dynamic(() => import("@/components/apartment-form"), {
  loading: () => <ApartmentFormSkeleton />,
});

function NewApartmentPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const draftId = (searchParams.get("draftId") || "").trim();
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const [draft, setDraft] = useState<DraftInboxItem | null>(null);
  const [loadingDraft, setLoadingDraft] = useState(Boolean(draftId));
  const [draftError, setDraftError] = useState<string | null>(null);
  const [showRawText, setShowRawText] = useState(false);
  const [navigatingNext, setNavigatingNext] = useState(false);

  useEffect(() => {
    if (!draftId) {
      setDraft(null);
      setDraftError(null);
      setLoadingDraft(false);
      return;
    }
    if (authLoading) return;
    if (!user) {
      setLoadingDraft(false);
      return;
    }

    // Chỉ dùng ngay bộ đệm trình duyệt nếu đã lưu bản chi tiết đầy đủ (có đủ ảnh, tin gốc & mô tả dài)
    const cachedDetail = readCachedDraftDetail(draftId);
    if (cachedDetail) {
      setDraft(cachedDetail);
      setDraftError(null);
      setLoadingDraft(false);
      return;
    }

    let cancelled = false;
    setLoadingDraft(true);
    setDraftError(null);

    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch(
          `/api/draft-inbox/${encodeURIComponent(draftId)}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Không thể tải bản nháp.");
        }
        const loadedItem = data.item as DraftInboxItem;
        writeCachedDraftDetail(loadedItem);
        if (!cancelled) {
          setDraft(loadedItem);
        }
      } catch (err) {
        if (!cancelled) {
          setDraft(null);
          setDraftError(
            err instanceof Error ? err.message : "Không thể tải bản nháp.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingDraft(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [draftId, user, authLoading]);

  const resolveNextDraftUrl = useCallback(
    async (currentDraftId: string, existingToken?: string): Promise<string> => {
      const queuedNextId = advancePendingDraftQueue(currentDraftId);
      if (queuedNextId) {
        return `/${ADMIN_PATH}/apartments/new?draftId=${encodeURIComponent(queuedNextId)}`;
      }
      if (user) {
        try {
          const authToken = existingToken || (await user.getIdToken());
          const nextRes = await fetch(
            `/api/draft-inbox?status=pending&limit=1&excludeId=${encodeURIComponent(currentDraftId)}`,
            {
              headers: { Authorization: `Bearer ${authToken}` },
            },
          );
          if (nextRes.ok) {
            const nextData = await nextRes.json();
            const nextItem = Array.isArray(nextData.items)
              ? nextData.items[0]
              : null;
            if (nextItem?.id) {
              return `/${ADMIN_PATH}/apartments/new?draftId=${encodeURIComponent(String(nextItem.id))}`;
            }
          }
        } catch {
          // Fallback về Hộp thư nháp
        }
      }
      toast({
        title: "Đã duyệt hết bản nháp chờ duyệt!",
        description: "Quay lại Hộp thư nháp để kiểm tra thêm.",
      });
      return `/${ADMIN_PATH}/drafts`;
    },
    [user, toast],
  );

  const handleDraftPublished = useCallback(
    async (created: {
      id: string;
      publicNumber?: number;
      partnerSync?: PartnerSyncCreateResult | null;
      imageUrls: string[];
      openNext?: boolean;
    }): Promise<string | void> => {
      if (!draft || !user) return;
      let token = "";
      try {
        token = await user.getIdToken();
        const res = await fetch(
          `/api/draft-inbox/${encodeURIComponent(draft.id)}`,
          {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: "mark_published",
              publishedApartmentId: created.id,
              publishedPublicNumber: created.publicNumber ?? null,
              partnerSyncStatus: created.partnerSync?.status || "",
              keptImageUrls: created.imageUrls,
            }),
          },
        );
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || "Không cập nhật được trạng thái nháp.");
        }
        patchDraftInboxClientCacheItem(draft.id, {
          reviewStatus: "published",
          publishedApartmentId: created.id,
          publishedPublicNumber: created.publicNumber ?? null,
          partnerSyncStatus: created.partnerSync?.status || "",
        });
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Căn hộ đã đăng, nhưng chưa đánh dấu xong bản nháp",
          description:
            err instanceof Error
              ? err.message
              : "Bạn có thể đánh dấu bỏ qua thủ công trong Hộp thư nháp.",
        });
      }

      if (!created.openNext) {
        advancePendingDraftQueue(draft.id);
        return;
      }

      return resolveNextDraftUrl(draft.id, token);
    },
    [draft, user, toast, resolveNextDraftUrl],
  );

  /** Hủy bỏ bản nháp đang mở (giữ nguyên trạng thái chờ duyệt) và nhảy thẳng sang nháp kế tiếp. */
  const handleCancelToNextDraft = useCallback(async () => {
    if (!draft || navigatingNext) return;
    setNavigatingNext(true);
    try {
      const nextUrl = await resolveNextDraftUrl(draft.id);
      router.push(nextUrl);
    } finally {
      setNavigatingNext(false);
    }
  }, [draft, navigatingNext, resolveNextDraftUrl, router]);

  /** Đánh dấu Bỏ qua bản nháp hiện tại (VD đã push/sửa SĐT căn cũ) rồi mở thẳng nháp kế tiếp. */
  const handleDismissAndNextDraft = useCallback(async () => {
    if (!draft || !user || navigatingNext) return;
    setNavigatingNext(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/draft-inbox/${encodeURIComponent(draft.id)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: "dismiss", reviewNotes: "" }),
        },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Không thể đánh dấu bỏ qua bản nháp.");
      }
      patchDraftInboxClientCacheItem(draft.id, { reviewStatus: "dismissed" });
      toast({
        title: "Đã bỏ qua bản nháp & chuyển sang căn tiếp theo",
        duration: 1600,
      });
      const nextUrl = await resolveNextDraftUrl(draft.id, token);
      router.push(nextUrl);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Không thể bỏ qua bản nháp",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setNavigatingNext(false);
    }
  }, [draft, user, navigatingNext, toast, resolveNextDraftUrl, router]);

  const initialToolDuplicates = useMemo<DuplicateMatchItem[]>(() => {
    if (!draft?.duplicateWarnings?.length) return [];
    return draft.duplicateWarnings
      .filter((w) => w.id && !w.id.startsWith("tp_"))
      .map((w) => ({
        id: w.id,
        title: w.title || "Căn hộ đã đăng",
        district: draft.apartment.district || "",
        sourceCode: w.sourceCode || undefined,
        publicNumber:
          typeof w.publicNumber === "number" ? w.publicNumber : undefined,
        price: Number(w.price) || 0,
        area: Number(w.area) || 0,
        roomType: w.roomType || undefined,
        landlordPhoneNumber: w.landlordPhoneNumber || undefined,
        confidence: w.confidence === "high" ? "high" : "medium",
        score: w.confidence === "high" ? 95 : 70,
        reasons: w.reason ? [w.reason] : ["Phát hiện nghi trùng khi đồng bộ"],
      }));
  }, [draft]);

  const handleCopyRaw = useCallback(async () => {
    if (!draft?.rawText) return;
    const ok = await copyTextNow(draft.rawText);
    toast({
      title: ok ? "Đã copy tin thô gốc" : "Không thể copy",
      variant: ok ? "default" : "destructive",
      duration: 1500,
    });
  }, [draft?.rawText, toast]);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            {draftId ? (
              <Inbox className="h-6 w-6 text-[#cda533]" />
            ) : (
              <Building2 className="h-6 w-6 text-[#cda533]" />
            )}
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">
              {draftId ? "Duyệt & đăng tin nháp" : "Thêm căn hộ mới"}
            </h1>
          </div>
          <p className="text-sm text-muted-foreground">
            {draftId
              ? "Kiểm tra lại thông số, chạy AI viết bài chuẩn SEO nếu cần, rồi bấm lưu để đăng lên web và tự động đồng bộ đối tác."
              : "Dán nhanh tin gốc để tự tách thông số & chi phí, tùy chỉnh Prompt AI viết bài chuẩn SEO, tải ảnh và lưu ngay số chủ nhà thật."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {draftId && (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/${ADMIN_PATH}/drafts`}>
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Hộp thư nháp
              </Link>
            </Button>
          )}
          <Button variant="outline" size="sm" asChild>
            <Link href={`/${ADMIN_PATH}/apartments`}>
              <Building2 className="mr-1.5 h-4 w-4" />
              Danh sách căn hộ
            </Link>
          </Button>
        </div>
      </div>

      {draftError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{draftError}</span>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/${ADMIN_PATH}/drafts`}>Quay lại Hộp thư nháp</Link>
          </Button>
        </div>
      )}

      {draft && (
        <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="border-amber-300 bg-white font-semibold text-amber-900"
              >
                Nguồn: TP Source (LDPlayer)
              </Badge>
              {draft.apartment.sourceCode && (
                <Badge
                  variant="outline"
                  className="border-gray-300 bg-white font-mono text-xs text-gray-800"
                >
                  {draft.apartment.sourceCode}
                </Badge>
              )}
              {draft.apartment.roomName && (
                <Badge
                  variant="outline"
                  className="border-gray-300 bg-white text-xs text-gray-800"
                >
                  P. {draft.apartment.roomName}
                </Badge>
              )}
              {draft.sourcePostedAt && (
                <span className="text-xs text-amber-800">
                  Đăng trên app: {draft.sourcePostedAt}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                <Send className="h-3 w-3" />
                Tự bắn đối tác khi xác nhận đăng
              </span>
              {(() => {
                const safeSheetUrl = getSafeInventorySheetUrl(
                  draft.apartment?.inventorySheetUrl,
                );
                if (!safeSheetUrl) return null;
                return (
                  <a
                    href={safeSheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-300 bg-white px-2.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-50"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                    Bảng hàng ({getInventorySheetDisplayLabel(safeSheetUrl)})
                    <ExternalLink className="h-3 w-3" />
                  </a>
                );
              })()}
              {draft.rawText && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 bg-white text-xs"
                    onClick={handleCopyRaw}
                  >
                    <Copy className="mr-1 h-3 w-3" />
                    Copy tin thô
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 bg-white text-xs"
                    onClick={() => setShowRawText((v) => !v)}
                  >
                    {showRawText ? (
                      <>
                        <ChevronUp className="mr-1 h-3 w-3" />
                        Ẩn tin gốc
                      </>
                    ) : (
                      <>
                        <ChevronDown className="mr-1 h-3 w-3" />
                        Xem tin gốc
                      </>
                    )}
                  </Button>
                </>
              )}
            </div>
          </div>

          {draft.reviewStatus === "published" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <div className="flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>
                  Bản nháp này đã được đăng trước đó
                  {draft.publishedPublicNumber
                    ? ` (${getPublicListingCode(
                        draft.publishedApartmentId || "",
                        draft.publishedPublicNumber,
                      )})`
                    : ""}
                  . Hãy cẩn thận tránh đăng trùng!
                </span>
              </div>
              {draft.publishedApartmentId && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 bg-white text-xs"
                  asChild
                >
                  <Link href={`/${ADMIN_PATH}/apartments/${draft.publishedApartmentId}/edit`}>
                    Mở căn đã đăng
                    <ExternalLink className="ml-1 h-3 w-3" />
                  </Link>
                </Button>
              )}
            </div>
          )}

          {(draft.skippedVideoCount > 0 ||
            draft.truncatedImageCount > 0 ||
            draft.uploadedImageCount === 0) && (
            <div className="flex flex-wrap gap-3 text-xs text-amber-900">
              {draft.uploadedImageCount === 0 && (
                <span className="inline-flex items-center gap-1 font-medium text-red-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Chưa có ảnh — hãy tải thêm ảnh trước khi lưu.
                </span>
              )}
              {draft.skippedVideoCount > 0 && (
                <span>
                  • Đã bỏ qua {draft.skippedVideoCount} video (form chỉ nhận ảnh).
                </span>
              )}
              {draft.truncatedImageCount > 0 && (
                <span>
                  • Đã giữ 20 ảnh đầu, lược bớt {draft.truncatedImageCount} ảnh vượt giới hạn.
                </span>
              )}
            </div>
          )}

          {showRawText && draft.rawText && (
            <pre className="max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border border-amber-200 bg-white p-3 font-sans text-xs leading-relaxed text-gray-800">
              {draft.rawText}
            </pre>
          )}
        </div>
      )}

      {draft && draft.reviewStatus !== "published" && (
        <DuplicateWarningPanel
          key={`dup-${draft.id}`}
          title={draft.apartment.title}
          address={draft.apartment.address}
          district={draft.apartment.district}
          sourceCode={draft.apartment.sourceCode}
          roomType={draft.apartment.roomType}
          category={draft.apartment.category}
          price={draft.apartment.price}
          area={draft.apartment.area}
          landlordPhoneNumber={draft.apartment.landlordPhoneNumber}
          candidateImages={draft.apartment.imageUrls}
          candidateDetails={draft.apartment.details || draft.rawText}
          candidateRoomName={draft.apartment.roomName}
          candidatePostedAt={draft.sourcePostedAt}
          candidateLabel="Tin nháp TP Source"
          candidateMeta={{
            commission: draft.apartment.commission,
            electricityFee: draft.apartment.electricityFee,
            waterFee: draft.apartment.waterFee,
            internetFee: draft.apartment.internetFee,
            serviceFees: draft.apartment.serviceFees,
            deposit: draft.apartment.deposit,
            minimumLease: draft.apartment.minimumLease,
          }}
          onDismissDraftAndNext={
            draft.reviewStatus === "pending"
              ? () => void handleDismissAndNextDraft()
              : undefined
          }
          initialMatches={initialToolDuplicates}
          debounceMs={150}
          showStatusBar
          headerExtra={
            <>
              <button
                type="button"
                disabled={navigatingNext}
                onClick={() => void handleDismissAndNextDraft()}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-600 hover:text-white disabled:opacity-60"
                title="Đánh dấu bỏ qua bản nháp này và mở thẳng bản nháp kế tiếp"
              >
                <XCircle className="h-3 w-3" />
                Bỏ qua nháp &amp; Mở tiếp
              </button>
              <button
                type="button"
                disabled={navigatingNext}
                onClick={() => void handleCancelToNextDraft()}
                className="inline-flex h-7 items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-900 hover:text-white disabled:opacity-60"
                title="Giữ nguyên bản nháp ở trạng thái chờ duyệt và chuyển sang bản nháp kế tiếp"
              >
                Để sau → Tiếp
                <ArrowRight className="h-3 w-3" />
              </button>
            </>
          }
        />
      )}

      {loadingDraft ? (
        <ApartmentFormSkeleton />
      ) : (
        <ApartmentForm
          key={draft?.id || "new-apartment"}
          initialDraft={draft?.apartment || null}
          showPublishAndNext={Boolean(draft)}
          onAdminCreated={draft ? handleDraftPublished : undefined}
          onCancel={draft ? handleCancelToNextDraft : undefined}
          cancelLabel={draft ? "Hủy bỏ → Nháp tiếp theo" : undefined}
          onDismissAndNext={
            draft && draft.reviewStatus === "pending"
              ? handleDismissAndNextDraft
              : undefined
          }
          cancelBusy={navigatingNext}
          redirectAfterCreate={draft ? `/${ADMIN_PATH}/drafts` : undefined}
        />
      )}
    </div>
  );
}

export default function NewApartmentPage() {
  return (
    <Suspense fallback={<ApartmentFormSkeleton />}>
      <NewApartmentPageContent />
    </Suspense>
  );
}
