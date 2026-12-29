"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, MapPin } from "lucide-react";
import { DISTRICT_LANDINGS } from "@/lib/districts";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { localizeDistrictName } from "@/lib/i18n";
import { localizeHref } from "@/lib/i18n-routes";
import { cn } from "@/lib/utils";

export default function DistrictNav({
  onNavigate,
  variant = "desktop",
  tone = "dark",
  label = "Theo Quận",
}: {
  onNavigate?: () => void;
  variant?: "desktop" | "mobile";
  tone?: "light" | "dark";
  label?: string;
}) {
  const pathname = usePathname();
  const { locale } = useLocaleCurrency();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const hoverOpenedAtRef = useRef(0);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (variant === "mobile") {
    return (
      <div ref={wrapRef} className="overflow-hidden rounded-2xl border border-stone-200/80 bg-white">
        <button
          type="button"
          aria-expanded={open}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => setOpen((value) => !value)}
          className="flex min-h-[52px] w-full items-center gap-3 px-3.5 py-2.5 text-left font-semibold text-stone-800 transition-colors active:bg-stone-50"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2D4A3E]/10 text-[#2D4A3E]">
            <MapPin size={18} />
          </div>
          <span className="flex-1 text-[15px]">{label}</span>
          <ChevronDown
            className={cn(
              "h-4 w-4 text-stone-400 transition-transform duration-200",
              open && "rotate-180 text-[#2D4A3E]",
            )}
          />
        </button>
        {open ? (
          <div className="grid grid-cols-2 gap-1.5 border-t border-stone-100 bg-[#FAFAF8] p-2.5">
            {DISTRICT_LANDINGS.map((item) => {
              const href = localizeHref(`/${item.slug}`, locale);
              const active = pathname === href;
              return (
                <Link
                  key={item.slug}
                  href={href}
                  onClick={(event) => {
                    event.stopPropagation();
                    onNavigate?.();
                  }}
                  className={cn(
                    "flex min-h-[38px] items-center rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors",
                    active
                      ? "bg-[#2D4A3E] font-semibold text-white shadow-xs"
                      : "bg-white text-stone-700 ring-1 ring-stone-200/70 hover:bg-stone-50",
                  )}
                >
                  {localizeDistrictName(item.name, locale)}
                </Link>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      ref={wrapRef}
      className="relative"
      onMouseEnter={() => {
        if (!open) hoverOpenedAtRef.current = Date.now();
        setOpen(true);
      }}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          if (open && Date.now() - hoverOpenedAtRef.current < 350) {
            return;
          }
          setOpen((value) => !value);
        }}
        className={cn(
          "relative flex items-center gap-1.5 py-1.5 text-sm font-medium transition-colors duration-200 whitespace-nowrap",
          tone === "light" &&
            "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:origin-left after:rounded-full after:bg-[#F1D47E] after:transition-transform after:duration-200 after:ease-out",
          open ||
            DISTRICT_LANDINGS.some(
              (item) => pathname === localizeHref(`/${item.slug}`, locale),
            )
            ? tone === "light"
              ? "font-semibold text-[#F1D47E] after:scale-x-100"
              : "text-gray-900"
            : tone === "light"
              ? "text-stone-100 hover:text-[#F1D47E] after:scale-x-0 hover:after:scale-x-100"
              : "text-gray-600 hover:text-gray-900",
        )}
      >
        {label}
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>
      <div
        role="menu"
        className={cn(
          "absolute left-1/2 top-full z-50 w-[min(92vw,520px)] -translate-x-1/2 pt-3",
          open ? "visible pointer-events-auto" : "invisible pointer-events-none",
        )}
      >
        <div
          className={cn(
            "overflow-x-hidden rounded-2xl p-3 shadow-2xl transition-all",
            tone === "light"
              ? "border border-[#CDA533]/25 bg-[#1E332A] text-stone-100 shadow-black/35"
              : "border border-stone-200 bg-white text-stone-700 shadow-black/10",
            open ? "translate-y-0 opacity-100" : "-translate-y-1 opacity-0",
          )}
        >
        <p
          className={cn(
            "mb-2 px-2 text-[11px] font-semibold uppercase tracking-wider",
            tone === "light" ? "text-[#E6CA78]" : "text-stone-400",
          )}
        >
          {locale === "en" ? "Apartments by district in Hanoi" : "Căn hộ theo quận tại Hà Nội"}
        </p>
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
          {DISTRICT_LANDINGS.map((item) => {
            const href = localizeHref(`/${item.slug}`, locale);
            const active = pathname === href;
            return (
              <Link
                key={item.slug}
                href={href}
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onNavigate?.();
                }}
                className={cn(
                  "rounded-xl px-3 py-2 text-sm transition-colors",
                  active
                    ? tone === "light"
                      ? "bg-[#CDA533]/20 font-semibold text-[#F1D47E]"
                      : "bg-[#2D4A3E]/10 font-semibold text-[#2D4A3E]"
                    : tone === "light"
                      ? "text-stone-100 hover:bg-white/10 hover:text-white"
                      : "text-stone-700 hover:bg-stone-50",
                )}
              >
                {localizeDistrictName(item.name, locale)}
              </Link>
            );
          })}
        </div>
        </div>
      </div>
    </div>
  );
}
