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
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "./ui/button";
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
  onIndexChange?: (index: number) => void;
  isOpen: boolean;
  apartmentCode?: string;
  onRequestBulkDownload?: () => void;
};

export const LIGHTBOX_MIN_SCALE = 1;
export const LIGHTBOX_MAX_SCALE = 4;
const LIGHTBOX_RUBBER_MIN_SCALE = 0.85;
const LIGHTBOX_RUBBER_MAX_SCALE = 4.4;
const LIGHTBOX_DOUBLE_TAP_SCALE = 2.5;
const LIGHTBOX_ZOOM_THRESHOLD = 1.01;
const LIGHTBOX_SNAP_RESET_THRESHOLD = 1.04;
const LIGHTBOX_DOUBLE_TAP_MS = 290;
const LIGHTBOX_DOUBLE_TAP_DISTANCE = 36;
const LIGHTBOX_TAP_MOVE_THRESHOLD = 12;
const LIGHTBOX_TAP_MAX_DURATION_MS = 280;

export function clampSlideIndex(index: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  const normalized = Number.isFinite(index) ? Math.trunc(index) : 0;
  return Math.min(total - 1, Math.max(0, normalized));
}

/**
 * Only align the Lightbox scroller / carousel to `selectedIndex` ONCE on the
 * closed -> open transition. Never re-run programmatic `scrollLeft` jumps while
 * the Lightbox is already open (prevents mid-swipe snap-back & old-image flash).
 */
export function shouldAlignOpenSession(
  isOpen: boolean,
  alreadyAlignedForSession: boolean,
): boolean {
  return isOpen && !alreadyAlignedForSession;
}

/**
 * Reads the exact slide currently centered in the mobile horizontal scroller
 * (falling back safely to `fallbackIndex` if layout width is unavailable).
 */
export function resolveFinalMobileSlideIndex(
  scrollLeft: number,
  clientWidth: number,
  fallbackIndex: number,
  total: number,
): number {
  if (
    Number.isFinite(clientWidth) &&
    clientWidth > 0 &&
    Number.isFinite(scrollLeft)
  ) {
    return clampSlideIndex(Math.round(scrollLeft / clientWidth), total);
  }
  return clampSlideIndex(fallbackIndex, total);
}

/**
 * Windowed slide rendering: only mounts `<img>` for the active slide, its
 * immediate neighbors (±1, plus loop wrap-around when looping), and slides
 * already viewed in the current session. Prevents eager downloading & decoding
 * of 20–30 photos at once when opening the Lightbox.
 */
export function shouldRenderLightboxSlideImage(
  index: number,
  currentSlide: number,
  visitedSlides: ReadonlySet<number>,
  total: number,
  loop = false,
): boolean {
  if (total <= 0 || index < 0 || index >= total) return false;
  if (Math.abs(index - currentSlide) <= 1) return true;
  if (visitedSlides.has(index)) return true;
  if (loop && total > 2) {
    if (currentSlide === 0 && index === total - 1) return true;
    if (currentSlide === total - 1 && index === 0) return true;
  }
  return false;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function touchDistance(
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function touchMidpoint(
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export interface ZoomBounds {
  centerX: number;
  centerY: number;
  stageWidth: number;
  stageHeight: number;
  imageWidth: number;
  imageHeight: number;
}

export function clampZoomTranslate(
  scale: number,
  translate: { x: number; y: number },
  bounds: ZoomBounds,
): { x: number; y: number } {
  if (scale <= LIGHTBOX_ZOOM_THRESHOLD) return { x: 0, y: 0 };
  const maxX = Math.max(
    0,
    (bounds.imageWidth * scale - bounds.stageWidth) / 2,
  );
  const maxY = Math.max(
    0,
    (bounds.imageHeight * scale - bounds.stageHeight) / 2,
  );
  return {
    x: clamp(translate.x, -maxX, maxX),
    y: clamp(translate.y, -maxY, maxY),
  };
}

export function computeFocalZoomTranslate(
  nextScale: number,
  baseScale: number,
  baseTranslate: { x: number; y: number },
  startFocus: { x: number; y: number },
  currentFocus: { x: number; y: number },
  bounds: ZoomBounds,
): { x: number; y: number } {
  const ratio = nextScale / Math.max(baseScale, 0.001);
  return {
    x:
      currentFocus.x -
      bounds.centerX -
      ratio * (startFocus.x - bounds.centerX - baseTranslate.x),
    y:
      currentFocus.y -
      bounds.centerY -
      ratio * (startFocus.y - bounds.centerY - baseTranslate.y),
  };
}

function measureStageBounds(
  stage: HTMLElement,
  img: HTMLImageElement | null,
): ZoomBounds {
  const rect = stage.getBoundingClientRect();
  const stageWidth = rect.width || window.innerWidth || 1;
  const stageHeight = rect.height || window.innerHeight || 1;
  const imageWidth = img?.offsetWidth || img?.clientWidth || stageWidth;
  const imageHeight = img?.offsetHeight || img?.clientHeight || stageHeight;
  return {
    centerX: rect.left + stageWidth / 2,
    centerY: rect.top + stageHeight / 2,
    stageWidth,
    stageHeight,
    imageWidth,
    imageHeight,
  };
}

const LightboxZoomImage = memo(function LightboxZoomImage({
  index,
  src,
  alt,
  active,
  shouldRender,
  onZoomChange,
}: {
  index: number;
  src: string;
  alt: string;
  active: boolean;
  shouldRender: boolean;
  onZoomChange: (slideIndex: number, zoomed: boolean) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const scaleRef = useRef(1);
  const translateRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef<number | null>(null);
  const lastZoomedRef = useRef(false);
  const onZoomChangeRef = useRef(onZoomChange);
  onZoomChangeRef.current = onZoomChange;

  const [isZoomed, setIsZoomed] = useState(false);

  const boundsRef = useRef<ZoomBounds | null>(null);
  const pinchRef = useRef<{
    distance: number;
    scale: number;
    translate: { x: number; y: number };
    mid: { x: number; y: number };
  } | null>(null);
  const panRef = useRef<{
    x: number;
    y: number;
    tx: number;
    ty: number;
  } | null>(null);
  const mousePanRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    tx: number;
    ty: number;
  } | null>(null);
  const touchMetaRef = useRef({
    startX: 0,
    startY: 0,
    startTime: 0,
    moved: false,
    pinched: false,
  });
  const lastTapRef = useRef({ time: 0, x: 0, y: 0 });
  const lastTouchDoubleTapAtRef = useRef(0);

  const paintTransform = useCallback(
    (
      nextScale: number,
      nextTranslate: { x: number; y: number },
      animate: boolean,
    ) => {
      const img = imgRef.current;
      if (!img) return;
      img.style.transition = animate
        ? "transform 190ms cubic-bezier(0.2, 0.8, 0.2, 1)"
        : "none";
      img.style.willChange =
        !animate || nextScale > LIGHTBOX_ZOOM_THRESHOLD ? "transform" : "auto";
      img.style.transform = `translate3d(${nextTranslate.x}px, ${nextTranslate.y}px, 0) scale(${nextScale})`;
    },
    [],
  );

  const schedulePaint = useCallback(
    (animate: boolean) => {
      if (animate) {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        paintTransform(scaleRef.current, translateRef.current, true);
        return;
      }
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        paintTransform(scaleRef.current, translateRef.current, false);
      });
    },
    [paintTransform],
  );

  const syncZoomFlag = useCallback(
    (zoomed: boolean) => {
      if (lastZoomedRef.current !== zoomed) {
        lastZoomedRef.current = zoomed;
        setIsZoomed(zoomed);
        onZoomChangeRef.current(index, zoomed);
      }
    },
    [index],
  );

  const commitTransform = useCallback(
    (
      rawScale: number,
      rawTranslate: { x: number; y: number },
      options: {
        animate: boolean;
        rubberBand?: boolean;
        bounds?: ZoomBounds | null;
      },
    ) => {
      const minScale = options.rubberBand
        ? LIGHTBOX_RUBBER_MIN_SCALE
        : LIGHTBOX_MIN_SCALE;
      const maxScale = options.rubberBand
        ? LIGHTBOX_RUBBER_MAX_SCALE
        : LIGHTBOX_MAX_SCALE;
      const clampedScale = clamp(rawScale, minScale, maxScale);
      const snappedScale =
        !options.rubberBand && clampedScale <= LIGHTBOX_ZOOM_THRESHOLD
          ? 1
          : clampedScale;

      const stage = stageRef.current;
      const bounds =
        options.bounds ??
        boundsRef.current ??
        (stage ? measureStageBounds(stage, imgRef.current) : null);

      const normalizedTranslate =
        snappedScale <= LIGHTBOX_ZOOM_THRESHOLD
          ? { x: 0, y: 0 }
          : bounds
            ? clampZoomTranslate(snappedScale, rawTranslate, bounds)
            : rawTranslate;

      scaleRef.current = snappedScale;
      translateRef.current = normalizedTranslate;
      schedulePaint(options.animate);
      syncZoomFlag(snappedScale > LIGHTBOX_ZOOM_THRESHOLD);
    },
    [schedulePaint, syncZoomFlag],
  );

  const zoomAtClientPoint = useCallback(
    (nextScale: number, clientX: number, clientY: number, animate = true) => {
      const stage = stageRef.current;
      if (!stage) {
        commitTransform(nextScale, { x: 0, y: 0 }, { animate });
        return;
      }
      const bounds = measureStageBounds(stage, imgRef.current);
      boundsRef.current = bounds;
      const targetTranslate =
        nextScale <= LIGHTBOX_ZOOM_THRESHOLD
          ? { x: 0, y: 0 }
          : computeFocalZoomTranslate(
              nextScale,
              scaleRef.current,
              translateRef.current,
              { x: clientX, y: clientY },
              { x: clientX, y: clientY },
              bounds,
            );
      commitTransform(nextScale, targetTranslate, { animate, bounds });
    },
    [commitTransform],
  );

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  // Only touch DOM transform when an actually-zoomed slide becomes inactive (zero DOM churn during normal swiping)
  useEffect(() => {
    if (active) return;
    pinchRef.current = null;
    panRef.current = null;
    mousePanRef.current = null;
    boundsRef.current = null;
    touchMetaRef.current.pinched = false;

    const wasTransformed =
      scaleRef.current > LIGHTBOX_ZOOM_THRESHOLD ||
      translateRef.current.x !== 0 ||
      translateRef.current.y !== 0 ||
      lastZoomedRef.current;

    if (!wasTransformed) return;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    scaleRef.current = 1;
    translateRef.current = { x: 0, y: 0 };
    paintTransform(1, { x: 0, y: 0 }, false);
    syncZoomFlag(false);
  }, [active, src, paintTransform, syncZoomFlag]);

  // Native TouchEvent (mobile/PWA 60–120fps pinch, pan & double-tap) + Desktop ctrl/meta wheel
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const onTouchStart = (event: TouchEvent) => {
      const touches = event.touches;
      if (touches.length >= 2) {
        // Claim 2-finger pinch immediately before the horizontal scroller or browser can hijack it
        event.preventDefault();
        const bounds = measureStageBounds(stage, imgRef.current);
        boundsRef.current = bounds;
        const first = { x: touches[0].clientX, y: touches[0].clientY };
        const second = { x: touches[1].clientX, y: touches[1].clientY };
        touchMetaRef.current.pinched = true;
        touchMetaRef.current.moved = true;
        panRef.current = null;
        pinchRef.current = {
          distance: Math.max(1, touchDistance(first, second)),
          scale: scaleRef.current,
          translate: { ...translateRef.current },
          mid: touchMidpoint(first, second),
        };
        return;
      }

      if (touches.length === 1) {
        const t = touches[0];
        touchMetaRef.current = {
          startX: t.clientX,
          startY: t.clientY,
          startTime: Date.now(),
          moved: false,
          pinched: false,
        };
        pinchRef.current = null;

        if (scaleRef.current > LIGHTBOX_ZOOM_THRESHOLD) {
          boundsRef.current = measureStageBounds(stage, imgRef.current);
          panRef.current = {
            x: t.clientX,
            y: t.clientY,
            tx: translateRef.current.x,
            ty: translateRef.current.y,
          };
        } else {
          panRef.current = null;
        }
      }
    };

    const onTouchMove = (event: TouchEvent) => {
      const touches = event.touches;
      if (touches.length >= 2) {
        event.preventDefault();
        const first = { x: touches[0].clientX, y: touches[0].clientY };
        const second = { x: touches[1].clientX, y: touches[1].clientY };
        const mid = touchMidpoint(first, second);
        const dist = Math.max(1, touchDistance(first, second));

        if (!pinchRef.current) {
          const bounds = measureStageBounds(stage, imgRef.current);
          boundsRef.current = bounds;
          pinchRef.current = {
            distance: dist,
            scale: scaleRef.current,
            translate: { ...translateRef.current },
            mid,
          };
          touchMetaRef.current.pinched = true;
          touchMetaRef.current.moved = true;
          panRef.current = null;
          return;
        }

        const bounds =
          boundsRef.current ?? measureStageBounds(stage, imgRef.current);
        boundsRef.current = bounds;
        const nextScale =
          pinchRef.current.scale * (dist / pinchRef.current.distance);
        const nextTranslate = computeFocalZoomTranslate(
          clamp(nextScale, LIGHTBOX_RUBBER_MIN_SCALE, LIGHTBOX_RUBBER_MAX_SCALE),
          pinchRef.current.scale,
          pinchRef.current.translate,
          pinchRef.current.mid,
          mid,
          bounds,
        );
        commitTransform(nextScale, nextTranslate, {
          animate: false,
          rubberBand: true,
          bounds,
        });
        return;
      }

      if (touches.length === 1) {
        const t = touches[0];
        if (
          !touchMetaRef.current.moved &&
          Math.hypot(
            t.clientX - touchMetaRef.current.startX,
            t.clientY - touchMetaRef.current.startY,
          ) > LIGHTBOX_TAP_MOVE_THRESHOLD
        ) {
          touchMetaRef.current.moved = true;
        }

        if (scaleRef.current > LIGHTBOX_ZOOM_THRESHOLD && panRef.current) {
          event.preventDefault();
          const bounds =
            boundsRef.current ?? measureStageBounds(stage, imgRef.current);
          boundsRef.current = bounds;
          commitTransform(
            scaleRef.current,
            {
              x: panRef.current.tx + (t.clientX - panRef.current.x),
              y: panRef.current.ty + (t.clientY - panRef.current.y),
            },
            { animate: false, bounds },
          );
        }
      }
    };

    const onTouchEnd = (event: TouchEvent) => {
      const remaining = event.touches;

      // Seamless 2-finger -> 1-finger handoff while zoomed in
      if (remaining.length === 1) {
        pinchRef.current = null;
        if (scaleRef.current > LIGHTBOX_ZOOM_THRESHOLD) {
          const t = remaining[0];
          panRef.current = {
            x: t.clientX,
            y: t.clientY,
            tx: translateRef.current.x,
            ty: translateRef.current.y,
          };
        }
        return;
      }

      if (remaining.length > 1) return;

      pinchRef.current = null;
      panRef.current = null;

      // Snap rubber-band bounds cleanly on lift
      if (
        scaleRef.current < LIGHTBOX_SNAP_RESET_THRESHOLD ||
        scaleRef.current > LIGHTBOX_MAX_SCALE
      ) {
        const snapped =
          scaleRef.current < LIGHTBOX_SNAP_RESET_THRESHOLD
            ? 1
            : LIGHTBOX_MAX_SCALE;
        commitTransform(snapped, translateRef.current, { animate: true });
      }

      // Check clean single-finger double-tap (never interferes with long-press or swipe)
      const now = Date.now();
      const meta = touchMetaRef.current;
      const isQuickTap =
        !meta.moved &&
        !meta.pinched &&
        now - meta.startTime <= LIGHTBOX_TAP_MAX_DURATION_MS;

      if (!isQuickTap) return;

      const prevTap = lastTapRef.current;
      const withinWindow = now - prevTap.time <= LIGHTBOX_DOUBLE_TAP_MS;
      const withinDistance =
        Math.hypot(meta.startX - prevTap.x, meta.startY - prevTap.y) <=
        LIGHTBOX_DOUBLE_TAP_DISTANCE;

      if (withinWindow && withinDistance) {
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        lastTouchDoubleTapAtRef.current = now;
        if (scaleRef.current > LIGHTBOX_ZOOM_THRESHOLD) {
          commitTransform(1, { x: 0, y: 0 }, { animate: true });
        } else {
          zoomAtClientPoint(
            LIGHTBOX_DOUBLE_TAP_SCALE,
            meta.startX,
            meta.startY,
            true,
          );
        }
      } else {
        lastTapRef.current = { time: now, x: meta.startX, y: meta.startY };
      }
    };

    const onTouchCancel = () => {
      pinchRef.current = null;
      panRef.current = null;
      if (scaleRef.current < LIGHTBOX_SNAP_RESET_THRESHOLD) {
        commitTransform(1, { x: 0, y: 0 }, { animate: true });
      }
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.12 : 0.89;
      zoomAtClientPoint(
        scaleRef.current * factor,
        event.clientX,
        event.clientY,
        false,
      );
    };

    stage.addEventListener("touchstart", onTouchStart, { passive: false });
    stage.addEventListener("touchmove", onTouchMove, { passive: false });
    stage.addEventListener("touchend", onTouchEnd, { passive: true });
    stage.addEventListener("touchcancel", onTouchCancel, { passive: true });
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stage.removeEventListener("touchstart", onTouchStart);
      stage.removeEventListener("touchmove", onTouchMove);
      stage.removeEventListener("touchend", onTouchEnd);
      stage.removeEventListener("touchcancel", onTouchCancel);
      stage.removeEventListener("wheel", onWheel);
    };
  }, [commitTransform, zoomAtClientPoint]);

  // Desktop mouse drag panning while zoomed
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    if (event.button !== 0 || scaleRef.current <= LIGHTBOX_ZOOM_THRESHOLD) return;
    const stage = stageRef.current;
    if (stage) {
      boundsRef.current = measureStageBounds(stage, imgRef.current);
    }
    mousePanRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      tx: translateRef.current.x,
      ty: translateRef.current.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    const pan = mousePanRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    commitTransform(
      scaleRef.current,
      {
        x: pan.tx + (event.clientX - pan.x),
        y: pan.ty + (event.clientY - pan.y),
      },
      { animate: false },
    );
  };

  const endMousePan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    if (mousePanRef.current?.pointerId === event.pointerId) {
      mousePanRef.current = null;
    }
  };

  const onDoubleClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastTouchDoubleTapAtRef.current < 450) return;
    event.preventDefault();
    if (scaleRef.current > LIGHTBOX_ZOOM_THRESHOLD) {
      commitTransform(1, { x: 0, y: 0 }, { animate: true });
    } else {
      zoomAtClientPoint(
        LIGHTBOX_DOUBLE_TAP_SCALE,
        event.clientX,
        event.clientY,
        true,
      );
    }
  };

  return (
    <div
      ref={stageRef}
      data-pwa-allow-zoom="true"
      className={cn(
        "flex h-full w-full items-center justify-center overflow-hidden select-none",
        isZoomed
          ? "[touch-action:none] cursor-grab active:cursor-grabbing"
          : "[touch-action:pan-x]",
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endMousePan}
      onPointerCancel={endMousePan}
      onDoubleClick={onDoubleClick}
    >
      {shouldRender ? (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          draggable={false}
          loading="eager"
          decoding="async"
          className="max-h-full max-w-full object-contain pointer-events-auto select-auto [-webkit-touch-callout:default]"
          style={{
            WebkitTouchCallout: "default",
            WebkitUserSelect: "auto",
            userSelect: "auto",
            transform: "translate3d(0px, 0px, 0) scale(1)",
            transformOrigin: "center center",
          }}
        />
      ) : (
        <div
          aria-hidden="true"
          className="h-24 w-24 rounded-2xl bg-white/5"
        />
      )}
    </div>
  );
});

function detectIsMobileViewport(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(max-width: 767px)").matches;
}

export default function ImageLightbox({
  images,
  selectedIndex,
  onClose,
  onIndexChange,
  isOpen,
  apartmentCode,
  onRequestBulkDownload,
}: ImageLightboxProps) {
  const { userData } = useAuth();
  const canDownload = hasCtvAccess(userData?.role);

  // Synchronous client viewport check avoids double-mounting desktop Embla on mobile first open
  const [isMobile, setIsMobile] = useState<boolean>(detectIsMobileViewport);
  const [api, setApi] = useState<CarouselApi>();
  const initialIndex = clampSlideIndex(selectedIndex, images.length);
  const [currentSlide, setCurrentSlide] = useState(initialIndex);
  const [visitedSlides, setVisitedSlides] = useState<Set<number>>(
    () => new Set([initialIndex]),
  );
  const [isImageZoomed, setIsImageZoomed] = useState(false);
  const [fallbackDialogMounted, setFallbackDialogMounted] = useState(false);
  const [fallbackDialogOpen, setFallbackDialogOpen] = useState(false);

  const mobileScrollerRef = useRef<HTMLDivElement>(null);
  const imageZoomedRef = useRef(false);
  const currentSlideRef = useRef(initialIndex);
  const selectedIndexRef = useRef(initialIndex);
  const onIndexChangeRef = useRef(onIndexChange);
  const openDownloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const scrollRafRef = useRef<number | null>(null);
  const initialJumpRafRef = useRef<number | null>(null);
  const isSyncingInitialRef = useRef(false);
  const didAlignOpenSessionRef = useRef(false);
  const wasOpenRef = useRef(false);

  imageZoomedRef.current = isImageZoomed;
  currentSlideRef.current = currentSlide;
  selectedIndexRef.current = clampSlideIndex(selectedIndex, images.length);
  onIndexChangeRef.current = onIndexChange;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia("(max-width: 767px)");
    const onChange = () => setIsMobile(mql.matches);
    setIsMobile(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    return () => {
      if (openDownloadTimerRef.current) {
        clearTimeout(openDownloadTimerRef.current);
      }
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
      if (initialJumpRafRef.current !== null) {
        cancelAnimationFrame(initialJumpRafRef.current);
      }
    };
  }, []);

  const updateActiveSlide = useCallback(
    (nextRaw: number) => {
      const next = clampSlideIndex(nextRaw, images.length);
      currentSlideRef.current = next;
      setCurrentSlide((prev) => (prev === next ? prev : next));
      setVisitedSlides((prev) => {
        if (prev.has(next)) return prev;
        const copy = new Set(prev);
        copy.add(next);
        return copy;
      });
    },
    [images.length],
  );

  const handleSlideZoomChange = useCallback(
    (slideIndex: number, zoomed: boolean) => {
      if (slideIndex === currentSlideRef.current) {
        setIsImageZoomed(zoomed);
      } else if (!zoomed) {
        setIsImageZoomed(false);
      }
    },
    [],
  );

  // Desktop Embla selection listener (never echoes mid-transition back into selectedIndex)
  useEffect(() => {
    if (isMobile || !api) return;
    const onSelect = () => {
      updateActiveSlide(api.selectedScrollSnap());
    };
    api.on("select", onSelect);
    return () => {
      api.off("select", onSelect);
    };
  }, [api, isMobile, updateActiveSlide]);

  // Align desktop Embla ONLY once per open session (closed -> open)
  useEffect(() => {
    if (isMobile || !api) return;
    if (!shouldAlignOpenSession(isOpen, didAlignOpenSessionRef.current)) return;
    didAlignOpenSessionRef.current = true;
    const target = selectedIndexRef.current;
    api.scrollTo(target, true);
    updateActiveSlide(target);
  }, [api, isMobile, isOpen, updateActiveSlide]);

  // Synchronously position mobile scroller ONLY once per open session (never mid-swipe!)
  useLayoutEffect(() => {
    if (!isMobile) return;
    if (!shouldAlignOpenSession(isOpen, didAlignOpenSessionRef.current)) return;
    didAlignOpenSessionRef.current = true;
    const target = selectedIndexRef.current;
    updateActiveSlide(target);

    const alignScroller = () => {
      const scroller = mobileScrollerRef.current;
      if (!scroller) return false;
      const width = scroller.clientWidth || window.innerWidth;
      if (width <= 0) return false;
      const targetLeft = target * width;
      if (Math.abs(scroller.scrollLeft - targetLeft) <= 1) {
        isSyncingInitialRef.current = false;
        return true;
      }
      isSyncingInitialRef.current = true;
      scroller.style.scrollSnapType = "none";
      scroller.scrollLeft = targetLeft;
      if (initialJumpRafRef.current !== null) {
        cancelAnimationFrame(initialJumpRafRef.current);
      }
      initialJumpRafRef.current = requestAnimationFrame(() => {
        initialJumpRafRef.current = null;
        if (mobileScrollerRef.current) {
          mobileScrollerRef.current.style.scrollSnapType = "";
        }
        isSyncingInitialRef.current = false;
      });
      return true;
    };

    if (!alignScroller()) {
      initialJumpRafRef.current = requestAnimationFrame(() => {
        initialJumpRafRef.current = null;
        alignScroller();
      });
    }
  }, [isMobile, isOpen, updateActiveSlide]);

  // Reset open-session guard & PWA viewport scale cleanly when closing Lightbox
  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      return;
    }
    didAlignOpenSessionRef.current = false;
    isSyncingInitialRef.current = false;
    setIsImageZoomed(false);
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      requestPwaViewportReset();
    }
  }, [isOpen]);

  useEffect(() => {
    setIsImageZoomed(false);
  }, [currentSlide, isOpen]);

  const resolveCurrentSlideForClose = useCallback(() => {
    if (isMobile && mobileScrollerRef.current) {
      return resolveFinalMobileSlideIndex(
        mobileScrollerRef.current.scrollLeft,
        mobileScrollerRef.current.clientWidth,
        currentSlideRef.current,
        images.length,
      );
    }
    return clampSlideIndex(currentSlideRef.current, images.length);
  }, [isMobile, images.length]);

  const handleCloseLightbox = useCallback(() => {
    const finalIndex = resolveCurrentSlideForClose();
    currentSlideRef.current = finalIndex;
    onIndexChangeRef.current?.(finalIndex);
    onClose();
  }, [resolveCurrentSlideForClose, onClose]);

  const handleOpenBulkDownload = () => {
    if (!canDownload || !images || images.length === 0) return;
    const finalIndex = resolveCurrentSlideForClose();
    currentSlideRef.current = finalIndex;
    onIndexChangeRef.current?.(finalIndex);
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

  const handleMobileScroll = (event: React.UIEvent<HTMLDivElement>) => {
    if (isSyncingInitialRef.current) return;
    const target = event.currentTarget;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (isSyncingInitialRef.current) return;
      const width = target.clientWidth;
      if (!width) return;
      const nextIndex = clampSlideIndex(
        Math.round(target.scrollLeft / width),
        images.length,
      );
      if (nextIndex !== currentSlideRef.current) {
        updateActiveSlide(nextIndex);
      }
    });
  };

  return (
    <>
      <Dialog
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) handleCloseLightbox();
        }}
      >
        <DialogContent
          data-pwa-allow-zoom="true"
          overlayClassName="bg-black duration-100 data-[state=open]:animate-none data-[state=closed]:animate-none"
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="lightbox-dialog max-w-none w-screen h-dvh p-0 m-0 bg-black border-none shadow-none block overflow-hidden duration-100 data-[state=open]:animate-none data-[state=closed]:animate-none [&>button]:hidden"
        >
          <DialogTitle className="sr-only">Chi tiết hình ảnh</DialogTitle>

          {/* --- TOOLBAR (translucent solid dark surfaces — avoids expensive GPU backdrop-blur over zoomed images) --- */}
          <div className="absolute top-0 left-0 right-0 z-50 flex justify-between items-start px-4 pt-[max(3.5rem,calc(var(--safe-top)+0.75rem))] md:pt-[max(1rem,var(--safe-top))] pb-6 bg-gradient-to-b from-black/80 via-black/35 to-transparent pointer-events-none">
            <div className="pointer-events-auto text-white/95 text-sm font-medium px-3 py-1.5 bg-zinc-900/80 border border-white/15 rounded-full mt-1 tabular-nums">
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
                  className="text-white hover:bg-white/20 hover:text-white rounded-full h-11 w-11 active:scale-95 bg-black/55 border border-white/10"
                >
                  <Download className="h-6 w-6" />
                </Button>
              )}

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleCloseLightbox}
                aria-label="Đóng"
                className="text-white hover:bg-white/20 hover:text-white rounded-full h-11 w-11 active:scale-95 bg-black/55 border border-white/10"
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
                className="h-full w-full flex overflow-x-auto snap-x snap-mandatory [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
                onScroll={handleMobileScroll}
              >
                {images.map((url, index) => (
                  <div
                    key={`${url}-${index}`}
                    className="h-full w-full shrink-0 snap-center snap-always"
                  >
                    <LightboxZoomImage
                      index={index}
                      src={url}
                      alt={`Ảnh ${index + 1}`}
                      active={isOpen && index === currentSlide}
                      shouldRender={
                        isOpen &&
                        shouldRenderLightboxSlideImage(
                          index,
                          currentSlide,
                          visitedSlides,
                          images.length,
                          false,
                        )
                      }
                      onZoomChange={handleSlideZoomChange}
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
                  startIndex: initialIndex,
                  loop: true,
                  watchDrag: () => !imageZoomedRef.current,
                }}
              >
                <CarouselContent className="h-dvh -ml-0">
                  {images.map((url, index) => (
                    <CarouselItem
                      key={`${url}-${index}`}
                      className="h-full pl-0 relative"
                    >
                      <div className="h-dvh w-full p-0 md:p-12">
                        <LightboxZoomImage
                          index={index}
                          src={url}
                          alt={`Ảnh ${index + 1}`}
                          active={isOpen && index === currentSlide}
                          shouldRender={
                            isOpen &&
                            shouldRenderLightboxSlideImage(
                              index,
                              currentSlide,
                              visitedSlides,
                              images.length,
                              true,
                            )
                          }
                          onZoomChange={handleSlideZoomChange}
                        />
                      </div>
                    </CarouselItem>
                  ))}
                </CarouselContent>

                <CarouselPrevious className="absolute left-4 top-1/2 -translate-y-1/2 h-12 w-12 rounded-full border border-white/20 bg-black/60 text-white transition-colors hidden md:flex items-center justify-center z-50 hover:bg-black/85" />
                <CarouselNext className="absolute right-4 top-1/2 -translate-y-1/2 h-12 w-12 rounded-full border border-white/20 bg-black/60 text-white transition-colors hidden md:flex items-center justify-center z-50 hover:bg-black/85" />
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
