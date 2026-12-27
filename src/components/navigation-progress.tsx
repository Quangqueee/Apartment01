"use client";

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ADMIN_PATH } from "@/lib/constants";
import { PageLoading } from "@/components/page-loading";
import { cn } from "@/lib/utils";

type NavProgressContextValue = {
  pending: boolean;
  pendingPath: string | null;
  start: (href: string) => void;
};

const NavProgressContext = createContext<NavProgressContextValue>({
  pending: false,
  pendingPath: null,
  start: () => {},
});

export function useNavProgress() {
  return useContext(NavProgressContext);
}

function parseAppUrl(href: string): { pathname: string; search: string } | null {
  try {
    const url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin) return null;
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return { pathname: url.pathname, search: url.search };
  } catch {
    return null;
  }
}

function isModifiedClick(event: MouseEvent | PointerEvent) {
  return (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  );
}

function shouldHandleAnchor(
  anchor: HTMLAnchorElement,
  event: MouseEvent | PointerEvent,
) {
  if (event.defaultPrevented || isModifiedClick(event)) return false;
  if (anchor.target && anchor.target !== "_self") return false;
  if (anchor.hasAttribute("download")) return false;
  if (anchor.dataset.noNavProgress === "true") return false;
  const href = anchor.getAttribute("href");
  if (!href || href.startsWith("#")) return false;
  return true;
}

export function NavigationProgressProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [pendingPath, setPendingPath] = useState<string | null>(null);
  const [pendingSearch, setPendingSearch] = useState<string | null>(null);
  const [overlay, setOverlay] = useState(false);
  const timeoutRef = useRef<number | null>(null);
  const overlayTimerRef = useRef<number | null>(null);
  const startedFromRef = useRef<string | null>(null);

  const stop = useCallback(() => {
    setPendingPath(null);
    setPendingSearch(null);
    setOverlay(false);
    if (timeoutRef.current) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (overlayTimerRef.current) {
      window.clearTimeout(overlayTimerRef.current);
      overlayTimerRef.current = null;
    }
  }, []);

  const start = useCallback(
    (href: string) => {
      const dest = parseAppUrl(href);
      if (!dest) return;
      const currentPath = window.location.pathname;
      const currentSearch = window.location.search;
      if (dest.pathname === currentPath && dest.search === currentSearch) {
        return;
      }

      startedFromRef.current = `${currentPath}${currentSearch}`;
      setPendingPath(dest.pathname);
      setPendingSearch(dest.search);
      setOverlay(false);

      if (overlayTimerRef.current) window.clearTimeout(overlayTimerRef.current);
      // Chỉ hiện màn hình loading nếu chuyển trang mất > 380ms để tránh chớp trắng khó chịu
      if (dest.pathname !== currentPath) {
        overlayTimerRef.current = window.setTimeout(() => {
          setOverlay(true);
        }, 380);
      }

      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(stop, 10000);
    },
    [stop],
  );

  // Chỉ lắng nghe `click` ở pha bubble (sau khi các nút như So sánh / Yêu thích đã xử lý xong)
  // KHÔNG dùng `pointerdown` để tránh chớp trắng toàn màn hình khi người dùng chạm vào card để lướt trên mobile.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (
        target.closest(
          "button, input, select, textarea, [data-no-nav-progress='true']",
        )
      ) {
        return;
      }
      const anchor = target.closest("a");
      if (!anchor || !shouldHandleAnchor(anchor, event)) return;
      start(anchor.href);
    };

    document.addEventListener("click", onClick, false);
    return () => {
      document.removeEventListener("click", onClick, false);
    };
  }, [start]);

  useEffect(() => () => stop(), [stop]);

  const value = useMemo(
    () => ({ pending: pendingPath !== null, pendingPath, start }),
    [pendingPath, start],
  );

  return (
    <NavProgressContext.Provider value={value}>
      {children}
      <Suspense fallback={null}>
        <NavigationUrlWatcher
          pendingPath={pendingPath}
          pendingSearch={pendingSearch}
          startedFrom={startedFromRef.current}
          onReached={stop}
        />
      </Suspense>
      <RouteScrollReset />
      <NavigationProgressChrome
        pending={pendingPath !== null}
        overlay={overlay}
      />
    </NavProgressContext.Provider>
  );
}

function RouteScrollReset() {
  const pathname = usePathname();
  const prevPathnameRef = useRef(pathname);
  const isPopRef = useRef(false);
  const popTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onPopState = () => {
      isPopRef.current = true;
      if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
      // Auto-clear so a same-pathname Back (e.g. query change) never blocks a later forward push
      popTimerRef.current = window.setTimeout(() => {
        isPopRef.current = false;
        popTimerRef.current = null;
      }, 600);
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (popTimerRef.current) {
        window.clearTimeout(popTimerRef.current);
        popTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (prevPathnameRef.current === pathname) return;
    prevPathnameRef.current = pathname;

    if (isPopRef.current) {
      isPopRef.current = false;
      if (popTimerRef.current) {
        window.clearTimeout(popTimerRef.current);
        popTimerRef.current = null;
      }
      return;
    }

    if (window.location.hash) return;

    const resetScroll = () => {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
      if (document.documentElement.scrollTop > 0) {
        document.documentElement.scrollTop = 0;
      }
      if (document.body.scrollTop > 0) {
        document.body.scrollTop = 0;
      }
    };

    resetScroll();
    const rafId = window.requestAnimationFrame(() => {
      if (window.scrollY > 0) resetScroll();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [pathname]);

  return null;
}

function NavigationUrlWatcher({
  pendingPath,
  pendingSearch,
  startedFrom,
  onReached,
}: {
  pendingPath: string | null;
  pendingSearch: string | null;
  startedFrom: string | null;
  onReached: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const normalizedSearch = search ? `?${search}` : "";

  useEffect(() => {
    if (!pendingPath) return;
    const current = `${pathname}${normalizedSearch}`;
    const dest = `${pendingPath}${pendingSearch ?? ""}`;
    const moved = Boolean(startedFrom && current !== startedFrom);
    if (current !== dest && !moved) return;

    const timer = window.setTimeout(onReached, 120);
    return () => window.clearTimeout(timer);
  }, [
    onReached,
    normalizedSearch,
    pathname,
    pendingPath,
    pendingSearch,
    startedFrom,
  ]);

  return null;
}

function NavigationProgressChrome({
  pending,
  overlay,
}: {
  pending: boolean;
  overlay: boolean;
}) {
  const pathname = usePathname();
  const isAdmin = pathname.startsWith(`/${ADMIN_PATH}`);

  return (
    <>
      <div
        className={cn(
          "pointer-events-none fixed left-0 right-0 z-[80] h-[2.5px] overflow-hidden transition-opacity duration-200",
          pending ? "opacity-100" : "opacity-0",
        )}
        style={{ top: "var(--safe-top)" }}
        aria-hidden
      >
        {pending ? (
          <div className="nav-progress-bar h-full bg-[#cda533]" />
        ) : null}
      </div>
      {pending && overlay ? (
        <div
          className={cn(
            "pointer-events-none fixed inset-x-0 z-[55] flex items-center justify-center overflow-x-hidden bg-[#FBF8F3]/85 backdrop-blur-xs transition-opacity duration-200",
            isAdmin
              ? "inset-0"
              : "top-0 bottom-[calc(var(--mobile-nav-height)+var(--safe-bottom))] md:bottom-0",
          )}
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <PageLoading className="min-h-0 py-0" />
        </div>
      ) : null}
    </>
  );
}
