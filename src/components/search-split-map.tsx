"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import { ArrowRight, MapPin, X } from "lucide-react";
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

function formatPinPrice(priceInMillion: number): string {
  if (!Number.isFinite(priceInMillion) || priceInMillion <= 0) return "LH";
  const rounded = Number(priceInMillion.toFixed(1));
  return `${String(rounded).replace(".", ",")}tr`;
}

export default function SearchSplitMap({
  apartments,
  activeId,
  onSelectApartment,
}: SearchSplitMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersLayerRef = useRef<LayerGroup | null>(null);

  const selectedApt = apartments.find((a) => a.id === activeId) || null;

  useEffect(() => {
    let mounted = true;
    const el = containerRef.current;
    if (!el) return;

    const renderMap = async () => {
      const L = await import("leaflet");
      if (!mounted || !containerRef.current) return;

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
        });
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 18,
          attribution: "&copy; OpenStreetMap",
        }).addTo(map);
        mapRef.current = map;
        markersLayerRef.current = L.layerGroup().addTo(map);
      }

      const layer = markersLayerRef.current;
      if (!layer) return;
      layer.clearLayers();

      const coordsList: Array<[number, number]> = [];

      apartments.forEach((apt) => {
        const coords = getPublicApproximateCoords(apt);
        coordsList.push([coords.lat, coords.lng]);
        const isActive = apt.id === activeId;
        const label = formatPinPrice(apt.price);

        const icon = L.divIcon({
          className: "hr-price-pin-wrapper",
          html: `<button type="button" style="
            background:${isActive ? "#CDA533" : "#2D4A3E"};
            color:${isActive ? "#1A2D25" : "#FFFFFF"};
            border:2px solid ${isActive ? "#1A2D25" : "#FFFFFF"};
            border-radius:999px;
            padding:3px 9px;
            font-size:12px;
            font-weight:700;
            white-space:nowrap;
            box-shadow:0 3px 10px rgba(0,0,0,0.22);
            transform:${isActive ? "scale(1.12)" : "scale(1)"};
            cursor:pointer;
          ">${label}</button>`,
          iconSize: [54, 26],
          iconAnchor: [27, 13],
        });

        const marker = L.marker([coords.lat, coords.lng], {
          icon,
          zIndexOffset: isActive ? 1000 : 0,
        }).addTo(layer);

        marker.on("click", () => {
          onSelectApartment(apt.id);
        });
      });

      if (coordsList.length > 0 && mapRef.current) {
        const bounds = L.latLngBounds(coordsList);
        mapRef.current.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
      }
    };

    void renderMap();

    return () => {
      mounted = false;
    };
  }, [apartments, activeId, onSelectApartment]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markersLayerRef.current = null;
      }
    };
  }, []);

  const roomLabel = selectedApt
    ? ROOM_TYPES.find((r) => r.value === selectedApt.roomType)?.label ||
      selectedApt.roomType
    : "";

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl border border-stone-200 bg-[#F7F8F5] shadow-sm">
      <div
        ref={containerRef}
        className="h-full min-h-[420px] w-full"
        aria-label="Bản đồ ghim giá căn hộ cho thuê tại Hà Nội"
      />

      {/* Thẻ tóm tắt nội tuyến (KHÔNG dùng popup/overlay che bản đồ) */}
      {selectedApt && (
        <div className="absolute inset-x-3 bottom-3 z-[400] flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-2.5 shadow-xl">
          {selectedApt.imageUrls?.[0] && (
            <img
              src={selectedApt.imageUrls[0]}
              alt={selectedApt.title}
              className="h-16 w-20 shrink-0 rounded-xl object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-[#1E332A]">
              {selectedApt.title}
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-xs text-stone-500">
              <MapPin className="h-3 w-3 shrink-0 text-[#2D4A3E]" />
              <span className="truncate">
                {selectedApt.district} · {roomLabel} · {selectedApt.area}m²
              </span>
            </p>
            <p className="mt-0.5 text-sm font-extrabold tabular-nums text-[#2D4A3E]">
              {formatVndRound(selectedApt.price)}
              <span className="text-[11px] font-medium text-stone-500">
                /tháng
              </span>
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <button
              type="button"
              onClick={() => onSelectApartment(null)}
              aria-label="Đóng thẻ xem nhanh"
              className="flex h-6 w-6 items-center justify-center rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
            <Link
              href={buildApartmentPath(selectedApt)}
              className="inline-flex items-center gap-1 rounded-full bg-[#2D4A3E] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#233B31]"
            >
              <span>Xem</span>
              <ArrowRight className="h-3 w-3 text-[#CDA533]" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
