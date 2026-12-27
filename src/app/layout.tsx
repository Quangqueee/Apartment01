import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import { GoogleAnalytics, GoogleTagManager } from "@next/third-parties/google";
import AttributionTracker from "@/components/attribution-tracker";
import { ClientToaster } from "@/components/client-toaster";
import { FirebaseClientProvider } from "@/firebase/client-provider";
import "./globals.css";
import MobileNav from "@/components/mobile-nav";
import MultiContact from "@/components/multi-contact";
import CompareBar from "@/components/compare-bar";
import { CompareProvider } from "@/context/compare-context";
import { LocaleCurrencyProvider } from "@/context/locale-currency-context";
import { NavigationProgressProvider } from "@/components/navigation-progress";
import { JsonLd } from "@/components/json-ld";
import { PwaOrientationLock } from "@/components/pwa-orientation-lock";
import { PwaZoomGuard } from "@/components/pwa-zoom-guard";
import { cn } from "@/lib/utils";
import { GA_MEASUREMENT_ID, GTM_ID, META_PIXEL_ID } from "@/lib/constants";
import { SITE, SITE_PATHS, absoluteUrl } from "@/lib/site";
import { buildOrganizationJsonLd } from "@/lib/structured-data";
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

// Disable adjustFontFallback on the Vietnamese subsets so Latin chars skip straight to the Latin font face.
const plusJakartaSansVi = localFont({
  src: "./fonts/plus-jakarta-sans-vietnamese.woff2",
  weight: "400 800",
  style: "normal",
  display: "swap",
  variable: "--font-body-vi",
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB",
    },
  ],
});

const plusJakartaSansLatin = localFont({
  src: "./fonts/plus-jakarta-sans-latin.woff2",
  weight: "400 800",
  style: "normal",
  display: "swap",
  variable: "--font-body-latin",
  adjustFontFallback: "Arial",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

const playfairDisplayVi = localFont({
  src: "./fonts/playfair-display-vietnamese.woff2",
  weight: "600 700",
  style: "normal",
  display: "swap",
  variable: "--font-headline-vi",
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB",
    },
  ],
});

const playfairDisplayLatin = localFont({
  src: "./fonts/playfair-display-latin.woff2",
  weight: "600 700",
  style: "normal",
  display: "swap",
  variable: "--font-headline-latin",
  adjustFontFallback: "Times New Roman",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="vi"
      suppressHydrationWarning
      className={cn(
        plusJakartaSansVi.variable,
        plusJakartaSansLatin.variable,
        playfairDisplayVi.variable,
        playfairDisplayLatin.variable,
      )}
    >
      {GTM_ID ? <GoogleTagManager gtmId={GTM_ID} /> : null}
      <body
        suppressHydrationWarning
        className={cn(
          "min-h-dvh bg-background font-body text-foreground antialiased overflow-x-clip",
        )}
      >
        <JsonLd id="schema-organization" data={buildOrganizationJsonLd()} />

        {/* FirebaseClientProvider already nests FirebaseProvider + AuthProvider */}
        <FirebaseClientProvider>
          <LocaleCurrencyProvider>
            <CompareProvider>
              <NavigationProgressProvider>
                <div className="relative flex min-h-dvh flex-col overflow-x-clip">
                  <div className="flex-1 overflow-x-clip pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0">
                    {children}
                  </div>
                </div>
                <CompareBar />
                <MultiContact />
                <MobileNav />
                <PwaOrientationLock />
                <PwaZoomGuard />
                <ClientToaster />
                <AttributionTracker />
              </NavigationProgressProvider>
            </CompareProvider>
          </LocaleCurrencyProvider>
        </FirebaseClientProvider>
        {GA_MEASUREMENT_ID ? <GoogleAnalytics gaId={GA_MEASUREMENT_ID} /> : null}
        {META_PIXEL_ID ? (
          <Script id="meta-pixel" strategy="afterInteractive">
            {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(META_PIXEL_ID)});fbq('track','PageView');`}
          </Script>
        ) : null}
      </body>
    </html>
  );
}
