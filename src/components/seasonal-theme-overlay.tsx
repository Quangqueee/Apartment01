"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type {
  SeasonalOrnamentType,
  SeasonalThemeTemplate,
} from "@/lib/seasonal-theme";
import { useLocaleCurrency } from "@/context/locale-currency-context";

const BUILTIN_BANNER_EN: Record<string, { badge: string; text: string }> = {
  noel: {
    badge: "Merry Christmas",
    text: "Season's greetings — Discover warm, welcoming homes in the heart of Hanoi with Hanoi Residences.",
  },
  tet: {
    badge: "Happy New Year",
    text: "Wishing you a prosperous Lunar New Year — Find your ideal home in Hanoi to start the year right.",
  },
};

const PARTICLES = [
  { left: "4%", size: 11, delay: "0s", dur: "11s", opacity: 0.72 },
  { left: "11%", size: 8, delay: "2.4s", dur: "14s", opacity: 0.55 },
  { left: "18%", size: 13, delay: "1.1s", dur: "12.5s", opacity: 0.68 },
  { left: "26%", size: 9, delay: "4.2s", dur: "15s", opacity: 0.5 },
  { left: "34%", size: 12, delay: "0.7s", dur: "13s", opacity: 0.65 },
  { left: "42%", size: 8, delay: "3.1s", dur: "16s", opacity: 0.48 },
  { left: "51%", size: 11, delay: "1.8s", dur: "11.5s", opacity: 0.7 },
  { left: "59%", size: 9, delay: "5.0s", dur: "14.5s", opacity: 0.52 },
  { left: "67%", size: 13, delay: "0.3s", dur: "12s", opacity: 0.65 },
  { left: "75%", size: 8, delay: "2.9s", dur: "15.5s", opacity: 0.5 },
  { left: "83%", size: 11, delay: "1.5s", dur: "13.5s", opacity: 0.66 },
  { left: "91%", size: 9, delay: "3.8s", dur: "12.8s", opacity: 0.58 },
  { left: "96%", size: 12, delay: "0.9s", dur: "14.2s", opacity: 0.62 },
];

function OrnamentIcon({
  kind,
  accentColor,
}: {
  kind: SeasonalOrnamentType;
  accentColor: string;
}) {
  if (kind === "none") return null;
  if (kind === "holly") {
    return (
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M12 3L14.2 8.2L19.8 8.7L15.5 12.3L16.8 17.8L12 14.9L7.2 17.8L8.5 12.3L4.2 8.7L9.8 8.2L12 3Z"
          fill="#e6c25b"
        />
        <circle cx="12" cy="19.5" r="2.2" fill={accentColor} />
        <circle cx="8.6" cy="18.6" r="1.6" fill="#4ade80" />
        <circle cx="15.4" cy="18.6" r="1.6" fill="#4ade80" />
      </svg>
    );
  }
  if (kind === "blossom") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <circle cx="12" cy="6.5" r="3.2" fill="#fde047" />
        <circle cx="17.2" cy="10.3" r="3.2" fill="#fde047" />
        <circle cx="15.2" cy="16.4" r="3.2" fill="#fde047" />
        <circle cx="8.8" cy="16.4" r="3.2" fill="#fde047" />
        <circle cx="6.8" cy="10.3" r="3.2" fill="#fde047" />
        <circle cx="12" cy="12" r="2.6" fill={accentColor} />
      </svg>
    );
  }
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z"
        fill="#f5d57a"
      />
    </svg>
  );
}

function ParticleSvg({
  effect,
  size,
  accentColor,
  secondaryColor,
  idx,
}: {
  effect: SeasonalThemeTemplate["effect"];
  size: number;
  accentColor: string;
  secondaryColor: string;
  idx: number;
}) {
  if (effect === "snow") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 2V22M2 12H22M4.93 4.93L19.07 19.07M19.07 4.93L4.93 19.07"
          stroke="white"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (effect === "petals") {
    const fill = idx % 2 === 0 ? "#fda4af" : "#fde047";
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path
          d="M12 3C16 7 19 12 12 21C5 12 8 7 12 3Z"
          fill={fill}
        />
      </svg>
    );
  }
  if (effect === "confetti") {
    const palette = [accentColor, secondaryColor, "#e6c25b", "#ffffff"];
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
        <rect
          x="3"
          y="3"
          width="10"
          height="6"
          rx="1.5"
          transform={`rotate(${(idx * 37) % 180} 8 8)`}
          fill={palette[idx % palette.length]}
        />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path
        d="M12 2L14 10L22 12L14 14L12 22L10 14L2 12L10 10L12 2Z"
        fill="#f6d87d"
      />
    </svg>
  );
}

export function SeasonalTopBanner({
  template,
}: {
  template: SeasonalThemeTemplate | null;
}) {
  const { locale } = useLocaleCurrency();
  const [bannerClosed, setBannerClosed] = useState(false);
  const bannerRef = useRef<HTMLDivElement | null>(null);

  const enFallback =
    template && locale === "en" ? BUILTIN_BANNER_EN[template.id] : undefined;
  const badgeText = !template
    ? ""
    : locale === "en" && enFallback && template.builtIn
      ? enFallback.badge
      : template.bannerBadge;
  const bannerBody = !template
    ? ""
    : locale === "en" && enFallback && template.builtIn
      ? enFallback.text
      : template.bannerText;
  const showBanner = Boolean(
    template &&
      template.bannerEnabled &&
      !bannerClosed &&
      (badgeText || bannerBody),
  );

  // Sync actual rendered banner height to :root `--seasonal-banner-height` (0 network cost)
  // so Hero & sticky bars smoothly adjust when seasonal banner is shown or dismissed.
  useEffect(() => {
    const root = document.documentElement;
    if (!showBanner) {
      root.style.setProperty("--seasonal-banner-height", "0px");
      return;
    }

    const el = bannerRef.current;
    const syncHeight = () => {
      const h = el ? Math.ceil(el.getBoundingClientRect().height) : 0;
      root.style.setProperty("--seasonal-banner-height", `${Math.max(0, h)}px`);
    };

    syncHeight();

    if (el && typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(syncHeight);
      observer.observe(el);
      return () => {
        observer.disconnect();
        root.style.setProperty("--seasonal-banner-height", "0px");
      };
    }

    return () => {
      root.style.setProperty("--seasonal-banner-height", "0px");
    };
  }, [showBanner]);

  if (!template || !showBanner) return null;

  return (
    <div
      ref={bannerRef}
      className="relative z-50 border-b border-white/15 text-white"
      style={{
        background: `linear-gradient(90deg, ${template.secondaryColor} 0%, #1c1917 48%, ${template.accentColor} 100%)`,
      }}
    >
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-1.5 text-xs sm:text-[13px]">
        <div className="flex min-w-0 flex-1 items-center justify-center gap-2 text-center">
          <OrnamentIcon
            kind={template.cornerOrnament}
            accentColor={template.accentColor}
          />
          {badgeText && (
            <span className="shrink-0 rounded-full border border-[#e6c25b]/50 bg-[#e6c25b]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#f7df94] sm:text-[11px]">
              {badgeText}
            </span>
          )}
          {bannerBody && (
            <span className="truncate font-medium text-white/95">
              {bannerBody}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setBannerClosed(true)}
          aria-label={locale === "en" ? "Dismiss announcement" : "Ẩn thông báo lễ hội"}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/75 transition-colors hover:bg-white/15 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function SeasonalThemeOverlay({
  template,
}: {
  template: SeasonalThemeTemplate | null;
}) {
  if (!template || template.effect === "none") return null;

  return (
    <>
      <style>{`
        @keyframes hr-seasonal-fall {
          0% {
            transform: translate3d(0, -10vh, 0) rotate(0deg);
            opacity: 0;
          }
          10% {
            opacity: var(--hr-p-op, 0.65);
          }
          88% {
            opacity: var(--hr-p-op, 0.65);
          }
          100% {
            transform: translate3d(26px, 105vh, 0) rotate(220deg);
            opacity: 0;
          }
        }
      `}</style>

      {/* Lightweight pure-CSS falling particles (non-blocking, reduced-motion safe) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-30 overflow-hidden motion-reduce:hidden"
      >
        {PARTICLES.map((p, idx) => (
          <span
            key={idx}
            className="absolute top-0 select-none drop-shadow-[0_1px_3px_rgba(0,0,0,0.35)]"
            style={
              {
                left: p.left,
                "--hr-p-op": p.opacity,
                animation: `hr-seasonal-fall ${p.dur} linear ${p.delay} infinite`,
              } as React.CSSProperties
            }
          >
            <ParticleSvg
              effect={template.effect}
              size={p.size}
              accentColor={template.accentColor}
              secondaryColor={template.secondaryColor}
              idx={idx}
            />
          </span>
        ))}
      </div>
    </>
  );
}
