"use client";

import Link from "next/link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  APARTMENT_CATEGORIES,
  PRICE_RANGES,
  ROOM_TYPES,
} from "@/lib/constants";
import { buildSearchHref } from "@/lib/districts";
import type { CustomerPreferenceProfile } from "@/lib/customer-operations";
import {
  ClipboardCopy,
  ExternalLink,
  MapPin,
  Phone,
  SlidersHorizontal,
  User,
  Wallet,
  BedDouble,
  CalendarClock,
  Sparkles,
  FileText,
  Building2,
} from "lucide-react";
import { ZaloSvgIcon } from "@/components/icons/zalo-icon";

export type CustomerPreferenceDetailTarget = {
  displayName: string;
  phoneNumber?: string;
  email?: string;
  sourceLabel?: string;
  referralName?: string;
  createdAt?: string | null;
  needs?: string;
  careNotes?: string;
  preferenceProfile?: CustomerPreferenceProfile | null;
};

function normalizeZaloPhone(phone?: string) {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("84") && digits.length >= 10) return `0${digits.slice(2)}`;
  return digits;
}

export function CustomerPreferenceModal({
  target,
  open,
  onOpenChange,
  onCopyPhone,
}: {
  target: CustomerPreferenceDetailTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCopyPhone?: (phone: string) => void;
}) {
  if (!target) return null;

  const pref = target.preferenceProfile || null;
  const zaloPhone = normalizeZaloPhone(target.phoneNumber);
  const budgetLabel = pref?.budget
    ? PRICE_RANGES.find((r) => r.value === pref.budget)?.label || pref.budget
    : "";

  const matchedSearchHref = pref
    ? buildSearchHref({
        districts: pref.districts,
        category: pref.categories.join(",") || undefined,
        roomType: pref.roomTypes.join(",") || undefined,
        price: pref.budget || undefined,
      })
    : null;

  const hasStructuredPref = Boolean(
    pref &&
      (pref.districts.length ||
        pref.categories.length ||
        pref.roomTypes.length ||
        pref.budget ||
        pref.moveInDate ||
        pref.amenities.length ||
        pref.notes),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="dialog-sheet-mobile rounded-t-3xl sm:rounded-2xl max-h-[90dvh] max-w-2xl overflow-y-auto overscroll-contain bg-white p-0 pb-[max(1rem,var(--safe-bottom))] sm:pb-0">
        <div className="border-b border-stone-100 bg-stone-50/70 px-6 py-5">
          <DialogHeader>
            <div className="flex flex-wrap items-center gap-2">
              <DialogTitle className="text-lg font-bold text-stone-900">
                Hồ sơ nhu cầu khách hàng
              </DialogTitle>
              {target.sourceLabel && (
                <Badge variant="outline" className="text-[11px] font-semibold">
                  {target.sourceLabel}
                </Badge>
              )}
            </div>
            <DialogDescription className="text-xs text-stone-500">
              {target.displayName || "Chưa có tên khách"}
              {target.referralName ? ` · CTV giới thiệu: ${target.referralName}` : ""}
              {target.createdAt
                ? ` · Tạo ngày ${new Date(target.createdAt).toLocaleDateString("vi-VN", {
                    timeZone: "Asia/Bangkok",
                  })}`
                : ""}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="space-y-5 p-6">
          {/* Phần 1: Thông tin liên hệ */}
          <section className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-500">
              <User className="h-3.5 w-3.5" />
              1. Thông tin liên hệ
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-stone-200/80 bg-stone-50/50 px-3.5 py-2.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
                  Họ và tên
                </span>
                <p className="mt-0.5 text-sm font-semibold text-stone-900">
                  {target.displayName || "--"}
                </p>
              </div>
              <div className="rounded-xl border border-stone-200/80 bg-stone-50/50 px-3.5 py-2.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
                  Số điện thoại / Zalo
                </span>
                <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-bold text-blue-700">
                    {target.phoneNumber || "--"}
                  </span>
                  {target.phoneNumber && (
                    <div className="flex items-center gap-1">
                      {onCopyPhone && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => onCopyPhone(target.phoneNumber!)}
                        >
                          <ClipboardCopy className="mr-1 h-3 w-3" />
                          Copy
                        </Button>
                      )}
                      <a
                        href={`tel:${target.phoneNumber}`}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <Phone className="h-3 w-3" />
                        Gọi
                      </a>
                      {zaloPhone && (
                        <a
                          href={`https://zalo.me/${zaloPhone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <ZaloSvgIcon size={14} className="shrink-0" />
                          Zalo
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {target.email && (
                <div className="rounded-xl border border-stone-200/80 bg-stone-50/50 px-3.5 py-2.5 sm:col-span-2">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Email
                  </span>
                  <p className="mt-0.5 text-sm font-medium text-stone-800 break-all">
                    {target.email}
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* Phần 2: Form chi tiết Hồ sơ nhu cầu */}
          <section className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-500">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              2. Chi tiết nhu cầu thuê căn hộ
            </h3>

            {hasStructuredPref && pref ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-stone-200/80 bg-white px-3.5 py-3">
                  <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    <Building2 className="h-3 w-3" />
                    Hạng mục quan tâm
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {pref.categories.length > 0 ? (
                      pref.categories.map((cat) => (
                        <Badge
                          key={cat}
                          variant="secondary"
                          className="text-xs font-semibold"
                        >
                          {APARTMENT_CATEGORIES.find((c) => c.value === cat)?.label ||
                            cat}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-stone-400">Chưa chọn</span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-stone-200/80 bg-white px-3.5 py-3">
                  <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    <MapPin className="h-3 w-3" />
                    Khu vực ưu tiên
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {pref.districts.length > 0 ? (
                      pref.districts.map((d) => (
                        <Badge
                          key={d}
                          variant="secondary"
                          className="text-xs font-semibold"
                        >
                          {d}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-stone-400">Chưa chọn</span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-stone-200/80 bg-white px-3.5 py-3">
                  <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    <BedDouble className="h-3 w-3" />
                    Loại phòng
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {pref.roomTypes.length > 0 ? (
                      pref.roomTypes.map((r) => (
                        <Badge
                          key={r}
                          variant="secondary"
                          className="text-xs font-semibold"
                        >
                          {ROOM_TYPES.find((x) => x.value === r)?.label || r}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-stone-400">Chưa chọn</span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-stone-200/80 bg-white px-3.5 py-3">
                  <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    <Wallet className="h-3 w-3" />
                    Ngân sách dự kiến / tháng
                  </span>
                  <p className="mt-1.5 text-sm font-bold text-stone-900">
                    {budgetLabel || <span className="text-xs font-normal text-stone-400">Chưa chọn</span>}
                  </p>
                </div>

                <div className="rounded-xl border border-stone-200/80 bg-white px-3.5 py-3">
                  <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    <CalendarClock className="h-3 w-3" />
                    Ngày dự kiến chuyển vào
                  </span>
                  <p className="mt-1.5 text-sm font-semibold text-stone-900">
                    {pref.moveInDate || <span className="text-xs font-normal text-stone-400">Chưa chọn</span>}
                  </p>
                </div>

                <div className="rounded-xl border border-stone-200/80 bg-white px-3.5 py-3">
                  <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    <Sparkles className="h-3 w-3" />
                    Tiện ích &amp; yêu cầu ưu tiên
                  </span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {pref.amenities.length > 0 ? (
                      pref.amenities.map((a) => (
                        <Badge
                          key={a}
                          variant="outline"
                          className="border-amber-200 bg-amber-50/70 text-xs font-semibold text-amber-900"
                        >
                          {a}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-stone-400">Không yêu cầu riêng</span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 px-3.5 py-3 sm:col-span-2">
                  <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    <FileText className="h-3 w-3" />
                    Ghi chú của khách hàng
                  </span>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-stone-800 leading-relaxed">
                    {pref.notes || target.needs || (
                      <span className="text-xs text-stone-400">Không có ghi chú thêm</span>
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 p-4 text-sm text-stone-700 whitespace-pre-wrap">
                {target.needs || "Khách hàng chưa cập nhật hồ sơ nhu cầu chi tiết."}
              </div>
            )}

            {target.careNotes && (
              <div className="rounded-xl border border-blue-100 bg-blue-50/50 px-3.5 py-3">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-blue-600">
                  Ghi chú chăm sóc nội bộ
                </span>
                <p className="mt-1 whitespace-pre-wrap text-sm text-blue-950">
                  {target.careNotes}
                </p>
              </div>
            )}
          </section>

          {/* Footer hành động nhanh */}
          <div className="flex flex-col-reverse gap-2 border-t border-stone-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Đóng
            </Button>
            {matchedSearchHref && (
              <Button asChild className="gap-1.5">
                <Link
                  href={matchedSearchHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Tìm căn hộ khớp nhu cầu của khách
                  <ExternalLink className="h-4 w-4" />
                </Link>
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
