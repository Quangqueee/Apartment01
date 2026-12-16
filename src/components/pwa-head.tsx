/**
 * Safari reads PWA hints from the initial HTML <head>.
 * Viewport, theme-color, manifest, apple-touch-icon, and apple-mobile-web-app-*
 * are emitted by src/app/layout.tsx Metadata/Viewport exports.
 */
export function PwaHead() {
  return (
    <head>
      <meta name="mobile-web-app-capable" content="yes" />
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
