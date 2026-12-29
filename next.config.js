/** @type {import('next').NextConfig} */
const isTurbopack =
  Boolean(process.env.TURBOPACK) ||
  process.argv.includes("--turbo") ||
  process.argv.includes("--turbopack");

const nextConfig = {
  // Isolate `next dev --turbo` from `next build` / `next start`.
  // Sharing `.next` lets Turbopack overwrite routes-manifest.json
  // (no dataRoutes) and pages/_document.js, which then crash production.
  distDir: isTurbopack ? ".next-turbo" : ".next",
  typescript: {
    ignoreBuildErrors: false, // Có thể chuyển thành true nếu muốn bỏ qua lỗi TypeScript trong quá trình build
  },
  // Safari/iOS PWA reads <head> from the first HTML chunk. Streaming metadata
  // into <body> makes Add to Home Screen open in Safari instead of standalone.
  htmlLimitedBots: /.*/,
  // Giữ RAM Data Cache ở mức hợp lý (32 MiB, tuyệt đối không tắt về 0) cho container 512 MiB
  // và chặn ghi file ISR vào tmpfs trên RAM của Cloud Run để tránh OOM / crash-loop.
  cacheMaxMemorySize: 32 * 1024 * 1024,
  experimental: {
    // Dev-only Next.js 15.5 SegmentViewNode injects an extra Fragment wrapper around page.tsx
    // that can shift React 19 useId() tree hashes during hydration on mobile Safari dev loads.
    devtoolSegmentExplorer: false,
    isrFlushToDisk: false,
    serverActions: {
      bodySizeLimit: '150mb',
    },
  },
  async redirects() {
    /** Query params thuộc về /tim-kiem — giữ `/` tĩnh cho ISR & Cloud CDN (thay thế middleware). */
    const searchKeys = [
      "query",
      "q",
      "category",
      "district",
      "price",
      "roomType",
      "available",
      "tags",
      "sort",
      "page",
      "cursor",
      "before",
    ];

    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.hanoiresidences.site" }],
        destination: "https://hanoiresidences.site/:path*",
        statusCode: 301,
      },
      ...searchKeys.map((key) => ({
        source: "/",
        has: [{ type: "query", key }],
        destination: "/tim-kiem",
        statusCode: 307,
      })),
    ];
  },
  async headers() {
    const adminSecretPath =
      process.env.NEXT_PUBLIC_ADMIN_SECRET_PATH || "dhnatncnegzrag";
    const publicHtmlRoutes = [
      "/",
      "/tim-kiem",
      "/tim-kiem/:path*",
      "/ba-dinh",
      "/bac-tu-liem",
      "/cau-giay",
      "/dong-da",
      "/ha-dong",
      "/hai-ba-trung",
      "/hoan-kiem",
      "/hoang-mai",
      "/long-bien",
      "/nam-tu-liem",
      "/tay-ho",
      "/thanh-xuan",
      "/apartments/:path*",
      "/can-ho/:path*",
      "/can-ho-ngan-han",
      "/can-ho-ngan-han/:path*",
      "/en",
      "/en/:path*",
      "/about",
      "/faq",
      "/cam-nang",
      "/chinh-sach-bao-mat",
      "/dieu-khoan-dich-vu",
      "/cong-cu/:path*",
    ];
    const privateRoutes = [
      `/${adminSecretPath}`,
      `/${adminSecretPath}/:path*`,
      "/admin",
      "/admin/:path*",
      "/ban-do",
      "/favorites",
      "/gio-xem-nha",
      "/so-sanh",
      "/de-xuat/:path*",
      "/profile",
      "/profile/:path*",
      "/login",
      "/signup",
      "/forgot-password",
      "/reset-password",
      "/partner-register",
      "/ctv-register",
      "/submit-apartment",
      "/huong-dan-cong-viec",
    ];

    return [
      {
        source: "/sitemap.xml",
        headers: [
          {
            key: "Cache-Control",
            value: "public, s-maxage=3600, stale-while-revalidate=86400",
          },
        ],
      },
      {
        source: "/manifest.json",
        headers: [
          {
            key: "Content-Type",
            value: "application/manifest+json; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=0, must-revalidate",
          },
        ],
      },
      {
        source: "/data/:path*.json",
        headers: [
          {
            key: "Content-Type",
            value: "application/json; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
      {
        source: "/vendor/maplibre/:path*.mjs",
        headers: [
          {
            key: "Content-Type",
            value: "text/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=86400, stale-while-revalidate=604800",
          },
        ],
      },
      ...publicHtmlRoutes.map((source) => ({
        source,
        headers: [
          {
            key: "Cache-Control",
            value: "public, s-maxage=600, stale-while-revalidate=86400",
          },
        ],
      })),
      ...privateRoutes.map((source) => ({
        source,
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store",
          },
        ],
      })),
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'placehold.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'ui-avatars.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'xuanphonggroup.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'hoidisanvanhoa.vn',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'upload.wikimedia.org',
        port: '',
        pathname: '/**',
      },
    ],
    unoptimized: true, // Serve direct Storage/static image URLs without Next.js /_next/image proxy
    formats: ['image/webp'], // Chỉ dùng WebP — tránh AVIF làm nghẽn 100% CPU trên maxInstances: 1
    deviceSizes: [480, 640, 750, 828, 1080, 1200, 1920],
    minimumCacheTTL: 60 * 60 * 24 * 30, // 30 ngày — URL ảnh Firebase Storage bất biến
    qualities: [25, 45, 50, 60, 75, 90, 100],
  },
};

module.exports = nextConfig;