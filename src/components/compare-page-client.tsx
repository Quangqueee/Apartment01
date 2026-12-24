"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  Car,
  Check,
  Clock,
  Droplets,
  ExternalLink,
  FolderPlus,
  Globe,
  MapPin,
  Maximize2,
  Plus,
  ReceiptText,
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
import { useLocaleCurrency } from "@/context/locale-currency-context";
import { getApartmentById } from "@/lib/data-client";
import { buildApartmentPath } from "@/lib/apartment-url";
import {
  ROOM_TYPES,
  getApartmentCategoryMeta,
} from "@/lib/constants";
import { getApartmentAvailabilityStatus } from "@/lib/apartment-availability";
import { dedupeApartmentHighlights } from "@/lib/seo-content-cleaner";
import { getDisplaySourceCode } from "@/lib/source-code";
import {
  COMPARISON_COPY,
  formatRentPrice,
  formatVndAmount,
  localizeAvailabilityText,
  localizeCategoryLabel,
  localizeRoomTypeLabel,
  type Currency,
  type Locale,
} from "@/lib/i18n";
import {
  buildPublicFeeSummary,
  formatLeaseTermText,
} from "@/lib/public-fee-display";
import { cn, formatCardTitleUppercase } from "@/lib/utils";
import type { Apartment } from "@/lib/types";

function formatPricePerSqm(
  price: number,
  area: number,
  currency: Currency,
  locale: Locale,
) {
  if (!Number.isFinite(price) || !Number.isFinite(area) || area <= 0) {
    return COMPARISON_COPY[locale].notUpdated;
  }
  const vndPerSqm = Math.round((price * 1000000) / area);
  return `${formatVndAmount(vndPerSqm, currency, locale)}/m²`;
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
  const { locale, currency, setLocale: changeLocale, setCurrency: changeCurrency } =
    useLocaleCurrency();

  const copy = COMPARISON_COPY[locale];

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

  const feeSummariesById = new Map(
    resolvedItems.map((apt) => [
      apt.id,
      buildPublicFeeSummary(apt, locale, currency),
    ]),
  );
  const hasAnyParking = resolvedItems.some((apt) =>
    Boolean(feeSummariesById.get(apt.id)?.parkingHighlight),
  );
  const hasAnyOtherExtras = resolvedItems.some(
    (apt) => (feeSummariesById.get(apt.id)?.otherExtraItems.length || 0) > 0,
  );

  const rows: {
    key: string;
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
    render: (apt: Apartment | CompareApartmentSnapshot) => React.ReactNode;
  }[] = [
    {
      key: "status",
      label: copy.status,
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
            {localizeAvailabilityText(
              availability.state,
              availability.label,
              locale,
            )}
          </span>
        );
      },
    },
    {
      key: "price",
      label: copy.rentPrice,
      render: (apt) => {
        const isBest = minPrice !== null && apt.price === minPrice;
        return (
          <div className="space-y-1">
            <p className="text-base font-bold text-[#2D4A3E]">
              {formatRentPrice(apt.price, currency, locale)}
              <span className="text-xs font-normal text-stone-500">
                {copy.perMonth}
              </span>
            </p>
            {isBest && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                <Check className="h-3 w-3" /> {copy.bestPrice}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "pricePerSqm",
      label: copy.pricePerSqm,
      render: (apt) => (
        <span className="text-sm font-medium text-stone-700">
          {formatPricePerSqm(apt.price, apt.area, currency, locale)}
        </span>
      ),
    },
    {
      key: "category",
      label: copy.category,
      icon: Building2,
      render: (apt) => (
        <span className="inline-flex rounded-lg bg-[#f3efe7] px-2.5 py-1 text-xs font-semibold text-stone-800">
          {localizeCategoryLabel(
            apt.category,
            getApartmentCategoryMeta(apt.category).label,
            locale,
          )}
        </span>
      ),
    },
    {
      key: "roomType",
      label: copy.roomType,
      render: (apt) =>
        localizeRoomTypeLabel(
          apt.roomType,
          ROOM_TYPES.find((r) => r.value === apt.roomType)?.label || apt.roomType,
          locale,
        ),
    },
    {
      key: "area",
      label: copy.area,
      icon: Maximize2,
      render: (apt) => {
        const isBest = maxArea !== null && apt.area === maxArea;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-stone-900">
              {apt.area > 0 ? `${apt.area} m²` : copy.notUpdated}
            </span>
            {isBest && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                {copy.largest}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "district",
      label: copy.district,
      icon: MapPin,
      render: (apt) => (
        <span className="text-sm font-medium text-stone-800">
          {apt.district
            ? locale === "en"
              ? `${apt.district}, Hanoi`
              : `${apt.district}, Hà Nội`
            : locale === "en"
              ? "Hanoi"
              : "Hà Nội"}
        </span>
      ),
    },
    {
      key: "electricity",
      label: copy.electricity,
      icon: Zap,
      render: (apt) => {
        const val = feeSummariesById.get(apt.id)?.coreRows[0];
        return (
          <span
            className={cn(
              "text-xs font-medium md:text-sm",
              val?.hasValue ? "text-stone-900" : "text-stone-400",
            )}
          >
            {val?.value || copy.notUpdated}
          </span>
        );
      },
    },
    {
      key: "water",
      label: copy.water,
      icon: Droplets,
      render: (apt) => {
        const val = feeSummariesById.get(apt.id)?.coreRows[1];
        return (
          <span
            className={cn(
              "text-xs font-medium md:text-sm",
              val?.hasValue ? "text-stone-900" : "text-stone-400",
            )}
          >
            {val?.value || copy.notUpdated}
          </span>
        );
      },
    },
    {
      key: "internet",
      label: copy.internet,
      icon: Wifi,
      render: (apt) => {
        const val = feeSummariesById.get(apt.id)?.coreRows[2];
        return (
          <span
            className={cn(
              "text-xs font-medium md:text-sm",
              val?.hasValue ? "text-stone-900" : "text-stone-400",
            )}
          >
            {val?.value || copy.notUpdated}
          </span>
        );
      },
    },
    {
      key: "serviceFee",
      label: copy.serviceFee,
      icon: ReceiptText,
      render: (apt) => {
        const val = feeSummariesById.get(apt.id)?.coreRows[3];
        return (
          <span
            className={cn(
              "text-xs font-medium md:text-sm",
              val?.hasValue ? "text-stone-900" : "text-stone-400",
            )}
          >
            {val?.value || copy.notUpdated}
          </span>
        );
      },
    },
    ...(hasAnyParking
      ? [
          {
            key: "parking",
            label: copy.parking,
            icon: Car,
            render: (apt: Apartment | CompareApartmentSnapshot) => {
              const parking = feeSummariesById.get(apt.id)?.parkingHighlight;
              return (
                <span
                  className={cn(
                    "text-xs font-medium leading-relaxed",
                    parking ? "text-stone-900" : "text-stone-400",
                  )}
                >
                  {parking || copy.notUpdated}
                </span>
              );
            },
          },
        ]
      : []),
    ...(hasAnyOtherExtras
      ? [
          {
            key: "extraFees",
            label: copy.extraFees,
            icon: ReceiptText,
            render: (apt: Apartment | CompareApartmentSnapshot) => {
              const extras = feeSummariesById.get(apt.id)?.otherExtraItems || [];
              if (extras.length === 0) {
                return <span className="text-xs text-stone-400">—</span>;
              }
              return (
                <ul className="space-y-1 text-xs text-stone-700">
                  {extras.map((item, idx) => (
                    <li key={`${item.label}-${idx}`} className="leading-snug">
                      {item.label ? (
                        <>
                          <span className="font-medium text-stone-600">
                            {item.label}:
                          </span>{" "}
                          <span className="text-stone-900">{item.display}</span>
                        </>
                      ) : (
                        item.display
                      )}
                    </li>
                  ))}
                </ul>
              );
            },
          },
        ]
      : []),
    ...(isCollaborator
      ? [
          {
            key: "commission",
            label: copy.commission,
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
            key: "deposit",
            label: copy.deposit,
            icon: ShieldCheck,
            render: (apt: Apartment | CompareApartmentSnapshot) =>
              formatLeaseTermText(apt.deposit, locale, copy.notUpdated),
          },
          {
            key: "minimumLease",
            label: copy.minLease,
            render: (apt: Apartment | CompareApartmentSnapshot) =>
              formatLeaseTermText(apt.minimumLease, locale, copy.notUpdated),
          },
        ]),
    {
      key: "highlights",
      label: copy.highlights,
      render: (apt) => {
        const sourceHighlights =
          locale === "en" && apt.aiContent?.en?.highlights?.length
            ? apt.aiContent.en.highlights
            : apt.aiContent?.highlights;
        const list = dedupeApartmentHighlights(sourceHighlights, {
          tags: apt.tags,
          includeTagLabels: locale !== "en",
          maxItems: 5,
        });
        if (list.length === 0) {
          return (
            <span className="text-xs text-stone-400">{copy.notUpdated}</span>
          );
        }
        return (
          <ul className="space-y-1.5">
            {list.map((item) => (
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
              <ArrowLeft className="h-3.5 w-3.5" /> {copy.backToSearch}
            </Link>
            <h1 className="flex items-center gap-2.5 font-headline text-2xl font-bold tracking-tight text-stone-900 md:text-3xl">
              <Scale className="h-7 w-7 text-[#cda533]" />
              {copy.compareTitle}
            </h1>
            <p className="mt-1.5 text-sm text-stone-600">
              {copy.compareSubtitle(maxItems)}
            </p>
            {currency === "USD" && (
              <p className="mt-1 text-[11px] font-medium text-[#9b8052]">
                {copy.usdEstimateNote}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Compact VI/EN & VND/USD toggles */}
            <div className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white p-0.5 text-[11px] font-bold shadow-2xs">
              <Globe className="ml-2 h-3.5 w-3.5 text-stone-400" />
              {(["vi", "en"] as const).map((lng) => (
                <button
                  key={lng}
                  type="button"
                  onClick={() => changeLocale(lng)}
                  className={cn(
                    "rounded-full px-2 py-1 uppercase transition-colors",
                    locale === lng
                      ? "bg-[#2D4A3E] text-white"
                      : "text-stone-600 hover:text-stone-900",
                  )}
                >
                  {lng}
                </button>
              ))}
              <span className="h-3.5 w-px bg-stone-200" />
              {(["VND", "USD"] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => changeCurrency(cur)}
                  className={cn(
                    "rounded-full px-2 py-1 transition-colors",
                    currency === cur
                      ? "bg-[#CDA533] text-[#1A2D25]"
                      : "text-stone-600 hover:text-stone-900",
                  )}
                >
                  {cur}
                </button>
              ))}
            </div>

            {resolvedItems.length > 0 && (
              <>
                {!isCollaborator && (
                  <button
                    type="button"
                    onClick={handleBookAllFromCompare}
                    className="inline-flex items-center gap-1.5 rounded-full bg-stone-900 px-4 py-2 text-xs font-semibold text-[#f3d684] shadow-xs transition-colors hover:bg-stone-800"
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />{" "}
                    {copy.bookAll(resolvedItems.length)}
                  </button>
                )}
                {isCollaborator && (
                  <button
                    type="button"
                    onClick={() => setProposalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-stone-900 px-4 py-2 text-xs font-semibold text-[#f3d684] shadow-xs transition-colors hover:bg-stone-800"
                  >
                    <FolderPlus className="h-3.5 w-3.5" /> {copy.createProposal}
                  </button>
                )}
                {isCollaborator && (
                  <Link
                    href="/profile/proposals"
                    className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 transition-colors hover:border-[#cda533] hover:text-stone-950"
                  >
                    {copy.createdLinks}
                  </Link>
                )}
                {resolvedItems.length < maxItems && (
                  <Link
                    href="/tim-kiem"
                    className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-800 transition-colors hover:border-[#cda533] hover:bg-[#faf7f0]"
                  >
                    <Plus className="h-3.5 w-3.5" /> {copy.addMore}
                  </Link>
                )}
                <button
                  type="button"
                  onClick={clearCompare}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white px-4 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> {copy.clearAll}
                </button>
              </>
            )}
          </div>
        </div>

        {resolvedItems.length === 0 ? (
          <div className="mx-auto max-w-xl rounded-3xl border border-stone-200 bg-white p-10 text-center shadow-xs">
            <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#faf7f0] text-[#9b8052]">
              <Scale className="h-8 w-8" />
            </div>
            <h2 className="font-headline text-xl font-bold text-stone-900">
              {copy.emptyTitle}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone-500">
              {copy.emptyDesc(maxItems)}
            </p>
            <Link
              href="/tim-kiem"
              className="mt-6 inline-flex items-center gap-2 rounded-full bg-stone-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#cda533] hover:text-stone-950"
            >
              {copy.explore}
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-xs">
            <table className="w-full min-w-[680px] border-collapse text-left">
              <thead>
                <tr className="border-b border-stone-200 bg-[#faf8f4]">
                  <th className="w-44 p-5 align-top text-xs font-bold uppercase tracking-wider text-stone-500 md:w-52">
                    {copy.criteria}
                  </th>
                  {resolvedItems.map((apt) => {
                    const code = getDisplaySourceCode(
                      apt.sourceCode,
                      userData?.role,
                      apt.id,
                      apt.publicNumber,
                    );
                    const displayTitle = formatCardTitleUppercase(
                      locale === "en" && apt.aiContent?.en?.seoTitle
                        ? apt.aiContent.en.seoTitle
                        : apt.title,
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
                            aria-label={`Remove ${displayTitle}`}
                            className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-xs transition-colors hover:bg-rose-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>

                          <Link
                            href={buildApartmentPath(apt)}
                            className="block aspect-[4/3] w-full overflow-hidden rounded-xl bg-stone-100"
                          >
                            {apt.imageUrls?.[0] ? (
                              <img
                                src={apt.imageUrls[0]}
                                alt={displayTitle}
                                className="h-full w-full object-cover transition-transform duration-300 hover:scale-105"
                              />
                            ) : null}
                          </Link>

                          <div className="space-y-1">
                            <p className="text-[11px] font-semibold text-stone-500">
                              {isCollaborator ? copy.codeInternal : copy.codePublic}:{" "}
                              <span className="text-stone-900">{code}</span>
                            </p>
                            <Link
                              href={buildApartmentPath(apt)}
                              title={displayTitle}
                              className="line-clamp-2 text-[13.5px] font-bold uppercase leading-[1.4] tracking-[0.005em] text-stone-900 hover:text-[#9b8052]"
                            >
                              {displayTitle}
                            </Link>
                          </div>

                          <Link
                            href={buildApartmentPath(apt)}
                            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#cda533] hover:text-stone-950"
                          >
                            {copy.viewDetails} <ExternalLink className="h-3.5 w-3.5" />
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
