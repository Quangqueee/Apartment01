"use client";

import { useEffect } from "react";
import { isStandalonePwa } from "@/lib/web-share";

export const PWA_ZOOM_ALLOWED_SELECTOR =
  '[data-pwa-allow-zoom="true"], .lightbox-dialog, .leaflet-container, .maplibregl-map';

export const PWA_RESET_VIEWPORT_EVENT = "hr:pwa-reset-viewport-zoom";

function resolveTargetElement(target: EventTarget | null): Element | null {
  if (!target || typeof target !== "object") return null;
  if ("closest" in target && typeof (target as Element).closest === "function") {
    return target as Element;
  }
  if (
    "parentElement" in target &&
    (target as Node).parentElement &&
    typeof (target as Node).parentElement?.closest === "function"
  ) {
    return (target as Node).parentElement;
  }
  return null;
}

/**
 * Returns true when the touch target lies inside an explicit zoomable surface
 * (fullscreen photo Lightbox, Leaflet internal/search map, or MapLibre PDP map).
 */
export function isZoomAllowedTarget(target: EventTarget | null): boolean {
  const el = resolveTargetElement(target);
  if (!el) return false;
  try {
    return Boolean(el.closest(PWA_ZOOM_ALLOWED_SELECTOR));
  } catch {
    return false;
  }
}

/**
 * Blocks multi-touch page pinch zoom in standalone PWA mode everywhere
 * except explicit zoomable surfaces (Lightbox & Maps).
 */
export function shouldBlockMultiTouchZoom(
  touchCount: number,
  target: EventTarget | null,
): boolean {
  return touchCount >= 2 && !isZoomAllowedTarget(target);
}

/**
 * Builds the runtime-only standalone PWA viewport meta value without touching SSR HTML.
 */
export function buildStandaloneViewportContent(existingContent = ""): string {
  const tokens = existingContent
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  const pairs = new Map<string, string>();
  for (const token of tokens) {
    const eqIndex = token.indexOf("=");
    if (eqIndex === -1) continue;
    const key = token.slice(0, eqIndex).trim().toLowerCase();
    const val = token.slice(eqIndex + 1).trim();
    if (key) pairs.set(key, val);
  }

  if (!pairs.has("width")) pairs.set("width", "device-width");
  if (!pairs.has("initial-scale")) pairs.set("initial-scale", "1");
  pairs.set("maximum-scale", "1");
  pairs.set("user-scalable", "no");
  if (!pairs.has("viewport-fit")) pairs.set("viewport-fit", "cover");

  return Array.from(pairs.entries())
    .map(([key, val]) => `${key}=${val}`)
    .join(", ");
}

/**
 * Signals the active PWA zoom guard (if running in standalone mode) to normalize
 * viewport scale back to 1.0 after closing the Lightbox or blurring inputs.
 */
export function requestPwaViewportReset(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new Event(PWA_RESET_VIEWPORT_EVENT));
  } catch {
    // Ignore in environments without Event constructor support
  }
}

/**
 * Locks accidental pinch-zoom, double-tap zoom, and input-focus zoom strictly
 * when running as an installed Standalone PWA (iOS & Android).
 *
 * Regular mobile/desktop browsers are completely untouched to preserve WCAG
 * Accessibility and SEO compliance. Inside Standalone PWA, Lightbox photo zoom
 * and all Leaflet / MapLibre maps remain fully interactive.
 */
export function PwaZoomGuard() {
  useEffect(() => {
    if (!isStandalonePwa()) return;

    const html = document.documentElement;
    html.setAttribute("data-pwa-standalone", "true");

    const viewportMeta = document.querySelector<HTMLMetaElement>(
      'meta[name="viewport"]',
    );
    const originalViewport = viewportMeta?.getAttribute("content") ?? null;
    const lockedViewport = buildStandaloneViewportContent(
      originalViewport ?? "",
    );

    if (viewportMeta) {
      viewportMeta.setAttribute("content", lockedViewport);
    }

    let resetTimer: ReturnType<typeof setTimeout> | null = null;

    const resetViewportScale = () => {
      if (!viewportMeta) return;
      const currentScale = window.visualViewport?.scale ?? 1;
      if (currentScale > 1.01) {
        viewportMeta.setAttribute(
          "content",
          "width=device-width, initial-scale=1, maximum-scale=1.0001, user-scalable=no, viewport-fit=cover",
        );
        window.requestAnimationFrame(() => {
          viewportMeta.setAttribute("content", lockedViewport);
        });
      } else {
        viewportMeta.setAttribute("content", lockedViewport);
      }
    };

    // Block WebKit-proprietary page pinch gesture events (does not affect
    // Lightbox PointerEvents or Leaflet/MapLibre TouchEvents).
    const onWebKitGesture = (event: Event) => {
      event.preventDefault();
    };

    // Block multi-touch pinch outside explicit zoomable surfaces (Lightbox & Maps).
    const onTouchMulti = (event: TouchEvent) => {
      if (shouldBlockMultiTouchZoom(event.touches.length, event.target)) {
        event.preventDefault();
      }
    };

    const onDoubleClick = (event: MouseEvent) => {
      if (!isZoomAllowedTarget(event.target)) {
        event.preventDefault();
      }
    };

    const onFocusOut = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        if (resetTimer) clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          resetTimer = null;
          resetViewportScale();
        }, 80);
      }
    };

    const onResetRequest = () => {
      resetViewportScale();
    };

    document.addEventListener("gesturestart", onWebKitGesture, {
      passive: false,
    });
    document.addEventListener("gesturechange", onWebKitGesture, {
      passive: false,
    });
    document.addEventListener("gestureend", onWebKitGesture, {
      passive: false,
    });
    document.addEventListener("touchstart", onTouchMulti, { passive: false });
    document.addEventListener("touchmove", onTouchMulti, { passive: false });
    document.addEventListener("dblclick", onDoubleClick, { passive: false });
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener(PWA_RESET_VIEWPORT_EVENT, onResetRequest);

    return () => {
      if (resetTimer) clearTimeout(resetTimer);
      document.removeEventListener("gesturestart", onWebKitGesture);
      document.removeEventListener("gesturechange", onWebKitGesture);
      document.removeEventListener("gestureend", onWebKitGesture);
      document.removeEventListener("touchstart", onTouchMulti);
      document.removeEventListener("touchmove", onTouchMulti);
      document.removeEventListener("dblclick", onDoubleClick);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener(PWA_RESET_VIEWPORT_EVENT, onResetRequest);

      html.removeAttribute("data-pwa-standalone");
      if (viewportMeta && originalViewport !== null) {
        viewportMeta.setAttribute("content", originalViewport);
      }
    };
  }, []);

  return null;
}
