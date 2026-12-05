"use client";

import { useEffect, useState } from "react";
import {
  BellRing,
  CheckCircle2,
  Loader2,
  Send,
  ShieldAlert,
} from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type TelegramStatus = {
  configured: boolean;
  enabled: boolean;
  chatIdMasked: string;
  hasCronSecret: boolean;
};

export default function AdminTelegramBotWidget() {
  const { user, userData } = useAuth();
  const { toast } = useToast();
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [busyAction, setBusyAction] = useState<"test" | "digest" | null>(null);

  const isAdmin =
    userData?.role === "admin" || userData?.role === "director";

  useEffect(() => {
    let cancelled = false;
    if (!user || !isAdmin) {
      setLoadingStatus(false);
      return;
    }

    user
      .getIdToken()
      .then((token) =>
        fetch("/api/telegram/admin", {
          headers: { Authorization: `Bearer ${token}` },
        }),
      )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setStatus(data);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingStatus(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, isAdmin]);

  if (!isAdmin) return null;

  const triggerAction = async (action: "test" | "digest") => {
    if (!user || busyAction) return;
    setBusyAction(action);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/telegram/admin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(
          data?.error || "Không thể gửi thông báo Telegram.",
        );
      }

      if (action === "test") {
        toast({
          title: "Đã gửi tin test tới nhóm Telegram!",
          description: "Kiểm tra nhóm quản trị để xác nhận bot đã nhắn.",
        });
      } else {
        const s = data.stats || {};
        toast({
          title: "Đã gửi bản tin tổng hợp Telegram!",
          description: `${s.todayBookingsCount || 0} lịch hôm nay · ${(s.overdueLandlordCount || 0) + (s.dueSoonLandlordCount || 0)} đợt thu HH · ${s.pendingCtvPayoutCount || 0} chi CTV · ${s.expiringLeasesCount || 0} HĐ sắp hết hạn · ${s.newUsersTodayCount || 0} TK mới · ${s.newCtvRequestsTodayCount || 0} đơn CTV.`,
        });
      }
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Gửi Telegram thất bại",
        description:
          error instanceof Error ? error.message : "Vui lòng thử lại.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Card className="border-sky-200/80 bg-gradient-to-r from-sky-50/50 via-white to-white shadow-sm rounded-2xl">
      <CardContent className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
            <Send className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-stone-900">
                Telegram Bot Quản trị
              </h3>
              {loadingStatus ? (
                <Badge variant="outline" className="text-[11px]">
                  Đang kiểm tra…
                </Badge>
              ) : status?.configured ? (
                <Badge
                  variant="outline"
                  className="border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] gap-1"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  Đã kết nối ({status.chatIdMasked})
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="border-amber-200 bg-amber-50 text-amber-800 text-[11px] gap-1"
                >
                  <ShieldAlert className="h-3 w-3" />
                  Chưa cấu hình Token / Chat ID
                </Badge>
              )}
            </div>
            <p className="text-xs text-stone-600 leading-relaxed">
              Tự động báo lịch dẫn khách, phân công, hủy/đổi giờ, đăng ký mới (Thành viên / CTV / Chủ nhà), duyệt tin, Partner Sync &amp; Deal chốt mới về nhóm quản trị.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busyAction !== null || !status?.configured}
            onClick={() => void triggerAction("test")}
            className="h-9 rounded-xl border-sky-200 bg-white text-sky-800 hover:bg-sky-50 gap-1.5 text-xs font-semibold"
          >
            {busyAction === "test" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Gửi tin test
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busyAction !== null || !status?.configured}
            onClick={() => void triggerAction("digest")}
            className="h-9 rounded-xl bg-sky-700 hover:bg-sky-800 text-white gap-1.5 text-xs font-semibold"
          >
            {busyAction === "digest" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <BellRing className="h-3.5 w-3.5" />
            )}
            Gửi bản tin nhắc hạn ngay
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
