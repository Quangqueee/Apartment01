"use client";

import Image from "next/image";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ExpectedDatePill } from "@/components/admin/expected-date-pill";
import {
  AdminDataToolsModal,
  type AdminDataToolTab,
} from "@/components/admin/admin-data-tools-modal";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  PlusCircle,
  Search,
  ClipboardCopy,
  Trash2,
  Pencil,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpCircle,
  CheckCircle,
  Loader2,
  X,
  RefreshCcw,
  Sparkles,
  Star,
  Wrench,
  Hash,
  Tags,
  ImageIcon,
  ArrowUpDown,
  AlertTriangle,
  ExternalLink,
  ReceiptText,
  MapPin,
  LayoutGrid,
} from "lucide-react";
import Link from "next/link";
import {
  revalidateApartmentCacheAction,
  generateSummariesBatchAction,
} from "../../actions";
import {
  deleteApartmentClient,
  pushApartmentClient,
  pushApartmentsBatchClient,
  approveAndResolvePushClient,
  approveAndResolvePushBatchClient,
  listUnmigratedAiApartmentsClient,
  applyAiMigrationBatchClient,
  updateAdminApartmentStatusClient,
  updateAdminExpectedAvailableDateClient,
  updateApartmentsStatusBatchClient,
  updateAdminApartmentCategoryClient,
  updateAdminApartmentFeaturedClient,
  updateApartmentsCategoryBatchClient,
  notifyPartnerStatusChangeClient,
} from "@/lib/apartments-write-client";
import {
  ADMIN_APARTMENTS_PAGE_SIZE,
  getAdminApartmentCounts,
  invalidateAdminApartmentsCache,
  listAdminApartmentsPage,
  patchAdminBroadCacheItem,
  removeAdminBroadCacheItem,
  type AdminAvailabilityFilter,
  type AdminCategoryFilter,
  type AdminSortOption,
  type CategoryCountMap,
} from "@/lib/admin-apartments-client";
import {
  getApartmentAvailabilityStatus,
  todayVietnamIso,
  type ApartmentAvailabilityState,
} from "@/lib/apartment-availability";
import { Input } from "@/components/ui/input";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import {
  useState,
  useEffect,
  useTransition,
  FormEvent,
  useMemo,
  useRef,
  useCallback,
} from "react";
import { formatDate, formatRelativeTime, timestampSeconds } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ADMIN_PATH,
  APARTMENT_CATEGORIES,
  HANOI_DISTRICTS,
  ROOM_TYPES,
} from "@/lib/constants";
import { isMissingLeaseTerms } from "@/lib/lease-terms-extractor";
import type { Apartment, ApartmentCategory } from "@/lib/types";
import { useAuth as useAuthContext } from "@/context/auth-context";
import { auth, db } from "@/firebase";
import { consumeApartmentDeleteQuota } from "@/lib/apartment-delete-quota";

async function revalidateCacheWithAuth(apartmentIds?: string | string[]) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    console.warn("revalidateApartmentCacheAction skipped: missing auth token");
    return;
  }
  await revalidateApartmentCacheAction(token, apartmentIds).catch((err) => {
    console.warn("revalidateApartmentCacheAction:", err);
  });
}

export default function ApartmentsPage() {
  const { user: authUser, userData } = useAuthContext();
  const isAdminOrDirector = ["admin", "director"].includes(
    String(userData?.role || "").toLowerCase(),
  );
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();

  const [apartments, setApartments] = useState<Apartment[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [queryVal, setQueryVal] = useState(searchParams.get("q") || "");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [apartmentToDelete, setApartmentToDelete] = useState<string | null>(
    null,
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<
    null | "push" | "available" | "unconfirmed" | "rented"
  >(null);
  const bulkDialogOpen = bulkAction !== null;
  const [listTotal, setListTotal] = useState(0);
  const [allCount, setAllCount] = useState(0);
  const [publishedCount, setPublishedCount] = useState(0);
  const [pushRequestCount, setPushRequestCount] = useState(0);
  const [categoryCounts, setCategoryCounts] = useState<CategoryCountMap | null>(
    null,
  );

  // Quản lý Tab hiển thị ("all" hoặc "push_requests"), lọc hạng mục, quận, trạng thái, loại phòng & sắp xếp
  const [activeTab, setActiveTab] = useState<"all" | "push_requests">("all");
  const [categoryFilter, setCategoryFilter] =
    useState<AdminCategoryFilter>("all");
  const [districtFilter, setDistrictFilter] = useState<string>("all");
  const [availabilityFilter, setAvailabilityFilter] =
    useState<AdminAvailabilityFilter>("all");
  const [roomTypeFilter, setRoomTypeFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<AdminSortOption>("newest");
  const [savingCategoryId, setSavingCategoryId] = useState<string | null>(null);
  const [bulkCategoryRunning, setBulkCategoryRunning] =
    useState<ApartmentCategory | null>(null);

  // Tool chuẩn hóa chi phí SEO AI & Batch Geocode (chỉ admin/director)
  const [dataToolsOpen, setDataToolsOpen] = useState(false);
  const [dataToolsTab, setDataToolsTab] = useState<AdminDataToolTab>("fees");

  // Tool đồng bộ mã HR-..., gán hạng mục CHDV & tự điền chi phí/điều kiện thuê cho dữ liệu cũ
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);
  const [syncStatsLoading, setSyncStatsLoading] = useState(false);
  const [syncRunningMode, setSyncRunningMode] = useState<
    null | "publicNumber" | "category" | "leaseTerms" | "all"
  >(null);
  const [syncStats, setSyncStats] = useState<{
    totalApartments: number;
    missingPublicNumber: number;
    missingCategory: number;
    missingLeaseTerms: number;
    lastPublicNumber: number;
  } | null>(null);

  const currentPage = Math.max(
    1,
    parseInt(searchParams.get("page") || "1", 10) || 1,
  );
  const itemsPerPage = ADMIN_APARTMENTS_PAGE_SIZE;
  const appliedQuery = (searchParams.get("q") || "").trim();
  const cursorByPageRef = useRef<Record<number, string | null | undefined>>({
    1: null,
  });
  const lastFocusFetchRef = useRef(0);
  const requestSeqRef = useRef(0);
  const searchParamsRef = useRef(searchParams);
  const hasRowsRef = useRef(false);
  searchParamsRef.current = searchParams;

  const totalPages = Math.max(1, Math.ceil(listTotal / itemsPerPage));
  const effectivePage = currentPage;
  const startIndex = (effectivePage - 1) * itemsPerPage;
  const currentApartments = apartments;

  const pageIds = useMemo(
    () => currentApartments.map((apt) => apt.id),
    [currentApartments],
  );
  const selectedOnPage = pageIds.filter((id) => selectedIds.has(id)).length;
  const allPageSelected =
    pageIds.length > 0 && selectedOnPage === pageIds.length;
  const somePageSelected = selectedOnPage > 0 && !allPageSelected;
  const selectedCount = selectedIds.size;

  const loadCounts = useCallback(async () => {
    const counts = await getAdminApartmentCounts();
    if (counts.error) {
      toast({
        variant: "destructive",
        title: "Không lấy được số liệu",
        description: counts.error,
      });
      return;
    }
    setAllCount(counts.total);
    setPublishedCount(counts.published);
    setPushRequestCount(counts.pushRequested);
    setCategoryCounts(counts.byCategory);
  }, [toast]);

  const loadPage = useCallback(
    async (page: number, opts?: { silent?: boolean }) => {
      const seq = ++requestSeqRef.current;
      if (page > 1 && !(page in cursorByPageRef.current)) {
        const params = new URLSearchParams(searchParamsRef.current.toString());
        params.set("page", "1");
        cursorByPageRef.current = { 1: null };
        router.replace(`${pathname}?${params.toString()}`);
        return;
      }

      if (!opts?.silent && !hasRowsRef.current) setLoading(true);
      else setIsRefreshing(true);

      try {
        const result = await listAdminApartmentsPage({
          pageSize: ADMIN_APARTMENTS_PAGE_SIZE,
          cursorId: page === 1 ? null : cursorByPageRef.current[page] ?? null,
          searchQuery: appliedQuery,
          pushRequestedOnly: activeTab === "push_requests",
          categoryFilter,
          districtFilter,
          availabilityFilter,
          roomTypeFilter,
          sortBy,
        });
        if (seq !== requestSeqRef.current) return;
        if (result.error) {
          toast({
            variant: "destructive",
            title: "Không tải được danh sách",
            description: result.error,
          });
          return;
        }
        setApartments(result.apartments);
        hasRowsRef.current = true;
        if (page === 1) setListTotal(result.total);
        cursorByPageRef.current[page + 1] = result.nextCursorId;
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [
      activeTab,
      appliedQuery,
      categoryFilter,
      districtFilter,
      availabilityFilter,
      roomTypeFilter,
      sortBy,
      pathname,
      router,
      toast,
    ],
  );

  const refetchCurrent = useCallback(async () => {
    invalidateAdminApartmentsCache();
    await Promise.all([
      loadCounts(),
      loadPage(effectivePage, { silent: true }),
    ]);
  }, [effectivePage, loadCounts, loadPage]);

  useEffect(() => {
    cursorByPageRef.current = { 1: null };
    hasRowsRef.current = false;
  }, [
    appliedQuery,
    activeTab,
    categoryFilter,
    districtFilter,
    availabilityFilter,
    roomTypeFilter,
    sortBy,
  ]);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  useEffect(() => {
    void loadPage(effectivePage);
  }, [
    effectivePage,
    appliedQuery,
    activeTab,
    categoryFilter,
    districtFilter,
    availabilityFilter,
    roomTypeFilter,
    sortBy,
    loadPage,
  ]);

  useEffect(() => {
    const maybeReload = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusFetchRef.current < 180000) return;
      lastFocusFetchRef.current = now;
      void loadCounts();
      if (effectivePage <= 1) {
        cursorByPageRef.current = { 1: null };
        void loadPage(1, { silent: true });
      }
    };
    document.addEventListener("visibilitychange", maybeReload);
    window.addEventListener("focus", maybeReload);
    return () => {
      document.removeEventListener("visibilitychange", maybeReload);
      window.removeEventListener("focus", maybeReload);
    };
  }, [effectivePage, loadCounts, loadPage]);

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", newPage.toString());
    router.push(`${pathname}?${params.toString()}`);
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams(searchParams.toString());
    if (queryVal.trim()) params.set("q", queryVal.trim());
    else params.delete("q");
    params.set("page", "1");
    setSelectedIds(new Set());
    router.push(`${pathname}?${params.toString()}`);
  };

  const handleClearSearch = () => {
    setQueryVal("");
    const params = new URLSearchParams(searchParams.toString());
    params.delete("q");
    params.set("page", "1");
    setSelectedIds(new Set());
    router.push(`${pathname}?${params.toString()}`);
  };

  const handleTabChange = (tab: "all" | "push_requests") => {
    setActiveTab(tab);
    setSelectedIds(new Set());
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", "1");
    router.push(`${pathname}?${params.toString()}`);
  };

  const handleCategoryFilterChange = (nextFilter: AdminCategoryFilter) => {
    setCategoryFilter(nextFilter);
    setSelectedIds(new Set());
    if (effectivePage !== 1) {
      const params = new URLSearchParams(searchParams.toString());
      params.set("page", "1");
      router.push(`${pathname}?${params.toString()}`);
    }
  };

  const resetPageToOneIfNeeded = () => {
    if (effectivePage !== 1) {
      const params = new URLSearchParams(searchParams.toString());
      params.set("page", "1");
      router.push(`${pathname}?${params.toString()}`);
    }
  };

  const handleDistrictFilterChange = (nextDistrict: string) => {
    setDistrictFilter(nextDistrict);
    setSelectedIds(new Set());
    resetPageToOneIfNeeded();
  };

  const handleAvailabilityFilterChange = (
    nextAvailability: AdminAvailabilityFilter,
  ) => {
    setAvailabilityFilter(nextAvailability);
    setSelectedIds(new Set());
    resetPageToOneIfNeeded();
  };

  const handleRoomTypeFilterChange = (nextRoomType: string) => {
    setRoomTypeFilter(nextRoomType);
    setSelectedIds(new Set());
    resetPageToOneIfNeeded();
  };

  const handleResetAllFilters = () => {
    setQueryVal("");
    setCategoryFilter("all");
    setDistrictFilter("all");
    setAvailabilityFilter("all");
    setRoomTypeFilter("all");
    setSelectedIds(new Set());
    const params = new URLSearchParams(searchParams.toString());
    params.delete("q");
    params.set("page", "1");
    router.push(`${pathname}?${params.toString()}`);
  };

  const handleSortChange = (nextSort: AdminSortOption) => {
    setSortBy(nextSort);
    if (effectivePage !== 1) {
      const params = new URLSearchParams(searchParams.toString());
      params.set("page", "1");
      router.push(`${pathname}?${params.toString()}`);
    }
  };

  const handleToggleFeatured = async (apt: Apartment) => {
    const nextFeatured = !apt.isFeatured;
    setApartments((prev) =>
      prev.map((item) =>
        item.id === apt.id ? { ...item, isFeatured: nextFeatured } : item,
      ),
    );
    try {
      const result = await updateAdminApartmentFeaturedClient(
        apt.id,
        nextFeatured,
      );
      if (result.error) {
        setApartments((prev) =>
          prev.map((item) =>
            item.id === apt.id ? { ...item, isFeatured: !nextFeatured } : item,
          ),
        );
        toast({
          variant: "destructive",
          title: "Không cập nhật được nổi bật",
          description: result.error,
        });
        return;
      }
      patchAdminBroadCacheItem(apt.id, { isFeatured: nextFeatured });
      void revalidateCacheWithAuth(apt.id);
      toast({
        title: nextFeatured
          ? "Đã đưa lên Căn hộ nổi bật trang chủ"
          : "Đã gỡ khỏi Căn hộ nổi bật trang chủ",
      });
    } catch {
      setApartments((prev) =>
        prev.map((item) =>
          item.id === apt.id ? { ...item, isFeatured: !nextFeatured } : item,
        ),
      );
    }
  };

  const handleQuickCategory = async (
    apt: { id: string; category?: ApartmentCategory },
    nextCategory: ApartmentCategory,
  ) => {
    if (apt.category === nextCategory || savingCategoryId === apt.id) return;
    const prevCategory = apt.category;
    const wasUnlabeled = !prevCategory;
    setSavingCategoryId(apt.id);
    // Cập nhật giao diện tức thì (optimistic)
    setApartments((prev) =>
      prev.map((item) =>
        item.id === apt.id ? { ...item, category: nextCategory } : item,
      ),
    );
    try {
      const result = await updateAdminApartmentCategoryClient(
        apt.id,
        nextCategory,
      );
      if (result.error) {
        setApartments((prev) =>
          prev.map((item) =>
            item.id === apt.id ? { ...item, category: prevCategory } : item,
          ),
        );
        toast({
          variant: "destructive",
          title: "Lỗi gán hạng mục",
          description: result.error,
        });
        return;
      }
      if (wasUnlabeled) {
        setSyncStats((prev) =>
          prev
            ? {
                ...prev,
                missingCategory: Math.max(0, prev.missingCategory - 1),
              }
            : prev,
        );
      }
      patchAdminBroadCacheItem(apt.id, { category: nextCategory });
      setCategoryCounts((prev) => {
        if (!prev) return prev;
        const next = { ...prev };
        if (prevCategory && prevCategory in next) {
          const prevKey = prevCategory as ApartmentCategory;
          next[prevKey] = Math.max(0, next[prevKey] - 1);
        }
        next[nextCategory] = (next[nextCategory] || 0) + 1;
        return next;
      });
      const catLabel =
        APARTMENT_CATEGORIES.find((c) => c.value === nextCategory)?.label ||
        nextCategory;
      toast({
        title: `Đã gán: ${catLabel}`,
        duration: 1800,
      });
      void revalidateCacheWithAuth(apt.id);
    } finally {
      setSavingCategoryId(null);
    }
  };

  const handleBulkCategory = async (nextCategory: ApartmentCategory) => {
    const ids = orderedSelectedIds();
    if (ids.length === 0 || bulkCategoryRunning) return;
    setBulkCategoryRunning(nextCategory);
    try {
      const result = await updateApartmentsCategoryBatchClient(
        ids,
        nextCategory,
      );
      if (result.error) {
        toast({
          variant: "destructive",
          title: "Lỗi gán hạng mục hàng loạt",
          description: result.error,
        });
        return;
      }
      const catLabel =
        APARTMENT_CATEGORIES.find((c) => c.value === nextCategory)?.label ||
        nextCategory;
      toast({
        title: `Đã gán ${result.updatedCount} căn → ${catLabel}`,
        className: "bg-green-50 text-green-900 border-green-200",
      });
      clearSelection();
      await Promise.all([
        revalidateCacheWithAuth(ids.length <= 50 ? ids : undefined),
        refetchCurrent(),
        loadLegacySyncStats(true),
      ]);
    } finally {
      setBulkCategoryRunning(null);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        pageIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  const orderedSelectedIds = () => {
    const onPage = currentApartments
      .filter((apt) => selectedIds.has(apt.id))
      .map((apt) => apt.id);
    const rest = [...selectedIds].filter((id) => !onPage.includes(id));
    return [...onPage, ...rest];
  };

  const handleDeleteClick = (id: string) => {
    setApartmentToDelete(id);
    setDialogOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!apartmentToDelete) return;
    startTransition(async () => {
      try {
        const quota = await consumeApartmentDeleteQuota(db, authUser?.uid);
        if (!quota.ok) {
          toast({
            variant: "destructive",
            title: "Không thể xóa",
            description: quota.error,
          });
          return;
        }

        const target = apartments.find((item) => item.id === apartmentToDelete);
        await deleteApartmentClient(apartmentToDelete, target?.imageUrls);
        await revalidateCacheWithAuth(apartmentToDelete);
        removeAdminBroadCacheItem(apartmentToDelete);
        setApartments((prev) => prev.filter((item) => item.id !== apartmentToDelete));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(apartmentToDelete);
          return next;
        });
        void loadCounts();
        toast({
          title: "Thành công!",
          description: `Đã xóa căn hộ. Còn ${quota.remaining} lượt xóa trong giờ này.`,
        });
      } catch (error) {
        console.error("Lỗi xóa căn hộ:", error);
        toast({
          variant: "destructive",
          title: "Lỗi!",
          description: "Không thể xóa căn hộ.",
        });
      } finally {
        setDialogOpen(false);
        setApartmentToDelete(null);
      }
    });
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: "Đã sao chép!", description: "Đã lưu vào bộ nhớ tạm." });
  };

  // Nút Push thủ công chuẩn của Admin (đẩy top + tự động chuyển trạng thái Còn trống)
  const handlePushClick = async (id: string) => {
    startTransition(async () => {
      const result = await pushApartmentClient(id);
      if (!result.error) {
        const nowSec = Math.floor(Date.now() / 1000);
        const tsLike = { seconds: nowSec, nanoseconds: 0 };
        const patch = {
          status: "available" as const,
          manualUnconfirmed: false,
          availabilityCheckedAt: todayVietnamIso(),
          expectedAvailableDate: "",
          updatedAt: tsLike,
          createdAt: tsLike,
        };
        patchAdminBroadCacheItem(id, patch);
        setApartments((prev) => {
          const found = prev.find((item) => item.id === id);
          if (!found) return prev;
          const updated = { ...found, ...patch };
          if (sortBy === "newest" && effectivePage === 1) {
            return [updated, ...prev.filter((item) => item.id !== id)];
          }
          return prev.map((item) => (item.id === id ? updated : item));
        });
        void revalidateCacheWithAuth(id);
        void notifyPartnerStatusChangeClient({
          apartmentIds: [id],
          action: "push",
          nextState: "available",
        });
      }
      if (result?.error) {
        toast({
          variant: "destructive",
          title: "Lỗi!",
          description: result.error,
        });
      } else {
        toast({
          title: "Đã đẩy top & cập nhật Còn trống!",
          description: "Căn hộ đã lên đầu danh sách (làm mới hạn 20 ngày).",
        });
      }
    });
  };

  const handleChangeStatus = async (
    apt: {
      id: string;
      status?: "available" | "rented";
      manualUnconfirmed?: boolean;
      availabilityCheckedAt?: string;
      expectedAvailableDate?: string;
    },
    nextState: ApartmentAvailabilityState,
  ) => {
    const prevSnapshot = {
      status: apt.status,
      manualUnconfirmed: apt.manualUnconfirmed,
      availabilityCheckedAt: apt.availabilityCheckedAt,
      expectedAvailableDate: apt.expectedAvailableDate,
    };
    const today = todayVietnamIso();
    const optimisticPatch =
      nextState === "unconfirmed"
        ? { status: "available" as const, manualUnconfirmed: true }
        : nextState === "available"
          ? {
              status: "available" as const,
              manualUnconfirmed: false,
              availabilityCheckedAt: today,
              expectedAvailableDate: "",
            }
          : {
              status: "rented" as const,
              manualUnconfirmed: false,
              availabilityCheckedAt: today,
              expectedAvailableDate: "",
            };

    setApartments((prev) =>
      prev.map((item) =>
        item.id === apt.id ? { ...item, ...optimisticPatch } : item,
      ),
    );

    startTransition(async () => {
      const result = await updateAdminApartmentStatusClient(apt.id, nextState);
      if (result?.error) {
        setApartments((prev) =>
          prev.map((item) =>
            item.id === apt.id ? { ...item, ...prevSnapshot } : item,
          ),
        );
        toast({
          variant: "destructive",
          title: "Lỗi!",
          description: result.error,
        });
        return;
      }
      patchAdminBroadCacheItem(apt.id, optimisticPatch);
      void revalidateCacheWithAuth(apt.id);
      void notifyPartnerStatusChangeClient({
        apartmentIds: [apt.id],
        action: "status_change",
        nextState,
      });
      const label =
        nextState === "available"
          ? "Đã chuyển sang Còn trống (hạn 20 ngày)"
          : nextState === "unconfirmed"
            ? "Đã gắn nhãn Cần xác nhận"
            : "Đã chuyển sang Tạm hết (hạn 20 ngày)";
      toast({
        title: label,
        description: "Trạng thái hiển thị trên website đã được cập nhật.",
      });
    });
  };

  const handleChangeExpectedAvailableDate = async (
    apt: {
      id: string;
      status?: "available" | "rented";
      manualUnconfirmed?: boolean;
      availabilityCheckedAt?: string;
      expectedAvailableDate?: string;
    },
    nextDate: string,
  ) => {
    const cleaned = nextDate.trim();
    const prevSnapshot = {
      status: apt.status,
      manualUnconfirmed: apt.manualUnconfirmed,
      availabilityCheckedAt: apt.availabilityCheckedAt,
      expectedAvailableDate: apt.expectedAvailableDate || "",
    };
    const today = todayVietnamIso();
    const optimisticPatch: Record<string, unknown> = {
      expectedAvailableDate: cleaned,
      manualUnconfirmed: false,
    };
    if (cleaned) {
      if (cleaned > today) {
        optimisticPatch.status = "rented";
        optimisticPatch.availabilityCheckedAt = today;
      } else {
        optimisticPatch.status = "available";
      }
    }

    setApartments((prev) =>
      prev.map((item) =>
        item.id === apt.id ? { ...item, ...optimisticPatch } : item,
      ),
    );

    startTransition(async () => {
      const result = await updateAdminExpectedAvailableDateClient(apt.id, cleaned);
      if (result?.error) {
        setApartments((prev) =>
          prev.map((item) =>
            item.id === apt.id ? { ...item, ...prevSnapshot } : item,
          ),
        );
        toast({
          variant: "destructive",
          title: "Lỗi!",
          description: result.error,
        });
        return;
      }
      patchAdminBroadCacheItem(apt.id, optimisticPatch);
      void revalidateCacheWithAuth(apt.id);
      toast({
        title: cleaned
          ? `Đã đặt dự kiến trống ${cleaned.split("-").reverse().join("/")}`
          : "Đã xoá ngày dự kiến trống",
        description: cleaned
          ? "Mốc 20 ngày còn trống sẽ tự tính từ ngày dự kiến này."
          : "Trạng thái quay lại tính theo ngày xác minh gần nhất.",
      });
    });
  };

  // Admin bấm chấp nhận yêu cầu push từ chủ nhà
  const handleAcceptPush = async (id: string) => {
    if (!authUser) return;
    startTransition(async () => {
      const result = await approveAndResolvePushClient(id);
      if (!result.error) {
        await revalidateCacheWithAuth(id);
        await refetchCurrent();
        void notifyPartnerStatusChangeClient({
          apartmentIds: [id],
          action: "push",
          nextState: "available",
        });
      }
      if (result?.error) {
        toast({
          variant: "destructive",
          title: "Lỗi",
          description: result.error,
        });
      } else {
        toast({
          title: "Đã duyệt, đẩy top & đánh dấu Còn trống! 🚀",
          description: "Căn hộ đã lên đầu với trạng thái Còn trống.",
        });
      }
    });
  };

  const handleBulkConfirm = async () => {
    const ids = orderedSelectedIds();
    const action = bulkAction;
    if (ids.length === 0 || !action) return;

    startTransition(async () => {
      if (action === "push") {
        if (activeTab === "push_requests") {
          if (!authUser) return;
          const result = await approveAndResolvePushBatchClient(ids);
          if (!result.error) {
            await revalidateCacheWithAuth(ids);
            await refetchCurrent();
            void notifyPartnerStatusChangeClient({
              apartmentIds: ids,
              action: "push",
              nextState: "available",
            });
          }
          if (result?.error) {
            toast({
              variant: "destructive",
              title: "Lỗi",
              description: result.error,
            });
          } else {
            toast({
              title: "Đã duyệt, đẩy top & đánh dấu Còn trống! 🚀",
              description: `Đã chấp nhận đẩy ${result.pushedCount || ids.length} căn hộ lên đầu (trạng thái Còn trống).`,
            });
            clearSelection();
          }
        } else {
          const result = await pushApartmentsBatchClient(ids);
          if (!result.error) {
            await revalidateCacheWithAuth(ids);
            await refetchCurrent();
            void notifyPartnerStatusChangeClient({
              apartmentIds: ids,
              action: "push",
              nextState: "available",
            });
          }
          if (result?.error) {
            toast({
              variant: "destructive",
              title: "Lỗi!",
              description: result.error,
            });
          } else {
            toast({
              title: "Đẩy nhanh thành công!",
              description: `Đã đẩy ${result.pushedCount || ids.length} căn hộ lên đầu và chuyển sang Còn trống.`,
            });
            clearSelection();
          }
        }
      } else {
        const result = await updateApartmentsStatusBatchClient(ids, action);
        if (result?.error) {
          toast({
            variant: "destructive",
            title: "Lỗi!",
            description: result.error,
          });
        } else {
          const today = todayVietnamIso();
          const patch =
            action === "unconfirmed"
              ? { status: "available" as const, manualUnconfirmed: true }
              : action === "available"
                ? {
                    status: "available" as const,
                    manualUnconfirmed: false,
                    availabilityCheckedAt: today,
                  }
                : { status: "rented" as const, manualUnconfirmed: false };
          ids.forEach((id) => patchAdminBroadCacheItem(id, patch));
          await revalidateCacheWithAuth(ids.length <= 50 ? ids : undefined);
          await refetchCurrent();
          void notifyPartnerStatusChangeClient({
            apartmentIds: ids,
            action: "status_change",
            nextState: action,
          });
          const statusTitle =
            action === "available"
              ? "Đã chuyển hàng loạt sang Còn trống!"
              : action === "unconfirmed"
                ? "Đã gắn nhãn Cần xác nhận hàng loạt!"
                : "Đã chuyển hàng loạt sang Tạm hết!";
          toast({
            title: statusTitle,
            description: `Đã cập nhật trạng thái cho ${result.updatedCount || ids.length} căn hộ.`,
          });
          clearSelection();
        }
      }
      setBulkAction(null);
    });
  };

  const loadLegacySyncStats = useCallback(
    async (silent = false) => {
      if (!authUser) return;
      if (!silent) setSyncStatsLoading(true);
      try {
        const token = await authUser.getIdToken();
        const res = await fetch("/api/apartments/backfill-legacy", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể quét dữ liệu.");
        setSyncStats(data);
      } catch (error: unknown) {
        if (!silent) {
          toast({
            variant: "destructive",
            title: "Không quét được dữ liệu",
            description:
              error instanceof Error ? error.message : "Vui lòng thử lại.",
          });
        }
      } finally {
        if (!silent) setSyncStatsLoading(false);
      }
    },
    [authUser, toast],
  );

  // Tự động nhận diện căn thiếu mã HR hoặc chưa gán nhãn hạng mục khi mở trang
  useEffect(() => {
    if (authUser) {
      void loadLegacySyncStats(true);
    }
  }, [authUser, loadLegacySyncStats]);

  const handleOpenLegacySync = () => {
    setSyncDialogOpen(true);
    void loadLegacySyncStats();
  };

  const handleRunLegacySync = async (
    mode: "publicNumber" | "category" | "leaseTerms" | "all",
  ) => {
    if (!authUser || syncRunningMode) return;
    setSyncRunningMode(mode);
    try {
      const token = await authUser.getIdToken();
      const res = await fetch("/api/apartments/backfill-legacy", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể đồng bộ.");

      const rangeText =
        data.rangeStart && data.rangeEnd
          ? ` (HR-${String(data.rangeStart).padStart(6, "0")} → HR-${String(data.rangeEnd).padStart(6, "0")})`
          : "";

      const summaryParts: string[] = [];
      if (data.numberedCount > 0) {
        summaryParts.push(`cấp mã HR cho ${data.numberedCount} căn${rangeText}`);
      }
      if (data.categorizedCount > 0) {
        summaryParts.push(`gán CHDV cho ${data.categorizedCount} căn`);
      }
      if (data.leaseTermsCount > 0) {
        summaryParts.push(`tự điền chi phí/điều kiện thuê cho ${data.leaseTermsCount} căn`);
      }

      toast({
        title: "Đồng bộ thành công!",
        description:
          summaryParts.length > 0
            ? `Đã ${summaryParts.join(", ")}.`
            : "Tất cả dữ liệu đã đầy đủ, không có căn nào cần cập nhật thêm.",
        className: "bg-green-50 text-green-900 border-green-200",
      });
      await Promise.all([loadLegacySyncStats(true), refetchCurrent()]);
    } catch (error: unknown) {
      toast({
        variant: "destructive",
        title: "Đồng bộ thất bại",
        description:
          error instanceof Error ? error.message : "Vui lòng thử lại.",
      });
    } finally {
      setSyncRunningMode(null);
    }
  };

  const handleRefreshPublicCache = () => {
    startTransition(async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) {
          throw new Error("Vui lòng đăng nhập lại.");
        }
        await revalidateApartmentCacheAction(token, undefined, {
          scope: "full_manual",
          force: true,
        });
        toast({
          title: "Đã làm mới cache website",
          description:
            "Trang chủ, tìm kiếm và trang quận sẽ lấy số liệu mới từ Firestore.",
        });
      } catch (error) {
        console.error("Làm mới cache:", error);
        toast({
          variant: "destructive",
          title: "Lỗi",
          description: "Không thể làm mới cache website.",
        });
      }
    });
  };

  const handleAiMigrate = async () => {
    const confirmwindow = window.confirm(
      "Tự động viết lại nội dung chuẩn SEO cho tất cả căn hộ cũ bằng AI? Quá trình này sẽ gọi AI và mất chút thời gian.",
    );
    if (!confirmwindow) return;

    const { id, update } = toast({
      title: "Đang quét căn hộ thiếu AI...",
      description: "Đang kiểm tra dữ liệu cũ.",
      duration: 100000,
    });
    const res = await listUnmigratedAiApartmentsClient();

    if (res?.error || !res.data) {
      update({
        id,
        variant: "destructive",
        title: "Lỗi",
        description: res.error,
      });
      return;
    }

    const unmigratedAi = res.data;
    const totalAi = unmigratedAi.length;

    if (totalAi === 0) {
      update({
        id,
        title: "Hoàn tất!",
        description: "Tất cả căn hộ đã có nội dung chuẩn SEO từ AI.",
        duration: 3000,
      });
      return;
    }

    const BATCH_SIZE_AI = 6;
    let processedAi = 0;
    let succeededAi = 0;
    let failedAi = 0;

    const updateAiProgressToast = (current: number) => {
      const percentage = Math.round((current / totalAi) * 100);
      update({
        id,
        title: "AI đang tối ưu hóa nội dung SEO...",
        description: (
          <div className="space-y-2 mt-2 w-full pr-4">
            <div className="flex justify-between text-xs font-medium text-gray-500">
              <span>
                Đã xử lý: {current} / {totalAi} căn
              </span>
              <span>{percentage}%</span>
            </div>
            <div className="w-full bg-gray-100 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-purple-600 h-2.5 rounded-full transition-all duration-300 ease-out"
                style={{ width: `${percentage}%` }}
              ></div>
            </div>
          </div>
        ),
        duration: 100000,
      });
    };

    updateAiProgressToast(0);

    // 1. Tái chế dữ liệu cũ (0 token AI, ghi gộp writeBatch)
    const legacyItems: typeof unmigratedAi = [];
    const aiItems: typeof unmigratedAi = [];
    for (const item of unmigratedAi) {
      const d = item.aptData as Record<string, unknown>;
      if (d.listingSummary || d.seoTitle || d.seoDescription) {
        legacyItems.push(item);
      } else {
        aiItems.push(item);
      }
    }

    if (legacyItems.length > 0) {
      for (let i = 0; i < legacyItems.length; i += 100) {
        const chunk = legacyItems.slice(i, i + 100);
        const writeRes = await applyAiMigrationBatchClient(
          chunk.map((item) => {
            const d = item.aptData as Record<string, unknown>;
            const parsedHighlights: string[] = Array.isArray(d.highlights)
              ? d.highlights.filter((h): h is string => typeof h === "string")
              : typeof d.highlights === "string"
                ? d.highlights.split("\n").filter((h) => h.trim())
                : [];
            return {
              apartmentId: item.id,
              aiContent: {
                seoTitle:
                  (typeof d.seoTitle === "string" ? d.seoTitle : "") ||
                  (typeof d.title === "string" ? d.title : ""),
                seoDescription:
                  typeof d.seoDescription === "string" ? d.seoDescription : "",
                description:
                  typeof d.listingSummary === "string" ? d.listingSummary : "",
                highlights: parsedHighlights,
              },
              clearLegacyRoot: true,
            };
          }),
        );
        if ("error" in writeRes && writeRes.error) {
          failedAi += chunk.length;
        } else {
          succeededAi += chunk.length;
        }
        processedAi += chunk.length;
        updateAiProgressToast(processedAi);
      }
    }

    // 2. Tạo AI theo lô 6 căn / request + ghi Firestore theo batch
    for (let i = 0; i < aiItems.length; i += BATCH_SIZE_AI) {
      const batch = aiItems.slice(i, i + BATCH_SIZE_AI);
      const batchToken = await auth.currentUser?.getIdToken();
      if (!batchToken) {
        failedAi += batch.length;
        processedAi += batch.length;
        updateAiProgressToast(processedAi);
        continue;
      }
      const aiRes = await generateSummariesBatchAction(
        batch.map((item) => {
          const d = item.aptData;
          return {
            id: item.id,
            title: d.title,
            roomType: d.roomType,
            district: d.district,
            address: d.title ? "" : d.address,
            price: Number(d.price) || 0,
            area: Number(d.area) || 0,
            detailedInformation: d.detailedInformation,
            category: d.category,
            tags: Array.isArray(d.tags) ? d.tags : [],
            electricityFee: d.electricityFee,
            waterFee: d.waterFee,
            internetFee: d.internetFee,
            serviceFees: d.serviceFees,
            deposit: d.deposit,
            minimumLease: d.minimumLease,
          };
        }),
        batchToken,
      );

      const writeEntries: Array<{
        apartmentId: string;
        aiContent: {
          seoTitle: string;
          seoDescription: string;
          description: string;
          highlights: string[];
        };
      }> = [];

      for (const item of batch) {
        const ai = aiRes.results[item.id];
        if (ai) {
          writeEntries.push({
            apartmentId: item.id,
            aiContent: {
              seoTitle: ai.seoTitle,
              seoDescription: ai.seoDescription,
              description: ai.description,
              highlights: ai.highlights,
            },
          });
        } else {
          failedAi += 1;
        }
      }

      if (writeEntries.length > 0) {
        const writeRes = await applyAiMigrationBatchClient(writeEntries);
        if ("error" in writeRes && writeRes.error) {
          failedAi += writeEntries.length;
        } else {
          succeededAi += writeEntries.length;
        }
      }

      processedAi += batch.length;
      updateAiProgressToast(processedAi);
    }

    if (succeededAi > 0) {
      await revalidateCacheWithAuth();
      await refetchCurrent();
    }

    setTimeout(() => {
      update({
        id,
        variant: failedAi > 0 && succeededAi === 0 ? "destructive" : "default",
        title:
          failedAi > 0
            ? "Hoàn tất (có căn cần thử lại)"
            : "Tối ưu AI hoàn tất! 🎉",
        description:
          failedAi > 0
            ? `Đã tối ưu ${succeededAi}/${totalAi} căn hộ. Còn ${failedAi} căn gặp lỗi tạm thời, bấm chạy lại để bổ sung.`
            : `Đã tạo nội dung chuẩn SEO cho ${succeededAi} căn hộ.`,
        duration: 5000,
      });
    }, 400);
  };
  // -------------------------------------------------------------------

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-[#cda533]" />
      </div>
    );
  }

  return (
    <div className="space-y-6 overflow-x-hidden">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-headline text-3xl font-bold tracking-tight">
            Quản lý Căn hộ
          </h2>
          <p className="text-gray-500">
            Danh sách tất cả các căn hộ ({allCount}). Public:{" "}
            {publishedCount}.
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button
            onClick={handleOpenLegacySync}
            variant="outline"
            disabled={isPending}
            className="text-amber-800 border-amber-200 bg-amber-50/50 hover:bg-amber-50"
          >
            <Hash className="mr-2 h-4 w-4 text-amber-600" />
            Cấp mã HR &amp; Đồng bộ
            {syncStats &&
              syncStats.missingPublicNumber +
                syncStats.missingCategory +
                syncStats.missingLeaseTerms >
                0 && (
                <span className="ml-2 rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {syncStats.missingPublicNumber +
                    syncStats.missingCategory +
                    syncStats.missingLeaseTerms}
                </span>
              )}
          </Button>
          <Button
            onClick={handleRefreshPublicCache}
            variant="outline"
            disabled={isPending}
            className="text-emerald-700 border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50"
          >
            {isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCcw className="mr-2 h-4 w-4" />
            )}
            Làm mới cache
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="text-gray-700 border-gray-200">
                <Wrench className="mr-2 h-4 w-4 text-gray-500" />
                Tiện ích nâng cao
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-white z-[100] shadow-lg border-gray-200 w-64">
              <DropdownMenuItem onClick={handleOpenLegacySync} className="cursor-pointer text-amber-800 font-medium">
                <Hash className="mr-2 h-4 w-4" />
                Cấp mã HR &amp; gán hạng mục cũ
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleAiMigrate} className="cursor-pointer text-purple-700 font-medium">
                <Sparkles className="mr-2 h-4 w-4" />
                Tối ưu SEO AI hàng loạt
              </DropdownMenuItem>
              {isAdminOrDirector && (
                <>
                  <DropdownMenuItem
                    onClick={() => {
                      setDataToolsTab("fees");
                      setDataToolsOpen(true);
                    }}
                    className="cursor-pointer font-medium text-[#2D4A3E]"
                  >
                    <ReceiptText className="mr-2 h-4 w-4" />
                    Chuẩn hóa chi phí từ SEO AI
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      setDataToolsTab("geocode");
                      setDataToolsOpen(true);
                    }}
                    className="cursor-pointer font-medium text-[#2D4A3E]"
                  >
                    <MapPin className="mr-2 h-4 w-4" />
                    Gắn tọa độ bản đồ (Geocode)
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            asChild
            className="bg-[#cda533] text-white hover:bg-[#b88e22] font-semibold shadow-sm"
          >
            <Link href={`/${ADMIN_PATH}/apartments/new`}>
              <PlusCircle className="mr-2 h-4 w-4" /> Thêm căn hộ mới
            </Link>
          </Button>
        </div>
      </div>

      {/* BANNER TỰ ĐỘNG NHẬN DIỆN CĂN THIẾU MÃ HR, CHƯA GÁN HẠNG MỤC HOẶC THIẾU CHI PHÍ (>= 3 TRƯỜNG) */}
      {syncStats &&
        (syncStats.missingPublicNumber > 0 ||
          syncStats.missingCategory > 0 ||
          syncStats.missingLeaseTerms > 0) && (
          <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="text-sm text-amber-950">
                <p className="font-bold">
                  Tự động phát hiện dữ liệu chưa cập nhật đầy đủ
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-amber-900/80">
                  {syncStats.missingPublicNumber > 0 && (
                    <span>
                      <strong>{syncStats.missingPublicNumber} căn</strong> thiếu mã{" "}
                      <code>HR-...</code>
                    </span>
                  )}
                  {syncStats.missingCategory > 0 && (
                    <span>
                      · <strong>{syncStats.missingCategory} căn</strong> chưa gán hạng mục
                    </span>
                  )}
                  {syncStats.missingLeaseTerms > 0 && (
                    <span>
                      · <strong>{syncStats.missingLeaseTerms} căn</strong> thiếu chi phí / cột mạng Wifi
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {syncStats.missingPublicNumber > 0 && (
                <Button
                  type="button"
                  size="sm"
                  disabled={!!syncRunningMode}
                  onClick={() => handleRunLegacySync("publicNumber")}
                  className="h-8 rounded-lg bg-stone-900 text-xs font-semibold text-white hover:bg-stone-800"
                >
                  {syncRunningMode === "publicNumber" ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Hash className="mr-1.5 h-3.5 w-3.5 text-[#cda533]" />
                  )}
                  Cấp mã HR ({syncStats.missingPublicNumber})
                </Button>
              )}
              {syncStats.missingCategory > 0 && (
                <Button
                  type="button"
                  size="sm"
                  disabled={!!syncRunningMode}
                  onClick={() => handleRunLegacySync("category")}
                  variant="outline"
                  className="h-8 rounded-lg border-amber-300 bg-white text-xs font-semibold text-stone-900 hover:bg-amber-100"
                >
                  {syncRunningMode === "category" ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Tags className="mr-1.5 h-3.5 w-3.5 text-amber-700" />
                  )}
                  Gán CHDV ({syncStats.missingCategory})
                </Button>
              )}
              {syncStats.missingLeaseTerms > 0 && (
                <Button
                  type="button"
                  size="sm"
                  disabled={!!syncRunningMode}
                  onClick={() => handleRunLegacySync("leaseTerms")}
                  variant="outline"
                  className="h-8 rounded-lg border-emerald-300 bg-white text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
                >
                  {syncRunningMode === "leaseTerms" ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ReceiptText className="mr-1.5 h-3.5 w-3.5 text-emerald-700" />
                  )}
                  Tự điền chi phí ({syncStats.missingLeaseTerms})
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={!!syncRunningMode}
                onClick={() => handleRunLegacySync("all")}
                className="h-8 rounded-lg bg-[#cda533] text-xs font-bold text-stone-950 hover:bg-[#b88e22]"
              >
                {syncRunningMode === "all" && (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                )}
                Đồng bộ tất cả
              </Button>
            </div>
          </div>
        )}

      {/* THANH TAB CHUYỂN ĐỔI */}
      <div className="flex border-b border-gray-200 gap-6">
        <button
          onClick={() => handleTabChange("all")}
          className={`pb-3 font-bold text-sm border-b-2 transition-all ${
            activeTab === "all"
              ? "border-[#cda533] text-[#cda533]"
              : "border-transparent text-gray-500 hover:text-gray-900"
          }`}
        >
          Tất cả căn hộ ({allCount})
        </button>
        <button
          onClick={() => handleTabChange("push_requests")}
          className={`pb-3 font-bold text-sm border-b-2 transition-all flex items-center gap-2 ${
            activeTab === "push_requests"
              ? "border-amber-500 text-amber-600"
              : "border-transparent text-gray-500 hover:text-gray-900"
          }`}
        >
          Yêu cầu chờ đẩy
          {pushRequestCount > 0 && (
            <span className="bg-amber-500 text-white text-xs px-2 py-0.5 rounded-full">
              {pushRequestCount}
            </span>
          )}
        </button>
      </div>

      <div
        className={`bg-white p-4 rounded-2xl shadow-sm border border-stone-200/80 ${
          isRefreshing ? "opacity-70" : ""
        }`}
      >
        {/* THANH TÌM KIẾM, LỌC NHANH, SẮP XẾP & THAO TÁC HÀNG LOẠT */}
        <div className="sticky top-0 z-20 -mx-4 mb-4 space-y-3 border-b border-stone-100 bg-white/95 px-4 py-3 backdrop-blur-md">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
              <form
                onSubmit={handleSearch}
                className="relative w-full sm:max-w-sm"
              >
                <Input
                  placeholder="Tìm địa chỉ, Mã ID, HR-... hoặc SĐT..."
                  value={queryVal}
                  onChange={(e) => setQueryVal(e.target.value)}
                  className={
                    queryVal || appliedQuery
                      ? "pr-16 bg-stone-50 border-stone-200 text-sm"
                      : "pr-10 bg-stone-50 border-stone-200 text-sm"
                  }
                />
                {(queryVal || appliedQuery) && (
                  <button
                    type="button"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={handleClearSearch}
                    className="absolute right-9 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-stone-400 hover:bg-stone-200/70 hover:text-stone-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
                <Button
                  type="submit"
                  size="icon"
                  variant="ghost"
                  className="absolute right-1 top-1/2 h-8 w-8 -translate-y-1/2"
                >
                  <Search className="h-4 w-4 text-stone-400" />
                </Button>
              </form>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-medium text-stone-700">
                  <MapPin className="h-3.5 w-3.5 text-stone-400 shrink-0" />
                  <select
                    aria-label="Lọc theo quận"
                    value={districtFilter}
                    onChange={(e) => handleDistrictFilterChange(e.target.value)}
                    className="bg-transparent font-semibold text-stone-800 outline-none cursor-pointer"
                  >
                    <option value="all">Tất cả quận</option>
                    {HANOI_DISTRICTS.map((dist) => (
                      <option key={dist} value={dist}>
                        {dist}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-medium text-stone-700">
                  <LayoutGrid className="h-3.5 w-3.5 text-stone-400 shrink-0" />
                  <select
                    aria-label="Lọc theo loại phòng"
                    value={roomTypeFilter}
                    onChange={(e) => handleRoomTypeFilterChange(e.target.value)}
                    className="bg-transparent font-semibold text-stone-800 outline-none cursor-pointer"
                  >
                    <option value="all">Mọi loại phòng</option>
                    {ROOM_TYPES.map((rt) => (
                      <option key={rt.value} value={rt.value}>
                        {rt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs font-medium text-stone-700">
                  <ArrowUpDown className="h-3.5 w-3.5 text-stone-400 shrink-0" />
                  <select
                    aria-label="Sắp xếp danh sách căn hộ"
                    value={sortBy}
                    onChange={(e) =>
                      handleSortChange(e.target.value as AdminSortOption)
                    }
                    className="bg-transparent font-semibold text-stone-800 outline-none cursor-pointer"
                  >
                    <option value="newest">Mới cập nhật</option>
                    <option value="available-first">Còn trống trước</option>
                    <option value="price-asc">Giá: Thấp → Cao</option>
                    <option value="price-desc">Giá: Cao → Thấp</option>
                    <option value="source-asc">Mã ID (A → Z)</option>
                  </select>
                </label>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    lastFocusFetchRef.current = 0;
                    void Promise.all([
                      refetchCurrent(),
                      loadLegacySyncStats(true),
                    ]);
                  }}
                  disabled={isRefreshing || isPending}
                  className="shrink-0 h-8 text-xs"
                >
                  {isRefreshing ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Tải lại
                </Button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100">
                <Checkbox
                  checked={
                    allPageSelected
                      ? true
                      : somePageSelected
                        ? "indeterminate"
                        : false
                  }
                  onCheckedChange={toggleSelectPage}
                  aria-label="Chọn tất cả căn ở trang này"
                />
                <span>Chọn trang này ({currentApartments.length})</span>
              </label>
            </div>
          </div>

          {/* Bộ lọc nhanh theo hạng mục & trạng thái đồng bộ */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  value: "all",
                  label: "Tất cả",
                  count: allCount,
                },
                ...APARTMENT_CATEGORIES.map((c) => ({
                  value: c.value,
                  label: c.shortLabel,
                  count: categoryCounts ? categoryCounts[c.value] : undefined,
                })),
                {
                  value: "missing_code",
                  label: "Thiếu mã HR",
                  count: syncStats?.missingPublicNumber || undefined,
                },
                {
                  value: "unlabeled",
                  label: "Chưa gán nhãn",
                  count: syncStats?.missingCategory || undefined,
                },
              ] as {
                value: AdminCategoryFilter;
                label: string;
                count?: number;
              }[]
            ).map((pill) => {
              const active = categoryFilter === pill.value;
              const isWarn =
                pill.value === "missing_code" ||
                pill.value === "unlabeled" ||
                pill.value === "missing_lease_terms";
              return (
                <button
                  key={pill.value}
                  type="button"
                  onClick={() => handleCategoryFilterChange(pill.value)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                    active
                      ? isWarn
                        ? "border-amber-600 bg-amber-600 text-white"
                        : "border-stone-900 bg-stone-900 text-white"
                      : isWarn
                        ? "border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100"
                        : "border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50"
                  }`}
                >
                  <span>{pill.label}</span>
                  {typeof pill.count === "number" && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[11px] font-bold tabular-nums ${
                        active
                          ? "bg-white/20 text-white"
                          : isWarn
                            ? "bg-amber-200/70 text-amber-900"
                            : "bg-stone-100 text-stone-700"
                      }`}
                    >
                      {pill.count.toLocaleString("vi-VN")}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Bộ lọc nhanh theo trạng thái phòng (Còn trống / Cần xác nhận / Tạm hết) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  value: "all" as const,
                  label: "Tất cả trạng thái",
                  dotClass: "",
                },
                {
                  value: "available" as const,
                  label: "Đang trống",
                  dotClass: "bg-emerald-500",
                },
                {
                  value: "unconfirmed" as const,
                  label: "Cần xác nhận",
                  dotClass: "bg-amber-500",
                },
                {
                  value: "rented" as const,
                  label: "Tạm hết",
                  dotClass: "bg-stone-400",
                },
              ] as const
            ).map((opt) => {
              const active = availabilityFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleAvailabilityFilterChange(opt.value)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                    active
                      ? opt.value === "available"
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : opt.value === "unconfirmed"
                          ? "border-amber-600 bg-amber-600 text-white"
                          : "border-stone-900 bg-stone-900 text-white"
                      : "border-stone-200 bg-white text-stone-600 hover:border-stone-300 hover:bg-stone-50"
                  }`}
                >
                  {opt.dotClass && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        active ? "bg-white" : opt.dotClass
                      }`}
                    />
                  )}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* Thanh tóm tắt số lượng khi đang lọc hạng mục, quận, trạng thái hoặc tìm kiếm */}
          {(categoryFilter !== "all" ||
            districtFilter !== "all" ||
            availabilityFilter !== "all" ||
            roomTypeFilter !== "all" ||
            appliedQuery) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200/80 bg-stone-50/80 px-3 py-2 text-xs text-stone-700">
              <div className="flex flex-wrap items-center gap-1.5">
                {appliedQuery && (
                  <span>
                    Từ khóa:{" "}
                    <strong className="text-stone-950">&ldquo;{appliedQuery}&rdquo;</strong>
                  </span>
                )}
                {categoryFilter !== "all" && (
                  <span>
                    {appliedQuery && <span className="text-stone-400 mr-1.5">·</span>}
                    Hạng mục:{" "}
                    <strong className="text-stone-950">
                      {APARTMENT_CATEGORIES.find((c) => c.value === categoryFilter)
                        ?.label ||
                        (categoryFilter === "missing_code"
                          ? "Thiếu mã HR"
                          : categoryFilter === "unlabeled"
                            ? "Chưa gán nhãn"
                            : "Thiếu chi phí")}
                    </strong>
                  </span>
                )}
                {districtFilter !== "all" && (
                  <span>
                    <span className="text-stone-400 mr-1.5">·</span>
                    Quận: <strong className="text-stone-950">{districtFilter}</strong>
                  </span>
                )}
                {availabilityFilter !== "all" && (
                  <span>
                    <span className="text-stone-400 mr-1.5">·</span>
                    Trạng thái:{" "}
                    <strong className="text-stone-950">
                      {availabilityFilter === "available"
                        ? "Đang trống"
                        : availabilityFilter === "unconfirmed"
                          ? "Cần xác nhận"
                          : "Tạm hết"}
                    </strong>
                  </span>
                )}
                {roomTypeFilter !== "all" && (
                  <span>
                    <span className="text-stone-400 mr-1.5">·</span>
                    Loại phòng:{" "}
                    <strong className="text-stone-950">
                      {ROOM_TYPES.find((r) => r.value === roomTypeFilter)?.label ||
                        roomTypeFilter}
                    </strong>
                  </span>
                )}
                <span className="text-stone-400">·</span>
                <span>
                  Tìm thấy{" "}
                  <strong className="text-amber-700 tabular-nums">
                    {loading ? "..." : listTotal.toLocaleString("vi-VN")}
                  </strong>{" "}
                  căn hộ
                </span>
              </div>
              <div className="flex items-center gap-2">
                {appliedQuery && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="font-semibold text-stone-600 underline-offset-2 hover:text-stone-950 hover:underline"
                  >
                    Xóa từ khóa
                  </button>
                )}
                {(categoryFilter !== "all" ||
                  districtFilter !== "all" ||
                  availabilityFilter !== "all" ||
                  roomTypeFilter !== "all") && (
                  <button
                    type="button"
                    onClick={handleResetAllFilters}
                    className="font-semibold text-stone-600 underline-offset-2 hover:text-stone-950 hover:underline"
                  >
                    Xóa tất cả bộ lọc
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Thanh thao tác hàng loạt khi có căn được chọn */}
          {selectedCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#cda533]/40 bg-[#faf7f0] px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-stone-700">
                  Đã chọn{" "}
                  <strong className="text-stone-950">{selectedCount}</strong>{" "}
                  căn
                </span>
                <button
                  type="button"
                  onClick={clearSelection}
                  disabled={isPending || !!bulkCategoryRunning}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-stone-500 hover:bg-white hover:text-stone-900"
                >
                  <X className="h-3.5 w-3.5" /> Bỏ chọn
                </button>

                <span className="hidden h-4 w-px bg-stone-300 sm:inline-block" />

                <span className="text-xs font-semibold text-stone-500">
                  Gán nhanh:
                </span>
                {APARTMENT_CATEGORIES.map((cat) => (
                  <button
                    key={cat.value}
                    type="button"
                    disabled={!!bulkCategoryRunning || isPending}
                    onClick={() => void handleBulkCategory(cat.value)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-800 transition-colors hover:border-[#cda533] hover:bg-amber-50 disabled:opacity-50"
                  >
                    {bulkCategoryRunning === cat.value && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    {cat.shortLabel}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setBulkAction("unconfirmed")}
                  disabled={isPending || !!bulkCategoryRunning}
                  className="h-8 border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-xs font-bold"
                >
                  Cần xác nhận
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setBulkAction("rented")}
                  disabled={isPending || !!bulkCategoryRunning}
                  className="h-8 border-stone-300 bg-stone-100 text-stone-800 hover:bg-stone-200 text-xs font-bold"
                >
                  Tạm hết
                </Button>

                <Button
                  type="button"
                  size="sm"
                  onClick={() => setBulkAction("push")}
                  disabled={isPending || !!bulkCategoryRunning}
                  className={
                    activeTab === "push_requests"
                      ? "h-8 bg-green-600 hover:bg-green-700 text-white text-xs font-bold"
                      : "h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                  }
                >
                  {isPending ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : activeTab === "push_requests" ? (
                    <CheckCircle className="mr-1.5 h-3.5 w-3.5" />
                  ) : (
                    <ArrowUpCircle className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  {activeTab === "push_requests" ? "Duyệt & Đẩy" : "Đẩy nhanh"}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* LƯỚI CARD CÓ ẢNH BÌA (THAY THẾ HOÀN TOÀN DẠNG BẢNG) */}
        <TooltipProvider>
          {currentApartments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-stone-200 bg-stone-50/70 py-14 text-center text-sm text-stone-500">
              {activeTab === "push_requests"
                ? "Không có yêu cầu nào đang chờ."
                : "Không tìm thấy căn hộ nào khớp bộ lọc hiện tại."}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {currentApartments.map((apt, index) => {
                const isSelected = selectedIds.has(apt.id);
                const coverUrl =
                  Array.isArray(apt.imageUrls) && apt.imageUrls.length > 0
                    ? apt.imageUrls[0]
                    : null;
                const photoCount = Array.isArray(apt.imageUrls)
                  ? apt.imageUrls.length
                  : 0;
                const hasPublicCode =
                  typeof apt.publicNumber === "number" &&
                  Number.isSafeInteger(apt.publicNumber) &&
                  apt.publicNumber > 0;
                const publicCode = hasPublicCode
                  ? `HR-${String(apt.publicNumber).padStart(6, "0")}`
                  : null;
                const roomLabel =
                  ROOM_TYPES.find((r) => r.value === apt.roomType)?.label ||
                  apt.roomType ||
                  "";
                const updatedSource = timestampSeconds(apt.updatedAt)
                  ? apt.updatedAt
                  : apt.createdAt;
                const updatedExactDate = formatDate(updatedSource);
                const updatedRelative = formatRelativeTime(updatedSource);
                const updatedLabel =
                  updatedRelative !== "N/A" ? updatedRelative : updatedExactDate;
                const isExplicitCategory = Boolean(
                  apt.category &&
                    APARTMENT_CATEGORIES.some((c) => c.value === apt.category),
                );
                const needsLeaseTerms = isMissingLeaseTerms(apt);

                return (
                  <Card
                    key={apt.id}
                    className={`group overflow-hidden rounded-2xl border transition-all ${
                      isSelected
                        ? "border-[#cda533] bg-[#fffdf7] ring-1 ring-[#cda533]/40 shadow-sm"
                        : "border-stone-200/90 bg-white hover:border-stone-300 hover:shadow-md"
                    }`}
                  >
                    <CardContent className="flex flex-col sm:flex-row p-0">
                      {/* ẢNH BÌA: BẤM VÀO MỞ TRANG CHỈNH SỬA */}
                      <div className="relative h-48 w-full shrink-0 overflow-hidden bg-stone-100 sm:h-auto sm:w-44 md:w-48">
                        <Link
                          href={`/${ADMIN_PATH}/apartments/${apt.id}/edit`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block h-full w-full"
                          title="Bấm để mở trang chỉnh sửa căn hộ"
                        >
                          {coverUrl ? (
                            <Image
                              src={coverUrl}
                              alt={apt.address || apt.title || "Căn hộ"}
                              fill
                              sizes="(max-width: 640px) 100vw, 192px"
                              quality={50}
                              loading={index < 4 ? "eager" : "lazy"}
                              className="object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-stone-400">
                              <ImageIcon className="h-6 w-6" />
                              <span className="text-[11px]">Chưa có ảnh</span>
                            </div>
                          )}
                        </Link>

                        {/* Checkbox chọn nhanh trên góc ảnh */}
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute left-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-md bg-white/90 shadow-sm backdrop-blur-xs"
                        >
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelect(apt.id)}
                            aria-label={`Chọn căn hộ ${apt.sourceCode || apt.address}`}
                          />
                        </div>

                        {/* Số thứ tự + tổng số ảnh */}
                        <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums backdrop-blur-xs">
                          #{startIndex + index + 1}
                        </span>
                        {photoCount > 0 && (
                          <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
                            <ImageIcon className="h-2.5 w-2.5" />
                            {photoCount}
                          </span>
                        )}
                      </div>

                      {/* THÔNG TIN & THAO TÁC NHANH */}
                      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2.5 p-3.5">
                        <div className="space-y-1.5">
                          {/* Hàng 1: Địa chỉ + Giá */}
                          <div className="flex items-start justify-between gap-2">
                            <Link
                              href={`/${ADMIN_PATH}/apartments/${apt.id}/edit`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="line-clamp-1 text-sm font-bold text-stone-900 hover:text-[#9b8052] hover:underline"
                              title={apt.address || apt.title}
                            >
                              {apt.address || apt.title}
                            </Link>
                            <span className="shrink-0 text-sm font-bold text-emerald-700 whitespace-nowrap">
                              {apt.price} tr
                            </span>
                          </div>

                          {/* Hàng 2: Mã nội bộ · Mã HR khách · Thông số · Ngày */}
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded-md bg-stone-900 px-1.5 py-0.5 font-mono font-bold text-white">
                              {apt.sourceCode || "N/A"}
                            </span>
                            {publicCode ? (
                              <span className="rounded-md bg-stone-100 px-1.5 py-0.5 font-mono font-semibold text-stone-700">
                                {publicCode}
                              </span>
                            ) : (
                              <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800">
                                Thiếu mã HR
                              </span>
                            )}
                            {(roomLabel || apt.area) && (
                              <span className="text-stone-500">
                                {roomLabel}
                                {roomLabel && apt.area ? " · " : ""}
                                {apt.area ? `${apt.area}m²` : ""}
                              </span>
                            )}
                            {updatedLabel && (
                              <span
                                className="ml-auto text-stone-400 tabular-nums"
                                title={
                                  updatedExactDate
                                    ? `Cập nhật: ${updatedExactDate}`
                                    : undefined
                                }
                              >
                                {updatedLabel}
                              </span>
                            )}
                          </div>

                          {/* Hàng 3: Trạng thái (menu chọn nhanh 3 trạng thái) + SĐT copy + Push request */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {(() => {
                              const availability = getApartmentAvailabilityStatus(apt);
                              const pillStyle =
                                availability.state === "rented"
                                  ? availability.isFutureExpected
                                    ? "border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100"
                                    : "border-stone-200 bg-stone-100 text-stone-600 hover:bg-stone-200"
                                  : availability.state === "unconfirmed"
                                    ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100";
                              const dotStyle =
                                availability.state === "rented"
                                  ? availability.isFutureExpected
                                    ? "bg-sky-500"
                                    : "bg-stone-400"
                                  : availability.state === "unconfirmed"
                                    ? "bg-amber-500"
                                    : "bg-emerald-500";
                              const displayLabel =
                                availability.state === "rented"
                                  ? availability.isFutureExpected
                                    ? availability.shortLabel
                                    : "Tạm hết"
                                  : availability.state === "unconfirmed"
                                    ? "Cần xác nhận"
                                    : "Đang trống";
                              const checkedHint = availability.checkedDate
                                ? ` · Xác minh: ${availability.checkedDate}`
                                : "";
                              return (
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      type="button"
                                      disabled={isPending}
                                      title={`Bấm để đổi trạng thái (tự chuyển Cần xác nhận sau 20 ngày${checkedHint})`}
                                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${pillStyle}`}
                                    >
                                      <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} />
                                      {displayLabel}
                                      <ChevronDown className="h-3 w-3 opacity-70" />
                                    </button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent
                                    align="start"
                                    className="z-[100] w-60 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl"
                                  >
                                    <DropdownMenuItem
                                      onClick={() => void handleChangeStatus(apt, "available")}
                                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer hover:bg-stone-100 focus:bg-stone-100"
                                    >
                                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                                      <span className="flex-1 whitespace-nowrap">Đang trống (làm mới 20 ngày)</span>
                                      {availability.state === "available" && (
                                        <span className="text-emerald-600 font-bold">✓</span>
                                      )}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => void handleChangeStatus(apt, "unconfirmed")}
                                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer hover:bg-stone-100 focus:bg-stone-100"
                                    >
                                      <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
                                      <span className="flex-1 whitespace-nowrap">Cần xác nhận</span>
                                      {availability.state === "unconfirmed" && (
                                        <span className="text-amber-600 font-bold">✓</span>
                                      )}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => void handleChangeStatus(apt, "rented")}
                                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium cursor-pointer hover:bg-stone-100 focus:bg-stone-100"
                                    >
                                      <span className="h-2 w-2 shrink-0 rounded-full bg-stone-400" />
                                      <span className="flex-1 whitespace-nowrap">Tạm hết (hạn 20 ngày)</span>
                                      {availability.state === "rented" && (
                                        <span className="text-stone-600 font-bold">✓</span>
                                      )}
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              );
                            })()}

                            <ExpectedDatePill
                              value={apt.expectedAvailableDate}
                              disabled={isPending}
                              onChange={(next) =>
                                handleChangeExpectedAvailableDate(apt, next)
                              }
                            />

                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => void handleToggleFeatured(apt)}
                              title={
                                apt.isFeatured
                                  ? "Đang hiển thị ở Căn hộ nổi bật trang chủ (bấm để gỡ)"
                                  : "Đặt làm Căn hộ nổi bật trên trang chủ"
                              }
                              className={`inline-flex min-h-[30px] sm:min-h-[26px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-semibold transition-colors ${
                                apt.isFeatured
                                  ? "border-amber-300 bg-amber-50 text-amber-800 shadow-[0_1px_2px_rgba(245,158,11,0.12)]"
                                  : "border-stone-200 bg-white text-stone-500 hover:border-amber-300 hover:bg-amber-50/50 hover:text-amber-700"
                              }`}
                            >
                              <Star
                                className={`h-3 w-3 ${
                                  apt.isFeatured
                                    ? "fill-amber-500 text-amber-500"
                                    : "text-stone-400"
                                }`}
                              />
                              <span>{apt.isFeatured ? "Nổi bật" : "Đặt nổi bật"}</span>
                            </button>

                            {apt.landlordPhoneNumber && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopy(apt.landlordPhoneNumber)
                                }
                                title="Sao chép SĐT hiển thị"
                                className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-700 transition-colors hover:border-stone-300 hover:bg-stone-100"
                              >
                                <span>{apt.landlordPhoneNumber}</span>
                                <ClipboardCopy className="h-3 w-3 text-stone-400" />
                              </button>
                            )}

                            {apt.isPushRequested && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 animate-pulse">
                                🔥 Xin đẩy top
                              </span>
                            )}

                            {needsLeaseTerms && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-700">
                                Thiếu chi phí
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Hàng 4: Gán nhãn hạng mục nhanh 1-click + Nút hành động */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-2.5">
                          <div className="flex flex-wrap items-center gap-1">
                            {APARTMENT_CATEGORIES.map((cat) => {
                              const active =
                                isExplicitCategory && apt.category === cat.value;
                              return (
                                <button
                                  key={cat.value}
                                  type="button"
                                  disabled={savingCategoryId === apt.id}
                                  onClick={() =>
                                    void handleQuickCategory(apt, cat.value)
                                  }
                                  className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-all disabled:opacity-50 ${
                                    active
                                      ? "border-[#cda533] bg-[#faf5e4] text-stone-900"
                                      : "border-stone-200/80 bg-white text-stone-500 hover:border-stone-300 hover:text-stone-800"
                                  }`}
                                >
                                  {cat.shortLabel}
                                </button>
                              );
                            })}
                            {!isExplicitCategory && (
                              <span className="text-[10px] font-semibold text-amber-700 pl-0.5">
                                (chưa gán)
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            {activeTab === "push_requests" ? (
                              <Button
                                size="sm"
                                onClick={() => handleAcceptPush(apt.id)}
                                disabled={isPending}
                                className="h-7 rounded-lg bg-green-600 px-2.5 text-[11px] font-bold text-white hover:bg-green-700"
                              >
                                <CheckCircle className="mr-1 h-3.5 w-3.5" />
                                Duyệt &amp; Đẩy
                              </Button>
                            ) : (
                              <>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={() => handlePushClick(apt.id)}
                                      disabled={isPending}
                                      className="h-7 w-7 text-blue-600 hover:bg-blue-50 hover:text-blue-700"
                                    >
                                      <ArrowUpCircle className="h-4 w-4" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-white z-[100] border shadow-md">
                                    <p>Đẩy lên đầu &amp; đặt Đang trống</p>
                                  </TooltipContent>
                                </Tooltip>

                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      asChild
                                      className="h-7 w-7 text-stone-600 hover:bg-stone-100"
                                    >
                                      <Link
                                        href={`/apartments/${apt.id}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        <ExternalLink className="h-3.5 w-3.5" />
                                      </Link>
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-white z-[100] border shadow-md">
                                    <p>Xem trên web</p>
                                  </TooltipContent>
                                </Tooltip>

                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      asChild
                                      className="h-7 w-7 text-stone-600 hover:bg-stone-100"
                                    >
                                      <Link
                                        href={`/${ADMIN_PATH}/apartments/${apt.id}/edit`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </Link>
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-white z-[100] border shadow-md">
                                    <p>Chỉnh sửa</p>
                                  </TooltipContent>
                                </Tooltip>

                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      onClick={() => handleDeleteClick(apt.id)}
                                      className="h-7 w-7 text-destructive hover:bg-red-50 hover:text-destructive"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-white z-[100] border shadow-md">
                                    <p>Xóa</p>
                                  </TooltipContent>
                                </Tooltip>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TooltipProvider>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-6 pb-2 border-t border-gray-100 mt-4">
          <span className="text-sm text-gray-500">
            Hiển thị {listTotal === 0 ? 0 : startIndex + 1} -{" "}
            {Math.min(startIndex + currentApartments.length, listTotal)} /{" "}
            {listTotal}
          </span>
          <div className="flex items-center space-x-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handlePageChange(effectivePage - 1)}
              disabled={effectivePage <= 1 || isPending}
            >
              <ChevronLeft className="h-4 w-4 mr-1" /> Trước
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handlePageChange(effectivePage + 1)}
              disabled={effectivePage >= totalPages || isPending}
            >
              Sau <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>
      )}

      <AlertDialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <AlertDialogContent className="bg-white z-[100] shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Bạn có chắc chắn xóa?</AlertDialogTitle>
            <AlertDialogDescription>
              Hành động này không thể hoàn tác. Mỗi tài khoản chỉ được xóa tối đa
              10 căn hộ trong 1 giờ.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={isPending}
              className="bg-red-600 hover:bg-red-700 text-white border-none"
            >
              {isPending ? "Đang xóa..." : "Xóa ngay"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AdminDataToolsModal
        open={dataToolsOpen}
        onOpenChange={setDataToolsOpen}
        initialTab={dataToolsTab}
        onDataChanged={refetchCurrent}
      />

      <Dialog open={syncDialogOpen} onOpenChange={setSyncDialogOpen}>
        <DialogContent className="sm:max-w-[540px] bg-white z-[100] shadow-2xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold text-stone-900">
              <Hash className="h-5 w-5 text-[#cda533]" />
              Công cụ đồng bộ dữ liệu căn hộ cũ
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-stone-500">
              Tự động nhận diện và xử lý các căn hộ cũ chưa có mã{" "}
              <code className="font-semibold text-stone-700">HR-...</code>, chưa gán hạng mục{" "}
              <strong>CHDV</strong>, hoặc chưa đủ chi phí/cột mạng riêng (tự tách Wifi sang cột{" "}
              <em>Mạng / Wifi</em>; không ghi Nước/Dịch vụ/Wifi → <em>Đã bao gồm trong giá thuê</em>; có Dịch vụ nhưng không ghi Wifi → <em>Đã bao gồm trong phí dịch vụ</em>; mặc định cọc <em>1 tháng tiền nhà</em>, HĐ <em>1 năm</em>).
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 pt-1">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-center">
                <p className="text-[11px] font-medium text-stone-500">
                  Thiếu mã HR
                </p>
                <p className="mt-1 text-xl font-bold text-amber-700">
                  {syncStatsLoading
                    ? "..."
                    : (syncStats?.missingPublicNumber ?? "--")}
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-center">
                <p className="text-[11px] font-medium text-stone-500">
                  Chưa gán nhãn
                </p>
                <p className="mt-1 text-xl font-bold text-blue-700">
                  {syncStatsLoading
                    ? "..."
                    : (syncStats?.missingCategory ?? "--")}
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-center">
                <p className="text-[11px] font-medium text-stone-500">
                  Thiếu chi phí
                </p>
                <p className="mt-1 text-xl font-bold text-emerald-700">
                  {syncStatsLoading
                    ? "..."
                    : (syncStats?.missingLeaseTerms ?? "--")}
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-center">
                <p className="text-[11px] font-medium text-stone-500">
                  Mã gần nhất
                </p>
                <p className="mt-1 text-xs font-bold text-stone-900 pt-1.5">
                  {syncStatsLoading
                    ? "..."
                    : syncStats?.lastPublicNumber
                      ? `HR-${String(syncStats.lastPublicNumber).padStart(6, "0")}`
                      : "Chưa có"}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Button
                type="button"
                onClick={() => handleRunLegacySync("publicNumber")}
                disabled={
                  !!syncRunningMode ||
                  syncStatsLoading ||
                  (syncStats?.missingPublicNumber ?? 0) === 0
                }
                className="w-full justify-between rounded-xl bg-stone-900 hover:bg-stone-800 text-white h-11"
              >
                <span className="flex items-center gap-2">
                  {syncRunningMode === "publicNumber" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Hash className="h-4 w-4 text-[#cda533]" />
                  )}
                  Cấp mã HR tự động cho căn thiếu mã
                </span>
                <span className="text-xs opacity-80">
                  {syncStats?.missingPublicNumber ?? 0} căn
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => handleRunLegacySync("category")}
                disabled={
                  !!syncRunningMode ||
                  syncStatsLoading ||
                  (syncStats?.missingCategory ?? 0) === 0
                }
                className="w-full justify-between rounded-xl border-stone-200 h-11"
              >
                <span className="flex items-center gap-2">
                  {syncRunningMode === "category" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Tags className="h-4 w-4 text-blue-600" />
                  )}
                  Gán nhãn Căn hộ dịch vụ (CHDV) cho căn cũ
                </span>
                <span className="text-xs text-stone-500">
                  {syncStats?.missingCategory ?? 0} căn
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => handleRunLegacySync("leaseTerms")}
                disabled={
                  !!syncRunningMode ||
                  syncStatsLoading ||
                  (syncStats?.missingLeaseTerms ?? 0) === 0
                }
                className="w-full justify-between rounded-xl border-emerald-200 bg-emerald-50/40 text-emerald-950 hover:bg-emerald-50 h-11"
              >
                <span className="flex items-center gap-2">
                  {syncRunningMode === "leaseTerms" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ReceiptText className="h-4 w-4 text-emerald-700" />
                  )}
                  Tự đọc &amp; điền chi phí (tách Wifi, tự gán mặc định)
                </span>
                <span className="text-xs text-emerald-700 font-semibold">
                  {syncStats?.missingLeaseTerms ?? 0} căn
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => handleRunLegacySync("all")}
                disabled={
                  !!syncRunningMode ||
                  syncStatsLoading ||
                  ((syncStats?.missingPublicNumber ?? 0) === 0 &&
                    (syncStats?.missingCategory ?? 0) === 0 &&
                    (syncStats?.missingLeaseTerms ?? 0) === 0)
                }
                className="w-full rounded-xl border-[#cda533] bg-[#faf7f0] text-stone-900 hover:bg-[#f3ecd8] font-semibold h-11"
              >
                {syncRunningMode === "all" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCcw className="mr-2 h-4 w-4 text-[#9b8052]" />
                )}
                Đồng bộ tất cả (Mã HR + CHDV + Chi phí)
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={bulkDialogOpen}
        onOpenChange={(open) => {
          if (!open) setBulkAction(null);
        }}
      >
        <AlertDialogContent className="bg-white z-[100] shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {bulkAction === "unconfirmed"
                ? `Gắn nhãn Cần xác nhận cho ${selectedCount} căn hộ?`
                : bulkAction === "rented"
                  ? `Chuyển ${selectedCount} căn hộ sang Tạm hết?`
                  : bulkAction === "available"
                    ? `Chuyển ${selectedCount} căn hộ sang Còn trống?`
                    : activeTab === "push_requests"
                      ? `Duyệt và đẩy ${selectedCount} căn hộ?`
                      : `Đẩy nhanh ${selectedCount} căn hộ?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {bulkAction === "unconfirmed"
                ? "Các căn đã chọn sẽ được gắn nhãn Cần xác nhận còn trống trên website và gửi nhắc đồng bộ sang website đối tác."
                : bulkAction === "rented"
                  ? "Các căn đã chọn sẽ được chuyển sang trạng thái Tạm hết (Đã thuê) và gửi nhắc đồng bộ sang website đối tác."
                  : bulkAction === "available"
                    ? "Các căn đã chọn sẽ được chuyển sang trạng thái Còn trống (làm mới hạn 30 ngày) và gửi nhắc đồng bộ sang website đối tác."
                    : activeTab === "push_requests"
                      ? "Các căn đã chọn sẽ được chấp nhận, đẩy lên đầu trang chủ, chuyển sang Còn trống và gửi nhắc đối tác."
                      : "Các căn đã chọn sẽ được đẩy lên đầu trang chủ, chuyển sang Còn trống và gửi nhắc đối tác."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Hủy</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBulkConfirm}
              disabled={isPending}
              className={
                bulkAction === "unconfirmed"
                  ? "bg-amber-600 hover:bg-amber-700 text-white border-none"
                  : bulkAction === "rented"
                    ? "bg-stone-800 hover:bg-stone-900 text-white border-none"
                    : activeTab === "push_requests"
                      ? "bg-green-600 hover:bg-green-700 text-white border-none"
                      : "bg-blue-600 hover:bg-blue-700 text-white border-none"
              }
            >
              {isPending
                ? "Đang xử lý..."
                : bulkAction === "unconfirmed"
                  ? "Xác nhận gắn nhãn"
                  : bulkAction === "rented"
                    ? "Chuyển Tạm hết"
                    : bulkAction === "available"
                      ? "Chuyển Còn trống"
                      : activeTab === "push_requests"
                        ? "Chấp nhận & Đẩy"
                        : "Đẩy nhanh"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
