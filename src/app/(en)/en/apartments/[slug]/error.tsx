"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, Home, RotateCcw, Search } from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";

export default function EnApartmentError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("EN apartment route error:", error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F7F8F5]">
      <Header />
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-16 sm:px-6 sm:py-24">
        <div className="w-full max-w-xl rounded-3xl border border-stone-200/80 bg-white px-6 py-10 text-center shadow-[0_12px_40px_rgba(30,51,42,0.06)] sm:px-10 sm:py-12">
          <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-[#CDA533]/35 bg-[#FAF7EE] shadow-xs">
            <AlertTriangle
              className="h-7 w-7 text-[#B89124]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </div>

          <h1 className="mx-auto max-w-md text-balance font-headline text-2xl font-bold tracking-tight text-[#1E332A] sm:text-[28px] sm:leading-snug">
            Unable to load apartment details
          </h1>

          <p className="mx-auto mt-3 mb-8 max-w-md text-balance text-sm leading-relaxed text-stone-600 sm:text-[15px]">
            Our service is experiencing a temporary interruption. Please try
            reloading or return to the apartment search page.
          </p>

          <div className="flex flex-col items-stretch justify-center gap-2.5 sm:flex-row sm:items-center sm:gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#2D4A3E] px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#1E332A] active:scale-[0.98]"
            >
              <RotateCcw className="h-4 w-4 shrink-0 text-[#F1D47E]" />
              <span>Try again</span>
            </button>

            <Link
              href="/en/search"
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#2D4A3E]/25 bg-white px-5 text-sm font-semibold text-[#1E332A] transition-colors hover:border-[#CDA533] hover:bg-[#FAF7EE] active:scale-[0.98]"
            >
              <Search className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
              <span>Search apartments</span>
            </Link>

            <Link
              href="/en"
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-stone-200 bg-white px-5 text-sm font-semibold text-stone-700 transition-colors hover:border-[#CDA533] hover:bg-[#FAF7EE] hover:text-[#1E332A] active:scale-[0.98]"
            >
              <Home className="h-4 w-4 shrink-0 text-stone-500" />
              <span>Home</span>
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
