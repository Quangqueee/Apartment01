import type { Metadata, Viewport } from "next";
import "../globals.css";
import { RootShell } from "@/components/root-shell";
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";
import {
  PWA_APPLE_TOUCH_ICON,
  PWA_ICON_192,
  PWA_MANIFEST_PATH,
  PWA_THEME_COLOR,
} from "@/lib/pwa";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: `${SITE.name} (Hanoi Residence) | Cho thuê căn hộ Hà Nội`,
    template: `%s | ${SITE.name}`,
  },
  description: SITE.description,
  applicationName: SITE.name,
  manifest: PWA_MANIFEST_PATH,
  authors: [{ name: SITE.founderName, url: SITE.sameAs[0] || SITE.url }],
  creator: SITE.founderName,
  publisher: SITE.name,
  keywords: [
    "hanoi residence",
    "hanoi residences",
    "hanoiresidence",
    "hanoiresidences.site",
    "thuê căn hộ hà nội",
    "căn hộ dịch vụ hà nội",
    "thuê chung cư mini hà nội",
    "căn hộ cho người đi làm",
    "thuê căn hộ cao cấp hà nội",
    "thuê căn hộ tây hồ",
    "thuê căn hộ ba đình",
    "thuê căn hộ đống đa",
    "thuê căn hộ hai bà trưng",
    "thuê căn hộ hoàn kiếm",
    "hanoi apartment for rent",
    "serviced apartment hanoi",
    "hanoi apartment for expat",
    "fully furnished apartment hanoi",
    "tay ho apartment for rent",
  ],
  alternates: {
    canonical: SITE_PATHS.home,
    languages: {
      "vi-VN": SITE.url,
      "x-default": SITE.url,
    },
    types: {
      "text/plain": absoluteUrl(SITE_PATHS.llms),
    },
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    title: `${SITE.name}| Cho thuê căn hộ cao cấp tại Hà Nội`,
    description: SITE.description,
    url: SITE.url,
    siteName: SITE.name,
    locale: SITE.locale,
    type: "website",
    images: [
      {
        url: SITE.ogImage,
        width: 1200,
        height: 630,
        alt: `${SITE.name} - Thuê căn hộ tại Hà Nội`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE.name}| Cho thuê căn hộ cao cấp tại Hà Nội`,
    description: SITE.description,
    images: [SITE.ogImage],
  },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: PWA_ICON_192, sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: PWA_APPLE_TOUCH_ICON, sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: SITE.name,
  },
  other: {
    "apple-mobile-web-app-capable": "yes",
  },
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim()
    ? {
        verification: {
          google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION.trim(),
        },
      }
    : {}),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: PWA_THEME_COLOR },
    { media: "(prefers-color-scheme: dark)", color: PWA_THEME_COLOR },
  ],
  colorScheme: "light",
};

export default function ViRootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <RootShell lang="vi" routeLocale="vi">
      {children}
    </RootShell>
  );
}
