"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { doc, getDoc } from "firebase/firestore";
import {
  Building2,
  CalendarClock,
  Copy,
  ExternalLink,
  Eye,
  ImageIcon,
  Loader2,
  MapPin,
  Pencil,
  Phone,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { db } from "@/firebase";
import {
  ADMIN_PATH,
  ROOM_TYPES,
  getApartmentCategoryMeta,
} from "@/lib/constants";
import { getPublicListingCode } from "@/lib/source-code";
import type { TelesaleApartmentItem } from "@/lib/telesale";
import { cn } from "@/lib/utils";

interface QuickApartmentExtra {
  imageUrls: string[];
  details: string;
  commission: string;
  deposit: string;
  minimumLease: string;
  serviceFees: string;
  electricityFee: string;
  waterFee: string;
  internetFee: string;
}

const quickDetailCache = new Map<string, QuickApartmentExtra>();

interface TelesaleApartmentQuickPopoverProps {
  apt: TelesaleApartmentItem;
  availabilityLabel: string;
  availabilityDotClass: string;
  availabilityTextClass: string;
  onCopyText: (text: string, label: string) => void;
  trigger: React.ReactNode;
}

export function TelesaleApartmentQuickPopover({
  apt,
  availabilityLabel,
  availabilityDotClass,
  availabilityTextClass,
  onCopyText,
  trigger,
}: TelesaleApartmentQuickPopoverProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [extra, setExtra] = useState<QuickApartmentExtra | null>(
    () => quickDetailCache.get(apt.id) ?? null,
  );
  const [activeImg, setActiveImg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const cached = quickDetailCache.get(apt.id);
    if (cached) {
      setExtra(cached);
      setActiveImg((cur) => cur || cached.imageUrls[0] || null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      getDoc(doc(db, "apartments", apt.id)).catch(() => null),
      getDoc(doc(db, "apartments", apt.id, "private", "staff")).catch(() => null),
    ])
      .then(([rootSnap, staffSnap]) => {
        if (cancelled) return;
        const root = (rootSnap?.exists() ? rootSnap.data() : {}) as Record<string, unknown>;
        const staff = (staffSnap?.exists() ? staffSnap.data() : {}) as Record<string, unknown>;
        const next: QuickApartmentExtra = {
          imageUrls: Array.isArray(root.imageUrls)
            ? root.imageUrls.filter((u): u is string => typeof u === "string" && Boolean(u))
            : [],
          details: String(staff.details || root.details || "").trim(),
          commission: String(staff.commission || root.commission || "").trim(),
          deposit: String(root.deposit || "").trim(),
          minimumLease: String(root.minimumLease || "").trim(),
          serviceFees: String(root.serviceFees || "").trim(),
          electricityFee: String(root.electricityFee || "").trim(),
          waterFee: String(root.waterFee || "").trim(),
          internetFee: String(root.internetFee || "").trim(),
        };
        quickDetailCache.set(apt.id, next);
        setExtra(next);
        setActiveImg((cur) => cur || next.imageUrls[0] || null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, apt.id]);

  const publicCode = getPublicListingCode(apt.id, apt.publicNumber);
  const catMeta = getApartmentCategoryMeta(apt.category);
  const roomLabel =
    ROOM_TYPES.find((r) => r.value === apt.roomType)?.label || apt.roomType || "Khác";

  const feeSummary = [
    extra?.commission ? `HH: ${extra.commission}` : "",
    extra?.deposit ? `Cọc: ${extra.deposit}` : "",
    extra?.minimumLease ? `HĐ: ${extra.minimumLease}` : "",
    extra?.electricityFee ? `Điện: ${extra.electricityFee}` : "",
    extra?.waterFee ? `Nước: ${extra.waterFee}` : "",
    extra?.internetFee ? `Mạng: ${extra.internetFee}` : "",
    extra?.serviceFees ? `DV: ${extra.serviceFees}` : "",
  ].filter(Boolean);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setActiveImg(null);
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={20}
        className="hidden lg:block w-[760px] max-w-[92vw] overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-0 shadow-2xl"
      >
        {/* Header */}
        <div className="border-b border-slate-100 bg-slate-50/90 px-5 py-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-slate-900 px-2.5 py-0.5 font-mono text-xs font-bold text-white">
                {publicCode}
              </span>
              {apt.sourceCode && (
                <span className="rounded-md border border-slate-200 bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-700">
                  {apt.sourceCode}
                </span>
              )}
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-2.5 py-0.5 text-xs font-semibold",
                  availabilityTextClass,
                )}
              >
                <span className={cn("h-2 w-2 rounded-full", availabilityDotClass)} />
                {availabilityLabel}
              </span>
            </div>
            <span className="text-xs font-semibold text-slate-500">
              {apt.district}
            </span>
          </div>

          <div className="mt-2 flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold leading-snug text-slate-900">
                {apt.address || apt.title}
              </p>
              {apt.title && apt.address && apt.title !== apt.address && (
                <p className="text-xs text-slate-500">
                  Hiển thị web: {apt.title}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Body: 2 columns on desktop */}
        <div className="grid grid-cols-12 gap-5 p-5">
          {/* Left: Photos */}
          <div className="col-span-6 space-y-2.5">
            {loading ? (
              <div className="flex aspect-[4/3] items-center justify-center gap-2 rounded-xl border border-slate-100 bg-slate-50/60 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                Đang tải ảnh...
              </div>
            ) : extra && extra.imageUrls.length > 0 ? (
              <>
                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-950">
                  <img
                    src={activeImg || extra.imageUrls[0]}
                    alt={apt.title}
                    className="h-full w-full object-contain"
                  />
                  <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
                    {Math.max(1, extra.imageUrls.indexOf(activeImg || extra.imageUrls[0]) + 1)}/{extra.imageUrls.length} ảnh
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {extra.imageUrls.slice(0, 5).map((url, idx) => {
                    const isLast = idx === 4 && extra.imageUrls.length > 5;
                    const isCurrent = (activeImg || extra.imageUrls[0]) === url;
                    return (
                      <button
                        key={url + idx}
                        type="button"
                        onClick={() => setActiveImg(url)}
                        className={cn(
                          "relative aspect-[4/3] overflow-hidden rounded-lg border bg-slate-100 transition-all",
                          isCurrent
                            ? "border-amber-500 ring-2 ring-amber-400/50"
                            : "border-slate-200 hover:border-slate-400",
                        )}
                      >
                        <img
                          src={url}
                          alt=""
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                        {isLast && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs font-bold text-white">
                            +{extra.imageUrls.length - 5}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/40 text-xs text-slate-400">
                <ImageIcon className="h-6 w-6" />
                Không có ảnh xem trước
              </div>
            )}
          </div>

          {/* Right: Specs, contact, fees & details */}
          <div className="col-span-6 flex min-w-0 flex-col gap-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2">
                <div className="text-[11px] font-medium text-amber-800/80">Giá thuê</div>
                <div className="mt-0.5 text-base font-extrabold text-amber-950 tabular-nums">
                  {apt.price} tr/tháng
                </div>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-2">
                <div className="text-[11px] font-medium text-slate-500">Diện tích · Phòng</div>
                <div className="mt-0.5 truncate text-sm font-bold text-slate-900">
                  {apt.area} m² · {roomLabel}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold text-slate-700">
                {catMeta.shortLabel}
              </span>
              {apt.landlordPhoneNumber && (
                <button
                  type="button"
                  onClick={() =>
                    onCopyText(apt.landlordPhoneNumber, `Đã copy SĐT ${apt.landlordPhoneNumber}`)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1 font-semibold text-emerald-900 hover:bg-emerald-100"
                >
                  <Phone className="h-3 w-3 text-emerald-600" />
                  {apt.landlordPhoneNumber}
                  <Copy className="h-3 w-3 text-emerald-500" />
                </button>
              )}
              {apt.availabilityCheckedAt && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-600">
                  <CalendarClock className="h-3 w-3 text-slate-400" />
                  XN: {apt.availabilityCheckedAt}
                  {apt.daysSinceCheck !== null ? ` (${apt.daysSinceCheck}ng)` : ""}
                </span>
              )}
              {apt.expectedAvailableDate && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-800">
                  DK trống: {apt.expectedAvailableDate}
                </span>
              )}
            </div>

            {feeSummary.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {feeSummary.map((item) => (
                  <span
                    key={item}
                    className="rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                  >
                    {item}
                  </span>
                ))}
              </div>
            )}

            {loading ? (
              <div className="flex flex-1 items-center justify-center rounded-xl border border-slate-100 bg-slate-50/50 py-8 text-xs text-slate-400">
                Đang tải mô tả chi tiết...
              </div>
            ) : extra?.details ? (
              <div className="flex flex-1 flex-col rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  <Building2 className="h-3.5 w-3.5" />
                  Mô tả chi tiết
                </div>
                <p className="max-h-48 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
                  {extra.details}
                </p>
              </div>
            ) : null}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
            <Eye className="h-3.5 w-3.5" />
            Xem nhanh thông tin căn hộ (Desktop)
          </span>
          <div className="flex items-center gap-2">
            <Link
              href={`/apartments/${apt.id}`}
              target="_blank"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Xem web
            </Link>
            <Link
              href={`/${ADMIN_PATH}/apartments/${apt.id}/edit`}
              target="_blank"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Pencil className="h-3.5 w-3.5" />
              Sửa căn
            </Link>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
