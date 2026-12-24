"use client";

import { useState } from "react";
import { CloudUpload, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { auth } from "@/firebase";
import { cn } from "@/lib/utils";

interface SyncIndexButtonProps {
  className?: string;
  rebuildFromFirestore?: boolean;
  onSynced?: (result: {
    ok: boolean;
    count: number;
    generatedAt: number;
    source: "ram" | "firestore";
  }) => void;
}

export function SyncIndexButton({
  className,
  rebuildFromFirestore = false,
  onSynced,
}: SyncIndexButtonProps) {
  const { toast } = useToast();
  const [syncing, setSyncing] = useState(false);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        toast({
          title: "Chưa đăng nhập",
          description: "Vui lòng đăng nhập lại trước khi đồng bộ.",
          variant: "destructive",
        });
        return;
      }

      const res = await fetch("/api/admin/sync-index", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ rebuildFromFirestore }),
      });

      const data = (await res.json().catch(() => null)) as
        | {
            ok?: boolean;
            count?: number;
            generatedAt?: number;
            source?: "ram" | "firestore";
            error?: string;
          }
        | null;

      if (!res.ok || !data?.ok) {
        throw new Error(
          data?.error || "Không thể đồng bộ chỉ mục công khai.",
        );
      }

      const count = typeof data.count === "number" ? data.count : 0;
      const source = data.source === "firestore" ? "firestore" : "ram";
      toast({
        title: "Đã đồng bộ chỉ mục",
        description: `Đã lưu ${count.toLocaleString("vi-VN")} căn hộ (${source === "ram" ? "từ RAM · 0 reads" : "từ Firestore"}).`,
      });

      onSynced?.({
        ok: true,
        count,
        generatedAt: data.generatedAt ?? Date.now(),
        source,
      });
    } catch (error) {
      toast({
        title: "Đồng bộ thất bại",
        description:
          error instanceof Error
            ? error.message
            : "Không thể đồng bộ chỉ mục công khai.",
        variant: "destructive",
      });
    } finally {
      setSyncing(false);
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={handleSync}
      disabled={syncing}
      className={cn("shrink-0 h-8 text-xs", className)}
      title="Đẩy ngay danh sách căn hộ từ RAM lên Cloud Storage (0 lượt đọc Firestore)"
    >
      {syncing ? (
        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
      ) : (
        <CloudUpload className="mr-1.5 h-3.5 w-3.5" />
      )}
      {syncing ? "Đang đồng bộ..." : "Đồng bộ ngay"}
    </Button>
  );
}
