"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";

const ImageLightbox = dynamic(() => import("@/components/image-lightbox"), {
  ssr: false,
});

import { Images, Video, LayoutTemplate } from "lucide-react";
import { useLocaleCurrency } from "@/context/locale-currency-context";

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
  const [activeMediaTab, setActiveMediaTab] = useState<"photos" | "video" | "floorplan">("photos");
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxMounted, setLightboxMounted] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [mobileIndex, setMobileIndex] = useState(0);
  const [hasLoadedAnyImage, setHasLoadedAnyImage] = useState(false);
  const [readyIndexes, setReadyIndexes] = useState<Set<number>>(() => new Set());
  const firstMobileImgRef = useRef<HTMLImageElement | null>(null);
  const mobileScrollerRef = useRef<HTMLDivElement>(null);

  const markImageLoaded = (idx: number) => {
    setHasLoadedAnyImage(true);
    setReadyIndexes((prev) => {
      if (prev.has(idx)) return prev;
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  };

  const imageUrlsKey = Array.isArray(imageUrls) ? imageUrls.join("|") : "";
  useEffect(() => {
    const cached = Boolean(
      firstMobileImgRef.current &&
        firstMobileImgRef.current.complete &&
        firstMobileImgRef.current.naturalWidth > 0,
    );
    setHasLoadedAnyImage(cached);
    setReadyIndexes(cached ? new Set([0]) : new Set());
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

  const openLightbox = (index: number) => {
    setLightboxMounted(true);
    setLightboxIndex(index);
    setLightboxOpen(true);
  };

  const rememberGestureStart = (event: React.PointerEvent) => {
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
    const scroller = mobileScrollerRef.current;
    if (!scroller?.clientWidth) return;
    setMobileIndex(Math.round(scroller.scrollLeft / scroller.clientWidth));
    if (touchActiveRef.current) gestureRef.current.moved = true;
  };

  const hasExtraMedia = Boolean(videoUrl?.trim() || floorPlanUrl?.trim());

  if (!imageUrls || imageUrls.length === 0) return null;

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
              {isEn ? `Photos (${imageUrls.length})` : `Ảnh thực tế (${imageUrls.length})`}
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
            className="flex w-full aspect-[4/3] overflow-x-auto snap-x snap-mandatory bg-gray-200 [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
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
                  loading={idx === 0 ? "eager" : "lazy"}
                  fetchPriority={idx === 0 ? "high" : "low"}
                  decoding="async"
                  onLoad={() => markImageLoaded(idx)}
                  onError={() => markImageLoaded(idx)}
                  className="absolute inset-0 h-full w-full object-cover [-webkit-touch-callout:default]"
                  style={{ WebkitTouchCallout: "default" }}
                />
              </div>
            ))}
          </div>
          <div className="absolute bottom-4 right-4 bg-black/60 text-white text-xs px-3 py-1 rounded-full font-medium backdrop-blur-sm pointer-events-none z-10">
            {mobileIndex + 1} / {imageUrls.length}
          </div>
        </div>

        <div className="relative hidden md:grid grid-cols-4 grid-rows-2 gap-2 aspect-[16/7] max-h-[480px] w-full">
          {imageUrls.slice(0, 5).map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className={cn(
                "relative cursor-pointer overflow-hidden bg-gray-200 hover:brightness-95 transition-all duration-300",
                idx === 0 ? "col-span-2 row-span-2" : "col-span-1 row-span-1",
              )}
              onPointerDown={rememberGestureStart}
              onPointerMove={rememberGestureMove}
              onClick={() => handleGalleryActivate(idx)}
            >
              <Image
                src={url}
                alt={isEn ? `Apartment photo ${idx + 1}` : `Ảnh căn hộ ${idx + 1}`}
                fill
                sizes={idx === 0 ? "(max-width: 1024px) 100vw, 50vw" : "25vw"}
                quality={60}
                priority={idx === 0}
                fetchPriority={idx === 0 ? "high" : undefined}
                loading={idx === 0 ? "eager" : "lazy"}
                onLoad={() => markImageLoaded(idx)}
                onError={() => markImageLoaded(idx)}
                className="object-cover [-webkit-touch-callout:default]"
                style={{ WebkitTouchCallout: "default" }}
              />
              {idx === 4 && imageUrls.length > 5 && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 bg-[#182922]/55 px-4 text-center text-white backdrop-blur-[2px] pointer-events-none">
                  <span className="rounded-full border border-[#CDA533]/60 bg-[#182922]/80 px-4 py-1.5 text-sm font-semibold tracking-tight text-white shadow-sm">
                    {isEn
                      ? `View ${imageUrls.length - 5} more photos`
                      : `Xem thêm ${imageUrls.length - 5} ảnh`}
                  </span>
                </div>
              )}
            </div>
          ))}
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
          onClose={() => setLightboxOpen(false)}
          apartmentCode={apartmentCode}
          onRequestBulkDownload={onRequestBulkDownload}
        />
      )}
    </>
  );
}
