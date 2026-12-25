import { adminDb } from "@/firebase/admin-init";
import { extractAmenityChecklist } from "@/lib/apartment-amenities";
import {
  getPublicApartmentIndexByIdMap,
  loadPublicApartmentsIndex,
  type PublicApartmentIndexItem,
} from "@/lib/apartment-snapshot";
import {
  bookingSlot,
  closedBooking,
  searchText,
  workDate,
  type WorkBooking,
} from "@/lib/booking-workflow";
import {
  CUSTOMER_SOURCES,
  customerKey,
  isoTime,
  safeText,
  type OperationCustomer,
} from "@/lib/customer-operations";
import { operationCustomer } from "@/lib/customer-operations-server";
import {
  getInstallmentUrgency,
  getLeaseRenewalAlert,
  summarizeDealsRevenue,
  todayIsoVietnam,
  type DealRecord,
} from "@/lib/deals";
import { resolveProposalWorkflowStatus } from "@/lib/proposal-status";
import { getPublicListingCode } from "@/lib/source-code";

export const OPS_SYNC_SCHEMA_VERSION = 1;
export const OPS_SYNC_CACHE_TTL_MS = 120_000; // 2 phút
export const OPS_DEALS_QUERY_LIMIT = 500;
export const OPS_PROPOSALS_QUERY_LIMIT = 300;
export const OPS_DEFAULT_PAGE_SIZE = 50;
export const OPS_MAX_PAGE_SIZE = 200;

export class OpsSyncQueryError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface OpsPaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
}

export interface OpsQueryLimitInfo {
  limit: number;
  fetched: number;
  truncated: boolean;
}

export interface OpsUserProfileSummary {
  uid: string;
  role: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  requestStatus: string | null;
  landlordApprovalStatus: string | null;
  createdAt: string | null;
  lastActiveAt: string | null;
  updatedAt: string | null;
}

export interface OpsBookingItem {
  id: string;
  collection: "user_bookings" | "ctv_bookings" | "guest_consultations";
  type: "user" | "external" | "ctv" | "guest";
  status: string;
  clientName: string;
  clientPhone: string;
  apartmentId: string;
  apartmentCode: string;
  dateTime: string;
  confirmedDateTime: string;
  assignedAdminId: string | null;
  assignedAdminName: string;
  ctvId: string;
  ctvName: string;
  notes: string;
  adminNotes: string;
  reminderCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OpsCustomerItem {
  key: string;
  collection: string;
  id: string;
  source: string;
  displayName: string;
  phoneNumber: string;
  email: string;
  status: string;
  assignedAdminId: string | null;
  assignedAdminName: string;
  referralCtvId: string;
  referralName: string;
  needs: string;
  careNotes: string;
  bookingKeys: string[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OpsDealSummaryItem {
  id: string;
  code: string;
  stage: DealRecord["stage"];
  apartmentId: string;
  apartmentCode: string;
  apartmentTitle: string;
  district: string;
  clientName: string;
  clientPhone: string;
  ctvId: string;
  ctvName: string;
  monthlyRent: number;
  leaseStartDate: string;
  leaseMonths: number;
  leaseEndDate: string;
  totalLandlordCommission: number;
  totalCtvCommission: number;
  renewalStatus: string;
  renewalNote: string;
  leadSource: string;
  utmCampaign: string;
  createdAt: string;
  updatedAt: string;
}

export interface OpsProposalItem {
  id: string;
  title: string;
  customerName: string;
  clientPhone: string;
  advisorUid: string;
  advisorName: string;
  workflowStatus: string;
  status: string;
  apartmentIds: string[];
  apartmentPublicCodes: string[];
  clientSelectedIds: string[];
  viewCount: number;
  clientRespondedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OpsCommissionAlertItem {
  dealId: string;
  dealCode: string;
  apartmentCode: string;
  apartmentTitle: string;
  clientName: string;
  installmentId: string;
  installmentLabel: string;
  dueDate: string;
  daysDiff: number;
  landlordAmount: number;
  ctvAmount: number;
  ctvName: string;
}

export interface OpsExpiringLeaseItem {
  dealId: string;
  dealCode: string;
  apartmentCode: string;
  apartmentTitle: string;
  clientName: string;
  clientPhone: string;
  leaseEndDate: string;
  daysLeft: number;
  isExpired: boolean;
  renewalStatus: string;
  renewalNote: string;
}

export interface OpsListingItem {
  id: string;
  publicCode: string;
  publicNumber: number | null;
  slug: string;
  title: string;
  displayAddress: string;
  district: string;
  category: string;
  roomType: string;
  price: number;
  area: number;
  status: "available" | "rented";
  availability: {
    checkedAt: string | null;
    expectedAvailableDate: string | null;
    manualUnconfirmed: boolean;
  };
  terms: {
    deposit: string | null;
    minimumLease: string | null;
    feeSnippets: string[];
  };
  fireSafety: {
    mentioned: boolean;
    signals: string[];
  };
  amenities: string[];
  tags: string[];
  highlights: string[];
  summary: string;
  imageUrls: string[];
  isFeatured: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

interface OpsCoreSnapshot {
  profiles: OpsUserProfileSummary[];
  customers: OpsCustomerItem[];
  bookings: OpsBookingItem[];
  rawWorkBookings: Array<WorkBooking & { reminderCount?: number }>;
  deals: DealRecord[];
  dealsLimit: OpsQueryLimitInfo;
}

interface OpsCountsSnapshot {
  totalApartments: number;
  pendingLongSubmissions: number;
  totalShortTerm: number;
  pendingShortSubmissions: number;
  pendingStayBookings: number;
}

interface OpsProposalsSnapshot {
  items: OpsProposalItem[];
  limit: OpsQueryLimitInfo;
}

interface TimedCacheEntry<T> {
  fetchedAt: number;
  data: T;
}

// SINGLE-INSTANCE ONLY (maxInstances: 1, memoryMiB: 512)
const globalOpsStore = globalThis as typeof globalThis & {
  __hrOpsSyncCoreCache?: TimedCacheEntry<OpsCoreSnapshot> | null;
  __hrOpsSyncCoreInflight?: Promise<OpsCoreSnapshot> | null;
  __hrOpsSyncCountsCache?: TimedCacheEntry<OpsCountsSnapshot> | null;
  __hrOpsSyncCountsInflight?: Promise<OpsCountsSnapshot> | null;
  __hrOpsSyncProposalsCache?: TimedCacheEntry<OpsProposalsSnapshot> | null;
  __hrOpsSyncProposalsInflight?: Promise<OpsProposalsSnapshot> | null;
};

export function clearOpsSyncCachesForTests(): void {
  globalOpsStore.__hrOpsSyncCoreCache = null;
  globalOpsStore.__hrOpsSyncCoreInflight = null;
  globalOpsStore.__hrOpsSyncCountsCache = null;
  globalOpsStore.__hrOpsSyncCountsInflight = null;
  globalOpsStore.__hrOpsSyncProposalsCache = null;
  globalOpsStore.__hrOpsSyncProposalsInflight = null;
}

export function parsePageParam(
  raw: string | null,
  fallback = 1,
): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100_000) {
    throw new OpsSyncQueryError(400, "Tham số page phải là số nguyên >= 1.");
  }
  return parsed;
}

export function parsePageSizeParam(
  raw: string | null,
  fallback = OPS_DEFAULT_PAGE_SIZE,
): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new OpsSyncQueryError(400, "Tham số pageSize phải là số nguyên >= 1.");
  }
  return Math.min(parsed, OPS_MAX_PAGE_SIZE);
}

export function parseNonNegativeNumberParam(
  raw: string | null,
  name: string,
): number | null {
  if (!raw || !raw.trim()) return null;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new OpsSyncQueryError(400, `Tham số ${name} phải là số không âm hợp lệ.`);
  }
  return parsed;
}

/**
 * Hỗ trợ `updatedSince` dạng ISO-8601 (vd. `2026-12-01T00:00:00Z`) hoặc epoch seconds/ms.
 */
export function parseUpdatedSinceMs(raw: string | null): number | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0) {
      throw new OpsSyncQueryError(400, "Tham số updatedSince không hợp lệ.");
    }
    return num > 1e12 ? Math.floor(num) : Math.floor(num * 1000);
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) {
    throw new OpsSyncQueryError(400, "Tham số updatedSince không hợp lệ.");
  }
  return ms;
}

export function paginateArray<T>(
  items: T[],
  page: number,
  pageSize: number,
): { pagination: OpsPaginationMeta; items: T[] } {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  const sliced = items.slice(start, start + pageSize);
  return {
    pagination: {
      page: safePage,
      pageSize,
      total,
      totalPages,
      hasMore: safePage < totalPages,
    },
    items: sliced,
  };
}

function epochSecondsToIso(sec?: number): string | null {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return null;
  return new Date(sec * 1000).toISOString();
}

function resolveItemTimestampMs(
  updatedAt?: string | null,
  createdAt?: string | null,
): number {
  const u = updatedAt ? Date.parse(updatedAt) : NaN;
  if (Number.isFinite(u)) return u;
  const c = createdAt ? Date.parse(createdAt) : NaN;
  if (Number.isFinite(c)) return c;
  return 0;
}

function isDirectExternalImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (!/^https?:\/\//i.test(trimmed)) return false;
  if (/\/api\/download-image\b/i.test(trimmed)) return false;
  if (/\/_next\/image\b/i.test(trimmed)) return false;
  return true;
}

const FIRE_SAFETY_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "PCCC", pattern: /\bpccc\b|phòng cháy|chữa cháy/i },
  { label: "Báo cháy", pattern: /báo cháy|cảm biến khói|đầu báo khói/i },
  { label: "Bình chữa cháy", pattern: /bình chữa cháy|bình cứu hỏa|vòi chữa cháy/i },
  { label: "Lối / Thang thoát hiểm", pattern: /thoát hiểm|thang sắt thoát hiểm|ban công thoát hiểm/i },
  { label: "Cửa chống cháy", pattern: /cửa chống cháy|ngăn cháy/i },
  { label: "Hệ thống phun nước (Sprinkler)", pattern: /sprinkler|chữa cháy tự động/i },
];

const FEE_SNIPPET_PATTERN =
  /(?:điện|dien|nước|nuoc|dịch vụ|dich vu|wifi|internet|mạng|mang|gửi xe|gui xe|phí quản lý|phi quan ly|rác|thang máy)\s*[:\-]?\s*[^,.;\n]{2,60}/gi;

const PHONE_LIKE_PATTERN = /(?:\+?84|0)\s*(?:\d[\s.\-]?){8,10}/;

export function extractCleanFireSafetySignals(
  highlights: string[],
  summary: string,
): { mentioned: boolean; signals: string[] } {
  const blob = [...highlights, summary].join(" \n ");
  if (!blob.trim()) {
    return { mentioned: false, signals: [] };
  }
  const signals: string[] = [];
  for (const rule of FIRE_SAFETY_PATTERNS) {
    if (rule.pattern.test(blob)) {
      signals.push(rule.label);
    }
  }
  return {
    mentioned: signals.length > 0,
    signals,
  };
}

export function extractCleanFeeSnippets(
  highlights: string[],
  summary: string,
): string[] {
  const blob = [...highlights, summary].join("\n");
  if (!blob.trim()) return [];
  const matches = blob.match(FEE_SNIPPET_PATTERN) || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of matches) {
    const clean = raw.replace(/\s+/g, " ").trim();
    if (!clean || clean.length < 4) continue;
    if (PHONE_LIKE_PATTERN.test(clean)) continue;
    if (!/(?:\d|miễn phí|free|giá dân|bao gồm|nhà nước)/i.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

function buildPublicCodeForListing(id: string, publicNumber?: number): string {
  const code = getPublicListingCode(id, publicNumber);
  if (code && code !== "Chưa cấp mã") return code;
  const fallback = id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 6).toUpperCase();
  return fallback ? `HR-${fallback}` : "HR-UNKNOWN";
}

/**
 * Chuyển đổi từ `PublicApartmentIndexItem` sang DTO sạch cho Ops Sync.
 * Sử dụng whitelist tuyệt đối: KHÔNG spread object gốc nên không bao giờ rò rỉ
 * SĐT chủ nhà, địa chỉ số nhà gốc, tọa độ geo nội bộ, mã nguồn hay hoa hồng.
 */
export function mapPublicIndexItemToOpsListing(
  item: PublicApartmentIndexItem,
): OpsListingItem | null {
  // Bảo vệ chiều sâu: chỉ chấp nhận tin đã duyệt hiển thị công khai và không bị ẩn
  const submission = String(item.submissionStatus || "");
  const rawStatus = String(item.status || "");
  if (submission !== "published") return null;
  if (rawStatus !== "available" && rawStatus !== "rented") return null;

  const highlights = Array.isArray(item.aiHighlights)
    ? item.aiHighlights
        .filter((h): h is string => typeof h === "string" && h.trim().length > 0)
        .map((h) => h.trim())
    : [];
  const summary =
    typeof item.searchableDetails === "string"
      ? item.searchableDetails.trim()
      : "";
  const tags = Array.isArray(item.tags)
    ? item.tags.filter(
        (t): t is "pet_friendly" | "lake_view" =>
          t === "pet_friendly" || t === "lake_view",
      )
    : [];

  const amenityChecklist = extractAmenityChecklist({
    tags,
    aiContent: {
      highlights,
      description: summary,
    },
    details: summary,
    design: "",
  });

  const fireSafety = extractCleanFireSafetySignals(highlights, summary);
  const feeSnippets = extractCleanFeeSnippets(highlights, summary);
  const imageUrls = Array.isArray(item.imageUrls)
    ? item.imageUrls
        .filter((u): u is string => typeof u === "string")
        .map((u) => u.trim())
        .filter(isDirectExternalImageUrl)
    : [];

  const publicNumber =
    typeof item.publicNumber === "number" &&
    Number.isSafeInteger(item.publicNumber) &&
    item.publicNumber > 0
      ? item.publicNumber
      : null;

  return {
    id: String(item.id),
    publicCode: buildPublicCodeForListing(String(item.id), publicNumber ?? undefined),
    publicNumber,
    slug: typeof item.slug === "string" ? item.slug : "",
    title: typeof item.title === "string" ? item.title : "",
    displayAddress:
      typeof item.displayAddress === "string" ? item.displayAddress : "",
    district: typeof item.district === "string" ? item.district : "",
    category: typeof item.category === "string" ? item.category : "serviced_apartment",
    roomType: typeof item.roomType === "string" ? item.roomType : "studio",
    price: Number.isFinite(Number(item.price)) ? Number(item.price) : 0,
    area: Number.isFinite(Number(item.area)) ? Number(item.area) : 0,
    status: rawStatus,
    availability: {
      checkedAt:
        typeof item.availabilityCheckedAt === "string" &&
        item.availabilityCheckedAt.trim()
          ? item.availabilityCheckedAt.trim()
          : null,
      expectedAvailableDate:
        typeof item.expectedAvailableDate === "string" &&
        item.expectedAvailableDate.trim()
          ? item.expectedAvailableDate.trim()
          : null,
      manualUnconfirmed: Boolean(item.manualUnconfirmed),
    },
    terms: {
      deposit:
        typeof item.deposit === "string" && item.deposit.trim()
          ? item.deposit.trim()
          : null,
      minimumLease:
        typeof item.minimumLease === "string" && item.minimumLease.trim()
          ? item.minimumLease.trim()
          : null,
      feeSnippets,
    },
    fireSafety,
    amenities: amenityChecklist.available,
    tags,
    highlights,
    summary,
    imageUrls,
    isFeatured: Boolean(item.isFeatured),
    createdAt: epochSecondsToIso(item.createdAtSec),
    updatedAt: epochSecondsToIso(item.updatedAtSec),
  };
}

function normalizeDistrictToken(value: string): string {
  return searchText(value).replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
}

export interface OpsListingsQueryParams {
  minPrice: number | null;
  maxPrice: number | null;
  districts: string[];
  status: "all" | "available" | "rented";
  roomType: string;
  category: string;
  q: string;
  updatedSinceMs: number | null;
  page: number;
  pageSize: number;
}

export function parseOpsListingsParams(
  searchParams: URLSearchParams,
): OpsListingsQueryParams {
  const minPrice = parseNonNegativeNumberParam(
    searchParams.get("minPrice"),
    "minPrice",
  );
  const maxPrice = parseNonNegativeNumberParam(
    searchParams.get("maxPrice"),
    "maxPrice",
  );
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    throw new OpsSyncQueryError(400, "minPrice không được lớn hơn maxPrice.");
  }

  const rawDistricts = searchParams.get("districts") || searchParams.get("district") || "";
  const districts = rawDistricts
    .split(",")
    .map((d) => normalizeDistrictToken(d))
    .filter(Boolean);

  const rawStatus = (searchParams.get("status") || "all").trim().toLowerCase();
  if (!["all", "available", "rented"].includes(rawStatus)) {
    throw new OpsSyncQueryError(
      400,
      "Tham số status chỉ nhận: all, available, rented.",
    );
  }

  const roomType = (searchParams.get("roomType") || "").trim().toLowerCase();
  const category = (searchParams.get("category") || "").trim().toLowerCase();
  const q = searchText(searchParams.get("q") || "");
  const updatedSinceMs = parseUpdatedSinceMs(searchParams.get("updatedSince"));
  const page = parsePageParam(searchParams.get("page"), 1);
  const pageSize = parsePageSizeParam(
    searchParams.get("pageSize"),
    OPS_DEFAULT_PAGE_SIZE,
  );

  return {
    minPrice,
    maxPrice,
    districts,
    status: rawStatus as "all" | "available" | "rented",
    roomType,
    category,
    q,
    updatedSinceMs,
    page,
    pageSize,
  };
}

export async function getOpsListingsPayload(params: OpsListingsQueryParams) {
  const snapshot = await loadPublicApartmentsIndex({
    reason: "ops_sync_listings",
  });

  const districtSet = new Set(params.districts);
  const updatedSinceSec =
    params.updatedSinceMs !== null
      ? Math.floor(params.updatedSinceMs / 1000)
      : null;

  const filteredWithRecency: Array<{ recency: number; item: OpsListingItem }> = [];

  for (const rawItem of snapshot.items) {
    const mapped = mapPublicIndexItemToOpsListing(rawItem);
    if (!mapped) continue;

    if (params.minPrice !== null && mapped.price < params.minPrice) continue;
    if (params.maxPrice !== null && mapped.price > params.maxPrice) continue;
    if (params.status !== "all" && mapped.status !== params.status) continue;
    if (
      params.roomType &&
      mapped.roomType.toLowerCase() !== params.roomType
    ) {
      continue;
    }
    if (
      params.category &&
      mapped.category.toLowerCase() !== params.category
    ) {
      continue;
    }
    if (
      districtSet.size > 0 &&
      !districtSet.has(normalizeDistrictToken(mapped.district))
    ) {
      continue;
    }

    const recencySec = Math.max(
      Number(rawItem.updatedAtSec) || 0,
      Number(rawItem.createdAtSec) || 0,
    );
    if (updatedSinceSec !== null && recencySec < updatedSinceSec) continue;

    if (params.q) {
      const haystack = searchText(
        [
          mapped.publicCode,
          mapped.id,
          mapped.title,
          mapped.displayAddress,
          mapped.district,
          mapped.roomType,
          mapped.category,
          mapped.amenities.join(" "),
          mapped.highlights.join(" "),
          mapped.summary,
        ].join(" "),
      );
      if (!haystack.includes(params.q)) continue;
    }

    filteredWithRecency.push({ recency: recencySec, item: mapped });
  }

  filteredWithRecency.sort(
    (a, b) => b.recency - a.recency || a.item.id.localeCompare(b.item.id),
  );

  const paged = paginateArray(
    filteredWithRecency.map((entry) => entry.item),
    params.page,
    params.pageSize,
  );

  return {
    businessData: {
      schemaVersion: OPS_SYNC_SCHEMA_VERSION,
      filters: {
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        districts: params.districts,
        status: params.status,
        roomType: params.roomType || null,
        category: params.category || null,
        q: params.q || null,
        updatedSince:
          params.updatedSinceMs !== null
            ? new Date(params.updatedSinceMs).toISOString()
            : null,
      },
      pagination: paged.pagination,
      items: paged.items,
    },
    volatileMeta: {
      generatedAt: new Date().toISOString(),
      indexGeneratedAt:
        typeof snapshot.generatedAt === "number" && snapshot.generatedAt > 0
          ? new Date(snapshot.generatedAt).toISOString()
          : null,
    },
  };
}

async function safeCountQuery(
  queryLike: {
    count?: () => { get: () => Promise<{ data: () => { count?: number } }> };
    get?: () => Promise<{ size?: number; docs?: unknown[] }>;
  },
): Promise<number> {
  try {
    if (typeof queryLike.count === "function") {
      const snap = await queryLike.count().get();
      const count = snap.data()?.count;
      return typeof count === "number" && Number.isFinite(count) ? count : 0;
    }
    if (typeof queryLike.get === "function") {
      const snap = await queryLike.get();
      if (typeof snap.size === "number") return snap.size;
      if (Array.isArray(snap.docs)) return snap.docs.length;
    }
  } catch (error) {
    console.warn(
      "[ops-sync] count query fallback to 0:",
      error instanceof Error ? error.message : error,
    );
  }
  return 0;
}

async function loadOpsCountsCached(nowMs = Date.now()): Promise<{
  data: OpsCountsSnapshot;
  hit: boolean;
}> {
  const cached = globalOpsStore.__hrOpsSyncCountsCache;
  if (cached && nowMs - cached.fetchedAt < OPS_SYNC_CACHE_TTL_MS) {
    return { data: cached.data, hit: true };
  }
  if (globalOpsStore.__hrOpsSyncCountsInflight) {
    return { data: await globalOpsStore.__hrOpsSyncCountsInflight, hit: true };
  }

  const inflight = (async (): Promise<OpsCountsSnapshot> => {
    const aptCol = adminDb.collection("apartments");
    const shortCol = adminDb.collection("short_term_apartments");
    const stayCol = adminDb.collection("stay_bookings");

    const [
      totalApartments,
      pendingLongSubmissions,
      totalShortTerm,
      pendingShortSubmissions,
      pendingStayBookings,
    ] = await Promise.all([
      safeCountQuery(aptCol),
      safeCountQuery(aptCol.where("submissionStatus", "==", "pending")),
      safeCountQuery(shortCol),
      safeCountQuery(shortCol.where("submissionStatus", "==", "pending")),
      safeCountQuery(stayCol.where("status", "==", "pending")),
    ]);

    const result: OpsCountsSnapshot = {
      totalApartments,
      pendingLongSubmissions,
      totalShortTerm,
      pendingShortSubmissions,
      pendingStayBookings,
    };

    globalOpsStore.__hrOpsSyncCountsCache = {
      fetchedAt: Date.now(),
      data: result,
    };
    return result;
  })();

  globalOpsStore.__hrOpsSyncCountsInflight = inflight;
  try {
    return { data: await inflight, hit: false };
  } finally {
    if (globalOpsStore.__hrOpsSyncCountsInflight === inflight) {
      globalOpsStore.__hrOpsSyncCountsInflight = null;
    }
  }
}

async function loadOpsCoreSnapshotCached(nowMs = Date.now()): Promise<{
  data: OpsCoreSnapshot;
  hit: boolean;
}> {
  const cached = globalOpsStore.__hrOpsSyncCoreCache;
  if (cached && nowMs - cached.fetchedAt < OPS_SYNC_CACHE_TTL_MS) {
    return { data: cached.data, hit: true };
  }
  if (globalOpsStore.__hrOpsSyncCoreInflight) {
    return { data: await globalOpsStore.__hrOpsSyncCoreInflight, hit: true };
  }

  const inflight = (async (): Promise<OpsCoreSnapshot> => {
    const [sources, workSnap, baselineSnap, dealsSnap] = await Promise.all([
      Promise.all(CUSTOMER_SOURCES.map((c) => adminDb.collection(c).get())),
      adminDb.collection("customerWork").get(),
      adminDb.doc("accessConfig/customerLegacy").get(),
      adminDb
        .collection("deals")
        .limit(OPS_DEALS_QUERY_LIMIT + 1)
        .get(),
    ]);

    const workById = new Map<string, Record<string, unknown>>();
    for (const s of workSnap.docs) {
      workById.set(s.id, (s.data() || {}) as Record<string, unknown>);
    }

    const cutoff =
      baselineSnap.data()?.status === "complete"
        ? safeText(baselineSnap.data()?.capturedAt) || null
        : null;

    const userDocs = sources[0].docs;
    const profiles: OpsUserProfileSummary[] = [];
    const staffNames = new Map<string, string>();
    const ctvNames = new Map<string, string>();
    const customerAccountIds = new Set<string>();

    for (const s of userDocs) {
      const d = (s.data() || {}) as Record<string, unknown>;
      const role = safeText(d.role) || "user";
      const displayName = safeText(d.displayName) || safeText(d.email) || s.id;
      const email = safeText(d.email);
      const phoneNumber = safeText(d.phoneNumber);

      if (["admin", "director", "agent"].includes(role)) {
        staffNames.set(s.id, displayName);
      }
      if (["collaborator", "agent"].includes(role)) {
        ctvNames.set(s.id, displayName);
      }
      if (role === "user") {
        customerAccountIds.add(s.id);
      }

      profiles.push({
        uid: s.id,
        role,
        displayName,
        email,
        phoneNumber,
        requestStatus: safeText(d.requestStatus) || null,
        landlordApprovalStatus: safeText(d.landlordApprovalStatus) || null,
        createdAt: isoTime(d.createdAt || s.createTime),
        lastActiveAt: isoTime(d.lastActiveAt),
        updatedAt: isoTime(d.updatedAt || d.createdAt || s.createTime),
      });
    }

    const linkedBookingsByUser = new Map<string, string[]>();
    const rawCustomers: OperationCustomer[] = [];

    for (let index = 0; index < sources.length; index++) {
      const colName = CUSTOMER_SOURCES[index];
      for (const s of sources[index].docs) {
        const d = (s.data() || {}) as Record<string, unknown>;
        if (colName === "users" && safeText(d.role) !== "user") continue;
        if (
          colName === "user_bookings" &&
          d.isExternal !== true &&
          typeof d.userId === "string" &&
          customerAccountIds.has(d.userId)
        ) {
          const prev = linkedBookingsByUser.get(d.userId) || [];
          prev.push(`${colName}/${s.id}`);
          linkedBookingsByUser.set(d.userId, prev);
          continue;
        }
        const key = customerKey(colName, s.id);
        const row = operationCustomer(
          { collection: colName, id: s.id, data: d, createTime: s.createTime },
          workById.get(key),
          {},
          cutoff,
        );
        if (colName !== "users" && colName !== "customerLeads") {
          row.bookingKeys.push(`${colName}/${s.id}`);
        }
        if (row.referralCtvId) {
          row.referralName = ctvNames.get(row.referralCtvId) || row.referralName;
        }
        rawCustomers.push(row);
      }
    }

    for (const row of rawCustomers) {
      if (row.collection === "users") {
        row.bookingKeys = linkedBookingsByUser.get(row.id) || [];
      }
    }

    const customers: OpsCustomerItem[] = rawCustomers
      .map((c) => ({
        key: c.key,
        collection: c.collection,
        id: c.id,
        source: c.source,
        displayName: c.displayName,
        phoneNumber: c.phoneNumber,
        email: c.email,
        status: c.status,
        assignedAdminId: c.assignedAdminId,
        assignedAdminName: c.assignedAdminId
          ? staffNames.get(c.assignedAdminId) || ""
          : "",
        referralCtvId: c.referralCtvId,
        referralName: c.referralName,
        needs: c.needs,
        careNotes: c.careNotes || "",
        bookingKeys: [...c.bookingKeys].sort(),
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      }))
      .sort(
        (a, b) =>
          (b.createdAt || "").localeCompare(a.createdAt || "") ||
          a.key.localeCompare(b.key),
      );

    const bookingCollections = [
      "user_bookings",
      "ctv_bookings",
      "guest_consultations",
    ] as const;

    const rawWorkBookings: Array<WorkBooking & { reminderCount?: number }> = [];
    const bookings: OpsBookingItem[] = [];

    for (let i = 0; i < bookingCollections.length; i++) {
      const colName = bookingCollections[i];
      const snap = sources[i + 1];
      for (const s of snap.docs) {
        const d = (s.data() || {}) as Record<string, unknown>;
        const status = safeText(d.status);
        const assignedAdminId = safeText(d.assignedAdminId) || null;
        const assignedAdminName = assignedAdminId
          ? staffNames.get(assignedAdminId) || safeText(d.assignedAdminName)
          : "";
        const type: OpsBookingItem["type"] =
          colName === "user_bookings"
            ? d.isExternal === true
              ? "external"
              : "user"
            : colName === "ctv_bookings"
              ? "ctv"
              : "guest";

        rawWorkBookings.push({
          ...(d as Record<string, unknown>),
          id: s.id,
          collection: colName,
          status,
          dateTime: safeText(d.dateTime),
          assignedAdminId,
          reminderCount:
            typeof d.reminderCount === "number" ? d.reminderCount : 0,
        } as WorkBooking & { reminderCount?: number });

        bookings.push({
          id: s.id,
          collection: colName,
          type,
          status,
          clientName: safeText(d.clientName) || safeText(d.name),
          clientPhone: safeText(d.clientPhone) || safeText(d.phone),
          apartmentId: safeText(d.apartmentId),
          apartmentCode: safeText(d.apartmentCode) || safeText(d.apartmentId),
          dateTime: safeText(d.dateTime),
          confirmedDateTime: safeText(d.confirmedDateTime),
          assignedAdminId,
          assignedAdminName,
          ctvId: colName === "ctv_bookings" ? safeText(d.ctvId) : "",
          ctvName:
            colName === "ctv_bookings"
              ? ctvNames.get(safeText(d.ctvId)) || safeText(d.ctvName)
              : "",
          notes: safeText(d.notes),
          adminNotes: safeText(d.adminNotes),
          reminderCount:
            typeof d.reminderCount === "number" && Number.isFinite(d.reminderCount)
              ? d.reminderCount
              : 0,
          createdAt: isoTime(d.createdAt || s.createTime),
          updatedAt: isoTime(d.updatedAt || d.createdAt || s.createTime),
        });
      }
    }

    bookings.sort(
      (a, b) =>
        (b.updatedAt || b.createdAt || b.dateTime || "").localeCompare(
          a.updatedAt || a.createdAt || a.dateTime || "",
        ) || `${a.collection}/${a.id}`.localeCompare(`${b.collection}/${b.id}`),
    );

    const dealsTruncated = dealsSnap.docs.length > OPS_DEALS_QUERY_LIMIT;
    const deals = dealsSnap.docs
      .slice(0, OPS_DEALS_QUERY_LIMIT)
      .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }) as DealRecord)
      .sort(
        (a, b) =>
          String(b.updatedAt || b.createdAt || "").localeCompare(
            String(a.updatedAt || a.createdAt || ""),
          ) || String(a.id).localeCompare(String(b.id)),
      );

    const snapshot: OpsCoreSnapshot = {
      profiles,
      customers,
      bookings,
      rawWorkBookings,
      deals,
      dealsLimit: {
        limit: OPS_DEALS_QUERY_LIMIT,
        fetched: deals.length,
        truncated: dealsTruncated,
      },
    };

    globalOpsStore.__hrOpsSyncCoreCache = {
      fetchedAt: Date.now(),
      data: snapshot,
    };
    return snapshot;
  })();

  globalOpsStore.__hrOpsSyncCoreInflight = inflight;
  try {
    return { data: await inflight, hit: false };
  } finally {
    if (globalOpsStore.__hrOpsSyncCoreInflight === inflight) {
      globalOpsStore.__hrOpsSyncCoreInflight = null;
    }
  }
}

async function loadOpsProposalsCached(nowMs = Date.now()): Promise<{
  data: OpsProposalsSnapshot;
  hit: boolean;
}> {
  const cached = globalOpsStore.__hrOpsSyncProposalsCache;
  if (cached && nowMs - cached.fetchedAt < OPS_SYNC_CACHE_TTL_MS) {
    return { data: cached.data, hit: true };
  }
  if (globalOpsStore.__hrOpsSyncProposalsInflight) {
    return { data: await globalOpsStore.__hrOpsSyncProposalsInflight, hit: true };
  }

  const inflight = (async (): Promise<OpsProposalsSnapshot> => {
    const snap = await adminDb
      .collection("proposals")
      .limit(OPS_PROPOSALS_QUERY_LIMIT + 1)
      .get();

    const truncated = snap.docs.length > OPS_PROPOSALS_QUERY_LIMIT;
    const indexById = getPublicApartmentIndexByIdMap();

    const items: OpsProposalItem[] = snap.docs
      .slice(0, OPS_PROPOSALS_QUERY_LIMIT)
      .map((docSnap) => {
        const d = (docSnap.data() || {}) as Record<string, unknown>;
        const apartmentIds = Array.isArray(d.apartmentIds)
          ? d.apartmentIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
          : [];
        const clientSelectedIds = Array.isArray(d.clientSelectedIds)
          ? d.clientSelectedIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
          : [];
        const clientRespondedAt = isoTime(d.clientRespondedAt);
        const workflowStatus = resolveProposalWorkflowStatus({
          workflowStatus: safeText(d.workflowStatus),
          status: safeText(d.status),
          clientSelectedIds,
          clientRespondedAt,
        });

        const apartmentPublicCodes = apartmentIds.map((aptId) => {
          const idxItem = indexById?.get(aptId);
          return buildPublicCodeForListing(aptId, idxItem?.publicNumber);
        });

        return {
          id: docSnap.id,
          title: safeText(d.title),
          customerName: safeText(d.customerName),
          clientPhone: safeText(d.clientPhone),
          advisorUid: safeText(d.advisorUid),
          advisorName: safeText(d.advisorName),
          workflowStatus,
          status: safeText(d.status) || "active",
          apartmentIds,
          apartmentPublicCodes,
          clientSelectedIds,
          viewCount:
            typeof d.viewCount === "number" && Number.isFinite(d.viewCount)
              ? d.viewCount
              : 0,
          clientRespondedAt,
          createdAt: isoTime(d.createdAt || docSnap.createTime),
          updatedAt: isoTime(d.updatedAt || d.createdAt || docSnap.createTime),
        };
      })
      .sort(
        (a, b) =>
          String(b.updatedAt || b.createdAt || "").localeCompare(
            String(a.updatedAt || a.createdAt || ""),
          ) || a.id.localeCompare(b.id),
      );

    const snapshot: OpsProposalsSnapshot = {
      items,
      limit: {
        limit: OPS_PROPOSALS_QUERY_LIMIT,
        fetched: items.length,
        truncated,
      },
    };

    globalOpsStore.__hrOpsSyncProposalsCache = {
      fetchedAt: Date.now(),
      data: snapshot,
    };
    return snapshot;
  })();

  globalOpsStore.__hrOpsSyncProposalsInflight = inflight;
  try {
    return { data: await inflight, hit: false };
  } finally {
    if (globalOpsStore.__hrOpsSyncProposalsInflight === inflight) {
      globalOpsStore.__hrOpsSyncProposalsInflight = null;
    }
  }
}

function buildDealAlerts(deals: DealRecord[], todayIso: string): {
  overdueInstallments: OpsCommissionAlertItem[];
  dueSoonInstallments: OpsCommissionAlertItem[];
  expiringLeases: OpsExpiringLeaseItem[];
} {
  const overdueInstallments: OpsCommissionAlertItem[] = [];
  const dueSoonInstallments: OpsCommissionAlertItem[] = [];
  const expiringLeases: OpsExpiringLeaseItem[] = [];

  for (const deal of deals) {
    if (deal.stage === "cancelled") continue;

    for (const inst of Array.isArray(deal.installments) ? deal.installments : []) {
      const urgency = getInstallmentUrgency(inst, todayIso);
      if (
        (urgency.status === "overdue" || urgency.status === "due_soon") &&
        urgency.daysDiff !== null
      ) {
        const alertItem: OpsCommissionAlertItem = {
          dealId: deal.id,
          dealCode: deal.code || deal.id,
          apartmentCode: deal.apartmentCode || "",
          apartmentTitle: deal.apartmentTitle || "",
          clientName: deal.clientName || "",
          installmentId: inst.id,
          installmentLabel: inst.label || "",
          dueDate: inst.dueDate || "",
          daysDiff: urgency.daysDiff,
          landlordAmount: Math.max(0, Number(inst.landlordAmount) || 0),
          ctvAmount: Math.max(0, Number(inst.ctvAmount) || 0),
          ctvName: deal.ctvName || "",
        };
        if (urgency.status === "overdue") {
          overdueInstallments.push(alertItem);
        } else {
          dueSoonInstallments.push(alertItem);
        }
      }
    }

    const renewal = getLeaseRenewalAlert(deal, todayIso);
    if (
      (renewal.isExpiringSoon || renewal.isExpired) &&
      renewal.daysLeft !== null
    ) {
      expiringLeases.push({
        dealId: deal.id,
        dealCode: deal.code || deal.id,
        apartmentCode: deal.apartmentCode || "",
        apartmentTitle: deal.apartmentTitle || "",
        clientName: deal.clientName || "",
        clientPhone: deal.clientPhone || "",
        leaseEndDate: deal.leaseEndDate || "",
        daysLeft: renewal.daysLeft,
        isExpired: renewal.isExpired,
        renewalStatus: deal.renewalStatus || "none",
        renewalNote: deal.renewalNote || "",
      });
    }
  }

  overdueInstallments.sort(
    (a, b) =>
      a.daysDiff - b.daysDiff ||
      a.dealCode.localeCompare(b.dealCode) ||
      a.installmentId.localeCompare(b.installmentId),
  );
  dueSoonInstallments.sort(
    (a, b) =>
      a.daysDiff - b.daysDiff ||
      a.dealCode.localeCompare(b.dealCode) ||
      a.installmentId.localeCompare(b.installmentId),
  );
  expiringLeases.sort(
    (a, b) => a.daysLeft - b.daysLeft || a.dealCode.localeCompare(b.dealCode),
  );

  return { overdueInstallments, dueSoonInstallments, expiringLeases };
}

export async function getOpsSummaryPayload(options?: {
  monthFilter?: string;
  now?: Date;
}) {
  const monthFilter = (options?.monthFilter || "").trim();
  if (monthFilter && !/^\d{4}-\d{2}$/.test(monthFilter)) {
    throw new OpsSyncQueryError(400, "Tham số month phải theo định dạng YYYY-MM.");
  }

  const now = options?.now ?? new Date();
  const todayIso = todayIsoVietnam(now);
  const todayWorkDay = workDate(now);

  const [coreRes, countsRes, publicIndex] = await Promise.all([
    loadOpsCoreSnapshotCached(now.getTime()),
    loadOpsCountsCached(now.getTime()),
    loadPublicApartmentsIndex({ reason: "ops_sync_summary" }).catch(() => null),
  ]);

  const core = coreRes.data;
  const counts = countsRes.data;

  const registeredCustomers = core.customers.filter(
    (c) => c.source === "account",
  ).length;
  const leadCustomers = core.customers.length - registeredCustomers;
  const unassignedCustomers = core.customers.filter(
    (c) => !c.assignedAdminId,
  ).length;
  const processingCustomers = core.customers.filter(
    (c) =>
      !!c.assignedAdminId &&
      ["new", "in_progress", "contacted"].includes(c.status),
  ).length;

  const pendingBookings = core.rawWorkBookings.filter(
    (b) => b.status === "pending",
  ).length;
  const todayBookings = core.rawWorkBookings.filter(
    (b) => bookingSlot(b).day === todayWorkDay && b.status !== "failed",
  ).length;
  const unassignedBookings = core.rawWorkBookings.filter(
    (b) => !b.assignedAdminId && !closedBooking(b),
  ).length;
  const unconfirmedBookings = core.rawWorkBookings.filter(
    (b) => !!b.assignedAdminId && ["pending", "approved"].includes(b.status),
  ).length;
  const overdueBookings = core.rawWorkBookings.filter(
    (b) =>
      !!b.assignedAdminId &&
      !closedBooking(b) &&
      Boolean(bookingSlot(b).day) &&
      bookingSlot(b).day < todayWorkDay,
  ).length;

  const totalCtv = core.profiles.filter((p) => p.role === "collaborator").length;
  const totalAgents = core.profiles.filter((p) => p.role === "agent").length;
  const totalAdmins = core.profiles.filter(
    (p) => p.role === "admin" || p.role === "director",
  ).length;
  const pendingCtvRequests = core.profiles.filter(
    (p) => p.requestStatus === "pending",
  ).length;
  const pendingPartners = core.profiles.filter(
    (p) =>
      !["admin", "director"].includes(p.role) &&
      p.landlordApprovalStatus === "pending",
  ).length;

  const revenueSummary = summarizeDealsRevenue(core.deals, {
    monthFilter,
    todayIso,
  });
  const alerts = buildDealAlerts(core.deals, todayIso);

  const publishedApartments = publicIndex
    ? publicIndex.items.filter(
        (i) => i.submissionStatus === "published" && String(i.status) !== "hidden",
      ).length
    : counts.totalApartments;

  return {
    businessData: {
      schemaVersion: OPS_SYNC_SCHEMA_VERSION,
      todayIso,
      overview: {
        totalApartments: counts.totalApartments,
        publishedApartments,
        totalShortTerm: counts.totalShortTerm,
        pendingSubmissions:
          counts.pendingLongSubmissions + counts.pendingShortSubmissions,
        pendingStayBookings: counts.pendingStayBookings,
        totalCustomers: core.customers.length,
        registeredCustomers,
        leadCustomers,
        unassignedCustomers,
        processingCustomers,
        pendingBookings,
        todayBookings,
        unassignedBookings,
        unconfirmedBookings,
        overdueBookings,
        totalAccounts: core.profiles.length,
        totalCtv,
        totalAgents,
        totalAdmins,
        pendingCtvRequests,
        pendingPartners,
      },
      revenue: {
        monthFilter,
        totalDeals: revenueSummary.totalDeals,
        activeDeals: revenueSummary.activeDeals,
        signedOrBetterDeals: revenueSummary.signedOrBetterDeals,
        totalGrossExpected: revenueSummary.totalGrossExpected,
        totalGrossReceived: revenueSummary.totalGrossReceived,
        totalGrossPending: revenueSummary.totalGrossPending,
        totalGrossOverdue: revenueSummary.totalGrossOverdue,
        totalCtvExpected: revenueSummary.totalCtvExpected,
        totalCtvPaid: revenueSummary.totalCtvPaid,
        totalCtvUnpaid: revenueSummary.totalCtvUnpaid,
        netReceivedProfit: revenueSummary.netReceivedProfit,
        netExpectedProfit: revenueSummary.netExpectedProfit,
        overdueInstallmentCount: revenueSummary.overdueInstallmentCount,
        dueSoonInstallmentCount: revenueSummary.dueSoonInstallmentCount,
        expiringLeaseCount: revenueSummary.expiringLeaseCount,
        monthlySeries: revenueSummary.monthlySeries,
      },
      alerts,
      leadSources: {
        byLeadSource: revenueSummary.byLeadSource,
        byCampaign: revenueSummary.byCampaign,
      },
      limits: {
        deals: core.dealsLimit,
      },
    },
    volatileMeta: {
      generatedAt: now.toISOString(),
      cache: {
        hit: coreRes.hit && countsRes.hit,
        ttlSeconds: Math.round(OPS_SYNC_CACHE_TTL_MS / 1000),
      },
    },
  };
}

export type OpsCrmSection =
  | "all"
  | "customers"
  | "bookings"
  | "proposals"
  | "deals"
  | "expiringLeases";

export interface OpsCrmQueryParams {
  section: OpsCrmSection;
  status: string;
  updatedSinceMs: number | null;
  page: number;
  pageSize: number;
}

const VALID_CRM_SECTIONS = new Set<OpsCrmSection>([
  "all",
  "customers",
  "bookings",
  "proposals",
  "deals",
  "expiringLeases",
]);

export function parseOpsCrmParams(
  searchParams: URLSearchParams,
): OpsCrmQueryParams {
  const rawSection = (searchParams.get("section") || "all").trim();
  if (!VALID_CRM_SECTIONS.has(rawSection as OpsCrmSection)) {
    throw new OpsSyncQueryError(
      400,
      "Tham số section chỉ nhận: all, customers, bookings, proposals, deals, expiringLeases.",
    );
  }
  const status = (searchParams.get("status") || "").trim().toLowerCase();
  const updatedSinceMs = parseUpdatedSinceMs(searchParams.get("updatedSince"));
  const page = parsePageParam(searchParams.get("page"), 1);
  const pageSize = parsePageSizeParam(
    searchParams.get("pageSize"),
    OPS_DEFAULT_PAGE_SIZE,
  );

  return {
    section: rawSection as OpsCrmSection,
    status,
    updatedSinceMs,
    page,
    pageSize,
  };
}

function mapDealToCrmSummary(deal: DealRecord): OpsDealSummaryItem {
  return {
    id: deal.id,
    code: deal.code || deal.id,
    stage: deal.stage,
    apartmentId: deal.apartmentId || "",
    apartmentCode: deal.apartmentCode || "",
    apartmentTitle: deal.apartmentTitle || "",
    district: deal.district || "",
    clientName: deal.clientName || "",
    clientPhone: deal.clientPhone || "",
    ctvId: deal.ctvId || "",
    ctvName: deal.ctvName || "",
    monthlyRent: Math.max(0, Number(deal.monthlyRent) || 0),
    leaseStartDate: deal.leaseStartDate || "",
    leaseMonths: Number(deal.leaseMonths) || 0,
    leaseEndDate: deal.leaseEndDate || "",
    totalLandlordCommission: Math.max(
      0,
      Number(deal.totalLandlordCommission) || 0,
    ),
    totalCtvCommission: Math.max(0, Number(deal.totalCtvCommission) || 0),
    renewalStatus: deal.renewalStatus || "none",
    renewalNote: deal.renewalNote || "",
    leadSource: deal.leadSource || (deal.ctvId || deal.ctvName ? "ctv" : "organic"),
    utmCampaign: deal.utmCampaign || "",
    createdAt: deal.createdAt || "",
    updatedAt: deal.updatedAt || "",
  };
}

export async function getOpsCrmPayload(
  params: OpsCrmQueryParams,
  now = new Date(),
) {
  const todayIso = todayIsoVietnam(now);
  const needCore = params.section !== "proposals";
  const needProposals =
    params.section === "all" || params.section === "proposals";

  const [coreRes, proposalsRes] = await Promise.all([
    needCore ? loadOpsCoreSnapshotCached(now.getTime()) : Promise.resolve(null),
    needProposals
      ? loadOpsProposalsCached(now.getTime())
      : Promise.resolve(null),
  ]);

  const sinceMs = params.updatedSinceMs;
  const statusFilter = params.status;

  const includeCustomers =
    params.section === "all" || params.section === "customers";
  const includeBookings =
    params.section === "all" || params.section === "bookings";
  const includeDeals = params.section === "all" || params.section === "deals";
  const includeExpiring =
    params.section === "all" || params.section === "expiringLeases";

  const filteredCustomers =
    includeCustomers && coreRes
      ? coreRes.data.customers.filter((c) => {
          if (statusFilter && c.status.toLowerCase() !== statusFilter) {
            return false;
          }
          if (
            sinceMs !== null &&
            resolveItemTimestampMs(c.updatedAt, c.createdAt) < sinceMs
          ) {
            return false;
          }
          return true;
        })
      : null;

  const filteredBookings =
    includeBookings && coreRes
      ? coreRes.data.bookings.filter((b) => {
          if (statusFilter && b.status.toLowerCase() !== statusFilter) {
            return false;
          }
          if (
            sinceMs !== null &&
            resolveItemTimestampMs(b.updatedAt, b.createdAt) < sinceMs
          ) {
            return false;
          }
          return true;
        })
      : null;

  const filteredProposals =
    needProposals && proposalsRes
      ? proposalsRes.data.items.filter((p) => {
          if (
            statusFilter &&
            p.workflowStatus.toLowerCase() !== statusFilter &&
            p.status.toLowerCase() !== statusFilter
          ) {
            return false;
          }
          if (
            sinceMs !== null &&
            resolveItemTimestampMs(p.updatedAt, p.createdAt) < sinceMs
          ) {
            return false;
          }
          return true;
        })
      : null;

  const filteredDeals =
    includeDeals && coreRes
      ? coreRes.data.deals
          .filter((d) => {
            if (statusFilter && String(d.stage).toLowerCase() !== statusFilter) {
              return false;
            }
            if (
              sinceMs !== null &&
              resolveItemTimestampMs(d.updatedAt, d.createdAt) < sinceMs
            ) {
              return false;
            }
            return true;
          })
          .map(mapDealToCrmSummary)
      : null;

  const filteredExpiring =
    includeExpiring && coreRes
      ? buildDealAlerts(
          sinceMs !== null
            ? coreRes.data.deals.filter(
                (d) =>
                  resolveItemTimestampMs(d.updatedAt, d.createdAt) >= sinceMs,
              )
            : coreRes.data.deals,
          todayIso,
        ).expiringLeases.filter((lease) =>
          statusFilter
            ? lease.renewalStatus.toLowerCase() === statusFilter
            : true,
        )
      : null;

  const counts: Record<string, number> = {};
  if (filteredCustomers) counts.customers = filteredCustomers.length;
  if (filteredBookings) {
    counts.bookings = filteredBookings.length;
    counts.pendingBookings = filteredBookings.filter(
      (b) => b.status === "pending",
    ).length;
  }
  if (filteredProposals) counts.proposals = filteredProposals.length;
  if (filteredDeals) counts.deals = filteredDeals.length;
  if (filteredExpiring) counts.expiringLeases = filteredExpiring.length;

  const limits: Record<string, OpsQueryLimitInfo> = {};
  if (coreRes && (includeDeals || includeExpiring)) {
    limits.deals = coreRes.data.dealsLimit;
  }
  if (proposalsRes && needProposals) {
    limits.proposals = proposalsRes.data.limit;
  }

  const businessData: Record<string, unknown> = {
    schemaVersion: OPS_SYNC_SCHEMA_VERSION,
    todayIso,
    filters: {
      section: params.section,
      status: params.status || null,
      updatedSince:
        sinceMs !== null ? new Date(sinceMs).toISOString() : null,
    },
    counts,
    limits,
  };

  if (filteredCustomers) {
    businessData.customers = paginateArray(
      filteredCustomers,
      params.page,
      params.pageSize,
    );
  }
  if (filteredBookings) {
    businessData.bookings = paginateArray(
      filteredBookings,
      params.page,
      params.pageSize,
    );
  }
  if (filteredProposals) {
    businessData.proposals = paginateArray(
      filteredProposals,
      params.page,
      params.pageSize,
    );
  }
  if (filteredDeals) {
    businessData.deals = paginateArray(
      filteredDeals,
      params.page,
      params.pageSize,
    );
  }
  if (filteredExpiring) {
    businessData.expiringLeases = paginateArray(
      filteredExpiring,
      params.page,
      params.pageSize,
    );
  }

  const allCacheHit =
    (!coreRes || coreRes.hit) && (!proposalsRes || proposalsRes.hit);

  return {
    businessData,
    volatileMeta: {
      generatedAt: now.toISOString(),
      cache: {
        hit: allCacheHit,
        ttlSeconds: Math.round(OPS_SYNC_CACHE_TTL_MS / 1000),
      },
    },
  };
}

export interface OpsCtvQueryParams {
  role: "all" | "collaborator" | "agent";
  q: string;
  page: number;
  pageSize: number;
}

export function parseOpsCtvParams(
  searchParams: URLSearchParams,
): OpsCtvQueryParams {
  const rawRole = (searchParams.get("role") || "all").trim().toLowerCase();
  if (!["all", "collaborator", "agent"].includes(rawRole)) {
    throw new OpsSyncQueryError(
      400,
      "Tham số role chỉ nhận: all, collaborator, agent.",
    );
  }
  const q = searchText(searchParams.get("q") || "");
  const page = parsePageParam(searchParams.get("page"), 1);
  const pageSize = parsePageSizeParam(
    searchParams.get("pageSize"),
    OPS_DEFAULT_PAGE_SIZE,
  );
  return {
    role: rawRole as "all" | "collaborator" | "agent",
    q,
    page,
    pageSize,
  };
}

export async function getOpsCtvPayload(
  params: OpsCtvQueryParams,
  now = new Date(),
) {
  const coreRes = await loadOpsCoreSnapshotCached(now.getTime());
  const core = coreRes.data;

  const ctvProfiles = core.profiles.filter((p) =>
    params.role === "all"
      ? p.role === "collaborator" || p.role === "agent"
      : p.role === params.role,
  );

  const referredBookingsByUid = new Map<string, OpsBookingItem[]>();
  const assignedBookingsByUid = new Map<string, OpsBookingItem[]>();
  for (const b of core.bookings) {
    if (b.collection === "ctv_bookings" && b.ctvId) {
      const list = referredBookingsByUid.get(b.ctvId) || [];
      list.push(b);
      referredBookingsByUid.set(b.ctvId, list);
    }
    if (b.assignedAdminId) {
      const list = assignedBookingsByUid.get(b.assignedAdminId) || [];
      list.push(b);
      assignedBookingsByUid.set(b.assignedAdminId, list);
    }
  }

  const leadsCountByUid = new Map<string, number>();
  for (const c of core.customers) {
    if (c.referralCtvId) {
      leadsCountByUid.set(
        c.referralCtvId,
        (leadsCountByUid.get(c.referralCtvId) || 0) + 1,
      );
    }
  }

  const dealsByUid = new Map<string, DealRecord[]>();
  for (const d of core.deals) {
    if (d.ctvId) {
      const list = dealsByUid.get(d.ctvId) || [];
      list.push(d);
      dealsByUid.set(d.ctvId, list);
    }
  }

  const rows = ctvProfiles
    .filter((p) => {
      if (!params.q) return true;
      return searchText(
        `${p.displayName} ${p.email} ${p.phoneNumber} ${p.uid}`,
      ).includes(params.q);
    })
    .map((p) => {
      const referred = referredBookingsByUid.get(p.uid) || [];
      const assigned = assignedBookingsByUid.get(p.uid) || [];
      const uniqueBookingKeys = new Set<string>();
      let completedViewings = 0;

      for (const b of [...referred, ...assigned]) {
        const bKey = `${b.collection}/${b.id}`;
        if (uniqueBookingKeys.has(bKey)) continue;
        uniqueBookingKeys.add(bKey);
        if (b.status === "contacted") completedViewings += 1;
      }

      const ctvDeals = dealsByUid.get(p.uid) || [];
      const nonCancelledDealCount = ctvDeals.filter(
        (d) => d.stage !== "cancelled",
      ).length;
      const dealSummary = summarizeDealsRevenue(ctvDeals, {
        todayIso: todayIsoVietnam(now),
      });

      return {
        uid: p.uid,
        displayName: p.displayName,
        email: p.email,
        phoneNumber: p.phoneNumber,
        role: p.role,
        requestStatus: p.requestStatus,
        createdAt: p.createdAt,
        lastActiveAt: p.lastActiveAt,
        performance: {
          referredBookings: referred.length,
          assignedBookings: assigned.length,
          completedViewings,
          referredLeads: leadsCountByUid.get(p.uid) || 0,
          totalDeals: nonCancelledDealCount,
          signedOrBetterDeals: dealSummary.signedOrBetterDeals,
          commissionExpected: dealSummary.totalCtvExpected,
          commissionPaid: dealSummary.totalCtvPaid,
          commissionUnpaid: dealSummary.totalCtvUnpaid,
        },
      };
    })
    .sort(
      (a, b) =>
        b.performance.commissionExpected - a.performance.commissionExpected ||
        b.performance.totalDeals - a.performance.totalDeals ||
        b.performance.referredBookings +
          b.performance.assignedBookings -
          (a.performance.referredBookings + a.performance.assignedBookings) ||
        a.uid.localeCompare(b.uid),
    );

  const totals = rows.reduce(
    (acc, item) => {
      acc.totalCtv += 1;
      if (item.role === "collaborator") acc.collaborators += 1;
      if (item.role === "agent") acc.agents += 1;
      acc.totalViewings += item.performance.completedViewings;
      acc.totalDeals += item.performance.totalDeals;
      acc.totalCtvCommissionExpected += item.performance.commissionExpected;
      acc.totalCtvCommissionPaid += item.performance.commissionPaid;
      acc.totalCtvCommissionUnpaid += item.performance.commissionUnpaid;
      return acc;
    },
    {
      totalCtv: 0,
      collaborators: 0,
      agents: 0,
      totalViewings: 0,
      totalDeals: 0,
      totalCtvCommissionExpected: 0,
      totalCtvCommissionPaid: 0,
      totalCtvCommissionUnpaid: 0,
    },
  );

  const paged = paginateArray(rows, params.page, params.pageSize);

  return {
    businessData: {
      schemaVersion: OPS_SYNC_SCHEMA_VERSION,
      filters: {
        role: params.role,
        q: params.q || null,
      },
      totals,
      limits: {
        deals: core.dealsLimit,
      },
      pagination: paged.pagination,
      items: paged.items,
    },
    volatileMeta: {
      generatedAt: now.toISOString(),
      cache: {
        hit: coreRes.hit,
        ttlSeconds: Math.round(OPS_SYNC_CACHE_TTL_MS / 1000),
      },
    },
  };
}
