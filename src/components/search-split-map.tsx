"use client";

import { useEffect, useRef } from "react";
import type { Map as LeafletMap, LayerGroup, Marker } from "leaflet";
import type { Apartment } from "@/lib/types";
import { getPublicApproximateCoords, HANOI_DEFAULT_CENTER } from "@/lib/hanoi-geo";
import { buildApartmentPath } from "@/lib/apartment-url";
import { formatVndRound } from "@/lib/utils";
import { ROOM_TYPES } from "@/lib/constants";

interface SearchSplitMapProps {
  apartments: Apartment[];
  activeId: string | null;
  onSelectApartment: (id: string | null) => void;
}

const MAX_RENDERED_PINS = 60;
const CLUSTER_X_PX = 48;
const CLUSTER_Y_PX = 26;
const UNCLUSTER_ZOOM = 15;
const GEOAPIFY_API_KEY = process.env.NEXT_PUBLIC_GEOAPIFY_API_KEY?.trim() || "";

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

function buildPopupHtml(apt: Apartment): string {
  const roomLabel =
    ROOM_TYPES.find((r) => r.value === apt.roomType)?.label ||
    apt.roomType ||
    "Căn hộ";
  const title = escapeHtml(apt.title || "Căn hộ cho thuê");
  const district = escapeHtml(apt.district || "Hà Nội");
  const areaText = Number.isFinite(apt.area) && apt.area > 0 ? `${apt.area}m²` : "";
  const metaParts = [district, escapeHtml(roomLabel), areaText].filter(Boolean);
  const priceText = formatVndRound(apt.price);
  const priceHtml =
    priceText === "Liên hệ"
      ? `<span class="hr-map-popup-price">Liên hệ</span>`
      : `<span class="hr-map-popup-price">${escapeHtml(priceText)}<span class="hr-map-popup-unit">/tháng</span></span>`;
  const href = escapeHtml(buildApartmentPath(apt));
  const rawThumb = apt.imageUrls?.[0];
  const thumbHtml =
    rawThumb && /^https?:\/\/|^\//.test(rawThumb)
      ? `<img src="${escapeHtml(rawThumb)}" alt="${title}" class="hr-map-popup-thumb" loading="lazy" />`
      : `<div class="hr-map-popup-thumb hr-map-popup-thumb--empty">Ảnh<br/>đang cập nhật</div>`;

  return `
    <div class="hr-map-popup-card">
      ${thumbHtml}
      <div class="hr-map-popup-body">
        <p class="hr-map-popup-title">${title}</p>
        <p class="hr-map-popup-meta">${metaParts.join(" · ")}</p>
        <div class="hr-map-popup-footer">
          ${priceHtml}
          <a href="${href}" class="hr-map-popup-cta">Xem →</a>
        </div>
      </div>
    </div>
  `;
}

export default function SearchSplitMap({
  apartments,
  activeId,
  onSelectApartment,
}: SearchSplitMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersLayerRef = useRef<LayerGroup | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const lastAptIdsKeyRef = useRef<string>("");
  const activeIdRef = useRef<string | null>(activeId);
  const apartmentsRef = useRef<Apartment[]>(apartments);
  const onSelectRef = useRef(onSelectApartment);
  const markersByIdRef = useRef<globalThis.Map<string, Marker>>(new globalThis.Map());
  const suppressingPopupCloseRef = useRef(false);

  activeIdRef.current = activeId;
  apartmentsRef.current = apartments;
  onSelectRef.current = onSelectApartment;

  const drawMarkers = () => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!L || !map || !layer) return;

    suppressingPopupCloseRef.current = true;
    layer.clearLayers();
    markersByIdRef.current.clear();

    const list = apartmentsRef.current.slice(0, MAX_RENDERED_PINS);
    const currentActiveId = activeIdRef.current;
    const zoom = map.getZoom();

    const items = list.map((apt) => {
      const coords = getPublicApproximateCoords(apt);
      const point = map.latLngToLayerPoint([coords.lat, coords.lng]);
      return { apt, coords, point };
    });

    // Prioritize active item first so it stays as the group representative
    items.sort((a, b) => {
      if (a.apt.id === currentActiveId) return -1;
      if (b.apt.id === currentActiveId) return 1;
      return 0;
    });

    type ClusterGroup = {
      lead: (typeof items)[number];
      members: typeof items;
    };

    const groups: ClusterGroup[] = [];
    for (const item of items) {
      if (zoom >= UNCLUSTER_ZOOM) {
        groups.push({ lead: item, members: [item] });
        continue;
      }
      const existing = groups.find(
        (g) =>
          Math.abs(g.lead.point.x - item.point.x) < CLUSTER_X_PX &&
          Math.abs(g.lead.point.y - item.point.y) < CLUSTER_Y_PX,
      );
      if (existing) {
        existing.members.push(item);
      } else {
        groups.push({ lead: item, members: [item] });
      }
    }

    for (const group of groups) {
      const { lead, members } = group;
      const isCluster = members.length > 1 && zoom < UNCLUSTER_ZOOM;
      const isActive =
        lead.apt.id === currentActiveId ||
        members.some((m) => m.apt.id === currentActiveId);
      const label = formatPinPrice(lead.apt.price);
      const extraBadge = isCluster
        ? `<span class="hr-price-pin-count">+${members.length - 1}</span>`
        : "";

      const icon = L.divIcon({
        className: "hr-price-pin-wrapper",
        html: `<button type="button" class="hr-price-pin${isActive ? " hr-price-pin--active" : ""}">${label}${extraBadge}</button>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([lead.coords.lat, lead.coords.lng], {
        icon,
        zIndexOffset: isActive ? 1000 : isCluster ? 200 : 0,
      }).addTo(layer);

      if (isCluster) {
        marker.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          map.setView(
            [lead.coords.lat, lead.coords.lng],
            Math.min(zoom + 2, 16),
            { animate: true },
          );
        });
      } else {
        marker.bindPopup(buildPopupHtml(lead.apt), {
          maxWidth: 260,
          minWidth: 224,
          closeButton: true,
          autoPan: true,
          autoPanPadding: [24, 24],
          offset: [0, -14],
          className: "hr-map-popup",
        });

        marker.on("click", (e) => {
          L.DomEvent.stopPropagation(e);
          onSelectRef.current(lead.apt.id);
          marker.openPopup();
        });

        marker.on("popupclose", () => {
          if (suppressingPopupCloseRef.current) return;
          if (activeIdRef.current === lead.apt.id) {
            onSelectRef.current(null);
          }
        });

        markersByIdRef.current.set(lead.apt.id, marker);
      }
    }

    suppressingPopupCloseRef.current = false;

    if (currentActiveId) {
      const activeMarker = markersByIdRef.current.get(currentActiveId);
      if (activeMarker) {
        activeMarker.openPopup();
      }
    }
  };

  useEffect(() => {
    let mounted = true;
    const el = containerRef.current;
    if (!el) return;

    const initOrUpdate = async () => {
      const L = leafletRef.current ?? (await import("leaflet"));
      if (!mounted || !containerRef.current) return;
      leafletRef.current = L;

      if (!document.getElementById("leaflet-css-cdn")) {
        const link = document.createElement("link");
        link.id = "leaflet-css-cdn";
        link.rel = "stylesheet";
        link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
        link.crossOrigin = "";
        document.head.appendChild(link);
      }

      if (!mapRef.current) {
        const map = L.map(containerRef.current, {
          center: [HANOI_DEFAULT_CENTER.lat, HANOI_DEFAULT_CENTER.lng],
          zoom: 12,
          scrollWheelZoom: true,
          preferCanvas: true,
        });

        if (GEOAPIFY_API_KEY) {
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

        map.on("click", () => {
          onSelectRef.current(null);
        });

        map.on("zoomend", () => {
          drawMarkers();
        });

        mapRef.current = map;
        markersLayerRef.current = L.layerGroup().addTo(map);
      }

      const map = mapRef.current;
      const aptIdsKey = apartments.map((a) => a.id).join("|");
      if (aptIdsKey !== lastAptIdsKeyRef.current) {
        lastAptIdsKeyRef.current = aptIdsKey;
        const coordsList = apartments
          .slice(0, MAX_RENDERED_PINS)
          .map((apt) => {
            const c = getPublicApproximateCoords(apt);
            return [c.lat, c.lng] as [number, number];
          });
        if (coordsList.length > 0) {
          const bounds = L.latLngBounds(coordsList);
          map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
        }
      }

      drawMarkers();
    };

    void initOrUpdate();

    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apartments, activeId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      mapRef.current?.invalidateSize();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markersLayerRef.current = null;
        markersByIdRef.current.clear();
        lastAptIdsKeyRef.current = "";
      }
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl border border-stone-200 bg-[#F7F8F5] shadow-sm">
      <div
        ref={containerRef}
        className={`h-full min-h-[340px] w-full${GEOAPIFY_API_KEY ? "" : " hr-map-osm-muted"}`}
        aria-label="Bản đồ ghim giá căn hộ cho thuê tại Hà Nội"
      />
    </div>
  );
}
