"use client";

import { useState, useRef, useEffect } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";

const ImageLightbox = dynamic(() => import("@/components/image-lightbox"), {
  ssr: false,
});

type ApartmentImageGalleryProps = {
  imageUrls: string[];
  apartmentCode?: string;
  onLightboxChange?: (isOpen: boolean) => void;
  children?: React.ReactNode;
};

const TAP_MAX_MS = 400;
const TAP_MAX_MOVE = 12;

export default function ApartmentImageGallery({
  imageUrls,
  apartmentCode,
  onLightboxChange,
  children,
}: ApartmentImageGalleryProps) {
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

  if (!imageUrls || imageUrls.length === 0) return null;

  return (
    <>
      <div className="relative group overflow-hidden md:rounded-[2rem]">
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

        <div className="relative hidden md:grid grid-cols-4 grid-rows-2 gap-2 h-[480px]">
          {imageUrls.slice(0, 5).map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className={cn(
                "relative cursor-pointer overflow-hidden bg-gray-200 hover:brightness-90 transition-all duration-500",
                idx === 0 ? "col-span-2 row-span-2" : "col-span-1 row-span-1",
              )}
              onPointerDown={rememberGestureStart}
              onPointerMove={rememberGestureMove}
              onClick={() => handleGalleryActivate(idx)}
            >
              <Image
                src={url}
                alt={`Apartment photo ${idx + 1}`}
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
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 bg-black/45 px-4 text-center text-white backdrop-blur-[2px] pointer-events-none">
                  <span className="rounded-full border border-white/30 bg-black/35 px-4 py-1.5 text-sm font-semibold tracking-tight text-white shadow-sm">
                    Xem thêm {imageUrls.length - 5} ảnh
                  </span>
                </div>
              )}
            </div>
          ))}
        </div>

        {children}
      </div>

      {lightboxMounted && (
        <ImageLightbox
          images={imageUrls}
          selectedIndex={lightboxIndex}
          isOpen={lightboxOpen}
          onClose={() => setLightboxOpen(false)}
          apartmentCode={apartmentCode}
        />
      )}
    </>
  );
}
