/**
 * iOS-safe background scroll lock utilities for mobile drawers and modals.
 *
 * Unlike `overflow: hidden` on `html`/`body` (which fails to stop touch scroll
 * on iOS WebKit and desyncs fixed layers), pinning `body` with `position: fixed;
 * top: -scrollY` reliably locks touch scrolling while preserving exact scroll
 * position on in-place close — and avoids pulling a newly navigated page back
 * to the previous page's scroll offset.
 */

export interface ScrollRestoreDecisionInput {
  lockedHref: string;
  currentHref: string;
  isNavigating?: boolean;
}

/**
 * Returns true only when the overlay was closed in-place on the same route.
 * Returns false whenever the user navigated to a new route so the next page
 * never gets pulled down to the previous page's scroll position.
 */
export function shouldRestoreScrollAfterUnlock({
  lockedHref,
  currentHref,
  isNavigating = false,
}: ScrollRestoreDecisionInput): boolean {
  if (isNavigating) return false;
  return lockedHref === currentHref;
}

export function isDifferentAppRoute(
  targetHref: string,
  currentPathname: string,
): boolean {
  if (!targetHref || targetHref.startsWith("#")) return false;
  if (
    targetHref.startsWith("http://") ||
    targetHref.startsWith("https://") ||
    targetHref.startsWith("tel:") ||
    targetHref.startsWith("mailto:")
  ) {
    return false;
  }
  const cleanTarget = targetHref.split(/[?#]/)[0] || "/";
  return cleanTarget !== currentPathname;
}

export interface BackgroundScrollLockHandle {
  release: (options?: { isNavigating?: boolean }) => void;
}

/**
 * Locks background page scroll safely on iOS/Android mobile & PWA without
 * mutating `document.documentElement.style.overflow` or restoring `"unset"`.
 */
export function lockBackgroundScroll(): BackgroundScrollLockHandle {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { release: () => {} };
  }

  const body = document.body;
  const lockedScrollY = window.scrollY || window.pageYOffset || 0;
  const lockedHref = `${window.location.pathname}${window.location.search}`;

  const prevOverflow = body.style.overflow;
  const prevPosition = body.style.position;
  const prevTop = body.style.top;
  const prevLeft = body.style.left;
  const prevRight = body.style.right;
  const prevWidth = body.style.width;

  body.style.overflow = "hidden";
  body.style.position = "fixed";
  body.style.top = `-${lockedScrollY}px`;
  body.style.left = "0";
  body.style.right = "0";
  body.style.width = "100%";

  let released = false;

  return {
    release(options) {
      if (released) return;
      released = true;

      body.style.overflow = prevOverflow;
      body.style.position = prevPosition;
      body.style.top = prevTop;
      body.style.left = prevLeft;
      body.style.right = prevRight;
      body.style.width = prevWidth;

      const currentHref = `${window.location.pathname}${window.location.search}`;
      if (
        shouldRestoreScrollAfterUnlock({
          lockedHref,
          currentHref,
          isNavigating: Boolean(options?.isNavigating),
        }) &&
        lockedScrollY > 0
      ) {
        window.scrollTo({
          top: lockedScrollY,
          left: 0,
          behavior: "instant" as ScrollBehavior,
        });
      }
    },
  };
}
