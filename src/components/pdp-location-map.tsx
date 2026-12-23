import { MapPin, Navigation } from "lucide-react";
import type { Apartment } from "@/lib/types";
import { getDistrictPois, getPublicApproximateCoords } from "@/lib/hanoi-geo";

interface PdpLocationMapProps {
  apartment: Pick<Apartment, "id" | "district" | "geo">;
}

const ZOOM = 15;
const TILE_SIZE = 256;
const COLS = [-2, -1, 0, 1, 2] as const;
const ROWS = [-1, 0, 1] as const;
const CENTER_COL_OFFSET = 2;
const CENTER_ROW_OFFSET = 1;

function latLngToTilePoint(lat: number, lng: number, zoom: number) {
  const n = 2 ** zoom;
  const xFloat = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yFloat =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
    n;
  const tx = Math.floor(xFloat);
  const ty = Math.floor(yFloat);
  return {
    tx,
    ty,
    px: (xFloat - tx) * TILE_SIZE,
    py: (yFloat - ty) * TILE_SIZE,
  };
}

/**
 * Khung bản đồ tĩnh khóa cứng tại vị trí ước lượng căn hộ (0 KB Leaflet JS/CDN CSS).
 * Không cho phép kéo thả, di chuyển, phóng to/thu nhỏ hay khám phá khu vực xung quanh.
 */
export default function PdpLocationMap({ apartment }: PdpLocationMapProps) {
  const coords = getPublicApproximateCoords(apartment);
  const pois = getDistrictPois(apartment.district);
  const { tx, ty, px, py } = latLngToTilePoint(coords.lat, coords.lng, ZOOM);
  const gridWidth = COLS.length * TILE_SIZE;
  const gridHeight = ROWS.length * TILE_SIZE;
  const shiftX = Math.round(CENTER_COL_OFFSET * TILE_SIZE + px);
  const shiftY = Math.round(CENTER_ROW_OFFSET * TILE_SIZE + py);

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
          Khu vực {apartment.district || "Hà Nội"}
        </h2>
      </div>

      <div className="relative z-10 isolate overflow-hidden rounded-2xl border border-stone-200 bg-[#F7F8F5]">
        <div className="relative h-[260px] w-full overflow-hidden bg-[#eef0ec] select-none sm:h-[300px]">
          <div
            role="img"
            aria-label={`Vị trí ước lượng căn hộ tại ${apartment.district || "Hà Nội"}`}
            className="pointer-events-none absolute inset-0 touch-none"
          >
            {/* Lưới tile OSM tĩnh khóa cứng — pointer-events-none chặn mọi kéo/zoom */}
            <div
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 grid"
              style={{
                width: `${gridWidth}px`,
                height: `${gridHeight}px`,
                gridTemplateColumns: `repeat(${COLS.length}, ${TILE_SIZE}px)`,
                gridTemplateRows: `repeat(${ROWS.length}, ${TILE_SIZE}px)`,
                transform: `translate(${-shiftX}px, ${-shiftY}px)`,
                filter: "saturate(0.35) brightness(1.06) contrast(0.92)",
              }}
            >
              {ROWS.map((dy) =>
                COLS.map((dx) => (
                  <img
                    key={`${dx}_${dy}`}
                    src={`https://tile.openstreetmap.org/${ZOOM}/${tx + dx}/${ty + dy}.png`}
                    alt=""
                    width={TILE_SIZE}
                    height={TILE_SIZE}
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="block h-[256px] w-[256px] max-w-none select-none"
                  />
                )),
              )}
            </div>

            {/* Vòng tròn bán kính ~200m + điểm tâm căn hộ cố định giữa khung */}
            <div
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
            >
              <div className="flex h-[90px] w-[90px] items-center justify-center rounded-full border-2 border-[#2D4A3E] bg-[#2D4A3E]/15">
                <span className="h-3.5 w-3.5 rounded-full border-2 border-white bg-[#CDA533] shadow-sm" />
              </div>
            </div>
          </div>

          {/* Ghi công OpenStreetMap chuẩn bản quyền (nằm ngoài role="img") */}
          <div className="absolute bottom-1.5 right-2 rounded bg-white/85 px-1.5 py-0.5 text-[10px] leading-tight text-stone-600 backdrop-blur-xs">
            ©{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-stone-900"
            >
              OpenStreetMap
            </a>
          </div>
        </div>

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
