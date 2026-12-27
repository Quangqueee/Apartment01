"use client";

import { useState, useEffect, Suspense, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowUpDown, Loader2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SORT_OPTIONS } from "@/lib/constants";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { useSearchDraft } from "@/components/search-draft-context";

const SORT_LABELS_EN: Record<string, string> = {
  newest: "Newest",
  available: "Earliest available",
  "price-asc": "Price: Low to High",
  "price-desc": "Price: High to Low",
};

function SortControlsFallback() {
  return (
    <div className="h-10 w-[210px] animate-pulse rounded-full bg-stone-100" />
  );
}

function SortControlsInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const sharedDraft = useSearchDraft();
  const { locale } = useLocaleCurrency();
  const isEn = locale === "en";

  const [isMounted, setIsMounted] = useState(false);
  const [localPending, startLocalTransition] = useTransition();
  const urlSort = searchParams.get("sort") || "newest";
  const [optimisticSort, setOptimisticSort] = useState(urlSort);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    setOptimisticSort(urlSort);
  }, [urlSort]);

  const currentSort = sharedDraft ? sharedDraft.activeSort : optimisticSort;
  const isPending = sharedDraft ? sharedDraft.isSortPending : localPending;

  const buildStandaloneHref = (value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("page");
    params.delete("cursor");
    params.delete("before");

    if (value && value !== "newest") {
      params.set("sort", value);
    } else {
      params.delete("sort");
    }

    // Keep `/` static: sort changes go to the search page.
    const targetPath = pathname === "/" ? "/tim-kiem" : pathname;
    const query = params.toString();
    return query ? `${targetPath}?${query}` : targetPath;
  };

  const handleOpenChange = (open: boolean) => {
    if (!open) return;
    if (sharedDraft) {
      sharedDraft.prefetchSortOptions();
      return;
    }
    for (const opt of SORT_OPTIONS) {
      if (opt.value === currentSort) continue;
      router.prefetch(buildStandaloneHref(opt.value));
    }
  };

  const handleSortChange = (value: string) => {
    if (value === currentSort) return;
    if (sharedDraft) {
      sharedDraft.applySort(value);
      return;
    }
    setOptimisticSort(value);
    const href = buildStandaloneHref(value);
    startLocalTransition(() => {
      router.push(href, { scroll: false });
    });
  };

  if (!isMounted) {
    return <SortControlsFallback />;
  }

  return (
    <Select
      value={currentSort}
      onValueChange={handleSortChange}
      onOpenChange={handleOpenChange}
    >
      <SelectTrigger
        id="sort-by"
        aria-label={isEn ? "Sort results" : "Sắp xếp kết quả"}
        aria-busy={isPending}
        className="h-10 w-auto min-w-0 max-w-full sm:min-w-[205px] gap-2 rounded-full border-stone-200/90 bg-white px-3.5 sm:px-4 text-sm text-stone-800 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-colors hover:border-stone-300 hover:bg-stone-50/70 focus:ring-[#1B3A2F]/20"
      >
        <div className="flex items-center gap-1.5 truncate">
          {isPending ? (
            <Loader2
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2D4A3E]"
            />
          ) : (
            <ArrowUpDown
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0 text-stone-500"
            />
          )}
          <span className="text-stone-500">{isEn ? "Sort:" : "Sắp xếp:"}</span>
          <span className="truncate font-semibold text-stone-900">
            <SelectValue placeholder={isEn ? "Newest" : "Mới nhất"} />
          </span>
        </div>
      </SelectTrigger>
      <SelectContent
        align="end"
        className="z-[100] border-stone-200 bg-white shadow-lg"
      >
        {SORT_OPTIONS.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {isEn ? SORT_LABELS_EN[opt.value] || opt.label : opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function SortControls() {
  return (
    <Suspense fallback={<SortControlsFallback />}>
      <SortControlsInner />
    </Suspense>
  );
}
