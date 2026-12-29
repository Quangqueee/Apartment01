"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { doc, deleteDoc } from "firebase/firestore";
import { formatDistanceToNow } from "date-fns";
import { vi } from "date-fns/locale";
import {
  Search,
  ClipboardCopy,
  User,
  Calendar,
  FileText,
  Phone,
  CheckCircle2,
  Loader2,
  Trash2,
  Download,
  UserPlus,
  RefreshCcw,
  ShieldAlert,
  Lock,
  Unlock,
  ChevronLeft,
  ChevronRight,
  Users,
  ShieldCheck,
} from "lucide-react";
import { db } from "@/firebase";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { watchDoc } from "@/lib/firestore-listener";
import { accessApi, customerAccessApi, operationsApi } from "@/lib/access-client";
import {
  CUSTOMER_STATUS_LABELS,
  extractPreferenceProfile,
  summarizePreferenceProfile,
  type OperationCustomer,
} from "@/lib/customer-operations";
import { PRICE_RANGES } from "@/lib/constants";
import {
  CustomerPreferenceModal,
  type CustomerPreferenceDetailTarget,
} from "@/components/customer-preference-modal";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type UserData = {
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  phoneNumber?: string;
  dob?: string;
  gender?: string;
  interests?: string;
  preferredDistrict?: string;
  preferredDistricts?: string[];
  preferredCategories?: string[];
  preferredRoomTypes?: string[];
  preferredBudget?: string;
  preferredMoveInDate?: string;
  preferredAmenities?: string[];
  preferenceNotes?: string;
  ownerAdminId?: string;
  canManage?: boolean;
  canExport?: boolean;
  ctvIntroduction?: string;
  role?: "user" | "collaborator" | "admin" | "landlord" | "director" | "agent";
  requestStatus?: "pending" | string;
  createdAt?: { seconds: number; nanoseconds?: number } | string | number | null;
  lastActiveAt?: { seconds: number; nanoseconds?: number } | null;
  disabled?: boolean;
  hasAuth?: boolean;
};

function toEpochSeconds(
  value: { seconds: number; nanoseconds?: number } | string | number | null | undefined,
): number {
  if (!value) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms / 1000 : 0;
  }
  return typeof value.seconds === "number" ? value.seconds : 0;
}

type DirectorRoleChoice = "user" | "collaborator" | "landlord" | "agent" | "admin";
type AdminRoleChoice = "user" | "collaborator" | "landlord" | "agent";
type CustomerSourceFilter = "all" | "account" | "ctv" | "guest" | "manual";

const ROLE_LABELS: Record<string, string> = {
  director: "Giám đốc",
  admin: "Admin",
  agent: "CTV dẫn khách",
  collaborator: "CTV",
  landlord: "Chủ nhà",
  user: "Khách hàng",
};

const SOURCE_LABELS: Record<string, string> = {
  account: "Tài khoản web",
  ctv: "CTV gửi khách",
  guest: "Khách vãng lai",
  manual: "Admin nhập",
};

const SOURCE_BADGE_CLASS: Record<string, string> = {
  account: "bg-blue-50 text-blue-700 border-blue-200",
  ctv: "bg-purple-50 text-purple-700 border-purple-200",
  guest: "bg-amber-50 text-amber-700 border-amber-200",
  manual: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

const ACCOUNTS_PAGE_SIZE = 20;
const CUSTOMERS_PAGE_SIZE = 25;

function escapeCsvCell(value: string) {
  const safe = /^[=+@\-\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

function getRoleBadgeClass(role?: string) {
  if (role === "director") return "bg-red-50 text-red-700 border-red-200";
  if (role === "admin") return "bg-indigo-50 text-indigo-700 border-indigo-200";
  if (role === "agent") return "bg-teal-50 text-teal-700 border-teal-200";
  if (role === "collaborator") return "bg-blue-50 text-blue-700 border-blue-200";
  if (role === "landlord") return "bg-amber-50 text-amber-700 border-amber-200";
  return "bg-gray-50 text-gray-700 border-gray-200";
}

function normalizeZaloPhone(phone?: string) {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("84") && digits.length >= 10) return `0${digits.slice(2)}`;
  return digits;
}

function AgentAssignedCustomersView() {
  const { user, userData } = useAuth();
  const { toast } = useToast();
  const [rows, setRows] = useState<OperationCustomer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<CustomerSourceFilter>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [noteTarget, setNoteTarget] = useState<OperationCustomer | null>(null);
  const [noteStatus, setNoteStatus] = useState<string>("new");
  const [noteDraft, setNoteDraft] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [search]);

  const loadCustomers = useCallback(
    async (manual = false) => {
      if (!user || !userData) return;
      if (manual) setRefreshing(true);
      else setLoading(true);
      try {
        const filters: Record<string, string> = {};
        if (debouncedSearch) filters.search = debouncedSearch;
        if (sourceFilter !== "all") filters.source = sourceFilter;
        if (statusFilter !== "all") filters.status = statusFilter;
        const res = await operationsApi("customers", {
          filters,
          page,
          pageSize: CUSTOMERS_PAGE_SIZE,
          workOnly: false,
        });
        setRows((res.rows || []) as OperationCustomer[]);
        setTotal(typeof res.total === "number" ? res.total : 0);
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Không thể tải danh sách khách được giao",
          description: err instanceof Error ? err.message : "Vui lòng thử lại.",
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user, userData, debouncedSearch, sourceFilter, statusFilter, page, toast],
  );

  useEffect(() => {
    void loadCustomers(false);
  }, [loadCustomers]);

  useEffect(() => {
    if (!user) return;
    const unsubscribe = watchDoc(
      doc(db, "customerAccessState", "records"),
      () => void loadCustomers(true),
      () => {},
    );
    return () => unsubscribe();
  }, [user, loadCustomers]);

  const saveWorkUpdate = async (
    c: OperationCustomer,
    nextStatus: string,
    nextCareNotes?: string,
  ) => {
    if (busyKey || nextStatus === "untracked") return;
    setBusyKey(c.key);
    try {
      await operationsApi("work-update", {
        key: c.key,
        revision: c.revision,
        status: nextStatus,
        ...(nextCareNotes !== undefined ? { careNotes: nextCareNotes } : {}),
      });
      toast({ title: "Đã cập nhật chăm sóc khách hàng" });
      setNoteTarget(null);
      await loadCustomers(true);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Không thể cập nhật",
        description: err instanceof Error ? err.message : "Vui lòng tải lại.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / CUSTOMERS_PAGE_SIZE));

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="font-headline text-3xl font-bold tracking-tight text-gray-900">
              Khách hàng được phân công
            </h2>
            <Badge variant="outline" className="border-teal-200 bg-teal-50 text-teal-700">
              {total} khách
            </Badge>
          </div>
          <p className="mt-1 text-sm text-gray-500">
            Chỉ hiển thị khách hàng được Admin/Giám đốc giao cho bạn dẫn xem và chăm sóc.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadCustomers(true)}
          disabled={refreshing}
        >
          <RefreshCcw className={`mr-2 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          Tải lại
        </Button>
      </div>

      <div className="space-y-4 rounded-xl border border-gray-100 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative w-full lg:max-w-sm">
            <Input
              placeholder="Tìm tên khách, SĐT, email, CTV..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-gray-50 pr-10"
            />
            <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "Tất cả nguồn"],
                ["ctv", "CTV gửi"],
                ["account", "Tài khoản web"],
                ["guest", "Vãng lai"],
                ["manual", "Admin nhập"],
              ] as const
            ).map(([val, label]) => (
              <Button
                key={val}
                size="sm"
                variant={sourceFilter === val ? "default" : "outline"}
                className="h-8 text-xs"
                onClick={() => {
                  setSourceFilter(val);
                  setPage(1);
                }}
              >
                {label}
              </Button>
            ))}
          </div>

          <Select
            value={statusFilter}
            onValueChange={(v) => {
              setStatusFilter(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-8 w-full text-xs lg:ml-auto lg:w-[175px]">
              <SelectValue placeholder="Tiến độ chăm sóc" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Mọi tiến độ</SelectItem>
              {Object.entries(CUSTOMER_STATUS_LABELS)
                .filter(([k]) => k !== "untracked")
                .map(([v, label]) => (
                  <SelectItem key={v} value={v}>
                    {label}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>

        {/* Desktop Table */}
        <div className="hidden overflow-hidden rounded-lg border border-gray-100 md:block">
          <Table>
            <TableHeader>
              <TableRow className="bg-gray-50/70">
                <TableHead>Khách hàng</TableHead>
                <TableHead>Liên hệ nhanh</TableHead>
                <TableHead>Nhu cầu &amp; Ghi chú chăm sóc</TableHead>
                <TableHead>Tiến độ chăm sóc</TableHead>
                <TableHead className="text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-28 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-28 text-center text-gray-400">
                    Chưa có khách hàng nào được phân công phù hợp bộ lọc.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((c) => {
                  const zaloPhone = normalizeZaloPhone(c.phoneNumber);
                  return (
                    <TableRow key={c.key} className="hover:bg-slate-50/70">
                      <TableCell>
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-gray-900">
                            {c.displayName || "Chưa có tên khách"}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${SOURCE_BADGE_CLASS[c.source] || ""}`}
                            >
                              {SOURCE_LABELS[c.source] || c.source}
                            </Badge>
                            {c.referralName && (
                              <span className="text-[11px] font-medium text-purple-600">
                                CTV: {c.referralName}
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1 text-sm">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-blue-600">
                              {c.phoneNumber || "--"}
                            </span>
                            {c.phoneNumber && (
                              <>
                                <ClipboardCopy
                                  className="h-3.5 w-3.5 cursor-pointer text-gray-400 hover:text-blue-600"
                                  onClick={() => {
                                    navigator.clipboard.writeText(c.phoneNumber);
                                    toast({ title: "Đã sao chép SĐT khách" });
                                  }}
                                />
                                {zaloPhone && (
                                  <a
                                    href={`https://zalo.me/${zaloPhone}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-600 hover:bg-blue-100"
                                  >
                                    Zalo
                                  </a>
                                )}
                              </>
                            )}
                          </div>
                          {c.email && <p className="text-xs text-gray-500">{c.email}</p>}
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[260px]">
                        <div className="space-y-1 text-xs">
                          {c.needs ? (
                            <p className="line-clamp-2 text-gray-700">{c.needs}</p>
                          ) : (
                            <span className="italic text-gray-300">Chưa ghi nhu cầu</span>
                          )}
                          {c.careNotes && (
                            <p className="line-clamp-2 rounded bg-teal-50/70 px-2 py-1 text-teal-800">
                              Ghi chú: {c.careNotes}
                            </p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Select
                          value={c.status === "untracked" ? "new" : c.status}
                          disabled={busyKey === c.key}
                          onValueChange={(val) => void saveWorkUpdate(c, val)}
                        >
                          <SelectTrigger className="h-8 w-[155px] bg-white text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {Object.entries(CUSTOMER_STATUS_LABELS)
                              .filter(([k]) => k !== "untracked")
                              .map(([val, label]) => (
                                <SelectItem key={val} value={val}>
                                  {label}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          disabled={busyKey === c.key}
                          onClick={() => {
                            setNoteTarget(c);
                            setNoteStatus(c.status === "untracked" ? "new" : c.status);
                            setNoteDraft(c.careNotes || "");
                          }}
                        >
                          <FileText className="mr-1.5 h-3.5 w-3.5" />
                          Ghi chú
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Mobile Cards */}
        <div className="space-y-3 md:hidden">
          {loading ? (
            <div className="py-8 text-center">
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">
              Chưa có khách hàng nào được phân công.
            </p>
          ) : (
            rows.map((c) => {
              const zaloPhone = normalizeZaloPhone(c.phoneNumber);
              return (
                <Card key={c.key} className="border-slate-200/70 shadow-sm">
                  <CardContent className="space-y-2.5 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-gray-900">
                          {c.displayName || "Chưa có tên khách"}
                        </p>
                        <p className="text-xs font-semibold text-blue-600">
                          {c.phoneNumber || "Chưa có SĐT"}
                        </p>
                        {c.referralName && (
                          <p className="text-xs text-purple-600">CTV: {c.referralName}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {c.phoneNumber && (
                          <a
                            href={`tel:${c.phoneNumber}`}
                            className="rounded-full bg-green-50 p-1.5 text-green-600"
                          >
                            <Phone className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {zaloPhone && (
                          <a
                            href={`https://zalo.me/${zaloPhone}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-600"
                          >
                            Zalo
                          </a>
                        )}
                      </div>
                    </div>
                    {c.needs && (
                      <p className="rounded bg-gray-50 p-2 text-xs text-gray-700">{c.needs}</p>
                    )}
                    {c.careNotes && (
                      <p className="rounded bg-teal-50 p-2 text-xs text-teal-800">
                        Ghi chú: {c.careNotes}
                      </p>
                    )}
                    <div className="flex items-center gap-2 border-t pt-2">
                      <Select
                        value={c.status === "untracked" ? "new" : c.status}
                        disabled={busyKey === c.key}
                        onValueChange={(val) => void saveWorkUpdate(c, val)}
                      >
                        <SelectTrigger className="h-8 flex-1 bg-white text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(CUSTOMER_STATUS_LABELS)
                            .filter(([k]) => k !== "untracked")
                            .map(([val, label]) => (
                              <SelectItem key={val} value={val}>
                                {label}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() => {
                          setNoteTarget(c);
                          setNoteStatus(c.status === "untracked" ? "new" : c.status);
                          setNoteDraft(c.careNotes || "");
                        }}
                      >
                        Ghi chú
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>

        {total > CUSTOMERS_PAGE_SIZE && (
          <div className="flex items-center justify-between border-t pt-3 text-sm">
            <span className="text-gray-500">
              Trang {page}/{totalPages} · Tổng {total} khách được giao
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="mr-1 h-4 w-4" />
                Trước
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Sau
                <ChevronRight className="ml-1 h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <Dialog open={!!noteTarget} onOpenChange={(open) => !open && setNoteTarget(null)}>
        <DialogContent className="bg-white">
          <DialogHeader>
            <DialogTitle>Cập nhật chăm sóc khách hàng</DialogTitle>
            <DialogDescription>
              {noteTarget?.displayName || "Khách hàng"} · {noteTarget?.phoneNumber || "Chưa có SĐT"}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Tiến độ chăm sóc</span>
              <Select value={noteStatus} onValueChange={setNoteStatus}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(CUSTOMER_STATUS_LABELS)
                    .filter(([k]) => k !== "untracked")
                    .map(([val, label]) => (
                      <SelectItem key={val} value={val}>
                        {label}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Ghi chú sau khi gọi / dẫn xem</span>
              <Textarea
                rows={4}
                maxLength={2000}
                placeholder="Ví dụ: Khách thích căn 2PN Tây Hồ, hẹn xem lại cuối tuần..."
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setNoteTarget(null)}>
                Hủy
              </Button>
              <Button
                disabled={!noteTarget || busyKey === noteTarget?.key}
                onClick={() => noteTarget && void saveWorkUpdate(noteTarget, noteStatus, noteDraft)}
              >
                {busyKey === noteTarget?.key ? "Đang lưu..." : "Lưu cập nhật"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function renderActiveStatus(lastActiveAt?: { seconds?: number } | null) {
  if (!lastActiveAt || !lastActiveAt.seconds) {
    return (
      <div className="mt-1 flex items-center gap-1 text-[10px] text-gray-400">
        <div className="h-1.5 w-1.5 rounded-full bg-gray-300" />
        <span>Chưa rõ</span>
      </div>
    );
  }
  const lastActiveDate = new Date(lastActiveAt.seconds * 1000);
  const diffInMinutes = (Date.now() - lastActiveDate.getTime()) / 60000;
  if (diffInMinutes < 20) {
    return (
      <div className="mt-1 flex items-center gap-1 text-[10px] font-medium text-green-600">
        <div className="h-1.5 w-1.5 animate-pulse rounded-full bg-green-500" />
        <span>Online</span>
      </div>
    );
  }
  return (
    <div className="mt-1 flex items-center gap-1 text-[10px] text-slate-400">
      <div className="h-1.5 w-1.5 rounded-full bg-slate-300" />
      <span>{formatDistanceToNow(lastActiveDate, { addSuffix: true, locale: vi })}</span>
    </div>
  );
}

export default function UsersPage() {
  const { userData } = useAuth();
  if (userData?.role === "agent") {
    return <AgentAssignedCustomersView />;
  }
  return <StaffUsersPage />;
}

function StaffUsersPage() {
  const { toast } = useToast();
  const { user, userData } = useAuth();
  const searchParams = useSearchParams();
  const isDirector = userData?.role === "director";

  const initialTab = searchParams.get("tab") === "accounts" ? "accounts" : "customers";
  const [activeTab, setActiveTab] = useState<"customers" | "accounts">(initialTab);

  // Tab 2: Registered accounts state
  const [users, setUsers] = useState<UserData[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(true);
  const [processingUserId, setProcessingUserId] = useState<string | null>(null);
  const [accountQuery, setAccountQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [accountPage, setAccountPage] = useState(1);

  // Tab 1: Unified all customers state (accounts + leads/CTV/guest/manual)
  const [customers, setCustomers] = useState<OperationCustomer[]>([]);
  const [customersTotal, setCustomersTotal] = useState(0);
  const [customerPage, setCustomerPage] = useState(1);
  const [customerQuery, setCustomerQuery] = useState("");
  const [debouncedCustomerQuery, setDebouncedCustomerQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<CustomerSourceFilter>("all");
  const [adminDirectory, setAdminDirectory] = useState<{ uid: string; displayName: string }[]>([]);
  const [isLoadingCustomers, setIsLoadingCustomers] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Add manual customer modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [preferenceDetail, setPreferenceDetail] =
    useState<CustomerPreferenceDetailTarget | null>(null);
  const [newCustomer, setNewCustomer] = useState({
    displayName: "",
    phoneNumber: "",
    interests: "",
  });

  const refreshAllRef = useRef<(silent?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedCustomerQuery(customerQuery.trim());
      setCustomerPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [customerQuery]);

  const fetchAccounts = useCallback(async () => {
    if (!user || !userData) return;
    const [listRes, dirRes] = await Promise.all([
      customerAccessApi("list"),
      customerAccessApi("accounts").catch(() => null),
    ]);
    const authByUid = new Map<string, { disabled: boolean; hasAuth: boolean }>();
    for (const acc of (dirRes?.accounts || []) as Array<{
      uid: string;
      disabled?: boolean;
      hasAuth?: boolean;
    }>) {
      authByUid.set(acc.uid, {
        disabled: acc.disabled === true,
        hasAuth: acc.hasAuth === true,
      });
    }
    const rows = ((listRes.rows || []) as UserData[]).map((row) => ({
      ...row,
      disabled: authByUid.get(row.uid)?.disabled ?? false,
      hasAuth: authByUid.get(row.uid)?.hasAuth ?? true,
    }));
    rows.sort((a, b) => toEpochSeconds(b.createdAt) - toEpochSeconds(a.createdAt));
    setUsers(rows);
  }, [user, userData]);

  const fetchCustomers = useCallback(async () => {
    if (!user || !userData) return;
    const filters: Record<string, string> = {};
    if (debouncedCustomerQuery) filters.search = debouncedCustomerQuery;
    if (sourceFilter !== "all") filters.source = sourceFilter;
    const res = await operationsApi("customers", {
      filters,
      page: customerPage,
      pageSize: CUSTOMERS_PAGE_SIZE,
      workOnly: false,
    });
    setCustomers((res.rows || []) as OperationCustomer[]);
    setCustomersTotal(typeof res.total === "number" ? res.total : 0);
    if (Array.isArray(res.admins)) setAdminDirectory(res.admins);
  }, [user, userData, debouncedCustomerQuery, sourceFilter, customerPage]);

  const refreshAll = useCallback(
    async (silent = false) => {
      if (!user || !userData) return;
      if (!silent) setIsRefreshing(true);
      try {
        await Promise.all([fetchAccounts(), fetchCustomers()]);
      } catch (err) {
        console.error("UsersPage refresh:", err);
        toast({
          variant: "destructive",
          title: "Không thể tải danh sách khách hàng",
          description: err instanceof Error ? err.message : "Vui lòng thử lại.",
        });
      } finally {
        setIsLoadingUsers(false);
        setIsLoadingCustomers(false);
        setIsRefreshing(false);
      }
    },
    [user, userData, fetchAccounts, fetchCustomers, toast],
  );

  refreshAllRef.current = refreshAll;

  useEffect(() => {
    if (!user || !userData) return;
    setIsLoadingUsers(true);
    setIsLoadingCustomers(true);
    void refreshAllRef.current(true);

    const unsubscribe = watchDoc(
      doc(db, "customerAccessState", "records"),
      () => {
        void refreshAllRef.current(true);
      },
      () => {},
    );
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void refreshAllRef.current(true);
    }, 60000);
    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, [user?.uid, userData?.role]);

  useEffect(() => {
    if (!user || !userData) return;
    let cancelled = false;
    setIsLoadingCustomers(true);
    fetchCustomers()
      .catch((err) => {
        if (!cancelled) {
          toast({
            variant: "destructive",
            title: "Không thể tải danh sách khách hàng",
            description: err instanceof Error ? err.message : "Vui lòng thử lại.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingCustomers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchCustomers, user?.uid, userData?.role, toast]);

  const userByUid = useMemo(() => new Map(users.map((u) => [u.uid, u])), [users]);
  const adminNameByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of adminDirectory) map.set(a.uid, a.displayName);
    for (const u of users) {
      if (u.role === "admin" || u.role === "director") {
        map.set(u.uid, u.displayName || u.email || u.uid);
      }
    }
    return map;
  }, [adminDirectory, users]);

  const roleCounts = useMemo(() => {
    const counts = {
      all: users.length,
      user: 0,
      collaborator: 0,
      landlord: 0,
      agent: 0,
      admin: 0,
      director: 0,
      pending_ctv: 0,
      disabled: 0,
    };
    for (const u of users) {
      const r = u.role || "user";
      if (r === "user") counts.user++;
      else if (r === "collaborator") counts.collaborator++;
      else if (r === "landlord") counts.landlord++;
      else if (r === "agent") counts.agent++;
      else if (r === "admin") counts.admin++;
      else if (r === "director") counts.director++;
      if (u.requestStatus === "pending") counts.pending_ctv++;
      if (u.disabled) counts.disabled++;
    }
    return counts;
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = accountQuery.trim().toLowerCase();
    return users.filter((u) => {
      const matchesQuery =
        !q ||
        u.email?.toLowerCase().includes(q) ||
        u.displayName?.toLowerCase().includes(q) ||
        u.phoneNumber?.includes(q) ||
        u.uid.toLowerCase().includes(q);

      if (!matchesQuery) return false;
      if (roleFilter === "all") return true;
      if (roleFilter === "pending_ctv") return u.requestStatus === "pending";
      if (roleFilter === "disabled") return u.disabled === true;
      return (u.role || "user") === roleFilter;
    });
  }, [users, accountQuery, roleFilter]);

  useEffect(() => {
    setAccountPage(1);
  }, [accountQuery, roleFilter]);

  const accountTotalPages = Math.max(1, Math.ceil(filteredUsers.length / ACCOUNTS_PAGE_SIZE));
  const paginatedUsers = filteredUsers.slice(
    (accountPage - 1) * ACCOUNTS_PAGE_SIZE,
    accountPage * ACCOUNTS_PAGE_SIZE,
  );
  const customerTotalPages = Math.max(1, Math.ceil(customersTotal / CUSTOMERS_PAGE_SIZE));

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: "Đã sao chép SĐT" });
  };

  const updateUserRole = async (
    targetUser: UserData,
    nextRole: DirectorRoleChoice | AdminRoleChoice,
  ) => {
    if (processingUserId) return;
    if (targetUser.uid === user?.uid) {
      toast({ variant: "destructive", title: "Không thể tự thay đổi vai trò của chính mình." });
      return;
    }
    if ((nextRole as string) === "director") {
      toast({ variant: "destructive", title: "Không thể cấp vai trò Giám đốc tại trang quản lý." });
      return;
    }
    if (!isDirector && nextRole === "admin") {
      toast({ variant: "destructive", title: "Chỉ Giám đốc mới được cấp quyền Admin." });
      return;
    }

    const label = targetUser.displayName || targetUser.email || targetUser.uid;
    if (nextRole === "admin" || targetUser.role === "admin") {
      const msg =
        nextRole === "admin"
          ? `Cấp quyền Admin cho ${label}? Tài khoản sẽ có quyền vận hành hệ thống.`
          : `Hạ quyền Admin của ${label} sang ${ROLE_LABELS[nextRole]}? Phiên đăng nhập hiện tại sẽ bị thu hồi ngay.`;
      if (!window.confirm(msg)) return;
    }

    setProcessingUserId(targetUser.uid);
    try {
      await accessApi("role", { uid: targetUser.uid, role: nextRole });
      toast({
        title: "Cập nhật vai trò thành công",
        description: `${label} → ${ROLE_LABELS[nextRole] || nextRole}.`,
      });
      await refreshAll(true);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Không thể cập nhật vai trò",
        description: error instanceof Error ? error.message : "Vui lòng thử lại.",
      });
    } finally {
      setProcessingUserId(null);
    }
  };

  const revokeAdminQuick = async (targetUser: UserData) => {
    if (!isDirector || processingUserId || targetUser.uid === user?.uid) return;
    const label = targetUser.displayName || targetUser.email || targetUser.uid;
    if (
      !window.confirm(
        `Ngắt quyền Admin của ${label}? Tài khoản sẽ hạ ngay về Khách hàng, thu hồi quyền phụ và đăng xuất phiên hiện tại.`,
      )
    ) {
      return;
    }
    setProcessingUserId(targetUser.uid);
    try {
      await accessApi("revoke-admin", { uid: targetUser.uid, disableAuth: false });
      toast({
        title: "Đã ngắt quyền Admin",
        description: `${label} đã hạ về Khách hàng và thu hồi phiên đăng nhập.`,
      });
      await refreshAll(true);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Không thể ngắt quyền Admin",
        description: error instanceof Error ? error.message : "Vui lòng thử lại.",
      });
    } finally {
      setProcessingUserId(null);
    }
  };

  const toggleAuthDisabled = async (targetUser: UserData) => {
    if (!isDirector || processingUserId || targetUser.uid === user?.uid) return;
    const label = targetUser.displayName || targetUser.email || targetUser.uid;
    const nextDisabled = !targetUser.disabled;
    if (
      !window.confirm(
        nextDisabled
          ? `Khóa đăng nhập tài khoản ${label}? Người này sẽ bị đăng xuất ngay lập tức.`
          : `Mở khóa đăng nhập cho tài khoản ${label}?`,
      )
    ) {
      return;
    }
    setProcessingUserId(targetUser.uid);
    try {
      await accessApi("set-auth-disabled", { uid: targetUser.uid, disabled: nextDisabled });
      toast({
        title: nextDisabled ? "Đã khóa đăng nhập" : "Đã mở khóa đăng nhập",
        description: label,
      });
      await refreshAll(true);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Không thể cập nhật trạng thái khóa",
        description: error instanceof Error ? error.message : "Vui lòng thử lại.",
      });
    } finally {
      setProcessingUserId(null);
    }
  };

  const approveCollaboratorRequest = async (targetUser: UserData) => {
    if (processingUserId) return;
    setProcessingUserId(targetUser.uid);
    try {
      await accessApi("role", { uid: targetUser.uid, role: "collaborator" });
      toast({
        title: "Duyệt CTV thành công",
        description: "Người dùng đã được chuyển thành cộng tác viên.",
      });
      await refreshAll(true);
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Duyệt CTV thất bại",
        description: error instanceof Error ? error.message : "Vui lòng thử lại.",
      });
    } finally {
      setProcessingUserId(null);
    }
  };

  const handleDeleteUser = async (targetUser: UserData) => {
    if (
      !window.confirm(
        `Bạn có chắc chắn muốn xóa hồ sơ của ${targetUser.email || targetUser.displayName || targetUser.uid}? Hành động này sẽ xóa dữ liệu hiển thị (không xóa tài khoản Auth).`,
      ) ||
      processingUserId
    ) {
      return;
    }
    setProcessingUserId(targetUser.uid);
    try {
      await deleteDoc(doc(db, "users", targetUser.uid));
      setUsers((prev) => prev.filter((u) => u.uid !== targetUser.uid));
      toast({ title: "Đã xóa hồ sơ", description: "Bản ghi đã được gỡ khỏi danh sách." });
      void fetchCustomers();
    } catch (error) {
      toast({
        variant: "destructive",
        title: "Xóa thất bại",
        description: error instanceof Error ? error.message : "Có lỗi xảy ra, vui lòng thử lại.",
      });
    } finally {
      setProcessingUserId(null);
    }
  };

  const handleCreateCustomer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      await operationsApi("create-customer", newCustomer);
      setCreateOpen(false);
      setNewCustomer({ displayName: "", phoneNumber: "", interests: "" });
      toast({ title: "Đã thêm khách hàng mới" });
      await fetchCustomers();
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Không thể thêm khách hàng",
        description: e instanceof Error ? e.message : "Vui lòng kiểm tra thông tin.",
      });
    } finally {
      setCreating(false);
    }
  };

  const exportAccountsToCSV = async () => {
    try {
      const exportable = filteredUsers.filter((u) => u.canExport);
      if (!exportable.length) {
        toast({ title: "Không có dữ liệu để xuất", variant: "destructive" });
        return;
      }
      const result = await customerAccessApi("export", { ids: exportable.map((u) => u.uid) });
      const headers = ["Tên", "Email", "SĐT", "Vai trò", "Nhu cầu/Ghi chú"];
      const csvRows = (result.rows as UserData[]).map((u) =>
        [
          u.displayName || "Chưa đặt tên",
          u.email || "",
          u.phoneNumber || "",
          ROLE_LABELS[u.role || "user"] || u.role || "user",
          (u.interests || u.ctvIntroduction || "").replace(/\n/g, " "),
        ].map(escapeCsvCell),
      );
      const csvContent = [headers.join(","), ...csvRows.map((r) => r.join(","))].join("\n");
      const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `tai_khoan_he_thong_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast({ title: "Đã xuất file CSV thành công!" });
    } catch (error) {
      toast({
        variant: "destructive",
        title: error instanceof Error ? error.message : "Không thể xuất dữ liệu",
      });
    }
  };

  const exportCustomersToCSV = async () => {
    try {
      const filters: Record<string, string> = {};
      if (debouncedCustomerQuery) filters.search = debouncedCustomerQuery;
      if (sourceFilter !== "all") filters.source = sourceFilter;
      const res = await operationsApi("customers", {
        filters,
        page: 1,
        pageSize: 100,
        workOnly: false,
      });
      const rows = (res.rows || []) as OperationCustomer[];
      if (!rows.length) {
        toast({ title: "Không có dữ liệu để xuất", variant: "destructive" });
        return;
      }
      const headers = ["Tên khách", "SĐT", "Email", "Nguồn", "CTV giới thiệu", "Nhu cầu", "Ngày tạo"];
      const csvRows = rows.map((c) =>
        [
          c.displayName || "Chưa có tên",
          c.phoneNumber || "",
          c.email || "",
          SOURCE_LABELS[c.source] || c.source,
          c.referralName || "",
          (c.needs || "").replace(/\n/g, " "),
          c.createdAt ? new Date(c.createdAt).toLocaleDateString("vi-VN") : "",
        ].map(escapeCsvCell),
      );
      const csvContent = [headers.join(","), ...csvRows.map((r) => r.join(","))].join("\n");
      const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `danh_sach_khach_hang_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast({ title: `Đã xuất ${rows.length} khách hàng ra CSV!` });
    } catch (error) {
      toast({
        variant: "destructive",
        title: error instanceof Error ? error.message : "Không thể xuất danh sách khách hàng",
      });
    }
  };

  const renderRoleControl = (u: UserData) => {
    const currentRole = u.role || "user";
    const isSelf = u.uid === user?.uid;

    // Tài khoản Giám đốc hoặc chính mình luôn hiển thị dạng bảo vệ, không cho đổi tại đây
    if (currentRole === "director" || isSelf) {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className={getRoleBadgeClass(currentRole)}>
            {ROLE_LABELS[currentRole] || currentRole}
          </Badge>
          {isSelf && <span className="text-[11px] text-gray-400">(Bạn)</span>}
        </div>
      );
    }

    // Admin thường không được sửa vai trò của tài khoản Admin khác
    if (!isDirector && currentRole === "admin") {
      return (
        <Badge variant="outline" className={getRoleBadgeClass("admin")}>
          Admin
        </Badge>
      );
    }

    const selectableValue = (
      ["user", "collaborator", "landlord", "agent", "admin"].includes(currentRole) ? currentRole : "user"
    ) as DirectorRoleChoice;

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <Select
          value={selectableValue}
          onValueChange={(value) => void updateUserRole(u, value as DirectorRoleChoice)}
          disabled={processingUserId === u.uid}
        >
          <SelectTrigger className="h-8 w-[155px] bg-white text-xs transition-all hover:border-gray-400">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="user">Khách hàng</SelectItem>
            <SelectItem value="collaborator">Cộng tác viên</SelectItem>
            <SelectItem value="landlord">Chủ nhà</SelectItem>
            <SelectItem value="agent">CTV dẫn khách</SelectItem>
            {isDirector && <SelectItem value="admin">Admin</SelectItem>}
          </SelectContent>
        </Select>
        {u.disabled && (
          <Badge variant="destructive" className="text-[10px]">
            Đã khóa
          </Badge>
        )}
      </div>
    );
  };

  const renderAccountActions = (u: UserData) => {
    const currentRole = u.role || "user";
    const isSelf = u.uid === user?.uid;
    const busy = processingUserId === u.uid;

    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {u.requestStatus === "pending" && (
          <Button
            onClick={() => void approveCollaboratorRequest(u)}
            disabled={busy}
            className="h-8 bg-amber-500 text-xs text-white shadow-sm hover:bg-amber-600"
            size="sm"
          >
            {busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1 h-3.5 w-3.5" />}
            Duyệt CTV
          </Button>
        )}

        {isDirector && !isSelf && currentRole === "admin" && (
          <Button
            onClick={() => void revokeAdminQuick(u)}
            disabled={busy}
            variant="destructive"
            size="sm"
            className="h-8 text-xs"
            title="Hạ về Khách hàng và thu hồi phiên đăng nhập ngay"
          >
            <ShieldAlert className="mr-1 h-3.5 w-3.5" />
            Ngắt Admin
          </Button>
        )}

        {isDirector && !isSelf && currentRole !== "director" && u.hasAuth !== false && (
          <Button
            onClick={() => void toggleAuthDisabled(u)}
            disabled={busy}
            variant="outline"
            size="sm"
            className="h-8 px-2 text-xs"
            title={u.disabled ? "Mở khóa đăng nhập" : "Khóa đăng nhập"}
          >
            {u.disabled ? (
              <>
                <Unlock className="mr-1 h-3.5 w-3.5 text-emerald-600" />
                Mở khóa
              </>
            ) : (
              <>
                <Lock className="mr-1 h-3.5 w-3.5 text-gray-500" />
                Khóa
              </>
            )}
          </Button>
        )}

        {currentRole !== "admin" && currentRole !== "director" && (
          <Button
            onClick={() => void handleDeleteUser(u)}
            disabled={busy}
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-600"
            title="Xóa hồ sơ này"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-headline text-3xl font-bold tracking-tight text-gray-900">
            Quản lý Khách hàng &amp; Tài khoản
          </h2>
          <p className="mt-1 text-sm text-gray-500">
            Hiển thị đầy đủ toàn bộ khách hàng (tài khoản web, lịch CTV, vãng lai) và cấp/đổi quyền nhanh trực tiếp.
            {isDirector && " Giám đốc có thể cấp/ngắt quyền Admin hoặc khóa tài khoản (không cấp vai trò Giám đốc tại đây)."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshAll(false)}
            disabled={isRefreshing}
          >
            <RefreshCcw className={`mr-2 h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
            Tải lại
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <UserPlus className="mr-2 h-4 w-4" />
            Thêm khách hàng
          </Button>
        </div>
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as "customers" | "accounts")}
        className="space-y-4"
      >
        <TabsList className="grid w-full max-w-lg grid-cols-2">
          <TabsTrigger value="customers" className="gap-2">
            <Users className="h-4 w-4" />
            Tất cả khách hàng ({customersTotal})
          </TabsTrigger>
          <TabsTrigger value="accounts" className="gap-2">
            <ShieldCheck className="h-4 w-4" />
            Tài khoản &amp; Phân quyền ({users.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: TOÀN BỘ KHÁCH HÀNG (HIỂN THỊ BÌNH THƯỜNG, GỌN GÀNG, KHÔNG ÉP CHUYỂN TIẾN ĐỘ) */}
        <TabsContent value="customers" className="space-y-4">
          <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
              <div className="relative w-full md:max-w-sm">
                <Input
                  placeholder="Tìm tên khách, SĐT, email, CTV..."
                  value={customerQuery}
                  onChange={(e) => setCustomerQuery(e.target.value)}
                  className="bg-gray-50 pr-10"
                />
                <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["all", "Tất cả nguồn"],
                    ["account", "Tài khoản web"],
                    ["ctv", "CTV gửi"],
                    ["guest", "Vãng lai"],
                    ["manual", "Admin nhập"],
                  ] as const
                ).map(([val, label]) => (
                  <Button
                    key={val}
                    size="sm"
                    variant={sourceFilter === val ? "default" : "outline"}
                    className="h-8 text-xs"
                    onClick={() => {
                      setSourceFilter(val);
                      setCustomerPage(1);
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </div>

              <Button
                onClick={() => void exportCustomersToCSV()}
                variant="outline"
                size="sm"
                className="border-green-200 bg-green-50 text-green-700 hover:bg-green-100 hover:text-green-800 md:ml-auto"
              >
                <Download className="mr-2 h-4 w-4" />
                Xuất CSV
              </Button>
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-hidden rounded-lg border border-gray-100 md:block">
              <Table>
                <TableHeader>
                  <TableRow className="bg-gray-50/70">
                    <TableHead>Khách hàng</TableHead>
                    <TableHead>Liên hệ</TableHead>
                    <TableHead>Nhu cầu / Ghi chú</TableHead>
                    <TableHead>Vai trò / Cấp quyền</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoadingCustomers ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-28 text-center">
                        <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
                      </TableCell>
                    </TableRow>
                  ) : customers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-28 text-center text-gray-400">
                        Không tìm thấy khách hàng nào phù hợp.
                      </TableCell>
                    </TableRow>
                  ) : (
                    customers.map((c) => {
                      const linkedAccount = c.collection === "users" ? userByUid.get(c.id) : undefined;
                      const assigneeName = c.assignedAdminId
                        ? adminNameByUid.get(c.assignedAdminId) || c.assignedAdminId
                        : "";
                      return (
                        <TableRow key={c.key} className="hover:bg-slate-50/70">
                          <TableCell>
                            <div className="space-y-1">
                              <p className="font-semibold text-sm text-gray-900">
                                {c.displayName || "Chưa có tên khách"}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] ${SOURCE_BADGE_CLASS[c.source] || ""}`}
                                >
                                  {SOURCE_LABELS[c.source] || c.source}
                                </Badge>
                                {c.referralName && (
                                  <span className="text-[11px] text-purple-600">
                                    CTV: {c.referralName}
                                  </span>
                                )}
                                {c.createdAt && (
                                  <span className="text-[11px] text-gray-400">
                                    {new Date(c.createdAt).toLocaleDateString("vi-VN", {
                                      timeZone: "Asia/Bangkok",
                                    })}
                                  </span>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell>
                            <div className="space-y-0.5 text-sm">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-blue-600">
                                  {c.phoneNumber || "--"}
                                </span>
                                {c.phoneNumber && (
                                  <ClipboardCopy
                                    className="h-3.5 w-3.5 cursor-pointer text-gray-400 hover:text-blue-600"
                                    onClick={() => handleCopy(c.phoneNumber)}
                                  />
                                )}
                              </div>
                              {c.email && (
                                <p className="text-xs text-gray-500">{c.email}</p>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="max-w-[280px]">
                            {(() => {
                              const pref = c.preferenceProfile || (linkedAccount ? extractPreferenceProfile(linkedAccount) : null);
                              const summary = c.needs || summarizePreferenceProfile(pref);
                              const budgetLabel = pref?.budget
                                ? PRICE_RANGES.find((r) => r.value === pref.budget)?.label || pref.budget
                                : "";
                              const openDetail = () =>
                                setPreferenceDetail({
                                  displayName: c.displayName || "Chưa có tên khách",
                                  phoneNumber: c.phoneNumber,
                                  email: c.email,
                                  sourceLabel: SOURCE_LABELS[c.source] || c.source,
                                  referralName: c.referralName,
                                  createdAt: c.createdAt,
                                  needs: summary,
                                  careNotes: c.careNotes,
                                  preferenceProfile: pref,
                                });
                              return summary || pref ? (
                                <button
                                  type="button"
                                  onClick={openDetail}
                                  className="w-full rounded-lg border border-transparent p-1.5 text-left transition-colors hover:border-stone-200 hover:bg-stone-50"
                                >
                                  {pref && (pref.districts.length > 0 || budgetLabel) ? (
                                    <div className="mb-1 flex flex-wrap gap-1">
                                      {pref.districts.slice(0, 2).map((d) => (
                                        <span
                                          key={d}
                                          className="inline-flex rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800"
                                        >
                                          {d}
                                        </span>
                                      ))}
                                      {pref.districts.length > 2 && (
                                        <span className="inline-flex rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold text-stone-600">
                                          +{pref.districts.length - 2}
                                        </span>
                                      )}
                                      {budgetLabel && (
                                        <span className="inline-flex rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                          {budgetLabel}
                                        </span>
                                      )}
                                    </div>
                                  ) : null}
                                  <p className="line-clamp-2 text-xs text-gray-700">
                                    <FileText className="mr-1 inline h-3 w-3 text-gray-400" />
                                    {summary}
                                  </p>
                                  <span className="mt-1 inline-block text-[10px] font-semibold text-blue-600">
                                    Xem form chi tiết →
                                  </span>
                                </button>
                              ) : (
                                <span className="text-xs italic text-gray-300">--</span>
                              );
                            })()}
                          </TableCell>

                          <TableCell>
                            {linkedAccount ? (
                              renderRoleControl(linkedAccount)
                            ) : (
                              <div className="space-y-0.5">
                                <span className="text-xs text-gray-500">Khách chưa tạo tài khoản</span>
                                {assigneeName && (
                                  <p className="text-[11px] text-gray-400">
                                    Phụ trách: {assigneeName}
                                  </p>
                                )}
                              </div>
                            )}
                          </TableCell>

                          <TableCell className="text-right">
                            {linkedAccount ? (
                              renderAccountActions(linkedAccount)
                            ) : (
                              <span className="text-xs text-gray-400">
                                {c.bookingKeys.length > 0 ? `${c.bookingKeys.length} lịch hẹn` : "--"}
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Mobile Cards */}
            <div className="space-y-3 md:hidden">
              {isLoadingCustomers ? (
                <div className="py-8 text-center">
                  <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
                </div>
              ) : customers.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400">
                  Không tìm thấy khách hàng nào phù hợp.
                </p>
              ) : (
                customers.map((c) => {
                  const linkedAccount = c.collection === "users" ? userByUid.get(c.id) : undefined;
                  return (
                    <Card key={c.key} className="border-slate-200/70 shadow-sm">
                      <CardContent className="space-y-2.5 p-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-gray-900">
                              {c.displayName || "Chưa có tên khách"}
                            </p>
                            <p className="text-xs font-medium text-blue-600">
                              {c.phoneNumber || "Chưa có SĐT"}
                            </p>
                            {c.email && <p className="text-xs text-gray-500 break-all">{c.email}</p>}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className={`text-[10px] ${SOURCE_BADGE_CLASS[c.source] || ""}`}
                            >
                              {SOURCE_LABELS[c.source] || c.source}
                            </Badge>
                            {c.phoneNumber && (
                              <a
                                href={`tel:${c.phoneNumber}`}
                                className="rounded-full bg-green-50 p-1.5 text-green-600"
                              >
                                <Phone className="h-3.5 w-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                        {(() => {
                          const pref = c.preferenceProfile || (linkedAccount ? extractPreferenceProfile(linkedAccount) : null);
                          const summary = c.needs || summarizePreferenceProfile(pref);
                          if (!summary && !pref) return null;
                          return (
                            <button
                              type="button"
                              onClick={() =>
                                setPreferenceDetail({
                                  displayName: c.displayName || "Chưa có tên khách",
                                  phoneNumber: c.phoneNumber,
                                  email: c.email,
                                  sourceLabel: SOURCE_LABELS[c.source] || c.source,
                                  referralName: c.referralName,
                                  createdAt: c.createdAt,
                                  needs: summary,
                                  careNotes: c.careNotes,
                                  preferenceProfile: pref,
                                })
                              }
                              className="w-full rounded-lg border border-stone-200/70 bg-stone-50 p-2.5 text-left text-xs text-gray-700 hover:bg-stone-100"
                            >
                              <p className="line-clamp-2">{summary}</p>
                              <span className="mt-1 inline-block text-[11px] font-semibold text-blue-600">
                                Xem form nhu cầu chi tiết →
                              </span>
                            </button>
                          );
                        })()}
                        {linkedAccount && (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
                            {renderRoleControl(linkedAccount)}
                            {renderAccountActions(linkedAccount)}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                })
              )}
            </div>

            {/* Pagination */}
            {customersTotal > CUSTOMERS_PAGE_SIZE && (
              <div className="flex items-center justify-between border-t pt-3 text-sm">
                <span className="text-gray-500">
                  Trang {customerPage}/{customerTotalPages} · Tổng {customersTotal} khách hàng
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={customerPage <= 1 || isLoadingCustomers}
                    onClick={() => setCustomerPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" />
                    Trước
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={customerPage >= customerTotalPages || isLoadingCustomers}
                    onClick={() => setCustomerPage((p) => Math.min(customerTotalPages, p + 1))}
                  >
                    Sau
                    <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </TabsContent>

        {/* TAB 2: TÀI KHOẢN & PHÂN QUYỀN NHANH */}
        <TabsContent value="accounts" className="space-y-4">
          <div className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm space-y-4">
            {/* Bộ lọc nhanh vai trò + số đếm */}
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", `Tất cả (${roleCounts.all})`],
                  ["user", `Khách hàng (${roleCounts.user})`],
                  ["collaborator", `CTV (${roleCounts.collaborator})`],
                  ["landlord", `Chủ nhà (${roleCounts.landlord})`],
                  ["agent", `CTV dẫn khách (${roleCounts.agent})`],
                  ["admin", `Admin (${roleCounts.admin})`],
                  ["director", `Giám đốc (${roleCounts.director})`],
                  ...(roleCounts.pending_ctv > 0
                    ? ([["pending_ctv", `Chờ duyệt CTV (${roleCounts.pending_ctv})`]] as const)
                    : []),
                  ...(roleCounts.disabled > 0
                    ? ([["disabled", `Đã khóa (${roleCounts.disabled})`]] as const)
                    : []),
                ] as const
              ).map(([value, label]) => (
                <Button
                  key={value}
                  size="sm"
                  variant={roleFilter === value ? "default" : "outline"}
                  className="h-8 text-xs"
                  onClick={() => setRoleFilter(value)}
                >
                  {label}
                </Button>
              ))}
            </div>

            <div className="flex flex-col items-center gap-3 md:flex-row">
              <div className="relative w-full md:max-w-sm">
                <Input
                  placeholder="Tìm tên, email, SĐT hoặc UID..."
                  value={accountQuery}
                  onChange={(e) => setAccountQuery(e.target.value)}
                  className="bg-gray-50 pr-10"
                />
                <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              </div>

              <Button
                onClick={() => void exportAccountsToCSV()}
                variant="outline"
                size="sm"
                className="w-full border-green-200 bg-green-50 text-green-700 hover:bg-green-100 hover:text-green-800 md:ml-auto md:w-auto"
              >
                <Download className="mr-2 h-4 w-4" />
                Xuất CSV
              </Button>
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-hidden rounded-lg border border-gray-100 md:block">
              <Table>
                <TableHeader>
                  <TableRow className="bg-gray-50/70">
                    <TableHead>Tài khoản</TableHead>
                    <TableHead>Liên hệ</TableHead>
                    <TableHead>Thông tin</TableHead>
                    <TableHead>Ghi chú</TableHead>
                    <TableHead>Vai trò / Trạng thái</TableHead>
                    <TableHead className="text-right">Thao tác nhanh</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoadingUsers ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-28 text-center">
                        <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
                      </TableCell>
                    </TableRow>
                  ) : paginatedUsers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-28 text-center text-gray-400">
                        Không tìm thấy tài khoản nào phù hợp.
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedUsers.map((u) => (
                      <TableRow key={u.uid} className="group hover:bg-slate-50/80">
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="h-9 w-9 border border-gray-200">
                              <AvatarImage src={u.photoURL} />
                              <AvatarFallback>
                                {(u.displayName || u.email || "?").charAt(0).toUpperCase()}
                              </AvatarFallback>
                            </Avatar>
                            <div className="flex flex-col">
                              <span className="text-sm font-bold text-gray-900">
                                {u.displayName || "Chưa đặt tên"}
                              </span>
                              <span className="text-[11px] text-muted-foreground">
                                {u.uid.slice(0, 8)}…
                              </span>
                              {renderActiveStatus(u.lastActiveAt)}
                            </div>
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="flex flex-col gap-0.5 text-sm">
                            <span className="text-xs text-gray-600">{u.email || "--"}</span>
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-blue-600">
                                {u.phoneNumber || "--"}
                              </span>
                              {u.phoneNumber && (
                                <ClipboardCopy
                                  className="h-3.5 w-3.5 cursor-pointer text-gray-400 hover:text-blue-500"
                                  onClick={() => handleCopy(u.phoneNumber!)}
                                />
                              )}
                            </div>
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="space-y-1 text-xs text-gray-500">
                            <div className="flex items-center gap-1.5">
                              <Calendar className="h-3 w-3" />
                              <span>{u.dob || "--"}</span>
                            </div>
                            <div className="flex items-center gap-1.5 capitalize">
                              <User className="h-3 w-3" />
                              <span>{u.gender || "--"}</span>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell className="max-w-[240px]">
                          {(() => {
                            const pref = (u.role || "user") === "user" ? extractPreferenceProfile(u) : null;
                            const noteContent = pref
                              ? summarizePreferenceProfile(pref, u.interests || "")
                              : u.interests || u.ctvIntroduction;
                            return noteContent || pref ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreferenceDetail({
                                    displayName: u.displayName || "Chưa đặt tên",
                                    phoneNumber: u.phoneNumber,
                                    email: u.email,
                                    sourceLabel: ROLE_LABELS[u.role || "user"] || "Tài khoản",
                                    needs: noteContent || "",
                                    preferenceProfile: pref,
                                  })
                                }
                                className="w-full rounded-lg p-1.5 text-left transition-colors hover:bg-gray-100"
                              >
                                <p className="line-clamp-2 text-xs text-gray-700">
                                  <FileText className="mr-1 inline h-3 w-3 text-gray-400" />
                                  {noteContent}
                                </p>
                                <span className="mt-0.5 inline-block text-[10px] font-semibold text-blue-600">
                                  Xem chi tiết →
                                </span>
                              </button>
                            ) : (
                              <span className="text-xs italic text-gray-300">--</span>
                            );
                          })()}
                        </TableCell>

                        <TableCell>{renderRoleControl(u)}</TableCell>

                        <TableCell className="text-right">{renderAccountActions(u)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>

            {/* Mobile Cards */}
            <div className="space-y-3 md:hidden">
              {isLoadingUsers ? (
                <div className="py-8 text-center">
                  <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
                </div>
              ) : paginatedUsers.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400">
                  Không tìm thấy tài khoản nào phù hợp.
                </p>
              ) : (
                paginatedUsers.map((u) => (
                  <Card key={u.uid} className="border-slate-200/70 shadow-sm">
                    <CardContent className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar className="h-9 w-9 shrink-0">
                            <AvatarImage src={u.photoURL} />
                            <AvatarFallback>
                              {(u.displayName || u.email || "?").charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="truncate font-bold text-sm">
                              {u.displayName || "Chưa đặt tên"}
                            </p>
                            <p className="truncate text-xs text-gray-500">{u.email}</p>
                            {renderActiveStatus(u.lastActiveAt)}
                          </div>
                        </div>
                        {u.phoneNumber && (
                          <a
                            href={`tel:${u.phoneNumber}`}
                            className="rounded-full bg-green-50 p-2 text-green-600"
                          >
                            <Phone className="h-4 w-4" />
                          </a>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 border-y border-gray-100 py-2 text-xs">
                        <div>
                          <span className="block text-gray-400">SĐT</span>
                          <span className="font-semibold">{u.phoneNumber || "--"}</span>
                        </div>
                        <div>
                          <span className="block text-gray-400">Năm sinh</span>
                          <span>{u.dob || "--"}</span>
                        </div>
                      </div>

                      {(u.interests || u.ctvIntroduction) && (
                        <p className="rounded bg-gray-50 p-2 text-xs text-gray-700">
                          {u.interests || u.ctvIntroduction}
                        </p>
                      )}

                      <div className="space-y-2 pt-1">
                        <span className="block text-xs text-gray-400">Vai trò &amp; trạng thái</span>
                        {renderRoleControl(u)}
                        <div className="pt-1">{renderAccountActions(u)}</div>
                      </div>
                    </CardContent>
                  </Card>
                ))
              )}
            </div>

            {filteredUsers.length > ACCOUNTS_PAGE_SIZE && (
              <div className="flex items-center justify-between border-t pt-3 text-sm">
                <span className="text-gray-500">
                  Trang {accountPage}/{accountTotalPages} · {filteredUsers.length} tài khoản
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={accountPage <= 1}
                    onClick={() => setAccountPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" />
                    Trước
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={accountPage >= accountTotalPages}
                    onClick={() => setAccountPage((p) => Math.min(accountTotalPages, p + 1))}
                  >
                    Sau
                    <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Dialog thêm khách hàng mới */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="bg-white">
          <DialogHeader>
            <DialogTitle>Thêm khách hàng mới</DialogTitle>
            <DialogDescription>
              Lưu nhanh thông tin khách hàng cần tư vấn vào danh sách quản lý.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateCustomer} className="space-y-3">
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Tên khách hàng</span>
              <Input
                required
                minLength={2}
                maxLength={100}
                placeholder="Nguyễn Văn A"
                value={newCustomer.displayName}
                onChange={(e) =>
                  setNewCustomer((prev) => ({ ...prev, displayName: e.target.value }))
                }
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Số điện thoại</span>
              <Input
                type="tel"
                required
                maxLength={20}
                placeholder="0912 345 678"
                value={newCustomer.phoneNumber}
                onChange={(e) =>
                  setNewCustomer((prev) => ({ ...prev, phoneNumber: e.target.value }))
                }
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Nhu cầu / Ghi chú</span>
              <Input
                maxLength={2000}
                placeholder="Ví dụ: Studio Tây Hồ, ngân sách 8-10 triệu..."
                value={newCustomer.interests}
                onChange={(e) =>
                  setNewCustomer((prev) => ({ ...prev, interests: e.target.value }))
                }
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={creating}
              >
                Hủy
              </Button>
              <Button type="submit" disabled={creating}>
                {creating ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Đang lưu...
                  </>
                ) : (
                  "Lưu khách hàng"
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      <CustomerPreferenceModal
        target={preferenceDetail}
        open={!!preferenceDetail}
        onOpenChange={(open) => !open && setPreferenceDetail(null)}
        onCopyPhone={handleCopy}
      />
    </div>
  );
}
