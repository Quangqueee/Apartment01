import Link from "next/link";
import Image from "next/image";
import { districtPath } from "@/lib/districts";

type DistrictStat = {
  name: string;
  count: number;
};

const DISTRICT_IMAGES: Record<string, string> = {
  "Tây Hồ": "/images/photo-1741776326857-0f5859c55370.webp",
  "Ba Đình": "/images/lotte-lieu-giai.webp",
  "Đống Đa": "/images/van-mieu-quoc-tu-giam-9.webp",
  "Cầu Giấy": "/images/cau-giay.webp",
};

export default function FeaturedDistricts({
  stats,
}: {
  stats: DistrictStat[];
}) {
  return (
    <section className="py-8">
      <h2 className="mb-10 text-center font-serif text-3xl md:text-4xl font-semibold tracking-[0.01em] leading-snug text-stone-900">
        Khu Vực Tiêu Biểu
      </h2>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-6">
        {stats.map((district) => {
          // Lấy đúng đường dẫn ảnh, nếu không có thì fallback về chuỗi rỗng để tránh crash
          const imageUrl = DISTRICT_IMAGES[district.name] || "";

          return (
            <Link
              key={district.name}
              href={districtPath(district.name)}
              className="group relative h-[280px] overflow-hidden rounded-[2rem] bg-gray-200 shadow-md transition-all duration-500 md:hover:-translate-y-2 md:hover:shadow-2xl transform-gpu"
              style={{
                WebkitMaskImage: "-webkit-radial-gradient(white, black)",
              }}
            >
              {imageUrl && (
                <Image
                  src={imageUrl}
                  alt={`Căn hộ dịch vụ cao cấp cho thuê tại ${district.name}, Hà Nội`}
                  fill
                  quality={60} // THÊM DÒNG NÀY: Ép hệ số nén ảnh mạnh hơn để tối ưu PageSpeed
                  // Tối ưu sizes chính xác theo layout 2 cột trên mobile và 4 cột trên desktop
                  sizes="(max-width: 768px) 50vw, (max-width: 1200px) 25vw, 300px"
                  // Bật priority cho toàn bộ các ảnh khu vực tiêu biểu vì chúng đều nằm ở phần đầu trang (Above the fold)
                  priority={true}
                  className="object-cover transition-transform duration-1000 md:group-hover:scale-110 transform-gpu"
                />
              )}

              {/* 1. Lớp phủ đen mờ mặc định */}
              <div className="absolute inset-0 bg-black/40 transition-opacity duration-500 md:group-hover:opacity-0" />

              {/* 2. Lớp phủ Gradient vàng sang trọng khi hover */}
              <div className="absolute inset-0 bg-gradient-to-t from-[#9a7b24]/90 via-[#cda533]/80 to-[#e4c467]/60 opacity-0 transition-opacity duration-500 md:group-hover:opacity-100" />

              {/* Container 1: Tên quận căn giữa tuyệt đối */}
              <div className="absolute inset-0 flex items-center justify-center px-4">
                <span className="font-serif text-[26px] sm:text-3xl font-semibold uppercase tracking-[0.14em] leading-tight text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.45)] text-center">
                  {district.name}
                </span>
              </div>

              {/* Container 2: Nút số lượng neo ở dưới cùng */}
              <div className="absolute bottom-0 inset-x-0 flex justify-center pb-10">
                <div className="transform rounded-full border border-white/30 bg-white/20 px-5 py-1.5 text-xs font-bold tracking-wider text-white backdrop-blur-md transition-all duration-300 md:group-hover:bg-white md:group-hover:text-[#cda533] shadow-sm">
                  {district.count > 0
                    ? `${district.count.toLocaleString()} CĂN HỘ`
                    : "ĐANG CẬP NHẬT"}
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
