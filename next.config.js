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
  experimental: {
    serverActions: {
      bodySizeLimit: '150mb',
    },
  },
  async headers() {
    return [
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
    unoptimized: process.env.NODE_ENV !== 'production', // Disable image optimization in development mode
    formats: ['image/webp'], // Chỉ dùng WebP — tránh AVIF làm nghẽn 100% CPU trên maxInstances: 1
    deviceSizes: [480, 640, 750, 828, 1080, 1200, 1920],
    minimumCacheTTL: 60 * 60 * 24 * 30, // 30 ngày — URL ảnh Firebase Storage bất biến
    qualities: [25, 45, 50, 60, 75, 90, 100],
  },
};

module.exports = nextConfig;