"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";

export default function DesktopScrollTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setVisible(window.scrollY > 420);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Lướt lên đầu trang"
      title="Lên đầu trang"
      className={cn(
        "hidden lg:flex fixed bottom-28 right-[42px] z-30 h-11 w-11 items-center justify-center rounded-full bg-stone-900 text-white shadow-[0_8px_24px_rgba(0,0,0,0.22)] ring-1 ring-white/15 transition-all duration-300 hover:-translate-y-0.5 hover:bg-[#1B3A2F] active:scale-95",
        visible
          ? "opacity-100 translate-y-0 pointer-events-auto"
          : "opacity-0 translate-y-4 pointer-events-none",
      )}
    >
      <ArrowUp className="h-5 w-5" />
    </button>
  );
}
