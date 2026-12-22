export interface HanoiDistrictFeature {
  type: "Feature";
  properties: {
    name: string;
    slug: string;
  };
  geometry: {
    type: "Polygon";
    coordinates: [Array<[number, number]>];
  };
}

export interface HanoiDistrictCollection {
  type: "FeatureCollection";
  features: HanoiDistrictFeature[];
}

/**
 * Ranh giới xấp xỉ tĩnh cho 12 quận nội thành Hà Nội (GeoJSON [lng, lat]).
 * Dùng cho lớp Ranh giới quận miễn phí trên bản đồ nội bộ (0 credit trả phí).
 */
export const HANOI_DISTRICTS_GEOJSON: HanoiDistrictCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { name: "Ba Đình", slug: "ba-dinh" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.7995, 21.0235],
          [105.8022, 21.0355],
          [105.8145, 21.0450],
          [105.8345, 21.0485],
          [105.8495, 21.0445],
          [105.8505, 21.0370],
          [105.8442, 21.0315],
          [105.8390, 21.0285],
          [105.8255, 21.0265],
          [105.8145, 21.0230],
          [105.7995, 21.0235],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Hoàn Kiếm", slug: "hoan-kiem" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.8390, 21.0285],
          [105.8442, 21.0315],
          [105.8505, 21.0370],
          [105.8575, 21.0405],
          [105.8645, 21.0345],
          [105.8665, 21.0225],
          [105.8615, 21.0165],
          [105.8465, 21.0175],
          [105.8398, 21.0220],
          [105.8390, 21.0285],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Đống Đa", slug: "dong-da" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.8005, 21.0195],
          [105.8145, 21.0230],
          [105.8255, 21.0265],
          [105.8398, 21.0220],
          [105.8435, 21.0125],
          [105.8415, 20.9985],
          [105.8275, 20.9975],
          [105.8165, 21.0005],
          [105.8045, 21.0065],
          [105.8005, 21.0195],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Hai Bà Trưng", slug: "hai-ba-trung" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.8398, 21.0220],
          [105.8465, 21.0175],
          [105.8615, 21.0165],
          [105.8755, 21.0135],
          [105.8815, 21.0005],
          [105.8735, 20.9910],
          [105.8545, 20.9935],
          [105.8415, 20.9985],
          [105.8435, 21.0125],
          [105.8398, 21.0220],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Tây Hồ", slug: "tay-ho" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.7925, 21.0785],
          [105.8065, 21.0955],
          [105.8265, 21.0965],
          [105.8475, 21.0745],
          [105.8565, 21.0525],
          [105.8495, 21.0445],
          [105.8345, 21.0485],
          [105.8145, 21.0450],
          [105.8022, 21.0355],
          [105.7945, 21.0555],
          [105.7925, 21.0785],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Cầu Giấy", slug: "cau-giay" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.7685, 21.0475],
          [105.7945, 21.0555],
          [105.8022, 21.0355],
          [105.7995, 21.0235],
          [105.8045, 21.0065],
          [105.7925, 21.0045],
          [105.7795, 21.0115],
          [105.7715, 21.0285],
          [105.7685, 21.0475],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Thanh Xuân", slug: "thanh-xuan" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.7885, 21.0045],
          [105.8045, 21.0065],
          [105.8165, 21.0005],
          [105.8275, 20.9975],
          [105.8345, 20.9885],
          [105.8215, 20.9785],
          [105.8015, 20.9765],
          [105.7885, 20.9885],
          [105.7885, 21.0045],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Nam Từ Liêm", slug: "nam-tu-liem" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.7245, 21.0355],
          [105.7685, 21.0475],
          [105.7715, 21.0285],
          [105.7795, 21.0115],
          [105.7885, 21.0045],
          [105.7885, 20.9885],
          [105.7685, 20.9805],
          [105.7365, 20.9855],
          [105.7225, 21.0085],
          [105.7245, 21.0355],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Bắc Từ Liêm", slug: "bac-tu-liem" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.7145, 21.0845],
          [105.7525, 21.1045],
          [105.7865, 21.0985],
          [105.7925, 21.0785],
          [105.7945, 21.0555],
          [105.7685, 21.0475],
          [105.7245, 21.0355],
          [105.7145, 21.0625],
          [105.7145, 21.0845],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Hoàng Mai", slug: "hoang-mai" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.8215, 20.9785],
          [105.8345, 20.9885],
          [105.8415, 20.9985],
          [105.8545, 20.9935],
          [105.8735, 20.9910],
          [105.8995, 20.9795],
          [105.8925, 20.9545],
          [105.8585, 20.9465],
          [105.8285, 20.9565],
          [105.8215, 20.9785],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Long Biên", slug: "long-bien" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.8565, 21.0525],
          [105.8745, 21.0825],
          [105.9185, 21.0845],
          [105.9465, 21.0555],
          [105.9415, 21.0155],
          [105.9125, 20.9955],
          [105.8815, 21.0005],
          [105.8755, 21.0135],
          [105.8645, 21.0345],
          [105.8565, 21.0525],
        ]],
      },
    },
    {
      type: "Feature",
      properties: { name: "Hà Đông", slug: "ha-dong" },
      geometry: {
        type: "Polygon",
        coordinates: [[
          [105.7285, 20.9825],
          [105.7685, 20.9805],
          [105.7885, 20.9885],
          [105.8015, 20.9765],
          [105.8085, 20.9535],
          [105.7815, 20.9355],
          [105.7445, 20.9385],
          [105.7195, 20.9585],
          [105.7285, 20.9825],
        ]],
      },
    },
  ],
};
