"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import Supercluster from "supercluster";
import type {
  Map as LeafletMap,
  LayerGroup,
  Marker,
  GeoJSON as LeafletGeoJSON,
  Polygon,
  Polyline,
  Rectangle,
  CircleMarker,
  LatLng,
  LatLngBounds,
} from "leaflet";
import {
  Check,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  Pentagon,
  RefreshCw,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type { MapApartmentPin } from "@/lib/types";
import { HANOI_DEFAULT_CENTER } from "@/lib/hanoi-geo";
import { parseGoogleMapsCoords } from "@/lib/parse-google-maps-coords";
import { isAdmin, type UserRole } from "@/lib/rbac";
import { formatRelativeTime } from "@/lib/utils";
import { ADMIN_PATH, ROOM_TYPES, getApartmentCategoryMeta } from "@/lib/constants";
import { useAuth } from "@/context/auth-context";
import { addVietnamArchipelagoLabels } from "@/lib/leaflet-sovereignty";
import { HANOI_DISTRICTS_GEOJSON } from "@/data/hanoi-districts-geo";
import {
  fetchOverpassPlaces,
  isPointInPolygon,
  OVERPASS_LAYERS,
  type OverpassLayerId,
} from "@/lib/overpass-places";
import { cn } from "@/lib/utils";

interface SearchSplitMapProps {
  pins: MapApartmentPin[];
  loading?: boolean;
  syncing?: boolean;
  lastSyncedAt?: number | null;
  onForceSync?: () => void;
  filterKey?: string;
  activeId: string | null;
  hoveredId?: string | null;
  onSelectApartment: (id: string | null) => void;
  onPinClick?: (id: string) => void;
  onPinCoordsUpdated?: (apartmentId: string, lat: number, lng: number) => void;
  onAreaFilterChange?: (ids: string[] | null) => void;
  borderless?: boolean;
}

interface PinClusterProps {
  pinIndex: number;
}

type DrawMode = "none" | "polygon" | "rectangle";

function formatRelativeSyncTime(
  syncedAt: number | null | undefined,
  nowMs: number,
): string {
  if (!syncedAt || !Number.isFinite(syncedAt)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - syncedAt) / 1000));
  if (diffSec < 60) return "Vừa đồng bộ";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHour = Math.floor(diffMin / 60);
  return `${diffHour} giờ trước`;
}

const CLUSTER_X_PX = 52;
const CLUSTER_Y_PX = 30;
const UNCLUSTER_ZOOM = 15;
const SPIDERFY_ZOOM = 16;
const MAX_SPIDERFY_COUNT = 15;
const COLOCATED_METERS = 15;
const COLOCATED_GRID_DEG = 0.00015;
const MAX_UNCLUSTERED_DOM_MARKERS = 250;
const CLUSTER_LIST_PAGE_SIZE = 30;
const GEOAPIFY_API_KEY = process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY?.trim() || "";
const USE_GEOAPIFY_TILES =
  process.env.NEXT_PUBLIC_USE_GEOAPIFY_TILES === "true" &&
  Boolean(GEOAPIFY_API_KEY);
const TOOL_FOCUS_CLASS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2D4A3E]/50 focus-visible:ring-offset-1";

function formatPinPrice(priceInMillion: number): string {
  if (!Number.isFinite(priceInMillion) || priceInMillion <= 0) return "LH";
  const rounded = Number(priceInMillion.toFixed(1));
  return `${String(rounded).replace(".", ",")}tr`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatPopupPrice(priceInMillion: number): string {
  if (!Number.isFinite(priceInMillion) || priceInMillion <= 0) return "Liên hệ";
  const rounded = Number(priceInMillion.toFixed(2));
  return `${rounded} tr`;
}

function formatPopupRelativeTime(updatedAt: number | null | undefined): string {
  if (!updatedAt || !Number.isFinite(updatedAt) || updatedAt <= 0) return "";
  const sec = updatedAt > 1e12 ? Math.floor(updatedAt / 1000) : Math.floor(updatedAt);
  const label = formatRelativeTime({ seconds: sec });
  return label === "N/A" ? "" : label;
}

function getPopupStatusMeta(pin: MapApartmentPin): {
  label: string;
  modifier: string;
} {
  if (pin.statusTone === "upcoming") {
    return {
      label: pin.statusLabel || "Sắp trống",
      modifier: "hr-map-card-status--upcoming",
    };
  }
  if (pin.statusTone === "rented" || pin.status === "rented") {
    return {
      label: pin.statusLabel || "Tạm hết",
      modifier: "hr-map-card-status--rented",
    };
  }
  if (pin.statusTone === "available" || pin.status === "available") {
    return {
      label: pin.statusLabel || "Đang trống",
      modifier: "hr-map-card-status--available",
    };
  }
  return {
    label: pin.statusLabel || "Cần xác nhận",
    modifier: "hr-map-card-status--upcoming",
  };
}

function formatCommissionValue(
  commissionValue: MapApartmentPin["commission"],
): string | null {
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
  return String(commissionValue).trim() || null;
}

function buildPricePinHtml(pin: MapApartmentPin, isActive: boolean): string {
  const isUpcoming = pin.statusTone === "upcoming";
  const classes = [
    "hr-price-pin",
    isUpcoming ? "hr-price-pin--upcoming" : "",
    isActive ? "hr-price-pin--active" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const dot = isUpcoming
    ? `<span class="hr-price-pin-dot" aria-hidden="true"></span>`
    : "";
  return `<button type="button" class="${classes}">${dot}${formatPinPrice(pin.price)}</button>`;
}

const POPUP_PHONE_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`;
const POPUP_LOADER_ICON_SVG = `<svg class="hr-map-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`;

function toDialPhone(raw: string): string {
  return raw.replace(/[^0-9+]/g, "").replace(/(?!^)\+/g, "");
}

function buildOwnerPhoneBarHtml(
  result: { phones: string[]; ownerName?: string } | { error: string },
): string {
  if ("error" in result) {
    return `<div class="hr-map-card-phone-bar" data-role="owner-phone-bar"><div class="hr-map-card-phone-msg hr-map-card-phone-msg--error">${escapeHtml(result.error)}</div></div>`;
  }
  const ownerLabel = result.ownerName
    ? `<div class="hr-map-card-phone-label">Chủ nhà: ${escapeHtml(result.ownerName)}</div>`
    : "";
  if (result.phones.length === 0) {
    return `<div class="hr-map-card-phone-bar" data-role="owner-phone-bar">${ownerLabel}<div class="hr-map-card-phone-msg">Chưa có SĐT chủ</div></div>`;
  }
  const itemsHtml = result.phones
    .map((phone) => {
      const dial = toDialPhone(phone);
      const safeDisplay = escapeHtml(phone);
      const safeDial = escapeHtml(dial);
      return `
        <div class="hr-map-card-phone-item">
          <span class="hr-map-card-phone-num" title="${safeDisplay}">${safeDisplay}</span>
          <div class="hr-map-card-phone-btns">
            <a href="tel:${safeDial}" class="hr-map-card-phone-btn hr-map-card-phone-btn--call" data-action="dial-owner" title="Gọi ${safeDisplay}">
              ${POPUP_PHONE_ICON_SVG}<span>Gọi</span>
            </a>
            <button type="button" class="hr-map-card-phone-btn hr-map-card-phone-btn--copy" data-action="copy-owner-phone" data-phone="${safeDial}" title="Copy ${safeDisplay}">Copy</button>
          </div>
        </div>`;
    })
    .join("");
  return `<div class="hr-map-card-phone-bar" data-role="owner-phone-bar">${ownerLabel}${itemsHtml}</div>`;
}

function renderMapPopupCardHtml(
  pin: MapApartmentPin,
  opts: { index?: number; isAdminOrManager: boolean },
): string {
  const categoryLabel = getApartmentCategoryMeta(
    pin.category as never,
  ).shortLabel;
  const roomLabel =
    ROOM_TYPES.find((r) => r.value === pin.roomType)?.label ||
    pin.roomType ||
    "";
  const displayAddress = escapeHtml(pin.address?.trim() || "Căn hộ cho thuê");
  const areaText = Number.isFinite(pin.area) && pin.area > 0 ? `${pin.area}m²` : "";
  const specsParts = [roomLabel, areaText].filter(Boolean);
  const specsText = specsParts.join(" · ");
  const statusMeta = getPopupStatusMeta(pin);
  const rawSourceCode = (pin.sourceCode || "").trim();
  const sourceCode =
    rawSourceCode && rawSourceCode !== "Chưa cấp mã" ? rawSourceCode : "";
  const rawPublicCode = (pin.publicCode || "").trim();
  const publicCode =
    rawPublicCode &&
    rawPublicCode !== "Chưa cấp mã" &&
    rawPublicCode !== sourceCode
      ? rawPublicCode
      : "";
  const commissionText = formatCommissionValue(pin.commission);
  const hhFullLabel = commissionText ? `HH: ${commissionText}` : "";
  const priceText = formatPopupPrice(pin.price);
  const relativeTime = formatPopupRelativeTime(pin.updatedAt);
  const detailHref = escapeHtml(
    pin.slug ? `/can-ho/${pin.slug}` : `/apartments/${encodeURIComponent(pin.id)}`,
  );
  const directionsUrl = escapeHtml(
    `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${pin.lat},${pin.lng}`)}`,
  );
  const editUrl = escapeHtml(
    `/${ADMIN_PATH}/apartments/${encodeURIComponent(pin.id)}/edit`,
  );
  const rawThumb = pin.thumbnail;
  const thumbHtml =
    rawThumb && /^https?:\/\/|^\//.test(rawThumb)
      ? `<img src="${escapeHtml(rawThumb)}" alt="${displayAddress}" class="hr-map-card-img" loading="lazy" />`
      : `<div class="hr-map-card-img hr-map-card-img--empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg><span>Chưa có ảnh</span></div>`;

  const indexBadgeHtml =
    typeof opts.index === "number" && opts.index > 0
      ? `<span class="hr-map-card-index">#${opts.index}</span>`
      : "";

  const callOwnerBtnHtml = opts.isAdminOrManager
    ? `
            <button type="button" class="hr-map-card-icon-btn hr-map-card-icon-btn--call" data-action="call-owner" data-pin-id="${escapeHtml(pin.id)}" title="Gọi nhanh chủ nhà" aria-label="Gọi nhanh chủ nhà" aria-expanded="false">
              ${POPUP_PHONE_ICON_SVG}
            </button>`
    : "";

  const adminActionsHtml = opts.isAdminOrManager
    ? `
            <button type="button" class="hr-map-card-icon-btn hr-map-card-icon-btn--geo" data-action="edit-geo" data-pin-id="${escapeHtml(pin.id)}" title="Sửa vị trí ghim" aria-label="Sửa vị trí ghim">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            <a href="${editUrl}" target="_blank" rel="noopener noreferrer" class="hr-map-card-icon-btn" title="Sửa chi tiết căn hộ" aria-label="Sửa chi tiết căn hộ">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            </a>`
    : "";

  return `
    <div class="hr-map-card" data-card-pin-id="${escapeHtml(pin.id)}">
      <div class="hr-map-card-main">
        <div class="hr-map-card-media">
          <a href="${detailHref}" target="_blank" rel="noopener noreferrer" class="hr-map-card-media-link" title="Xem chi tiết căn hộ">
            ${thumbHtml}
          </a>
          ${indexBadgeHtml}
        </div>
        <div class="hr-map-card-body">
          <div class="hr-map-card-row1">
            <a href="${detailHref}" target="_blank" rel="noopener noreferrer" class="hr-map-card-title" title="${displayAddress}">${displayAddress}</a>
            <div class="hr-map-card-price-col">
              <span class="hr-map-card-price">${escapeHtml(priceText)}</span>
              ${relativeTime ? `<span class="hr-map-card-time">${escapeHtml(relativeTime)}</span>` : ""}
            </div>
          </div>
          <div class="hr-map-card-row2">
            ${sourceCode ? `<span class="hr-map-card-source">${escapeHtml(sourceCode)}</span>` : ""}
            ${publicCode ? `<span class="hr-map-card-public">${escapeHtml(publicCode)}</span>` : ""}
            ${specsText ? `<span class="hr-map-card-specs" title="${escapeHtml(specsText)}">${escapeHtml(specsText)}</span>` : ""}
          </div>
          <div class="hr-map-card-row3">
            <span class="hr-map-card-status ${statusMeta.modifier}">
              <span class="hr-map-card-status-dot" aria-hidden="true"></span>${escapeHtml(statusMeta.label)}
            </span>
            ${hhFullLabel ? `<span class="hr-map-card-hh" title="${escapeHtml(hhFullLabel)}">${escapeHtml(hhFullLabel)}</span>` : ""}
          </div>
          <div class="hr-map-card-row4">
            <span class="hr-map-card-cat">${escapeHtml(categoryLabel)}</span>
            <div class="hr-map-card-actions">${callOwnerBtnHtml}
              <a href="${directionsUrl}" target="_blank" rel="noopener noreferrer" class="hr-map-card-icon-btn hr-map-card-icon-btn--dir" title="Chỉ đường Google Maps" aria-label="Chỉ đường Google Maps">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>
              </a>${adminActionsHtml}
              <a href="${detailHref}" target="_blank" rel="noopener noreferrer" class="hr-map-card-icon-btn" title="Xem chi tiết căn hộ" aria-label="Xem chi tiết căn hộ">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" x2="21" y1="14" y2="3"/></svg>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

const getClusterZIndex = (count: number, isHighlighted: boolean): number =>
  isHighlighted ? 10000 : 1000 + Math.min(count * 10, 5000);

function hasSuspectStreetCentroid(members: MapApartmentPin[]): boolean {
  const byCoord = new globalThis.Map<string, Set<string>>();
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const addr = (m.address || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!addr) continue;
    const key = `${m.lat.toFixed(5)},${m.lng.toFixed(5)}`;
    let set = byCoord.get(key);
    if (!set) {
      set = new Set<string>();
      byCoord.set(key, set);
    }
    set.add(addr);
    if (set.size >= 2) return true;
  }
  return false;
}

function buildClusterListPopupHtml(
  members: MapApartmentPin[],
  totalCount: number,
  isAdminOrManager: boolean,
  initialLimit: number = CLUSTER_LIST_PAGE_SIZE,
): string {
  const truncatedNote =
    totalCount > members.length
      ? `<span class="hr-map-cluster-sub">Hiển thị tối đa ${members.length.toLocaleString("vi-VN")} căn gần nhất</span>`
      : "";
  const centroidWarning = hasSuspectStreetCentroid(members)
    ? `<span class="hr-map-cluster-warn">Có thể bị dồn tâm phố — Admin có thể bấm Sửa vị trí để ghim chuẩn</span>`
    : "";
  const visibleMembers = members.slice(0, initialLimit);
  const itemsHtml = visibleMembers
    .map((pin, idx) =>
      renderMapPopupCardHtml(pin, { index: idx + 1, isAdminOrManager }),
    )
    .join("");
  const remainingCount = members.length - visibleMembers.length;
  const loadMoreHtml =
    remainingCount > 0
      ? `<button type="button" class="hr-map-cluster-more" data-action="cluster-load-more">Hiện thêm ${remainingCount.toLocaleString("vi-VN")} căn</button>`
      : "";

  return `
    <div class="hr-map-cluster-popup">
      <div class="hr-map-cluster-header">
        <div class="hr-map-cluster-heading">
          <strong>${totalCount.toLocaleString("vi-VN")} căn hộ tại vị trí này</strong>
          ${truncatedNote}
          ${centroidWarning}
        </div>
        <button type="button" class="hr-map-cluster-close" data-action="close-cluster-popup" aria-label="Đóng danh sách" title="Đóng">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>
        </button>
      </div>
      <div class="hr-map-cluster-list">${itemsHtml}${loadMoreHtml}</div>
    </div>
  `;
}

function getSpiderOffsets(count: number): Array<{ dx: number; dy: number }> {
  if (count <= 8) {
    const radius = Math.max(54, Math.min(82, count * 12));
    return Array.from({ length: count }, (_, i) => {
      const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
      return {
        dx: Math.cos(angle) * radius,
        dy: Math.sin(angle) * radius,
      };
    });
  }
  // Spiral layout when > 8 listings overlap — thoáng hơn để pill giá không đè nhau
  const results: Array<{ dx: number; dy: number }> = [];
  let angle = -Math.PI / 2;
  let radius = 52;
  for (let i = 0; i < count; i++) {
    results.push({
      dx: Math.cos(angle) * radius,
      dy: Math.sin(angle) * radius,
    });
    angle += 58 / radius;
    radius += 5.2;
  }
  return results;
}

export default function SearchSplitMap({
  pins,
  loading = false,
  syncing = false,
  lastSyncedAt = null,
  onForceSync,
  filterKey = "",
  activeId,
  hoveredId = null,
  onSelectApartment,
  onPinClick,
  onPinCoordsUpdated,
  onAreaFilterChange,
  borderless = false,
}: SearchSplitMapProps) {
  const { user, userData } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;
  const userRoleRef = useRef<string | undefined>(userData?.role);
  userRoleRef.current = userData?.role;
  const ownerPhoneCacheRef = useRef<
    globalThis.Map<string, { phones: string[]; ownerName?: string }>
  >(new globalThis.Map());
  useEffect(() => {
    ownerPhoneCacheRef.current.clear();
  }, [user?.uid, userData?.role]);

  const containerRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const toolbarHeightRef = useRef<number>(64);
  const [mapHeight, setMapHeight] = useState<number>(600);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersLayerRef = useRef<LayerGroup | null>(null);
  const spiderLayerRef = useRef<LayerGroup | null>(null);
  const districtsLayerRef = useRef<LeafletGeoJSON | null>(null);
  const poiLayerRef = useRef<LayerGroup | null>(null);
  const drawLayerRef = useRef<LayerGroup | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);

  const lastDataKeyRef = useRef<string>("");
  const lastRenderedBoundsRef = useRef<LatLngBounds | null>(null);
  const lastRenderedZoomRef = useRef<number | null>(null);
  const drawRafRef = useRef<number | null>(null);
  const programmaticMoveRef = useRef<boolean>(false);
  const activeIdRef = useRef<string | null>(activeId);
  const hoveredIdRef = useRef<string | null>(hoveredId);
  const pinsRef = useRef<MapApartmentPin[]>(pins);
  const onSelectRef = useRef(onSelectApartment);
  const onPinClickRef = useRef(onPinClick);
  const onPinCoordsUpdatedRef = useRef(onPinCoordsUpdated);
  const onAreaFilterChangeRef = useRef(onAreaFilterChange);
  const markersByIdRef = useRef<
    globalThis.Map<string, { marker: Marker; pin: MapApartmentPin }>
  >(new globalThis.Map());
  const spiderMarkersByIdRef = useRef<
    globalThis.Map<string, { marker: Marker; pin: MapApartmentPin }>
  >(new globalThis.Map());
  const clusterMarkersRef = useRef<
    Array<{
      marker: Marker;
      memberIds: Set<string>;
      count: number;
      lat: number;
      lng: number;
    }>
  >([]);
  const suppressingPopupCloseRef = useRef(false);
  const spiderClusterKeyRef = useRef<string | null>(null);
  const clusterListPopupRef = useRef<import("leaflet").Popup | null>(null);
  const clusterListStateRef = useRef<{
    members: MapApartmentPin[];
    renderedCount: number;
    isAdminOrManager: boolean;
  } | null>(null);
  const poiAbortRef = useRef<AbortController | null>(null);
  const poiDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Area filter state
  const drawnPolygonRef = useRef<Array<[number, number]> | null>(null);
  const drawingPointsRef = useRef<Array<[number, number]>>([]);
  const tempPolyLineRef = useRef<Polyline | null>(null);
  const tempRectRef = useRef<Rectangle | null>(null);
  const rectStartRef = useRef<LatLng | null>(null);
  const drawnShapeRef = useRef<Polygon | Rectangle | null>(null);
  const drawModeRef = useRef<DrawMode>("none");

  const [layersMenuOpen, setLayersMenuOpen] = useState(false);
  const [drawMenuOpen, setDrawMenuOpen] = useState(false);
  const [showDistricts, setShowDistricts] = useState(false);
  const [enabledPoiLayers, setEnabledPoiLayers] = useState<OverpassLayerId[]>([]);
  const [loadingPois, setLoadingPois] = useState(false);
  const [drawMode, setDrawMode] = useState<DrawMode>("none");
  const [drawingPointCount, setDrawingPointCount] = useState(0);
  const [hasDrawnArea, setHasDrawnArea] = useState(false);
  const [drawnPolygon, setDrawnPolygon] = useState<Array<[number, number]> | null>(null);
  const [boundsFilterActive, setBoundsFilterActive] = useState(false);
  const [showSearchInArea, setShowSearchInArea] = useState(false);
  const [areaMatchCount, setAreaMatchCount] = useState<number | null>(null);
  const [syncClockNow, setSyncClockNow] = useState(() => Date.now());
  const [editingGeoPin, setEditingGeoPin] = useState<MapApartmentPin | null>(null);
  const [geoInput, setGeoInput] = useState("");
  const [geoSaving, setGeoSaving] = useState(false);
  const [geoSaveError, setGeoSaveError] = useState<string | null>(null);

  const parsedGeoPreview = useMemo(
    () => (geoInput.trim() ? parseGoogleMapsCoords(geoInput) : null),
    [geoInput],
  );

  const pinByIdMap = useMemo(() => {
    const map = new globalThis.Map<string, MapApartmentPin>();
    for (let i = 0; i < pins.length; i++) {
      map.set(pins[i].id, pins[i]);
    }
    return map;
  }, [pins]);

  const pinByIdRef = useRef(pinByIdMap);
  pinByIdRef.current = pinByIdMap;

  const clusterIndex = useMemo(() => {
    const index = new Supercluster<PinClusterProps>({
      radius: 42,
      maxZoom: UNCLUSTER_ZOOM - 1,
      minPoints: 2,
    });
    const activePolygon = drawnPolygon;
    const features: Array<{
      type: "Feature";
      properties: PinClusterProps;
      geometry: { type: "Point"; coordinates: [number, number] };
    }> = [];
    for (let i = 0; i < pins.length; i++) {
      const pin = pins[i];
      if (activePolygon && !isPointInPolygon(pin.lat, pin.lng, activePolygon)) {
        continue;
      }
      features.push({
        type: "Feature",
        properties: { pinIndex: i },
        geometry: { type: "Point", coordinates: [pin.lng, pin.lat] },
      });
    }
    index.load(features);
    return index;
  }, [pins, drawnPolygon]);

  const clusterIndexRef = useRef(clusterIndex);
  clusterIndexRef.current = clusterIndex;

  useEffect(() => {
    if (!lastSyncedAt) return;
    setSyncClockNow(Date.now());
    const timer = window.setInterval(() => {
      setSyncClockNow(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [lastSyncedAt]);

  const enabledPoiLayersRef = useRef<OverpassLayerId[]>(enabledPoiLayers);
  enabledPoiLayersRef.current = enabledPoiLayers;
  activeIdRef.current = activeId;
  hoveredIdRef.current = hoveredId;
  pinsRef.current = pins;
  onSelectRef.current = onSelectApartment;
  onPinClickRef.current = onPinClick;
  onPinCoordsUpdatedRef.current = onPinCoordsUpdated;
  onAreaFilterChangeRef.current = onAreaFilterChange;
  drawModeRef.current = drawMode;

  const isAnyPopupOpen = (): boolean => {
    if (clusterListPopupRef.current?.isOpen()) return true;
    for (const entry of markersByIdRef.current.values()) {
      if (entry.marker.isPopupOpen()) return true;
    }
    for (const entry of spiderMarkersByIdRef.current.values()) {
      if (entry.marker.isPopupOpen()) return true;
    }
    return false;
  };

  const updatePinVisuals = () => {
    const currentActiveId = activeIdRef.current;
    const currentHoveredId = hoveredIdRef.current;

    for (const [id, entry] of markersByIdRef.current.entries()) {
      const isHighlighted = id === currentActiveId || id === currentHoveredId;
      const btn = entry.marker.getElement()?.querySelector("button");
      if (btn) {
        btn.classList.toggle("hr-price-pin--active", isHighlighted);
      }
      entry.marker.setZIndexOffset(isHighlighted ? 10000 : 0);
    }

    for (const [id, entry] of spiderMarkersByIdRef.current.entries()) {
      const isHighlighted = id === currentActiveId || id === currentHoveredId;
      const btn = entry.marker.getElement()?.querySelector("button");
      if (btn) {
        btn.classList.toggle("hr-price-pin--active", isHighlighted);
      }
      entry.marker.setZIndexOffset(isHighlighted ? 10000 : 1200);
    }

    for (const cluster of clusterMarkersRef.current) {
      const isHighlighted =
        (currentHoveredId !== null && cluster.memberIds.has(currentHoveredId)) ||
        (currentActiveId !== null && cluster.memberIds.has(currentActiveId));
      const btn = cluster.marker.getElement()?.querySelector("button");
      if (btn) {
        btn.classList.toggle("hr-cluster-pin--highlight", isHighlighted);
      }
      cluster.marker.setZIndexOffset(getClusterZIndex(cluster.count, isHighlighted));
    }
  };

  const fitAllPins = () => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const list = pinsRef.current;
    if (!L || !map || list.length === 0) return;

    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lng < minLng) minLng = p.lng;
      if (p.lng > maxLng) maxLng = p.lng;
    }
    const { topPad, bottomPad, sidePad } = getDynamicMapInsets();
    const bounds = L.latLngBounds([
      [minLat, minLng],
      [maxLat, maxLng],
    ]);
    programmaticMoveRef.current = true;
    map.fitBounds(bounds, {
      paddingTopLeft: [sidePad, topPad],
      paddingBottomRight: [sidePad, bottomPad],
      maxZoom: 14,
    });
  };

  const searchInCurrentBounds = () => {
    const map = mapRef.current;
    if (!map) return;
    const bounds = map.getBounds();
    const matchingIds = pinsRef.current
      .filter((pin) => bounds.contains([pin.lat, pin.lng]))
      .map((pin) => pin.id);
    setBoundsFilterActive(true);
    setHasDrawnArea(false);
    drawnPolygonRef.current = null;
    drawLayerRef.current?.clearLayers();
    setAreaMatchCount(matchingIds.length);
    setShowSearchInArea(false);
    onAreaFilterChangeRef.current?.(matchingIds);
  };

  const clearBoundsFilter = () => {
    setBoundsFilterActive(false);
    setAreaMatchCount(null);
    setShowSearchInArea(false);
    onAreaFilterChangeRef.current?.(null);
  };

  const scheduleDrawMarkers = () => {
    if (drawRafRef.current !== null) return;
    drawRafRef.current = window.requestAnimationFrame(() => {
      drawRafRef.current = null;
      drawMarkers();
    });
  };

  const clearSpider = () => {
    spiderClusterKeyRef.current = null;
    spiderMarkersByIdRef.current.clear();
    spiderLayerRef.current?.clearLayers();
  };

  const getDynamicMapInsets = () => {
    const h = containerRef.current?.clientHeight || 0;
    const tbH = toolbarRef.current?.offsetHeight || toolbarHeightRef.current || 64;
    toolbarHeightRef.current = tbH;
    const rawTop = tbH + 18;
    const topPad = h > 0 ? Math.min(rawTop, Math.round(h * 0.35)) : rawTop;
    return { topPad, bottomPad: 24, sidePad: 24 };
  };

  const getDynamicPopupWidths = (idealMax: number) => {
    const mapWidth =
      containerRef.current?.clientWidth ||
      (typeof window !== "undefined" ? window.innerWidth : idealMax + 32);
    const maxWidth = Math.max(240, Math.min(idealMax, mapWidth - 32));
    return {
      maxWidth,
      minWidth: Math.min(360, maxWidth),
    };
  };

  const ensureLazyPopup = (marker: Marker, pin: MapApartmentPin) => {
    const isAdminOrManager = isAdmin(userRoleRef.current as UserRole | undefined);
    const html = renderMapPopupCardHtml(pin, { isAdminOrManager });
    const { topPad, bottomPad, sidePad } = getDynamicMapInsets();
    const { maxWidth, minWidth } = getDynamicPopupWidths(420);
    // Cộng thêm 12px vùng an toàn cho nút đóng × nổi phía trên card đơn
    const singleTopPad = topPad + 12;
    const existing = marker.getPopup();
    if (existing) {
      existing.options.maxWidth = maxWidth;
      existing.options.minWidth = minWidth;
      existing.options.autoPanPaddingTopLeft = [sidePad, singleTopPad];
      existing.options.autoPanPaddingBottomRight = [sidePad, bottomPad];
      marker.setPopupContent(html);
      return;
    }
    marker.bindPopup(html, {
      maxWidth,
      minWidth,
      closeButton: true,
      autoPan: true,
      autoPanPaddingTopLeft: [sidePad, singleTopPad],
      autoPanPaddingBottomRight: [sidePad, bottomPad],
      offset: [0, -14],
      className: "hr-map-popup hr-map-popup--single",
    });
  };

  const applyAreaFilter = (polygon: Array<[number, number]> | null) => {
    drawnPolygonRef.current = polygon;
    setDrawnPolygon(polygon);
    if (!polygon) {
      setHasDrawnArea(false);
      setBoundsFilterActive(false);
      setAreaMatchCount(null);
      onAreaFilterChangeRef.current?.(null);
      drawMarkers();
      return;
    }
    const matchingIds = pinsRef.current
      .filter((pin) => isPointInPolygon(pin.lat, pin.lng, polygon))
      .map((pin) => pin.id);
    setBoundsFilterActive(false);
    setShowSearchInArea(false);
    setHasDrawnArea(true);
    setAreaMatchCount(matchingIds.length);
    onAreaFilterChangeRef.current?.(matchingIds);
    drawMarkers();
  };

  const clearDrawnArea = () => {
    drawLayerRef.current?.clearLayers();
    drawnShapeRef.current = null;
    tempPolyLineRef.current = null;
    tempRectRef.current = null;
    rectStartRef.current = null;
    drawingPointsRef.current = [];
    setDrawingPointCount(0);
    setDrawMode("none");
    if (mapRef.current) {
      mapRef.current.dragging.enable();
      mapRef.current.getContainer().style.cursor = "";
    }
    applyAreaFilter(null);
  };

  const finishPolygonDrawing = () => {
    const L = leafletRef.current;
    const drawLayer = drawLayerRef.current;
    const pts = drawingPointsRef.current;
    if (!L || !drawLayer || pts.length < 3) {
      setDrawMode("none");
      drawingPointsRef.current = [];
      setDrawingPointCount(0);
      tempPolyLineRef.current?.remove();
      tempPolyLineRef.current = null;
      return;
    }
    drawLayer.clearLayers();
    const poly = L.polygon(pts, {
      color: "#2D4A3E",
      weight: 2.5,
      fillColor: "#CDA533",
      fillOpacity: 0.16,
      dashArray: "5 4",
    }).addTo(drawLayer);
    drawnShapeRef.current = poly;
    tempPolyLineRef.current = null;
    drawingPointsRef.current = [];
    setDrawingPointCount(0);
    setDrawMode("none");
    if (mapRef.current) {
      mapRef.current.getContainer().style.cursor = "";
    }
    applyAreaFilter(pts);
  };

  const startDrawMode = (mode: DrawMode) => {
    clearSpider();
    setDrawMenuOpen(false);
    setLayersMenuOpen(false);
    if (mode === drawMode) {
      setDrawMode("none");
      if (mapRef.current) {
        mapRef.current.dragging.enable();
        mapRef.current.getContainer().style.cursor = "";
      }
      return;
    }
    // Reset any unfinished sketch
    if (tempPolyLineRef.current) {
      tempPolyLineRef.current.remove();
      tempPolyLineRef.current = null;
    }
    if (tempRectRef.current) {
      tempRectRef.current.remove();
      tempRectRef.current = null;
    }
    drawingPointsRef.current = [];
    setDrawingPointCount(0);
    rectStartRef.current = null;
    setDrawMode(mode);
    if (mapRef.current) {
      mapRef.current.getContainer().style.cursor = mode === "none" ? "" : "crosshair";
      if (mode === "rectangle") {
        mapRef.current.dragging.disable();
      } else {
        mapRef.current.dragging.enable();
      }
    }
  };

  const openClusterListPopup = (
    centerLat: number,
    centerLng: number,
    members: MapApartmentPin[],
    totalCount: number = members.length,
  ) => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map || members.length === 0) return;

    clearSpider();
    const isAdminOrManager = isAdmin(userRoleRef.current as UserRole | undefined);
    clusterListStateRef.current = {
      members,
      renderedCount: Math.min(members.length, CLUSTER_LIST_PAGE_SIZE),
      isAdminOrManager,
    };
    const { topPad, bottomPad, sidePad } = getDynamicMapInsets();
    const { maxWidth, minWidth } = getDynamicPopupWidths(444);
    const popup = L.popup({
      maxWidth,
      minWidth,
      closeButton: false,
      autoPan: true,
      autoPanPaddingTopLeft: [sidePad, topPad],
      autoPanPaddingBottomRight: [sidePad, bottomPad],
      offset: [0, -10],
      className: "hr-map-popup hr-map-popup--list",
    })
      .setLatLng([centerLat, centerLng])
      .setContent(
        buildClusterListPopupHtml(
          members,
          totalCount,
          isAdminOrManager,
          CLUSTER_LIST_PAGE_SIZE,
        ),
      )
      .openOn(map);
    const el = popup.getElement();
    if (el) {
      L.DomEvent.disableClickPropagation(el);
      L.DomEvent.disableScrollPropagation(el);
    }
    clusterListPopupRef.current = popup;
    popup.on("remove", () => {
      if (clusterListPopupRef.current === popup) {
        clusterListPopupRef.current = null;
        clusterListStateRef.current = null;
      }
    });
  };

  const spiderfyGroup = (
    centerLat: number,
    centerLng: number,
    members: MapApartmentPin[],
    clusterKey: string,
  ) => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const spiderLayer = spiderLayerRef.current;
    if (!L || !map || !spiderLayer) return;

    clearSpider();
    spiderClusterKeyRef.current = clusterKey;

    const centerPoint = map.latLngToLayerPoint([centerLat, centerLng]);
    const offsets = getSpiderOffsets(members.length);

    // Translucent center circle
    const centerCircle: CircleMarker = L.circleMarker([centerLat, centerLng], {
      radius: 10,
      color: "#2D4A3E",
      weight: 1.5,
      fillColor: "#2D4A3E",
      fillOpacity: 0.22,
      interactive: false,
      className: "hr-spider-center",
    });
    centerCircle.addTo(spiderLayer);

    members.forEach((pin, idx) => {
      const { dx, dy } = offsets[idx];
      const legLatLng = map.layerPointToLatLng(
        L.point(centerPoint.x + dx, centerPoint.y + dy),
      );

      L.polyline([[centerLat, centerLng], legLatLng], {
        color: "#2D4A3E",
        weight: 1.5,
        opacity: 0.65,
        dashArray: "3 3",
        interactive: false,
      }).addTo(spiderLayer);

      const isHighlighted =
        pin.id === activeIdRef.current || pin.id === hoveredIdRef.current;
      const icon = L.divIcon({
        className: "hr-price-pin-wrapper",
        html: buildPricePinHtml(pin, isHighlighted),
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const legMarker = L.marker(legLatLng, {
        icon,
        zIndexOffset: isHighlighted ? 10000 : 1200,
      }).addTo(spiderLayer);

      legMarker.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        e.originalEvent?.stopPropagation();
        onSelectRef.current(pin.id);
        onPinClickRef.current?.(pin.id);
        ensureLazyPopup(legMarker, pin);
        legMarker.openPopup();
      });

      legMarker.on("popupclose", () => {
        if (suppressingPopupCloseRef.current) return;
        if (activeIdRef.current === pin.id) {
          onSelectRef.current(null);
        }
      });

      spiderMarkersByIdRef.current.set(pin.id, { marker: legMarker, pin });
    });
  };

  const clusterByPixelGrid = (
    map: LeafletMap,
    inView: MapApartmentPin[],
  ): MapApartmentPin[][] => {
    const buckets = new globalThis.Map<string, MapApartmentPin[]>();
    for (const pin of inView) {
      const pt = map.latLngToLayerPoint([pin.lat, pin.lng]);
      const cellKey = `${Math.floor(pt.x / CLUSTER_X_PX)}:${Math.floor(pt.y / CLUSTER_Y_PX)}`;
      const bucket = buckets.get(cellKey);
      if (bucket) {
        bucket.push(pin);
      } else {
        buckets.set(cellKey, [pin]);
      }
    }
    return Array.from(buckets.values());
  };

  const drawMarkers = () => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!L || !map || !layer) return;

    suppressingPopupCloseRef.current = true;
    layer.clearLayers();
    clearSpider();
    markersByIdRef.current.clear();
    clusterMarkersRef.current = [];

    const paddedBounds = map.getBounds().pad(0.2);
    const bbox: [number, number, number, number] = [
      paddedBounds.getWest(),
      paddedBounds.getSouth(),
      paddedBounds.getEast(),
      paddedBounds.getNorth(),
    ];
    const zoom = map.getZoom();

    lastRenderedBoundsRef.current = paddedBounds;
    lastRenderedZoomRef.current = zoom;

    const allPins = pinsRef.current;
    const index = clusterIndexRef.current;
    const currentActiveId = activeIdRef.current;
    const currentHoveredId = hoveredIdRef.current;
    const activePin = currentActiveId
      ? pinByIdRef.current.get(currentActiveId)
      : undefined;
    const hoveredPin = currentHoveredId
      ? pinByIdRef.current.get(currentHoveredId)
      : undefined;

    const addSinglePinMarker = (lead: MapApartmentPin) => {
      const isHighlighted =
        (currentActiveId !== null && lead.id === currentActiveId) ||
        (currentHoveredId !== null && lead.id === currentHoveredId);
      const icon = L.divIcon({
        className: "hr-price-pin-wrapper",
        html: buildPricePinHtml(lead, isHighlighted),
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      const marker = L.marker([lead.lat, lead.lng], {
        icon,
        zIndexOffset: isHighlighted ? 10000 : 0,
      }).addTo(layer);

      marker.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        e.originalEvent?.stopPropagation();
        clearSpider();
        onSelectRef.current(lead.id);
        onPinClickRef.current?.(lead.id);
        ensureLazyPopup(marker, lead);
        marker.openPopup();
      });

      marker.on("popupclose", () => {
        if (suppressingPopupCloseRef.current) return;
        if (activeIdRef.current === lead.id) {
          onSelectRef.current(null);
        }
      });

      markersByIdRef.current.set(lead.id, { marker, pin: lead });
    };

    const addClusterMarker = (
      centerLat: number,
      centerLng: number,
      count: number,
      isHighlighted: boolean,
      memberIds: Set<string>,
      onClusterClick: () => void,
    ) => {
      const icon = L.divIcon({
        className: "hr-price-pin-wrapper",
        html: `<button type="button" class="hr-cluster-pin${count >= 6 ? " hr-cluster-pin--large" : ""}${isHighlighted ? " hr-cluster-pin--highlight" : ""}" aria-label="Mở cụm ${count} căn hộ">+${count}</button>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      const marker = L.marker([centerLat, centerLng], {
        icon,
        zIndexOffset: getClusterZIndex(count, isHighlighted),
      }).addTo(layer);

      clusterMarkersRef.current.push({
        marker,
        memberIds,
        count,
        lat: centerLat,
        lng: centerLng,
      });

      marker.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        e.originalEvent?.stopPropagation();
        onClusterClick();
      });
    };

    if (zoom < UNCLUSTER_ZOOM) {
      const clusterFeatures = index.getClusters(bbox, Math.round(zoom));
      for (let i = 0; i < clusterFeatures.length; i++) {
        const feature = clusterFeatures[i];
        const [lng, lat] = feature.geometry.coordinates;
        const props = feature.properties as
          | { cluster: true; cluster_id: number; point_count: number }
          | { cluster?: false; pinIndex: number };

        if ("cluster" in props && props.cluster) {
          const clusterId = props.cluster_id;
          const count = props.point_count;
          const memberIds = new Set<string>();
          let isHighlighted = false;

          // Chỉ quét ID cụm nhỏ để giữ chi phí bộ nhớ thấp với 5.000+ căn
          if (count <= 100 && (activePin || hoveredPin)) {
            const leaves = index.getLeaves(clusterId, 100);
            for (let j = 0; j < leaves.length; j++) {
              const p = allPins[leaves[j].properties.pinIndex];
              if (!p) continue;
              memberIds.add(p.id);
              if (
                (currentActiveId !== null && p.id === currentActiveId) ||
                (currentHoveredId !== null && p.id === currentHoveredId)
              ) {
                isHighlighted = true;
              }
            }
          }

          addClusterMarker(lat, lng, count, isHighlighted, memberIds, () => {
            const currentZoom = map.getZoom();
            const reducedMotion =
              typeof window !== "undefined" &&
              window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
            let expansionZoom = SPIDERFY_ZOOM;
            try {
              expansionZoom = Math.min(
                index.getClusterExpansionZoom(clusterId),
                SPIDERFY_ZOOM,
              );
            } catch {
              expansionZoom = SPIDERFY_ZOOM;
            }

            if (currentZoom >= SPIDERFY_ZOOM || expansionZoom >= SPIDERFY_ZOOM) {
              const leaves = index.getLeaves(clusterId, 200);
              const members = leaves
                .map((leaf) => allPins[leaf.properties.pinIndex])
                .filter((p): p is MapApartmentPin => Boolean(p));
              if (members.length > 0) {
                let minLat = Infinity;
                let maxLat = -Infinity;
                let minLng = Infinity;
                let maxLng = -Infinity;
                for (const m of members) {
                  if (m.lat < minLat) minLat = m.lat;
                  if (m.lat > maxLat) maxLat = m.lat;
                  if (m.lng < minLng) minLng = m.lng;
                  if (m.lng > maxLng) maxLng = m.lng;
                }
                const bounds = L.latLngBounds([
                  [minLat, minLng],
                  [maxLat, maxLng],
                ]);
                const spanMeters = bounds
                  .getNorthEast()
                  .distanceTo(bounds.getSouthWest());
                if (spanMeters < COLOCATED_METERS || currentZoom >= SPIDERFY_ZOOM) {
                  if (members.length > MAX_SPIDERFY_COUNT || count > MAX_SPIDERFY_COUNT) {
                    openClusterListPopup(lat, lng, members, count);
                    return;
                  }
                  const clusterKey = `sc:${clusterId}:${members.length}`;
                  if (spiderClusterKeyRef.current === clusterKey) {
                    clearSpider();
                  } else {
                    spiderfyGroup(lat, lng, members, clusterKey);
                  }
                  return;
                }
                const { topPad } = getDynamicMapInsets();
                programmaticMoveRef.current = true;
                map.fitBounds(bounds, {
                  paddingTopLeft: [56, Math.max(56, topPad)],
                  paddingBottomRight: [56, 56],
                  maxZoom: SPIDERFY_ZOOM,
                  animate: !reducedMotion,
                });
                return;
              }
            }

            programmaticMoveRef.current = true;
            map.setView([lat, lng], Math.max(expansionZoom, currentZoom + 1), {
              animate: !reducedMotion,
            });
          });
        } else {
          const lead = allPins[(props as PinClusterProps).pinIndex];
          if (lead) addSinglePinMarker(lead);
        }
      }
    } else {
      const visibleFeatures = index.getClusters(bbox, UNCLUSTER_ZOOM);
      const inView: MapApartmentPin[] = [];
      for (let i = 0; i < visibleFeatures.length; i++) {
        const props = visibleFeatures[i].properties as { pinIndex?: number };
        if (typeof props.pinIndex === "number") {
          const pin = allPins[props.pinIndex];
          if (pin) inView.push(pin);
        }
      }

      const colocatedBuckets = new globalThis.Map<string, MapApartmentPin[]>();
      for (const pin of inView) {
        const key = `${Math.round(pin.lat / COLOCATED_GRID_DEG)}:${Math.round(pin.lng / COLOCATED_GRID_DEG)}`;
        const bucket = colocatedBuckets.get(key);
        if (bucket) {
          bucket.push(pin);
        } else {
          colocatedBuckets.set(key, [pin]);
        }
      }
      const maxDomMarkers =
        typeof window !== "undefined" &&
        window.matchMedia?.("(max-width: 767px)").matches
          ? 100
          : MAX_UNCLUSTERED_DOM_MARKERS;
      const groups =
        colocatedBuckets.size > maxDomMarkers
          ? clusterByPixelGrid(map, inView)
          : Array.from(colocatedBuckets.values());

      for (const members of groups) {
        if (members.length === 1) {
          addSinglePinMarker(members[0]);
          continue;
        }
        let sumLat = 0;
        let sumLng = 0;
        let isHighlighted = false;
        const memberIds = new Set<string>();
        for (const m of members) {
          sumLat += m.lat;
          sumLng += m.lng;
          memberIds.add(m.id);
          if (
            (currentActiveId !== null && m.id === currentActiveId) ||
            (currentHoveredId !== null && m.id === currentHoveredId)
          ) {
            isHighlighted = true;
          }
        }
        const centerLat = sumLat / members.length;
        const centerLng = sumLng / members.length;
        const clusterKey = members
          .map((m) => m.id)
          .sort()
          .join("|");

        addClusterMarker(
          centerLat,
          centerLng,
          members.length,
          isHighlighted,
          memberIds,
          () => {
            const currentZoom = map.getZoom();
            let minLat = Infinity;
            let maxLat = -Infinity;
            let minLng = Infinity;
            let maxLng = -Infinity;
            for (const m of members) {
              if (m.lat < minLat) minLat = m.lat;
              if (m.lat > maxLat) maxLat = m.lat;
              if (m.lng < minLng) minLng = m.lng;
              if (m.lng > maxLng) maxLng = m.lng;
            }
            const bounds = L.latLngBounds([
              [minLat, minLng],
              [maxLat, maxLng],
            ]);
            const spanMeters = bounds
              .getNorthEast()
              .distanceTo(bounds.getSouthWest());

            if (spanMeters < COLOCATED_METERS || currentZoom >= SPIDERFY_ZOOM) {
              if (members.length > MAX_SPIDERFY_COUNT) {
                openClusterListPopup(centerLat, centerLng, members, members.length);
                return;
              }
              if (spiderClusterKeyRef.current === clusterKey) {
                clearSpider();
              } else {
                spiderfyGroup(centerLat, centerLng, members, clusterKey);
              }
              return;
            }

            const reducedMotion =
              typeof window !== "undefined" &&
              window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
            const { topPad } = getDynamicMapInsets();
            programmaticMoveRef.current = true;
            map.fitBounds(bounds, {
              paddingTopLeft: [56, Math.max(56, topPad)],
              paddingBottomRight: [56, 56],
              maxZoom: SPIDERFY_ZOOM,
              animate: !reducedMotion,
            });
          },
        );
      }
    }

    suppressingPopupCloseRef.current = false;

    if (currentActiveId) {
      const activeEntry =
        markersByIdRef.current.get(currentActiveId) ??
        spiderMarkersByIdRef.current.get(currentActiveId);
      if (activeEntry) {
        ensureLazyPopup(activeEntry.marker, activeEntry.pin);
        activeEntry.marker.openPopup();
      }
    }
  };

  const loadPoiLayers = () => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const poiLayer = poiLayerRef.current;
    if (!L || !map || !poiLayer) return;

    const activeIds = enabledPoiLayersRef.current;
    poiAbortRef.current?.abort();

    if (activeIds.length === 0) {
      poiLayer.clearLayers();
      setLoadingPois(false);
      return;
    }

    const b = map.getBounds();
    const bounds = {
      south: b.getSouth(),
      west: b.getWest(),
      north: b.getNorth(),
      east: b.getEast(),
    };

    const controller = new AbortController();
    poiAbortRef.current = controller;
    setLoadingPois(true);

    void Promise.all(
      activeIds.map((id) => fetchOverpassPlaces(id, bounds, controller.signal)),
    )
      .then((results) => {
        if (controller.signal.aborted || !poiLayerRef.current) return;
        poiLayerRef.current.clearLayers();
        results.forEach((places, idx) => {
          const cfg = OVERPASS_LAYERS.find((l) => l.id === activeIds[idx]);
          if (!cfg) return;
          const targetLayer = poiLayerRef.current;
          if (!targetLayer) return;
          for (const place of places) {
            const icon = L.divIcon({
              className: "hr-poi-pin-wrapper",
              html: `<span class="hr-poi-pin" style="background:${cfg.color}" title="${escapeHtml(place.name)}">${escapeHtml(cfg.shortLabel)}</span>`,
              iconSize: [22, 22],
              iconAnchor: [11, 11],
            });
            L.marker([place.lat, place.lng], {
              icon,
              interactive: true,
              zIndexOffset: -200,
            })
              .bindTooltip(`${place.name} (${cfg.label})`, {
                direction: "top",
                offset: [0, -10],
              })
              .addTo(targetLayer);
          }
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingPois(false);
        }
      });
  };

  const schedulePoiRefresh = () => {
    if (enabledPoiLayersRef.current.length === 0) return;
    if (poiDebounceRef.current) clearTimeout(poiDebounceRef.current);
    poiDebounceRef.current = setTimeout(() => {
      loadPoiLayers();
    }, 600);
  };

  // Toggle districts GeoJSON layer
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;

    if (showDistricts) {
      if (!districtsLayerRef.current) {
        districtsLayerRef.current = L.geoJSON(HANOI_DISTRICTS_GEOJSON as never, {
          style: () => ({
            color: "#2D4A3E",
            weight: 1.5,
            opacity: 0.75,
            fillColor: "#2D4A3E",
            fillOpacity: 0.06,
          }),
          onEachFeature: (feature, layer) => {
            const name = String(feature.properties?.name || "");
            if (name) {
              layer.bindTooltip(`Quận ${name}`, {
                sticky: true,
                direction: "top",
              });
            }
            layer.on({
              mouseover: (e) => {
                if (drawModeRef.current !== "none") return;
                e.target.setStyle({
                  weight: 2.5,
                  color: "#CDA533",
                  fillColor: "#CDA533",
                  fillOpacity: 0.16,
                });
              },
              mouseout: (e) => {
                districtsLayerRef.current?.resetStyle(e.target);
              },
              click: (e) => {
                if (drawModeRef.current !== "none") return;
                L.DomEvent.stopPropagation(e);
                const bounds = e.target.getBounds?.();
                if (bounds) {
                  const { topPad, bottomPad, sidePad } = getDynamicMapInsets();
                  map.fitBounds(bounds, {
                    paddingTopLeft: [sidePad, topPad],
                    paddingBottomRight: [sidePad, bottomPad],
                    maxZoom: 14,
                  });
                }
              },
            });
          },
        });
      }
      districtsLayerRef.current.addTo(map);
      districtsLayerRef.current.bringToBack();
    } else if (districtsLayerRef.current) {
      map.removeLayer(districtsLayerRef.current);
    }
  }, [showDistricts]);

  // Refresh POIs when active layers change
  useEffect(() => {
    if (!mapRef.current) return;
    loadPoiLayers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabledPoiLayers]);

  // Init & update map and apartment pins
  useEffect(() => {
    let mounted = true;
    const el = containerRef.current;
    if (!el) return;

    const initOrUpdate = async () => {
      const L = leafletRef.current ?? (await import("leaflet"));
      if (!mounted || !containerRef.current) return;
      leafletRef.current = L;

      if (!mapRef.current) {
        const map = L.map(containerRef.current, {
          center: [HANOI_DEFAULT_CENTER.lat, HANOI_DEFAULT_CENTER.lng],
          zoom: 12,
          scrollWheelZoom: true,
          preferCanvas: true,
        });

        if (USE_GEOAPIFY_TILES) {
          L.tileLayer(
            `https://maps.geoapify.com/v1/tile/positron/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(GEOAPIFY_API_KEY)}`,
            {
              maxZoom: 20,
              attribution:
                'Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a> | &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
            },
          ).addTo(map);
        } else {
          L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
          }).addTo(map);
        }

        addVietnamArchipelagoLabels(L, map);

        drawLayerRef.current = L.layerGroup().addTo(map);
        poiLayerRef.current = L.layerGroup().addTo(map);
        spiderLayerRef.current = L.layerGroup().addTo(map);
        markersLayerRef.current = L.layerGroup().addTo(map);

        map.on("click", (e) => {
          if (drawModeRef.current === "polygon") {
            const pt: [number, number] = [e.latlng.lat, e.latlng.lng];
            drawingPointsRef.current.push(pt);
            setDrawingPointCount(drawingPointsRef.current.length);
            if (!tempPolyLineRef.current && drawLayerRef.current) {
              tempPolyLineRef.current = L.polyline(drawingPointsRef.current, {
                color: "#2D4A3E",
                weight: 2,
                dashArray: "5 4",
              }).addTo(drawLayerRef.current);
            } else {
              tempPolyLineRef.current?.setLatLngs(drawingPointsRef.current);
            }
            return;
          }
          clearSpider();
          onSelectRef.current(null);
        });

        map.on("dblclick", (e) => {
          if (drawModeRef.current === "polygon") {
            L.DomEvent.stop(e);
            finishPolygonDrawing();
          }
        });

        map.on("mousedown", (e) => {
          if (drawModeRef.current !== "rectangle") return;
          rectStartRef.current = e.latlng;
          if (tempRectRef.current) {
            tempRectRef.current.remove();
            tempRectRef.current = null;
          }
          if (drawLayerRef.current) {
            drawLayerRef.current.clearLayers();
            tempRectRef.current = L.rectangle(
              L.latLngBounds(e.latlng, e.latlng),
              {
                color: "#2D4A3E",
                weight: 2.5,
                fillColor: "#CDA533",
                fillOpacity: 0.16,
                dashArray: "5 4",
              },
            ).addTo(drawLayerRef.current);
          }
        });

        map.on("mousemove", (e) => {
          if (
            drawModeRef.current !== "rectangle" ||
            !rectStartRef.current ||
            !tempRectRef.current
          ) {
            return;
          }
          tempRectRef.current.setBounds(
            L.latLngBounds(rectStartRef.current, e.latlng),
          );
        });

        map.on("mouseup", (e) => {
          if (drawModeRef.current !== "rectangle" || !rectStartRef.current) {
            return;
          }
          const bounds = L.latLngBounds(rectStartRef.current, e.latlng);
          rectStartRef.current = null;
          map.dragging.enable();
          map.getContainer().style.cursor = "";
          setDrawMode("none");
          const poly: Array<[number, number]> = [
            [bounds.getSouth(), bounds.getWest()],
            [bounds.getNorth(), bounds.getWest()],
            [bounds.getNorth(), bounds.getEast()],
            [bounds.getSouth(), bounds.getEast()],
          ];
          applyAreaFilter(poly);
        });

        map.on("popupopen", (e) => {
          const el = e.popup.getElement();
          if (el) {
            L.DomEvent.disableClickPropagation(el);
            L.DomEvent.disableScrollPropagation(el);
          }
        });

        map.on("zoomstart", () => {
          clearSpider();
        });

        map.on("zoomend", () => {
          scheduleDrawMarkers();
          schedulePoiRefresh();
        });

        map.on("moveend", () => {
          const isUserMove = !programmaticMoveRef.current;
          programmaticMoveRef.current = false;

          const sameZoomAndContained =
            lastRenderedZoomRef.current === map.getZoom() &&
            Boolean(lastRenderedBoundsRef.current?.contains(map.getBounds()));

          const keepCurrentLayers =
            (isAnyPopupOpen() || spiderClusterKeyRef.current !== null) &&
            sameZoomAndContained;

          if (!keepCurrentLayers) {
            scheduleDrawMarkers();
          }

          if (
            isUserMove &&
            drawModeRef.current === "none" &&
            !drawnPolygonRef.current &&
            pinsRef.current.length > 0
          ) {
            setShowSearchInArea(true);
          }

          schedulePoiRefresh();
        });

        mapRef.current = map;
      }

      const map = mapRef.current;
      const dataKey = `${filterKey}:${pins.length}:${pins[0]?.id ?? ""}:${pins[pins.length - 1]?.id ?? ""}`;
      if (dataKey !== lastDataKeyRef.current) {
        lastDataKeyRef.current = dataKey;
        setShowSearchInArea(false);
        setBoundsFilterActive(false);
        if (drawnPolygonRef.current) {
          drawnPolygonRef.current = null;
          setDrawnPolygon(null);
          drawLayerRef.current?.clearLayers();
          setHasDrawnArea(false);
        }
        setAreaMatchCount(null);
        onAreaFilterChangeRef.current?.(null);
        if (pins.length > 0) {
          let minLat = Infinity;
          let maxLat = -Infinity;
          let minLng = Infinity;
          let maxLng = -Infinity;
          for (let i = 0; i < pins.length; i++) {
            const p = pins[i];
            if (p.lat < minLat) minLat = p.lat;
            if (p.lat > maxLat) maxLat = p.lat;
            if (p.lng < minLng) minLng = p.lng;
            if (p.lng > maxLng) maxLng = p.lng;
          }
          const bounds = L.latLngBounds([
            [minLat, minLng],
            [maxLat, maxLng],
          ]);
          if (bounds.isValid()) {
            const { topPad, bottomPad, sidePad } = getDynamicMapInsets();
            programmaticMoveRef.current = true;
            map.fitBounds(bounds, {
              paddingTopLeft: [sidePad, topPad],
              paddingBottomRight: [sidePad, bottomPad],
              maxZoom: 14,
              animate: true,
            });
          }
        }
      }

      drawMarkers();
    };

    void initOrUpdate();

    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins, filterKey]);

  // Đồng bộ highlight 2 chiều mà KHÔNG gọi drawMarkers() hay clearSpider()
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    updatePinVisuals();

    if (hoveredId && !isAnyPopupOpen()) {
      const targetPin = pinByIdRef.current.get(hoveredId);
      if (targetPin) {
        const innerBounds = map.getBounds().pad(-0.08);
        if (!innerBounds.contains([targetPin.lat, targetPin.lng])) {
          programmaticMoveRef.current = true;
          map.panTo([targetPin.lat, targetPin.lng], {
            animate: true,
            duration: 0.35,
          });
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, hoveredId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const syncLayoutMetrics = () => {
      const tbH = toolbarRef.current?.offsetHeight;
      if (tbH && tbH > 0) toolbarHeightRef.current = tbH;
      const nextHeight = el.clientHeight;
      if (nextHeight > 0) {
        setMapHeight((prev) => (Math.abs(prev - nextHeight) >= 2 ? nextHeight : prev));
      }
      const map = mapRef.current;
      if (!map) return;
      map.invalidateSize();
      const activePopup = (map as LeafletMap & { _popup?: import("leaflet").Popup })._popup;
      if (activePopup && activePopup.isOpen()) {
        const isList = activePopup === clusterListPopupRef.current;
        const { maxWidth, minWidth } = getDynamicPopupWidths(isList ? 444 : 420);
        const { topPad, bottomPad, sidePad } = getDynamicMapInsets();
        activePopup.options.maxWidth = maxWidth;
        activePopup.options.minWidth = minWidth;
        activePopup.options.autoPanPaddingTopLeft = [sidePad, isList ? topPad : topPad + 12];
        activePopup.options.autoPanPaddingBottomRight = [sidePad, bottomPad];
        activePopup.update();
      }
    };
    const observer = new ResizeObserver(syncLayoutMetrics);
    observer.observe(el);
    if (toolbarRef.current) {
      observer.observe(toolbarRef.current);
    }
    syncLayoutMetrics();
    return () => {
      observer.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handleDelegatedClick = (event: MouseEvent) => {
      const target = event.target as Element | null;

      const closeClusterBtn = target?.closest?.(
        '[data-action="close-cluster-popup"]',
      ) as HTMLElement | null;
      if (closeClusterBtn) {
        event.preventDefault();
        event.stopPropagation();
        clusterListPopupRef.current?.remove();
        return;
      }

      const loadMoreBtn = target?.closest?.(
        '[data-action="cluster-load-more"]',
      ) as HTMLButtonElement | null;
      if (loadMoreBtn) {
        event.preventDefault();
        event.stopPropagation();
        const state = clusterListStateRef.current;
        if (!state) return;
        const start = state.renderedCount;
        const nextItems = state.members.slice(
          start,
          start + CLUSTER_LIST_PAGE_SIZE,
        );
        if (nextItems.length === 0) {
          loadMoreBtn.remove();
          return;
        }
        const nextHtml = nextItems
          .map((pin, idx) =>
            renderMapPopupCardHtml(pin, {
              index: start + idx + 1,
              isAdminOrManager: state.isAdminOrManager,
            }),
          )
          .join("");
        loadMoreBtn.insertAdjacentHTML("beforebegin", nextHtml);
        state.renderedCount = start + nextItems.length;
        const remaining = state.members.length - state.renderedCount;
        if (remaining > 0) {
          loadMoreBtn.textContent = `Hiện thêm ${remaining.toLocaleString("vi-VN")} căn`;
        } else {
          loadMoreBtn.remove();
        }
        return;
      }

      const dialLink = target?.closest?.('[data-action="dial-owner"]') as HTMLElement | null;
      if (dialLink) {
        event.stopPropagation();
        return;
      }

      const copyPhoneBtn = target?.closest?.(
        '[data-action="copy-owner-phone"]',
      ) as HTMLButtonElement | null;
      if (copyPhoneBtn) {
        event.preventDefault();
        event.stopPropagation();
        const phone = copyPhoneBtn.getAttribute("data-phone") || "";
        if (!phone) return;
        const markCopied = () => {
          copyPhoneBtn.textContent = "Đã copy";
          copyPhoneBtn.classList.add("hr-map-card-phone-btn--copied");
          window.setTimeout(() => {
            if (!copyPhoneBtn.isConnected) return;
            copyPhoneBtn.textContent = "Copy";
            copyPhoneBtn.classList.remove("hr-map-card-phone-btn--copied");
          }, 1600);
        };
        const markCopyFailed = () => {
          copyPhoneBtn.textContent = "Lỗi copy";
          window.setTimeout(() => {
            if (!copyPhoneBtn.isConnected) return;
            copyPhoneBtn.textContent = "Copy";
          }, 1600);
        };
        const fallbackCopy = () => {
          try {
            const ta = document.createElement("textarea");
            ta.value = phone;
            ta.setAttribute("readonly", "");
            ta.style.position = "fixed";
            ta.style.top = "0";
            ta.style.left = "0";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            ta.setSelectionRange(0, phone.length);
            const ok = document.execCommand("copy");
            document.body.removeChild(ta);
            if (ok) markCopied();
            else markCopyFailed();
          } catch {
            markCopyFailed();
          }
        };
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard
            .writeText(phone)
            .then(markCopied)
            .catch(fallbackCopy);
        } else {
          fallbackCopy();
        }
        return;
      }

      const callOwnerBtn = target?.closest?.(
        '[data-action="call-owner"]',
      ) as HTMLButtonElement | null;
      if (callOwnerBtn) {
        event.preventDefault();
        event.stopPropagation();
        const pinId = callOwnerBtn.getAttribute("data-pin-id") || "";
        const card = callOwnerBtn.closest(".hr-map-card") as HTMLElement | null;
        if (!pinId || !card) return;

        const existingBar = card.querySelector(
          '[data-role="owner-phone-bar"]',
        ) as HTMLElement | null;
        if (existingBar) {
          existingBar.remove();
          callOwnerBtn.setAttribute("aria-expanded", "false");
          if (!card.closest(".hr-map-cluster-list")) {
            const activePopup = (mapRef.current as (LeafletMap & { _popup?: import("leaflet").Popup }) | null)?._popup;
            activePopup?.update();
          }
          return;
        }

        if (callOwnerBtn.getAttribute("aria-busy") === "true") return;

        const applyBar = (
          result: { phones: string[]; ownerName?: string } | { error: string },
        ) => {
          if (!card.isConnected) return;
          card.querySelector('[data-role="owner-phone-bar"]')?.remove();
          card.insertAdjacentHTML("beforeend", buildOwnerPhoneBarHtml(result));
          callOwnerBtn.setAttribute("aria-expanded", "true");
          if (!card.closest(".hr-map-cluster-list")) {
            const activePopup = (mapRef.current as (LeafletMap & { _popup?: import("leaflet").Popup }) | null)?._popup;
            activePopup?.update();
          }
        };

        const cached = ownerPhoneCacheRef.current.get(pinId);
        if (cached) {
          applyBar(cached);
          return;
        }

        const currentUser = userRef.current;
        if (!currentUser) {
          applyBar({ error: "Vui lòng đăng nhập lại." });
          return;
        }

        callOwnerBtn.setAttribute("aria-busy", "true");
        callOwnerBtn.disabled = true;
        callOwnerBtn.innerHTML = POPUP_LOADER_ICON_SVG;

        void (async () => {
          try {
            const token = await currentUser.getIdToken();
            const res = await fetch(
              `/api/internal/apartments/${encodeURIComponent(pinId)}/owner-phone`,
              {
                headers: { Authorization: `Bearer ${token}` },
                cache: "no-store",
              },
            );
            const data = (await res.json().catch(() => ({}))) as {
              phones?: string[];
              ownerName?: string;
              error?: string;
            };
            if (!res.ok) {
              console.warn(`[map owner-phone] HTTP ${res.status}`);
              const fallbackMsg =
                res.status === 401
                  ? "Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại."
                  : res.status === 403
                    ? "Bạn không có quyền xem SĐT chủ nhà."
                    : res.status === 404
                      ? "Không tìm thấy thông tin căn hộ."
                      : "Lỗi máy chủ khi lấy SĐT chủ nhà.";
              applyBar({ error: data.error || fallbackMsg });
              return;
            }
            const payload = {
              phones: Array.isArray(data.phones) ? data.phones : [],
              ...(data.ownerName ? { ownerName: data.ownerName } : {}),
            };
            ownerPhoneCacheRef.current.set(pinId, payload);
            applyBar(payload);
          } catch {
            applyBar({ error: "Lỗi kết nối. Vui lòng thử lại." });
          } finally {
            callOwnerBtn.removeAttribute("aria-busy");
            callOwnerBtn.disabled = false;
            callOwnerBtn.innerHTML = POPUP_PHONE_ICON_SVG;
          }
        })();
        return;
      }

      const trigger = target?.closest?.('[data-action="edit-geo"]') as HTMLElement | null;
      if (!trigger) return;
      event.preventDefault();
      event.stopPropagation();
      const pinId = trigger.getAttribute("data-pin-id") || "";
      const pin = pinByIdRef.current.get(pinId);
      if (!pin) return;
      setEditingGeoPin(pin);
      setGeoInput(`${pin.lat}, ${pin.lng}`);
      setGeoSaveError(null);
    };
    // Capture phase is required so L.DomEvent.disableClickPropagation(popupEl) cannot swallow button clicks.
    container.addEventListener("click", handleDelegatedClick, true);
    return () => container.removeEventListener("click", handleDelegatedClick, true);
  }, []);

  const handleCloseGeoModal = () => {
    if (geoSaving) return;
    setEditingGeoPin(null);
    setGeoSaveError(null);
  };

  const handleSaveQuickGeo = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingGeoPin) return;
    const parsed = parseGoogleMapsCoords(geoInput);
    if (!parsed.ok) {
      setGeoSaveError(parsed.error);
      return;
    }
    if (!user) {
      setGeoSaveError("Vui lòng đăng nhập lại để cập nhật tọa độ.");
      return;
    }

    setGeoSaving(true);
    setGeoSaveError(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/apartments/geo", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          apartmentId: editingGeoPin.id,
          lat: parsed.lat,
          lng: parsed.lng,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        geo?: { lat: number; lng: number };
      };
      if (!res.ok || !data.geo) {
        setGeoSaveError(data.error || "Không thể lưu tọa độ. Vui lòng thử lại.");
        return;
      }

      const nextLat = data.geo.lat;
      const nextLng = data.geo.lng;
      onPinCoordsUpdatedRef.current?.(editingGeoPin.id, nextLat, nextLng);
      if (mapRef.current) {
        programmaticMoveRef.current = true;
        mapRef.current.panTo([nextLat, nextLng], { animate: true });
      }
      setEditingGeoPin(null);
      setGeoSaveError(null);
    } catch {
      setGeoSaveError("Lỗi kết nối khi lưu tọa độ. Vui lòng thử lại.");
    } finally {
      setGeoSaving(false);
    }
  };

  useEffect(() => {
    const markersById = markersByIdRef.current;
    const spiderMarkersById = spiderMarkersByIdRef.current;
    return () => {
      if (drawRafRef.current !== null) {
        window.cancelAnimationFrame(drawRafRef.current);
        drawRafRef.current = null;
      }
      poiAbortRef.current?.abort();
      if (poiDebounceRef.current) clearTimeout(poiDebounceRef.current);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markersLayerRef.current = null;
        spiderLayerRef.current = null;
        districtsLayerRef.current = null;
        poiLayerRef.current = null;
        drawLayerRef.current = null;
        markersById.clear();
        spiderMarkersById.clear();
        clusterMarkersRef.current = [];
        clusterListPopupRef.current = null;
        lastDataKeyRef.current = "";
        lastRenderedBoundsRef.current = null;
        lastRenderedZoomRef.current = null;
      }
    };
  }, []);

  const togglePoiLayer = (layerId: OverpassLayerId) => {
    setEnabledPoiLayers((prev) =>
      prev.includes(layerId)
        ? prev.filter((id) => id !== layerId)
        : [...prev, layerId],
    );
  };

  const activeLayerCount = (showDistricts ? 1 : 0) + enabledPoiLayers.length;

  return (
    <div
      className={cn(
        "hr-map-shell relative z-10 isolate h-full w-full overflow-hidden bg-[#F7F8F5]",
        borderless
          ? "rounded-none border-0 shadow-none"
          : "rounded-2xl border border-stone-200 shadow-sm",
      )}
    >
      <div
        ref={containerRef}
        className={`h-full min-h-[340px] w-full${GEOAPIFY_API_KEY ? "" : " hr-map-osm-muted"}`}
        aria-label="Bản đồ ghim giá căn hộ cho thuê tại Hà Nội"
      />

      {/* Cột overlay duy nhất: Thanh công cụ (z-20) + Pill "Tìm trong khu vực này" (z-10) */}
      <div className="pointer-events-none absolute left-14 right-3 top-3 z-[500] flex flex-col gap-2">
        {/* Thanh công cụ nội bộ: Lớp bản đồ, Khoanh vùng, Căn vừa ghim, Đồng bộ & Badge số căn */}
        <div
          ref={toolbarRef}
          className="relative z-20 flex flex-wrap items-start gap-2"
        >
          {/* Nút Lớp bản đồ */}
          <div className="pointer-events-auto relative">
            <button
              type="button"
              onClick={() => {
                setLayersMenuOpen((v) => !v);
                setDrawMenuOpen(false);
              }}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-xl border bg-white/95 px-3 text-xs font-semibold shadow-sm backdrop-blur transition-colors",
                TOOL_FOCUS_CLASS,
                layersMenuOpen || activeLayerCount > 0
                  ? "border-[#2D4A3E] text-[#1E332A]"
                  : "border-stone-200 text-stone-700 hover:bg-stone-50",
              )}
            >
              {loadingPois ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2D4A3E]" />
              ) : (
                <Layers className="h-3.5 w-3.5 text-[#2D4A3E]" />
              )}
              <span>Lớp bản đồ</span>
              {activeLayerCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2D4A3E] px-1 text-[10px] font-bold text-white">
                  {activeLayerCount}
                </span>
              )}
            </button>

            {layersMenuOpen && (
              <div
                style={{ maxHeight: Math.max(160, mapHeight - 80) }}
                className="absolute left-0 top-11 w-64 max-w-[calc(100vw-80px)] overflow-y-auto overscroll-contain rounded-2xl border border-stone-200 bg-white p-3 shadow-xl"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold text-stone-900">
                    Lớp bản đồ
                  </span>
                  <button
                    type="button"
                    onClick={() => setLayersMenuOpen(false)}
                    aria-label="Đóng menu lớp bản đồ"
                    className={cn(
                      "rounded-md p-0.5 text-stone-500 hover:bg-stone-100 hover:text-stone-700",
                      TOOL_FOCUS_CLASS,
                    )}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <label className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs font-semibold text-stone-800 hover:bg-stone-50">
                  <span>Ranh giới quận (12 quận)</span>
                  <input
                    type="checkbox"
                    checked={showDistricts}
                    onChange={(e) => setShowDistricts(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-stone-300 accent-[#2D4A3E]"
                  />
                </label>

                <div className="my-2 border-t border-stone-100" />
                <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                  Địa điểm xung quanh
                </p>

                <div className="space-y-0.5">
                  {OVERPASS_LAYERS.map((layer) => {
                    const checked = enabledPoiLayers.includes(layer.id);
                    return (
                      <label
                        key={layer.id}
                        className="flex cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-xs text-stone-700 hover:bg-stone-50"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="inline-block h-2.5 w-2.5 rounded-full"
                            style={{ background: layer.color }}
                          />
                          {layer.label}
                        </span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePoiLayer(layer.id)}
                          className="h-3.5 w-3.5 rounded border-stone-300 accent-[#2D4A3E]"
                        />
                      </label>
                    );
                  })}
                </div>

                <p className="mt-2 border-t border-stone-100 pt-2 text-[10.5px] text-stone-500">
                  Dữ liệu từ OpenStreetMap
                </p>
              </div>
            )}
          </div>

          {/* Nút Khoanh vùng */}
          <div className="pointer-events-auto relative flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setDrawMenuOpen((v) => !v);
                setLayersMenuOpen(false);
              }}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-xl border bg-white/95 px-3 text-xs font-semibold shadow-sm backdrop-blur transition-colors",
                TOOL_FOCUS_CLASS,
                drawMode !== "none" || hasDrawnArea
                  ? "border-[#CDA533] bg-[#faf7f0] text-[#1E332A]"
                  : "border-stone-200 text-stone-700 hover:bg-stone-50",
              )}
            >
              <Pentagon className="h-3.5 w-3.5 text-[#2D4A3E]" />
              <span>
                {drawMode === "polygon"
                  ? "Đang vẽ đa giác"
                  : drawMode === "rectangle"
                    ? "Kéo vẽ khung"
                    : "Khoanh vùng"}
              </span>
            </button>

            {drawMenuOpen && (
              <div className="absolute left-0 top-11 w-48 rounded-xl border border-stone-200 bg-white p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => startDrawMode("rectangle")}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-stone-700 hover:bg-stone-50",
                    TOOL_FOCUS_CLASS,
                  )}
                >
                  <Square className="h-3.5 w-3.5 text-[#2D4A3E]" />
                  Hình chữ nhật (kéo thả)
                </button>
                <button
                  type="button"
                  onClick={() => startDrawMode("polygon")}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-stone-700 hover:bg-stone-50",
                    TOOL_FOCUS_CLASS,
                  )}
                >
                  <Pentagon className="h-3.5 w-3.5 text-[#2D4A3E]" />
                  Đa giác tự do (chấm điểm)
                </button>
              </div>
            )}

            {drawMode === "polygon" && drawingPointCount >= 3 && (
              <button
                type="button"
                onClick={finishPolygonDrawing}
                className={cn(
                  "inline-flex h-9 items-center gap-1 rounded-xl bg-[#2D4A3E] px-3 text-xs font-semibold text-white shadow-sm hover:bg-[#1E332A]",
                  TOOL_FOCUS_CLASS,
                )}
              >
                <Check className="h-3.5 w-3.5" />
                Hoàn tất
              </button>
            )}

            {(hasDrawnArea || drawMode !== "none") && (
              <button
                type="button"
                onClick={clearDrawnArea}
                className={cn(
                  "inline-flex h-9 items-center gap-1 rounded-xl border border-rose-200 bg-white/95 px-2.5 text-xs font-semibold text-rose-600 shadow-sm hover:bg-rose-50",
                  TOOL_FOCUS_CLASS,
                )}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  Xóa vùng{areaMatchCount !== null ? ` (${areaMatchCount})` : ""}
                </span>
              </button>
            )}
          </div>

          {/* Nút Căn vừa tất cả ghim (đưa vào chung hàng công cụ, bỏ top-[82px]) */}
          <button
            type="button"
            onClick={fitAllPins}
            disabled={pins.length === 0}
            aria-label="Căn vừa tất cả ghim"
            title="Căn vừa tất cả ghim"
            className={cn(
              "pointer-events-auto inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-stone-200 bg-white/95 text-stone-700 shadow-sm backdrop-blur transition-colors hover:bg-stone-50 hover:text-[#1E332A] disabled:cursor-not-allowed disabled:opacity-50",
              TOOL_FOCUS_CLASS,
            )}
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>

          {/* Nút Đồng bộ + Badge nhỏ gọn báo số căn có tọa độ đang hiển thị */}
          <div className="pointer-events-auto ml-auto flex items-center gap-1.5">
            {onForceSync && (
              <button
                type="button"
                onClick={onForceSync}
                disabled={syncing}
                title="Tải lại dữ liệu bản đồ nội bộ mới nhất"
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 bg-white/95 px-2.5 text-xs font-semibold text-stone-700 shadow-sm backdrop-blur transition-colors hover:bg-stone-50 hover:text-[#1E332A] disabled:cursor-wait disabled:opacity-70",
                  TOOL_FOCUS_CLASS,
                )}
              >
                <RefreshCw
                  className={cn(
                    "h-3.5 w-3.5 text-[#2D4A3E]",
                    syncing && "animate-spin",
                  )}
                />
                <span className="whitespace-nowrap">Đồng bộ</span>
                {lastSyncedAt && (
                  <span className="hidden text-[11px] font-medium text-stone-500 sm:inline">
                    {formatRelativeSyncTime(lastSyncedAt, syncClockNow)}
                  </span>
                )}
              </button>
            )}

            <div className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-stone-200 bg-white/95 px-3 text-xs font-semibold text-[#1E332A] shadow-sm backdrop-blur tabular-nums">
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2D4A3E]" />
              ) : (
                <MapPin className="h-3.5 w-3.5 text-[#2D4A3E]" />
              )}
              <span className="hr-map-count-full whitespace-nowrap">
                {loading && pins.length === 0
                  ? "Đang tải căn có tọa độ..."
                  : hasDrawnArea && areaMatchCount !== null
                    ? `Trong vùng: ${areaMatchCount.toLocaleString("vi-VN")} / ${pins.length.toLocaleString("vi-VN")} căn`
                    : `Đang hiện ${pins.length.toLocaleString("vi-VN")} căn có tọa độ`}
              </span>
              <span className="hr-map-count-short whitespace-nowrap">
                {loading && pins.length === 0
                  ? "Đang tải..."
                  : hasDrawnArea && areaMatchCount !== null
                    ? `${areaMatchCount.toLocaleString("vi-VN")} / ${pins.length.toLocaleString("vi-VN")} căn`
                    : `${pins.length.toLocaleString("vi-VN")} căn`}
              </span>
            </div>
          </div>
        </div>

        {/* Pill nổi "Tìm trong khu vực này" hoặc "Bỏ lọc vùng" */}
        {(showSearchInArea || boundsFilterActive) && drawMode === "none" && (
          <div className="hr-map-area-pill-row pointer-events-none relative z-10 flex flex-wrap items-center justify-center gap-1.5">
            {showSearchInArea && (
              <button
                type="button"
                onClick={searchInCurrentBounds}
                className={cn(
                  "pointer-events-auto inline-flex h-8 items-center gap-1.5 rounded-full border border-[#2D4A3E]/25 bg-white/95 px-3.5 text-xs font-semibold text-[#1E332A] shadow-md backdrop-blur transition-all hover:bg-[#2D4A3E] hover:text-white",
                  TOOL_FOCUS_CLASS,
                )}
              >
                <Search className="h-3.5 w-3.5" />
                <span className="whitespace-nowrap">Tìm trong khu vực này</span>
              </button>
            )}
            {boundsFilterActive && (
              <button
                type="button"
                onClick={clearBoundsFilter}
                className={cn(
                  "pointer-events-auto inline-flex h-8 items-center gap-1 rounded-full border border-rose-200 bg-white/95 px-3 text-xs font-semibold text-rose-600 shadow-md backdrop-blur transition-colors hover:bg-rose-50",
                  TOOL_FOCUS_CLASS,
                )}
              >
                <X className="h-3.5 w-3.5" />
                <span className="whitespace-nowrap">
                  Bỏ lọc vùng{areaMatchCount !== null ? ` (${areaMatchCount})` : ""}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Gợi ý ngắn khi đang ở chế độ vẽ */}
      {drawMode !== "none" && (
        <div className="pointer-events-none absolute inset-x-3 bottom-4 z-[500] flex justify-center">
          <div className="pointer-events-auto rounded-full bg-[#1E332A]/90 px-4 py-1.5 text-center text-xs font-medium text-white shadow-lg">
            {drawMode === "rectangle"
              ? "Giữ chuột trái và kéo trên bản đồ để khoanh hình chữ nhật"
              : `Chấm tối thiểu 3 điểm (${drawingPointCount} đã chấm), nhấn đúp hoặc bấm Hoàn tất`}
          </div>
        </div>
      )}

      {/* Modal gọn sửa nhanh tọa độ Google Maps ngay trên bản đồ (Admin / Giám đốc) */}
      {editingGeoPin && (
        <div
          className="absolute inset-0 z-[600] flex items-center justify-center bg-black/35 p-3 backdrop-blur-[1px]"
          onClick={handleCloseGeoModal}
        >
          <form
            onSubmit={handleSaveQuickGeo}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100%-24px)] w-full max-w-sm overflow-y-auto rounded-2xl border border-stone-200 bg-white p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-[#1E332A]">
                  <MapPin className="h-4 w-4 shrink-0 text-[#2D4A3E]" />
                  Sửa nhanh vị trí ghim
                </h3>
                <p className="mt-0.5 truncate text-xs text-stone-500">
                  {editingGeoPin.address || editingGeoPin.publicCode || editingGeoPin.id}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseGeoModal}
                disabled={geoSaving}
                aria-label="Đóng"
                className={cn(
                  "rounded-lg p-1 text-stone-500 transition-colors hover:bg-stone-100 hover:text-stone-700 disabled:opacity-50",
                  TOOL_FOCUS_CLASS,
                )}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-stone-700">
                Dán tọa độ hoặc link Google Maps (0 tốn API)
              </label>
              <input
                type="text"
                autoFocus
                value={geoInput}
                onChange={(e) => {
                  setGeoInput(e.target.value);
                  if (geoSaveError) setGeoSaveError(null);
                }}
                placeholder="VD: 21.03582, 105.81423 hoặc link Google Maps"
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-xs text-stone-900 outline-none transition-colors focus:border-[#2D4A3E] focus:ring-2 focus:ring-[#2D4A3E]/15"
              />
              <p className="text-[11px] leading-snug text-stone-500">
                Chuột phải lên vị trí trên Google Maps → bấm số tọa độ để copy rồi dán vào đây.
              </p>

              {parsedGeoPreview?.ok && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                  <span className="tabular-nums">
                    Lat: {parsedGeoPreview.lat} · Lng: {parsedGeoPreview.lng}
                  </span>
                  <a
                    href={`https://www.google.com/maps?q=${parsedGeoPreview.lat},${parsedGeoPreview.lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-900 underline-offset-2 hover:underline"
                  >
                    Kiểm tra
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}

              {parsedGeoPreview && !parsedGeoPreview.ok && geoInput.trim() && (
                <p className="text-[11px] font-medium text-rose-600">
                  {parsedGeoPreview.error}
                </p>
              )}

              {geoSaveError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700">
                  {geoSaveError}
                </p>
              )}
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCloseGeoModal}
                disabled={geoSaving}
                className="rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 transition-colors hover:bg-stone-50 disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={geoSaving || !parsedGeoPreview?.ok}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D4A3E] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E332A] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {geoSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Lưu vị trí
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
