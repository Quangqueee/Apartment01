"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  Check,
  Clock,
  Droplets,
  ExternalLink,
  FolderPlus,
  MapPin,
  Maximize2,
  Plus,
  Scale,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Wifi,
  X,
  Zap,
} from "lucide-react";
import Header from "@/components/header";
import Footer from "@/components/footer";
import CreateProposalDialog from "@/components/create-proposal-dialog";
import { useAuth } from "@/context/auth-context";
import {
  useCompare,
  type CompareApartmentSnapshot,
} from "@/context/compare-context";
import { getApartmentById } from "@/lib/data-client";
import {
  ROOM_TYPES,
  getApartmentCategoryMeta,
} from "@/lib/constants";
import { getApartmentAvailabilityStatus } from "@/lib/apartment-availability";
import { getDisplaySourceCode } from "@/lib/source-code";
import { cn, formatPrice } from "@/lib/utils";
import type { Apartment } from "@/lib/types";

function formatMonthlyPrice(price: number | string) {
  const num = typeof price === "number" ? price : Number(price);
  if (Number.isFinite(num) && num > 0) {
    return `₫${(num * 1000000).toLocaleString("vi-VN")}`;
  }
  return typeof price === "number" ? formatPrice(price) : String(price || "Liên hệ");
}

function formatPricePerSqm(price: number, area: number) {
  if (!Number.isFinite(price) || !Number.isFinite(area) || area <= 0) {
    return "Chưa cập nhật";
  }
  const vndPerSqm = Math.round((price * 1000000) / area);
  return `${vndPerSqm.toLocaleString("vi-VN")}đ/m²`;
}

export default function ComparePageClient() {
  const router = useRouter();
  const { userData } = useAuth();
  const {
    items,
    maxItems,
    removeCompare,
    clearCompare,
    addManyToViewingCart,
  } = useCompare();
  const [liveById, setLiveById] = useState<Record<string, Apartment>>({});
  const [proposalOpen, setProposalOpen] = useState(false);

  const handleBookAllFromCompare = () => {
    addManyToViewingCart(resolvedItems);
    router.push("/gio-xem-nha");
  };

  const isAdmin = userData?.role === "admin" || userData?.role === "director";
  const isCollaborator =
    userData?.role === "collaborator" || userData?.role === "agent" || isAdmin;

  // Làm mới thông tin đầy đủ nhất từ Firestore cho các căn đang so sánh
  useEffect(() => {
    let cancelled = false;
    const idsToFetch = items
      .map((item) => item.id)
      .filter((id) => !liveById[id]);
    if (idsToFetch.length === 0) return;

    Promise.all(idsToFetch.map((id) => getApartmentById(id).catch(() => null)))
      .then((results) => {
        if (cancelled) return;
        const next: Record<string, Apartment> = {};
        results.forEach((apt) => {
          if (apt) next[apt.id] = apt;
        });
        if (Object.keys(next).length > 0) {
          setLiveById((prev) => ({ ...prev, ...next }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [items, liveById]);

  const resolvedItems: (Apartment | CompareApartmentSnapshot)[] = items.map(
    (item) => liveById[item.id] || item,
  );

  const validPrices = resolvedItems
    .map((apt) => (typeof apt.price === "number" && apt.price > 0 ? apt.price : Infinity))
    .filter((v) => Number.isFinite(v));
  const minPrice = validPrices.length > 1 ? Math.min(...validPrices) : null;

  const validAreas = resolvedItems
    .map((apt) => (typeof apt.area === "number" && apt.area > 0 ? apt.area : 0))
    .filter((v) => v > 0);
  const maxArea = validAreas.length > 1 ? Math.max(...validAreas) : null;

  const rows: {
    key: string;
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
    render: (apt: Apartment | CompareApartmentSnapshot) => React.ReactNode;
  }[] = [
    {
      key: "status",
      label: "Tình trạng phòng",
      icon: Clock,
      render: (apt) => {
        const availability = getApartmentAvailabilityStatus(apt);
        const pillClass =
          availability.state === "rented"
            ? "border-stone-200 bg-stone-100 text-stone-600"
            : availability.state === "available"
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-amber-200 bg-amber-50 text-amber-800";
        const dotClass =
          availability.state === "rented"
            ? "bg-stone-400"
            : availability.state === "available"
              ? "bg-emerald-500"
              : "bg-amber-500";
        return (
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold",
              pillClass,
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", dotClass)} />
            {availability.label}
          </span>
        );
      },
    },
    {
      key: "price",
      label: "Giá thuê / tháng",
      render: (apt) => {
        const isBest = minPrice !== null && apt.price === minPrice;
        return (
          <div className="space-y-1">
            <p className="text-base font-bold text-stone-900">
              {formatMonthlyPrice(apt.price)}
              <span className="text-xs font-normal text-stone-500">/tháng</span>
            </p>
            {isBest && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                <Check className="h-3 w-3" /> Giá tốt nhất
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "pricePerSqm",
      label: "Đơn giá / m²",
      render: (apt) => (
        <span className="text-sm font-medium text-stone-700">
          {formatPricePerSqm(apt.price, apt.area)}
        </span>
      ),
    },
    {
      key: "category",
      label: "Hạng mục",
      icon: Building2,
      render: (apt) => (
        <span className="inline-flex rounded-lg bg-[#f3efe7] px-2.5 py-1 text-xs font-semibold text-stone-800">
          {getApartmentCategoryMeta(apt.category).label}
        </span>
      ),
    },
    {
      key: "roomType",
      label: "Loại phòng",
      render: (apt) =>
        ROOM_TYPES.find((r) => r.value === apt.roomType)?.label || apt.roomType,
    },
    {
      key: "area",
      label: "Diện tích",
      icon: Maximize2,
      render: (apt) => {
        const isBest = maxArea !== null && apt.area === maxArea;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-stone-900">
              {apt.area > 0 ? `${apt.area} m²` : "Chưa cập nhật"}
            </span>
            {isBest && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                Rộng nhất
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "district",
      label: "Khu vực",
      icon: MapPin,
      render: (apt) => (
        <span className="text-sm font-medium text-stone-800">
          {apt.district ? `${apt.district}, Hà Nội` : "Hà Nội"}
        </span>
      ),
    },
    ...(isCollaborator
      ? [
          {
            key: "commission",
            label: "Hoa hồng CTV",
            icon: BadgeCheck,
            render: (apt: Apartment | CompareApartmentSnapshot) => (
              <span className="font-semibold text-emerald-700">
                {apt.commission ? String(apt.commission) : "--"}
              </span>
            ),
          },
        ]
      : [
          {
            key: "electricity",
            label: "Tiền điện",
            icon: Zap,
            render: (apt: Apartment | CompareApartmentSnapshot) =>
              apt.electricityFee?.trim() || "Chưa cập nhật",
          },
          {
            key: "water",
            label: "Tiền nước",
            icon: Droplets,
            render: (apt: Apartment | CompareApartmentSnapshot) =>
              apt.waterFee?.trim() || "Chưa cập nhật",
          },
          {
            key: "internet",
            label: "Mạng / Wifi",
            icon: Wifi,
            render: (apt: Apartment | CompareApartmentSnapshot) =>
              apt.internetFee?.trim() || "Chưa cập nhật",
          },
          {
            key: "deposit",
            label: "Tiền đặt cọc",
            icon: ShieldCheck,
            render: (apt: Apartment | CompareApartmentSnapshot) =>
              apt.deposit?.trim() || "Chưa cập nhật",
          },
          {
            key: "minimumLease",
            label: "Thời hạn tối thiểu",
            render: (apt: Apartment | CompareApartmentSnapshot) =>
              apt.minimumLease?.trim() || "Chưa cập nhật",
          },
          {
            key: "serviceFees",
            label: "Phí dịch vụ",
            render: (apt: Apartment | CompareApartmentSnapshot) =>
              apt.serviceFees?.trim() ? (
                <span className="whitespace-pre-line text-xs leading-5 text-stone-700">
                  {apt.serviceFees.trim()}
                </span>
              ) : (
                "Chưa cập nhật"
              ),
          },
        ]),
    {
      key: "highlights",
      label: "Tiện ích & Điểm nổi bật",
      render: (apt) => {
        const list = [
          ...(apt.tags?.includes("pet_friendly") ? ["Cho phép thú cưng"] : []),
          ...(apt.tags?.includes("lake_view") ? ["Tầm nhìn hồ"] : []),
          ...(apt.aiContent?.highlights || []).slice(0, 4),
        ];
        if (list.length === 0) {
          return <span className="text-xs text-stone-400">Đang cập nhật</span>;
        }
        return (
          <ul className="space-y-1.5">
            {[...new Set(list)].map((item) => (
              <li
                key={item}
                className="flex items-start gap-1.5 text-xs leading-5 text-stone-700"
              >
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9b8052]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        );
      },
    },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#faf9f6]">
      <Header />
      <main className="container mx-auto flex-1 px-4 py-8 md:px-6 md:py-12">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link
              href="/tim-kiem"
              className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 transition-colors hover:text-stone-900"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Quay lại danh sách tìm kiếm
            </Link>
            <h1 className="flex items-center gap-2.5 font-headline text-2xl font-bold tracking-tight text-stone-900 md:text-3xl">
              <Scale className="h-7 w-7 text-[#cda533]" />
              So sánh bất động sản
            </h1>
            <p className="mt-1.5 text-sm text-stone-600">
              Đối chiếu trực tiếp giá thuê, diện tích, chi phí và tiện ích (tối đa{" "}
              {maxItems} căn cùng lúc).
            </p>
          </div>

          {resolvedItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {!isCollaborator && (
                <button
                  type="button"
                  onClick={handleBookAllFromCompare}
                  className="inline-flex items-center gap-1.5 rounded-full bg-stone-900 px-4 py-2 text-xs font-semibold text-[#f3d684] shadow-xs transition-colors hover:bg-stone-800"
                >
                  <ShoppingBag className="h-3.5 w-3.5" /> Đặt lịch xem nhanh (
                  {resolvedItems.length} căn)
                </button>
              )}
              {isCollaborator && (
                <button
                  type="button"
                  onClick={() => setProposalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-stone-900 px-4 py-2 text-xs font-semibold text-[#f3d684] shadow-xs transition-colors hover:bg-stone-800"
                >
                  <FolderPlus className="h-3.5 w-3.5" /> Tạo giỏ đề xuất gửi khách
                </button>
              )}
              {isCollaborator && (
                <Link
                  href="/profile/proposals"
                  className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 transition-colors hover:border-[#cda533] hover:text-stone-950"
                >
                  Link đã tạo
                </Link>
              )}
              {resolvedItems.length < maxItems && (
                <Link
                  href="/tim-kiem"
                  className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-800 transition-colors hover:border-[#cda533] hover:bg-[#faf7f0]"
                >
                  <Plus className="h-3.5 w-3.5" /> Thêm căn so sánh
                </Link>
              )}
              <button
                type="button"
                onClick={clearCompare}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white px-4 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Xóa tất cả
              </button>
            </div>
          )}
        </div>

        {resolvedItems.length === 0 ? (
          <div className="mx-auto max-w-xl rounded-3xl border border-stone-200 bg-white p-10 text-center shadow-xs">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#faf7f0] text-[#9b8052]">
              <Scale className="h-8 w-8" />
            </div>
            <h2 className="font-headline text-xl font-bold text-stone-900">
              Chưa có bất động sản nào được chọn
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-500">
              Tick vào nút <strong>So sánh</strong> trên từng thẻ căn hộ hoặc trang chi tiết để đặt tối đa {maxItems} căn cạnh nhau.
            </p>
            <Link
              href="/tim-kiem"
              className="mt-6 inline-flex items-center gap-2 rounded-full bg-stone-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#cda533] hover:text-stone-950"
            >
              Khám phá danh sách căn hộ
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-xs">
            <table className="w-full min-w-[680px] border-collapse text-left">
              <thead>
                <tr className="border-b border-stone-200 bg-[#faf8f4]">
                  <th className="w-44 p-5 align-top text-xs font-bold uppercase tracking-wider text-stone-500 md:w-52">
                    Tiêu chí so sánh
                  </th>
                  {resolvedItems.map((apt) => {
                    const code = getDisplaySourceCode(
                      apt.sourceCode,
                      userData?.role,
                      apt.id,
                      apt.publicNumber,
                    );
                    return (
                      <th
                        key={apt.id}
                        className="w-[260px] min-w-[230px] border-l border-stone-200/80 p-4 align-top font-normal"
                      >
                        <div className="relative space-y-3">
                          <button
                            type="button"
                            onClick={() => removeCompare(apt.id)}
                            aria-label={`Xóa ${apt.title} khỏi so sánh`}
                            className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-xs transition-colors hover:bg-rose-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>

                          <Link
                            href={`/apartments/${apt.id}`}
                            className="block aspect-[4/3] w-full overflow-hidden rounded-xl bg-stone-100"
                          >
                            {apt.imageUrls?.[0] ? (
                              <img
                                src={apt.imageUrls[0]}
                                alt={apt.title}
                                className="h-full w-full object-cover transition-transform duration-300 hover:scale-105"
                              />
                            ) : null}
                          </Link>

                          <div className="space-y-1">
                            <p className="text-[11px] font-semibold text-stone-500">
                              {isCollaborator ? "Mã nguồn" : "Mã căn"}:{" "}
                              <span className="text-stone-900">{code}</span>
                            </p>
                            <Link
                              href={`/apartments/${apt.id}`}
                              className="line-clamp-2 text-sm font-bold leading-snug text-stone-900 hover:text-[#9b8052]"
                            >
                              {apt.title}
                            </Link>
                          </div>

                          <Link
                            href={`/apartments/${apt.id}`}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#cda533] hover:text-stone-950"
                          >
                            Xem chi tiết <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-stone-100">
                {rows.map((row) => {
                  const Icon = row.icon;
                  return (
                    <tr
                      key={row.key}
                      className="transition-colors hover:bg-stone-50/50"
                    >
                      <td className="p-4 align-top text-xs font-semibold text-stone-600 md:p-5 md:text-sm">
                        <span className="inline-flex items-center gap-2">
                          {Icon && (
                            <Icon className="h-4 w-4 shrink-0 text-[#9b8052]" />
                          )}
                          {row.label}
                        </span>
                      </td>
                      {resolvedItems.map((apt) => (
                        <td
                          key={`${row.key}-${apt.id}`}
                          className="border-l border-stone-100 p-4 align-top text-sm text-stone-800 md:p-5"
                        >
                          {row.render(apt)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
      {isCollaborator && (
        <CreateProposalDialog
          open={proposalOpen}
          onOpenChange={setProposalOpen}
          apartments={resolvedItems.map((apt) => ({
            id: apt.id,
            title: apt.title,
            district: apt.district,
            price: apt.price,
            imageUrl: apt.imageUrls?.[0],
          }))}
        />
      )}
      <Footer />
    </div>
  );
}
