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

const EN_ROOT_DESCRIPTION =
  "Verified apartments, serviced studios, and condos for rent in Hanoi for expats and professionals. Real photos, transparent VND/USD pricing, and 0% tenant brokerage fee.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: {
    default: `${SITE.name} | Apartments & Serviced Studios for Rent in Hanoi`,
    template: `%s | ${SITE.name}`,
  },
  description: EN_ROOT_DESCRIPTION,
  applicationName: SITE.name,
  manifest: PWA_MANIFEST_PATH,
  authors: [{ name: SITE.founderName, url: SITE.sameAs[0] || SITE.url }],
  creator: SITE.founderName,
  publisher: SITE.name,
  keywords: [
    "hanoi residences",
    "hanoi apartment for rent",
    "serviced apartment hanoi",
    "expat housing hanoi",
    "tay ho apartment for rent",
    "ba dinh serviced apartment",
    "hoan kiem apartment for rent",
    "furnished apartment hanoi",
  ],
  alternates: {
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
    title: `${SITE.name} | Verified Apartments for Rent in Hanoi`,
    description: EN_ROOT_DESCRIPTION,
    url: absoluteUrl("/en"),
    siteName: SITE.name,
    locale: "en_US",
    type: "website",
    images: [
      {
        url: SITE.ogImage,
        width: 1200,
        height: 630,
        alt: `${SITE.name} - Apartments for Rent in Hanoi`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE.name} | Verified Apartments for Rent in Hanoi`,
    description: EN_ROOT_DESCRIPTION,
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

export default function EnRootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <RootShell lang="en" routeLocale="en">
      {children}
    </RootShell>
  );
}
