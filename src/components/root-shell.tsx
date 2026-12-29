import Script from "next/script";
import { GoogleAnalytics, GoogleTagManager } from "@next/third-parties/google";
import AttributionTracker from "@/components/attribution-tracker";
import { ClientToaster } from "@/components/client-toaster";
import CompareBar from "@/components/compare-bar";
import { JsonLd } from "@/components/json-ld";
import MobileNav from "@/components/mobile-nav";
import MultiContact from "@/components/multi-contact";
import { NavigationProgressProvider } from "@/components/navigation-progress";
import { PwaOrientationLock } from "@/components/pwa-orientation-lock";
import { PwaZoomGuard } from "@/components/pwa-zoom-guard";
import { CompareProvider } from "@/context/compare-context";
import { LocaleCurrencyProvider } from "@/context/locale-currency-context";
import { FirebaseClientProvider } from "@/firebase/client-provider";
import {
  playfairDisplayLatin,
  playfairDisplayVi,
  plusJakartaSansLatin,
  plusJakartaSansVi,
} from "@/app/layout-fonts";
import { GA_MEASUREMENT_ID, GTM_ID, META_PIXEL_ID } from "@/lib/constants";
import type { Locale } from "@/lib/i18n";
import { buildOrganizationJsonLd } from "@/lib/structured-data";
import { cn } from "@/lib/utils";

export interface RootShellProps {
  children: React.ReactNode;
  lang: Locale;
  routeLocale: Locale;
}

export function RootShell({ children, lang, routeLocale }: RootShellProps) {
  return (
    <html
      lang={lang}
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
        className={cn("bg-background font-body text-foreground antialiased")}
      >
        <JsonLd id="schema-organization" data={buildOrganizationJsonLd()} />

        {/* FirebaseClientProvider already nests FirebaseProvider + AuthProvider */}
        <FirebaseClientProvider>
          <LocaleCurrencyProvider routeLocale={routeLocale}>
            <CompareProvider>
              <NavigationProgressProvider>
                <div className="relative flex min-h-dvh flex-col overflow-x-clip">
                  <div className="flex-1 pb-[calc(var(--mobile-nav-height)+var(--safe-bottom))] md:pb-0">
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
