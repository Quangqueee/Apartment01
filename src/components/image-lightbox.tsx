"use client";

import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  CarouselApi,
} from "@/components/ui/carousel";
import dynamic from "next/dynamic";
import { Download, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from "@/context/auth-context";
import { hasCtvAccess } from "@/lib/rbac";
import { requestPwaViewportReset } from "@/components/pwa-zoom-guard";
import { cn } from "@/lib/utils";

const BulkImageDownloadDialog = dynamic(
  () => import("@/components/bulk-image-download-dialog"),
  { ssr: false },
);

type ImageLightboxProps = {
  images: string[];
  selectedIndex: number;
  onClose: () => void;
  isOpen: boolean;
  apartmentCode?: string;
  onRequestBulkDownload?: () => void;
};

const LIGHTBOX_MIN_SCALE = 1;
const LIGHTBOX_MAX_SCALE = 4;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function pointerDistance(
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointerMidpoint(
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function stageCenter(stage: HTMLElement) {
  const rect = stage.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function translateForZoom(
  nextScale: number,
  currentScale: number,
  currentTranslate: { x: number; y: number },
  focus: { x: number; y: number },
  stage: HTMLElement,
) {
  const center = stageCenter(stage);
  const ratio = nextScale / Math.max(currentScale, 0.001);
  const px = focus.x - center.x;
  const py = focus.y - center.y;
  return {
    x: px - ratio * (px - currentTranslate.x),
    y: py - ratio * (py - currentTranslate.y),
  };
}

function clampTranslate(
  nextScale: number,
  nextTranslate: { x: number; y: number },
  stage: HTMLElement,
) {
  if (nextScale <= 1.01) return { x: 0, y: 0 };
  const image = stage.querySelector("img");
  const maxX = Math.max(
    0,
    ((image?.clientWidth ?? stage.clientWidth) * nextScale - stage.clientWidth) /
      2,
  );
  const maxY = Math.max(
    0,
    ((image?.clientHeight ?? stage.clientHeight) * nextScale -
      stage.clientHeight) /
      2,
  );
  return {
    x: clamp(nextTranslate.x, -maxX, maxX),
    y: clamp(nextTranslate.y, -maxY, maxY),
  };
}

function LightboxZoomImage({
  src,
  alt,
  active,
  onZoomChange,
}: {
  src: string;
  alt: string;
  active: boolean;
  onZoomChange?: (zoomed: boolean) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{
    distance: number;
    scale: number;
    translate: { x: number; y: number };
    mid: { x: number; y: number };
  } | null>(null);
  const panRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(
    null,
  );
  const lastTapRef = useRef(0);
  const startPointRef = useRef({ x: 0, y: 0 });
  const movedRef = useRef(false);
  const pinchedRef = useRef(false);
  const scaleRef = useRef(1);
  const translateRef = useRef({ x: 0, y: 0 });
  const lastZoomedRef = useRef(false);
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState({ x: 0, y: 0 });
  const [gesturing, setGesturing] = useState(false);

  const applyTransform = useCallback(
    (nextScale: number, nextTranslate: { x: number; y: number }) => {
      const normalizedScale = clamp(
        nextScale,
        LIGHTBOX_MIN_SCALE,
        LIGHTBOX_MAX_SCALE,
      );
      const snappedScale = normalizedScale <= 1.01 ? 1 : normalizedScale;
      const stage = stageRef.current;
      const normalizedTranslate =
        snappedScale <= 1
          ? { x: 0, y: 0 }
          : stage
            ? clampTranslate(snappedScale, nextTranslate, stage)
            : nextTranslate;
      scaleRef.current = snappedScale;
      translateRef.current = normalizedTranslate;
      setScale(snappedScale);
      setTranslate(normalizedTranslate);
      const zoomed = snappedScale > 1.01;
      if (lastZoomedRef.current !== zoomed) {
        lastZoomedRef.current = zoomed;
        onZoomChangeRef.current?.(zoomed);
      }
    },
    [],
  );

  const zoomAtClientPoint = useCallback(
    (nextScale: number, clientX: number, clientY: number) => {
      const stage = stageRef.current;
      if (!stage) {
        applyTransform(nextScale, { x: 0, y: 0 });
        return;
      }
      applyTransform(
        nextScale,
        translateForZoom(
          nextScale,
          scaleRef.current,
          translateRef.current,
          { x: clientX, y: clientY },
          stage,
        ),
      );
    },
    [applyTransform],
  );

  useEffect(() => {
    if (active) return;
    applyTransform(1, { x: 0, y: 0 });
    pointersRef.current.clear();
    pinchRef.current = null;
    panRef.current = null;
    pinchedRef.current = false;
    setGesturing(false);
  }, [active, src, applyTransform]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const onTouchMove = (event: TouchEvent) => {
      if (pointersRef.current.size >= 2 || scaleRef.current > 1.01) {
        event.preventDefault();
      }
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const next = scaleRef.current * (event.deltaY < 0 ? 1.08 : 0.92);
      zoomAtClientPoint(next, event.clientX, event.clientY);
    };

    stage.addEventListener("touchmove", onTouchMove, { passive: false });
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stage.removeEventListener("touchmove", onTouchMove);
      stage.removeEventListener("wheel", onWheel);
    };
  }, [zoomAtClientPoint]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    startPointRef.current = { x: event.clientX, y: event.clientY };
    movedRef.current = false;

    if (pointersRef.current.size >= 2) {
      pinchedRef.current = true;
      setGesturing(true);
      const [first, second] = [...pointersRef.current.values()];
      pinchRef.current = {
        distance: pointerDistance(first, second),
        scale: scaleRef.current,
        translate: { ...translateRef.current },
        mid: pointerMidpoint(first, second),
      };
      panRef.current = null;
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

    if (scaleRef.current > 1.01) {
      panRef.current = {
        x: event.clientX,
        y: event.clientY,
        tx: translateRef.current.x,
        ty: translateRef.current.y,
      };
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });

    if (
      Math.hypot(
        event.clientX - startPointRef.current.x,
        event.clientY - startPointRef.current.y,
      ) > 12
    ) {
      movedRef.current = true;
      if (scaleRef.current > 1.01 && panRef.current) {
        setGesturing(true);
        event.currentTarget.setPointerCapture(event.pointerId);
      }
    }

    if (pointersRef.current.size >= 2 && pinchRef.current) {
      const [first, second] = [...pointersRef.current.values()];
      const distance = pointerDistance(first, second);
      if (pinchRef.current.distance <= 0) return;
      const nextScale =
        pinchRef.current.scale * (distance / pinchRef.current.distance);
      const stage = stageRef.current;
      const mid = pointerMidpoint(first, second);
      if (!stage) {
        applyTransform(nextScale, translateRef.current);
        return;
      }
      const center = stageCenter(stage);
      const ratio = nextScale / Math.max(pinchRef.current.scale, 0.001);
      applyTransform(nextScale, {
        x:
          mid.x -
          center.x -
          ratio *
            (pinchRef.current.mid.x - center.x - pinchRef.current.translate.x),
        y:
          mid.y -
          center.y -
          ratio *
            (pinchRef.current.mid.y - center.y - pinchRef.current.translate.y),
      });
      return;
    }

    if (panRef.current && scaleRef.current > 1.01) {
      applyTransform(scaleRef.current, {
        x: panRef.current.tx + (event.clientX - panRef.current.x),
        y: panRef.current.ty + (event.clientY - panRef.current.y),
      });
    }
  };

  const endPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 0) {
      panRef.current = null;
      setGesturing(false);
      if (scaleRef.current <= 1.05) applyTransform(1, { x: 0, y: 0 });
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") {
      endPointer(event);
      return;
    }

    const now = Date.now();
    const isTap =
      pointersRef.current.size <= 1 &&
      !movedRef.current &&
      !pinchedRef.current;
    const wasZoomed = scaleRef.current > 1.01;
    endPointer(event);

    if (pointersRef.current.size === 0) {
      pinchedRef.current = false;
    }
    if (!isTap) return;
    if (now - lastTapRef.current < 280) {
      if (wasZoomed) applyTransform(1, { x: 0, y: 0 });
      else zoomAtClientPoint(2.4, startPointRef.current.x, startPointRef.current.y);
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;
  };

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (scaleRef.current > 1.01) applyTransform(1, { x: 0, y: 0 });
    else zoomAtClientPoint(2.4, event.clientX, event.clientY);
  };

  return (
    <div
      ref={stageRef}
      data-pwa-allow-zoom="true"
      className={cn(
        "flex h-full w-full items-center justify-center overflow-hidden",
        scale > 1.01 ? "[touch-action:none]" : "[touch-action:manipulation]",
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={endPointer}
      onDoubleClick={onDoubleClick}
    >
      <img
        src={src}
        alt={alt}
        className="max-h-full max-w-full object-contain pointer-events-auto select-auto [-webkit-touch-callout:default]"
        style={{
          WebkitTouchCallout: "default",
          WebkitUserSelect: "auto",
          userSelect: "auto",
          transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale})`,
          transformOrigin: "center center",
          transition: gesturing ? "none" : "transform 160ms ease-out",
        }}
      />
    </div>
  );
}

export default function ImageLightbox({
  images,
  selectedIndex,
  onClose,
  isOpen,
  apartmentCode,
  onRequestBulkDownload,
}: ImageLightboxProps) {
  const isMobile = useIsMobile();
  const { userData } = useAuth();

  const canDownload = hasCtvAccess(userData?.role);

  const [api, setApi] = useState<CarouselApi>();
  const [currentSlide, setCurrentSlide] = useState(selectedIndex);
  const [isImageZoomed, setIsImageZoomed] = useState(false);
  const [fallbackDialogMounted, setFallbackDialogMounted] = useState(false);
  const [fallbackDialogOpen, setFallbackDialogOpen] = useState(false);
  const mobileScrollerRef = useRef<HTMLDivElement>(null);
  const imageZoomedRef = useRef(false);
  const openDownloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  imageZoomedRef.current = isImageZoomed;

  useEffect(() => {
    return () => {
      if (openDownloadTimerRef.current) {
        clearTimeout(openDownloadTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isMobile) return;
    if (!api) return;
    setCurrentSlide(api.selectedScrollSnap());
    const onSelect = () => setCurrentSlide(api.selectedScrollSnap());
    api.on("select", onSelect);
    return () => {
      api.off("select", onSelect);
    };
  }, [api, isMobile]);

  useEffect(() => {
    if (!isMobile && api && isOpen) {
      api.scrollTo(selectedIndex, true);
    }
  }, [api, isMobile, isOpen, selectedIndex]);

  useEffect(() => {
    if (!isMobile || !isOpen || !mobileScrollerRef.current) return;
    mobileScrollerRef.current.scrollTo({
      left: selectedIndex * mobileScrollerRef.current.clientWidth,
      behavior: "auto",
    });
    setCurrentSlide(selectedIndex);
  }, [isMobile, isOpen, selectedIndex]);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      return;
    }
    setIsImageZoomed(false);
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      requestPwaViewportReset();
    }
  }, [isOpen]);

  useEffect(() => {
    setIsImageZoomed(false);
  }, [currentSlide, isOpen]);

  const handleOpenBulkDownload = () => {
    if (!canDownload || !images || images.length === 0) return;
    // Close the fullscreen Lightbox first so Radix Dialog focus trap & body scroll lock
    // cleanly unwind before opening the bulk download dialog (avoids nested dialog lockups on mobile/PWA).
    onClose();
    if (onRequestBulkDownload) {
      onRequestBulkDownload();
      return;
    }
    if (openDownloadTimerRef.current) {
      clearTimeout(openDownloadTimerRef.current);
    }
    openDownloadTimerRef.current = setTimeout(() => {
      openDownloadTimerRef.current = null;
      setFallbackDialogMounted(true);
      setFallbackDialogOpen(true);
    }, 80);
  };

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogContent
          data-pwa-allow-zoom="true"
          className="lightbox-dialog max-w-none w-screen h-dvh p-0 m-0 bg-black border-none shadow-none block overflow-hidden [&>button]:hidden"
        >
          <DialogTitle className="sr-only">Chi tiết hình ảnh</DialogTitle>

          {/* --- TOOLBAR --- */}
          <div className="absolute top-0 left-0 right-0 z-50 flex justify-between items-start px-4 pt-[max(3.5rem,calc(var(--safe-top)+0.75rem))] md:pt-[max(1rem,var(--safe-top))] pb-6 bg-gradient-to-b from-black/80 via-black/40 to-transparent pointer-events-none">
            <div className="pointer-events-auto text-white/90 text-sm font-medium px-3 py-1.5 bg-zinc-800/60 backdrop-blur-md border border-white/10 rounded-full mt-1">
              {currentSlide + 1} / {images.length}
            </div>

            <div className="flex gap-3 pointer-events-auto">
              {canDownload && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleOpenBulkDownload}
                  aria-label="Tải ảnh căn hộ"
                  className="text-white hover:bg-white/20 hover:text-white rounded-full h-11 w-11 transition-all active:scale-95 bg-black/30 backdrop-blur-sm"
                >
                  <Download className="h-6 w-6" />
                </Button>
              )}

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Đóng"
                className="text-white hover:bg-white/20 hover:text-white rounded-full h-11 w-11 transition-all active:scale-95 bg-black/30 backdrop-blur-sm"
              >
                <X className="h-7 w-7" />
              </Button>
            </div>
          </div>

        {/* --- CAROUSEL --- */}
        <div className="w-full h-full">
          {isMobile ? (
            <div
              ref={mobileScrollerRef}
              className={cn(
                "h-full w-full flex [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]",
                isImageZoomed
                  ? "overflow-hidden snap-none"
                  : "overflow-x-auto snap-x snap-mandatory",
              )}
              onScroll={(event) => {
                const width = event.currentTarget.clientWidth;
                if (!width) return;
                const nextIndex = Math.round(
                  event.currentTarget.scrollLeft / width,
                );
                setCurrentSlide(nextIndex);
              }}
            >
              {images.map((url, index) => (
                <div
                  key={index}
                  className="h-full w-full shrink-0 snap-center"
                >
                  <LightboxZoomImage
                    src={url}
                    alt={`Ảnh ${index + 1}`}
                    active={isOpen && index === currentSlide}
                    onZoomChange={
                      index === currentSlide ? setIsImageZoomed : undefined
                    }
                  />
                </div>
              ))}
            </div>
          ) : (
            <Carousel
              setApi={setApi}
              className={cn(
                "w-full h-full",
                isImageZoomed ? "[touch-action:none]" : "touch-pan-y",
              )}
              opts={{
                startIndex: selectedIndex,
                loop: true,
                watchDrag: () => !imageZoomedRef.current,
              }}
            >
              <CarouselContent className="h-dvh -ml-0">
                {images.map((url, index) => (
                  <CarouselItem key={index} className="h-full pl-0 relative">
                    <div className="h-dvh w-full p-0 md:p-12">
                      <LightboxZoomImage
                        src={url}
                        alt={`Ảnh ${index + 1}`}
                        active={isOpen && index === currentSlide}
                        onZoomChange={
                          index === currentSlide ? setIsImageZoomed : undefined
                        }
                      />
                    </div>
                  </CarouselItem>
                ))}
              </CarouselContent>

              <CarouselPrevious className="absolute left-4 top-1/2 -translate-y-1/2 h-12 w-12 rounded-full border border-white/20 bg-black/50 text-white transition-all hidden md:flex items-center justify-center z-50 hover:bg-black/80" />
              <CarouselNext className="absolute right-4 top-1/2 -translate-y-1/2 h-12 w-12 rounded-full border border-white/20 bg-black/50 text-white transition-all hidden md:flex items-center justify-center z-50 hover:bg-black/80" />
            </Carousel>
          )}
        </div>
        </DialogContent>
      </Dialog>

      {!onRequestBulkDownload && canDownload && fallbackDialogMounted && (
        <BulkImageDownloadDialog
          open={fallbackDialogOpen}
          onOpenChange={setFallbackDialogOpen}
          images={images}
          apartmentCode={apartmentCode}
          canDownload={canDownload}
        />
      )}
    </>
  );
}
