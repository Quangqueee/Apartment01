"use client";

import { useEffect, useRef } from "react";
import { MapPin, ShieldCheck, Navigation } from "lucide-react";
import type { Apartment } from "@/lib/types";
import { getDistrictPois, getPublicApproximateCoords } from "@/lib/hanoi-geo";

interface PdpLocationMapProps {
  apartment: Pick<Apartment, "id" | "district" | "geo">;
}

export default function PdpLocationMap({ apartment }: PdpLocationMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<{ remove: () => void } | null>(null);
  const coords = getPublicApproximateCoords(apartment);
  const pois = getDistrictPois(apartment.district);

  useEffect(() => {
    let active = true;
    const container = mapContainerRef.current;
    if (!container) return;

    const init = async () => {
      const L = await import("leaflet");
      if (!active || !mapContainerRef.current) return;

      // Ensure Leaflet stylesheet is loaded once in client DOM
      if (!document.getElementById("leaflet-css-cdn")) {
        const link = document.createElement("link");
        link.id = "leaflet-css-cdn";
        link.rel = "stylesheet";
        link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
        link.crossOrigin = "";
        document.head.appendChild(link);
      }

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const map = L.map(mapContainerRef.current, {
        center: [coords.lat, coords.lng],
        zoom: 15,
        scrollWheelZoom: false,
        attributionControl: true,
        preferCanvas: true,
      });

      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
      }).addTo(map);

      // Vòng tròn bán kính 200m (ẩn số nhà để bảo mật)
      L.circle([coords.lat, coords.lng], {
        radius: 200,
        color: "#2D4A3E",
        weight: 2,
        fillColor: "#2D4A3E",
        fillOpacity: 0.16,
      }).addTo(map);

      L.circleMarker([coords.lat, coords.lng], {
        radius: 6,
        color: "#FFFFFF",
        weight: 2,
        fillColor: "#CDA533",
        fillOpacity: 1,
      }).addTo(map);

      mapInstanceRef.current = map;
    };

    void init();

    return () => {
      active = false;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [coords.lat, coords.lng]);

  return (
    <section
      id="vi-tri"
      aria-labelledby="vi-tri-title"
      className="scroll-mt-28 border-b border-stone-200 pb-8 md:pb-10"
    >
      <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-[#B89124]">
        Vị trí &amp; Tiện ích quanh khu vực
      </p>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <h2
          id="vi-tri-title"
          className="font-headline text-2xl font-bold tracking-tight text-[#1E332A]"
        >
          Khu vực {apartment.district || "Hà Nội"} (bán kính 200m)
        </h2>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2D4A3E]/20 bg-[#F3F6F4] px-3 py-1 text-xs font-semibold text-[#2D4A3E]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#CDA533]" />
          Ẩn số nhà để bảo mật
        </span>
      </div>

      <div className="overflow-hidden rounded-2xl border border-stone-200 bg-[#F7F8F5]">
        <div
          ref={mapContainerRef}
          className="hr-map-osm-muted h-[260px] w-full sm:h-[300px]"
          aria-label={`Bản đồ ước lượng bán kính 200m tại ${apartment.district || "Hà Nội"}`}
        />
        <div className="flex items-center gap-2 border-t border-stone-200 bg-white px-4 py-2.5 text-xs text-stone-600">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-[#2D4A3E]" />
          <span>
            Vị trí ước lượng trong vòng tròn bán kính 200m (chuyên viên gửi định
            vị điểm hẹn khi xác nhận lịch xem nhà).
          </span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {pois.map((poi) => (
          <div
            key={poi.name}
            className="flex items-start gap-3 rounded-xl border border-stone-200/80 bg-white px-3.5 py-3"
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2D4A3E]/10 text-[#2D4A3E]">
              <Navigation className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-[#1E332A]">
                {poi.name}
              </p>
              <p className="text-xs text-stone-500">
                {poi.category} · {poi.distanceHint}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
