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
import { Download, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from "@/context/auth-context";
import { cn } from "@/lib/utils";
import JSZip from "jszip";
import { Progress } from "@/components/ui/progress";

type ImageLightboxProps = {
  images: string[];
  selectedIndex: number;
  onClose: () => void;
  isOpen: boolean;
  apartmentCode?: string;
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
}: ImageLightboxProps) {
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const { userData } = useAuth();

  const canDownload =
    (userData?.role === "admin" || userData?.role === "director") || userData?.role === "collaborator" || userData?.role === "agent";

  const [api, setApi] = useState<CarouselApi>();
  const [currentSlide, setCurrentSlide] = useState(selectedIndex);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isImageZoomed, setIsImageZoomed] = useState(false);
  const mobileScrollerRef = useRef<HTMLDivElement>(null);
  const imageZoomedRef = useRef(false);
  imageZoomedRef.current = isImageZoomed;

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

  useEffect(() => {
    if (!isOpen) setIsImageZoomed(false);
  }, [isOpen]);

  useEffect(() => {
    setIsImageZoomed(false);
  }, [currentSlide, isOpen]);

  const handleDownload = async () => {
    if (!images || images.length === 0) return;

    setIsDownloading(true);

    const { id, update, dismiss } = toast({
      title: "Đang chuẩn bị tải xuống...",
      duration: 100000,
      className:
        "w-full [&>div]:flex-1 bg-white text-gray-800 border border-[#cda533]/30 shadow-[0_20px_50px_rgba(205,165,51,0.15)] rounded-[1.5rem] px-6 py-4 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-90 data-[state=open]:duration-500",
      description: (
        <div className="mt-3 w-full flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center text-xs font-medium text-gray-500">
              <span>Đang lấy dữ liệu (0/{images.length})</span>
              <span>0%</span>
            </div>
            <Progress value={0} className="h-1.5 w-full bg-gray-100" />
          </div>
          <div className="flex flex-col gap-1.5 opacity-50">
            <div className="flex justify-between items-center text-xs font-medium text-gray-400">
              <span>Đang chờ nén tệp...</span>
              <span>0%</span>
            </div>
            <Progress value={0} className="h-1.5 w-full bg-gray-100" />
          </div>
        </div>
      ),
    });

    try {
      const zip = new JSZip();
      let hasError = false;

      for (let i = 0; i < images.length; i++) {
        const imageUrl = images[i];
        const proxyUrl = `/api/download-image?url=${encodeURIComponent(imageUrl)}`;

        const downloadPercent = Math.round(((i + 1) / images.length) * 100);

        update({
          id,
          title: "Đang tải ảnh xuống...",
          className: "w-full [&>div]:flex-1",
          description: (
            <div className="mt-3 w-full flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs font-medium text-gray-600">
                  <span>
                    Tải ảnh ({i + 1}/{images.length})
                  </span>
                  <span className="text-[#cda533]">{downloadPercent}%</span>
                </div>
                <Progress
                  value={downloadPercent}
                  className="h-1.5 w-full bg-gray-100 [&>div]:bg-[#cda533]"
                />
              </div>
              <div className="flex flex-col gap-1.5 opacity-50">
                <div className="flex justify-between items-center text-xs font-medium text-gray-400">
                  <span>Đang chờ nén tệp...</span>
                  <span>0%</span>
                </div>
                <Progress value={0} className="h-1.5 w-full bg-gray-100" />
              </div>
            </div>
          ),
        });

        try {
          const response = await fetch(proxyUrl);
          if (!response.ok) {
            hasError = true;
            continue;
          }

          const blob = await response.blob();
          const prefix = apartmentCode || "can-ho";
          const fileName = `${prefix}-${i + 1}.jpeg`;

          zip.file(fileName, blob);
        } catch (fetchError) {
          console.error(`Lỗi khi tải ảnh thứ ${i + 1}:`, fetchError);
          hasError = true;
        }
      }

      const zipBlob = await zip.generateAsync({ type: "blob" }, (metadata) => {
        const compressPercent = Math.round(metadata.percent);

        update({
          id,
          title: "Đang xử lý file nén...",
          className: "w-full [&>div]:flex-1",
          description: (
            <div className="mt-3 w-full flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs font-medium text-gray-600">
                  <span>Tải ảnh (Hoàn tất)</span>
                  <span className="text-green-600">100%</span>
                </div>
                <Progress
                  value={100}
                  className="h-1.5 w-full bg-gray-100 [&>div]:bg-green-500"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs font-medium text-gray-600">
                  <span>Đang nén tệp ZIP</span>
                  <span className="text-[#cda533]">{compressPercent}%</span>
                </div>
                <Progress
                  value={compressPercent}
                  className="h-1.5 w-full bg-gray-100 [&>div]:bg-[#cda533]"
                />
              </div>
            </div>
          ),
        });
      });

      const zipUrl = window.URL.createObjectURL(zipBlob);

      const link = document.createElement("a");
      link.href = zipUrl;
      const prefix = (apartmentCode || "can-ho")
        .trim()
        .replace(/[^A-Za-z0-9._-]/g, "-");

      link.setAttribute("download", `${prefix}.zip`);
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();

      setTimeout(() => {
        document.body.removeChild(link);
        window.URL.revokeObjectURL(zipUrl);
      }, 150);

      let countdown = 3;

      const renderSuccessToast = (timeLeft: number) => {
        update({
          id,
          title: "Hoàn tất!",
          description: (
            <div className="mt-2 flex flex-col gap-1.5">
              <p className="text-sm font-medium">
                {hasError
                  ? "Đã nén xong, nhưng có vài ảnh bị lỗi."
                  : "Toàn bộ ảnh đã được nén và tải về máy."}
              </p>
              <p className="text-xs text-green-700/60 text-right italic animate-pulse">
                Tự động đóng sau {timeLeft}s...
              </p>
            </div>
          ),
          className:
            "w-full [&>div]:flex-1 bg-green-50 text-green-700 border border-green-300 shadow-[0_20px_50px_rgba(34,197,94,0.25)] rounded-[1.5rem] px-6 py-4",
        });
      };

      renderSuccessToast(countdown);

      const interval = setInterval(() => {
        countdown -= 1;
        if (countdown <= 0) {
          clearInterval(interval);
          dismiss();
        } else {
          renderSuccessToast(countdown);
        }
      }, 1000);
    } catch (error) {
      let errCountdown = 3;

      const renderErrorToast = (timeLeft: number) => {
        update({
          id,
          title: "Lỗi hệ thống",
          description: (
            <div className="mt-2 flex flex-col gap-1.5">
              <p className="text-sm font-medium">
                Đã xảy ra lỗi trong quá trình tạo file nén. Vui lòng thử lại.
              </p>
              <p className="text-xs text-red-600/60 text-right italic animate-pulse">
                Tự động đóng sau {timeLeft}s...
              </p>
            </div>
          ),
          className:
            "w-full [&>div]:flex-1 bg-red-50 text-red-600 border border-red-100 rounded-[1.5rem] shadow-[0_20px_50px_rgba(239,68,68,0.1)] px-6 py-4",
        });
      };

      renderErrorToast(errCountdown);

      const errInterval = setInterval(() => {
        errCountdown -= 1;
        if (errCountdown <= 0) {
          clearInterval(errInterval);
          dismiss();
        } else {
          renderErrorToast(errCountdown);
        }
      }, 1000);
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="lightbox-dialog max-w-none w-screen h-dvh p-0 m-0 bg-black border-none shadow-none block overflow-hidden [&>button]:hidden">
        <DialogTitle className="sr-only">Chi tiết hình ảnh</DialogTitle>

        {/* --- TOOLBAR --- */}
        <div className="absolute top-0 left-0 right-0 z-50 flex justify-between items-start px-4 pt-[max(3.5rem,calc(var(--safe-top)+0.75rem))] md:pt-[max(1rem,var(--safe-top))] pb-6 bg-gradient-to-b from-black/80 via-black/40 to-transparent pointer-events-none">
          <div className="pointer-events-auto text-white/90 text-sm font-medium px-3 py-1.5 bg-zinc-800/60 backdrop-blur-md border border-white/10 rounded-full mt-1">
            {currentSlide + 1} / {images.length}
          </div>

          <div className="flex gap-3 pointer-events-auto">
            {canDownload && (
              <Button
                variant="ghost"
                size="icon"
                onClick={handleDownload}
                disabled={isDownloading}
                className="text-white hover:bg-white/20 hover:text-white rounded-full h-11 w-11 transition-all active:scale-95 bg-black/30 backdrop-blur-sm"
              >
                {isDownloading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Download className="h-6 w-6" />
                )}
              </Button>
            )}

            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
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
  );
}
