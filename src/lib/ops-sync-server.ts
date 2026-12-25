import { adminDb } from "@/firebase/admin-init";
import { extractAmenityChecklist } from "@/lib/apartment-amenities";
import { maskPublicAddressInMultilineText } from "@/lib/apartment-pii";
import {
  getPublicApartmentIndexByIdMap,
  loadPublicApartmentsIndex,
  type PublicApartmentIndexItem,
} from "@/lib/apartment-snapshot";
import { buildApartmentPath } from "@/lib/apartment-url";
import {
  bookingSlot,
  closedBooking,
  searchText,
  workDate,
  type WorkBooking,
} from "@/lib/booking-workflow";
import { normalizeApartmentCategory } from "@/lib/constants";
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
import { parsePhoneList } from "@/lib/phone-list";
import { resolveProposalWorkflowStatus } from "@/lib/proposal-status";
import {
  buildPublicFeeSummary,
  sanitizePublicPricingBreakdown,
  type PublicPricingBreakdown,
} from "@/lib/public-fee-display";
import {
  dedupeApartmentHighlights,
  maskPublicAddressInText,
  sanitizeDisplayAddressFromExact,
} from "@/lib/seo-content-cleaner";
import { getPublicListingCode } from "@/lib/source-code";
import type { ApartmentPricingBreakdown, FeatureTag } from "@/lib/types";

export const OPS_SYNC_SCHEMA_VERSION = 1;
export const OPS_SYNC_CACHE_TTL_MS = 120_000; // 2 phút
export const OPS_DEALS_QUERY_LIMIT = 500;
export const OPS_PROPOSALS_QUERY_LIMIT = 300;
export const OPS_DEFAULT_PAGE_SIZE = 50;
export const OPS_MAX_PAGE_SIZE = 200;
export const OPS_LISTING_DETAILS_MAX_IDS = 20;
export const OPS_LISTING_DETAILS_CACHE_TTL_MS = OPS_SYNC_CACHE_TTL_MS;
export const OPS_LISTING_DETAILS_CACHE_MAX_ENTRIES = 200;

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

interface CachedSanitizedListingDetail {
  fetchedAt: number;
  updatedAtSec: number;
  item: OpsListingDetailItem;
}

// SINGLE-INSTANCE ONLY (maxInstances: 1, memoryMiB: 512)
const globalOpsStore = globalThis as typeof globalThis & {
  __hrOpsSyncCoreCache?: TimedCacheEntry<OpsCoreSnapshot> | null;
  __hrOpsSyncCoreInflight?: Promise<OpsCoreSnapshot> | null;
  __hrOpsSyncCountsCache?: TimedCacheEntry<OpsCountsSnapshot> | null;
  __hrOpsSyncCountsInflight?: Promise<OpsCountsSnapshot> | null;
  __hrOpsSyncProposalsCache?: TimedCacheEntry<OpsProposalsSnapshot> | null;
  __hrOpsSyncProposalsInflight?: Promise<OpsProposalsSnapshot> | null;
  __hrOpsSyncListingDetailsCache?: Map<string, CachedSanitizedListingDetail> | null;
  __hrOpsSyncListingDetailsInflight?: Map<
    string,
    Promise<OpsListingDetailItem | null>
  > | null;
};

export function clearOpsSyncCachesForTests(): void {
  globalOpsStore.__hrOpsSyncCoreCache = null;
  globalOpsStore.__hrOpsSyncCoreInflight = null;
  globalOpsStore.__hrOpsSyncCountsCache = null;
  globalOpsStore.__hrOpsSyncCountsInflight = null;
  globalOpsStore.__hrOpsSyncProposalsCache = null;
  globalOpsStore.__hrOpsSyncProposalsInflight = null;
  globalOpsStore.__hrOpsSyncListingDetailsCache?.clear();
  globalOpsStore.__hrOpsSyncListingDetailsCache = null;
  globalOpsStore.__hrOpsSyncListingDetailsInflight?.clear();
  globalOpsStore.__hrOpsSyncListingDetailsInflight = null;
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

// ============================================================================
// ĐẦU MỐI LẤY CHI TIẾT NỘI BỘ AN TOÀN CTV (CHỈ ĐỌC — CHỌN CĂN ĐÍCH DANH)
// ============================================================================

const OPS_DOC_ID_RE = /^[a-zA-Z0-9_-]{3,128}$/;
const OPS_PUBLIC_CODE_RE = /^HR[-_]?(\d{1,10})$/i;

const CTV_GOOGLE_MAPS_URL_RE =
  /https?:\/\/(?:(?:www\.)?(?:google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps))(?:[^\s)\],;]|,(?=\S)|;(?=\S))*/gi;
const CTV_GOOGLE_MAPS_BARE_RE =
  /(?:^|(?<=[\s(\[:,;]))(?:www\.)?(?:google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)(?:[^\s)\],;]|,(?=\S)|;(?=\S))*/gi;
const CTV_AT_COORDS_RE =
  /@-?\d{1,2}\.\d{3,10}\s*,\s*-?\d{1,3}\.\d{3,10}(?:\s*,\s*\d+(?:\.\d+)?z)?/gi;
const CTV_LAT_LNG_PAIR_RE =
  /(?:t[oọ]a\s*[đd][oộ]\s*[:=\-]?\s*)?(?:lat(?:itude)?\s*[:=\-]?\s*)?-?(?:[1-8]?\d|90)\.\d{3,10}\s*[,;\s/|]+\s*(?:lng|lon|long(?:itude)?)?\s*[:=\-]?\s*-?(?:1[0-7]\d|\d{1,2})\.\d{3,10}\b/gi;
const CTV_LABELED_COORD_RE =
  /\b(?:t[oọ]a\s*[đd][oộ]|v[iĩ]\s*[đd][oộ]|kinh\s*[đd][oộ]|gps|link\s*map|google\s*maps?|v[iị]\s*tr[ií]\s*map)\s*[:=\-]\s*[^\n;|]+/gi;
const CTV_SINGLE_LATLNG_RE =
  /\b(?:lat|lng|lon|latitude|longitude)\s*[:=\-]\s*-?\d{1,3}\.\d{2,10}\b/gi;

const CTV_VN_PHONE_RE =
  /(?<![\d.,])(?:\+?84|0)(?:[\s.\-()]*\d){8,10}(?!\d)/g;
const CTV_LANDLINE_PAREN_RE =
  /\(0\d{1,3}\)[\s.\-]*(?:\d[\s.\-]*){6,9}(?!\d)/g;
const CTV_INTL_PHONE_RE =
  /(?<![\d.,])\+\d{1,3}(?:[\s.\-()]*\d){7,12}(?!\d)/g;

const CTV_INLINE_DOOR_PASS_RE =
  /(?:^|[,;·|–—\-]\s*|\s+)(?:(?:pass(?:word)?\s*(?:c[uử]a|c[oổ]ng|nh[aà]|ph[oò]ng|kh[oó]a|v[aâ]n\s*tay)|m[aậ]t\s*kh[aẩ]u\s*(?:c[uử]a|c[oổ]ng|nh[aà]|ph[oò]ng|kh[oó]a|wifi\s*ch[uủ])|m[aã]\s*(?:m[oở]\s*)?(?:c[uử]a|c[oổ]ng|kh[oó]a)|mk\s*(?:c[uử]a|c[oổ]ng|kh[oó]a))[^.,;\n|]*|pass(?:word)?\s*[:=\-]\s*[A-Za-z0-9*#@._\-]{1,32})/gi;

const CTV_INLINE_OWNER_CONTACT_RE =
  /(?:^|[,;·|–—\-]\s*|\s+)(?:s[đd]t|s[oố]\s*[đd]i[eệ]n\s*tho[aạ]i|hotline|zalo|li[eê]n\s*h[eệ]|lh|g[oọ]i|call)\s*(?:ch[uủ](?:\s*nh[aà]|\s*[đd][aầ]u\s*t[uư])?|qu[aả]n\s*l[yý]|ql)\s*(?:[:=\-]?\s*[^\n.;|,]{0,60})?/gi;

const CTV_INLINE_LABELED_CONTACT_RE =
  /(?:^|[,;·|–—\-]\s*|\s+)(?:s[đd]t|s[oố]\s*[đd]i[eệ]n\s*tho[aạ]i|zalo|hotline|ch[uủ]\s*nh[aà]|ch[uủ]\s*[đd][aầ]u\s*t[uư])\s*[:=\-]\s*[^\n.;|,]*/gi;

const CTV_DROP_LINE_FOLDED_PATTERNS: RegExp[] = [
  /^\s*(?:[-•*+]\s*)?(?:dia\s*chi\s*(?:full|chinh\s*xac|chi\s*tiet|goc|cu\s*the)|so\s*nha(?:\s*cu\s*the)?|so\s*phong\s*cu\s*the|toa\s*do|link\s*map|google\s*maps?)\s*:/,
  /(?:^|[\s\-•✓:*[\](])(?:pass(?:word)?\s*(?:cua|cong|nha|phong|khoa|van\s*tay)?|mat\s*khau\s*(?:cua|cong|nha|phong|khoa|wifi\s*chu)?|ma\s*(?:mo\s*)?(?:cua|cong|khoa)|mk\s*(?:cua|cong|khoa))\b/,
  /(?:^|[\s\-•✓:*[\](])(?:sdt\s*(?:chu|lien\s*he|ql|quan\s*ly|chu\s*nha)?|so\s*dien\s*thoai\s*(?:chu|lien\s*he|chu\s*nha)?|hotline\s*(?:chu|nha|toa)?|zalo\s*(?:chu|lien\s*he|chu\s*nha)|(?:lh|lien\s*he|goi|call)\s*(?:chu(?:\s*nha|\s*dau\s*tu)?|ql|quan\s*ly)|chu\s*nha\s*[:\-]|chu\s*dau\s*tu\s*[:\-]|sdt\s*[:\-]|zalo\s*[:\-]|hotline\s*[:\-])/,
];

export interface OpsListingDetailItem {
  id: string;
  publicCode: string;
  publicNumber: number | null;
  sourceCode: string;
  slug: string;
  title: string;
  displayAddress: string;
  district: string;
  category: string;
  roomType: string;
  price: number;
  area: number;
  status: "available" | "rented";
  submissionStatus: "published";
  isFeatured: boolean;
  availability: {
    checkedAt: string | null;
    expectedAvailableDate: string | null;
    manualUnconfirmed: boolean;
  };
  commission: {
    policy: string | null;
    numeric: number | null;
  };
  fees: {
    electricity: string | null;
    water: string | null;
    internet: string | null;
    serviceFee: string | null;
    parking: string | null;
    otherExtraItems: Array<{ label: string; display: string }>;
    rawServiceFees: string | null;
    breakdown: PublicPricingBreakdown | null;
  };
  terms: {
    deposit: string | null;
    minimumLease: string | null;
  };
  description: {
    full: string;
    aiDescription: string;
    rawCleaned: string;
    highlights: string[];
    design: string;
  };
  amenities: {
    available: string[];
    unconfirmed: string[];
    tags: FeatureTag[];
  };
  fireSafety: {
    mentioned: boolean;
    signals: string[];
    notes: string[];
  };
  internalNotes: string;
  imageUrls: string[];
  floorPlanUrl: string | null;
  videoUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface OpsListingDetailsToken {
  type: "id" | "code";
  raw: string;
  normalized: string;
  publicNumber?: number;
}

export interface OpsListingDetailsQueryParams {
  ids: string[];
  codes: string[];
  tokens: OpsListingDetailsToken[];
}

interface CtvSanitizeContext {
  district: string;
  exactAddress: string;
  exactAddressVariants: Array<{ pattern: RegExp; replacement: string }>;
  knownPhonePatterns: RegExp[];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function foldVietnamese(value: string): string {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase();
}

function buildKnownPhonePatterns(phoneSources: unknown[]): RegExp[] {
  const digitSet = new Set<string>();
  for (const source of phoneSources) {
    if (typeof source !== "string" || !source.trim()) continue;
    for (const part of parsePhoneList(source)) {
      const digits = part.replace(/\D/g, "");
      if (digits.length < 7 || digits.length > 15) continue;
      digitSet.add(digits);
      if (digits.startsWith("0") && digits.length >= 9) {
        digitSet.add(`84${digits.slice(1)}`);
      } else if (digits.startsWith("84") && digits.length >= 10) {
        digitSet.add(`0${digits.slice(2)}`);
      }
    }
  }

  const patterns: RegExp[] = [];
  for (const digits of digitSet) {
    const flex = digits.split("").map(escapeRegExp).join("[\\s.\\-()/]*");
    patterns.push(new RegExp(`(?<!\\d)\\+?${flex}(?!\\d)`, "gi"));
  }
  return patterns;
}

function buildExactAddressVariants(
  exactAddress: string,
  district: string,
): Array<{ pattern: RegExp; replacement: string }> {
  const raw = exactAddress.replace(/[⁄∕]/g, "/").trim();
  if (!raw) return [];

  const candidates = new Set<string>([raw]);
  const firstSegment = raw.split(",")[0]?.trim() || "";
  if (firstSegment && /\d/.test(firstSegment)) {
    candidates.add(firstSegment);
    const withoutHousePrefix = firstSegment
      .replace(/^(?:s[oố]\s*nh[aà]|s[oố]|sn|nh[aà](?:\s*s[oố])?)\s*\.?\s*/i, "")
      .trim();
    if (withoutHousePrefix && /\d/.test(withoutHousePrefix)) {
      candidates.add(withoutHousePrefix);
    }
  }

  const sorted = Array.from(candidates).sort((a, b) => b.length - a.length);
  const out: Array<{ pattern: RegExp; replacement: string }> = [];
  for (const candidate of sorted) {
    if (candidate.length < 4) continue;
    const safeReplacement =
      sanitizeDisplayAddressFromExact(candidate) ||
      sanitizeDisplayAddressFromExact(raw) ||
      district;
    const escaped = escapeRegExp(candidate).replace(/\s+/g, "\\s+");
    out.push({
      pattern: new RegExp(escaped, "gi"),
      replacement: safeReplacement,
    });
  }
  return out;
}

function buildCtvSanitizeContext(
  district: string,
  exactAddress: string,
  phoneSources: unknown[],
): CtvSanitizeContext {
  return {
    district: district.trim(),
    exactAddress: exactAddress.trim(),
    exactAddressVariants: buildExactAddressVariants(exactAddress, district),
    knownPhonePatterns: buildKnownPhonePatterns(phoneSources),
  };
}

function stripKnownPhonesAndCoordsInline(
  text: string,
  ctx: CtvSanitizeContext,
): string {
  let out = String(text || "").replace(/[⁄∕]/g, "/");
  if (!out.trim()) return "";

  for (const re of ctx.knownPhonePatterns) {
    out = out.replace(re, "");
  }

  out = out
    .replace(CTV_LANDLINE_PAREN_RE, "")
    .replace(CTV_VN_PHONE_RE, "")
    .replace(CTV_INTL_PHONE_RE, "")
    .replace(CTV_GOOGLE_MAPS_URL_RE, "")
    .replace(CTV_GOOGLE_MAPS_BARE_RE, "")
    .replace(CTV_AT_COORDS_RE, "")
    .replace(CTV_LAT_LNG_PAIR_RE, "")
    .replace(CTV_LABELED_COORD_RE, "")
    .replace(CTV_SINGLE_LATLNG_RE, "")
    .replace(CTV_INLINE_DOOR_PASS_RE, "")
    .replace(CTV_INLINE_OWNER_CONTACT_RE, "")
    .replace(CTV_INLINE_LABELED_CONTACT_RE, "");

  for (const variant of ctx.exactAddressVariants) {
    out = out.replace(variant.pattern, variant.replacement);
  }

  return out;
}

function cleanupPunctuationArtifacts(text: string): string {
  return text
    .replace(/\(\s*\)/g, "")
    .replace(/\[\s*\]/g, "")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/([,;])\s*([.,;])+/g, "$2")
    .replace(/([|·])\s*([|·])+/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[,;·|–—\-\s]+|[,;·|–—\-\s]+$/g, "")
    .trim();
}

/**
 * Làm sạch 1 dòng văn bản cho chế độ CTV-safe:
 * GIỮ LẠI hoa hồng, phụ phí, PCCC, tiện ích, ghi chú vận hành hợp lệ;
 * XÓA TUYỆT ĐỐI SĐT, thông tin liên hệ chủ nhà, số nhà/ngõ ngách gốc, mật khẩu cửa, tọa độ GPS & link Google Maps.
 */
function sanitizeCtvSafeInlineText(
  rawText: unknown,
  ctx: CtvSanitizeContext,
): string {
  if (typeof rawText !== "string") return "";
  const singleLine = rawText.replace(/\r?\n/g, " ").trim();
  if (!singleLine) return "";

  const stripped = stripKnownPhonesAndCoordsInline(singleLine, ctx);
  const masked = maskPublicAddressInText(
    stripped,
    ctx.district,
    ctx.exactAddress,
  );
  const cleaned = cleanupPunctuationArtifacts(masked);
  if (!cleaned) return "";

  // Bỏ nhãn rỗng còn sót sau khi xóa giá trị (vd: "SĐT:", "Pass cửa:", "Google Maps:")
  if (/^[^:]{1,28}:\s*$/.test(cleaned)) return "";
  return cleaned;
}

/**
 * Làm sạch văn bản nhiều dòng (mô tả đầy đủ, ghi chú vận hành nội bộ, thiết kế, phụ phí nhiều dòng)
 * giữ nguyên cấu trúc Markdown/xuống dòng nhưng chặn tuyệt đối mọi rò rỉ PII/địa chỉ/tọa độ/pass cửa.
 */
function sanitizeCtvSafeMultilineText(
  rawText: unknown,
  ctx: CtvSanitizeContext,
): string {
  if (typeof rawText !== "string") return "";
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return "";

  const keptLines: string[] = [];
  for (const rawLine of normalized.split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (keptLines.length > 0 && keptLines[keptLines.length - 1] !== "") {
        keptLines.push("");
      }
      continue;
    }

    const headingMatch = /^(#{1,4}\s+)(.+)$/.exec(trimmed);
    const bulletMatch = !headingMatch ? /^([-*•✓])\s+(.+)$/.exec(trimmed) : null;
    const prefix = headingMatch
      ? headingMatch[1]
      : bulletMatch
        ? "- "
        : "";
    const body = headingMatch
      ? headingMatch[2].trim()
      : bulletMatch
        ? bulletMatch[2].trim()
        : trimmed;

    const foldedBody = foldVietnamese(body);
    if (CTV_DROP_LINE_FOLDED_PATTERNS[0].test(foldedBody)) {
      continue;
    }

    const strippedBody = stripKnownPhonesAndCoordsInline(body, ctx);
    if (
      CTV_DROP_LINE_FOLDED_PATTERNS.some((re) => re.test(foldedBody)) &&
      cleanupPunctuationArtifacts(strippedBody).length < 4
    ) {
      continue;
    }

    const maskedBody = maskPublicAddressInText(
      strippedBody,
      ctx.district,
      ctx.exactAddress,
    );
    const cleanedBody = cleanupPunctuationArtifacts(maskedBody);
    if (!cleanedBody || cleanedBody.length < 2) continue;
    if (/^[^:]{1,28}:\s*$/.test(cleanedBody)) continue;

    keptLines.push(`${prefix}${cleanedBody}`);
  }

  while (keptLines.length > 0 && keptLines[keptLines.length - 1] === "") {
    keptLines.pop();
  }

  return maskPublicAddressInMultilineText(
    keptLines.join("\n"),
    ctx.district,
    ctx.exactAddress,
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function isDirectExternalMediaUrl(url: string): boolean {
  if (!isDirectExternalImageUrl(url)) return false;
  CTV_GOOGLE_MAPS_URL_RE.lastIndex = 0;
  if (CTV_GOOGLE_MAPS_URL_RE.test(url)) {
    CTV_GOOGLE_MAPS_URL_RE.lastIndex = 0;
    return false;
  }
  CTV_GOOGLE_MAPS_URL_RE.lastIndex = 0;
  return true;
}

function extractDirectImageUrls(rawUrls: unknown): string[] {
  if (!Array.isArray(rawUrls)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawUrls) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!isDirectExternalMediaUrl(trimmed)) continue;
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function extractFireSafetyDetailsFromTexts(
  texts: string[],
  ctx: CtvSanitizeContext,
): { mentioned: boolean; signals: string[]; notes: string[] } {
  const combined = texts.filter(Boolean).join("\n");
  if (!combined.trim()) {
    return { mentioned: false, signals: [], notes: [] };
  }

  const signals: string[] = [];
  for (const rule of FIRE_SAFETY_PATTERNS) {
    if (rule.pattern.test(combined)) {
      signals.push(rule.label);
    }
  }

  const seenNotes = new Set<string>();
  const notes: string[] = [];
  for (const line of combined.split("\n")) {
    const cleanLine = sanitizeCtvSafeInlineText(
      line.replace(/^[-*•✓#\s]+/, ""),
      ctx,
    );
    if (!cleanLine || cleanLine.length < 4) continue;
    if (!FIRE_SAFETY_PATTERNS.some((rule) => rule.pattern.test(cleanLine))) {
      continue;
    }
    const key = foldVietnamese(cleanLine);
    if (seenNotes.has(key)) continue;
    seenNotes.add(key);
    notes.push(cleanLine);
    if (notes.length >= 6) break;
  }

  return {
    mentioned: signals.length > 0,
    signals,
    notes,
  };
}

function sanitizePricingBreakdownForCtv(
  raw: PublicPricingBreakdown | null,
  ctx: CtvSanitizeContext,
): PublicPricingBreakdown | null {
  if (!raw) return null;

  const cleanMeta = (meta?: {
    amount: number | null;
    unit: string;
    display: string;
  }) => {
    if (!meta) return undefined;
    const display = sanitizeCtvSafeInlineText(meta.display, ctx);
    const unit = sanitizeCtvSafeInlineText(meta.unit, ctx);
    if (!display && meta.amount === null) return undefined;
    return {
      amount: meta.amount,
      unit,
      display,
    };
  };

  const electricity = cleanMeta(raw.electricity);
  const water = cleanMeta(raw.water);
  const wifi = cleanMeta(raw.wifi);

  let serviceFee: PublicPricingBreakdown["serviceFee"];
  if (raw.serviceFee) {
    const base = cleanMeta(raw.serviceFee);
    const breakdown = (raw.serviceFee.breakdown || [])
      .map((item) => {
        const label = sanitizeCtvSafeInlineText(item.label, ctx);
        const display = sanitizeCtvSafeInlineText(item.display, ctx);
        const unit = sanitizeCtvSafeInlineText(item.unit, ctx);
        if (!label && !display) return null;
        return {
          label,
          amount: item.amount,
          unit,
          display,
          ...(item.ambiguous ? { ambiguous: true } : {}),
          ...(item.sameUnitAsPrimary ? { sameUnitAsPrimary: true } : {}),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (base || breakdown.length > 0) {
      serviceFee = {
        amount: base?.amount ?? null,
        unit: base?.unit ?? "",
        display: base?.display ?? "",
        breakdown,
        otherUnitCount: raw.serviceFee.otherUnitCount,
      };
    }
  }

  if (!electricity && !water && !wifi && !serviceFee) return null;
  return {
    ...(electricity ? { electricity } : {}),
    ...(water ? { water } : {}),
    ...(wifi ? { wifi } : {}),
    ...(serviceFee ? { serviceFee } : {}),
  };
}

function parseTimestampToEpochSec(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw > 1e12 ? Math.floor(raw / 1000) : Math.floor(raw);
  }
  if (typeof raw === "string" && raw.trim()) {
    const ms = Date.parse(raw);
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  }
  if (raw && typeof raw === "object") {
    const obj = raw as {
      toMillis?: () => number;
      seconds?: number;
      _seconds?: number;
    };
    if (typeof obj.toMillis === "function") {
      const ms = obj.toMillis();
      return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
    }
    const sec = obj.seconds ?? obj._seconds;
    if (typeof sec === "number" && Number.isFinite(sec) && sec > 0) {
      return Math.floor(sec);
    }
  }
  return 0;
}

function getListingDetailsCacheMap(): Map<string, CachedSanitizedListingDetail> {
  if (!globalOpsStore.__hrOpsSyncListingDetailsCache) {
    globalOpsStore.__hrOpsSyncListingDetailsCache = new Map();
  }
  return globalOpsStore.__hrOpsSyncListingDetailsCache;
}

function getListingDetailsInflightMap(): Map<
  string,
  Promise<OpsListingDetailItem | null>
> {
  if (!globalOpsStore.__hrOpsSyncListingDetailsInflight) {
    globalOpsStore.__hrOpsSyncListingDetailsInflight = new Map();
  }
  return globalOpsStore.__hrOpsSyncListingDetailsInflight;
}

function setSanitizedListingDetailCache(
  id: string,
  entry: CachedSanitizedListingDetail,
): void {
  const map = getListingDetailsCacheMap();
  if (map.has(id)) {
    map.delete(id);
  }
  map.set(id, entry);
  while (map.size > OPS_LISTING_DETAILS_CACHE_MAX_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function getOpsListingDetailsCacheSnapshotForTests(): Array<{
  id: string;
  fetchedAt: number;
  updatedAtSec: number;
  item: OpsListingDetailItem;
}> {
  const map = getListingDetailsCacheMap();
  return Array.from(map.entries()).map(([id, value]) => ({
    id,
    fetchedAt: value.fetchedAt,
    updatedAtSec: value.updatedAtSec,
    item: value.item,
  }));
}

export function parseOpsListingDetailsParams(
  searchParams: URLSearchParams,
): OpsListingDetailsQueryParams {
  const rawIdsParam = searchParams.get("ids") || "";
  const rawCodesParam = searchParams.get("codes") || "";

  const rawIdParts = rawIdsParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const rawCodeParts = rawCodesParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const totalRawCount = rawIdParts.length + rawCodeParts.length;
  if (totalRawCount === 0) {
    throw new OpsSyncQueryError(
      400,
      "Cần truyền ít nhất 1 căn hộ qua tham số ids hoặc codes.",
    );
  }
  if (totalRawCount > OPS_LISTING_DETAILS_MAX_IDS) {
    throw new OpsSyncQueryError(
      400,
      `Mỗi lượt chỉ được truy vấn tối đa ${OPS_LISTING_DETAILS_MAX_IDS} căn hộ (nhận ${totalRawCount}).`,
    );
  }

  const ids: string[] = [];
  const codes: string[] = [];
  const tokens: OpsListingDetailsToken[] = [];
  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();

  for (const rawId of rawIdParts) {
    if (!OPS_DOC_ID_RE.test(rawId)) {
      throw new OpsSyncQueryError(
        400,
        `Mã định danh căn hộ không hợp lệ: "${rawId}".`,
      );
    }
    if (seenIds.has(rawId)) continue;
    seenIds.add(rawId);
    ids.push(rawId);
    tokens.push({ type: "id", raw: rawId, normalized: rawId });
  }

  for (const rawCode of rawCodeParts) {
    const match = OPS_PUBLIC_CODE_RE.exec(rawCode);
    if (!match) {
      throw new OpsSyncQueryError(
        400,
        `Mã công khai không hợp lệ (định dạng HR-XXXXXX): "${rawCode}".`,
      );
    }
    const publicNumber = Number(match[1]);
    if (!Number.isSafeInteger(publicNumber) || publicNumber <= 0) {
      throw new OpsSyncQueryError(
        400,
        `Mã công khai không hợp lệ: "${rawCode}".`,
      );
    }
    const normalized = `HR-${String(publicNumber).padStart(6, "0")}`;
    if (seenCodes.has(normalized)) continue;
    seenCodes.add(normalized);
    codes.push(normalized);
    tokens.push({
      type: "code",
      raw: rawCode,
      normalized,
      publicNumber,
    });
  }

  return { ids, codes, tokens };
}

/**
 * Xây dựng DTO chi tiết nội bộ an toàn đẩy CTV từ snapshot Firestore.
 * - Chỉ chấp nhận căn có `submissionStatus === "published"` và `status` hợp lệ (`available` / `rented`).
 * - Whitelist tuyệt đối mọi trường, không spread document gốc.
 * - Không bao giờ giữ lại `address`, `geo`, SĐT chủ nhà, `ownerName`, `landlordId` hay `rawTitle`.
 */
function buildSanitizedOpsListingDetailItem(
  id: string,
  aptData: Record<string, unknown>,
  staffData: Record<string, unknown> | null,
  contactData: Record<string, unknown> | null,
  fallbackIndexItem?: PublicApartmentIndexItem,
): { item: OpsListingDetailItem; updatedAtSec: number } | null {
  const submissionStatus = String(aptData.submissionStatus ?? "");
  const rawStatus = String(aptData.status ?? "available");
  if (
    submissionStatus !== "published" ||
    (rawStatus !== "available" && rawStatus !== "rented")
  ) {
    return null;
  }

  const district =
    typeof aptData.district === "string" ? aptData.district.trim() : "";
  const exactAddress = (
    typeof contactData?.address === "string" && contactData.address.trim()
      ? contactData.address
      : typeof aptData.address === "string"
        ? aptData.address
        : ""
  ).trim();

  const ctx = buildCtvSanitizeContext(district, exactAddress, [
    contactData?.landlordPhoneNumber,
    contactData?.contactPhone,
    aptData.landlordPhoneNumber,
    aptData.contactPhone,
  ]);

  const publicNumber =
    typeof aptData.publicNumber === "number" &&
    Number.isSafeInteger(aptData.publicNumber) &&
    aptData.publicNumber > 0
      ? aptData.publicNumber
      : typeof fallbackIndexItem?.publicNumber === "number" &&
          Number.isSafeInteger(fallbackIndexItem.publicNumber) &&
          fallbackIndexItem.publicNumber > 0
        ? fallbackIndexItem.publicNumber
        : null;

  const publicCode = buildPublicCodeForListing(id, publicNumber ?? undefined);

  const rawSourceCode =
    typeof staffData?.sourceCode === "string" && staffData.sourceCode.trim()
      ? staffData.sourceCode.trim()
      : typeof aptData.sourceCode === "string"
        ? aptData.sourceCode.trim()
        : "";
  const sourceCode = sanitizeCtvSafeInlineText(rawSourceCode, ctx);

  const displayAddress = sanitizeCtvSafeInlineText(
    sanitizeDisplayAddressFromExact(exactAddress) ||
      fallbackIndexItem?.displayAddress ||
      "",
    ctx,
  );

  const rawPublicTitle =
    typeof aptData.title === "string" && aptData.title.trim()
      ? aptData.title.trim()
      : fallbackIndexItem?.title || "";
  const title =
    sanitizeCtvSafeInlineText(rawPublicTitle, ctx) ||
    (district ? `Căn hộ tại ${district}` : "Căn hộ cho thuê");

  const slug =
    fallbackIndexItem?.slug ||
    buildApartmentPath({
      id,
      title,
      district,
      address: displayAddress,
      publicNumber: publicNumber ?? undefined,
    });

  const category = normalizeApartmentCategory(
    typeof aptData.category === "string" ? aptData.category : undefined,
  );
  const roomType =
    typeof aptData.roomType === "string" && aptData.roomType.trim()
      ? aptData.roomType.trim()
      : "studio";
  const price = Number.isFinite(Number(aptData.price))
    ? Number(aptData.price)
    : 0;
  const area = Number.isFinite(Number(aptData.area))
    ? Number(aptData.area)
    : 0;
  const tags: FeatureTag[] = Array.isArray(aptData.tags)
    ? aptData.tags.filter(
        (t): t is FeatureTag => t === "pet_friendly" || t === "lake_view",
      )
    : [];

  // Hoa hồng & chính sách CTV (giữ nguyên nội dung chính sách, chỉ lọc sạch SĐT/địa chỉ/tọa độ nếu lỡ lẫn)
  const rawCommission =
    staffData?.commission !== undefined && staffData.commission !== null
      ? staffData.commission
      : aptData.commission;
  let commissionPolicy: string | null = null;
  let commissionNumeric: number | null = null;
  if (typeof rawCommission === "number" && Number.isFinite(rawCommission)) {
    commissionNumeric = rawCommission;
    commissionPolicy = String(rawCommission);
  } else if (typeof rawCommission === "string" && rawCommission.trim()) {
    const cleanedPolicy = sanitizeCtvSafeInlineText(rawCommission, ctx);
    if (cleanedPolicy) {
      commissionPolicy = cleanedPolicy;
      if (/^\d+(?:\.\d+)?$/.test(cleanedPolicy)) {
        const parsed = Number(cleanedPolicy);
        if (Number.isFinite(parsed)) commissionNumeric = parsed;
      }
    }
  }

  // Phụ phí & điều kiện thuê
  const rawBreakdown =
    aptData.pricingBreakdown && typeof aptData.pricingBreakdown === "object"
      ? (aptData.pricingBreakdown as ApartmentPricingBreakdown)
      : null;
  const safePublicBreakdown = sanitizePricingBreakdownForCtv(
    sanitizePublicPricingBreakdown(rawBreakdown),
    ctx,
  );

  const rawElectricityFee = sanitizeCtvSafeInlineText(aptData.electricityFee, ctx);
  const rawWaterFee = sanitizeCtvSafeInlineText(aptData.waterFee, ctx);
  const rawInternetFee = sanitizeCtvSafeInlineText(aptData.internetFee, ctx);
  const cleanedServiceFeesMultiline = sanitizeCtvSafeMultilineText(
    aptData.serviceFees,
    ctx,
  );

  const feeSummary = buildPublicFeeSummary(
    {
      electricityFee: rawElectricityFee,
      waterFee: rawWaterFee,
      internetFee: rawInternetFee,
      serviceFees: cleanedServiceFeesMultiline,
      pricingBreakdown: safePublicBreakdown,
    },
    "vi",
    "VND",
  );

  const findCoreFee = (key: "electricity" | "water" | "wifi" | "serviceFee") => {
    const row = feeSummary.coreRows.find((r) => r.key === key);
    if (!row || !row.hasValue) return null;
    const cleaned = sanitizeCtvSafeInlineText(row.value, ctx);
    return cleaned || null;
  };

  const parkingCleaned = sanitizeCtvSafeInlineText(
    feeSummary.parkingHighlight,
    ctx,
  );
  const otherExtraItems = feeSummary.otherExtraItems
    .map((extra) => ({
      label: sanitizeCtvSafeInlineText(extra.label, ctx),
      display: sanitizeCtvSafeInlineText(extra.display, ctx),
    }))
    .filter((extra) => Boolean(extra.label || extra.display));

  const deposit = sanitizeCtvSafeInlineText(aptData.deposit, ctx) || null;
  const minimumLease =
    sanitizeCtvSafeInlineText(aptData.minimumLease, ctx) || null;

  // Mô tả đầy đủ, thiết kế, điểm nổi bật, tiện ích, PCCC, ghi chú vận hành nội bộ
  const aiObj =
    aptData.aiContent &&
    typeof aptData.aiContent === "object" &&
    !Array.isArray(aptData.aiContent)
      ? (aptData.aiContent as Record<string, unknown>)
      : null;

  const aiDescription = sanitizeCtvSafeMultilineText(aiObj?.description, ctx);
  const rawDetailsSource =
    typeof staffData?.details === "string" && staffData.details.trim()
      ? staffData.details
      : typeof aptData.details === "string"
        ? aptData.details
        : "";
  const rawCleaned = sanitizeCtvSafeMultilineText(rawDetailsSource, ctx);
  const fullDescription = rawCleaned || aiDescription;

  const rawHighlights = Array.isArray(aiObj?.highlights)
    ? aiObj.highlights
        .filter((h): h is string => typeof h === "string")
        .map((h) => sanitizeCtvSafeInlineText(h, ctx))
        .filter(Boolean)
    : [];
  const highlights = dedupeApartmentHighlights(rawHighlights, {
    tags,
    includeTagLabels: false,
  })
    .map((h) => sanitizeCtvSafeInlineText(h, ctx))
    .filter(Boolean);

  const design = sanitizeCtvSafeMultilineText(aptData.design, ctx);

  const rawAdminNotes =
    typeof contactData?.adminNotes === "string"
      ? contactData.adminNotes
      : typeof aptData.adminNotes === "string"
        ? aptData.adminNotes
        : "";
  const internalNotes = sanitizeCtvSafeMultilineText(rawAdminNotes, ctx);

  const amenityChecklist = extractAmenityChecklist({
    tags,
    aiContent: {
      highlights,
      description: aiDescription,
    },
    details: rawCleaned,
    design,
  });

  const fireSafety = extractFireSafetyDetailsFromTexts(
    [fullDescription, aiDescription, highlights.join("\n"), design, internalNotes],
    ctx,
  );

  // Media trực tiếp (đầy đủ toàn bộ ảnh gốc/CDN, không proxy)
  const imageUrls = extractDirectImageUrls(aptData.imageUrls);
  const floorPlanUrl =
    typeof aptData.floorPlanUrl === "string" &&
    isDirectExternalMediaUrl(aptData.floorPlanUrl.trim())
      ? aptData.floorPlanUrl.trim()
      : null;
  const videoUrl =
    typeof aptData.videoUrl === "string" &&
    isDirectExternalMediaUrl(aptData.videoUrl.trim())
      ? aptData.videoUrl.trim()
      : null;

  const createdAtSec = parseTimestampToEpochSec(aptData.createdAt);
  const updatedAtSec = Math.max(
    parseTimestampToEpochSec(aptData.updatedAt),
    parseTimestampToEpochSec(staffData?.updatedAt),
    parseTimestampToEpochSec(contactData?.updatedAt),
    createdAtSec,
  );

  const item: OpsListingDetailItem = {
    id,
    publicCode,
    publicNumber,
    sourceCode,
    slug,
    title,
    displayAddress,
    district,
    category,
    roomType,
    price,
    area,
    status: rawStatus,
    submissionStatus: "published",
    isFeatured: Boolean(aptData.isFeatured),
    availability: {
      checkedAt:
        typeof aptData.availabilityCheckedAt === "string" &&
        aptData.availabilityCheckedAt.trim()
          ? aptData.availabilityCheckedAt.trim()
          : null,
      expectedAvailableDate:
        typeof aptData.expectedAvailableDate === "string" &&
        aptData.expectedAvailableDate.trim()
          ? aptData.expectedAvailableDate.trim()
          : null,
      manualUnconfirmed: Boolean(aptData.manualUnconfirmed),
    },
    commission: {
      policy: commissionPolicy,
      numeric: commissionNumeric,
    },
    fees: {
      electricity: findCoreFee("electricity"),
      water: findCoreFee("water"),
      internet: findCoreFee("wifi"),
      serviceFee: findCoreFee("serviceFee"),
      parking: parkingCleaned || null,
      otherExtraItems,
      rawServiceFees: cleanedServiceFeesMultiline || null,
      breakdown: safePublicBreakdown,
    },
    terms: {
      deposit,
      minimumLease,
    },
    description: {
      full: fullDescription,
      aiDescription,
      rawCleaned,
      highlights,
      design,
    },
    amenities: {
      available: amenityChecklist.available,
      unconfirmed: amenityChecklist.unconfirmed,
      tags,
    },
    fireSafety,
    internalNotes,
    imageUrls,
    floorPlanUrl,
    videoUrl,
    createdAt: epochSecondsToIso(createdAtSec),
    updatedAt: epochSecondsToIso(updatedAtSec),
  };

  return { item, updatedAtSec };
}

export async function getOpsListingDetailsPayload(
  params: OpsListingDetailsQueryParams,
) {
  const nowMs = Date.now();
  const snapshot = await loadPublicApartmentsIndex({
    reason: "ops_sync_listing_details",
  });

  const indexById = new Map<string, PublicApartmentIndexItem>();
  const indexByPublicNumber = new Map<number, PublicApartmentIndexItem>();
  for (const idxItem of snapshot.items) {
    indexById.set(idxItem.id, idxItem);
    if (
      typeof idxItem.publicNumber === "number" &&
      Number.isSafeInteger(idxItem.publicNumber) &&
      idxItem.publicNumber > 0
    ) {
      indexByPublicNumber.set(idxItem.publicNumber, idxItem);
    }
  }

  // 1. Phân giải danh sách token (ids / codes) sang danh sách apartmentId mục tiêu (0 reads Firestore)
  const resolvedOrderedEntries: Array<{
    tokenLabel: string;
    apartmentId: string | null;
  }> = [];
  const uniqueTargetIds: string[] = [];
  const seenTargetIds = new Set<string>();

  for (const token of params.tokens) {
    if (token.type === "id") {
      resolvedOrderedEntries.push({
        tokenLabel: token.normalized,
        apartmentId: token.normalized,
      });
      if (!seenTargetIds.has(token.normalized)) {
        seenTargetIds.add(token.normalized);
        uniqueTargetIds.push(token.normalized);
      }
    } else {
      const matched =
        typeof token.publicNumber === "number"
          ? indexByPublicNumber.get(token.publicNumber)
          : undefined;
      if (matched) {
        resolvedOrderedEntries.push({
          tokenLabel: token.normalized,
          apartmentId: matched.id,
        });
        if (!seenTargetIds.has(matched.id)) {
          seenTargetIds.add(matched.id);
          uniqueTargetIds.push(matched.id);
        }
      } else {
        resolvedOrderedEntries.push({
          tokenLabel: token.normalized,
          apartmentId: null,
        });
      }
    }
  }

  // 2. Kiểm tra bộ đệm RAM (CHỈ lưu DTO đã làm sạch) + kiểm tra freshness qua updatedAtSec từ PublicIndex
  const cacheMap = getListingDetailsCacheMap();
  const inflightMap = getListingDetailsInflightMap();
  const resolvedItemsById = new Map<string, OpsListingDetailItem | null>();
  const needFetchIds: string[] = [];
  const awaitedInflightIds: Array<{
    id: string;
    promise: Promise<OpsListingDetailItem | null>;
  }> = [];

  let cacheHits = 0;
  let cacheMisses = 0;
  let firestoreReads = 0;

  for (const id of uniqueTargetIds) {
    const cached = cacheMap.get(id);
    const indexItem = indexById.get(id);
    const indexUpdatedAtSec = Number(indexItem?.updatedAtSec) || 0;

    const isFresh =
      Boolean(cached) &&
      nowMs - cached!.fetchedAt < OPS_LISTING_DETAILS_CACHE_TTL_MS &&
      indexUpdatedAtSec <= cached!.updatedAtSec;

    if (isFresh && cached) {
      cacheHits += 1;
      // Làm mới thứ tự LRU
      setSanitizedListingDetailCache(id, cached);
      resolvedItemsById.set(id, cached.item);
      continue;
    }

    const existingInflight = inflightMap.get(id);
    if (existingInflight) {
      cacheHits += 1;
      awaitedInflightIds.push({ id, promise: existingInflight });
      continue;
    }

    cacheMisses += 1;
    needFetchIds.push(id);
  }

  // 3. Đọc trực tiếp ĐÚNG các căn bị cache miss bằng 1 RPC adminDb.getAll (3 doc refs/căn, 0 scan kho)
  if (needFetchIds.length > 0) {
    const resolvers = new Map<
      string,
      {
        resolve: (item: OpsListingDetailItem | null) => void;
        reject: (err: unknown) => void;
      }
    >();

    for (const id of needFetchIds) {
      const promise = new Promise<OpsListingDetailItem | null>(
        (resolve, reject) => {
          resolvers.set(id, { resolve, reject });
        },
      );
      inflightMap.set(id, promise);
      awaitedInflightIds.push({ id, promise });
    }

    try {
      const refs = needFetchIds.flatMap((id) => [
        adminDb.doc(`apartments/${id}`),
        adminDb.doc(`apartments/${id}/private/staff`),
        adminDb.doc(`apartments/${id}/private/contact`),
      ]);
      firestoreReads += refs.length;
      const snaps = await adminDb.getAll(...refs);

      const fetchedAtNow = Date.now();
      for (let i = 0; i < needFetchIds.length; i += 1) {
        const id = needFetchIds[i];
        const aptSnap = snaps[i * 3];
        const staffSnap = snaps[i * 3 + 1];
        const contactSnap = snaps[i * 3 + 2];

        let sanitized: OpsListingDetailItem | null = null;
        if (aptSnap?.exists) {
          const built = buildSanitizedOpsListingDetailItem(
            id,
            (aptSnap.data() || {}) as Record<string, unknown>,
            staffSnap?.exists
              ? ((staffSnap.data() || {}) as Record<string, unknown>)
              : null,
            contactSnap?.exists
              ? ((contactSnap.data() || {}) as Record<string, unknown>)
              : null,
            indexById.get(id),
          );
          if (built) {
            sanitized = built.item;
            // CHỈ lưu DTO đã làm sạch hoàn toàn vào RAM cache (0 PII gốc)
            setSanitizedListingDetailCache(id, {
              fetchedAt: fetchedAtNow,
              updatedAtSec: built.updatedAtSec,
              item: built.item,
            });
          } else {
            cacheMap.delete(id);
          }
        } else {
          cacheMap.delete(id);
        }

        resolvers.get(id)?.resolve(sanitized);
      }
    } catch (error) {
      for (const id of needFetchIds) {
        resolvers.get(id)?.reject(error);
      }
      throw error;
    } finally {
      for (const id of needFetchIds) {
        inflightMap.delete(id);
      }
    }
  }

  if (awaitedInflightIds.length > 0) {
    const settled = await Promise.all(
      awaitedInflightIds.map(async ({ id, promise }) => ({
        id,
        item: await promise,
      })),
    );
    for (const entry of settled) {
      resolvedItemsById.set(entry.id, entry.item);
    }
  }

  // 4. Lắp ráp đầu ra ổn định theo thứ tự yêu cầu (khử trùng item, gom căn không tồn tại / chưa duyệt vào missing)
  const items: OpsListingDetailItem[] = [];
  const emittedItemIds = new Set<string>();
  const missing: string[] = [];
  const emittedMissing = new Set<string>();

  for (const entry of resolvedOrderedEntries) {
    if (!entry.apartmentId) {
      if (!emittedMissing.has(entry.tokenLabel)) {
        emittedMissing.add(entry.tokenLabel);
        missing.push(entry.tokenLabel);
      }
      continue;
    }
    const detail = resolvedItemsById.get(entry.apartmentId) ?? null;
    if (!detail) {
      if (!emittedMissing.has(entry.tokenLabel)) {
        emittedMissing.add(entry.tokenLabel);
        missing.push(entry.tokenLabel);
      }
      continue;
    }
    if (!emittedItemIds.has(detail.id)) {
      emittedItemIds.add(detail.id);
      items.push(detail);
    }
  }

  return {
    businessData: {
      schemaVersion: OPS_SYNC_SCHEMA_VERSION,
      mode: "ctv_safe" as const,
      requested: {
        ids: params.ids,
        codes: params.codes,
        maxBatchSize: OPS_LISTING_DETAILS_MAX_IDS,
      },
      missing,
      items,
    },
    volatileMeta: {
      generatedAt: new Date().toISOString(),
      cache: {
        hits: cacheHits,
        misses: cacheMisses,
        ttlSeconds: Math.round(OPS_LISTING_DETAILS_CACHE_TTL_MS / 1000),
        firestoreReads,
      },
    },
  };
}
