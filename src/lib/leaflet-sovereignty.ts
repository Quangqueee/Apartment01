import type { Map as LeafletMap } from "leaflet";

const VIETNAM_ARCHIPELAGO_LABELS: Array<{
  coords: [number, number];
  text: string;
}> = [
  { coords: [16.5, 112.0], text: "Quần đảo Hoàng Sa (Việt Nam)" },
  { coords: [10.0, 114.5], text: "Quần đảo Trường Sa (Việt Nam)" },
];

/**
 * Thêm nhãn chủ quyền Quần đảo Hoàng Sa & Trường Sa (Việt Nam) trên bản đồ Leaflet.
 * Nhãn hoàn toàn không tương tác (`interactive: false`) để không cản click/drag hoặc che ghim căn hộ.
 */
export function addVietnamArchipelagoLabels(
  L: typeof import("leaflet"),
  map: LeafletMap,
  pane?: string,
): void {
  const requestedPane = pane ?? "sovereigntyPane";
  const resolvedPane = map.getPane(requestedPane) ? requestedPane : undefined;

  for (const item of VIETNAM_ARCHIPELAGO_LABELS) {
    const icon = L.divIcon({
      className: "hr-sovereignty-label-wrapper",
      html: `<span class="hr-sovereignty-label">${item.text}</span>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    L.marker(item.coords, {
      icon,
      interactive: false,
      keyboard: false,
      zIndexOffset: -500,
      ...(resolvedPane ? { pane: resolvedPane } : {}),
    }).addTo(map);
  }
}
