"use client";
import JSZip from "jszip";
import dynamic from "next/dynamic";
import { Progress } from "@/components/ui/progress";
import { formatPrice, timestampSeconds } from "@/lib/utils";
import { useLocaleCurrency } from "@/context/locale-currency-context";
import {
  PUBLIC_UI_COPY,
  formatRentPrice,
  localizeAvailabilityText,
  localizeCategoryLabel,
  localizeDistrictName,
  localizeRoomTypeLabel,
} from "@/lib/i18n";
import BookingWidget from "@/components/booking-widget";
import {
  Heart,
  Share,
  Check,
  Link as LinkIcon,
  Clock,
  ArrowRight,
  ArrowUpCircle,
  AlertCircle,
  ChevronLeft,
  Download,
  Loader2,
  MapPin,
  BadgeCheck,
  Copy,
  FolderPlus,
  ShoppingBag,
  Pencil,
  ShieldCheck,
} from "lucide-react";
import { Apartment } from "@/lib/types";
import ClientFormattedDate from "@/components/client-formatted-date";
import { useAuth } from "@/context/auth-context";
import { useCompare } from "@/context/compare-context";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  getDisplaySourceCode,
  getDownloadListingCode,
  getPublicListingCode,
} from "@/lib/source-code";
import { ADMIN_PATH, ROOM_TYPES, getApartmentCategoryMeta } from "@/lib/constants";
import { canViewMap } from "@/lib/rbac";
import {
  getApartmentAvailabilityStatus,
  todayVietnamIso,
  type ApartmentAvailabilityState,
} from "@/lib/apartment-availability";
import {
  notifyPartnerStatusChangeClient,
  pushApartmentClient,
  updateAdminApartmentStatusClient,
} from "@/lib/apartments-write-client";
import { revalidateApartmentCacheAction } from "@/app/actions";
import { auth } from "@/firebase";

async function revalidateCacheWithAuth(apartmentId: string) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    console.warn("revalidateApartmentCacheAction skipped: missing auth token");
    return;
  }
  await revalidateApartmentCacheAction(token, apartmentId).catch((err) => {
    console.warn("revalidateApartmentCacheAction:", err);
  });
}
import Link from "next/link";
import Header from "@/components/header";
import Footer from "@/components/footer";
import { setApartmentFavorite } from "@/lib/favorites-client";
import { getApartmentById } from "@/lib/data-client";
import { maskPublicAddressInText } from "@/lib/seo-content-cleaner";
import { buildSearchHref, districtPath } from "@/lib/districts";
import ApartmentImageGallery from "@/components/apartment-image-gallery";
import RelatedApartments from "@/components/related-apartments";
import ApartmentInformation from "@/components/apartment-information";
import CreateProposalDialog from "@/components/create-proposal-dialog";
import { buildZaloSharePost } from "@/lib/ctv-share-kit";
import { buildApartmentAbsoluteUrl } from "@/lib/apartment-url";
import { trackEvent } from "@/lib/analytics";
import {
  copyFromElement,
  copyOrShareText,
  copyTextNow,
  ensureCopyField,
  getPageShareUrl,
  prefersNativeShare,
  shareViaSystem,
  shouldUseSystemShare,
  type SharePayload,
} from "@/lib/web-share";

const ShareModal = dynamic(() => import("@/components/share-modal"), {
  ssr: false,
});

export default function ApartmentDetailsPageClient({
  initialApartment,
  initialRelated,
}: {
  initialApartment: Apartment;
  initialRelated: Apartment[];
}) {
  const { user, userData, favoriteIds, loading: authLoading } = useAuth();
  const {
    isCompared,
    toggleCompare,
    proposalItems,
    isInProposalCart,
    toggleProposalCart,
    viewingCartItems,
    isInViewingCart,
    toggleViewingCart,
  } = useCompare();
  const { toast } = useToast();
  const router = useRouter();

  const [apartment, setApartment] = useState<Apartment>(initialApartment);
  const isAdmin = userData?.role === "admin" || userData?.role === "director";
  const isCollaborator =
    userData?.role === "collaborator" || userData?.role === "agent" || isAdmin;
  const canHydrateFull = Boolean(
    user && (isCollaborator || userData?.role === "landlord"),
  );

  useEffect(() => {
    setApartment(initialApartment);
    if (!canHydrateFull) return;
    let cancelled = false;
    void getApartmentById(initialApartment.id, { role: userData?.role }).then(
      (fullApt) => {
        if (!cancelled && fullApt) {
          setApartment(fullApt);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [initialApartment, canHydrateFull, userData?.role]);
  const apartmentId = apartment.id;
  const compared = isCompared(apartmentId);
  const inProposalCart = isInProposalCart(apartmentId);
  const inViewingCart = isInViewingCart(apartmentId);

  const [isFavorited, setIsFavorited] = useState(false);
  const [isFavLoading, setIsFavLoading] = useState(false);

  const [shareOpen, setShareOpen] = useState(false);
  const [proposalOpen, setProposalOpen] = useState(false);
  const [zaloCopied, setZaloCopied] = useState(false);
  const [isGalleryLightboxOpen, setIsGalleryLightboxOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [adminStatusSaving, setAdminStatusSaving] =
    useState<ApartmentAvailabilityState | null>(null);
  const [adminPushing, setAdminPushing] = useState(false);
  const infoCopyRef = useRef<HTMLTextAreaElement>(null);
  const infoCopyLockRef = useRef(false);
  const lastTrackedViewIdRef = useRef<string | null>(null);

  useEffect(() => {
    ensureCopyField();
  }, []);

  useEffect(() => {
    if (!apartment.id || lastTrackedViewIdRef.current === apartment.id) return;
    lastTrackedViewIdRef.current = apartment.id;
    trackEvent("view_apartment", {
      apartment_id: apartment.id,
      public_number: apartment.publicNumber,
      district: apartment.district,
      price: apartment.price,
    });
  }, [apartment.id, apartment.publicNumber, apartment.district, apartment.price]);

  const canonicalShareUrl =
    typeof window !== "undefined"
      ? buildApartmentAbsoluteUrl(apartment, window.location.origin)
      : buildApartmentAbsoluteUrl(apartment);

  const sharePayload: SharePayload = {
    title: apartment.title,
    text: `${apartment.title} — ${formatPrice(apartment.price)}`,
    url: canonicalShareUrl,
  };

  const handleOpenShare = async () => {
    const payload: SharePayload = {
      ...sharePayload,
      url: canonicalShareUrl || getPageShareUrl(),
    };

    if (shouldUseSystemShare()) {
      const result = await shareViaSystem(payload);
      if (result === "shared" || result === "cancelled") return;
    }

    setShareOpen(true);
  };

  const displaySourceCode = getDisplaySourceCode(
    apartment.sourceCode,
    userData?.role,
    apartment.id,
    apartment.publicNumber,
  );
  const publicListingCode = getPublicListingCode(
    apartment.id,
    apartment.publicNumber,
  );
  const downloadListingCode = getDownloadListingCode(
    apartment.id,
    apartment.publicNumber,
  );
  const internalSourceCode = apartment.sourceCode?.trim() || "Chưa có";

  const copyQuickField = async (value: string, label: string) => {
    if (!value || value === "Chưa có" || value === "Chưa cập nhật" || value === "Chưa cấp mã") {
      return;
    }
    const ok =
      copyFromElement(infoCopyRef.current, value) ||
      copyTextNow(value) ||
      (await copyOrShareText(value, { title: label })) === "copied";
    if (ok) {
      toast({
        title: `Đã sao chép ${label}`,
        description: value,
        duration: 1800,
      });
    }
  };

  const handleAdminStatusChange = async (
    nextState: ApartmentAvailabilityState,
  ) => {
    if (!isAdmin || adminStatusSaving || adminPushing) return;
    const prevSnapshot = {
      status: apartment.status,
      manualUnconfirmed: apartment.manualUnconfirmed,
      availabilityCheckedAt: apartment.availabilityCheckedAt,
      updatedAt: apartment.updatedAt,
    };
    const today = todayVietnamIso();
    const nowSec = Math.floor(Date.now() / 1000);
    const optimisticPatch: Partial<Apartment> =
      nextState === "unconfirmed"
        ? {
            status: "available",
            manualUnconfirmed: true,
            updatedAt: { seconds: nowSec, nanoseconds: 0 },
          }
        : nextState === "available"
          ? {
              status: "available",
              manualUnconfirmed: false,
              availabilityCheckedAt: today,
              updatedAt: { seconds: nowSec, nanoseconds: 0 },
            }
          : {
              status: "rented",
              manualUnconfirmed: false,
              updatedAt: { seconds: nowSec, nanoseconds: 0 },
            };

    setAdminStatusSaving(nextState);
    setApartment((prev) => ({ ...prev, ...optimisticPatch }));
    try {
      const result = await updateAdminApartmentStatusClient(
        apartment.id,
        nextState,
      );
      if (result.error) {
        setApartment((prev) => ({ ...prev, ...prevSnapshot }));
        toast({
          variant: "destructive",
          title: "Không cập nhật được trạng thái",
          description: result.error,
        });
        return;
      }
      void revalidateCacheWithAuth(apartment.id);
      void notifyPartnerStatusChangeClient({
        apartmentIds: [apartment.id],
        action: "status_change",
        nextState,
      });
      toast({
        title:
          nextState === "available"
            ? "Đã chuyển sang Còn trống (làm mới 20 ngày)"
            : nextState === "unconfirmed"
              ? "Đã chuyển sang Cần xác nhận"
              : "Đã chuyển sang Tạm hết (Đã thuê)",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    } finally {
      setAdminStatusSaving(null);
    }
  };

  const handleAdminPush = async () => {
    if (!isAdmin || adminPushing || adminStatusSaving) return;
    setAdminPushing(true);
    try {
      const result = await pushApartmentClient(apartment.id);
      if (result.error) {
        toast({
          variant: "destructive",
          title: "Không thể push căn hộ",
          description: result.error,
        });
        return;
      }
      const nowSec = Math.floor(Date.now() / 1000);
      const tsLike = { seconds: nowSec, nanoseconds: 0 };
      setApartment((prev) => ({
        ...prev,
        status: "available",
        manualUnconfirmed: false,
        availabilityCheckedAt: todayVietnamIso(),
        updatedAt: tsLike,
        createdAt: tsLike,
      }));
      void revalidateCacheWithAuth(apartment.id);
      void notifyPartnerStatusChangeClient({
        apartmentIds: [apartment.id],
        action: "push",
        nextState: "available",
      });
      toast({
        title: "Đã Push căn hộ lên đầu & đánh dấu Còn trống!",
        description: "Trạng thái và ngày cập nhật đã được làm mới trên website.",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    } finally {
      setAdminPushing(false);
    }
  };

  const handleDownloadImages = async () => {
    const images = apartment.imageUrls;
    const apartmentCode = downloadListingCode;

    if (!images || images.length === 0) return;

    setIsDownloading(true);

    const { id, update, dismiss } = toast({
      title: "Đang chuẩn bị tải xuống...",
      duration: 100000,
      className:
        "w-full [&>div]:flex-1 bg-white text-gray-800 border border-[#cda533]/30 shadow-[0_20px_50px_rgba(205,165,51,0.15)] rounded-[1.5rem] px-6 py-4 data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-90 data-[state=open]:duration-500",
      description: (
        <div className="mt-3 w-full flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between items-center text-xs font-medium text-gray-500">
              <span>Đang lấy dữ liệu (0/{images.length})</span>
              <span>0%</span>
            </div>
            <Progress value={0} className="h-1.5 w-full bg-gray-100" />
          </div>
          <div className="flex flex-col gap-1.5 opacity-50">
            <div className="flex justify-between items-center text-xs font-medium text-gray-400">
              <span>Đang chờ nén tệp...</span>
              <span>0%</span>
            </div>
            <Progress value={0} className="h-1.5 w-full bg-gray-100" />
          </div>
        </div>
      ),
    });

    try {
      const zip = new JSZip();
      let hasError = false;

      for (let i = 0; i < images.length; i++) {
        const imageUrl = images[i];
        const proxyUrl = `/api/download-image?url=${encodeURIComponent(imageUrl)}`;

        const downloadPercent = Math.round(((i + 1) / images.length) * 100);

        update({
          id,
          title: "Đang tải ảnh xuống...",
          className: "w-full [&>div]:flex-1",
          description: (
            <div className="mt-3 w-full flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs font-medium text-gray-600">
                  <span>
                    Tải ảnh ({i + 1}/{images.length})
                  </span>
                  <span className="text-[#cda533]">{downloadPercent}%</span>
                </div>
                <Progress
                  value={downloadPercent}
                  className="h-1.5 w-full bg-gray-100 [&>div]:bg-[#cda533]"
                />
              </div>
              <div className="flex flex-col gap-1.5 opacity-50">
                <div className="flex justify-between items-center text-xs font-medium text-gray-400">
                  <span>Đang chờ nén tệp...</span>
                  <span>0%</span>
                </div>
                <Progress value={0} className="h-1.5 w-full bg-gray-100" />
              </div>
            </div>
          ),
        });

        try {
          const response = await fetch(proxyUrl);
          if (!response.ok) {
            hasError = true;
            continue;
          }

          const blob = await response.blob();
          const prefix = apartmentCode || "can-ho";
          const fileName = `${prefix}-${i + 1}.jpeg`;

          zip.file(fileName, blob);
        } catch (fetchError) {
          console.error(`Lỗi khi tải ảnh thứ ${i + 1}:`, fetchError);
          hasError = true;
        }
      }

      const zipBlob = await zip.generateAsync({ type: "blob" }, (metadata) => {
        const compressPercent = Math.round(metadata.percent);

        update({
          id,
          title: "Đang xử lý file nén...",
          className: "w-full [&>div]:flex-1",
          description: (
            <div className="mt-3 w-full flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs font-medium text-gray-600">
                  <span>Tải ảnh (Hoàn tất)</span>
                  <span className="text-green-600">100%</span>
                </div>
                <Progress
                  value={100}
                  className="h-1.5 w-full bg-gray-100 [&>div]:bg-green-500"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between items-center text-xs font-medium text-gray-600">
                  <span>Đang nén tệp ZIP</span>
                  <span className="text-[#cda533]">{compressPercent}%</span>
                </div>
                <Progress
                  value={compressPercent}
                  className="h-1.5 w-full bg-gray-100 [&>div]:bg-[#cda533]"
                />
              </div>
            </div>
          ),
        });
      });

      const zipUrl = window.URL.createObjectURL(zipBlob);

      const link = document.createElement("a");
      link.href = zipUrl;
      const prefix = (apartmentCode || "can-ho")
        .trim()
        .replace(/[^A-Za-z0-9._-]/g, "-");

      link.setAttribute("download", `${prefix}.zip`);
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();

      setTimeout(() => {
        document.body.removeChild(link);
        window.URL.revokeObjectURL(zipUrl);
      }, 150);

      let countdown = 3;

      const renderSuccessToast = (timeLeft: number) => {
        update({
          id,
          title: "Hoàn tất!",
          description: (
            <div className="mt-2 flex flex-col gap-1.5">
              <p className="text-sm font-medium">
                {hasError
                  ? "Đã nén xong, nhưng có vài ảnh bị lỗi."
                  : "Toàn bộ ảnh đã được nén và tải về máy."}
              </p>
              <p className="text-xs text-green-700/60 text-right italic animate-pulse">
                Tự động đóng sau {timeLeft}s...
              </p>
            </div>
          ),
          className:
            "w-full [&>div]:flex-1 bg-green-50 text-green-700 border border-green-300 shadow-[0_20px_50px_rgba(34,197,94,0.25)] rounded-[1.5rem] px-6 py-4",
        });
      };

      renderSuccessToast(countdown);

      const interval = setInterval(() => {
        countdown -= 1;
        if (countdown <= 0) {
          clearInterval(interval);
          dismiss();
        } else {
          renderSuccessToast(countdown);
        }
      }, 1000);
    } catch (error) {
      let errCountdown = 3;

      const renderErrorToast = (timeLeft: number) => {
        update({
          id,
          title: "Lỗi hệ thống",
          description: (
            <div className="mt-2 flex flex-col gap-1.5">
              <p className="text-sm font-medium">
                Đã xảy ra lỗi trong quá trình tạo file nén. Vui lòng thử lại.
              </p>
              <p className="text-xs text-red-600/60 text-right italic animate-pulse">
                Tự động đóng sau {timeLeft}s...
              </p>
            </div>
          ),
          className:
            "w-full [&>div]:flex-1 bg-red-50 text-red-600 border border-red-100 rounded-[1.5rem] shadow-[0_20px_50px_rgba(239,68,68,0.1)] px-6 py-4",
        });
      };

      renderErrorToast(errCountdown);

      const errInterval = setInterval(() => {
        errCountdown -= 1;
        if (errCountdown <= 0) {
          clearInterval(errInterval);
          dismiss();
        } else {
          renderErrorToast(errCountdown);
        }
      }, 1000);
    } finally {
      setIsDownloading(false);
    }
  };

  const formatCommission = (commissionValue: Apartment["commission"]) => {
    if (
      commissionValue === undefined ||
      commissionValue === null ||
      commissionValue === ""
    )
      return "--";
    if (typeof commissionValue === "number")
      return commissionValue.toLocaleString("vi-VN");
    return commissionValue;
  };

  useEffect(() => {
    setIsFavorited(favoriteIds.includes(apartmentId));
  }, [favoriteIds, apartmentId]);

  const handleFavoriteToggle = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setIsFavLoading(true);
    const nextIsFavorited = !isFavorited;
    setApartmentFavorite(user, apartmentId, nextIsFavorited)
      .then(() => {
        setIsFavorited(nextIsFavorited);
        if (nextIsFavorited) {
          trackEvent("save_listing", {
            apartment_id: apartmentId,
            public_number: apartment.publicNumber,
            district: apartment.district,
            price: apartment.price,
            placement: "pdp_header",
          });
        }
        toast({
          title: nextIsFavorited
            ? "Đã lưu vào danh sách yêu thích"
            : "Đã bỏ lưu",
          description:
            !user && nextIsFavorited
              ? "Đã lưu trên thiết bị này. Đăng nhập để đồng bộ nhiều thiết bị."
              : undefined,
          className: "bg-green-50 text-green-900 border-green-200",
        });
      })
      .catch(() => {
        toast({
          variant: "destructive",
          title: "Không thể lưu yêu thích",
          description: "Vui lòng thử lại sau.",
        });
      })
      .finally(() => setIsFavLoading(false));
  };

  const handleCopyInternalInfo = async () => {
    if (infoCopyLockRef.current) return;
    infoCopyLockRef.current = true;
    window.setTimeout(() => {
      infoCopyLockRef.current = false;
    }, 700);

    let copyText = "";

    if (isAdmin) {
      copyText = `📍 Mã nội bộ: ${internalSourceCode} | Mã public: ${publicListingCode}\n`;
      copyText += `🏠 Địa chỉ chính xác: ${apartment.address || "Chưa cập nhật"} (${apartment.district || "Hà Nội"})\n`;
      copyText += `💰 Giá: ${formatPrice(apartment.price)}/tháng\n`;
      copyText += `🤝 Hoa hồng: ${formatCommission(apartment.commission)}\n`;
      copyText += `📞 Số liên hệ hiển thị: ${apartment.landlordPhoneNumber || "Chưa có"}\n`;
      copyText += `\n--- THÔNG TIN CHUNG ---\n${apartment.details || "Chưa có thông tin chi tiết."}`;
    } else {
      copyText = `📍 Mã căn: ${displaySourceCode}\n`;
      copyText += `\n--- THÔNG TIN CHUNG ---\n${apartment.details || "Chưa có thông tin chi tiết."}`;
    }

    if (
      !prefersNativeShare() &&
      (copyFromElement(infoCopyRef.current, copyText) || copyTextNow(copyText))
    ) {
      toast({
        title: "Đã copy thông tin!",
        className: "bg-white text-green-900 border-none",
      });
      return;
    }

    const result = await copyOrShareText(copyText, {
      title: `Thông tin ${displaySourceCode}`,
    });

    if (result === "copied") {
      toast({
        title: "Đã copy thông tin!",
        className: "bg-white text-green-900 border-none",
      });
      return;
    }

    if (result === "shared" || result === "cancelled") return;

    toast({
      variant: "destructive",
      title: "Không sao chép được",
      description: "Hãy chọn Copy trong bảng chia sẻ của iPhone.",
    });
  };

  const handleCopyZaloPost = async () => {
    if (infoCopyLockRef.current) return;
    infoCopyLockRef.current = true;
    window.setTimeout(() => {
      infoCopyLockRef.current = false;
    }, 700);

    const postText = buildZaloSharePost(apartment, {
      shareUrl: getPageShareUrl(),
      advisorName: userData?.displayName || user?.displayName || "",
      advisorPhone: userData?.phoneNumber || "",
      includeAdvisorContact: true,
      hideDetailedAddress: true,
    });

    const ok =
      copyFromElement(infoCopyRef.current, postText) ||
      copyTextNow(postText) ||
      (await copyOrShareText(postText, {
        title: `Tin gửi khách ${displaySourceCode}`,
      })) === "copied";

    if (ok) {
      trackEvent("click_zalo", {
        apartment_id: apartment.id,
        public_number: apartment.publicNumber,
        district: apartment.district,
        price: apartment.price,
        placement: "zalo_copy_kit",
      });
      setZaloCopied(true);
      window.setTimeout(() => setZaloCopied(false), 2000);
      toast({
        title: "Đã copy mẫu tin chuẩn gửi khách!",
        description: "Đã tự động ẩn SĐT chủ nhà, hoa hồng và số nhà chi tiết.",
        className: "bg-emerald-50 text-emerald-900 border-emerald-200",
      });
    }
  };

  const proposalApartments = (() => {
    const base = proposalItems.map((item) => ({
      id: item.id,
      title: item.title,
      district: item.district,
      price: item.price,
      imageUrl: item.imageUrls?.[0],
    }));
    if (!base.some((item) => item.id === apartment.id)) {
      base.unshift({
        id: apartment.id,
        title: apartment.title,
        district: apartment.district,
        price: apartment.price,
        imageUrl: apartment.imageUrls?.[0],
      });
    }
    return base.slice(0, 8);
  })();

  const availability = getApartmentAvailabilityStatus(apartment);
  const isRented =
    apartment.status === "rented" || availability.state === "rented";
  const similarSearchHref = buildSearchHref({
    districts: apartment.district ? [apartment.district] : [],
    available: true,
  });
  const { locale, currency } = useLocaleCurrency();
  const p = PUBLIC_UI_COPY[locale].pdp;
  const formattedPrice = formatRentPrice(apartment.price, currency, locale);
  const displayDate = timestampSeconds(apartment.updatedAt)
    ? apartment.updatedAt
    : apartment.createdAt;
  const statusHeader = "Tình trạng căn";
  const statusLabel = availability.label;
  const statusTextColor =
    availability.state === "rented"
      ? availability.isFutureExpected
        ? "text-sky-700"
        : "text-stone-600"
      : availability.state === "available"
        ? "text-emerald-700"
        : "text-amber-800";
  const statusDotColor =
    availability.state === "rented"
      ? availability.isFutureExpected
        ? "bg-sky-500"
        : "bg-stone-400"
      : availability.state === "available"
        ? "bg-emerald-500"
        : "bg-amber-500";
  const statusPillClass =
    availability.state === "rented"
      ? availability.isFutureExpected
        ? "border-sky-200 bg-sky-50 text-sky-800"
        : "border-stone-200 bg-stone-100 text-stone-600"
      : availability.state === "available"
        ? "border-emerald-200/80 bg-emerald-50 text-emerald-700"
        : "border-amber-200/80 bg-amber-50 text-amber-800";

  const categoryMeta = getApartmentCategoryMeta(apartment.category);
  const roomTypeLabel = localizeRoomTypeLabel(
    apartment.roomType,
    ROOM_TYPES.find((item) => item.value === apartment.roomType)?.label ||
      apartment.roomType ||
      "Căn hộ",
    locale,
  );

  const adminQuickControlsNode = isAdmin ? (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
          Trạng thái phòng
        </p>
        <div className="grid grid-cols-1 gap-1.5">
          {(
            [
              {
                state: "available" as const,
                label: "Còn trống",
                dotClass: "bg-emerald-500",
                activeClass:
                  "border-emerald-500/80 bg-emerald-50/90 text-emerald-950 ring-1 ring-emerald-500/20",
              },
              {
                state: "unconfirmed" as const,
                label: "Cần xác nhận",
                dotClass: "bg-amber-500",
                activeClass:
                  "border-amber-500/80 bg-amber-50/90 text-amber-950 ring-1 ring-amber-500/20",
              },
              {
                state: "rented" as const,
                label: "Tạm hết (Đã thuê)",
                dotClass: "bg-stone-500",
                activeClass:
                  "border-stone-500/80 bg-stone-100 text-stone-900 ring-1 ring-stone-400/30",
              },
            ] as const
          ).map((opt) => {
            const isCurrent = availability.state === opt.state;
            const isSavingThis = adminStatusSaving === opt.state;
            return (
              <button
                key={opt.state}
                type="button"
                aria-pressed={isCurrent}
                disabled={!!adminStatusSaving || adminPushing}
                onClick={() => void handleAdminStatusChange(opt.state)}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-all active:scale-[0.99] disabled:opacity-60",
                  isCurrent
                    ? opt.activeClass
                    : "border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50",
                )}
              >
                <span className="inline-flex items-center gap-2">
                  {isSavingThis ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <span
                      className={cn("h-2 w-2 rounded-full", opt.dotClass)}
                    />
                  )}
                  <span>{opt.label}</span>
                </span>
                {isCurrent && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Link
          href={`/${ADMIN_PATH}/apartments/${apartment.id}/edit`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-800 transition-all hover:border-stone-900 hover:bg-stone-900 hover:text-white active:scale-[0.98]"
        >
          <Pencil className="h-3.5 w-3.5" />
          Sửa căn hộ
        </Link>

        <button
          type="button"
          onClick={() => void handleAdminPush()}
          disabled={adminPushing || !!adminStatusSaving}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#cda533] bg-[#faf7f0] px-3 text-xs font-semibold text-stone-900 transition-all hover:bg-[#cda533] hover:text-stone-950 active:scale-[0.98] disabled:opacity-60"
        >
          {adminPushing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ArrowUpCircle className="h-3.5 w-3.5 text-[#9b8052]" />
          )}
          Push lên đầu
        </button>
      </div>
    </div>
  ) : null;

  const displayTitle = isCollaborator
    ? apartment.title
    : maskPublicAddressInText(
        (locale === "en" && apartment.aiContent?.en?.seoTitle?.trim()) ||
          apartment.aiContent?.seoTitle ||
          apartment.title,
        apartment.district,
        apartment.address,
      );

  return (
    <>
      <Header />

      <textarea
        ref={infoCopyRef}
        aria-hidden="true"
        tabIndex={-1}
        readOnly
        inputMode="none"
        autoComplete="off"
        className="pointer-events-none fixed left-0 top-0 h-px w-px caret-transparent opacity-[0.01]"
        style={{ fontSize: 16 }}
      />

      {shareOpen ? (
        <ShareModal
          isOpen={shareOpen}
          onClose={() => setShareOpen(false)}
          payload={sharePayload}
        />
      ) : null}

      {isCollaborator && (
        <CreateProposalDialog
          open={proposalOpen}
          onOpenChange={setProposalOpen}
          apartments={proposalApartments}
        />
      )}

      <main className="flex-1 bg-white min-h-screen font-body text-[#222222] overflow-x-clip pb-[calc(9.5rem+var(--safe-bottom))] md:pb-0">
        {/* Breadcrumb bar kiểu Nestliving đặt gọn trên ảnh */}
        <div className="hidden md:block border-b border-stone-100 bg-[#faf9f6]">
          <div className="mx-auto flex max-w-[1260px] items-center gap-2.5 px-6 py-2.5 text-xs text-stone-500">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== "undefined" && window.history.length > 1) {
                  router.back();
                } else {
                  router.push("/tim-kiem");
                }
              }}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-stone-700 transition-colors hover:text-stone-950"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              {locale === "en" ? "Back" : "Quay lại"}
            </button>
            <span className="text-stone-300">|</span>
            <nav
              aria-label="Breadcrumb"
              className="flex min-w-0 items-center gap-1.5 overflow-hidden"
            >
              <Link
                href="/"
                className="shrink-0 underline-offset-2 hover:text-stone-900 hover:underline"
              >
                {locale === "en" ? "Home" : "Trang chủ"}
              </Link>
              <span className="text-stone-300">/</span>
              <Link
                href="/tim-kiem"
                className="shrink-0 underline-offset-2 hover:text-stone-900 hover:underline"
              >
                {locale === "en" ? "Hanoi Apartments" : "Căn hộ Hà Nội"}
              </Link>
              {apartment.district && (
                <>
                  <span className="text-stone-300">/</span>
                  <Link
                    href={districtPath(apartment.district)}
                    className="shrink-0 underline-offset-2 hover:text-stone-900 hover:underline"
                  >
                    {locale === "en"
                      ? `${localizeDistrictName(apartment.district, locale)} District`
                      : `Quận ${apartment.district}`}
                  </Link>
                </>
              )}
              <span className="text-stone-300">/</span>
              <span className="truncate font-medium text-stone-800">
                {displayTitle}
              </span>
            </nav>
          </div>
        </div>

        <div className="pt-0 md:pt-4">
          <div className="mx-auto max-w-[1260px] px-0 md:px-6">
            <ApartmentImageGallery
              imageUrls={apartment.imageUrls}
              apartmentCode={downloadListingCode}
              videoUrl={apartment.videoUrl}
              floorPlanUrl={apartment.floorPlanUrl}
              onLightboxChange={setIsGalleryLightboxOpen}
            >
              {isCollaborator && (
                <div className="md:hidden absolute top-4 left-4 z-10 flex items-center gap-2">
                  <button
                    onClick={handleDownloadImages}
                    disabled={isDownloading}
                    className="h-10 w-10 bg-white/90 backdrop-blur-md rounded-full shadow-sm active:scale-95 transition-all flex items-center justify-center"
                  >
                    {isDownloading ? (
                      <Loader2 className="h-5 w-5 animate-spin text-gray-700" />
                    ) : (
                      <Download className="h-5 w-5 text-gray-700" />
                    )}
                  </button>
                </div>
              )}

              <div className="md:hidden absolute top-4 right-4 z-10 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenShare}
                  className="h-10 w-10 bg-white/90 backdrop-blur-md rounded-full shadow-sm active:scale-95 transition-all flex items-center justify-center"
                >
                  <Share className="h-5 w-5 text-gray-700" />
                </button>
                <button
                  onClick={handleFavoriteToggle}
                  disabled={isFavLoading}
                  className="h-10 w-10 bg-white/90 backdrop-blur-md rounded-full shadow-sm active:scale-95 transition-all flex items-center justify-center"
                >
                  <Heart
                    className={cn(
                      "h-5 w-5 transition-colors",
                      isFavorited
                        ? "fill-red-500 text-red-500"
                        : "text-gray-700",
                    )}
                  />
                </button>
              </div>
            </ApartmentImageGallery>
          </div>
        </div>

        <div className="mx-auto max-w-[1260px] px-4 md:px-6 mt-0 md:mt-7 mb-6 lg:mb-14 pb-32 lg:pb-0">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,65%)_minmax(0,35%)] gap-0 lg:gap-8">
            <div className="min-w-0">
              <div className="pt-5 pb-5 md:pt-1 md:pb-6 space-y-4">
                {isRented && (
                  <div
                    role="status"
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-amber-950 shadow-sm"
                  >
                    <div className="flex items-start gap-3">
                      <AlertCircle
                        className="h-5 w-5 shrink-0 text-amber-700 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="space-y-0.5">
                        <p className="text-sm font-bold text-stone-900">
                          {locale === "en"
                            ? `This apartment was recently rented — Here are similar available listings in ${apartment.district ? localizeDistrictName(apartment.district, locale) : "Hanoi"}`
                            : `Căn hộ này vừa có khách thuê — Dưới đây là các căn tương tự đang trống tại ${apartment.district || "Hà Nội"}`}
                        </p>
                        {availability.expectedAvailableShort && (
                          <p className="text-xs text-stone-700">
                            {locale === "en"
                              ? `Expected available from ${availability.expectedAvailableShort}.`
                              : `Dự kiến trống lại từ ${availability.expectedAvailableShort}.`}
                          </p>
                        )}
                      </div>
                    </div>
                    {initialRelated.length > 0 ? (
                      <a
                        href="#similar-apartments"
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800 transition-colors motion-reduce:transition-none whitespace-nowrap"
                      >
                        {locale === "en" ? "View available units" : "Xem căn đang trống"}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    ) : (
                      <Link
                        href={similarSearchHref}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-stone-800 transition-colors motion-reduce:transition-none whitespace-nowrap"
                      >
                        {locale === "en"
                          ? `Browse ${apartment.district ? localizeDistrictName(apartment.district, locale) : "Hanoi"}`
                          : `Tìm căn tại ${apartment.district || "Hà Nội"}`}
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                )}

                {/* Dải meta trên tiêu đề: Hạng mục + Trạng thái + Mã căn */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-100/80 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-stone-700">
                      {localizeCategoryLabel(apartment.category, categoryMeta.label, locale)}
                    </span>

                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold",
                        statusPillClass,
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn("h-2 w-2 rounded-full", statusDotColor)}
                      />
                      {localizeAvailabilityText(availability.state, statusLabel, locale)}
                    </span>

                    {!isAdmin && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-500">
                        {isCollaborator
                          ? `${p.internalCodeLabel}:`
                          : `${p.codeLabel}:`}{" "}
                        <strong className="font-bold tracking-wide text-stone-900">
                          {displaySourceCode}
                        </strong>
                      </span>
                    )}
                  </div>

                  <h1 className="text-[22px] md:text-[30px] font-bold text-stone-900 leading-[1.24] tracking-[-0.02em] font-airbnb">
                    {displayTitle}
                  </h1>
                </div>

                {/* Vị trí & thời gian cập nhật */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-stone-600">
                  <span className="inline-flex items-center gap-1.5 font-medium text-stone-700">
                    <MapPin
                      aria-hidden="true"
                      className="h-4 w-4 text-stone-500 shrink-0"
                    />
                    {apartment.district
                      ? `${localizeDistrictName(apartment.district, locale)}, ${p.hanoi}`
                      : p.hanoi}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-stone-500">
                    <Clock
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    {locale === "en" ? "Updated:" : "Cập nhật:"}{" "}
                    <ClientFormattedDate date={displayDate} />
                  </span>
                  <div className="hidden md:flex items-baseline gap-1 lg:hidden ml-auto">
                    <span className="text-2xl font-bold tracking-tight text-stone-900">
                      {formattedPrice}
                    </span>
                    <span className="text-sm font-normal text-stone-500">
                      {p.perMonth}
                    </span>
                  </div>
                </div>

                {/* Thanh hành động gọn gàng, đồng bộ kích thước */}
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200/80 bg-stone-50/70 p-2">
                  <button
                    type="button"
                    onClick={handleFavoriteToggle}
                    disabled={isFavLoading}
                    className={cn(
                      "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs md:text-[13px] font-semibold transition-all active:scale-[0.98]",
                      isFavorited
                        ? "border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                        : "border-stone-200 bg-white text-stone-800 hover:border-stone-300 hover:bg-stone-50",
                    )}
                  >
                    <Heart
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        isFavorited && "fill-current",
                      )}
                    />
                    {isFavorited ? (locale === "en" ? "Saved" : "Đã lưu") : (locale === "en" ? "Save" : "Lưu")}
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleCompare(apartment)}
                    aria-pressed={compared}
                    className={cn(
                      "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs md:text-[13px] font-semibold transition-all active:scale-[0.98]",
                      compared
                        ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                        : "border-stone-200 bg-white text-stone-800 hover:border-stone-300 hover:bg-stone-50",
                    )}
                  >
                    <span
                      className={cn(
                        "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition-colors",
                        compared
                          ? "border-[#cda533] bg-[#cda533] text-white"
                          : "border-stone-400 bg-white",
                      )}
                    >
                      {compared && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    {locale === "en" ? "Compare" : "So sánh"}
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenShare}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs md:text-[13px] font-semibold text-stone-800 transition-all hover:border-stone-300 hover:bg-stone-50 active:scale-[0.98]"
                  >
                    <Share className="h-3.5 w-3.5 shrink-0" />
                    {locale === "en" ? "Share" : "Chia sẻ"}
                  </button>

                  {!isCollaborator && (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleViewingCart(apartment)}
                        aria-pressed={inViewingCart}
                        className={cn(
                          "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs md:text-[13px] font-semibold transition-all active:scale-[0.98]",
                          inViewingCart
                            ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                            : "border-stone-900 bg-stone-900 text-white hover:bg-stone-800",
                        )}
                      >
                        <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                        {inViewingCart
                          ? locale === "en"
                            ? `In viewing list (${viewingCartItems.length})`
                            : `Đã vào giỏ xem (${viewingCartItems.length})`
                          : locale === "en"
                            ? "Add to viewing list"
                            : "Thêm vào giỏ xem"}
                      </button>

                      {viewingCartItems.length > 0 && (
                        <Link
                          href="/gio-xem-nha"
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#cda533]/70 bg-[#cda533]/15 px-3 text-xs md:text-[13px] font-bold text-stone-900 hover:bg-[#cda533]/25 transition-colors"
                        >
                          {p.quickBookingCount(viewingCartItems.length)}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </>
                  )}

                  {isCollaborator && (
                    <>
                      <span
                        aria-hidden="true"
                        className="hidden sm:inline-block h-5 w-px bg-stone-200 mx-0.5"
                      />

                      <button
                        type="button"
                        onClick={handleCopyZaloPost}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#cda533]/70 bg-[#faf7f0] px-3 text-xs md:text-[13px] font-semibold text-stone-900 transition-all hover:bg-[#cda533] hover:text-stone-950 active:scale-[0.98]"
                      >
                        {zaloCopied ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 shrink-0 text-[#9b8052]" />
                        )}
                        {zaloCopied ? p.copied : p.copyListing}
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadImages}
                        disabled={isDownloading}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs md:text-[13px] font-semibold text-stone-800 transition-all hover:border-[#cda533] hover:bg-[#faf7f0] hover:text-[#9b8052] active:scale-[0.98] disabled:opacity-60"
                      >
                        {isDownloading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Download className="h-3.5 w-3.5 shrink-0" />
                        )}
                        Tải ảnh
                        {apartment.imageUrls?.length
                          ? ` (${apartment.imageUrls.length})`
                          : ""}
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleProposalCart(apartment)}
                        aria-pressed={inProposalCart}
                        className={cn(
                          "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs md:text-[13px] font-semibold transition-all active:scale-[0.98]",
                          inProposalCart
                            ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                            : "border-stone-200 bg-white text-stone-800 hover:border-[#cda533] hover:bg-[#faf7f0]",
                        )}
                      >
                        {inProposalCart ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#9b8052]" />
                        ) : (
                          <FolderPlus className="h-3.5 w-3.5 shrink-0 text-[#9b8052]" />
                        )}
                        {inProposalCart ? "Đã chọn gửi" : "Chọn gửi khách"}
                      </button>

                      <button
                        type="button"
                        onClick={() => setProposalOpen(true)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-900 bg-stone-900 px-3 text-xs md:text-[13px] font-semibold text-[#f3d684] transition-all hover:bg-stone-800 active:scale-[0.98]"
                      >
                        <LinkIcon className="h-3.5 w-3.5 shrink-0" />
                        Tạo link khách
                      </button>
                    </>
                  )}
                </div>

                {/* Thanh điều hành nhanh cho Mobile/Tablet (Desktop hiển thị trong Sticky Sidebar bên phải) */}
                {isAdmin && (
                  <section
                    aria-label="Điều hành nhanh căn hộ"
                    className="lg:hidden rounded-2xl border border-stone-200/90 bg-white p-4 shadow-[0_2px_14px_rgba(28,25,23,0.04)] space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-stone-900">
                        <ShieldCheck className="h-4 w-4 text-[#9b8052]" />
                        Điều hành nhanh
                      </span>
                      <span className="text-[11px] font-semibold text-[#9b8052]">
                        {userData?.role === "director" ? "Giám đốc" : "Quản trị viên"}
                      </span>
                    </div>
                    {adminQuickControlsNode}
                  </section>
                )}
              </div>

              {isRented && initialRelated.length > 0 && (
                <div className="mb-6">
                  <RelatedApartments
                    embedded
                    related={initialRelated.slice(0, 6)}
                    title={
                      locale === "en"
                        ? `Similar available apartments in ${apartment.district ? localizeDistrictName(apartment.district, locale) : "Hanoi"}`
                        : `Căn tương tự đang trống tại ${apartment.district || "Hà Nội"}`
                    }
                    subtitle={
                      locale === "en"
                        ? "Prioritizing nearby listings within ±15% budget"
                        : "Ưu tiên căn cùng khu vực và tầm giá ±15%"
                    }
                    viewAllHref={similarSearchHref}
                    className="py-2 md:py-4"
                  />
                </div>
              )}

              <ApartmentInformation
                apartment={apartment}
                displayCode={displaySourceCode}
                internalCode={internalSourceCode}
                publicCode={publicListingCode}
                formattedPrice={formattedPrice}
                availability={availability}
                isCollaborator={isCollaborator}
                isAdmin={isAdmin}
                isDirector={userData?.role === "director"}
                canViewLocationMap={canViewMap(userData)}
                commissionLabel={formatCommission(apartment.commission)}
                onCopyInternalInfo={handleCopyInternalInfo}
                onCopyField={copyQuickField}
              />
            </div>

            <div className="relative min-w-0">
              <BookingWidget
                apartment={apartment}
                isFavorited={isFavorited}
                onFavoriteToggle={handleFavoriteToggle}
                isFavLoading={isFavLoading}
                availability={availability}
                statusHeader={statusHeader}
                statusLabel={statusLabel}
                statusTextColor={statusTextColor}
                statusDotColor={statusDotColor}
                hideMobileBar={isGalleryLightboxOpen}
                hasSimilarApartments={initialRelated.length > 0}
                adminControls={adminQuickControlsNode}
              />
            </div>
          </div>
        </div>
        {!isRented && initialRelated.length > 0 && (
          <RelatedApartments
            related={initialRelated.slice(0, 6)}
            viewAllHref={similarSearchHref}
          />
        )}
      </main>
      {!isGalleryLightboxOpen && <Footer />}
    </>
  );
}
