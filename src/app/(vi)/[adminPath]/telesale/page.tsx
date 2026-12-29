"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  ArrowUpCircle,
  BookOpen,
  Calendar,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Pencil,
  PhoneCall,
  RefreshCw,
  Search,
  Target,
  Users,
  X,
} from "lucide-react";
import TelesaleGroupCard, {
  type ApartmentQuickAction,
} from "@/components/admin/telesale-group-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import {
  getApartmentAvailabilityStatus,
  todayVietnamIso,
  type ApartmentAvailabilityState,
} from "@/lib/apartment-availability";
import {
  ADMIN_PATH,
  APARTMENT_CATEGORIES,
  HANOI_DISTRICTS,
  PRICE_RANGES,
  ROOM_TYPES,
  getApartmentCategoryMeta,
} from "@/lib/constants";
import { getPublicListingCode } from "@/lib/source-code";
import {
  buildDailyReportCsv,
  buildTelesaleCsv,
  buildTelesaleGroups,
  getDispositionMeta,
  type TelesaleApartmentItem,
  type TelesaleCallLogItem,
  type TelesaleContactRecord,
  type TelesaleDailySummary,
  type TelesaleDisposition,
  type TelesaleGroup,
  type TelesalePartnerSuggestion,
} from "@/lib/telesale";
import { cn, normalizeSearchText } from "@/lib/utils";

type ViewMode = "phone" | "sourceCode" | "flat";
type QueueTab =
  | "priority"
  | "partner_suggestions"
  | "callback_due"
  | "uncalled_today"
  | "missed"
  | "zalo_sent"
  | "called_today"
  | "bad_number"
  | "all";
type SortMode = "priority" | "most_units" | "most_unconfirmed" | "oldest_call";
type AvailabilityFilter = "all" | "available" | "expiring_soon" | "unconfirmed" | "rented";

const PAGE_SIZE = 20;
const FLAT_PAGE_SIZE = 50;

const SITE_NAME = "Hanoi Residences";
const BRAND_ACCENT_TEXT = "text-[#9b8052]";

const QUEUE_TABS: Array<{ id: QueueTab; label: string }> = [
  { id: "priority", label: "Cần gọi (Ưu tiên)" },
  { id: "partner_suggestions", label: "Gợi ý đối tác" },
  { id: "callback_due", label: "Hẹn gọi lại" },
  { id: "uncalled_today", label: "Chưa gọi hôm nay" },
  { id: "missed", label: "Không nghe / Bận" },
  { id: "zalo_sent", label: "Đã nhắn Zalo" },
  { id: "called_today", label: "Đã gọi hôm nay" },
  { id: "bad_number", label: "Sai số / Chặn" },
  { id: "all", label: "Tất cả" },
];

function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function getRoomLabel(roomType: string): string {
  return ROOM_TYPES.find((r) => r.value === roomType)?.label || roomType || "Khác";
}

export default function TelesalePage() {
  const { user, userData, loading: authLoading } = useAuth();
  const { toast } = useToast();

  const isAllowed =
    userData?.role === "admin" || userData?.role === "director";

  const [selectedDate, setSelectedDate] = useState<string>(() => todayVietnamIso());
  const [todayIso, setTodayIso] = useState<string>(() => todayVietnamIso());
  const [apartments, setApartments] = useState<TelesaleApartmentItem[]>([]);
  const [contacts, setContacts] = useState<Record<string, TelesaleContactRecord>>({});
  const [todayLogs, setTodayLogs] = useState<TelesaleCallLogItem[]>([]);
  const [summary, setSummary] = useState<TelesaleDailySummary | null>(null);
  const [dailyTarget, setDailyTarget] = useState<number>(50);
  const [pendingSuggestions, setPendingSuggestions] = useState<TelesalePartnerSuggestion[]>([]);
  const [suggestionsByApartmentId, setSuggestionsByApartmentId] = useState<
    Record<string, TelesalePartnerSuggestion>
  >({});

  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [editingTarget, setEditingTarget] = useState<boolean>(false);
  const [targetInput, setTargetInput] = useState<string>("50");

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [viewMode, setViewMode] = useState<ViewMode>("phone");
  const [queueTab, setQueueTab] = useState<QueueTab>("priority");
  const [districtFilter, setDistrictFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [priceRangeFilter, setPriceRangeFilter] = useState<string>("all");
  const [customMinPrice, setCustomMinPrice] = useState<string>("");
  const [customMaxPrice, setCustomMaxPrice] = useState<string>("");
  const [availabilityFilter, setAvailabilityFilter] =
    useState<AvailabilityFilter>("all");
  const [sortMode, setSortMode] = useState<SortMode>("priority");
  const [hideCalledDoneToday, setHideCalledDoneToday] = useState<boolean>(false);
  const [page, setPage] = useState<number>(1);

  // Refs for stable zero-re-render callbacks
  const userRef = useRef(user);
  userRef.current = user;
  const userDataRef = useRef(userData);
  userDataRef.current = userData;
  const todayIsoRef = useRef(todayIso);
  todayIsoRef.current = todayIso;
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const apartmentsRef = useRef(apartments);
  apartmentsRef.current = apartments;
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  const pendingSuggestionsRef = useRef(pendingSuggestions);
  pendingSuggestionsRef.current = pendingSuggestions;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("queue") === "partner_suggestions") {
      setQueueTab("partner_suggestions");
    }
  }, []);

  const fetchDashboard = useCallback(
    async (options?: { forceRefresh?: boolean; date?: string }) => {
      const currentUser = userRef.current;
      if (!currentUser || !isAllowed) return;
      const targetDate = options?.date || selectedDateRef.current;
      const force = Boolean(options?.forceRefresh);
      if (force) setRefreshing(true);
      else setLoading(true);

      try {
        const token = await currentUser.getIdToken();
        const params = new URLSearchParams({ date: targetDate });
        if (force) params.set("refresh", "1");

        const res = await fetch(`/api/telesale?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Không thể tải bảng Telesale.");
        }
        setApartments(data.apartments || []);
        setContacts(data.contacts || {});
        setTodayLogs(data.todayLogs || []);
        setSummary(data.summary || null);
        setDailyTarget(Number(data.dailyTarget) || 50);
        setTargetInput(String(Number(data.dailyTarget) || 50));
        setPendingSuggestions(data.pendingPartnerSuggestions || []);
        setSuggestionsByApartmentId(data.partnerSuggestionsByApartmentId || {});
        if (data.today) setTodayIso(data.today);
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Lỗi tải dữ liệu Telesale",
          description:
            err instanceof Error ? err.message : "Vui lòng thử lại sau.",
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isAllowed, toast],
  );

  useEffect(() => {
    if (!authLoading && isAllowed) {
      void fetchDashboard({ date: selectedDate });
    } else if (!authLoading && !isAllowed) {
      setLoading(false);
    }
  }, [authLoading, isAllowed, selectedDate, fetchDashboard]);

  useEffect(() => {
    setPage(1);
  }, [
    deferredSearch,
    viewMode,
    queueTab,
    districtFilter,
    categoryFilter,
    availabilityFilter,
    sortMode,
    hideCalledDoneToday,
  ]);

  // Pre-compute normalized search text once per apartment snapshot (saves thousands of operations per keystroke)
  const searchIndexById = useMemo(() => {
    const map = new Map<string, { haystack: string; compact: string }>();
    for (const apt of apartments) {
      const publicCode = getPublicListingCode(apt.id, apt.publicNumber).toLowerCase();
      map.set(apt.id, {
        haystack: normalizeSearchText(
          [
            apt.title,
            apt.address,
            apt.district,
            apt.sourceCode,
            apt.landlordPhoneNumber,
            publicCode,
          ].join(" "),
        ),
        compact: `${apt.normalizedPhones.join(" ")} ${apt.sourceCode.toLowerCase()} ${publicCode}`,
      });
    }
    return map;
  }, [apartments]);

  const filteredApartments = useMemo(() => {
    const trimmed = deferredSearch.trim();
    const qNorm = trimmed ? normalizeSearchText(trimmed) : "";
    const qCompact = trimmed ? trimmed.replace(/\s+/g, "").toLowerCase() : "";
    const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];

    return apartments.filter((apt) => {
      if (districtFilter !== "all" && apt.district !== districtFilter) {
        return false;
      }
      if (categoryFilter !== "all" && apt.category !== categoryFilter) {
        return false;
      }
      if (priceRangeFilter !== "all") {
        const priceVal = Number(apt.price) || 0;
        if (priceRangeFilter === "custom") {
          const minP = customMinPrice.trim() ? Number(customMinPrice) : null;
          const maxP = customMaxPrice.trim() ? Number(customMaxPrice) : null;
          if (minP !== null && Number.isFinite(minP) && priceVal < minP) return false;
          if (maxP !== null && Number.isFinite(maxP) && priceVal > maxP) return false;
        } else {
          const [minStr, maxStr] = priceRangeFilter.split("-");
          const minP = minStr ? Number(minStr) : null;
          const maxP = maxStr ? Number(maxStr) : null;
          if (minP !== null && Number.isFinite(minP) && priceVal < minP) return false;
          if (maxP !== null && Number.isFinite(maxP) && priceVal > maxP) return false;
        }
      }
      if (availabilityFilter !== "all") {
        if (availabilityFilter === "expiring_soon") {
          if (
            apt.availabilityState !== "available" ||
            apt.daysSinceCheck === null ||
            apt.daysSinceCheck < 15
          ) {
            return false;
          }
        } else if (apt.availabilityState !== availabilityFilter) {
          return false;
        }
      }

      if (tokens.length > 0 || qCompact.length >= 2) {
        const indexed = searchIndexById.get(apt.id);
        const matchesCompact =
          qCompact.length >= 2 && Boolean(indexed?.compact.includes(qCompact));
        if (matchesCompact) return true;

        const contactNote = contacts[apt.primaryPhoneKey]?.note || "";
        const noteNorm = contactNote ? normalizeSearchText(contactNote) : "";
        const combined = noteNorm
          ? `${indexed?.haystack || ""} ${noteNorm}`
          : indexed?.haystack || "";

        if (!tokens.every((tok) => combined.includes(tok))) {
          return false;
        }
      }
      return true;
    });
  }, [
    apartments,
    searchIndexById,
    contacts,
    deferredSearch,
    districtFilter,
    categoryFilter,
    priceRangeFilter,
    customMinPrice,
    customMaxPrice,
    availabilityFilter,
  ]);

  const allGroupsBeforeQueue = useMemo(() => {
    const groupBy = viewMode === "sourceCode" ? "sourceCode" : "phone";
    return buildTelesaleGroups({
      apartments: filteredApartments,
      contactsByKey: contacts,
      groupBy,
      todayIso,
    });
  }, [filteredApartments, contacts, viewMode, todayIso]);

  const queueCounts = useMemo(() => {
    const counts: Record<QueueTab, number> = {
      priority: 0,
      partner_suggestions: 0,
      callback_due: 0,
      uncalled_today: 0,
      missed: 0,
      zalo_sent: 0,
      called_today: 0,
      bad_number: 0,
      all: allGroupsBeforeQueue.length,
    };

    for (const g of allGroupsBeforeQueue) {
      const disp = g.contact?.lastDisposition || "uncalled";
      if (disp !== "wrong_number" && disp !== "uncooperative") {
        if (!(g.calledToday && disp === "answered_verified")) {
          counts.priority += 1;
        }
      }
      if (g.apartments.some((a) => Boolean(suggestionsByApartmentId[a.id]))) {
        counts.partner_suggestions += 1;
      }
      if (disp === "callback_scheduled") counts.callback_due += 1;
      if (!g.calledToday && disp !== "wrong_number" && disp !== "uncooperative") {
        counts.uncalled_today += 1;
      }
      if (disp === "no_answer" || disp === "busy") counts.missed += 1;
      if (disp === "zalo_sent") counts.zalo_sent += 1;
      if (g.calledToday) counts.called_today += 1;
      if (disp === "wrong_number" || disp === "uncooperative") counts.bad_number += 1;
    }

    return counts;
  }, [allGroupsBeforeQueue, suggestionsByApartmentId]);

  const visibleGroups = useMemo(() => {
    const filtered = allGroupsBeforeQueue.filter((g) => {
      const disp = g.contact?.lastDisposition || "uncalled";
      if (
        hideCalledDoneToday &&
        g.calledToday &&
        (disp === "answered_verified" || disp === "zalo_sent")
      ) {
        return false;
      }

      switch (queueTab) {
        case "priority":
          return (
            disp !== "wrong_number" &&
            disp !== "uncooperative" &&
            !(g.calledToday && disp === "answered_verified")
          );
        case "partner_suggestions":
          return g.apartments.some((a) => Boolean(suggestionsByApartmentId[a.id]));
        case "callback_due":
          return disp === "callback_scheduled";
        case "uncalled_today":
          return (
            !g.calledToday &&
            disp !== "wrong_number" &&
            disp !== "uncooperative"
          );
        case "missed":
          return disp === "no_answer" || disp === "busy";
        case "zalo_sent":
          return disp === "zalo_sent";
        case "called_today":
          return g.calledToday;
        case "bad_number":
          return disp === "wrong_number" || disp === "uncooperative";
        default:
          return true;
      }
    });

    return [...filtered].sort((a, b) => {
      if (sortMode === "most_units") {
        return b.stats.total - a.stats.total || b.priorityScore - a.priorityScore;
      }
      if (sortMode === "most_unconfirmed") {
        return (
          b.stats.unconfirmed - a.stats.unconfirmed ||
          b.stats.total - a.stats.total
        );
      }
      if (sortMode === "oldest_call") {
        const ta = a.contact?.lastCalledAt ? Date.parse(a.contact.lastCalledAt) : 0;
        const tb = b.contact?.lastCalledAt ? Date.parse(b.contact.lastCalledAt) : 0;
        return ta - tb || b.stats.total - a.stats.total;
      }
      return b.priorityScore - a.priorityScore || b.stats.total - a.stats.total;
    });
  }, [
    allGroupsBeforeQueue,
    queueTab,
    hideCalledDoneToday,
    sortMode,
    suggestionsByApartmentId,
  ]);

  const flatApartments = useMemo(() => {
    if (viewMode !== "flat") return [];
    const visibleIds = new Set<string>();
    for (const g of visibleGroups) {
      for (const a of g.apartments) visibleIds.add(a.id);
    }
    return filteredApartments.filter((a) => {
      if (!visibleIds.has(a.id)) return false;
      if (queueTab === "partner_suggestions") {
        return Boolean(suggestionsByApartmentId[a.id]);
      }
      return true;
    });
  }, [
    viewMode,
    visibleGroups,
    filteredApartments,
    queueTab,
    suggestionsByApartmentId,
  ]);

  const currentPageSize = viewMode === "flat" ? FLAT_PAGE_SIZE : PAGE_SIZE;
  const totalItems =
    viewMode === "flat" ? flatApartments.length : visibleGroups.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / currentPageSize));
  const safePage = Math.min(page, totalPages);

  const pagedGroups = useMemo(() => {
    if (viewMode === "flat") return [];
    const start = (safePage - 1) * PAGE_SIZE;
    return visibleGroups.slice(start, start + PAGE_SIZE);
  }, [viewMode, visibleGroups, safePage]);

  const pagedFlatApartments = useMemo(() => {
    if (viewMode !== "flat") return [];
    const start = (safePage - 1) * FLAT_PAGE_SIZE;
    return flatApartments.slice(start, start + FLAT_PAGE_SIZE);
  }, [viewMode, flatApartments, safePage]);

  const handleCopyText = useCallback(
    (text: string, label: string) => {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        void navigator.clipboard.writeText(text);
        toast({ title: label });
      }
    },
    [toast],
  );

  const handleSaveTarget = async () => {
    if (!user) return;
    const nextVal = Math.max(1, Math.min(1000, Math.round(Number(targetInput) || 50)));
    setDailyTarget(nextVal);
    setSummary((prev) => (prev ? { ...prev, dailyTarget: nextVal } : prev));
    setEditingTarget(false);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/telesale/call", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mode: "update_target", dailyTarget: nextVal }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể cập nhật mục tiêu.");
      toast({ title: `Đã đặt mục tiêu ${nextVal} chủ nhà / ngày` });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi",
        description: err instanceof Error ? err.message : "Thử lại sau.",
      });
    }
  };

  // 0ms Optimistic Call Logging
  const handleLogCall = useCallback(
    async (params: {
      group: TelesaleGroup;
      disposition: TelesaleDisposition;
      note?: string;
      nextCallbackAt?: string | null;
    }) => {
      const currentUser = userRef.current;
      if (!currentUser) return;
      const { group, disposition, note, nextCallbackAt } = params;
      const today = todayIsoRef.current;
      const nowIso = new Date().toISOString();
      const actorName =
        userDataRef.current?.displayName ||
        currentUser.email ||
        "Admin";

      const prevContact = contactsRef.current[group.groupKey];
      const isMiss = disposition === "no_answer" || disposition === "busy";
      const optimisticContact: TelesaleContactRecord = {
        groupKey: group.groupKey,
        displayPhone: group.displayLabel,
        sourceCodes: group.sourceCodes,
        lastDisposition: disposition,
        lastCalledAt: nowIso,
        lastCalledDate: today,
        lastCalledByUid: currentUser.uid,
        lastCalledByName: actorName,
        nextCallbackAt:
          disposition === "callback_scheduled" ? nextCallbackAt || null : null,
        note: typeof note === "string" ? note : prevContact?.note || "",
        totalCalls: (prevContact?.totalCalls || 0) + 1,
        noAnswerStreak: isMiss ? (prevContact?.noAnswerStreak || 0) + 1 : 0,
        claimedByUid: currentUser.uid,
        claimedByName: actorName,
        claimedDate: today,
        updatedAt: nowIso,
      };

      // 1) Update UI immediately (0ms)
      setContacts((prev) => ({
        ...prev,
        [group.groupKey]: optimisticContact,
      }));
      if (selectedDateRef.current === today) {
        const meta = getDispositionMeta(disposition);
        setSummary((prev) => {
          if (!prev) return prev;
          const nextTotalCalls = prev.totalCalls + 1;
          const nextConnected = prev.connectedCalls + (meta.isConnected ? 1 : 0);
          return {
            ...prev,
            totalCalls: nextTotalCalls,
            uniqueContactsCalled:
              prevContact?.lastCalledDate === today
                ? prev.uniqueContactsCalled
                : prev.uniqueContactsCalled + 1,
            connectedCalls: nextConnected,
            connectedRate: Math.round((nextConnected / nextTotalCalls) * 100),
            verifiedDoneCount:
              prev.verifiedDoneCount +
              (disposition === "answered_verified" ? 1 : 0),
            noAnswerCount:
              prev.noAnswerCount + (disposition === "no_answer" ? 1 : 0),
            busyCount: prev.busyCount + (disposition === "busy" ? 1 : 0),
            wrongNumberCount:
              prev.wrongNumberCount + (disposition === "wrong_number" ? 1 : 0),
            zaloSentCount:
              prev.zaloSentCount + (disposition === "zalo_sent" ? 1 : 0),
            callbackScheduledCount:
              prev.callbackScheduledCount +
              (disposition === "callback_scheduled" ? 1 : 0),
          };
        });
      }
      toast({
        title: `Đã lưu: ${getDispositionMeta(disposition).label}`,
        description: `${group.displayLabel} (${group.stats.total} căn)`,
      });

      // 2) Sync to server in background & rollback on error
      try {
        const token = await currentUser.getIdToken();
        const res = await fetch("/api/telesale/call", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: "log_call",
            groupKey: group.groupKey,
            displayPhone: group.displayLabel,
            sourceCodes: group.sourceCodes,
            apartmentCount: group.stats.total,
            disposition,
            note,
            nextCallbackAt,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể lưu kết quả gọi.");
        if (data.log && selectedDateRef.current === today) {
          setTodayLogs((prev) => [data.log, ...prev]);
        }
      } catch (err) {
        // Rollback contact
        setContacts((prev) => {
          const next = { ...prev };
          if (prevContact) next[group.groupKey] = prevContact;
          else delete next[group.groupKey];
          return next;
        });
        toast({
          variant: "destructive",
          title: "Lưu thất bại (đã hoàn tác)",
          description: err instanceof Error ? err.message : "Thử lại sau.",
        });
      }
    },
    [toast],
  );

  // 0ms Optimistic Save Note
  const handleSaveNote = useCallback(
    async (group: TelesaleGroup, note: string) => {
      const currentUser = userRef.current;
      if (!currentUser) return;
      const prevContact = contactsRef.current[group.groupKey];
      const nowIso = new Date().toISOString();

      setContacts((prev) => ({
        ...prev,
        [group.groupKey]: {
          ...(prevContact || {
            groupKey: group.groupKey,
            displayPhone: group.displayLabel,
            sourceCodes: group.sourceCodes,
            lastDisposition: "uncalled",
            lastCalledAt: null,
            lastCalledDate: null,
            lastCalledByUid: null,
            lastCalledByName: null,
            nextCallbackAt: null,
            totalCalls: 0,
            noAnswerStreak: 0,
            claimedByUid: null,
            claimedByName: null,
            claimedDate: null,
          }),
          note,
          updatedAt: nowIso,
        },
      }));
      toast({ title: `Đã lưu ghi chú cho ${group.displayLabel}` });

      try {
        const token = await currentUser.getIdToken();
        const res = await fetch("/api/telesale/call", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: "save_note",
            groupKey: group.groupKey,
            displayPhone: group.displayLabel,
            sourceCodes: group.sourceCodes,
            note,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể lưu ghi chú.");
      } catch (err) {
        setContacts((prev) => {
          const next = { ...prev };
          if (prevContact) next[group.groupKey] = prevContact;
          else delete next[group.groupKey];
          return next;
        });
        toast({
          variant: "destructive",
          title: "Lỗi lưu ghi chú",
          description: err instanceof Error ? err.message : "Thử lại sau.",
        });
      }
    },
    [toast],
  );

  // 0ms Optimistic Claim / Unclaim
  const handleToggleClaim = useCallback(
    async (group: TelesaleGroup, claim: boolean) => {
      const currentUser = userRef.current;
      if (!currentUser) return;
      const prevContact = contactsRef.current[group.groupKey];
      const today = todayIsoRef.current;
      const nowIso = new Date().toISOString();
      const actorName =
        userDataRef.current?.displayName || currentUser.email || "Admin";

      setContacts((prev) => ({
        ...prev,
        [group.groupKey]: {
          ...(prevContact || {
            groupKey: group.groupKey,
            displayPhone: group.displayLabel,
            sourceCodes: group.sourceCodes,
            lastDisposition: "uncalled",
            lastCalledAt: null,
            lastCalledDate: null,
            lastCalledByUid: null,
            lastCalledByName: null,
            nextCallbackAt: null,
            note: "",
            totalCalls: 0,
            noAnswerStreak: 0,
          }),
          claimedByUid: claim ? currentUser.uid : null,
          claimedByName: claim ? actorName : null,
          claimedDate: claim ? today : null,
          updatedAt: nowIso,
        },
      }));

      try {
        const token = await currentUser.getIdToken();
        const res = await fetch("/api/telesale/call", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: claim ? "claim" : "unclaim",
            groupKey: group.groupKey,
            displayPhone: group.displayLabel,
            sourceCodes: group.sourceCodes,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể nhận/nhả nhóm.");
      } catch (err) {
        setContacts((prev) => {
          const next = { ...prev };
          if (prevContact) next[group.groupKey] = prevContact;
          else delete next[group.groupKey];
          return next;
        });
        toast({
          variant: "destructive",
          title: "Lỗi",
          description: err instanceof Error ? err.message : "Thử lại sau.",
        });
      }
    },
    [toast],
  );

  // 0ms Optimistic Apartment Status / Push Update
  const handleUpdateApartments = useCallback(
    async (params: {
      apartmentIds: string[];
      action: ApartmentQuickAction;
      group?: TelesaleGroup;
    }) => {
      const currentUser = userRef.current;
      if (!currentUser || params.apartmentIds.length === 0) return;

      const today = todayIsoRef.current;
      const idSet = new Set<string>(params.apartmentIds);
      const nextAvailabilityState: ApartmentAvailabilityState =
        params.action === "rented"
          ? "rented"
          : params.action === "unconfirmed"
            ? "unconfirmed"
            : "available";

      const previousAptsMap = new Map<string, TelesaleApartmentItem>();
      for (const apt of apartmentsRef.current) {
        if (idSet.has(apt.id)) previousAptsMap.set(apt.id, apt);
      }

      // 1) Update UI instantaneously (0ms)
      setApartments((prev) =>
        prev.map((apt) => {
          if (!idSet.has(apt.id)) return apt;
          return {
            ...apt,
            status: params.action === "rented" ? "rented" : "available",
            manualUnconfirmed: params.action === "unconfirmed",
            availabilityCheckedAt:
              params.action === "push_available" || params.action === "available"
                ? today
                : apt.availabilityCheckedAt,
            availabilityState: nextAvailabilityState,
            daysSinceCheck:
              params.action === "push_available" || params.action === "available"
                ? 0
                : apt.daysSinceCheck,
          };
        }),
      );

      setPendingSuggestions((prev) =>
        prev.filter((s) => !idSet.has(s.matchedApartmentId)),
      );
      setSuggestionsByApartmentId((prev) => {
        const next = { ...prev };
        idSet.forEach((id) => delete next[id]);
        return next;
      });

      if (selectedDateRef.current === today) {
        setSummary((prev) =>
          prev
            ? {
                ...prev,
                apartmentsUpdatedToday: prev.apartmentsUpdatedToday + idSet.size,
              }
            : prev,
        );
      }

      const actionLabel =
        params.action === "push_available"
          ? "Push + Còn trống"
          : params.action === "available"
            ? "Còn trống"
            : params.action === "unconfirmed"
              ? "Cần xác nhận"
              : "Tạm hết";

      toast({
        title: `Đã cập nhật ${idSet.size} căn → ${actionLabel}`,
        description: "Đang gửi gợi ý đồng bộ sang website đối tác.",
      });

      // 2) Persist in background (<180ms server response)
      try {
        const token = await currentUser.getIdToken();
        const res = await fetch("/api/telesale/apartment-status", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            apartmentIds: params.apartmentIds,
            action: params.action,
            groupKey: params.group?.groupKey || "",
            displayPhone: params.group?.displayLabel || "",
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể cập nhật trạng thái.");
      } catch (err) {
        // Rollback apartment state if server failed
        setApartments((prev) =>
          prev.map((apt) => previousAptsMap.get(apt.id) || apt),
        );
        toast({
          variant: "destructive",
          title: "Cập nhật thất bại (đã hoàn tác)",
          description: err instanceof Error ? err.message : "Thử lại sau.",
        });
      }
    },
    [toast],
  );

  // 0ms Optimistic Inline Price Update (also notifies partner!)
  const handleUpdatePrice = useCallback(
    async (params: {
      apartmentId: string;
      price: number;
      group?: TelesaleGroup;
    }) => {
      const currentUser = userRef.current;
      if (!currentUser) return;

      const prevApt = apartmentsRef.current.find((a) => a.id === params.apartmentId);
      setApartments((prev) =>
        prev.map((apt) =>
          apt.id === params.apartmentId ? { ...apt, price: params.price } : apt,
        ),
      );
      toast({
        title: `Đã cập nhật giá mới: ${params.price} triệu/tháng`,
        description: "Đã gửi gợi ý cập nhật giá sang website đối tác.",
      });

      try {
        const token = await currentUser.getIdToken();
        const res = await fetch("/api/telesale/apartment-status", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            apartmentIds: [params.apartmentId],
            action: "update_price",
            price: params.price,
            groupKey: params.group?.groupKey || "",
            displayPhone: params.group?.displayLabel || "",
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể sửa giá.");
      } catch (err) {
        if (prevApt) {
          setApartments((prev) =>
            prev.map((apt) => (apt.id === params.apartmentId ? prevApt : apt)),
          );
        }
        toast({
          variant: "destructive",
          title: "Lỗi cập nhật giá",
          description: err instanceof Error ? err.message : "Thử lại sau.",
        });
      }
    },
    [toast],
  );

  // 0ms Optimistic Inline Expected Available Date Update
  const handleUpdateExpectedDate = useCallback(
    async (params: {
      apartmentId: string;
      expectedAvailableDate: string;
      group?: TelesaleGroup;
    }) => {
      const currentUser = userRef.current;
      if (!currentUser) return;

      const cleaned = params.expectedAvailableDate.trim();
      const today = todayIsoRef.current;
      const prevApt = apartmentsRef.current.find((a) => a.id === params.apartmentId);

      setApartments((prev) =>
        prev.map((apt) => {
          if (apt.id !== params.apartmentId) return apt;
          const nextStatus: "available" | "rented" = cleaned
            ? cleaned > today
              ? "rented"
              : "available"
            : apt.status;
          const nextCheckedAt =
            cleaned && cleaned > today ? today : apt.availabilityCheckedAt;
          const availability = getApartmentAvailabilityStatus({
            status: nextStatus,
            availabilityCheckedAt: nextCheckedAt,
            expectedAvailableDate: cleaned,
            manualUnconfirmed: false,
            createdAt: apt.createdAtMs ? { seconds: Math.floor(apt.createdAtMs / 1000) } : null,
            updatedAt: apt.updatedAtMs ? { seconds: Math.floor(apt.updatedAtMs / 1000) } : null,
          } as Parameters<typeof getApartmentAvailabilityStatus>[0]);
          return {
            ...apt,
            status: nextStatus,
            manualUnconfirmed: false,
            availabilityCheckedAt: nextCheckedAt,
            expectedAvailableDate: cleaned,
            availabilityState: availability.state,
          };
        }),
      );

      toast({
        title: cleaned
          ? `Đã đặt dự kiến trống: ${cleaned.split("-").reverse().join("/")}`
          : "Đã xoá ngày dự kiến trống",
        description: cleaned
          ? "Mốc 20 ngày còn trống sẽ tự tính từ ngày dự kiến này."
          : "Trạng thái quay lại tính theo ngày xác minh gần nhất.",
      });

      try {
        const token = await currentUser.getIdToken();
        const res = await fetch("/api/telesale/apartment-status", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            apartmentIds: [params.apartmentId],
            action: "update_expected_date",
            expectedAvailableDate: cleaned,
            groupKey: params.group?.groupKey || "",
            displayPhone: params.group?.displayLabel || "",
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể cập nhật ngày dự kiến trống.");
      } catch (err) {
        if (prevApt) {
          setApartments((prev) =>
            prev.map((apt) => (apt.id === params.apartmentId ? prevApt : apt)),
          );
        }
        toast({
          variant: "destructive",
          title: "Lỗi cập nhật ngày dự kiến trống",
          description: err instanceof Error ? err.message : "Thử lại sau.",
        });
      }
    },
    [toast],
  );

  // 0ms Optimistic Partner Suggestion Resolution
  const handleResolveSuggestion = useCallback(
    async (params: {
      suggestion: TelesalePartnerSuggestion;
      decision: "apply_push" | "apply_status" | "dismiss";
    }) => {
      const currentUser = userRef.current;
      if (!currentUser) return;
      const { suggestion, decision } = params;
      const today = todayIsoRef.current;
      const prevApt = suggestion.matchedApartmentId
        ? apartmentsRef.current.find((a) => a.id === suggestion.matchedApartmentId)
        : undefined;

      // 1) Optimistic UI update
      if (decision !== "dismiss" && suggestion.matchedApartmentId) {
        const isPriceChange =
          suggestion.action === "price_change" && decision !== "apply_push";
        const shouldPush =
          decision === "apply_push" ||
          suggestion.action === "push" ||
          suggestion.suggestedPush;
        const nextState: ApartmentAvailabilityState = shouldPush
          ? "available"
          : suggestion.nextState;

        setApartments((prev) =>
          prev.map((apt) => {
            if (apt.id !== suggestion.matchedApartmentId) return apt;
            if (isPriceChange) {
              return {
                ...apt,
                ...(suggestion.price > 0 ? { price: suggestion.price } : {}),
              };
            }
            return {
              ...apt,
              status: nextState === "rented" ? "rented" : "available",
              manualUnconfirmed: nextState === "unconfirmed",
              availabilityCheckedAt:
                nextState === "available" ? today : apt.availabilityCheckedAt,
              availabilityState: nextState,
              daysSinceCheck: nextState === "available" ? 0 : apt.daysSinceCheck,
            };
          }),
        );
      }

      setPendingSuggestions((prev) => prev.filter((s) => s.id !== suggestion.id));
      if (suggestion.matchedApartmentId) {
        setSuggestionsByApartmentId((prev) => {
          const next = { ...prev };
          delete next[suggestion.matchedApartmentId];
          return next;
        });
      }

      toast({
        title:
          decision === "dismiss"
            ? "Đã bỏ qua gợi ý đối tác"
            : decision === "apply_push"
              ? "Đã Push theo gợi ý đối tác"
              : suggestion.action === "price_change"
                ? `Đã đồng bộ giá mới ${suggestion.price} tr`
                : "Đã đồng bộ trạng thái theo gợi ý đối tác",
      });

      // 2) Persist in background
      try {
        const token = await currentUser.getIdToken();
        const res = await fetch(
          `/api/partner-sync/status-reminders/${suggestion.id}/resolve`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ decision }),
          },
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể xử lý gợi ý.");
      } catch (err) {
        if (prevApt) {
          setApartments((prev) =>
            prev.map((apt) => (apt.id === prevApt.id ? prevApt : apt)),
          );
        }
        setPendingSuggestions((prev) => [suggestion, ...prev]);
        if (suggestion.matchedApartmentId) {
          setSuggestionsByApartmentId((prev) => ({
            ...prev,
            [suggestion.matchedApartmentId]: suggestion,
          }));
        }
        toast({
          variant: "destructive",
          title: "Lỗi xử lý gợi ý (đã hoàn tác)",
          description: err instanceof Error ? err.message : "Thử lại sau.",
        });
      }
    },
    [toast],
  );

  const handleBulkResolveSuggestions = async (
    decision: "apply_auto" | "apply_push",
  ) => {
    const currentUser = userRef.current;
    const currentSuggestions = pendingSuggestionsRef.current;
    if (!currentUser || currentSuggestions.length === 0) return;
    setBusyKey("bulk_suggestions");
    try {
      const token = await currentUser.getIdToken();
      const res = await fetch("/api/partner-sync/status-reminders/bulk-resolve", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ids: currentSuggestions.map((s) => s.id),
          decision,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể xử lý hàng loạt.");

      toast({
        title: `Đã đồng bộ ${data.appliedCount || 0} gợi ý từ đối tác`,
        description:
          data.skippedCount > 0
            ? `Bỏ qua ${data.skippedCount} mục chưa khớp ID.`
            : undefined,
      });
      await fetchDashboard({ forceRefresh: false });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lỗi xử lý hàng loạt",
        description: err instanceof Error ? err.message : "Thử lại sau.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-slate-600">
        <Loader2 className="h-7 w-7 animate-spin text-slate-500" />
        <p className="text-sm font-medium">Đang tải bảng Telesale...</p>
      </div>
    );
  }

  if (!isAllowed) {
    return (
      <Card className="mx-auto max-w-lg border-red-200 bg-red-50">
        <CardContent className="p-6 text-center text-sm text-red-700">
          Chỉ Admin hoặc Giám đốc mới có quyền truy cập Bảng Telesale kiểm phòng.
        </CardContent>
      </Card>
    );
  }

  const targetProgressPercent = Math.min(
    100,
    Math.round(
      ((summary?.uniqueContactsCalled || 0) / Math.max(1, dailyTarget)) * 100,
    ),
  );

  return (
    <div className="mx-auto max-w-7xl space-y-4 pb-12">
      {/* Compact Header */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-slate-900 md:text-xl">
            <PhoneCall className={cn("h-5 w-5", BRAND_ACCENT_TEXT)} />
            Telesale kiểm phòng
          </h1>
          <p className="text-xs text-slate-500">
            <strong className="text-slate-800">
              {apartments.length.toLocaleString("vi-VN")}
            </strong>{" "}
            căn hộ ·{" "}
            <strong className="text-slate-800">
              {allGroupsBeforeQueue.length.toLocaleString("vi-VN")}
            </strong>{" "}
            nhóm {viewMode === "sourceCode" ? "mã nguồn" : "SĐT"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5">
            <Calendar className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value || todayIso)}
              className="text-xs font-medium text-slate-800 focus:outline-none"
            />
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchDashboard({ forceRefresh: true })}
            disabled={refreshing}
            className="h-8 gap-1.5 bg-white text-xs"
          >
            <RefreshCw
              className={cn("h-3.5 w-3.5", refreshing && "animate-spin")}
            />
            Làm mới
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              downloadCsvFile(
                `telesale-danh-sach-${selectedDate}.csv`,
                buildTelesaleCsv(visibleGroups),
              )
            }
            className="h-8 gap-1.5 bg-white text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            Xuất DS ({visibleGroups.length})
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              downloadCsvFile(
                `telesale-bao-cao-${selectedDate}.csv`,
                buildDailyReportCsv(todayLogs),
              )
            }
            className="h-8 gap-1.5 bg-white text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            Báo cáo ngày
          </Button>
        </div>
      </div>

      {/* Unified Horizontal Metric Bar */}
      <div className="grid grid-cols-2 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:grid-cols-5 lg:divide-x lg:divide-y-0">
        <div className="col-span-2 space-y-1.5 px-4 py-3 lg:col-span-1">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1 font-medium text-slate-500">
              <Target className="h-3.5 w-3.5" />
              Mục tiêu ngày
            </span>
            {editingTarget ? (
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  className="h-5 w-14 rounded border border-slate-300 px-1 text-xs font-semibold"
                />
                <button
                  type="button"
                  onClick={handleSaveTarget}
                  className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-white"
                >
                  Lưu
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setEditingTarget(true)}
                className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-400 hover:text-slate-700"
              >
                /{dailyTarget}
                <Pencil className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-lg font-bold text-slate-900">
              {summary?.uniqueContactsCalled || 0}{" "}
              <span className="text-xs font-normal text-slate-500">
                ({summary?.totalCalls || 0} lượt)
              </span>
            </span>
            <span className="text-xs font-semibold text-emerald-700">
              {targetProgressPercent}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all"
              style={{ width: `${targetProgressPercent}%` }}
            />
          </div>
        </div>

        <div className="px-4 py-3">
          <p className="text-xs font-medium text-slate-500">Tỷ lệ kết nối</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {summary?.connectedRate || 0}%
          </p>
          <p className="text-[11px] text-emerald-700">
            {summary?.verifiedDoneCount || 0} SĐT xác nhận xong
          </p>
        </div>

        <div className="px-4 py-3">
          <p className="text-xs font-medium text-slate-500">Căn đã cập nhật</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {summary?.apartmentsUpdatedToday || 0}
          </p>
          <p className="text-[11px] text-slate-500">
            Zalo {summary?.zaloSentCount || 0} · K.nghe{" "}
            {(summary?.noAnswerCount || 0) + (summary?.busyCount || 0)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setQueueTab("callback_due")}
          className="px-4 py-3 text-left transition-colors hover:bg-slate-50"
        >
          <p className="flex items-center gap-1 text-xs font-medium text-slate-500">
            <CalendarClock className="h-3.5 w-3.5 text-sky-600" />
            Hẹn gọi lại
          </p>
          <p className="mt-1 text-lg font-bold text-sky-700">
            {summary?.callbacksDueNow || 0}
          </p>
          <p className="text-[11px] text-slate-500">
            Sai số {summary?.wrongNumberCount || 0} · Chặn{" "}
            {summary?.uncooperativeCount || 0}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setQueueTab("partner_suggestions")}
          className="px-4 py-3 text-left transition-colors hover:bg-slate-50"
        >
          <p className="flex items-center gap-1 text-xs font-medium text-slate-500">
            <ArrowLeftRight className="h-3.5 w-3.5 text-sky-600" />
            Gợi ý đối tác
          </p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {pendingSuggestions.length}
          </p>
          <p className="text-[11px] text-sky-700">
            {pendingSuggestions.length > 0 ? "Bấm xem hàng chờ" : "Đã đồng bộ hết"}
          </p>
        </button>
      </div>

      {/* Staff Progress Strip */}
      {summary && summary.byStaff.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs">
          <span className="flex items-center gap-1 font-semibold text-slate-600">
            <Users className="h-3.5 w-3.5 text-slate-400" />
            Nhân sự:
          </span>
          {summary.byStaff.map((staff) => (
            <span
              key={staff.uid}
              className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-2 py-0.5 text-slate-700 ring-1 ring-slate-200"
            >
              <strong className="text-slate-900">{staff.name}</strong>
              <span>{staff.calls} gọi</span>
              <span className="text-emerald-700">· {staff.verified} xong</span>
              <span className="text-slate-500">· {staff.apartmentsUpdated} căn</span>
            </span>
          ))}
        </div>
      )}

      {/* Compact Partner Suggestions Banner */}
      {pendingSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-sky-950">
            <ArrowLeftRight className="h-4 w-4 text-sky-600" />
            <span>
              Có <strong>{pendingSuggestions.length}</strong> gợi ý cập nhật / Push / Giá
              từ website đối tác chờ xác nhận đồng bộ chéo.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyKey === "bulk_suggestions"}
              onClick={() => handleBulkResolveSuggestions("apply_auto")}
              className="h-7 border-sky-300 bg-white px-2.5 text-xs font-medium text-sky-800 hover:bg-sky-100"
            >
              {busyKey === "bulk_suggestions" && (
                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
              )}
              Áp dụng tất cả
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busyKey === "bulk_suggestions"}
              onClick={() => handleBulkResolveSuggestions("apply_push")}
              className="h-7 bg-sky-600 px-2.5 text-xs font-semibold text-white hover:bg-sky-700"
            >
              Push tất cả theo gợi ý
            </Button>
            <Link
              href={`/${ADMIN_PATH}/partner-sync?tab=reminders`}
              className="inline-flex h-7 items-center rounded-md px-2 text-xs font-medium text-sky-700 hover:underline"
            >
              Chi tiết →
            </Link>
          </div>
        </div>
      )}

      {/* Search & Filters Card */}
      <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm SĐT, mã nguồn, mã HR-..., địa chỉ, tòa nhà hoặc ghi chú..."
              className="h-8 bg-white pl-9 pr-8 text-xs md:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1">
              <MapPin className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={districtFilter}
                onChange={(e) => setDistrictFilter(e.target.value)}
                className="bg-white font-medium text-slate-700 focus:outline-none"
              >
                <option value="all">Tất cả quận</option>
                {HANOI_DISTRICTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1">
              <Layers className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="bg-white font-medium text-slate-700 focus:outline-none"
              >
                <option value="all">Loại hình</option>
                {APARTMENT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.shortLabel}
                  </option>
                ))}
              </select>
            </div>

            <select
              value={priceRangeFilter}
              onChange={(e) => {
                setPriceRangeFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700 focus:outline-none"
            >
              <option value="all">Tất cả mức giá</option>
              {PRICE_RANGES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Tự nhập khoảng giá...</option>
            </select>

            {priceRangeFilter === "custom" && (
              <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5">
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  placeholder="Từ (tr)"
                  value={customMinPrice}
                  onChange={(e) => {
                    setCustomMinPrice(e.target.value);
                    setPage(1);
                  }}
                  className="h-5 w-14 bg-transparent text-xs font-medium text-slate-800 outline-none"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  placeholder="Đến (tr)"
                  value={customMaxPrice}
                  onChange={(e) => {
                    setCustomMaxPrice(e.target.value);
                    setPage(1);
                  }}
                  className="h-5 w-16 bg-transparent text-xs font-medium text-slate-800 outline-none"
                />
              </div>
            )}

            <select
              value={availabilityFilter}
              onChange={(e) =>
                setAvailabilityFilter(e.target.value as AvailabilityFilter)
              }
              className="rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700 focus:outline-none"
            >
              <option value="all">Trạng thái phòng</option>
              <option value="available">Đang trống</option>
              <option value="expiring_soon">Sắp hết hạn (15–20 ngày)</option>
              <option value="unconfirmed">Cần xác nhận</option>
              <option value="rented">Tạm hết</option>
            </select>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-slate-700 focus:outline-none"
            >
              <option value="priority">Ưu tiên gọi</option>
              <option value="most_units">Nhiều căn nhất</option>
              <option value="most_unconfirmed">Nhiều căn cần XN</option>
              <option value="oldest_call">Lâu chưa gọi</option>
            </select>

            <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
              {(
                [
                  { id: "phone", label: "Theo SĐT" },
                  { id: "sourceCode", label: "Mã nguồn" },
                  { id: "flat", label: "Từng căn" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  className={cn(
                    "rounded px-2.5 py-1 text-xs font-medium transition-colors",
                    viewMode === m.id
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-500 hover:text-slate-900",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Queue Tabs + Hide Done Checkbox */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {QUEUE_TABS.map((tab) => {
              const active = queueTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueTab(tab.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
                    active
                      ? "border-slate-900 bg-slate-900 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                  )}
                >
                  {tab.label}
                  <span
                    className={cn(
                      "rounded-full px-1 text-[11px]",
                      active ? "bg-white/20 text-white" : "text-slate-400",
                    )}
                  >
                    {queueCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={hideCalledDoneToday}
              onChange={(e) => setHideCalledDoneToday(e.target.checked)}
              className="rounded border-slate-300"
            />
            Ẩn đã xong hôm nay
          </label>
        </div>
      </div>

      {/* Main Content List */}
      {totalItems === 0 ? (
        <Card className="border-slate-200 bg-white">
          <CardContent className="p-10 text-center text-sm text-slate-500">
            Không có nhóm hoặc căn hộ nào khớp với bộ lọc hiện tại.
          </CardContent>
        </Card>
      ) : viewMode === "flat" ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="divide-y divide-slate-100">
            {pagedFlatApartments.map((apt) => {
              const publicCode = getPublicListingCode(apt.id, apt.publicNumber);
              const catMeta = getApartmentCategoryMeta(apt.category);
              const suggestion = suggestionsByApartmentId[apt.id];

              return (
                <div key={apt.id} className="hover:bg-slate-50/60">
                  <div className="flex flex-col gap-2 px-4 py-2.5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      {apt.sourceCode && (
                        <span className="inline-flex items-center gap-1 rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                          <BookOpen className="h-3 w-3" />
                          {apt.sourceCode}
                        </span>
                      )}
                      <span className="font-mono text-[11px] font-semibold text-slate-500">
                        {publicCode}
                      </span>
                      <span className="truncate font-semibold text-slate-900">
                        {apt.address || apt.title}
                      </span>
                      <span className="text-slate-500">
                        {catMeta.shortLabel} · {getRoomLabel(apt.roomType)} ·{" "}
                        {apt.area}m² · {apt.district} ·{" "}
                        <strong className="text-slate-800">{apt.price} tr</strong>
                      </span>
                      {apt.normalizedPhones[0] && (
                        <a
                          href={`tel:${apt.normalizedPhones[0]}`}
                          className="font-semibold text-slate-800 hover:underline"
                        >
                          {apt.normalizedPhones[0]}
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <label
                        title="Dự kiến ngày trống (mốc 20 ngày còn trống tính từ ngày này)"
                        className={cn(
                          "inline-flex h-7 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium",
                          apt.expectedAvailableDate
                            ? "border-sky-300 bg-sky-50 text-sky-900"
                            : "border-slate-200 bg-white text-slate-500",
                        )}
                      >
                        <span className="text-[10px] font-semibold">DK:</span>
                        <input
                          type="date"
                          value={apt.expectedAvailableDate || ""}
                          onChange={(e) =>
                            void handleUpdateExpectedDate({
                              apartmentId: apt.id,
                              expectedAvailableDate: e.target.value,
                            })
                          }
                          className="h-5 w-[108px] bg-transparent text-[11px] font-medium outline-none cursor-pointer"
                        />
                        {apt.expectedAvailableDate && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleUpdateExpectedDate({
                                apartmentId: apt.id,
                                expectedAvailableDate: "",
                              })
                            }
                            title="Xoá ngày dự kiến trống"
                            className="text-sky-600 hover:text-rose-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateApartments({
                            apartmentIds: [apt.id],
                            action: "push_available",
                          })
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <ArrowUpCircle className="h-3 w-3" />
                        Push
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateApartments({
                            apartmentIds: [apt.id],
                            action: "available",
                          })
                        }
                        className={cn(
                          "inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium",
                          apt.availabilityState === "available"
                            ? "border-emerald-500 bg-emerald-50 font-semibold text-emerald-700"
                            : "border-slate-200 bg-white text-slate-700",
                        )}
                      >
                        Trống
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateApartments({
                            apartmentIds: [apt.id],
                            action: "unconfirmed",
                          })
                        }
                        className={cn(
                          "inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium",
                          apt.availabilityState === "unconfirmed"
                            ? "border-amber-500 bg-amber-50 font-semibold text-amber-800"
                            : "border-slate-200 bg-white text-slate-700",
                        )}
                      >
                        Xác nhận
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateApartments({
                            apartmentIds: [apt.id],
                            action: "rented",
                          })
                        }
                        className={cn(
                          "inline-flex h-7 items-center rounded-md border px-2 text-xs font-medium",
                          apt.availabilityState === "rented"
                            ? "border-slate-500 bg-slate-200 font-semibold text-slate-800"
                            : "border-slate-200 bg-white text-slate-700",
                        )}
                      >
                        Hết
                      </button>
                      <Link
                        href={`/${ADMIN_PATH}/apartments/${apt.id}/edit`}
                        target="_blank"
                        className="inline-flex h-7 items-center rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-500 hover:bg-slate-50"
                      >
                        <Pencil className="h-3 w-3" />
                      </Link>
                      <Link
                        href={`/apartments/${apt.id}`}
                        target="_blank"
                        className="inline-flex h-7 items-center rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-500 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>

                  {suggestion && (
                    <div className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50/70 px-3 py-1.5 text-xs">
                      <span className="font-medium text-sky-900">
                        Đối tác gợi ý:{" "}
                        {suggestion.action === "price_change"
                          ? `Đổi giá → ${suggestion.price} tr`
                          : suggestion.suggestedPush ||
                              suggestion.action === "push"
                            ? "Push & Còn trống"
                            : suggestion.nextState === "rented"
                              ? "Tạm hết"
                              : suggestion.nextState === "unconfirmed"
                                ? "Cần xác nhận"
                                : "Còn trống"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleResolveSuggestion({
                              suggestion,
                              decision:
                                suggestion.action !== "price_change" &&
                                (suggestion.suggestedPush ||
                                  suggestion.action === "push")
                                  ? "apply_push"
                                  : "apply_status",
                            })
                          }
                          className="inline-flex h-6 items-center gap-1 rounded bg-sky-600 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-700"
                        >
                          <Check className="h-3 w-3" />
                          {suggestion.action === "price_change"
                            ? "Áp dụng giá"
                            : suggestion.suggestedPush ||
                                suggestion.action === "push"
                              ? "Push theo"
                              : "Áp dụng"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleResolveSuggestion({
                              suggestion,
                              decision: "dismiss",
                            })
                          }
                          className="inline-flex h-6 items-center rounded border border-sky-200 bg-white px-2 text-[11px] text-slate-600"
                        >
                          Bỏ qua
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {pagedGroups.map((group) => (
            <TelesaleGroupCard
              key={group.groupKey}
              group={group}
              siteName={SITE_NAME}
              currentUid={user?.uid || ""}
              todayIso={todayIso}
              busyKey={null}
              suggestionsByApartmentId={suggestionsByApartmentId}
              onLogCall={handleLogCall}
              onSaveNote={handleSaveNote}
              onToggleClaim={handleToggleClaim}
              onUpdateApartments={handleUpdateApartments}
              onUpdatePrice={handleUpdatePrice}
              onUpdateExpectedDate={handleUpdateExpectedDate}
              onResolveSuggestion={handleResolveSuggestion}
              onCopyText={handleCopyText}
            />
          ))}
        </div>
      )}

      {/* Pagination Bar */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs shadow-sm">
          <span className="text-slate-600">
            Trang <strong className="text-slate-900">{safePage}</strong> /{" "}
            {totalPages} · Tổng{" "}
            <strong className="text-slate-900">{totalItems}</strong>{" "}
            {viewMode === "flat" ? "căn hộ" : "nhóm"}
          </span>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage <= 1}
              onClick={() => {
                setPage((p) => Math.max(1, p - 1));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="h-7 gap-1 bg-white text-xs"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Trước
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={safePage >= totalPages}
              onClick={() => {
                setPage((p) => Math.min(totalPages, p + 1));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className="h-7 gap-1 bg-white text-xs"
            >
              Sau
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
