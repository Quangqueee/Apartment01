"use client";
import JSZip from "jszip";
import { Progress } from "@/components/ui/progress";
import { formatPrice } from "@/lib/utils";
import BookingWidget from "@/components/booking-widget";
import {
  Heart,
  Share,
  Check,
  Link as LinkIcon,
  Clock,
  ArrowRight,
  ArrowUpCircle,
  ChevronLeft,
  ChevronRight,
  X,
  Download,
  Loader2,
  MapPin,
  BadgeCheck,
  Copy,
  FolderPlus,
  ShoppingBag,
  Pencil,
  ShieldCheck,
  Hash,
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
import Link from "next/link";
import Header from "@/components/header";
import Footer from "@/components/footer";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { setApartmentFavorite } from "@/lib/favorites-client";
import ApartmentCard from "@/components/apartment-card";
import ApartmentImageGallery from "@/components/apartment-image-gallery";
import ApartmentInformation from "@/components/apartment-information";
import CreateProposalDialog from "@/components/create-proposal-dialog";
import { buildZaloSharePost } from "@/lib/ctv-share-kit";
import {
  copyFromElement,
  copyOrShareText,
  copyTextNow,
  ensureCopyField,
  getPageShareUrl,
  openMessengerWithLink,
  openZaloWithLink,
  prefersNativeShare,
  shareViaSystem,
  shouldUseSystemShare,
  type SharePayload,
} from "@/lib/web-share";

const MessengerSvgIcon = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    className={className}
  >
    <defs>
      <linearGradient
        id="messenger-grad"
        x1="12.0229"
        y1="23.3662"
        x2="11.9644"
        y2="2.57322"
        gradientUnits="userSpaceOnUse"
      >
        <stop stopColor="#0068FF" />
        <stop offset="0.77" stopColor="#A033FF" />
        <stop offset="1" stopColor="#FF5280" />
      </linearGradient>
    </defs>
    <path
      fill="url(#messenger-grad)"
      d="M12 2C6.18 2 1.5 6.36 1.5 11.75C1.5 14.86 3.03 17.63 5.48 19.38V23C5.48 23.28 5.76 23.46 6.02 23.33L8.85 21.84C9.85 22.09 10.91 22.25 12 22.25C17.82 22.25 22.5 17.89 22.5 12.5C22.5 7.11 17.82 2 12 2ZM12.7 14.84L10.23 12.19L5.34 14.84L10.74 9.1L13.29 11.77L18.11 9.12L12.7 14.84Z"
    />
  </svg>
);

const ZaloSvgIcon = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 48 48"
    className={className}
  >
    <path
      fill="#2962ff"
      d="M15,36V6.827l-1.211-0.811C8.64,8.083,5,13.112,5,19v10c0,7.732,6.268,14,14,14h10  c4.722,0,8.883-2.348,11.417-5.931V36H15z"
    ></path>
    <path
      fill="#eee"
      d="M29,5H19c-1.845,0-3.601,0.366-5.214,1.014C10.453,9.25,8,14.528,8,19  c0,6.771,0.936,10.735,3.712,14.607c0.216,0.301,0.357,0.653,0.376,1.022c0.043,0.835-0.129,2.365-1.634,3.742  c-0.162,0.148-0.059,0.419,0.16,0.428c0.942,0.041,2.843-0.014,4.797-0.877c0.557-0.246,1.191-0.203,1.729,0.083  C20.453,39.764,24.333,40,28,40c4.676,0,9.339-1.04,12.417-2.916C42.038,34.799,43,32.014,43,29V19C43,11.268,36.732,5,29,5z"
    ></path>
    <path
      fill="#2962ff"
      d="M36.75,27C34.683,27,33,25.317,33,23.25s1.683-3.75,3.75-3.75s3.75,1.683,3.75,3.75 S38.817,27,36.75,27z M36.75,21c-1.24,0-2.25,1.01-2.25,2.25s1.01,2.25,2.25,2.25S39,24.49,39,23.25S37.99,21,36.75,21z"
    ></path>
    <path
      fill="#2962ff"
      d="M31.5,27h-1c-0.276,0-0.5-0.224-0.5-0.5V18h1.5V27z"
    ></path>
    <path
      fill="#2962ff"
      d="M27,19.75v0.519c-0.629-0.476-1.403-0.769-2.25-0.769c-2.067,0-3.75,1.683-3.75,3.75  S22.683,27,24.75,27c0.847,0,1.621-0.293,2.25-0.769V26.5c0,0.276,0.224,0.5,0.5,0.5h1v-7.25H27z M24.75,25.5 c-1.24,0-2.25-1.01-2.25-2.25S23.51,21,24.75,21S27,22.01,27,23.25S25.99,25.5,24.75,25.5z"
    ></path>
    <path
      fill="#2962ff"
      d="M21.25,18h-8v1.5h5.321L13,26h0.026c-0.163,0.211-0.276,0.463-0.276,0.75V27h7.5  c0.276,0,0.5-0.224,0.5-0.5v-1h-5.321L21,19h-0.026c0.163-0.211,0.276-0.463,0.276-0.75V18z"
    ></path>
  </svg>
);

function ShareModal({
  isOpen,
  onClose,
  payload,
}: {
  isOpen: boolean;
  onClose: () => void;
  payload: SharePayload;
}) {
  const [copied, setCopied] = useState(false);
  const copyFieldRef = useRef<HTMLTextAreaElement>(null);
  const actionLockRef = useRef(false);
  const { toast } = useToast();

  const runShareAction = (action: () => void) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    action();
    window.setTimeout(() => {
      actionLockRef.current = false;
    }, 700);
  };

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
      return;
    }
    ensureCopyField();
  }, [isOpen]);

  const shareUrl = () => payload.url || getPageShareUrl();

  const copyLinkNow = (url: string) =>
    copyFromElement(copyFieldRef.current, url) || copyTextNow(url);

  const handleCopyLink = () => {
    runShareAction(() => {
      void (async () => {
        const url = shareUrl();
        const result = await copyOrShareText(url, {
          title: payload.title,
          url,
        });

        if (result === "copied") {
          setCopied(true);
          toast({
            title: "Đã sao chép liên kết!",
            className: "bg-black text-white border-none",
          });
          setTimeout(() => setCopied(false), 2000);
          return;
        }

        if (result === "shared" || result === "cancelled") {
          onClose();
          return;
        }

        toast({
          variant: "destructive",
          title: "Không sao chép được",
          description: "Hãy chọn Zalo hoặc Messenger trong danh sách chia sẻ.",
        });
      })();
    });
  };

  const handleMessengerShare = () => {
    runShareAction(() => {
      const url = shareUrl();
      copyLinkNow(url);
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        void navigator.clipboard.writeText(url);
      }
      openMessengerWithLink(url);

      toast({
        title: "Đã sao chép link!",
        description: "Đang mở Messenger để bạn dán gửi bạn bè.",
        className: "bg-purple-50 text-purple-900 border-purple-200",
      });
    });
  };

  const handleZaloShare = () => {
    runShareAction(() => {
      const url = shareUrl();
      if (!prefersNativeShare()) {
        copyLinkNow(url);
      }
      openZaloWithLink(url);

      toast({
        title: "Đang mở Zalo",
        description: "Nếu không tự điền, dán link từ Chia sẻ → Copy.",
        className: "bg-blue-50 text-blue-900 border-blue-100",
      });
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          // 🚀 FIX LỖI GÓC CẠNH: Thêm overflow-hidden để ép toàn bộ nội dung con không bị tràn ra ngoài khung bo góc tròn
          "p-0 border-none shadow-2xl z-[100] gap-0 bg-white flex flex-col overflow-hidden [&>button.absolute]:hidden",

          // Đảm bảo cả hai chế độ màn hình đều được bo tròn toàn bộ 4 góc hoặc khớp chuẩn Bottom Sheet di động
          "sm:max-w-[400px] sm:rounded-[2rem]",
          "dialog-sheet-mobile max-sm:w-full max-sm:rounded-t-[2rem] max-sm:rounded-b-none max-sm:pb-[var(--safe-bottom)]",
          "max-sm:data-[state=open]:animate-in max-sm:data-[state=closed]:animate-out",
          "max-sm:data-[state=open]:slide-in-from-bottom-full max-sm:data-[state=closed]:slide-out-to-bottom-full",
          "max-sm:duration-300 max-sm:ease-out",
        )}
      >
        <DialogHeader className="px-6 py-5 border-b border-gray-100 flex flex-row items-center justify-between sticky top-0 bg-white z-10 shrink-0 text-left">
          <DialogTitle className="font-headline text-[18px] font-bold text-gray-900 m-0 !mt-0 leading-none">
            Chia sẻ căn hộ này
          </DialogTitle>
          <button
            onClick={onClose}
            className="p-1.5 -mr-1.5 rounded-full hover:bg-gray-100 transition-colors focus:outline-none"
          >
            <X className="h-5 w-5 text-gray-500" />
          </button>
        </DialogHeader>

        {/* 🚀 FIX LỖI NỀN XÁM ĐÁY: Bo tròn nhẹ phần đáy hoặc đồng bộ màu nền container */}
        <div className="relative flex flex-col gap-3 p-5 bg-white rounded-b-[2rem]">
          <textarea
            ref={copyFieldRef}
            aria-hidden="true"
            tabIndex={-1}
            readOnly
            inputMode="none"
            autoComplete="off"
            className="pointer-events-none absolute left-0 top-0 h-px w-px caret-transparent opacity-[0.01]"
            style={{ fontSize: 16 }}
          />
          <button
            type="button"
            onClick={handleCopyLink}
            aria-label="Sao chép liên kết căn hộ"
            className="flex items-center gap-4 p-3.5 rounded-[1.25rem] bg-white border border-gray-100 shadow-[0_2px_15px_rgba(0,0,0,0.03)] hover:border-gray-300 transition-all group"
          >
            <div
              className={cn(
                "p-2.5 rounded-full text-white transition-colors",
                copied ? "bg-green-500" : "bg-gray-400 group-hover:bg-gray-600",
              )}
            >
              {copied ? (
                <Check className="h-5 w-5" />
              ) : (
                <LinkIcon className="h-5 w-5" />
              )}
            </div>
            <div className="text-left min-w-0">
              <p className="font-bold text-gray-900 text-[15px] mb-0.5">
                Sao chép liên kết
              </p>
              <p className="text-[13px] text-gray-500 leading-snug">
                Copy link
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleMessengerShare}
            aria-label="Chia sẻ qua Facebook Messenger"
            className="flex items-center gap-4 p-3.5 rounded-[1.25rem] bg-white border border-purple-100 shadow-[0_2px_15px_rgba(160,51,255,0.06)] hover:border-purple-300 transition-all"
          >
            <div className="p-1 rounded-full bg-white text-white shrink-0">
              <MessengerSvgIcon className="h-[40px] w-[40px]" />
            </div>
            <div className="text-left">
              <p className="font-bold text-transparent bg-clip-text bg-gradient-to-r from-[#0068FF] to-[#FF5280] text-[15px] mb-0.5">
                Messenger
              </p>
              <p className="text-[13px] text-gray-500 leading-snug">
                Gửi tin nhắn riêng tư
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleZaloShare}
            aria-label="Chia sẻ qua Zalo"
            className="flex items-center gap-4 p-3.5 rounded-[1.25rem] bg-white border border-[#0068FF]/20 shadow-[0_2px_15px_rgba(0,104,255,0.05)] hover:border-[#0068FF]/40 transition-all"
          >
            <div className="p-1 rounded-full bg-white text-white">
              <ZaloSvgIcon className="h-[40px] w-[40px]" />
            </div>
            <div className="text-left">
              <p className="font-bold text-[#0068FF] text-[15px] mb-0.5">
                Zalo
              </p>
              <p className="text-[13px] text-[#0068FF]/70 leading-snug">
                Sao chép & mở Zalo
              </p>
            </div>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function RelatedApartments({ related }: { related: Apartment[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
      setCanScrollLeft(scrollLeft > 0);
      setCanScrollRight(Math.ceil(scrollLeft + clientWidth) < scrollWidth - 2);
    }
  };

  useEffect(() => {
    if (related.length > 0) {
      checkScroll();
      window.addEventListener("resize", checkScroll);
      return () => window.removeEventListener("resize", checkScroll);
    }
  }, [related.length]);

  const scroll = (direction: "left" | "right") => {
    if (scrollRef.current) {
      const { current } = scrollRef;
      const scrollAmount =
        direction === "left" ? -current.clientWidth : current.clientWidth;
      current.scrollBy({ left: scrollAmount, behavior: "smooth" });
    }
  };

  if (related.length === 0) return null;

  return (
    <div className="py-8 md:py-16">
      <div className="container mx-auto px-4 md:px-6">
        <div className="rounded-[2.5rem] bg-gray-50/65 p-6 md:p-10 border border-gray-100/80 shadow-sm relative">
          <div className="flex items-center justify-between mb-4 md:mb-8">
            <h3 className="font-headline text-2xl md:text-3xl font-bold text-gray-900">
              Có thể bạn cũng thích
            </h3>
            <div className="flex items-center gap-6">
              <div className="hidden md:flex items-center gap-2">
                <button
                  onClick={() => scroll("left")}
                  disabled={!canScrollLeft}
                  className={`h-10 w-10 flex items-center justify-center rounded-full border border-gray-200 bg-white transition-all shadow-sm ${canScrollLeft ? "hover:border-primary hover:text-primary hover:shadow active:scale-95 text-gray-700 cursor-pointer" : "opacity-40 cursor-not-allowed text-gray-300"}`}
                >
                  <ChevronLeft className="h-5 w-5 stroke-[2]" />
                </button>
                <button
                  onClick={() => scroll("right")}
                  disabled={!canScrollRight}
                  className={`h-10 w-10 flex items-center justify-center rounded-full border border-gray-200 bg-white transition-all shadow-sm ${canScrollRight ? "hover:border-primary hover:text-primary hover:shadow active:scale-95 text-gray-700 cursor-pointer" : "opacity-40 cursor-not-allowed text-gray-300"}`}
                >
                  <ChevronRight className="h-5 w-5 stroke-[2]" />
                </button>
              </div>
              <Link
                href="/"
                className="flex items-center gap-2 text-primary font-bold hover:underline text-sm md:text-base"
              >
                Xem tất cả <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
          <div className="md:hidden text-center text-xs font-medium text-gray-400 flex items-center justify-center gap-3 mb-3">
            <span className="opacity-60 text-base">←</span>
            <span>Vuốt ngang để xem thêm</span>
            <span className="opacity-60 text-base">→</span>
          </div>
          <div
            ref={scrollRef}
            onScroll={checkScroll}
            className="flex w-full gap-6 overflow-x-auto snap-x snap-mandatory py-2 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] [touch-action:pan-x_pan-y]"
          >
            {related.map((apt) => (
              <div
                key={apt.id}
                className="w-full sm:w-[calc(50%-0.75rem)] lg:w-[calc(25%-1.125rem)] flex-shrink-0 snap-start"
              >
                <ApartmentCard apartment={apt} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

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
  useEffect(() => {
    setApartment(initialApartment);
  }, [initialApartment]);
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

  useEffect(() => {
    ensureCopyField();
  }, []);

  const sharePayload: SharePayload = {
    title: apartment.title,
    text: `${apartment.title} — ${formatPrice(apartment.price)}`,
    url: "",
  };

  const handleOpenShare = async () => {
    const payload: SharePayload = {
      ...sharePayload,
      url: getPageShareUrl(),
    };

    if (shouldUseSystemShare()) {
      const result = await shareViaSystem(payload);
      if (result === "shared" || result === "cancelled") return;
    }

    setShareOpen(true);
  };

  const isAdmin = (userData?.role === "admin" || userData?.role === "director");
  const isCollaborator = userData?.role === "collaborator" || userData?.role === "agent" || isAdmin;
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
      void revalidateApartmentCacheAction(apartment.id);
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
      void revalidateApartmentCacheAction(apartment.id);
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
    if (!user) {
      setIsFavorited(false);
      return;
    }
    setIsFavorited(favoriteIds.includes(apartmentId));
  }, [user, favoriteIds, apartmentId]);

  const handleFavoriteToggle = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!user) {
      toast({
        title: "Yêu cầu đăng nhập",
        description: "Vui lòng đăng nhập để lưu căn hộ.",
      });
      router.push("/login");
      return;
    }
    setIsFavLoading(true);
    const nextIsFavorited = !isFavorited;
    setApartmentFavorite(user, apartmentId, nextIsFavorited)
      .then(() => {
        setIsFavorited(nextIsFavorited);
        toast({
          title: nextIsFavorited
            ? "Đã lưu vào danh sách yêu thích"
            : "Đã bỏ lưu",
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
  const formattedPrice =
    typeof apartment.price === "number"
      ? `₫${(apartment.price * 1000000).toLocaleString("vi-VN")}`
      : formatPrice(apartment.price);
  const displayDate = apartment.updatedAt?.seconds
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
  const roomTypeLabel =
    ROOM_TYPES.find((item) => item.value === apartment.roomType)?.label ||
    apartment.roomType ||
    "Căn hộ";
  const publicMetaTags = [
    categoryMeta.label,
    roomTypeLabel,
    apartment.minimumLease?.trim() ? `HĐ ${apartment.minimumLease.trim()}` : "Thuê dài hạn",
    ...(apartment.tags?.includes("pet_friendly") ? ["Cho phép thú cưng"] : []),
    ...(apartment.tags?.includes("lake_view") ? ["Tầm nhìn hồ"] : []),
    "Xem nhà miễn phí",
  ];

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

      <ShareModal
        isOpen={shareOpen}
        onClose={() => setShareOpen(false)}
        payload={sharePayload}
      />

      {isCollaborator && (
        <CreateProposalDialog
          open={proposalOpen}
          onOpenChange={setProposalOpen}
          apartments={proposalApartments}
        />
      )}

      <main className="flex-1 bg-white min-h-screen font-body text-[#222222] overflow-x-clip">
        <div className="pt-0 md:pt-6">
          <div className="container mx-auto px-0 md:px-6">
            <ApartmentImageGallery
              imageUrls={apartment.imageUrls}
              apartmentCode={downloadListingCode}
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

        <div className="container mx-auto px-6 mt-0 md:mt-10 mb-6 lg:mb-16 pb-20 lg:pb-0">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-10">
            <div className="lg:col-span-8">
              <div className="pt-5 pb-5 md:pt-1 md:pb-6 space-y-4">
                {/* Dải meta trên tiêu đề: Hạng mục + Trạng thái + Mã căn */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-100/80 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-stone-700">
                      {categoryMeta.label}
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
                      {statusLabel}
                    </span>

                    {isAdmin ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void copyQuickField(internalSourceCode, "mã nội bộ")
                          }
                          title="Sao chép mã nguồn nội bộ"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-2.5 py-1 font-mono text-xs font-bold text-white transition-colors hover:bg-stone-800"
                        >
                          <span>Nội bộ: {internalSourceCode}</span>
                          <Copy className="h-3 w-3 text-stone-300" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void copyQuickField(publicListingCode, "mã public")
                          }
                          title="Sao chép mã public"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#cda533]/50 bg-[#faf7f0] px-2.5 py-1 font-mono text-xs font-bold text-stone-900 transition-colors hover:bg-[#cda533]/20"
                        >
                          <span>Public: {publicListingCode}</span>
                          <Copy className="h-3 w-3 text-[#9b8052]" />
                        </button>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-500">
                        {isCollaborator ? "Mã nguồn:" : "Mã căn:"}{" "}
                        <strong className="font-bold tracking-wide text-stone-900">
                          {displaySourceCode}
                        </strong>
                      </span>
                    )}
                  </div>

                  <h1 className="text-[22px] md:text-[30px] font-bold text-stone-900 leading-[1.24] tracking-[-0.02em] font-airbnb">
                    {isCollaborator
                      ? apartment.title
                      : apartment.aiContent?.seoTitle || apartment.title}
                  </h1>
                </div>

                {/* Vị trí, địa chỉ chính xác (Admin/GĐ) & thời gian cập nhật */}
                <div className="flex flex-col gap-1.5 text-sm text-stone-600">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <span className="inline-flex items-center gap-1.5 font-medium text-stone-700">
                      <MapPin
                        aria-hidden="true"
                        className="h-4 w-4 text-stone-500 shrink-0"
                      />
                      {apartment.district
                        ? `${apartment.district}, Hà Nội`
                        : "Hà Nội"}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-xs text-stone-500">
                      <Clock
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      Cập nhật: <ClientFormattedDate date={displayDate} />
                    </span>
                    <div className="hidden md:flex items-baseline gap-1 lg:hidden ml-auto">
                      <span className="text-2xl font-bold tracking-tight text-stone-900">
                        {formattedPrice}
                      </span>
                      <span className="text-sm font-normal text-stone-500">
                        /tháng
                      </span>
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-amber-200/80 bg-[#faf7f0] px-3 py-2 text-xs text-stone-800">
                      <span className="font-bold uppercase tracking-wider text-[#9b8052]">
                        Địa chỉ chính xác:
                      </span>
                      <span className="font-semibold text-stone-900">
                        {apartment.address?.trim() || "Chưa cập nhật"}
                      </span>
                      {apartment.address?.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            void copyQuickField(
                              apartment.address,
                              "địa chỉ chính xác",
                            )
                          }
                          className="ml-auto inline-flex items-center gap-1 rounded-md border border-[#cda533]/40 bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-700 hover:bg-amber-50"
                        >
                          <Copy className="h-3 w-3" /> Copy
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Thanh hành động gọn gàng, nhóm trực quan */}
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-stone-200/80 bg-stone-50/70 p-2">
                  <button
                    type="button"
                    onClick={handleFavoriteToggle}
                    disabled={isFavLoading}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs md:text-[13px] font-semibold transition-all active:scale-[0.98]",
                      isFavorited
                        ? "border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                        : "border-stone-300 bg-white text-stone-800 hover:border-stone-400 hover:bg-stone-50",
                    )}
                  >
                    <Heart
                      className={cn(
                        "h-3.5 w-3.5 shrink-0",
                        isFavorited && "fill-current",
                      )}
                    />
                    {isFavorited ? "Đã lưu" : "Lưu"}
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleCompare(apartment)}
                    aria-pressed={compared}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs md:text-[13px] font-semibold transition-all active:scale-[0.98]",
                      compared
                        ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                        : "border-stone-300 bg-white text-stone-800 hover:border-stone-400 hover:bg-stone-50",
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
                    So sánh
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenShare}
                    className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs md:text-[13px] font-semibold text-stone-800 transition-all hover:border-stone-400 hover:bg-stone-50 active:scale-[0.98]"
                  >
                    <Share className="h-3.5 w-3.5 shrink-0" />
                    Chia sẻ
                  </button>

                  {!isCollaborator && (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleViewingCart(apartment)}
                        aria-pressed={inViewingCart}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs md:text-[13px] font-semibold transition-all active:scale-[0.98]",
                          inViewingCart
                            ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                            : "border-stone-900 bg-stone-900 text-white hover:bg-stone-800",
                        )}
                      >
                        <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                        {inViewingCart
                          ? `Đã vào giỏ xem (${viewingCartItems.length})`
                          : "Thêm vào giỏ xem"}
                      </button>

                      {viewingCartItems.length > 0 && (
                        <Link
                          href="/gio-xem-nha"
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#cda533]/70 bg-[#cda533]/15 px-3.5 py-1.5 text-xs md:text-[13px] font-bold text-stone-900 hover:bg-[#cda533]/25 transition-colors"
                        >
                          Đặt lịch ngay ({viewingCartItems.length})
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
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#cda533]/70 bg-[#faf7f0] px-3.5 py-1.5 text-xs md:text-[13px] font-semibold text-stone-900 transition-all hover:bg-[#cda533] hover:text-stone-950 active:scale-[0.98]"
                      >
                        {zaloCopied ? (
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 shrink-0 text-[#9b8052]" />
                        )}
                        {zaloCopied ? "Đã copy!" : "Copy tin"}
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadImages}
                        disabled={isDownloading}
                        className="inline-flex items-center gap-1.5 rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs md:text-[13px] font-semibold text-stone-800 transition-all hover:border-[#cda533] hover:bg-[#faf7f0] hover:text-[#9b8052] active:scale-[0.98] disabled:opacity-60"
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
                          "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs md:text-[13px] font-semibold transition-all active:scale-[0.98]",
                          inProposalCart
                            ? "border-[#cda533] bg-[#faf7f0] text-stone-900"
                            : "border-stone-300 bg-white text-stone-800 hover:border-[#cda533] hover:bg-[#faf7f0]",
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
                        className="inline-flex items-center gap-1.5 rounded-full border border-stone-900 bg-stone-900 px-3.5 py-1.5 text-xs md:text-[13px] font-semibold text-[#f3d684] transition-all hover:bg-stone-800 active:scale-[0.98]"
                      >
                        <LinkIcon className="h-3.5 w-3.5 shrink-0" />
                        Tạo link khách
                      </button>
                    </>
                  )}
                </div>

                {/* Khối Quản trị nhanh chỉ dành cho Admin & Giám đốc */}
                {isAdmin && (
                  <section
                    aria-label="Quản trị nhanh căn hộ"
                    className="rounded-2xl border border-[#cda533]/45 bg-white p-4 shadow-[0_6px_24px_rgba(28,25,23,0.05)] space-y-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-stone-100 pb-3">
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#faf7f0] text-[#9b8052] border border-[#cda533]/30">
                          <ShieldCheck className="h-4 w-4" />
                        </span>
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider text-stone-900">
                            Quản trị nhanh (Admin / Giám đốc)
                          </p>
                          <p className="text-[11px] text-stone-500">
                            Sửa trực tiếp, đổi trạng thái phòng hoặc Push lên đầu trang
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/${ADMIN_PATH}/apartments/${apartment.id}/edit`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-800 transition-all hover:border-stone-900 hover:bg-stone-900 hover:text-white active:scale-[0.98]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Sửa nhanh
                        </Link>

                        <button
                          type="button"
                          onClick={() => void handleAdminPush()}
                          disabled={adminPushing || !!adminStatusSaving}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-all hover:bg-blue-700 active:scale-[0.98] disabled:opacity-60"
                        >
                          {adminPushing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ArrowUpCircle className="h-3.5 w-3.5" />
                          )}
                          Push lên đầu
                        </button>
                      </div>
                    </div>

                    {/* Đổi nhanh 3 trạng thái */}
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                        Chỉnh nhanh trạng thái phòng
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {(
                          [
                            {
                              state: "available" as const,
                              label: "Còn trống",
                              dotClass: "bg-emerald-500",
                              activeClass:
                                "border-emerald-500 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500/30",
                            },
                            {
                              state: "unconfirmed" as const,
                              label: "Cần xác nhận",
                              dotClass: "bg-amber-500",
                              activeClass:
                                "border-amber-500 bg-amber-50 text-amber-900 ring-1 ring-amber-500/30",
                            },
                            {
                              state: "rented" as const,
                              label: "Tạm hết (Đã thuê)",
                              dotClass: "bg-stone-500",
                              activeClass:
                                "border-stone-500 bg-stone-100 text-stone-900 ring-1 ring-stone-400/40",
                            },
                          ] as const
                        ).map((opt) => {
                          const isCurrent = availability.state === opt.state;
                          const isSavingThis = adminStatusSaving === opt.state;
                          return (
                            <button
                              key={opt.state}
                              type="button"
                              disabled={!!adminStatusSaving || adminPushing}
                              onClick={() =>
                                void handleAdminStatusChange(opt.state)
                              }
                              className={cn(
                                "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-all active:scale-[0.99] disabled:opacity-60",
                                isCurrent
                                  ? opt.activeClass
                                  : "border-stone-200 bg-stone-50/70 text-stone-700 hover:border-stone-300 hover:bg-white",
                              )}
                            >
                              <span className="inline-flex items-center gap-2">
                                {isSavingThis ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <span
                                    className={cn(
                                      "h-2.5 w-2.5 rounded-full",
                                      opt.dotClass,
                                    )}
                                  />
                                )}
                                <span>{opt.label}</span>
                              </span>
                              {isCurrent && <Check className="h-3.5 w-3.5" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 3 ô thông tin nội bộ bắt buộc: Địa chỉ chính xác + Mã nguồn nội bộ + Mã nguồn Public */}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div className="rounded-xl border border-stone-200/80 bg-stone-50/70 p-3">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-semibold text-stone-500">
                            Địa chỉ chính xác
                          </span>
                          {apartment.address?.trim() && (
                            <button
                              type="button"
                              onClick={() =>
                                void copyQuickField(
                                  apartment.address,
                                  "địa chỉ chính xác",
                                )
                              }
                              className="text-stone-400 hover:text-stone-800"
                              title="Sao chép địa chỉ"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-1 text-xs font-bold text-stone-900 break-words">
                          {apartment.address?.trim() || "Chưa cập nhật"}
                        </p>
                      </div>

                      <div className="rounded-xl border border-stone-200/80 bg-stone-50/70 p-3">
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-stone-500">
                            <Hash className="h-3 w-3" /> Mã nguồn nội bộ
                          </span>
                          {apartment.sourceCode?.trim() && (
                            <button
                              type="button"
                              onClick={() =>
                                void copyQuickField(
                                  internalSourceCode,
                                  "mã nội bộ",
                                )
                              }
                              className="text-stone-400 hover:text-stone-800"
                              title="Sao chép mã nội bộ"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-1 font-mono text-xs font-bold text-stone-900 break-all">
                          {internalSourceCode}
                        </p>
                      </div>

                      <div className="rounded-xl border border-[#cda533]/35 bg-[#faf7f0]/70 p-3">
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9b8052]">
                            <Hash className="h-3 w-3" /> Mã nguồn Public
                          </span>
                          {publicListingCode !== "Chưa cấp mã" && (
                            <button
                              type="button"
                              onClick={() =>
                                void copyQuickField(
                                  publicListingCode,
                                  "mã public",
                                )
                              }
                              className="text-[#9b8052] hover:text-stone-900"
                              title="Sao chép mã public"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-1 font-mono text-xs font-bold text-stone-900 break-all">
                          {publicListingCode}
                        </p>
                      </div>
                    </div>
                  </section>
                )}

                {/* Nhóm tag đặc trưng kiểu Nestliving — chỉ hiển thị cho khách thuê, ẩn với CTV/Admin/Giám đốc */}
                {!isCollaborator && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {publicMetaTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center rounded-lg bg-[#f3efe7] px-3 py-1.5 text-xs font-semibold text-stone-700"
                      >
                        {tag}
                      </span>
                    ))}
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs">
                      <BadgeCheck aria-hidden="true" className="h-3.5 w-3.5" />
                      0đ phí môi giới
                    </span>
                  </div>
                )}
              </div>

              <ApartmentInformation
                apartment={apartment}
                displayCode={displaySourceCode}
                internalCode={internalSourceCode}
                publicCode={publicListingCode}
                formattedPrice={formattedPrice}
                availability={availability}
                isCollaborator={isCollaborator}
                isAdmin={isAdmin}
                commissionLabel={formatCommission(apartment.commission)}
                onCopyInternalInfo={handleCopyInternalInfo}
              />
            </div>

            <div className="lg:col-span-4 relative">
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
              />
            </div>
          </div>
        </div>
        {initialRelated.length > 0 && (
          <RelatedApartments related={initialRelated} />
        )}
      </main>
      {!isGalleryLightboxOpen && <Footer />}
    </>
  );
}
