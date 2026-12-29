"use client";
import { useEffect, useState, memo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/auth-context";
import { useCompare } from "@/context/compare-context";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  PUBLIC_UI_COPY,
  formatRentPrice,
  localizeAvailabilityText,
  localizeCategoryLabel,
  localizeDistrictName,
  localizeRoomTypeLabel,
} from "@/lib/i18n";
import { setApartmentFavorite } from "@/lib/favorites-client";
import { getApartmentById } from "@/lib/data-client";
import { useToast } from "@/hooks/use-toast";
import { trackEvent } from "@/lib/analytics";
import Link from "next/link";
import { Apartment } from "@/lib/types";
import Image from "next/image";
import {
  ArrowLeftRight,
  Heart,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Clock3,
  Dog,
  Waves,
  Share2,
  MapPin,
  Home,
  BedDouble,
  Maximize2,
  Check,
} from "lucide-react";
import {
  formatCardTitleUppercase,
  formatRelativeTime,
  cn,
  timestampSeconds,
} from "@/lib/utils";
import { ROOM_TYPES, getApartmentCategoryMeta } from "@/lib/constants";
import { getApartmentAvailabilityStatus } from "@/lib/apartment-availability";
import { buildApartmentPath } from "@/lib/apartment-url";
import { localizeHref } from "@/lib/i18n-routes";
import { copyOrShareText } from "@/lib/web-share";
import {
  canViewInternalSourceCode,
  getDisplaySourceCode,
  getPublicListingCode,
  getReadableListingCode,
} from "@/lib/source-code";
import { useIsMobile } from "@/hooks/use-mobile";

const staffApartmentCache = new Map<
  string,
  Apartment | null | Promise<Apartment | null>
>();
const preloadedSlideUrls = new Set<string>();

export default memo(function ApartmentCard({
  apartment,
  isFavorited: isFavoritedProp,
  onFavoriteToggle,
  isCompact = false,
  imagePriority = false,
  eagerImage = false,
}: {
  apartment: Apartment;
  /** Truyền trực tiếp boolean để không phải clone `{ ...apartment }` làm vỡ React.memo. */
  isFavorited?: boolean;
  onFavoriteToggle?: (apartmentId: string, isFavorited: boolean) => void;
  isCompact?: boolean;
  /** Only the first visible card(s) should set this to protect LCP. */
  imagePriority?: boolean;
  /** Tải ngay ảnh đầu (VD 2 thẻ đầu của đợt "Xem thêm" trên mobile), các thẻ dưới lazy. */
  eagerImage?: boolean;
}) {
  const { user, userData, favoriteIds } = useAuth();
  const { locale, currency } = useLocaleCurrency();
  const c = PUBLIC_UI_COPY[locale].card;
  const { toast } = useToast();
  const router = useRouter();
  const imageUrls = Array.isArray(apartment.imageUrls)
    ? apartment.imageUrls
    : [];
  const isMobile = useIsMobile();
  const [isFavoriteUpdating, setIsFavoriteUpdating] = useState(false);
  const { isCompared, toggleCompare, isInProposalCart, toggleProposalCart } =
    useCompare();
  const isCollaborator =
    userData?.role === "collaborator" ||
    userData?.role === "agent" ||
    userData?.role === "admin" ||
    userData?.role === "director";
  const [staffApt, setStaffApt] = useState<Apartment | null>(null);

  useEffect(() => {
    if (!user || !isCollaborator) {
      setStaffApt(null);
      return;
    }
    if (Object.prototype.hasOwnProperty.call(apartment, "sourceCode")) {
      setStaffApt(null);
      return;
    }
    const cached = staffApartmentCache.get(apartment.id);
    if (cached !== undefined && !(cached instanceof Promise)) {
      setStaffApt(cached);
      return;
    }
    let cancelled = false;
    let promise: Promise<Apartment | null>;
    if (cached instanceof Promise) {
      promise = cached;
    } else {
      if (staffApartmentCache.size > 500) {
        staffApartmentCache.clear();
      }
      promise = getApartmentById(apartment.id)
        .then((res) => {
          staffApartmentCache.set(apartment.id, res);
          return res;
        })
        .catch(() => {
          staffApartmentCache.delete(apartment.id);
          return null;
        });
      staffApartmentCache.set(apartment.id, promise);
    }
    void promise.then((res) => {
      if (!cancelled && res) {
        setStaffApt(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user, isCollaborator, apartment]);

  const cardApt = staffApt ?? apartment;
  const compared = isCompared(apartment.id);
  const inProposalCart = isInProposalCart(apartment.id);
  const cardCartSelected = isCollaborator ? inProposalCart : compared;

  const handleToggleCompare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isCollaborator) {
      toggleProposalCart(cardApt);
    } else {
      toggleCompare(cardApt);
    }
  };

  const handleQuickShare = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const shareHref = localizeHref(buildApartmentPath(cardApt), locale);
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}${shareHref}`
        : shareHref;
    const result = await copyOrShareText(url, {
      title: cardApt.title,
      url,
    });
    if (result === "copied") {
      toast({
        title: c.copiedLink,
        className: "bg-stone-900 text-white border-none",
      });
    }
  };

  const categoryMeta = getApartmentCategoryMeta(apartment.category);
  const categoryLabel = localizeCategoryLabel(
    apartment.category,
    categoryMeta.shortLabel,
    locale,
  );
  const roomTypeLabel = localizeRoomTypeLabel(
    apartment.roomType,
    ROOM_TYPES.find((item) => item.value === apartment.roomType)?.label ||
      apartment.roomType,
    locale,
  );
  const compactPriceLabel = formatRentPrice(apartment.price, currency, locale);
  const isContactPrice =
    !Number.isFinite(Number(apartment.price)) || Number(apartment.price) <= 0;
  /** Desktop (md+): open details in a new tab; mobile stays same-tab. */
  const detailsLinkTarget = isMobile
    ? undefined
    : ({ target: "_blank", rel: "noopener noreferrer" } as const);

  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  // Chỉ mount ảnh đại diện (index 0) lúc đầu để bảo vệ LCP & giảm băng thông;
  // khi tương tác với card mới âm thầm mount & preload ảnh kế tiếp (+1) và liền trước (-1).
  const [mountedImageIndexes, setMountedImageIndexes] = useState<Set<number>>(
    () => new Set([0]),
  );
  const [readyImageIndexes, setReadyImageIndexes] = useState<Set<number>>(
    () => new Set(),
  );
  const [failedImageIndexes, setFailedImageIndexes] = useState<Set<number>>(
    () => new Set(),
  );
  const [hasLoadedAnyImage, setHasLoadedAnyImage] = useState(false);
  const firstImgRef = useRef<HTMLImageElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  const markImageReady = (idx: number) => {
    setHasLoadedAnyImage(true);
    setReadyImageIndexes((prev) => {
      if (prev.has(idx)) return prev;
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
  };
  const markImageError = (idx: number) => {
    setFailedImageIndexes((prev) => {
      if (prev.has(idx)) return prev;
      const next = new Set(prev);
      next.add(idx);
      return next;
    });
    markImageReady(idx);
  };
  const hasDraggedRef = useRef(false);
  const mouseDragRef = useRef<{ x: number; left: number } | null>(null);
  const gestureRef = useRef({
    x: 0,
    y: 0,
    t: 0,
    moved: false,
    scrollLeft: 0,
  });

  const markDragged = (next: boolean) => {
    hasDraggedRef.current = next;
  };

  const keepImageMounted = (indexes: number | number[]) => {
    const list = Array.isArray(indexes) ? indexes : [indexes];
    setMountedImageIndexes((prev) => {
      let changed = false;
      let next = prev;
      for (const idx of list) {
        if (idx < 0 || idx >= imageUrls.length || prev.has(idx)) continue;
        if (!changed) {
          next = new Set(prev);
          changed = true;
        }
        next.add(idx);
      }
      return changed ? next : prev;
    });
  };

  const preloadNeighborSlides = (activeIndex: number) => {
    const total = imageUrls.length;
    if (total <= 1) return;
    const nextIdx = (activeIndex + 1) % total;
    const prevIdx = (activeIndex - 1 + total) % total;
    const targets = prevIdx === nextIdx ? [nextIdx] : [nextIdx, prevIdx];

    if (preloadedSlideUrls.size > 1000) {
      preloadedSlideUrls.clear();
    }
    for (const idx of targets) {
      const url = imageUrls[idx];
      if (url && !preloadedSlideUrls.has(url)) {
        preloadedSlideUrls.add(url);
      }
    }
    // Mount ±1 neighbors with loading="eager" so <Image> fetches the exact optimized URL into browser cache.
    keepImageMounted([activeIndex, ...targets]);
  };

  const getSlideWidth = () => scrollerRef.current?.clientWidth ?? 0;

  const scrollToIndex = (index: number, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const scroller = scrollerRef.current;
    const width = getSlideWidth();
    if (!scroller || !width) return;
    const last = Math.max(0, imageUrls.length - 1);
    const nextIndex = Math.max(0, Math.min(last, index));
    preloadNeighborSlides(nextIndex);
    setCurrentImageIndex(nextIndex);
    scroller.scrollTo({
      left: nextIndex * width,
      behavior: "smooth",
    });
  };

  const handleSliderScroll = () => {
    const scroller = scrollerRef.current;
    const width = scroller?.clientWidth ?? 0;
    if (!scroller || !width) return;
    const last = Math.max(0, imageUrls.length - 1);
    const nextIndex = Math.max(0, Math.min(last, Math.round(scroller.scrollLeft / width)));
    if (nextIndex !== currentImageIndex) {
      preloadNeighborSlides(nextIndex);
      setCurrentImageIndex(nextIndex);
    }
    if (
      Math.abs(scroller.scrollLeft - gestureRef.current.scrollLeft) > 10
    ) {
      preloadNeighborSlides(nextIndex);
      markDragged(true);
    }
  };

  const canViewCommission = isCollaborator;

  const initialFavoriteState =
    typeof isFavoritedProp === "boolean"
      ? isFavoritedProp
      : typeof apartment.isFavorited === "boolean"
        ? apartment.isFavorited
        : favoriteIds.includes(apartment.id);
  const [isFavorite, setIsFavorite] = useState(initialFavoriteState);

  useEffect(() => {
    const nextFavoriteState =
      typeof isFavoritedProp === "boolean"
        ? isFavoritedProp
        : typeof apartment.isFavorited === "boolean"
          ? apartment.isFavorited
          : favoriteIds.includes(apartment.id);
    setIsFavorite(nextFavoriteState);
  }, [apartment.id, apartment.isFavorited, favoriteIds, isFavoritedProp]);

  const formatCommission = (commissionValue: Apartment["commission"]) => {
    if (
      commissionValue === undefined ||
      commissionValue === null ||
      commissionValue === ""
    ) {
      return null;
    }
    if (typeof commissionValue === "number") {
      return commissionValue.toLocaleString("vi-VN");
    }
    return commissionValue;
  };

  const toggleFavorite = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isFavoriteUpdating) return;

    const nextIsFavorite = !isFavorite;
    setIsFavoriteUpdating(true);
    setIsFavorite(nextIsFavorite);
    onFavoriteToggle?.(apartment.id, nextIsFavorite);

    try {
      await setApartmentFavorite(user, apartment.id, nextIsFavorite);
      if (nextIsFavorite) {
        trackEvent("save_listing", {
          apartment_id: apartment.id,
          public_number: apartment.publicNumber,
          district: apartment.district,
          price: apartment.price,
          placement: "apartment_card",
        });
      }
    } catch {
      setIsFavorite(!nextIsFavorite);
      onFavoriteToggle?.(apartment.id, !nextIsFavorite);
      toast({
        variant: "destructive",
        title: locale === "en" ? "Could not save favorite" : "Không thể lưu yêu thích",
        description: locale === "en" ? "Please try again later." : "Vui lòng thử lại sau.",
      });
    } finally {
      setIsFavoriteUpdating(false);
    }
  };

  const handleNextImage = (e?: React.MouseEvent) => {
    const nextIndex =
      currentImageIndex === imageUrls.length - 1
        ? 0
        : currentImageIndex + 1;
    scrollToIndex(nextIndex, e);
  };

  const handlePrevImage = (e?: React.MouseEvent) => {
    const prevIndex =
      currentImageIndex === 0
        ? imageUrls.length - 1
        : currentImageIndex - 1;
    scrollToIndex(prevIndex, e);
  };

  const rememberGestureStart = (event: React.PointerEvent<HTMLDivElement>) => {
    preloadNeighborSlides(currentImageIndex);
    markDragged(false);
    gestureRef.current = {
      x: event.clientX,
      y: event.clientY,
      t: Date.now(),
      moved: false,
      scrollLeft: scrollerRef.current?.scrollLeft ?? 0,
    };
    if (event.pointerType === "mouse" && imageUrls.length > 1) {
      mouseDragRef.current = {
        x: event.clientX,
        left: scrollerRef.current?.scrollLeft ?? 0,
      };
    }
  };

  const rememberGestureMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const dx = event.clientX - gestureRef.current.x;
    const dy = event.clientY - gestureRef.current.y;
    if (Math.hypot(dx, dy) > 12) {
      gestureRef.current.moved = true;
      markDragged(true);
    }

    if (!mouseDragRef.current || event.pointerType !== "mouse") return;
    if (Math.abs(dx) > 5) {
      event.preventDefault();
      markDragged(true);
      const scroller = scrollerRef.current;
      if (scroller) {
        scroller.scrollLeft = mouseDragRef.current.left - dx;
      }
    }
  };

  const endGesture = () => {
    mouseDragRef.current = null;
  };

  useEffect(() => {
    setCurrentImageIndex(0);
    setMountedImageIndexes(new Set([0]));
    setReadyImageIndexes(new Set());
    setFailedImageIndexes(new Set());
    const alreadyCached = Boolean(
      firstImgRef.current &&
        firstImgRef.current.complete &&
        firstImgRef.current.naturalWidth > 0,
    );
    setHasLoadedAnyImage(alreadyCached);
    if (alreadyCached) {
      setReadyImageIndexes(new Set([0]));
    }
    scrollerRef.current?.scrollTo({ left: 0, behavior: "auto" });
  }, [apartment.id]);

  const apartmentHref = localizeHref(buildApartmentPath(cardApt), locale);

  const openDetails = () => {
    if (isMobile) {
      router.push(apartmentHref);
      return;
    }
    window.open(apartmentHref, "_blank", "noopener,noreferrer");
  };

  const handleLinkClick = (e: React.MouseEvent) => {
    if (hasDraggedRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleImageAreaClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const scroller = scrollerRef.current;
    const scrolled = Math.abs(
      (scroller?.scrollLeft ?? 0) - gestureRef.current.scrollLeft,
    );
    if (
      hasDraggedRef.current ||
      gestureRef.current.moved ||
      scrolled > 10
    ) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    openDetails();
  };

  const displayCommission = formatCommission(cardApt.commission);
  const timeToDisplay = timestampSeconds(apartment.updatedAt)
    ? apartment.updatedAt
    : apartment.createdAt;

  let tagLabel = null;
  let tagBgClass = "";
  let TagIcon = null;

  const availability = getApartmentAvailabilityStatus(cardApt);
  const isRented = availability.state === "rented";

  if (isRented) {
    tagLabel = availability.isFutureExpected
      ? localizeAvailabilityText("upcoming", availability.shortLabel, locale)
      : c.rented;
    tagBgClass = availability.isFutureExpected ? "bg-sky-600" : "bg-gray-500";
    if (availability.isFutureExpected) TagIcon = Clock3;
  } else if (availability.state === "available") {
    tagLabel = localizeAvailabilityText("available", availability.shortLabel, locale);
    tagBgClass = "bg-[#2D4A3E]";
    TagIcon = CheckCircle2;
  } else if (!isCollaborator && apartment.tags?.includes("pet_friendly")) {
    tagLabel = c.petFriendly;
    tagBgClass = "bg-emerald-600";
    TagIcon = Dog;
  } else if (!isCollaborator && apartment.tags?.includes("lake_view")) {
    tagLabel = c.lakeView;
    tagBgClass = "bg-sky-600";
    TagIcon = Waves;
  } else if (isCollaborator) {
    tagLabel = localizeAvailabilityText(availability.state, availability.shortLabel, locale);
    tagBgClass = "bg-amber-600";
    TagIcon = Clock3;
  } else {
    tagLabel = null;
  }

  const isAdminOrDirector =
    userData?.role === "admin" || userData?.role === "director";
  const publicListingCode = getPublicListingCode(
    cardApt.id,
    cardApt.publicNumber,
  );
  const showPublicCodeBadge =
    isAdminOrDirector &&
    Boolean(publicListingCode) &&
    publicListingCode !== "Chưa cấp mã";

  // Với Giám đốc / Admin: thay dòng địa chỉ hiển thị bằng địa chỉ thật (fallback về tiêu đề nếu trống)
  // Đồng bộ VIẾT HOA TOÀN BỘ ở lớp hiển thị giao diện (không thay đổi dữ liệu gốc trong DB).
  const rawDisplayTitle = isAdminOrDirector
    ? cardApt.address?.trim() || cardApt.title
    : locale === "en" && cardApt.aiContent?.en?.seoTitle?.trim()
      ? cardApt.aiContent.en.seoTitle.trim()
      : cardApt.title;
  const displayTitle = formatCardTitleUppercase(rawDisplayTitle);

  return (
    <>
      <div
        onPointerEnter={() => preloadNeighborSlides(currentImageIndex)}
        onTouchStart={() => preloadNeighborSlides(currentImageIndex)}
        onFocus={() => preloadNeighborSlides(currentImageIndex)}
        className={cn(
          "group/slider relative flex h-full flex-col overflow-hidden border border-gray-200 bg-white transition-shadow duration-300 ease-out",
          isCompact
            ? "rounded-xl md:hover:shadow-md"
            : "rounded-xl md:hover:-translate-y-1.5 md:hover:scale-[1.015] md:hover:shadow-[0_20px_40px_rgb(0,0,0,0.08)] sm:rounded-2xl",
        )}
      >
        <div
          className={cn(
            "relative w-full overflow-hidden overflow-clip bg-gray-100",
            isCompact ? "aspect-[3/2]" : "aspect-[4/3]",
          )}
        >
          {/* Top badge row: flex container prevents HH and Mã from EVER colliding on narrow cards */}
          <div
            className={cn(
              "absolute inset-x-2.5 top-2.5 z-20 flex items-start justify-between gap-1.5 pointer-events-none",
              isCompact && "inset-x-2 top-2",
            )}
          >
            <div className="flex min-w-0 max-w-[54%] flex-col items-start gap-1.5">
              {canViewCommission && displayCommission && (
                <div
                  className={cn(
                    "max-w-full truncate rounded-md bg-emerald-600/95 font-extrabold text-white shadow-sm backdrop-blur-xs",
                    isCompact
                      ? "px-2 py-0.5 text-[11px]"
                      : "px-2.5 py-1 text-xs",
                  )}
                >
                  HH: {displayCommission}
                </div>
              )}

              {!isCollaborator && tagLabel && (
                <div
                  className={cn(
                    tagBgClass,
                    "inline-flex max-w-full items-center gap-1.5 truncate rounded-md font-extrabold uppercase tracking-wide text-white shadow-sm",
                    isCompact
                      ? "px-2.5 py-1 text-[11px]"
                      : "px-3 py-1.5 text-xs",
                  )}
                >
                  {TagIcon && <TagIcon className="h-3.5 w-3.5 shrink-0" />}
                  <span className="truncate">{tagLabel}</span>
                </div>
              )}
            </div>

            <div
              className={cn(
                "min-w-0 max-w-[52%] truncate rounded-md bg-stone-900/85 font-extrabold text-white shadow-sm backdrop-blur-md",
                isCompact
                  ? "px-2 py-0.5 text-[11px]"
                  : "px-2.5 py-1 text-xs",
              )}
            >
              {c.codePrefix} {canViewInternalSourceCode(userData?.role)
                ? getDisplaySourceCode(cardApt.sourceCode, userData?.role, cardApt.id, cardApt.publicNumber)
                : getReadableListingCode(getDisplaySourceCode(cardApt.sourceCode, userData?.role, cardApt.id, cardApt.publicNumber))}
            </div>
          </div>

          {/* Bottom badge row above slider dots: clean Nestliving-style non-overlapping badges */}
          {(isCollaborator && tagLabel) || showPublicCodeBadge ? (
            <div
              className={cn(
                "absolute inset-x-2.5 bottom-7 z-20 flex items-center justify-between gap-1.5 pointer-events-none",
                isCompact && "inset-x-2 bottom-6",
              )}
            >
              {isCollaborator && tagLabel ? (
                <div
                  className={cn(
                    tagBgClass,
                    "truncate rounded-md font-extrabold uppercase tracking-wide text-white shadow-sm backdrop-blur-xs",
                    isCompact
                      ? "px-2 py-0.5 text-[11px]"
                      : "px-2.5 py-1 text-[11px] sm:text-xs",
                  )}
                >
                  {tagLabel}
                </div>
              ) : (
                <span />
              )}

              {showPublicCodeBadge && (
                <div
                  className={cn(
                    "shrink-0 rounded-md border border-black/10 bg-white/95 font-mono font-extrabold text-stone-900 shadow-sm backdrop-blur-md",
                    isCompact
                      ? "px-2 py-0.5 text-[11px]"
                      : "px-2.5 py-1 text-xs",
                  )}
                >
                  {publicListingCode}
                </div>
              )}
            </div>
          ) : null}

          <div
            role="link"
            tabIndex={0}
            aria-label={displayTitle}
            className="absolute inset-0 z-0 block select-none [-webkit-touch-callout:none]"
            onClick={handleImageAreaClick}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                openDetails();
              }
            }}
          >
            {imageUrls.length > 0 && !imagePriority && !hasLoadedAnyImage && (
              <div
                aria-hidden="true"
                className="img-shimmer pointer-events-none absolute inset-0 z-[1]"
              />
            )}
            <div
              ref={scrollerRef}
              onScroll={handleSliderScroll}
              onPointerDown={rememberGestureStart}
              onPointerMove={rememberGestureMove}
              onPointerUp={endGesture}
              onPointerCancel={endGesture}
              onPointerLeave={endGesture}
              className="flex h-full w-full cursor-grab overflow-x-auto overscroll-x-contain snap-x snap-mandatory [touch-action:pan-x_pan-y] [-webkit-overflow-scrolling:touch] [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] select-none [-webkit-touch-callout:none] active:cursor-grabbing"
            >
              {imageUrls.map((url, idx) => {
                const shouldLoadImage =
                  idx === 0 ||
                  mountedImageIndexes.has(idx) ||
                  (currentImageIndex > 0 && Math.abs(idx - currentImageIndex) <= 1);
                const imageReady = readyImageIndexes.has(idx);
                const isFailed = failedImageIndexes.has(idx);
                return (
                  <div
                    key={idx}
                    className="relative h-full w-full shrink-0 grow-0 basis-full snap-center snap-always bg-stone-100"
                  >
                    {shouldLoadImage &&
                      idx > 0 &&
                      !imageReady &&
                      !isFailed && (
                        <div
                          aria-hidden="true"
                          className="img-shimmer pointer-events-none absolute inset-0 z-[1]"
                        />
                      )}
                    {isFailed ? (
                      <div
                        aria-hidden="true"
                        className="flex h-full w-full items-center justify-center bg-stone-100 text-stone-300"
                      >
                        <Home className="h-8 w-8" />
                      </div>
                    ) : shouldLoadImage ? (
                      <Image
                        ref={idx === 0 ? firstImgRef : undefined}
                        src={url}
                        alt={c.imageAlt(displayTitle, idx + 1)}
                        fill
                        sizes={
                          isCompact
                            ? "(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 26vw"
                            : "(max-width: 640px) 94vw, (max-width: 1024px) 48vw, 24vw"
                        }
                        quality={50}
                        priority={imagePriority && idx === 0}
                        fetchPriority={imagePriority && idx === 0 ? "high" : undefined}
                        loading={
                          idx === 0
                            ? imagePriority
                              ? undefined
                              : eagerImage
                                ? "eager"
                                : "lazy"
                            : "eager"
                        }
                        decoding="async"
                        draggable={false}
                        onLoad={() => markImageReady(idx)}
                        onError={() => markImageError(idx)}
                        className={cn(
                          "object-cover pointer-events-none select-none [-webkit-touch-callout:none] transition-opacity duration-200",
                          idx === 0 || imageReady
                            ? "opacity-100"
                            : "opacity-0",
                        )}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {imageUrls.length > 1 && (
            <>
              <button
                type="button"
                aria-label={locale === "en" ? "Previous photo" : "Ảnh trước"}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseEnter={() => preloadNeighborSlides(currentImageIndex)}
                onClick={handlePrevImage}
                className="hidden md:flex absolute left-2 top-1/2 z-20 h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/90 text-gray-800 shadow hover:bg-white hover:scale-110 transition-all duration-300 opacity-0 focus-visible:opacity-100 md:group-hover/slider:opacity-100"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label={locale === "en" ? "Next photo" : "Ảnh tiếp theo"}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseEnter={() => preloadNeighborSlides(currentImageIndex)}
                onClick={handleNextImage}
                className="hidden md:flex absolute right-2 top-1/2 z-20 h-8 w-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-white/90 text-gray-800 shadow hover:bg-white hover:scale-110 transition-all duration-300 opacity-0 focus-visible:opacity-100 md:group-hover/slider:opacity-100"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          {imageUrls.length > 1 && (() => {
            const MAX_DOTS = 7;
            const total = imageUrls.length;
            let start = 0;
            let end = total;
            if (total > MAX_DOTS) {
              const half = Math.floor(MAX_DOTS / 2);
              start = Math.max(0, Math.min(currentImageIndex - half, total - MAX_DOTS));
              end = start + MAX_DOTS;
            }
            const visibleIndices = Array.from(
              { length: end - start },
              (_, i) => start + i,
            );
            return (
              <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 drop-shadow-md pointer-events-none">
                {visibleIndices.map((idx) => {
                  const isEdgeCompressed =
                    total > MAX_DOTS &&
                    ((idx === start && start > 0) ||
                      (idx === end - 1 && end < total));
                  return (
                    <div
                      key={idx}
                      className={cn(
                        "rounded-full transition-all duration-300",
                        currentImageIndex === idx
                          ? "h-1.5 w-4 bg-white"
                          : isEdgeCompressed
                            ? "h-1 w-1 bg-white/55"
                            : "h-1.5 w-1.5 bg-white/70",
                      )}
                    />
                  );
                })}
              </div>
            );
          })()}
        </div>

        <div
          className={cn(
            "flex flex-1 flex-col bg-[#fdfcf9]",
            isCompact ? "p-3" : "p-3.5",
          )}
        >
          {/* Hàng 1: Giá thuê (trái, không bao giờ đè chữ) + 3 nút hành động gọn kiểu Nestliving (phải) */}
          <div className="flex items-center justify-between gap-2">
            <Link
              href={apartmentHref}
              prefetch={false}
              onClick={handleLinkClick}
              className="flex shrink-0 items-baseline whitespace-nowrap"
              {...detailsLinkTarget}
            >
              <span
                className={cn(
                  "font-body font-extrabold tracking-tight text-[#2D4A3E] tabular-nums",
                  isCompact ? "text-[14.5px]" : "text-[16px]",
                )}
              >
                {compactPriceLabel}
              </span>
              {!isContactPrice && (
                <span className="text-[11px] font-medium text-stone-500">
                  {c.perMonth}
                </span>
              )}
            </Link>

            <div className="flex shrink-0 items-center gap-1 md:gap-0.5">
              <button
                type="button"
                onClick={handleToggleCompare}
                aria-pressed={cardCartSelected}
                aria-label={
                  isCollaborator
                    ? cardCartSelected
                      ? c.removeProposal
                      : c.addProposal
                    : cardCartSelected
                      ? c.removeCompare
                      : c.addCompare
                }
                data-no-nav-progress="true"
                title={
                  isCollaborator
                    ? c.addProposal
                    : c.addCompare
                }
                className={cn(
                  "inline-flex h-9 md:h-7 items-center justify-center rounded-full transition-colors active:scale-90",
                  isCollaborator ? "gap-1 px-2.5 md:px-2" : "w-9 md:w-7",
                  cardCartSelected
                    ? "bg-[#faf3dc] text-[#9b7614] ring-1 ring-[#cda533]/60"
                    : "text-stone-500 hover:bg-stone-100 hover:text-stone-900",
                )}
              >
                {isCollaborator ? (
                  <>
                    <span
                      className={cn(
                        "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                        cardCartSelected
                          ? "border-[#cda533] bg-[#cda533] text-white"
                          : "border-stone-400 bg-white",
                      )}
                    >
                      {cardCartSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <span
                      className={cn(
                        "text-[11px] font-semibold",
                        isCompact ? "hidden 2xl:inline" : "hidden sm:inline",
                      )}
                    >
                      {cardCartSelected ? c.selectedShort : c.proposalShort}
                    </span>
                  </>
                ) : (
                  <ArrowLeftRight className="h-4 w-4 md:h-3.5 md:w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={handleQuickShare}
                aria-label={c.share}
                data-no-nav-progress="true"
                className="flex h-9 w-9 md:h-7 md:w-7 items-center justify-center rounded-full text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-900 active:scale-90"
              >
                <Share2 className="h-4 w-4 md:h-3.5 md:w-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleFavorite}
                aria-label={isFavorite ? c.removeFavorite : c.saveFavorite}
                data-no-nav-progress="true"
                className="flex h-9 w-9 md:h-7 md:w-7 items-center justify-center rounded-full text-stone-500 transition-colors hover:bg-stone-100 hover:text-rose-500 active:scale-90"
              >
                <Heart
                  className={cn(
                    "h-4 w-4 transition-colors duration-200",
                    isFavorite
                      ? "fill-rose-500 text-rose-500"
                      : "text-stone-500",
                  )}
                />
              </button>
            </div>
          </div>

          <Link
            href={apartmentHref}
            prefetch={false}
            onClick={handleLinkClick}
            className="flex flex-1 flex-col"
            {...detailsLinkTarget}
          >
            {/* Hàng 2: Tiêu đề căn hộ */}
            <div
              role="heading"
              aria-level={3}
              className={cn(
                "mt-2 font-body line-clamp-2 font-semibold uppercase leading-[1.4] tracking-[0.005em] text-stone-900",
                isCompact ? "text-[13px]" : "text-[14px]",
              )}
              title={displayTitle}
            >
              {displayTitle}
            </div>

            {/* Lớp 4: Vị trí công khai (trái) & Ngày trống / thời điểm xác nhận (phải) */}
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
              <p className="flex min-w-0 items-center gap-1 font-medium text-stone-600">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#2D4A3E]/70" />
                <span className="truncate">
                  {apartment.district
                    ? `${localizeDistrictName(apartment.district, locale)}, ${c.hanoi}`
                    : c.hanoi}
                </span>
              </p>
              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-stone-500 whitespace-nowrap">
                <Clock3 className="h-3 w-3 shrink-0" />
                <span suppressHydrationWarning>{formatRelativeTime(timeToDisplay, locale)}</span>
              </span>
            </div>

            {/* Đường kẻ chia + Hàng 4: Hạng mục · Thiết kế · Diện tích gọn kiểu Nestliving */}
            <div className="mt-auto pt-2.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-stone-200/75 pt-2.5 text-[12px] font-medium text-stone-700">
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <Home className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                  <span>{categoryLabel}</span>
                </span>
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <BedDouble className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                  <span>{roomTypeLabel}</span>
                </span>
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <Maximize2 className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                  <span>{apartment.area} m²</span>
                </span>
              </div>
            </div>
          </Link>
        </div>
      </div>
    </>
  );
});
