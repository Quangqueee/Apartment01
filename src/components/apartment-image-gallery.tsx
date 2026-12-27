"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";
import { Images, Video, LayoutTemplate } from "lucide-react";
import { useLocaleCurrency } from "@/context/locale-currency-context";

const loadImageLightboxModule = () => import("@/components/image-lightbox");

let lightboxPreloadPromise: Promise<unknown> | null = null;
function preloadImageLightboxChunk(): void {
  if (typeof window === "undefined") return;
  if (!lightboxPreloadPromise) {
    lightboxPreloadPromise = loadImageLightboxModule().catch(() => {
      lightboxPreloadPromise = null;
    });
  }
}

const ImageLightbox = dynamic(loadImageLightboxModule, {
  ssr: false,
});

type ApartmentImageGalleryProps = {
  imageUrls: string[];
  apartmentCode?: string;
  videoUrl?: string;
  floorPlanUrl?: string;
  onLightboxChange?: (isOpen: boolean) => void;
  onRequestBulkDownload?: () => void;
  children?: React.ReactNode;
};

const TAP_MAX_MS = 400;
const TAP_MAX_MOVE = 12;

export function clampGalleryIndex(index: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const normalized = Number.isFinite(index) ? Math.trunc(index) : 0;
  return Math.min(total - 1, Math.max(0, normalized));
}

/**
 * Computes the up-to-5 photo indices shown in the Desktop bento grid.
 * - When the user is viewing one of the first 5 photos (`activeIndex < 5`),
 *   keeps the original `[0, 1, 2, 3, 4]` order stable (and highlights the active tile).
 * - When the user closes the Lightbox on photo >= 5 (beyond the initial 5 tiles),
 *   places that already-cached photo in the main 2x2 hero slot so the gallery
 *   reflects the exact photo just viewed without downloading extra images.
 */
export function computeDesktopPreviewIndices(
  total: number,
  activeIndex: number,
): number[] {
  const count = Math.min(5, Math.max(0, total));
  if (count === 0) return [];
  const safeActive = clampGalleryIndex(activeIndex, total);
  if (safeActive < count) {
    return Array.from({ length: count }, (_, idx) => idx);
  }
  const slots: number[] = [safeActive];
  for (let i = 0; i < total && slots.length < count; i += 1) {
    if (i !== safeActive) slots.push(i);
  }
  return slots;
}

export default function ApartmentImageGallery({
  imageUrls,
  apartmentCode,
  videoUrl,
  floorPlanUrl,
  onLightboxChange,
  onRequestBulkDownload,
  children,
}: ApartmentImageGalleryProps) {
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";
  const [activeMediaTab, setActiveMediaTab] = useState<
    "photos" | "video" | "floorplan"
  >("photos");
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxMounted, setLightboxMounted] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [mobileIndex, setMobileIndex] = useState(0);
  const [hasSyncedFromLightbox, setHasSyncedFromLightbox] = useState(false);
  const [hasLoadedAnyImage, setHasLoadedAnyImage] = useState(false);
  const firstMobileImgRef = useRef<HTMLImageElement | null>(null);
  const mobileScrollerRef = useRef<HTMLDivElement>(null);
  const syncedIndexRef = useRef(0);
  const isProgrammaticScrollRef = useRef(false);
  const programmaticScrollRafRef = useRef<number | null>(null);

  const markImageLoaded = useCallback(() => {
    setHasLoadedAnyImage(true);
  }, []);

  const imageUrlsKey = Array.isArray(imageUrls) ? imageUrls.join("|") : "";
  const totalImages = Array.isArray(imageUrls) ? imageUrls.length : 0;

  // Idle-preload the lightweight Lightbox JS chunk after initial render (0 image bandwidth)
  useEffect(() => {
    if (totalImages === 0 || typeof window === "undefined") return;
    const win = window as Window & {
      requestIdleCallback?: (
        cb: () => void,
        opts?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(() => preloadImageLightboxChunk(), {
        timeout: 1500,
      });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => preloadImageLightboxChunk(), 900);
    return () => window.clearTimeout(timer);
  }, [totalImages]);

  useEffect(() => {
    return () => {
      if (programmaticScrollRafRef.current !== null) {
        cancelAnimationFrame(programmaticScrollRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const cached = Boolean(
      firstMobileImgRef.current &&
        firstMobileImgRef.current.complete &&
        firstMobileImgRef.current.naturalWidth > 0,
    );
    setHasLoadedAnyImage(cached);
    setMobileIndex(0);
    setLightboxIndex(0);
    setHasSyncedFromLightbox(false);
    syncedIndexRef.current = 0;
    if (mobileScrollerRef.current) {
      mobileScrollerRef.current.scrollLeft = 0;
    }
  }, [imageUrlsKey]);

  const touchActiveRef = useRef(false);
  const gestureRef = useRef({
    x: 0,
    y: 0,
    t: 0,
    moved: false,
    pointerType: "mouse",
    scrollLeft: 0,
  });

  useEffect(() => {
    if (onLightboxChange) onLightboxChange(lightboxOpen);
  }, [lightboxOpen, onLightboxChange]);

  const alignMobileScrollerToIndex = useCallback((targetIndex: number) => {
    const scroller = mobileScrollerRef.current;
    if (!scroller) return;
    const width = scroller.clientWidth;
    if (width <= 0) return;
    const targetLeft = targetIndex * width;
    if (Math.abs(scroller.scrollLeft - targetLeft) <= 1) return;

    isProgrammaticScrollRef.current = true;
    scroller.style.scrollSnapType = "none";
    scroller.scrollLeft = targetLeft;
    if (programmaticScrollRafRef.current !== null) {
      cancelAnimationFrame(programmaticScrollRafRef.current);
    }
    programmaticScrollRafRef.current = requestAnimationFrame(() => {
      programmaticScrollRafRef.current = null;
      if (mobileScrollerRef.current) {
        mobileScrollerRef.current.style.scrollSnapType = "";
      }
      isProgrammaticScrollRef.current = false;
    });
  }, []);

  const syncGalleryToIndex = useCallback(
    (rawIndex: number) => {
      const clamped = clampGalleryIndex(rawIndex, totalImages);
      syncedIndexRef.current = clamped;
      setLightboxIndex(clamped);
      setMobileIndex(clamped);
      setHasSyncedFromLightbox(true);
      alignMobileScrollerToIndex(clamped);
    },
    [totalImages, alignMobileScrollerToIndex],
  );

  const openLightbox = (index: number) => {
    preloadImageLightboxChunk();
    const clamped = clampGalleryIndex(index, totalImages);
    syncedIndexRef.current = clamped;
    setLightboxMounted(true);
    setLightboxIndex(clamped);
    setLightboxOpen(true);
  };

  const handleCloseLightbox = useCallback(() => {
    setLightboxOpen(false);
    const finalIndex = clampGalleryIndex(syncedIndexRef.current, totalImages);
    setMobileIndex(finalIndex);
    setLightboxIndex(finalIndex);
    alignMobileScrollerToIndex(finalIndex);
    // Re-check once on next frame in case mobile browser chrome resized during dialog close
    if (typeof window !== "undefined") {
      requestAnimationFrame(() => {
        alignMobileScrollerToIndex(finalIndex);
      });
    }
  }, [totalImages, alignMobileScrollerToIndex]);

  const rememberGestureStart = (event: React.PointerEvent) => {
    preloadImageLightboxChunk();
    touchActiveRef.current = true;
    gestureRef.current = {
      x: event.clientX,
      y: event.clientY,
      t: Date.now(),
      moved: false,
      pointerType: event.pointerType,
      scrollLeft: mobileScrollerRef.current?.scrollLeft ?? 0,
    };
  };

  const rememberGestureMove = (event: React.PointerEvent) => {
    if (
      Math.hypot(
        event.clientX - gestureRef.current.x,
        event.clientY - gestureRef.current.y,
      ) > TAP_MAX_MOVE
    ) {
      gestureRef.current.moved = true;
    }
  };

  const endGesture = () => {
    touchActiveRef.current = false;
  };

  const shouldOpenLightbox = () => {
    const { moved, t, pointerType, scrollLeft } = gestureRef.current;
    const currentScroll = mobileScrollerRef.current?.scrollLeft ?? scrollLeft;
    if (moved || Math.abs(currentScroll - scrollLeft) > 10) return false;
    if (pointerType === "touch" && Date.now() - t > TAP_MAX_MS) return false;
    return true;
  };

  const handleGalleryActivate = (index: number) => {
    if (!shouldOpenLightbox()) return;
    openLightbox(index);
  };

  const handleMobileScroll = () => {
    if (isProgrammaticScrollRef.current) return;
    const scroller = mobileScrollerRef.current;
    if (!scroller?.clientWidth) return;
    const nextIdx = clampGalleryIndex(
      Math.round(scroller.scrollLeft / scroller.clientWidth),
      totalImages,
    );
    syncedIndexRef.current = nextIdx;
    setMobileIndex(nextIdx);
    if (touchActiveRef.current) gestureRef.current.moved = true;
  };

  const hasExtraMedia = Boolean(videoUrl?.trim() || floorPlanUrl?.trim());

  if (!imageUrls || imageUrls.length === 0) return null;

  const desktopIndices = computeDesktopPreviewIndices(
    imageUrls.length,
    lightboxIndex,
  );

  return (
    <>
      <div className="space-y-3">
        {hasExtraMedia && (
          <div className="flex flex-wrap items-center gap-2 px-4 md:px-0">
            <button
              type="button"
              onClick={() => setActiveMediaTab("photos")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                activeMediaTab === "photos"
                  ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                  : "border-stone-200 bg-white text-stone-700 hover:border-[#CDA533]",
              )}
            >
              <Images className="h-3.5 w-3.5" />
              {isEn
                ? `Photos (${imageUrls.length})`
                : `Ảnh thực tế (${imageUrls.length})`}
            </button>
            {videoUrl?.trim() && (
              <button
                type="button"
                onClick={() => setActiveMediaTab("video")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                  activeMediaTab === "video"
                    ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                    : "border-stone-200 bg-white text-stone-700 hover:border-[#CDA533]",
                )}
              >
                <Video className="h-3.5 w-3.5" />
                {isEn ? "Video" : "Video thực tế"}
              </button>
            )}
            {floorPlanUrl?.trim() && (
              <button
                type="button"
                onClick={() => setActiveMediaTab("floorplan")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
                  activeMediaTab === "floorplan"
                    ? "border-[#2D4A3E] bg-[#2D4A3E] text-white"
                    : "border-stone-200 bg-white text-stone-700 hover:border-[#CDA533]",
                )}
              >
                <LayoutTemplate className="h-3.5 w-3.5" />
                {isEn ? "Floor plan" : "Mặt bằng"}
              </button>
            )}
          </div>
        )}

        {activeMediaTab === "video" && videoUrl?.trim() ? (
          <div className="relative aspect-video w-full overflow-hidden bg-black md:rounded-3xl">
            <video
              src={videoUrl}
              controls
              playsInline
              className="h-full w-full object-contain"
            />
          </div>
        ) : activeMediaTab === "floorplan" && floorPlanUrl?.trim() ? (
          <div className="relative aspect-[16/10] w-full overflow-hidden border border-stone-200 bg-[#F7F8F5] md:rounded-3xl">
            <img
              src={floorPlanUrl}
              alt="Mặt bằng thiết kế căn hộ"
              className="h-full w-full object-contain"
            />
          </div>
        ) : (
          <div className="relative group overflow-hidden md:rounded-3xl">
            <div className="relative md:hidden">
              {!hasLoadedAnyImage && (
                <div
                  aria-hidden="true"
                  className="img-shimmer pointer-events-none absolute inset-0 z-[1]"
                />
              )}
              <div
                ref={mobileScrollerRef}
                onScroll={handleMobileScroll}
                className="flex w-full aspect-[4/3] overflow-x-auto overscroll-x-contain snap-x snap-mandatory [touch-action:pan-x_pan-y] bg-gray-200 [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
              >
                {imageUrls.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="relative aspect-[4/3] w-full shrink-0 grow-0 basis-full snap-center snap-always bg-gray-200"
                    onPointerDown={rememberGestureStart}
                    onPointerMove={rememberGestureMove}
                    onPointerUp={endGesture}
                    onPointerCancel={endGesture}
                    onClick={() => handleGalleryActivate(idx)}
                  >
                    <img
                      ref={idx === 0 ? firstMobileImgRef : undefined}
                      src={url}
                      alt={`View ${idx + 1}`}
                      loading={idx === 0 || idx === mobileIndex ? "eager" : "lazy"}
                      fetchPriority={idx === 0 ? "high" : "low"}
                      decoding="async"
                      onLoad={markImageLoaded}
                      onError={markImageLoaded}
                      className="absolute inset-0 h-full w-full object-cover [-webkit-touch-callout:default]"
                      style={{ WebkitTouchCallout: "default" }}
                    />
                  </div>
                ))}
              </div>
              <div className="absolute bottom-4 right-4 bg-black/65 text-white text-xs px-3 py-1 rounded-full font-medium pointer-events-none z-10 tabular-nums">
                {mobileIndex + 1} / {imageUrls.length}
              </div>
            </div>

            <div className="relative hidden md:grid grid-cols-4 grid-rows-2 gap-2 aspect-[16/7] max-h-[480px] w-full">
              {desktopIndices.map((origIdx, slotIdx) => {
                const url = imageUrls[origIdx];
                const isActiveTile =
                  hasSyncedFromLightbox && origIdx === lightboxIndex;
                return (
                  <div
                    key={`${url}-${origIdx}`}
                    className={cn(
                      "relative cursor-pointer overflow-hidden bg-gray-200 hover:brightness-95 transition-all duration-300",
                      slotIdx === 0
                        ? "col-span-2 row-span-2"
                        : "col-span-1 row-span-1",
                      isActiveTile &&
                        "ring-2 ring-inset ring-[#CDA533]",
                    )}
                    onMouseEnter={preloadImageLightboxChunk}
                    onPointerDown={rememberGestureStart}
                    onPointerMove={rememberGestureMove}
                    onClick={() => handleGalleryActivate(origIdx)}
                  >
                    <Image
                      src={url}
                      alt={
                        isEn
                          ? `Apartment photo ${origIdx + 1}`
                          : `Ảnh căn hộ ${origIdx + 1}`
                      }
                      fill
                      sizes={
                        slotIdx === 0 ? "(max-width: 1024px) 100vw, 50vw" : "25vw"
                      }
                      quality={60}
                      priority={slotIdx === 0 && origIdx === 0}
                      fetchPriority={slotIdx === 0 && origIdx === 0 ? "high" : undefined}
                      loading={slotIdx === 0 ? "eager" : "lazy"}
                      onLoad={markImageLoaded}
                      onError={markImageLoaded}
                      className="object-cover [-webkit-touch-callout:default]"
                      style={{ WebkitTouchCallout: "default" }}
                    />
                    {isActiveTile && (
                      <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-full bg-black/70 px-2.5 py-1 text-xs font-semibold text-white tabular-nums">
                        {origIdx + 1} / {imageUrls.length}
                      </div>
                    )}
                    {slotIdx === 4 && imageUrls.length > 5 && (
                      <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 bg-[#182922]/55 px-4 text-center text-white backdrop-blur-[2px] pointer-events-none">
                        <span className="rounded-full border border-[#CDA533]/60 bg-[#182922]/80 px-4 py-1.5 text-sm font-semibold tracking-tight text-white shadow-sm">
                          {isEn
                            ? `View ${imageUrls.length - 5} more photos`
                            : `Xem thêm ${imageUrls.length - 5} ảnh`}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {children}
          </div>
        )}
      </div>

      {lightboxMounted && (
        <ImageLightbox
          images={imageUrls}
          selectedIndex={lightboxIndex}
          isOpen={lightboxOpen}
          onIndexChange={syncGalleryToIndex}
          onClose={handleCloseLightbox}
          apartmentCode={apartmentCode}
          onRequestBulkDownload={onRequestBulkDownload}
        />
      )}
    </>
  );
}
