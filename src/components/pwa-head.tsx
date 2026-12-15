import { SITE } from "@/lib/site";
import {
  PWA_APPLE_TOUCH_ICON,
  PWA_MANIFEST_PATH,
  PWA_THEME_COLOR,
} from "@/lib/pwa";

/**
 * Safari reads PWA hints from the initial HTML <head>.
 * Next.js 15 streams Metadata API tags into <body>, so iOS Add to Home Screen
 * would otherwise create a Safari bookmark instead of standalone.
 */
export function PwaHead() {
  return (
    <head>
      <meta name="theme-color" content={PWA_THEME_COLOR} />
      <meta
        name="theme-color"
        media="(prefers-color-scheme: light)"
        content={PWA_THEME_COLOR}
      />
      <meta
        name="theme-color"
        media="(prefers-color-scheme: dark)"
        content={PWA_THEME_COLOR}
      />
      <meta name="apple-mobile-web-app-capable" content="yes" />
      <meta name="mobile-web-app-capable" content="yes" />
      <meta name="apple-mobile-web-app-title" content={SITE.name} />
      <meta
        name="apple-mobile-web-app-status-bar-style"
        content="black-translucent"
      />
      <meta
        name="viewport"
        content="width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover"
      />
      <link rel="manifest" href={PWA_MANIFEST_PATH} />
      <link rel="apple-touch-icon" href={PWA_APPLE_TOUCH_ICON} />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link
        rel="preconnect"
        href="https://fonts.gstatic.com"
        crossOrigin="anonymous"
      />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800;900&family=Playfair+Display:ital,wght@0,400..800;1,400..800&display=swap"
      />
    </head>
  );
}
