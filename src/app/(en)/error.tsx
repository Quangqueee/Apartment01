"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RefreshCw, Home } from "lucide-react";

function isChunkLoadError(error: Error): boolean {
  const msg = `${error?.name || ""} ${error?.message || ""}`;
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    msg,
  );
}

export default function EnAppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("EN route error:", error);
    if (isChunkLoadError(error)) {
      const key = "hr_chunk_reload_at";
      const last = Number(sessionStorage.getItem(key) || "0");
      if (Date.now() - last > 30_000) {
        sessionStorage.setItem(key, String(Date.now()));
        window.location.reload();
      }
    }
  }, [error]);

  return (
    <main className="flex min-h-[70dvh] flex-col items-center justify-center bg-[#FBF8F3] px-4 py-16 text-center">
      <div className="mx-auto max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
        <h1 className="font-headline text-xl font-bold text-[#1E332A]">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Please try reloading the page or return to the English homepage. If a
          new version was just deployed, reloading will resolve it right away.
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-[#2D4A3E] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1E332A]"
          >
            <RefreshCw className="h-4 w-4" />
            Try again
          </button>
          <Link
            href="/en"
            prefetch={false}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-stone-200 bg-white px-5 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-50"
          >
            <Home className="h-4 w-4" />
            English Home
          </Link>
        </div>
      </div>
    </main>
  );
}
