"use client";
import { customerAccessApi } from "@/lib/access-client";
import { watchDoc } from "@/lib/firestore-listener";

import { useEffect, useState, useMemo } from "react";
import { useAuth } from "@/context/auth-context";
import { db } from "@/firebase";
import {
  doc,
  deleteDoc,
  getDoc,
} from "firebase/firestore";
import { useToast } from "@/hooks/use-toast";
import { formatViewingPhone, localViewingNow, validateViewingSlots, viewingPreferencesLabel, type ViewingPreferences } from "@/lib/viewing-booking";
import { resolveBookingApartmentHref } from "@/lib/site";
import {
  inferDealLeadSource,
  type DealAttributionLike,
  type DealRecord,
} from "@/lib/deals";
import { ListingReference } from "@/components/listing-reference";
import DealFormDialog from "@/components/admin/deal-form-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertTriangle,
  BellRing,
  Loader2,
  ExternalLink,
  CalendarDays,
  Edit3,
  MessageSquareText,
  PlusCircle,
  User as UserIcon,
  ShieldCheck,
  Contact,
  Search,
  ChevronLeft,
  ChevronRight,
  FileText,
  Filter,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";

// ĐÃ IMPORT CÁC COMPONENT ĐƯỢC TÁCH RA TỪ THƯ MỤC CHỨA MODAL
import { AddBookingModal } from "@/app/(vi)/[adminPath]/bookings/add-bookings-modal";
import {
  CancelConfirmModal,
  DeleteConfirmModal,
  NoteModal,
  DetailsModal,
} from "@/app/(vi)/[adminPath]/bookings/booking-modals";

const removeVietnameseTones = (str?: string) => {
  if (!str) return "";
  return str
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
};

interface AssigneeOption {
  uid: string;
  displayName: string;
  email: string;
  role?: string;
}

const assigneeRoleTag = (role?: string) =>
  role === "agent" ? "CTV dẫn khách" : role === "director" ? "Giám đốc" : "Admin";

interface AdminBooking {
  id: string;
  collection?: string;
  type: "ctv" | "user" | "external" | "guest";
  apartmentId?: string;
  apartmentCode?: string;
  apartmentPublicNumber?: number;
  apartmentLink?: string;
  clientName?: string;
  clientPhone?: string;
  consultationPrice?: string;
  ctvId?: string;
  ctvName?: string;
  ctvPhone?: string;
  name?: string;
  phone?: string;
  userId?: string;
  budget?: string;
  dateTime?: string;
  confirmedDateTime?: string;
  confirmedMode?: "in_person" | "video";
  viewingPreferences?: ViewingPreferences;
  commissionSnapshot?: string;
  notes?: string;
  adminNotes?: string;
  status: string;
  isExternal?: boolean;
  createdByAdminId?: string;
  ownerAdminId?: string;
  canManage?: boolean;
  canDelete?: boolean;
  assignedAdminId?: string | null;
  assignedAdminName?: string;
  assignmentVersion?: string;
  confirmedByName?: string;
  isAssignedToMe?: boolean;
  reminderCount?: number;
  lastRemindedAt?: { toDate?: () => Date; seconds?: number } | string | number | null;
  lastRemindedByName?: string;
  lastReminderNote?: string;
  createdAt?: { toDate?: () => Date; seconds?: number } | string | number | null;
  updatedAt?: { toDate?: () => Date; seconds?: number } | string | number | null;
  attribution?: DealAttributionLike;
}

const REMINDER_PRESETS = [
  "Vui lòng liên hệ khách và xác nhận giờ xem nhà ngay hôm nay.",
  "Lịch hẹn đã đến/quá giờ, vui lòng cập nhật kết quả dẫn khách.",
  "Khách đang chờ phản hồi gấp, vui lòng gọi lại và báo tiến độ.",
];

function toEpochSeconds(
  value:
    | { toDate?: () => Date; seconds?: number }
    | string
    | number
    | null
    | undefined,
): number {
  if (!value) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms / 1000 : 0;
  }
  if (typeof value.seconds === "number") return value.seconds;
  if (typeof value.toDate === "function") return value.toDate().getTime() / 1000;
  return 0;
}

export default function AdminBookingsPage() {
  const { user, userData, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const [ctvBookings, setCtvBookings] = useState<AdminBooking[]>([]);
  const [userBookings, setUserBookings] = useState<AdminBooking[]>([]);
  const [guestBookings, setGuestBookings] = useState<AdminBooking[]>([]);
  const [assignees, setAssignees] = useState<AssigneeOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [assignmentFilter, setAssignmentFilter] = useState('all');
  const [assigneeFilterUid, setAssigneeFilterUid] = useState('');
  const [alsoAssignCustomer, setAlsoAssignCustomer] = useState(true);
  const [assigningKey, setAssigningKey] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [bulkTargetUid, setBulkTargetUid] = useState('');
  const [isBulkAssigning, setIsBulkAssigning] = useState(false);

  const [activeTab, setActiveTab] = useState<
    "all" | "ctv" | "user" | "external" | "guest"
  >("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
  const [dateFilterType, setDateFilterType] = useState<
    "all" | "today" | "week" | "month" | "custom"
  >("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "pending" | "approved" | "confirmed" | "contacted" | "failed"
  >("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // STATE QUẢN LÝ MODALS (Đã gọn gàng hơn rất nhiều)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<AdminBooking | null>(
    null,
  );
  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [confirmBooking, setConfirmBooking] = useState<AdminBooking | null>(null);
  const [confirmDate, setConfirmDate] = useState("");
  const [confirmTime, setConfirmTime] = useState("");
  const [confirmMode, setConfirmMode] = useState<"in_person" | "video">("in_person");
  const [isConfirming, setIsConfirming] = useState(false);
  const [remindBooking, setRemindBooking] = useState<AdminBooking | null>(null);
  const [remindMessage, setRemindMessage] = useState("");
  const [remindUrgent, setRemindUrgent] = useState(false);
  const [isReminding, setIsReminding] = useState(false);
  const [dealDialogOpen, setDealDialogOpen] = useState(false);
  const [dealInitialDraft, setDealInitialDraft] =
    useState<Partial<DealRecord> | null>(null);
  const [preparingDealKey, setPreparingDealKey] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const assigneeParam = params.get("assignee");
    const filterParam = params.get("filter");
    if (assigneeParam) {
      setAssigneeFilterUid(assigneeParam);
      setAssignmentFilter("all");
    } else if (filterParam === "followup") {
      setAssignmentFilter("followup");
    } else if (filterParam === "unassigned") {
      setAssignmentFilter("unassigned");
    }
  }, []);
  const [cancelConfirm, setCancelConfirm] = useState<{
    isOpen: boolean;
    booking: AdminBooking | null;
  }>({ isOpen: false, booking: null });
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    booking: AdminBooking | null;
  }>({ isOpen: false, booking: null });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearchTerm(searchTerm), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    if (authLoading || !user || !userData) return;
    let cancelled = false, running = false, queued = false, revision = 0;
    setCtvBookings([]); setUserBookings([]); setGuestBookings([]); setLoading(true);
    const refresh = async (invalidate = false) => {
      if (invalidate) { revision++; setCtvBookings([]); setUserBookings([]); setGuestBookings([]); setSelectedBooking(null); }
      if (running) { queued = true; return; }
      running = true; const current = revision;
      try {
        const result = await customerAccessApi('bookings');
        if (cancelled || current !== revision) return;
        const rows = result.rows as AdminBooking[];
        setCtvBookings(rows.filter(b => b.type === 'ctv'));
        setUserBookings(rows.filter(b => b.type === 'user' || b.type === 'external'));
        setGuestBookings(rows.filter(b => b.type === 'guest'));
        if (Array.isArray(result.admins)) setAssignees(result.admins as AssigneeOption[]);
        setSelectedBooking(previous => previous ? rows.find(b => b.id === previous.id && b.type === previous.type) || null : null);
      } catch { if (!cancelled) { setCtvBookings([]); setUserBookings([]); setGuestBookings([]); setSelectedBooking(null); toast({ variant: 'destructive', title: 'Không thể tải lịch hẹn' }); } }
      finally { running = false; if (!cancelled) { setLoading(false); if (queued) { queued = false; void refresh(); } } }
    };
    void refresh();
    let lastFocusRefreshAt = Date.now();
    const unsubscribe = watchDoc(doc(db, 'customerAccessState', 'records'), () => { void refresh(true); }, () => { revision++; setCtvBookings([]); setUserBookings([]); setGuestBookings([]); setSelectedBooking(null); });
    const onFocus = () => {
      if (document.hidden || Date.now() - lastFocusRefreshAt < 120_000) return;
      lastFocusRefreshAt = Date.now();
      void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => { cancelled = true; unsubscribe(); window.removeEventListener('focus', onFocus); };
  }, [user?.uid, userData?.role, authLoading, toast, refreshTick]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    activeTab,
    debouncedSearchTerm,
    dateFilterType,
    startDate,
    endDate,
    statusFilter,
    assignmentFilter,
    assigneeFilterUid,
  ]);

  const allBookings = useMemo(
    () => [...ctvBookings, ...userBookings, ...guestBookings],
    [ctvBookings, userBookings, guestBookings],
  );

  const isBookingClosed = (b: AdminBooking) =>
    b.status === "contacted" || b.status === "failed";

  const bookingRowKey = (b: AdminBooking) =>
    `${b.collection || getCollectionNameByType(b.type)}/${b.id}`;

  const sortedAssignees = useMemo(() => {
    const activeCount = new Map<string, number>();
    for (const b of allBookings) {
      if (b.assignedAdminId && !isBookingClosed(b)) {
        activeCount.set(b.assignedAdminId, (activeCount.get(b.assignedAdminId) || 0) + 1);
      }
    }
    return [...assignees]
      .map((a) => ({ ...a, activeCount: activeCount.get(a.uid) || 0 }))
      .sort(
        (a, b) =>
          (a.role === "agent" ? 0 : 1) - (b.role === "agent" ? 0 : 1) ||
          a.activeCount - b.activeCount ||
          a.displayName.localeCompare(b.displayName, "vi"),
      );
  }, [assignees, allBookings]);

  const todayIso = useMemo(() => localViewingNow().slice(0, 10), []);

  const isBookingOverdue = (b: AdminBooking) => {
    if (isBookingClosed(b)) return false;
    const raw = (b.confirmedDateTime || b.dateTime || "").slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(raw) && raw < todayIso;
  };

  const needsFollowUp = (b: AdminBooking) =>
    !isBookingClosed(b) &&
    !!b.assignedAdminId &&
    (["pending", "approved"].includes(b.status) || isBookingOverdue(b));

  const openUnassignedCount = useMemo(
    () => allBookings.filter((b) => !b.assignedAdminId && !isBookingClosed(b)).length,
    [allBookings],
  );
  const openCtvUnassignedCount = useMemo(
    () =>
      allBookings.filter(
        (b) => b.type === "ctv" && !b.assignedAdminId && !isBookingClosed(b),
      ).length,
    [allBookings],
  );
  const followUpCount = useMemo(
    () => allBookings.filter((b) => needsFollowUp(b)).length,
    [allBookings, todayIso],
  );
  const myAssignedCount = useMemo(
    () => allBookings.filter((b) => b.isAssignedToMe && !isBookingClosed(b)).length,
    [allBookings],
  );

  const searchFilteredBookings = useMemo(() => {
    const combined = [...allBookings].sort(
      (a, b) => toEpochSeconds(b.createdAt) - toEpochSeconds(a.createdAt),
    );

    return combined.filter((b) => {
      if (activeTab !== "all" && b.type !== activeTab) return false;
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (assignmentFilter === 'mine' && !b.isAssignedToMe) return false;
      if (assignmentFilter === 'unassigned' && (b.assignedAdminId || isBookingClosed(b))) return false;
      if (assignmentFilter === 'followup' && !needsFollowUp(b)) return false;
      if (assigneeFilterUid && b.assignedAdminId !== assigneeFilterUid) return false;

      if (dateFilterType !== "all") {
        if (!b.dateTime) return false;
        const bDateStr = b.dateTime.split("T")[0];
        const bDate = new Date(bDateStr);
        const currentNow = new Date();

        if (dateFilterType === "today") {
          if (bDate.toDateString() !== currentNow.toDateString()) return false;
        } else if (dateFilterType === "week") {
          const startOfWeek = new Date(currentNow);
          startOfWeek.setDate(
            currentNow.getDate() -
              (currentNow.getDay() === 0 ? 6 : currentNow.getDay() - 1),
          );
          startOfWeek.setHours(0, 0, 0, 0);
          const endOfWeek = new Date(startOfWeek);
          endOfWeek.setDate(startOfWeek.getDate() + 6);
          endOfWeek.setHours(23, 59, 59, 999);
          if (bDate < startOfWeek || bDate > endOfWeek) return false;
        } else if (dateFilterType === "month") {
          if (
            bDate.getMonth() !== currentNow.getMonth() ||
            bDate.getFullYear() !== currentNow.getFullYear()
          )
            return false;
        } else if (dateFilterType === "custom") {
          if (startDate && new Date(bDateStr) < new Date(startDate))
            return false;
          if (endDate && new Date(bDateStr) > new Date(endDate)) return false;
        }
      }

      if (!debouncedSearchTerm) return true;
      const term = removeVietnameseTones(debouncedSearchTerm);
      const matchName =
        removeVietnameseTones(b.name).includes(term) ||
        removeVietnameseTones(b.clientName).includes(term);
      const matchPhone =
        (b.phone || "").includes(debouncedSearchTerm) ||
        (b.clientPhone || "").includes(debouncedSearchTerm);
      const matchCode = removeVietnameseTones(b.apartmentCode).includes(term);

      return matchName || matchPhone || matchCode;
    });
  }, [
    allBookings,
    activeTab,
    debouncedSearchTerm,
    dateFilterType,
    startDate,
    endDate,
    statusFilter,
    user?.uid,
    assignmentFilter,
    assigneeFilterUid,
  ]);

  const totalPages = Math.ceil(searchFilteredBookings.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const currentBookings = searchFilteredBookings.slice(
    startIndex,
    startIndex + itemsPerPage,
  );

  const patchBooking = (booking: AdminBooking, patch: Partial<AdminBooking> | null) => {
    const update = (previous: AdminBooking[]) => patch ? previous.map(row => row.id === booking.id ? { ...row, ...patch } : row)
      : previous.filter(row => row.id !== booking.id);
    if (booking.type === 'ctv') setCtvBookings(update);
    else if (booking.type === 'guest') setGuestBookings(update);
    else setUserBookings(update);
  };
  const getCollectionNameByType = (type: string) => {
    if (type === "ctv") return "ctv_bookings";
    if (type === "guest") return "guest_consultations";
    return "user_bookings";
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "pending":
        return "Chờ xác nhận";
      case "approved":
        return "Đã tiếp nhận";
      case "confirmed":
        return "Đã xác nhận";
      case "contacted":
        return "Đã dẫn khách";
      case "failed":
        return "Hủy / Từ chối";
      default:
        return status;
    }
  };

  const getBookingRecipientId = (booking: AdminBooking) =>
    booking.type === "ctv" ? booking.ctvId : booking.userId;

  const isAgent = userData?.role === "agent";
  const canAssignBookings = !isAgent && (userData?.role === "admin" || userData?.role === "director");

  const selectableCurrentBookings = useMemo(
    () => currentBookings.filter((b) => !isBookingClosed(b)),
    [currentBookings],
  );
  const allCurrentPageSelected =
    selectableCurrentBookings.length > 0 &&
    selectableCurrentBookings.every((b) => selectedKeys.includes(bookingRowKey(b)));

  const toggleSelectBooking = (booking: AdminBooking) => {
    const key = bookingRowKey(booking);
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const toggleSelectAllOnPage = () => {
    const keys = selectableCurrentBookings.map(bookingRowKey);
    if (allCurrentPageSelected) {
      setSelectedKeys((prev) => prev.filter((k) => !keys.includes(k)));
    } else {
      setSelectedKeys((prev) => [...new Set([...prev, ...keys])]);
    }
  };

  const handleInlineAssign = async (booking: AdminBooking, nextAdminUid: string) => {
    if (!canAssignBookings || isBookingClosed(booking)) return;
    const targetUid = nextAdminUid || null;
    if ((booking.assignedAdminId || null) === targetUid) return;
    const key = bookingRowKey(booking);
    const collection = booking.collection || getCollectionNameByType(booking.type);
    setAssigningKey(key);
    try {
      await customerAccessApi("assign-bookings", {
        adminUid: targetUid,
        bookings: [
          {
            collection,
            id: booking.id,
            expectedAdminUid: booking.assignedAdminId || null,
            expectedVersion: booking.assignmentVersion,
          },
        ],
        ...(targetUid ? { alsoAssignCustomer } : {}),
      });
      const assignee = targetUid ? assignees.find((a) => a.uid === targetUid) : null;
      patchBooking(booking, {
        assignedAdminId: targetUid,
        assignedAdminName: assignee?.displayName || "",
        isAssignedToMe: targetUid === user?.uid,
      });
      toast({
        title: targetUid ? "Đã phân công dẫn khách" : "Đã bỏ phân công lịch hẹn",
        description: targetUid
          ? `${assignee ? `[${assigneeRoleTag(assignee.role)}] ${assignee.displayName}` : "Nhân sự"} phụ trách lịch này${alsoAssignCustomer ? " (đồng bộ hồ sơ khách hàng)" : ""}.`
          : "Lịch đã chuyển về trạng thái chưa phân công.",
        className: "bg-green-50 text-green-900 border-green-200",
      });
      setRefreshTick((t) => t + 1);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Không thể phân công lịch hẹn",
        description: error instanceof Error ? error.message : "Vui lòng thử lại.",
      });
      setRefreshTick((t) => t + 1);
    } finally {
      setAssigningKey(null);
    }
  };

  const handleBulkAssign = async (targetUid: string | null) => {
    if (!canAssignBookings || selectedKeys.length === 0 || isBulkAssigning) return;
    const selectedBookings = allBookings.filter(
      (b) => selectedKeys.includes(bookingRowKey(b)) && !isBookingClosed(b),
    );
    if (selectedBookings.length === 0) {
      setSelectedKeys([]);
      return;
    }
    setIsBulkAssigning(true);
    try {
      let updated = 0;
      for (let i = 0; i < selectedBookings.length; i += 100) {
        const chunk = selectedBookings.slice(i, i + 100).map((b) => ({
          collection: b.collection || getCollectionNameByType(b.type),
          id: b.id,
          expectedAdminUid: b.assignedAdminId || null,
          expectedVersion: b.assignmentVersion,
        }));
        const res = await customerAccessApi("assign-bookings", {
          adminUid: targetUid,
          bookings: chunk,
          ...(targetUid ? { alsoAssignCustomer } : {}),
        });
        updated += Number(res.updatedCount || 0);
      }
      const assignee = targetUid ? assignees.find((a) => a.uid === targetUid) : null;
      toast({
        title: targetUid ? `Đã phân công ${updated} lịch dẫn khách` : `Đã bỏ phân công ${updated} lịch`,
        description: targetUid && assignee
          ? `Người phụ trách: [${assigneeRoleTag(assignee.role)}] ${assignee.displayName}${alsoAssignCustomer ? " · Đã đồng bộ hồ sơ khách" : ""}.`
          : undefined,
        className: "bg-green-50 text-green-900 border-green-200",
      });
      setSelectedKeys([]);
      setBulkTargetUid("");
      setRefreshTick((t) => t + 1);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Phân công hàng loạt chưa hoàn tất",
        description: error instanceof Error ? error.message : "Vui lòng tải lại và thử lại.",
      });
      setRefreshTick((t) => t + 1);
    } finally {
      setIsBulkAssigning(false);
    }
  };

  const openRemindModal = (booking: AdminBooking) => {
    setRemindBooking(booking);
    setRemindUrgent(isBookingOverdue(booking));
    setRemindMessage(
      isBookingOverdue(booking)
        ? REMINDER_PRESETS[1]
        : ["pending", "approved"].includes(booking.status)
          ? REMINDER_PRESETS[0]
          : "",
    );
  };

  const openCreateDealFromBooking = async (booking: AdminBooking) => {
    const col = booking.collection || getCollectionNameByType(booking.type);
    const key = `${col}/${booking.id}`;
    setPreparingDealKey(key);
    try {
      let attribution = booking.attribution;
      if (!attribution) {
        try {
          const bookingSnap = await getDoc(doc(db, col, booking.id));
          if (bookingSnap.exists()) {
            const rawAttr = bookingSnap.data()?.attribution as
              | DealAttributionLike
              | undefined;
            if (rawAttr) attribution = rawAttr;
          }
        } catch (err) {
          console.warn("Failed to read booking attribution:", err);
        }
      }

      let apartmentTitle = booking.apartmentCode || booking.apartmentId || "";
      let apartmentCode = booking.apartmentCode || "";
      let district = "";
      let monthlyRent = 0;

      if (booking.apartmentId) {
        try {
          const aptSnap = await getDoc(doc(db, "apartments", booking.apartmentId));
          if (aptSnap.exists()) {
            const apt = aptSnap.data() || {};
            if (typeof apt.title === "string" && apt.title.trim()) {
              apartmentTitle = apt.title.trim();
            }
            if (typeof apt.district === "string" && apt.district.trim()) {
              district = apt.district.trim();
            }
            if (typeof apt.sourceCode === "string" && apt.sourceCode.trim()) {
              apartmentCode = apt.sourceCode.trim();
            }
            const priceMillion = Number(apt.price) || 0;
            if (priceMillion > 0) {
              monthlyRent = Math.round(priceMillion * 1_000_000);
            }
          }
        } catch (err) {
          console.warn("Failed to lookup apartment for deal draft:", err);
        }
      }

      const touch = attribution?.lastTouch || attribution?.firstTouch;
      const isCtv = booking.type === "ctv";
      const leadSource = inferDealLeadSource(attribution, isCtv);

      setDealInitialDraft({
        stage: "signed",
        apartmentId: booking.apartmentId || "",
        apartmentCode,
        apartmentTitle: apartmentTitle || "Căn hộ cho thuê",
        district,
        clientName:
          (isCtv ? booking.clientName : booking.name) || "Khách hàng",
        clientPhone: (isCtv ? booking.clientPhone : booking.phone) || "",
        ctvId: isCtv ? booking.ctvId || "" : "",
        ctvName: isCtv ? booking.ctvName || "" : "",
        ctvPhone: isCtv ? booking.ctvPhone || "" : "",
        monthlyRent,
        leadSource,
        utmCampaign: String(touch?.utmCampaign || touch?.utm_campaign || ""),
        utmSource: String(touch?.utmSource || touch?.utm_source || ""),
        utmMedium: String(touch?.utmMedium || touch?.utm_medium || ""),
        sourceBookingId: booking.id,
        sourceBookingCollection: col,
        notes: booking.notes || "",
      });
      setDealDialogOpen(true);
    } finally {
      setPreparingDealKey(null);
    }
  };

  const submitReminder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!remindBooking || !canAssignBookings || isReminding) return;
    setIsReminding(true);
    try {
      const collection = remindBooking.collection || getCollectionNameByType(remindBooking.type);
      const result = await customerAccessApi("remind-booking", {
        collection,
        id: remindBooking.id,
        message: remindMessage.trim() || undefined,
        urgent: remindUrgent,
      });
      patchBooking(remindBooking, {
        reminderCount: Number(result.reminderCount || (remindBooking.reminderCount || 0) + 1),
        lastRemindedByName: userData?.displayName || "Quản lý",
        lastReminderNote: remindMessage.trim(),
      });
      toast({
        title: remindUrgent ? "Đã gửi thúc giục khẩn" : "Đã gửi thông báo nhắc nhở",
        description: `Đã nhắc ${remindBooking.assignedAdminName || "người phụ trách"} xử lý lịch này.`,
        className: "bg-amber-50 text-amber-900 border-amber-200",
      });
      setRemindBooking(null);
      setRemindMessage("");
      setRemindUrgent(false);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Không thể gửi nhắc nhở",
        description: error instanceof Error ? error.message : "Vui lòng thử lại.",
      });
    } finally {
      setIsReminding(false);
    }
  };

  const handleStatusChange = async (
    booking: AdminBooking,
    newStatus: string,
  ) => {
    if (!booking.canManage) return;
    if ((booking.status === "confirmed" && ["pending", "approved"].includes(newStatus)) ||
      (["contacted", "failed"].includes(booking.status) && ["pending", "approved", "confirmed"].includes(newStatus))) {
      toast({ variant: "destructive", title: "Lịch đã chốt hoặc đã đóng. Vui lòng xử lý qua quy trình điều chỉnh riêng." });
      return;
    }
    if (newStatus === "failed") {
      setCancelConfirm({ isOpen: true, booking });
      return;
    }
    if (newStatus === "confirmed") {
      const [date, time] = (booking.confirmedDateTime || booking.dateTime || "").split("T");
      setConfirmDate(date || "");
      setConfirmTime(time || "");
      setConfirmMode(booking.confirmedMode || booking.viewingPreferences?.mode || "in_person");
      setConfirmBooking(booking);
      return;
    }
    try {
      await customerAccessApi("update-booking", {
        collection: booking.collection || getCollectionNameByType(booking.type),
        id: booking.id,
        status: newStatus,
      });
      patchBooking(booking, { status: newStatus });
      toast({
        title: "Đã cập nhật trạng thái",
        className: "bg-green-50 text-green-900 border-green-200",
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: error instanceof Error ? error.message : "Lỗi cập nhật trạng thái",
      });
    }
  };

  const submitConfirmation = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!confirmBooking?.canManage || isConfirming) return;
    const problem = validateViewingSlots([{ date: confirmDate, time: confirmTime }]);
    if (!confirmTime || problem) {
      toast({ variant: "destructive", title: problem || "Cần chọn giờ cụ thể để xác nhận." });
      return;
    }
    setIsConfirming(true);
    try {
      const confirmedDateTime = `${confirmDate}T${confirmTime}`;
      const response = await fetch("/api/viewing-bookings/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user!.getIdToken()}` },
        body: JSON.stringify({ collection: getCollectionNameByType(confirmBooking.type), bookingId: confirmBooking.id, date: confirmDate, time: confirmTime, mode: confirmMode }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Không thể xác nhận lịch.");
      const updated = { ...confirmBooking, status: "confirmed", dateTime: confirmedDateTime, confirmedDateTime, confirmedMode: confirmMode, confirmedByName: userData?.displayName || user?.displayName || "Hanoi Residences" };
      patchBooking(confirmBooking, updated);
      toast({ title: "Đã xác nhận lịch xem nhà" });
      setConfirmBooking(null);
    } catch (error) {
      toast({ variant: "destructive", title: error instanceof Error ? error.message : "Không thể xác nhận lịch" });
    } finally { setIsConfirming(false); }
  };

  const executeCancelBooking = async () => {
    if (!cancelConfirm.booking?.canManage) return;
    try {
      await customerAccessApi("update-booking", {
        collection: cancelConfirm.booking.collection || getCollectionNameByType(cancelConfirm.booking.type),
        id: cancelConfirm.booking.id,
        status: "failed",
      });
      patchBooking(cancelConfirm.booking, { status: "failed" });
      toast({
        title: "Đã đổi trạng thái Hủy",
        className: "bg-red-50 text-red-900 border-red-200",
      });
    } catch (error) {
      toast({
        variant: "destructive",
        title: error instanceof Error ? error.message : "Lỗi hủy lịch hẹn",
      });
    } finally {
      setCancelConfirm({ isOpen: false, booking: null });
    }
  };

  const executeDeleteBooking = async () => {
    if (!deleteConfirm.booking?.canDelete) return;
    try {
      await deleteDoc(
        doc(
          db,
          getCollectionNameByType(deleteConfirm.booking.type),
          deleteConfirm.booking.id,
        ),
      );
      patchBooking(deleteConfirm.booking, null);
      toast({
        title: "Đã xóa vĩnh viễn lịch hẹn",
        className: "bg-green-50 text-green-900 border-green-200",
      });
    } catch (error) {
      toast({ variant: "destructive", title: "Lỗi khi xóa lịch hẹn" });
    } finally {
      setDeleteConfirm({ isOpen: false, booking: null });
    }
  };

  const handleSaveNote = async (newNoteContent: string) => {
    if (!selectedBooking?.canManage) return;
    if (!selectedBooking.canDelete && newNoteContent.length > 4000) { toast({ variant: 'destructive', title: 'Ghi chú xử lý tối đa 4000 ký tự' }); return; }
    setIsSavingNote(true);
    try {
      await customerAccessApi("update-booking", {
        collection: selectedBooking.collection || getCollectionNameByType(selectedBooking.type),
        id: selectedBooking.id,
        adminNotes: newNoteContent,
      });
      patchBooking(selectedBooking, { adminNotes: newNoteContent });
      toast({
        title: "Đã lưu ghi chú",
        className: "bg-green-50 text-green-900 border-green-200",
      });
      setIsNoteModalOpen(false);
      setIsDetailsModalOpen(false);
    } catch (error) {
      toast({
        variant: "destructive",
        title: error instanceof Error ? error.message : "Lỗi lưu ghi chú",
      });
    } finally {
      setIsSavingNote(false);
    }
  };

  const getStatusClasses = (status: string) => {
    switch (status) {
      case "pending":
        return "bg-amber-100 text-amber-800 focus:ring-amber-200 hover:bg-amber-200/80";
      case "approved":
        return "bg-blue-100 text-blue-800 focus:ring-blue-200 hover:bg-blue-200/80";
      case "confirmed":
        return "bg-indigo-100 text-indigo-800 focus:ring-indigo-200 hover:bg-indigo-200/80";
      case "contacted":
        return "bg-green-100 text-green-800 focus:ring-green-200 hover:bg-green-200/80";
      case "failed":
        return "bg-red-100 text-red-800 focus:ring-red-200 hover:bg-red-200/80";
      default:
        return "bg-gray-100 text-gray-800 focus:ring-gray-200 hover:bg-gray-200/80";
    }
  };

  const formatCreationDate = (
    timestamp:
      | { toDate?: () => Date; seconds?: number }
      | string
      | number
      | null
      | undefined,
  ) => {
    if (!timestamp) return "N/A";
    const date =
      typeof timestamp === "object" && typeof timestamp.toDate === "function"
        ? timestamp.toDate()
        : typeof timestamp === "object" && typeof timestamp.seconds === "number"
          ? new Date(timestamp.seconds * 1000)
          : new Date(timestamp as string | number);
    return `${date.toLocaleDateString("vi-VN", { timeZone: "Asia/Bangkok", day: "2-digit", month: "2-digit", year: "numeric" })} · ${date.toLocaleTimeString("vi-VN", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false })}`;
  };

  const formatBookingTime = (dtStr?: string) => {
    if (!dtStr) return "Chưa xác định";
    try {
      if (dtStr.includes("T")) {
        const [datePart, timePart] = dtStr.split("T");
        const [y, m, d] = datePart.split("-");
        return `${d}/${m}/${y} · ${timePart}`;
      } else {
        const [y, m, d] = dtStr.split("-");
        return `${d}/${m}/${y}`;
      }
    } catch (e) {
      return dtStr;
    }
  };

  const renderSourceBadge = (type: string) => {
    if (type === "ctv")
      return (
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 text-blue-700 font-bold text-[10px] uppercase tracking-wider whitespace-nowrap">
          <ShieldCheck className="h-3.5 w-3.5" /> CTV gửi khách
        </div>
      );
    if (type === "user")
      return (
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-green-50 text-green-700 font-bold text-[10px] uppercase tracking-wider whitespace-nowrap">
          <UserIcon className="h-3.5 w-3.5" /> Web User
        </div>
      );
    if (type === "guest")
      return (
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 text-amber-700 font-bold text-[10px] uppercase tracking-wider whitespace-nowrap">
          <Contact className="h-3.5 w-3.5" /> Khách vãng lai
        </div>
      );
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-purple-50 text-purple-700 font-bold text-[10px] uppercase tracking-wider whitespace-nowrap">
        <Contact className="h-3.5 w-3.5" /> Cá nhân
      </div>
    );
  };

  if (authLoading || loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-10 w-10 animate-spin text-[#cda533]" />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20 md:pb-0 w-full">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-gray-900 flex items-center gap-2">
            <CalendarDays className="h-7 w-7 md:h-8 md:w-8 text-[#cda533]" />{" "}
            {isAgent ? "Lịch dẫn khách của tôi" : "Quản lý lịch hẹn"}
          </h2>
          {isAgent && (
            <p className="mt-1 text-sm text-gray-500">
              Hiển thị các lịch hẹn được phân công cho bạn · Xác nhận giờ hẹn, cập nhật kết quả dẫn khách và ghi chú chăm sóc.
            </p>
          )}
        </div>
        {isAgent && (
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-amber-800">
              Chưa dẫn: {[...ctvBookings, ...userBookings, ...guestBookings].filter(b => !["contacted", "failed"].includes(b.status)).length}
            </span>
            <span className="rounded-lg border border-green-200 bg-green-50 px-3 py-1.5 text-green-800">
              Đã dẫn: {[...ctvBookings, ...userBookings, ...guestBookings].filter(b => b.status === "contacted").length}
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-5">
        {canAssignBookings && (
          <div className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-500 mr-1">
                  <UserCheck className="h-4 w-4 text-[#cda533]" /> Phân công dẫn khách:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAssignmentFilter("all");
                    setAssigneeFilterUid("");
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    assignmentFilter === "all" && !assigneeFilterUid
                      ? "bg-gray-900 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  Tất cả ({allBookings.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAssignmentFilter("unassigned");
                    setActiveTab("ctv");
                    setAssigneeFilterUid("");
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    assignmentFilter === "unassigned" && activeTab === "ctv"
                      ? "bg-amber-600 text-white"
                      : "bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
                  }`}
                >
                  Lịch CTV chưa giao ({openCtvUnassignedCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAssignmentFilter("unassigned");
                    setActiveTab("all");
                    setAssigneeFilterUid("");
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    assignmentFilter === "unassigned" && activeTab === "all"
                      ? "bg-gray-900 text-white"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  Chưa giao ({openUnassignedCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAssignmentFilter("followup");
                    setActiveTab("all");
                    setAssigneeFilterUid("");
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    assignmentFilter === "followup"
                      ? "bg-red-600 text-white"
                      : "bg-red-50 text-red-700 border border-red-200 hover:bg-red-100"
                  }`}
                >
                  <BellRing className="h-3.5 w-3.5" /> Cần thúc giục ({followUpCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAssignmentFilter("mine");
                    setAssigneeFilterUid("");
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    assignmentFilter === "mine"
                      ? "bg-gray-900 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  Tôi dẫn ({myAssignedCount})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <select
                  aria-label="Lọc theo người dẫn khách"
                  className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 outline-none focus:border-[#cda533]"
                  value={assigneeFilterUid}
                  onChange={(e) => {
                    setAssigneeFilterUid(e.target.value);
                    if (e.target.value) setAssignmentFilter("all");
                  }}
                >
                  <option value="">Mọi người dẫn khách</option>
                  {sortedAssignees.map((a) => (
                    <option key={a.uid} value={a.uid}>
                      [{assigneeRoleTag(a.role)}] {a.displayName} ({a.activeCount} lịch mở)
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-2 text-xs font-medium text-gray-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={alsoAssignCustomer}
                    onChange={(e) => setAlsoAssignCustomer(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 accent-[#cda533]"
                  />
                  Giao kèm hồ sơ khách hàng
                </label>
              </div>
            </div>

            {selectedKeys.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                <span className="text-xs font-bold text-amber-900">
                  Đã chọn {selectedKeys.length} lịch hẹn đang mở
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Chọn người dẫn khách hàng loạt"
                    value={bulkTargetUid}
                    disabled={isBulkAssigning}
                    onChange={(e) => setBulkTargetUid(e.target.value)}
                    className="h-9 rounded-lg border border-amber-300 bg-white px-3 text-xs font-semibold text-gray-800 outline-none focus:border-[#cda533]"
                  >
                    <option value="">Chọn CTV dẫn khách / Admin...</option>
                    {sortedAssignees.map((a) => (
                      <option key={a.uid} value={a.uid}>
                        [{assigneeRoleTag(a.role)}] {a.displayName} · {a.activeCount} lịch mở
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!bulkTargetUid || isBulkAssigning}
                    onClick={() => void handleBulkAssign(bulkTargetUid)}
                    className="h-9 rounded-lg bg-[#cda533] px-3.5 text-xs font-bold text-white hover:bg-[#b88e22] disabled:opacity-50"
                  >
                    {isBulkAssigning ? "Đang giao..." : "Phân công ngay"}
                  </button>
                  <button
                    type="button"
                    disabled={isBulkAssigning}
                    onClick={() => void handleBulkAssign(null)}
                    className="h-9 rounded-lg border border-gray-300 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Bỏ phân công
                  </button>
                  <button
                    type="button"
                    disabled={isBulkAssigning}
                    onClick={() => setSelectedKeys([])}
                    className="p-1.5 text-gray-500 hover:text-gray-800"
                    title="Bỏ chọn"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
          <div className="relative w-full lg:w-[400px]">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Tìm tên, SĐT khách, mã căn hộ..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-3 text-sm font-medium border border-gray-200 rounded-xl outline-none focus:border-[#cda533] focus:ring-1 focus:ring-[#cda533] shadow-sm transition-all bg-white"
            />
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
            <div className="flex bg-white rounded-xl p-1.5 shadow-sm border border-gray-200 overflow-x-auto no-scrollbar snap-x">
              <button
                onClick={() => setActiveTab("all")}
                className={`snap-start whitespace-nowrap px-4 py-2 text-xs font-bold rounded-lg transition-colors ${activeTab === "all" ? "bg-gray-900 text-white shadow-sm" : "text-gray-500 hover:text-gray-900 hover:bg-gray-100"}`}
              >
                Tất cả
              </button>
              <button
                onClick={() => setActiveTab("ctv")}
                className={`snap-start whitespace-nowrap px-4 py-2 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors ${activeTab === "ctv" ? "bg-gray-900 text-white shadow-sm" : "text-gray-500 hover:text-gray-900 hover:bg-gray-100"}`}
              >
                <ShieldCheck className="h-3.5 w-3.5" /> CTV
              </button>
              <button
                onClick={() => setActiveTab("user")}
                className={`snap-start whitespace-nowrap px-4 py-2 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors ${activeTab === "user" ? "bg-gray-900 text-white shadow-sm" : "text-gray-500 hover:text-gray-900 hover:bg-gray-100"}`}
              >
                <UserIcon className="h-3.5 w-3.5" /> Web User
              </button>
              <button
                onClick={() => setActiveTab("guest")}
                className={`snap-start whitespace-nowrap px-4 py-2 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors ${activeTab === "guest" ? "bg-gray-900 text-white shadow-sm" : "text-gray-500 hover:text-gray-900 hover:bg-gray-100"}`}
              >
                <Contact className="h-3.5 w-3.5" /> Khách vãng lai
              </button>
              <button
                onClick={() => setActiveTab("external")}
                className={`snap-start whitespace-nowrap px-4 py-2 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-colors ${activeTab === "external" ? "bg-gray-900 text-white shadow-sm" : "text-gray-500 hover:text-gray-900 hover:bg-gray-100"}`}
              >
                <Contact className="h-3.5 w-3.5" /> Khách cá nhân
              </button>
            </div>

            {!isAgent && (
              <button
                onClick={() => setIsAddModalOpen(true)}
                className="whitespace-nowrap flex items-center justify-center gap-2 bg-[#cda533] text-white px-6 py-2.5 h-[42px] rounded-xl text-sm font-bold shadow-sm hover:bg-[#b88e22] transition-colors"
              >
                <PlusCircle className="h-4 w-4" /> Thêm lịch thủ công
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-start md:items-center gap-3 pt-4 border-t border-gray-100">
          <div className="flex items-center gap-2 text-sm font-bold text-gray-700 whitespace-nowrap">
            <Filter className="h-4 w-4" /> Lọc theo lịch hẹn:
          </div>
          <div className="relative w-full md:w-auto">
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as
                    | "all"
                    | "pending"
                    | "approved"
                    | "confirmed"
                    | "contacted"
                    | "failed",
                )
              }
              className="w-full md:w-auto h-[38px] pl-4 pr-9 rounded-xl text-xs font-bold border border-gray-200 bg-white text-gray-600 shadow-sm outline-none cursor-pointer appearance-none hover:bg-gray-50 focus:border-[#cda533] focus:ring-1 focus:ring-[#cda533] transition-all"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="pending">Chờ xác nhận</option>
              <option value="approved">Đã tiếp nhận</option>
              <option value="confirmed">Đã xác nhận</option>
              <option value="contacted">Đã liên hệ/dẫn</option>
              <option value="failed">Đã hủy/thất bại</option>
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center opacity-60">
              <svg className="h-3.5 w-3.5 fill-current" viewBox="0 0 20 20">
                <path
                  fillRule="evenodd"
                  d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
              {(
                [
                  { id: "all", label: "Tất cả" },
                  { id: "today", label: "Hôm nay" },
                  { id: "week", label: "Tuần này" },
                  { id: "month", label: "Tháng này" },
                  { id: "custom", label: "Tùy chọn..." },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.id}
                  onClick={() => setDateFilterType(btn.id)}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${dateFilterType === btn.id ? "bg-gray-900 text-white shadow-md" : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-50 hover:text-gray-900"}`}
              >
                {btn.label}
              </button>
            ))}
            {dateFilterType === "custom" && (
              <div className="flex flex-col min-[450px]:flex-row items-center gap-2 bg-white border border-gray-200 rounded-xl p-1.5 shadow-sm animate-in fade-in slide-in-from-left-4 w-full min-[450px]:w-auto mt-2 min-[450px]:mt-0">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full min-[450px]:w-auto text-xs font-semibold text-gray-700 bg-transparent outline-none cursor-pointer px-2 py-1"
                />
                <span className="hidden min-[450px]:inline text-gray-300 font-medium">
                  -
                </span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full min-[450px]:w-auto text-xs font-semibold text-gray-700 bg-transparent outline-none cursor-pointer px-2 py-1"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="bg-transparent md:bg-white md:rounded-2xl md:shadow-sm md:border md:border-gray-200 flex flex-col overflow-hidden">
        {/* VIEW DESKTOP */}
        <div className="hidden md:block overflow-x-auto min-h-[400px]">
          <table className="w-full text-sm text-left min-w-[1040px]">
            <thead className="sticky top-0 z-10 text-[11px] text-gray-500 uppercase bg-gray-50/95 backdrop-blur-md border-b border-gray-100 shadow-sm">
              <tr>
                {canAssignBookings && (
                  <th className="pl-3.5 pr-1.5 py-3.5 w-[38px]">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả lịch đang mở trên trang"
                      checked={allCurrentPageSelected}
                      disabled={selectableCurrentBookings.length === 0}
                      onChange={toggleSelectAllOnPage}
                      className="h-4 w-4 rounded border-gray-300 accent-[#cda533] cursor-pointer"
                    />
                  </th>
                )}
                <th className="px-3.5 py-3.5 font-bold w-[155px]">Nguồn &amp; Mã căn</th>
                <th className="px-3.5 py-3.5 font-bold w-[195px]">
                  Khách hàng
                </th>
                <th className="px-3.5 py-3.5 font-bold w-[200px]">
                  Người dẫn khách
                </th>
                <th className="px-3.5 py-3.5 font-bold min-w-[220px]">
                  Lịch hẹn &amp; Yêu cầu
                </th>
                <th className="px-3.5 py-3.5 font-bold text-center w-[145px]">
                  Trạng thái
                </th>
                <th className="px-3.5 py-3.5 font-bold text-right w-[225px]">
                  Ghi chú &amp; Thao tác
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {currentBookings.length === 0 ? (
                <tr>
                  <td
                    colSpan={canAssignBookings ? 7 : 6}
                    className="px-6 py-20 text-center text-gray-400 font-medium text-base"
                  >
                    {debouncedSearchTerm || dateFilterType !== "all" || statusFilter !== "all"
                      ? "Không tìm thấy kết quả phù hợp với bộ lọc."
                      : "Chưa có dữ liệu lịch hẹn."}
                  </td>
                </tr>
              ) : (
                currentBookings.map((booking) => {
                  const rowKey = bookingRowKey(booking);
                  const closed = isBookingClosed(booking);
                  const isRowAssigning = assigningKey === rowKey;
                  return (
                  <tr
                    key={rowKey}
                    className="hover:bg-gray-50/60 transition-colors"
                  >
                    {canAssignBookings && (
                      <td className="pl-3.5 pr-1.5 py-3.5 align-top">
                        <input
                          type="checkbox"
                          aria-label={`Chọn lịch ${booking.clientName || booking.name || booking.id}`}
                          disabled={closed || isBulkAssigning}
                          checked={selectedKeys.includes(rowKey)}
                          onChange={() => toggleSelectBooking(booking)}
                          className="mt-1 h-4 w-4 rounded border-gray-300 accent-[#cda533] cursor-pointer disabled:opacity-30"
                        />
                      </td>
                    )}
                    <td className="px-3.5 py-3.5 align-top">
                      <div className="flex flex-col gap-1.5">
                        <div className="w-fit">{renderSourceBadge(booking.type)}</div>
                        <div className="font-bold text-gray-900 text-sm leading-snug break-words">
                          <ListingReference code={booking.apartmentCode} compactLegacy={false} />
                        </div>
                        {(() => {
                          const detailHref = resolveBookingApartmentHref(booking.apartmentLink, booking.apartmentId);
                          return detailHref ? (
                            <a
                              href={detailHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-blue-600 hover:underline text-[11px] flex items-center gap-1 font-semibold whitespace-nowrap"
                            >
                              Xem chi tiết <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : null;
                        })()}
                      </div>
                    </td>
                    <td className="px-3.5 py-3.5 align-top">
                      <div className="flex flex-col gap-1">
                        <div className="font-bold text-gray-900 text-sm leading-snug break-words">
                          {booking.type === "ctv"
                            ? booking.clientName || "Khách của CTV"
                            : booking.name || "Khách"}
                        </div>
                        <div className="text-gray-500 text-xs font-semibold tracking-wide whitespace-nowrap">
                          {formatViewingPhone(booking.type === "ctv" ? booking.clientPhone : booking.phone)}
                        </div>
                        {booking.type === "ctv" && (
                          <div className="mt-0.5 flex items-center">
                            <div className="px-2 py-0.5 bg-gray-100 rounded-md border border-gray-200/60 flex items-center gap-1 max-w-full">
                              <UserIcon className="h-3 w-3 shrink-0 text-gray-500" />
                              <span className="text-[11px] font-bold text-gray-700 truncate">
                                CTV: {booking.ctvName || "Không rõ"}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-3.5 align-top">
                      {canAssignBookings && !closed ? (
                        <div className="flex items-center gap-1.5 min-w-[172px]">
                          <select
                            aria-label={`Phân công người dẫn khách cho ${booking.clientName || booking.name || booking.id}`}
                            value={booking.assignedAdminId || ""}
                            disabled={isRowAssigning || isBulkAssigning}
                            onChange={(e) => void handleInlineAssign(booking, e.target.value)}
                            className={`w-full min-w-[164px] h-9 rounded-lg border px-2.5 text-xs font-semibold outline-none transition-colors cursor-pointer disabled:opacity-50 ${
                              booking.assignedAdminId
                                ? "border-teal-200 bg-teal-50/70 text-teal-900 focus:border-teal-400"
                                : "border-amber-200 bg-amber-50/60 text-amber-900 focus:border-[#cda533]"
                            }`}
                          >
                            <option value="">Chưa phân công</option>
                            {sortedAssignees.map((a) => (
                              <option key={a.uid} value={a.uid}>
                                [{assigneeRoleTag(a.role)}] {a.displayName}
                              </option>
                            ))}
                          </select>
                          {isRowAssigning && (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#cda533]" />
                          )}
                        </div>
                      ) : (
                        <span
                          className={`inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            booking.assignedAdminId
                              ? "bg-gray-100 text-gray-800"
                              : "bg-gray-50 text-gray-400"
                          }`}
                        >
                          {booking.assignedAdminName || "Chưa phân công"}
                        </span>
                      )}
                    </td>
                    <td className="px-3.5 py-3.5 align-top">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
                        <span className="font-bold text-gray-900 whitespace-nowrap text-sm">
                          {formatBookingTime(booking.confirmedDateTime || booking.dateTime)}
                        </span>
                        <span className="text-[11px] font-medium text-gray-400 whitespace-nowrap">
                          Tạo: {formatCreationDate(booking.createdAt)}
                        </span>
                        {isBookingOverdue(booking) && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                            <AlertTriangle className="h-3 w-3" /> Quá hạn
                          </span>
                        )}
                        {!closed && !!booking.reminderCount && booking.reminderCount > 0 && (
                          <span
                            title={
                              booking.lastReminderNote
                                ? `Đã nhắc ${booking.reminderCount} lần${booking.lastRemindedByName ? ` bởi ${booking.lastRemindedByName}` : ""}: "${booking.lastReminderNote}"`
                                : `Đã nhắc ${booking.reminderCount} lần`
                            }
                            className="inline-flex items-center gap-0.5 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold text-orange-800"
                          >
                            <BellRing className="h-3 w-3" /> Đã nhắc {booking.reminderCount} lần
                          </span>
                        )}
                      </div>
                      {isAgent && !closed && booking.lastReminderNote && (
                        <p className="mb-1 rounded-md border border-orange-200 bg-orange-50 px-2 py-1 text-[11px] font-medium text-orange-900">
                          Nhắc nhở từ quản lý: {booking.lastReminderNote}
                        </p>
                      )}
                      {booking.viewingPreferences && (
                        <p className="mb-1 text-xs font-normal text-gray-600 leading-snug">
                          Đề xuất: {viewingPreferencesLabel(booking.viewingPreferences)}
                        </p>
                      )}
                      <div
                        className="text-xs text-gray-600 leading-relaxed line-clamp-2 break-words"
                        title={booking.notes}
                      >
                        {booking.notes || (
                          <span className="text-gray-400 italic">
                            Không có yêu cầu
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3.5 py-3.5 align-top text-center">
                      <div className="relative inline-block w-[132px]">
                        <select
                          disabled={!booking.canManage} value={booking.status}
                          onChange={(e) =>
                            handleStatusChange(booking, e.target.value)
                          }
                          className={`w-full h-9 pl-2.5 pr-7 text-[11px] text-center font-bold uppercase rounded-xl border border-transparent outline-none cursor-pointer appearance-none transition-all shadow-sm focus:ring-2 focus:ring-offset-1 ${getStatusClasses(booking.status)}`}
                        >
                          <option
                            value="pending"
                            className="bg-white text-gray-900 font-semibold"
                          >
                             Chờ xác nhận
                          </option>
                          <option
                            value="approved"
                            className="bg-white text-gray-900 font-semibold"
                          >
                             Đã tiếp nhận
                          </option>
                          <option value="confirmed" className="bg-white text-gray-900 font-semibold">Xác nhận lịch…</option>
                          <option
                            value="contacted"
                            className="bg-white text-gray-900 font-semibold"
                          >
                            Đã dẫn khách
                          </option>
                          <option
                            value="failed"
                            className="bg-white text-gray-900 font-semibold"
                          >
                            Hủy / Từ chối
                          </option>
                        </select>
                        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2 opacity-60">
                          <svg
                            className="h-3.5 w-3.5 fill-current"
                            viewBox="0 0 20 20"
                          >
                            <path
                              fillRule="evenodd"
                              d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </div>
                      </div>
                    </td>
                    <td className="px-3.5 py-3.5 align-top text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {canAssignBookings && !closed && booking.assignedAdminId && (
                          <button
                            type="button"
                            onClick={() => openRemindModal(booking)}
                            className={`h-8 w-8 inline-flex items-center justify-center rounded-lg border transition-colors shadow-sm shrink-0 ${
                              isBookingOverdue(booking)
                                ? "bg-red-50 text-red-600 border-red-200 hover:bg-red-100"
                                : "bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100"
                            }`}
                            title={`Nhắc nhở / thúc giục ${booking.assignedAdminName || "người phụ trách"}`}
                          >
                            <BellRing className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!booking.canManage}
                          onClick={() => {
                            setSelectedBooking(booking);
                            if (booking.canManage) setIsNoteModalOpen(true);
                          }}
                          className={`inline-flex items-center justify-center gap-1 h-8 px-2.5 text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap disabled:opacity-40 ${
                            booking.adminNotes
                              ? "bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100"
                              : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                          }`}
                          title={booking.adminNotes ? "Xem / Sửa ghi chú" : "Viết ghi chú"}
                        >
                          {booking.adminNotes ? (
                            <>
                              <MessageSquareText className="h-3.5 w-3.5" /> Đã Note
                            </>
                          ) : (
                            <>
                              <Edit3 className="h-3.5 w-3.5" /> Ghi chú
                            </>
                          )}
                        </button>
                        {canAssignBookings && booking.status !== "failed" && (
                          <button
                            type="button"
                            disabled={preparingDealKey === bookingRowKey(booking)}
                            onClick={() => void openCreateDealFromBooking(booking)}
                            className="inline-flex items-center justify-center gap-1 h-8 px-2.5 text-[11px] font-bold rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors whitespace-nowrap disabled:opacity-50"
                            title="Tạo Deal / Hợp đồng hoa hồng từ lịch này"
                          >
                            {preparingDealKey === bookingRowKey(booking) ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Wallet className="h-3.5 w-3.5" />
                            )}
                            Tạo Deal
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBooking(booking);
                            setIsDetailsModalOpen(true);
                          }}
                          className="h-8 w-8 inline-flex items-center justify-center text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors shadow-sm shrink-0"
                          title="Xem / Sửa chi tiết"
                        >
                          <FileText className="h-4 w-4" />
                        </button>
                        {booking.canDelete && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteConfirm({ isOpen: true, booking })
                            }
                            className="h-8 w-8 inline-flex items-center justify-center text-red-600 bg-red-50 hover:bg-red-100 border border-red-100 rounded-lg transition-colors shadow-sm shrink-0"
                            title="Xóa vĩnh viễn"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* VIEW MOBILE */}
        <div className="md:hidden flex flex-col gap-4">
          {currentBookings.length === 0 ? (
            <div className="bg-white rounded-2xl p-8 text-center text-gray-400 shadow-sm border border-gray-100">
              {debouncedSearchTerm || dateFilterType !== "all" || statusFilter !== "all"
                ? "Không tìm thấy kết quả."
                : "Chưa có dữ liệu."}
            </div>
          ) : (
            currentBookings.map((booking) => (
              <div
                key={booking.id}
                className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between border-b border-gray-50 pb-2">
                  <div className="flex items-center gap-2">
                    {renderSourceBadge(booking.type)}
                    <span className="text-[11px] text-gray-400 font-medium">
                      {formatCreationDate(booking.createdAt)}
                    </span>
                  </div>
                  <button
                    disabled={!booking.canDelete}
                    onClick={() => booking.canDelete && setDeleteConfirm({ isOpen: true, booking })}
                    className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex justify-between items-start pt-1 gap-2">
                  <div className="flex flex-col">
                    <div className="font-bold text-gray-900 text-base leading-tight mb-0.5">
                      {booking.type === "ctv"
                        ? booking.clientName
                        : booking.name}
                    </div>
                    <div className="font-medium text-gray-500 text-sm">
                      {formatViewingPhone(booking.type === "ctv" ? booking.clientPhone : booking.phone)}
                    </div>
                    <p className="mt-1 text-xs text-gray-600 break-words">Người dẫn khách: {booking.assignedAdminName || 'Chưa phân công'}</p>
                    {userData?.role === "director" && <p className="text-xs text-gray-500 break-all">QL dữ liệu: {booking.ownerAdminId || "Chưa xác định"}</p>}
                    {booking.type === "ctv" && (
                      <div className="mt-1.5 w-max text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">
                        CTV: {booking.ctvName || "Không rõ"}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end text-right shrink-0">
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-0.5">
                      Mã Căn
                    </span>
                    <div className="font-black text-[#cda533] text-base leading-none">
                      <ListingReference code={booking.apartmentCode} compactLegacy={false} />
                    </div>
                    {(() => {
                      const detailHref = resolveBookingApartmentHref(booking.apartmentLink, booking.apartmentId);
                      return detailHref ? (
                        <a
                          href={detailHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-500 hover:underline font-semibold text-[11px] flex items-center gap-1 mt-1.5"
                        >
                          Chi tiết <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null;
                    })()}
                  </div>
                </div>

                <div className="bg-gray-50 p-3 rounded-xl border border-gray-100 flex flex-col gap-2 mt-1">
                  <div className="flex justify-between items-center">
                    <div className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                      <CalendarDays className="h-4 w-4 text-gray-400" />
                      {formatBookingTime(booking.confirmedDateTime || booking.dateTime)}
                    </div>
                    <button
                      onClick={() => {
                        setSelectedBooking(booking);
                        setIsDetailsModalOpen(true);
                      }}
                      className="text-[11px] font-bold text-[#cda533] bg-white px-2.5 py-1.5 border border-gray-200 rounded-lg shadow-sm"
                    >
                      <FileText className="h-3 w-3 inline mr-1 mb-0.5" /> Xem
                      Form
                    </button>
                  </div>
                  {booking.viewingPreferences && <p className="text-xs text-gray-600">Đề xuất: {viewingPreferencesLabel(booking.viewingPreferences)}</p>}
                </div>

                {canAssignBookings && !isBookingClosed(booking) && (
                  <div className="flex items-center gap-2 pt-1">
                    <span className="text-[11px] font-bold text-gray-500 whitespace-nowrap">
                      Giao dẫn:
                    </span>
                    <select
                      aria-label={`Phân công người dẫn khách cho ${booking.clientName || booking.name || booking.id}`}
                      value={booking.assignedAdminId || ""}
                      disabled={assigningKey === bookingRowKey(booking) || isBulkAssigning}
                      onChange={(e) => void handleInlineAssign(booking, e.target.value)}
                      className={`flex-1 h-9 rounded-lg border px-2.5 text-xs font-semibold outline-none ${
                        booking.assignedAdminId
                          ? "border-teal-200 bg-teal-50/70 text-teal-900"
                          : "border-amber-200 bg-amber-50/60 text-amber-900"
                      }`}
                    >
                      <option value="">Chưa phân công</option>
                      {sortedAssignees.map((a) => (
                        <option key={a.uid} value={a.uid}>
                          [{assigneeRoleTag(a.role)}] {a.displayName}
                        </option>
                      ))}
                    </select>
                    {assigningKey === bookingRowKey(booking) && (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#cda533]" />
                    )}
                    {booking.assignedAdminId && (
                      <button
                        type="button"
                        onClick={() => openRemindModal(booking)}
                        className={`h-9 px-2.5 inline-flex items-center gap-1 rounded-lg border text-xs font-bold shrink-0 ${
                          isBookingOverdue(booking)
                            ? "bg-red-50 text-red-700 border-red-200"
                            : "bg-amber-50 text-amber-800 border-amber-200"
                        }`}
                      >
                        <BellRing className="h-3.5 w-3.5" /> Nhắc
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-gray-50">
                  <div className="relative w-full">
                    <select
                      disabled={!booking.canManage} value={booking.status}
                      onChange={(e) =>
                        handleStatusChange(booking, e.target.value)
                      }
                      className={`w-full h-10 text-center text-xs font-bold uppercase rounded-xl border border-transparent outline-none cursor-pointer appearance-none transition-all shadow-sm ${getStatusClasses(booking.status)}`}
                    >
                      <option
                        value="pending"
                        className="bg-white text-gray-900 font-semibold"
                      >
                        Chờ xác nhận
                      </option>
                      <option
                        value="approved"
                        className="bg-white text-gray-900 font-semibold"
                      >
                        Đã tiếp nhận
                      </option>
                      <option value="confirmed" className="bg-white text-gray-900 font-semibold">Xác nhận lịch…</option>
                      <option
                        value="contacted"
                        className="bg-white text-gray-900 font-semibold"
                      >
                        Đã dẫn khách
                      </option>
                      <option
                        value="failed"
                        className="bg-white text-gray-900 font-semibold"
                      >
                        Hủy / Từ chối
                      </option>
                    </select>
                  </div>
                  <button
                    disabled={!booking.canManage}
                    onClick={() => {
                      setSelectedBooking(booking);
                      if (booking.canManage) setIsNoteModalOpen(true);
                    }}
                    className="w-full h-10 px-2 text-[12px] font-bold text-gray-700 bg-gray-100 rounded-xl hover:bg-gray-200 transition-colors shadow-sm flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Edit3 className="h-3.5 w-3.5" />{" "}
                    {booking.adminNotes ? "Sửa Note" : "Viết Note"}
                  </button>
                </div>
                {canAssignBookings && booking.status !== "failed" && (
                  <button
                    type="button"
                    disabled={preparingDealKey === bookingRowKey(booking)}
                    onClick={() => void openCreateDealFromBooking(booking)}
                    className="w-full h-9 px-3 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl hover:bg-emerald-100 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    {preparingDealKey === bookingRowKey(booking) ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wallet className="h-3.5 w-3.5" />
                    )}
                    Tạo Deal &amp; Hoa hồng từ lịch này
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        {totalPages > 1 && (
          <div className="px-4 md:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-4 md:border-t md:border-gray-100 md:bg-gray-50/50 mt-4 md:mt-0 rounded-2xl md:rounded-none md:rounded-b-2xl bg-white shadow-sm md:shadow-none">
            <span className="text-sm text-gray-500 font-medium text-center sm:text-left">
              Đang xem{" "}
              <span className="font-bold text-gray-900">{startIndex + 1}</span>{" "}
              -{" "}
              <span className="font-bold text-gray-900">
                {Math.min(
                  startIndex + itemsPerPage,
                  searchFilteredBookings.length,
                )}
              </span>{" "}
              /{" "}
              <span className="font-bold text-gray-900">
                {searchFilteredBookings.length}
              </span>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((prev) => prev - 1)}
                className="p-2 text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50 shadow-sm"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-1 max-w-[150px] overflow-x-auto no-scrollbar">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map(
                  (page) => (
                    <button
                      key={page}
                      onClick={() => setCurrentPage(page)}
                      className={`shrink-0 h-8 w-8 flex items-center justify-center text-sm font-bold rounded-lg border shadow-sm transition-colors ${currentPage === page ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}
                    >
                      {page}
                    </button>
                  ),
                )}
              </div>
              <button
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((prev) => prev + 1)}
                className="p-2 text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50 shadow-sm"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* CÁC COMPONENT ĐƯỢC TÁCH RA */}
      <AddBookingModal
        isOpen={isAddModalOpen}
        onClose={() => { setIsAddModalOpen(false); setRefreshTick(previous => previous + 1); }}
      />

      <Dialog open={!!confirmBooking} onOpenChange={open => !open && setConfirmBooking(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Xác nhận lịch xem nhà</DialogTitle><DialogDescription>Chọn một ngày giờ cụ thể đã thống nhất với khách hoặc CTV. Thông báo sẽ được gửi sau khi lưu.</DialogDescription></DialogHeader>
          {confirmBooking && <form onSubmit={submitConfirmation} className="space-y-4">
            {confirmBooking.viewingPreferences && <p className="text-sm text-gray-600">Khách đề xuất: {viewingPreferencesLabel(confirmBooking.viewingPreferences)}</p>}
            <label className="block text-sm font-medium">Ngày xem<input required type="date" min={localViewingNow().slice(0, 10)} value={confirmDate} onChange={e => setConfirmDate(e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
            <label className="block text-sm font-medium">Giờ xem (08:00–22:00)<input required type="time" min="08:00" max="22:00" value={confirmTime} onChange={e => setConfirmTime(e.target.value)} className="mt-1 w-full rounded-md border p-2" /></label>
            <label className="block text-sm font-medium">Hình thức<select value={confirmMode} onChange={e => setConfirmMode(e.target.value as "in_person" | "video")} className="mt-1 w-full rounded-md border p-2"><option value="in_person">Trực tiếp</option><option value="video">Qua video</option></select></label>
            <button type="submit" disabled={isConfirming} className="w-full rounded-md bg-[#cda533] p-3 font-semibold text-white disabled:opacity-50">{isConfirming ? "Đang lưu…" : "Xác nhận và thông báo"}</button>
          </form>}
        </DialogContent>
      </Dialog>

      <Dialog open={!!remindBooking} onOpenChange={open => !open && setRemindBooking(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BellRing className="h-5 w-5 text-amber-600" />
              Nhắc nhở / Thúc giục lịch hẹn
            </DialogTitle>
            <DialogDescription>
              Gửi thông báo trực tiếp đến người phụ trách lịch hẹn và lưu lại lịch sử nhắc nhở để kiểm soát tiến độ.
            </DialogDescription>
          </DialogHeader>
          {remindBooking && (
            <form onSubmit={submitReminder} className="space-y-4">
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs space-y-1">
                <p>
                  <span className="text-gray-500">Người phụ trách:</span>{" "}
                  <strong className="text-gray-900">{remindBooking.assignedAdminName || "Nhân sự"}</strong>
                </p>
                <p>
                  <span className="text-gray-500">Khách &amp; căn hộ:</span>{" "}
                  <strong className="text-gray-900">
                    {remindBooking.type === "ctv" ? remindBooking.clientName : remindBooking.name} · {remindBooking.apartmentCode || "N/A"}
                  </strong>
                </p>
                <p>
                  <span className="text-gray-500">Lịch hẹn / Trạng thái:</span>{" "}
                  <strong className="text-gray-900">
                    {formatBookingTime(remindBooking.confirmedDateTime || remindBooking.dateTime)} · {getStatusLabel(remindBooking.status)}
                  </strong>
                </p>
                {!!remindBooking.reminderCount && remindBooking.reminderCount > 0 && (
                  <p className="text-orange-700 font-semibold pt-1">
                    Đã nhắc {remindBooking.reminderCount} lần
                    {remindBooking.lastRemindedByName ? ` (gần nhất: ${remindBooking.lastRemindedByName})` : ""}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-gray-600">Chọn nhanh nội dung nhắc:</span>
                <div className="flex flex-col gap-1.5">
                  {REMINDER_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRemindMessage(preset)}
                      className={`text-left text-xs rounded-lg border px-2.5 py-2 transition-colors ${
                        remindMessage === preset
                          ? "border-amber-400 bg-amber-50 text-amber-950 font-semibold"
                          : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block text-sm font-medium">
                Lời nhắn cụ thể (không bắt buộc)
                <textarea
                  rows={3}
                  maxLength={500}
                  value={remindMessage}
                  onChange={(e) => setRemindMessage(e.target.value)}
                  placeholder="Nhập yêu cầu cụ thể cho nhân sự phụ trách..."
                  className="mt-1 w-full rounded-lg border border-gray-200 p-2.5 text-sm outline-none focus:border-[#cda533]"
                />
              </label>

              <label className="flex items-center gap-2 text-xs font-semibold text-red-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={remindUrgent}
                  onChange={(e) => setRemindUrgent(e.target.checked)}
                  className="h-4 w-4 rounded border-red-300 accent-red-600"
                />
                Đánh dấu thúc giục khẩn (hiện cảnh báo đỏ trên chuông thông báo)
              </label>

              <button
                type="submit"
                disabled={isReminding}
                className={`w-full rounded-xl p-3 text-sm font-bold text-white transition-colors disabled:opacity-50 ${
                  remindUrgent
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-[#cda533] hover:bg-[#b88e22]"
                }`}
              >
                {isReminding
                  ? "Đang gửi thông báo…"
                  : remindUrgent
                    ? "Gửi thúc giục khẩn ngay"
                    : "Gửi thông báo nhắc nhở"}
              </button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <CancelConfirmModal
        isOpen={cancelConfirm.isOpen}
        booking={cancelConfirm.booking}
        onClose={() => setCancelConfirm({ isOpen: false, booking: null })}
        onConfirm={executeCancelBooking}
      />

      <DeleteConfirmModal
        isOpen={deleteConfirm.isOpen}
        booking={deleteConfirm.booking}
        onClose={() => setDeleteConfirm({ isOpen: false, booking: null })}
        onConfirm={executeDeleteBooking}
      />

      <NoteModal
        isOpen={isNoteModalOpen}
        booking={selectedBooking}
        onClose={() => setIsNoteModalOpen(false)}
        onSave={handleSaveNote}
        isSaving={isSavingNote}
      />

      <DetailsModal
        isOpen={isDetailsModalOpen}
        booking={selectedBooking}
        onClose={() => setIsDetailsModalOpen(false)}
        onSave={handleSaveNote}
        isSaving={isSavingNote}
        canEdit={selectedBooking?.canManage === true}
      />

      <DealFormDialog
        open={dealDialogOpen}
        onOpenChange={(nextOpen) => {
          setDealDialogOpen(nextOpen);
          if (!nextOpen) setDealInitialDraft(null);
        }}
        initialDraft={dealInitialDraft}
        onSaved={() => setRefreshTick((previous) => previous + 1)}
      />
    </div>
  );
}
