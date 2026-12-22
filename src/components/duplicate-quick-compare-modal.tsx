"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { doc, getDoc } from "firebase/firestore";
import {
  ArrowLeftRight,
  ArrowUpToLine,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns2,
  ExternalLink,
  FileText,
  ImageOff,
  Images,
  LayoutGrid,
  Link2,
  Loader2,
  MapPin,
  Maximize2,
  Pencil,
  Phone,
  Trash2,
  XCircle,
} from "lucide-react";
import { auth, db } from "@/firebase";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { revalidateApartmentCacheAction } from "@/app/actions";
import { buildApartmentPath } from "@/lib/apartment-url";

async function revalidateCacheWithAuth(
  apartmentId: string,
  context: string,
  scope: "public_listing" | "pii_only" = "public_listing",
) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    console.warn(`revalidateApartmentCacheAction (${context}) skipped: missing auth token`);
    return;
  }
  await revalidateApartmentCacheAction(token, apartmentId, { scope }).catch(
    (err) => {
      console.warn(`revalidateApartmentCacheAction (${context}):`, err);
    },
  );
}
import {
  notifyPartnerStatusChangeClient,
  pushApartmentClient,
  syncDuplicateApartmentQuickClient,
} from "@/lib/apartments-write-client";
import {
  findAdminBroadCacheItem,
  patchAdminBroadCacheItem,
  removeAdminBroadCacheItem,
} from "@/lib/admin-apartments-client";
import {
  formatAvailabilityCheckedDate,
  getApartmentAvailabilityStatus,
} from "@/lib/apartment-availability";
import { mergeApartmentPrivateDocs } from "@/lib/apartment-pii";
import {
  normalizePhoneListString,
  validatePhoneListString,
} from "@/lib/phone-list";
import { ADMIN_PATH, ROOM_TYPES } from "@/lib/constants";
import { getPublicListingCode } from "@/lib/source-code";
import type { DuplicateMatchItem } from "@/lib/apartment-duplicate";
import type { Apartment } from "@/lib/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn, formatRelativeTime } from "@/lib/utils";

export interface DuplicateCompareExtraMeta {
  commission?: string;
  electricityFee?: string;
  waterFee?: string;
  internetFee?: string;
  serviceFees?: string;
  deposit?: string;
  minimumLease?: string;
}

export interface DuplicateCompareCandidate extends DuplicateCompareExtraMeta {
  label?: string;
  title?: string;
  address?: string;
  district?: string;
  sourceCode?: string;
  roomType?: string;
  roomName?: string;
  price?: number | string;
  area?: number | string;
  landlordPhoneNumber?: string;
  imageUrls?: string[];
  details?: string;
  postedAt?: string;
}

interface ExistingCompareDetail extends DuplicateCompareExtraMeta {
  id: string;
  exists: boolean;
  fetchedAt: number;
  title?: string;
  address?: string;
  district?: string;
  sourceCode?: string;
  publicNumber?: number;
  roomType?: string;
  price?: number;
  area?: number;
  status?: string;
  submissionStatus?: string;
  landlordPhoneNumber?: string;
  availabilityCheckedAt?: string;
  manualUnconfirmed?: boolean;
  updatedAt?: Apartment["updatedAt"];
  createdAt?: Apartment["createdAt"];
  details?: string;
  imageUrls: string[];
}

export interface AddressOverride {
  title?: string;
  address?: string;
}

const COMPARE_CACHE_TTL_MS = 5 * 60 * 1000;
const compareDetailCache = new Map<string, ExistingCompareDetail>();

const ROOM_TYPE_LABEL_MAP = new Map<string, string>(
  ROOM_TYPES.map((item) => [item.value, item.label]),
);

function normalizePhoneDigitsSet(raw?: string): string {
  if (!raw) return "";
  const list = raw
    .split(/[,;\n/|]+/)
    .map((part) => {
      let d = part.replace(/\D/g, "");
      if (d.startsWith("84") && d.length >= 10 && d.length <= 12) {
        d = `0${d.slice(2)}`;
      }
      return d;
    })
    .filter((d) => d.length >= 8);
  return Array.from(new Set(list)).sort().join(",");
}

function normalizeLooseText(raw?: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function cleanImageList(raw?: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function formatNumberCompact(val?: number | string): string {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return "—";
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

function extractFilenameHint(url: string): string {
  try {
    const u = new URL(url);
    const decoded = decodeURIComponent(u.pathname);
    const tail = decoded.split("/").pop() || "";
    return tail.length > 32 ? `${tail.slice(0, 14)}…${tail.slice(-12)}` : tail;
  } catch {
    return "";
  }
}

function readStr(val: unknown): string | undefined {
  return typeof val === "string" && val.trim() ? val.trim() : undefined;
}

export interface DuplicateQuickCompareModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidate: DuplicateCompareCandidate;
  matches: DuplicateMatchItem[];
  initialMatchId?: string;
  isAdmin: boolean;
  deletedIds?: ReadonlySet<string>;
  pushedIds?: ReadonlySet<string>;
  phoneOverrides?: Record<string, string>;
  addressOverrides?: Record<string, AddressOverride>;
  onApartmentDeleted?: (id: string) => void;
  onApartmentPushed?: (id: string) => void;
  onApartmentPhoneUpdated?: (id: string, phone: string) => void;
  onApartmentAddressUpdated?: (id: string, next: AddressOverride) => void;
  onDismissDraftAndNext?: () => void;
}

export default function DuplicateQuickCompareModal({
  open,
  onOpenChange,
  candidate,
  matches,
  initialMatchId,
  isAdmin,
  deletedIds,
  pushedIds,
  phoneOverrides,
  addressOverrides,
  onApartmentDeleted,
  onApartmentPushed,
  onApartmentPhoneUpdated,
  onApartmentAddressUpdated,
  onDismissDraftAndNext,
}: DuplicateQuickCompareModalProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  const [activeMatchId, setActiveMatchId] = useState<string>(
    initialMatchId || matches[0]?.id || "",
  );
  const [viewMode, setViewMode] = useState<"grid" | "split">("grid");
  const [gridCols, setGridCols] = useState<2 | 3 | 4>(3);
  const [expandLeftPhotos, setExpandLeftPhotos] = useState(false);
  const [expandRightPhotos, setExpandRightPhotos] = useState(false);
  const [showInfoBelow, setShowInfoBelow] = useState(true);
  const [syncCarousel, setSyncCarousel] = useState(false);
  const [leftIdx, setLeftIdx] = useState(0);
  const [rightIdx, setRightIdx] = useState(0);

  const [detail, setDetail] = useState<ExistingCompareDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [localDeleted, setLocalDeleted] = useState<Set<string>>(new Set());
  const [localPushed, setLocalPushed] = useState<Set<string>>(new Set());
  const [localPhones, setLocalPhones] = useState<Record<string, string>>({});
  const [localAddresses, setLocalAddresses] = useState<
    Record<string, AddressOverride>
  >({});

  const [editingAddress, setEditingAddress] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [addressDraft, setAddressDraft] = useState("");
  const [savingAddress, setSavingAddress] = useState(false);

  const [pushing, setPushing] = useState(false);
  const [savingPhone, setSavingPhone] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const nextId =
      (initialMatchId && matches.some((m) => m.id === initialMatchId)
        ? initialMatchId
        : matches[0]?.id) || "";
    setActiveMatchId(nextId);
    setViewMode("grid");
    setExpandLeftPhotos(false);
    setExpandRightPhotos(false);
    setShowInfoBelow(true);
    setLeftIdx(0);
    setRightIdx(0);
    setEditingAddress(false);
    setConfirmDeleteOpen(false);
  }, [open, initialMatchId, matches]);

  const activeMatch = useMemo(() => {
    if (matches.length === 0) return null;
    return matches.find((m) => m.id === activeMatchId) || matches[0];
  }, [matches, activeMatchId]);

  const leftImages = useMemo(
    () => cleanImageList(candidate.imageUrls),
    [candidate.imageUrls],
  );

  // Tải ảnh & thông tin đầy đủ của căn cũ khi mở modal (RAM cache = 0 read, fallback 1 getDoc).
  useEffect(() => {
    if (!open || !activeMatch?.id) {
      setDetail(null);
      setLoadingDetail(false);
      setDetailError(null);
      return;
    }

    const id = activeMatch.id;
    const cacheKey = `${id}:${isAdmin ? "admin" : "public"}`;
    setRightIdx(0);
    setExpandRightPhotos(false);
    setEditingAddress(false);
    setDetailError(null);

    const cached = compareDetailCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < COMPARE_CACHE_TTL_MS) {
      setDetail(cached);
      setLoadingDetail(false);
      return;
    }

    const broadHit = isAdmin ? findAdminBroadCacheItem(id) : null;
    if (broadHit) {
      const fromBroad: ExistingCompareDetail = {
        id,
        exists: true,
        fetchedAt: Date.now(),
        title: broadHit.title,
        address: broadHit.address,
        district: broadHit.district,
        sourceCode: broadHit.sourceCode,
        publicNumber: broadHit.publicNumber,
        roomType: broadHit.roomType,
        price: broadHit.price,
        area: broadHit.area,
        status: broadHit.status,
        submissionStatus: broadHit.submissionStatus,
        landlordPhoneNumber: broadHit.landlordPhoneNumber,
        availabilityCheckedAt: broadHit.availabilityCheckedAt,
        manualUnconfirmed: broadHit.manualUnconfirmed,
        updatedAt: broadHit.updatedAt,
        createdAt: broadHit.createdAt,
        details: broadHit.details,
        commission:
          typeof broadHit.commission === "number"
            ? String(broadHit.commission)
            : readStr(broadHit.commission),
        electricityFee: readStr(broadHit.electricityFee),
        waterFee: readStr(broadHit.waterFee),
        internetFee: readStr(broadHit.internetFee),
        serviceFees: readStr(broadHit.serviceFees),
        deposit: readStr(broadHit.deposit),
        minimumLease: readStr(broadHit.minimumLease),
        imageUrls: cleanImageList(broadHit.imageUrls),
      };
      compareDetailCache.set(cacheKey, fromBroad);
      setDetail(fromBroad);
      setLoadingDetail(false);
      return;
    }

    let cancelled = false;
    setDetail(null);
    setLoadingDetail(true);

    (async () => {
      try {
        const [snap, contactSnap, staffSnap] = await Promise.all([
          getDoc(doc(db, "apartments", id)),
          isAdmin
            ? getDoc(doc(db, "apartments", id, "private", "contact")).catch(
                () => null,
              )
            : Promise.resolve(null),
          isAdmin
            ? getDoc(doc(db, "apartments", id, "private", "staff")).catch(
                () => null,
              )
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        if (!snap.exists()) {
          const missing: ExistingCompareDetail = {
            id,
            exists: false,
            fetchedAt: Date.now(),
            imageUrls: [],
          };
          compareDetailCache.set(cacheKey, missing);
          setDetail(missing);
          return;
        }
        const rootData = (snap.data() || {}) as Record<string, unknown>;
        const d = mergeApartmentPrivateDocs(
          { id, ...rootData } as Apartment,
          contactSnap?.exists()
            ? (contactSnap.data() as Record<string, unknown>)
            : null,
          staffSnap?.exists()
            ? (staffSnap.data() as Record<string, unknown>)
            : null,
        );
        const loaded: ExistingCompareDetail = {
          id,
          exists: true,
          fetchedAt: Date.now(),
          title: readStr(d.title),
          address: readStr(d.address),
          district: readStr(d.district),
          sourceCode: readStr(d.sourceCode),
          publicNumber:
            typeof d.publicNumber === "number" ? d.publicNumber : undefined,
          roomType: readStr(d.roomType),
          price:
            typeof d.price === "number" ? d.price : Number(d.price) || undefined,
          area:
            typeof d.area === "number" ? d.area : Number(d.area) || undefined,
          status: readStr(d.status),
          submissionStatus: readStr(d.submissionStatus),
          landlordPhoneNumber: readStr(d.landlordPhoneNumber),
          availabilityCheckedAt: readStr(d.availabilityCheckedAt),
          manualUnconfirmed: d.manualUnconfirmed === true,
          updatedAt: d.updatedAt as Apartment["updatedAt"],
          createdAt: d.createdAt as Apartment["createdAt"],
          details: readStr(d.details),
          commission:
            typeof d.commission === "number"
              ? String(d.commission)
              : readStr(d.commission),
          electricityFee: readStr(d.electricityFee),
          waterFee: readStr(d.waterFee),
          internetFee: readStr(d.internetFee),
          serviceFees: readStr(d.serviceFees),
          deposit: readStr(d.deposit),
          minimumLease: readStr(d.minimumLease),
          imageUrls: cleanImageList(d.imageUrls),
        };
        compareDetailCache.set(cacheKey, loaded);
        setDetail(loaded);
      } catch (err) {
        if (!cancelled) {
          setDetailError(
            err instanceof Error
              ? err.message
              : "Không thể tải đầy đủ ảnh căn hộ cũ.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingDetail(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, activeMatch?.id, isAdmin]);

  const rightImages = useMemo(() => {
    if (detail?.exists && detail.imageUrls.length > 0) return detail.imageUrls;
    if (detail && !detail.exists) return [];
    return activeMatch?.imageUrl ? [activeMatch.imageUrl] : [];
  }, [detail, activeMatch?.imageUrl]);

  useEffect(() => {
    setLeftIdx((prev) =>
      leftImages.length > 0 ? Math.min(prev, leftImages.length - 1) : 0,
    );
  }, [leftImages.length]);

  useEffect(() => {
    setRightIdx((prev) =>
      rightImages.length > 0 ? Math.min(prev, rightImages.length - 1) : 0,
    );
  }, [rightImages.length]);

  const stepLeft = useCallback(
    (delta: number) => {
      if (leftImages.length > 0) {
        setLeftIdx((i) => (i + delta + leftImages.length) % leftImages.length);
      }
      if (syncCarousel && rightImages.length > 0) {
        setRightIdx(
          (i) => (i + delta + rightImages.length) % rightImages.length,
        );
      }
    },
    [leftImages.length, rightImages.length, syncCarousel],
  );

  const stepRight = useCallback(
    (delta: number) => {
      if (rightImages.length > 0) {
        setRightIdx(
          (i) => (i + delta + rightImages.length) % rightImages.length,
        );
      }
      if (syncCarousel && leftImages.length > 0) {
        setLeftIdx((i) => (i + delta + leftImages.length) % leftImages.length);
      }
    },
    [leftImages.length, rightImages.length, syncCarousel],
  );

  // Phím tắt nhanh khi đang soi 1-1: ←/→ chuyển ảnh phải (hoặc cả 2), A/D chuyển ảnh trái, G quay về lưới
  useEffect(() => {
    if (!open || confirmDeleteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (viewMode === "split") {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          stepRight(1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          stepRight(-1);
        } else if (e.key === "d" || e.key === "D") {
          e.preventDefault();
          stepLeft(1);
        } else if (e.key === "a" || e.key === "A") {
          e.preventDefault();
          stepLeft(-1);
        } else if (e.key === "g" || e.key === "G") {
          e.preventDefault();
          setViewMode("grid");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, confirmDeleteOpen, viewMode, stepLeft, stepRight]);

  if (!activeMatch) return null;

  const matchId = activeMatch.id;
  const isDeleted =
    Boolean(deletedIds?.has(matchId)) ||
    localDeleted.has(matchId) ||
    detail?.exists === false;
  const isPushed = Boolean(pushedIds?.has(matchId)) || localPushed.has(matchId);

  const rawCode = getPublicListingCode(
    matchId,
    detail?.publicNumber ?? activeMatch.publicNumber,
  );
  const publicCode =
    rawCode && rawCode !== "Chưa cấp mã"
      ? rawCode
      : `HR-${matchId.slice(0, 6).toUpperCase()}`;
  const effectiveSourceCode = detail?.sourceCode || activeMatch.sourceCode || "";
  const codeLabel = effectiveSourceCode
    ? `${effectiveSourceCode} (${publicCode})`
    : publicCode;

  const existingTitle = (
    localAddresses[matchId]?.title ??
    addressOverrides?.[matchId]?.title ??
    detail?.title ??
    activeMatch.title ??
    ""
  ).trim();
  const existingAddress = (
    localAddresses[matchId]?.address ??
    addressOverrides?.[matchId]?.address ??
    detail?.address ??
    activeMatch.address ??
    ""
  ).trim();
  const existingDistrict = detail?.district || activeMatch.district || "";
  const existingRoomType = detail?.roomType || activeMatch.roomType || "";
  const existingPrice =
    typeof detail?.price === "number" && detail.price > 0
      ? detail.price
      : activeMatch.price;
  const existingArea =
    typeof detail?.area === "number" && detail.area > 0
      ? detail.area
      : activeMatch.area;
  const existingSubmissionStatus =
    detail?.submissionStatus || activeMatch.submissionStatus;

  const existingPhone = (
    localPhones[matchId] ??
    phoneOverrides?.[matchId] ??
    detail?.landlordPhoneNumber ??
    activeMatch.landlordPhoneNumber ??
    ""
  ).trim();
  const cleanCandidatePhone = (
    normalizePhoneListString(candidate.landlordPhoneNumber || "") ||
    candidate.landlordPhoneNumber ||
    ""
  ).trim();
  const cleanCandidateTitle = (candidate.title || "").trim();
  const cleanCandidateAddress = (candidate.address || "").trim();

  const hasPhoneDiff =
    isAdmin &&
    Boolean(cleanCandidatePhone) &&
    normalizePhoneDigitsSet(existingPhone) !==
      normalizePhoneDigitsSet(cleanCandidatePhone);

  const hasAddressDiff =
    isAdmin &&
    Boolean(cleanCandidateAddress) &&
    normalizeLooseText(existingAddress) !==
      normalizeLooseText(cleanCandidateAddress);

  const hasTitleDiff =
    Boolean(cleanCandidateTitle) &&
    Boolean(existingTitle) &&
    normalizeLooseText(existingTitle) !==
      normalizeLooseText(cleanCandidateTitle);

  const leftPriceNum = Number(candidate.price);
  const rightPriceNum = Number(existingPrice);
  const hasPriceDiff =
    Number.isFinite(leftPriceNum) &&
    leftPriceNum > 0 &&
    Number.isFinite(rightPriceNum) &&
    rightPriceNum > 0 &&
    Math.abs(leftPriceNum - rightPriceNum) >= 0.05;

  const leftAreaNum = Number(candidate.area);
  const rightAreaNum = Number(existingArea);
  const hasAreaDiff =
    Number.isFinite(leftAreaNum) &&
    leftAreaNum > 0 &&
    Number.isFinite(rightAreaNum) &&
    rightAreaNum > 0 &&
    Math.abs(leftAreaNum - rightAreaNum) >= 1;

  const hasRoomDiff =
    Boolean(candidate.roomType) &&
    Boolean(existingRoomType) &&
    candidate.roomType !== existingRoomType;

  const availabilityInfo = detail?.exists
    ? getApartmentAvailabilityStatus({
        status: (detail.status as "available" | "rented") || "available",
        availabilityCheckedAt: detail.availabilityCheckedAt,
        manualUnconfirmed: detail.manualUnconfirmed,
        updatedAt: detail.updatedAt ?? { seconds: 0, nanoseconds: 0 },
        createdAt: detail.createdAt ?? { seconds: 0, nanoseconds: 0 },
      })
    : null;
  const checkedDateLabel = formatAvailabilityCheckedDate(
    detail?.availabilityCheckedAt,
  );
  const updatedRelLabel = detail?.updatedAt
    ? formatRelativeTime(detail.updatedAt)
    : detail?.createdAt
      ? formatRelativeTime(detail.createdAt)
      : "";

  const canQuickPush =
    isAdmin && !isDeleted && existingSubmissionStatus !== "pending";

  // Giới hạn 2 hàng mặc định khi nhiều ảnh để thông tin bên dưới luôn hiện gọn trên màn hình
  const collapsedPhotoLimit = gridCols === 4 ? 8 : gridCols === 3 ? 6 : 4;
  const leftHasOverflow = leftImages.length > collapsedPhotoLimit;
  const rightHasOverflow = rightImages.length > collapsedPhotoLimit;
  const anyOverflow = leftHasOverflow || rightHasOverflow;
  const allExpanded =
    (!leftHasOverflow || expandLeftPhotos) &&
    (!rightHasOverflow || expandRightPhotos);

  const visibleLeftImages =
    leftHasOverflow && !expandLeftPhotos
      ? leftImages.slice(0, collapsedPhotoLimit)
      : leftImages;
  const visibleRightImages =
    rightHasOverflow && !expandRightPhotos
      ? rightImages.slice(0, collapsedPhotoLimit)
      : rightImages;

  const leftHiddenCount = leftImages.length - visibleLeftImages.length;
  const rightHiddenCount = rightImages.length - visibleRightImages.length;

  const gridClass =
    gridCols === 4
      ? "grid-cols-2 sm:grid-cols-3 xl:grid-cols-4"
      : gridCols === 3
        ? "grid-cols-2 xl:grid-cols-3"
        : "grid-cols-1 sm:grid-cols-2";

  const openAddressEditor = () => {
    setConfirmDeleteOpen(false);
    setTitleDraft(existingTitle);
    setAddressDraft(existingAddress || cleanCandidateAddress);
    setEditingAddress(true);
  };

  const handleSaveAddress = async (opts: {
    title?: string;
    address?: string;
  }) => {
    if (!isAdmin || savingAddress || deleting || isDeleted) return;
    const nextTitle = (opts.title ?? existingTitle).trim();
    const nextAddress = (opts.address ?? existingAddress).trim();
    const titleChanged = nextTitle && nextTitle !== existingTitle;
    const addressChanged = nextAddress && nextAddress !== existingAddress;

    if (!nextTitle && !nextAddress) {
      toast({
        variant: "destructive",
        title: "Địa chỉ không được để trống",
        description: "Vui lòng nhập địa chỉ chính xác hoặc tiêu đề hiển thị.",
      });
      return;
    }
    if (!titleChanged && !addressChanged) {
      setEditingAddress(false);
      return;
    }

    setSavingAddress(true);
    try {
      const res = await syncDuplicateApartmentQuickClient(matchId, {
        ...(titleChanged ? { title: nextTitle } : {}),
        ...(addressChanged ? { address: nextAddress } : {}),
        searchContext: {
          title: titleChanged ? nextTitle : existingTitle,
          address: addressChanged ? nextAddress : existingAddress,
          district: existingDistrict,
          sourceCode: effectiveSourceCode,
          landlordPhoneNumber: existingPhone,
        },
      });
      if ("error" in res && res.error) {
        toast({
          variant: "destructive",
          title: "Không thể cập nhật địa chỉ",
          description: res.error,
        });
        return;
      }
      const patch: AddressOverride = {
        ...(titleChanged ? { title: nextTitle } : {}),
        ...(addressChanged ? { address: nextAddress } : {}),
      };
      patchAdminBroadCacheItem(matchId, patch);
      for (const suffix of ["admin", "public"]) {
        const cached = compareDetailCache.get(`${matchId}:${suffix}`);
        if (cached) {
          compareDetailCache.set(`${matchId}:${suffix}`, { ...cached, ...patch });
        }
      }
      await revalidateCacheWithAuth(matchId, "address");
      setLocalAddresses((prev) => ({
        ...prev,
        [matchId]: { ...prev[matchId], ...patch },
      }));
      onApartmentAddressUpdated?.(matchId, patch);
      setEditingAddress(false);
      const descParts: string[] = [];
      if (addressChanged) descParts.push(`ĐC chính xác → ${nextAddress}`);
      if (titleChanged) descParts.push(`Hiển thị → ${nextTitle}`);
      toast({
        title: `Đã cập nhật địa chỉ ${codeLabel}`,
        description: descParts.join(" · "),
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi khi cập nhật địa chỉ",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSavingAddress(false);
    }
  };

  const handleQuickPush = async () => {
    if (!canQuickPush || pushing || isPushed || savingPhone || deleting) return;
    setPushing(true);
    try {
      const res = await pushApartmentClient(matchId);
      if ("error" in res && res.error) {
        toast({
          variant: "destructive",
          title: "Không thể push căn lên đầu",
          description: res.error,
        });
        return;
      }
      patchAdminBroadCacheItem(matchId, {
        status: "available",
        manualUnconfirmed: false,
      });
      await revalidateCacheWithAuth(matchId, "push");
      void notifyPartnerStatusChangeClient({
        apartmentIds: [matchId],
        action: "push",
        nextState: "available",
      });
      setLocalPushed((prev) => new Set(prev).add(matchId));
      onApartmentPushed?.(matchId);
      toast({
        title: `Đã push ${codeLabel} lên đầu`,
        description:
          "Trạng thái đã chuyển sang Còn trống (làm mới hạn 20 ngày).",
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi khi push căn lên đầu",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setPushing(false);
    }
  };

  const handleQuickUpdatePhone = async (alsoPush = false) => {
    if (
      !isAdmin ||
      !cleanCandidatePhone ||
      savingPhone ||
      pushing ||
      deleting ||
      isDeleted
    )
      return;
    const checked = validatePhoneListString(cleanCandidatePhone, {
      allowEmpty: false,
    });
    if (!checked.valid || !checked.normalized) {
      toast({
        variant: "destructive",
        title: "Số điện thoại mới chưa hợp lệ",
        description: checked.error || "Vui lòng kiểm tra lại SĐT ở bản nháp.",
      });
      return;
    }
    const normalized = checked.normalized;
    const shouldPush = Boolean(alsoPush && canQuickPush);
    setSavingPhone(true);
    if (shouldPush) setPushing(true);
    try {
      const res = await syncDuplicateApartmentQuickClient(matchId, {
        landlordPhoneNumber: normalized,
        pushToTop: shouldPush,
        searchContext: {
          title: existingTitle,
          address: existingAddress,
          district: existingDistrict,
          sourceCode: effectiveSourceCode,
          landlordPhoneNumber: normalized,
        },
      });
      if ("error" in res && res.error) {
        toast({
          variant: "destructive",
          title: "Không thể cập nhật SĐT",
          description: res.error,
        });
        return;
      }
      patchAdminBroadCacheItem(matchId, {
        landlordPhoneNumber: normalized,
        ...(shouldPush
          ? { status: "available", manualUnconfirmed: false }
          : {}),
      });
      for (const suffix of ["admin", "public"]) {
        const cached = compareDetailCache.get(`${matchId}:${suffix}`);
        if (cached) {
          compareDetailCache.set(`${matchId}:${suffix}`, {
            ...cached,
            landlordPhoneNumber: normalized,
            ...(shouldPush
              ? { status: "available", manualUnconfirmed: false }
              : {}),
          });
        }
      }
      await revalidateCacheWithAuth(
        matchId,
        "phone",
        shouldPush ? "public_listing" : "pii_only",
      );
      setLocalPhones((prev) => ({ ...prev, [matchId]: normalized }));
      onApartmentPhoneUpdated?.(matchId, normalized);
      if (shouldPush) {
        void notifyPartnerStatusChangeClient({
          apartmentIds: [matchId],
          action: "push",
          nextState: "available",
        });
        setLocalPushed((prev) => new Set(prev).add(matchId));
        onApartmentPushed?.(matchId);
      }
      toast({
        title: shouldPush
          ? `Đã push & cập nhật SĐT ${codeLabel}`
          : `Đã cập nhật SĐT ${codeLabel}`,
        description: `Số liên hệ hiển thị → ${normalized}${shouldPush ? " · Làm mới hạn 20 ngày" : ""}.`,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi khi cập nhật SĐT",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSavingPhone(false);
      if (shouldPush) setPushing(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!isAdmin || !user || deleting || isDeleted) return;
    setDeleting(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/apartments/${encodeURIComponent(matchId)}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Không thể xóa căn hộ cũ.");
      }
      removeAdminBroadCacheItem(matchId);
      compareDetailCache.delete(`${matchId}:admin`);
      compareDetailCache.delete(`${matchId}:public`);
      setLocalDeleted((prev) => new Set(prev).add(matchId));
      setDetail((prev) =>
        prev && prev.id === matchId
          ? { ...prev, exists: false, imageUrls: [] }
          : prev,
      );
      setConfirmDeleteOpen(false);
      setEditingAddress(false);
      onApartmentDeleted?.(matchId);
      const deletedImgs = Number(data.deletedImages || 0);
      const remainPart =
        typeof data.remainingQuota === "number"
          ? ` · Còn ${data.remainingQuota} lượt xóa/giờ`
          : "";
      toast({
        title: `Đã xóa vĩnh viễn ${codeLabel}`,
        description: `${deletedImgs > 0 ? `Đã dọn ${deletedImgs} ảnh Storage` : "Đã gỡ khỏi Database & landlordContacts"}${remainPart}.`,
      });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Xóa căn cũ thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setDeleting(false);
    }
  };

  const openZoomLeft = (index: number) => {
    setLeftIdx(index);
    setViewMode("split");
  };

  const openZoomRight = (index: number) => {
    setRightIdx(index);
    setViewMode("split");
  };

  const leftActiveUrl = leftImages[leftIdx] || "";
  const rightActiveUrl = rightImages[rightIdx] || "";

  // Danh sách điều kiện thuê & hoa hồng hiển thị bên dưới ảnh (điện/nước/dịch vụ xem trực tiếp trong mô tả gốc)
  const feeRows: Array<{
    key: string;
    label: string;
    left?: string;
    right?: string;
    adminOnly?: boolean;
  }> = [
    {
      key: "commission",
      label: "Hoa hồng CTV",
      left: readStr(candidate.commission),
      right: readStr(detail?.commission),
      adminOnly: true,
    },
    {
      key: "deposit",
      label: "Tiền cọc",
      left: readStr(candidate.deposit),
      right: readStr(detail?.deposit),
    },
    {
      key: "minimumLease",
      label: "Hợp đồng tối thiểu",
      left: readStr(candidate.minimumLease),
      right: readStr(detail?.minimumLease),
    },
  ].filter((row) => (!row.adminOnly || isAdmin) && (row.left || row.right));

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (deleting || savingAddress) return;
          onOpenChange(nextOpen);
        }}
      >
        <DialogContent
          overlayClassName="z-[85] bg-black/65"
          onEscapeKeyDown={(e) => {
            if (confirmDeleteOpen && !deleting) {
              e.preventDefault();
              setConfirmDeleteOpen(false);
            } else if (editingAddress && !savingAddress) {
              e.preventDefault();
              setEditingAddress(false);
            }
          }}
          className="z-[85] flex h-[94vh] max-h-[94vh] w-[96vw] max-w-[1420px] flex-col gap-0 overflow-hidden bg-stone-50 p-0"
        >
          {/* Header gọn — chế độ xem, mật độ lưới, thu gọn ảnh */}
          <DialogHeader className="shrink-0 border-b border-stone-200 bg-white px-4 py-2.5 text-left sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
              <div className="min-w-0">
                <DialogTitle className="flex flex-wrap items-center gap-2 text-sm font-bold text-stone-900 sm:text-base">
                  <Columns2 className="h-4 w-4 shrink-0 text-indigo-600" />
                  <span>So sánh nhanh ảnh căn trùng</span>
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                      activeMatch.confidence === "high"
                        ? "bg-rose-600 text-white"
                        : "bg-amber-500 text-white",
                    )}
                  >
                    {activeMatch.confidence === "high"
                      ? "Trùng cao"
                      : "Nghi trùng"}
                  </span>
                  <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-stone-700">
                    {codeLabel}
                  </span>
                </DialogTitle>
                <DialogDescription className="mt-0.5 truncate text-[11px] text-rose-700">
                  Lý do: {activeMatch.reasons.join(" · ")}
                </DialogDescription>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {/* Toggle Lưới song song / Soi 1-1 */}
                <div className="inline-flex rounded-lg border border-stone-200 bg-stone-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode("grid")}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors",
                      viewMode === "grid"
                        ? "bg-white text-stone-900 shadow-sm"
                        : "text-stone-600 hover:text-stone-900",
                    )}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Lưới ảnh 2 bên
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode("split")}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors",
                      viewMode === "split"
                        ? "bg-white text-stone-900 shadow-sm"
                        : "text-stone-600 hover:text-stone-900",
                    )}
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    Soi 1-1
                  </button>
                </div>

                {viewMode === "grid" ? (
                  <>
                    {/* Chọn mật độ 2 / 3 / 4 cột (xem gọn khi nhiều ảnh) */}
                    <div
                      className="hidden items-center rounded-lg border border-stone-200 bg-stone-100 p-0.5 xl:inline-flex"
                      title="Số cột ảnh mỗi bên (chọn 4 cột để xem gọn khi có nhiều ảnh)"
                    >
                      {([2, 3, 4] as const).map((cols) => (
                        <button
                          key={cols}
                          type="button"
                          onClick={() => setGridCols(cols)}
                          className={cn(
                            "h-7 rounded-md px-2 text-[11px] font-semibold transition-colors",
                            gridCols === cols
                              ? "bg-white text-stone-900 shadow-sm"
                              : "text-stone-600 hover:text-stone-900",
                          )}
                        >
                          {cols} cột
                        </button>
                      ))}
                    </div>

                    {anyOverflow && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = !allExpanded;
                          setExpandLeftPhotos(next);
                          setExpandRightPhotos(next);
                        }}
                        className={cn(
                          "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors",
                          allExpanded
                            ? "border-indigo-300 bg-indigo-50 text-indigo-800"
                            : "border-stone-200 bg-white text-stone-700 hover:bg-stone-50",
                        )}
                      >
                        <Images className="h-3 w-3" />
                        {allExpanded
                          ? `Thu gọn (${collapsedPhotoLimit} ảnh)`
                          : `Mở hết ảnh (${leftImages.length}/${rightImages.length})`}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowInfoBelow((v) => !v)}
                      className={cn(
                        "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors",
                        showInfoBelow
                          ? "border-stone-300 bg-stone-100 text-stone-900"
                          : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50",
                      )}
                      title="Ẩn/hiện phần thông tin & mô tả bên dưới ảnh"
                    >
                      <FileText className="h-3 w-3" />
                      {showInfoBelow ? "Đang hiện TT" : "Hiện TT"}
                      {showInfoBelow ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSyncCarousel((s) => !s)}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors",
                      syncCarousel
                        ? "border-indigo-300 bg-indigo-50 text-indigo-800"
                        : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50",
                    )}
                    title="Chuyển ảnh cả 2 bên cùng lúc khi bấm mũi tên"
                  >
                    <Link2 className="h-3 w-3" />
                    Lướt cùng lúc
                  </button>
                )}
              </div>
            </div>

            {/* Chuyển nhanh giữa nhiều căn nghi trùng */}
            {matches.length > 1 && (
              <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <span className="shrink-0 text-[11px] font-semibold text-stone-500">
                  Căn trùng ({matches.length}):
                </span>
                {matches.map((m, idx) => {
                  const rc = getPublicListingCode(m.id, m.publicNumber);
                  const pc =
                    rc && rc !== "Chưa cấp mã"
                      ? rc
                      : `HR-${m.id.slice(0, 6).toUpperCase()}`;
                  const isActive = m.id === matchId;
                  const chipDeleted =
                    Boolean(deletedIds?.has(m.id)) || localDeleted.has(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setActiveMatchId(m.id)}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors",
                        isActive
                          ? "border-stone-900 bg-stone-900 text-white"
                          : "border-stone-200 bg-white text-stone-700 hover:bg-stone-100",
                        chipDeleted && "line-through opacity-60",
                      )}
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          m.confidence === "high"
                            ? "bg-rose-500"
                            : "bg-amber-400",
                        )}
                      />
                      <span>
                        {idx + 1}. {m.sourceCode ? `${m.sourceCode} · ` : ""}
                        {pc}
                      </span>
                      <span className="opacity-75">({m.price}tr)</span>
                    </button>
                  );
                })}
              </div>
            )}
          </DialogHeader>

          {/* Thanh tóm tắt đầu 2 cột */}
          <div className="grid shrink-0 grid-cols-1 divide-y border-b border-stone-200 bg-white md:grid-cols-2 md:divide-x md:divide-y-0">
            {/* Trái: Tin mới / nháp */}
            <div className="bg-emerald-50/40 px-4 py-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                    {candidate.label || "Tin mới / Nháp"}
                  </span>
                  {candidate.sourceCode && (
                    <span className="shrink-0 rounded bg-stone-900 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      {candidate.sourceCode}
                    </span>
                  )}
                  {candidate.roomName && (
                    <span className="shrink-0 rounded border border-stone-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-stone-700">
                      P. {candidate.roomName}
                    </span>
                  )}
                  <p className="truncate text-xs font-bold text-stone-900">
                    {cleanCandidateTitle ||
                      cleanCandidateAddress ||
                      "(Chưa có tiêu đề)"}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                  {leftImages.length} ảnh
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-600">
                {candidate.district && <span>{candidate.district}</span>}
                {candidate.roomType && (
                  <span
                    className={cn(
                      hasRoomDiff &&
                        "rounded bg-amber-100 px-1 font-semibold text-amber-900",
                    )}
                  >
                    {ROOM_TYPE_LABEL_MAP.get(candidate.roomType) ||
                      candidate.roomType}
                  </span>
                )}
                <span
                  className={cn(
                    "font-bold text-stone-900",
                    hasPriceDiff &&
                      "rounded bg-amber-100 px-1 text-amber-950 ring-1 ring-amber-300",
                  )}
                >
                  {formatNumberCompact(candidate.price)} tr
                </span>
                <span
                  className={cn(
                    hasAreaDiff &&
                      "rounded bg-amber-100 px-1 font-semibold text-amber-950 ring-1 ring-amber-300",
                  )}
                >
                  {formatNumberCompact(candidate.area)} m²
                </span>
                {isAdmin && cleanCandidatePhone && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-0.5 font-mono",
                      hasPhoneDiff
                        ? "rounded bg-emerald-100 px-1 font-semibold text-emerald-900"
                        : "text-stone-700",
                    )}
                  >
                    <Phone className="h-2.5 w-2.5" />
                    {cleanCandidatePhone}
                  </span>
                )}
                {candidate.postedAt && (
                  <span className="text-stone-500">
                    · App: {candidate.postedAt}
                  </span>
                )}
              </div>
              {cleanCandidateAddress && (
                <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-stone-600">
                  <MapPin className="h-2.5 w-2.5 shrink-0 text-emerald-600" />
                  <span className="font-medium">ĐC:</span>
                  <span className="truncate">{cleanCandidateAddress}</span>
                </p>
              )}
            </div>

            {/* Phải: Căn cũ trên web */}
            <div className="bg-rose-50/35 px-4 py-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="shrink-0 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                    Đã đăng trên web
                  </span>
                  <span className="shrink-0 rounded bg-stone-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-stone-800">
                    {publicCode}
                  </span>
                  {availabilityInfo && (
                    <span
                      className={cn(
                        "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold",
                        availabilityInfo.state === "available"
                          ? "bg-emerald-100 text-emerald-800"
                          : availabilityInfo.state === "rented"
                            ? "bg-stone-200 text-stone-700"
                            : "bg-amber-100 text-amber-900",
                      )}
                    >
                      {availabilityInfo.shortLabel}
                    </span>
                  )}
                  <p className="truncate text-xs font-bold text-stone-900">
                    {existingTitle}
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-900">
                  {loadingDetail && (
                    <Loader2 className="h-3 w-3 animate-spin text-rose-700" />
                  )}
                  {loadingDetail
                    ? "Đang tải ảnh..."
                    : `${rightImages.length} ảnh`}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-600">
                {existingDistrict && <span>{existingDistrict}</span>}
                {existingRoomType && (
                  <span
                    className={cn(
                      hasRoomDiff &&
                        "rounded bg-amber-100 px-1 font-semibold text-amber-900",
                    )}
                  >
                    {ROOM_TYPE_LABEL_MAP.get(existingRoomType) ||
                      existingRoomType}
                  </span>
                )}
                <span
                  className={cn(
                    "font-bold text-stone-900",
                    hasPriceDiff &&
                      "rounded bg-amber-100 px-1 text-amber-950 ring-1 ring-amber-300",
                  )}
                >
                  {formatNumberCompact(existingPrice)} tr
                </span>
                <span
                  className={cn(
                    hasAreaDiff &&
                      "rounded bg-amber-100 px-1 font-semibold text-amber-950 ring-1 ring-amber-300",
                  )}
                >
                  {formatNumberCompact(existingArea)} m²
                </span>
                {isAdmin && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-0.5 font-mono",
                      hasPhoneDiff
                        ? "rounded bg-stone-200 px-1 text-stone-600 line-through"
                        : "text-stone-700",
                    )}
                  >
                    <Phone className="h-2.5 w-2.5" />
                    {existingPhone || "(Trống)"}
                  </span>
                )}
                {checkedDateLabel ? (
                  <span className="text-stone-500">
                    · XN: {checkedDateLabel}
                  </span>
                ) : updatedRelLabel ? (
                  <span className="text-stone-500">
                    · CN: {updatedRelLabel}
                  </span>
                ) : null}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-stone-600">
                <span className="inline-flex min-w-0 items-center gap-1 truncate">
                  <MapPin className="h-2.5 w-2.5 shrink-0 text-rose-500" />
                  <span className="font-medium">ĐC:</span>
                  <span
                    className={cn(
                      "truncate",
                      hasAddressDiff &&
                        "rounded bg-amber-100 px-1 font-semibold text-amber-950",
                    )}
                  >
                    {existingAddress || "(Chưa có địa chỉ chính xác)"}
                  </span>
                </span>
                {isAdmin && !isDeleted && (
                  <button
                    type="button"
                    disabled={savingAddress}
                    onClick={openAddressEditor}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded border border-violet-300 bg-violet-50 px-1.5 py-0.5 font-semibold text-violet-800 hover:bg-violet-600 hover:text-white"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                    Sửa ĐC
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Khu vực chính: Lưới ảnh 2 bên + Thông tin bên dưới ảnh / hoặc Soi 1-1 */}
          {viewMode === "grid" ? (
            <div className="grid min-h-0 flex-1 grid-cols-1 divide-y overflow-hidden md:grid-cols-2 md:divide-x md:divide-y-0">
              {/* Cột trái — Tin mới / nháp */}
              <div className="min-h-0 space-y-3 overflow-y-auto p-3">
                {leftImages.length === 0 ? (
                  <div className="flex h-36 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 bg-white text-xs text-stone-500">
                    <ImageOff className="h-6 w-6 text-stone-400" />
                    <span>Tin mới chưa có ảnh để so sánh</span>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className={cn("grid gap-2", gridClass)}>
                      {visibleLeftImages.map((url, idx) => {
                        const isLastCollapsedTile =
                          leftHiddenCount > 0 &&
                          idx === visibleLeftImages.length - 1;
                        return (
                          <div
                            key={`${url}-${idx}`}
                            className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-stone-200 bg-stone-200 shadow-sm transition-all hover:border-emerald-500 hover:ring-2 hover:ring-emerald-400/50"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                isLastCollapsedTile
                                  ? setExpandLeftPhotos(true)
                                  : openZoomLeft(idx)
                              }
                              className="h-full w-full text-left focus:outline-none"
                              title={
                                isLastCollapsedTile
                                  ? `Bấm để mở thêm ${leftHiddenCount} ảnh còn lại`
                                  : "Bấm để phóng to & soi 1-1"
                              }
                            >
                              <img
                                src={url}
                                alt={`Ảnh mới ${idx + 1}`}
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                              />
                              <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {idx + 1}
                              </span>
                              {isLastCollapsedTile ? (
                                <span className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 text-white transition-colors group-hover:bg-black/70">
                                  <span className="text-lg font-extrabold leading-none">
                                    +{leftHiddenCount}
                                  </span>
                                  <span className="mt-1 text-[10px] font-semibold">
                                    Xem đủ {leftImages.length} ảnh
                                  </span>
                                </span>
                              ) : (
                                <span className="absolute right-1.5 top-1.5 rounded bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100">
                                  <Maximize2 className="h-3 w-3" />
                                </span>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {leftHasOverflow && (
                      <button
                        type="button"
                        onClick={() => setExpandLeftPhotos((v) => !v)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/80 py-1.5 text-[11px] font-semibold text-emerald-900 transition-colors hover:bg-emerald-100"
                      >
                        {expandLeftPhotos ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            Thu gọn còn {collapsedPhotoLimit} ảnh đầu (đang hiện{" "}
                            {leftImages.length})
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            Xem thêm +{leftHiddenCount} ảnh (tổng{" "}
                            {leftImages.length} ảnh)
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* Thông tin & chi phí tin mới ngay bên dưới ảnh */}
                {showInfoBelow && (
                  <div className="space-y-2.5 rounded-xl border border-emerald-200/80 bg-white p-3 shadow-sm">
                    <div className="flex items-center justify-between border-b border-stone-100 pb-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
                        Thông tin tin mới / nháp
                      </span>
                      {candidate.postedAt && (
                        <span className="text-[10px] text-stone-500">
                          Đăng app: {candidate.postedAt}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-x-3 gap-y-1.5 text-xs sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <span className="text-[10px] font-semibold uppercase text-stone-400">
                          Địa chỉ hiển thị (web)
                        </span>
                        <p
                          className={cn(
                            "mt-0.5 font-semibold text-stone-900",
                            hasTitleDiff &&
                              "inline-block rounded bg-amber-50 px-1.5 py-0.5 text-amber-950 ring-1 ring-amber-200",
                          )}
                        >
                          {cleanCandidateTitle || "(Trống)"}
                        </p>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-[10px] font-semibold uppercase text-stone-400">
                          Địa chỉ chính xác (nội bộ)
                        </span>
                        <p
                          className={cn(
                            "mt-0.5 font-medium text-stone-800",
                            hasAddressDiff &&
                              "inline-block rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-900 ring-1 ring-emerald-200",
                          )}
                        >
                          {cleanCandidateAddress || "(Trống)"}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] font-semibold uppercase text-stone-400">
                          Giá thuê · Diện tích
                        </span>
                        <p className="mt-0.5 font-semibold text-stone-900">
                          <span
                            className={cn(
                              hasPriceDiff &&
                                "rounded bg-amber-100 px-1 text-amber-950",
                            )}
                          >
                            {formatNumberCompact(candidate.price)} tr/tháng
                          </span>{" "}
                          ·{" "}
                          <span
                            className={cn(
                              hasAreaDiff &&
                                "rounded bg-amber-100 px-1 text-amber-950",
                            )}
                          >
                            {formatNumberCompact(candidate.area)} m²
                          </span>
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] font-semibold uppercase text-stone-400">
                          Loại phòng · Mã nguồn
                        </span>
                        <p className="mt-0.5 text-stone-800">
                          <span
                            className={cn(
                              hasRoomDiff &&
                                "rounded bg-amber-100 px-1 font-semibold text-amber-950",
                            )}
                          >
                            {candidate.roomType
                              ? ROOM_TYPE_LABEL_MAP.get(candidate.roomType) ||
                                candidate.roomType
                              : "—"}
                          </span>
                          {candidate.sourceCode
                            ? ` · ${candidate.sourceCode}`
                            : ""}
                          {candidate.roomName ? ` (P.${candidate.roomName})` : ""}
                        </p>
                      </div>
                      {isAdmin && (
                        <div className="sm:col-span-2">
                          <span className="text-[10px] font-semibold uppercase text-stone-400">
                            SĐT liên hệ hiển thị
                          </span>
                          <p
                            className={cn(
                              "mt-0.5 font-mono text-xs",
                              hasPhoneDiff
                                ? "inline-block rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-900 ring-1 ring-emerald-200"
                                : "text-stone-800",
                            )}
                          >
                            {cleanCandidatePhone || "(Trống)"}
                          </p>
                        </div>
                      )}
                      {feeRows.map((row) => {
                        const diff =
                          row.left &&
                          row.right &&
                          normalizeLooseText(row.left) !==
                            normalizeLooseText(row.right);
                        return (
                          <div key={`lf-${row.key}`}>
                            <span className="text-[10px] font-semibold uppercase text-stone-400">
                              {row.label}
                            </span>
                            <p
                              className={cn(
                                "mt-0.5 text-[11px] text-stone-800",
                                diff &&
                                  "rounded bg-amber-50 px-1 py-0.5 font-medium text-amber-950",
                              )}
                            >
                              {row.left || (
                                <span className="text-stone-400">—</span>
                              )}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    <div className="border-t border-stone-100 pt-2">
                      <div className="mb-1 text-[10px] font-semibold uppercase text-stone-400">
                        Mô tả chi tiết / Tin gốc
                      </div>
                      <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-stone-100 bg-stone-50 p-2.5 font-sans text-[11px] leading-relaxed text-stone-700">
                        {candidate.details?.trim() || "(Không có mô tả thô)"}
                      </pre>
                    </div>
                  </div>
                )}
              </div>

              {/* Cột phải — Căn cũ trên web */}
              <div className="min-h-0 space-y-3 overflow-y-auto p-3">
                {isDeleted ? (
                  <div className="flex h-36 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-emerald-300 bg-emerald-50/70 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                    <span>Căn hộ cũ này đã bị xóa khỏi kho.</span>
                  </div>
                ) : detailError && rightImages.length === 0 ? (
                  <div className="flex h-36 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-rose-300 bg-rose-50 text-xs text-rose-700">
                    <span>{detailError}</span>
                  </div>
                ) : rightImages.length === 0 ? (
                  <div className="flex h-36 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 bg-white text-xs text-stone-500">
                    {loadingDetail ? (
                      <>
                        <Loader2 className="h-6 w-6 animate-spin text-[#cda533]" />
                        <span>Đang tải ảnh căn hộ cũ...</span>
                      </>
                    ) : (
                      <>
                        <ImageOff className="h-6 w-6 text-stone-400" />
                        <span>Căn hộ cũ chưa có ảnh</span>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {loadingDetail && (
                      <div className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Đang tải thêm toàn bộ ảnh gốc của căn cũ...
                      </div>
                    )}
                    <div className={cn("grid gap-2", gridClass)}>
                      {visibleRightImages.map((url, idx) => {
                        const isLastCollapsedTile =
                          rightHiddenCount > 0 &&
                          idx === visibleRightImages.length - 1;
                        return (
                          <div
                            key={`${url}-${idx}`}
                            className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-stone-200 bg-stone-200 shadow-sm transition-all hover:border-rose-500 hover:ring-2 hover:ring-rose-400/50"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                isLastCollapsedTile
                                  ? setExpandRightPhotos(true)
                                  : openZoomRight(idx)
                              }
                              className="h-full w-full text-left focus:outline-none"
                              title={
                                isLastCollapsedTile
                                  ? `Bấm để mở thêm ${rightHiddenCount} ảnh còn lại`
                                  : "Bấm để phóng to & soi 1-1"
                              }
                            >
                              <img
                                src={url}
                                alt={`Ảnh cũ ${idx + 1}`}
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                              />
                              <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {idx + 1}
                              </span>
                              {isLastCollapsedTile ? (
                                <span className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 text-white transition-colors group-hover:bg-black/70">
                                  <span className="text-lg font-extrabold leading-none">
                                    +{rightHiddenCount}
                                  </span>
                                  <span className="mt-1 text-[10px] font-semibold">
                                    Xem đủ {rightImages.length} ảnh
                                  </span>
                                </span>
                              ) : (
                                <span className="absolute right-1.5 top-1.5 rounded bg-black/60 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100">
                                  <Maximize2 className="h-3 w-3" />
                                </span>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {rightHasOverflow && (
                      <button
                        type="button"
                        onClick={() => setExpandRightPhotos((v) => !v)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/80 py-1.5 text-[11px] font-semibold text-rose-900 transition-colors hover:bg-rose-100"
                      >
                        {expandRightPhotos ? (
                          <>
                            <ChevronUp className="h-3.5 w-3.5" />
                            Thu gọn còn {collapsedPhotoLimit} ảnh đầu (đang hiện{" "}
                            {rightImages.length})
                          </>
                        ) : (
                          <>
                            <ChevronDown className="h-3.5 w-3.5" />
                            Xem thêm +{rightHiddenCount} ảnh (tổng{" "}
                            {rightImages.length} ảnh)
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {/* Thông tin & chi phí căn cũ ngay bên dưới ảnh */}
                {showInfoBelow && !isDeleted && (
                  <div className="space-y-2.5 rounded-xl border border-rose-200/80 bg-white p-3 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-stone-100 pb-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-rose-800">
                        Thông tin căn cũ ({publicCode})
                      </span>
                      <span className="text-[10px] text-stone-500">
                        {checkedDateLabel
                          ? `Xác nhận trống: ${checkedDateLabel}`
                          : updatedRelLabel
                            ? `Cập nhật: ${updatedRelLabel}`
                            : loadingDetail
                              ? "Đang tải..."
                              : ""}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-x-3 gap-y-1.5 text-xs sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase text-stone-400">
                            Địa chỉ hiển thị (web)
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={savingAddress}
                              onClick={openAddressEditor}
                              className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-violet-700 hover:underline"
                            >
                              <Pencil className="h-2.5 w-2.5" />
                              Sửa nhanh
                            </button>
                          )}
                        </div>
                        <p
                          className={cn(
                            "mt-0.5 font-semibold text-stone-900",
                            hasTitleDiff &&
                              "inline-block rounded bg-amber-50 px-1.5 py-0.5 text-amber-950 ring-1 ring-amber-200",
                          )}
                        >
                          {existingTitle || "(Trống)"}
                        </p>
                      </div>
                      <div className="sm:col-span-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-semibold uppercase text-stone-400">
                            Địa chỉ chính xác (nội bộ)
                          </span>
                          {isAdmin && hasAddressDiff && (
                            <button
                              type="button"
                              disabled={savingAddress}
                              onClick={() =>
                                void handleSaveAddress({
                                  address: cleanCandidateAddress,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-violet-300 bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 hover:bg-violet-600 hover:text-white disabled:opacity-60"
                              title={`Cập nhật địa chỉ chính xác thành: ${cleanCandidateAddress}`}
                            >
                              {savingAddress ? (
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              ) : (
                                <ArrowLeftRight className="h-2.5 w-2.5" />
                              )}
                              Lấy ĐC từ nháp
                            </button>
                          )}
                        </div>
                        <p
                          className={cn(
                            "mt-0.5 font-medium text-stone-800",
                            hasAddressDiff &&
                              "inline-block rounded bg-amber-50 px-1.5 py-0.5 text-amber-950 ring-1 ring-amber-200",
                          )}
                        >
                          {existingAddress || (
                            <span className="italic text-stone-400">
                              (Chưa có địa chỉ chính xác)
                            </span>
                          )}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] font-semibold uppercase text-stone-400">
                          Giá thuê · Diện tích
                        </span>
                        <p className="mt-0.5 font-semibold text-stone-900">
                          <span
                            className={cn(
                              hasPriceDiff &&
                                "rounded bg-amber-100 px-1 text-amber-950",
                            )}
                          >
                            {formatNumberCompact(existingPrice)} tr/tháng
                          </span>{" "}
                          ·{" "}
                          <span
                            className={cn(
                              hasAreaDiff &&
                                "rounded bg-amber-100 px-1 text-amber-950",
                            )}
                          >
                            {formatNumberCompact(existingArea)} m²
                          </span>
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] font-semibold uppercase text-stone-400">
                          Loại phòng · Mã nguồn
                        </span>
                        <p className="mt-0.5 text-stone-800">
                          <span
                            className={cn(
                              hasRoomDiff &&
                                "rounded bg-amber-100 px-1 font-semibold text-amber-950",
                            )}
                          >
                            {existingRoomType
                              ? ROOM_TYPE_LABEL_MAP.get(existingRoomType) ||
                                existingRoomType
                              : "—"}
                          </span>
                          {effectiveSourceCode ? ` · ${effectiveSourceCode}` : ""}
                        </p>
                      </div>
                      {isAdmin && (
                        <div className="sm:col-span-2">
                          <span className="text-[10px] font-semibold uppercase text-stone-400">
                            SĐT liên hệ hiển thị
                          </span>
                          <p
                            className={cn(
                              "mt-0.5 font-mono text-xs",
                              hasPhoneDiff
                                ? "inline-block rounded bg-stone-100 px-1.5 py-0.5 text-stone-500 line-through"
                                : "text-stone-800",
                            )}
                          >
                            {existingPhone || "(Trống)"}
                          </p>
                        </div>
                      )}
                      {feeRows.map((row) => {
                        const diff =
                          row.left &&
                          row.right &&
                          normalizeLooseText(row.left) !==
                            normalizeLooseText(row.right);
                        return (
                          <div key={`rf-${row.key}`}>
                            <span className="text-[10px] font-semibold uppercase text-stone-400">
                              {row.label}
                            </span>
                            <p
                              className={cn(
                                "mt-0.5 text-[11px] text-stone-800",
                                diff &&
                                  "rounded bg-amber-50 px-1 py-0.5 font-medium text-amber-950",
                              )}
                            >
                              {row.right || (
                                <span className="text-stone-400">—</span>
                              )}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    <div className="border-t border-stone-100 pt-2">
                      <div className="mb-1 text-[10px] font-semibold uppercase text-stone-400">
                        Mô tả chi tiết trên web
                      </div>
                      <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-stone-100 bg-stone-50 p-2.5 font-sans text-[11px] leading-relaxed text-stone-700">
                        {loadingDetail
                          ? "Đang tải mô tả căn cũ..."
                          : detail?.details?.trim() || "(Không có mô tả)"}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* Chế độ soi 1-1 phóng to cạnh nhau */
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 overflow-y-auto bg-stone-900/95 p-3 md:grid-cols-2 md:overflow-hidden">
              {/* Viewer trái */}
              <div className="flex min-h-0 flex-col gap-2">
                <div className="relative flex min-h-[260px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-emerald-500/40 bg-black">
                  {leftActiveUrl ? (
                    <img
                      src={leftActiveUrl}
                      alt={`Tin mới ${leftIdx + 1}`}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-xs text-stone-400">
                      <ImageOff className="h-6 w-6" />
                      <span>Không có ảnh</span>
                    </div>
                  )}
                  <div className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    <span>
                      Tin mới ·{" "}
                      {leftImages.length > 0
                        ? `${leftIdx + 1}/${leftImages.length}`
                        : "0/0"}
                    </span>
                  </div>
                  {leftActiveUrl && extractFilenameHint(leftActiveUrl) && (
                    <span className="absolute bottom-2 left-2 hidden max-w-[70%] truncate rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-stone-300 sm:inline">
                      {extractFilenameHint(leftActiveUrl)}
                    </span>
                  )}
                  {leftImages.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => stepLeft(-1)}
                        aria-label="Ảnh tin mới trước (phím A)"
                        className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-2 text-white transition-colors hover:bg-emerald-600"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepLeft(1)}
                        aria-label="Ảnh tin mới tiếp (phím D)"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-2 text-white transition-colors hover:bg-emerald-600"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                    </>
                  )}
                </div>
                {leftImages.length > 0 && (
                  <div className="flex shrink-0 gap-1.5 overflow-x-auto pb-1">
                    {leftImages.map((url, idx) => (
                      <button
                        key={`lt-${url}-${idx}`}
                        type="button"
                        onClick={() => setLeftIdx(idx)}
                        className={cn(
                          "relative h-14 w-[72px] shrink-0 overflow-hidden rounded-md border-2 transition-all",
                          idx === leftIdx
                            ? "border-emerald-400 ring-1 ring-emerald-400"
                            : "border-transparent opacity-60 hover:opacity-100",
                        )}
                      >
                        <img
                          src={url}
                          alt={`Thumb mới ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 text-[9px] font-bold text-white">
                          {idx + 1}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Viewer phải */}
              <div className="flex min-h-0 flex-col gap-2">
                <div className="relative flex min-h-[260px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-rose-500/40 bg-black">
                  {isDeleted ? (
                    <div className="flex flex-col items-center gap-1.5 text-xs text-emerald-300">
                      <CheckCircle2 className="h-6 w-6" />
                      <span>Căn cũ đã bị xóa</span>
                    </div>
                  ) : rightActiveUrl ? (
                    <img
                      src={rightActiveUrl}
                      alt={`Căn cũ ${rightIdx + 1}`}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : loadingDetail ? (
                    <Loader2 className="h-6 w-6 animate-spin text-[#cda533]" />
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 text-xs text-stone-400">
                      <ImageOff className="h-6 w-6" />
                      <span>Không có ảnh</span>
                    </div>
                  )}
                  <div className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-black/75 px-2 py-0.5 text-[11px] font-semibold text-rose-300">
                    <span>
                      Căn cũ ({publicCode}) ·{" "}
                      {rightImages.length > 0
                        ? `${rightIdx + 1}/${rightImages.length}`
                        : "0/0"}
                    </span>
                    {loadingDetail && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                  </div>
                  {rightActiveUrl && extractFilenameHint(rightActiveUrl) && (
                    <span className="absolute bottom-2 left-2 hidden max-w-[70%] truncate rounded bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-stone-300 sm:inline">
                      {extractFilenameHint(rightActiveUrl)}
                    </span>
                  )}
                  {rightImages.length > 1 && !isDeleted && (
                    <>
                      <button
                        type="button"
                        onClick={() => stepRight(-1)}
                        aria-label="Ảnh căn cũ trước (phím ←)"
                        className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-2 text-white transition-colors hover:bg-rose-600"
                      >
                        <ChevronLeft className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepRight(1)}
                        aria-label="Ảnh căn cũ tiếp (phím →)"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-2 text-white transition-colors hover:bg-rose-600"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </button>
                    </>
                  )}
                </div>
                {rightImages.length > 0 && !isDeleted && (
                  <div className="flex shrink-0 gap-1.5 overflow-x-auto pb-1">
                    {rightImages.map((url, idx) => (
                      <button
                        key={`rt-${url}-${idx}`}
                        type="button"
                        onClick={() => setRightIdx(idx)}
                        className={cn(
                          "relative h-14 w-[72px] shrink-0 overflow-hidden rounded-md border-2 transition-all",
                          idx === rightIdx
                            ? "border-rose-400 ring-1 ring-rose-400"
                            : "border-transparent opacity-60 hover:opacity-100",
                        )}
                      >
                        <img
                          src={url}
                          alt={`Thumb cũ ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 text-[9px] font-bold text-white">
                          {idx + 1}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Thanh sửa địa chỉ nhanh inline ngay trên footer */}
          {isAdmin && !isDeleted && editingAddress && (
            <div className="shrink-0 border-t border-violet-200 bg-violet-50/90 px-4 py-2.5 sm:px-5">
              <div className="flex flex-col gap-2 lg:flex-row lg:items-end">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-violet-950">
                      Địa chỉ chính xác (nội bộ)
                    </label>
                    {cleanCandidateAddress &&
                      addressDraft.trim() !== cleanCandidateAddress && (
                        <button
                          type="button"
                          onClick={() => setAddressDraft(cleanCandidateAddress)}
                          className="text-[10px] font-semibold text-violet-700 hover:underline"
                        >
                          Dán từ nháp: {cleanCandidateAddress}
                        </button>
                      )}
                  </div>
                  <input
                    type="text"
                    value={addressDraft}
                    onChange={(e) => setAddressDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleSaveAddress({
                          title: titleDraft,
                          address: addressDraft,
                        });
                      } else if (e.key === "Escape") {
                        setEditingAddress(false);
                      }
                    }}
                    placeholder="VD: 16 Dịch Vọng Hậu"
                    autoFocus
                    disabled={savingAddress}
                    className="h-8 w-full rounded-md border border-violet-300 bg-white px-2.5 text-xs text-stone-900 focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-violet-950">
                      Địa chỉ hiển thị (tiêu đề web)
                    </label>
                    {cleanCandidateTitle &&
                      titleDraft.trim() !== cleanCandidateTitle && (
                        <button
                          type="button"
                          onClick={() => setTitleDraft(cleanCandidateTitle)}
                          className="text-[10px] font-semibold text-violet-700 hover:underline"
                        >
                          Dán từ nháp: {cleanCandidateTitle}
                        </button>
                      )}
                  </div>
                  <input
                    type="text"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleSaveAddress({
                          title: titleDraft,
                          address: addressDraft,
                        });
                      } else if (e.key === "Escape") {
                        setEditingAddress(false);
                      }
                    }}
                    placeholder="VD: Mặt phố Dịch Vọng Hậu"
                    disabled={savingAddress}
                    className="h-8 w-full rounded-md border border-violet-300 bg-white px-2.5 text-xs text-stone-900 focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={
                      savingAddress ||
                      (!addressDraft.trim() && !titleDraft.trim())
                    }
                    onClick={() =>
                      void handleSaveAddress({
                        title: titleDraft,
                        address: addressDraft,
                      })
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-md bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-60"
                  >
                    {savingAddress ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3" />
                    )}
                    Lưu địa chỉ
                  </button>
                  <button
                    type="button"
                    disabled={savingAddress}
                    onClick={() => setEditingAddress(false)}
                    className="inline-flex h-8 items-center rounded-md border border-stone-300 bg-white px-2.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Thanh xác nhận xóa nhanh inline (tránh lồng AlertDialog gây đơ/tối màn hình) */}
          {isAdmin && !isDeleted && confirmDeleteOpen && (
            <div
              role="alertdialog"
              aria-label={`Xác nhận xóa ${codeLabel}`}
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-950 sm:px-5"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="font-bold text-rose-900">
                  Xác nhận xóa vĩnh viễn{" "}
                  <span className="font-mono">{codeLabel}</span> —{" "}
                  {existingTitle}?
                </p>
                <p className="text-[11px] text-rose-800">
                  Sẽ xóa sạch khỏi website,{" "}
                  <strong>toàn bộ ảnh trên Firebase Storage</strong> và{" "}
                  <code className="rounded bg-white/80 px-1 py-0.5 text-[10px]">
                    landlordContacts
                  </code>
                  . Không thể hoàn tác.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmDeleteOpen(false)}
                  className="inline-flex h-8 items-center rounded-md border border-stone-300 bg-white px-3 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-rose-600 px-3.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {deleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  {deleting ? "Đang xóa..." : "Xác nhận xóa vĩnh viễn"}
                </button>
              </div>
            </div>
          )}

          {/* Footer thao tác nhanh ngay sau khi soi ảnh */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-white px-4 py-2.5 sm:px-5">
            <div className="flex flex-wrap items-center gap-1.5">
              {!isDeleted ? (
                <>
                  <Link
                    href={buildApartmentPath({
                      id: matchId,
                      title: existingTitle,
                      district: detail?.district || activeMatch.district,
                      publicNumber: detail?.publicNumber ?? activeMatch.publicNumber,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-stone-200 px-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    Xem web <ExternalLink className="h-3 w-3" />
                  </Link>
                  {isAdmin && (
                    <Link
                      href={`/${ADMIN_PATH}/apartments/${matchId}/edit`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-stone-900 px-2.5 text-xs font-semibold text-white hover:bg-[#cda533] hover:text-stone-950"
                    >
                      <Pencil className="h-3 w-3" /> Sửa căn cũ
                    </Link>
                  )}
                  {isAdmin && hasAddressDiff && (
                    <button
                      type="button"
                      disabled={savingAddress || deleting}
                      onClick={() =>
                        void handleSaveAddress({
                          address: cleanCandidateAddress,
                        })
                      }
                      title={`Cập nhật nhanh ĐC chính xác căn cũ thành "${cleanCandidateAddress}"`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-violet-300 bg-violet-50 px-2.5 text-xs font-semibold text-violet-800 hover:bg-violet-600 hover:text-white disabled:opacity-60"
                    >
                      {savingAddress ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <MapPin className="h-3 w-3" />
                      )}
                      Đồng bộ ĐC
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={savingAddress || deleting}
                      onClick={() =>
                        editingAddress
                          ? setEditingAddress(false)
                          : openAddressEditor()
                      }
                      title="Chỉnh nhanh địa chỉ chính xác & địa chỉ hiển thị căn cũ"
                      className={cn(
                        "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-60",
                        editingAddress
                          ? "border-violet-600 bg-violet-600 text-white"
                          : "border-purple-200 bg-purple-50 text-purple-800 hover:bg-purple-600 hover:text-white",
                      )}
                    >
                      <MapPin className="h-3 w-3" />
                      Sửa địa chỉ
                    </button>
                  )}
                  {isAdmin && hasPhoneDiff && (
                    <button
                      type="button"
                      disabled={savingPhone || pushing || deleting}
                      onClick={() => void handleQuickUpdatePhone(false)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 hover:bg-blue-600 hover:text-white disabled:opacity-60"
                    >
                      {savingPhone && !pushing ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Phone className="h-3 w-3" />
                      )}
                      Cập nhật SĐT
                    </button>
                  )}
                  {isAdmin && hasPhoneDiff && canQuickPush && !isPushed && (
                    <button
                      type="button"
                      disabled={savingPhone || pushing || deleting}
                      onClick={() => void handleQuickUpdatePhone(true)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {savingPhone && pushing ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <ArrowUpToLine className="h-3 w-3" />
                      )}
                      Push + Sửa SĐT
                    </button>
                  )}
                  {canQuickPush && (
                    <button
                      type="button"
                      disabled={pushing || isPushed || savingPhone || deleting}
                      onClick={() => void handleQuickPush()}
                      className={cn(
                        "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                        isPushed
                          ? "cursor-default border-emerald-300 bg-emerald-50 text-emerald-700"
                          : "border-[#cda533] bg-[#fdf8e8] text-[#8a6a12] hover:bg-[#cda533] hover:text-white disabled:opacity-60",
                      )}
                    >
                      {pushing && !savingPhone ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : isPushed ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <ArrowUpToLine className="h-3 w-3" />
                      )}
                      {isPushed ? "Đã push" : "Push lên đầu"}
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={deleting || pushing || savingPhone}
                      onClick={() => {
                        setEditingAddress(false);
                        setConfirmDeleteOpen((v) => !v);
                      }}
                      className={cn(
                        "inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-60",
                        confirmDeleteOpen
                          ? "border-rose-600 bg-rose-600 text-white"
                          : "border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-600 hover:bg-rose-600 hover:text-white",
                      )}
                    >
                      {deleting ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                      Xóa căn cũ
                    </button>
                  )}
                </>
              ) : (
                <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Đã xóa vĩnh viễn căn cũ
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {viewMode === "split" && (
                <span className="hidden text-[10px] text-stone-400 xl:inline">
                  Phím: A/D (trái) · ←/→ (phải) · G (lưới)
                </span>
              )}
              {onDismissDraftAndNext && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => {
                    onOpenChange(false);
                    onDismissDraftAndNext();
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-600 hover:text-white disabled:opacity-60"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Bỏ qua nháp &amp; Mở tiếp
                </button>
              )}
              <button
                type="button"
                disabled={deleting || savingAddress}
                onClick={() => onOpenChange(false)}
                className="inline-flex h-8 items-center rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700 hover:bg-stone-100"
              >
                Đóng
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
