"use client";

import { Copy } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { getReadableListingCode } from "@/lib/source-code";

export function ListingReference({ code, className = "", compactLegacy = true, wrap = false }: { code?: string | null; className?: string; compactLegacy?: boolean; wrap?: boolean }) {
  const { toast } = useToast();
  const fullCode = code?.trim() || "";
  const readableCode = (compactLegacy ? getReadableListingCode(fullCode) : fullCode) || "N/A";

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(fullCode);
      toast({ title: "Đã sao chép mã căn đầy đủ" });
    } catch {
      toast({ variant: "destructive", title: "Không thể sao chép mã căn" });
    }
  };

  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <span className={`${wrap ? "min-w-0 break-all whitespace-normal" : "whitespace-nowrap"} ${className}`} title={fullCode || undefined}>{readableCode}</span>
      {fullCode && fullCode !== "N/A" && fullCode !== "Chưa cấp mã" && (
        <button
          type="button"
          onClick={copyCode}
          title="Sao chép mã căn đầy đủ"
          aria-label={`Sao chép mã căn đầy đủ ${fullCode}`}
          className="shrink-0 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      )}
    </span>
  );
}
